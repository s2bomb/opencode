import { Ripgrep } from "../file/ripgrep"

import { Instance } from "../project/instance"

import PROMPT_ANTHROPIC from "./prompt/anthropic.txt"
import PROMPT_ANTHROPIC_WITHOUT_TODO from "./prompt/qwen.txt"
import PROMPT_BEAST from "./prompt/beast.txt"
import PROMPT_GEMINI from "./prompt/gemini.txt"

import PROMPT_CODEX from "./prompt/codex_header.txt"
import PROMPT_TRINITY from "./prompt/trinity.txt"
import type { Provider } from "@/provider/provider"
import { Session } from "."

export namespace SystemPrompt {
  export function instructions() {
    return PROMPT_CODEX.trim()
  }

  export function provider(model: Provider.Model) {
    if (model.api.id.includes("gpt-5")) return [PROMPT_CODEX]
    if (model.api.id.includes("gpt-") || model.api.id.includes("o1") || model.api.id.includes("o3"))
      return [PROMPT_BEAST]
    if (model.api.id.includes("gemini-")) return [PROMPT_GEMINI]
    if (model.api.id.includes("claude")) return [PROMPT_ANTHROPIC]
    if (model.api.id.toLowerCase().includes("trinity")) return [PROMPT_TRINITY]
    return [PROMPT_ANTHROPIC_WITHOUT_TODO]
  }

  export async function environment(model: Provider.Model, sessionID?: string) {
    const project = Instance.project
    const base = [
      `You are powered by the model named ${model.api.id}. The exact model ID is ${model.providerID}/${model.api.id}`,
      `Here is some useful information about the environment you are running in:`,
      `<env>`,
      `  Working directory: ${Instance.directory}`,
      `  Is directory a git repo: ${project.vcs === "git" ? "yes" : "no"}`,
      `  Platform: ${process.platform}`,
      `  Today's date: ${new Date().toDateString()}`,
      `</env>`,
      `<directories>`,
      `  ${
        project.vcs === "git" && false
          ? await Ripgrep.tree({
              cwd: Instance.directory,
              limit: 50,
            })
          : ""
      }`,
      `</directories>`,
    ]

    if (!sessionID) return [base.join("\n")]

    const context = await buildSessionContext(sessionID)
    if (!context) return [base.join("\n")]

    return [[...base, context].join("\n")]
  }

  async function buildSessionContext(sessionID: string) {
    try {
      const session = await Session.get(sessionID)
      const children = await Session.children(sessionID)
      const active = children.filter((c) => !c.time.archived)

      if (!session.parentID && active.length === 0) return null

      const LIMIT = 10
      const lines = [`<session-context>`]

      // Region 1: Identity
      if (session.name) lines.push(`Your name: ${session.name}`)
      lines.push(`Your session ID: ${sessionID}`, ``)

      // Region 2: Parent
      if (session.parentID) {
        const parent = await Session.get(session.parentID)
        lines.push(`Parent session:`)
        if (parent.name) lines.push(`  Name: ${parent.name}`)
        lines.push(`  ID: ${parent.id}`, `  Title: ${parent.title}`, ``)
      }

      // Region 3: Children
      const named = active.filter((c) => c.name)
      const unnamed = active.filter((c) => !c.name)

      if (named.length > 0) {
        lines.push(`Active teammates:`)
        const cap = Math.min(named.length, LIMIT)
        for (let i = 0; i < cap; i++) {
          lines.push(`  - ${named[i].name} (${named[i].id}) \u2014 "${named[i].title}"`)
        }
        if (named.length > LIMIT) {
          lines.push(`  ...and ${named.length - LIMIT} more. Use teams_status to see all.`)
        }
        lines.push(``)
        lines.push(`Send messages using: send_message with the teammate's name.`)
        lines.push(``)
      }

      if (unnamed.length > 0) {
        lines.push(named.length > 0 ? `Other child sessions:` : `Child sessions:`)
        const cap = Math.min(unnamed.length, LIMIT)
        for (let i = 0; i < cap; i++) {
          lines.push(`  - ID: ${unnamed[i].id}, Title: ${unnamed[i].title}`)
        }
        if (unnamed.length > LIMIT) {
          lines.push(`  ...and ${unnamed.length - LIMIT} more child sessions`)
        }
        lines.push(``)
      }

      lines.push(`</session-context>`)
      return lines.join("\n")
    } catch {
      return null
    }
  }
}
