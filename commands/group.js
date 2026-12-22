'use strict'

const {
  getSetting,
  setSetting,
  norm,
  toJid,
  needGroup,
  needAdmin,
  needBotAdmin,
  getGroupMeta,
  pick,
  groupGames
} = require('../lib/core')
const { registerCommand } = require('../lib/registry')

// ==================== GROUP MANAGEMENT & TAGGING ====================
registerCommand({
  name: 'add',
  category: 'group',
  adminOnly: true,
  groupOnly: true,
  description: 'Add a member to the group by phone number',
  usage: 'add <923001234567>',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    const num = norm(ctx.text || ctx.m.quoted?.sender)
    if (!num || num.length < 7) return ctx.reply(`Usage: ${ctx.prefix}add 923001234567`)
    await ctx.sock.groupParticipantsUpdate(ctx.from, [toJid(num)], 'add')
    await ctx.reply(`✅ Added/invited +${num}.`)
  }
})

registerCommand({
  name: 'admins',
  category: 'group',
  groupOnly: true,
  description: 'List all group admins',
  usage: 'admins',
  handler: async (ctx) => {
    if (!(await needGroup(ctx))) return
    const meta = await getGroupMeta(ctx.sock, ctx.from, true)
    const adms = (meta?.participants || []).filter((p) => p.admin)
    await ctx.send({
      text: `👑 *Group Admins (${adms.length}):*\n` + adms.map((p, i) => `${i + 1}. @${norm(p.id)}`).join('\n'),
      mentions: adms.map((p) => p.id)
    })
  }
})

registerCommand({ name: 'admincheck', category: 'group', groupOnly: true, description: 'Check if you are a group admin', usage: 'admincheck', handler: async (ctx) => { if (!(await needGroup(ctx))) return; ctx.reply(ctx.isAdmin ? '✅ You are an *Admin* in this group.' : '❌ You are a regular member.') } })
registerCommand({ name: 'botadmin', category: 'group', groupOnly: true, description: 'Check if the bot is a group admin', usage: 'botadmin', handler: async (ctx) => { if (!(await needGroup(ctx))) return; ctx.reply(ctx.isBotAdmin ? '✅ Bot is an *Admin* in this group.' : '❌ Bot is NOT an admin yet.') } })
registerCommand({ name: 'jid', category: 'group', description: 'Show current chat JID', usage: 'jid', handler: (ctx) => ctx.reply(`🆔 \`${ctx.from}\``) })

registerCommand({
  name: ['close', 'mute'],
  category: 'group',
  adminOnly: true,
  groupOnly: true,
  description: 'Mute group (only admins can send messages)',
  usage: 'close',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    await ctx.sock.groupSettingUpdate(ctx.from, 'announcement')
    await ctx.reply('🔒 Group muted — only admins can message.')
  }
})

registerCommand({
  name: ['open', 'unmute'],
  category: 'group',
  adminOnly: true,
  groupOnly: true,
  description: 'Open group (all members can send messages)',
  usage: 'open',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    await ctx.sock.groupSettingUpdate(ctx.from, 'not_announcement')
    await ctx.reply('🔓 Group opened — all members can message.')
  }
})

registerCommand({
  name: 'gcinfo',
  category: 'group',
  groupOnly: true,
  description: 'Show detailed group metadata',
  usage: 'gcinfo',
  handler: async (ctx) => {
    if (!(await needGroup(ctx))) return
    const meta = await getGroupMeta(ctx.sock, ctx.from, true)
    const adms = (meta?.participants || []).filter((p) => p.admin).length
    await ctx.reply(
      `👥 *GROUP INFO*\n\n` +
      `• *Name:* ${meta?.subject || 'N/A'}\n` +
      `• *JID:* \`${ctx.from}\`\n` +
      `• *Members:* ${meta?.participants?.length || 0}\n` +
      `• *Admins:* ${adms}\n` +
      `• *Muted:* ${meta?.announce ? 'Yes 🔒' : 'No 🔓'}\n` +
      `• *Description:*\n${meta?.desc || '_None_'}`
    )
  }
})

