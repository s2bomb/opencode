import { describe, expect, test } from "bun:test"
import { SendMessageTool } from "../../src/tool/send_message"
import { Instance } from "../../src/project/instance"
import { Session } from "../../src/session"
import { SessionPrompt } from "../../src/session/prompt"
import { Identifier } from "../../src/id/id"
import { ToolRegistry } from "../../src/tool/registry"
import { tmpdir } from "../fixture/fixture"

const ctx = {
  sessionID: "test",
  messageID: Identifier.ascending("message"),
  callID: "",
  agent: "build",
  abort: AbortSignal.any([]),
  messages: [],
  metadata: () => {},
  ask: async () => {},
}

describe("send_message integration", () => {
  test("message visible in child session after injection", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        // Seed child with initial user message
        const initialMessage = await SessionPrompt.prompt({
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
            message: "parent says hello",
          },
          {
            ...ctx,
            sessionID: parent.id,
          },
        )

        // Read messages from child session
        const messages = await Session.messages({ sessionID: child.id })

        // Find the parent-injected message
        const parentMessage = messages.find((m) => {
          if (m.info.role !== "user") return false
          return m.info.source === "parent"
        })

        expect(parentMessage).toBeDefined()
        if (parentMessage && parentMessage.info.role === "user") {
          expect(parentMessage.info.source).toBe("parent")
        }

        // Verify message text matches
        const textPart = parentMessage?.parts.find((p) => p.type === "text")
        expect(textPart?.type).toBe("text")
        if (textPart?.type === "text") {
          expect(textPart.text).toBe("parent says hello")
        }

        // Assert message ID is ascending (> initial message)
        if (parentMessage) {
          expect(parentMessage.info.id > initialMessage.info.id).toBe(true)
        }
      },
    })
  })

  test("message persisted before tool returns", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        // Seed child with initial message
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
            message: "persisted message",
          },
          {
            ...ctx,
            sessionID: parent.id,
          },
        )

        // Immediately read child messages (no delay)
        const messages = await Session.messages({ sessionID: child.id })

        // Assert injected message is present - proves noReply: true guarantees persistence
        const parentMessage = messages.find((m) => m.info.role === "user" && m.info.source === "parent")

        expect(parentMessage).toBeDefined()
        const textPart = parentMessage?.parts.find((p) => p.type === "text")
        if (textPart?.type === "text") {
          expect(textPart.text).toBe("persisted message")
        }
      },
    })
  })

  test("concurrent sends to same child succeed", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        // Seed child with initial message
        await SessionPrompt.prompt({
          sessionID: child.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })

        const tool = await SendMessageTool.init()

        // Call execute() 3 times in parallel
        await Promise.all([
          tool.execute(
            {
              session_id: child.id,
              message: "message 1",
            },
            {
              ...ctx,
              sessionID: parent.id,
            },
          ),
          tool.execute(
            {
              session_id: child.id,
              message: "message 2",
            },
            {
              ...ctx,
              sessionID: parent.id,
            },
          ),
          tool.execute(
            {
              session_id: child.id,
              message: "message 3",
            },
            {
              ...ctx,
              sessionID: parent.id,
            },
          ),
        ])

        // Read child messages
        const messages = await Session.messages({ sessionID: child.id })

        // Assert all 3 messages are present
        const parentMessages = messages.filter((m) => m.info.role === "user" && m.info.source === "parent")

        expect(parentMessages.length).toBe(3)

        // Verify all messages are present
        const texts = parentMessages.flatMap((m) =>
          m.parts.filter((p): p is Extract<typeof p, { type: "text" }> => p.type === "text").map((p) => p.text),
        )

        expect(texts).toContain("message 1")
        expect(texts).toContain("message 2")
        expect(texts).toContain("message 3")
      },
    })
  })

  test("send to grandchild session rejected", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        // Create grandparent → parent → child
        const grandparent = await Session.create({})
        const parent = await Session.create({ parentID: grandparent.id })
        const child = await Session.create({ parentID: parent.id })

        // Seed child with initial message
        await SessionPrompt.prompt({
          sessionID: child.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })

        const tool = await SendMessageTool.init()

        // Try to send from grandparent to child (not direct child)
        await expect(
          tool.execute(
            {
              session_id: child.id,
              message: "test",
            },
            {
              ...ctx,
              sessionID: grandparent.id,
            },
          ),
        ).rejects.toThrow("not your parent or child")
      },
    })
  })

  test("tool registered in registry", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const ids = await ToolRegistry.ids()
        expect(ids).toContain("send_message")
      },
    })
  })
})
