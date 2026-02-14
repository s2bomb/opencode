import { describe, expect, test } from "bun:test"
import { tmpdir } from "../fixture/fixture"
import { Instance } from "../../src/project/instance"
import { Session } from "../../src/session"
import { SessionStatus } from "../../src/session/status"
import { SessionTable } from "../../src/session/session.sql"
import { Database, eq } from "../../src/storage/db"

describe("Teammate Lifecycle", () => {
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
})
