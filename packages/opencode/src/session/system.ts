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

      if (!session.parentID && children.length === 0) return null

      const lines = [`<session-context>`, `Your session ID: ${sessionID}`, ``]

      if (session.parentID) {
        const parent = await Session.get(session.parentID)
        lines.push(`Parent session:`, `  ID: ${parent.id}`, `  Title: ${parent.title}`, ``)
      }

      if (children.length > 0) {
        lines.push(`Child sessions:`)
        const limit = Math.min(children.length, 10)
        for (let i = 0; i < limit; i++) {
          lines.push(`  - ID: ${children[i].id}, Title: ${children[i].title}`)
        }
        if (children.length > 10) {
          lines.push(`  ...and ${children.length - 10} more child sessions`)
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
