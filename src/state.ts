import { createSignal } from "solid-js"
import type { Session } from "@opencode-ai/sdk/v2"
import { apiRef } from "./api.js"
import { createLogger } from "./log.js"
import { isAbortError } from "./utils.js"

const log = createLogger("state")

export const [sessions, setSessions] = createSignal<Session[]>([])
export const [initialized, setInitialized] = createSignal(false)

export function topLevelSessions(): Session[] {
  return sessions()
    .filter((s) => !s.parentID)
    .sort((a, b) => b.time.updated - a.time.updated)
}

export function getSession(id: string | null | undefined): Session | undefined {
  if (!id) return undefined
  return apiRef.state.session.get(id) ?? sessions().find((s) => s.id === id)
}

export function currentSessionID(): string | null {
  const route = apiRef.route?.current
  if (route && route.name === "session") {
    return (route.params as { sessionID?: string }).sessionID ?? null
  }
  return null
}

export async function refreshSessions(): Promise<void> {
  if (!apiRef?.client) return
  try {
    const result = await apiRef.client.session.list({ signal: apiRef.lifecycle.signal })
    const list = (result.data ?? []) as Session[]
    setSessions(list)
    setInitialized(true)
    log.info("sessions refreshed", { count: list.length, topLevel: list.filter((s) => !s.parentID).length })
  } catch (err) {
    if (isAbortError(err)) return
    log.error("session.list failed", err)
  }
}

export function handleSessionCreated(event: any): void {
  const session = event.properties.info as Session
  setSessions((prev) => {
    if (prev.some((s) => s.id === session.id)) return prev
    return [...prev, session]
  })
}

export function handleSessionUpdated(event: any): void {
  const session = event.properties.info as Session
  setSessions((prev) => prev.map((s) => (s.id === session.id ? session : s)))
}

export function handleSessionDeleted(event: any): void {
  const id = event.properties.info.id as string
  setSessions((prev) => prev.filter((s) => s.id !== id))
}
