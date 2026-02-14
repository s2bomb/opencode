import z from "zod"
import { Agent } from "../agent/agent"
import { Identifier } from "../id/id"
import { SessionPrompt } from "../session/prompt"
import { Tool } from "./tool"
import { Subagent } from "./subagent"
import { Log } from "../util/log"
import { Config } from "../config/config"
import { Session } from "../session"
import DESCRIPTION from "./teams.txt"

const log = Log.create({ service: "tool.teams" })

const parameters = z.object({
  name: z
    .string()
    .min(1, "Name must be at least 1 character")
    .max(50, "Name must not exceed 50 characters")
    .regex(/^[a-zA-Z0-9_-]+$/, "Name must contain only letters, numbers, hyphens, and underscores")
    .describe("A unique name for this teammate (e.g., 'researcher', 'architect')"),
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

      // Check name uniqueness among active children
      const siblings = await Session.children(ctx.sessionID)
      const active = siblings.filter((c) => !c.time.archived)
      const duplicate = active.find((c) => c.name?.toLowerCase() === params.name.toLowerCase())
      if (duplicate) {
        const names = active
          .filter((c) => c.name)
          .map((c) => c.name)
          .join(", ")
        throw new Error(`Teammate named '${params.name}' already exists. Active teammates: ${names}`)
      }

      const session = await Subagent.session({
        parentID: ctx.sessionID,
        description: params.description,
        name: params.name,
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
        `teammate: ${params.name}`,
        `agent: @${agent.name}`,
        `status: launched`,
        "",
        "The teammate is now running in the background.",
        "Continue with your current work.",
        `Send messages using: send_message with name "${params.name}"`,
      ].join("\n")

      return {
        title: params.description,
        metadata: { sessionId: session.id, name: params.name, model: mdl },
        output,
      }
    },
  }
})
