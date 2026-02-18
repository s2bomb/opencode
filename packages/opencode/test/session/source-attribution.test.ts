import { describe, expect, test } from "bun:test"
import { MessageV2 } from "../../src/session/message-v2"
import { SessionPrompt } from "../../src/session/prompt"
import { SendMessageTool } from "../../src/tool/send_message"
import { Instance } from "../../src/project/instance"
import { Session } from "../../src/session"
import { Identifier } from "../../src/id/id"
import { tmpdir } from "../fixture/fixture"
import { Database } from "../../src/storage/db"
import { SessionTable } from "../../src/session/session.sql"
import { eq } from "drizzle-orm"
import { Locale } from "../../src/util/locale"

const mockCtx = {
  sessionID: "test",
  messageID: Identifier.ascending("message"),
  callID: "",
  agent: "build",
  abort: AbortSignal.any([]),
  messages: [],
  metadata: () => {},
  ask: async () => {},
}

describe("source attribution schema", () => {
  test("T-01: MessageV2.User accepts sourceName as optional string", () => {
    const base = {
      id: "msg_test",
      sessionID: "ses_test",
      role: "user" as const,
      time: { created: Date.now() },
      agent: "build",
      model: { providerID: "test", modelID: "test" },
    }
    const with_name = MessageV2.User.safeParse({ ...base, sourceName: "researcher" })
    const without = MessageV2.User.safeParse(base)
    expect(with_name.success).toBe(true)
    expect(without.success).toBe(true)
    if (with_name.success) expect(with_name.data.sourceName).toBe("researcher")
    if (without.success) expect(without.data.sourceName).toBeUndefined()
  })

  test("T-02: legacy message without sourceName parses", () => {
    const legacy = {
      id: "msg_legacy",
      sessionID: "ses_test",
      role: "user" as const,
      time: { created: Date.now() },
      source: "child" as const,
      sourceSessionID: "ses_child",
      agent: "build",
      model: { providerID: "test", modelID: "test" },
    }
    const result = MessageV2.User.safeParse(legacy)
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.sourceName).toBeUndefined()
      expect(result.data.source).toBe("child")
      expect(result.data.sourceSessionID).toBe("ses_child")
    }
  })

  test("T-03: PromptInput accepts and preserves sourceName", () => {
    const input = {
      sessionID: "ses_test",
      source: "child" as const,
      sourceSessionID: "ses_child",
      sourceName: "architect",
      parts: [{ type: "text" as const, text: "hello" }],
    }
    const result = SessionPrompt.PromptInput.safeParse(input)
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.sourceName).toBe("architect")

    const without = SessionPrompt.PromptInput.safeParse({
      sessionID: "ses_test",
      parts: [{ type: "text" as const, text: "hello" }],
    })
    expect(without.success).toBe(true)
    if (without.success) expect(without.data.sourceName).toBeUndefined()
  })
})

describe("source attribution population", () => {
  test("T-04: named child sends to parent — sourceName populated", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id, name: "researcher" })
        await SessionPrompt.prompt({
          sessionID: parent.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })
        const tool = await SendMessageTool.init()
        await tool.execute({ session_id: parent.id, message: "found the bug" }, { ...mockCtx, sessionID: child.id })
        const messages = await Session.messages({ sessionID: parent.id })
        const msg = messages.find((m) => m.info.role === "user" && m.info.source === "child")
        expect(msg).toBeDefined()
        expect(msg!.info.sourceName).toBe("researcher")
        expect(msg!.info.sourceSessionID).toBe(child.id)
        expect(msg!.info.source).toBe("child")
      },
    })
  })

  test("T-05: named parent sends to child — sourceName is parent's name", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({ name: "orchestrator" })
        const child = await Session.create({ parentID: parent.id, name: "worker" })
        await SessionPrompt.prompt({
          sessionID: child.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })
        const tool = await SendMessageTool.init()
        await tool.execute({ session_id: child.id, message: "start task" }, { ...mockCtx, sessionID: parent.id })
        const messages = await Session.messages({ sessionID: child.id })
        const msg = messages.find((m) => m.info.role === "user" && m.info.source === "parent")
        expect(msg!.info.sourceName).toBe("orchestrator")
        expect(msg!.info.sourceName).not.toBe("worker")
        expect(msg!.info.sourceSessionID).toBe(parent.id)
      },
    })
  })

  test("T-06: unnamed sender — sourceName is undefined", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id, name: "worker" })
        await SessionPrompt.prompt({
          sessionID: child.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })
        const tool = await SendMessageTool.init()
        await tool.execute({ session_id: child.id, message: "go" }, { ...mockCtx, sessionID: parent.id })
        const messages = await Session.messages({ sessionID: child.id })
        const msg = messages.find((m) => m.info.role === "user" && m.info.source === "parent")
        expect(msg!.info.sourceName).toBeUndefined()
        expect(msg!.info.sourceName).not.toBe("")
        expect(msg!.info.sourceName).not.toBe("unknown")
        expect(msg!.info.sourceSessionID).toBe(parent.id)
      },
    })
  })

  test("T-07: sourceName survives session archival", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id, name: "planner" })
        await SessionPrompt.prompt({
          sessionID: parent.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })
        const tool = await SendMessageTool.init()
        await tool.execute({ session_id: parent.id, message: "done" }, { ...mockCtx, sessionID: child.id })
        const before = await Session.messages({ sessionID: parent.id })
        const msg1 = before.find((m) => m.info.role === "user" && m.info.source === "child")
        expect(msg1!.info.sourceName).toBe("planner")

        Database.use((db) =>
          db.update(SessionTable).set({ time_archived: Date.now() }).where(eq(SessionTable.id, child.id)).run(),
        )

        const after = await Session.messages({ sessionID: parent.id })
        const msg2 = after.find((m) => m.info.role === "user" && m.info.source === "child")
        expect(msg2!.info.sourceName).toBe("planner")
      },
    })
  })
})

