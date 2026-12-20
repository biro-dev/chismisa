import "server-only";
import { randomUUID } from "crypto";
import { db } from "@/lib/db";

let tableEnsured = false;

/**
 * Lazily ensure the MediaFile table exists in PostgreSQL.
 * Lets media uploads work immediately on existing deployments without
 * requiring a separate manual migration or paid cloud storage bucket.
 */
async function ensureMediaTable(): Promise<void> {
  if (tableEnsured) return;
  await db.$executeRaw`
    CREATE TABLE IF NOT EXISTS "MediaFile" (
      "id" TEXT PRIMARY KEY,
      "userId" TEXT NOT NULL,
      "contentType" TEXT NOT NULL,
      "filename" TEXT NOT NULL,
      "size" INTEGER NOT NULL,
      "data" BYTEA NOT NULL,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  tableEnsured = true;
}

export async function saveMediaFile(params: {
  userId: string;
  contentType: string;
  filename: string;
  data: Buffer;
}): Promise<string> {
  await ensureMediaTable();

  const id = randomUUID().replace(/-/g, "");
  await db.$executeRaw`
    INSERT INTO "MediaFile" ("id", "userId", "contentType", "filename", "size", "data")
    VALUES (${id}, ${params.userId}, ${params.contentType}, ${params.filename}, ${params.data.length}, ${params.data})
  `;

  // Probabilistic 30-day cleanup (mirrors message retention in /api/messages)
  if (Math.random() < 0.02) {
    db.$executeRaw`
      DELETE FROM "MediaFile" WHERE "createdAt" < NOW() - INTERVAL '30 days'
    `.catch(() => {});
  }

  return id;
}

export type StoredMediaFile = {
  id: string;
  contentType: string;
  filename: string;
  size: number;
  data: Uint8Array;
};

export async function getMediaFile(id: string): Promise<StoredMediaFile | null> {
  await ensureMediaTable();

  const rows = await db.$queryRaw<
    {
      id: string;
      contentType: string;
      filename: string;
      size: number;
      data: Uint8Array;
    }[]
  >`
    SELECT "id", "contentType", "filename", "size", "data"
    FROM "MediaFile"
    WHERE "id" = ${id}
    LIMIT 1
  `;

  return rows[0] ?? null;
}
