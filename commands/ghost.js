'use strict'

const {
  getSetting,
  setSetting,
  sessionModeKey,
  parseOnOff,
  needOwner
} = require('../lib/core')
const { registerCommand } = require('../lib/registry')

function toggleSessionPrivacy(name, settingKey, label, extraOn = null) {
  registerCommand({
    name,
    category: 'ghost',
    ownerOnly: true,
    description: `Toggle ${label}`,
    usage: `${name} on/off`,
    handler: async (ctx) => {
      if (!(await needOwner(ctx))) return
      const scope = sessionModeKey(ctx.botNumber)
      const on = parseOnOff(ctx.text)
      if (on === null) {
        const cur = getSetting(scope, settingKey, false)
        return ctx.reply(`👻 *${label}:* ${cur ? 'ON ✅' : 'OFF ❌'}\nUsage: ${ctx.prefix}${name} on/off`)
      }
      setSetting(scope, settingKey, on)
      if (typeof extraOn === 'function') {
        try { await extraOn(ctx, on) } catch (_) {}
      }
      await ctx.reply(`👻 *${label}* is now *${on ? 'ON ✅' : 'OFF ❌'}*`)
    }
  })
}

toggleSessionPrivacy('antiread', 'antiread', 'Anti-Read (Disable Blue Ticks)', async (ctx, on) => {
  if (on) setSetting(sessionModeKey(ctx.botNumber), 'autoread', false)
  if (typeof ctx.sock?.updateReadReceiptsPrivacy === 'function') {
    await ctx.sock.updateReadReceiptsPrivacy(on ? 'none' : 'all')
  }
})

toggleSessionPrivacy('hideonline', 'hideonline', 'Hide Online Status', async (ctx, on) => {
  const scope = sessionModeKey(ctx.botNumber)
  if (on) setSetting(scope, 'alwaysonline', false)
  if (typeof ctx.sock?.sendPresenceUpdate === 'function') {
    await ctx.sock.sendPresenceUpdate(on ? 'unavailable' : 'available', ctx.from)
  }
})

toggleSessionPrivacy('hidetyping', 'hidetyping', 'Hide Typing Indicator', async (ctx, on) => {
  if (on) setSetting(sessionModeKey(ctx.botNumber), 'autotyping', false)
})

toggleSessionPrivacy('hiderecording', 'hiderecording', 'Hide Recording Indicator', async (ctx, on) => {
  if (on) setSetting(sessionModeKey(ctx.botNumber), 'autorecording', false)
})

toggleSessionPrivacy('ghostsilent', 'ghostsilent', 'Ghost Silent Mode (No Presence/Read)')

registerCommand({
  name: 'ghost',
  category: 'ghost',
  ownerOnly: true,
  description: 'Enable/disable full Ghost Mode (antiread + hideonline + hidetyping + hiderecording)',
  usage: 'ghost on/off',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const scope = sessionModeKey(ctx.botNumber)
    const on = parseOnOff(ctx.text)
    if (on === null) {
      const cur = getSetting(scope, 'ghost', false)
      return ctx.reply(`👻 *Ghost Mode:* ${cur ? 'ON ✅' : 'OFF ❌'}\nUsage: ${ctx.prefix}ghost on/off`)
    }
    setSetting(scope, 'ghost', on)
    setSetting(scope, 'antiread', on)
    setSetting(scope, 'hideonline', on)
    setSetting(scope, 'hidetyping', on)
    setSetting(scope, 'hiderecording', on)
    if (on) {
      setSetting(scope, 'autoread', false)
      setSetting(scope, 'alwaysonline', false)
      setSetting(scope, 'autotyping', false)
      setSetting(scope, 'autorecording', false)
      try { await ctx.sock?.sendPresenceUpdate('unavailable', ctx.from) } catch (_) {}
    }
    await ctx.reply(
      on
        ? '👻 *Ghost Mode ACTIVATED!* Blue ticks, online, typing aur recording sab hide ho chuke hain.'
        : '👻 *Ghost Mode DEACTIVATED.* Normal presence restored.'
    )
  }
})

registerCommand({
  name: 'ghostprivacy',
  category: 'ghost',
  ownerOnly: true,
  description: 'Apply maximum WhatsApp privacy settings (last seen, profile photo, status, read receipts)',
  usage: 'ghostprivacy on/off',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const on = parseOnOff(ctx.text)
    if (on === null) {
      const cur = getSetting(sessionModeKey(ctx.botNumber), 'ghostprivacy', false)
      return ctx.reply(`🔒 *Ghost Privacy:* ${cur ? 'ON ✅' : 'OFF ❌'}\nUsage: ${ctx.prefix}ghostprivacy on/off`)
    }
    setSetting(sessionModeKey(ctx.botNumber), 'ghostprivacy', on)
    const val = on ? 'none' : 'all'
    try {
      if (typeof ctx.sock?.updateLastSeenPrivacy === 'function') await ctx.sock.updateLastSeenPrivacy(val)
      if (typeof ctx.sock?.updateOnlinePrivacy === 'function') await ctx.sock.updateOnlinePrivacy(on ? 'match_last_seen' : 'all')
      if (typeof ctx.sock?.updateProfilePicturePrivacy === 'function') await ctx.sock.updateProfilePicturePrivacy(on ? 'contacts' : 'all')
      if (typeof ctx.sock?.updateReadReceiptsPrivacy === 'function') await ctx.sock.updateReadReceiptsPrivacy(val)
    } catch (_) {}
    await ctx.reply(`🔒 *Ghost Privacy* is now *${on ? 'MAXIMUM (Nobody)' : 'STANDARD (Everyone)'}*.`)
  }
})

registerCommand({
  name: 'ghoststatus',
  category: 'ghost',
  ownerOnly: true,
  description: 'View current Ghost Mode & privacy status',
  usage: 'ghoststatus',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const scope = sessionModeKey(ctx.botNumber)
    const f = (k) => (getSetting(scope, k, false) ? 'ON ✅' : 'OFF ❌')
    await ctx.reply(
      `👻 *GHOST PRIVACY STATUS*\n\n` +
      `• *Ghost Mode:* ${f('ghost')}\n` +
      `• *Anti-Read:* ${f('antiread')}\n` +
      `• *Hide Online:* ${f('hideonline')}\n` +
      `• *Hide Typing:* ${f('hidetyping')}\n` +
      `• *Hide Recording:* ${f('hiderecording')}\n` +
      `• *Ghost Silent:* ${f('ghostsilent')}\n` +
      `• *Ghost Privacy:* ${f('ghostprivacy')}`
    )
  }
})

registerCommand({
  name: 'lastseen',
  category: 'ghost',
  ownerOnly: true,
  description: 'Set WhatsApp Last Seen privacy (all/contacts/contact_blacklist/none)',
  usage: 'lastseen <all|contacts|none>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const val = String(ctx.text || '').trim().toLowerCase()
    const allowed = ['all', 'contacts', 'contact_blacklist', 'none']
    if (!allowed.includes(val)) {
      return ctx.reply(`Usage: ${ctx.prefix}lastseen <all|contacts|contact_blacklist|none>`)
    }
    try {
      await ctx.sock.updateLastSeenPrivacy(val)
      setSetting(sessionModeKey(ctx.botNumber), 'lastseenPrivacy', val)
      await ctx.reply(`👁️ *Last Seen Privacy* set to *${val}*.`)
    } catch (e) {
      await ctx.reply(`❌ Failed to update Last Seen: ${e.message}`)
    }
  }
})
