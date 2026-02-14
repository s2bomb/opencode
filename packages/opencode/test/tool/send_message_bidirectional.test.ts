import { describe, expect, test } from "bun:test"
import { SendMessageTool } from "../../src/tool/send_message"
import { Instance } from "../../src/project/instance"
import { Session } from "../../src/session"
import { SessionPrompt } from "../../src/session/prompt"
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

describe("send_message bidirectional messaging", () => {
  // Group 2: Core Happy Path

  test("T-01: Child→parent message injects with source: child", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        // Seed parent with initial message
        await SessionPrompt.prompt({
          sessionID: parent.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial parent message" }],
        })

        const tool = await SendMessageTool.init()
        await tool.execute(
          {
            session_id: parent.id,
            message: "hello from child",
          },
          {
            ...mockCtx,
            sessionID: child.id,
          },
        )

        // Read parent messages
        const messages = await Session.messages({ sessionID: parent.id })
        const childMessage = messages.find((m) => m.info.role === "user" && m.info.source === "child")

        expect(childMessage).toBeDefined()
        expect(childMessage?.info.source).toBe("child")

        const textPart = childMessage?.parts.find((p) => p.type === "text")
        expect(textPart?.type).toBe("text")
        if (textPart?.type === "text") {
          expect(textPart.text).toBe("hello from child")
        }
      },
    })
  })

  test("T-02: Child→parent message includes sourceSessionID", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        await SessionPrompt.prompt({
          sessionID: parent.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })

        const tool = await SendMessageTool.init()
        await tool.execute(
          {
            session_id: parent.id,
            message: "hello from child",
          },
          {
            ...mockCtx,
            sessionID: child.id,
          },
        )

        const messages = await Session.messages({ sessionID: parent.id })
        const childMessage = messages.find((m) => m.info.role === "user" && m.info.source === "child")

        expect(childMessage?.info.sourceSessionID).toBe(child.id)
        expect(childMessage?.info.sourceSessionID).not.toBe(parent.id)
      },
    })
  })

  test("T-03: Child→parent returns success with title and preview", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        await SessionPrompt.prompt({
          sessionID: parent.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })

        const tool = await SendMessageTool.init()
        const result = await tool.execute(
          {
            session_id: parent.id,
            message: "hello from child",
          },
          {
            ...mockCtx,
            sessionID: child.id,
          },
        )

        expect(result.title).toContain(parent.title)
        expect(result.output).toContain("hello from child")
        expect(result.output).toContain(parent.id)
        expect(result.metadata.sessionId).toBe(parent.id)
        expect(result.metadata.messageId).toBeDefined()
      },
    })
  })

  test("T-04: Parent→child message includes sourceSessionID (new field, existing direction)", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        await SessionPrompt.prompt({
          sessionID: child.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })

        const tool = await SendMessageTool.init()
        await tool.execute(
          {
            session_id: child.id,
            message: "hello from parent",
          },
          {
            ...mockCtx,
            sessionID: parent.id,
          },
        )

        const messages = await Session.messages({ sessionID: child.id })
        const parentMessage = messages.find((m) => m.info.role === "user" && m.info.source === "parent")

        expect(parentMessage?.info.source).toBe("parent")
        expect(parentMessage?.info.sourceSessionID).toBe(parent.id)
        expect(parentMessage?.info.sourceSessionID).not.toBe(child.id)
      },
    })
  })

  test("T-21: Parent→child behavior unchanged (regression guard)", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        await SessionPrompt.prompt({
          sessionID: child.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })

        const tool = await SendMessageTool.init()
        const result = await tool.execute(
          {
            session_id: child.id,
            message: "parent to child",
          },
          {
            ...mockCtx,
            sessionID: parent.id,
          },
        )

        expect(result).toBeDefined()
        const messages = await Session.messages({ sessionID: child.id })
        const parentMessage = messages.find((m) => m.info.role === "user" && m.info.source === "parent")

        expect(parentMessage?.info.source).toBe("parent")
        expect(parentMessage?.info.sourceSessionID).toBe(parent.id)

        const textPart = parentMessage?.parts.find((p) => p.type === "text")
        if (textPart?.type === "text") {
          expect(textPart.text).toBe("parent to child")
        }
      },
    })
  })

  // Group 3: Bidirectional

  test("T-05: Nested agent messages both parent and child in same test", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const grandparent = await Session.create({})
        const parent = await Session.create({ parentID: grandparent.id })
        const child = await Session.create({ parentID: parent.id })

        await SessionPrompt.prompt({
          sessionID: grandparent.id,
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

        // Parent → child
        await tool.execute({ session_id: child.id, message: "parent to child" }, { ...mockCtx, sessionID: parent.id })

        // Parent → grandparent
        await tool.execute(
          { session_id: grandparent.id, message: "parent to grandparent" },
          { ...mockCtx, sessionID: parent.id },
        )

        // Verify child received parent message
        const childMessages = await Session.messages({ sessionID: child.id })
        const childMsg = childMessages.find((m) => m.info.source === "parent" && m.info.sourceSessionID === parent.id)
        expect(childMsg).toBeDefined()

        // Verify grandparent received child message
        const grandparentMessages = await Session.messages({ sessionID: grandparent.id })
        const grandparentMsg = grandparentMessages.find(
          (m) => m.info.source === "child" && m.info.sourceSessionID === parent.id,
        )
        expect(grandparentMsg).toBeDefined()
      },
    })
  })

  // Group 4: Error Path

  test("T-06: Unrelated sessions rejected with clear error", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const session1 = await Session.create({})
        const session2 = await Session.create({})

        const tool = await SendMessageTool.init()
        await expect(
          tool.execute({ session_id: session2.id, message: "test" }, { ...mockCtx, sessionID: session1.id }),
        ).rejects.toThrow("not your parent or child")

        // Verify no message was injected
        const messages = await Session.messages({ sessionID: session2.id })
        const injectedMessage = messages.find((m) => m.info.role === "user")
        expect(injectedMessage).toBeUndefined()
      },
    })
  })

  test("T-10: Nonexistent session rejected with clear error", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const nonexistentID = Identifier.ascending("session")

        const tool = await SendMessageTool.init()
        await expect(
          tool.execute({ session_id: nonexistentID, message: "test" }, { ...mockCtx, sessionID: parent.id }),
        ).rejects.toThrow("not found")
      },
    })
  })

  test("T-11: Archived session rejected with clear error", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        // Archive child session
        Database.use((db) =>
          db.update(SessionTable).set({ time_archived: Date.now() }).where(eq(SessionTable.id, child.id)).run(),
        )

        const tool = await SendMessageTool.init()
        await expect(
          tool.execute({ session_id: child.id, message: "test" }, { ...mockCtx, sessionID: parent.id }),
        ).rejects.toThrow("archived")
      },
    })
  })

  test("T-12: Self-messaging blocked with clear error", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const session = await Session.create({})

        const tool = await SendMessageTool.init()
        await expect(
          tool.execute({ session_id: session.id, message: "talking to myself" }, { ...mockCtx, sessionID: session.id }),
        ).rejects.toThrow("Cannot send a message to your own session")
      },
    })
  })

  test("T-15: Grandchild messaging blocked (not immediate relationship)", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const grandparent = await Session.create({})
        const parent = await Session.create({ parentID: grandparent.id })
        const child = await Session.create({ parentID: parent.id })

        const tool = await SendMessageTool.init()
        await expect(
          tool.execute({ session_id: child.id, message: "test" }, { ...mockCtx, sessionID: grandparent.id }),
        ).rejects.toThrow("not your parent or child")
      },
    })
  })

  test("T-17: Root session attempting child→parent messaging fails gracefully", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const root = await Session.create({})
        const other = await Session.create({})

        const tool = await SendMessageTool.init()
        await expect(
          tool.execute({ session_id: other.id, message: "test" }, { ...mockCtx, sessionID: root.id }),
        ).rejects.toThrow("not your parent or child")
      },
    })
  })

  // Group 6: Integration and Silent Failure Guards

  test("T-13: Message persisted before tool returns (noReply guarantee)", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        await SessionPrompt.prompt({
          sessionID: child.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })

        const tool = await SendMessageTool.init()
        await tool.execute({ session_id: child.id, message: "persisted message" }, { ...mockCtx, sessionID: parent.id })

        // Immediately read (no delay)
        const messages = await Session.messages({ sessionID: child.id })
        const parentMessage = messages.find((m) => m.info.role === "user" && m.info.source === "parent")

        expect(parentMessage).toBeDefined()
        const textPart = parentMessage?.parts.find((p) => p.type === "text")
        if (textPart?.type === "text") {
          expect(textPart.text).toBe("persisted message")
        }
      },
    })
  })

  test("T-14: Concurrent sends to same child succeed without race", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        await SessionPrompt.prompt({
          sessionID: child.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })

        const tool = await SendMessageTool.init()
        await Promise.all([
          tool.execute({ session_id: child.id, message: "concurrent 1" }, { ...mockCtx, sessionID: parent.id }),
          tool.execute({ session_id: child.id, message: "concurrent 2" }, { ...mockCtx, sessionID: parent.id }),
          tool.execute({ session_id: child.id, message: "concurrent 3" }, { ...mockCtx, sessionID: parent.id }),
        ])

        const messages = await Session.messages({ sessionID: child.id })
        const parentMessages = messages.filter((m) => m.info.role === "user" && m.info.source === "parent")

        expect(parentMessages.length).toBe(3)

        const texts = parentMessages
          .flatMap((m) => m.parts)
          .filter((p) => p.type === "text")
          .map((p) => (p.type === "text" ? p.text : ""))

        expect(texts).toContain("concurrent 1")
        expect(texts).toContain("concurrent 2")
        expect(texts).toContain("concurrent 3")
      },
    })
  })

  test("T-22: Missing sourceSessionID fails test explicitly (anti-silent-failure)", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        await SessionPrompt.prompt({
          sessionID: child.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })

        const tool = await SendMessageTool.init()
        await tool.execute({ session_id: child.id, message: "test" }, { ...mockCtx, sessionID: parent.id })

        const messages = await Session.messages({ sessionID: child.id })
        const parentMessage = messages.find((m) => m.info.role === "user" && m.info.source === "parent")

        expect(parentMessage?.info.sourceSessionID).toBeDefined()
        expect(parentMessage?.info.sourceSessionID).toBe(parent.id)
        expect(parentMessage?.info.sourceSessionID).not.toBeUndefined()
      },
    })
  })

  // Group 5: Rate Limiting

  test("T-07: Rate limit blocks 6th message to same target in same turn", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        await SessionPrompt.prompt({
          sessionID: child.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })

        const tool = await SendMessageTool.init()

        const turnMessageID = Identifier.ascending("message")

        // Send 5 messages successfully
        for (let i = 0; i < 5; i++) {
          await tool.execute(
            { session_id: child.id, message: `message ${i + 1}` },
            { ...mockCtx, sessionID: parent.id, messageID: turnMessageID },
          )
        }

        // Attempt 6th message
        await expect(
          tool.execute(
            { session_id: child.id, message: "message 6" },
            { ...mockCtx, sessionID: parent.id, messageID: turnMessageID },
          ),
        ).rejects.toThrow("Rate limit exceeded")

        // Verify exactly 5 messages were injected
        const messages = await Session.messages({ sessionID: child.id })
        const parentMessages = messages.filter((m) => m.info.role === "user" && m.info.source === "parent")
        expect(parentMessages.length).toBe(5)
      },
    })
  })

  test("T-08: Rate limit resets per target session", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child1 = await Session.create({ parentID: parent.id })
        const child2 = await Session.create({ parentID: parent.id })

        await SessionPrompt.prompt({
          sessionID: child1.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })

        await SessionPrompt.prompt({
          sessionID: child2.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })

        const tool = await SendMessageTool.init()
        const turnMessageID = Identifier.ascending("message")

        // Send 5 messages to child1
        for (let i = 0; i < 5; i++) {
          await tool.execute(
            { session_id: child1.id, message: `to child1 ${i + 1}` },
            { ...mockCtx, sessionID: parent.id, messageID: turnMessageID },
          )
        }

        // Send 5 messages to child2 - should all succeed
        for (let i = 0; i < 5; i++) {
          await tool.execute(
            { session_id: child2.id, message: `to child2 ${i + 1}` },
            { ...mockCtx, sessionID: parent.id, messageID: turnMessageID },
          )
        }

        // Send 5 messages to child2 - should all succeed
        for (let i = 0; i < 5; i++) {
          await tool.execute(
            { session_id: child2.id, message: `to child2 ${i + 1}` },
            { ...mockCtx, sessionID: parent.id, messageID: "same-turn" },
          )
        }

        // Verify both children have exactly 5 messages
        const child1Messages = await Session.messages({ sessionID: child1.id })
        const child1ParentMessages = child1Messages.filter((m) => m.info.role === "user" && m.info.source === "parent")
        expect(child1ParentMessages.length).toBe(5)

        const child2Messages = await Session.messages({ sessionID: child2.id })
        const child2ParentMessages = child2Messages.filter((m) => m.info.role === "user" && m.info.source === "parent")
        expect(child2ParentMessages.length).toBe(5)
      },
    })
  })

  test("T-09: Rate limit resets per assistant turn", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        await SessionPrompt.prompt({
          sessionID: child.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })

        const tool = await SendMessageTool.init()
        const turn1MessageID = Identifier.ascending("message")
        const turn2MessageID = Identifier.ascending("message")

        // Send 5 messages in turn 1
        for (let i = 0; i < 5; i++) {
          await tool.execute(
            { session_id: child.id, message: `turn1 msg ${i + 1}` },
            { ...mockCtx, sessionID: parent.id, messageID: turn1MessageID },
          )
        }

        // Send 5 messages in turn 2 (different messageID) - should all succeed
        for (let i = 0; i < 5; i++) {
          await tool.execute(
            { session_id: child.id, message: `turn2 msg ${i + 1}` },
            { ...mockCtx, sessionID: parent.id, messageID: turn2MessageID },
          )
        }

        // Send 5 messages in turn 2 (different messageID) - should all succeed
        for (let i = 0; i < 5; i++) {
          await tool.execute(
            { session_id: child.id, message: `turn2 msg ${i + 1}` },
            { ...mockCtx, sessionID: parent.id, messageID: "assistant-turn-2" },
          )
        }

        // Verify child has exactly 10 messages
        const messages = await Session.messages({ sessionID: child.id })
        const parentMessages = messages.filter((m) => m.info.role === "user" && m.info.source === "parent")
        expect(parentMessages.length).toBe(10)
      },
    })
  })
})
