import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dataDir } from './paths.ts'

const prefix = 'enc1.'

function masterKey() {
  const fromEnv = process.env.ANALYTICS_KEY
  if (fromEnv) {
    const key = Buffer.from(fromEnv, 'base64')
    if (key.length !== 32) throw new Error('ANALYTICS_KEY muss 32 Byte in Base64 sein.')
    return key
  }
  mkdirSync(dataDir, { recursive: true })
  const path = join(dataDir, 'master.key')
  if (existsSync(path)) {
    const key = readFileSync(path)
    if (key.length !== 32) throw new Error('Der lokale Schlüssel ist ungültig.')
    return key
  }
  const key = randomBytes(32)
  writeFileSync(path, key, { mode: 0o600 })
  try { chmodSync(path, 0o600) } catch { /* the file mode is already restricted on create */ }
  return key
}

let key: Buffer | undefined

function secretKey() {
  key ||= masterKey()
  return key
}

export function encrypt(value: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', secretKey(), iv)
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return prefix + Buffer.concat([iv, tag, encrypted]).toString('base64')
}

export function decrypt(value: string | null | undefined) {
  if (!value) return value ?? null
  if (!value.startsWith(prefix)) return value
  const packed = Buffer.from(value.slice(prefix.length), 'base64')
  const iv = packed.subarray(0, 12)
  const tag = packed.subarray(12, 28)
  const encrypted = packed.subarray(28)
  const decipher = createDecipheriv('aes-256-gcm', secretKey(), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
}

export function isEncrypted(value: string | null | undefined) {
  return Boolean(value && value.startsWith(prefix))
}
