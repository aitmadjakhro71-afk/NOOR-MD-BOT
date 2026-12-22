'use strict'
// =====================================================================
// .vv — VIEW-ONCE REVEAL & AUTO DISK CACHE (AITMAD MD / SHADOW MD)
//
// Complete Rebuild:
//   1. Captures BOTH incoming (fromMe: false) & outgoing (fromMe: true)
//      view-once photos, videos, PTV video notes, voice notes, stickers, docs.
//   2. Auto-saves decrypted media + .meta.json sidecar to database/vv-media/
//      immediately on arrival (survives bot restarts).
//   3. Warms up in-memory index from disk on startup.
//   4. Unwraps ALL WhatsApp wrappers: viewOnceMessage, viewOnceMessageV2,
//      viewOnceMessageV2Extension, ephemeralMessage, deviceSentMessage,
//      documentWithCaptionMessage, editedMessage, protocolMessage.editedMessage,
//      associatedChildMessage, botInvokeMessage, groupStatusMentionMessage,
//      lottieStickerMessage, futureProofMessage.
//   5. Dual download engine: downloadContentFromMessage + downloadMediaMessage
//      fallback, with mediaKey Buffer normalization, retry backoff & timeout.
//   6. Strict per-session privacy: recovered View-Once media goes ONLY to
//      the paired account's own self-inbox (sock.user.id).
//   7. Exports { vvCommand, installViewOnceCache, captureViewOnceMessage,
//      getViewOnceStats, listViewOnceVault, clearViewOnceCache }.
// =====================================================================

const fs = require('fs')
const path = require('path')
const os = require('os')
const crypto = require('crypto')

const BRAND = global.BOT_NAME || 'AITMAD MD BOT'
const DL_MAX_BYTES = 16 * 1024 * 1024 // WhatsApp 16MB cap
const DL_TMP_DIR = path.join(os.tmpdir(), 'vv-dl')
const VV_MEDIA_DIR = path.join(__dirname, 'database', 'vv-media')
const VV_MEDIA_MAX_FILE = 16 * 1024 * 1024
const VV_DL_MAX_CONCURRENT = 3
const VV_MEDIA_MAX_TOTAL = 300 * 1024 * 1024
const VV_MEDIA_TTL_MS = 24 * 60 * 60 * 1000
const STREAM_TIMEOUT_MS = 25000

const BAILEYS_CANDIDATES = Array.from(
  new Set(
    [
      process.env.BAILEYS_PKG,
      'shadow-bailys',
      'baileys',
      '@whiskeysockets/baileys'
    ].filter(Boolean)
  )
)

let _baileysMod = null
let _baileysPromise = null

function resolveBaileysExport(mod) {
  if (!mod) return null
  if (typeof mod.downloadContentFromMessage === 'function') return mod
  if (mod.default && typeof mod.default.downloadContentFromMessage === 'function') return mod.default
  if (mod.default?.default && typeof mod.default.default.downloadContentFromMessage === 'function') {
    return mod.default.default
  }
  return null
}

function tryLoadBaileysSync() {
  if (_baileysMod) return _baileysMod
  for (const pkg of BAILEYS_CANDIDATES) {
    try {
      const loaded = resolveBaileysExport(require(pkg))
      if (loaded && typeof loaded.downloadContentFromMessage === 'function') {
        _baileysMod = loaded
        return _baileysMod
      }
    } catch (_) {}
  }
  return null
}

async function ensureBaileys() {
  const syncMod = tryLoadBaileysSync()
  if (syncMod) return syncMod
  if (!_baileysPromise) {
    _baileysPromise = (async () => {
      for (const pkg of BAILEYS_CANDIDATES) {
        try {
          const imported = resolveBaileysExport(await import(pkg))
          if (imported && typeof imported.downloadContentFromMessage === 'function') {
            _baileysMod = imported
            return _baileysMod
          }
        } catch (_) {}
      }
      throw new Error(`Baileys package not found (${BAILEYS_CANDIDATES.join(', ')})`)
    })()
  }
  return await _baileysPromise
}

tryLoadBaileysSync()

function safeGetContentType(msgObj) {
  if (!msgObj || typeof msgObj !== 'object') return undefined
  if (typeof _baileysMod?.getContentType === 'function') {
    try {
      const t = _baileysMod.getContentType(msgObj)
      if (t) return t
    } catch (_) {}
  }
  const keys = Object.keys(msgObj)
  return (
    keys.find(
      (k) =>
        (k === 'conversation' || k.endsWith('Message')) &&
        k !== 'senderKeyDistributionMessage' &&
        k !== 'messageContextInfo' &&
        k !== 'messageSecret'
    ) ||
    keys.find(
      (k) =>
        k !== 'messageContextInfo' &&
        k !== 'senderKeyDistributionMessage' &&
        k !== 'messageSecret' &&
        k !== 'contextInfo'
    )
  )
}

function safeExtractMessageContent(msgObj) {
  if (!msgObj || typeof msgObj !== 'object') return msgObj
  if (typeof _baileysMod?.extractMessageContent === 'function') {
    try {
      return _baileysMod.extractMessageContent(msgObj) || msgObj
    } catch (_) {}
  }
  return msgObj
}

