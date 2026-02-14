import { describe, expect, test } from "bun:test"
import { MessageV2 } from "../../src/session/message-v2"
import { SessionPrompt } from "../../src/session/prompt"

describe("source attribution schema", () => {
  test("T-01: MessageV2.User accepts sourceName as optional string", () => {
    const base = {
      id: "msg_test",
      sessionID: "ses_test",
      role: "user" as const,
      time: { created: Date.now() },
      agent: "build",
      model: { providerID: "test", modelID: "test" },
    }
    const with_name = MessageV2.User.safeParse({ ...base, sourceName: "researcher" })
    const without = MessageV2.User.safeParse(base)
    expect(with_name.success).toBe(true)
    expect(without.success).toBe(true)
    if (with_name.success) expect(with_name.data.sourceName).toBe("researcher")
    if (without.success) expect(without.data.sourceName).toBeUndefined()
  })

  test("T-02: legacy message without sourceName parses", () => {
    const legacy = {
      id: "msg_legacy",
      sessionID: "ses_test",
      role: "user" as const,
      time: { created: Date.now() },
      source: "child" as const,
      sourceSessionID: "ses_child",
      agent: "build",
      model: { providerID: "test", modelID: "test" },
    }
    const result = MessageV2.User.safeParse(legacy)
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.sourceName).toBeUndefined()
      expect(result.data.source).toBe("child")
      expect(result.data.sourceSessionID).toBe("ses_child")
    }
  })

  test("T-03: PromptInput accepts and preserves sourceName", () => {
    const input = {
      sessionID: "ses_test",
      source: "child" as const,
      sourceSessionID: "ses_child",
      sourceName: "architect",
      parts: [{ type: "text" as const, text: "hello" }],
    }
    const result = SessionPrompt.PromptInput.safeParse(input)
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.sourceName).toBe("architect")

    const without = SessionPrompt.PromptInput.safeParse({
      sessionID: "ses_test",
      parts: [{ type: "text" as const, text: "hello" }],
    })
    expect(without.success).toBe(true)
    if (without.success) expect(without.data.sourceName).toBeUndefined()
  })
})
