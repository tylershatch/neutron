/** @jsxImportSource @opentui/solid */
import { For, Show, createMemo, createSignal } from "solid-js"
import type { TuiSlotContext } from "@opencode-ai/plugin/tui"
import {
  topLevelSessions,
  currentSessionID,
  initialized,
  sessions,
} from "./state.js"
import {
  isSessionBusy,
  subtreeCost,
  sessionChildren,
  sessionCosts,
  fetchSessionTree,
} from "./session-tree.js"
import {
  formatCost,
  truncate,
  agentTypeLabel,
  formatModel,
} from "./utils.js"
import { guard } from "./error.js"
import { apiRef } from "./api.js"
import {
  displayNames,
  ensureDisplayNamesLoaded,
  setDisplayName,
  clearDisplayName,
} from "./display-names.js"

const TITLE_FALLBACK_MAX = 48
const COLLAPSE_KV_KEY = "neutron.collapsed-sessions"
const RENAME_GLYPH = "[✎] "
const DELETE_GLYPH = "[✕] "
const INDENT_COLS_PER_DEPTH = 2

const [collapsedSet, setCollapsedSet] = createSignal<Set<string>>(new Set())
const fetchedSessions = new Set<string>()
let collapsedLoaded = false

function topLevelTitle(session: any): string {
  const overlay = displayNames().get(session.id)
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

function ownCostOf(sessionId: string, session: any): number {
  const tracked = sessionCosts().get(sessionId)
  if (tracked !== undefined) return tracked
  return session?.cost ?? 0
}

function bulletFor(hasChildren: boolean, collapsed: boolean): string {
  if (!hasChildren) return "● "
  return collapsed ? "▶ " : "▼ "
}

function navigateHome(): void {
  apiRef.route.navigate("home")
}

function navigateToSession(sessionId: string): void {
  apiRef.route.navigate("session", { sessionID: sessionId })
}

function handleRowClick(sessionId: string, isCurrent: boolean): void {
  if (isCurrent) return
  navigateToSession(sessionId)
}

function loadCollapsedFromKV(): Set<string> {
  if (!apiRef?.kv?.ready) return new Set()
  const stored = apiRef.kv.get(COLLAPSE_KV_KEY, undefined) as unknown
  if (!Array.isArray(stored)) return new Set()
  return new Set(stored as string[])
}

function ensureCollapsedLoaded(): void {
  if (collapsedLoaded) return
  collapsedLoaded = true
  setCollapsedSet(loadCollapsedFromKV())
}

function ensureFetchedIfExpanded(sessionId: string, isTopLevel: boolean, isCollapsed: boolean): void {
  if (!isTopLevel || isCollapsed) return
  if (fetchedSessions.has(sessionId)) return
  fetchedSessions.add(sessionId)
  void fetchSessionTree(sessionId)
}

function nextCollapseState(prev: Set<string>, sessionId: string): Set<string> {
  const next = new Set(prev)
  if (next.has(sessionId)) {
    next.delete(sessionId)
  } else {
    next.add(sessionId)
    if (!fetchedSessions.has(sessionId)) {
      fetchedSessions.add(sessionId)
      void fetchSessionTree(sessionId)
    }
  }
  apiRef?.kv?.set(COLLAPSE_KV_KEY, [...next])
  return next
}

function handleBulletClick(event: any, sessionId: string): void {
  event.stopPropagation()
  setCollapsedSet((prev) => nextCollapseState(prev, sessionId))
}

function handleRenameClick(event: any, session: any): void {
  event.stopPropagation()
  openRenameDialog(session.id, session?.title ?? "")
}

function openRenameDialog(sessionId: string, fallbackTitle: string): void {
  const current = displayNames().get(sessionId) ?? fallbackTitle
  const DialogPrompt = apiRef.ui.DialogPrompt
  apiRef.ui.dialog.replace(
    () => (
      <DialogPrompt
        title="Rename session"
        placeholder="Session title"
        value={current}
        onConfirm={(value: string) => { void submitRename(sessionId, value) }}
        onCancel={() => apiRef.ui.dialog.clear()}
      />
    ),
  )
}

function submitRename(sessionId: string, title: string): void {
  const trimmed = title.trim()
  if (trimmed) {
    setDisplayName(sessionId, trimmed)
  } else {
    clearDisplayName(sessionId)
  }
  apiRef.ui.dialog.clear()
}

function handleDeleteClick(event: any, session: any): void {
  event.stopPropagation()
  openDeleteConfirm(session.id, topLevelTitle(session))
}

function openDeleteConfirm(sessionId: string, title: string): void {
  const DialogConfirm = apiRef.ui.DialogConfirm
  apiRef.ui.dialog.replace(
    () => (
      <DialogConfirm
        title="Delete session?"
        message={`Permanently delete "${title}" and all its messages. This cannot be undone.`}
        onConfirm={() => { void confirmDelete(sessionId) }}
        onCancel={() => apiRef.ui.dialog.clear()}
      />
    ),
  )
}

async function confirmDelete(sessionId: string): Promise<void> {
  try {
    await apiRef.client.session.delete({ sessionID: sessionId })
  } catch (err: unknown) {
    apiRef.ui.toast({
      variant: "error",
      title: "Delete failed",
      message: err instanceof Error ? err.message : String(err),
    })
  } finally {
    apiRef.ui.dialog.clear()
  }
}

export function sidebar_content(
  ctx: TuiSlotContext,
  _props: { session_id: string },
) {
  ensureCollapsedLoaded()
  ensureDisplayNamesLoaded()
  const theme = () => ctx.theme.current
  const list = createMemo(() => topLevelSessions())
  const ready = createMemo(() => initialized() || list().length > 0)

  return (
    <box flexDirection="column" flexGrow={1}>
      <NewSessionRow ctx={ctx} />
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
              <SessionTree ctx={ctx} session={session} depth={0} />
            )}
          </For>
        </Show>
      </Show>
    </box>
  )
}