if (!global.vvCache) global.vvCache = new Map() // key: `${normChat}_${msgId}` -> entry
if (!global.vvIdIndex) global.vvIdIndex = new Map() // key: msgId -> entry
if (!global.vvRuntimeStats) {
  global.vvRuntimeStats = { saved: 0, failed: 0, cacheHits: 0 }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function ensureDir(dir) {
  try {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  } catch (_) {}
}

function dlTmpPath(ext) {
  ensureDir(DL_TMP_DIR)
  const cleanExt = String(ext || 'bin').replace(/^\./, '')
  return path.join(DL_TMP_DIR, `dl-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${cleanExt}`)
}

function rmTmp(p) {
  try {
    if (p && fs.existsSync(p)) fs.unlinkSync(p)
  } catch (_) {}
}

function normalizeJid(jid = '') {
  const s = String(jid || '').trim()
  if (!s) return ''
  const atIdx = s.indexOf('@')
  if (atIdx === -1) return s
  const user = s.slice(0, atIdx).split(':')[0]
  const domain = s.slice(atIdx)
  return `${user}${domain}`
}

function getSelfInboxJid(sock) {
  const raw = sock?.user?.id || ''
  const num = String(raw).split('@')[0].split(':')[0].replace(/[^0-9]/g, '')
  return num ? `${num}@s.whatsapp.net` : ''
}

// ---------- UNWRAP: saare WhatsApp wrappers kholo ----------
const WRAPPER_KEYS = [
  'ephemeralMessage',
  'viewOnceMessage',
  'viewOnceMessageV2',
  'viewOnceMessageV2Extension',
  'deviceSentMessage',
  'editedMessage',
  'documentWithCaptionMessage',
  'associatedChildMessage',
  'botInvokeMessage',
  'groupStatusMentionMessage',
  'lottieStickerMessage',
  'futureProofMessage'
]

function stepWrapper(cur) {
  if (!cur || typeof cur !== 'object') return null
  if (cur.ephemeralMessage?.message) return cur.ephemeralMessage.message
  if (cur.viewOnceMessage?.message) return cur.viewOnceMessage.message
  if (cur.viewOnceMessageV2?.message) return cur.viewOnceMessageV2.message
  if (cur.viewOnceMessageV2Extension?.message) return cur.viewOnceMessageV2Extension.message
  if (cur.deviceSentMessage?.message) return cur.deviceSentMessage.message
  if (cur.editedMessage?.message?.protocolMessage?.editedMessage) {
    return cur.editedMessage.message.protocolMessage.editedMessage
  }
  if (cur.editedMessage?.message) return cur.editedMessage.message
  if (cur.protocolMessage?.editedMessage) return cur.protocolMessage.editedMessage
  if (cur.associatedChildMessage?.message) return cur.associatedChildMessage.message
  if (cur.botInvokeMessage?.message) return cur.botInvokeMessage.message
  if (cur.groupStatusMentionMessage?.message) return cur.groupStatusMentionMessage.message
  if (cur.lottieStickerMessage?.message) return cur.lottieStickerMessage.message
  if (cur.futureProofMessage?.message) return cur.futureProofMessage.message
  if (cur.documentWithCaptionMessage?.message) {
    const inner = cur.documentWithCaptionMessage.message
    if (inner?.documentMessage && cur.documentWithCaptionMessage.caption) {
      inner.documentMessage.caption =
        inner.documentMessage.caption || cur.documentWithCaptionMessage.caption
    }
    return inner
  }
  return null
}

function isViewOnceMessage(message, depth = 0) {
  try {
    if (!message || typeof message !== 'object' || depth > 10) return false
    if (
      message.viewOnceMessage ||
      message.viewOnceMessageV2 ||
      message.viewOnceMessageV2Extension
    ) {
      return true
    }
    const media =
      message.imageMessage ||
      message.videoMessage ||
      message.ptvMessage ||
      message.audioMessage ||
      message.documentMessage ||
      message.stickerMessage
    if (media && media.viewOnce) return true

    const next = stepWrapper(message)
    if (next) return isViewOnceMessage(next, depth + 1)

    for (const key of Object.keys(message)) {
      if (key === 'jpegThumbnail' || key === 'thumbnail' || key === 'contextInfo') continue
      const val = message[key]
      if (val && typeof val === 'object') {
        if (val.viewOnce) return true
        if (isViewOnceMessage(val, depth + 1)) return true
      }
    }
    return false
  } catch (_) {
    return false
  }
}

function unwrapMessage(message) {
  try {
    let content = safeExtractMessageContent(message || null)
    let guard = 0
    while (content && typeof content === 'object' && guard < 12) {
      guard++
      const next = stepWrapper(content)
      if (next) {
        content = next
        continue
      }
      break
    }
    const mtype = content ? safeGetContentType(content) : null
    return { content, mtype }
  } catch (_) {
    return { content: null, mtype: null }
  }
}

function vvMediaKind(mtype) {
  if (mtype === 'imageMessage') return 'image'
  if (mtype === 'videoMessage' || mtype === 'ptvMessage') return 'video'
  if (mtype === 'audioMessage') return 'audio'
  if (mtype === 'stickerMessage') return 'sticker'
  if (mtype === 'documentMessage') return 'document'
  return null
}

function kindToDisplayType(kind) {
  if (kind === 'image') return 'photo'
  if (kind === 'audio') return 'voice'
  return kind || 'document'
}

function vvMediaExt(kind, content) {
  const mt = String(content?.mimetype || '').toLowerCase()
  if (mt.includes('jpeg') || mt.includes('jpg')) return '.jpg'
  if (mt.includes('png')) return '.png'
  if (mt.includes('webp')) return '.webp'
  if (mt.includes('mp4')) return '.mp4'
  if (mt.includes('ogg') || mt.includes('opus')) return '.ogg'
  if (mt.includes('mp3') || mt.includes('mpeg')) return '.mp3'
  if (mt.includes('pdf')) return '.pdf'
  if (mt.includes('gif')) return '.gif'
  if (kind === 'image') return '.jpg'
  if (kind === 'video') return '.mp4'
  if (kind === 'audio') return '.ogg'
  if (kind === 'sticker') return '.webp'
  return '.bin'
}

function sanitizeIdPart(v) {
  return String(v || '').replace(/[^A-Za-z0-9@._-]/g, '_')
}

function vvMediaPath(chat, id, ext) {
  const safe = `${sanitizeIdPart(normalizeJid(chat))}__${sanitizeIdPart(id)}`
  return path.join(VV_MEDIA_DIR, safe + ext)
}

function vvLegacyMediaPath(chat, id, ext) {
  const safe = `${sanitizeIdPart(chat)}_${sanitizeIdPart(id)}`
  return path.join(VV_MEDIA_DIR, safe + ext)
}

function saveMetaSidecar(filePath, meta) {
  try {
    fs.writeFileSync(filePath + '.meta.json', JSON.stringify(meta))
  } catch (_) {}
}

function readMetaSidecar(filePath) {
  try {
    const p = filePath + '.meta.json'
    if (fs.existsSync(p)) {
      return JSON.parse(fs.readFileSync(p, 'utf8'))
    }
  } catch (_) {}
  return null
}

const EXT_TO_KIND = {
  '.jpg': 'image',
  '.png': 'image',
  '.gif': 'image',
  '.mp4': 'video',
  '.ogg': 'audio',
  '.mp3': 'audio',
  '.webp': 'sticker',
  '.pdf': 'document',
  '.bin': 'document'
}

function warmupDiskCacheIndex() {
  try {
    ensureDir(VV_MEDIA_DIR)
    const files = fs.readdirSync(VV_MEDIA_DIR)
    let loaded = 0
    for (const f of files) {
      if (f.endsWith('.meta.json') || f.includes('.part-')) continue
      const full = path.join(VV_MEDIA_DIR, f)
      const base = f.replace(/\.[^.]+$/, '')
      const sepIdx = base.indexOf('__')
      if (sepIdx === -1) continue
      const chatPart = base.slice(0, sepIdx)
      const idPart = base.slice(sepIdx + 2)
      if (!idPart || global.vvIdIndex.has(idPart)) continue
      const meta = readMetaSidecar(full) || {}
      let mtime = Date.now()
      try { mtime = fs.statSync(full).mtimeMs } catch (_) {}
      const kind = meta.kind || EXT_TO_KIND[path.extname(f).toLowerCase()] || 'document'
      const entry = {
        id: idPart,
        chat: meta.chat || chatPart,
        sender: meta.sender || meta.chat || chatPart,
        pushName: meta.pushName || '',
        fromMe: Boolean(meta.fromMe),
        direction: meta.direction || (meta.fromMe ? 'outgoing' : 'incoming'),
        mediaFile: full,
        mediaKind: kind,
        caption: meta.caption || '',
        fileName: meta.fileName || '',
        mimetype: meta.mimetype || '',
        ptt: Boolean(meta.ptt),
        isPtv: Boolean(meta.isPtv),
        time: meta.time || mtime,
        promise: null
      }
      global.vvIdIndex.set(idPart, entry)
      global.vvCache.set(`${entry.chat}_${idPart}`, entry)
      loaded++
    }
    if (loaded > 0) {
      console.log(`[VV-CACHE] Loaded ${loaded} cached view-once file(s) from disk.`)
    }
  } catch (_) {}
}

// Cache prune: 24h se purani files + total 300MB cap. NEVER throws.
function pruneVvMedia() {
  try {
    if (!fs.existsSync(VV_MEDIA_DIR)) return
    const now = Date.now()
    const list = () =>
      fs
        .readdirSync(VV_MEDIA_DIR)
        .filter((f) => !f.endsWith('.meta.json'))
        .map((f) => {
          try {
            const p = path.join(VV_MEDIA_DIR, f)
            const st = fs.statSync(p)
            return { p, mtime: st.mtimeMs, size: st.size }
          } catch (_) {
            return null
          }
        })
        .filter(Boolean)
        .sort((a, b) => a.mtime - b.mtime)

    const removeWithMeta = (p) => {
      try { fs.unlinkSync(p) } catch (_) {}
      try { fs.unlinkSync(p + '.meta.json') } catch (_) {}
    }

    for (const f of list()) {
      if (now - f.mtime > VV_MEDIA_TTL_MS) removeWithMeta(f.p)
    }

    const remaining = list()
    let total = remaining.reduce((s, f) => s + f.size, 0)
    for (const f of remaining) {
      if (total <= VV_MEDIA_MAX_TOTAL) break
      removeWithMeta(f.p)
      total -= f.size
    }
  } catch (_) {}
}

function toBufferSafe(val) {
  if (!val) return val
  if (Buffer.isBuffer(val) || val instanceof Uint8Array) return val
  if (typeof val === 'string') return Buffer.from(val, 'base64')
  if (typeof val === 'object') {
    const keys = Object.keys(val)
    if (keys.length && keys.every((k) => /^\d+$/.test(k))) {
      return Buffer.from(keys.sort((a, b) => Number(a) - Number(b)).map((k) => val[k]))
    }
  }
  return val
}

function normalizeMediaObject(media) {
  if (!media || typeof media !== 'object') return media
  const cloned = { ...media }
  if (cloned.mediaKey) cloned.mediaKey = toBufferSafe(cloned.mediaKey)
  if (cloned.fileSha256) cloned.fileSha256 = toBufferSafe(cloned.fileSha256)
  if (cloned.fileEncSha256) cloned.fileEncSha256 = toBufferSafe(cloned.fileEncSha256)
  return cloned
}

// ---------- DOWNLOAD STREAM HELPER WITH RETRY, STALL TIMEOUT & FALLBACK ----------
async function downloadMediaToFile(media, kind, destPath, maxBytes = VV_MEDIA_MAX_FILE, retries = 3, isPtv = false) {
  const lib = await ensureBaileys()
  const dlFn = lib.downloadContentFromMessage
  if (typeof dlFn !== 'function') throw new Error('downloadContentFromMessage unavailable')

  const safeMedia = normalizeMediaObject(media)
  let lastErr = null

  for (let attempt = 0; attempt < retries; attempt++) {
    if (attempt > 0) await sleep(attempt === 1 ? 600 : 1500)
    const dlKind = isPtv && attempt === retries - 1 ? 'ptv' : kind
    try {
      ensureDir(path.dirname(destPath))
      const stream = await dlFn(safeMedia, dlKind)
      const ws = fs.createWriteStream(destPath)
      let total = 0
      let tooBig = false
      await new Promise((resolve, reject) => {
        let timer = null
        const resetTimer = () => {
          if (timer) clearTimeout(timer)
          timer = setTimeout(() => {
            try { stream.destroy() } catch (_) {}
            try { ws.destroy() } catch (_) {}
            reject(new Error('STREAM_TIMEOUT'))
          }, STREAM_TIMEOUT_MS)
        }
        resetTimer()
        stream.on('data', (chunk) => {
          resetTimer()
          total += chunk.length
          if (total > maxBytes) {
            tooBig = true
            clearTimeout(timer)
            try { stream.destroy() } catch (_) {}
            reject(new Error('TOO_BIG'))
          }
        })
        stream.on('error', (e) => { clearTimeout(timer); reject(e) })
        ws.on('error', (e) => { clearTimeout(timer); reject(e) })
        ws.on('finish', () => { clearTimeout(timer); resolve() })
        stream.pipe(ws)
      })
      if (tooBig) {
        rmTmp(destPath)
        throw new Error('Media 16MB limit se bara hai')
      }
      if (total > 0) return total
      rmTmp(destPath)
      lastErr = new Error('Empty media stream')
    } catch (err) {
      rmTmp(destPath)
      lastErr = err
      if (err?.message === 'Media 16MB limit se bara hai') throw err
    }
  }
  throw lastErr || new Error('Download failed')
}

// ---------- ASYNC QUEUE FOR ARRIVAL-TIME CACHING (NO DROPS) ----------
const vvQueue = []
let vvDlActive = 0

function pumpVvQueue() {
  while (vvDlActive < VV_DL_MAX_CONCURRENT && vvQueue.length > 0) {
    const job = vvQueue.shift()
    vvDlActive += 1
    job
      .run()
      .then(job.resolve)
      .catch(job.reject)
      .finally(() => {
        vvDlActive = Math.max(0, vvDlActive - 1)
        pumpVvQueue()
      })
  }
}

function enqueueVvJob(run) {
  return new Promise((resolve, reject) => {
    vvQueue.push({ run, resolve, reject })
    pumpVvQueue()
  })
}

async function cacheVvMedia(chat, id, content, mtype, extraMeta = {}) {
  try {
    const kind = vvMediaKind(mtype)
    if (!kind || !content) return null
    const media = content[mtype] || content
    if (!media || !(media.url || media.mediaKey || media.directPath)) {
      console.warn(`[VV-CACHE] ⚠️ Skipped (${id}): missing url/mediaKey/directPath`)
      return null
    }

    const hinted = Number(media.fileLength || 0)
    if (hinted > VV_MEDIA_MAX_FILE) {
      console.warn(`[VV-CACHE] ⚠️ Skipped (${id}): exceeds 16MB (${hinted} bytes)`)
      return null
    }

    const ext = vvMediaExt(kind, media)
    const filePath = vvMediaPath(chat, id, ext)
    if (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) {
      return filePath
    }

    ensureDir(VV_MEDIA_DIR)
    const tmpSave = `${filePath}.part-${crypto.randomBytes(3).toString('hex')}`
    const isPtv = mtype === 'ptvMessage'
    const bytes = await downloadMediaToFile(media, kind, tmpSave, VV_MEDIA_MAX_FILE, 3, isPtv)
    fs.renameSync(tmpSave, filePath)

    saveMetaSidecar(filePath, {
      id,
      chat: normalizeJid(chat),
      sender: extraMeta.sender || normalizeJid(chat),
      pushName: extraMeta.pushName || '',
      fromMe: Boolean(extraMeta.fromMe),
      direction: extraMeta.fromMe ? 'outgoing' : 'incoming',
      kind,
      caption: media.caption || '',
      fileName: media.fileName || '',
      mimetype: media.mimetype || '',
      ptt: Boolean(media.ptt),
      isPtv,
      time: extraMeta.time || Date.now()
    })

    global.vvRuntimeStats.saved += 1
    pruneVvMedia()
    console.log(`[VV-CACHE] ✅ Auto-saved ${kind.toUpperCase()} to disk: ${path.basename(filePath)} (${(bytes / 1024).toFixed(1)} KB)`)
    return filePath
  } catch (err) {
    global.vvRuntimeStats.failed += 1
    console.error(`[VV-CACHE] ❌ Failed saving (${id}):`, err?.message || err)
    return null
  }
}

// ---------- CACHE LOOKUP: memory + in-flight promise + disk + msgId fallback ----------
function readCachedEntryFromFile(filePath, fallbackKind = 'document') {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null
    const buf = fs.readFileSync(filePath)
    if (!buf || !buf.length) return null
    const meta = readMetaSidecar(filePath) || {}
    const ext = path.extname(filePath).toLowerCase()
    return {
      buf,
      kind: meta.kind || EXT_TO_KIND[ext] || fallbackKind,
      caption: meta.caption || '',
      fileName: meta.fileName || '',
      mimetype: meta.mimetype || '',
      ptt: Boolean(meta.ptt),
      isPtv: Boolean(meta.isPtv)
    }
  } catch (_) {
    return null
  }
}

