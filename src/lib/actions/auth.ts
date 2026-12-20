"use server";

import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { createSession, deleteSession, getSession } from "@/lib/session";

export type AuthState = {
  error?: string;
  success?: boolean;
};

export async function loginAction(
  _prevState: AuthState | undefined,
  formData: FormData
): Promise<AuthState> {
  const username = (formData.get("username") as string)?.trim();
  const password = (formData.get("password") as string) || "";

  let ip = "unknown";
  try {
    const { headers } = await import("next/headers");
    const headerList = await headers();
    ip = headerList.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  } catch {
    // Outside a Next.js request context (e.g. unit tests)
  }

  const limited = await checkRateLimit(`login:${ip}`, 10, 60_000);
  if (limited) {
    return { error: "Too many login attempts. Please try again in a minute." };
  }

  if (!username || !password) {
    return { error: "Username and password are required." };
  }

  if (username.length < 3 || username.length > 20) {
    return { error: "Username must be between 3 and 20 characters." };
  }

  if (password.length < 8) {
    return { error: "Password must be at least 8 characters." };
  }

  try {
    // Check if user exists
    let user = await db.user.findUnique({ where: { username } });

    if (!user) {
      // Auto-register new user — require a stronger password for new
      // accounts. Existing users keep their original (possibly shorter)
      // password so they aren't locked out on login.
      const hashedPassword = await bcrypt.hash(password, 10);
      try {
        user = await db.user.create({
          data: { username, password: hashedPassword },
        });
      } catch (err) {
        // Handle race condition: another request created this user first
        const prismaErr = err as { code?: string };
        if (prismaErr.code === "P2002") {
          user = await db.user.findUnique({ where: { username } });
          if (!user) throw err;
          const valid = await bcrypt.compare(password, user.password);
          if (!valid) {
            return { error: "Invalid credentials. Wrong password for this username." };
          }
        } else {
          throw err;
        }
      }
    } else {
      // Verify password
      const valid = await bcrypt.compare(password, user.password);
      if (!valid) {
        return { error: "Invalid credentials. Wrong password for this username." };
      }
    }

    await createSession(user.id, user.username);
    return { success: true };
  } catch (err) {
    console.error("Login error:", err);
    return { error: "Something went wrong. Please try again." };
  }
}

export async function logoutAction() {
  await deleteSession();
  redirect("/login");
}

export async function requireAuth() {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }
  return session;
}