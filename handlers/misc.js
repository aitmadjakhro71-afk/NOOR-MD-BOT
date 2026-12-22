const fs = require('fs')
const path = require('path')
'use strict'

const {
  getSetting,
  setSetting,
  sessionModeKey,
  norm,
  toJid,
  isGroupJid,
  isGroupAdmin,
  getGroupMeta,
  getSessionBrand,
  unwrapMessageLayers,
  fetchJson,
  pick,
  parseOnOff,
  needAdmin,
  needOwner,
  isMetaAiJid,
  setupMetaAiBridge,
  askMetaAiBridge
} = require('../lib/core')
const { registerCommand } = require('../lib/registry')

const BAD_WORDS = [
  'fuck', 'bitch', 'asshole', 'bastard', 'slut', 'whore', 'dick', 'pussy',
  'madarchod', 'bhenchod', 'chutiya', 'harami', 'kamina', 'randi', 'gandu', 'lund', 'bhosdike'
]

const REACT_EMOJIS = ['❤️', '🔥', '✨', '👍', '⚡', '💯', '😎', '🌟']

// 1. antibad_handler
async function antibad_handler(sock, m, ctx) {
  if (!ctx.isGroup || ctx.isBot || ctx.isOwner || ctx.isAdmin) return false
  if (!getSetting(ctx.from, 'antibad', false)) return false
  const text = String(ctx.body || '').toLowerCase()
  if (!text) return false
  const hit = BAD_WORDS.find((w) => new RegExp(`\\b${w}\\b`, 'i').test(text))
  if (!hit) return false
  if (ctx.isBotAdmin) {
    try { await sock.sendMessage(ctx.from, { delete: m.key }) } catch (_) {}
  }
  await sock.sendMessage(ctx.from, {
    text: `⚠️ @${norm(ctx.sender)}, *Anti-Badword* active hai. Is group me abusive language allowed nahi hai.`,
    mentions: [ctx.sender]
  })
  return true
}

// 2. antibot_detector
async function antibot_detector(sock, m, ctx) {
  if (!ctx.isGroup || ctx.isBot || ctx.isOwner || ctx.isAdmin) return false
  if (!getSetting(ctx.from, 'antibot', false)) return false
  const msgId = String(m.key?.id || '')
  const looksLikeBot = (msgId.startsWith('BAE5') && msgId.length === 16) ||
    (msgId.startsWith('3EB0') && msgId.length >= 20 && !m.pushName)
  if (!looksLikeBot) return false
  if (ctx.isBotAdmin) {
    try { await sock.sendMessage(ctx.from, { delete: m.key }) } catch (_) {}
    try { await sock.groupParticipantsUpdate(ctx.from, [ctx.sender], 'remove') } catch (_) {}
  }
  await sock.sendMessage(ctx.from, {
    text: `🤖 *Anti-Bot:* Automated bot detected (@${norm(ctx.sender)}).`,
    mentions: [ctx.sender]
  })
  return true
}

// 3. antigm_detector (Anti Group Mention / Group Status Mention)
async function antigm_detector(sock, m, ctx) {
  if (!ctx.isGroup || ctx.isBot || ctx.isOwner || ctx.isAdmin) return false
  const antigm = getSetting(ctx.from, 'antigm', false)
  const antigcstatus = getSetting(ctx.from, 'antigcstatus', false)
  if (!antigm && !antigcstatus) return false

  const rawMsg = m.message || {}
  const isGcStatusMention = Boolean(
    rawMsg.groupStatusMentionMessage ||
    rawMsg.messageContextInfo?.groupStatusMention ||
    /status@broadcast/i.test(JSON.stringify(rawMsg.extendedTextMessage?.contextInfo || {}))
  )
  const mentionCount = Array.isArray(m.mentionedJid) ? m.mentionedJid.length : 0
  const isMassMention = antigm && mentionCount >= 10

  if (!isGcStatusMention && !isMassMention) return false
  if (ctx.isBotAdmin) {
    try { await sock.sendMessage(ctx.from, { delete: m.key }) } catch (_) {}
  }
  await sock.sendMessage(ctx.from, {
    text: `🚫 @${norm(ctx.sender)}, ${isGcStatusMention ? 'Group Status Mention' : 'Mass Mention'} is group me allowed nahi hai.`,
    mentions: [ctx.sender]
  })
  return true
}

