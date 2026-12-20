"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Image as ImageIcon, Mic, RefreshCw, Square, Video, X } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import {
  compressImage,
  formatDuration,
  formatFileSize,
  getExtensionForMimeType,
  getSupportedMimeType,
} from "@/lib/firebase-client";
import {
  createMediaDraft,
  startMediaUpload,
  type MediaDraft,
} from "@/lib/media-upload";

const MAX_FILE_SIZE = 50 * 1024 * 1024;
const IMAGE_EXT_RE = /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp)$/i;
const VIDEO_EXT_RE = /\.(mp4|mov|webm|mkv|m4v|3gp)$/i;

type UploadStatus = "uploading" | "ready" | "failed";

type MediaPickerProps = {
  userId: string;
  /** The current media draft (owned by the chat hook; cleared on send). */
  draft: MediaDraft | null;
  onDraftChange: (draft: MediaDraft | null) => void;
};

/**
 * Composer media controls — Messenger-style, never blocking:
 *
 * - Picking a photo/video (or stopping a voice recording) creates a draft
 *   immediately: the upload starts in the background and a small chip above
 *   the input shows live progress. The user can keep typing and send right
 *   away; the chat hook awaits the upload when the message is sent.
 */
export function MediaPicker({ userId, draft, onDraftChange }: MediaPickerProps) {
  const [error, setError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  // Voice recording state
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const discardRef = useRef(false);
  const recordingTimeRef = useRef(0);
  const recordingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);

  // Upload status/progress are keyed by draft id, so switching or replacing a
  // draft implicitly resets them — no cascading setState in effects.
  const [statusInfo, setStatusInfo] = useState<{ draftId: string; status: UploadStatus } | null>(null);
  const [progressInfo, setProgressInfo] = useState<{ draftId: string; progress: number } | null>(null);

  const status = draft
    ? statusInfo?.draftId === draft.id ? statusInfo.status : "uploading"
    : null;
  const progress = draft
    ? progressInfo?.draftId === draft.id ? progressInfo.progress : 0
    : 0;

  // Clean up any active recording stream on unmount
  useEffect(() => {
    return () => {
      if (recordingIntervalRef.current) clearInterval(recordingIntervalRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  // Subscribe to the active draft's upload promise + progress.
  useEffect(() => {
    if (!draft) return;
    const draftId = draft.id;
    let active = true;
    const unsubscribe = draft.handle.onProgress((p) => {
      if (active) setProgressInfo({ draftId, progress: p });
    });
    draft.handle.promise.then(
      () => {
        if (active) {
          setUploadError(null);
          setStatusInfo({ draftId, status: "ready" });
        }
      },
      (err: unknown) => {
        if (active) {
          console.error("Media upload failed:", err);
          setUploadError(
            err instanceof Error ? err.message : "Upload failed"
          );
          setStatusInfo({ draftId, status: "failed" });
        }
      }
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [draft]);

  /** Discard the current draft: cancel its upload and free the blob URL. */
  const discardDraft = useCallback(() => {
    if (!draft) return;
    draft.handle.cancel();
    URL.revokeObjectURL(draft.localUrl);
    setUploadError(null);
    onDraftChange(null);
  }, [draft, onDraftChange]);

  const handleFileSelect = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>, type: "image" | "video") => {
      let file = e.target.files?.[0];
      if (!file) return;
      e.target.value = "";

      if (file.size === 0) {
        setError("Selected file is empty.");
        return;
      }

      if (file.size > MAX_FILE_SIZE) {
        setError("File too large. Maximum size is 50MB.");
        return;
      }

      setError(null);
      setUploadError(null);

      // Validate file type — allow empty file.type on Android WebViews if extension matches
      const isImage =
        file.type.startsWith("image/") ||
        (!file.type && IMAGE_EXT_RE.test(file.name));
      const isVideo =
        file.type.startsWith("video/") ||
        (!file.type && VIDEO_EXT_RE.test(file.name));

      if (type === "image" && !isImage) {
        setError("Invalid file type. Please select an image file.");
        return;
      }
      if (type === "video" && !isVideo) {
        setError("Invalid file type. Please select a video file.");
        return;
      }

      // Compress images before upload so photos fit comfortably under 4MB and send fast
      if (type === "image") {
        try {
          const originalSize = file.size;
          const compressedFile = await compressImage(file, 1280, 0.78);
          if (compressedFile.size < originalSize) {
            file = compressedFile;
          }
        } catch (err) {
          console.warn("Image compression failed, using original:", err);
        }
      }

      // Replacing an existing draft? Tear the old one down first.
      if (draft) discardDraft();

      onDraftChange(createMediaDraft(file, type, userId, null));
    },
    [userId, draft, discardDraft, onDraftChange]
  );

  const startRecording = useCallback(async () => {
    try {
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setError("Voice recording is not supported on this device.");
        return;
      }

      if (typeof MediaRecorder === "undefined") {
        setError("Voice recording is not supported in this browser.");
        return;
      }

      // Request microphone stream ONCE — avoids double getUserMedia races on mobile WebViews
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const supportedMime = getSupportedMimeType();
      let mediaRecorder: MediaRecorder;
      try {
        mediaRecorder = supportedMime
          ? new MediaRecorder(stream, { mimeType: supportedMime })
          : new MediaRecorder(stream);
      } catch {
        // Fallback if browser advertised the MIME type but rejects options
        mediaRecorder = new MediaRecorder(stream);
      }

      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];
      discardRef.current = false;
      recordingTimeRef.current = 0;

      mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        if (recordingIntervalRef.current) {
          clearInterval(recordingIntervalRef.current);
          recordingIntervalRef.current = null;
        }
        const elapsed = Math.max(1, recordingTimeRef.current);
        setRecording(false);
        setRecordingTime(0);

        if (discardRef.current) return;

        const actualMime =
          mediaRecorder.mimeType || supportedMime || "audio/webm";
        const cleanMime = actualMime.split(";")[0].trim() || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: cleanMime });

        if (blob.size === 0) {
          setError("Recording was empty. Please try speaking a little longer.");
          return;
        }

        const ext = getExtensionForMimeType(cleanMime);
        const file = new File([blob], `voice_${Date.now()}${ext}`, {
          type: cleanMime,
        });
        setError(null);
        setUploadError(null);
        if (draft) discardDraft();
        onDraftChange(createMediaDraft(file, "voice", userId, elapsed));
      };

      // Emit chunks every 250ms so even brief recordings always produce valid audio data
      mediaRecorder.start(250);
      setRecording(true);
      setRecordingTime(0);
      recordingIntervalRef.current = setInterval(() => {
        recordingTimeRef.current += 1;
        setRecordingTime(recordingTimeRef.current);
      }, 1000);
      setError(null);
    } catch (err) {
      console.error("Voice recording error:", err);

      if (err instanceof Error) {
        if (
          err.name === "NotAllowedError" ||
          err.name === "PermissionDeniedError"
        ) {
          const isNative = Capacitor.isNativePlatform();
          setError(
            isNative
              ? "Microphone access denied. Enable it in Settings > Apps > Chismisa > Permissions > Microphone."
              : "Microphone access denied. Please allow microphone permission in your browser settings."
          );
        } else if (
          err.name === "NotFoundError" ||
          err.name === "DevicesNotFoundError"
        ) {
          setError("No microphone found. Connect a microphone and try again.");
        } else if (
          err.name === "NotReadableError" ||
          err.name === "TrackStartError"
        ) {
          setError(
            "Microphone is in use by another app. Close other apps and try again."
          );
        } else {
          setError("Could not start voice recording: " + err.message);
        }
      } else {
        setError("Could not start voice recording. Check your microphone.");
      }
    }
  }, [userId, draft, discardDraft, onDraftChange]);

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
  }, []);

  const cancelRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      discardRef.current = true;
      recorder.stop();
    }
  }, []);

  /** Chip-level retry: start a fresh upload for the same file. */
  const retryUpload = useCallback(() => {
    if (!draft || status !== "failed") return;
    setUploadError(null);
    const fresh = startMediaUpload(draft.file, userId);
    setStatusInfo({ draftId: draft.id, status: "uploading" });
    setProgressInfo({ draftId: draft.id, progress: 0 });
    onDraftChange({ ...draft, handle: fresh });
  }, [draft, status, userId, onDraftChange]);

  const recordingControlsDisabled = recording;

  return (
    <div className="relative flex items-center gap-0.5">
      {/* No capture="environment" — lets mobile users pick from Gallery OR Camera */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void handleFileSelect(e, "image")}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => void handleFileSelect(e, "video")}
      />
      <button
        type="button"
        onClick={() => imageInputRef.current?.click()}
        disabled={recordingControlsDisabled}
        aria-label="Send photo"
        className="compact cursor-pointer rounded-full p-2 text-ink-muted transition-colors hover:bg-surface-raised hover:text-gossip disabled:opacity-40"
        title="Send photo"
      >
        <ImageIcon className="h-4 w-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => videoInputRef.current?.click()}
        disabled={recordingControlsDisabled}
        aria-label="Send video"
        className="compact cursor-pointer rounded-full p-2 text-ink-muted transition-colors hover:bg-surface-raised hover:text-gossip disabled:opacity-40"
        title="Send video"
      >
        <Video className="h-4 w-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => {
          if (recording) stopRecording();
          else void startRecording();
        }}
        disabled={!!draft}
        aria-label={recording ? "Stop recording" : "Record voice message"}
        className={`compact cursor-pointer rounded-full p-2 transition-colors disabled:opacity-40 ${
          recording
            ? "bg-red-500 text-white shadow-sm"
            : "text-ink-muted hover:bg-surface-raised hover:text-gossip"
        }`}
        title={recording ? "Stop recording" : "Record voice message"}
      >
        {recording ? (
          <Square className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Mic className="h-4 w-4" aria-hidden="true" />
        )}
      </button>

      {recording && (
        <>
          <span className="animate-pulse pl-1 font-mono text-xs font-medium text-red-500 tabular-nums">
            {formatDuration(recordingTime)}
          </span>
          <button
            type="button"
            onClick={cancelRecording}
            aria-label="Cancel recording"
            className="compact cursor-pointer rounded-full p-1.5 text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-text"
            title="Cancel recording"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </>
      )}

      {/* Draft chip — live upload progress, never blocks the composer */}
      {draft && (
        <div className="absolute bottom-full left-0 z-30 mb-3 w-72 rounded-2xl border border-hairline bg-surface p-2.5 shadow-2xl">
          <div className="flex items-center gap-2.5">
            {draft.mediaType === "image" && (
              <img
                src={draft.localUrl}
                alt=""
                className="h-10 w-10 shrink-0 rounded-xl object-cover"
              />
            )}
            {draft.mediaType === "video" && (
              <video
                src={draft.localUrl}
                muted
                playsInline
                className="h-10 w-10 shrink-0 rounded-xl object-cover"
              />
            )}
            {draft.mediaType === "voice" && (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gossip-deep text-white">
                <Mic className="h-4 w-4" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-ink-text">
                {draft.mediaType === "voice"
                  ? `Voice message${
                      draft.mediaDuration
                        ? ` (${formatDuration(draft.mediaDuration)})`
                        : ""
                    }`
                  : draft.file.name}
              </p>
              {status === "uploading" && (
                <div className="mt-1">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
                    <div
                      className="h-full rounded-full bg-gossip transition-[width]"
                      style={{ width: `${Math.max(5, progress)}%` }}
                    />
                  </div>
                  <p className="mt-0.5 text-[10px] text-ink-muted tabular-nums">
                    Uploading… {Math.round(progress)}%
                  </p>
                </div>
              )}
              {status === "ready" && (
                <p className="mt-0.5 text-[10px] text-emerald-500">
                  {formatFileSize(draft.mediaSize)} · Ready to send
                </p>
              )}
              {status === "failed" && (
                <p className="mt-0.5 truncate text-[10px] text-red-400" title={uploadError ?? undefined}>
                  {uploadError || "Upload failed"}
                </p>
              )}
            </div>
            {status === "failed" && (
              <button
                type="button"
                onClick={retryUpload}
                aria-label="Retry upload"
                className="compact cursor-pointer rounded-full p-1.5 text-ink-muted transition-colors hover:bg-surface-raised hover:text-gossip"
                title="Retry upload"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={discardDraft}
              aria-label="Remove attachment"
              className="compact cursor-pointer rounded-full p-1.5 text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-text"
              title="Remove attachment"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="absolute bottom-full left-0 z-30 mb-3 flex max-w-xs items-center gap-2 rounded-xl border border-red-500/30 bg-red-600 px-3 py-2 text-xs text-white shadow-xl"
        >
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="compact cursor-pointer rounded-full p-0.5 opacity-80 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
