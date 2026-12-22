'use strict'

const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')
const { execFile } = require('child_process')
const axios = require('axios')

function safeReq(name, fallback = null) {
  try { return require(name) } catch (_) { return fallback }
}

const BAILEYS_CANDIDATES = [
  process.env.BAILEYS_PKG,
  'shadow-bailys',
  'shadow-bailiffs',
  'baileys',
  '@whiskeysockets/baileys'
].filter(Boolean)

function getBaileys() {
  if (global.__BAILEYS_MOD__) return global.__BAILEYS_MOD__
  for (const pkg of BAILEYS_CANDIDATES) {
    const mod = safeReq(pkg, null)
    if (mod) return mod.default && !mod.downloadContentFromMessage ? mod.default : mod
  }
  return {}
}

const DL_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36'
const BOT_START_TIME = Date.now()

// ==================== PERSISTENT SETTINGS ====================
const DATA_DIR = path.join(__dirname, '..', 'data')
const SETTINGS_FILE = path.join(DATA_DIR, 'bot_settings.json')
let settingsCache = {}

function loadSettings() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
    if (fs.existsSync(SETTINGS_FILE)) {
      const raw = fs.readFileSync(SETTINGS_FILE, 'utf8')
      settingsCache = JSON.parse(raw) || {}
    }
  } catch (_) {
    settingsCache = {}
  }
}
loadSettings()

function saveSettings() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settingsCache, null, 2))
  } catch (_) {}
}

function getSetting(scope, key, defVal = undefined) {
  const s = String(scope || 'global')
  if (settingsCache[s] && Object.prototype.hasOwnProperty.call(settingsCache[s], key)) {
    return settingsCache[s][key]
  }
  return defVal
}

function setSetting(scope, key, value) {
  const s = String(scope || 'global')
  if (!settingsCache[s] || typeof settingsCache[s] !== 'object') settingsCache[s] = {}
  settingsCache[s][key] = value
  saveSettings()
  return value
}

function deleteSetting(scope, key) {
  const s = String(scope || 'global')
  if (settingsCache[s]) {
    delete settingsCache[s][key]
    saveSettings()
  }
}

function sessionModeKey(botNumber) {
  const clean = norm(botNumber || '')
  return `session:${clean || 'default'}`
}

// ==================== JID, SESSION BRAND & PERMISSION HELPERS ====================
function norm(jid) {
  return String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '')
}

function toJid(num) {
  const clean = norm(num)
  return clean ? `${clean}@s.whatsapp.net` : ''
}

function isGroupJid(jid) {
  return String(jid || '').endsWith('@g.us')
}

function getBotNumber(sock) {
  return norm(sock?.user?.id || sock?.user?.jid || sock?.__aitmadSessionId || '')
}

function getSessionBrand(botNumber) {
  const key = norm(botNumber)
  if (global.sessionBrands && typeof global.sessionBrands === 'object') {
    const b = global.sessionBrands[key] || global.sessionBrands[botNumber]
    if (b && (b.name || b.ownerName)) return b
  }
  try {
    const sbFile = path.join(DATA_DIR, 'session_brands.json')
    if (fs.existsSync(sbFile)) {
      const sb = JSON.parse(fs.readFileSync(sbFile, 'utf8')) || {}
      const found = sb[key] || sb[botNumber]
      if (found && (found.name || found.ownerName)) return found
    }
  } catch (_) {}
  const saved = getSetting(sessionModeKey(key), 'brand', null)
  return saved || { name: 'AITMAD-MD BOT', ownerName: global.OWNER_NAME || 'Owner', owner: key }
}

function setSessionBrand(botNumber, patch = {}) {
  const key = norm(botNumber)
  const cur = getSessionBrand(key)
  const next = { ...cur, ...patch }
  setSetting(sessionModeKey(key), 'brand', next)
  if (global.sessionBrands && typeof global.sessionBrands === 'object') {
    global.sessionBrands[key] = next
  }
  return next
}

