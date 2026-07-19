export function truncate(s: string, max: number): string {
  if (s.length <= max) return s
  if (max <= 1) return s.slice(0, max)
  return s.slice(0, max - 1) + "…"
}

export function formatError(error: unknown): string {
  if (typeof error === "string") return error
  if (error instanceof Error) return error.message
  try {
    return JSON.stringify(error, null, 2)
  } catch {
    return String(error)
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError"
}

export function agentTypeLabel(session: any, isPrimary: boolean): string {
  if (session?.agent) return session.agent
  const title = session?.title?.trim()
  if (title && !title.startsWith("New session")) return title
  return isPrimary ? "primary" : "subagent"
}

export function formatModel(modelId: string): string {
  for (const segment of modelId.split("-")) {
    const lower = segment.toLowerCase()
    if (lower === "opus" || lower === "sonnet" || lower === "haiku") return lower
  }
  return modelId
}

export function mapDelete<K, V>(setter: (fn: (prev: Map<K, V>) => Map<K, V>) => void, key: K): void {
  setter((prev) => {
    if (!prev.has(key)) return prev
    const next = new Map(prev)
    next.delete(key)
    return next
  })
}
