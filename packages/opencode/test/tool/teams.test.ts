import { describe, expect, test } from "bun:test"
import { TeamsTool } from "../../src/tool/teams"
import { Instance } from "../../src/project/instance"
import { Session } from "../../src/session"
import { Identifier } from "../../src/id/id"
import { tmpdir } from "../fixture/fixture"

const ctx = {
  sessionID: "test",
  messageID: "",
  callID: "",
  agent: "build",
  abort: AbortSignal.any([]),
  messages: [],
  metadata: () => {},
  ask: async () => {},
}

describe("tool.teams", () => {
  test("launches background task and returns immediately", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})

        // Create a real assistant message so Subagent.model() can resolve
        const msgID = Identifier.ascending("message")
        await Session.updateMessage({
          id: msgID,
          sessionID: parent.id,
          role: "assistant",
          parentID: Identifier.ascending("message"),
          modelID: "test-model",
          providerID: "test-provider",
          mode: "build",
          agent: "build",
          path: { cwd: tmp.path, root: tmp.path },
          cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
          time: { created: Date.now() },
        })

        const teams = await TeamsTool.init()

        const start = Date.now()
        const result = await teams.execute(
          {
            name: "test-teammate",
            description: "test bg task",
            prompt: "echo test",
            subagent_type: "general",
          },
          {
            ...ctx,
            sessionID: parent.id,
            messageID: msgID,
            extra: { bypassAgentCheck: true },
          },
        )
        const elapsed = Date.now() - start

        expect(elapsed).toBeLessThan(500)
        expect(result.output).toContain("teammate:")
        expect(result.output).toContain("status: launched")
        expect(result.metadata.sessionId).toBeDefined()

        const child = await Session.get(result.metadata.sessionId)
        expect(child.parentID).toBe(parent.id)
      },
    })
  })

  test("throws for invalid agent type", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const teams = await TeamsTool.init()

        await expect(
          teams.execute(
            {
              name: "invalid-teammate",
              description: "invalid",
              prompt: "test",
              subagent_type: "nonexistent-agent",
            },
            {
              ...ctx,
              sessionID: parent.id,
              messageID: Identifier.ascending("message"),
              extra: { bypassAgentCheck: true },
            },
          ),
        ).rejects.toThrow()
      },
    })
  })
})