function getOwnerNumbers(botNumber) {
  const owners = new Set()
  if (botNumber) owners.add(norm(botNumber))
  const brand = getSessionBrand(botNumber)
  if (brand?.owner) {
    const bo = norm(brand.owner)
    if (bo) owners.add(bo)
  }
  if (global.owner) {
    const go = norm(global.owner)
    if (go) owners.add(go)
  }
  const envOwners = String(process.env.OWNER_NUMBER || process.env.OWNER || '').split(',')
  for (const o of envOwners) {
    const c = norm(o)
    if (c) owners.add(c)
  }
  const cfgOwners = getSetting('global', 'owners', [])
  if (Array.isArray(cfgOwners)) {
    for (const o of cfgOwners) {
      const c = norm(o)
      if (c) owners.add(c)
    }
  }
  const sudoList = getSetting('global', 'sudo', [])
  if (Array.isArray(sudoList)) {
    for (const s of sudoList) {
      const c = norm(s)
      if (c) owners.add(c)
    }
  }
  return owners
}

function getPersonalInboxTargets(sock, botNumber) {
  const targets = new Set()
  const paired = norm(botNumber || getBotNumber(sock))
  if (paired) targets.add(toJid(paired))
  const customOwner = norm(getSetting(sessionModeKey(paired), 'ownerJid', ''))
  if (customOwner) targets.add(toJid(customOwner))
  const brand = getSessionBrand(paired)
  if (brand?.owner) {
    const bo = norm(brand.owner)
    if (bo) targets.add(toJid(bo))
  }
  return [...targets].filter(Boolean)
}

function isOwnerUser(senderJid, botNumber) {
  const s = norm(senderJid)
  if (!s) return false
  return getOwnerNumbers(botNumber).has(s)
}

async function safeSend(sock, jid, payload, quotedMsg = null, opts = {}) {
  if (!sock || !jid) return null
  if (quotedMsg?.key && quotedMsg?.message) {
    try {
      return await sock.sendMessage(jid, payload, {
        quoted: { key: quotedMsg.key, message: quotedMsg.message },
        ...opts
      })
    } catch (_) {
      // Fallback without quoted if Baileys rejects quoted payload
    }
  }
  return await sock.sendMessage(jid, payload, opts)
}

const groupMetaCache = new Map()
async function getGroupMeta(sock, jid, force = false) {
  if (!isGroupJid(jid)) return null
  const cached = groupMetaCache.get(jid)
  if (!force && cached && Date.now() - cached.ts < 60000) return cached.data
  try {
    const meta = await sock.groupMetadata(jid)
    groupMetaCache.set(jid, { ts: Date.now(), data: meta })
    return meta
  } catch (_) {
    return cached?.data || null
  }
}

async function isGroupAdmin(sock, groupJid, userJid) {
  if (!isGroupJid(groupJid)) return false
  const meta = await getGroupMeta(sock, groupJid)
  if (!meta || !Array.isArray(meta.participants)) return false
  const targets = new Set()
  const addTarget = (val) => {
    const n = norm(val)
    if (n) targets.add(n)
  }
  addTarget(userJid)
  const botIdNorm = norm(sock?.user?.id || '')
  if (botIdNorm && targets.has(botIdNorm)) {
    addTarget(sock?.user?.lid)
  }
  return meta.participants.some((p) => {
    if (p.admin !== 'admin' && p.admin !== 'superadmin') return false
    const candidates = [p.id, p.jid, p.lid, p.phoneNumber].map(norm).filter(Boolean)
    return candidates.some((c) => targets.has(c))
  })
}

async function needOwner(ctx) {
  if (ctx.isBot || ctx.isOwner) return true
  await ctx.reply('🔒 Yeh command sirf *Bot Owner / Sudo* ke liye hai.')
  return false
}

async function needGroup(ctx) {
  if (ctx.isGroup) return true
  await ctx.reply('👥 Yeh command sirf *Groups* me kaam karti hai.')
  return false
}

async function needAdmin(ctx) {
  if (!ctx.isGroup) {
    await ctx.reply('👥 Yeh command sirf *Groups* me kaam karti hai.')
    return false
  }
  if (ctx.isBot || ctx.isOwner || ctx.isAdmin) return true
  await ctx.reply('🛡️ Is command ke liye *Group Admin* hona zaroori hai.')
  return false
}

async function needBotAdmin(ctx) {
  if (!ctx.isGroup) {
    await ctx.reply('👥 Yeh command sirf *Groups* me kaam karti hai.')
    return false
  }
  if (ctx.isBotAdmin) return true
  await ctx.reply('🤖 Mujhe is group me pehle *Admin* banao!')
  return false
}

function parseOnOff(text) {
  const t = String(text || '').trim().toLowerCase()
  if (['on', 'enable', 'true', '1', 'yes', 'start', 'active'].includes(t)) return true
  if (['off', 'disable', 'false', '0', 'no', 'stop', 'inactive'].includes(t)) return false
  return null
}

