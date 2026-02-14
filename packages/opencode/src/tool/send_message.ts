import z from "zod"
import { Session } from "../session"
import { SessionPrompt } from "../session/prompt"
import { Tool } from "./tool"
import { Log } from "../util/log"
import DESCRIPTION from "./send_message.txt"

const log = Log.create({ service: "tool.send_message" })

const RATE_LIMIT = 5
const counts = new Map<string, number>()
let lastMessageID = ""

const parameters = z
  .object({
    session_id: z.string().optional().describe("The session ID of the subagent to send a message to"),
    name: z
      .string()
      .regex(/^[a-zA-Z0-9_-]+$/, "Name must contain only letters, numbers, hyphens, and underscores")
      .max(50)
      .optional()
      .describe("The name of the teammate to send a message to"),
    message: z.string().describe("The message to send to the subagent"),
  })
  .refine((data) => data.session_id || data.name, {
    message: "At least one of session_id or name must be provided",
  })

export async function resolve(name: string, senderID: string) {
  const all = await Session.children({ parentID: senderID })
  const active = all.filter((c) => !c.time.archived)
  const match = active.find((c) => c.name?.toLowerCase() === name.toLowerCase())
  if (match) return { sessionID: match.id, name: match.name }

  const archived = all.find((c) => c.time.archived && c.name?.toLowerCase() === name.toLowerCase())
  if (archived) throw new Error(`Teammate '${name}' is archived and cannot receive messages`)

  const sender = await Session.get(senderID)
  if (sender.parentID) {
    const parent = await Session.get(sender.parentID).catch(() => undefined)
    if (parent && !parent.time.archived && parent.name?.toLowerCase() === name.toLowerCase())
      return { sessionID: parent.id, name: parent.name }
    if (parent && parent.time.archived && parent.name?.toLowerCase() === name.toLowerCase())
      throw new Error(`Teammate '${name}' is archived and cannot receive messages`)
  }

  const names = active
    .filter((c) => c.name)
    .map((c) => c.name!)
    .sort()
  if (names.length === 0) throw new Error(`No active teammate named '${name}'. You have no active teammates.`)
  throw new Error(`No active teammate named '${name}'. Active teammates: ${names.join(", ")}`)
}

export const SendMessageTool = Tool.define("send_message", {
  description: DESCRIPTION,
  parameters,
  async execute(params, ctx) {
    // Resolve target session ID from name or session_id
    const resolved = params.name
      ? await resolve(params.name, ctx.sessionID)
      : { sessionID: params.session_id!, name: undefined as string | undefined }

    // When both provided, validate they agree
    if (params.name && params.session_id && resolved.sessionID !== params.session_id)
      throw new Error(
        `Name '${params.name}' resolves to session ${resolved.sessionID}, but session_id ${params.session_id} was provided. These must match.`,
      )

    const target_id = resolved.sessionID

    // Self-messaging guard
    if (target_id === ctx.sessionID) throw new Error("Cannot send a message to your own session")

    // Rate limiting — keyed by resolved ID
    if (ctx.messageID !== lastMessageID) {
      counts.clear()
      lastMessageID = ctx.messageID
    }
    const count = counts.get(target_id) ?? 0
    if (count >= RATE_LIMIT)
      throw new Error(
        `Rate limit exceeded: too many messages sent to session ${target_id} in this turn. Wait for a response before sending more.`,
      )

    // Fetch sessions
    const current = await Session.get(ctx.sessionID).catch(() => {
      throw new Error(`Current session ${ctx.sessionID} not found`)
    })

    const target = await Session.get(target_id).catch(() => {
      throw new Error(`Session ${target_id} not found`)
    })

    // Capture target name — from resolution or session lookup
    const targetName = resolved.name ?? target.name

    // Archive check — adapts message based on name availability
    if (target.time.archived !== undefined)
      throw new Error(
        targetName
          ? `Teammate '${targetName}' is archived and cannot receive messages`
          : `Session ${target_id} is archived and cannot receive messages`,
      )

    // Direction detection
    const isChild = target.parentID === ctx.sessionID
    const isParent = current.parentID === target_id
    if (!isChild && !isParent)
      throw new Error(
        `Session ${target_id} is not your parent or child. You can only message sessions in your direct parent-child relationship.`,
      )
    const source: "parent" | "child" = isChild ? "parent" : "child"

    // Agent/model resolution from target's last user message
    const messages = await Session.messages({ sessionID: target_id })
    const last = messages.filter((m) => m.info.role === "user").at(-1)

    const agent = last?.info.role === "user" ? last.info.agent : "build"
    const model =
      last?.info.role === "user" ? last.info.model : { providerID: "anthropic", modelID: "claude-sonnet-4-20250514" }

    // Inject message
    const message = await SessionPrompt.prompt({
      sessionID: target_id,
      source,
      sourceSessionID: ctx.sessionID,
      sourceName: current.name,
      noReply: true,
      agent,
      model,
      parts: [{ type: "text", text: params.message }],
    })

    // Track successful send
    counts.set(target_id, (counts.get(target_id) ?? 0) + 1)

    // Fire-and-forget loop restart
    SessionPrompt.loop({ sessionID: target_id }).catch((error) => {
      log.error("loop failed", { sessionID: target_id, error })
    })

    const preview = params.message.length > 100 ? params.message.slice(0, 100) + "..." : params.message

    return {
      title: `Message sent to ${targetName ?? target.title}`,
      metadata: {
        sessionId: target_id,
        messageId: message.info.id,
        targetName,
      },
      output: `Message sent to ${source === "parent" ? "child" : "parent"} ${targetName ?? target_id.slice(0, 12) + "..."} (${target.title}):\n\n${preview}`,
    }
  },
})
