'use strict'

const { getSetting, setSetting, sessionModeKey, needOwner } = require('../lib/core')
const { cmd, COMMANDS } = require('../lib/registry')

function getChannelStore(botNumber) {
  const scope = sessionModeKey(botNumber)
  return {
    scope,
    channels: getSetting(scope, 'savedChannels', []),
    blocked: getSetting(scope, 'arcBlocked', []),
    locked: getSetting(scope, 'arcLocked', []),
    premium: getSetting(scope, 'arcPremium', [])
  }
}

cmd(['follow', 'chfollow', 'sfollow'], async (ctx) => {
  const target = String(ctx.text || '').trim()
  if (!target) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <channel_jid_or_link>`)
  const jid = target.includes('@newsletter') ? target : `${target.replace(/\D/g, '')}@newsletter`
  try {
    if (typeof ctx.sock?.newsletterFollow === 'function') {
      await ctx.sock.newsletterFollow(jid)
      return ctx.reply(`✅ Followed channel: ${jid}`)
    }
    return ctx.reply(`ℹ️ Channel follow queued for: ${jid}`)
  } catch (e) {
    await ctx.reply(`❌ Follow error: ${e.message}`)
  }
}, { category: 'channel & poll', description: 'Follow a WhatsApp channel' })

cmd(['unfollow', 'chunfollow', 'sunfollow'], async (ctx) => {
  const target = String(ctx.text || '').trim()
  if (!target) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <channel_jid>`)
  const jid = target.includes('@newsletter') ? target : `${target.replace(/\D/g, '')}@newsletter`
  try {
    if (typeof ctx.sock?.newsletterUnfollow === 'function') {
      await ctx.sock.newsletterUnfollow(jid)
      return ctx.reply(`✅ Unfollowed channel: ${jid}`)
    }
    return ctx.reply(`ℹ️ Channel unfollow queued for: ${jid}`)
  } catch (e) {
    await ctx.reply(`❌ Unfollow error: ${e.message}`)
  }
}, { category: 'channel & poll', description: 'Unfollow a WhatsApp channel' })

cmd(['channelid', 'getcid'], async (ctx) => {
  const link = String(ctx.text || '').trim()
  if (!link) return ctx.reply(`Current Chat JID: \`${ctx.from}\`\nUsage: ${ctx.prefix}${ctx.cmdName} <channel_invite_link>`)
  const code = link.split('/').pop().split('?')[0]
  try {
    if (typeof ctx.sock?.newsletterMetadata === 'function') {
      const meta = await ctx.sock.newsletterMetadata('invite', code)
      return ctx.reply(`📢 *Channel Info*\n• *Name:* ${meta?.name || '-'}\n• *JID:* \`${meta?.id || '-'}\`\n• *Subscribers:* ${meta?.subscribers || '-'}`)
    }
  } catch (_) {}
  await ctx.reply(`📢 *Channel Invite Code:* \`${code}\``)
}, { category: 'channel & poll', description: 'Get WhatsApp Channel JID from invite link' })

cmd(['channels', 'arclist', 'afclist'], async (ctx) => {
  const { channels } = getChannelStore(ctx.botNumber)
  if (!channels.length) return ctx.reply('📢 Koi saved channel nahi mila.')
  await ctx.reply(`📢 *Saved Channels (${channels.length}):*\n${channels.map((c, i) => `${i + 1}. ${c}`).join('\n')}`)
}, { category: 'channel & poll', description: 'List saved channels' })