function pick(arr) {
  if (!Array.isArray(arr) || !arr.length) return null
  return arr[Math.floor(Math.random() * arr.length)]
}

// ==================== TEMP FILES & COMMAND EXECUTION ====================
function dlTmpPath(ext = 'bin') {
  const id = crypto.randomBytes(6).toString('hex')
  return path.join(os.tmpdir(), `aitmad_${Date.now()}_${id}.${ext}`)
}

function rmTmp(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) fs.rmSync(filePath, { recursive: true, force: true })
  } catch (_) {}
}

function runCmd(bin, args = [], timeout = 30000) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout, maxBuffer: 25 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message))
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') })
    })
  })
}

async function fetchJson(url, opts = {}) {
  const res = await axios.get(url, {
    timeout: opts.timeout || 15000,
    maxRedirects: 5,
    headers: {
      'User-Agent': DL_UA,
      Accept: 'application/json, text/plain, */*',
      ...(opts.headers || {})
    },
    params: opts.params
  })
  return res.data
}

async function fetchBuffer(url, opts = {}) {
  const res = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: opts.timeout || 30000,
    maxRedirects: 5,
    maxContentLength: 90 * 1024 * 1024,
    maxBodyLength: 90 * 1024 * 1024,
    headers: {
      'User-Agent': DL_UA,
      Accept: '*/*',
      ...(opts.headers || {})
    }
  })
  return Buffer.from(res.data)
}

// ==================== MEDIA DOWNLOAD & CONVERSION ====================
async function downloadMediaFromMessage(msgObj, mediaTypeHint = null) {
  const baileys = getBaileys()
  const dlFn = baileys.downloadContentFromMessage
  if (typeof dlFn !== 'function') {
    throw new Error('Baileys downloadContentFromMessage unavailable')
  }
  const rawInput = (msgObj && typeof msgObj === 'object')
    ? (msgObj.message || msgObj.msg || msgObj)
    : null
  const unwrapped = unwrapMessageLayers(rawInput)
  if (!unwrapped) throw new Error('Empty message')

  const candidates = [
    ['stickerMessage', 'sticker'],
    ['imageMessage', 'image'],
    ['videoMessage', 'video'],
    ['audioMessage', 'audio'],
    ['documentMessage', 'document'],
    ['ptvMessage', 'video']
  ]
  for (const [key, type] of candidates) {
    if (unwrapped[key]) {
      const media = unwrapped[key]
      const stream = await dlFn(media, mediaTypeHint || type)
      const chunks = []
      for await (const chunk of stream) chunks.push(chunk)
      return {
        buffer: Buffer.concat(chunks),
        mediaType: type,
        msgKey: key,
        mimetype: media.mimetype || '',
        caption: media.caption || '',
        fileName: media.fileName || '',
        ptt: Boolean(media.ptt),
        isPtv: key === 'ptvMessage'
      }
    }
  }
  throw new Error('Koi media nahi mili.')
}

function isValidOggOpus(buf) {
  return (
    Buffer.isBuffer(buf) &&
    buf.length > 100 &&
    buf.subarray(0, 4).toString('ascii') === 'OggS' &&
    buf.includes(Buffer.from('OpusHead'))
  )
}

function isValidAudioHeader(buf) {
  if (!Buffer.isBuffer(buf) || buf.length <= 100) return false
  if (isValidOggOpus(buf)) return true
  const head3 = buf.subarray(0, 3).toString('ascii')
  const head4 = buf.subarray(0, 4).toString('ascii')
  if (head3 === 'ID3' || head4 === 'RIFF' || head4 === 'fLaC' || head4 === 'OggS') return true
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return true // MP3 ADTS/MPEG frame sync
  return false
}

function getFfmpegBins() {
  const bins = []
  const staticBin = safeReq('ffmpeg-static', null)
  if (typeof staticBin === 'string' && staticBin && fs.existsSync(staticBin)) bins.push(staticBin)
  bins.push('ffmpeg')
  return [...new Set(bins)]
}

