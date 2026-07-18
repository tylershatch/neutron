import { readFile, stat } from "node:fs/promises"
import { isAbsolute, join } from "node:path"

export async function readBranch(repoPath: string): Promise<string | null> {
  try {
    const gitPath = join(repoPath, ".git")
    let headPath: string
    const s = await stat(gitPath)
    if (s.isDirectory()) {
      headPath = join(gitPath, "HEAD")
    } else if (s.isFile()) {
      const content = (await readFile(gitPath, "utf-8")).trim()
      const match = content.match(/^gitdir:\s*(.+)$/)
      if (!match) return null
      const gitdir = match[1].trim()
      const resolvedGitdir = isAbsolute(gitdir) ? gitdir : join(repoPath, gitdir)
      headPath = join(resolvedGitdir, "HEAD")
    } else {
      return null
    }
    const head = (await readFile(headPath, "utf-8")).trim()
    const refMatch = head.match(/^ref: refs\/heads\/(.+)$/)
    if (refMatch) return refMatch[1]
    const shaMatch = head.match(/^[0-9a-f]{7,}$/i)
    if (shaMatch) return `(detached @ ${head.slice(0, 7)})`
    return null
  } catch {
    return null
  }
}

export async function isGitRepo(directory: string): Promise<boolean> {
  try {
    const s = await stat(join(directory, ".git"))
    return s.isDirectory() || s.isFile()
  } catch {
    return false
  }
}
