import { describe, expect, it } from "vitest";
import { isValidMediaUrl } from "@/lib/media-url";

describe("isValidMediaUrl", () => {
  it("allows same-origin /api/media/<id> URLs", () => {
    expect(isValidMediaUrl("/api/media/a1b2c3d4e5f67890")).toBe(true);
    expect(isValidMediaUrl("/api/media/../secret")).toBe(false);
    expect(isValidMediaUrl("/api/media/short")).toBe(false);
  });

  it("allows HTTPS Firebase Storage URLs", () => {
    expect(
      isValidMediaUrl(
        "https://firebasestorage.googleapis.com/v0/b/chismisa-fd9b8.firebasestorage.app/o/media%2Fu1%2Fpic.jpg?alt=media"
      )
    ).toBe(true);
    expect(
      isValidMediaUrl(
        "https://chismisa-fd9b8.firebasestorage.app/media/u1/pic.jpg"
      )
    ).toBe(true);
  });

  it("rejects non-HTTPS schemes and javascript:/data: URIs", () => {
    expect(isValidMediaUrl("javascript:alert(1)")).toBe(false);
    expect(isValidMediaUrl("data:image/png;base64,abc")).toBe(false);
    expect(
      isValidMediaUrl(
        "http://firebasestorage.googleapis.com/v0/b/bucket/o/file"
      )
    ).toBe(false);
  });

  it("rejects non-Firebase hosts and malformed URLs", () => {
    expect(isValidMediaUrl("https://evil.example.com/pic.jpg")).toBe(false);
    expect(
      isValidMediaUrl("https://firebasestorage.googleapis.com.evil.com/a.jpg")
    ).toBe(false);
    expect(isValidMediaUrl("not a url")).toBe(false);
  });
});
