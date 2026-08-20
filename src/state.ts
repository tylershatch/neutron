import { createContext, createSignal, useContext } from "solid-js"
import type { Session } from "@opencode-ai/sdk/v2"
import type { TuiPluginApi } from "@opencode-ai/plugin/tui"
import { createLogger } from "./log.js"
import { isAbortError, formatError, mapDelete } from "./utils.js"

type SessionStatusType = "idle" | "busy" | "retry"
type SignalPair<T> = ReturnType<typeof createSignal<T>>

const DISPLAY_NAMES_KV_KEY = "neutron.display-names"
const COLLAPSE_KV_KEY = "neutron.collapsed-sessions"

export const NeutronStateContext = createContext<NeutronState>()

export function useNeutronState(): NeutronState {
  const state = useContext(NeutronStateContext)
  if (!state) throw new Error("NeutronStateContext missing provider")
  return state
}

export class NeutronState {
  api: TuiPluginApi

  private readonly stateLog = createLogger("state")
  private readonly treeLog = createLogger("tree")
  private readonly errorLog = createLogger("error")

  private readonly sessionsSignal: SignalPair<Session[]>
  private readonly initializedSignal: SignalPair<boolean>
  private readonly sessionChildrenSignal: SignalPair<Map<string, string[]>>
  private readonly sessionStatusesSignal: SignalPair<Map<string, SessionStatusType>>
  private readonly displayNamesSignal: SignalPair<Map<string, string>>
  private readonly collapsedSignal: SignalPair<Set<string>>

  readonly sessionParents = new Map<string, string | undefined>()
  readonly fetchedSessions = new Set<string>()

  private displayNamesLoaded = false
  private collapsedLoaded = false

  constructor(api: TuiPluginApi) {
    this.api = api
    this.sessionsSignal = createSignal<Session[]>([])
    this.initializedSignal = createSignal(false)
    this.sessionChildrenSignal = createSignal(new Map<string, string[]>())
    this.sessionStatusesSignal = createSignal(new Map<string, SessionStatusType>())
    this.displayNamesSignal = createSignal<Map<string, string>>(new Map())
    this.collapsedSignal = createSignal<Set<string>>(new Set())
  }

  sessions(): Session[] {
    return this.sessionsSignal[0]()
  }

  initialized(): boolean {
    return this.initializedSignal[0]()
  }

  sessionChildren(): Map<string, string[]> {
    return this.sessionChildrenSignal[0]()
  }

  sessionStatuses(): Map<string, SessionStatusType> {
    return this.sessionStatusesSignal[0]()
  }

  displayNames(): Map<string, string> {
    return this.displayNamesSignal[0]()
  }

  collapsedSet(): Set<string> {
    return this.collapsedSignal[0]()
  }

  topLevelSessions(): Session[] {
    return this.sessions()
      .filter((session) => !session.parentID)
      .sort((a, b) => b.time.updated - a.time.updated)
  }

  getSession(id: string | null | undefined): Session | undefined {
    if (!id) return undefined
    return this.api.state.session.get(id) ?? this.sessions().find((session) => session.id === id)
  }

  currentSessionID(): string | null {
    const route = this.api.route?.current
    if (route && route.name === "session") {
      return (route.params as { sessionID?: string }).sessionID ?? null
    }
    return null
  }

  setSessions(list: Session[]): void {
    this.sessionsSignal[1](list)
  }

  markInitialized(): void {
    this.initializedSignal[1](true)
  }

  isCollapsed(sessionId: string): boolean {
    return this.collapsedSet().has(sessionId)
  }

  toggleCollapsed(sessionId: string): void {
    this.collapsedSignal[1]((prev) => this.nextCollapseState(prev, sessionId))
  }

  isSessionBusy(sessionId: string): boolean {
    const tracked = this.sessionStatuses().get(sessionId)
    if (tracked !== undefined) {
      return tracked === "busy" || tracked === "retry"
    }
    const status = this.api.state.session.status(sessionId)?.type
    return status === "busy" || status === "retry"
  }

  isSubtreeBusy(rootId: string): boolean {
    for (const id of this.subtreeIds(rootId)) {
      if (this.isSessionBusy(id)) return true
    }
    return false
  }

  async refreshSessions(): Promise<void> {
    if (!this.api?.client) return
    try {
      const result = await this.api.client.session.list(undefined, { signal: this.api.lifecycle.signal })
      const list = (result.data ?? []) as Session[]
      this.setSessions(list)
      this.markInitialized()
      this.stateLog.info("sessions refreshed", {
        count: list.length,
        topLevel: list.filter((session) => !session.parentID).length,
      })
    } catch (err) {
      if (isAbortError(err)) return
      this.stateLog.error("session.list failed", err)
    }
  }