// 4. antilink_handler (DEFAULT ALWAYS ON | STRICT: Zero Warnings — Immediate Delete + Instant Kick)
async function antilink_handler(sock, m, ctx) {
  if (!ctx.isGroup || ctx.isBot || m.key?.fromMe || ctx.isOwner || ctx.isAdmin) return false
  if (getSetting(ctx.from, 'antilink', true) === false) return false

  const unwrapped = unwrapMessageLayers(m.message || {}) || m.message || {}
  const text = [
    ctx.body,
    unwrapped.conversation,
    unwrapped.extendedTextMessage?.text,
    unwrapped.extendedTextMessage?.matchedText,
    unwrapped.extendedTextMessage?.canonicalUrl,
    unwrapped.imageMessage?.caption,
    unwrapped.videoMessage?.caption,
    unwrapped.ptvMessage?.caption,
    unwrapped.documentMessage?.caption
  ].filter(Boolean).join(' ')

  const hasLink = /(https?:\/\/[^\s]+|www\.[^\s]+|chat\.whatsapp\.com\/[A-Za-z0-9_-]+|wa\.me\/[0-9]+|t\.me\/[^\s]+|bit\.ly\/[^\s]+|tinyurl\.com\/[^\s]+|\b[a-z0-9-]+\.(com|net|org|pk|in|io|me|xyz|co|info|ly|gg|app|site|shop|link)(\/[^\s]*)?)/i.test(text)
  if (!hasLink) return false

  let botIsAdmin = Boolean(ctx.isBotAdmin)
  if (!botIsAdmin) {
    try {
      await getGroupMeta(sock, ctx.from, true)
      botIsAdmin = await isGroupAdmin(sock, ctx.from, sock?.user?.id || ctx.botNumber)
    } catch (_) {}
  }

  const targetParticipant = m.key?.participant || ctx.sender

  if (!botIsAdmin) {
    // Bot cannot delete or kick without admin rights
    return true
  }

  // (a) Delete the offending link message for everyone immediately
  try {
    await sock.sendMessage(ctx.from, {
      delete: {
        remoteJid: ctx.from,
        fromMe: false,
        id: m.key.id,
        participant: targetParticipant
      }
    })
  } catch (_) {
    try { await sock.sendMessage(ctx.from, { delete: m.key }) } catch (_) {}
  }

  // (b) Immediately kick/remove the user (no warnings, no strike counter)
  try {
    await sock.groupParticipantsUpdate(ctx.from, [targetParticipant], 'remove')
  } catch (_) {
    if (ctx.sender && ctx.sender !== targetParticipant) {
      try { await sock.groupParticipantsUpdate(ctx.from, [ctx.sender], 'remove') } catch (_) {}
    }
  }
  return true
}

// 5. antisticker_detector
async function antisticker_detector(sock, m, ctx) {
  if (!ctx.isGroup || ctx.isBot || ctx.isOwner || ctx.isAdmin) return false
  if (!getSetting(ctx.from, 'antisticker', false)) return false
  if (!m.message?.stickerMessage) return false
  if (ctx.isBotAdmin) {
    try { await sock.sendMessage(ctx.from, { delete: m.key }) } catch (_) {}
  }
  return true
}

// 6. antivideo_detector
async function antivideo_detector(sock, m, ctx) {
  if (!ctx.isGroup || ctx.isBot || ctx.isOwner || ctx.isAdmin) return false
  if (!getSetting(ctx.from, 'antivideo', false)) return false
  if (!m.message?.videoMessage && !m.message?.ptvMessage) return false
  if (ctx.isBotAdmin) {
    try { await sock.sendMessage(ctx.from, { delete: m.key }) } catch (_) {}
  }
  return true
}

// 7. autojoingroups_handler
async function autojoingroups_handler(sock, m, ctx) {
  const scope = sessionModeKey(ctx.botNumber)
  if (!getSetting(scope, 'autojoingroups', false)) return false
  const text = String(ctx.body || '')
  const match = text.match(/chat\.whatsapp\.com\/([A-Za-z0-9]{15,30})/i)
  if (!match) return false
  try {
    await sock.groupAcceptInvite(match[1])
    return true
  } catch (_) {
    return false
  }
}

// 8. autoreact_event
async function autoreact_event(sock, m, ctx) {
  if (ctx.isBot || m.key?.fromMe || isMetaAiJid(ctx.from)) return false
  const botNum = norm(ctx.botNumber || sock?.__aitmadSessionId || '')
  if (!botNum) return false
  const scope = sessionModeKey(botNum)
  const enabled = Boolean(getSetting(scope, 'autoreact', false))
  if (!enabled) return false
  try {
    await sock.sendMessage(ctx.from, {
      react: { text: pick(REACT_EMOJIS), key: m.key }
    })
    return true
  } catch (_) {
    return false
  }
}

