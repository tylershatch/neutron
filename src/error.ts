import { createEffect } from "solid-js"
import { apiRef } from "./api.js"
import { formatError, isAbortError } from "./utils.js"
import { createLogger } from "./log.js"

const log = createLogger("error")

export function report(error: unknown): void {
  if (isAbortError(error)) return
  log.error("Unhandled error", error)
  apiRef.ui.toast({
    variant: "error",
    title: "Plugin error",
    message: formatError(error),
  })
}

export function guard<T extends (...args: any[]) => any>(fn: T): T {
  return ((...args: any[]) => {
    try {
      const result = fn(...args)
      if (result && typeof result.then === "function") {
        return result.catch((error: unknown) => {
          if (isAbortError(error)) return
          report(error)
          throw error
        })
      }
      return result
    } catch (error) {
      if (isAbortError(error)) return
      report(error)
      throw error
    }
  }) as T
}

export function safeEffect(fn: () => any): void {
  createEffect(() => guard(fn)())
}
