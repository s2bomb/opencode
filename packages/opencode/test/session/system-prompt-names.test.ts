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
