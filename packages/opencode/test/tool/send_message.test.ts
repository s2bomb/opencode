import { describe, expect, test } from "bun:test"
import { SendMessageTool } from "../../src/tool/send_message"
import { Instance } from "../../src/project/instance"
import { Session } from "../../src/session"
import { SessionPrompt } from "../../src/session/prompt"
import { Identifier } from "../../src/id/id"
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

describe("tool.send_message", () => {
  test("injects message with source: parent into child session", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        // Seed child with initial user message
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
            ...ctx,
            sessionID: parent.id,
          },
        )

        // Read messages and verify the parent message was injected
        const messages = await Session.messages({ sessionID: child.id })
        const parentMessage = messages.find((m) => {
          if (m.info.role !== "user") return false
          return m.info.source === "parent"
        })

        expect(parentMessage).toBeDefined()
        if (parentMessage && parentMessage.info.role === "user") {
          expect(parentMessage.info.source).toBe("parent")
        }

        const textPart = parentMessage?.parts.find((p) => p.type === "text")
        expect(textPart?.type).toBe("text")
        if (textPart?.type === "text") {
          expect(textPart.text).toBe("hello from parent")
        }
      },
    })
  })

  test("rejects non-child session", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const session1 = await Session.create({})
        const session2 = await Session.create({})

        const tool = await SendMessageTool.init()

        await expect(
          tool.execute(
            {
              session_id: session2.id,
              message: "test",
            },
            {
              ...ctx,
              sessionID: session1.id,
            },
          ),
        ).rejects.toThrow("not your parent or child")
      },
    })
  })

  test("rejects nonexistent session", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const tool = await SendMessageTool.init()

        // Use a valid session ID format that doesn't exist
        const nonexistentSessionId = Identifier.ascending("session")

        await expect(
          tool.execute(
            {
              session_id: nonexistentSessionId,
              message: "test",
            },
            {
              ...ctx,
              sessionID: parent.id,
            },
          ),
        ).rejects.toThrow("not found")
      },
    })
  })

  test("returns immediately (non-blocking)", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        // Seed child with initial user message
        await SessionPrompt.prompt({
          sessionID: child.id,
          noReply: true,
          agent: "build",
          model: { providerID: "test-provider", modelID: "test-model" },
          parts: [{ type: "text", text: "initial" }],
        })

        const tool = await SendMessageTool.init()

        const start = Date.now()
        await tool.execute(
          {
            session_id: child.id,
            message: "test message",
          },
          {
            ...ctx,
            sessionID: parent.id,
          },
        )
        const elapsed = Date.now() - start

        expect(elapsed).toBeLessThan(500)
      },
    })
  })

  test("result includes session title and message preview", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        // Seed child with initial user message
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
            message: "test message",
          },
          {
            ...ctx,
            sessionID: parent.id,
          },
        )

        expect(result.title).toContain(child.title)
        expect(result.output).toContain("test message")
        expect(result.output).toContain(child.id.slice(0, 12))
        expect(result.metadata.sessionId).toBe(child.id)
        expect(result.metadata.messageId).toBeDefined()
      },
    })
  })
})