// Single source-of-truth check for ALL auto-reply / AI-chat / mention-reply / status-reply handlers
function isAutoReplyEnabled(scope, chatJid = '') {
  const globalFlag = getSetting('global', 'autoReplyEnabled', undefined)
  if (globalFlag === false) return false

  const sessionFlag = getSetting(scope, 'autoReplyEnabled', undefined)
  if (sessionFlag === false) return false

  const legacySessionFlag = getSetting(scope, 'autoreply', undefined)
  if (legacySessionFlag === false) return false

  if (sessionFlag === true || legacySessionFlag === true) return true
  if (getSetting(scope, 'chatbot', false) === true) return true
  if (chatJid && getSetting(chatJid, 'chatbot', false) === true) return true
  return false
}

// 9. chatbot_handler
async function chatbot_handler(sock, m, ctx) {
  const botNum = norm(ctx.botNumber || sock?.__aitmadSessionId || '')
  if (!botNum) return false
  const scope = sessionModeKey(botNum)
  if (!isAutoReplyEnabled(scope, ctx.from)) return false
  if (ctx.isBot || m.key?.fromMe || ctx.isCommand || isMetaAiJid(ctx.from)) return false
  const text = String(ctx.body || '').trim()
  if (!text || text.length < 2) return false

  // In groups, only reply when bot is mentioned or replied to
  if (ctx.isGroup) {
    const mentioned = Array.isArray(m.mentionedJid) && m.mentionedJid.some((j) => norm(j) === botNum)
    const repliedToBot = m.quoted && norm(m.quoted.sender) === botNum
    if (!mentioned && !repliedToBot) return false
  }

  const ownerDetails = String(
    getSetting(scope, `details:${toJid(botNum)}`, '') ||
    getSetting(scope, 'ownerDetails', '') ||
    ''
  ).trim()
  const backIn = String(getSetting(scope, 'ownerBackIn', '30 minutes')).trim()

  const bridgePrompt = [
    'Tum is WhatsApp account ke smart AI assistant ho (Meta AI).',
    'Owner abhi busy hain aur taqreeban ' + backIn + ' (20 min / 30 min / 1 ghante) mein online honge.',
    'Pehle pyar aur polite tareeqe se batao ke "Abhi busy hain, batao main aapki kya madad kar sakta hoon?"',
    ownerDetails ? ('Owner ki details (zaroorat par share karo): ' + ownerDetails) : '',
    'Phir user ke sawal ka seedha, mukhtasar aur helpful jawab do (user ki zubaan mein — Roman Urdu/Urdu/English).',
    'User message: ' + text
  ].filter(Boolean).join('\n')

  try {
    const replyText = await askMetaAiBridge(sock, bridgePrompt, { persona: 'Meta AI', timeoutMs: 20000 })
    if (replyText) {
      await sock.sendMessage(ctx.from, { text: replyText.slice(0, 1800) }, { quoted: m })
      return true
    }
  } catch (_) {
    const fallbackMsg = `🤖 Abhi busy hain — batao main aapki kya madad kar sakta hoon?\n${ownerDetails ? `📋 *Details:* ${ownerDetails}\n` : ''}⏳ Taqreeban *${backIn}* mein online aa jayein ge.`
    await sock.sendMessage(ctx.from, { text: fallbackMsg }, { quoted: m }).catch(() => {})
    return true
  }
  return false
}

// 10. mention_handler
async function mention_handler(sock, m, ctx) {
  const scope = sessionModeKey(ctx.botNumber)
  if (!isAutoReplyEnabled(scope, ctx.from)) return false
  if (ctx.isBot || m.key?.fromMe || !ctx.isGroup) return false
  if (!getSetting(scope, 'mention', false)) return false
  const botNum = norm(ctx.botNumber)
  const ownerNum = norm(getSetting(scope, 'ownerJid', '') || botNum)
  const mentioned = Array.isArray(m.mentionedJid) ? m.mentionedJid.map(norm) : []
  if (!mentioned.includes(botNum) && !mentioned.includes(ownerNum)) return false

  const customMsg = getSetting(scope, 'mentionText', '👋 Ji! Owner/Bot ko tag kiya gaya hai — command ke liye `.menu` likhein.')
  await sock.sendMessage(ctx.from, { text: customMsg }, { quoted: m })
  return true
}

