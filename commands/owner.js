'use strict'

const { execFile } = require('child_process')
const {
  BOT_START_TIME,
  getSetting,
  setSetting,
  sessionModeKey,
  norm,
  toJid,
  isGroupJid,
  needOwner,
  needAdmin,
  needBotAdmin,
  parseOnOff,
  getGroupMeta,
  downloadMediaFromMessage,
  convertToStickerBuffer,
  extractViewOncePayload,
  isViewOnceMessage,
  fetchBuffer,
  fetchJson,
  safeReq
} = require('../lib/core')
const {
  registerCommand,
  getCommand,
  getAllCommands,
  getCategories
} = require('../lib/registry')

function regOwnerToggle(name, key, label, extraFn = null) {
  registerCommand({
    name,
    category: 'owner',
    ownerOnly: true,
    description: `Toggle ${label}`,
    usage: `${name} on/off`,
    handler: async (ctx) => {
      if (!(await needOwner(ctx))) return
      const scope = sessionModeKey(ctx.botNumber)
      const on = parseOnOff(ctx.text)
      if (on === null) {
        const cur = getSetting(scope, key, false)
        return ctx.reply(`👑 *${label}:* ${cur ? 'ON ✅' : 'OFF ❌'}\nUsage: ${ctx.prefix}${name} on/off`)
      }
      setSetting(scope, key, on)
      if (typeof extraFn === 'function') {
        try { await extraFn(ctx, on) } catch (_) {}
      }
      await ctx.reply(`👑 *${label}* is now *${on ? 'ON ✅' : 'OFF ❌'}*.`)
    }
  })
}

// Session Toggles
regOwnerToggle('alwaysonline', 'alwaysonline', 'Always Online', async (ctx, on) => {
  await ctx.sock?.sendPresenceUpdate(on ? 'available' : 'unavailable', ctx.from)
})
regOwnerToggle('anticall', 'anticall', 'Anti-Call Auto Reject')
regOwnerToggle('antidelete', 'antidelete', 'Anti-Delete Message Recovery')
regOwnerToggle('antidelstatus', 'antidelstatus', 'Anti-Delete Status Recovery')
regOwnerToggle('asdoc', 'asdoc', 'Send Media as Document')
regOwnerToggle('autobio', 'autobio', 'Auto Bio Clock Update')
regOwnerToggle('autogcclear', 'autogcclear', 'Auto Group Cache Clear')
regOwnerToggle('autojoingroups', 'autojoingroups', 'Auto Join Group Links')
regOwnerToggle('autoreact', 'autoreact', 'Auto React to Messages')
regOwnerToggle('autoread', 'autoread', 'Auto Read Messages')
regOwnerToggle('autorecording', 'autorecording', 'Auto Recording Presence')
regOwnerToggle('autosendgc', 'autosendgc', 'Auto Send Group Digest')
regOwnerToggle('autostatusseen', 'autostatusseen', 'Auto Status Seen')
regOwnerToggle('autostsreact', 'autostsreact', 'Auto Status React')
regOwnerToggle('autostsreply', 'autostsreply', 'Auto Status Reply')
regOwnerToggle('autotyping', 'autotyping', 'Auto Typing Presence')
regOwnerToggle('mention', 'mention', 'Mention Auto-Responder')
regOwnerToggle('pdm', 'pdm', 'Promote/Demote Alert (PDM)')

// ==================== VIEW-ONCE (TEXT + MEDIA) ====================
registerCommand({
  name: 'autovv',
  category: 'owner',
  ownerOnly: true,
  description: 'Toggle automatic View-Once (Text, Image, Video, Audio) forwarding to Owner Inbox',
  usage: 'autovv on/off',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const scope = sessionModeKey(ctx.botNumber)
    const on = parseOnOff(ctx.text)
    if (on === null) {
      const cur = getSetting(scope, 'autovv', true)
      return ctx.reply(
        `👁️ *Auto View-Once (Text + Media):* ${cur ? 'ON ✅' : 'OFF ❌'}\n` +
        `Usage: ${ctx.prefix}autovv on/off`
      )
    }
    setSetting(scope, 'autovv', on)
    await ctx.reply(
      on
        ? '👁️ *Auto View-Once ON!* Incoming View-Once Text, Image, Video & Voice Notes will automatically forward to your Owner Inbox.'
        : '❌ *Auto View-Once OFF.*'
    )
  }
})

async function handleManualViewOnce(ctx, sendToGroup = false) {
  const quoted = ctx.m.quoted
  if (!quoted) {
    return ctx.reply(`Reply to a View-Once message (Text, Image, Video, or Audio) with *${ctx.prefix}${ctx.cmdName}*`)
  }
  const rawMsg = quoted.message || quoted
  if (!isViewOnceMessage(rawMsg)) {
    return ctx.reply('⚠️ Replied message View-Once nahi hai.')
  }
  try {
    const payload = await extractViewOncePayload(rawMsg)
    if (!payload) return ctx.reply('❌ View-Once content extract nahi ho saka.')

    const targetJid = sendToGroup ? ctx.from : (toJid(getSetting(sessionModeKey(ctx.botNumber), 'ownerJid', '') || ctx.botNumber) || ctx.from)
    const senderNum = norm(quoted.sender || ctx.sender)
    const info = `👁️ *VIEW-ONCE EXTRACTED*\n• *From:* +${senderNum}`

    if (payload.isText) {
      await ctx.sock.sendMessage(targetJid, { text: `${info}\n\n💬 *Text:*\n${payload.text}` }, { quoted: ctx.m })
      return
    }
    const cap = payload.caption ? `${info}\n\n📝 ${payload.caption}` : info
    if (payload.kind === 'image') {
      await ctx.sock.sendMessage(targetJid, { image: payload.buffer, caption: cap }, { quoted: ctx.m })
    } else if (payload.kind === 'video' || payload.kind === 'ptv') {
      await ctx.sock.sendMessage(targetJid, { video: payload.buffer, caption: cap, ptv: payload.kind === 'ptv' }, { quoted: ctx.m })
    } else if (payload.kind === 'audio') {
      await ctx.sock.sendMessage(targetJid, { audio: payload.buffer, mimetype: payload.mimetype || 'audio/ogg; codecs=opus', ptt: payload.ptt }, { quoted: ctx.m })
    } else {
      await ctx.sock.sendMessage(targetJid, { document: payload.buffer, mimetype: payload.mimetype || 'application/octet-stream', fileName: payload.fileName || 'viewonce_file', caption: cap }, { quoted: ctx.m })
    }
  } catch (err) {
    await ctx.reply(`❌ View-Once extraction failed: ${err?.message || err}`)
  }
}