async function findCachedMedia(chat, id, waitInFlight = true) {
  try {
    if (!id) return null
    const normChat = normalizeJid(chat)
    const cacheKey = normChat ? `${normChat}_${id}` : null
    const entry = (cacheKey && global.vvCache?.get(cacheKey)) || global.vvIdIndex?.get(id) || null

    if (entry) {
      if (waitInFlight && entry.promise && !entry.mediaFile) {
        try {
          await entry.promise
        } catch (_) {}
      }
      if (entry.mediaFile) {
        const res = readCachedEntryFromFile(entry.mediaFile, entry.mediaKind)
        if (res) {
          global.vvRuntimeStats.cacheHits += 1
          return res
        }
      }
    }

    // Check deterministic paths (both normalized and legacy)
    for (const [ext, kind] of Object.entries(EXT_TO_KIND)) {
      if (chat) {
        const p1 = vvMediaPath(chat, id, ext)
        const r1 = readCachedEntryFromFile(p1, kind)
        if (r1) {
          global.vvRuntimeStats.cacheHits += 1
          return r1
        }
        const p2 = vvLegacyMediaPath(chat, id, ext)
        const r2 = readCachedEntryFromFile(p2, kind)
        if (r2) {
          global.vvRuntimeStats.cacheHits += 1
          return r2
        }
      }
    }

    // Fallback scan by msgId across VV_MEDIA_DIR (handles @lid vs @s.whatsapp.net mismatch)
    if (fs.existsSync(VV_MEDIA_DIR)) {
      const safeId = sanitizeIdPart(id)
      const files = fs.readdirSync(VV_MEDIA_DIR)
      const match = files.find(
        (f) => !f.endsWith('.meta.json') && (f.includes(`__${safeId}.`) || f.includes(`_${safeId}.`))
      )
      if (match) {
        const res = readCachedEntryFromFile(path.join(VV_MEDIA_DIR, match))
        if (res) {
          global.vvRuntimeStats.cacheHits += 1
          return res
        }
      }
    }
  } catch (_) {}
  return null
}

