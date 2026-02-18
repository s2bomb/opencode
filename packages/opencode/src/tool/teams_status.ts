import z from "zod"
import { Session } from "../session"
import { SessionStatus } from "../session/status"
import { Tool } from "./tool"
import DESCRIPTION from "./teams_status.txt"

const parameters = z.object({
  session_id: z
    .string()
    .describe("Optional: check a specific session ID. If omitted, checks all background tasks.")
    .optional(),
})

export const TeamsStatusTool = Tool.define("teams_status", {
  description: DESCRIPTION,
  parameters,
  async execute(params, ctx) {
    const children = params.session_id
      ? [await Session.get(params.session_id).catch(() => undefined)].filter((x): x is Session.Info => x !== undefined)
      : await Session.children(ctx.sessionID)

    if (children.length === 0) {
      return {
        title: "Background tasks",
        metadata: { count: 0, statuses: [] },
        output: "No background tasks found for this session.",
      }
    }

    const statuses = await Promise.all(
      children.map(async (child) => {
        const status = SessionStatus.get(child.id)
        const messages = await Session.messages({ sessionID: child.id })

        const lastAssistant = messages.filter((m) => m.info.role === "assistant").at(-1)

        const text = lastAssistant?.parts.findLast((p) => p.type === "text")?.text

        const toolParts = messages
          .filter((m) => m.info.role === "assistant")
          .flatMap((m) => m.parts.filter((p) => p.type === "tool"))

        if (status.type === "busy") {
          return {
            sessionId: child.id,
            name: child.name,
            title: child.title ?? "Untitled",
            status: "running" as const,
            tools: toolParts.length,
          }
        }

        if (status.type === "retry") {
          return {
            sessionId: child.id,
            name: child.name,
            title: child.title ?? "Untitled",
            status: "retrying" as const,
            message: status.message,
          }
        }

        // Status is idle — check finish field to distinguish completed from interrupted
        const finish = lastAssistant?.info.role === "assistant" ? (lastAssistant.info as any).finish : undefined
        const completed = finish && !["tool-calls", "unknown"].includes(finish)

        // Check if last tool call was standby
        const lastTool = lastAssistant?.parts.findLast((p) => p.type === "tool") as
          | { type: "tool"; tool: string; metadata?: Record<string, unknown> }
          | undefined
        if (completed && lastTool?.tool === "standby") {
          const reason =
            typeof lastTool.metadata?.reason === "string" ? lastTool.metadata.reason : "Waiting for instructions"
          return {
            sessionId: child.id,
            name: child.name,
            title: child.title ?? "Untitled",
            status: "standby" as const,
            reason,
          }
        }

        if (completed && text) {
          return {
            sessionId: child.id,
            name: child.name,
            title: child.title ?? "Untitled",
            status: "completed" as const,
            tools: toolParts.length,
            result: text,
          }
        }

        return {
          sessionId: child.id,
          name: child.name,
          title: child.title ?? "Untitled",
          status: "unknown" as const,
        }
      }),
    )

    const lines = statuses.map((s) => {
      const id = s.name ? `${s.name} (${s.sessionId})` : s.sessionId
      if (s.status === "running") return `- ${id}: RUNNING (${s.tools} tool calls so far)`
      if (s.status === "retrying") return `- ${id}: RETRYING — ${s.message}`
      if (s.status === "standby") return `- ${id}: STANDBY — ${s.reason}`
      if (s.status === "completed")
        return [`- ${id}: COMPLETED (${s.tools} tool calls)`, `  Result: ${s.result}`].join("\n")
      return `- ${id}: UNKNOWN (session may have been interrupted)`
    })

    const output = [`Background tasks (${statuses.length}):`, "", ...lines].join("\n")

    return {
      title: `${statuses.length} background tasks`,
      metadata: { count: statuses.length, statuses },
      output,
    }
  },
})
