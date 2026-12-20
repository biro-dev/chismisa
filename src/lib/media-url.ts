const ALLOWED_MEDIA_HOSTS = new Set(["firebasestorage.googleapis.com"]);
const LOCAL_MEDIA_PATH_RE = /^\/api\/media\/[a-zA-Z0-9_-]{8,64}$/;

/**
 * Validate that a media or thumbnail URL is either:
 * - A same-origin `/api/media/<id>` path (served from Chismisa's media store), or
 * - An HTTPS URL hosted on Firebase Storage (matching the CSP allowlist).
 * Prevents javascript:/data: URI injection and arbitrary external URLs.
 */
export function isValidMediaUrl(url: string): boolean {
  if (LOCAL_MEDIA_PATH_RE.test(url)) {
    return true;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return (
      ALLOWED_MEDIA_HOSTS.has(host) || host.endsWith(".firebasestorage.app")
    );
  } catch {
    return false;
  }
}
