import { ProjectError } from './schema.ts'

/** Full path of a file inside a project. Refuses anything that leads out of the project's folder. */
export function assetPath(dir: string, asset: string): string {
  const parts: string[] = [], outside = () => new ProjectError(`asset "${asset}" is outside the project folder`)
  for (const part of asset.split('/')) {
    if (part === '..') {
      if (!parts.pop()) throw outside()
    } else if (part && part !== '.') parts.push(part)
  }
  if (asset.startsWith('/') || !parts.length) throw outside()
  return `${dir.replace(/\/+$/, '')}/${parts.join('/')}`
}
