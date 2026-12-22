'use strict'

const {
  getSetting,
  setSetting,
  parseOnOff,
  needAdmin,
  needBotAdmin,
  needOwner,
  getGroupMeta,
  norm,
  toJid
} = require('../lib/core')
const { registerCommand } = require('../lib/registry')

function regGroupToggle(name, key, label) {
  registerCommand({
    name,
    category: 'admin',
    adminOnly: true,
    groupOnly: true,
    description: `Toggle ${label} in this group`,
    usage: `${name} on/off`,
    handler: async (ctx) => {
      if (!(await needAdmin(ctx))) return
      const on = parseOnOff(ctx.text)
      if (on === null) {
        const cur = getSetting(ctx.from, key, false)
        return ctx.reply(`🛡️ *${label}:* ${cur ? 'ON ✅' : 'OFF ❌'}\nUsage: ${ctx.prefix}${name} on/off`)
      }
      setSetting(ctx.from, key, on)
      await ctx.reply(`🛡️ *${label}* is now *${on ? 'ON ✅' : 'OFF ❌'}*.`)
    }
  })
}

regGroupToggle('antibad', 'antibad', 'Anti-Badword')
regGroupToggle('antibot', 'antibot', 'Anti-Bot')
regGroupToggle('antigcstatus', 'antigcstatus', 'Anti-Group Status Mention')
regGroupToggle('antigm', 'antigm', 'Anti-Group Mass Mention')
regGroupToggle('antilink', 'antilink', 'Anti-Link')
regGroupToggle('antisticker', 'antisticker', 'Anti-Sticker')
regGroupToggle('antivideo', 'antivideo', 'Anti-Video')
regGroupToggle('welcome', 'welcome', 'Welcome Messages')
regGroupToggle('bye', 'bye', 'Goodbye Messages')
regGroupToggle('adminlock', 'adminlock', 'Admin-Only Bot Commands')

registerCommand({
  name: 'allgcstatus',
  category: 'admin',
  adminOnly: true,
  groupOnly: true,
  description: 'View all moderation & protection settings for this group',
  usage: 'allgcstatus',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx))) return
    const f = (k) => (getSetting(ctx.from, k, false) ? 'ON ✅' : 'OFF ❌')
    await ctx.reply(
      `🛡️ *GROUP PROTECTION STATUS*\n\n` +
      `• *Anti-Link:* ${f('antilink')}\n` +
      `• *Anti-Bad:* ${f('antibad')}\n` +
      `• *Anti-Bot:* ${f('antibot')}\n` +
      `• *Anti-GM:* ${f('antigm')}\n` +
      `• *Anti-GC Status:* ${f('antigcstatus')}\n` +
      `• *Anti-Sticker:* ${f('antisticker')}\n` +
      `• *Anti-Video:* ${f('antivideo')}\n` +
      `• *Admin Lock:* ${f('adminlock')}\n` +
      `• *Welcome:* ${f('welcome')} | *Bye:* ${f('bye')}`
    )
  }
})

registerCommand({
  name: 'anticountry',
  category: 'admin',
  adminOnly: true,
  groupOnly: true,
  description: 'Block/auto-remove members from specific country calling codes (e.g. 91, 92, 1)',
  usage: 'anticountry <code|off>',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx))) return
    const t = (ctx.text || '').trim().toLowerCase()
    if (!t) {
      const codes = getSetting(ctx.from, 'anticountry', [])
      return ctx.reply(`🌍 *Blocked Country Codes:* ${codes.length ? codes.join(', ') : 'None'}\nUsage: ${ctx.prefix}anticountry <code|off>`)
    }
    if (t === 'off' || t === 'clear') {
      setSetting(ctx.from, 'anticountry', [])
      return ctx.reply('🌍 *Anti-Country* cleared & turned OFF.')
    }
    const codes = t.split(/[\s,]+/).map((c) => c.replace(/\D/g, '')).filter(Boolean)
    setSetting(ctx.from, 'anticountry', codes)
    await ctx.reply(`🌍 *Anti-Country* enabled for codes: *${codes.join(', ')}*`)
  }
})

registerCommand({
  name: 'removecountry',
  category: 'admin',
  adminOnly: true,
  groupOnly: true,
  description: 'Remove all non-admin members whose phone number starts with a country code',
  usage: 'removecountry <code_digits>',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    const code = String(ctx.text || '').replace(/\D/g, '')
    if (!code) return ctx.reply(`Usage: ${ctx.prefix}removecountry <country_code> (e.g. 91)`)
    const meta = await getGroupMeta(ctx.sock, ctx.from, true)
    const targets = (meta?.participants || [])
      .filter((p) => !p.admin && norm(p.id).startsWith(code))
      .map((p) => p.id)
    if (!targets.length) return ctx.reply(`No non-admin members found starting with +${code}.`)
    await ctx.sock.groupParticipantsUpdate(ctx.from, targets, 'remove')
    await ctx.reply(`🧹 Removed *${targets.length}* members with country code +${code}.`)
  }
})

