'use strict'

const os = require('os')
const {
  BOT_START_TIME,
  getSetting,
  getSessionBrand,
  sessionModeKey,
  norm,
  fetchBuffer
} = require('../lib/core')
const {
  registerCommand,
  cmd,
  getAllCommands,
  getTotalCommandNamesCount,
  getCommandsByCategory,
  getCategories,
  CATEGORY_LABELS
} = require('../lib/registry')

function formatUptime(ms) {
  const sec = Math.floor(ms / 1000)
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  return `${d}d ${h}h ${m}m ${s}s`
}

const SECTION_SHORTCUTS = {
  system: 'systemmenu',
  owner: 'ownermenu',
  ghost: 'ghostmenu',
  admin: 'adminmenu',
  group: 'groupmenu',
  ai: 'aimenu',
  tools: 'toolsmenu',
  toolkits: 'toolkitsmenu',
  hack: 'hackmenu',
  fonts: 'fontsmenu',
  'whatsapp support': 'supportmenu',
  download: 'downloadmenu',
  settings: 'settingsmenu',
  'channel & poll': 'channelmenu',
  fun: 'funmenu',
  girls: 'girlsmenu',
  boys: 'boysmenu',
  'anime gift': 'animemenu',
  islamic: 'islamicmenu',
  custom: 'custommenu',
  misc: 'miscmenu'
}

const SPECIAL_LETTERS_MAP = {
  A: '𝐀', B: '𝐁', C: '𝐂', D: '𝐃', E: '𝐄', F: '𝐅', G: '𝐆', H: '𝐇', I: '𝐈',
  J: '𝐉', K: '𝐊', L: '𝐋', M: '𝐌', N: '𝐍', O: '𝐎', P: '𝐏', Q: '𝐐', R: '𝐑',
  S: '𝐒', T: '𝐓', U: '𝐔', V: '𝐕', W: '𝐖', X: '𝐗', Y: '𝐘', Z: '𝐙',
  a: '𝐚', b: '𝐛', c: '𝐜', d: '𝐝', e: '𝐞', f: '𝐟', g: '𝐠', h: '𝐡', i: '𝐢',
  j: '𝐣', k: '𝐤', l: '𝐥', m: '𝐦', n: '𝐧', o: '𝐨', p: '𝐩', q: '𝐪', r: '𝐫',
  s: '𝐬', t: '𝐭', u: '𝐮', v: '𝐯', w: '𝐰', x: '𝐱', y: '𝐲', z: '𝐳',
  0: '𝟎', 1: '𝟏', 2: '𝟐', 3: '𝟑', 4: '𝟒', 5: '𝟓', 6: '𝟔', 7: '𝟕', 8: '𝟖', 9: '𝟗'
}

const SMALL_CAPS_MAP = {
  a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ғ', g: 'ɢ', h: 'ʜ', i: 'ɪ',
  j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ',
  s: 's', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ'
}

function toSpecialLetters(input) {
  return String(input || '').split('').map((ch) => SPECIAL_LETTERS_MAP[ch] || ch).join('')
}

function toSmallCaps(input) {
  return String(input || '').toLowerCase().split('').map((ch) => SMALL_CAPS_MAP[ch] || ch).join('')
}

function formatCategorySection(cat, prefix) {
  const list = getCommandsByCategory(cat)
  if (!list.length) return ''
  const rawLabel = CATEGORY_LABELS[cat] || cat.toUpperCase()
  const styledLabel = toSpecialLetters(rawLabel)
  const totalTriggers = list.reduce((sum, c) => sum + c.allNames.length, 0)
  const items = list.map((c) => {
    const namesStr = c.allNames.map((n) => `${prefix}${n}`).join(', ')
    return `  ◈ ${namesStr}`
  })
  return (
    `┏━━✦ ${styledLabel} 〔${toSpecialLetters(list.length)}/${toSpecialLetters(totalTriggers)}〕\n` +
    items.join('\n') +
    `\n┗━━━━━━━━━━━━━━━━━━✦`
  )
}

// Strictly resolve this session's OWN botName & ownerName (never leak another user's brand)
function getOwnSessionIdentity(ctx) {
  const activeBotId = norm(ctx.botNumber || ctx.sock?.__aitmadSessionId || ctx.sock?.user?.id || ctx.sock?.user?.jid || '')
  const scope = activeBotId ? `session:${activeBotId}` : 'session:default'
  const rawBrand = getSessionBrand(activeBotId)
  const brandOwnerId = norm(rawBrand?.owner || '')
  const brandMatches = !brandOwnerId || !activeBotId || brandOwnerId === activeBotId

  const savedBotName = String(getSetting(scope, 'botName', '') || '').trim()
  const savedOwnerName = String(getSetting(scope, 'ownerName', '') || '').trim()

  const botName = savedBotName || (brandMatches && rawBrand?.name ? String(rawBrand.name).trim() : '') || 'AITMAD-MD BOT'
  const ownerName = savedOwnerName || (brandMatches && rawBrand?.ownerName ? String(rawBrand.ownerName).trim() : '') || 'Owner'

  return { activeBotId, scope, botName, ownerName }
}