// ---------- DEEP SEARCH: quoted structure kuch bhi ho, poore tree mein media dhoondo ----------
function findMediaDeep(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 12) return null
  if (Array.isArray(node)) {
    for (const item of node) {
      const f = findMediaDeep(item, depth + 1)
      if (f) return f
    }
    return null
  }
  const mt = String(node.mimetype || '')
  const isMediaMime = /^(image|video|audio)\//.test(mt) || mt === 'application/pdf'
  const hasDl = Boolean(node.url || node.mediaKey || node.directPath)
  if (isMediaMime && hasDl) {
    const kind =
      node.mtype === 'stickerMessage'
        ? 'sticker'
        : mt.startsWith('image/')
          ? 'image'
          : mt.startsWith('video/')
            ? 'video'
            : mt.startsWith('audio/')
              ? 'audio'
              : 'document'
    return {
      media: node,
      kind,
      caption: node.caption || '',
      fileName: node.fileName || '',
      mimetype: mt,
      ptt: Boolean(node.ptt),
      isPtv: node.mtype === 'ptvMessage'
    }
  }
  for (const key of Object.keys(node)) {
    if (key === 'jpegThumbnail' || key === 'thumbnail' || key === 'thumbnailDirectPath') continue
    const f = findMediaDeep(node[key], depth + 1)
    if (f) return f
  }
  return null
}

