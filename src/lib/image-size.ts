// Server-only: the size of a picture stored in R2, read from the start of its file (no full download)
import { env } from '~/lib/env'

/** Width and height from the start of a JPEG or PNG file (null if it can't tell) */
export function imageSize(u: Uint8Array): { w: number; h: number } | null {
  if (u[0] === 0x89 && u[1] === 0x50 && u.length >= 24) {
    const v = new DataView(u.buffer, u.byteOffset)
    return { w: v.getUint32(16), h: v.getUint32(20) }
  }
  if (u[0] !== 0xff || u[1] !== 0xd8) return null
  let i = 2
  while (i + 9 < u.length) {
    if (u[i] !== 0xff) return null
    const m = u[i + 1]
    const len = (u[i + 2] << 8) | u[i + 3]
    // start-of-frame markers carry the size (not DHT 0xC4, JPG 0xC8 or DAC 0xCC)
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (u[i + 5] << 8) | u[i + 6], w: (u[i + 7] << 8) | u[i + 8] }
    i += 2 + len
  }
  return null
}

/** Width and height of a JPEG/PNG in the MEDIA bucket (null if unknown). Used for link previews (og:image size). */
export async function mediaImageSize(key: string) {
  try {
    const obj = await env().MEDIA.get(key, { range: { offset: 0, length: 65536 } })
    if (obj && 'arrayBuffer' in obj) return imageSize(new Uint8Array(await obj.arrayBuffer()))
  } catch {}
  return null
}
