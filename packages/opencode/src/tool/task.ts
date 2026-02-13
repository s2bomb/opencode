import { Tool } from "./tool"
import DESCRIPTION from "./task.txt"
import z from "zod"
import { Identifier } from "../id/id"
import { Agent } from "../agent/agent"
import { SessionPrompt } from "../session/prompt"
import { defer } from "@/util/defer"
import { Config } from "../config/config"
import { Subagent } from "./subagent"

const parameters = z.object({
  description: z.string().describe("A short (3-5 words) description of the task"),
  prompt: z.string().describe("The task for the agent to perform"),
  subagent_type: z.string().describe("The type of specialized agent to use for this task"),
  task_id: z
    .string()
    .describe(
      "This should only be set if you mean to resume a previous task (you can pass a prior task_id and the task will continue the same subagent session as before instead of creating a fresh one)",
    )
    .optional(),
  command: z.string().describe("The command that triggered this task").optional(),
})

export const TaskTool = Tool.define("task", async (ctx) => {
  const accessible = await Subagent.agents(ctx?.agent)
  const description = Subagent.description(DESCRIPTION, accessible)
  return {
    description,
    parameters,
    async execute(params: z.infer<typeof parameters>, ctx) {
      // Skip permission check when user explicitly invoked via @ or command subtask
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
      if (!agent) throw new Error(`Unknown agent type: ${params.subagent_type} is not a valid agent type`)

      const session = await Subagent.session({
        parentID: ctx.sessionID,
        description: params.description,
        agent,
        taskID: params.task_id,
      })

      const mdl = await Subagent.model(agent, ctx.sessionID, ctx.messageID)

      ctx.metadata({
        title: params.description,
        metadata: {
          sessionId: session.id,
          model: mdl,
        },
      })

      const messageID = Identifier.ascending("message")

      function cancel() {
        SessionPrompt.cancel(session.id)
      }
      ctx.abort.addEventListener("abort", cancel)
      using _ = defer(() => ctx.abort.removeEventListener("abort", cancel))
      const parts = await SessionPrompt.resolvePromptParts(params.prompt)

      const hasTask = agent.permission.some((r) => r.permission === "task")
      const config = await Config.get()

      const result = await SessionPrompt.prompt({
        messageID,
        sessionID: session.id,
        source: "parent",
        model: {
          modelID: mdl.modelID,
          providerID: mdl.providerID,
        },
        agent: agent.name,
        tools: {
          todowrite: false,
          todoread: false,
          ...(hasTask ? {} : { task: false }),
          ...Object.fromEntries((config.experimental?.primary_tools ?? []).map((t) => [t, false])),
        },
        parts,
      })

      const text = result.parts.findLast((x) => x.type === "text")?.text ?? ""

      const output = [
        `task_id: ${session.id} (for resuming to continue this task if needed)`,
        "",
        "<task_result>",
        text,
        "</task_result>",
      ].join("\n")

      return {
        title: params.description,
        metadata: {
          sessionId: session.id,
          model: mdl,
        },
        output,
      }
    },
  }
})
