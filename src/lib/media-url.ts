const ALLOWED_MEDIA_HOSTS = new Set(["firebasestorage.googleapis.com"]);

/**
 * Validate that a media or thumbnail URL is an HTTPS URL hosted on
 * Firebase Storage (matching the app's Content-Security-Policy allowlist).
 * Prevents javascript:/data: URI injection and arbitrary external URLs.
 */
export function isValidMediaUrl(url: string): boolean {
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
