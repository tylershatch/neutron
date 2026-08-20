import { mkdir, rm, writeFile, stat } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const PLUGIN_DIR = dirname(SCRIPT_DIR)
const BUNDLE = join(PLUGIN_DIR, "dist", "index.js")

// OPENCODE_CONFIG_DIR (set by the pulsar COI profile) points opencode's config
// dir at the durable workspace mount; honor it so wire writes tui.json where
// launched opencode instances actually read it. Falls back to XDG for bare host
// usage.
const configDirOverride = process.env.OPENCODE_CONFIG_DIR
const configHome = process.env.XDG_CONFIG_HOME || join(process.env.HOME ?? "/home/code", ".config")
const CONFIG_DIR = configDirOverride ?? join(configHome, "opencode")
const TUI_CONFIG = join(CONFIG_DIR, "tui.json")
const SERVER_PLUGIN_DIR = join(CONFIG_DIR, "plugin")

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

if (!await pathExists(BUNDLE)) {
  console.error(`[neutron install] bundle not found at ${BUNDLE}; run \`npm run build\` first`)
  process.exit(1)
}

// Remove any legacy server-plugin directory. The pre-rewrite install.ts created
// ~/.config/opencode/plugin/neutron-worktree.ts → pulsar/opencode-plugin/src/server.ts,
// which registered the dead `neutron-workspace` adapter. The rewrite has no server
// plugin; if the symlink lingers, opencode reloads the adapter on every restart.
if (await pathExists(SERVER_PLUGIN_DIR)) {
  await rm(SERVER_PLUGIN_DIR, { recursive: true, force: true })
  console.log(`[neutron install] removed legacy server-plugin dir: ${SERVER_PLUGIN_DIR}`)
}

// The TUI plugin loads as a single pre-built bundle, not multi-file source.
// opencode loads plugin .tsx via Bun, and the @opentui/solid runtime that
// swaps solid-js's SSR build for the client build registers asynchronously
// vs Bun's parallel import resolution. Multi-file source lets some modules
// race ahead, see solid-js as the SSR build, and form a disjoint reactive
// runtime whose signals cannot subscribe to the others. One bundle means one
// onLoad, one solid-js instance, one runtime.
const tuiConfig = {
  $schema: "https://opencode.ai/tui.json",
  plugin: [BUNDLE],
}
await mkdir(CONFIG_DIR, { recursive: true })
await writeFile(TUI_CONFIG, JSON.stringify(tuiConfig, null, 2) + "\n")
console.log(`[neutron install] tui config written: ${TUI_CONFIG}`)
console.log(`[neutron install] tui plugin bundle: ${BUNDLE}`)