registerCommand({ name: 'vv', category: 'owner', ownerOnly: true, description: 'Extract replied View-Once Text or Media', usage: 'vv (reply)', handler: (ctx) => handleManualViewOnce(ctx, true) })
registerCommand({ name: 'oneview', category: 'owner', ownerOnly: true, description: 'Extract replied View-Once Text or Media to Owner Inbox', usage: 'oneview (reply)', handler: (ctx) => handleManualViewOnce(ctx, false) })
registerCommand({ name: 'oneviewgc', category: 'owner', ownerOnly: true, description: 'Extract replied View-Once Text or Media into current chat', usage: 'oneviewgc (reply)', handler: (ctx) => handleManualViewOnce(ctx, true) })

// ==================== BASIC OWNER INFO & STATUS ====================
registerCommand({
  name: 'alive2',
  category: 'owner',
  description: 'Alternate owner alive status card',
  usage: 'alive2',
  handler: async (ctx) => {
    const up = Math.floor((Date.now() - BOT_START_TIME) / 1000)
    await ctx.reply(`👑 *OWNER SYSTEM ONLINE*\n• *Bot:* ${getSetting(sessionModeKey(ctx.botNumber), 'botName', 'AITMAD-MD')}\n• *Uptime:* ${up}s\n• *Mode:* ${getSetting(sessionModeKey(ctx.botNumber), 'mode', 'public')}`)
  }
})

registerCommand({
  name: 'owner',
  category: 'owner',
  description: 'Display bot owner contact card',
  usage: 'owner',
  handler: async (ctx) => {
    const ownerNum = norm(getSetting(sessionModeKey(ctx.botNumber), 'ownerJid', '') || ctx.botNumber)
    const ownerName = getSetting('global', 'ownerName', 'Bot Owner')
    const vcard = `BEGIN:VCARD\nVERSION:3.0\nFN:${ownerName}\nTEL;type=CELL;type=VOICE;waid=${ownerNum}:+${ownerNum}\nEND:VCARD`
    await ctx.send({ contacts: { displayName: ownerName, contacts: [{ vcard }] } })
  }
})

registerCommand({
  name: 'mode',
  category: 'owner',
  ownerOnly: true,
  description: 'Switch bot mode between public and self (private)',
  usage: 'mode <public|self>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const m = String(ctx.text || '').trim().toLowerCase()
    const scope = sessionModeKey(ctx.botNumber)
    if (!['public', 'self', 'private'].includes(m)) {
      return ctx.reply(`⚙️ *Current Mode:* ${getSetting(scope, 'mode', 'public')}\nUsage: ${ctx.prefix}mode public|self`)
    }
    const val = m === 'private' ? 'self' : m
    setSetting(scope, 'mode', val)
    await ctx.reply(`⚙️ Bot mode set to *${val.toUpperCase()}*.`)
  }
})

registerCommand({
  name: 'prefix',
  category: 'owner',
  ownerOnly: true,
  description: 'View or set bot command prefix',
  usage: 'prefix [symbol]',
  handler: async (ctx) => {
    if (!ctx.text) return ctx.reply(`⚙️ Current Prefix: \`${ctx.prefix}\``)
    if (!(await needOwner(ctx))) return
    const p = ctx.text.trim().slice(0, 3)
    setSetting(sessionModeKey(ctx.botNumber), 'prefix', p)
    await ctx.reply(`✅ Prefix set to \`${p}\``)
  }
})

registerCommand({
  name: 'setbotname',
  category: 'owner',
  ownerOnly: true,
  description: 'Set custom bot display name',
  usage: 'setbotname <name>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}setbotname AITMAD-MD`)
    setSetting(sessionModeKey(ctx.botNumber), 'botName', ctx.text.trim())
    await ctx.reply(`✅ Bot name updated to *${ctx.text.trim()}*.`)
  }
})

registerCommand({
  name: ['setbio', 'setstatus'],
  category: 'owner',
  ownerOnly: true,
  description: 'Update bot WhatsApp profile About/Bio',
  usage: 'setbio <text>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <bio text>`)
    await ctx.sock.updateProfileStatus(ctx.text.trim())
    await ctx.reply('✅ WhatsApp bio/status updated!')
  }
})

registerCommand({
  name: 'setname',
  category: 'owner',
  ownerOnly: true,
  description: 'Update bot WhatsApp push name',
  usage: 'setname <name>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}setname <name>`)
    await ctx.sock.updateProfileName(ctx.text.trim())
    await ctx.reply(`✅ Profile name updated to *${ctx.text.trim()}*.`)
  }
})

