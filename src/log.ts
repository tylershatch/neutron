import { appendFileSync, mkdirSync } from "node:fs"
import { dirname } from "node:path"

const LOG_PATH = process.env.NEUTRON_LOG_PATH ?? "/pulsar/logs/neutron-plugin.jsonl"

type LogLevel = "info" | "warn" | "error"

type LogSource = "tui" | "state" | "sidebar" | "error" | "tree"

export type Logger = {
  info: (event: string, data?: unknown) => void
  warn: (event: string, data?: unknown) => void
  error: (event: string, error: unknown, data?: unknown) => void
}

function serializeError(error: unknown): unknown {
  if (error instanceof Error) {
    return { name: error.name, message: error.message, stack: error.stack }
  }
  return error
}

function ensureLogDir(): void {
  try {
    mkdirSync(dirname(LOG_PATH), { recursive: true })
  } catch {
    // directory may already exist or be unwritable; appendFileSync below will surface the real failure
  }
}

export function createLogger(source: LogSource): Logger {
  ensureLogDir()

  function emit(level: LogLevel, event: string, error: unknown, data: unknown): void {
    const entry: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      level,
      source,
      event,
    }
    if (data !== undefined) entry.data = data
    if (error !== undefined) entry.error = serializeError(error)

    try {
      appendFileSync(LOG_PATH, JSON.stringify(entry) + "\n")
    } catch (writeError) {
      console.error("[neutron log] write failed:", writeError, "entry:", entry)
    }

    if (level === "error") {
      console.error(`[neutron ${source}] ${event}:`, error ?? data ?? "")
    }
    if (level === "warn") {
      console.warn(`[neutron ${source}] ${event}:`, data ?? "")
    }
  }

  return {
    info: (event, data) => emit("info", event, undefined, data),
    warn: (event, data) => emit("warn", event, undefined, data),
    error: (event, error, data) => emit("error", event, error, data),
  }
}
