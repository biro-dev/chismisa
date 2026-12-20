import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => ({
  user: {
    count: vi.fn(),
  },
  group: {
    count: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    delete: vi.fn(),
  },
  message: {
    count: vi.fn(),
  },
  directMessage: {
    count: vi.fn(),
  },
  conversation: {
    count: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
  },
  groupMember: {
    delete: vi.fn(),
  },
}));

const rateLimitMock = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
}));

const cookieJar = vi.hoisted(() => new Map<string, string>());

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => {
      const value = cookieJar.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
    set: (name: string, value: string) => {
      cookieJar.set(name, value);
    },
    delete: (name: string) => {
      cookieJar.delete(name);
    },
  })),
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/rate-limit", () => rateLimitMock);

import {
  ADMIN_COOKIE,
  setAdminCookie,
  verifyAdminSecret,
} from "@/lib/admin-auth";
import {
  deleteGroupAction,
  getAdminStats,
  getDmConversationsAction,
  getDmMessagesAction,
  getGroupMembersAction,
  getGroupMessagesAction,
  removeMemberAction,
} from "@/lib/actions/admin";

const SECRET = "master-secret-123";

beforeEach(async () => {
  vi.clearAllMocks();
  cookieJar.clear();
  vi.stubEnv("ADMIN_SECRET", SECRET);
  rateLimitMock.checkRateLimit.mockResolvedValue(null);
  await setAdminCookie();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("verifyAdminSecret and cookie authorization", () => {
  it("verifies ADMIN_SECRET in constant time", () => {
    expect(verifyAdminSecret(SECRET)).toBe(true);
    expect(verifyAdminSecret("x".repeat(SECRET.length))).toBe(false);
    expect(verifyAdminSecret("short")).toBe(false);
    vi.stubEnv("ADMIN_SECRET", "");
    expect(verifyAdminSecret("")).toBe(false);
  });

  it("stores a signed JWT in the cookie rather than the raw secret", () => {
    const cookieVal = cookieJar.get(ADMIN_COOKIE);
    expect(cookieVal).toBeTruthy();
    expect(cookieVal).not.toBe(SECRET);
    expect(cookieVal!.split(".")).toHaveLength(3);
  });

  it("rejects actions when the admin cookie is missing or invalid", async () => {
    cookieJar.set(ADMIN_COOKIE, "not-a-valid-jwt");
    expect(await getAdminStats()).toBeNull();
    expect(await deleteGroupAction("group_1")).toEqual({
      error: "Unauthorized.",
    });
    expect(await getGroupMembersAction("group_1")).toBeNull();
    expect(await removeMemberAction("group_1", "user_2")).toEqual({
      error: "Unauthorized.",
    });
    expect(await getGroupMessagesAction("group_1")).toBeNull();
    // No action should have touched the database
    expect(dbMock.group.delete).not.toHaveBeenCalled();
    expect(dbMock.group.findUnique).not.toHaveBeenCalled();
    expect(dbMock.groupMember.delete).not.toHaveBeenCalled();
  });

  it("locks everything out when ADMIN_SECRET is unset", async () => {
    vi.stubEnv("ADMIN_SECRET", "");
    expect(await getAdminStats()).toBeNull();
    expect(await deleteGroupAction("group_1")).toEqual({
      error: "Unauthorized.",
    });
  });
});

describe("getAdminStats", () => {
  it("returns counts and mapped group fields", async () => {
    dbMock.user.count.mockResolvedValue(12);
    dbMock.group.count.mockResolvedValue(3);
    dbMock.message.count.mockResolvedValue(456);
    dbMock.directMessage.count.mockResolvedValue(789);
    dbMock.conversation.count.mockResolvedValue(21);
    dbMock.group.findMany.mockResolvedValue([
      {
        id: "group_1",
        name: "Tambayan",
        code: "CHISMIS-ABC123",
        createdAt: new Date("2026-01-01T00:00:00Z"),
        owner: { username: "chismosa" },
        _count: { members: 5, messages: 100 },
      },
    ]);

    const stats = await getAdminStats();
    expect(stats).toEqual({
      userCount: 12,
      groupCount: 3,
      messageCount: 456,
      dmCount: 789,
      conversationCount: 21,
      groups: [
        {
          id: "group_1",
          name: "Tambayan",
          code: "CHISMIS-ABC123",
          ownerUsername: "chismosa",
          memberCount: 5,
          messageCount: 100,
          createdAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    });
  });
});

describe("deleteGroupAction", () => {
  it("deletes the group when authorized", async () => {
    dbMock.group.delete.mockResolvedValue({ id: "group_1" });

    expect(await deleteGroupAction("group_1")).toEqual({ success: true });
    expect(dbMock.group.delete).toHaveBeenCalledWith({
      where: { id: "group_1" },
    });
  });
});

describe("getGroupMembersAction", () => {
  it("returns the owner separately and filters them out of members", async () => {
    dbMock.group.findUnique.mockResolvedValue({
      id: "group_1",
      name: "Tambayan",
      ownerId: "user_1",
      owner: { id: "user_1", username: "chismosa" },
      members: [
        {
          userId: "user_1",
          joinedAt: new Date("2026-01-01T00:00:00Z"),
          user: { id: "user_1", username: "chismosa", createdAt: new Date() },
        },
        {
          userId: "user_2",
          joinedAt: new Date("2026-01-02T00:00:00Z"),
          user: { id: "user_2", username: "marites", createdAt: new Date() },
        },
      ],
    });

    const result = await getGroupMembersAction("group_1");
    expect(result!.owner).toEqual({ id: "user_1", username: "chismosa" });
    expect(result!.members).toEqual([
      {
        id: "user_2",
        username: "marites",
        joinedAt: "2026-01-02T00:00:00.000Z",
      },
    ]);
  });

  it("returns null for a missing group", async () => {
    dbMock.group.findUnique.mockResolvedValue(null);
    expect(await getGroupMembersAction("nope")).toBeNull();
  });
});

describe("removeMemberAction", () => {
  it("rejects removing the group owner", async () => {
    dbMock.group.findUnique.mockResolvedValue({ ownerId: "user_1" });

    expect(await removeMemberAction("group_1", "user_1")).toEqual({
      error: "Cannot remove the group owner.",
    });
    expect(dbMock.groupMember.delete).not.toHaveBeenCalled();
  });

  it("reports a missing group", async () => {
    dbMock.group.findUnique.mockResolvedValue(null);

    expect(await removeMemberAction("nope", "user_2")).toEqual({
      error: "Group not found.",
    });
  });

  it("deletes the membership via the composite key", async () => {
    dbMock.group.findUnique.mockResolvedValue({ ownerId: "user_1" });

    expect(await removeMemberAction("group_1", "user_2")).toEqual({
      success: true,
    });
    expect(dbMock.groupMember.delete).toHaveBeenCalledWith({
      where: { userId_groupId: { userId: "user_2", groupId: "group_1" } },
    });
  });

  it("maps Prisma P2025 to a friendly error", async () => {
    dbMock.group.findUnique.mockResolvedValue({ ownerId: "user_1" });
    dbMock.groupMember.delete.mockRejectedValue({ code: "P2025" });

    expect(await removeMemberAction("group_1", "user_2")).toEqual({
      error: "This user is not a member of the group.",
    });
  });

  it("returns a generic error for unexpected failures", async () => {
    dbMock.group.findUnique.mockResolvedValue({ ownerId: "user_1" });
    dbMock.groupMember.delete.mockRejectedValue(new Error("db down"));

    expect(await removeMemberAction("group_1", "user_2")).toEqual({
      error: "Failed to remove member.",
    });
  });
});

describe("getGroupMessagesAction", () => {
  const messages = [
    {
      id: "msg_1",
      content: "hello",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      user: { id: "user_2", username: "marites" },
      replyTo: null,
      reactions: [],
    },
    {
      id: "msg_2",
      content: "reply",
      createdAt: new Date("2026-01-01T00:01:00Z"),
      user: { id: "user_1", username: "chismosa" },
      replyTo: {
        id: "msg_1",
        content: "hello",
        user: { username: "marites" },
      },
      reactions: [
        { id: "r1", emoji: "❤️", userId: "user_2", user: { id: "user_2", username: "marites" } },
      ],
    },
  ];

  function mockGroup() {
    dbMock.group.findUnique.mockResolvedValue({
      id: "group_1",
      name: "Tambayan",
      owner: { username: "chismosa" },
      messages,
    });
  }

  it("maps messages with reply and reaction data", async () => {
    mockGroup();

    const result = await getGroupMessagesAction("group_1");
    expect(result!.ownerUsername).toBe("chismosa");
    expect(result!.messages).toHaveLength(2);
    expect(result!.messages[0].replyTo).toBeNull();
    expect(result!.messages[1]).toMatchObject({
      id: "msg_2",
      replyTo: { id: "msg_1", content: "hello", username: "marites" },
      reactions: [{ emoji: "❤️", username: "marites" }],
    });
    // Dates must be serialized as ISO strings
    expect(result!.messages[0].createdAt).toBe("2026-01-01T00:00:00.000Z");
  });

  it("passes the since filter as a createdAt cursor", async () => {
    mockGroup();
    const since = "2026-01-01T00:00:00.000Z";

    await getGroupMessagesAction("group_1", since);

    const call = dbMock.group.findUnique.mock.calls[0][0];
    expect(call.include.messages.where).toEqual({
      createdAt: { gt: new Date(since) },
    });
  });

  it("omits the where clause when since is not provided", async () => {
    mockGroup();

    await getGroupMessagesAction("group_1");

    const call = dbMock.group.findUnique.mock.calls[0][0];
    expect(call.include.messages.where).toEqual({});
  });

  it("returns null for a missing group", async () => {
    dbMock.group.findUnique.mockResolvedValue(null);
    expect(await getGroupMessagesAction("nope")).toBeNull();
  });
});

describe("getDmConversationsAction", () => {
  it("rejects an unauthorized request", async () => {
    cookieJar.clear();
    expect(await getDmConversationsAction()).toBeNull();
    expect(dbMock.conversation.findMany).not.toHaveBeenCalled();
  });

  it("lists conversations with members, counts and previews, newest activity first", async () => {
    dbMock.conversation.findMany.mockResolvedValue([
      {
        id: "conv_1",
        createdAt: new Date("2026-01-01T00:00:00Z"),
        members: [
          { user: { id: "user_1", username: "chismosa" } },
          { user: { id: "user_2", username: "marites" } },
        ],
        _count: { messages: 2 },
        messages: [
          {
            content: "hello there",
            createdAt: new Date("2026-01-01T00:01:00Z"),
            senderId: "user_2",
            deletedAt: null,
          },
        ],
      },
      {
        id: "conv_2",
        createdAt: new Date("2026-01-02T00:00:00Z"),
        members: [
          { user: { id: "user_3", username: "maria" } },
          { user: { id: "user_4", username: "juan" } },
        ],
        _count: { messages: 0 },
        messages: [],
      },
    ]);

    const result = await getDmConversationsAction();
    expect(result!.map((c) => c.id)).toEqual(["conv_2", "conv_1"]);

    expect(result![0]).toMatchObject({
      id: "conv_2",
      members: [
        { id: "user_3", username: "maria" },
        { id: "user_4", username: "juan" },
      ],
      messageCount: 0,
      lastMessage: null,
    });
    expect(result![1]).toMatchObject({
      id: "conv_1",
      messageCount: 2,
      lastMessage: {
        content: "hello there",
        createdAt: "2026-01-01T00:01:00.000Z",
        senderId: "user_2",
      },
    });
  });

  it("hides unsent message content in previews", async () => {
    dbMock.conversation.findMany.mockResolvedValue([
      {
        id: "conv_1",
        createdAt: new Date("2026-01-01T00:00:00Z"),
        members: [
          { user: { id: "user_1", username: "chismosa" } },
          { user: { id: "user_2", username: "marites" } },
        ],
        _count: { messages: 1 },
        messages: [
          {
            content: "",
            createdAt: new Date("2026-01-01T00:01:00Z"),
            senderId: "user_1",
            deletedAt: new Date("2026-01-01T00:02:00Z"),
          },
        ],
      },
    ]);

    const result = await getDmConversationsAction();
    expect(result![0].lastMessage!.content).toBe("Message unsent");
  });
});

describe("getDmMessagesAction", () => {
  const messages = [
    {
      id: "dmsg_1",
      content: "hello",
      senderId: "user_2",
      deletedAt: null,
      createdAt: new Date("2026-01-01T00:00:00Z"),
      sender: { id: "user_2", username: "marites" },
      replyTo: null,
      reactions: [],
    },
    {
      id: "dmsg_2",
      content: "hi back",
      senderId: "user_1",
      deletedAt: null,
      createdAt: new Date("2026-01-01T00:01:00Z"),
      sender: { id: "user_1", username: "chismosa" },
      replyTo: {
        id: "dmsg_1",
        content: "hello",
        sender: { username: "marites" },
      },
      reactions: [
        {
          id: "r1",
          emoji: "❤️",
          userId: "user_2",
          user: { id: "user_2", username: "marites" },
        },
      ],
    },
  ];

  function mockConversation() {
    dbMock.conversation.findUnique.mockResolvedValue({
      id: "conv_1",
      members: [
        { user: { id: "user_1", username: "chismosa" } },
        { user: { id: "user_2", username: "marites" } },
      ],
      messages,
    });
  }

  it("rejects an unauthorized request", async () => {
    cookieJar.clear();
    expect(await getDmMessagesAction("conv_1")).toBeNull();
    expect(dbMock.conversation.findUnique).not.toHaveBeenCalled();
  });

  it("maps messages with members, replies and reactions", async () => {
    mockConversation();

    const result = await getDmMessagesAction("conv_1");
    expect(result!.id).toBe("conv_1");
    expect(result!.members).toEqual([
      { id: "user_1", username: "chismosa" },
      { id: "user_2", username: "marites" },
    ]);
    expect(result!.messages[0]).toMatchObject({
      id: "dmsg_1",
      username: "marites",
      replyTo: null,
    });
    expect(result!.messages[1]).toMatchObject({
      id: "dmsg_2",
      username: "chismosa",
      replyTo: { id: "dmsg_1", content: "hello", username: "marites" },
      reactions: [{ emoji: "❤️", username: "marites" }],
    });
    expect(result!.messages[0].createdAt).toBe("2026-01-01T00:00:00.000Z");
  });

  it("passes the since filter as a createdAt cursor", async () => {
    mockConversation();
    const since = "2026-01-01T00:00:00.000Z";

    await getDmMessagesAction("conv_1", since);

    const call = dbMock.conversation.findUnique.mock.calls[0][0];
    expect(call.include.messages.where).toEqual({
      createdAt: { gt: new Date(since) },
    });
  });

  it("omits the where clause when since is not provided", async () => {
    mockConversation();

    await getDmMessagesAction("conv_1");

    const call = dbMock.conversation.findUnique.mock.calls[0][0];
    expect(call.include.messages.where).toEqual({});
  });

  it("returns null for a missing conversation", async () => {
    dbMock.conversation.findUnique.mockResolvedValue(null);
    expect(await getDmMessagesAction("nope")).toBeNull();
  });
});
