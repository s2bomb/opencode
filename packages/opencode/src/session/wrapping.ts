import type { MessageV2 } from "./message-v2"
import { Session } from "."

/**
 * Ephemerally wraps agent-sourced messages with XML context tags.
 * Mutates the text parts in place (ephemeral — not persisted).
 */
export async function wrapAgentMessages(messages: MessageV2.WithParts[]) {
  for (const msg of messages) {
    if (msg.info.role !== "user") continue

    if (msg.info.source === "parent") {
      const name = msg.info.sourceName ?? "unknown"
      for (const part of msg.parts) {
        if (part.type !== "text" || part.ignored || part.synthetic) continue
        if (!part.text.trim()) continue
        part.text = [`<parent-agent-message name="${name}">`, part.text, `</parent-agent-message>`].join("\n")
      }
    }

    if (msg.info.source === "child") {
      const name = msg.info.sourceName ?? "unknown"
      const title = msg.info.sourceSessionID
        ? ((await Session.get(msg.info.sourceSessionID).catch(() => null))?.title ?? "unknown")
        : "unknown"
      for (const part of msg.parts) {
        if (part.type !== "text" || part.ignored || part.synthetic) continue
        if (!part.text.trim()) continue
        part.text = [
          `<child-agent-message name="${name}" sessionId="${msg.info.sourceSessionID ?? "unknown"}" title="${title}">`,
          part.text,
          `</child-agent-message>`,
        ].join("\n")
      }
    }
  }
}