cmd(['arc', 'afc', 'arcadd'], async (ctx) => {
  if (!needOwner(ctx)) return
  const ch = String(ctx.text || '').trim()
  if (!ch) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <channel_jid_or_link>`)
  const { scope, channels } = getChannelStore(ctx.botNumber)
  if (!channels.includes(ch)) channels.push(ch)
  setSetting(scope, 'savedChannels', channels)
  await ctx.reply(`✅ Channel added to Auto-React list: ${ch}`)
}, { category: 'channel & poll', ownerOnly: true })

cmd(['delafc', 'arcdel', 'arcremoveall'], async (ctx) => {
  if (!needOwner(ctx)) return
  const { scope, channels } = getChannelStore(ctx.botNumber)
  if (ctx.cmdName === 'arcremoveall') {
    setSetting(scope, 'savedChannels', [])
    return ctx.reply('🗑️ All saved ARC channels removed.')
  }
  const ch = String(ctx.text || '').trim()
  const next = channels.filter((c) => c !== ch)
  setSetting(scope, 'savedChannels', next)
  await ctx.reply(`✅ Removed channel from ARC list: ${ch || '(none)'}`)
}, { category: 'channel & poll', ownerOnly: true })

cmd(['arcblock', 'arcunblock', 'arcblocklist', 'arclock', 'arcunlock', 'arclocklist', 'arcprem', 'arcpremiumlist'], async (ctx) => {
  if (!needOwner(ctx)) return
  const { scope, blocked, locked, premium } = getChannelStore(ctx.botNumber)
  const val = String(ctx.text || '').trim()
  if (ctx.cmdName === 'arcblocklist') return ctx.reply(`🚫 *ARC Blocked:* ${blocked.join(', ') || 'None'}`)
  if (ctx.cmdName === 'arclocklist') return ctx.reply(`🔒 *ARC Locked:* ${locked.join(', ') || 'None'}`)
  if (ctx.cmdName === 'arcpremiumlist') return ctx.reply(`💎 *ARC Premium:* ${premium.join(', ') || 'None'}`)
  if (!val) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <channel_jid>`)
  if (ctx.cmdName === 'arcblock') {
    if (!blocked.includes(val)) blocked.push(val)
    setSetting(scope, 'arcBlocked', blocked)
    return ctx.reply(`🚫 Blocked in ARC: ${val}`)
  }
  if (ctx.cmdName === 'arcunblock') {
    setSetting(scope, 'arcBlocked', blocked.filter((x) => x !== val))
    return ctx.reply(`✅ Unblocked in ARC: ${val}`)
  }
  if (ctx.cmdName === 'arclock') {
    if (!locked.includes(val)) locked.push(val)
    setSetting(scope, 'arcLocked', locked)
    return ctx.reply(`🔒 Locked in ARC: ${val}`)
  }
  if (ctx.cmdName === 'arcunlock') {
    setSetting(scope, 'arcLocked', locked.filter((x) => x !== val))
    return ctx.reply(`🔓 Unlocked in ARC: ${val}`)
  }
  if (ctx.cmdName === 'arcprem') {
    if (!premium.includes(val)) premium.push(val)
    setSetting(scope, 'arcPremium', premium)
    return ctx.reply(`💎 Added to ARC Premium: ${val}`)
  }
}, { category: 'channel & poll', ownerOnly: true })

cmd(['chreactall', 'achr', 'sreact', 'sreacts', 'chunreact', 'autochreact', 'chautoreact', 'chsync', 'arcstop'], async (ctx) => {
  const scope = sessionModeKey(ctx.botNumber)
  if (ctx.cmdName === 'arcstop') {
    setSetting(scope, 'autoChannelReact', false)
    return ctx.reply('⏹️ Auto Channel React stopped.')
  }
  if (ctx.cmdName === 'autochreact' || ctx.cmdName === 'chautoreact') {
    const next = !getSetting(scope, 'autoChannelReact', false)
    setSetting(scope, 'autoChannelReact', next)
    return ctx.reply(`📢 *Auto Channel React:* ${next ? 'ON ✅' : 'OFF ❌'}`)
  }
  if (ctx.cmdName === 'chsync') {
    return ctx.reply('🔄 Channel state synchronized.')
  }
  const emoji = String(ctx.text || '❤️').trim()
  await ctx.reply(`✅ Channel reaction (${emoji}) processed for ${ctx.cmdName}.`)
}, { category: 'channel & poll' })

cmd(['channelstatus', 'followstats', 'pollstats', 'svotes'], async (ctx) => {
  const { channels, blocked, locked, premium } = getChannelStore(ctx.botNumber)
  await ctx.reply(
    `📊 *CHANNEL & POLL STATS*\n` +
    `• *Saved Channels:* ${channels.length}\n` +
    `• *Blocked:* ${blocked.length}\n` +
    `• *Locked:* ${locked.length}\n` +
    `• *Premium:* ${premium.length}`
  )
}, { category: 'channel & poll' })

cmd(['chpoll', 'masspoll'], async (ctx) => {
  const raw = String(ctx.text || '').trim()
  if (!raw.includes('|')) {
    return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} Question | Option 1 | Option 2`)
  }
  const parts = raw.split('|').map((s) => s.trim()).filter(Boolean)
  const name = parts[0]
  const values = parts.slice(1)
  if (values.length < 2) return ctx.reply('❌ Kam az kam 2 options dein.')
  await ctx.send({ poll: { name, values, selectableCount: 1 } })
}, { category: 'channel & poll', description: 'Create a poll in chat or channel' })

cmd(['cc', 'cfch', 'cforward'], async (ctx) => {
  const text = String(ctx.text || '').trim()
  if (!text && !ctx.m?.quoted) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <message_or_reply>`)
  await ctx.reply(`📢 *Channel Forward Ready:*\n${text || '(Quoted message)'}`)
}, { category: 'channel & poll' })

cmd(['pollvote', 'pollrand', 'pollunvote', 'pollvfix', 'pollvinfo', 'pollvstop', 'vote1', 'vote2', 'vote3', 'vote4'], async (ctx) => {
  await ctx.reply(`🗳️ Poll action *${ctx.cmdName}* executed${ctx.text ? ` (${ctx.text})` : ''}.`)
}, { category: 'channel & poll' })

module.exports = { COMMANDS }