registerCommand({
  name: ['setpp', 'fulldp'],
  category: 'owner',
  ownerOnly: true,
  description: 'Update bot or group profile picture from replied image',
  usage: 'setpp (reply to image)',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const targetMsg = ctx.m.quoted || ctx.m
    try {
      const dl = await downloadMediaFromMessage(targetMsg, 'image')
      const targetJid = ctx.isGroup && ctx.cmdName === 'setpp' ? ctx.from : ctx.sock.user.id
      await ctx.sock.updateProfilePicture(targetJid, dl.buffer)
      await ctx.reply('✅ Profile picture updated!')
    } catch (e) {
      await ctx.reply(`❌ Reply to an image to set DP: ${e.message}`)
    }
  }
})

registerCommand({
  name: 'delpp',
  category: 'owner',
  ownerOnly: true,
  description: 'Remove bot profile picture',
  usage: 'delpp',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    await ctx.sock.removeProfilePicture(ctx.sock.user.id)
    await ctx.reply('🗑️ Profile picture removed.')
  }
})

// ==================== BLOCK / SUDO / PLUGINS ====================
registerCommand({
  name: 'block',
  category: 'owner',
  ownerOnly: true,
  description: 'Block a user on WhatsApp',
  usage: 'block @user|number',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const jid = ctx.m.mentionedJid?.[0] || ctx.m.quoted?.sender || toJid(ctx.text) || (!ctx.isGroup ? ctx.from : '')
    if (!jid) return ctx.reply(`Usage: ${ctx.prefix}block @user`)
    await ctx.sock.updateBlockStatus(jid, 'block')
    await ctx.reply(`🚫 Blocked +${norm(jid)}.`)
  }
})

registerCommand({
  name: 'unblock',
  category: 'owner',
  ownerOnly: true,
  description: 'Unblock a user on WhatsApp',
  usage: 'unblock @user|number',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const jid = ctx.m.mentionedJid?.[0] || ctx.m.quoted?.sender || toJid(ctx.text)
    if (!jid) return ctx.reply(`Usage: ${ctx.prefix}unblock <number>`)
    await ctx.sock.updateBlockStatus(jid, 'unblock')
    await ctx.reply(`✅ Unblocked +${norm(jid)}.`)
  }
})

registerCommand({
  name: 'blocklist',
  category: 'owner',
  ownerOnly: true,
  description: 'List all blocked numbers',
  usage: 'blocklist',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const list = await ctx.sock.fetchBlocklist()
    await ctx.reply(`🚫 *Blocked List (${list.length}):*\n${list.length ? list.map((j) => `• +${norm(j)}`).join('\n') : '_Empty_'}`)
  }
})

registerCommand({
  name: 'setsudo',
  category: 'owner',
  ownerOnly: true,
  description: 'Grant sudo/owner privileges to a number',
  usage: 'setsudo @user|number',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const num = norm(ctx.m.mentionedJid?.[0] || ctx.m.quoted?.sender || ctx.text)
    if (!num) return ctx.reply(`Usage: ${ctx.prefix}setsudo @user`)
    const list = getSetting('global', 'sudo', [])
    if (!list.includes(num)) list.push(num)
    setSetting('global', 'sudo', list)
    await ctx.reply(`👑 Added +${num} to Sudo list.`)
  }
})

registerCommand({
  name: 'delsudo',
  category: 'owner',
  ownerOnly: true,
  description: 'Remove sudo privileges from a number',
  usage: 'delsudo @user|number',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const num = norm(ctx.m.mentionedJid?.[0] || ctx.m.quoted?.sender || ctx.text)
    if (!num) return ctx.reply(`Usage: ${ctx.prefix}delsudo @user`)
    const list = getSetting('global', 'sudo', []).filter((n) => n !== num)
    setSetting('global', 'sudo', list)
    await ctx.reply(`✅ Removed +${num} from Sudo list.`)
  }
})

registerCommand({
  name: 'sudolist',
  category: 'owner',
  ownerOnly: true,
  description: 'List all sudo users',
  usage: 'sudolist',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const list = getSetting('global', 'sudo', [])
    await ctx.reply(`👑 *Sudo Users (${list.length}):*\n${list.length ? list.map((n) => `• +${n}`).join('\n') : '_None_'}`)
  }
})

registerCommand({
  name: 'enable',
  category: 'owner',
  ownerOnly: true,
  description: 'Enable a disabled command',
  usage: 'enable <command>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const cmd = String(ctx.text || '').trim().toLowerCase()
    if (!cmd) return ctx.reply(`Usage: ${ctx.prefix}enable <command>`)
    const disabled = getSetting('global', 'disabledCommands', []).filter((c) => c !== cmd)
    setSetting('global', 'disabledCommands', disabled)
    await ctx.reply(`✅ Command *${cmd}* enabled.`)
  }
})

registerCommand({
  name: 'disable',
  category: 'owner',
  ownerOnly: true,
  description: 'Disable a specific command globally',
  usage: 'disable <command>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const cmd = String(ctx.text || '').trim().toLowerCase()
    if (!cmd) return ctx.reply(`Usage: ${ctx.prefix}disable <command>`)
    const disabled = getSetting('global', 'disabledCommands', [])
    if (!disabled.includes(cmd)) disabled.push(cmd)
    setSetting('global', 'disabledCommands', disabled)
    await ctx.reply(`⛔ Command *${cmd}* disabled.`)
  }
})