// ---------- SEND: buffer/stream ko strictly paired account ke self-inbox me bhejo ----------
async function sendViewOnceMedia(ctx, buf, kind, caption, fileName, mimetype, ptt, isPtv = false) {
  const brandCaption = `👁️ View-once revealed — ${BRAND}`
  const selfJid = getSelfInboxJid(ctx?.sock)
  const sendFn = selfJid && typeof ctx?.sock?.sendMessage === 'function'
    ? (payload) => ctx.sock.sendMessage(selfJid, payload)
    : (typeof ctx?.send === 'function'
        ? (payload) => ctx.send(payload)
        : async (payload) => {
            const jid = ctx?.m?.chat || ctx?.m?.key?.remoteJid
            if (!ctx?.sock || !jid) throw new Error('No send method available')
            return ctx.sock.sendMessage(jid, payload, { quoted: ctx.m })
          })

  if (kind === 'image') {
    await sendFn({ image: buf, caption: caption || brandCaption })
  } else if (kind === 'video') {
    const payload = { video: buf, caption: caption || brandCaption }
    if (isPtv) payload.ptv = true
    await sendFn(payload)
  } else if (kind === 'audio') {
    await sendFn({ audio: buf, mimetype: mimetype || 'audio/ogg; codecs=opus', ptt: Boolean(ptt) })
  } else if (kind === 'sticker') {
    await sendFn({ sticker: buf })
  } else if (kind === 'document') {
    await sendFn({
      document: buf,
      fileName: fileName || 'viewonce',
      mimetype: mimetype || undefined,
      caption: caption || brandCaption
    })
  } else {
    await sendFn({
      document: buf,
      fileName: fileName || 'viewonce.bin',
      caption: caption || brandCaption
    })
  }
  return true
}

function enqueueViewOnceMessage(rawChat, msgId, messageObj, meta = {}) {
  if (!rawChat || !msgId || !messageObj) return
  if (rawChat === 'status@broadcast' || rawChat.endsWith('@newsletter')) return
  if (!isViewOnceMessage(messageObj)) return

  const normChat = normalizeJid(rawChat)
  const key = `${normChat}_${msgId}`
  if (global.vvCache.has(key)) return

  const { content, mtype } = unwrapMessage(messageObj)
  const kind = vvMediaKind(mtype)
  if (!kind || !content) {
    console.warn(`[VV-CACHE] ⚠️ Could not unwrap view-once (${msgId}), mtype=${mtype}`)
    return
  }

  if (global.vvCache.size > 600) {
    const first = global.vvCache.keys().next().value
    if (first) {
      const old = global.vvCache.get(first)
      if (old?.id) global.vvIdIndex.delete(old.id)
      global.vvCache.delete(first)
    }
  }

  const mediaNode = content[mtype] || content
  const direction = meta.fromMe ? '📤 OUTGOING' : '📥 INCOMING'
  const who = meta.pushName || meta.sender || normChat
  console.log(`[VV] ${direction} View-Once ${kind.toUpperCase()} | Who: ${who} | Chat: ${normChat} | ID: ${msgId}`)

  const now = Date.now()
  const entry = {
    id: msgId,
    chat: normChat,
    sender: meta.sender || normChat,
    pushName: meta.pushName || '',
    fromMe: Boolean(meta.fromMe),
    direction: meta.fromMe ? 'outgoing' : 'incoming',
    mediaFile: null,
    mediaKind: kind,
    caption: mediaNode?.caption || '',
    fileName: mediaNode?.fileName || '',
    mimetype: mediaNode?.mimetype || '',
    ptt: Boolean(mediaNode?.ptt),
    isPtv: mtype === 'ptvMessage',
    rawContent: content,
    rawMtype: mtype,
    time: now,
    promise: null
  }

  entry.promise = enqueueVvJob(() =>
    cacheVvMedia(normChat, msgId, content, mtype, {
      fromMe: entry.fromMe,
      pushName: entry.pushName,
      sender: entry.sender,
      time: now
    })
  )
    .then((filePath) => {
      if (filePath) entry.mediaFile = filePath
      return filePath
    })
    .catch(() => null)

  global.vvCache.set(key, entry)
  global.vvIdIndex.set(msgId, entry)
}

