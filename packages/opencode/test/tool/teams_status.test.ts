import { describe, expect, test } from "bun:test"
import { Instance } from "../../src/project/instance"
import { Session } from "../../src/session"
import { SessionStatus } from "../../src/session/status"
import { TeamsStatusTool } from "../../src/tool/teams_status"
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

describe("tool.teams_status", () => {
  test("reports no tasks when none exist", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const status = await TeamsStatusTool.init()
        const result = await status.execute({}, { ...ctx, sessionID: parent.id })
        expect(result.output).toContain("No background tasks")
        expect(result.metadata.count).toBe(0)
      },
    })
  })

  test("reports running child sessions", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })
        SessionStatus.set(child.id, { type: "busy" })

        const status = await TeamsStatusTool.init()
        const result = await status.execute({}, { ...ctx, sessionID: parent.id })
        expect(result.output).toContain("RUNNING")
        expect(result.metadata.count).toBe(1)
      },
    })
  })
})
