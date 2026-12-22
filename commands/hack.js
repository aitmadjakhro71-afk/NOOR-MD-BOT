'use strict'

const os = require('os')
const {
  BOT_START_TIME,
  getSetting,
  setSetting,
  sessionModeKey,
  parseOnOff,
  needAdmin,
  needBotAdmin,
  needOwner,
  getGroupMeta,
  fetchBuffer,
  norm,
  toJid
} = require('../lib/core')
const { registerCommand } = require('../lib/registry')

// Defensive Group & Bot Security Toggles
function registerDefenseToggle(name, key, label, scopeType = 'group') {
  registerCommand({
    name,
    category: 'hack',
    description: `Toggle ${label}`,
    usage: `${name} on/off`,
    handler: async (ctx) => {
      if (scopeType === 'group' && !(await needAdmin(ctx))) return
      if (scopeType === 'session' && !(await needOwner(ctx))) return
      const scope = scopeType === 'group' ? ctx.from : sessionModeKey(ctx.botNumber)
      const on = parseOnOff(ctx.text)
      if (on === null) {
        const cur = getSetting(scope, key, false)
        return ctx.reply(`🛡️ *${label}:* ${cur ? 'ACTIVE ✅' : 'OFF ❌'}\nUsage: ${ctx.prefix}${name} on/off`)
      }
      setSetting(scope, key, on)
      await ctx.reply(`🛡️ *${label}* is now *${on ? 'ACTIVE ✅' : 'OFF ❌'}*.`)
    }
  })
}

registerDefenseToggle('antiraid', 'antiraid', 'Group Anti-Raid Guard', 'group')
registerDefenseToggle('attackdetect', 'attackdetect', 'Spam/Link Attack Detector', 'group')
registerDefenseToggle('floodguard', 'floodguard', 'Message Flood Guard', 'group')
registerDefenseToggle('raidblock', 'raidblock', 'Auto Raid Blocker', 'group')
registerDefenseToggle('gcguard', 'gcguard', 'Full Group Security Guard', 'group')
registerDefenseToggle('gcsentinel', 'gcsentinel', 'Group Sentinel Monitor', 'group')
registerDefenseToggle('botshield', 'botshield', 'Bot Anti-Spam Shield', 'session')
registerDefenseToggle('sessionguard', 'sessionguard', 'Session Integrity Guard', 'session')
registerDefenseToggle('systemghost', 'systemghost', 'System Stealth Mode', 'session')
registerDefenseToggle('darkmode', 'darkmode', 'Dark Cyber Theme Mode', 'session')
registerDefenseToggle('godmode', 'godmode', 'Owner GodMode (Elevated Bypass)', 'session')
registerDefenseToggle('rootmode', 'rootmode', 'Root Diagnostics Mode', 'session')
registerDefenseToggle('zerotrace', 'zerotrace', 'Zero-Trace Log Minimization', 'session')

registerCommand({
  name: 'gclock',
  category: 'hack',
  adminOnly: true,
  description: 'Lock group messages to admins only',
  usage: 'gclock',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    await ctx.sock.groupSettingUpdate(ctx.from, 'announcement')
    setSetting(ctx.from, 'locked', true)
    await ctx.reply('🔒 *Group Locked!* Only admins can send messages now.')
  }
})

registerCommand({
  name: 'gcrestore',
  category: 'hack',
  adminOnly: true,
  description: 'Restore group to open messaging and clear emergency locks',
  usage: 'gcrestore',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    await ctx.sock.groupSettingUpdate(ctx.from, 'not_announcement')
    setSetting(ctx.from, 'locked', false)
    setSetting(ctx.from, 'panicmode', false)
    await ctx.reply('🔓 *Group Restored!* Standard member messaging enabled.')
  }
})

registerCommand({
  name: 'panicmode',
  category: 'hack',
  adminOnly: true,
  description: 'Emergency lock group & enable antilink + antibot + antiraid',
  usage: 'panicmode on/off',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    const on = parseOnOff(ctx.text)
    const target = on === null ? !getSetting(ctx.from, 'panicmode', false) : on
    setSetting(ctx.from, 'panicmode', target)
    setSetting(ctx.from, 'antilink', target)
    setSetting(ctx.from, 'antibot', target)
    setSetting(ctx.from, 'antiraid', target)
    await ctx.sock.groupSettingUpdate(ctx.from, target ? 'announcement' : 'not_announcement')
    await ctx.reply(
      target
        ? '🚨 *PANIC MODE ON!* Group locked + Anti-Link, Anti-Bot, Anti-Raid activated.'
        : '✅ *PANIC MODE OFF!* Group reopened to normal.'
    )
  }
})

