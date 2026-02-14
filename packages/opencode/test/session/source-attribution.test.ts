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
        const msg1 = before.find((m) => m.info.source === "child")
        expect(msg1!.info.sourceName).toBe("planner")

        Database.use((db) =>
          db.update(SessionTable).set({ time_archived: Date.now() }).where(eq(SessionTable.id, child.id)).run(),
        )

        const after = await Session.messages({ sessionID: parent.id })
        const msg2 = after.find((m) => m.info.source === "child")
        expect(msg2!.info.sourceName).toBe("planner")
      },
    })
  })
})
