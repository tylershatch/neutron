import type { TuiPlugin, TuiPluginModule } from "@opencode-ai/plugin/tui"
import { setApiRef } from "./api.js"
import {
  refreshSessions,
  handleSessionCreated,
  handleSessionUpdated,
  handleSessionDeleted,
} from "./state.js"
import {
  handleSessionCreated as handleTreeSessionCreated,
  handleSessionUpdated as handleTreeSessionUpdated,
  handleSessionDeleted as handleTreeSessionDeleted,
  handleSessionStatus,
} from "./session-tree.js"
import { sidebar_content } from "./sidebar.js"
import { guard } from "./error.js"
import { createLogger } from "./log.js"

const log = createLogger("tui")

const tui: TuiPlugin = async (api) => {
  setApiRef(api)

  const on = (name: Parameters<typeof api.event.on>[0], handler: any) =>
    api.event.on(name, guard(handler))

  const unsubCreated = on("session.created", (event: any) => {
    handleTreeSessionCreated(event)
    handleSessionCreated(event)
  })
  const unsubUpdated = on("session.updated", (event: any) => {
    handleTreeSessionUpdated(event)
    handleSessionUpdated(event)
  })
  const unsubDeleted = on("session.deleted", (event: any) => {
    handleTreeSessionDeleted(event)
    handleSessionDeleted(event)
  })
  const unsubStatus = on("session.status", handleSessionStatus)

  guard(refreshSessions)()

  // v1.18.3 slot validator requires `typeof plugin.id === "string"` but the
  // installed type says `id?: never`. Type/runtime drift from the v1.15.10 →
  // v1.18.3 bump. Cast carries the literal past the typecheck; runtime reads it.
  api.slots.register({
    id: "neutron.sidebar",
    order: 50,
    slots: { sidebar_content },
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