registerCommand({
  name: 'members',
  category: 'group',
  groupOnly: true,
  description: 'Show total member count & list',
  usage: 'members',
  handler: async (ctx) => {
    if (!(await needGroup(ctx))) return
    const meta = await getGroupMeta(ctx.sock, ctx.from, true)
    const parts = meta?.participants || []
    await ctx.reply(`👥 *Total Members:* ${parts.length}\n` + parts.slice(0, 50).map((p, i) => `${i + 1}. +${norm(p.id)}`).join('\n'))
  }
})

registerCommand({
  name: 'online',
  category: 'group',
  groupOnly: true,
  description: 'List active/recently seen members in group',
  usage: 'online',
  handler: async (ctx) => {
    if (!(await needGroup(ctx))) return
    const meta = await getGroupMeta(ctx.sock, ctx.from)
    const sample = (meta?.participants || []).slice(0, 15)
    await ctx.send({
      text: `🟢 *Active Group Members (${sample.length}):*\n` + sample.map((p) => `• @${norm(p.id)}`).join('\n'),
      mentions: sample.map((p) => p.id)
    })
  }
})

registerCommand({
  name: 'hidetag',
  category: 'group',
  adminOnly: true,
  groupOnly: true,
  description: 'Tag all group members silently without listing numbers',
  usage: 'hidetag <message>',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx))) return
    const meta = await getGroupMeta(ctx.sock, ctx.from)
    const mentions = (meta?.participants || []).map((p) => p.id)
    const msg = (ctx.text || ctx.m.quoted?.text || '📢 Attention everyone!').trim()
    await ctx.send({ text: msg, mentions })
  }
})

registerCommand({
  name: 'tagall',
  category: 'group',
  adminOnly: true,
  groupOnly: true,
  description: 'Mention every member in the group',
  usage: 'tagall [message]',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx))) return
    const meta = await getGroupMeta(ctx.sock, ctx.from)
    const mentions = (meta?.participants || []).map((p) => p.id)
    const header = ctx.text ? `📢 *${ctx.text}*\n\n` : '📢 *Tag All*\n\n'
    const body = mentions.map((j) => `• @${norm(j)}`).join('\n')
    await ctx.send({ text: header + body, mentions })
  }
})

registerCommand({
  name: 'tagadmin',
  category: 'group',
  groupOnly: true,
  description: 'Tag all group admins',
  usage: 'tagadmin [message]',
  handler: async (ctx) => {
    if (!(await needGroup(ctx))) return
    const meta = await getGroupMeta(ctx.sock, ctx.from)
    const adms = (meta?.participants || []).filter((p) => p.admin).map((p) => p.id)
    const msg = (ctx.text || 'Admins attention needed!').trim()
    await ctx.send({ text: `👑 *Admins:* ${msg}\n\n` + adms.map((j) => `@${norm(j)}`).join(' '), mentions: adms })
  }
})

registerCommand({
  name: 'staff',
  category: 'group',
  groupOnly: true,
  description: 'Display group owner & admin staff list',
  usage: 'staff',
  handler: async (ctx) => {
    if (!(await needGroup(ctx))) return
    const meta = await getGroupMeta(ctx.sock, ctx.from)
    const adms = (meta?.participants || []).filter((p) => p.admin)
    await ctx.send({
      text: `🏢 *GROUP STAFF (${meta?.subject || ''})*\n` + adms.map((p) => `• @${norm(p.id)} (${p.admin})`).join('\n'),
      mentions: adms.map((p) => p.id)
    })
  }
})

registerCommand({
  name: 'poll',
  category: 'group',
  groupOnly: true,
  description: 'Create a native WhatsApp poll',
  usage: 'poll Question | Option1 | Option2',
  handler: async (ctx) => {
    const parts = (ctx.text || '').split('|').map((s) => s.trim()).filter(Boolean)
    if (parts.length < 3) return ctx.reply(`Usage: ${ctx.prefix}poll Best language? | JS | Python | Go`)
    await ctx.send({ poll: { name: parts[0], values: parts.slice(1, 12), selectableCount: 1 } })
  }
})