registerCommand({
  name: 'gcscan',
  category: 'hack',
  adminOnly: true,
  description: 'Audit current group security & moderation configuration',
  usage: 'gcscan',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx))) return
    const meta = await getGroupMeta(ctx.sock, ctx.from, true)
    const admins = (meta?.participants || []).filter((p) => p.admin).length
    const total = (meta?.participants || []).length
    const flag = (k) => (getSetting(ctx.from, k, false) ? 'ON ✅' : 'OFF ❌')
    await ctx.reply(
      `🔍 *GROUP SECURITY AUDIT*\n\n` +
      `• *Group:* ${meta?.subject || ctx.from}\n` +
      `• *Members:* ${total} (${admins} admins)\n` +
      `• *Locked (Announcement):* ${meta?.announce ? 'YES 🔒' : 'NO 🔓'}\n` +
      `• *Anti-Link:* ${flag('antilink')}\n` +
      `• *Anti-Bot:* ${flag('antibot')}\n` +
      `• *Anti-Badword:* ${flag('antibad')}\n` +
      `• *Anti-Raid:* ${flag('antiraid')}\n` +
      `• *Flood Guard:* ${flag('floodguard')}`
    )
  }
})

registerCommand({
  name: 'blacklistx',
  category: 'hack',
  ownerOnly: true,
  description: 'Add or remove a number from bot blacklist',
  usage: 'blacklistx <add|remove|list> [number/@user]',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const parts = (ctx.text || '').trim().split(/\s+/)
    const action = (parts[0] || 'list').toLowerCase()
    const list = getSetting('global', 'blacklist', [])
    const target = norm(ctx.m.mentionedJid?.[0] || ctx.m.quoted?.sender || parts[1] || '')

    if (action === 'add' && target) {
      if (!list.includes(target)) list.push(target)
      setSetting('global', 'blacklist', list)
      return ctx.reply(`⛔ Added +${target} to bot blacklist.`)
    }
    if ((action === 'remove' || action === 'del') && target) {
      const next = list.filter((n) => n !== target)
      setSetting('global', 'blacklist', next)
      return ctx.reply(`✅ Removed +${target} from bot blacklist.`)
    }
    await ctx.reply(`⛔ *Blacklisted Numbers (${list.length}):*\n${list.length ? list.map((n) => `• +${n}`).join('\n') : '_Empty_'}`)
  }
})

registerCommand({
  name: 'authscan',
  category: 'hack',
  ownerOnly: true,
  description: 'Inspect bot own WhatsApp session auth state',
  usage: 'authscan',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const registered = Boolean(ctx.sock?.authState?.creds?.registered)
    const me = ctx.sock?.user?.id || 'Unknown'
    await ctx.reply(
      `🔐 *BOT AUTH SCAN*\n\n` +
      `• *Session JID:* ${me}\n` +
      `• *Registered:* ${registered ? 'YES ✅' : 'NO ❌'}\n` +
      `• *Platform:* ${os.platform()} ${os.arch()}\n` +
      `• *Session Guard:* ${getSetting(sessionModeKey(ctx.botNumber), 'sessionguard', false) ? 'ON ✅' : 'OFF ❌'}`
    )
  }
})

registerCommand({
  name: 'tokencheck',
  category: 'hack',
  ownerOnly: true,
  description: 'Verify configured bot API keys/env presence (masked)',
  usage: 'tokencheck',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const mask = (v) => (v ? `Configured ✅ (${String(v).slice(0, 4)}***)` : 'Not Set (Using Keyless Fallback)')
    await ctx.reply(
      `🔑 *BOT TOKEN / ENV CHECK*\n\n` +
      `• *GEMINI_API_KEY:* ${mask(process.env.GEMINI_API_KEY)}\n` +
      `• *OPENAI_API_KEY:* ${mask(process.env.OPENAI_API_KEY)}\n` +
      `• *MISTRAL_API_KEY:* ${mask(process.env.MISTRAL_API_KEY)}`
    )
  }
})

registerCommand({
  name: 'cyberstatus',
  category: 'hack',
  description: 'Display cyberpunk-styled bot system telemetry',
  usage: 'cyberstatus',
  handler: async (ctx) => {
    const up = Math.floor((Date.now() - BOT_START_TIME) / 1000)
    const ram = (process.memoryUsage().rss / 1024 / 1024).toFixed(1)
    await ctx.reply(
      `\`\`\`\n` +
      `[SYS::CYBER_TELEMETRY]\n` +
      `STATUS   : ONLINE\n` +
      `UPTIME   : ${up}s\n` +
      `MEM_RSS  : ${ram} MB\n` +
      `NODE_VER : ${process.version}\n` +
      `SHIELD   : ACTIVE\n` +
      `\`\`\``
    )
  }
})

registerCommand({
  name: 'logtrace',
  category: 'hack',
  ownerOnly: true,
  description: 'Show recent runtime process & memory diagnostics',
  usage: 'logtrace',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const mem = process.memoryUsage()
    await ctx.reply(
      `📜 *SYSTEM LOG TRACE*\n\n` +
      `• *Heap Used:* ${(mem.heapUsed / 1024 / 1024).toFixed(2)} MB\n` +
      `• *Heap Total:* ${(mem.heapTotal / 1024 / 1024).toFixed(2)} MB\n` +
      `• *PID:* ${process.pid}\n` +
      `• *Load Avg:* ${os.loadavg().map((n) => n.toFixed(2)).join(', ')}`
    )
  }
})