function NewSessionRow(props: { ctx: TuiSlotContext }) {
  const theme = () => props.ctx.theme.current
  const onMouseUp = guard(() => navigateHome())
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
  const id = props.session.id
  const theme = () => props.ctx.theme.current
  const isTopLevel = props.depth === 0
  const isCurrent = () => currentSessionID() === id
  const childIds = () => sessionChildren().get(id) ?? []
  const hasChildren = () => childIds().length > 0
  const collapsed = () => isTopLevel && collapsedSet().has(id)
  const cost = () => isTopLevel ? subtreeCost(id) : ownCostOf(id, props.session)
  const busy = () => isSessionBusy(id)
  const bullet = () => isTopLevel ? bulletFor(hasChildren(), collapsed()) : "  "
  const label = () => isTopLevel ? topLevelTitle(props.session) : childLabel(props.session)
  const indent = isTopLevel ? "" : " ".repeat(INDENT_COLS_PER_DEPTH * props.depth)
  const rowMouseUp = guard(() => handleRowClick(id, isCurrent()))
  const bulletMouseUp = isTopLevel
    ? guard((e: any) => {
        if (!hasChildren()) return
        handleBulletClick(e, id)
      })
    : undefined
  const renameMouseUp = isTopLevel
    ? guard((e: any) => handleRenameClick(e, props.session))
    : undefined
  const deleteMouseUp = isTopLevel
    ? guard((e: any) => handleDeleteClick(e, props.session))
    : undefined

  ensureFetchedIfExpanded(id, isTopLevel, collapsed())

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
        <text content={formatCost(cost())} fg={theme().textMuted} />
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
  const session = createMemo(() => sessions().find((s) => s.id === props.sessionId))
  return (
    <Show when={session()} fallback={null}>
      {(found) => <SessionTree ctx={props.ctx} session={found} depth={props.depth} />}
    </Show>
  )
}
