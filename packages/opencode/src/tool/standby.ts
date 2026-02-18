import z from "zod"
import { Session } from "../session"
import { Tool } from "./tool"
import DESCRIPTION from "./standby.txt"

export const StandbyTool = Tool.define("standby", {
  description: DESCRIPTION,
  parameters: z.object({
    reason: z.string().optional().describe("Optional reason for entering standby (shown to parent in teams_status)"),
  }),
  async execute(params, ctx) {
    const session = await Session.get(ctx.sessionID)

    if (!session.parentID) {
      return {
        title: "Error",
        metadata: { standby: false, reason: "" },
        output: "Cannot enter standby: This session has no parent. Only teammate sessions can use standby.",
      }
    }

    if (session.time.archived) {
      return {
        title: "Error",
        metadata: { standby: false, reason: "" },
        output: "Cannot enter standby: This session has been archived.",
      }
    }

    const reason = params.reason?.trim() || "Waiting for instructions"

    return {
      title: "Standby",
      metadata: { standby: true, reason },
      output: [
        `Entering standby mode: ${reason}`,
        "",
        "Your session remains alive. You will resume when your parent sends a message.",
        "Do NOT make any more tool calls after this response.",
      ].join("\n"),
    }
  },
})
