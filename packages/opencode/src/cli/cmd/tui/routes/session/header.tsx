import { type Accessor, createMemo, createSignal, For, Match, Show, Switch } from "solid-js"
import { useRoute, useRouteData } from "@tui/context/route"
import { useSync } from "@tui/context/sync"
import { pipe, sumBy } from "remeda"
import { tint, useTheme } from "@tui/context/theme"
import { SplitBorder } from "@tui/component/border"
import type { AssistantMessage, Session } from "@opencode-ai/sdk/v2"
import { useCommandDialog } from "@tui/component/dialog-command"
import { useKeybind } from "../../context/keybind"
import { useTerminalDimensions } from "@opentui/solid"
import { useLocal } from "@tui/context/local"
import { Locale } from "@/util/locale"

const Title = (props: { session: Accessor<Session> }) => {
  const { theme } = useTheme()
  return (
    <text fg={theme.text}>
      <span style={{ bold: true }}>#</span> <span style={{ bold: true }}>{props.session().title}</span>
    </text>
  )
}

const ContextInfo = (props: { context: Accessor<string | undefined>; cost: Accessor<string> }) => {
  const { theme } = useTheme()
  return (
    <Show when={props.context()}>
      <text fg={theme.textMuted} wrapMode="none" flexShrink={0}>
        {props.context()} ({props.cost()})
      </text>
    </Show>
  )
}

