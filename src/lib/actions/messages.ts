"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { db } from "@/lib/db";
import { getSession } from "@/lib/session";
import { getMessaging } from "@/lib/firebase";
import { triggerGroupEvent } from "@/lib/pusher";
import { isValidMediaUrl } from "@/lib/media-url";

export type MessageResult = {
  error?: string;
  success?: boolean;
  message?: {
    id: string;
    content: string;
    userId: string;
    username: string;
    createdAt: string;
    editedAt: string | null;
    replyTo: {
      id: string;
      content: string;
      username: string;
    } | null;
    reactions: {
      id: string;
      emoji: string;
      userId: string;
      username: string;
    }[];
    mediaUrl?: string | null;
    mediaType?: string | null;
    mediaThumb?: string | null;
    mediaSize?: number | null;
    mediaDuration?: number | null;
  };
};

// Send an FCM push notification to every group member that has a registered
// device token, excluding the sender. Invoked from an `after()` callback so it
// runs after the response is sent but doesn't block the sender's action.
export async function sendGroupMessagePush(
  groupId: string,
  senderId: string,
  senderUsername: string,
  content: string,
  mediaType?: string | null
) {
  // Bail out fast if no Firebase credentials are configured (e.g. local dev)
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) return;

  try {
    const group = await db.group.findUnique({
      where: { id: groupId },
      select: { name: true },
    });

    // All members of this group except the sender
    const memberIds = await db.groupMember
      .findMany({
        where: { groupId, userId: { not: senderId } },
        select: { userId: true },
      })
      .then((rows) => rows.map((r) => r.userId));

    if (memberIds.length === 0) return;

    // Device tokens belonging to those members
    const tokens = await db.deviceToken.findMany({
      where: { userId: { in: memberIds } },
      select: { token: true },
    });

    const validTokens = tokens.map((t) => t.token);
    if (validTokens.length === 0) return;

    // Build the notification preview (truncate long messages, show media label)
    let body = `${senderUsername}: ${content.slice(0, 100)}`;
    if (!content && mediaType) {
      const labels: Record<string, string> = {
        image: "📷 Photo",
        video: "🎥 Video",
        voice: "🎙️ Voice message",
      };
      body = `${senderUsername}: ${labels[mediaType] || "📎 Media"}`;
    }

    const messaging = getMessaging();
    const response = await messaging.sendEachForMulticast({
      tokens: validTokens,
      notification: {
        title: group?.name ?? "New message",
        body,
      },
      data: {
        groupId,
        senderId,
        click_action: "/chat",
      },
      android: {
        priority: "high",
        notification: {
          sound: "default",
          clickAction: "/chat",
        },
      },
    });

    // Clean up tokens that are no longer valid (device uninstalled the app)
    const tokensToRemove: string[] = [];
    response.responses.forEach((res: { error?: { code?: string } }, index: number) => {
      const err = res.error;
      if (
        err &&
        (err.code === "messaging/invalid-registration-token" ||
          err.code === "messaging/registration-token-not-registered")
      ) {
        tokensToRemove.push(validTokens[index]);
      }
    });

    if (tokensToRemove.length > 0) {
      await db.deviceToken.deleteMany({
        where: { token: { in: tokensToRemove } },
      });
    }
  } catch (err) {
    console.error("FCM push error:", err);
  }
}