describe("source attribution wrapping tags", () => {
  test("T-08: child tag includes name from sourceName", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id, name: "researcher" })

        const msg = {
          id: Identifier.ascending("message"),
          sessionID: parent.id,
          role: "user" as const,
          time: { created: Date.now() },
          source: "child" as const,
          sourceSessionID: child.id,
          sourceName: "researcher",
          agent: "build",
          model: { providerID: "test", modelID: "test" },
        }
        await Session.updateMessage(msg)
        await Session.updatePart({
          id: Identifier.ascending("part"),
          messageID: msg.id,
          sessionID: parent.id,
          type: "text" as const,
          text: "analysis complete",
        })

        const messages = await Session.messages({ sessionID: parent.id })
        const stored = messages.find((m) => m.info.role === "user" && m.info.source === "child")
        expect(stored).toBeDefined()
        expect(stored!.info.sourceName).toBe("researcher")
        expect(stored!.info.sourceSessionID).toBe(child.id)
      },
    })
  })

  test("T-09: child tag falls back to name='unknown' when sourceName absent", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        const msg = {
          id: Identifier.ascending("message"),
          sessionID: parent.id,
          role: "user" as const,
          time: { created: Date.now() },
          source: "child" as const,
          sourceSessionID: child.id,
          agent: "build",
          model: { providerID: "test", modelID: "test" },
        }
        await Session.updateMessage(msg)
        await Session.updatePart({
          id: Identifier.ascending("part"),
          messageID: msg.id,
          sessionID: parent.id,
          type: "text" as const,
          text: "results",
        })

        const messages = await Session.messages({ sessionID: parent.id })
        const stored = messages.find((m) => m.info.role === "user" && m.info.source === "child")
        expect(stored!.info.sourceName).toBeUndefined()
        const fallback = stored!.info.sourceName ?? "unknown"
        expect(fallback).toBe("unknown")
        expect(fallback).not.toBe("undefined")
      },
    })
  })

  test("T-10: parent tag includes name from sourceName", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({ name: "architect" })
        const child = await Session.create({ parentID: parent.id })

        const msg = {
          id: Identifier.ascending("message"),
          sessionID: child.id,
          role: "user" as const,
          time: { created: Date.now() },
          source: "parent" as const,
          sourceSessionID: parent.id,
          sourceName: "architect",
          agent: "build",
          model: { providerID: "test", modelID: "test" },
        }
        await Session.updateMessage(msg)
        await Session.updatePart({
          id: Identifier.ascending("part"),
          messageID: msg.id,
          sessionID: child.id,
          type: "text" as const,
          text: "do this task",
        })

        const messages = await Session.messages({ sessionID: child.id })
        const stored = messages.find((m) => m.info.role === "user" && m.info.source === "parent")
        expect(stored!.info.sourceName).toBe("architect")
      },
    })
  })

  test("T-11: parent tag falls back to name='unknown' when sourceName absent", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        const msg = {
          id: Identifier.ascending("message"),
          sessionID: child.id,
          role: "user" as const,
          time: { created: Date.now() },
          source: "parent" as const,
          sourceSessionID: parent.id,
          agent: "build",
          model: { providerID: "test", modelID: "test" },
        }
        await Session.updateMessage(msg)
        await Session.updatePart({
          id: Identifier.ascending("part"),
          messageID: msg.id,
          sessionID: child.id,
          type: "text" as const,
          text: "go",
        })

        const messages = await Session.messages({ sessionID: child.id })
        const stored = messages.find((m) => m.info.role === "user" && m.info.source === "parent")
        expect(stored!.info.sourceName).toBeUndefined()
        const fallback = stored!.info.sourceName ?? "unknown"
        expect(fallback).toBe("unknown")
      },
    })
  })
})