export function Header() {
  const routeData = useRouteData("session")
  const sync = useSync()
  const session = createMemo(() => sync.session.get(routeData.sessionID)!)
  const messages = createMemo(() => sync.data.message[routeData.sessionID] ?? [])

  const cost = createMemo(() => {
    const total = pipe(
      messages(),
      sumBy((x) => (x.role === "assistant" ? x.cost : 0)),
    )
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(total)
  })

  const context = createMemo(() => {
    const last = messages().findLast((x) => x.role === "assistant" && x.tokens.output > 0) as AssistantMessage
    if (!last) return
    const total =
      last.tokens.input + last.tokens.output + last.tokens.reasoning + last.tokens.cache.read + last.tokens.cache.write
    const model = sync.data.provider.find((x) => x.id === last.providerID)?.models[last.modelID]
    let result = total.toLocaleString()
    if (model?.limit.context) {
      result += "  " + Math.round((total / model.limit.context) * 100) + "%"
    }
    return result
  })

  const { theme } = useTheme()
  const keybind = useKeybind()
  const command = useCommandDialog()
  const [hover, setHover] = createSignal<"parent" | "prev" | "next" | null>(null)
  const dimensions = useTerminalDimensions()
  const narrow = createMemo(() => dimensions().width < 80)

  const local = useLocal()
  const route = useRoute()

  const teammates = createMemo((): Array<Session & { name: string }> => {
    const current = session()
    if (!current) return []
    return sync.data.session
      .filter(
        (s): s is Session & { name: string } =>
          s.parentID === current.id && s.name !== undefined && s.time.archived === undefined,
      )
      .toSorted((a, b) => a.time.created - b.time.created)
  })

  const parent = createMemo(() => {
    const id = session()?.parentID
    if (!id) return undefined
    return sync.data.session.find((s) => s.id === id)
  })

  const parentTitle = createMemo(() => parent()?.title ?? "Unknown")

  const teammateColor = createMemo(() => {
    const name = session()?.name
    if (!name) return theme.text
    return local.teammate.color(name)
  })

  return (
    <box flexShrink={0}>
      <box
        paddingTop={1}
        paddingBottom={1}
        paddingLeft={2}
        paddingRight={1}
        {...SplitBorder}
        border={["left"]}
        borderColor={theme.border}
        flexShrink={0}
        backgroundColor={theme.backgroundPanel}
      >
        <Switch>
          <Match when={session()?.parentID}>
            <box flexDirection="column" gap={1}>
              <box flexDirection={narrow() ? "column" : "row"} justifyContent="space-between" gap={narrow() ? 1 : 0}>
                <Switch>
                  <Match when={session()?.name}>
                    <Show
                      when={narrow()}
                      fallback={
                        <text fg={theme.text}>
                          Teammate: <span style={{ fg: teammateColor(), bold: true }}>{session()!.name}</span>
                          <span style={{ fg: theme.textMuted }}>
                            {" \u2022 "}Parent: {parentTitle()}
                          </span>
                        </text>
                      }
                    >
                      <box flexDirection="column">
                        <text fg={theme.text}>
                          Teammate: <span style={{ fg: teammateColor(), bold: true }}>{session()!.name}</span>
                        </text>
                        <text fg={theme.textMuted}>Parent: {parentTitle()}</text>
                      </box>
                    </Show>
                  </Match>
                  <Match when={true}>
                    <text fg={theme.text}>
                      <b>Subagent session</b>
                    </text>
                  </Match>
                </Switch>
                <ContextInfo context={context} cost={cost} />
              </box>
              <box flexDirection="row" gap={2}>
                <box
                  onMouseOver={() => setHover("parent")}
                  onMouseOut={() => setHover(null)}
                  onMouseUp={() => command.trigger("session.parent")}
                  backgroundColor={hover() === "parent" ? theme.backgroundElement : theme.backgroundPanel}
                >
                  <text fg={theme.text}>
                    Parent <span style={{ fg: theme.textMuted }}>{keybind.print("session_parent")}</span>
                  </text>
                </box>
                <box
                  onMouseOver={() => setHover("prev")}
                  onMouseOut={() => setHover(null)}
                  onMouseUp={() => command.trigger("session.child.previous")}
                  backgroundColor={hover() === "prev" ? theme.backgroundElement : theme.backgroundPanel}
                >
                  <text fg={theme.text}>
                    Prev <span style={{ fg: theme.textMuted }}>{keybind.print("session_child_cycle_reverse")}</span>
                  </text>
                </box>
                <box
                  onMouseOver={() => setHover("next")}
                  onMouseOut={() => setHover(null)}
                  onMouseUp={() => command.trigger("session.child.next")}
                  backgroundColor={hover() === "next" ? theme.backgroundElement : theme.backgroundPanel}
                >
                  <text fg={theme.text}>
                    Next <span style={{ fg: theme.textMuted }}>{keybind.print("session_child_cycle")}</span>
                  </text>
                </box>
              </box>
            </box>
          </Match>
          <Match when={true}>
            <box flexDirection="column">
              <box flexDirection={narrow() ? "column" : "row"} justifyContent="space-between" gap={1}>
                <Title session={session} />
                <ContextInfo context={context} cost={cost} />
              </box>
              <Show when={teammates().length > 0}>
                <box flexDirection="row" gap={1} flexWrap="wrap" marginTop={1}>
                  <For each={teammates().slice(0, 7)}>
                    {(t) => {
                      const [hover, setHover] = createSignal(false)
                      const variant = () => {
                        const s = sync.data.session_status[t.id]
                        if (s?.type === "busy" || s?.type === "retry") return "active" as const
                        return "idle" as const
                      }
                      return (
                        <box
                          onMouseOver={() => setHover(true)}
                          onMouseOut={() => setHover(false)}
                          onMouseUp={() => route.navigate({ type: "session", sessionID: t.id })}
                        >
                          <text>
                            <span
                              style={{
                                bg: hover()
                                  ? tint(local.teammate.color(t.name, variant()), theme.backgroundElement, 0.3)
                                  : local.teammate.color(t.name, variant()),
                                fg: local.teammate.textColor(t.name),
                                bold: true,
                              }}
                            >
                              {" "}
                              {Locale.truncate(t.name, 15)}{" "}
                            </span>
                          </text>
                        </box>
                      )
                    }}
                  </For>
                  <Show when={teammates().length > 7}>
                    <text fg={theme.textMuted}>+{teammates().length - 7} more (t)</text>
                  </Show>
                </box>
              </Show>
            </box>
          </Match>
        </Switch>
      </box>
    </box>
  )
}
