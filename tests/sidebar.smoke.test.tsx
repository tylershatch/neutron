/** @jsxImportSource @opentui/solid */
import { test, expect } from "bun:test"
import { mountSidebar, fakeApi, aSession } from "./helpers.js"

test("renders loading state when sessions are not initialized and none are present", async () => {
  const mounted = await mountSidebar({ markInitialized: false })
  await mounted.setup.waitForVisualIdle()
  const frame = mounted.frame()
  expect(frame).toContain("Loading sessions…")
})

test("renders empty state when initialized with no sessions", async () => {
  const mounted = await mountSidebar({ sessions: [] })
  await mounted.setup.waitForVisualIdle()
  const frame = mounted.frame()
  expect(frame).toContain("No sessions yet")
})

test("renders the new-session row", async () => {
  const mounted = await mountSidebar()
  await mounted.setup.waitForVisualIdle()
  const frame = mounted.frame()
  expect(frame).toContain("+ new session")
})

test("renders a top-level session by title", async () => {
  const session = aSession({ id: "sess_a", title: "Refactor the harness" })
  const mounted = await mountSidebar({ sessions: [session] })
  await mounted.setup.waitForVisualIdle()
  const frame = mounted.frame()
  expect(frame).toContain("Refactor the harness")
})