// Cyberpunk Visual / Text Effects
registerCommand({
  name: 'cyberlogo',
  category: 'hack',
  description: 'Generate a neon cyberpunk logo image for your text',
  usage: 'cyberlogo <name>',
  handler: async (ctx) => {
    const label = (ctx.text || 'AITMAD CYBER').trim()
    try {
      const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(`futuristic neon cyberpunk glowing logo badge with text ${label}, dark background, vector art`)}?width=768&height=768&nologo=true`
      const buf = await fetchBuffer(url, { timeout: 20000 })
      await ctx.send({ image: buf, caption: `⚡ *Cyber Logo:* ${label}` })
    } catch (e) {
      await ctx.reply(`❌ Cyber logo failed: ${e.message}`)
    }
  }
})

registerCommand({
  name: 'glitch',
  category: 'hack',
  description: 'Apply Zalgo/glitch effect to text',
  usage: 'glitch <text>',
  handler: async (ctx) => {
    const t = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!t) return ctx.reply(`Usage: ${ctx.prefix}glitch <text>`)
    const marks = ['\u030d', '\u030e', '\u0304', '\u0305', '\u033f', '\u0311', '\u0306', '\u0310']
    const out = Array.from(t).map((c) => (c === ' ' ? ' ' : c + marks[Math.floor(Math.random() * marks.length)] + marks[Math.floor(Math.random() * marks.length)])).join('')
    await ctx.reply(out)
  }
})

registerCommand({
  name: 'matrix',
  category: 'hack',
  description: 'Render Matrix digital rain banner with optional text',
  usage: 'matrix [text]',
  handler: async (ctx) => {
    const msg = (ctx.text || 'WAKE UP, NEO').toUpperCase()
    await ctx.reply(
      `\`\`\`\n` +
      `01 10 01 11 00 10 01 10\n` +
      `10 00 11 01 10 01 11 00\n` +
      `>> ${msg} <<\n` +
      `01 11 00 10 11 01 00 10\n` +
      `\`\`\``
    )
  }
})

registerCommand({
  name: 'neon',
  category: 'hack',
  description: 'Format text in neon cyberpunk frame',
  usage: 'neon <text>',
  handler: async (ctx) => {
    const t = (ctx.text || 'NEON').trim()
    await ctx.reply(`╔═⚡═══════════⚡═╗\n   ✨ *${t.toUpperCase()}* ✨\n╚═⚡═══════════⚡═╝`)
  }
})

registerCommand({
  name: 'terminal',
  category: 'hack',
  description: 'Format text as a Linux terminal output block',
  usage: 'terminal <command>',
  handler: async (ctx) => {
    const t = (ctx.text || 'whoami && uname -a').trim()
    await ctx.reply(`\`\`\`bash\nroot@aitmad-bot:~# ${t}\n[OK] Execution status: 0\n\`\`\``)
  }
})

registerCommand({
  name: 'hackerintro',
  category: 'hack',
  description: 'Display animated-style cyber intro banner',
  usage: 'hackerintro [name]',
  handler: async (ctx) => {
    const name = (ctx.text || ctx.pushName || 'OPERATOR').toUpperCase()
    await ctx.reply(`\`\`\`\n[INIT] Establishing encrypted link...\n[AUTH] Welcome, ${name}\n[MODE] Cyber-Defense Core Ready.\n\`\`\``)
  }
})

registerCommand({
  name: 'hackanim',
  category: 'hack',
  description: 'Play a harmless terminal-style progress animation',
  usage: 'hackanim [label]',
  handler: async (ctx) => {
    const label = (ctx.text || 'SYSTEM DIAGNOSTIC').trim()
    const sent = await ctx.reply(`\`\`\`\n[${label}] ░░░░░░░░░░ 0%\n\`\`\``)
    if (!sent?.key) return
    const steps = ['███░░░░░░░ 30%', '██████░░░░ 60%', '██████████ 100% [DONE]']
    for (const s of steps) {
      await new Promise((r) => setTimeout(r, 500))
      try { await ctx.sock.sendMessage(ctx.from, { text: `\`\`\`\n[${label}] ${s}\n\`\`\``, edit: sent.key }) } catch (_) {}
    }
  }
})

registerCommand({
  name: 'scanim',
  category: 'hack',
  description: 'Run a harmless visual scan animation in chat',
  usage: 'scanim [target_label]',
  handler: async (ctx) => {
    const label = (ctx.text || 'NETWORK NODES').trim()
    await ctx.reply(`📡 *Scanning ${label}...*\n\`\`\`\n[✓] Integrity: 100%\n[✓] Latency: Optimal\n[✓] Anomalies: 0\n\`\`\``)
  }
})
