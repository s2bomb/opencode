import { describe, expect, test } from "bun:test"
import path from "path"
import { Session } from "../../src/session"
import { Log } from "../../src/util/log"
import { Instance } from "../../src/project/instance"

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
