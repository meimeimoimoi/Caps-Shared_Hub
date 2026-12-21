import type { PendingChatAttachment } from '../types'

type Entry = {
  owner: string
  chat: string
  meta: Omit<PendingChatAttachment, 'contentBase64'>
  ciphertext: ArrayBuffer
  iv: Uint8Array<ArrayBuffer>
  key: CryptoKey
  created: number
  used: number
}

const hour = 60 * 60 * 1000
const valid = (entry: Entry, now: number) =>
  now >= entry.used && now - entry.used < hour && now - entry.created < 4 * hour

/** Volatile, tab-local cache. The selected original is always rescanned by the reader. */
export class TemporaryFiles {
  private entries = new Map<string, Entry>()
  private generation = 0

  clear(chat?: string) {
    this.generation++
    for (const [id, entry] of this.entries)
      if (!chat || chat === entry.chat) this.entries.delete(id)
  }

  remove(id: string) {
    this.generation++
    this.entries.delete(id)
  }

  list(owner: string, chat: string, now: number) {
    for (const [id, entry] of this.entries)
      if (owner !== entry.owner || !valid(entry, now)) this.entries.delete(id)
    return [...this.entries.values()].filter(e => e.chat === chat).map(e => e.meta)
  }

  async remember(owner: string, chat: string, file: PendingChatAttachment, now: number) {
    const old = this.entries.get(file.id)
    if (old) {
      if (old.owner === owner && old.chat === chat && valid(old, now)) old.used = now
      return
    }
    const generation = this.generation
    const { contentBase64, ...meta } = file
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const bytes = new TextEncoder().encode(contentBase64)
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes)
    bytes.fill(0)
    if (generation !== this.generation) return
    if (this.entries.size >= 6) this.entries.delete(this.entries.keys().next().value!)
    this.entries.set(file.id, { owner, chat, meta, ciphertext, key, iv, created: now, used: now })
  }

  async read(owner: string, chat: string, id: string, now: number): Promise<PendingChatAttachment | null> {
    const entry = this.entries.get(id)
    if (!entry || entry.owner !== owner || entry.chat !== chat || !valid(entry, now)) return null
    const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: entry.iv }, entry.key, entry.ciphertext)
    if (entry !== this.entries.get(id)) return null
    return { ...entry.meta, contentBase64: new TextDecoder().decode(bytes) }
  }
}