function resolveTargetUsers(ctx) {
  const list = []
  if (Array.isArray(ctx.m.mentionedJid)) list.push(...ctx.m.mentionedJid)
  if (ctx.m.quoted?.sender) list.push(ctx.m.quoted.sender)
  const num = norm(ctx.text)
  if (!list.length && num.length >= 7) list.push(toJid(num))
  return [...new Set(list.filter(Boolean))]
}

registerCommand({
  name: 'kick',
  category: 'admin',
  adminOnly: true,
  groupOnly: true,
  description: 'Remove mentioned/replied user from group',
  usage: 'kick @user',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    const targets = resolveTargetUsers(ctx)
    if (!targets.length) return ctx.reply(`Usage: ${ctx.prefix}kick @user`)
    await ctx.sock.groupParticipantsUpdate(ctx.from, targets, 'remove')
    await ctx.send({ text: `👢 Removed ${targets.map((j) => `@${norm(j)}`).join(', ')}`, mentions: targets })
  }
})

registerCommand({
  name: 'promote',
  category: 'admin',
  adminOnly: true,
  groupOnly: true,
  description: 'Promote member(s) to group admin',
  usage: 'promote @user',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    const targets = resolveTargetUsers(ctx)
    if (!targets.length) return ctx.reply(`Usage: ${ctx.prefix}promote @user`)
    await ctx.sock.groupParticipantsUpdate(ctx.from, targets, 'promote')
    await ctx.send({ text: `👑 Promoted ${targets.map((j) => `@${norm(j)}`).join(', ')} to Admin!`, mentions: targets })
  }
})

registerCommand({
  name: 'demote',
  category: 'admin',
  adminOnly: true,
  groupOnly: true,
  description: 'Demote admin(s) to regular member',
  usage: 'demote @user',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    const targets = resolveTargetUsers(ctx)
    if (!targets.length) return ctx.reply(`Usage: ${ctx.prefix}demote @user`)
    await ctx.sock.groupParticipantsUpdate(ctx.from, targets, 'demote')
    await ctx.send({ text: `⬇️ Demoted ${targets.map((j) => `@${norm(j)}`).join(', ')}`, mentions: targets })
  }
})

registerCommand({
  name: 'disadmins',
  category: 'admin',
  adminOnly: true,
  groupOnly: true,
  description: 'Demote all non-owner admins in the group',
  usage: 'disadmins',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    const meta = await getGroupMeta(ctx.sock, ctx.from, true)
    const botNum = norm(ctx.botNumber)
    const ownerNum = norm(meta?.owner || '')
    const targets = (meta?.participants || [])
      .filter((p) => p.admin === 'admin' && norm(p.id) !== botNum && norm(p.id) !== ownerNum)
      .map((p) => p.id)
    if (!targets.length) return ctx.reply('No demotable admins found.')
    await ctx.sock.groupParticipantsUpdate(ctx.from, targets, 'demote')
    await ctx.reply(`⬇️ Demoted *${targets.length}* admin(s).`)
  }
})

registerCommand({
  name: 'owneradmin',
  category: 'admin',
  ownerOnly: true,
  groupOnly: true,
  description: 'Promote bot owner to admin if bot is admin',
  usage: 'owneradmin',
  handler: async (ctx) => {
    if (!(await needOwner(ctx)) || !(await needBotAdmin(ctx))) return
    await ctx.sock.groupParticipantsUpdate(ctx.from, [ctx.sender], 'promote')
    await ctx.reply('👑 Bot owner promoted to Group Admin!')
  }
})

registerCommand({
  name: ['delete', 'del'],
  category: 'admin',
  adminOnly: true,
  description: 'Delete a replied message',
  usage: 'delete (reply to message)',
  handler: async (ctx) => {
    if (!ctx.m.quoted) return ctx.reply('Reply to a message to delete it.')
    if (ctx.isGroup && !(await needAdmin(ctx))) return
    const key = {
      remoteJid: ctx.from,
      fromMe: Boolean(ctx.m.quoted.fromMe),
      id: ctx.m.quoted.id,
      participant: ctx.m.quoted.sender
    }
    await ctx.sock.sendMessage(ctx.from, { delete: key })
  }
})

registerCommand({
  name: ['grouplink', 'invite', 'shearlink'],
  category: 'admin',
  adminOnly: true,
  groupOnly: true,
  description: 'Get the current group invite link',
  usage: 'grouplink',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    const code = await ctx.sock.groupInviteCode(ctx.from)
    await ctx.reply(`🔗 *Group Invite Link:*\nhttps://chat.whatsapp.com/${code}`)
  }
})

registerCommand({
  name: 'resetlink',
  category: 'admin',
  adminOnly: true,
  groupOnly: true,
  description: 'Revoke and generate a new group invite link',
  usage: 'resetlink',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    const code = await ctx.sock.groupRevokeInvite(ctx.from)
    await ctx.reply(`♻️ *New Group Invite Link:*\nhttps://chat.whatsapp.com/${code}`)
  }
})