// Always output valid WhatsApp Voice Note (OGG Opus + ptt: true)
async function convertAudioToOpusPtt(inputBuf, inputExt = 'mp3', rateFactor = null) {
  if (!Buffer.isBuffer(inputBuf) || inputBuf.length <= 100) {
    throw new Error('Input audio buffer is empty or invalid.')
  }
  if (isValidOggOpus(inputBuf) && (!rateFactor || Number(rateFactor) === 1)) {
    return {
      buffer: inputBuf,
      mimetype: 'audio/ogg; codecs=opus',
      ptt: true
    }
  }
  const inPath = dlTmpPath(inputExt)
  const outPath = dlTmpPath('ogg')
  try {
    fs.writeFileSync(inPath, inputBuf)
    const argVariants = []
    if (rateFactor && Number(rateFactor) !== 1) {
      const factor = Math.max(0.5, Math.min(2.0, Number(rateFactor)))
      argVariants.push(['-y', '-i', inPath, '-filter:a', `atempo=${factor}`, '-vn', '-c:a', 'libopus', '-b:a', '32k', '-ac', '1', '-ar', '48000', '-application', 'voip', '-f', 'ogg', outPath])
    }
    argVariants.push(['-y', '-i', inPath, '-vn', '-c:a', 'libopus', '-b:a', '32k', '-ac', '1', '-ar', '48000', '-application', 'voip', '-f', 'ogg', outPath])
    argVariants.push(['-y', '-i', inPath, '-vn', '-c:a', 'libopus', '-b:a', '32k', '-ac', '1', '-f', 'ogg', outPath])

    for (const bin of getFfmpegBins()) {
      for (const args of argVariants) {
        try {
          rmTmp(outPath)
          await runCmd(bin, args, 30000)
          if (fs.existsSync(outPath) && fs.statSync(outPath).size > 100) {
            const outBuf = fs.readFileSync(outPath)
            if (isValidOggOpus(outBuf)) {
              return {
                buffer: outBuf,
                mimetype: 'audio/ogg; codecs=opus',
                ptt: true
              }
            }
          }
        } catch (_) {}
      }
    }
  } finally {
    rmTmp(inPath)
    rmTmp(outPath)
  }

  // Only return inputBuf as PTT if it is ALREADY a valid OGG/Opus stream
  if (isValidOggOpus(inputBuf)) {
    return {
      buffer: inputBuf,
      mimetype: 'audio/ogg; codecs=opus',
      ptt: true
    }
  }
  throw new Error('PTT OGG/Opus conversion failed (ffmpeg/libopus required to encode voice note).')
}

async function applyAudioFilter(inputBuf, filterExpr, inputExt = 'ogg') {
  const inPath = dlTmpPath(inputExt)
  const outPath = dlTmpPath('ogg')
  try {
    fs.writeFileSync(inPath, inputBuf)
    await runCmd(safeReq('ffmpeg-static', 'ffmpeg') || 'ffmpeg', ['-y', '-i', inPath, '-vn', '-af', filterExpr, '-c:a', 'libopus', '-b:a', '64k', outPath])
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 100) {
      return fs.readFileSync(outPath)
    }
    throw new Error('Audio filter output empty')
  } finally {
    rmTmp(inPath)
    rmTmp(outPath)
  }
}

async function convertToStickerBuffer(inputBuf, isVideo = false) {
  const vid = isVideo === true || isVideo === 'mp4' || isVideo === 'video'
  const ext = vid ? 'mp4' : 'png'
  const inPath = dlTmpPath(ext)
  const outPath = dlTmpPath('webp')
  try {
    fs.writeFileSync(inPath, inputBuf)
    const vf = vid
      ? 'scale=512:512:force_original_aspect_ratio=decrease,fps=15,pad=512:512:-1:-1:color=white@0.0'
      : 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:-1:-1:color=white@0.0'
    const args = vid
      ? ['-y', '-i', inPath, '-vcodec', 'libwebp', '-vf', vf, '-loop', '0', '-ss', '00:00:00', '-t', '00:00:06', '-preset', 'default', '-an', '-vsync', '0', outPath]
      : ['-y', '-i', inPath, '-vcodec', 'libwebp', '-vf', vf, '-preset', 'default', outPath]
    let lastErr = null
    for (const bin of getFfmpegBins()) {
      try {
        rmTmp(outPath)
        await runCmd(bin, args, 35000)
        if (fs.existsSync(outPath) && fs.statSync(outPath).size > 100) {
          return fs.readFileSync(outPath)
        }
      } catch (e) {
        lastErr = e
      }
    }
    throw lastErr || new Error('Sticker conversion failed')
  } finally {
    rmTmp(inPath)
    rmTmp(outPath)
  }
}

