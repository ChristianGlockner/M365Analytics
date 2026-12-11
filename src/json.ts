import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

export function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

export function listJsonFiles(dir: string): string[] {
  const found: string[] = []
  const walk = (current: string, depth: number) => {
    let entries: string[]
    try {
      entries = readdirSync(current)
    } catch {
      return
    }
    for (const name of entries) {
      if (name === 'node_modules' || name.startsWith('.')) continue
      const path = join(current, name)
      let info
      try {
        info = statSync(path)
      } catch {
        continue
      }
      if (info.isDirectory()) {
        if (depth < 4) walk(path, depth + 1)
        continue
      }
      if (name.endsWith('.json')) found.push(path)
    }
  }
  walk(dir, 0)
  return found.sort()
}