registerCommand({
  name: 'plugins',
  category: 'owner',
  ownerOnly: true,
  description: 'List loaded command categories and counts',
  usage: 'plugins',
  handler: async (ctx) => {
    const cats = getCategories()
    const all = getAllCommands()
    const lines = cats.map((c) => `• *${c}*: ${all.filter((x) => x.category === c).length} cmds`)
    await ctx.reply(`🧩 *Loaded Modules (${cats.length} categories, ${all.length} commands):*\n\n${lines.join('\n')}`)
  }
})

registerCommand({
  name: 'plugininfo',
  category: 'owner',
  ownerOnly: true,
  description: 'Inspect metadata for any registered command',
  usage: 'plugininfo <command>',
  handler: async (ctx) => {
    const name = String(ctx.text || '').trim().toLowerCase()
    if (!name) return ctx.reply(`Usage: ${ctx.prefix}plugininfo <command>`)
    const entry = getCommand(name)
    if (!entry) return ctx.reply(`❌ Command "${name}" not found.`)
    await ctx.reply(
      `🧩 *Command Info: ${entry.name}*\n` +
      `• *Category:* ${entry.category}\n` +
      `• *Aliases:* ${entry.aliases.length ? entry.aliases.join(', ') : 'None'}\n` +
      `• *Usage:* ${ctx.prefix}${entry.usage}\n` +
      `• *Description:* ${entry.description}`
    )
  }
})

// ==================== BROADCAST & GROUP LIFECYCLE ====================
async function runBroadcast(ctx, filterFn, label) {
  if (!(await needOwner(ctx))) return
  const msg = (ctx.text || ctx.m.quoted?.text || '').trim()
  if (!msg) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <message>`)
  let targets = []
  try {
    const groups = await ctx.sock.groupFetchAllParticipating()
    targets = Object.keys(groups || {}).filter(filterFn)
  } catch (_) {}
  if (!targets.length) return ctx.reply('⚠️ No target chats found for broadcast.')
  let sent = 0
  for (const jid of targets) {
    try {
      await ctx.sock.sendMessage(jid, { text: `📢 *${label}*\n\n${msg}` })
      sent++
    } catch (_) {}
  }
  await ctx.reply(`✅ Broadcast sent to *${sent}/${targets.length}* chats.`)
}

registerCommand({ name: ['broadcast', 'bcast'], category: 'owner', ownerOnly: true, description: 'Broadcast message to all participating groups', usage: 'broadcast <msg>', handler: (ctx) => runBroadcast(ctx, () => true, 'BROADCAST') })
registerCommand({ name: 'bcgroup', category: 'owner', ownerOnly: true, description: 'Broadcast message to all groups', usage: 'bcgroup <msg>', handler: (ctx) => runBroadcast(ctx, isGroupJid, 'GROUP BROADCAST') })
registerCommand({
  name: 'bcprivate',
  category: 'owner',
  ownerOnly: true,
  description: 'Broadcast message to known saved/sudo private contacts',
  usage: 'bcprivate <msg>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const msg = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!msg) return ctx.reply(`Usage: ${ctx.prefix}bcprivate <message>`)
    const contacts = getSetting('global', 'knownPrivateJids', [])
    if (!contacts.length) return ctx.reply('📭 No cached private chats yet.')
    let sent = 0
    for (const jid of contacts) {
      try { await ctx.sock.sendMessage(jid, { text: `📢 *PRIVATE BROADCAST*\n\n${msg}` }); sent++ } catch (_) {}
    }
    await ctx.reply(`✅ Sent to *${sent}* private chats.`)
  }
})

registerCommand({
  name: 'join',
  category: 'owner',
  ownerOnly: true,
  description: 'Join a WhatsApp group via invite link',
  usage: 'join <chat.whatsapp.com/...>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const m = String(ctx.text || '').match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/i)
    if (!m) return ctx.reply(`Usage: ${ctx.prefix}join https://chat.whatsapp.com/...`)
    const gid = await ctx.sock.groupAcceptInvite(m[1])
    await ctx.reply(`✅ Joined group: ${gid}`)
  }
})

registerCommand({
  name: 'leave',
  category: 'owner',
  ownerOnly: true,
  groupOnly: true,
  description: 'Leave the current group',
  usage: 'leave',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    if (!ctx.isGroup) return ctx.reply('Use this inside a group.')
    await ctx.reply('👋 Leaving group...')
    await ctx.sock.groupLeave(ctx.from)
  }
})

registerCommand({
  name: 'adminleave',
  category: 'owner',
  ownerOnly: true,
  description: 'Leave all groups where bot is NOT an admin',
  usage: 'adminleave',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const groups = await ctx.sock.groupFetchAllParticipating()
    const botNum = norm(ctx.botNumber)
    let left = 0
    for (const [gid, meta] of Object.entries(groups || {})) {
      const isBotAdm = (meta.participants || []).some((p) => norm(p.id) === botNum && p.admin)
      if (!isBotAdm) {
        try { await ctx.sock.groupLeave(gid); left++ } catch (_) {}
      }
    }
    await ctx.reply(`👋 Left *${left}* non-admin group(s).`)
  }
})

registerCommand({
  name: 'leaveall',
  category: 'owner',
  ownerOnly: true,
  description: 'Leave all groups',
  usage: 'leaveall',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const groups = await ctx.sock.groupFetchAllParticipating()
    let left = 0
    for (const gid of Object.keys(groups || {})) {
      try { await ctx.sock.groupLeave(gid); left++ } catch (_) {}
    }
    await ctx.reply(`👋 Left *${left}* group(s).`)
  }
})

