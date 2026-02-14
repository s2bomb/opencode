import z from "zod"
import { Session } from "../session"
import { SessionPrompt } from "../session/prompt"
import { Tool } from "./tool"
import { Log } from "../util/log"

const log = Log.create({ service: "tool.done" })

export const DoneTool = Tool.define("done", {
  description:
    "Signal that your work is complete and archive your session. " +
    "After calling this tool, finish your response without making additional tool calls. " +
    "Optionally provide a summary that will be sent to your parent before archiving.",
  parameters: z.object({
    summary: z.string().optional().describe("Optional summary message to send to the parent before archiving"),
  }),
  async execute(params, ctx) {
    const session = await Session.get(ctx.sessionID)

    if (!session.parentID) {
      return {
        title: "Error",
        metadata: { archived: false, summarySent: false, parentID: undefined as string | undefined },
        output: "Cannot use done tool: This session has no parent. Only teammate sessions can self-terminate.",
      }
    }

    if (session.time.archived) {
      return {
        title: "Already Complete",
        metadata: { archived: true, summarySent: false, parentID: session.parentID as string | undefined },
        output: "This session has already been archived.",
      }
    }

    let sent = false

    if (params.summary && params.summary.trim()) {
      const parent = await Session.get(session.parentID).catch(() => undefined)
      if (parent && !parent.time.archived) {
        const msgs = await Session.messages({ sessionID: session.parentID })
        const last = msgs.filter((m) => m.info.role === "user").at(-1)
        const agent = last?.info.role === "user" ? last.info.agent : "build"
        const model =
          last?.info.role === "user"
            ? last.info.model
            : { providerID: "anthropic", modelID: "claude-sonnet-4-20250514" }

        await SessionPrompt.prompt({
          sessionID: session.parentID,
          source: "child",
          sourceSessionID: ctx.sessionID,
          sourceName: session.name,
          noReply: true,
          agent,
          model,
          parts: [{ type: "text", text: params.summary }],
        })

        SessionPrompt.loop({ sessionID: session.parentID }).catch((error) => {
          log.error("loop failed", { sessionID: session.parentID, error })
        })

        sent = true
      }
    }

    await Session.archive({ sessionID: ctx.sessionID, time: Date.now() })

    const output = sent
      ? "Work complete. Session archived. Summary sent to parent."
      : "Work complete. Session archived."

    return {
      title: "Work Complete",
      metadata: { archived: true, summarySent: sent, parentID: session.parentID as string | undefined },
      output,
    }
  },
})
