export type Tags = { title?: string; artist?: string; album?: string }

export async function readAudioTags(file: File): Promise<Tags> {
  const head = new Uint8Array(await file.slice(0, Math.min(file.size, 1024 * 1024)).arrayBuffer())
  const tailSize = Math.min(file.size, 256)
  const tail = new Uint8Array(await file.slice(Math.max(0, file.size - tailSize)).arrayBuffer())
  if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) return parseId3(head, tail)
  if (head[0] === 0x66 && head[1] === 0x4c && head[2] === 0x61 && head[3] === 0x43) return parseFlac(head)
  if (ascii(head, 0, 4) === 'RIFF') return parseWav(head)
  if (ascii(head, 4, 4) === 'ftyp') return parseMp4(head)
  const id3v1 = parseId3v1(tail)
  return id3v1
}

export function tagsFromFilename(name: string): { title: string; artist: string } {
  const base = name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim()
  const parts = base.split(/\s+-\s+/)
  if (parts.length >= 2) return { artist: parts[0].trim() || 'Unknown Artist', title: parts.slice(1).join(' - ').trim() }
  return { artist: 'Unknown Artist', title: base || 'Untitled' }
}

function ascii(bytes: Uint8Array, offset: number, length: number) {
  let out = ''
  for (let i = 0; i < length; i++) out += String.fromCharCode(bytes[offset + i] || 0)
  return out
}

function syncsafe(bytes: Uint8Array, offset: number) {
  return ((bytes[offset] & 0x7f) << 21) | ((bytes[offset + 1] & 0x7f) << 14) | ((bytes[offset + 2] & 0x7f) << 7) | (bytes[offset + 3] & 0x7f)
}

function u32(bytes: Uint8Array, offset: number) {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0
}

function decodeText(frame: Uint8Array): string {
  if (!frame.length) return ''
  const enc = frame[0]
  const data = frame.subarray(1)
  try {
    if (enc === 0) return latin1(data)
    if (enc === 3) return new TextDecoder('utf-8').decode(trimNull(data))
    if (enc === 2) return new TextDecoder('utf-16be').decode(trimNull(data))
    return new TextDecoder('utf-16').decode(data).replace(/\0/g, '')
  } catch {
    return ''
  }
}

function latin1(data: Uint8Array) {
  let out = ''
  for (let i = 0; i < data.length; i++) {
    if (data[i] === 0) break
    out += String.fromCharCode(data[i])
  }
  return out
}

function trimNull(data: Uint8Array) {
  let end = data.length
  while (end > 0 && data[end - 1] === 0) end--
  return data.subarray(0, end)
}

function parseId3(bytes: Uint8Array, tail: Uint8Array): Tags {
  const version = bytes[3]
  const size = syncsafe(bytes, 6)
  let offset = 10
  if (bytes[5] & 0x40) {
    const ext = version === 4 ? syncsafe(bytes, offset) : u32(bytes, offset)
    offset += Math.max(6, ext)
  }
  const end = Math.min(bytes.length, 10 + size)
  const tags: Tags = {}
  while (offset + 10 < end) {
    const id = ascii(bytes, offset, 4)
    if (!/^[A-Z0-9]{4}$/.test(id)) break
    const frameSize = version === 4 ? syncsafe(bytes, offset + 4) : u32(bytes, offset + 4)
    offset += 10
    if (frameSize <= 0 || offset + frameSize > end) break
    const frame = bytes.subarray(offset, offset + frameSize)
    const text = decodeText(frame).trim()
    if (id === 'TIT2' && text) tags.title = text
    if (id === 'TPE1' && text) tags.artist = text
    if (id === 'TALB' && text) tags.album = text
    offset += frameSize
  }
  if (!tags.title) Object.assign(tags, parseId3v1(tail))
  return tags
}

function parseId3v1(tail: Uint8Array): Tags {
  if (tail.length < 128) return {}
  const start = tail.length - 128
  if (ascii(tail, start, 3) !== 'TAG') return {}
  const title = latin1(tail.subarray(start + 3, start + 33)).trim()
  const artist = latin1(tail.subarray(start + 33, start + 63)).trim()
  const album = latin1(tail.subarray(start + 63, start + 93)).trim()
  return {
    ...(title ? { title } : {}),
    ...(artist ? { artist } : {}),
    ...(album ? { album } : {}),
  }
}