registerCommand({
  name: 'rules',
  category: 'group',
  groupOnly: true,
  description: 'View or set group rules (admins can pass text to update)',
  usage: 'rules [new rules]',
  handler: async (ctx) => {
    if (!(await needGroup(ctx))) return
    if (ctx.text && (ctx.isAdmin || ctx.isOwner)) {
      setSetting(ctx.from, 'rules', ctx.text.trim())
      return ctx.reply('✅ Group rules updated!')
    }
    const meta = await getGroupMeta(ctx.sock, ctx.from)
    const r = getSetting(ctx.from, 'rules', meta?.desc || '1. Be respectful\n2. No spam or unauthorized links\n3. Follow admin instructions.')
    await ctx.reply(`📜 *GROUP RULES*\n\n${r}`)
  }
})

registerCommand({
  name: 'requestlist',
  category: 'group',
  adminOnly: true,
  groupOnly: true,
  description: 'View pending group join requests',
  usage: 'requestlist',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    const list = await ctx.sock.groupRequestParticipantsList(ctx.from)
    await ctx.reply(list?.length ? `📥 *Pending Requests (${list.length}):*\n` + list.map((r, i) => `${i + 1}. +${norm(r.jid)}`).join('\n') : '📭 No pending join requests.')
  }
})

registerCommand({
  name: 'rejectall',
  category: 'group',
  adminOnly: true,
  groupOnly: true,
  description: 'Reject all pending join requests',
  usage: 'rejectall',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    const list = await ctx.sock.groupRequestParticipantsList(ctx.from)
    if (!list?.length) return ctx.reply('📭 No pending join requests.')
    await ctx.sock.groupRequestParticipantsUpdate(ctx.from, list.map((r) => r.jid), 'reject')
    await ctx.reply(`❌ Rejected all *${list.length}* join requests.`)
  }
})

registerCommand({
  name: 'delpay',
  category: 'group',
  adminOnly: true,
  description: 'Clear saved payment details',
  usage: 'delpay',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx))) return
    setSetting('global', 'payDetails', '')
    await ctx.reply('🗑️ Saved payment details cleared.')
  }
})

