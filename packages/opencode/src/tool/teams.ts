import z from "zod"
import { Agent } from "../agent/agent"
import { Identifier } from "../id/id"
import { SessionPrompt } from "../session/prompt"
import { Tool } from "./tool"
import { Subagent } from "./subagent"
import { Log } from "../util/log"
import { Config } from "../config/config"
import DESCRIPTION from "./teams.txt"

const log = Log.create({ service: "tool.teams" })

const parameters = z.object({
  description: z.string().describe("A short (3-5 words) description of the task"),
  prompt: z.string().describe("The task for the agent to perform"),
  subagent_type: z.string().describe("The type of specialized agent to use for this task"),
})

export const TeamsTool = Tool.define("teams", async (ctx) => {
  const accessible = await Subagent.agents(ctx?.agent)
  const description = Subagent.description(DESCRIPTION, accessible)
  return {
    description,
    parameters,
    async execute(params: z.infer<typeof parameters>, ctx) {
      if (!ctx.extra?.bypassAgentCheck) {
        await ctx.ask({
          permission: "task",
          patterns: [params.subagent_type],
          always: ["*"],
          metadata: {
            description: params.description,
            subagent_type: params.subagent_type,
          },
        })
      }

      const agent = await Agent.get(params.subagent_type)
      if (!agent) throw new Error(`Unknown agent type: ${params.subagent_type}`)

      const session = await Subagent.session({
        parentID: ctx.sessionID,
        description: params.description,
        agent,
        disableTools: ["teams"],
      })

      const mdl = await Subagent.model(agent, ctx.sessionID, ctx.messageID)

      ctx.metadata({
        title: params.description,
        metadata: { sessionId: session.id, model: mdl },
      })

      const messageID = Identifier.ascending("message")
      const parts = await SessionPrompt.resolvePromptParts(params.prompt)
      const hasTask = agent.permission.some((r) => r.permission === "task")
      const config = await Config.get()

      const cancel = () => SessionPrompt.cancel(session.id)
      ctx.abort.addEventListener("abort", cancel)

      const promise = SessionPrompt.prompt({
        messageID,
        sessionID: session.id,
        source: "parent",
        model: { modelID: mdl.modelID, providerID: mdl.providerID },
        agent: agent.name,
        tools: {
          todowrite: false,
          todoread: false,
          teams: false,
          ...(hasTask ? {} : { task: false }),
          ...Object.fromEntries((config.experimental?.primary_tools ?? []).map((t) => [t, false])),
        },
        parts,
      })

      promise
        .finally(() => {
          ctx.abort.removeEventListener("abort", cancel)
        })
        .catch((error) => {
          log.error("background session failed", {
            sessionID: session.id,
            parentID: ctx.sessionID,
            error: error instanceof Error ? error.message : String(error),
          })
        })

      const output = [
        `task_id: ${session.id}`,
        `agent: @${agent.name}`,
        `status: launched`,
        "",
        "The task is now running in the background.",
        "Continue with your current work.",
        "Use the teams_status tool to check on background tasks when needed.",
      ].join("\n")

      return {
        title: params.description,
        metadata: { sessionId: session.id, model: mdl },
        output,
      }
    },
  }
})
