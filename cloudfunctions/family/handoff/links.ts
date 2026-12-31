import { sha256 } from '@noble/hashes/sha256'
import { unavailable } from './guards'

export type Link = { refDigest: string; requestId: string; expiresAt: number; version: number }
export const hex = (bytes: Uint8Array) => Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('')
// 小程序未必提供 TextEncoder。编码成 ASCII 后再求摘要。
export function digest(value: unknown) {
  const ascii = encodeURIComponent(JSON.stringify(value))
  return hex(sha256(Uint8Array.from(ascii, (c) => c.charCodeAt(0))))
}
export const refDigest = (ref: string) => digest(['help', ref])
export function lookup(links: Link[], ref: string) {
  if (!/^[a-f0-9]{48}$/.test(ref)) return unavailable()
  const hash = refDigest(ref)
  return links.find((link) => link.refDigest === hash) ?? unavailable()
}
