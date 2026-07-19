/** @jsxImportSource @opentui/solid */
import { testRender } from "@opentui/solid"
import type { TestRendererSetup } from "@opentui/core/testing"
import { RGBA } from "@opentui/core"
import type { Session } from "@opencode-ai/sdk/v2"
import type { TuiPluginApi, TuiTheme } from "@opencode-ai/plugin/tui"
import { NeutronState } from "../src/state.js"
import { makeSidebarSlot } from "../src/sidebar.js"

export interface FakeApiOptions {
  sessions?: Session[]
  statuses?: Record<string, { type: string }>
  children?: Record<string, Session[]>
  kv?: Record<string, unknown>
  routeCurrent?: { name: string; params?: Record<string, unknown> }
}

export interface FakeApi extends TuiPluginApi {
  readonly spies: {
    readonly navigations: Array<{ name: string; params?: Record<string, unknown> }>
    readonly toasts: ReadonlyArray<{ variant?: string; title?: string; message: string }>
    readonly dialogReplacements: Array<() => unknown>
    readonly sessionDeletes: ReadonlyArray<{ sessionID: string }>
    readonly kvStore: Map<string, unknown>
  }
  readonly abortController: AbortController
  setRouteCurrent(route: { name: string; params?: Record<string, unknown> }): void
  setStatus(sessionId: string, status: { type: string }): void
}

// TuiPluginApi carries the entire opencode surface (keymap, renderer, slots, plugins, ...).
// Forcing the fake to satisfy every nested type would duplicate the SDK with no behavioral
// payoff — neutron only reads route/state/client/lifecycle/kv/ui. The narrow surface below
// is what production actually touches; everything else is unreachable from NeutronState's
// constructor body. Casting at this single test boundary keeps the duplication to one file.
export function fakeApi(options: FakeApiOptions = {}): FakeApi {
  const abortController = new AbortController()
  const kvStore = new Map<string, unknown>(Object.entries(options.kv ?? {}))
  const navigations: Array<{ name: string; params?: Record<string, unknown> }> = []
  const toasts: Array<{ variant?: string; title?: string; message: string }> = []
  const dialogReplacements: Array<() => unknown> = []
  const sessionDeletes: Array<{ sessionID: string }> = []
  const sessionsByID = new Map<string, Session>((options.sessions ?? []).map((session) => [session.id, session]))
  const statusesByID = new Map<string, { type: string }>(Object.entries(options.statuses ?? {}))
  const childrenByParent = new Map<string, Session[]>(Object.entries(options.children ?? {}))
  let routeCurrent = options.routeCurrent ?? { name: "home" }

  const api: FakeApi = {
    app: { version: "test" },
    attention: { notify: async () => ({ ok: false, notification: false, sound: false, skipped: "attention_disabled" }), soundboard: { registerPack: () => () => {}, activate: () => false, current: () => "", list: () => [] } },
    keys: { formatSequence: () => "", formatBindings: () => undefined },
    keymap: { registerLayer: () => () => {}, dispatchCommand: () => false, activeLayers: () => [], bindingView: () => ({ bindings: [], get: () => [], has: () => false, gather: () => [], pick: () => [], omit: () => [] }) } as any,
    mode: { current: () => "normal", push: () => () => {} },
    route: {
      register: () => () => {},
      navigate: (name: string, params?: Record<string, unknown>) => { navigations.push({ name, params }) },
      get current() { return routeCurrent },
    },
    ui: {
      Dialog: () => null,
      DialogAlert: () => null,
      DialogConfirm: () => null,
      DialogPrompt: () => null,
      DialogSelect: () => null,
      Slot: () => null,
      Prompt: () => null,
      toast: (input) => { toasts.push(input) },
      dialog: {
        replace: (render: () => unknown) => { dialogReplacements.push(render) },
        clear: () => { dialogReplacements.length = 0 },
        size: "medium",
        depth: 0,
        open: false,
        setSize: () => {},
      },
    },
    get tuiConfig() { return { leader_timeout: 0, attention: { enabled: false, notifications: false, sound: false, volume: 0, sound_pack: "", sounds: {} }, keybinds: { bindings: [], get: () => [], has: () => false, gather: () => [], pick: () => [], omit: () => [] } } as any },
    kv: {
      ready: true,
      get: <Value = unknown>(key: string, fallback?: Value): Value => (kvStore.has(key) ? kvStore.get(key) as Value : fallback as Value),
      set: (key: string, value: unknown) => { kvStore.set(key, value) },
    },
    state: {
      ready: true,
      get config() { return {} as any },
      provider: [],
      path: { state: "", config: "", worktree: "", directory: "" },
      vcs: undefined,
      session: {
        count: () => sessionsByID.size,
        get: (id: string) => sessionsByID.get(id),
        diff: () => [],
        todo: () => [],
        messages: () => [],
        status: (id: string) => statusesByID.get(id) as any,
        permission: () => [],
        question: () => [],
      },
      part: () => [],
      lsp: () => [],
      mcp: () => [],
    },
    theme: {
      get current() { return fakeTheme() },
      selected: "test",
      has: () => true,
      set: () => true,
      install: async () => {},
      mode: () => "dark",
      ready: true,
    },
    client: {
      session: {
        list: async () => ({ data: [...sessionsByID.values()] } as any),
        delete: async (args: { sessionID: string }) => {
          sessionDeletes.push(args)
          sessionsByID.delete(args.sessionID)
          return {} as any
        },
        children: async (args: { sessionID: string }) => ({ data: childrenByParent.get(args.sessionID) ?? [] } as any),
      },
    } as any,
    event: {
      on: () => () => {},
    },
    renderer: {} as any,
    slots: { register: () => "" as any } as any,
    plugins: {
      list: () => [],
      activate: async () => false,
      deactivate: async () => false,
      add: async () => false,
      install: async () => ({ ok: false, message: "test stub" }),
    },
    lifecycle: {
      signal: abortController.signal,
      onDispose: () => () => {},
    },
    spies: {
      navigations,
      toasts: toasts,
      dialogReplacements,
      sessionDeletes,
      kvStore,
    },
    abortController,
    setRouteCurrent(route: { name: string; params?: Record<string, unknown> }): void {
      routeCurrent = route
    },
    setStatus(sessionId: string, status: { type: string }): void {
      statusesByID.set(sessionId, status)
    },
  } as unknown as FakeApi

  return api
}

