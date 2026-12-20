"use client";

import { getFirebaseStorage } from "./firebase-client";
import {
  getDownloadURL,
  ref,
  uploadBytesResumable,
  type UploadTask,
} from "firebase/storage";

/** Kind of media attached to a message. */
export type MediaDraftType = "image" | "video" | "voice";

// Files up to 4MB go through /api/media/upload (Firebase Admin SDK) to avoid
// browser CORS and client-side Firebase Storage rules failures. Larger videos
// use direct resumable client uploads.
const MAX_SERVER_UPLOAD_BYTES = 4 * 1024 * 1024;

/**
 * Handle for an in-flight (or finished) media upload. Lets the composer show
 * live progress, cancel the upload, and lets the send path await the final
 * download URL — Messenger-style: the message appears instantly and the
 * upload finishes in the background.
 */
export type UploadHandle = {
  /** Resolves with the Firebase Storage download URL; rejects on failure/cancel. */
  promise: Promise<string>;
  /** Abort the upload. The promise rejects with a cancel error. */
  cancel: () => void;
  /** Latest known progress, 0–100. */
  getProgress: () => number;
  /** Subscribe to progress updates. Returns an unsubscribe function. */
  onProgress: (cb: (progress: number) => void) => () => void;
  /** True once the upload has resolved or rejected. */
  isSettled: () => boolean;
};

/**
 * A media attachment selected in the composer. The upload starts immediately
 * (in the background) so it is usually already done by the time the user hits
 * send — and if not, the send path simply awaits it.
 */
export type MediaDraft = {
  id: string;
  file: File;
  mediaType: MediaDraftType;
  mediaSize: number;
  mediaDuration: number | null;
  /** Local blob: URL — renders instantly in optimistic bubbles while uploading. */
  localUrl: string;
  handle: UploadHandle;
};

const getStallTimeoutMs = (fileSize: number): number => {
  const BASE_TIMEOUT_MS = 120_000; // 2 minutes base
  const SIZE_TIMEOUT_MS = Math.ceil(fileSize / (100 * 1024)) * 1000;
  return BASE_TIMEOUT_MS + SIZE_TIMEOUT_MS;
};

function cleanContentType(file: File): string | undefined {
  const base = (file.type || "").split(";")[0].trim();
  return base || undefined;
}

/**
 * Direct client-side Firebase Storage resumable upload (used for >4MB videos
 * or when the server-side Admin SDK endpoint isn't configured).
 */