  async deleteSession(sessionId: string): Promise<void> {
    if (this.currentSessionID() === sessionId) {
      const successor = this.topLevelSessions().find((session) => session.id !== sessionId)
      if (successor) {
        this.api.route.navigate("session", { sessionID: successor.id })
      } else {
        this.api.route.navigate("home")
      }
    }
    try {
      await this.api.client.session.delete({ sessionID: sessionId })
    } catch (err: unknown) {
      this.api.ui.toast({
        variant: "error",
        title: "Delete failed",
        message: err instanceof Error ? err.message : String(err),
      })
    } finally {
      this.api.ui.dialog.clear()
    }
  }

  async fetchSessionTree(rootSessionId: string): Promise<void> {
    this.treeLog.info("fetchSessionTree start", { rootSessionId })
    const queue: string[] = [rootSessionId]
    const seen = new Set<string>([rootSessionId])

    while (queue.length > 0) {
      const current = queue.shift()!
      try {
        const result = await this.api.client.session.children(
          { sessionID: current },
          { signal: this.api.lifecycle.signal },
        )
        const children = (result.data || []) as Session[]
        const childIds = children.map((child) => child.id)
        this.sessionChildrenSignal[1]((prev) => replaceChildList(prev, current, childIds))
        for (const child of children) {
          this.sessionParents.set(child.id, current)
          if (!seen.has(child.id)) {
            seen.add(child.id)
            queue.push(child.id)
          }
        }
      } catch (err: unknown) {
        if (isAbortError(err)) return
        this.report(err)
      }
    }
    this.treeLog.info("fetchSessionTree done", { rootSessionId, count: seen.size })
  }

  handleSessionCreated(event: any): void {
    const session = event.properties.info as Session
    this.stateLog.info("session.created", {
      sessionID: session.id,
      workspaceID: session.workspaceID,
      parentID: session.parentID,
    })
    this.sessionParents.set(session.id, session.parentID)
    if (session.parentID) {
      this.sessionChildrenSignal[1]((prev) => addToChildren(prev, session.parentID!, session.id))
    }
    this.sessionsSignal[1]((prev) => {
      if (prev.some((existing) => existing.id === session.id)) return prev
      return [...prev, session]
    })
  }

  handleSessionUpdated(event: any): void {
    const session = event.properties.info as Session
    this.sessionsSignal[1]((prev) => prev.map((existing) => (existing.id === session.id ? session : existing)))
  }

  handleSessionDeleted(event: any): void {
    const id = event.properties.info.id as string
    this.stateLog.info("session.deleted", { sessionID: id })
    const parent = this.sessionParents.get(id)
    this.sessionParents.delete(id)
    mapDelete(this.sessionStatusesSignal[1] as (next: (prev: Map<string, SessionStatusType>) => Map<string, SessionStatusType>) => void, id)
    if (parent) {
      this.sessionChildrenSignal[1]((prev) => removeFromChildren(prev, parent, id))
    }
    this.sessionsSignal[1]((prev) => prev.filter((existing) => existing.id !== id))
  }

  handleSessionStatus(event: any): void {
    const sessionID = event.properties.sessionID
    const statusType = event.properties.status.type as SessionStatusType
    this.sessionStatusesSignal[1]((prev) => updateStatus(prev, sessionID, statusType, this.treeLog))
  }

  ensureDisplayNamesLoaded(): void {
    if (this.displayNamesLoaded) return
    this.displayNamesLoaded = true
    this.displayNamesSignal[1](loadDisplayNamesFromKV(this.api))
  }

  setDisplayName(sessionId: string, name: string): void {
    this.displayNamesSignal[1]((prev) => {
      if (prev.get(sessionId) === name) return prev
      const next = new Map(prev)
      next.set(sessionId, name)
      persistDisplayNames(this.api, next)
      return next
    })
  }

  clearDisplayName(sessionId: string): void {
    this.displayNamesSignal[1]((prev) => {
      if (!prev.has(sessionId)) return prev
      const next = new Map(prev)
      next.delete(sessionId)
      persistDisplayNames(this.api, next)
      return next
    })
  }

  ensureCollapsedLoaded(): void {
    if (this.collapsedLoaded) return
    this.collapsedLoaded = true
    this.collapsedSignal[1](loadCollapsedFromKV(this.api))
  }