// ==================== CHANNEL & GROUP AUTO-FORWARDER SUITE ====================
function registerForwarderSuite(prefixChar, label, scopeKey) {
  const getCfg = (ctx) => getSetting(ctx.botNumber || 'global', scopeKey, { enabled: false, dest: '', sources: [], names: [], footer: '' })
  const saveCfg = (ctx, cfg) => setSetting(ctx.botNumber || 'global', scopeKey, cfg)

  registerCommand({
    name: `${prefixChar}on`,
    category: 'group',
    description: `Enable ${label} auto-forwarder`,
    usage: `${prefixChar}on`,
    handler: async (ctx) => { const c = getCfg(ctx); c.enabled = true; saveCfg(ctx, c); await ctx.reply(`✅ *${label} Auto-Forwarder ON*`) }
  })
  registerCommand({
    name: `${prefixChar}off`,
    category: 'group',
    description: `Disable ${label} auto-forwarder`,
    usage: `${prefixChar}off`,
    handler: async (ctx) => { const c = getCfg(ctx); c.enabled = false; saveCfg(ctx, c); await ctx.reply(`❌ *${label} Auto-Forwarder OFF*`) }
  })
  registerCommand({
    name: `${prefixChar}status`,
    category: 'group',
    description: `Show ${label} forwarder configuration`,
    usage: `${prefixChar}status`,
    handler: async (ctx) => {
      const c = getCfg(ctx)
      await ctx.reply(
        `📡 *${label.toUpperCase()} FORWARDER STATUS*\n` +
        `• *Enabled:* ${c.enabled ? 'ON ✅' : 'OFF ❌'}\n` +
        `• *Destination:* ${c.dest || 'Not set'}\n` +
        `• *Sources:* ${c.sources.length}\n` +
        `• *Names:* ${c.names.length}\n` +
        `• *Footer:* ${c.footer || 'None'}`
      )
    }
  })
  registerCommand({
    name: `${prefixChar}setdest`,
    category: 'group',
    description: `Set ${label} forwarder destination JID`,
    usage: `${prefixChar}setdest <jid>`,
    handler: async (ctx) => {
      const dest = (ctx.text || ctx.from).trim()
      const c = getCfg(ctx); c.dest = dest; saveCfg(ctx, c)
      await ctx.reply(`✅ *${label} Destination* set to \`${dest}\``)
    }
  })
  registerCommand({
    name: `${prefixChar}addsource`,
    category: 'group',
    description: `Add source JID to ${label} forwarder`,
    usage: `${prefixChar}addsource <jid>`,
    handler: async (ctx) => {
      const src = (ctx.text || ctx.from).trim()
      const c = getCfg(ctx)
      if (!c.sources.includes(src)) c.sources.push(src)
      saveCfg(ctx, c)
      await ctx.reply(`✅ Added source \`${src}\` (${c.sources.length} total)`)
    }
  })
  registerCommand({
    name: `${prefixChar}remsource`,
    category: 'group',
    description: `Remove source JID from ${label} forwarder`,
    usage: `${prefixChar}remsource <jid>`,
    handler: async (ctx) => {
      const src = (ctx.text || ctx.from).trim()
      const c = getCfg(ctx)
      c.sources = c.sources.filter((s) => s !== src)
      saveCfg(ctx, c)
      await ctx.reply(`🗑️ Removed source \`${src}\``)
    }
  })
  registerCommand({
    name: `${prefixChar}listsources`,
    category: 'group',
    description: `List ${label} forwarder source JIDs`,
    usage: `${prefixChar}listsources`,
    handler: async (ctx) => {
      const c = getCfg(ctx)
      await ctx.reply(`📋 *${label} Sources (${c.sources.length}):*\n${c.sources.length ? c.sources.map((s, i) => `${i + 1}. \`${s}\``).join('\n') : '_Empty_'}`)
    }
  })
  registerCommand({
    name: `${prefixChar}addname`,
    category: 'group',
    description: `Add a caption/tag name to ${label} forwarder`,
    usage: `${prefixChar}addname <name>`,
    handler: async (ctx) => {
      if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}${prefixChar}addname <name>`)
      const c = getCfg(ctx); c.names.push(ctx.text.trim()); saveCfg(ctx, c)
      await ctx.reply(`✅ Added name: *${ctx.text.trim()}*`)
    }
  })
  registerCommand({
    name: `${prefixChar}remname`,
    category: 'group',
    description: `Remove a name by index or text from ${label} forwarder`,
    usage: `${prefixChar}remname <index|name>`,
    handler: async (ctx) => {
      const c = getCfg(ctx)
      const idx = parseInt(ctx.text, 10)
      if (Number.isFinite(idx) && idx >= 1 && idx <= c.names.length) c.names.splice(idx - 1, 1)
      else c.names = c.names.filter((n) => n.toLowerCase() !== String(ctx.text || '').trim().toLowerCase())
      saveCfg(ctx, c)
      await ctx.reply(`🗑️ Updated names (${c.names.length} remaining).`)
    }
  })
  registerCommand({
    name: `${prefixChar}editname`,
    category: 'group',
    description: `Edit a saved name by index`,
    usage: `${prefixChar}editname <index> <new_name>`,
    handler: async (ctx) => {
      const parts = (ctx.text || '').trim().split(/\s+/)
      const idx = parseInt(parts[0], 10)
      const val = parts.slice(1).join(' ')
      const c = getCfg(ctx)
      if (!Number.isFinite(idx) || idx < 1 || idx > c.names.length || !val) {
        return ctx.reply(`Usage: ${ctx.prefix}${prefixChar}editname <1-${c.names.length || 1}> <new_name>`)
      }
      c.names[idx - 1] = val
      saveCfg(ctx, c)
      await ctx.reply(`✅ Updated #${idx} to *${val}*.`)
    }
  })
  registerCommand({
    name: `${prefixChar}listnames`,
    category: 'group',
    description: `List saved names for ${label} forwarder`,
    usage: `${prefixChar}listnames`,
    handler: async (ctx) => {
      const c = getCfg(ctx)
      await ctx.reply(`📝 *${label} Names (${c.names.length}):*\n${c.names.length ? c.names.map((n, i) => `${i + 1}. ${n}`).join('\n') : '_Empty_'}`)
    }
  })
  registerCommand({
    name: `${prefixChar}clearnames`,
    category: 'group',
    description: `Clear all saved names for ${label} forwarder`,
    usage: `${prefixChar}clearnames`,
    handler: async (ctx) => { const c = getCfg(ctx); c.names = []; saveCfg(ctx, c); await ctx.reply(`🗑️ Cleared all ${label} names.`) }
  })
  registerCommand({
    name: `${prefixChar}footer`,
    category: 'group',
    description: `Set footer text for ${label} forwarder`,
    usage: `${prefixChar}footer <text>`,
    handler: async (ctx) => { const c = getCfg(ctx); c.footer = (ctx.text || '').trim(); saveCfg(ctx, c); await ctx.reply(`✅ ${label} footer updated.`) }
  })
  registerCommand({
    name: `${prefixChar}guide`,
    category: 'group',
    description: `Show setup guide for ${label} forwarder`,
    usage: `${prefixChar}guide`,
    handler: async (ctx) => {
      await ctx.reply(
        `📘 *${label.toUpperCase()} FORWARDER GUIDE*\n` +
        `1. \`${ctx.prefix}${prefixChar}setdest <jid>\`\n` +
        `2. \`${ctx.prefix}${prefixChar}addsource <jid>\`\n` +
        `3. \`${ctx.prefix}${prefixChar}footer <text>\`\n` +
        `4. \`${ctx.prefix}${prefixChar}on\` to activate.`
      )
    }
  })
}