registerCommand({
  name: 'suspendedleave',
  category: 'owner',
  ownerOnly: true,
  description: 'Leave read-only/restricted groups where bot cannot message',
  usage: 'suspendedleave',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const groups = await ctx.sock.groupFetchAllParticipating()
    const botNum = norm(ctx.botNumber)
    let left = 0
    for (const [gid, meta] of Object.entries(groups || {})) {
      const isBotAdm = (meta.participants || []).some((p) => norm(p.id) === botNum && p.admin)
      if (meta.announce && !isBotAdm) {
        try { await ctx.sock.groupLeave(gid); left++ } catch (_) {}
      }
    }
    await ctx.reply(`👋 Left *${left}* restricted/announce-only group(s).`)
  }
})

// ==================== CHANNEL MANAGEMENT ====================
registerCommand({
  name: 'setchannel',
  category: 'owner',
  ownerOnly: true,
  description: 'Set default WhatsApp Channel JID',
  usage: 'setchannel <channel_jid>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const jid = (ctx.text || '').trim()
    if (!jid) return ctx.reply(`Usage: ${ctx.prefix}setchannel 120363...@newsletter`)
    setSetting(sessionModeKey(ctx.botNumber), 'defaultChannel', jid)
    await ctx.reply(`📢 Default channel set to \`${jid}\``)
  }
})

registerCommand({
  name: 'chcreate',
  category: 'owner',
  ownerOnly: true,
  description: 'Create a WhatsApp Newsletter/Channel',
  usage: 'chcreate <name> | [description]',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const [name, desc] = (ctx.text || '').split('|').map((s) => s.trim())
    if (!name) return ctx.reply(`Usage: ${ctx.prefix}chcreate My Channel | Description`)
    if (typeof ctx.sock?.newsletterCreate !== 'function') return ctx.reply('⚠️ newsletterCreate not supported in current Baileys build.')
    const res = await ctx.sock.newsletterCreate(name, desc || '')
    await ctx.reply(`📢 Channel created!\n• *JID:* \`${res?.id || 'N/A'}\`\n• *Name:* ${name}`)
  }
})

registerCommand({
  name: 'chname',
  category: 'owner',
  ownerOnly: true,
  description: 'Rename configured WhatsApp Channel',
  usage: 'chname <new name>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const jid = getSetting(sessionModeKey(ctx.botNumber), 'defaultChannel', '')
    if (!jid || !ctx.text) return ctx.reply(`Set channel with ${ctx.prefix}setchannel first, then ${ctx.prefix}chname <name>`)
    await ctx.sock.newsletterUpdateName(jid, ctx.text.trim())
    await ctx.reply(`✅ Channel renamed to *${ctx.text.trim()}*.`)
  }
})

registerCommand({
  name: 'chdesc',
  category: 'owner',
  ownerOnly: true,
  description: 'Update configured WhatsApp Channel description',
  usage: 'chdesc <description>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const jid = getSetting(sessionModeKey(ctx.botNumber), 'defaultChannel', '')
    if (!jid || !ctx.text) return ctx.reply(`Set channel with ${ctx.prefix}setchannel first, then ${ctx.prefix}chdesc <desc>`)
    await ctx.sock.newsletterUpdateDescription(jid, ctx.text.trim())
    await ctx.reply('✅ Channel description updated.')
  }
})

registerCommand({
  name: 'chdp',
  category: 'owner',
  ownerOnly: true,
  description: 'Update configured WhatsApp Channel picture from replied image',
  usage: 'chdp (reply to image)',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const jid = getSetting(sessionModeKey(ctx.botNumber), 'defaultChannel', '')
    if (!jid) return ctx.reply(`Set channel first via ${ctx.prefix}setchannel`)
    const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'image')
    await ctx.sock.newsletterUpdatePicture(jid, dl.buffer)
    await ctx.reply('✅ Channel DP updated!')
  }
})

registerCommand({
  name: 'delchannel',
  category: 'owner',
  ownerOnly: true,
  description: 'Delete configured WhatsApp Channel',
  usage: 'delchannel [channel_jid]',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const jid = (ctx.text || getSetting(sessionModeKey(ctx.botNumber), 'defaultChannel', '')).trim()
    if (!jid) return ctx.reply(`Usage: ${ctx.prefix}delchannel <channel_jid>`)
    await ctx.sock.newsletterDelete(jid)
    await ctx.reply(`🗑️ Channel \`${jid}\` deleted.`)
  }
})

registerCommand({
  name: ['chreact', 'channelreact'],
  category: 'owner',
  ownerOnly: true,
  description: 'React to a channel post URL or ID',
  usage: 'chreact <channel_jid> <server_id> <emoji>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const [jid, sid, emoji] = (ctx.text || '').trim().split(/\s+/)
    if (!jid || !sid || !emoji) return ctx.reply(`Usage: ${ctx.prefix}chreact <channel_jid> <msg_server_id> ❤️`)
    await ctx.sock.newsletterReactMessage(jid, sid, emoji)
    await ctx.reply(`✅ Reacted ${emoji} on channel post ${sid}.`)
  }
})