function getCleanCategoryLabel(cat) {
  const raw = String(CATEGORY_LABELS[cat] || cat || 'OTHER')
  return raw.replace(/^[^\w]+/, '').trim().toUpperCase() || String(cat || 'OTHER').toUpperCase()
}

function formatCategoryBlock(cat, style = '4') {
  const list = getCommandsByCategory(cat)
  if (!list.length) return ''
  const label = getCleanCategoryLabel(cat)
  const names = list.map((c) => toSmallCaps(c.name))

  if (style === '1') {
    return (
      `\`『 ${label} 』\`\n` +
      `╭┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄⊷\n` +
      names.map((n) => `*│ ◈ ${n}*`).join('\n') +
      `\n╰┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄⊷`
    )
  }

  if (style === '2') {
    return (
      `\`《 ${label} 》\`\n` +
      `╭═══════════════════⊷\n` +
      names.map((n) => `*┃ ⬢ ${n}*`).join('\n') +
      `\n╰═══════════════════⊷`
    )
  }

  if (style === '3') {
    return (
      `\`【 ${label} 】\`\n` +
      `╭───────────────────⊷\n` +
      names.map((n) => `*┆ ✦ ${n}*`).join('\n') +
      `\n╰───────────────────⊷`
    )
  }

  // Style 4: Exact JAWAD-MD style design with our bot's real commands
  return (
    `\`『 ${label} 』\`\n` +
    `╭───────────────────⊷\n` +
    names.map((n) => `*┋ ⬡ ${n}*`).join('\n') +
    `\n╰───────────────────⊷`
  )
}

function splitLongSection(sectionText) {
  return [sectionText]
}

async function sendMenuMediaIfConfigured(ctx, text) {
  const { scope } = getOwnSessionIdentity(ctx)
  const menuDp = getSetting(scope, 'menuDp', '') || getSetting(scope, 'menuPic', '')
  const menuAudio = getSetting(scope, 'menuAudio', '')

  if (menuDp) {
    try {
      const imgBuf = await fetchBuffer(menuDp)
      await ctx.send({ image: imgBuf, caption: text })
    } catch (_) {
      await ctx.reply(text)
    }
  } else {
    await ctx.reply(text)
  }

  if (menuAudio) {
    try {
      const audBuf = await fetchBuffer(menuAudio)
      await ctx.send({ audio: audBuf, mimetype: 'audio/mpeg', ptt: false })
    } catch (_) {}
  }
}

