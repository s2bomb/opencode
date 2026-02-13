import z from "zod"
import { Session } from "../session"
import { SessionPrompt } from "../session/prompt"
import { Tool } from "./tool"
import { Log } from "../util/log"
import DESCRIPTION from "./send_message.txt"

const log = Log.create({ service: "tool.send_message" })

const parameters = z.object({
  session_id: z.string().describe("The session ID of the subagent to send a message to"),
  message: z.string().describe("The message to send to the subagent"),
})

export const SendMessageTool = Tool.define("send_message", {
  description: DESCRIPTION,
  parameters,
  async execute(params, ctx) {
    // Validate target session exists
    const target = await Session.get(params.session_id).catch(() => {
      throw new Error(`Session ${params.session_id} not found`)
    })

    // Validate parent-child relationship
    if (target.parentID !== ctx.sessionID) {
      throw new Error(`Session ${params.session_id} is not a child of the current session`)
    }

    // Get last user message to resolve agent and model
    const messages = await Session.messages({ sessionID: params.session_id })
    const lastUserMessage = messages.filter((m) => m.info.role === "user").at(-1)

    const agent = lastUserMessage?.info.role === "user" ? lastUserMessage.info.agent : "build"
    const model =
      lastUserMessage?.info.role === "user"
        ? lastUserMessage.info.model
        : { providerID: "anthropic", modelID: "claude-sonnet-4-20250514" }

    // Inject message with source: "parent"
    const message = await SessionPrompt.prompt({
      sessionID: params.session_id,
      source: "parent",
      noReply: true,
      agent,
      model,
      parts: [{ type: "text", text: params.message }],
    })

    // Fire-and-forget loop to handle both busy and idle children
    SessionPrompt.loop({ sessionID: params.session_id }).catch((error) => {
      log.error("loop failed", { sessionID: params.session_id, error })
    })

    const preview = params.message.length > 100 ? params.message.slice(0, 100) + "..." : params.message

    return {
      title: `Message sent to ${target.title}`,
      metadata: {
        sessionId: params.session_id,
        messageId: message.info.id,
      },
      output: `Message sent to subagent session ${params.session_id} (${target.title}):\n\n${preview}`,
    }
  },
})
