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

describe("US-14: send_message.txt content", () => {
  test("T-19: send_message.txt references name parameter as primary", async () => {
    const content = await Bun.file(path.join(projectRoot, "src/tool/send_message.txt")).text()
    expect(content).toContain("name")
    expect(content).toMatch(/name.*preferred|teammate.*name/i)
  })

  test("T-20: send_message.txt still references session_id as fallback", async () => {
    const content = await Bun.file(path.join(projectRoot, "src/tool/send_message.txt")).text()
    expect(content).toContain("session_id")
    expect(content).toMatch(/session_id.*fallback|fallback.*session_id/i)
  })

  test("T-21: send_message.txt references session-context as source", async () => {
    const content = await Bun.file(path.join(projectRoot, "src/tool/send_message.txt")).text()
    expect(content).toMatch(/session-context/)
  })
})

describe("US-12: Your name in session context", () => {
  test("T-01: Named child session shows Your name above Your session ID", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id, name: "researcher" })

        const result = await SystemPrompt.environment(model, child.id)
        const output = result.join("\n")

        expect(output).toContain("Your name: researcher")
        expect(output).toContain("Your session ID:")
        expect(output.indexOf("Your name: researcher")).toBeLessThan(output.indexOf("Your session ID:"))
        expect(output).toContain("<session-context>")

        await Session.remove(child.id)
        await Session.remove(parent.id)
      },
    })
  })

  test("T-02: Unnamed child session does NOT show Your name line", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        const result = await SystemPrompt.environment(model, child.id)
        const output = result.join("\n")

        expect(output).not.toContain("Your name:")
        expect(output).not.toContain("undefined")
        expect(output).not.toContain("null")
        expect(output).toContain("Your session ID:")
        expect(output).toContain("Parent session:")

        await Session.remove(child.id)
        await Session.remove(parent.id)
      },
    })
  })

  test("T-03: Session name with hyphens and underscores renders exactly", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({
          parentID: parent.id,
          name: "data-collector_v2",
        })

        const result = await SystemPrompt.environment(model, child.id)
        const output = result.join("\n")

        expect(output).toContain("Your name: data-collector_v2")
        expect(output).not.toContain("data collector v2")
        expect(output).not.toContain("data%2Dcollector")

        await Session.remove(child.id)
        await Session.remove(parent.id)
      },
    })
  })
})

describe("US-13: Archived filtering", () => {
  test("T-08: Archived named child is excluded from listing", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})
        const active = await Session.create({ parentID: parent.id, name: "alice" })
        const archived = await Session.create({ parentID: parent.id, name: "bob" })
        await Session.setArchived({ sessionID: archived.id, time: Date.now() })

        const result = await SystemPrompt.environment(model, parent.id)
        const output = result.join("\n")

        expect(output).toContain("alice")
        expect(output).not.toContain("bob")
        expect(output).toContain("Active teammates:")

        await Session.remove(active.id)
        await Session.remove(archived.id)
        await Session.remove(parent.id)
      },
    })
  })

  test("T-09: All children archived — root session returns no session-context", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const root = await Session.create({})
        const child1 = await Session.create({ parentID: root.id, name: "archived1" })
        const child2 = await Session.create({ parentID: root.id })
        await Session.setArchived({ sessionID: child1.id, time: Date.now() })
        await Session.setArchived({ sessionID: child2.id, time: Date.now() })

        const result = await SystemPrompt.environment(model, root.id)
        const output = result.join("\n")

        expect(output).not.toContain("<session-context>")
        expect(output).not.toContain("Active teammates:")
        expect(output).not.toContain("Child sessions:")
        expect(output).not.toContain("archived1")

        await Session.remove(child1.id)
        await Session.remove(child2.id)
        await Session.remove(root.id)
      },
    })
  })

  test("T-10: Archived named child does not count for heading logic", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})
        const named = await Session.create({ parentID: parent.id, name: "archived-mate" })
        await Session.setArchived({ sessionID: named.id, time: Date.now() })
        const unnamed = await Session.create({ parentID: parent.id })

        const result = await SystemPrompt.environment(model, parent.id)
        const output = result.join("\n")

        expect(output).toContain("Child sessions:")
        expect(output).not.toContain("Active teammates:")
        expect(output).not.toContain("Other child sessions:")
        expect(output).not.toContain("archived-mate")
        expect(output).not.toContain("Send messages using:")

        await Session.remove(named.id)
        await Session.remove(unnamed.id)
        await Session.remove(parent.id)
      },
    })
  })
})

