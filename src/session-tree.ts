import { createSignal } from "solid-js"
import type { Session } from "@opencode-ai/sdk/v2"
import { apiRef } from "./api.js"
import { isAbortError, mapSet, mapDelete } from "./utils.js"
import { report } from "./error.js"
import { createLogger } from "./log.js"

const log = createLogger("tree")

export const sessionParents = new Map<string, string | undefined>()

export const [sessionChildren, setSessionChildren] = createSignal(new Map<string, string[]>())

type SessionStatusType = "idle" | "busy" | "retry"
export const [sessionStatuses, setSessionStatuses] = createSignal(new Map<string, SessionStatusType>())
export const [sessionCosts, setSessionCosts] = createSignal(new Map<string, number>())

export function handleSessionCreated(event: any) {
  const session = event.properties.info
  log.info("session.created", {
    sessionID: session.id,
    workspaceID: session.workspaceID,
    parentID: session.parentID,
    initialCost: session.cost,
  })
  sessionParents.set(session.id, session.parentID)
  if (typeof session.cost === "number") {
    mapSet(setSessionCosts, session.id, session.cost)
  }
  if (session.parentID) {
    setSessionChildren((prev) => updateSessionChildrenAdd(prev, session.parentID, session.id))
  }
}

function updateSessionChildrenAdd(
  prev: Map<string, string[]>,
  parentID: string,
  childID: string,
): Map<string, string[]> {
  const existing = prev.get(parentID) ?? []
  if (existing.includes(childID)) return prev
  const next = new Map(prev)
  next.set(parentID, [...existing, childID])
  return next
}

export function handleSessionUpdated(event: any) {
  const session = event.properties.info
  if (typeof session.cost === "number") {
    mapSet(setSessionCosts, session.id, session.cost)
  }
}

export function handleSessionStatus(event: any) {
  const sessionID = event.properties.sessionID
  const statusType = event.properties.status.type as SessionStatusType
  setSessionStatuses((prev) => updateSessionStatus(prev, sessionID, statusType))
}

function updateSessionStatus(
  prev: Map<string, SessionStatusType>,
  sessionID: string,
  statusType: SessionStatusType,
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

export function handleSessionDeleted(event: any) {
  const id = event.properties.info.id
  log.info("session.deleted", { sessionID: id })
  const parent = sessionParents.get(id)
  sessionParents.delete(id)
  mapDelete(setSessionStatuses, id)
  mapDelete(setSessionCosts, id)
  if (parent) {
    setSessionChildren((prev) => updateSessionChildrenRemove(prev, parent, id))
  }
}

function updateSessionChildrenRemove(
  prev: Map<string, string[]>,
  parentID: string,
  childID: string,
): Map<string, string[]> {
  const next = new Map(prev)
  const children = next.get(parentID) ?? []
  const filtered = children.filter((cid) => cid !== childID)
  if (filtered.length === 0) {
    next.delete(parentID)
  } else {
    next.set(parentID, filtered)
  }
  return next
}

export function subtreeCost(rootId: string): number {
  let total = 0
  const costs = sessionCosts()
  for (const id of subtreeIds(rootId)) {
    const tracked = costs.get(id)
    if (tracked !== undefined) {
      total += tracked
    } else {
      total += apiRef.state.session.get(id)?.cost ?? 0
    }
  }
  return total
}

export function isSubtreeBusy(rootId: string): boolean {
  for (const id of subtreeIds(rootId)) {
    if (isSessionBusy(id)) return true
  }
  return false
}

export function isSessionBusy(sessionId: string): boolean {
  const tracked = sessionStatuses().get(sessionId)
  if (tracked !== undefined) {
    return tracked === "busy" || tracked === "retry"
  }
  const type = apiRef.state.session.status(sessionId)?.type
  return type === "busy" || type === "retry"
}

function subtreeIds(rootId: string): string[] {
  const result: string[] = []
  const queue = [rootId]
  while (queue.length > 0) {
    const current = queue.shift()!
    result.push(current)
    const children = sessionChildren().get(current) ?? []
    for (const childId of children) {
      queue.push(childId)
    }
  }
  return result
}

export async function fetchSessionTree(rootSessionId: string): Promise<void> {
  log.info("fetchSessionTree start", { rootSessionId })
  const queue: string[] = [rootSessionId]
  const seen = new Set<string>([rootSessionId])

  while (queue.length > 0) {
    const current = queue.shift()!
    try {
      const result = await apiRef.client.session.children(
        { sessionID: current },
        { signal: apiRef.lifecycle.signal },
      )
      const children = (result.data || []) as Session[]
      const childIds = children.map((c) => c.id)
      setSessionChildren((prev) => {
        const prevChildIds = prev.get(current)
        if (
          prevChildIds !== undefined &&
          prevChildIds.length === childIds.length &&
          prevChildIds.every((value, index) => value === childIds[index])
        ) {
          return prev
        }
        const next = new Map(prev)
        next.set(current, childIds)
        return next
      })
      for (const child of children) {
        sessionParents.set(child.id, current)
        if (typeof child.cost === "number") {
          mapSet(setSessionCosts, child.id, child.cost)
        }
        if (!seen.has(child.id)) {
          seen.add(child.id)
          queue.push(child.id)
        }
      }
    } catch (err: unknown) {
      if (isAbortError(err)) return
      report(err)
    }
  }
  log.info("fetchSessionTree done", { rootSessionId, count: seen.size })
}
