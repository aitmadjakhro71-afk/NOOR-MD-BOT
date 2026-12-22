'use strict'

try { require('dotenv').config() } catch (_) {}

const {
  getSetting,
  setSetting,
  sessionModeKey,
  norm,
  toJid,
  isGroupJid,
  getBotNumber,
  getSessionBrand,
  setSessionBrand,
  getPersonalInboxTargets,
  isOwnerUser,
  safeSend,
  groupMetaCache,
  getGroupMeta,
  isGroupAdmin,
  downloadMediaFromMessage,
  handleAutoViewOnce,
  unwrapMessageLayers,
  antiDeleteVault
} = require('./lib/core')
const { matchCommand, cmd, COMMANDS, loadCustomCommands } = require('./lib/registry')
const { runMiscHandlers, setupEventListeners } = require('./handlers/misc')

// Load all modular command categories safely so one broken file never disables all WhatsApp commands
const __CMD_MODULES = [
  './commands/system',
  './commands/owner',
  './commands/ghost',
  './commands/admin',
  './commands/group',
  './commands/ai',
  './commands/tools',
  './commands/toolkits',
  './commands/hack',
  './commands/fonts',
  './commands/support',
  './commands/download',
  './commands/settings',
  './commands/fun',
  './commands/girls',
  './commands/boys',
  './commands/anime',
  './commands/islamic',
  './commands/channel_poll',
  './commands/legacy_core_owner',
  './commands/legacy_group',
  './commands/legacy_download',
  './commands/legacy_tools',
  './commands/legacy_fun_anime'
]
for (const __mod of __CMD_MODULES) {
  try {
    require(__mod)
  } catch (err) {
    console.error(`[COMMANDS] Failed to load ${__mod}:`, err?.message || err)
  }
}

// Load user-created custom commands saved from the Web Dashboard
loadCustomCommands()

function extractBodyText(m) {
  if (!m) return ''
  if (typeof m.text === 'string' && m.text.trim()) return m.text
  if (typeof m.body === 'string' && m.body.trim()) return m.body

  // Unwrap ephemeralMessage, deviceSentMessage, editedMessage, viewOnceMessage, etc.
  const msg = unwrapMessageLayers(m.message) || m.message || {}
  return (
    msg.conversation ||
    msg.extendedTextMessage?.text ||
    msg.imageMessage?.caption ||
    msg.videoMessage?.caption ||
    msg.ptvMessage?.caption ||
    msg.documentMessage?.caption ||
    msg.buttonsResponseMessage?.selectedButtonId ||
    msg.listResponseMessage?.singleSelectReply?.selectedRowId ||
    msg.templateButtonReplyMessage?.selectedId ||
    ''
  )
}

async function handleAntiDeleteRevoke(sock, m, botNumber) {
  try {
    const scope = sessionModeKey(botNumber)
    if (!getSetting(scope, 'antidelete', true)) return false

    const unwrapped = unwrapMessageLayers(m.message) || m.message || {}
    const protoMsg = unwrapped.protocolMessage
    if (!protoMsg || (protoMsg.type !== 0 && protoMsg.type !== 'REVOKE')) return false

    const targetId = protoMsg?.key?.id || ''
    if (!targetId) return false
    const adKey = botNumber ? `${botNumber}:${targetId}` : targetId
    const cached = antiDeleteVault.get(adKey) || (antiDeleteVault.get(targetId)?.sessionId === botNumber ? antiDeleteVault.get(targetId) : null)
    if (!cached) return false

    const targets = getPersonalInboxTargets(sock, botNumber)
    if (!targets.length) return false

    const chatJid = cached.chat || m.chat || m.key?.remoteJid || ''
    const senderNum = norm(cached.sender || m.sender || chatJid) || 'Unknown'
    let chatLabel = 'Private Chat'
    if (isGroupJid(chatJid)) {
      const meta = await getGroupMeta(sock, chatJid)
      chatLabel = meta?.subject ? `${meta.subject} (Group)` : `Group (${norm(chatJid)})`
    }

    const inner = unwrapMessageLayers(cached.message) || cached.message || {}
    const textBody =
      inner.conversation ||
      inner.extendedTextMessage?.text ||
      inner.imageMessage?.caption ||
      inner.videoMessage?.caption ||
      inner.documentMessage?.caption ||
      ''

    const header =
      `🗑️ *ANTI-DELETE RECOVERED*\n` +
      `• *Sender:* +${senderNum}\n` +
      `• *Chat:* ${chatLabel}\n` +
      `• *Time:* ${new Date().toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}`

    const hasMedia = Boolean(
      inner.imageMessage ||
      inner.videoMessage ||
      inner.audioMessage ||
      inner.stickerMessage ||
      inner.documentMessage ||
      inner.ptvMessage
    )

    let media = cached.media || null
    if (hasMedia && !media) {
      try { media = await downloadMediaFromMessage(inner) } catch (_) {}
    }

    for (const targetJid of targets) {
      try {
        if (media && media.buffer) {
          const cap = textBody ? `${header}\n\n📝 *Caption:* ${textBody}` : header
          if (media.mediaType === 'image') {
            await sock.sendMessage(targetJid, { image: media.buffer, caption: cap })
          } else if (media.mediaType === 'video') {
            await sock.sendMessage(targetJid, { video: media.buffer, caption: cap, ptv: media.isPtv })
          } else if (media.mediaType === 'audio') {
            await sock.sendMessage(targetJid, { text: header })
            await sock.sendMessage(targetJid, { audio: media.buffer, mimetype: media.mimetype || 'audio/ogg; codecs=opus', ptt: media.ptt })
          } else if (media.mediaType === 'sticker') {
            await sock.sendMessage(targetJid, { text: header })
            await sock.sendMessage(targetJid, { sticker: media.buffer })
          } else {
            await sock.sendMessage(targetJid, { document: media.buffer, mimetype: media.mimetype || 'application/octet-stream', fileName: media.fileName || 'deleted_file', caption: cap })
          }
        } else if (textBody) {
          await sock.sendMessage(targetJid, { text: `${header}\n\n💬 *Deleted Message:*\n${textBody}` })
        }
      } catch (_) {}
    }
    return true
  } catch (err) {
    console.error('[antidelete] error:', err?.message || err)
    return false
  }
}