registerForwarderSuite('ch', 'Channel', 'channelForwarder')
registerForwarderSuite('g', 'Group', 'groupForwarder')

registerCommand({
  name: 'chjid',
  category: 'group',
  description: 'Inspect or set Channel JID for forwarding',
  usage: 'chjid [jid]',
  handler: async (ctx) => {
    if (ctx.text) {
      setSetting(ctx.botNumber || 'global', 'chJidInfo', ctx.text.trim())
      return ctx.reply(`📢 Saved Channel JID: \`${ctx.text.trim()}\``)
    }
    await ctx.reply(`📢 Channel JID: \`${getSetting(ctx.botNumber || 'global', 'chJidInfo', ctx.from)}\``)
  }
})

registerCommand({
  name: 'autoforward',
  category: 'group',
  adminOnly: true,
  description: 'Toggle automatic message forwarding in this chat',
  usage: 'autoforward on/off [dest_jid]',
  handler: async (ctx) => {
    const parts = (ctx.text || '').trim().split(/\s+/)
    const mode = parts[0]?.toLowerCase()
    if (mode === 'on') {
      setSetting(ctx.from, 'autoforward', true)
      if (parts[1]) setSetting(ctx.from, 'autoforwardDest', parts[1])
      return ctx.reply('✅ Auto-Forward ON for this chat.')
    }
    if (mode === 'off') {
      setSetting(ctx.from, 'autoforward', false)
      return ctx.reply('❌ Auto-Forward OFF.')
    }
    ctx.reply(`Usage: ${ctx.prefix}autoforward on/off [dest_jid]`)
  }
})

// ==================== GROUP GAMES & INTERACTIVE FUN ====================
const WORDS = ['pakistan', 'whatsapp', 'javascript', 'keyboard', 'mountain', 'diamond', 'universe', 'terminal', 'elephant', 'chocolate']

function addScore(chatJid, userJid, pts = 1) {
  const scores = getSetting(chatJid, 'gameScores', {})
  const k = norm(userJid)
  scores[k] = (scores[k] || 0) + pts
  setSetting(chatJid, 'gameScores', scores)
  return scores[k]
}

