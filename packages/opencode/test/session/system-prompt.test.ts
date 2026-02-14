import { describe, expect, test } from "bun:test"
import path from "path"
import { Session } from "../../src/session"
import { SystemPrompt } from "../../src/session/system"
import { Log } from "../../src/util/log"
import { Instance } from "../../src/project/instance"

const projectRoot = path.join(__dirname, "../..")
Log.init({ print: false })

const model = {
  api: { id: "test-model" },
  providerID: "test",
} as any

describe("SystemPrompt.environment with session context", () => {
  test("root session with no children has no session-context block", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const session = await Session.create({})
        const result = await SystemPrompt.environment(model, session.id)
        const output = result.join("\n")

        expect(output).not.toContain("<session-context>")

        await Session.remove(session.id)
      },
    })
  })

  test("child session includes parent info", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})
        await Session.setTitle({ sessionID: parent.id, title: "Parent task" })

        const child = await Session.create({ parentID: parent.id })
        await Session.setTitle({ sessionID: child.id, title: "Child task" })

        const result = await SystemPrompt.environment(model, child.id)
        const output = result.join("\n")

        expect(output).toContain("<session-context>")
        expect(output).toContain(parent.id)
        expect(output).toContain("Parent task")

        await Session.remove(child.id)
        await Session.remove(parent.id)
      },
    })
  })

  test("parent session includes children info", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})

        const child1 = await Session.create({ parentID: parent.id })
        await Session.setTitle({ sessionID: child1.id, title: "Research agent" })

        const child2 = await Session.create({ parentID: parent.id })
        await Session.setTitle({ sessionID: child2.id, title: "Code review agent" })

        const result = await SystemPrompt.environment(model, parent.id)
        const output = result.join("\n")

        expect(output).toContain("<session-context>")
        expect(output).toContain(child1.id)
        expect(output).toContain(child2.id)
        expect(output).toContain("Research agent")
        expect(output).toContain("Code review agent")

        await Session.remove(child1.id)
        await Session.remove(child2.id)
        await Session.remove(parent.id)
      },
    })
  })

  test("nested session (both parent and children) includes both", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const grandparent = await Session.create({})
        await Session.setTitle({ sessionID: grandparent.id, title: "Grandparent task" })

        const parent = await Session.create({ parentID: grandparent.id })
        await Session.setTitle({ sessionID: parent.id, title: "Parent task" })

        const child = await Session.create({ parentID: parent.id })
        await Session.setTitle({ sessionID: child.id, title: "Child task" })

        const result = await SystemPrompt.environment(model, parent.id)
        const output = result.join("\n")

        expect(output).toContain("<session-context>")
        expect(output).toContain(grandparent.id)
        expect(output).toContain(child.id)

        await Session.remove(child.id)
        await Session.remove(parent.id)
        await Session.remove(grandparent.id)
      },
    })
  })

  test("more than 10 children shows truncation", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})

        const children = []
        for (let i = 0; i < 12; i++) {
          const child = await Session.create({ parentID: parent.id })
          await Session.setTitle({ sessionID: child.id, title: `Child ${i + 1}` })
          children.push(child)
        }

        const result = await SystemPrompt.environment(model, parent.id)
        const output = result.join("\n")

        expect(output).toContain("<session-context>")
        expect(output).toContain("...and 2 more child sessions")

        // Count occurrences of "ID:" in the children section
        const childrenSection = output.split("Child sessions:")[1]
        const idMatches = childrenSection?.match(/- ID:/g)
        expect(idMatches?.length).toBe(10)

        for (const child of children) {
          await Session.remove(child.id)
        }
        await Session.remove(parent.id)
      },
    })
  })
})