describe("US-13: Parent name in child view", () => {
  test("T-15: Parent with name shows Name in child parent block", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        // Named parent
        const parent = await Session.create({ name: "orchestrator" })
        await Session.setTitle({ sessionID: parent.id, title: "Main task" })
        const child = await Session.create({ parentID: parent.id })

        const result = await SystemPrompt.environment(model, child.id)
        const output = result.join("\n")

        expect(output).toContain("Parent session:")
        expect(output).toContain("Name: orchestrator")
        expect(output).toContain(parent.id)
        expect(output).toContain("Title: Main task")

        await Session.remove(child.id)
        await Session.remove(parent.id)

        // Unnamed parent
        const parent2 = await Session.create({})
        await Session.setTitle({ sessionID: parent2.id, title: "Main task" })
        const child2 = await Session.create({ parentID: parent2.id })

        const result2 = await SystemPrompt.environment(model, child2.id)
        const output2 = result2.join("\n")

        expect(output2).toContain("Parent session:")
        expect(output2).not.toContain("Name:")
        expect(output2).toContain(parent2.id)
        expect(output2).toContain("Title: Main task")

        await Session.remove(child2.id)
        await Session.remove(parent2.id)
      },
    })
  })
})

describe("US-13: Active teammates listing", () => {
  test("T-04: Parent with named active children shows Active teammates with name-first format", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})
        const child1 = await Session.create({ parentID: parent.id, name: "researcher" })
        await Session.setTitle({ sessionID: child1.id, title: "Investigating API patterns" })
        const child2 = await Session.create({ parentID: parent.id, name: "architect" })
        await Session.setTitle({ sessionID: child2.id, title: "Designing module structure" })

        const result = await SystemPrompt.environment(model, parent.id)
        const output = result.join("\n")

        expect(output).toContain("Active teammates:")
        expect(output).toMatch(/- researcher \(ses_[a-zA-Z0-9]+\) \u2014 "Investigating API patterns"/)
        expect(output).toMatch(/- architect \(ses_[a-zA-Z0-9]+\) \u2014 "Designing module structure"/)
        expect(output).not.toContain("- ID:")
        expect(output).not.toContain("Child sessions:")

        await Session.remove(child1.id)
        await Session.remove(child2.id)
        await Session.remove(parent.id)
      },
    })
  })

  test("T-05: Parent with named teammates shows send_message instruction", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id, name: "alice" })

        const result = await SystemPrompt.environment(model, parent.id)
        const output = result.join("\n")

        expect(output).toContain("Active teammates:")
        expect(output).toContain("Send messages using: send_message with the teammate's name.")

        await Session.remove(child.id)
        await Session.remove(parent.id)
      },
    })
  })

  test("T-06: Parent with only unnamed children shows Child sessions legacy format", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})
        const child1 = await Session.create({ parentID: parent.id })
        await Session.setTitle({ sessionID: child1.id, title: "Background task" })
        const child2 = await Session.create({ parentID: parent.id })

        const result = await SystemPrompt.environment(model, parent.id)
        const output = result.join("\n")

        expect(output).toContain("Child sessions:")
        expect(output).not.toContain("Active teammates:")
        expect(output).not.toContain("Other child sessions:")
        expect(output).not.toContain("Send messages using:")
        expect(output).toContain("- ID:")

        await Session.remove(child1.id)
        await Session.remove(child2.id)
        await Session.remove(parent.id)
      },
    })
  })

  test("T-07: Mixed named and unnamed children show both sections", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})
        const named = await Session.create({ parentID: parent.id, name: "alice" })
        await Session.setTitle({ sessionID: named.id, title: "Research task" })
        const unnamed = await Session.create({ parentID: parent.id })
        await Session.setTitle({ sessionID: unnamed.id, title: "Background task" })

        const result = await SystemPrompt.environment(model, parent.id)
        const output = result.join("\n")

        expect(output).toContain("Active teammates:")
        expect(output).toContain("Other child sessions:")
        expect(output).toContain("alice")
        expect(output).toContain(unnamed.id)
        expect(output.indexOf("Active teammates:")).toBeLessThan(output.indexOf("Other child sessions:"))
        expect(output).toContain("Send messages using: send_message with the teammate's name.")

        await Session.remove(named.id)
        await Session.remove(unnamed.id)
        await Session.remove(parent.id)
      },
    })
  })
})

