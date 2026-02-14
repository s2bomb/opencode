import z from "zod"
import { Session } from "../session"
import { Tool } from "./tool"
import DESCRIPTION from "./stop_teammate.txt"

export const StopTeammateTool = Tool.define("stop_teammate", {
  description: DESCRIPTION,
  parameters: z.object({
    name: z
      .string()
      .min(1, "Name must be at least 1 character")
      .max(50, "Name must not exceed 50 characters")
      .regex(/^[a-zA-Z0-9_-]+$/, "Name must contain only letters, numbers, hyphens, and underscores")
      .describe("The name of the teammate to stop"),
  }),
  async execute(params, ctx) {
    const all = await Session.children({ parentID: ctx.sessionID })

    if (all.length === 0) throw new Error("You have no teammates to stop")

    // Search active first to prevent name shadowing from archived teammates
    const active = all.filter((c) => !c.time.archived)
    const archived = all.filter((c) => c.time.archived)

    const match =
      active.find((c) => c.name?.toLowerCase() === params.name.toLowerCase()) ??
      archived.find((c) => c.name?.toLowerCase() === params.name.toLowerCase())

    if (!match) {
      const names = all
        .filter((c) => c.name)
        .map((c) => c.name!)
        .sort()
      if (names.length === 0) throw new Error(`No teammate named '${params.name}'. You have no named teammates.`)
      throw new Error(`No teammate named '${params.name}'. Available teammates: ${names.join(", ")}`)
    }

    const alreadyStopped = match.time.archived !== undefined

    if (!alreadyStopped) {
      await Session.archive({ sessionID: match.id, time: Date.now() })
    }

    const title = alreadyStopped ? `Teammate '${match.name}' is already stopped` : `Stopped teammate '${match.name}'`

    const output = alreadyStopped ? `Teammate '${match.name}' is already stopped` : `Stopped teammate '${match.name}'`

    return {
      title,
      metadata: {
        sessionId: match.id,
        name: match.name,
        ...(alreadyStopped && { alreadyStopped: true }),
      },
      output,
    }
  },
})
