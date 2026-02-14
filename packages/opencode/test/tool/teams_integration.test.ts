import { describe, expect, test } from "bun:test"
import { tmpdir } from "../fixture/fixture"
import { Instance } from "../../src/project/instance"
import { Session } from "../../src/session"
import { SessionStatus } from "../../src/session/status"
import { Identifier } from "../../src/id/id"
import { TeamsTool } from "../../src/tool/teams"
import { TeamsStatusTool } from "../../src/tool/teams_status"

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

describe("teams integration", () => {
  test("abort propagation: parent abort cancels child", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const controller = new AbortController()
        const parent = await Session.create({})

        const msgID = Identifier.ascending("message")
        await Session.updateMessage({
          id: msgID,
          sessionID: parent.id,
          role: "assistant",
          parentID: Identifier.ascending("message"),
          modelID: "claude-3-5-sonnet-20241022",
          providerID: "anthropic",
          mode: "build",
          agent: "build",
          path: { cwd: tmp.path, root: tmp.path },
          cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
          time: { created: Date.now() },
        })

        const teams = await TeamsTool.init()

        const result = await teams.execute(
          {
            name: "abort-test",
            description: "abort test",
            prompt: "test",
            subagent_type: "general",
          },
          {
            ...ctx,
            sessionID: parent.id,
            messageID: msgID,
            abort: controller.signal,
            extra: { bypassAgentCheck: true },
          },
        )

        const childID = result.metadata.sessionId
        expect(childID).toBeDefined()

        // Abort immediately after execute returns (before background promise runs)
        controller.abort()

        // Verify child status is idle (cancelled)
        // SessionPrompt.cancel() sets status synchronously
        const status = SessionStatus.get(childID)
        expect(status.type).toBe("idle")

        // Small delay to let background promise settle before test cleanup
        await Bun.sleep(100)
      },
    })
  })

  test("teams_status reports children correctly", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})

        // Create children manually to test status tool in isolation
        const running = await Session.create({
          parentID: parent.id,
          title: "Running task",
        })
        const idle = await Session.create({
          parentID: parent.id,
          title: "Idle task",
        })

        SessionStatus.set(running.id, { type: "busy" })

        const status = await TeamsStatusTool.init()
        const result = await status.execute({}, { ...ctx, sessionID: parent.id })

        expect(result.metadata.count).toBe(2)
        expect(result.output).toContain("RUNNING")
        expect(result.output).toContain("UNKNOWN")
      },
    })
  })

  test("no unhandled promise rejections from background errors", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})

        const msgID = Identifier.ascending("message")
        await Session.updateMessage({
          id: msgID,
          sessionID: parent.id,
          role: "assistant",
          parentID: Identifier.ascending("message"),
          modelID: "claude-3-5-sonnet-20241022",
          providerID: "anthropic",
          mode: "build",
          agent: "build",
          path: { cwd: tmp.path, root: tmp.path },
          cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
          time: { created: Date.now() },
        })

        const teams = await TeamsTool.init()

        // Execute teams — the background prompt will likely fail
        // (no API key configured in test env) but the .catch() should handle it
        const result = await teams.execute(
          {
            name: "error-test",
            description: "error test",
            prompt: "test",
            subagent_type: "general",
          },
          {
            ...ctx,
            sessionID: parent.id,
            messageID: msgID,
            extra: { bypassAgentCheck: true },
          },
        )

        // If we get here without unhandled rejection, execute() returned safely
        // The background promise has a .catch() handler for any future errors
        expect(result.metadata.sessionId).toBeDefined()

        // Small delay to let background promise settle and error be caught
        await Bun.sleep(100)
      },
    })
  })
})