// 11. statussaver_event
async function statussaver_event(sock, rawMsg, botNumber) {
  try {
    if (!rawMsg?.key || rawMsg.key.remoteJid !== 'status@broadcast') return false
    const scope = sessionModeKey(botNumber)
    const autoSeen = getSetting(scope, 'autostatusseen', true)
    const autoReact = getSetting(scope, 'autostsreact', false)
    const autoReply = isAutoReplyEnabled(scope) && getSetting(scope, 'autostsreply', false)

    if (autoSeen) {
      try { await sock.readMessages([rawMsg.key]) } catch (_) {}
    }
    if (autoReact && rawMsg.key.participant) {
      try {
        await sock.sendMessage('status@broadcast', {
          react: { text: pick(REACT_EMOJIS), key: rawMsg.key }
        }, { statusJidList: [rawMsg.key.participant] })
      } catch (_) {}
    }
    if (autoReply && rawMsg.key.participant) {
      const replyText = getSetting(scope, 'statusReplyText', '🔥 Nice status!')
      try {
        await sock.sendMessage(rawMsg.key.participant, { text: replyText }, { quoted: rawMsg })
      } catch (_) {}
    }
    return true
  } catch (_) {
    return false
  }
}

async function runMiscHandlers(sock, m, ctx) {
  await autojoingroups_handler(sock, m, ctx)
  if (await antibad_handler(sock, m, ctx)) return true
  if (await antibot_detector(sock, m, ctx)) return true
  if (await antigm_detector(sock, m, ctx)) return true
  if (await antilink_handler(sock, m, ctx)) return true
  if (await antisticker_detector(sock, m, ctx)) return true
  if (await antivideo_detector(sock, m, ctx)) return true
  autoreact_event(sock, m, ctx).catch(() => {})
  const _arScope = sessionModeKey(ctx.botNumber || sock?.__aitmadSessionId || '')
  if (isAutoReplyEnabled(_arScope, ctx.from)) {
    mention_handler(sock, m, ctx).catch(() => {})
    chatbot_handler(sock, m, ctx).catch(() => {})
  }
  return false
}

function setupEventListeners(sock) {
  if (!sock) return
  setupMetaAiBridge(sock)
  if (sock.__miscListenersInstalled) return
  sock.__miscListenersInstalled = true
  sock.ev.on('messages.upsert', async ({ messages }) => {
    const liveBotNumber = norm(sock?.user?.id || sock?.__aitmadSessionId || '')
    if (!liveBotNumber) return
    for (const rawMsg of messages || []) {
      if (rawMsg?.key?.remoteJid === 'status@broadcast') {
        statussaver_event(sock, rawMsg, liveBotNumber).catch(() => {})
      }
    }
  })

  sock.ev.on('group-participants.update', async (update) => {
    try {
      if (!update || !update.id) return
      const action = String(update.action || '').toLowerCase()
      if (action !== 'add' && action !== 'invite') return
      const groupJid = update.id
      // Enabled by default for new members; can still be turned OFF with .welcome off
      const welcomeSetting = getSetting(groupJid, 'welcome', true)
      if (welcomeSetting === false) return

      const rawParticipants = Array.isArray(update.participants) ? update.participants : []
      if (!rawParticipants.length) return

      let meta = null
      try { meta = await getGroupMeta(sock, groupJid, true) } catch (_) {}
      const groupName = meta?.subject || 'Group'
      const memberCount = Array.isArray(meta?.participants) ? meta.participants.length : rawParticipants.length
      const liveBotNumber = norm(sock?.user?.id || sock?.__aitmadSessionId || '')
      const brand = typeof getSessionBrand === 'function' ? getSessionBrand(liveBotNumber) : null
      const botName = (brand && brand.name) ? brand.name : 'AITMAD MD'

      const joinTime = new Date().toLocaleTimeString('en-US', {
        timeZone: 'Asia/Karachi',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
      })

      // Check multiple possible image locations inside the bot folder
      const imgCandidates = [
        path.join(__dirname, '..', 'assets', 'welcome.jpg'),
        path.join(__dirname, '..', 'assets', 'welcome.png'),
        path.join(__dirname, '..', 'assets', 'welcome.jpeg'),
        path.join(__dirname, '..', 'welcome.jpg'),
        path.join(__dirname, '..', 'welcome.png')
      ]
      let welcomeImgBuf = null
      for (const c of imgCandidates) {
        if (fs.existsSync(c)) {
          try { welcomeImgBuf = fs.readFileSync(c); break } catch (_) {}
        }
      }

      for (const pItem of rawParticipants) {
        const participantJid = typeof pItem === 'string'
          ? pItem
          : (pItem?.id || pItem?.jid || pItem?.phoneNumber || '')
        if (!participantJid) continue
        const mentionUser = norm(participantJid)
        const caption =
          `╭━〔 *WELCOME* 〕━⬣\n` +
          `┃\n` +
          `┃ 👋 *Hey @${mentionUser}!*\n` +
          `┃\n` +
          `┃ 🎉 Welcome to *${groupName}*\n` +
          `┃ 📊 You're member *#${memberCount}*\n` +
          `┃ 🕒 Joined: ${joinTime}\n` +
          `┃\n` +
          `╰━━〔 *${botName}* 〕━━⬣`

        try {
          if (welcomeImgBuf) {
            await sock.sendMessage(groupJid, {
              image: welcomeImgBuf,
              caption,
              mentions: [participantJid]
            })
          } else {
            await sock.sendMessage(groupJid, {
              text: caption,
              mentions: [participantJid]
            })
          }
          console.log('[WELCOME] Sent welcome to', mentionUser, 'in', groupJid)
        } catch (sendErr) {
          console.error('[WELCOME_SEND_ERR]', sendErr?.message || sendErr)
        }
      }
    } catch (err) {
      console.error('[WELCOME_HANDLER_ERR]', err?.message || err)
    }
  })
}