// ==================== VIEW-ONCE (TEXT + MEDIA) ENGINE ====================
function unwrapMessageLayers(message, maxDepth = 10) {
  let cur = message
  for (let i = 0; i < maxDepth && cur && typeof cur === 'object'; i++) {
    if (cur.ephemeralMessage?.message) { cur = cur.ephemeralMessage.message; continue }
    if (cur.viewOnceMessage?.message) { cur = cur.viewOnceMessage.message; continue }
    if (cur.viewOnceMessageV2?.message) { cur = cur.viewOnceMessageV2.message; continue }
    if (cur.viewOnceMessageV2Extension?.message) { cur = cur.viewOnceMessageV2Extension.message; continue }
    if (cur.deviceSentMessage?.message) { cur = cur.deviceSentMessage.message; continue }
    if (cur.editedMessage?.message?.protocolMessage?.editedMessage) { cur = cur.editedMessage.message.protocolMessage.editedMessage; continue }
    if (cur.editedMessage?.message) { cur = cur.editedMessage.message; continue }
    if (cur.documentWithCaptionMessage?.message) { cur = cur.documentWithCaptionMessage.message; continue }
    break
  }
  return cur
}

function isViewOnceMessage(message, depth = 0) {
  if (!message || typeof message !== 'object' || depth > 8) return false
  if (message.viewOnceMessage || message.viewOnceMessageV2 || message.viewOnceMessageV2Extension) return true
  if (message.viewOnce === true) return true

  const mediaKeys = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'ptvMessage', 'extendedTextMessage']
  for (const k of mediaKeys) {
    const sub = message[k]
    if (sub && typeof sub === 'object') {
      if (sub.viewOnce === true) return true
      if (sub.contextInfo?.isViewOnce === true) return true
    }
  }

  const wrappers = ['ephemeralMessage', 'deviceSentMessage', 'editedMessage', 'documentWithCaptionMessage']
  for (const w of wrappers) {
    if (message[w]?.message && isViewOnceMessage(message[w].message, depth + 1)) return true
  }
  return false
}

function extractViewOnceText(inner) {
  if (!inner || typeof inner !== 'object') return ''
  if (typeof inner.conversation === 'string' && inner.conversation.trim()) {
    return inner.conversation.trim()
  }
  if (inner.extendedTextMessage?.text) {
    return String(inner.extendedTextMessage.text).trim()
  }
  if (inner.imageMessage?.caption) return String(inner.imageMessage.caption).trim()
  if (inner.videoMessage?.caption) return String(inner.videoMessage.caption).trim()
  if (inner.documentMessage?.caption) return String(inner.documentMessage.caption).trim()
  return ''
}

async function extractViewOncePayload(rawMessage) {
  if (!isViewOnceMessage(rawMessage)) return null
  const inner = unwrapMessageLayers(rawMessage)
  if (!inner) return null

  const hasMedia = Boolean(
    inner.imageMessage ||
    inner.videoMessage ||
    inner.audioMessage ||
    inner.ptvMessage ||
    inner.documentMessage
  )

  if (hasMedia) {
    const dl = await downloadMediaFromMessage(inner)
    return {
      kind: dl.isPtv ? 'ptv' : dl.mediaType,
      isText: false,
      buffer: dl.buffer,
      mimetype: dl.mimetype,
      caption: dl.caption || '',
      fileName: dl.fileName || '',
      ptt: dl.ptt
    }
  }

  const textContent = extractViewOnceText(inner)
  if (textContent) {
    return {
      kind: 'text',
      isText: true,
      text: textContent
    }
  }

  return null
}

const processedAutoVvIds = new Set()

async function handleAutoViewOnce(sock, m, botNumber) {
  try {
    if (!m?.message || m.key?.fromMe) return
    if (!getSetting(sessionModeKey(botNumber), 'autovv', true)) return
    if (!isViewOnceMessage(m.message)) return

    const msgId = m.key?.id || ''
    if (msgId && processedAutoVvIds.has(msgId)) return
    if (msgId) {
      processedAutoVvIds.add(msgId)
      if (processedAutoVvIds.size > 200) {
        const first = processedAutoVvIds.values().next().value
        processedAutoVvIds.delete(first)
      }
    }

    const payload = await extractViewOncePayload(m.message)
    if (!payload) return

    const senderJid = m.sender || m.key?.participant || m.key?.remoteJid || ''
    const senderN