export async function sendMessageAction(formData: FormData): Promise<MessageResult> {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  const groupId = (formData.get("groupId") as string)?.trim();
  const content = (formData.get("content") as string)?.trim() || "";
  const replyToId = (formData.get("replyToId") as string)?.trim() || null;
  // Media fields (optional)
  const mediaUrl = (formData.get("mediaUrl") as string)?.trim() || null;
  const mediaType = (formData.get("mediaType") as string)?.trim() || null;
  const mediaThumb = (formData.get("mediaThumb") as string)?.trim() || null;
  const mediaSize = formData.get("mediaSize")
    ? Number(formData.get("mediaSize"))
    : null;
  const mediaDuration = formData.get("mediaDuration")
    ? Number(formData.get("mediaDuration"))
    : null;

  // Validate: either text content or media must be present
  if (!groupId || (!content && !mediaUrl)) {
    return { error: "Message content is required." };
  }

  if (content.length > 2000) {
    return { error: "Message is too long (max 2000 characters)." };
  }

  // Validate media type and URL if media is present
  if (mediaType && !["image", "video", "voice"].includes(mediaType)) {
    return { error: "Invalid media type." };
  }
  if (mediaUrl && !mediaType) {
    return { error: "Media type is required when media URL is provided." };
  }
  if (mediaUrl && !isValidMediaUrl(mediaUrl)) {
    return { error: "Invalid media URL." };
  }
  if (mediaThumb && !isValidMediaUrl(mediaThumb)) {
    return { error: "Invalid media thumbnail URL." };
  }

  try {
    // Verify membership
    const member = await db.groupMember.findUnique({
      where: {
        userId_groupId: {
          userId: session.userId,
          groupId,
        },
      },
    });

    if (!member) {
      return { error: "You are not a member of this group." };
    }

    // If replyToId is provided, verify the message exists in the same group
    if (replyToId) {
      const replyTo = await db.message.findFirst({
        where: {
          id: replyToId,
          groupId,
        },
      });
      if (!replyTo) {
        return { error: "The message you're replying to no longer exists." };
      }
    }

    const created = await db.message.create({
      data: {
        content,
        groupId,
        userId: session.userId,
        replyToId: replyToId || null,
        mediaUrl,
        mediaType,
        mediaThumb,
        mediaSize,
        mediaDuration,
      },
      include: {
        user: {
          select: { id: true, username: true },
        },
        replyTo: {
          select: {
            id: true,
            content: true,
            user: {
              select: { username: true },
            },
          },
        },
        reactions: true,
      },
    });

    // Build the message payload (shared between return value and realtime broadcast)
    const messagePayload = {
      id: created.id,
      content: created.content,
      userId: created.userId,
      username: created.user.username,
      createdAt: created.createdAt.toISOString(),
      editedAt: null,
      replyTo: created.replyTo
        ? {
            id: created.replyTo.id,
            content: created.replyTo.content,
            username: created.replyTo.user.username,
          }
        : null,
      reactions: [],
      mediaUrl: created.mediaUrl,
      mediaType: created.mediaType as "image" | "video" | "voice" | null,
      mediaThumb: created.mediaThumb,
      mediaSize: created.mediaSize,
      mediaDuration: created.mediaDuration,
    };

    // Send the FCM push + realtime broadcast AFTER the response is sent.
    // `after()` keeps the serverless invocation alive (waitUntil on Vercel)
    // so these side-effects aren't silently dropped when the action returns.
    after(() => {
      sendGroupMessagePush(
        groupId,
        session.userId,
        created.user.username,
        content,
        mediaType
      ).catch((err) => console.error("FCM notification error:", err));

      triggerGroupEvent(groupId, "new-message", {
        message: messagePayload,
      });
    });

    revalidatePath("/");
    return {
      success: true,
      message: messagePayload,
    };
  } catch (err) {
    console.error("Send message error:", err);
    return { error: "Failed to send message." };
  }
}

