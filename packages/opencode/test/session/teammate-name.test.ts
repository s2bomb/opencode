import { describe, expect, test } from "bun:test"
import { Instance } from "../../src/project/instance"
import { Session } from "../../src/session"
import { SessionTable } from "../../src/session/session.sql"
import { Database } from "../../src/storage/db"
import { Identifier } from "../../src/id/id"
import { tmpdir } from "../fixture/fixture"
import { eq } from "drizzle-orm"
import { TeamsTool } from "../../src/tool/teams"
import { TeamsStatusTool } from "../../src/tool/teams_status"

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
          const kids = await Session.children({ parentID: parent.id })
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

  describe("Group 3: Uniqueness Enforcement", () => {
    test("T-13: exact duplicate name rejected with active teammate list", async () => {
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
          const toolCtx = { ...ctx, sessionID: parent.id, messageID: msgID, extra: { bypassAgentCheck: true } }

          await teams.execute(
            { name: "researcher", description: "test", prompt: "test", subagent_type: "general" },
            toolCtx,
          )

          await expect(
            teams.execute(
              { name: "researcher", description: "test", prompt: "test", subagent_type: "general" },
              toolCtx,
            ),
          ).rejects.toThrow(/already exists/)

          // Verify the error message also includes active teammate list
          try {
            await teams.execute(
              { name: "researcher", description: "test", prompt: "test", subagent_type: "general" },
              toolCtx,
            )
          } catch (e: any) {
            expect(e.message).toContain("Active teammates:")
            expect(e.message).toContain("researcher")
          }

          // Verify no extra child was created
          const kids = await Session.children({ parentID: parent.id })
          expect(kids.length).toBe(1)
        },
      })
    })

    test("T-14: case-insensitive duplicate rejected, error lists original case", async () => {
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
          const toolCtx = { ...ctx, sessionID: parent.id, messageID: msgID, extra: { bypassAgentCheck: true } }

          await teams.execute(
            { name: "DataCollector", description: "test", prompt: "test", subagent_type: "general" },
            toolCtx,
          )

          await expect(
            teams.execute(
              { name: "datacollector", description: "test", prompt: "test", subagent_type: "general" },
              toolCtx,
            ),
          ).rejects.toThrow(/already exists/)

          // Verify the error message lists the original case
          try {
            await teams.execute(
              { name: "datacollector", description: "test", prompt: "test", subagent_type: "general" },
              toolCtx,
            )
          } catch (e: any) {
            expect(e.message).toContain("DataCollector")
          }
        },
      })
    })

    test("T-15: archived teammates excluded from uniqueness check", async () => {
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
          const toolCtx = { ...ctx, sessionID: parent.id, messageID: msgID, extra: { bypassAgentCheck: true } }

          const alice = await teams.execute(
            { name: "alice", description: "test", prompt: "test", subagent_type: "general" },
            toolCtx,
          )
          const bob = await teams.execute(
            { name: "bob", description: "test", prompt: "test", subagent_type: "general" },
            toolCtx,
          )
          const charlie = await teams.execute(
            { name: "charlie", description: "test", prompt: "test", subagent_type: "general" },
            toolCtx,
          )

          // Archive bob
          await Session.setArchived({ sessionID: bob.metadata.sessionId, time: Date.now() })

          // Try creating "Alice" (case-insensitive) - should fail
          await expect(
            teams.execute({ name: "Alice", description: "test", prompt: "test", subagent_type: "general" }, toolCtx),
          ).rejects.toThrow(/already exists/)

          // Verify error lists active teammates but not bob
          try {
            await teams.execute(
              { name: "Alice", description: "test", prompt: "test", subagent_type: "general" },
              toolCtx,
            )
          } catch (e: any) {
            expect(e.message).toContain("alice")
            expect(e.message).toContain("charlie")
            expect(e.message).not.toContain("bob")
          }
        },
      })
    })

    test("T-16: DB-level constraint prevents duplicate names in same parent", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          await Session.create({ parentID: parent.id, name: "Alpha" })

          // SQLite constraint should reject this
          await expect(Session.create({ parentID: parent.id, name: "alpha" })).rejects.toThrow()
        },
      })
    })

    test("T-17: different parents can have children with same name", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent1 = await Session.create({})
          const parent2 = await Session.create({})

          const child1 = await Session.create({ parentID: parent1.id, name: "worker" })
          const child2 = await Session.create({ parentID: parent2.id, name: "worker" })

          expect(child1.name).toBe("worker")
          expect(child2.name).toBe("worker")
          expect(child1.parentID).toBe(parent1.id)
          expect(child2.parentID).toBe(parent2.id)
        },
      })
    })

    test("T-18: multiple unnamed children allowed under same parent", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          await Session.create({ parentID: parent.id })
          await Session.create({ parentID: parent.id })
          await Session.create({ parentID: parent.id })

          const kids = await Session.children({ parentID: parent.id })
          expect(kids.length).toBe(3)
          expect(kids.every((c) => c.name === undefined)).toBe(true)
        },
      })
    })

    test("T-19: name can be reused after archiving", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})

          const child1 = await Session.create({ parentID: parent.id, name: "temp" })
          await Session.setArchived({ sessionID: child1.id, time: Date.now() })

          const child2 = await Session.create({ parentID: parent.id, name: "temp" })
          await Session.setArchived({ sessionID: child2.id, time: Date.now() })

          const child3 = await Session.create({ parentID: parent.id, name: "temp" })

          const kids = await Session.children({ parentID: parent.id })
          expect(kids.length).toBe(3)

          const archived = kids.filter((c) => c.time.archived !== undefined)
          const active = kids.filter((c) => c.time.archived === undefined)

          expect(archived.length).toBe(2)
          expect(active.length).toBe(1)
          expect(active[0].name).toBe("temp")
        },
      })
    })
  })

  describe("Group 4: Teams Status Integration", () => {
    test("T-20: named child shows name in teams_status output", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          await Session.create({ parentID: parent.id, name: "researcher" })
          const tool = await TeamsStatusTool.init()
          const status = await tool.execute({}, { ...ctx, sessionID: parent.id })
          expect(status.output).toContain("researcher")
        },
      })
    })

    test("T-21: unnamed child shows session ID without undefined or null", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id })
          const tool = await TeamsStatusTool.init()
          const status = await tool.execute({}, { ...ctx, sessionID: parent.id })
          expect(status.output).toContain(child.id)
          expect(status.output).not.toContain("undefined")
          expect(status.output).not.toContain("null")
        },
      })
    })

    test("T-22: mixed named and unnamed children both display correctly", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          await Session.create({ parentID: parent.id, name: "alice" })
          await Session.create({ parentID: parent.id })
          const tool = await TeamsStatusTool.init()
          const status = await tool.execute({}, { ...ctx, sessionID: parent.id })
          expect(status.output).toContain("alice")
          expect(status.output).not.toContain("undefined")
          expect(status.output).not.toContain("null")
        },
      })
    })
  })

  describe("Group 5: Lifecycle Verification", () => {
    test("T-23: archived name can be reused", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const first = await Session.create({ parentID: parent.id, name: "researcher" })
          await Session.setArchived({ sessionID: first.id, time: Date.now() })
          const second = await Session.create({ parentID: parent.id, name: "researcher" })
          expect(second.name).toBe("researcher")
          expect(second.id).not.toBe(first.id)
        },
      })
    })

    test("T-24: case-insensitive reuse after archive", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const first = await Session.create({ parentID: parent.id, name: "Researcher" })
          await Session.setArchived({ sessionID: first.id, time: Date.now() })
          const second = await Session.create({ parentID: parent.id, name: "researcher" })
          expect(second.name).toBe("researcher")
        },
      })
    })

    test("T-25: multiple archive-reuse cycles", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const first = await Session.create({ parentID: parent.id, name: "temp" })
          await Session.setArchived({ sessionID: first.id, time: Date.now() })
          const second = await Session.create({ parentID: parent.id, name: "temp" })
          await Session.setArchived({ sessionID: second.id, time: Date.now() })
          const third = await Session.create({ parentID: parent.id, name: "temp" })
          expect(third.name).toBe("temp")
          const kids = await Session.children({ parentID: parent.id })
          expect(kids.length).toBe(3)
        },
      })
    })
  })

  describe("Group 6: Backward Compatibility", () => {
    test("T-26: unnamed child sessions work normally", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id })
          expect(child.name).toBe(undefined)
          await Session.setArchived({ sessionID: child.id, time: Date.now() })
          const archived = await Session.get(child.id)
          expect(archived.time.archived).toBeDefined()
        },
      })
    })

    test("T-27: root sessions work normally", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const session = await Session.create({})
          expect(session.name).toBe(undefined)
          expect(session.parentID).toBe(undefined)
        },
      })
    })
  })
})
