import { Agent } from "../agent/agent"
import { Config } from "../config/config"
import { Session } from "../session"
import { MessageV2 } from "../session/message-v2"
import { PermissionNext } from "@/permission/next"

export namespace Subagent {
  export async function agents(caller?: Agent.Info) {
    const all = await Agent.list().then((x) => x.filter((a) => a.mode !== "primary"))
    return caller
      ? all.filter((a) => PermissionNext.evaluate("task", a.name, caller.permission).action !== "deny")
      : all
  }

  export function description(template: string, accessible: Agent.Info[]) {
    return template.replace(
      "{agents}",
      accessible
        .map((a) => `- ${a.name}: ${a.description ?? "This subagent should only be called manually by the user."}`)
        .join("\n"),
    )
  }

  export async function session(input: {
    parentID: string
    description: string
    name?: string
    agent: Agent.Info
    taskID?: string
    disableTools?: string[]
  }) {
    if (input.taskID) {
      const found = await Session.get(input.taskID).catch(() => {})
      if (found) return found
    }

    const config = await Config.get()
    const hasTaskPermission = input.agent.permission.some((rule) => rule.permission === "task")

    return await Session.create({
      parentID: input.parentID,
      name: input.name,
      title: input.description + ` (@${input.agent.name} subagent)`,
      permission: [
        { permission: "todowrite", pattern: "*", action: "deny" },
        { permission: "todoread", pattern: "*", action: "deny" },
        ...(hasTaskPermission ? [] : [{ permission: "task" as const, pattern: "*" as const, action: "deny" as const }]),
        ...(config.experimental?.primary_tools?.map((t) => ({
          pattern: "*",
          action: "allow" as const,
          permission: t,
        })) ?? []),
        ...(input.disableTools?.map((t) => ({
          pattern: "*",
          action: "deny" as const,
          permission: t,
        })) ?? []),
      ],
    })
  }

  export async function model(agent: Agent.Info, sessionID: string, messageID: string) {
    const msg = await MessageV2.get({ sessionID, messageID })
    if (msg.info.role !== "assistant") throw new Error("Not an assistant message")

    return (
      agent.model ?? {
        modelID: msg.info.modelID,
        providerID: msg.info.providerID,
      }
    )
  }
}