export function fakeTheme(): TuiTheme["current"] {
  return {
    primary: RGBA.fromHex("#0066ff"),
    secondary: RGBA.fromHex("#9900cc"),
    accent: RGBA.fromHex("#ff8800"),
    error: RGBA.fromHex("#ff0044"),
    warning: RGBA.fromHex("#ffcc00"),
    success: RGBA.fromHex("#22cc66"),
    info: RGBA.fromHex("#00aaff"),
    text: RGBA.fromHex("#eeeeee"),
    textMuted: RGBA.fromHex("#888888"),
    selectedListItemText: RGBA.fromHex("#eeeeee"),
    background: RGBA.fromHex("#000000"),
    backgroundPanel: RGBA.fromHex("#111111"),
    backgroundElement: RGBA.fromHex("#1a1a1a"),
    backgroundMenu: RGBA.fromHex("#222222"),
    border: RGBA.fromHex("#444444"),
    borderActive: RGBA.fromHex("#888888"),
    borderSubtle: RGBA.fromHex("#333333"),
    diffAdded: RGBA.fromHex("#22cc66"),
    diffRemoved: RGBA.fromHex("#ff0044"),
    diffContext: RGBA.fromHex("#888888"),
    diffHunkHeader: RGBA.fromHex("#888888"),
    diffHighlightAdded: RGBA.fromHex("#22cc66"),
    diffHighlightRemoved: RGBA.fromHex("#ff0044"),
    diffAddedBg: RGBA.fromHex("#000000"),
    diffRemovedBg: RGBA.fromHex("#000000"),
    diffContextBg: RGBA.fromHex("#000000"),
    diffLineNumber: RGBA.fromHex("#888888"),
    diffAddedLineNumberBg: RGBA.fromHex("#000000"),
    diffRemovedLineNumberBg: RGBA.fromHex("#000000"),
    markdownText: RGBA.fromHex("#eeeeee"),
    markdownHeading: RGBA.fromHex("#ff8800"),
    markdownLink: RGBA.fromHex("#00aaff"),
    markdownLinkText: RGBA.fromHex("#00aaff"),
    markdownCode: RGBA.fromHex("#22cc66"),
    markdownBlockQuote: RGBA.fromHex("#888888"),
    markdownEmph: RGBA.fromHex("#eeeeee"),
    markdownStrong: RGBA.fromHex("#eeeeee"),
    markdownHorizontalRule: RGBA.fromHex("#444444"),
    markdownListItem: RGBA.fromHex("#eeeeee"),
    markdownListEnumeration: RGBA.fromHex("#eeeeee"),
    markdownImage: RGBA.fromHex("#888888"),
    markdownImageText: RGBA.fromHex("#888888"),
    markdownCodeBlock: RGBA.fromHex("#22cc66"),
    syntaxComment: RGBA.fromHex("#888888"),
    syntaxKeyword: RGBA.fromHex("#ff8800"),
    syntaxFunction: RGBA.fromHex("#00aaff"),
    syntaxVariable: RGBA.fromHex("#eeeeee"),
    syntaxString: RGBA.fromHex("#22cc66"),
    syntaxNumber: RGBA.fromHex("#ffcc00"),
    syntaxType: RGBA.fromHex("#9900cc"),
    syntaxOperator: RGBA.fromHex("#eeeeee"),
    syntaxPunctuation: RGBA.fromHex("#eeeeee"),
    thinkingOpacity: 1,
  }
}

