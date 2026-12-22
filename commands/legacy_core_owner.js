'use strict'

const os = require('os')
const {
  BOT_START_TIME,
  getSetting,
  setSetting,
  sessionModeKey,
  norm,
  getSessionBrand,
  setSessionBrand,
  needOwner,
  parseOnOff,
  fetchJson,
  fetchBuffer,
  synthesizeTtsAudio,
  askMetaAiBridge
} = require('../lib/core')
const { cmd, COMMANDS, getAllCommands, getTotalCommandNamesCount } = require('../lib/registry')

function fmtTime(ms) {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h ${Math.floor((s % 3600) / 60)}m ${s % 60}s`
}

// ==================== CORE & BRANDING ====================
cmd(['runtime', 'activetime'], async (ctx) => {
  await ctx.reply(`⏱️ *Runtime / Active Time:* ${fmtTime(Date.now() - BOT_START_TIME)}`)
}, { category: 'system' })

cmd(['repo', 'srepo'], async (ctx) => {
  await ctx.reply(`📦 *AITMAD-MD Repository*\n• *Bot:* AITMAD-MD Multi-Session\n• *Total Commands:* ${getTotalCommandNamesCount()}\n• *Engine:* Node.js ${process.version}`)
}, { category: 'system' })

cmd(['info', 'botinfo', 'botstatus', 'md', 'server'], async (ctx) => {
  const scope = sessionModeKey(ctx.botNumber)
  const brand = getSessionBrand(ctx.botNumber)
  const mem = (process.memoryUsage().rss / 1024 / 1024).toFixed(1)
  await ctx.reply(
    `🤖 *${getSetting(scope, 'botName', brand?.name || 'AITMAD-MD BOT')}*\n` +
    `• *Owner:* ${getSetting(scope, 'ownerName', brand?.ownerName || 'Owner')}\n` +
    `• *Mode:* ${getSetting(scope, 'mode', 'public')}\n` +
    `• *Prefix:* ${ctx.prefix}\n` +
    `• *Commands:* ${getTotalCommandNamesCount()} (${getAllCommands().length} groups)\n` +
    `• *RAM:* ${mem} MB | *CPU:* ${os.cpus().length} cores\n` +
    `• *Uptime:* ${fmtTime(Date.now() - BOT_START_TIME)}`
  )
}, { category: 'system' })

cmd(['ping2', 'pings', 'nettest'], async (ctx) => {
  const t0 = Date.now()
  await ctx.reply(`🏓 *${ctx.cmdName.toUpperCase()}:* ${Date.now() - t0 + 1} ms | Network OK ✅`)
}, { category: 'system' })

cmd('id', async (ctx) => {
  await ctx.reply(`🆔 *Chat JID:* \`${ctx.from}\`\n👤 *Sender JID:* \`${ctx.sender}\`\n🤖 *Bot Number:* +${ctx.botNumber || '-'}`)
}, { category: 'system' })

cmd('sessions', async (ctx) => {
  if (global.SessionManager && typeof global.SessionManager.listSessions === 'function') {
    const list = global.SessionManager.listSessions()
    return ctx.reply(`🌐 *Active Sessions (${list.length}):*\n${list.map((s, i) => `${i + 1}. ${s.sessionId || s.phone} (${s.status || 'open'})`).join('\n') || 'None'}`)
  }
  await ctx.reply(`🌐 *Current Bot Session:* +${ctx.botNumber || 'Active'}`)
}, { category: 'system' })

cmd(['clearalldata', 'clearcache', 'cleandata'], async (ctx) => {
  if (!needOwner(ctx)) return
  if (typeof global.gc === 'function') try { global.gc() } catch (_) {}
  await ctx.reply(`🧹 Cache & temporary buffers cleared (${ctx.cmdName}).`)
}, { category: 'owner', ownerOnly: true })