async function sendFullMenu(ctx) {
  const { scope, botName, ownerName } = getOwnSessionIdentity(ctx)
  const prefix = ctx.prefix
  const filter = String(ctx.text || '').trim().toLowerCase()
  const categories = getCategories()
  const activeStyleRaw = String(getSetting(scope, 'menuStyle', '') || getSetting('global', 'menuStyle', '4')).trim()
  const style = ['1', '2', '3', '4'].includes(activeStyleRaw) ? activeStyleRaw : '4'

  if (filter) {
    const matchedCat = categories.find(
      (c) => c === filter || c.includes(filter) || SECTION_SHORTCUTS[c] === filter
    )
    if (!matchedCat) {
      return ctx.reply(
        `❌ Section *"${ctx.text}"* nahi mila.\nAvailable: ${categories.join(', ')}`
      )
    }
    const sec = formatCategoryBlock(matchedCat, style)
    return ctx.reply(`${sec}\n\n> *© ᴘᴏᴡᴇʀᴇᴅ ʙʏ ${ownerName}*`)
  }

  const totalNames = getTotalCommandNamesCount()
  const uptimeText = formatUptime(Date.now() - BOT_START_TIME)
  const botMode = String(getSetting(scope, 'mode', 'public') || 'public').toLowerCase()
  const ownerSmall = ownerName

  const sections = []
  for (const cat of categories) {
    const sec = formatCategoryBlock(cat, style)
    if (sec) sections.push(sec)
  }

  let header = ''
  if (style === '1') {
    header =
      `*╭┄───〔 ${botName} 〕───┄⊷*\n` +
      `*│◈ Owner:* ${ownerSmall}\n` +
      `*│◈ Commands:* ${totalNames}\n` +
      `*│◈ Runtime:* ${uptimeText}\n` +
      `*│◈ Prefix:* ${prefix}\n` +
      `*│◈ Mode:* ${botMode}\n` +
      `*│◈ Version:* ${toSmallCaps('ultra')}\n` +
      `*╰┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄⊷*`
  } else if (style === '2') {
    header =
      `*╭═══〔 ${botName} 〕═══⊷*\n` +
      `*┃⬢ Owner:* ${ownerSmall}\n` +
      `*┃⬢ Commands:* ${totalNames}\n` +
      `*┃⬢ Runtime:* ${uptimeText}\n` +
      `*┃⬢ Prefix:* ${prefix}\n` +
      `*┃⬢ Mode:* ${botMode}\n` +
      `*┃⬢ Version:* ${toSmallCaps('ultra')}\n` +
      `*╰═══════════════════⊷*`
  } else if (style === '3') {
    header =
      `*╭───〔 ✦ ${botName} ✦ 〕───⊷*\n` +
      `*┆✦ Owner:* ${ownerSmall}\n` +
      `*┆✦ Commands:* ${totalNames}\n` +
      `*┆✦ Runtime:* ${uptimeText}\n` +
      `*┆✦ Prefix:* ${prefix}\n` +
      `*┆✦ Mode:* ${botMode}\n` +
      `*┆✦ Version:* ${toSmallCaps('ultra')}\n` +
      `*╰───────────────────⊷*`
  } else {
    // Style 4 (Default): Exact JAWAD-MD style header with THIS logged-in user's own botName & ownerName
    header =
      `*╭┈───〔 ${botName} 〕┈───⊷*\n` +
      `*├✦ Owner:* ${ownerSmall}\n` +
      `*├✦ Commands:* ${totalNames}\n` +
      `*├✦ Runtime:* ${uptimeText}\n` +
      `*├✦ Prefix:* ${prefix}\n` +
      `*├✦ Mode:* ${botMode}\n` +
      `*├✦ Version:* ${toSmallCaps('ultra')}\n` +
      `*╰───────────────────⊷*`
  }

  const footer = `\n\n> *© ᴘᴏᴡᴇʀᴇᴅ ʙʏ ${ownerSmall}*`
  const fullSingleMessage = `${header}\n\n${sections.join('\n')}${footer}`
  await sendMenuMediaIfConfigured(ctx, fullSingleMessage)
}

registerCommand({
  name: ['setmenu', 'menustyle'],
  category: 'system',
  ownerOnly: true,
  description: 'Select menu style (1, 2, 3, or 4)',
  usage: 'setmenu <1|2|3|4>',
  handler: async (ctx) => {
    const { scope } = getOwnSessionIdentity(ctx)
    const { setSetting } = require('../lib/core')
    const choice = String(ctx.text || '').trim()

    const names = {
      '1': 'Ultra Dashed (◈)',
      '2': 'Royal Hex (⬢)',
      '3': 'Starlight Capsule (✦)',
      '4': 'Jawad-MD Classic (⬡)'
    }

    if (!['1', '2', '3', '4'].includes(choice)) {
      const cur = String(getSetting(scope, 'menuStyle', '4'))
      return ctx.reply(
        `🎨 *Menu Styles*\n\n` +
        `• Current: *Style ${cur} (${names[cur] || names['4']})*\n` +
        `• \`${ctx.prefix}setmenu 1\` — Ultra Dashed (◈)\n` +
        `• \`${ctx.prefix}setmenu 2\` — Royal Hex (⬢)\n` +
        `• \`${ctx.prefix}setmenu 3\` — Starlight Capsule (✦)\n` +
        `• \`${ctx.prefix}setmenu 4\` — Jawad-MD Classic (⬡)`
      )
    }

    setSetting(scope, 'menuStyle', choice)
    return ctx.reply(`✅ Menu style *${choice} — ${names[choice]}* activate ho gaya!\nAb \`${ctx.prefix}menu\` check karein.`)
  }
})

registerCommand({
  name: ['alive', 'bot'],
  category: 'system',
  description: 'Check if bot is online and view system stats',
  usage: 'alive',
  handler: async (ctx) => {
    const scope = sessionModeKey(ctx.botNumber)
    const brand = getSessionBrand(ctx.botNumber)
    const botName = getSetting(scope, 'botName', brand?.name || 'AITMAD-MD BOT')
    const uptime = formatUptime(Date.now() - BOT_START_TIME)
    const memUsed = (process.memoryUsage().rss / 1024 / 1024).toFixed(1)
    const totalCmds = getTotalCommandNamesCount()
    await ctx.reply(
      `🤖 *${botName} IS ONLINE*\n\n` +
      `• *Status:* Active ✅\n` +
      `• *Uptime:* ${uptime}\n` +
      `• *Total Commands:* ${totalCmds}\n` +
      `• *RAM:* ${memUsed} MB\n` +
      `• *Platform:* ${os.platform()} (${process.version})\n` +
      `• *Prefix:* \`${ctx.prefix}\`\n\n` +
      `Type *${ctx.prefix}menu* to view all commands.`
    )
  }
})