registerCommand({
  name: 'games',
  category: 'group',
  description: 'List available group mini-games',
  usage: 'games',
  handler: (ctx) => ctx.reply(
    `🎮 *GROUP GAMES MENU*\n\n` +
    `• \`${ctx.prefix}anagram\` / \`${ctx.prefix}scramble\` — Unscramble the word\n` +
    `• \`${ctx.prefix}guessnumber\` — Guess 1–50\n` +
    `• \`${ctx.prefix}guessword\` — Guess the secret word\n` +
    `• \`${ctx.prefix}rps <rock|paper|scissors>\` — Rock Paper Scissors\n` +
    `• \`${ctx.prefix}battle @user\` / \`${ctx.prefix}duel @user\` — PvP Battle\n` +
    `• \`${ctx.prefix}impostor\` / \`${ctx.prefix}spy\` / \`${ctx.prefix}detective\`\n` +
    `• \`${ctx.prefix}groupquiz\` / \`${ctx.prefix}grouptruth\` / \`${ctx.prefix}groupdare\`\n` +
    `• \`${ctx.prefix}score\` — View group leaderboard`
  )
})

registerCommand({
  name: ['anagram', 'scramble'],
  category: 'group',
  description: 'Start or answer a word scramble/anagram game',
  usage: 'anagram [guess]',
  handler: async (ctx) => {
    const key = `anagram:${ctx.from}`
    const active = groupGames.get(key)
    if (active && ctx.text) {
      if (ctx.text.trim().toLowerCase() === active) {
        groupGames.delete(key)
        const total = addScore(ctx.from, ctx.sender, 5)
        return ctx.send({ text: `🎉 @${norm(ctx.sender)} guessed *${active.toUpperCase()}* (+5 pts! Total: ${total})`, mentions: [ctx.sender] })
      }
      return ctx.reply('❌ Wrong guess! Keep trying.')
    }
    const word = pick(WORDS)
    const scrambled = Array.from(word).sort(() => Math.random() - 0.5).join('')
    groupGames.set(key, word)
    await ctx.reply(`🔤 *WORD SCRAMBLE!*\nUnscramble: *${scrambled.toUpperCase()}*\nReply with *${ctx.prefix}${ctx.cmdName} <word>*`)
  }
})

registerCommand({
  name: 'guessnumber',
  category: 'group',
  description: 'Guess a secret number between 1 and 50',
  usage: 'guessnumber [1-50]',
  handler: async (ctx) => {
    const key = `num:${ctx.from}`
    if (!groupGames.has(key)) groupGames.set(key, Math.floor(Math.random() * 50) + 1)
    const target = groupGames.get(key)
    const guess = parseInt(ctx.text, 10)
    if (!Number.isFinite(guess)) return ctx.reply(`🔢 Guess a number between 1 and 50!\nUse: *${ctx.prefix}guessnumber 25*`)
    if (guess === target) {
      groupGames.delete(key)
      const total = addScore(ctx.from, ctx.sender, 5)
      return ctx.send({ text: `🎉 @${norm(ctx.sender)} guessed *${target}*! (+5 pts, Total: ${total})`, mentions: [ctx.sender] })
    }
    await ctx.reply(guess < target ? '📈 Higher!' : '📉 Lower!')
  }
})

registerCommand({
  name: 'guessword',
  category: 'group',
  description: 'Start or guess a 5+ letter secret word with first/last letter hint',
  usage: 'guessword [word]',
  handler: async (ctx) => {
    const key = `gword:${ctx.from}`
    const active = groupGames.get(key)
    if (active && ctx.text) {
      if (ctx.text.trim().toLowerCase() === active) {
        groupGames.delete(key)
        const total = addScore(ctx.from, ctx.sender, 5)
        return ctx.send({ text: `🎉 @${norm(ctx.sender)} nailed *${active.toUpperCase()}* (+5 pts! Total: ${total})`, mentions: [ctx.sender] })
      }
      return ctx.reply('❌ Nope, try again!')
    }
    const w = pick(WORDS)
    groupGames.set(key, w)
    await ctx.reply(`🕵️ *GUESS THE WORD!*\nHint: Starts with *${w[0].toUpperCase()}*, ends with *${w[w.length - 1].toUpperCase()}*, length *${w.length}*.\nUse *${ctx.prefix}guessword <word>*`)
  }
})

