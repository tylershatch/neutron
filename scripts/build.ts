import { build } from "esbuild"
import type { OnLoadArgs, OnResolveArgs, OnResolveResult, PluginBuild } from "esbuild"
import { transformAsync } from "@babel/core"
import { readFile, stat } from "node:fs/promises"
import { resolve } from "node:path"

const SRC_FILTER = /\/src\/[^/]+\.(t|j)sx?$/
const JS_IMPORT_FILTER = /\.js$/

async function fileExists(path: string) {
  try {
    const s = await stat(path)
    return s.isFile()
  } catch {
    return false
  }
}

async function resolveTsFromJs(args: OnResolveArgs): Promise<OnResolveResult | undefined> {
  if (!args.path.startsWith(".")) return undefined
  const tsPath = resolve(args.resolveDir, args.path.replace(/\.js$/, ".ts"))
  if (await fileExists(tsPath)) return { path: tsPath }
  const tsxPath = resolve(args.resolveDir, args.path.replace(/\.js$/, ".tsx"))
  if (await fileExists(tsxPath)) return { path: tsxPath }
  return undefined
}

async function transformSolidJsx(args: OnLoadArgs) {
  const code = await readFile(args.path, "utf8")
  const result = await transformAsync(code, {
    filename: args.path,
    babelrc: false,
    configFile: false,
    presets: [
      ["babel-preset-solid", { generate: "universal", moduleName: "@opentui/solid" }],
      "@babel/preset-typescript",
    ],
  })
  return { contents: result?.code ?? "", loader: "js" as const }
}

function setupSolidPlugin(b: PluginBuild) {
  b.onResolve({ filter: JS_IMPORT_FILTER }, resolveTsFromJs)
  b.onLoad({ filter: SRC_FILTER }, transformSolidJsx)
}

const result = await build({
  entryPoints: ["src/index.tsx"],
  bundle: true,
  outfile: "dist/index.js",
  format: "esm",
  target: "node20",
  platform: "node",
  conditions: ["import", "module", "browser"],
  external: [
    "@opentui/core",
    "@opentui/solid",
    "solid-js",
    "solid-js/store",
    "@opencode-ai/sdk",
    "@opencode-ai/plugin",
  ],
  plugins: [{ name: "solid", setup: setupSolidPlugin }],
  logLevel: "info",
})

if (result.errors.length > 0) {
  process.exit(1)
}