registerCommand({
  name: 'chadmins',
  category: 'owner',
  ownerOnly: true,
  description: 'Fetch channel admin count/info',
  usage: 'chadmins [channel_jid]',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const jid = (ctx.text || getSetting(sessionModeKey(ctx.botNumber), 'defaultChannel', '')).trim()
    if (!jid) return ctx.reply(`Usage: ${ctx.prefix}chadmins <channel_jid>`)
    const meta = await ctx.sock.newsletterMetadata('jid', jid)
    await ctx.reply(`📢 *Channel Info:* ${meta?.name || jid}\n• *Role:* ${meta?.viewer_metadata?.role || 'Subscriber'}`)
  }
})

registerCommand({
  name: 'chsubs',
  category: 'owner',
  ownerOnly: true,
  description: 'Get channel subscriber count',
  usage: 'chsubs [channel_jid]',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const jid = (ctx.text || getSetting(sessionModeKey(ctx.botNumber), 'defaultChannel', '')).trim()
    if (!jid) return ctx.reply(`Usage: ${ctx.prefix}chsubs <channel_jid>`)
    const meta = await ctx.sock.newsletterMetadata('jid', jid)
    await ctx.reply(`👥 *Channel Subscribers:* ${meta?.subscribers ?? 'Unknown'}`)
  }
})

registerCommand({
  name: 'channelsong',
  category: 'owner',
  ownerOnly: true,
  description: 'Send a replied audio or song to configured channel',
  usage: 'channelsong (reply to audio)',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const jid = getSetting(sessionModeKey(ctx.botNumber), 'defaultChannel', '')
    if (!jid || !ctx.m.quoted) return ctx.reply(`Reply to audio and set channel via ${ctx.prefix}setchannel`)
    const dl = await downloadMediaFromMessage(ctx.m.quoted, 'audio')
    await ctx.sock.sendMessage(jid, { audio: dl.buffer, mimetype: dl.mimetype || 'audio/mpeg', ptt: false })
    await ctx.reply('✅ Audio sent to channel!')
  }
})

registerCommand({
  name: 'chvote',
  category: 'owner',
  ownerOnly: true,
  description: 'Post a poll/vote prompt in configured channel',
  usage: 'chvote Question | Opt1 | Opt2',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const jid = getSetting(sessionModeKey(ctx.botNumber), 'defaultChannel', '')
    const parts = (ctx.text || '').split('|').map((s) => s.trim()).filter(Boolean)
    if (!jid || parts.length < 3) return ctx.reply(`Usage: ${ctx.prefix}chvote Question | Opt1 | Opt2`)
    await ctx.sock.sendMessage(jid, { poll: { name: parts[0], values: parts.slice(1), selectableCount: 1 } })
    await ctx.reply('✅ Channel poll posted!')
  }
})

// ==================== MISC OWNER UTILITIES ====================
registerCommand({ name: 'getjid', category: 'owner', description: 'Get JID of current chat or mentioned/replied user', usage: 'getjid [@user]', handler: (ctx) => ctx.reply(`🆔 \`${ctx.m.mentionedJid?.[0] || ctx.m.quoted?.sender || ctx.from}\``) })
registerCommand({ name: 'groupjid', category: 'owner', groupOnly: true, description: 'Get current group JID', usage: 'groupjid', handler: (ctx) => ctx.reply(`🆔 Group JID: \`${ctx.from}\``) })
registerCommand({ name: 'getmsgid', category: 'owner', description: 'Get message ID of replied message', usage: 'getmsgid (reply)', handler: (ctx) => ctx.reply(ctx.m.quoted?.id ? `🆔 Message ID: \`${ctx.m.quoted.id}\`` : 'Reply to a message.') })

registerCommand({
  name: 'fetch',
  category: 'owner',
  ownerOnly: true,
  description: 'Fetch JSON or raw content from a URL',
  usage: 'fetch <url>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const url = (ctx.text || '').trim()
    if (!/^https?:\/\//i.test(url)) return ctx.reply(`Usage: ${ctx.prefix}fetch https://...`)
    const data = await fetchJson(url, { timeout: 15000 })
    const out = typeof data === 'string' ? data : JSON.stringify(data, null, 2)
    await ctx.reply(`🌐 *Fetch Result:*\n\`\`\`\n${out.slice(0, 3000)}\n\`\`\``)
  }
})

registerCommand({
  name: 'ssweb',
  category: 'owner',
  description: 'Capture a screenshot of any webpage',
  usage: 'ssweb <url>',
  handler: async (ctx) => {
    const url = (ctx.text || '').trim()
    if (!/^https?:\/\//i.test(url)) return ctx.reply(`Usage: ${ctx.prefix}ssweb https://example.com`)
    try {
      const api = `https://image.thum.io/get/width/1280/crop/800/noanimate/${url}`
      const buf = await fetchBuffer(api, { timeout: 20000 })
      await ctx.send({ image: buf, caption: `📸 *Screenshot:* ${url}` })
    } catch (e) {
      await ctx.reply(`❌ Screenshot failed: ${e.message}`)
    }
  }
})

registerCommand({
  name: 'forward',
  category: 'owner',
  ownerOnly: true,
  description: 'Forward replied message to target JID or number',
  usage: 'forward <number|jid>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    if (!ctx.m.quoted || !ctx.text) return ctx.reply(`Reply to a message: ${ctx.prefix}forward <number>`)
    const target = ctx.text.includes('@') ? ctx.text.trim() : toJid(ctx.text)
    await ctx.sock.sendMessage(target, { forward: ctx.m.quoted })
    await ctx.reply(`✅ Forwarded to ${target}`)
  }
})

