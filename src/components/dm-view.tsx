"use client";

import { useEffect, useRef } from "react";
import { ArrowLeft, CornerUpLeft, Send, X } from "lucide-react";
import { MessageBubble } from "@/components/message-bubble";
import { TimeDivider, chatDividerLabel } from "@/components/time-divider";
import { MediaPicker } from "@/components/media-picker";
import { EmojiPopover } from "@/components/emoji-popover";
import type { useDm } from "@/lib/hooks/use-dm";
import type { Conversation } from "@/lib/types";
import { groupColor } from "@/lib/group-color";

/**
 * Direct-message chat view. Mirrors the group chat's frosted glass header,
 * clustered bubbles, and floating modern composer pill.
 */
export function DmView({
  conversation,
  userId,
  dm,
  onBack,
}: {
  conversation: Conversation | null;
  userId: string;
  dm: ReturnType<typeof useDm>;
  onBack: () => void;
}) {
  const {
    messages,
    loading,
    messageInput,
    setMessageInput,
    replyTo,
    setReplyTo,
    actionError,
    setActionError,
    handleSendMessage,
    handleReact,
    handleDeleteMessage,
    handleEditMessage,
    sendDmMediaMessage,
    handleMediaRetry,
    pendingDmMedia,
    setPendingDmMedia,
  } = dm;
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to the newest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  if (!conversation) return null;

  const submitMessage = async () => {
    if (pendingDmMedia) {
      const caption = messageInput.trim();
      const media = pendingDmMedia;
      setMessageInput("");
      setPendingDmMedia(null);
      await sendDmMediaMessage(media, caption || undefined);
    } else {
      await handleSendMessage();
    }
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* DM frosted header */}
      <div className="flex items-center gap-3 border-b border-hairline bg-ink/85 px-4 py-3 backdrop-blur-xl sm:px-6">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to conversations"
          className="compact flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-text md:hidden"
          title="Back"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${groupColor(
            conversation.otherUser.username
          )} shadow-sm`}
        >
          <span className="text-sm font-bold text-white">
            {conversation.otherUser.username.charAt(0).toUpperCase()}
          </span>
        </div>
        <div className="min-w-0">
          <h2 className="truncate font-display text-[15px] font-semibold tracking-tight text-ink-text">
            {conversation.otherUser.username}
          </h2>
          <p className="text-xs text-ink-muted">Direct message</p>
        </div>
      </div>

      {/* Messages */}
      <div
        ref={scrollContainerRef}
        onContextMenu={(e) => {
          if (window.matchMedia("(hover: none)").matches) {
            e.preventDefault();
          }
        }}
        role="log"
        aria-live="polite"
        aria-label={`Direct messages with ${conversation.otherUser.username}`}
        className="chat-scroll min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-5"
      >
        {loading ? (
          <div className="flex h-full items-center justify-center">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-gossip border-t-transparent" />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <div
              className={`mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br ${groupColor(
                conversation.otherUser.username
              )} shadow-md`}
            >
              <span className="text-xl font-bold text-white">
                {conversation.otherUser.username.charAt(0).toUpperCase()}
              </span>
            </div>
            <p className="font-display text-base font-semibold text-ink-text">
              {conversation.otherUser.username}
            </p>
            <p className="mt-1 max-w-xs text-xs text-ink-muted">
              Say hi — this is the start of your private conversation.
            </p>
          </div>
        ) : (
          <div className="mx-auto max-w-4xl space-y-3">
            {messages.map((msg, i) => {
              const divider = chatDividerLabel(
                i > 0 ? messages[i - 1] : null,
                msg
              );
              const prev = i > 0 ? messages[i - 1] : null;
              const grouped =
                !!prev &&
                !divider &&
                prev.userId === msg.userId &&
                !msg.replyTo &&
                !msg.mediaUrl &&
                new Date(msg.createdAt).getTime() -
                  new Date(prev.createdAt).getTime() <
                  5 * 60_000;
              return (
                <div key={msg.id}>
                  {divider && <TimeDivider label={divider} />}
                  <MessageBubble
                    msg={msg}
                    isOwn={msg.userId === userId}
                    grouped={grouped}
                    userId={userId}
                    onReply={(m) => setReplyTo(m)}
                    onReact={handleReact}
                    onDelete={handleDeleteMessage}
                    onEdit={handleEditMessage}
                    onMediaRetry={handleMediaRetry}
                  />
                </div>
              );
            })}
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Error banner */}
      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between border-t border-red-500/30 bg-red-500/10 px-4 py-2"
        >
          <p className="text-xs text-red-400">{actionError}</p>
          <button
            type="button"
            onClick={() => setActionError("")}
            className="text-xs font-medium text-red-400 hover:text-red-300"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Reply preview */}
      {replyTo && (
        <div className="mx-auto w-full max-w-4xl px-3 pt-2 sm:px-5">
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-hairline bg-surface px-3.5 py-2">
            <div className="flex min-w-0 items-center gap-2 text-xs text-ink-muted">
              <CornerUpLeft className="h-3.5 w-3.5 shrink-0 text-gossip" aria-hidden="true" />
              <span className="truncate">
                Replying to{" "}
                <span className="font-semibold text-ink-text">
                  {replyTo.username}
                </span>
                : <span>{replyTo.content}</span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              aria-label="Cancel reply"
              className="compact cursor-pointer rounded-full p-1 text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-text"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Floating modern composer pill */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitMessage();
        }}
        className="safe-bottom mx-auto w-full max-w-4xl shrink-0 px-3 pb-3 pt-2 sm:px-5 sm:pb-4"
      >
        <div className="flex items-center gap-1 rounded-full border border-hairline bg-surface px-2 py-1.5 shadow-lg shadow-black/15 transition-colors focus-within:border-gossip/50 focus-within:ring-2 focus-within:ring-gossip/20">
          <MediaPicker
            userId={userId}
            draft={pendingDmMedia}
            onDraftChange={setPendingDmMedia}
          />
          <input
            type="text"
            value={messageInput}
            onChange={(e) => setMessageInput(e.target.value)}
            placeholder={
              pendingDmMedia
                ? "Add a caption…"
                : `Message ${conversation.otherUser.username}…`
            }
            maxLength={2000}
            aria-label="Direct message input"
            className="min-w-0 flex-1 bg-transparent px-2.5 py-2 text-sm text-ink-text placeholder:text-ink-muted outline-none"
          />
          <EmojiPopover
            onInsert={(emoji) => setMessageInput((prev) => prev + emoji)}
          />
          <button
            type="submit"
            disabled={!messageInput.trim() && !pendingDmMedia}
            aria-label="Send message"
            className="compact flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-gradient-to-br from-gossip to-gossip-deep text-white shadow-sm shadow-gossip-deep/30 transition-[opacity,filter] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </form>
    </div>
  );
}
