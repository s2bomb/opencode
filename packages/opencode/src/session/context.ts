import { Session } from "."

export async function buildSessionContext(sessionID: string) {
  try {
    const session = await Session.get(sessionID)
    const active = await Session.activeChildren(sessionID)

    if (!session.parentID && active.length === 0) return null

    const LIMIT = 10
    const lines = [`<session-context>`]

    // Region 1: Identity
    if (session.name) lines.push(`Your name: ${session.name}`)
    lines.push(`Your session ID: ${sessionID}`, ``)

    // Region 2: Parent
    if (session.parentID) {
      const parent = await Session.get(session.parentID)
      lines.push(`Parent session:`)
      if (parent.name) lines.push(`  Name: ${parent.name}`)
      lines.push(`  ID: ${parent.id}`, `  Title: ${parent.title}`, ``)
    }

    // Region 3: Children
    const named = active.filter((c) => c.name)
    const unnamed = active.filter((c) => !c.name)

    if (named.length > 0) {
      lines.push(`Active teammates:`)
      const cap = Math.min(named.length, LIMIT)
      for (let i = 0; i < cap; i++) {
        lines.push(`  - ${named[i].name} (${named[i].id}) \u2014 "${named[i].title}"`)
      }
      if (named.length > LIMIT) {
        lines.push(`  ...and ${named.length - LIMIT} more. Use teams_status to see all.`)
      }
      lines.push(``)
      lines.push(`Send messages using: send_message with the teammate's name.`)
      lines.push(``)
    }

    if (unnamed.length > 0) {
      lines.push(named.length > 0 ? `Other child sessions:` : `Child sessions:`)
      const cap = Math.min(unnamed.length, LIMIT)
      for (let i = 0; i < cap; i++) {
        lines.push(`  - ID: ${unnamed[i].id}, Title: ${unnamed[i].title}`)
      }
      if (unnamed.length > LIMIT) {
        lines.push(`  ...and ${unnamed.length - LIMIT} more child sessions`)
      }
      lines.push(``)
    }

    lines.push(`</session-context>`)
    return lines.join("\n")
  } catch {
    return null
  }
}
