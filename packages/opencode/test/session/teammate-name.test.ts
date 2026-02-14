import { describe, expect, test } from "bun:test"
import { Instance } from "../../src/project/instance"
import { Session } from "../../src/session"
import { SessionTable } from "../../src/session/session.sql"
import { Database } from "../../src/storage/db"
import { Identifier } from "../../src/id/id"
import { tmpdir } from "../fixture/fixture"
import { eq } from "drizzle-orm"
import { TeamsTool } from "../../src/tool/teams"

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

  describe("Group 2: Teams Tool Integration", () => {
    test("T-06: Execute teams tool with valid name stores name in session", async () => {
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
          const result = await teams.execute(
            {
              name: "researcher",
              description: "test task",
              prompt: "test prompt",
              subagent_type: "general",
            },
            { ...ctx, sessionID: parent.id, messageID: msgID, extra: { bypassAgentCheck: true } },
          )
          expect(result.metadata.sessionId).toBeDefined()
          const session = await Session.get(result.metadata.sessionId)
          expect(session.name).toBe("researcher")
        },
      })
    })

    test("T-07: Execute with name architect verifies output format and metadata", async () => {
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
          const result = await teams.execute(
            {
              name: "architect",
              description: "test task",
              prompt: "test prompt",
              subagent_type: "general",
            },
            { ...ctx, sessionID: parent.id, messageID: msgID, extra: { bypassAgentCheck: true } },
          )
          expect(result.output).toContain("teammate: architect")
          expect(result.output).toContain("agent: @")
          expect(result.output).toContain("status: launched")
          expect(result.output).toContain('send_message with name "architect"')
          expect(result.output).not.toContain("task_id:")
          expect(result.metadata.name).toBe("architect")
        },
      })
    })

    test("T-08: Rejects empty name", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const teams = await TeamsTool.init()
          expect(() =>
            teams.parameters.parse({
              name: "",
              description: "test",
              prompt: "test",
              subagent_type: "general",
            }),
          ).toThrow()
        },
      })
    })

    test("T-09: Rejects name exceeding 50 characters", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const teams = await TeamsTool.init()
          expect(() =>
            teams.parameters.parse({
              name: "a".repeat(51),
              description: "test",
              prompt: "test",
              subagent_type: "general",
            }),
          ).toThrow()
        },
      })
    })

    test("T-10: Rejects name with spaces", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const teams = await TeamsTool.init()
          expect(() =>
            teams.parameters.parse({
              name: "my teammate",
              description: "test",
              prompt: "test",
              subagent_type: "general",
            }),
          ).toThrow()
        },
      })
    })

    test("T-11: Rejects name with @ symbol", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const teams = await TeamsTool.init()
          expect(() =>
            teams.parameters.parse({
              name: "test@name",
              description: "test",
              prompt: "test",
              subagent_type: "general",
            }),
          ).toThrow()
        },
      })
    })

    test("T-12: Accepts all valid name patterns", async () => {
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

          const validNames = ["a", "a".repeat(50), "data-analyst", "test_runner", "12345", "A-b_C-3"]
          for (const name of validNames) {
            const result = await teams.execute(
              {
                name,
                description: "test",
                prompt: "test",
                subagent_type: "general",
              },
              { ...ctx, sessionID: parent.id, messageID: msgID, extra: { bypassAgentCheck: true } },
            )
            const session = await Session.get(result.metadata.sessionId)
            expect(session.name).toBe(name)
          }
        },
      })
    })
  })
})