registerCommand({
  name: ['menu', 'help', 'allmenu', 'newmenu', 'renewedhelp'],
  category: 'system',
  description: 'Display complete menu with all commands and aliases',
  usage: 'menu [section_name]',
  handler: sendFullMenu
})

// Register dedicated separate section menu command for every category
for (const [cat, shortcut] of Object.entries(SECTION_SHORTCUTS)) {
  registerCommand({
    name: shortcut,
    category: 'system',
    description: `Open the ${cat} section commands`,
    usage: shortcut,
    handler: async (ctx) => {
      const sec = formatCategorySection(cat, ctx.prefix)
      if (!sec) return ctx.reply(`ℹ️ *${cat}* section abhi khali hai.`)
      const parts = splitLongSection(sec, 3600)
      for (const p of parts) await ctx.reply(p)
    }
  })
}

registerCommand({
  name: 'ping',
  category: 'system',
  description: 'Check bot response latency',
  usage: 'ping',
  handler: async (ctx) => {
    const t0 = Date.now()
    const sent = await ctx.reply('🏓 Pinging...')
    const latency = Date.now() - t0
    const mem = (process.memoryUsage().rss / 1024 / 1024).toFixed(1)
    const msg = `🏓 *Pong!*\n• *Speed:* ${latency} ms\n• *RAM:* ${mem} MB`
    if (sent?.key) {
      try {
        await ctx.sock.sendMessage(ctx.from, { text: msg, edit: sent.key })
        return
      } catch (_) {}
    }
    await ctx.reply(msg)
  }
})

registerCommand({
  name: 'uptime',
  category: 'system',
  description: 'Show bot uptime and host memory',
  usage: 'uptime',
  handler: async (ctx) => {
    const up = formatUptime(Date.now() - BOT_START_TIME)
    const sysUp = formatUptime(os.uptime() * 1000)
    await ctx.reply(`⏱️ *Bot Uptime:* ${up}\n🖥️ *Server Uptime:* ${sysUp}`)
  }
})

function normalizePairNumber(raw) {
  let digits = String(raw || '').replace(/[^0-9]/g, '')
  if (digits.startsWith('00')) digits = digits.slice(2)
  if (digits.length === 11 && digits.startsWith('03')) digits = '92' + digits.slice(1)
  return digits
}

async function handlePairCommand(ctx, modeLabel) {
  const num = normalizePairNumber(ctx.text || '')
  if (!num || num.length < 10 || num.length > 15) {
    return ctx.reply(`Usage: ${ctx.prefix}${modeLabel} <phone_number>\nExample: ${ctx.prefix}${modeLabel} 923001234567`)
  }
  try {
    await ctx.reply(`⏳ Generating pairing code for *+${num}*...`)
    const sm = global.SessionManager
    if (sm && typeof sm.requestOnDemandPairingCode === 'function') {
      const brand = getSessionBrand(num)
      const res = await sm.requestOnDemandPairingCode(num, {
        botName: brand?.name || '',
        ownerName: brand?.ownerName || ''
      })
      const code = typeof res === 'string' ? res : (res?.code || '')
      if (!code) throw new Error('Empty pairing code returned by WhatsApp.')
      return ctx.reply(
        `🔗 *WhatsApp Pairing Code (${modeLabel.toUpperCase()})*\n\n` +
        `• *Number:* +${res?.phone || num}\n` +
        `• *Code:* \`${code}\`\n\n` +
        `WhatsApp > Linked Devices > Link with phone number me yeh code enter karein.`
      )
    }
    if (sm && typeof sm.requestPairingCode === 'function') {
      const res = await sm.requestPairingCode(num)
      const code = typeof res === 'string' ? res : (res?.code || '')
      if (!code) throw new Error('Empty pairing code returned by WhatsApp.')
      return ctx.reply(
        `🔗 *WhatsApp Pairing Code (${modeLabel.toUpperCase()})*\n\n` +
        `• *Number:* +${num}\n` +
        `• *Code:* \`${code}\`\n\n` +
        `WhatsApp > Linked Devices > Link with phone number me yeh code enter karein.`
      )
    }
    return ctx.reply(`⚠️ SessionManager pairing service available nahi hai. Bot restart kar ke dobara try karein.`)
  } catch (err) {
    await ctx.reply(`❌ Pairing fail: ${err?.message || err}`)
  }
}

registerCommand({
  name: ['pair', 'pair1'],
  category: 'system',
  description: 'Generate WhatsApp Web pairing code for a number',
  usage: 'pair <number>',
  handler: (ctx) => handlePairCommand(ctx, 'pair')
})

registerCommand({
  name: 'pair2',
  category: 'system',
  description: 'Alternate WhatsApp pairing code generator',
  usage: 'pair2 <number>',
  handler: (ctx) => handlePairCommand(ctx, 'pair2')
})