// Register all 11 misc handler entries so `menu` & `plugins` display and toggle them
const HANDLER_SPECS = [
  { name: 'antibad_handler', key: 'antibad', scope: 'group', desc: 'Auto-delete bad words in group' },
  { name: 'antibot_detector', key: 'antibot', scope: 'group', desc: 'Detect & remove automated bots in group' },
  { name: 'antigm_detector', key: 'antigm', scope: 'group', desc: 'Detect mass/group status mentions' },
  { name: 'antilink_handler', key: 'antilink', scope: 'group', desc: 'Auto-delete links & warn senders' },
  { name: 'antisticker_detector', key: 'antisticker', scope: 'group', desc: 'Auto-delete stickers in group' },
  { name: 'antivideo_detector', key: 'antivideo', scope: 'group', desc: 'Auto-delete videos in group' },
  { name: 'autojoingroups_handler', key: 'autojoingroups', scope: 'session', desc: 'Auto-join WhatsApp group invite links' },
  { name: 'autoreact_event', key: 'autoreact', scope: 'session', desc: 'Auto-react to incoming messages' },
  { name: 'chatbot_handler', key: 'chatbot', scope: 'session', desc: 'Auto-reply with AI in chat' },
  { name: 'mention_handler', key: 'mention', scope: 'session', desc: 'Auto-respond when bot/owner is mentioned' },
  { name: 'statussaver_event', key: 'autostatusseen', scope: 'session', desc: 'Auto-view/react/save WhatsApp statuses' }
]

for (const h of HANDLER_SPECS) {
  registerCommand({
    name: h.name,
    category: 'misc',
    description: h.desc,
    usage: `${h.name} [on/off]`,
    handler: async (ctx) => {
      const targetScope = h.scope === 'group' ? ctx.from : sessionModeKey(ctx.botNumber)
      const toggle = parseOnOff(ctx.text)
      if (toggle !== null) {
        if (h.scope === 'group' && !(await needAdmin(ctx))) return
        if (h.scope === 'session' && !(await needOwner(ctx))) return
        setSetting(targetScope, h.key, toggle)
        return ctx.reply(`📡 *${h.name}* is now *${toggle ? 'ON ✅' : 'OFF ❌'}*`)
      }
      const cur = getSetting(targetScope, h.key, h.key === 'autostatusseen')
      await ctx.reply(
        `📡 *${h.name}*\n` +
        `• Description: ${h.desc}\n` +
        `• Status: ${cur ? 'ON ✅' : 'OFF ❌'}\n` +
        `• Usage: ${ctx.prefix}${h.name} on/off`
      )
    }
  })
}

module.exports = {
  antibad_handler,
  antibot_detector,
  antigm_detector,
  antilink_handler,
  antisticker_detector,
  antivideo_detector,
  autojoingroups_handler,
  autoreact_event,
  chatbot_handler,
  mention_handler,
  statussaver_event,
  runMiscHandlers,
  setupEventListeners
}
