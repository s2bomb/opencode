import { describe, expect, test } from "bun:test"
import { tmpdir } from "../fixture/fixture"
import { Instance } from "../../src/project/instance"
import { Session } from "../../src/session"
import { SessionStatus } from "../../src/session/status"
import { SessionTable } from "../../src/session/session.sql"
import { Database, eq } from "../../src/storage/db"
import { StopTeammateTool } from "../../src/tool/stop_teammate"
import { DoneTool } from "../../src/tool/done"
import { Identifier } from "../../src/id/id"

describe("Teammate Lifecycle", () => {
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

  async function seed(sessionID: string, tmp: { path: string }) {
    await Session.updateMessage({
      id: Identifier.ascending("message"),
      sessionID,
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
  }

  describe("Session.children() active filter", () => {
    test("T-01: active=true returns only non-archived children", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child1 = await Session.create({ parentID: parent.id })
          const child2 = await Session.create({ parentID: parent.id })
          const child3 = await Session.create({ parentID: parent.id })
          await Session.setArchived({ sessionID: child3.id, time: Date.now() })

          const result = await Session.children({ parentID: parent.id, active: true })
          expect(result.length).toBe(2)
          expect(result.map((r) => r.id)).toContain(child1.id)
          expect(result.map((r) => r.id)).toContain(child2.id)
          expect(result.map((r) => r.id)).not.toContain(child3.id)
          expect(result.every((r) => r.time.archived === undefined)).toBe(true)
        },
      })
    })

    test("T-02: active=false returns only archived children", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child1 = await Session.create({ parentID: parent.id })
          const child2 = await Session.create({ parentID: parent.id })
          const child3 = await Session.create({ parentID: parent.id })
          await Session.setArchived({ sessionID: child2.id, time: Date.now() })
          await Session.setArchived({ sessionID: child3.id, time: Date.now() })

          const result = await Session.children({ parentID: parent.id, active: false })
          expect(result.length).toBe(2)
          expect(result.map((r) => r.id)).toContain(child2.id)
          expect(result.map((r) => r.id)).toContain(child3.id)
          expect(result.map((r) => r.id)).not.toContain(child1.id)
          expect(result.every((r) => r.time.archived !== undefined)).toBe(true)
        },
      })
    })

    test("T-03: No filter returns all children (backward compatibility)", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child1 = await Session.create({ parentID: parent.id })
          const child2 = await Session.create({ parentID: parent.id })
          const child3 = await Session.create({ parentID: parent.id })
          await Session.setArchived({ sessionID: child3.id, time: Date.now() })

          const result = await Session.children({ parentID: parent.id })
          expect(result.length).toBe(3)
          expect(result.map((r) => r.id)).toContain(child1.id)
          expect(result.map((r) => r.id)).toContain(child2.id)
          expect(result.map((r) => r.id)).toContain(child3.id)
          const archived = result.filter((r) => r.time.archived !== undefined)
          const active = result.filter((r) => r.time.archived === undefined)
          expect(archived.length).toBe(1)
          expect(active.length).toBe(2)
        },
      })
    })

    test("T-04: Empty results return empty array for all filter modes", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})

          const none = await Session.children({ parentID: parent.id })
          const activeNone = await Session.children({ parentID: parent.id, active: true })
          const archivedNone = await Session.children({ parentID: parent.id, active: false })

          expect(Array.isArray(none)).toBe(true)
          expect(Array.isArray(activeNone)).toBe(true)
          expect(Array.isArray(archivedNone)).toBe(true)
          expect(none).toEqual([])
          expect(activeNone).toEqual([])
          expect(archivedNone).toEqual([])
        },
      })
    })

    test("T-05: All-archived with active=true returns empty; all-active with active=false returns empty", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          // Parent A: all archived children
          const parentA = await Session.create({})
          const a1 = await Session.create({ parentID: parentA.id })
          const a2 = await Session.create({ parentID: parentA.id })
          await Session.setArchived({ sessionID: a1.id, time: Date.now() })
          await Session.setArchived({ sessionID: a2.id, time: Date.now() })

          // Parent B: all active children
          const parentB = await Session.create({})
          await Session.create({ parentID: parentB.id })
          await Session.create({ parentID: parentB.id })

          const activeOfA = await Session.children({ parentID: parentA.id, active: true })
          const archivedOfB = await Session.children({ parentID: parentB.id, active: false })

          expect(activeOfA).toEqual([])
          expect(archivedOfB).toEqual([])
        },
      })
    })
  })

  describe("Session.archive() cascade", () => {
    test("T-06: Archive single session without children", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const session = await Session.create({})
          SessionStatus.set(session.id, { type: "busy" })

          const result = await Session.archive({ sessionID: session.id, time: Date.now() })

          expect(result.time.archived).toBeDefined()
          const archived = await Session.get(session.id)
          expect(archived.time.archived).toBeDefined()
          expect(SessionStatus.get(session.id).type).toBe("idle")
        },
      })
    })

    test("T-07: Archive parent with children cascades to all", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child1 = await Session.create({ parentID: parent.id })
          const child2 = await Session.create({ parentID: parent.id })
          const child3 = await Session.create({ parentID: parent.id })
          SessionStatus.set(parent.id, { type: "busy" })
          SessionStatus.set(child1.id, { type: "busy" })
          SessionStatus.set(child2.id, { type: "busy" })
          SessionStatus.set(child3.id, { type: "busy" })

          await Session.archive({ sessionID: parent.id, time: 1000 })

          const p = await Session.get(parent.id)
          expect(p.time.archived).toBe(1000)
          const c1 = await Session.get(child1.id)
          const c2 = await Session.get(child2.id)
          const c3 = await Session.get(child3.id)
          expect(c1.time.archived).toBe(1000)
          expect(c2.time.archived).toBe(1000)
          expect(c3.time.archived).toBe(1000)

          const active = await Session.children({ parentID: parent.id, active: true })
          expect(active).toEqual([])
          const archived = await Session.children({ parentID: parent.id, active: false })
          expect(archived.length).toBe(3)

          expect(SessionStatus.get(parent.id).type).toBe("idle")
          expect(SessionStatus.get(child1.id).type).toBe("idle")
          expect(SessionStatus.get(child2.id).type).toBe("idle")
          expect(SessionStatus.get(child3.id).type).toBe("idle")
        },
      })
    })

    test("T-08: Archive with grandchildren cascades recursively (3 levels)", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id })
          const grandchild = await Session.create({ parentID: child.id })

          await Session.archive({ sessionID: parent.id, time: 2000 })

          const p = await Session.get(parent.id)
          const c = await Session.get(child.id)
          const g = await Session.get(grandchild.id)
          expect(p.time.archived).toBe(2000)
          expect(c.time.archived).toBe(2000)
          expect(g.time.archived).toBe(2000)
        },
      })
    })

    test("T-09: Archive skips already-archived children without overwriting timestamp", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child1 = await Session.create({ parentID: parent.id })
          const child2 = await Session.create({ parentID: parent.id })
          await Session.setArchived({ sessionID: child2.id, time: 1000 })

          await Session.archive({ sessionID: parent.id, time: 2000 })

          const p = await Session.get(parent.id)
          const c1 = await Session.get(child1.id)
          const c2 = await Session.get(child2.id)
          expect(p.time.archived).toBe(2000)
          expect(c1.time.archived).toBe(2000)
          expect(c2.time.archived).toBe(1000) // NOT overwritten
        },
      })
    })

    test("T-10: Session.setArchived() does NOT cascade", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child1 = await Session.create({ parentID: parent.id })
          const child2 = await Session.create({ parentID: parent.id })

          await Session.setArchived({ sessionID: parent.id, time: Date.now() })

          const c1 = await Session.get(child1.id)
          const c2 = await Session.get(child2.id)
          expect(c1.time.archived).toBeUndefined()
          expect(c2.time.archived).toBeUndefined()

          // Verify unarchival is also atomic
          await Session.setArchived({ sessionID: parent.id, time: undefined })
          const p = await Session.get(parent.id)
          expect(p.time.archived).toBeUndefined()
        },
      })
    })

    test("T-11: Archive calls cancel on each session in cascade", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child1 = await Session.create({ parentID: parent.id })
          const child2 = await Session.create({ parentID: parent.id })
          SessionStatus.set(parent.id, { type: "busy" })
          SessionStatus.set(child1.id, { type: "busy" })
          SessionStatus.set(child2.id, { type: "busy" })

          await Session.archive({ sessionID: parent.id })

          expect(SessionStatus.get(parent.id).type).toBe("idle")
          expect(SessionStatus.get(child1.id).type).toBe("idle")
          expect(SessionStatus.get(child2.id).type).toBe("idle")

          const p = await Session.get(parent.id)
          const c1 = await Session.get(child1.id)
          const c2 = await Session.get(child2.id)
          expect(p.time.archived).toBeDefined()
          expect(c1.time.archived).toBeDefined()
          expect(c2.time.archived).toBeDefined()
        },
      })
    })

    test("T-12: Archive continues cascade when one child fails", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child1 = await Session.create({ parentID: parent.id })
          const child2 = await Session.create({ parentID: parent.id })
          const child3 = await Session.create({ parentID: parent.id })

          // Delete child2 from DB so archival of child2 fails
          Database.use((db) => db.delete(SessionTable).where(eq(SessionTable.id, child2.id)).run())

          await Session.archive({ sessionID: parent.id, time: 3000 })

          // Does NOT throw — error isolated
          const p = await Session.get(parent.id)
          expect(p.time.archived).toBe(3000)
          const c1 = await Session.get(child1.id)
          expect(c1.time.archived).toBe(3000)
          const c3 = await Session.get(child3.id)
          expect(c3.time.archived).toBe(3000)

          // child2 was deleted - attempting to get it should throw
          await expect(Session.get(child2.id)).rejects.toThrow()
        },
      })
    })
  })

  describe("stop_teammate tool", () => {
    test("T-13: Stop active teammate cancels runtime and archives in DB", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id, name: "researcher" })
          SessionStatus.set(child.id, { type: "busy" })

          const tool = await StopTeammateTool.init()
          const result = await tool.execute({ name: "researcher" }, { ...ctx, sessionID: parent.id })

          expect(result.title).toContain("Stopped teammate 'researcher'")
          expect(result.metadata.sessionId).toBe(child.id)
          expect(result.metadata.name).toBe("researcher")
          expect(result.output).toContain("Stopped teammate 'researcher'")

          const archived = await Session.get(child.id)
          expect(archived.time.archived).toBeDefined()
          expect(SessionStatus.get(child.id).type).toBe("idle")
        },
      })
    })

    test("T-14: Stop already-archived teammate returns idempotent success", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id, name: "researcher" })
          await Session.setArchived({ sessionID: child.id, time: 1000 })

          const tool = await StopTeammateTool.init()
          const result = await tool.execute({ name: "researcher" }, { ...ctx, sessionID: parent.id })

          expect(result.output).toContain("already stopped")
          expect(result.metadata.alreadyStopped).toBe(true)
          expect(result.metadata.sessionId).toBe(child.id)

          const c = await Session.get(child.id)
          expect(c.time.archived).toBe(1000) // NOT overwritten
        },
      })
    })

    test("T-15: Case-insensitive name resolution preserves original case in output", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          await Session.create({ parentID: parent.id, name: "MyResearcher" })

          const tool = await StopTeammateTool.init()
          const result = await tool.execute({ name: "myresearcher" }, { ...ctx, sessionID: parent.id })

          expect(result.metadata.name).toBe("MyResearcher")
          expect(result.output).toContain("MyResearcher")
        },
      })
    })

    test("T-16: Stop teammate with sub-teammates cascades archival", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const coordinator = await Session.create({ parentID: parent.id, name: "coordinator" })
          const grandchild = await Session.create({ parentID: coordinator.id })

          const tool = await StopTeammateTool.init()
          const result = await tool.execute({ name: "coordinator" }, { ...ctx, sessionID: parent.id })

          expect(result.metadata.sessionId).toBe(coordinator.id)
          const c = await Session.get(coordinator.id)
          expect(c.time.archived).toBeDefined()
          const g = await Session.get(grandchild.id)
          expect(g.time.archived).toBeDefined()
        },
      })
    })

    test("T-17: No children exist — helpful error", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})

          const tool = await StopTeammateTool.init()
          try {
            await tool.execute({ name: "anyone" }, { ...ctx, sessionID: parent.id })
            expect(true).toBe(false) // Should not reach
          } catch (e: any) {
            expect(e.message).toContain("You have no teammates to stop")
            expect(e.message).not.toContain("Available teammates")
          }
        },
      })
    })

    test("T-18: Name not found — lists available teammates", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          await Session.create({ parentID: parent.id, name: "alpha" })
          await Session.create({ parentID: parent.id, name: "gamma" })
          await Session.create({ parentID: parent.id }) // unnamed
          await Session.create({ parentID: parent.id, name: "beta" })

          const tool = await StopTeammateTool.init()
          try {
            await tool.execute({ name: "missing" }, { ...ctx, sessionID: parent.id })
            expect(true).toBe(false)
          } catch (e: any) {
            expect(e.message).toContain("No teammate named 'missing'")
            expect(e.message).toContain("Available teammates: alpha, beta, gamma")
            expect(e.message).not.toContain("undefined")
            expect(e.message).not.toContain("null")
          }
        },
      })
    })

    test("T-19: No named teammates exist — distinct error message", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          await Session.create({ parentID: parent.id }) // unnamed
          await Session.create({ parentID: parent.id }) // unnamed

          const tool = await StopTeammateTool.init()
          try {
            await tool.execute({ name: "anything" }, { ...ctx, sessionID: parent.id })
            expect(true).toBe(false)
          } catch (e: any) {
            expect(e.message).toContain("You have no named teammates")
            expect(e.message).not.toContain("Available teammates:")
          }
        },
      })
    })

    test("T-20: Schema rejects invalid name characters", async () => {
      const tool = await StopTeammateTool.init()

      expect(() => tool.parameters.parse({ name: "has spaces" })).toThrow()
      expect(() => tool.parameters.parse({ name: "" })).toThrow()
      expect(() => tool.parameters.parse({ name: "a".repeat(51) })).toThrow()
    })

    test("T-21: Name length boundaries — 1 char and 50 chars both valid", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          await Session.create({ parentID: parent.id, name: "a" })

          const tool = await StopTeammateTool.init()
          const result = await tool.execute({ name: "a" }, { ...ctx, sessionID: parent.id })
          expect(result.metadata.name).toBe("a")

          // Validate 50-char name parses
          expect(() => tool.parameters.parse({ name: "b".repeat(50) })).not.toThrow()
        },
      })
    })

    test("T-22: Cross-parent name isolation — stop only affects own children", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parentA = await Session.create({})
          const childA = await Session.create({ parentID: parentA.id, name: "worker" })
          const parentB = await Session.create({})
          const childB = await Session.create({ parentID: parentB.id, name: "worker" })

          const tool = await StopTeammateTool.init()
          await tool.execute({ name: "worker" }, { ...ctx, sessionID: parentA.id })

          const a = await Session.get(childA.id)
          expect(a.time.archived).toBeDefined()
          const b = await Session.get(childB.id)
          expect(b.time.archived).toBeUndefined()
        },
      })
    })
  })

  describe("done tool", () => {
    test("T-23: Done without summary archives self", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id })

          const tool = await DoneTool.init()
          const result = await tool.execute({}, { ...ctx, sessionID: child.id })

          expect(result.metadata.archived).toBe(true)
          expect(result.metadata.summarySent).toBe(false)
          expect(result.metadata.parentID).toBe(parent.id)
          expect(result.output).toContain("archived")

          const archived = await Session.get(child.id)
          expect(archived.time.archived).toBeDefined()

          // Parent has NO new messages
          const msgs = await Session.messages({ sessionID: parent.id })
          expect(msgs.length).toBe(0)
        },
      })
    })

    test("T-24: Done with summary sends message to parent then archives", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          await seed(parent.id, tmp)
          const child = await Session.create({ parentID: parent.id, name: "researcher" })

          const before = await Session.messages({ sessionID: parent.id })
          const tool = await DoneTool.init()
          const result = await tool.execute(
            { summary: "Analysis complete. Found 3 issues." },
            { ...ctx, sessionID: child.id },
          )

          expect(result.metadata.archived).toBe(true)
          expect(result.metadata.summarySent).toBe(true)
          expect(result.output).toContain("Summary sent to parent")

          const archived = await Session.get(child.id)
          expect(archived.time.archived).toBeDefined()

          const after = await Session.messages({ sessionID: parent.id })
          expect(after.length).toBeGreaterThan(before.length)
        },
      })
    })

    test("T-25: Done from root session returns error output (not throw)", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const root = await Session.create({})

          const tool = await DoneTool.init()
          const result = await tool.execute({}, { ...ctx, sessionID: root.id })

          expect(result.output).toContain("Cannot use done tool")
          expect(result.output).toContain("no parent")
          expect(result.metadata.archived).toBe(false)

          const session = await Session.get(root.id)
          expect(session.time.archived).toBeUndefined()
        },
      })
    })

    test("T-26: Done when already archived returns idempotent success", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id })
          await Session.setArchived({ sessionID: child.id, time: 1000 })

          const tool = await DoneTool.init()
          const result = await tool.execute({}, { ...ctx, sessionID: child.id })

          expect(result.output).toContain("already been archived")
          expect(result.metadata.archived).toBe(true)

          const c = await Session.get(child.id)
          expect(c.time.archived).toBe(1000) // NOT overwritten
        },
      })
    })

    test("T-27: Done with empty/whitespace summary skips delivery", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          await seed(parent.id, tmp)

          // Test empty string
          const child1 = await Session.create({ parentID: parent.id })
          const tool = await DoneTool.init()
          const r1 = await tool.execute({ summary: "" }, { ...ctx, sessionID: child1.id })
          expect(r1.metadata.summarySent).toBe(false)
          expect(r1.output).not.toContain("Summary sent")

          // Test whitespace
          const child2 = await Session.create({ parentID: parent.id })
          const r2 = await tool.execute({ summary: "   " }, { ...ctx, sessionID: child2.id })
          expect(r2.metadata.summarySent).toBe(false)

          // Test tabs/newlines
          const child3 = await Session.create({ parentID: parent.id })
          const r3 = await tool.execute({ summary: "\n\t " }, { ...ctx, sessionID: child3.id })
          expect(r3.metadata.summarySent).toBe(false)

          // All children archived
          expect((await Session.get(child1.id)).time.archived).toBeDefined()
          expect((await Session.get(child2.id)).time.archived).toBeDefined()
          expect((await Session.get(child3.id)).time.archived).toBeDefined()
        },
      })
    })

    test("T-28: Done with sub-teammates cascades archival", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const root = await Session.create({})
          const child = await Session.create({ parentID: root.id, name: "coordinator" })
          const grandchild = await Session.create({ parentID: child.id })

          const tool = await DoneTool.init()
          await tool.execute({}, { ...ctx, sessionID: child.id })

          expect((await Session.get(child.id)).time.archived).toBeDefined()
          expect((await Session.get(grandchild.id)).time.archived).toBeDefined()
          expect((await Session.get(root.id)).time.archived).toBeUndefined()
        },
      })
    })

    test("T-29: Done with archived parent skips summary but still archives self", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id })
          await Session.setArchived({ sessionID: parent.id, time: Date.now() })

          const before = await Session.messages({ sessionID: parent.id })
          const tool = await DoneTool.init()
          const result = await tool.execute({ summary: "My report" }, { ...ctx, sessionID: child.id })

          expect(result.metadata.summarySent).toBe(false)
          expect((await Session.get(child.id)).time.archived).toBeDefined()

          const after = await Session.messages({ sessionID: parent.id })
          expect(after.length).toBe(before.length) // no new messages
        },
      })
    })

    test("T-30: Done summary ordering — message timestamp <= archive timestamp", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          await seed(parent.id, tmp)
          const child = await Session.create({ parentID: parent.id, name: "worker" })

          const tool = await DoneTool.init()
          await tool.execute({ summary: "Done with work" }, { ...ctx, sessionID: child.id })

          // Find summary message in parent
          const msgs = await Session.messages({ sessionID: parent.id })
          const summary = msgs.find(
            (m) => m.info.role === "user" && m.info.source === "child" && m.info.sourceSessionID === child.id,
          )
          expect(summary).toBeDefined()

          const archived = await Session.get(child.id)
          expect(archived.time.archived).toBeDefined()

          // Summary timestamp <= archive timestamp
          expect(summary!.info.time.created).toBeLessThanOrEqual(archived.time.archived!)
        },
      })
    })

    test("T-31: Done populates metadata with parentID", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          await seed(parent.id, tmp)
          const child = await Session.create({ parentID: parent.id })

          const tool = await DoneTool.init()
          const result = await tool.execute({ summary: "test" }, { ...ctx, sessionID: child.id })

          expect(result.metadata.parentID).toBe(parent.id)
          expect(result.metadata.archived).toBe(true)
          expect(typeof result.metadata.summarySent).toBe("boolean")
        },
      })
    })

    test("T-32: Done from nested teammate (grandchild does done)", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const root = await Session.create({})
          const parent = await Session.create({ parentID: root.id, name: "coordinator" })
          const child = await Session.create({ parentID: parent.id, name: "worker" })

          const tool = await DoneTool.init()
          const result = await tool.execute({}, { ...ctx, sessionID: child.id })

          expect((await Session.get(child.id)).time.archived).toBeDefined()
          expect((await Session.get(parent.id)).time.archived).toBeUndefined()
          expect((await Session.get(root.id)).time.archived).toBeUndefined()
          expect(result.metadata.parentID).toBe(parent.id)
        },
      })
    })
  })
})