registerCommand({
  name: 'rps',
  category: 'group',
  description: 'Play Rock Paper Scissors against the bot',
  usage: 'rps <rock|paper|scissors>',
  handler: async (ctx) => {
    const choice = String(ctx.text || '').trim().toLowerCase()
    const valid = ['rock', 'paper', 'scissors']
    if (!valid.includes(choice)) return ctx.reply(`Usage: ${ctx.prefix}rps rock|paper|scissors`)
    const bot = pick(valid)
    let res = '🤝 Draw!'
    if ((choice === 'rock' && bot === 'scissors') || (choice === 'paper' && bot === 'rock') || (choice === 'scissors' && bot === 'paper')) {
      const total = addScore(ctx.from, ctx.sender, 2)
      res = `🎉 You Win! (+2 pts, Total: ${total})`
    } else if (choice !== bot) {
      res = '😈 Bot Wins!'
    }
    await ctx.reply(`✊✋✌️ You: *${choice}* | Bot: *${bot}*\n${res}`)
  }
})

registerCommand({
  name: 'score',
  category: 'group',
  description: 'View group game leaderboard',
  usage: 'score',
  handler: async (ctx) => {
    const scores = getSetting(ctx.from, 'gameScores', {})
    const entries = Object.entries(scores).sort((a, b) => b[1] - a[1]).slice(0, 10)
    if (!entries.length) return ctx.reply('🏆 No scores recorded yet. Play `.anagram`, `.guessnumber`, or `.rps`!')
    await ctx.reply(`🏆 *GROUP LEADERBOARD*\n\n` + entries.map(([u, s], i) => `${i + 1}. +${u} — *${s} pts*`).join('\n'))
  }
})

registerCommand({
  name: 'stopgame',
  category: 'group',
  description: 'Stop all active games in this chat',
  usage: 'stopgame',
  handler: (ctx) => {
    groupGames.delete(`anagram:${ctx.from}`)
    groupGames.delete(`num:${ctx.from}`)
    groupGames.delete(`gword:${ctx.from}`)
    ctx.reply('🛑 Active games in this chat stopped.')
  }
})

// Dynamic Group Participant Role & Battle Commands
async function pickRandomMembers(ctx, count = 1) {
  if (!ctx.isGroup) return [ctx.sender]
  const meta = await getGroupMeta(ctx.sock, ctx.from)
  const ids = (meta?.participants || []).map((p) => p.id)
  if (!ids.length) return [ctx.sender]
  const out = []
  for (let i = 0; i < count; i++) out.push(pick(ids))
  return out
}

for (const [cmdName, label, emoji] of [
  ['captain', 'Group Captain', '🎖️'],
  ['champion', 'Group Champion', '🏆'],
  ['king', 'Group King', '👑'],
  ['queen', 'Group Queen', '👸'],
  ['lucky', 'Luckiest Member', '🍀'],
  ['unlucky', 'Unluckiest Member', '💀'],
  ['winner', 'Today’s Winner', '🥇'],
  ['fastest', 'Fastest Typer', '⚡'],
  ['spy', 'Secret Spy', '🕵️'],
  ['impostor', 'Sus Impostor', '📮'],
  ['detective', 'Master Detective', '🔎'],
  ['heart', 'Golden Heart', '💖'],
  ['fire', 'On Fire Today', '🔥'],
  ['treasure', 'Found the Hidden Treasure', '💎'],
  ['mostlikely', 'Most Likely to Succeed', '🌟'],
  ['pick', 'Randomly Picked Member', '🎯']
]) {
  registerCommand({
    name: cmdName,
    category: 'group',
    description: `Pick a random member for ${label}`,
    usage: cmdName,
    handler: async (ctx) => {
      const [who] = await pickRandomMembers(ctx, 1)
      await ctx.send({ text: `${emoji} *${label}:* @${norm(who)}!`, mentions: [who] })
    }
  })
}

