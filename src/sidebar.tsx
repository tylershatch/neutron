/** @jsxImportSource @opentui/solid */
import { For, Show, createMemo } from "solid-js"
import type { TuiSlotContext } from "@opencode-ai/plugin/tui"
import { NeutronState, NeutronStateContext, useNeutronState } from "./state.js"
import { truncate, agentTypeLabel, formatModel } from "./utils.js"

const TITLE_FALLBACK_MAX = 48
const RENAME_GLYPH = "[✎] "
const DELETE_GLYPH = "[✕] "
const INDENT_COLS_PER_DEPTH = 2

export type SidebarSlot = (ctx: TuiSlotContext, props: { session_id: string }) => unknown

export function makeSidebarSlot(state: NeutronState): SidebarSlot {
  return function sidebar_content(ctx, props) {
    return <SidebarRoot state={state} ctx={ctx} slotProps={props} />
  }
}

function topLevelTitle(state: NeutronState, session: any): string {
  const overlay = state.displayNames().get(session.id)
  if (overlay) return truncate(overlay, TITLE_FALLBACK_MAX)
  const title = session?.title?.trim()
  if (title && !title.startsWith("New session")) {
    return truncate(title, TITLE_FALLBACK_MAX)
  }
  return truncate(agentTypeLabel(session, true), TITLE_FALLBACK_MAX)
}

function childLabel(session: any): string {
  const agent = agentTypeLabel(session, false)
  const modelId = session?.model?.id
  if (!modelId) return agent
  return `${agent} · ${formatModel(modelId)}`
}

function bulletFor(hasChildren: boolean, collapsed: boolean): string {
  if (!hasChildren) return "● "
  return collapsed ? "▶ " : "▼ "
}

function navigateHome(state: NeutronState): void {
  state.api.route.navigate("home")
}

function navigateToSession(state: NeutronState, sessionId: string): void {
  state.api.route.navigate("session", { sessionID: sessionId })
}

function handleRowClick(state: NeutronState, sessionId: string, isCurrent: boolean): void {
  if (isCurrent) return
  navigateToSession(state, sessionId)
}

function handleBulletClick(state: NeutronState, event: any, sessionId: string, hasChildren: boolean): void {
  event.stopPropagation()
  if (!hasChildren) return
  state.toggleCollapsed(sessionId)
}

function handleRenameClick(state: NeutronState, event: any, session: any): void {
  event.stopPropagation()
  openRenameDialog(state, session.id, session?.title ?? "")
}

function openRenameDialog(state: NeutronState, sessionId: string, fallbackTitle: string): void {
  const current = state.displayNames().get(sessionId) ?? fallbackTitle
  const DialogPrompt = state.api.ui.DialogPrompt
  state.api.ui.dialog.replace(
    () => (
      <DialogPrompt
        title="Rename session"
        placeholder="Session title"
        value={current}
        onConfirm={(value: string) => { void submitRename(state, sessionId, value) }}
        onCancel={() => state.api.ui.dialog.clear()}
      />
    ),
  )
}

function submitRename(state: NeutronState, sessionId: string, title: string): void {
  const trimmed = title.trim()
  if (trimmed) {
    state.setDisplayName(sessionId, trimmed)
  } else {
    state.clearDisplayName(sessionId)
  }
  state.api.ui.dialog.clear()
}

function handleDeleteClick(state: NeutronState, event: any, session: any): void {
  event.stopPropagation()
  openDeleteConfirm(state, session.id, topLevelTitle(state, session))
}

function openDeleteConfirm(state: NeutronState, sessionId: string, title: string): void {
  const DialogConfirm = state.api.ui.DialogConfirm
  state.api.ui.dialog.replace(
    () => (
      <DialogConfirm
        title="Delete session?"
        message={`Permanently delete "${title}" and all its messages. This cannot be undone.`}
        onConfirm={() => { void confirmDelete(state, sessionId) }}
        onCancel={() => state.api.ui.dialog.clear()}
      />
    ),
  )
}

async function confirmDelete(state: NeutronState, sessionId: string): Promise<void> {
  try {
    await state.api.client.session.delete({ sessionID: sessionId })
  } catch (err: unknown) {
    state.api.ui.toast({
      variant: "error",
      title: "Delete failed",
      message: err instanceof Error ? err.message : String(err),
    })
  } finally {
    state.api.ui.dialog.clear()
  }
}

function SidebarRoot(props: { state: NeutronState; ctx: TuiSlotContext; slotProps: { session_id: string } }) {
  return (
    <NeutronStateContext.Provider value={props.state}>
      <SidebarBody ctx={props.ctx} />
    </NeutronStateContext.Provider>
  )
}

