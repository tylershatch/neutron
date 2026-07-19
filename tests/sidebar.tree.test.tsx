/** @jsxImportSource @opentui/solid */
import { test, expect } from "bun:test"
import { mountSidebar, aSession, fakeTheme, fakeApi } from "./helpers.js"

test("top-level session with children renders collapsed bullet", async () => {
  const parent = aSession({ id: "p1", title: "Parent session", cost: 1.0 })
  const child = aSession({ id: "c1", parentID: "p1", agent: "build", cost: 0.5 })
  const mounted = await mountSidebar({
    sessions: [parent, child],
    children: { p1: [child] },
  })
  await mounted.setup.waitForVisualIdle()
  await mounted.setup.waitFor(() => mounted.state.sessionChildren().get("p1")?.length === 1)
  const frame = mounted.frame()
  expect(frame).toContain("Parent session")
  expect(frame).toContain("▼")
})

test("collapsed session hides its children", async () => {
  const parent = aSession({ id: "p1", title: "Parent session", cost: 1.0 })
  const child = aSession({ id: "c1", parentID: "p1", agent: "build", model: "claude-sonnet-4", cost: 0.5 })
  const mounted = await mountSidebar({
    sessions: [parent, child],
    children: { p1: [child] },
  })
  await mounted.setup.waitForVisualIdle()
  await mounted.setup.waitFor(() => mounted.state.sessionChildren().get("p1")?.length === 1)

  mounted.state.toggleCollapsed("p1")
  await mounted.setup.waitForVisualIdle()
  const frame = mounted.frame()
  expect(frame).toContain("▶")
  expect(frame).not.toContain("build")
})

test("expanding a previously collapsed session renders its children", async () => {
  const parent = aSession({ id: "p1", title: "Parent session", cost: 1.0 })
  const child = aSession({ id: "c1", parentID: "p1", agent: "build", cost: 0.5 })
  const mounted = await mountSidebar({
    sessions: [parent, child],
    children: { p1: [child] },
  })
  await mounted.setup.waitForVisualIdle()
  await mounted.setup.waitFor(() => mounted.state.sessionChildren().get("p1")?.length === 1)

  mounted.state.toggleCollapsed("p1")
  await mounted.setup.waitForVisualIdle()
  expect(mounted.frame()).toContain("▶")

  mounted.state.toggleCollapsed("p1")
  await mounted.setup.waitForVisualIdle()
  const frame = mounted.frame()
  expect(frame).toContain("▼")
  expect(frame).toContain("build")
})

test("clicking the rename glyph opens the rename dialog", async () => {
  const session = aSession({ id: "s1", title: "Original title", cost: 0 })
  const mounted = await mountSidebar({ sessions: [session] })
  await mounted.setup.waitForVisualIdle()

  await mounted.setup.mockMouse.click(4, 1, 0)
  await mounted.setup.waitForVisualIdle()

  expect(mounted.api.spies.dialogReplacements.length).toBe(1)
})

test("clicking the delete glyph opens the delete confirm dialog", async () => {
  const session = aSession({ id: "s1", title: "Victim session", cost: 0 })
  const mounted = await mountSidebar({ sessions: [session] })
  await mounted.setup.waitForVisualIdle()

  await mounted.setup.mockMouse.click(8, 1, 0)
  await mounted.setup.waitForVisualIdle()

  expect(mounted.api.spies.dialogReplacements.length).toBe(1)
})

test("current session bullet is rendered in success color", async () => {
  const activeSession = aSession({ id: "active", title: "Active session", cost: 0 })
  const otherSession = aSession({ id: "other", title: "Other session", cost: 0 })
  const api = fakeApi({
    sessions: [activeSession, otherSession],
    routeCurrent: { name: "session", params: { sessionID: "active" } },
  })
  const mounted = await mountSidebar({
    api,
    sessions: [activeSession, otherSession],
  })
  await mounted.setup.waitForVisualIdle()

  const frame = mounted.setup.captureSpans()
  const allSpans = frame.lines.flatMap((line) => line.spans)
  const activeBullet = allSpans.find((span) => span.text.includes("●") && span.fg.equals(fakeTheme().success))
  expect(activeBullet).toBeDefined()
})

test("non-current session bullet is rendered in textMuted color", async () => {
  const session = aSession({ id: "s1", title: "Idle session", cost: 0 })
  const mounted = await mountSidebar({ sessions: [session] })
  await mounted.setup.waitForVisualIdle()

  const frame = mounted.setup.captureSpans()
  const allSpans = frame.lines.flatMap((line) => line.spans)
  const bullet = allSpans.find((span) => span.text.includes("●"))
  expect(bullet).toBeDefined()
  expect(bullet!.fg.equals(fakeTheme().textMuted)).toBe(true)
})

test("busy session is rendered with warning-colored label", async () => {
  const session = aSession({ id: "busy1", title: "Working session", cost: 0 })
  const mounted = await mountSidebar({ sessions: [session] })
  mounted.state.handleSessionStatus({ properties: { sessionID: "busy1", status: { type: "busy" } } })
  await mounted.setup.waitForVisualIdle()

  const frame = mounted.setup.captureSpans()
  const allSpans = frame.lines.flatMap((line) => line.spans)
  const labelSpan = allSpans.find((span) => span.text.includes("Working session"))
  expect(labelSpan).toBeDefined()
  expect(labelSpan!.fg.equals(fakeTheme().warning)).toBe(true)
})

function findRowContaining(frame: string, needle: string): string | undefined {
  return frame.split("\n").find((row) => row.includes(needle))
}
