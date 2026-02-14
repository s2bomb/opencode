import { describe, expect, test } from "bun:test"
import { Instance } from "../../src/project/instance"
import { Session } from "../../src/session"
import { SessionTable } from "../../src/session/session.sql"
import { Database } from "../../src/storage/db"
import { Identifier } from "../../src/id/id"
import { tmpdir } from "../fixture/fixture"
import { eq } from "drizzle-orm"

describe("Named Teammates — Data Model & Creation", () => {
  describe("Group 1: Data Model Foundation", () => {
    test("T-01: Session.create with name stores and returns name", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id, name: "researcher" })
          expect(child.name).toBe("researcher")
          expect(child.parentID).toBe(parent.id)
        },
      })
    })

    test("T-02: Session.get round-trips name exactly (case preserved)", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id, name: "MyResearcher" })
          const retrieved = await Session.get(child.id)
          expect(retrieved.name).toBe("MyResearcher")
        },
      })
    })

    test("T-03: Direct DB row contains name value", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id, name: "builder" })
          const row = Database.use((db) => db.select().from(SessionTable).where(eq(SessionTable.id, child.id)).get())
          expect(row!.name).toBe("builder")
        },
      })
    })

    test("T-04: Session without name has undefined name (not null, not empty)", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id })
          const retrieved = await Session.get(child.id)
          const row = Database.use((db) => db.select().from(SessionTable).where(eq(SessionTable.id, child.id)).get())
          expect(retrieved.name).toBe(undefined)
          expect(row!.name).toBe(null)
        },
      })
    })

    test("T-05: Session.children returns name for named and undefined for unnamed", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          await Session.create({ parentID: parent.id, name: "alice" })
          await Session.create({ parentID: parent.id })
          const kids = await Session.children(parent.id)
          expect(kids.length).toBe(2)
          const named = kids.find((c) => c.name === "alice")
          const unnamed = kids.find((c) => c.name === undefined)
          expect(named).toBeDefined()
          expect(unnamed).toBeDefined()
        },
      })
    })
  })
})
