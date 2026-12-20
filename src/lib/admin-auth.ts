import { timingSafeEqual } from "crypto";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

export const ADMIN_COOKIE = "admin_secret";
const ADMIN_SESSION_MAX_AGE_SEC = 60 * 60 * 8; // 8 hours

function getAdminSigningKey(): Uint8Array | null {
  const masterSecret = process.env.ADMIN_SECRET;
  if (!masterSecret) return null;
  return new TextEncoder().encode(masterSecret);
}

/**
 * Timing-safe comparison of a provided secret against ADMIN_SECRET.
 */
export function verifyAdminSecret(secret: string): boolean {
  const masterSecret = process.env.ADMIN_SECRET;
  if (!masterSecret) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(masterSecret);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Issue a signed, short-lived httpOnly cookie for the admin panel.
 * Stores a signed JWT rather than the raw ADMIN_SECRET.
 */
export async function setAdminCookie(): Promise<void> {
  const key = getAdminSigningKey();
  if (!key) throw new Error("ADMIN_SECRET is not configured.");

  const token = await new SignJWT({ role: "admin" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${ADMIN_SESSION_MAX_AGE_SEC}s`)
    .sign(key);

  const cookieStore = await cookies();
  cookieStore.set(ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: ADMIN_SESSION_MAX_AGE_SEC,
    path: "/",
  });
}

/**
 * Whether the current request carries a valid signed admin cookie.
 * (Deliberately NOT exported from a "use server" module, so it doesn't become
 * a callable server action.)
 */
export async function isAdminCookieValid(): Promise<boolean> {
  const key = getAdminSigningKey();
  if (!key) return false;

  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_COOKIE)?.value;
  if (!token) return false;

  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    return payload.role === "admin";
  } catch {
    return false;
  }
}