function parseFlac(bytes: Uint8Array): Tags {
  let offset = 4
  while (offset + 4 < bytes.length) {
    const header = bytes[offset]
    const length = (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]
    offset += 4
    const last = (header & 0x80) !== 0
    const type = header & 0x7f
    if (type === 4 && offset + length <= bytes.length) {
      return parseVorbisComments(bytes.subarray(offset, offset + length))
    }
    offset += length
    if (last) break
  }
  return {}
}

function parseVorbisComments(block: Uint8Array): Tags {
  if (block.length < 8) return {}
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength)
  const vendor = view.getUint32(0, true)
  let offset = 4 + vendor
  if (offset + 4 > block.length) return {}
  const count = view.getUint32(offset, true)
  offset += 4
  const tags: Tags = {}
  for (let i = 0; i < count && offset + 4 <= block.length; i++) {
    const len = view.getUint32(offset, true)
    offset += 4
    if (offset + len > block.length) break
    const line = new TextDecoder('utf-8').decode(block.subarray(offset, offset + len))
    offset += len
    const eq = line.indexOf('=')
    if (eq < 0) continue
    const key = line.slice(0, eq).toUpperCase()
    const value = line.slice(eq + 1).trim()
    if (!value) continue
    if (key === 'TITLE') tags.title = value
    if (key === 'ARTIST') tags.artist = value
    if (key === 'ALBUM') tags.album = value
  }
  return tags
}

function parseWav(bytes: Uint8Array): Tags {
  const tags: Tags = {}
  let offset = 12
  while (offset + 8 < bytes.length) {
    const id = ascii(bytes, offset, 4)
    const size = bytes[offset + 4] | (bytes[offset + 5] << 8) | (bytes[offset + 6] << 16) | (bytes[offset + 7] << 24)
    offset += 8
    if (id === 'LIST' && ascii(bytes, offset, 4) === 'INFO') {
      let inner = offset + 4
      const end = Math.min(bytes.length, offset + size)
      while (inner + 8 < end) {
        const chunk = ascii(bytes, inner, 4)
        const len = bytes[inner + 4] | (bytes[inner + 5] << 8) | (bytes[inner + 6] << 16) | (bytes[inner + 7] << 24)
        inner += 8
        const text = latin1(bytes.subarray(inner, Math.min(end, inner + len))).trim()
        if (chunk === 'INAM') tags.title = text
        if (chunk === 'IART') tags.artist = text
        if (chunk === 'IPRD') tags.album = text
        inner += len + (len % 2)
      }
    }
    offset += size + (size % 2)
    if (id === 'data') break
  }
  return tags
}

function parseMp4(bytes: Uint8Array): Tags {
  const found: Record<string, string> = {}
  walkAtoms(bytes, 0, bytes.length, found)
  return {
    ...(found['\u00a9nam'] ? { title: found['\u00a9nam'] } : {}),
    ...(found['\u00a9ART'] ? { artist: found['\u00a9ART'] } : {}),
    ...(found['\u00a9alb'] ? { album: found['\u00a9alb'] } : {}),
  }
}

function walkAtoms(bytes: Uint8Array, start: number, end: number, found: Record<string, string>) {
  let offset = start
  while (offset + 8 <= end) {
    let size = u32(bytes, offset)
    const type = ascii(bytes, offset + 4, 4)
    let header = 8
    if (size === 1) break
    if (size === 0) size = end - offset
    if (size < header || offset + size > end) break
    const next = offset + size
    const child = offset + header
    if (type === 'meta') walkAtoms(bytes, child + 4, next, found)
    else if (type === 'moov' || type === 'udta' || type === 'ilst' || type === 'trak') walkAtoms(bytes, child, next, found)
    else if (type.charCodeAt(0) === 0xa9 || type === 'aART') {
      const text = readDataAtom(bytes, child, next)
      if (text) found[type] = text
    }
    offset = next
  }
}

function readDataAtom(bytes: Uint8Array, start: number, end: number) {
  if (start + 16 > end) return ''
  if (ascii(bytes, start + 4, 4) !== 'data') return ''
  const size = u32(bytes, start)
  const dataStart = start + 16
  const dataEnd = Math.min(end, start + size)
  if (dataEnd <= dataStart) return ''
  return new TextDecoder('utf-8').decode(bytes.subarray(dataStart, dataEnd)).replace(/\0/g, '').trim()
}