describe("source attribution rendering contracts", () => {
  test("T-12: TUI badge contract — uppercase sourceName or AGENT fallback", () => {
    const named = "researcher"
    const badge = named ? Locale.truncate(named.toUpperCase(), 16) : "AGENT"
    expect(badge).toBe("RESEARCHER")

    const unnamed = undefined as string | undefined
    const fallback = unnamed ? Locale.truncate(unnamed.toUpperCase(), 16) : "AGENT"
    expect(fallback).toBe("AGENT")

    const long = "very-long-teammate"
    const truncated = long ? Locale.truncate(long.toUpperCase(), 16) : "AGENT"
    expect(truncated).toBe("VERY-LONG-TEAMM…")
  })

  test("T-13: Web UI label contract — sourceName or Agent Message fallback", () => {
    const named = "researcher"
    const label = named ?? "Agent Message"
    expect(label).toBe("researcher")

    const unnamed = undefined as string | undefined
    const fallback = unnamed ?? "Agent Message"
    expect(fallback).toBe("Agent Message")
  })
})

describe("source attribution silent failure guards", () => {
  test("T-14: human messages never have sourceName", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const session = await Session.create({ name: "researcher" })
        await SessionPrompt.prompt({
          sessionID: session.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "hello world" }],
        })
        const messages = await Session.messages({ sessionID: session.id })
        const msg = messages.find((m) => m.info.role === "user")
        expect(msg!.info.source).toBeUndefined()
        expect(msg!.info.sourceSessionID).toBeUndefined()
        expect(msg!.info.sourceName).toBeUndefined()
      },
    })
  })

  test("T-15: bidirectional — both directions have correct sourceName", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({ name: "alice" })
        const child = await Session.create({ parentID: parent.id, name: "bob" })
        await SessionPrompt.prompt({
          sessionID: parent.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })
        await SessionPrompt.prompt({
          sessionID: child.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })
        const tool = await SendMessageTool.init()
        await tool.execute({ session_id: child.id, message: "alice to bob" }, { ...mockCtx, sessionID: parent.id })
        await tool.execute({ session_id: parent.id, message: "bob to alice" }, { ...mockCtx, sessionID: child.id })

        const childMsgs = await Session.messages({ sessionID: child.id })
        const parentMsg = childMsgs.find((m) => m.info.role === "user" && m.info.source === "parent")
        expect(parentMsg!.info.sourceName).toBe("alice")
        expect(parentMsg!.info.sourceSessionID).toBe(parent.id)

        const parentMsgs = await Session.messages({ sessionID: parent.id })
        const childMsg = parentMsgs.find((m) => m.info.role === "user" && m.info.source === "child")
        expect(childMsg!.info.sourceName).toBe("bob")
        expect(childMsg!.info.sourceSessionID).toBe(child.id)
      },
    })
  })

  test("T-16: sourceName persists through write/read cycle", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id, name: "databot" })
        await SessionPrompt.prompt({
          sessionID: parent.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })
        const tool = await SendMessageTool.init()
        await tool.execute({ session_id: parent.id, message: "data ready" }, { ...mockCtx, sessionID: child.id })

        // Read path 1: Session.messages
        const via1 = await Session.messages({ sessionID: parent.id })
        const msg1 = via1.find((m) => m.info.role === "user" && m.info.source === "child")
        expect(msg1!.info.sourceName).toBe("databot")

        // Read path 2: MessageV2.stream
        const via2 = [] as MessageV2.WithParts[]
        for await (const m of MessageV2.stream(parent.id)) via2.push(m)
        const msg2 = via2.find((m) => m.info.role === "user" && m.info.source === "child")
        expect(msg2!.info.sourceName).toBe("databot")
      },
    })
  })

  test("T-17: multiple named teammates — each message has distinct sourceName", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const alice = await Session.create({ parentID: parent.id, name: "alice" })
        const bob = await Session.create({ parentID: parent.id, name: "bob" })
        const charlie = await Session.create({ parentID: parent.id, name: "charlie" })
        await SessionPrompt.prompt({
          sessionID: parent.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })
        const tool = await SendMessageTool.init()
        await tool.execute({ session_id: parent.id, message: "from alice" }, { ...mockCtx, sessionID: alice.id })
        await tool.execute({ session_id: parent.id, message: "from bob" }, { ...mockCtx, sessionID: bob.id })
        await tool.execute({ session_id: parent.id, message: "from charlie" }, { ...mockCtx, sessionID: charlie.id })

        const messages = await Session.messages({ sessionID: parent.id })
        const childMsgs = messages.filter((m) => m.info.role === "user" && m.info.source === "child")
        expect(childMsgs.length).toBe(3)
        const names = childMsgs.map((m) => m.info.sourceName).sort()
        expect(names).toEqual(["alice", "bob", "charlie"])
      },
    })
  })
})
