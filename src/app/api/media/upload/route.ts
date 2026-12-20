import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { checkRateLimit } from "@/lib/rate-limit";
import { getAdminStorageBucket } from "@/lib/firebase";

// Stay comfortably under Vercel's 4.5MB serverless body limit.
const MAX_SERVER_UPLOAD_BYTES = 4 * 1024 * 1024;

function inferContentType(file: File): string | null {
  const raw = (file.type || "").split(";")[0].trim().toLowerCase();
  if (
    raw.startsWith("image/") ||
    raw.startsWith("audio/") ||
    raw.startsWith("video/")
  ) {
    return raw;
  }

  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  const map: Record<string, string> = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    gif: "image/gif",
    webp: "image/webp",
    heic: "image/heic",
    webm: "audio/webm",
    m4a: "audio/mp4",
    mp3: "audio/mpeg",
    ogg: "audio/ogg",
    wav: "audio/wav",
    mp4: "video/mp4",
    mov: "video/quicktime",
  };
  return map[ext] ?? null;
}

/**
 * Authenticated server-side media upload to Firebase Storage via Admin SDK.
 * Eliminates browser CORS issues and unauthenticated Firebase Storage rules
 * errors for photos and voice messages (<= 4MB).
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const limited = await checkRateLimit(`media-upload:${session.userId}`, 30);
  if (limited) return limited;

  if (!process.env.FIREBASE_SERVICE_ACCOUNT?.trim()) {
    return NextResponse.json(
      { error: "Server storage is not configured.", fallback: true },
      { status: 503 }
    );
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Missing file." }, { status: 400 });
    }

    if (file.size === 0) {
      return NextResponse.json(
        { error: "File is empty." },
        { status: 400 }
      );
    }

    if (file.size > MAX_SERVER_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: "File exceeds server upload limit.", fallback: true },
        { status: 413 }
      );
    }

    const contentType = inferContentType(file);
    if (!contentType) {
      return NextResponse.json(
        { error: "Unsupported file type." },
        { status: 400 }
      );
    }

    const safeName =
      file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "media";
    const objectPath = `media/${session.userId}/${Date.now()}_${randomUUID().slice(0, 8)}/${safeName}`;
    const downloadToken = randomUUID();

    const buffer = Buffer.from(await file.arrayBuffer());
    const bucket = getAdminStorageBucket();
    const storageFile = bucket.file(objectPath);

    await storageFile.save(buffer, {
      resumable: false,
      metadata: {
        contentType,
        cacheControl: "public, max-age=31536000",
        metadata: {
          firebaseStorageDownloadTokens: downloadToken,
        },
      },
    });

    const url = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(
      objectPath
    )}?alt=media&token=${downloadToken}`;

    return NextResponse.json({ url });
  } catch (err) {
    console.error("Server media upload error:", err);
    return NextResponse.json(
      { error: "Failed to upload media.", fallback: true },
      { status: 500 }
    );
  }
}