function SidebarBody(props: { ctx: TuiSlotContext }) {
  const state = useNeutronState()
  state.ensureCollapsedLoaded()
  state.ensureDisplayNamesLoaded()
  const theme = () => props.ctx.theme.current
  const list = createMemo(() => state.topLevelSessions())
  const ready = createMemo(() => state.initialized() || list().length > 0)

  return (
    <box flexDirection="column" flexGrow={1}>
      <NewSessionRow ctx={props.ctx} />
      <Show
        when={ready()}
        fallback={
          <text content="Loading sessions…" fg={theme().textMuted} paddingLeft={1} />
        }
      >
        <Show
          when={list().length > 0}
          fallback={
            <text
              content="No sessions yet. Start one from the prompt."
              fg={theme().textMuted}
              paddingLeft={1}
              paddingRight={1}
            />
          }
        >
          <For each={list()}>
            {(session) => (
              <SessionTree ctx={props.ctx} session={session} depth={0} />
            )}
          </For>
        </Show>
      </Show>
    </box>
  )
}

function NewSessionRow(props: { ctx: TuiSlotContext }) {
  const state = useNeutronState()
  const theme = () => props.ctx.theme.current
  const onMouseUp = state.guard(() => navigateHome(state))
  return (
    <box
      flexShrink={0}
      flexDirection="row"
      onMouseUp={onMouseUp}
      paddingLeft={1}
      paddingRight={1}
    >
      <text content="  " />
      <text content="+ new session" fg={theme().textMuted} />
    </box>
  )
}

function SessionTree(props: {
  ctx: TuiSlotContext
  session: any
  depth: number
}) {
  const state = useNeutronState()
  const id = props.session.id
  const theme = () => props.ctx.theme.current
  const isTopLevel = props.depth === 0
  const isCurrent = () => state.currentSessionID() === id
  const childIds = () => state.sessionChildren().get(id) ?? []
  const hasChildren = () => childIds().length > 0
  const collapsed = () => isTopLevel && state.isCollapsed(id)
  const busy = () => state.isSessionBusy(id)
  const bullet = () => isTopLevel ? bulletFor(hasChildren(), collapsed()) : "  "
  const label = () => isTopLevel ? topLevelTitle(state, props.session) : childLabel(props.session)
  const indent = isTopLevel ? "" : " ".repeat(INDENT_COLS_PER_DEPTH * props.depth)
  const rowMouseUp = state.guard(() => handleRowClick(state, id, isCurrent()))
  const bulletMouseUp = isTopLevel
    ? state.guard((event: any) => handleBulletClick(state, event, id, hasChildren()))
    : undefined
  const renameMouseUp = isTopLevel
    ? state.guard((event: any) => handleRenameClick(state, event, props.session))
    : undefined
  const deleteMouseUp = isTopLevel
    ? state.guard((event: any) => handleDeleteClick(state, event, props.session))
    : undefined

  state.ensureFetchedIfExpanded(id, isTopLevel, collapsed())

  return (
    <>
      <box
        flexShrink={0}
        flexDirection="row"
        onMouseUp={rowMouseUp}
        paddingLeft={1}
        paddingRight={1}
      >
        <text
          content={bullet()}
          fg={isCurrent() ? theme().success : theme().textMuted}
          onMouseUp={bulletMouseUp}
        />
        <text content={indent} />
        {isTopLevel && (
          <text
            content={RENAME_GLYPH}
            fg={theme().accent}
            onMouseUp={renameMouseUp}
          />
        )}
        {isTopLevel && (
          <text
            content={DELETE_GLYPH}
            fg={theme().error}
            onMouseUp={deleteMouseUp}
          />
        )}
        <text
          content={label()}
          fg={busy() ? theme().warning : theme().text}
        />
        <box flexGrow={1} />
      </box>
      <Show when={hasChildren() && (!isTopLevel || !collapsed())}>
        <For each={childIds()}>
          {(childId) => (
            <SessionTreeChild ctx={props.ctx} sessionId={childId} depth={props.depth + 1} />
          )}
        </For>
      </Show>
    </>
  )
}

function SessionTreeChild(props: {
  ctx: TuiSlotContext
  sessionId: string
  depth: number
}) {
  const state = useNeutronState()
  const session = createMemo(() => state.sessions().find((existing) => existing.id === props.sessionId))
  return (
    <Show when={session()} fallback={null}>
      <SessionTree ctx={props.ctx} session={session()} depth={props.depth} />
    </Show>
  )
}