describe("US-13: Truncation", () => {
  test("T-11: Exactly 10 named children shows all with no truncation", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})
        const kids = []
        for (let i = 0; i < 10; i++) {
          const child = await Session.create({ parentID: parent.id, name: `agent${i}` })
          kids.push(child)
        }

        const result = await SystemPrompt.environment(model, parent.id)
        const output = result.join("\n")

        expect(output).toContain("Active teammates:")
        for (let i = 0; i < 10; i++) {
          expect(output).toContain(`agent${i}`)
        }
        expect(output).not.toContain("...and")
        expect(output).not.toContain("more")

        for (const child of kids) await Session.remove(child.id)
        await Session.remove(parent.id)
      },
    })
  })

  test("T-12: Exactly 11 named children shows 10 plus truncation message", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})
        const kids = []
        for (let i = 0; i < 11; i++) {
          const child = await Session.create({ parentID: parent.id, name: `agent${i}` })
          kids.push(child)
        }

        const result = await SystemPrompt.environment(model, parent.id)
        const output = result.join("\n")

        expect(output).toContain("Active teammates:")
        expect(output).toContain("...and 1 more. Use teams_status to see all.")
        const matches = output.match(/- agent\d+ \(/g)
        expect(matches?.length).toBe(10)

        for (const child of kids) await Session.remove(child.id)
        await Session.remove(parent.id)
      },
    })
  })

  test("T-13: More than 10 unnamed children shows truncation in legacy format", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})
        const kids = []
        for (let i = 0; i < 12; i++) {
          const child = await Session.create({ parentID: parent.id })
          kids.push(child)
        }

        const result = await SystemPrompt.environment(model, parent.id)
        const output = result.join("\n")

        expect(output).toContain("Child sessions:")
        expect(output).toContain("...and 2 more child sessions")
        expect(output).not.toContain("Use teams_status to see all")
        const matches = output.match(/- ID:/g)
        expect(matches?.length).toBe(10)

        for (const child of kids) await Session.remove(child.id)
        await Session.remove(parent.id)
      },
    })
  })

  test("T-14: Named child with title shows title after em dash", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})
        const child1 = await Session.create({ parentID: parent.id, name: "alice" })
        await Session.setTitle({ sessionID: child1.id, title: "Research agent" })
        const child2 = await Session.create({ parentID: parent.id, name: "bob" })

        const result = await SystemPrompt.environment(model, parent.id)
        const output = result.join("\n")

        expect(output).toMatch(/- alice \(ses_[a-zA-Z0-9]+\) \u2014 "Research agent"/)
        expect(output).toContain("\u2014")

        await Session.remove(child1.id)
        await Session.remove(child2.id)
        await Session.remove(parent.id)
      },
    })
  })
})

describe("US-13: Integration — backward compat and multi-level", () => {
  test("T-16: All unnamed hierarchy preserves legacy format exactly", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})
        await Session.setTitle({ sessionID: parent.id, title: "Parent task" })
        const child = await Session.create({ parentID: parent.id })
        await Session.setTitle({ sessionID: child.id, title: "Child task" })

        // Child's view
        const result1 = await SystemPrompt.environment(model, child.id)
        const output1 = result1.join("\n")

        expect(output1).toContain("<session-context>")
        expect(output1).not.toContain("Your name:")
        expect(output1).not.toContain("Name:")
        expect(output1).toContain("Parent session:")
        expect(output1).toContain(parent.id)
        expect(output1).toContain("Title: Parent task")

        // Parent's view
        const result2 = await SystemPrompt.environment(model, parent.id)
        const output2 = result2.join("\n")

        expect(output2).not.toContain("Your name:")
        expect(output2).not.toContain("Active teammates:")
        expect(output2).toContain("Child sessions:")
        expect(output2).toContain(child.id)

        await Session.remove(child.id)
        await Session.remove(parent.id)
      },
    })
  })

  test("T-17: Three-level hierarchy: unnamed grandparent, named parent, named child", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const grandparent = await Session.create({})
        const parent = await Session.create({ parentID: grandparent.id, name: "coordinator" })
        const child = await Session.create({ parentID: parent.id, name: "worker" })
        await Session.setTitle({ sessionID: child.id, title: "Subtask" })

        // Middle node (parent) view
        const result = await SystemPrompt.environment(model, parent.id)
        const output = result.join("\n")

        expect(output).toContain("Your name: coordinator")
        expect(output).toContain(parent.id)
        expect(output).toContain("Parent session:")
        expect(output).toContain(grandparent.id)
        // Grandparent is unnamed — no Name: line in parent block
        const parentBlock = output.split("Parent session:")[1]?.split("\n\n")[0] ?? ""
        expect(parentBlock).not.toContain("Name:")
        expect(output).toContain("Active teammates:")
        expect(output).toContain("worker")

        await Session.remove(child.id)
        await Session.remove(parent.id)
        await Session.remove(grandparent.id)
      },
    })
  })

  test("T-18: environment() returns string[] single element regardless of name", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({ name: "test" })
        const child = await Session.create({ parentID: parent.id, name: "child" })

        const result1 = await SystemPrompt.environment(model, parent.id)
        expect(Array.isArray(result1)).toBe(true)
        expect(result1.length).toBe(1)
        expect(typeof result1[0]).toBe("string")

        const result2 = await SystemPrompt.environment(model)
        expect(Array.isArray(result2)).toBe(true)
        expect(result2.length).toBe(1)
        expect(typeof result2[0]).toBe("string")

        await Session.remove(child.id)
        await Session.remove(parent.id)
      },
    })
  })
})
