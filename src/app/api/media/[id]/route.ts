import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { isAdminCookieValid } from "@/lib/admin-auth";
import { getMediaFile } from "@/lib/media-store";

const MEDIA_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

/**
 * Serve stored media files (photos, voice notes, short videos) with
 * authentication and HTTP byte-range support (required for audio/video
 * playback on Safari/iOS and smooth seeking on all browsers).
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const [session, isAdmin] = await Promise.all([
    getSession(),
    isAdminCookieValid(),
  ]);
  if (!session && !isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!MEDIA_ID_RE.test(id)) {
    return NextResponse.json({ error: "Invalid media ID" }, { status: 400 });
  }

  try {
    const file = await getMediaFile(id);
    if (!file) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const bytes = new Uint8Array(file.data);
    const totalLength = bytes.byteLength;
    const rangeHeader = request.headers.get("range");

    const baseHeaders: Record<string, string> = {
      "Content-Type": file.contentType,
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    };

    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (match) {
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2]
          ? Math.min(parseInt(match[2], 10), totalLength - 1)
          : totalLength - 1;

        if (
          Number.isNaN(start) ||
          Number.isNaN(end) ||
          start > end ||
          start >= totalLength
        ) {
          return new NextResponse(null, {
            status: 416,
            headers: { "Content-Range": `bytes */${totalLength}` },
          });
        }

        const chunk = bytes.subarray(start, end + 1);
        return new NextResponse(chunk, {
          status: 206,
          headers: {
            ...baseHeaders,
            "Content-Range": `bytes ${start}-${end}/${totalLength}`,
            "Content-Length": String(chunk.byteLength),
          },
        });
      }
    }

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        ...baseHeaders,
        "Content-Length": String(totalLength),
      },
    });
  } catch (err) {
    console.error("Serve media error:", err);
    return NextResponse.json(
      { error: "Failed to load media" },
      { status: 500 }
    );
  }
}