function captureViewOnceMessage(rawMsg) {
  try {
    enqueueViewOnceMessage(rawMsg?.key?.remoteJid, rawMsg?.key?.id, rawMsg?.message, {
      fromMe: Boolean(rawMsg?.key?.fromMe),
      pushName: rawMsg?.pushName || '',
      sender: rawMsg?.key?.participant || rawMsg?.key?.remoteJid || ''
    })
  } catch (_) {}
}

// =====================================================================
// PART A — STRONG ARRIVAL-TIME CACHE HOOK
// =====================================================================
function installViewOnceCache(sock, baileysLib = null) {
  if (baileysLib) {
    const resolved = resolveBaileysExport(baileysLib)
    if (resolved) _baileysMod = resolved
  }
  if (!sock?.ev || sock.__vvCacheInstalled) return
  sock.__vvCacheInstalled = true

  ensureDir(VV_MEDIA_DIR)
  ensureDir(DL_TMP_DIR)
  warmupDiskCacheIndex()

  sock.ev.on('messages.upsert', async ({ messages }) => {
    try {
      const list = Array.isArray(messages) ? messages : []
      for (const msg of list) {
        captureViewOnceMessage(msg)
      }
    } catch (_) {}
  })

  sock.ev.on('messages.update', async (updates) => {
    try {
      const list = Array.isArray(updates) ? updates : []
      for (const item of list) {
        const msgObj = item?.update?.message || item?.message
        if (msgObj) {
          enqueueViewOnceMessage(item?.key?.remoteJid, item?.key?.id, msgObj, {
            fromMe: Boolean(item?.key?.fromMe),
            sender: item?.key?.participant || item?.key?.remoteJid || ''
          })
        }
      }
    } catch (_) {}
  })
}

function getViewOnceStats() {
  let totalFiles = 0
  let totalBytes = 0
  try {
    if (fs.existsSync(VV_MEDIA_DIR)) {
      for (const f of fs.readdirSync(VV_MEDIA_DIR)) {
        if (f.endsWith('.meta.json')) continue
        try {
          const st = fs.statSync(path.join(VV_MEDIA_DIR, f))
          totalFiles += 1
          totalBytes += st.size
        } catch (_) {}
      }
    }
  } catch (_) {}
  return {
    cachedCount: global.vvCache?.size || 0,
    totalFiles,
    totalBytes,
    activeDownloads: vvDlActive,
    queuedDownloads: vvQueue.length,
    stats: { ...(global.vvRuntimeStats || {}) }
  }
}

// =====================================================================
// VAULT LISTING (MERGES RAM + DISK, DEDUPLICATED BY MESSAGE ID)
// =====================================================================
function listViewOnceVault() {
  const byId = new Map()

  const upsertItem = (item) => {
    if (!item?.id) return
    const existing = byId.get(item.id)
    if (!existing) {
      byId.set(item.id, item)
      return
    }
    if (!existing.diskFile && item.diskFile) {
      byId.set(item.id, { ...existing, ...item })
    } else if (!existing.pushName && item.pushName) {
      existing.pushName = item.pushName
    }
  }

  // 1) In-memory global.vvCache
  try {
    if (global.vvCache instanceof Map) {
      for (const entry of global.vvCache.values()) {
        if (!entry?.id) continue
        const hasDisk = Boolean(entry.mediaFile && fs.existsSync(entry.mediaFile))
        const diskFile = hasDisk ? path.basename(entry.mediaFile) : ''
        const chatStr = String(entry.chat || '')
        const senderNum = String(entry.sender || chatStr).split('@')[0].split(':')[0]
        upsertItem({
          id: entry.id,
          sender: entry.pushName || senderNum || 'Unknown',
          senderNumber: senderNum,
          chat: chatStr,
          chatType: chatStr.endsWith('@g.us') ? 'Group' : 'Private',
          direction: entry.direction || (entry.fromMe ? 'outgoing' : 'incoming'),
          mediaType: kindToDisplayType(entry.mediaKind),
          caption: entry.caption || '',
          fileName: entry.fileName || diskFile,
          mimetype: entry.mimetype || '',
          ptt: Boolean(entry.ptt),
          time: entry.time || Date.now(),
          diskFile,
          mediaUrl: diskFile ? `/api/media/vv/${encodeURIComponent(diskFile)}` : '',
          downloadUrl: diskFile ? `/api/media/vv/${encodeURIComponent(diskFile)}?download=1` : '',
          status: diskFile ? 'Saved' : 'Cached (RAM)'
        })
      }
    }
  } catch (_) {}

  // 2) Disk cache (database/vv-media) — avoids duplicates by message ID
  try {
    if (fs.existsSync(VV_MEDIA_DIR)) {
      for (const f of fs.readdirSync(VV_MEDIA_DIR)) {
        if (f.endsWith('.meta.json') || f.includes('.part-')) continue
        const full = path.join(VV_MEDIA_DIR, f)
        let st
        try { st = fs.statSync(full) } catch (_) { continue }
        if (!st.isFile() || st.size === 0) continue

        const meta = readMetaSidecar(full) || {}
        const base = f.replace(/\.[^.]+$/, '')
        const sepIdx = base.indexOf('__')
        const legacyIdx = sepIdx === -1 ? base.lastIndexOf('_') : -1
        const chatPart = meta.chat || (sepIdx !== -1 ? base.slice(0, sepIdx) : (legacyIdx !== -1 ? base.slice(0, legacyIdx) : ''))
        const idPart = meta.id || (sepIdx !== -1 ? base.slice(sepIdx + 2) : (legacyIdx !== -1 ? base.slice(legacyIdx + 1) : base))
        if (!idPart) continue

        const ext = path.extname(f).toLowerCase()
        const kind = meta.kind || EXT_TO_KIND[ext] || 'document'
        const senderNum = String(meta.sender || chatPart).split('@')[0].split(':')[0]

        upsertItem({
          id: idPart,
          sender: meta.pushName || senderNum || 'Unknown',
          senderNumber: senderNum,
          chat: chatPart,
          chatType: String(chatPart).endsWith('@g.us') ? 'Group' : 'Private',
          direction: meta.direction || (meta.fromMe ? 'outgoing' : 'incoming'),
          mediaType: kindToDisplayType(kind),
          caption: meta.caption || '',
          fileName: meta.fileName || f,
          mimetype: meta.mimetype || '',
          ptt: Boolean(meta.ptt),
          time: meta.time || st.mtimeMs,
          diskFile: f,
          mediaUrl: `/api/media/vv/${encodeURIComponent(f)}`,
          downloadUrl: `/api/media/vv/${encodeURIComponent(f)}?download=1`,
          status: 'Saved'
        })
      }
    }
  } catch (_) {}

  return Array.from(byId.values()).sort((a, b) => (b.time || 0) - (a.time || 0))
}