  ensureFetchedIfExpanded(sessionId: string, isTopLevel: boolean, isCollapsed: boolean): void {
    if (!isTopLevel || isCollapsed) return
    if (this.fetchedSessions.has(sessionId)) return
    this.fetchedSessions.add(sessionId)
    void this.fetchSessionTree(sessionId)
  }

  report(error: unknown): void {
    if (isAbortError(error)) return
    this.errorLog.error("Unhandled error", error)
    this.api.ui.toast({
      variant: "error",
      title: "Plugin error",
      message: formatError(error),
    })
  }

  guard<T extends (...args: any[]) => any>(fn: T): T {
    return ((...args: any[]) => {
      try {
        const result = fn(...args)
        if (result && typeof result.then === "function") {
          return result.catch((error: unknown) => {
            if (isAbortError(error)) return
            this.report(error)
            throw error
          })
        }
        return result
      } catch (error) {
        if (isAbortError(error)) return
        this.report(error)
        throw error
      }
    }) as T
  }

  private nextCollapseState(prev: Set<string>, sessionId: string): Set<string> {
    const next = new Set(prev)
    if (next.has(sessionId)) {
      next.delete(sessionId)
    } else {
      next.add(sessionId)
      if (!this.fetchedSessions.has(sessionId)) {
        this.fetchedSessions.add(sessionId)
        void this.fetchSessionTree(sessionId)
      }
    }
    if (this.api?.kv?.ready) {
      this.api.kv.set(COLLAPSE_KV_KEY, [...next])
    }
    return next
  }

  private subtreeIds(rootId: string): string[] {
    const result: string[] = []
    const queue: string[] = [rootId]
    while (queue.length > 0) {
      const current = queue.shift()!
      result.push(current)
      const children = this.sessionChildren().get(current) ?? []
      for (const childId of children) {
        queue.push(childId)
      }
    }
    return result
  }
}

function updateStatus(
  prev: Map<string, SessionStatusType>,
  sessionID: string,
  statusType: SessionStatusType,
  log: ReturnType<typeof createLogger>,
): Map<string, SessionStatusType> {
  if (prev.get(sessionID) === statusType) return prev
  log.info("session.status transition", {
    sessionID,
    from: prev.get(sessionID) ?? "(unknown)",
    to: statusType,
  })
  const next = new Map(prev)
  next.set(sessionID, statusType)
  return next
}

function addToChildren(prev: Map<string, string[]>, parentID: string, childID: string): Map<string, string[]> {
  const existing = prev.get(parentID) ?? []
  if (existing.includes(childID)) return prev
  const next = new Map(prev)
  next.set(parentID, [...existing, childID])
  return next
}

function removeFromChildren(prev: Map<string, string[]>, parentID: string, childID: string): Map<string, string[]> {
  const next = new Map(prev)
  const children = next.get(parentID) ?? []
  const filtered = children.filter((existing) => existing !== childID)
  if (filtered.length === 0) {
    next.delete(parentID)
  } else {
    next.set(parentID, filtered)
  }
  return next
}

function replaceChildList(prev: Map<string, string[]>, parentID: string, childIds: string[]): Map<string, string[]> {
  const prevChildIds = prev.get(parentID)
  if (
    prevChildIds !== undefined &&
    prevChildIds.length === childIds.length &&
    prevChildIds.every((value, index) => value === childIds[index])
  ) {
    return prev
  }
  const next = new Map(prev)
  next.set(parentID, childIds)
  return next
}

function loadDisplayNamesFromKV(api: TuiPluginApi): Map<string, string> {
  if (!api?.kv?.ready) return new Map()
  const stored = api.kv.get(DISPLAY_NAMES_KV_KEY, undefined) as unknown
  if (!stored || typeof stored !== "object") return new Map()
  const result = new Map<string, string>()
  for (const [key, value] of Object.entries(stored as Record<string, unknown>)) {
    if (typeof value === "string") result.set(key, value)
  }
  return result
}

function persistDisplayNames(api: TuiPluginApi, map: Map<string, string>): void {
  if (!api?.kv?.ready) return
  const obj: Record<string, string> = {}
  for (const [key, value] of map) {
    obj[key] = value
  }
  api.kv.set(DISPLAY_NAMES_KV_KEY, obj)
}

function loadCollapsedFromKV(api: TuiPluginApi): Set<string> {
  if (!api?.kv?.ready) return new Set()
  const stored = api.kv.get(COLLAPSE_KV_KEY, undefined) as unknown
  if (!Array.isArray(stored)) return new Set()
  return new Set(stored as string[])
}