async function handleMessage(sock, m, chatUpdate, store) {
  try {
    if (!m || !m.key) return
    const from = m.chat || m.key.remoteJid || ''
    if (!from || from === 'status@broadcast') return

    // Ensure background event listeners are attached to this socket
    setupEventListeners(sock)

    const botNumber = getBotNumber(sock) || norm(sock?.__aitmadSessionId || '')
    const scope = sessionModeKey(botNumber)
    const sender = m.sender || (m.key.fromMe ? toJid(botNumber) : (m.key.participant || from))
    const isGroup = isGroupJid(from)
    const isBot = Boolean(m.key.fromMe)
    const isOwner = isBot || isOwnerUser(sender, botNumber)

    // 1) Anti-Delete check (deleted messages/media -> paired number personal inbox)
    if (await handleAntiDeleteRevoke(sock, m, botNumber)) return

    // 2) Auto View-Once Interceptor (Text + Media -> paired number personal inbox)
    handleAutoViewOnce(sock, m, botNumber).catch(() => {})

    // 3) Cache private chat JIDs for bcprivate
    if (!isGroup && sender && !isBot) {
      const known = getSetting(scope, 'knownPrivateJids', [])
      if (!known.includes(from)) {
        known.push(from)
        if (known.length > 500) known.shift()
        setSetting(scope, 'knownPrivateJids', known)
      }
    }

    // 4) Anti-Delete vault caching (cache message + media buffer for reliable recovery)
    if (m.key.id && m.message && !m.message.protocolMessage && !m.key.fromMe) {
      const adKey = botNumber ? `${botNumber}:${m.key.id}` : m.key.id
      const entry = {
        id: m.key.id,
        cacheKey: adKey,
        sessionId: botNumber || '',
        key: m.key,
        message: m.message,
        sender,
        chat: from,
        pushName: m.pushName || '',
        ts: Date.now(),
        media: null
      }
      antiDeleteVault.set(adKey, entry)
      if (antiDeleteVault.size > 120) {
        const firstKey = antiDeleteVault.keys().next().value
        antiDeleteVault.delete(firstKey)
      }
      // Pre-cache small media asynchronously (<= 2.5 MB) to keep RAM usage low
      const inner = unwrapMessageLayers(m.message) || m.message
      const mNode = inner && (inner.imageMessage || inner.videoMessage || inner.audioMessage || inner.stickerMessage || inner.documentMessage || inner.ptvMessage)
      const fLen = Number(mNode?.fileLength?.low ?? mNode?.fileLength ?? 0)
      if (mNode && (!fLen || fLen <= 2.5 * 1024 * 1024)) {
        downloadMediaFromMessage(inner).then((dl) => { entry.media = dl }).catch(() => {})
      }
    }

    // 5) Presence & Read Receipts (respecting Ghost Mode)
    const ghostSilent = getSetting(scope, 'ghostsilent', false) || getSetting(scope, 'ghost', false)
    if (!ghostSilent && !isBot) {
      if (getSetting(scope, 'autoread', false) && !getSetting(scope, 'antiread', false)) {
        try { await sock.readMessages([m.key]) } catch (_) {}
      }
      if (getSetting(scope, 'autotyping', false) && !getSetting(scope, 'hidetyping', false)) {
        try { await sock.sendPresenceUpdate('composing', from) } catch (_) {}
      } else if (getSetting(scope, 'autorecording', false) && !getSetting(scope, 'hiderecording', false)) {
        try { await sock.sendPresenceUpdate('recording', from) } catch (_) {}
      }
    }

    const body = String(extractBodyText(m) || '').trim()
    const configuredPrefix = getSetting(scope, 'prefix', '.')
    const allowedPrefixes = [...new Set([configuredPrefix, '.', '!', '/'].filter(Boolean))]
    const matchedPrefix = allowedPrefixes.find((p) => body.startsWith(p)) || ''
    const isCommand = Boolean(matchedPrefix)

    const isAdmin = isGroup && !isOwner ? await isGroupAdmin(sock, from, sender) : (isGroup ? true : false)
    const isBotAdmin = isGroup ? await isGroupAdmin(sock, from, toJid(botNumber)) : false

    const baseCtx = {
      sock,
      m,
      chatUpdate,
      store,
      from,
      sender,
      botNumber,
      pushName: m.pushName || norm(sender),
      isGroup,
      isBot,
      isOwner,
      isAdmin,
      isBotAdmin,
      body,
      isCommand,
      prefix: matchedPrefix || configuredPrefix || '.',
      reply: (text) => safeSend(sock, from, { text: String(text) }, m),
      send: (payload, opts = {}) => safeSend(sock, from, payload, m, opts)
    }

    // 6) Run background misc handlers (skip blocking on owner/bot commands for instant .ping/.menu latency)
    const fastSkipMisc = isCommand && (isOwner || isBot)
    if (!fastSkipMisc) {
      const blockedByModeration = await runMiscHandlers(sock, m, baseCtx)
      if (blockedByModeration && !isOwner && !isAdmin) return
    }

    // 7) Command Matching & Dispatch
    if (!isCommand) return
    const afterPrefix = body.slice(matchedPrefix.length).trim()
    const matched = matchCommand(afterPrefix)
    if (!matched) return

    const { entry, cmdName, argsText } = matched

    // Blacklist check
    const blacklist = getSetting('global', 'blacklist', [])
    if (!isOwner && blacklist.includes(norm(sender))) return

    // Bot mode check (self vs public)
    const botMode = getSetting(scope, 'mode', 'public')
    if (botMode === 'self' && !isOwner) return

    // Group Admin-Lock check
    if (isGroup && getSetting(from, 'adminlock', false) && !isAdmin && !isOwner) return

    // Disabled command check
    const disabled = getSetting('global', 'disabledCommands', [])
    if (disabled.includes(entry.name) || disabled.includes(cmdName)) {
      return baseCtx.reply(`⛔ Command *${cmdName}* is currently disabled by the owner.`)
    }

    const ctx = {
      ...baseCtx,
      cmdName,
      text: argsText,
      args: argsText ? argsText.split(/\s+/) : []
    }

    await entry.handler(ctx)
  } catch (err) {
    console.error('[HANDLE_MESSAGE_ERR]', err?.stack || err?.message || err)
    try {
      const jid = m?.chat || m?.key?.remoteJid
      if (jid) {
        await safeSend(sock, jid, { text: `❌ Command error: ${err?.message || 'Unexpected failure'}` }, m)
      }
    } catch (_) {}
  }
}

function listAntiDeleteVault(sessionId = '') {
  const all = Array.from(antiDeleteVault.values())
  const clean = norm(sessionId || '')
  if (!clean) return all
  return all.filter((item) => norm(item?.sessionId || '') === clean)
}

function clearAntiDeleteCache(sessionId = '') {
  const clean = norm(sessionId || '')
  if (!clean) {
    antiDeleteVault.clear()
    return true
  }
  for (const [k, v] of antiDeleteVault.entries()) {
    if (norm(v?.sessionId || '') === clean) antiDeleteVault.delete(k)
  }
  return true
}

module.exports = handleMessage
module.exports.setupEventListeners = setupEventListeners
module.exports.groupMetadataCache = groupMetaCache
module.exports.listAntiDeleteVault = listAntiDeleteVault
module.exports.clearAntiDeleteCache = clearAntiDeleteCache
module.exports.getSetting = getSetting
module.exports.setSetting = setSetting
module.exports.sessionModeKey = sessionModeKey
module.exports.getSessionBrand = getSessionBrand
module.exports.setSessionBrand = setSessionBrand
module.exports.cmd = cmd
module.exports.COMMANDS = COMMANDS