for (const [cmdName, title, emoji] of [
  ['battle', 'Epic Battle', '⚔️'],
  ['duel', '1v1 Duel', '🤺'],
  ['versus', 'Versus Match', '⚡'],
  ['numberbattle', 'Number Battle', '🔢'],
  ['wordbattle', 'Word Battle', '📝'],
  ['partner', 'Best Duo/Partner', '🤝'],
  ['team', 'Dream Team', '👥']
]) {
  registerCommand({
    name: cmdName,
    category: 'group',
    description: `${title} between two members`,
    usage: `${cmdName} [@user1] [@user2]`,
    handler: async (ctx) => {
      const m1 = ctx.m.mentionedJid?.[0] || ctx.sender
      const [randM] = await pickRandomMembers(ctx, 1)
      const m2 = ctx.m.mentionedJid?.[1] || ctx.m.quoted?.sender || randM
      const p1 = Math.floor(Math.random() * 100) + 1
      const p2 = Math.floor(Math.random() * 100) + 1
      const winner = p1 >= p2 ? m1 : m2
      await ctx.send({
        text: `${emoji} *${title}*\n• @${norm(m1)} (${p1}) vs @${norm(m2)} (${p2})\n🏆 *Winner:* @${norm(winner)}!`,
        mentions: [...new Set([m1, m2, winner])]
      })
    }
  })
}

registerCommand({ name: 'groupdare', category: 'group', description: 'Group dare challenge', usage: 'groupdare', handler: async (ctx) => { const [who] = await pickRandomMembers(ctx, 1); ctx.send({ text: `🔥 *Group Dare for @${norm(who)}:* Send a funny voice note or sticker right now!`, mentions: [who] }) } })
registerCommand({ name: 'grouptruth', category: 'group', description: 'Group truth question', usage: 'grouptruth', handler: async (ctx) => { const [who] = await pickRandomMembers(ctx, 1); ctx.send({ text: `🤔 *Group Truth for @${norm(who)}:* Who is your favorite person in this group?`, mentions: [who] }) } })
registerCommand({ name: 'groupquiz', category: 'group', description: 'Post a quick group quiz question', usage: 'groupquiz', handler: (ctx) => ctx.reply('❓ *Group Quiz:* Which programming language runs Baileys?\nA) Python  B) JavaScript (Node.js)  C) Ruby') })
registerCommand({ name: 'grouprank', category: 'group', description: 'Rank top active/lucky members', usage: 'grouprank', handler: async (ctx) => { const picks = await pickRandomMembers(ctx, 3); ctx.send({ text: `📊 *Group Top 3:*\n1. 🥇 @${norm(picks[0])}\n2. 🥈 @${norm(picks[1])}\n3. 🥉 @${norm(picks[2])}`, mentions: picks }) } })
registerCommand({ name: 'groupvote', category: 'group', description: 'Start a quick group vote poll', usage: 'groupvote Topic | Yes | No', handler: async (ctx) => { const parts = (ctx.text || 'Approve this idea? | Yes | No').split('|').map((s) => s.trim()); await ctx.send({ poll: { name: parts[0], values: parts.slice(1).length >= 2 ? parts.slice(1) : ['Yes', 'No'], selectableCount: 1 } }) } })
registerCommand({ name: 'neverhave', category: 'group', description: 'Group Never Have I Ever prompt', usage: 'neverhave', handler: (ctx) => ctx.reply('🙈 *Group Never Have I Ever:* Never have I ever muted this group for 1 year!') })
registerCommand({ name: 'wouldgroup', category: 'group', description: 'Group Would You Rather prompt', usage: 'wouldgroup', handler: (ctx) => ctx.reply('⚖️ *Group Would You Rather:* Win a free vacation with this group OR get $5,000 alone?') })
registerCommand({ name: 'speed', category: 'group', description: 'Speed typing challenge', usage: 'speed', handler: (ctx) => ctx.reply(`⚡ *SPEED TEST!* First person to type \`AITMAD-BOT-FAST\` wins!`) })
registerCommand({ name: 'randomgame', category: 'group', description: 'Pick a random group game to play', usage: 'randomgame', handler: (ctx) => ctx.reply(`🎲 Let’s play: *${ctx.prefix}${pick(['anagram', 'guessnumber', 'guessword', 'rps', 'groupdare', 'grouptruth'])}*!`) })