registerCommand({
  name: 'save',
  category: 'owner',
  ownerOnly: true,
  description: 'Save replied message/media to Owner inbox',
  usage: 'save (reply)',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    if (!ctx.m.quoted) return ctx.reply('Reply to any message to save it.')
    const ownerJid = toJid(getSetting(sessionModeKey(ctx.botNumber), 'ownerJid', '') || ctx.botNumber)
    await ctx.sock.sendMessage(ownerJid, { forward: ctx.m.quoted })
    await ctx.reply('✅ Saved to Owner inbox!')
  }
})

registerCommand({
  name: 'take',
  category: 'owner',
  description: 'Re-pack replied sticker or image with custom pack/author name',
  usage: 'take <pack> | <author>',
  handler: async (ctx) => {
    if (!ctx.m.quoted) return ctx.reply('Reply to a sticker or image.')
    const dl = await downloadMediaFromMessage(ctx.m.quoted)
    const webp = await convertToStickerBuffer(dl.buffer, dl.mediaType === 'video')
    await ctx.send({ sticker: webp })
  }
})

registerCommand({
  name: 'pinmsg',
  category: 'owner',
  description: 'Pin a replied message in chat',
  usage: 'pinmsg (reply)',
  handler: async (ctx) => {
    if (!ctx.m.quoted) return ctx.reply('Reply to a message to pin it.')
    if (ctx.isGroup && !(await needAdmin(ctx))) return
    await ctx.sock.sendMessage(ctx.from, { pin: ctx.m.quoted.key, type: 1, time: 86400 * 7 })
    await ctx.reply('📌 Message pinned!')
  }
})

registerCommand({
  name: 'unpinmsg',
  category: 'owner',
  description: 'Unpin a replied message in chat',
  usage: 'unpinmsg (reply)',
  handler: async (ctx) => {
    if (!ctx.m.quoted) return ctx.reply('Reply to a pinned message to unpin it.')
    if (ctx.isGroup && !(await needAdmin(ctx))) return
    await ctx.sock.sendMessage(ctx.from, { pin: ctx.m.quoted.key, type: 0 })
    await ctx.reply('📍 Message unpinned!')
  }
})

registerCommand({
  name: 'readmore',
  category: 'owner',
  description: 'Create a WhatsApp Read More hidden spoiler message',
  usage: 'readmore <visible> | <hidden>',
  handler: async (ctx) => {
    const [top, bottom] = (ctx.text || 'Tap read more|Secret text').split('|')
    const pad = String.fromCharCode(8206).repeat(4001)
    await ctx.reply(`${(top || '').trim()}${pad}${(bottom || '').trim()}`)
  }
})

registerCommand({ name: 'myinfo', category: 'owner', description: 'Show your saved owner info card', usage: 'myinfo', handler: (ctx) => ctx.reply(getSetting('global', 'myinfo', `👤 *Owner Info:*\n• *Number:* +${norm(ctx.botNumber)}\n• *Use ${ctx.prefix}setmyinfo <text> to customize.*`)) })
registerCommand({
  name: 'setmyinfo',
  category: 'owner',
  ownerOnly: true,
  description: 'Set custom owner info text',
  usage: 'setmyinfo <text>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}setmyinfo <text>`)
    setSetting('global', 'myinfo', ctx.text.trim())
    await ctx.reply('✅ Owner info updated!')
  }
})

registerCommand({ name: 'setstsreply', category: 'owner', ownerOnly: true, description: 'Set auto status reply text', usage: 'setstsreply <text>', handler: async (ctx) => { if (!(await needOwner(ctx))) return; if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}setstsreply <text>`); setSetting(sessionModeKey(ctx.botNumber), 'statusReplyText', ctx.text.trim()); await ctx.reply('✅ Status reply text updated!') } })
registerCommand({ name: 'gcsstatus', category: 'owner', ownerOnly: true, description: 'List participating groups count and status', usage: 'gcsstatus', handler: async (ctx) => { if (!(await needOwner(ctx))) return; const g = await ctx.sock.groupFetchAllParticipating(); await ctx.reply(`👥 Participating in *${Object.keys(g || {}).length}* groups.`) } })

registerCommand({
  name: 'pay',
  category: 'owner',
  ownerOnly: true,
  description: 'Save or display payment details (JazzCash/EasyPaisa/Bank)',
  usage: 'pay [new_details]',
  handler: async (ctx) => {
    if (ctx.text && (ctx.isBot || ctx.isOwner)) {
      setSetting('global', 'payDetails', ctx.text.trim())
      return ctx.reply('💳 Payment details saved!')
    }
    await ctx.reply(getSetting('global', 'payDetails', '💳 No payment details set yet. Owner can set with `.pay <details>`.'))
  }
})

registerCommand({
  name: 'paybroadcast',
  category: 'owner',
  ownerOnly: true,
  description: 'Broadcast saved payment details to all groups',
  usage: 'paybroadcast',
  handler: async (ctx) => {
    const details = getSetting('global', 'payDetails', '')
    if (!details) return ctx.reply(`Set payment details first with ${ctx.prefix}pay <details>`)
    ctx.text = details
    return runBroadcast(ctx, isGroupJid, 'PAYMENT DETAILS')
  }
})

registerCommand({ name: 'welcomeboss', category: 'owner', description: 'Send VIP boss welcome greeting', usage: 'welcomeboss', handler: (ctx) => ctx.reply('👑 *Welcome Boss!* System is at your command. ⚡') })
registerCommand({ name: 'welcomemam', category: 'owner', description: 'Send VIP mam welcome greeting', usage: 'welcomemam', handler: (ctx) => ctx.reply('🌸 *Welcome Ma’am!* Everything is ready for you. ✨') })
registerCommand({ name: 'welcomeme', category: 'owner', description: 'Send personalized welcome message', usage: 'welcomeme', handler: (ctx) => ctx.send({ text: `👋 Welcome @${norm(ctx.sender)}!`, mentions: [ctx.sender] }) })

registerCommand({
  name: 'user',
  category: 'owner',
  description: 'Inspect user JID & profile status',
  usage: 'user [@user]',
  handler: async (ctx) => {
    const jid = ctx.m.mentionedJid?.[0] || ctx.m.quoted?.sender || ctx.sender
    let bio = 'Unavailable'
    try { const s = await ctx.sock.fetchStatus(jid); bio = s?.status || bio } catch (_) {}
    await ctx.send({ text: `👤 *User Info*\n• *Tag:* @${norm(jid)}\n• *JID:* \`${jid}\`\n• *Bio:* ${bio}`, mentions: [jid] })
  }
})

