import { createSignal } from "solid-js"
import { apiRef } from "./api.js"

const DISPLAY_NAMES_KV_KEY = "neutron.display-names"

const [displayNames, setDisplayNames] = createSignal<Map<string, string>>(new Map())
let loaded = false

function loadFromKV(): Map<string, string> {
  if (!apiRef?.kv?.ready) return new Map()
  const stored = apiRef.kv.get(DISPLAY_NAMES_KV_KEY, undefined) as unknown
  if (!stored || typeof stored !== "object") return new Map()
  const result = new Map<string, string>()
  for (const [key, value] of Object.entries(stored as Record<string, unknown>)) {
    if (typeof value === "string") result.set(key, value)
  }
  return result
}

function persist(map: Map<string, string>): void {
  if (!apiRef?.kv?.ready) return
  const obj: Record<string, string> = {}
  for (const [key, value] of map) {
    obj[key] = value
  }
  apiRef.kv.set(DISPLAY_NAMES_KV_KEY, obj)
}

export function ensureDisplayNamesLoaded(): void {
  if (loaded) return
  loaded = true
  setDisplayNames(loadFromKV())
}

export function setDisplayName(sessionId: string, name: string): void {
  setDisplayNames((prev) => {
    if (prev.get(sessionId) === name) return prev
    const next = new Map(prev)
    next.set(sessionId, name)
    persist(next)
    return next
  })
}

export function clearDisplayName(sessionId: string): void {
  setDisplayNames((prev) => {
    if (!prev.has(sessionId)) return prev
    const next = new Map(prev)
    next.delete(sessionId)
    persist(next)
    return next
  })
}

export { displayNames }
