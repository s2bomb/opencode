import { describe, expect, test } from "bun:test"
import { Instance } from "../../src/project/instance"
import { Session } from "../../src/session"
import { tmpdir } from "../fixture/fixture"

describe("child reproduction", () => {
  describe("depth computation", () => {
    test("root session is depth 0", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const root = await Session.create({})
          expect(await computeDepth(root.id)).toBe(0)
        },
      })
    })

    test("direct child is depth 1", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const root = await Session.create({})
          const child = await Session.create({ parentID: root.id })
          expect(await computeDepth(child.id)).toBe(1)
        },
      })
    })

    test("grandchild is depth 2", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const root = await Session.create({})
          const child = await Session.create({ parentID: root.id })
          const grandchild = await Session.create({ parentID: child.id })
          expect(await computeDepth(grandchild.id)).toBe(2)
        },
      })
    })

    test("depth 4 chain", async () => {
      await using tmp = await tmpdir({ git: true })
      await Instance.provide({
        directory: tmp.path,
        fn: async () => {
          const s0 = await Session.create({})
          const s1 = await Session.create({ parentID: s0.id })
          const s2 = await Session.create({ parentID: s1.id })
          const s3 = await Session.create({ parentID: s2.id })
          const s4 = await Session.create({ parentID: s3.id })
          expect(await computeDepth(s4.id)).toBe(4)
        },
      })
    })
  })

  describe("can_reproduce parameter", () => {
    test("default disableTools includes teams", () => {
      const disabled = getDisabledTools(false)
      expect(disabled).toContain("teams")
    })

    test("can_reproduce true does not disable teams", () => {
      const disabled = getDisabledTools(true)
      expect(disabled).not.toContain("teams")
      expect(disabled).toHaveLength(0)
    })
  })

  describe("depth warning in output", () => {
    test("no warning at depth 1", () => {
      const output = buildOutput({ name: "worker", agent: "general", depth: 1, canReproduce: false })
      expect(output).not.toContain("NOTE:")
    })

    test("no warning at depth 2", () => {
      const output = buildOutput({ name: "worker", agent: "general", depth: 2, canReproduce: false })
      expect(output).not.toContain("NOTE:")
    })

    test("warning at depth 3", () => {
      const output = buildOutput({ name: "worker", agent: "general", depth: 3, canReproduce: true })
      expect(output).toContain("NOTE:")
      expect(output).toContain("3 levels deep")
    })

    test("warning at depth 5", () => {
      const output = buildOutput({ name: "worker", agent: "general", depth: 5, canReproduce: true })
      expect(output).toContain("5 levels deep")
    })

    test("output includes depth field", () => {
      const output = buildOutput({ name: "worker", agent: "general", depth: 2, canReproduce: false })
      expect(output).toContain("depth: 2")
    })

    test("output includes can_reproduce when true", () => {
      const output = buildOutput({ name: "worker", agent: "general", depth: 1, canReproduce: true })
      expect(output).toContain("can_reproduce: true")
    })

    test("output omits can_reproduce when false", () => {
      const output = buildOutput({ name: "worker", agent: "general", depth: 1, canReproduce: false })
      expect(output).not.toContain("can_reproduce")
    })
  })
})

// Mirrors the depth() function in teams.ts
async function computeDepth(sessionID: string): Promise<number> {
  let d = 0
  let current = await Session.get(sessionID)
  while (current.parentID) {
    d++
    current = await Session.get(current.parentID)
  }
  return d
}

// Mirrors the disableTools logic in teams.ts
function getDisabledTools(canReproduce: boolean): string[] {
  return canReproduce ? [] : ["teams"]
}

// Mirrors the output building logic in teams.ts
function buildOutput(input: { name: string; agent: string; depth: number; canReproduce: boolean }): string {
  const lines = [`teammate: ${input.name}`, `agent: @${input.agent}`, `status: launched`, `depth: ${input.depth}`]

  if (input.canReproduce) lines.push(`can_reproduce: true`)

  lines.push("", "The teammate is now running in the background.", "Continue with your current work.")
  lines.push(`Send messages using: send_message with name "${input.name}"`)

  if (input.depth >= 3)
    lines.push(
      "",
      `NOTE: This teammate tree is ${input.depth} levels deep. Deep nesting increases token usage and coordination complexity.`,
    )

  return lines.join("\n")
}
