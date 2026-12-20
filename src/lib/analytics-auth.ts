import { timingSafeEqual } from "crypto";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

export const ANALYTICS_COOKIE = "analytics_secret";
const ANALYTICS_SESSION_MAX_AGE_SEC = 60 * 60 * 8; // 8 hours

function getAnalyticsSigningKey(): Uint8Array | null {
  const masterSecret = process.env.ANALYTICS_SECRET;
  if (!masterSecret) return null;
  return new TextEncoder().encode(masterSecret);
}

/**
 * Timing-safe comparison of a provided secret against ANALYTICS_SECRET.
 */
export function verifyAnalyticsSecret(secret: string): boolean {
  const masterSecret = process.env.ANALYTICS_SECRET;
  if (!masterSecret) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(masterSecret);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Issue a signed, short-lived httpOnly cookie for the analytics panel.
 * Stores a signed JWT rather than the raw ANALYTICS_SECRET.
 */
export async function setAnalyticsCookie(): Promise<void> {
  const key = getAnalyticsSigningKey();
  if (!key) throw new Error("ANALYTICS_SECRET is not configured.");

  const token = await new SignJWT({ role: "analytics" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${ANALYTICS_SESSION_MAX_AGE_SEC}s`)
    .sign(key);

  const cookieStore = await cookies();
  cookieStore.set(ANALYTICS_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: ANALYTICS_SESSION_MAX_AGE_SEC,
    path: "/",
  });
}

/**
 * Whether the current request carries a valid signed analytics cookie.
 */
export async function isAnalyticsCookieValid(): Promise<boolean> {
  const key = getAnalyticsSigningKey();
  if (!key) return false;

  const cookieStore = await cookies();
  const token = cookieStore.get(ANALYTICS_COOKIE)?.value;
  if (!token) return false;

  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    return payload.role === "analytics";
  } catch {
    return false;
  }
}
