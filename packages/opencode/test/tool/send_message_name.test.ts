import { describe, expect, test } from "bun:test"
import { Instance } from "../../src/project/instance"
import { Session } from "../../src/session"
import { Identifier } from "../../src/id/id"
import { tmpdir } from "../fixture/fixture"
import { SendMessageTool } from "../../src/tool/send_message"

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

describe("Name-Based Messaging — send_message", () => {
  describe("Group 1: Parameter Schema Validation", () => {
    test("T-01: Schema accepts name-only", async () => {
      const tool = await SendMessageTool.init()
      const result = tool.parameters.parse({ name: "researcher", message: "test" })
      expect(result.name).toBe("researcher")
      expect(result.message).toBe("test")
      expect(result.session_id).toBe(undefined)
    })

    test("T-02: Schema accepts session_id-only (backward compatibility)", async () => {
      const tool = await SendMessageTool.init()
      const result = tool.parameters.parse({ session_id: "ses_abc123", message: "test" })
      expect(result.session_id).toBe("ses_abc123")
      expect(result.name).toBe(undefined)
    })

    test("T-03: Schema accepts both name and session_id", async () => {
      const tool = await SendMessageTool.init()
      const result = tool.parameters.parse({ name: "researcher", session_id: "ses_abc123", message: "test" })
      expect(result.name).toBe("researcher")
      expect(result.session_id).toBe("ses_abc123")
    })

    test("T-04: Schema rejects neither name nor session_id", async () => {
      const tool = await SendMessageTool.init()
      expect(() => tool.parameters.parse({ message: "test" })).toThrow()
      try {
        tool.parameters.parse({ message: "test" })
      } catch (e: any) {
        expect(e.message).toContain("At least one of session_id or name must be provided")
      }
    })
  })

  describe("Group 2: Parent→Child Name Resolution", () => {
    test("T-05: Parent sends to child by name", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id, name: "researcher" })
          await seed(child.id, tmp)

          const tool = await SendMessageTool.init()
          const result = await tool.execute(
            { name: "researcher", message: "analyze this" },
            { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
          )

          expect(result.metadata.sessionId).toBe(child.id)
          expect(result.metadata.targetName).toBe("researcher")
          expect(result.title).toContain("researcher")
          expect(result.output).toContain("researcher")
          expect(result.metadata.messageId).toBeDefined()
        },
      })
    })

    test("T-06: Case-insensitive resolution preserves original case", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id, name: "MyResearcher" })
          await seed(child.id, tmp)

          const tool = await SendMessageTool.init()
          const result = await tool.execute(
            { name: "myresearcher", message: "test" },
            { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
          )

          expect(result.metadata.sessionId).toBe(child.id)
          expect(result.metadata.targetName).toBe("MyResearcher")
        },
      })
    })

    test("T-07: session_id-only call to named target populates targetName", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id, name: "builder" })
          await seed(child.id, tmp)

          const tool = await SendMessageTool.init()
          const result = await tool.execute(
            { session_id: child.id, message: "test" },
            { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
          )

          expect(result.metadata.targetName).toBe("builder")
          expect(result.title).toContain("builder")
        },
      })
    })

    test("T-08: Both name and session_id provided and matching", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id, name: "researcher" })
          await seed(child.id, tmp)

          const tool = await SendMessageTool.init()
          const result = await tool.execute(
            { name: "researcher", session_id: child.id, message: "test" },
            { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
          )

          expect(result.metadata.sessionId).toBe(child.id)
          expect(result.metadata.targetName).toBe("researcher")
        },
      })
    })

    test("T-09: Name resolves to correct child among multiple children", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const alpha = await Session.create({ parentID: parent.id, name: "alpha" })
          const beta = await Session.create({ parentID: parent.id, name: "beta" })
          const gamma = await Session.create({ parentID: parent.id, name: "gamma" })
          await seed(alpha.id, tmp)
          await seed(beta.id, tmp)
          await seed(gamma.id, tmp)

          const tool = await SendMessageTool.init()
          const result = await tool.execute(
            { name: "beta", message: "for beta" },
            { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
          )

          expect(result.metadata.sessionId).toBe(beta.id)
          expect(result.metadata.targetName).toBe("beta")
        },
      })
    })
  })

  describe("Group 3: Child→Parent Name Resolution", () => {
    test("T-10: Child sends to named parent by name", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const root = await Session.create({})
          const parent = await Session.create({ parentID: root.id, name: "coordinator" })
          const child = await Session.create({ parentID: parent.id, name: "worker" })
          await seed(parent.id, tmp)

          const tool = await SendMessageTool.init()
          const result = await tool.execute(
            { name: "coordinator", message: "reporting back" },
            { ...ctx, sessionID: child.id, messageID: Identifier.ascending("message") },
          )

          expect(result.metadata.sessionId).toBe(parent.id)
          expect(result.metadata.targetName).toBe("coordinator")
          expect(result.output).toContain("parent")
        },
      })
    })

    test("T-11: Child sends to unnamed parent by session_id", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id, name: "worker" })
          await seed(parent.id, tmp)

          const tool = await SendMessageTool.init()
          const result = await tool.execute(
            { session_id: parent.id, message: "report" },
            { ...ctx, sessionID: child.id, messageID: Identifier.ascending("message") },
          )

          expect(result.metadata.sessionId).toBe(parent.id)
          expect(result.metadata.targetName).toBe(undefined)
        },
      })
    })
  })

  describe("Group 4: Error Messages", () => {
    test("T-12: Name not found — no active teammates", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const tool = await SendMessageTool.init()

          await expect(
            tool.execute(
              { name: "analyst", message: "test" },
              { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
            ),
          ).rejects.toThrow()

          try {
            await tool.execute(
              { name: "analyst", message: "test" },
              { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
            )
          } catch (e: any) {
            expect(e.message).toContain("No active teammate named 'analyst'")
            expect(e.message).toContain("You have no active teammates")
            expect(e.message).not.toContain("Active teammates:")
          }
        },
      })
    })

    test("T-13: Name not found — lists active teammates", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          await Session.create({ parentID: parent.id, name: "researcher" })
          await Session.create({ parentID: parent.id, name: "architect" })
          const retired = await Session.create({ parentID: parent.id, name: "retired" })
          await Session.setArchived({ sessionID: retired.id, time: Date.now() })
          await Session.create({ parentID: parent.id })

          const tool = await SendMessageTool.init()

          try {
            await tool.execute(
              { name: "analyst", message: "test" },
              { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
            )
          } catch (e: any) {
            expect(e.message).toContain("No active teammate named 'analyst'")
            expect(e.message).toContain("researcher")
            expect(e.message).toContain("architect")
            expect(e.message).not.toContain("retired")
            expect(e.message).not.toContain("undefined")
            expect(e.message).not.toContain("null")
          }
        },
      })
    })

    test("T-14: Archived teammate via name — distinct from not-found", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id, name: "researcher" })
          await Session.setArchived({ sessionID: child.id, time: Date.now() })

          const tool = await SendMessageTool.init()

          try {
            await tool.execute(
              { name: "researcher", message: "test" },
              { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
            )
          } catch (e: any) {
            expect(e.message).toContain("Teammate 'researcher' is archived and cannot receive messages")
            expect(e.message).not.toContain("Active teammates")
          }
        },
      })
    })

    test("T-15: Archived teammate via session_id — error adapts to name", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id, name: "researcher" })
          await Session.setArchived({ sessionID: child.id, time: Date.now() })

          const tool = await SendMessageTool.init()

          try {
            await tool.execute(
              { session_id: child.id, message: "test" },
              { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
            )
          } catch (e: any) {
            expect(e.message).toContain("Teammate 'researcher' is archived")
            expect(e.message).toContain("Teammate")
            expect(e.message).not.toContain("Session")
          }
        },
      })
    })

    test("T-16: Archived via session_id without name — falls back to session ID", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id })
          await Session.setArchived({ sessionID: child.id, time: Date.now() })

          const tool = await SendMessageTool.init()

          try {
            await tool.execute(
              { session_id: child.id, message: "test" },
              { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
            )
          } catch (e: any) {
            expect(e.message).toContain("Session")
            expect(e.message).toContain(child.id)
            expect(e.message).toContain("archived")
            expect(e.message).not.toContain("Teammate")
          }
        },
      })
    })

    test("T-17: Name and session_id mismatch", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const alpha = await Session.create({ parentID: parent.id, name: "alpha" })
          const beta = await Session.create({ parentID: parent.id, name: "beta" })
          await seed(alpha.id, tmp)
          await seed(beta.id, tmp)

          const tool = await SendMessageTool.init()

          try {
            await tool.execute(
              { name: "alpha", session_id: beta.id, message: "test" },
              { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
            )
          } catch (e: any) {
            expect(e.message).toContain("Name 'alpha' resolves to session")
            expect(e.message).toContain(alpha.id)
            expect(e.message).toContain("but session_id")
            expect(e.message).toContain(beta.id)
            expect(e.message).toContain("must match")
          }

          // Verify no message sent
          const alphaMessages = await Session.messages({ sessionID: alpha.id })
          const betaMessages = await Session.messages({ sessionID: beta.id })
          expect(alphaMessages.length).toBe(1) // Only the seed message
          expect(betaMessages.length).toBe(1) // Only the seed message
        },
      })
    })
  })

  describe("Group 5: Rate Limiting", () => {
    test("T-18: Rate limit reached via name-only calls", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id, name: "worker" })
          await seed(child.id, tmp)

          const tool = await SendMessageTool.init()
          const messageID = Identifier.ascending("message")

          // Send 5 messages (at limit)
          for (let i = 1; i <= 5; i++) {
            await tool.execute({ name: "worker", message: `msg${i}` }, { ...ctx, sessionID: parent.id, messageID })
          }

          // 6th should fail
          await expect(
            tool.execute({ name: "worker", message: "msg6" }, { ...ctx, sessionID: parent.id, messageID }),
          ).rejects.toThrow(/Rate limit exceeded/)
        },
      })
    })

    test("T-19: Rate limit shared across name and session_id calls to same target", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id, name: "worker" })
          await seed(child.id, tmp)

          const tool = await SendMessageTool.init()
          const messageID = Identifier.ascending("message")

          // Send 3 via name
          for (let i = 1; i <= 3; i++) {
            await tool.execute({ name: "worker", message: `msg${i}` }, { ...ctx, sessionID: parent.id, messageID })
          }

          // Send 2 via session_id
          for (let i = 4; i <= 5; i++) {
            await tool.execute(
              { session_id: child.id, message: `msg${i}` },
              { ...ctx, sessionID: parent.id, messageID },
            )
          }

          // 6th (via name) should fail
          await expect(
            tool.execute({ name: "worker", message: "msg6" }, { ...ctx, sessionID: parent.id, messageID }),
          ).rejects.toThrow(/Rate limit exceeded/)
        },
      })
    })

    test("T-20: Rate limit does not interfere between different targets", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const alpha = await Session.create({ parentID: parent.id, name: "alpha" })
          const beta = await Session.create({ parentID: parent.id, name: "beta" })
          await seed(alpha.id, tmp)
          await seed(beta.id, tmp)

          const tool = await SendMessageTool.init()
          const messageID = Identifier.ascending("message")

          // Send 5 to alpha
          for (let i = 1; i <= 5; i++) {
            await tool.execute({ name: "alpha", message: `msg${i}` }, { ...ctx, sessionID: parent.id, messageID })
          }

          // Send 5 to beta (should all succeed)
          for (let i = 1; i <= 5; i++) {
            await tool.execute({ name: "beta", message: `msg${i}` }, { ...ctx, sessionID: parent.id, messageID })
          }

          // All 10 should succeed
        },
      })
    })
  })

  describe("Group 6: Return Value and Metadata", () => {
    test("T-21: metadata.targetName undefined for unnamed target", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id })
          await seed(child.id, tmp)

          const tool = await SendMessageTool.init()
          const result = await tool.execute(
            { session_id: child.id, message: "test" },
            { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
          )

          expect(result.metadata.targetName).toBe(undefined)
        },
      })
    })

    test("T-22: Return output does not show raw session ID when name available", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id, name: "researcher" })
          await seed(child.id, tmp)

          const tool = await SendMessageTool.init()
          const result = await tool.execute(
            { name: "researcher", message: "test" },
            { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
          )

          expect(result.output).toContain("researcher")
          expect(result.output).not.toContain(child.id.slice(0, 12))
        },
      })
    })

    test("T-23: Return output falls back to session ID when name absent", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id })
          await seed(child.id, tmp)

          const tool = await SendMessageTool.init()
          const result = await tool.execute(
            { session_id: child.id, message: "test" },
            { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
          )

          expect(result.output).toContain(child.id.slice(0, 12))
          expect(result.output).not.toContain("undefined")
        },
      })
    })

    test("T-24: Return title uses targetName over session title", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id, name: "reviewer" })
          await seed(child.id, tmp)

          const tool = await SendMessageTool.init()
          const result = await tool.execute(
            { name: "reviewer", message: "test" },
            { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
          )

          expect(result.title).toContain("reviewer")
        },
      })
    })
  })

  describe("Group 7: Boundary and Edge Cases", () => {
    test("T-25: Mixed named and unnamed children — resolution ignores unnamed", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          await Session.create({ parentID: parent.id })
          const worker = await Session.create({ parentID: parent.id, name: "worker" })
          await Session.create({ parentID: parent.id })
          await seed(worker.id, tmp)

          const tool = await SendMessageTool.init()
          const result = await tool.execute(
            { name: "worker", message: "test" },
            { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
          )

          expect(result.metadata.sessionId).toBe(worker.id)
        },
      })
    })

    test("T-26: Name with hyphens and underscores resolves correctly", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const child = await Session.create({ parentID: parent.id, name: "data-processor" })
          await seed(child.id, tmp)

          const tool = await SendMessageTool.init()
          const result = await tool.execute(
            { name: "data-processor", message: "test" },
            { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
          )

          expect(result.metadata.targetName).toBe("data-processor")
        },
      })
    })

    test("T-27: Cross-parent name isolation", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const p1 = await Session.create({})
          const c1 = await Session.create({ parentID: p1.id, name: "worker" })
          await Session.setArchived({ sessionID: c1.id, time: Date.now() })

          const p2 = await Session.create({})
          const c2 = await Session.create({ parentID: p2.id, name: "worker" })
          await seed(c2.id, tmp)

          const tool = await SendMessageTool.init()

          try {
            await tool.execute(
              { name: "worker", message: "test" },
              { ...ctx, sessionID: p1.id, messageID: Identifier.ascending("message") },
            )
          } catch (e: any) {
            expect(e.message).toContain("archived")
            expect(e.message).not.toContain("not found")
          }

          // Verify no message sent to c2
          const c2Messages = await Session.messages({ sessionID: c2.id })
          expect(c2Messages.length).toBe(1) // Only seed message
        },
      })
    })

    test("T-28: Self-messaging guard works after name resolution", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const parent = await Session.create({})
          const tool = await SendMessageTool.init()

          await expect(
            tool.execute(
              { session_id: parent.id, message: "test" },
              { ...ctx, sessionID: parent.id, messageID: Identifier.ascending("message") },
            ),
          ).rejects.toThrow(/Cannot send a message to your own session/)
        },
      })
    })

    test("T-29: Archived parent via name — child gets clear error", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const root = await Session.create({})
          const parent = await Session.create({ parentID: root.id, name: "coordinator" })
          const child = await Session.create({ parentID: parent.id })
          await Session.setArchived({ sessionID: parent.id, time: Date.now() })

          const tool = await SendMessageTool.init()

          try {
            await tool.execute(
              { name: "coordinator", message: "test" },
              { ...ctx, sessionID: child.id, messageID: Identifier.ascending("message") },
            )
          } catch (e: any) {
            expect(e.message).toContain("archived")
            expect(e.message).toContain("coordinator")
          }
        },
      })
    })
  })
})
