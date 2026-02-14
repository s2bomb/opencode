import { describe, expect, test } from "bun:test"
import { tmpdir } from "../fixture/fixture"
import { Instance } from "../../src/project/instance"
import { Session } from "../../src/session"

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
})