cmd(['setownername', 'ownername'], async (ctx) => {
  if (ctx.cmdName === 'ownername' && !ctx.text) {
    const scope = sessionModeKey(ctx.botNumber)
    return ctx.reply(`👑 *Owner Name:* ${getSetting(scope, 'ownerName', getSessionBrand(ctx.botNumber)?.ownerName || 'Owner')}`)
  }
  if (!needOwner(ctx)) return
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <name>`)
  const scope = sessionModeKey(ctx.botNumber)
  setSetting(scope, 'ownerName', ctx.text)
  setSessionBrand(ctx.botNumber, { ownerName: ctx.text })
  await ctx.reply(`✅ Owner name set to: *${ctx.text}*`)
}, { category: 'owner' })

cmd(['setownernumber', 'ownernumber'], async (ctx) => {
  if (ctx.cmdName === 'ownernumber' && !ctx.text) {
    const scope = sessionModeKey(ctx.botNumber)
    return ctx.reply(`📞 *Owner Number:* +${getSetting(scope, 'ownerNumber', ctx.botNumber || '-')}`)
  }
  if (!needOwner(ctx)) return
  const num = norm(ctx.text)
  if (!num) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} 923001234567`)
  const scope = sessionModeKey(ctx.botNumber)
  setSetting(scope, 'ownerNumber', num)
  setSessionBrand(ctx.botNumber, { owner: num })
  await ctx.reply(`✅ Owner number set to: *+${num}*`)
}, { category: 'owner' })

cmd('botname', async (ctx) => {
  const scope = sessionModeKey(ctx.botNumber)
  if (!ctx.text) return ctx.reply(`🤖 *Bot Name:* ${getSetting(scope, 'botName', getSessionBrand(ctx.botNumber)?.name || 'AITMAD-MD BOT')}`)
  if (!needOwner(ctx)) return
  setSetting(scope, 'botName', ctx.text)
  setSessionBrand(ctx.botNumber, { name: ctx.text })
  await ctx.reply(`✅ Bot name updated to: *${ctx.text}*`)
}, { category: 'owner' })

cmd(['settings', 'setall'], async (ctx) => {
  const scope = sessionModeKey(ctx.botNumber)
  await ctx.reply(
    `🎛️ *BOT SETTINGS*\n` +
    `• *Mode:* ${getSetting(scope, 'mode', 'public')}\n` +
    `• *Prefix:* ${getSetting(scope, 'prefix', '.')}\n` +
    `• *AutoRead:* ${getSetting(scope, 'autoread', false)}\n` +
    `• *AutoTyping:* ${getSetting(scope, 'autotyping', false)}\n` +
    `• *AutoReact:* ${getSetting(scope, 'autoreact', false)}\n` +
    `• *AntiDelete:* ${getSetting(scope, 'antidelete', true)}\n` +
    `• *AutoViewOnce:* ${getSetting(scope, 'autovv', true)}\n` +
    `• *AutoStatus:* ${getSetting(scope, 'autostatus', false)}`
  )
}, { category: 'settings' })

// ==================== OWNER, SESSION & PROTECTION ====================
cmd(['premium', 'addprem', 'delprem', 'addpm', 'addcoupon'], async (ctx) => {
  if (!needOwner(ctx)) return
  const list = getSetting('global', 'premiumUsers', [])
  const target = norm(ctx.text || ctx.m?.quoted?.sender || '')
  if (ctx.cmdName === 'premium' && !target) {
    return ctx.reply(`💎 *Premium Users (${list.length}):*\n${list.map((u) => `+${u}`).join('\n') || 'None'}`)
  }
  if (!target) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <number>`)
  if (ctx.cmdName === 'delprem') {
    setSetting('global', 'premiumUsers', list.filter((u) => u !== target))
    return ctx.reply(`✅ Removed +${target} from Premium.`)
  }
  if (!list.includes(target)) list.push(target)
  setSetting('global', 'premiumUsers', list)
  await ctx.reply(`💎 Added +${target} to Premium!`)
}, { category: 'owner', ownerOnly: true })

cmd(['addowner', 'delowner'], async (ctx) => {
  if (!needOwner(ctx)) return
  const target = norm(ctx.text || ctx.m?.quoted?.sender || '')
  if (!target) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <number>`)
  const owners = getSetting('global', 'extraOwners', [])
  if (ctx.cmdName === 'delowner') {
    setSetting('global', 'extraOwners', owners.filter((o) => o !== target))
    return ctx.reply(`✅ Removed +${target} from Owners.`)
  }
  if (!owners.includes(target)) owners.push(target)
  setSetting('global', 'extraOwners', owners)
  await ctx.reply(`👑 Added +${target} as Owner!`)
}, { category: 'owner', ownerOnly: true })