// =====================================================================
// FULL CLEAR CACHE (RAM + DISK)
// =====================================================================
function clearViewOnceCache() {
  try {
    if (global.vvCache instanceof Map) global.vvCache.clear()
    if (global.vvIdIndex instanceof Map) global.vvIdIndex.clear()
    vvQueue.length = 0
    global.vvRuntimeStats = { saved: 0, failed: 0, cacheHits: 0 }

    if (fs.existsSync(VV_MEDIA_DIR)) {
      for (const f of fs.readdirSync(VV_MEDIA_DIR)) {
        try { fs.unlinkSync(path.join(VV_MEDIA_DIR, f)) } catch (_) {}
      }
    }
    if (fs.existsSync(DL_TMP_DIR)) {
      for (const f of fs.readdirSync(DL_TMP_DIR)) {
        try { fs.unlinkSync(path.join(DL_TMP_DIR, f)) } catch (_) {}
      }
    }
    return true
  } catch (_) {
    return false
  }
}

// =====================================================================
// PART B — .vv COMMAND
// =====================================================================
async function vvCommand(ctx) {
  const q = ctx?.m?.quoted
  if (!q) {
    return ctx.reply(`Usage: view-once message pe reply kar ke ${ctx.prefix || '.'}vv likho.`)
  }

  const chatId = q?.chat || q?.key?.remoteJid || ctx?.m?.chat || ctx?.m?.key?.remoteJid
  const msgId = q?.id || q?.stanzaId || q?.key?.id

  const findMedia = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 10) return null
    if (
      node.mtype &&
      typeof node.mtype === 'string' &&
      node.mtype.endsWith('Message') &&
      !WRAPPER_KEYS.includes(node.mtype)
    ) {
      if (node.url || node.mediaKey || node.directPath || node.fileSha256) {
        const kind = node.mtype === 'ptvMessage' ? 'video' : node.mtype.replace('Message', '')
        return {
          media: node,
          kind,
          caption: node.caption || '',
          fileName: node.fileName || '',
          mimetype: node.mimetype || '',
          ptt: Boolean(node.ptt),
          isPtv: node.mtype === 'ptvMessage'
        }
      }
    }

    const t = safeGetContentType(node)
    if (t && t.endsWith('Message') && !WRAPPER_KEYS.includes(t)) {
      const media = node[t]
      if (media && typeof media === 'object' && (media.url || media.mediaKey || media.directPath)) {
        const kind = t === 'ptvMessage' ? 'video' : t.replace('Message', '')
        return {
          media,
          kind,
          caption: media.caption || '',
          fileName: media.fileName || '',
          mimetype: media.mimetype || '',
          ptt: Boolean(media.ptt),
          isPtv: t === 'ptvMessage'
        }
      }
    }

    const next = stepWrapper(node)
    if (next) {
      const found = findMedia(next, depth + 1)
      if (found) return found
    }

    for (const key of WRAPPER_KEYS) {
      if (node[key]?.message) {
        const found = findMedia(node[key].message, depth + 1)
        if (found) return found
      }
    }

    if (node.message && typeof node.message === 'object') {
      const found = findMedia(node.message, depth + 1)
      if (found) return found
    }
    return null
  }

  try {
    // 1. Check arrival-time disk/memory cache FIRST (works even after view-once is opened)
    const preCached = await findCachedMedia(chatId, msgId, true)
    if (preCached?.buf?.length) {
      await sendViewOnceMedia(
        ctx,
        preCached.buf,
        preCached.kind,
        preCached.caption,
        preCached.fileName,
        preCached.mimetype,
        preCached.ptt,
        preCached.isPtv
      )
      return
    }

    // 2. Check in-memory raw node from arrival cache (if disk download failed or hadn't finished)
    const normChat = normalizeJid(chatId)
    const memEntry =
      (normChat && msgId && global.vvCache?.get(`${normChat}_${msgId}`)) ||
      (msgId && global.vvIdIndex?.get(msgId)) ||
      null

    let found = null
    if (memEntry?.rawContent && memEntry?.rawMtype) {
      const media = memEntry.rawContent[memEntry.rawMtype] || memEntry.rawContent
      const kind = vvMediaKind(memEntry.rawMtype)
      if (kind && media && (media.url || media.mediaKey || media.directPath)) {
        found = {
          media,
          kind,
          caption: media.caption || '',
          fileName: media.fileName || '',
          mimetype: media.mimetype || '',
          ptt: Boolean(media.ptt),
          isPtv: memEntry.rawMtype === 'ptvMessage'
        }
      }
    }

    // 3. Check index.js global.rawMsgCache (in case commands.js overrode getQuotedObj)
    if (!found && msgId && global.rawMsgCache?.has(msgId)) {
      const cachedRaw = global.rawMsgCache.get(msgId)?.rawMessage
      if (cachedRaw) {
        found = findMedia(cachedRaw) || findMediaDeep(cachedRaw)
      }
    }

    // 4. Otherwise extract media node from quoted message, fakeObj, store, or getQuotedObj()
    if (!found) {
      found =
        findMedia(q) ||
        findMedia(q.msg) ||
        findMedia(q.fakeObj) ||
        findMediaDeep(q) ||
        findMediaDeep(q.msg) ||
        findMediaDeep(q.fakeObj)
    }

    if (!found && typeof q.getQuotedObj === 'function') {
      try {
        const fullQ = await q.getQuotedObj()
        if (fullQ) {
          found =
            findMedia(fullQ) ||
            findMedia(fullQ.msg) ||
            findMediaDeep(fullQ) ||
            findMediaDeep(fullQ.msg)
        }
      } catch (_) {}
    }

    if (!found && typeof ctx.m?.getQuotedObj === 'function') {
      try {
        const full = await ctx.m.getQuotedObj()
        if (full) {
          found =
            findMedia(full) ||
            findMedia(full.msg) ||
            findMediaDeep(full) ||
            findMediaDeep(full.msg)
        }
      } catch (_) {}
    }

    if (!found && typeof ctx?.sock?.loadMessage === 'function' && chatId && msgId) {
      try {
        const loaded = await ctx.sock.loadMessage(chatId, msgId)
        if (loaded) found = findMedia(loaded) || findMediaDeep(loaded)
      } catch (_) {}
    }

    if (!found) {
      try {
        const firstKey = q?.message ? Object.keys(q.message)[0] : null
        const innerKeys = firstKey && q.message[firstKey] ? Object.keys(q.message[firstKey]) : null
        console.log(
          '[vv] no media found. quoted mtype:',
          q?.mtype,
          'id:',
          msgId,
          'msg keys:',
          q?.message ? Object.keys(q.message) : null,
          'inner keys:',
          innerKeys,
          'inVvIndex:',
          Boolean(msgId && global.vvIdIndex?.has(msgId)),
          'inRawCache:',
          Boolean(msgId && global.rawMsgCache?.has(msgId))
        )
      } catch (_) {}
      return ctx.reply(
        '❌ Is message me koi view-once media nahi mila. View-once photo/video/voice pe reply kar ke dobara try karo.'
      )
    }

    const { media, kind, caption, fileName, mimetype, ptt, isPtv } = found
    let tmpFile = null
    try {
      const ext = kind === 'video' ? 'mp4' : kind === 'image' ? 'jpg' : kind === 'audio' ? 'ogg' : 'bin'
      tmpFile = dlTmpPath(ext)
      await downloadMediaToFile(media, kind, tmpFile, DL_MAX_BYTES, 2, isPtv)
      const buf = fs.readFileSync(tmpFile)
      if (buf && buf.length > 0) {
        // Also persist to VV cache so future .vv on same message works instantly
        if (chatId && msgId) {
          try {
            const saveExt = vvMediaExt(kind, media)
            const cachePath = vvMediaPath(normChat || chatId, msgId, saveExt)
            ensureDir(VV_MEDIA_DIR)
            if (!fs.existsSync(cachePath)) {
              fs.copyFileSync(tmpFile, cachePath)
              saveMetaSidecar(cachePath, {
                id: msgId,
                chat: normChat || chatId,
                sender: q?.sender || normChat || chatId,
                pushName: q?.pushName || '',
                fromMe: Boolean(q?.fromMe),
                direction: q?.fromMe ? 'outgoing' : 'incoming',
                kind,
                caption,
                fileName,
                mimetype,
                ptt,
                isPtv,
                time: Date.now()
              })
              if (memEntry) memEntry.mediaFile = cachePath
            }
          } catch (_) {}
        }
        await sendViewOnceMedia(ctx, buf, kind, caption, fileName, mimetype, ptt, isPtv)
        return
      }
    } catch (_) {
      // Live download failed (e.g. already opened); try cache fallback one more time
    } finally {
      if (tmpFile) rmTmp(tmpFile)
    }

    const fallback = await findCachedMedia(chatId, msgId, true)
    if (fallback?.buf?.length) {
      await sendViewOnceMedia(
        ctx,
        fallback.buf,
        fallback.kind,
        caption || fallback.caption,
        fileName || fallback.fileName,
        mimetype || fallback.mimetype,
        ptt || fallback.ptt,
        isPtv || fallback.isPtv
      )
      return
    }

    return ctx.reply(
      '❌ View-once media download nahi hua. Ho sakta hai ye pehle hi khul chuka ho aur cache me save hone se pehle expire ho gaya ho. Dobara try karein.'
    )
  } catch (e) {
    await ctx.reply(`❌ ${e.message}`)
  }
}

module.exports = {
  vvCommand,
  installViewOnceCache,
  captureViewOnceMessage,
  getViewOnceStats,
  listViewOnceVault,
  clearViewOnceCache
}