registerCommand({
  name: 'setdesc',
  category: 'admin',
  adminOnly: true,
  groupOnly: true,
  description: 'Update group description',
  usage: 'setdesc <description>',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    const desc = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!desc) return ctx.reply(`Usage: ${ctx.prefix}setdesc <new description>`)
    await ctx.sock.groupUpdateDescription(ctx.from, desc)
    await ctx.reply('✅ Group description updated!')
  }
})

registerCommand({
  name: 'requests',
  category: 'admin',
  adminOnly: true,
  groupOnly: true,
  description: 'List pending group join requests',
  usage: 'requests',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    const list = await ctx.sock.groupRequestParticipantsList(ctx.from)
    if (!list?.length) return ctx.reply('📭 No pending join requests.')
    await ctx.reply(`📥 *Pending Join Requests (${list.length}):*\n` + list.map((r, i) => `${i + 1}. +${norm(r.jid)}`).join('\n'))
  }
})

registerCommand({
  name: 'approved',
  category: 'admin',
  adminOnly: true,
  groupOnly: true,
  description: 'Approve all or specific pending join requests',
  usage: 'approved [number|all]',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    const list = await ctx.sock.groupRequestParticipantsList(ctx.from)
    if (!list?.length) return ctx.reply('📭 No pending join requests.')
    const num = norm(ctx.text)
    const jids = num ? list.filter((r) => norm(r.jid) === num).map((r) => r.jid) : list.map((r) => r.jid)
    if (!jids.length) return ctx.reply('Matching join request not found.')
    await ctx.sock.groupRequestParticipantsUpdate(ctx.from, jids, 'approve')
    await ctx.reply(`✅ Approved *${jids.length}* join request(s).`)
  }
})

registerCommand({
  name: 'reject',
  category: 'admin',
  adminOnly: true,
  groupOnly: true,
  description: 'Reject all or specific pending join requests',
  usage: 'reject [number|all]',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    const list = await ctx.sock.groupRequestParticipantsList(ctx.from)
    if (!list?.length) return ctx.reply('📭 No pending join requests.')
    const num = norm(ctx.text)
    const jids = num ? list.filter((r) => norm(r.jid) === num).map((r) => r.jid) : list.map((r) => r.jid)
    if (!jids.length) return ctx.reply('Matching join request not found.')
    await ctx.sock.groupRequestParticipantsUpdate(ctx.from, jids, 'reject')
    await ctx.reply(`❌ Rejected *${jids.length}* join request(s).`)
  }
})

registerCommand({
  name: 'autogroupclose',
  category: 'admin',
  adminOnly: true,
  groupOnly: true,
  description: 'Schedule or immediately auto-close group after N minutes',
  usage: 'autogroupclose <minutes|off>',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    const t = String(ctx.text || '').trim().toLowerCase()
    if (t === 'off') {
      setSetting(ctx.from, 'autoCloseMins', 0)
      return ctx.reply('⏰ Auto group close disabled.')
    }
    const mins = parseInt(t, 10)
    if (!Number.isFinite(mins) || mins < 1) return ctx.reply(`Usage: ${ctx.prefix}autogroupclose <minutes>`)
    setSetting(ctx.from, 'autoCloseMins', mins)
    setTimeout(async () => {
      try { await ctx.sock.groupSettingUpdate(ctx.from, 'announcement') } catch (_) {}
    }, mins * 60000)
    await ctx.reply(`🔒 Group will automatically close in *${mins} minute(s)*.`)
  }
})

registerCommand({
  name: 'autogroupopen',
  category: 'admin',
  adminOnly: true,
  groupOnly: true,
  description: 'Schedule auto-open group after N minutes',
  usage: 'autogroupopen <minutes|off>',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
    const t = String(ctx.text || '').trim().toLowerCase()
    if (t === 'off') {
      setSetting(ctx.from, 'autoOpenMins', 0)
      return ctx.reply('⏰ Auto group open disabled.')
    }
    const mins = parseInt(t, 10)
    if (!Number.isFinite(mins) || mins < 1) return ctx.reply(`Usage: ${ctx.prefix}autogroupopen <minutes>`)
    setSetting(ctx.from, 'autoOpenMins', mins)
    setTimeout(async () => {
      try { await ctx.sock.groupSettingUpdate(ctx.from, 'not_announcement') } catch (_) {}
    }, mins * 60000)
    await ctx.reply(`🔓 Group will automatically open in *${mins} minute(s)*.`)
  }
})

registerCommand({
  name: 'end',
  category: 'admin',
  adminOnly: true,
  groupOnly: true,
  description: 'Lock group & clear active group games',
  usage: 'end',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx))) return
    setSetting(ctx.from, 'groupEnded', true)
    if (ctx.isBotAdmin) {
      try { await ctx.sock.groupSettingUpdate(ctx.from, 'announcement') } catch (_) {}
    }
    await ctx.reply('🛑 Session ended & group locked to admins.')
  }
})