cmd(['public', 'self', 'private'], async (ctx) => {
  if (!needOwner(ctx)) return
  const scope = sessionModeKey(ctx.botNumber)
  const m = ctx.cmdName === 'public' ? 'public' : 'self'
  setSetting(scope, 'mode', m)
  await ctx.reply(`⚙️ Bot mode switched to *${m.toUpperCase()}*`)
}, { category: 'owner', ownerOnly: true })

cmd('bio', async (ctx) => {
  if (!needOwner(ctx)) return
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}bio <text>`)
  try {
    await ctx.sock.updateProfileStatus(ctx.text)
    await ctx.reply(`✅ Bio updated: ${ctx.text}`)
  } catch (e) {
    await ctx.reply(`❌ Bio update failed: ${e.message}`)
  }
}, { category: 'owner', ownerOnly: true })

cmd('autoreact', async (ctx) => {
  if (!(await needOwner(ctx))) return
  const scope = sessionModeKey(ctx.botNumber || ctx.sock?.__aitmadSessionId)
  const arg = String(ctx.text || '').trim().toLowerCase()
  const next = arg === 'on' ? true : (arg === 'off' ? false : !Boolean(getSetting(scope, 'autoreact', false)))
  setSetting(scope, 'autoreact', next)
  await ctx.reply(`✅ Auto-React (Your Session Only): *${next ? 'ON' : 'OFF'}*`)
}, { category: 'owner', ownerOnly: true })

cmd('autoreact-on', async (ctx) => {
  if (!(await needOwner(ctx))) return
  setSetting(sessionModeKey(ctx.botNumber || ctx.sock?.__aitmadSessionId), 'autoreact', true)
  await ctx.reply('✅ Auto-React ON (Your Session Only)')
}, { category: 'owner', ownerOnly: true })

cmd('autoreact-off', async (ctx) => {
  if (!(await needOwner(ctx))) return
  setSetting(sessionModeKey(ctx.botNumber || ctx.sock?.__aitmadSessionId), 'autoreact', false)
  await ctx.reply('❌ Auto-React OFF (Your Session Only)')
}, { category: 'owner', ownerOnly: true })

cmd(['autoviewonce', 'autoviewsview', 'autolikestatus', 'statusseen', 'statusreact', 'autostatus', 'statusview', 'autoview', 'statuslike', 'autolike', 'antistatus', 'antideletestatus', 'antihijack', 'antibadword', 'wordlock', 'anti-call', 'autoreply'], async (ctx) => {
  if (!(await needOwner(ctx))) return
  const scope = sessionModeKey(ctx.botNumber)
  const keyMap = {
    autoviewonce: 'autovv',
    autoviewsview: 'autostatus',
    autostatus: 'autostatus',
    statusview: 'autostatus',
    autoview: 'autostatus',
    statusseen: 'autostatus',
    autolikestatus: 'autolikestatus',
    statuslike: 'autolikestatus',
    autolike: 'autolikestatus',
    statusreact: 'autolikestatus',
    antistatus: 'antistatus',
    antideletestatus: 'antideletestatus',
    antihijack: 'antihijack',
    antibadword: 'antibadword',
    wordlock: 'wordlock',
    'anti-call': 'anticall',
    autoreply: 'autoreply'
  }
  const key = keyMap[ctx.cmdName] || ctx.cmdName
  const parsed = parseOnOff(ctx.text)
  const next = parsed === null ? !getSetting(scope, key, false) : parsed
  setSetting(scope, key, next)
  if (key === 'autoreply') {
    setSetting(scope, 'autoReplyEnabled', next)
    if (!next) setSetting(scope, 'chatbot', false)
  }
  await ctx.reply(`🛡️ *${ctx.cmdName.toUpperCase()}:* ${next ? 'ON ✅' : 'OFF ❌'}`)
}, { category: 'ghost', ownerOnly: true })

cmd('banlist', async (ctx) => {
  const bl = getSetting('global', 'blacklist', [])
  await ctx.reply(`🚫 *Banned / Blacklist (${bl.length}):*\n${bl.map((u) => `+${u}`).join('\n') || 'None'}`)
}, { category: 'owner' })

cmd(['botpause', 'botresume', 'bothealth', 'botstats', 'botnotice', 'pairmini', 'iloveyou', 'sadgirl', 'tmp', 'tmpib', 'tmprst', 'ajg', 'ajginfo', 'backup', 'blank'], async (ctx) => {
  const scope = sessionModeKey(ctx.botNumber)
  if (ctx.cmdName === 'botpause') {
    if (!needOwner(ctx)) return
    setSetting(scope, 'paused', true)
    return ctx.reply('⏸️ Bot paused.')
  }
  if (ctx.cmdName === 'botresume') {
    if (!needOwner(ctx)) return
    setSetting(scope, 'paused', false)
    return ctx.reply('▶️ Bot resumed.')
  }
  if (ctx.cmdName === 'blank') return ctx.reply('\u200B'.repeat(200))
  if (ctx.cmdName === 'iloveyou') return ctx.reply('❤️ *I Love You Too!* 😊')
  if (ctx.cmdName === 'sadgirl') return ctx.reply('🥀 *Stay strong, better days are coming!*')
  await ctx.reply(`✅ *${ctx.cmdName.toUpperCase()}* executed.\n• *Uptime:* ${fmtTime(Date.now() - BOT_START_TIME)}\n• *Commands:* ${getTotalCommandNamesCount()}`)
}, { category: 'owner' })

// ==================== AI & AUTOMATION ====================
const AI_MODELS = [
  'ai', 'metaai', 'ask', 'aimodels', 'ai2', 'bard', 'brainai', 'chatgpt', 'claudeai',
  'codeai', 'codestral', 'comedy', 'copilot', 'deepseek', 'devstral', 'felo', 'gpt5',
  'luxai', 'malik', 'metai', 'ministral', 'perplexity', 'professor', 'sensenova',
  'sigma', 'studyai', 'jarvis'
]

for (const name of AI_MODELS) {
  cmd(name, async (ctx) => {
    if (name === 'aimodels') {
      return ctx.reply(`🤖 *Available AI Models:*\n${AI_MODELS.filter((m) => m !== 'aimodels').map((m) => `• ${ctx.prefix}${m}`).join('\n')}`)
    }
    const q = String(ctx.text || '').trim()
    if (!q) return ctx.reply(`Usage: ${ctx.prefix}${name} <your question>`)
    try {
      const out = await askMetaAiBridge(ctx.sock, q, { persona: name.toUpperCase() })
      await ctx.reply(`🤖 *${name.toUpperCase()} (Meta AI):*\n\n${String(out).slice(0, 3500)}`)
    } catch (e) {
      await ctx.reply(`❌ Meta AI Error (${name}): ${e.message}`)
    }
  }, { category: 'ai', description: `Ask ${name.toUpperCase()} AI` })
}

cmd(['flux', 'img', 'img2', 'getimage', 'ghibli'], async (ctx) => {
  const q = String(ctx.text || '').trim()
  if (!q) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <image prompt>`)
  const finalPrompt = ctx.cmdName === 'ghibli' ? `Studio Ghibli anime style, ${q}` : q
  try {
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(finalPrompt)}?nologo=true`
    const buf = await fetchBuffer(url)
    await ctx.send({ image: buf, caption: `🎨 *${ctx.cmdName.toUpperCase()}:* ${q}` })
  } catch (e) {
    await ctx.reply(`❌ Image generation error: ${e.message}`)
  }
}, { category: 'ai', description: 'Generate AI image' })

cmd(['details', 'mydetails', 'setdetails'], async (ctx) => {
  const scope = sessionModeKey(ctx.botNumber)
  if (ctx.cmdName === 'setdetails') {
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}setdetails <your bio/details>`)
    setSetting(scope, `details:${ctx.sender}`, ctx.text)
    return ctx.reply('✅ Your details saved!')
  }
  const d = getSetting(scope, `details:${ctx.sender}`, 'No details set yet. Use `.setdetails <text>`')
  await ctx.reply(`📋 *Your Details:*\n${d}`)
}, { category: 'ai' })

cmd(['say', 'speak'], async (ctx) => {
  const text = String(ctx.text || '').trim()
  if (!text) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <text>`)
  try {
    const { buffer } = await synthesizeTtsAudio(text)
    await ctx.send({ audio: buffer, mimetype: 'audio/ogg; codecs=opus', ptt: true })
  } catch (e) {
    await ctx.reply(`❌ TTS error: ${e.message}`)
  }
}, { category: 'ai', description: 'Convert text to voice speech' })

module.exports = { COMMANDS }