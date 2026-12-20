"use client";

import {
  LogOut,
  MessageCircle,
  MessageSquarePlus,
  Moon,
  Plus,
  Search,
  Shield,
  Sun,
  Users,
  X,
} from "lucide-react";
import { logoutAction } from "@/lib/actions/auth";
import { groupColor } from "@/lib/group-color";
import { formatRelativeTime } from "@/lib/relative-time";
import type { Theme } from "@/lib/theme";
import type { SidebarConversation } from "@/lib/types";

export function UnifiedSidebar({
  username,
  theme,
  onToggleTheme,
  conversations,
  selectedId,
  selectedKind,
  onSelectConversation,
  sidebarOpen,
  onCloseSidebar,
  onShowCreate,
  onShowJoin,
  onShowNewDm,
  searchQuery,
  onSearchChange,
}: {
  username: string;
  theme: Theme;
  onToggleTheme: () => void;
  conversations: SidebarConversation[];
  selectedId: string | null;
  selectedKind: "dm" | "group" | null;
  onSelectConversation: (id: string, kind: "dm" | "group") => void;
  sidebarOpen: boolean;
  onCloseSidebar: () => void;
  onShowCreate: () => void;
  onShowJoin: () => void;
  onShowNewDm?: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
}) {
  return (
    <aside
      aria-label="Conversations"
      className={`fixed inset-y-0 left-0 z-50 flex w-[300px] max-w-[85vw] flex-col border-r border-hairline bg-surface transition-transform duration-200 md:static md:z-auto md:w-80 md:translate-x-0 ${
        sidebarOpen ? "translate-x-0" : "-translate-x-full"
      }`}
    >
      {/* Brand header */}
      <div className="safe-top flex items-center justify-between px-4 pb-3 pt-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-gossip to-gossip-deep text-white shadow-sm shadow-gossip-deep/30">
            <MessageCircle className="h-5 w-5" aria-hidden="true" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-ink-text">
            Chismisa
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="compact flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-text"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={onCloseSidebar}
            aria-label="Close menu"
            title="Close menu"
            className="compact flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-text md:hidden"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Modern pill search bar */}
      <div className="px-3.5 pb-2.5">
        <div className="flex items-center gap-2 rounded-full border border-hairline bg-ink/70 px-3.5 py-2 transition-colors focus-within:border-gossip/60 focus-within:ring-2 focus-within:ring-gossip/20">
          <Search className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search chats…"
            aria-label="Search conversations"
            className="min-w-0 flex-1 bg-transparent text-sm text-ink-text outline-none placeholder:text-ink-muted"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
              className="compact cursor-pointer rounded-full p-0.5 text-ink-muted transition-colors hover:text-ink-text"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Quick actions row: New Group, Join, New DM */}
      <div className="grid grid-cols-3 gap-1.5 px-3.5 pb-3">
        <button
          type="button"
          onClick={() => {
            onShowCreate();
            onCloseSidebar();
          }}
          className="compact flex cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-gossip-deep px-2.5 py-2 text-xs font-semibold text-white shadow-sm shadow-gossip-deep/20 transition-colors hover:bg-gossip"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>New</span>
        </button>
        <button
          type="button"
          onClick={() => {
            onShowJoin();
            onCloseSidebar();
          }}
          className="compact flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-hairline bg-surface-raised/60 px-2.5 py-2 text-xs font-semibold text-ink-text transition-colors hover:bg-surface-raised"
        >
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Join</span>
        </button>
        {onShowNewDm && (
          <button
            type="button"
            onClick={() => {
              onShowNewDm();
              onCloseSidebar();
            }}
            className="compact flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-hairline bg-surface-raised/60 px-2.5 py-2 text-xs font-semibold text-ink-text transition-colors hover:bg-surface-raised"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>DM</span>
          </button>
        )}
      </div>

      {/* Conversation list */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-2">
        {conversations.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-raised text-ink-muted">
              <MessageCircle className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-ink-text">
              {searchQuery ? "No matching chats" : "No conversations yet"}
            </p>
            <p className="mt-1 text-xs text-ink-muted">
              {searchQuery
                ? "Try a different group or username."
                : "Create a group or start a direct message."}
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            {conversations.map((conv) => {
              const isSelected =
                selectedId === conv.id && selectedKind === conv.kind;
              const hasUnread = conv.unreadCount > 0 && !isSelected;
              const preview =
                conv.kind === "group"
                  ? conv.lastMessage ||
                    `${conv.memberCount} member${conv.memberCount === 1 ? "" : "s"}`
                  : conv.lastMessage || "Start chatting";

              return (
                <button
                  key={`${conv.kind}-${conv.id}`}
                  type="button"
                  onClick={() => onSelectConversation(conv.id, conv.kind)}
                  className={`group relative flex w-full cursor-pointer items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors ${
                    isSelected
                      ? "bg-gossip/15 text-ink-text ring-1 ring-inset ring-gossip/30"
                      : "text-ink-text hover:bg-surface-raised/70"
                  }`}
                >
                  <div className="relative shrink-0">
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${groupColor(
                        conv.name
                      )} shadow-sm`}
                    >
                      <span className="text-sm font-bold text-white">
                        {conv.avatar}
                      </span>
                    </div>
                    {conv.kind === "dm" && conv.online && (
                      <span
                        aria-label="Online"
                        className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-surface bg-emerald-500"
                      />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p
                        className={`truncate text-sm ${
                          hasUnread || isSelected ? "font-semibold" : "font-medium"
                        }`}
                      >
                        {conv.name}
                        {conv.kind === "group" && conv.isOwner && (
                          <span className="ml-1.5 inline-block rounded-md bg-ink/60 px-1.5 py-0.5 align-middle text-[10px] font-medium text-ink-muted">
                            Owner
                          </span>
                        )}
                      </p>
                      <span
                        className={`shrink-0 text-[11px] tabular-nums ${
                          hasUnread
                            ? "font-semibold text-gossip"
                            : "text-ink-muted"
                        }`}
                      >
                        {formatRelativeTime(conv.lastActivity)}
                      </span>
                    </div>

                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <p
                        className={`truncate text-xs ${
                          hasUnread
                            ? "font-medium text-ink-text"
                            : "text-ink-muted"
                        }`}
                      >
                        {preview}
                      </p>
                      {hasUnread && (
                        <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-gossip-deep px-1.5 text-[10px] font-bold tabular-nums text-white">
                          {conv.unreadCount > 99 ? "99+" : conv.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom user profile & quick utility dock */}
      <div className="safe-bottom flex items-center justify-between gap-2 border-t border-hairline bg-surface/90 px-3.5 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="relative shrink-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-gossip to-gossip-deep text-xs font-bold text-white">
              {username.charAt(0).toUpperCase()}
            </div>
            <span
              aria-hidden
              className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-surface bg-emerald-500"
            />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-ink-text">
              {username}
            </p>
            <p className="text-[11px] text-ink-muted">Active now</p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <a
            href="/admin"
            aria-label="Admin console"
            title="Admin console"
            className="compact flex h-8 w-8 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-text"
          >
            <Shield className="h-4 w-4" aria-hidden="true" />
          </a>
          <form action={logoutAction}>
            <button
              type="submit"
              aria-label="Log out"
              title="Log out"
              className="compact flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-red-500/15 hover:text-red-400"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </div>
      </div>
    </aside>
  );
}
