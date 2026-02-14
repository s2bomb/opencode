import z from "zod"
import { Session } from "../session"
import { SessionPrompt } from "../session/prompt"
import { MessageV2 } from "../session/message-v2"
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
    // Safety: Block self-messaging (US-17)
    if (params.session_id === ctx.sessionID) {
      throw new Error("Cannot send a message to your own session")
    }

    // Safety: Rate limiting (US-15) - max 5 messages per target per turn
    const RATE_LIMIT = 5
    const parts = await MessageV2.parts(ctx.messageID)
    const sendMessageCalls = parts.filter(
      (p) =>
        p.type === "tool" &&
        p.tool === "send_message" &&
        p.state.status !== "pending" &&
        p.state.input?.session_id === params.session_id,
    )

    if (sendMessageCalls.length >= RATE_LIMIT) {
      throw new Error(
        `Rate limit exceeded: too many messages sent to session ${params.session_id} in this turn. Wait for a response before sending more.`,
      )
    }

    // Validate both current and target sessions exist
    const current = await Session.get(ctx.sessionID).catch(() => {
      throw new Error(`Current session ${ctx.sessionID} not found`)
    })

    const target = await Session.get(params.session_id).catch(() => {
      throw new Error(`Session ${params.session_id} not found`)
    })

    // Safety: Block archived sessions (US-16)
    if (target.time.archived !== undefined) {
      throw new Error(`Session ${params.session_id} is archived and cannot receive messages`)
    }

    // Direction auto-detection (US-3, US-4)
    const isChild = target.parentID === ctx.sessionID // target is my child
    const isParent = current.parentID === params.session_id // target is my parent

    let source: "parent" | "child"
    if (isChild) {
      source = "parent"
    } else if (isParent) {
      source = "child"
    } else {
      throw new Error(
        `Session ${params.session_id} is not your parent or child. You can only message sessions in your direct parent-child relationship.`,
      )
    }

    // Get last user message to resolve agent and model (existing pattern)
    const messages = await Session.messages({ sessionID: params.session_id })
    const lastUserMessage = messages.filter((m) => m.info.role === "user").at(-1)

    const agent = lastUserMessage?.info.role === "user" ? lastUserMessage.info.agent : "build"
    const model =
      lastUserMessage?.info.role === "user"
        ? lastUserMessage.info.model
        : { providerID: "anthropic", modelID: "claude-sonnet-4-20250514" }

    // Inject message with detected source and sourceSessionID (US-11)
    const message = await SessionPrompt.prompt({
      sessionID: params.session_id,
      source, // ← DYNAMIC (was hardcoded "parent")
      sourceSessionID: ctx.sessionID, // ← NEW FIELD (sender's ID)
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
      output: `Message sent to ${source === "parent" ? "child" : "parent"} session ${params.session_id} (${target.title}):\n\n${preview}`,
    }
  },
})