function uploadViaClientSdk(
  file: File,
  userId: string,
  report: (p: number) => void,
  registerCancel: (fn: () => void) => void
): Promise<string> {
  const storage = getFirebaseStorage();
  const timestamp = Date.now();
  const random = Math.random().toString(36).slice(2, 8);
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_") || "media";
  const path = `media/${userId}/${timestamp}_${random}/${safeName}`;
  const storageRef = ref(storage, path);

  const contentType = cleanContentType(file);
  const task: UploadTask = uploadBytesResumable(
    storageRef,
    file,
    contentType ? { contentType } : undefined
  );

  let done = false;
  let lastActivityAt = Date.now();
  const stallTimeoutMs = getStallTimeoutMs(file.size);

  registerCancel(() => {
    if (!done) task.cancel();
  });

  const unsubscribe = task.on(
    "state_changed",
    (snapshot) => {
      lastActivityAt = Date.now();
      if (snapshot.totalBytes > 0) {
        report((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
      }
    },
    () => {},
    () => {}
  );

  const stallTimer = setInterval(() => {
    if (done) return;
    if (Date.now() - lastActivityAt > stallTimeoutMs) {
      console.warn(
        `Upload stalled for ${file.name} (${file.size} bytes) after ${stallTimeoutMs}ms - cancelling`
      );
      task.cancel();
    }
  }, 5_000);

  return new Promise<string>((resolve, reject) => {
    task.then(
      async () => {
        done = true;
        clearInterval(stallTimer);
        unsubscribe();
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          report(100);
          resolve(url);
        } catch (err) {
          reject(err);
        }
      },
      (error) => {
        done = true;
        clearInterval(stallTimer);
        unsubscribe();
        reject(error);
      }
    );
  });
}

type ServerUploadResult =
  | { ok: true; url: string }
  | { ok: false; fallback: boolean; error: string };

/**
 * Authenticated server-side upload via /api/media/upload using XHR for
 * live progress and cancellation support.
 */
function uploadViaServer(
  file: File,
  report: (p: number) => void,
  registerCancel: (fn: () => void) => void
): Promise<ServerUploadResult> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    registerCancel(() => xhr.abort());

    xhr.open("POST", "/api/media/upload");
    xhr.withCredentials = true;

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) {
        // Reserve 90–100% for the server->Firebase hop
        report(Math.min(90, (e.loaded / e.total) * 90));
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || "{}") as {
          url?: string;
          error?: string;
          fallback?: boolean;
        };
        if (xhr.status >= 200 && xhr.status < 300 && data.url) {
          report(100);
          resolve({ ok: true, url: data.url });
          return;
        }
        resolve({
          ok: false,
          fallback: Boolean(data.fallback),
          error: data.error || `Upload failed (${xhr.status})`,
        });
      } catch {
        resolve({
          ok: false,
          fallback: xhr.status >= 500 || xhr.status === 413,
          error: `Upload failed (${xhr.status})`,
        });
      }
    };

    xhr.onerror = () => {
      resolve({ ok: false, fallback: true, error: "Network error during upload." });
    };

    xhr.onabort = () => {
      resolve({ ok: false, fallback: false, error: "Upload canceled." });
    };

    const formData = new FormData();
    formData.append("file", file, file.name);
    xhr.send(formData);
  });
}

/**
 * Start uploading a file and return a handle with progress/cancel control.
 * Uses the authenticated server endpoint for photos and voice messages (<=4MB)
 * and falls back to the Firebase client SDK when needed.
 */
export function startMediaUpload(file: File, userId: string): UploadHandle {
  let settled = false;
  let canceled = false;
  let latestProgress = 0;
  let activeCancel: (() => void) | null = null;
  const listeners = new Set<(progress: number) => void>();

  const report = (p: number) => {
    latestProgress = p;
    for (const cb of listeners) cb(p);
  };

  const registerCancel = (fn: () => void) => {
    activeCancel = fn;
    if (canceled) fn();
  };

  const promise = (async () => {
    try {
      if (file.size <= MAX_SERVER_UPLOAD_BYTES) {
        const serverResult = await uploadViaServer(file, report, registerCancel);
        if (serverResult.ok) {
          return serverResult.url;
        }
        if (canceled) {
          throw new Error("Upload canceled.");
        }
        if (!serverResult.fallback) {
          throw new Error(serverResult.error);
        }
        // Fallback to direct client SDK upload (e.g. local dev without Admin SDK)
        report(0);
      }

      if (file.size > MAX_SERVER_UPLOAD_BYTES) {
        try {
          return await uploadViaClientSdk(file, userId, report, registerCancel);
        } catch {
          throw new Error("File is over 4MB. Try a smaller file or shorter clip.");
        }
      }

      return await uploadViaClientSdk(file, userId, report, registerCancel);
    } finally {
      settled = true;
    }
  })();

  return {
    promise,
    cancel: () => {
      canceled = true;
      if (!settled && activeCancel) activeCancel();
    },
    getProgress: () => latestProgress,
    onProgress: (cb) => {
      listeners.add(cb);
      cb(latestProgress);
      return () => {
        listeners.delete(cb);
      };
    },
    isSettled: () => settled,
  };
}

/**
 * Create a media draft from a (possibly compressed) file: instant local blob
 * URL for optimistic rendering + background upload already kicked off.
 */
export function createMediaDraft(
  file: File,
  mediaType: MediaDraftType,
  userId: string,
  mediaDuration: number | null
): MediaDraft {
  return {
    id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    file,
    mediaType,
    mediaSize: file.size,
    mediaDuration,
    localUrl: URL.createObjectURL(file),
    handle: startMediaUpload(file, userId),
  };
}
