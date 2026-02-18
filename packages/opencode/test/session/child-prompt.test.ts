import { describe, expect, test } from "bun:test"
import path from "path"
import { Session } from "../../src/session"
import { Log } from "../../src/util/log"
import { Instance } from "../../src/project/instance"
import { MessageV2 } from "../../src/session/message-v2"
import { Identifier } from "../../src/id/id"

const projectRoot = path.join(__dirname, "../..")
Log.init({ print: false })

describe("child session", () => {
  test("should create child session with parentID", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})
        expect(parent).toBeDefined()
        expect(parent.id).toBeDefined()

        const child = await Session.create({ parentID: parent.id })
        expect(child).toBeDefined()
        expect(child.id).toBeDefined()
        expect(child.parentID).toBe(parent.id)

        await Session.remove(child.id)
        await Session.remove(parent.id)
      },
    })
  })

  test("should create multiple child sessions with same parent", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})

        const child1 = await Session.create({ parentID: parent.id })
        const child2 = await Session.create({ parentID: parent.id })

        expect(child1.parentID).toBe(parent.id)
        expect(child2.parentID).toBe(parent.id)
        expect(child1.id).not.toBe(child2.id)

        await Session.remove(child1.id)
        await Session.remove(child2.id)
        await Session.remove(parent.id)
      },
    })
  })

  test("parent session should not have parentID", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})

        expect(parent.parentID).toBeUndefined()

        await Session.remove(parent.id)
      },
    })
  })
})

describe("child message wrapping", () => {
  test("child message parts should have correct source attribution", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        // Create a user message with source="child" and sourceSessionID
        const msg = {
          id: Identifier.ascending("message"),
          sessionID: parent.id,
          role: "user" as const,
          time: { created: Date.now() },
          source: "child" as const,
          sourceSessionID: child.id,
          agent: "code",
          model: { providerID: "test", modelID: "test" },
        }

        await Session.updateMessage(msg)

        const textPart = {
          id: Identifier.ascending("part"),
          messageID: msg.id,
          sessionID: parent.id,
          type: "text" as const,
          text: "Here are the results from my analysis",
        }
        await Session.updatePart(textPart)

        // Verify the message was stored with correct source
        const messages: MessageV2.WithParts[] = []
        for await (const m of MessageV2.stream(parent.id)) {
          messages.push(m)
        }

        const childMsg = messages.find((m) => m.info.role === "user" && m.info.source === "child")
        expect(childMsg).toBeDefined()
        expect(childMsg!.info.sourceSessionID).toBe(child.id)
        expect(
          childMsg!.parts.some((p) => p.type === "text" && p.text === "Here are the results from my analysis"),
        ).toBe(true)

        await Session.remove(child.id)
        await Session.remove(parent.id)
      },
    })
  })

  test("human messages should not have source attribution", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const session = await Session.create({})

        const msg = {
          id: Identifier.ascending("message"),
          sessionID: session.id,
          role: "user" as const,
          time: { created: Date.now() },
          agent: "code",
          model: { providerID: "test", modelID: "test" },
        }

        await Session.updateMessage(msg)

        const textPart = {
          id: Identifier.ascending("part"),
          messageID: msg.id,
          sessionID: session.id,
          type: "text" as const,
          text: "Hello world",
        }
        await Session.updatePart(textPart)

        const messages: MessageV2.WithParts[] = []
        for await (const m of MessageV2.stream(session.id)) {
          messages.push(m)
        }

        const userMsg = messages.find((m) => m.info.role === "user")
        expect(userMsg).toBeDefined()
        expect(userMsg!.info.source).toBeUndefined()
        expect(userMsg!.info.sourceSessionID).toBeUndefined()

        await Session.remove(session.id)
      },
    })
  })

  test("parent messages should retain parent source", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const parent = await Session.create({})
        const child = await Session.create({ parentID: parent.id })

        const msg = {
          id: Identifier.ascending("message"),
          sessionID: child.id,
          role: "user" as const,
          time: { created: Date.now() },
          source: "parent" as const,
          sourceSessionID: parent.id,
          agent: "code",
          model: { providerID: "test", modelID: "test" },
        }

        await Session.updateMessage(msg)

        const textPart = {
          id: Identifier.ascending("part"),
          messageID: msg.id,
          sessionID: child.id,
          type: "text" as const,
          text: "Do this task for me",
        }
        await Session.updatePart(textPart)

        const messages: MessageV2.WithParts[] = []
        for await (const m of MessageV2.stream(child.id)) {
          messages.push(m)
        }

        const parentMsg = messages.find((m) => m.info.role === "user" && m.info.source === "parent")
        expect(parentMsg).toBeDefined()
        expect(parentMsg!.info.sourceSessionID).toBe(parent.id)

        await Session.remove(child.id)
        await Session.remove(parent.id)
      },
    })
  })
})
