import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dataDir, defaultBaselineDir } from './paths.ts'
import { decrypt, encrypt, isEncrypted } from './vault.ts'

export type BrandSettings = {
  product: string
  company: string
  orange: string
  amber: string
  magenta: string
  ink: string
  logo: string
}

export type StandardSource = {
  id: string
  name: string
  source: string
  enabled: boolean
}

export type AppSettings = {
  brand: BrandSettings
  standards: StandardSource[]
}

const defaults = (): AppSettings => ({
  brand: {
    product: 'M365 Analytics',
    company: '',
    orange: '#FF6B00',
    amber: '#FFB300',
    magenta: '#D6006D',
    ink: '#1F1F1F',
    logo: '',
  },
  standards: [
    { id: 'cis', name: 'CIS Microsoft 365 Foundations', source: 'eingebaut', enabled: true },
    { id: 'microsoft', name: 'Microsoft Empfehlungen', source: 'eingebaut', enabled: true },
    { id: 'cisa', name: 'CISA MS.AAD', source: '', enabled: false },
    { id: 'ncsc', name: 'NCSC', source: '', enabled: false },
    { id: 'ca', name: 'Persönliche CA-Baseline', source: defaultBaselineDir, enabled: true },
  ],
})

function file() {
  return join(dataDir, 'settings.json')
}

export function readSettings(): AppSettings {
  try {
    const raw = readFileSync(file(), 'utf8')
    const parsed = JSON.parse(isEncrypted(raw.trim()) ? decrypt(raw.trim()) || '{}' : raw) as Partial<AppSettings>
    const base = defaults()
    return {
      brand: { ...base.brand, ...(parsed.brand || {}) },
      standards: Array.isArray(parsed.standards) && parsed.standards.length ? parsed.standards : base.standards,
    }
  } catch {
    return defaults()
  }
}

export function writeSettings(next: AppSettings) {
  mkdirSync(dataDir, { recursive: true })
  const current = readSettings()
  const brand = { ...current.brand, ...next.brand, logo: String(next.brand?.logo || '').slice(0, 400_000) }
  const standards = (next.standards || current.standards).map((item) => ({
    id: String(item.id || ''),
    name: String(item.name || ''),
    source: String(item.source || ''),
    enabled: Boolean(item.enabled),
  })).filter((item) => item.id && item.name)
  const saved = { brand, standards }
  writeFileSync(file(), encrypt(JSON.stringify(saved)), { mode: 0o600 })
  return saved
}

export function baselineDirectory() {
  const ca = readSettings().standards.find((item) => item.id === 'ca')
  const source = ca?.source?.trim()
  if (!source || source === 'eingebaut') return defaultBaselineDir
  return source
}