export async function reactToMessageAction(
  messageId: string,
  emoji: string
): Promise<MessageResult> {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  if (!emoji || emoji.length > 4) {
    return { error: "Invalid emoji." };
  }

  try {
    // Verify membership in the group that owns this message
    const message = await db.message.findUnique({
      where: { id: messageId },
      include: { group: true },
    });

    if (!message) return { error: "Message not found." };

    const member = await db.groupMember.findUnique({
      where: {
        userId_groupId: {
          userId: session.userId,
          groupId: message.groupId,
        },
      },
    });

    if (!member) {
      return { error: "You are not a member of this group." };
    }

    // Check if reaction already exists - if so, remove it (toggle off)
    const existing = await db.messageReaction.findUnique({
      where: {
        messageId_userId_emoji: {
          messageId,
          userId: session.userId,
          emoji,
        },
      },
    });

    if (existing) {
      await db.messageReaction.delete({ where: { id: existing.id } });
    } else {
      // Different emoji: replace the user's previous reaction (Messenger-style)
      await db.messageReaction.deleteMany({
        where: { messageId, userId: session.userId },
      });
      await db.messageReaction.create({
        data: {
          messageId,
          userId: session.userId,
          emoji,
        },
      });
    }

    // Fetch the updated reactions to broadcast the full current state
    const updatedReactions = await db.messageReaction.findMany({
      where: { messageId },
      include: { user: { select: { id: true, username: true } } },
    });

    // Broadcast the updated reactions via real-time - scheduled after the
    // response so the serverless invocation isn't cut short mid-trigger.
    after(() => {
      triggerGroupEvent(message.groupId, "reaction-updated", {
        messageId,
        reactions: updatedReactions.map((r) => ({
          id: r.id,
          emoji: r.emoji,
          userId: r.userId,
          username: r.user.username,
        })),
      });
    });

    revalidatePath("/");
    return { success: true };
  } catch (err) {
    console.error("React to message error:", err);
    return { error: "Failed to add reaction." };
  }
}

export async function deleteMessageAction(
  messageId: string
): Promise<MessageResult> {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  try {
    const message = await db.message.findUnique({
      where: { id: messageId },
    });
    if (!message) return { error: "Message not found." };

    // Only the sender (or the group owner) can delete
    const group = await db.group.findUnique({
      where: { id: message.groupId },
      select: { ownerId: true },
    });

    const canDelete =
      message.userId === session.userId || group?.ownerId === session.userId;
    if (!canDelete) {
      return { error: "You can only delete your own messages." };
    }

    if (message.deletedAt) {
      return { success: true }; // already deleted
    }

    await db.message.update({
      where: { id: messageId },
      data: { deletedAt: new Date() },
    });

    // Broadcast deletion to other group members via real-time - scheduled
    // after the response so it survives serverless teardown.
    after(() => {
      triggerGroupEvent(message.groupId, "message-deleted", {
        messageId,
      });
    });

    revalidatePath("/");
    return { success: true };
  } catch (err) {
    console.error("Delete message error:", err);
    return { error: "Failed to delete message." };
  }
}

// Edit a message — only the sender can edit, and only while it hasn't been
// deleted. The edit is broadcast to the group so every member's view updates
// without waiting for the 30s poll.
export async function editMessageAction(
  messageId: string,
  content: string
): Promise<MessageResult> {
  const session = await getSession();
  if (!session) return { error: "Not authenticated." };

  const trimmed = content?.trim();
  if (!trimmed) {
    return { error: "Message content is required." };
  }
  if (trimmed.length > 2000) {
    return { error: "Message is too long (max 2000 characters)." };
  }

  try {
    const message = await db.message.findUnique({ where: { id: messageId } });
    if (!message) return { error: "Message not found." };
    if (message.deletedAt) {
      return { error: "This message was deleted." };
    }
    if (message.userId !== session.userId) {
      return { error: "You can only edit your own messages." };
    }

    const updated = await db.message.update({
      where: { id: messageId },
      data: { content: trimmed, editedAt: new Date() },
    });

    // Broadcast the edit to other group members via real-time - scheduled
    // after the response so it survives serverless teardown.
    after(() => {
      triggerGroupEvent(message.groupId, "message-edited", {
        messageId,
        content: trimmed,
        editedAt: updated.editedAt ? updated.editedAt.toISOString() : null,
      });
    });

    revalidatePath("/");
    return { success: true };
  } catch (err) {
    console.error("Edit message error:", err);
    return { error: "Failed to edit message." };
  }
}