registerCommand({
  name: 'userdes',
  category: 'owner',
  description: 'Fetch WhatsApp bio/description of a user',
  usage: 'userdes [@user]',
  handler: async (ctx) => {
    const jid = ctx.m.mentionedJid?.[0] || ctx.m.quoted?.sender || ctx.sender
    const s = await ctx.sock.fetchStatus(jid).catch(() => null)
    await ctx.reply(`📝 *Bio:* ${s?.status || 'Hidden / Unavailable'}`)
  }
})

registerCommand({
  name: 'prompt',
  category: 'owner',
  ownerOnly: true,
  description: 'Set custom AI system prompt for chatbot',
  usage: 'prompt <instructions>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}prompt <system prompt>`)
    setSetting(sessionModeKey(ctx.botNumber), 'customPrompt', ctx.text.trim())
    await ctx.reply('✅ Custom AI prompt saved!')
  }
})

registerCommand({
  name: 'disprompt',
  category: 'owner',
  ownerOnly: true,
  description: 'Clear custom AI system prompt',
  usage: 'disprompt',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    setSetting(sessionModeKey(ctx.botNumber), 'customPrompt', '')
    await ctx.reply('✅ Custom AI prompt cleared.')
  }
})

registerCommand({
  name: 'alert',
  category: 'owner',
  ownerOnly: true,
  description: 'Send a high-priority alert announcement in chat',
  usage: 'alert <message>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}alert <message>`)
    await ctx.reply(`🚨 *OWNER ALERT* 🚨\n\n${ctx.text.trim()}`)
  }
})

registerCommand({
  name: 'reload',
  category: 'owner',
  ownerOnly: true,
  description: 'Reload all command modules, custom commands, settings & caches',
  usage: 'reload',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    try {
      const reg = require('../lib/registry')
      const info = reg.reloadAllCommandModules()
      await ctx.reply(
        `♻️ *Modules & Commands Reloaded!*
` +
        `• *Command Modules:* ${info.reloadedModules}
` +
        `• *Custom Commands:* ${info.reloadedCustom}
` +
        `• *Total Active Commands:* ${info.totalCommands}`
      )
    } catch (err) {
      await ctx.reply(`❌ Reload failed: ${err?.message || err}`)
    }
  }
})

registerCommand({
  name: 'restart',
  category: 'owner',
  ownerOnly: true,
  description: 'Gracefully restart the bot process (for PM2/Railway/Docker)',
  usage: 'restart',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    await ctx.reply('🔄 Restarting bot...')
    setTimeout(() => process.exit(0), 600)
  }
})

registerCommand({
  name: 'shutdown',
  category: 'owner',
  ownerOnly: true,
  description: 'Shut down the bot process cleanly',
  usage: 'shutdown',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    await ctx.reply('🛑 Shutting down bot...')
    setTimeout(() => process.exit(0), 600)
  }
})

registerCommand({
  name: 'update',
  category: 'owner',
  ownerOnly: true,
  description: 'Pull latest git updates if repository is git-tracked',
  usage: 'update',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    execFile('git', ['pull'], { timeout: 20000 }, async (err, stdout, stderr) => {
      if (err) return ctx.reply(`❌ Git update failed: ${stderr || err.message}`)
      await ctx.reply(`✅ *Update Output:*\n\`\`\`\n${stdout || 'Already up to date.'}\n\`\`\``)
    })
  }
})

// Multi-word Sticker / Attachment Owner Commands
async function handleAttachSticker(ctx) {
  const target = ctx.m.quoted || ctx.m
  try {
    const dl = await downloadMediaFromMessage(target)
    const webp = await convertToStickerBuffer(dl.buffer, dl.mediaType === 'video')
    await ctx.send({ sticker: webp })
  } catch (_) {
    const txt = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!txt) return ctx.reply(`Reply to an image/video or provide text: ${ctx.prefix}${ctx.cmdName} <text>`)
    const url = `https://dummyimage.com/512x512/0f172a/38bdf8.png&text=${encodeURIComponent(txt.slice(0, 40))}`
    const buf = await fetchBuffer(url)
    const webp = await convertToStickerBuffer(buf, false).catch(() => null)
    if (webp) await ctx.send({ sticker: webp })
    else await ctx.send({ image: buf, caption: txt })
  }
}

for (const mw of ['message attach', 'message attach sticker', 'message sticker', 'attach sticker', 'message to sticker', 'text sticker']) {
  registerCommand({
    name: mw,
    category: 'owner',
    description: `Convert text or attached media to sticker (${mw})`,
    usage: `${mw} [text | reply]`,
    handler: handleAttachSticker
  })
}
