import type { TuiPlugin, TuiPluginModule } from "@opencode-ai/plugin/tui"
import { NeutronState } from "./state.js"
import { makeSidebarSlot } from "./sidebar.js"
import { createLogger } from "./log.js"

const log = createLogger("tui")

const tui: TuiPlugin = async (api) => {
  const state = new NeutronState(api)

  const on = (name: Parameters<typeof api.event.on>[0], handler: (event: any) => void) =>
    api.event.on(name, state.guard(handler))

  const unsubCreated = on("session.created", (event) => state.handleSessionCreated(event))
  const unsubUpdated = on("session.updated", (event) => state.handleSessionUpdated(event))
  const unsubDeleted = on("session.deleted", (event) => state.handleSessionDeleted(event))
  const unsubStatus = on("session.status", (event) => state.handleSessionStatus(event))

  void state.guard(state.refreshSessions.bind(state))()

  // v1.18.3 slot validator requires `typeof plugin.id === "string"` but the
  // installed type says `id?: never`. Type/runtime drift from the v1.15.10 →
  // v1.18.3 bump. Cast carries the literal past the typecheck; runtime reads it.
  api.slots.register({
    id: "neutron.sidebar",
    order: 50,
    slots: { sidebar_content: makeSidebarSlot(state) as any },
  } as any)

  api.lifecycle.onDispose(() => {
    unsubCreated()
    unsubUpdated()
    unsubDeleted()
    unsubStatus()
  })

  log.info("tui plugin loaded", { directory: api.state.path.directory })
}

process.on("unhandledRejection", (reason) => {
  log.error("unhandledRejection", reason)
})

const plugin: TuiPluginModule = {
  id: "neutron",
  tui,
}

export default plugin
