import { describe, expect, test } from "bun:test"
import { Instance } from "../../src/project/instance"
import { Session } from "../../src/session"
import { Identifier } from "../../src/id/id"
import { tmpdir } from "../fixture/fixture"
import { StandbyTool } from "../../src/tool/standby"

const ctx = {
  sessionID: "test",
  messageID: Identifier.ascending("message"),
  callID: "",
  agent: "build",
  abort: new AbortController().signal,
  messages: [],
  metadata: () => {},
  ask: async () => {},
}

describe("standby tool", () => {
  test("returns error for root session (no parent)", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const session = await Session.create({})
        const tool = await StandbyTool.init!()
        const result = await tool.execute({}, { ...ctx, sessionID: session.id } as any)
        expect(result.metadata.standby).toBe(false)
        expect(result.output).toContain("no parent")
      },
    })
  })

  test("returns error for archived session", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })
        await Session.archive({ sessionID: child.id, time: Date.now() })

        const tool = await StandbyTool.init!()
        const result = await tool.execute({}, { ...ctx, sessionID: child.id } as any)
        expect(result.metadata.standby).toBe(false)
        expect(result.output).toContain("archived")
      },
    })
  })

  test("succeeds for child session with default reason", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        const tool = await StandbyTool.init!()
        const result = await tool.execute({}, { ...ctx, sessionID: child.id } as any)
        expect(result.metadata.standby).toBe(true)
        expect(result.metadata.reason).toBe("Waiting for instructions")
        expect(result.output).toContain("standby mode")
      },
    })
  })

  test("includes custom reason", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        const tool = await StandbyTool.init!()
        const result = await tool.execute({ reason: "Waiting for review" }, { ...ctx, sessionID: child.id } as any)
        expect(result.metadata.reason).toBe("Waiting for review")
        expect(result.output).toContain("Waiting for review")
      },
    })
  })

  test("does not archive the session", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        const tool = await StandbyTool.init!()
        await tool.execute({}, { ...ctx, sessionID: child.id } as any)

        const refreshed = await Session.get(child.id)
        expect(refreshed.time.archived).toBeUndefined()
      },
    })
  })

  test("trims whitespace-only reason to default", async () => {
    await using tmp = await tmpdir({ git: true })
    await Instance.provide({
      directory: tmp.path,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        const tool = await StandbyTool.init!()
        const result = await tool.execute({ reason: "   " }, { ...ctx, sessionID: child.id } as any)
        expect(result.metadata.reason).toBe("Waiting for instructions")
      },
    })
  })
})