export function fakeCtx(): { theme: TuiTheme } {
  return { theme: { current: fakeTheme() } as TuiTheme }
}

let sessionCounter = 0

export interface SessionSeed {
  id?: string
  title?: string
  parentID?: string
  agent?: string
  model?: string
  cost?: number
  updated?: number
}

export function aSession(seed: SessionSeed = {}): Session {
  sessionCounter += 1
  const id = seed.id ?? `sess_${sessionCounter}`
  return {
    id,
    slug: id,
    projectID: "proj_test",
    directory: "/test",
    parentID: seed.parentID,
    title: seed.title ?? "",
    agent: seed.agent,
    model: seed.model ? { id: seed.model, providerID: "test" } : undefined,
    cost: seed.cost ?? 0,
    version: "1",
    time: {
      created: 1000,
      updated: seed.updated ?? Date.now(),
    },
  } as Session
}

export function aTree(root: Session, children: Session[]): { root: Session; children: Session[] } {
  for (const child of children) {
    child.parentID = root.id
  }
  return { root, children }
}

export interface MountOptions {
  state?: NeutronState
  api?: FakeApi
  sessions?: Session[]
  children?: Record<string, Session[]>
  markInitialized?: boolean
  width?: number
  height?: number
}

export interface MountedSidebar {
  state: NeutronState
  api: FakeApi
  setup: TestRendererSetup
  frame(): string
}

export async function mountSidebar(options: MountOptions = {}): Promise<MountedSidebar> {
  const api = options.api ?? fakeApi({ sessions: options.sessions, children: options.children })
  const state = options.state ?? new NeutronState(api)
  if (options.sessions) {
    for (const session of options.sessions) {
      state.handleSessionCreated({ properties: { info: session } })
    }
  }
  if (options.markInitialized !== false) {
    state.markInitialized()
  }
  const ctx = fakeCtx()
  const slot = makeSidebarSlot(state)
  const setup = await testRender(
    () => slot(ctx as any, { session_id: "test" }) as any,
    { width: options.width ?? 60, height: options.height ?? 24 },
  )
  await setup.flush()
  return {
    state,
    api,
    setup,
    frame: () => setup.captureCharFrame(),
  }
}