// Mark the group as read for the current user (updates lastReadAt).
// Called automatically while the user is viewing the group.
export async function markGroupAsRead(groupId: string): Promise<void> {
  const session = await getSession();
  if (!session) return;

  try {
    await db.groupMember.updateMany({
      where: { userId: session.userId, groupId },
      data: { lastReadAt: new Date() },
    });
  } catch {
    // non-critical — ignore errors
  }
}

export async function getMessages(groupId: string) {
  const session = await getSession();
  if (!session) return [];

  // Verify membership
  const member = await db.groupMember.findUnique({
    where: {
      userId_groupId: {
        userId: session.userId,
        groupId,
      },
    },
  });

  if (!member) return [];

  const messages = await db.message.findMany({
    where: { groupId },
    include: {
      user: {
        select: { id: true, username: true },
      },
      replyTo: {
        select: {
          id: true,
          content: true,
          user: {
            select: { username: true },
          },
        },
      },
      reactions: {
        include: {
          user: {
            select: { id: true, username: true },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  // Reverse to display in chronological order (oldest → newest)
  messages.reverse();

  return messages.map((m) => ({
    id: m.id,
    // Deleted messages show a placeholder instead of their content
    content: m.deletedAt ? "" : m.content,
    userId: m.userId,
    // Show the message author's username so other members can see who
    // sent each message. Anonymous/pseudonymous identity is the sender's
    // chosen username in this group.
    username: m.user.username,
    deletedAt: m.deletedAt ? m.deletedAt.toISOString() : null,
    editedAt: m.editedAt ? m.editedAt.toISOString() : null,
    createdAt: m.createdAt.toISOString(),
    replyTo: m.replyTo
      ? {
          id: m.replyTo.id,
          content: m.replyTo.content,
          username: m.replyTo.user.username,
        }
      : null,
    reactions: m.reactions.map((r) => ({
      id: r.id,
      emoji: r.emoji,
      userId: r.userId,
      username: r.user.username,
    })),
    mediaUrl: m.deletedAt ? null : m.mediaUrl,
    mediaType: m.deletedAt
      ? null
      : (m.mediaType as "image" | "video" | "voice" | null),
    mediaThumb: m.deletedAt ? null : m.mediaThumb,
    mediaSize: m.deletedAt ? null : m.mediaSize,
    mediaDuration: m.deletedAt ? null : m.mediaDuration,
  }));
}

// ─── Group media gallery (context panel) ─────────────────────────────────────

export type GroupMediaItem = {
  id: string;
  url: string;
  type: "image" | "video" | "voice";
  thumb: string | null;
  createdAt: string;
  username: string;
};

/**
 * Recent media attachments shared in a group, newest first. Read-only helper
 * for the collapsible context panel's Media tab — only group members can call
 * it, and deleted messages are excluded.
 */
export async function getGroupMedia(
  groupId: string,
  limit = 60
): Promise<GroupMediaItem[]> {
  const session = await getSession();
  if (!session) return [];

  try {
    // Membership check — same pattern as the other group actions.
    const member = await db.groupMember.findUnique({
      where: {
        userId_groupId: { userId: session.userId, groupId },
      },
      select: { id: true },
    });
    if (!member) return [];

    const media = await db.message.findMany({
      where: {
        groupId,
        deletedAt: null,
        mediaUrl: { not: null },
        mediaType: { not: null },
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        mediaUrl: true,
        mediaType: true,
        mediaThumb: true,
        createdAt: true,
        user: { select: { username: true } },
      },
    });

    return media.map((m) => ({
      id: m.id,
      url: m.mediaUrl!,
      type: m.mediaType as "image" | "video" | "voice",
      thumb: m.mediaThumb,
      createdAt: m.createdAt.toISOString(),
      username: m.user.username,
    }));
  } catch (err) {
    console.error("Get group media error:", err);
    return [];
  }
}
