'use strict'

const {
  getSetting,
  setSetting,
  norm,
  toJid,
  needGroup,
  needAdmin,
  needBotAdmin,
  needOwner,
  getGroupMeta,
  parseOnOff,
  pick,
  downloadMediaFromMessage
} = require('../lib/core')
const { cmd, COMMANDS } = require('../lib/registry')

function getTargetJid(ctx) {
  const mentioned = ctx.m?.mentionedJid?.[0] || ctx.m?.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0]
  if (mentioned) return mentioned
  const quoted = ctx.m?.quoted?.sender || ctx.m?.message?.extendedTextMessage?.contextInfo?.participant
  if (quoted) return quoted
  const num = norm(ctx.text)
  return num ? toJid(num) : ''
}

cmd(['ban', 'addmember', 'addmember2', 'addmember3'], async (ctx) => {
  if (!(await needGroup(ctx)) || !(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  const target = getTargetJid(ctx)
  if (!target) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} @user or 923XXXXXXXXX`)
  const action = ctx.cmdName === 'ban' ? 'remove' : 'add'
  try {
    await ctx.sock.groupParticipantsUpdate(ctx.from, [target], action)
    await ctx.reply(`✅ Participant ${action === 'remove' ? 'banned/removed' : 'added'}: @${norm(target)}`)
  } catch (e) {
    await ctx.reply(`❌ Action failed: ${e.message}`)
  }
}, { category: 'group', groupOnly: true, adminOnly: true, botAdminRequired: true })

cmd('unban', async (ctx) => {
  if (!(await needGroup(ctx)) || !(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  const target = getTargetJid(ctx)
  if (!target) return ctx.reply(`Usage: ${ctx.prefix}unban 923XXXXXXXXX`)
  try {
    await ctx.sock.groupParticipantsUpdate(ctx.from, [target], 'add')
    await ctx.reply(`✅ Unbanned & added: +${norm(target)}`)
  } catch (e) {
    await ctx.reply(`❌ Unban failed: ${e.message}`)
  }
}, { category: 'group', groupOnly: true, adminOnly: true, botAdminRequired: true })

cmd(['goodbye', 'antiadmin', 'antispam'], async (ctx) => {
  if (!(await needGroup(ctx)) || !(await needAdmin(ctx))) return
  const parsed = parseOnOff(ctx.text)
  const next = parsed === null ? !getSetting(ctx.from, ctx.cmdName, false) : parsed
  setSetting(ctx.from, ctx.cmdName, next)
  await ctx.reply(`🛡️ *${ctx.cmdName.toUpperCase()}:* ${next ? 'ON ✅' : 'OFF ❌'}`)
}, { category: 'group', groupOnly: true, adminOnly: true })

cmd('antilinkreset', async (ctx) => {
  if (!(await needGroup(ctx)) || !(await needAdmin(ctx))) return
  setSetting(ctx.from, 'antilink', false)
  setSetting(ctx.from, 'antilinkWarns', {})
  await ctx.reply('🔄 Anti-link settings & warnings reset.')
}, { category: 'group', groupOnly: true, adminOnly: true })

cmd(['setgcname', 'setgname', 'updategname'], async (ctx) => {
  if (!(await needGroup(ctx)) || !(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <new group name>`)
  await ctx.sock.groupUpdateSubject(ctx.from, ctx.text)
  await ctx.reply(`✅ Group name updated to: *${ctx.text}*`)
}, { category: 'group', groupOnly: true, adminOnly: true, botAdminRequired: true })

cmd(['groupdesc', 'setgdesc', 'updategdesc'], async (ctx) => {
  if (!(await needGroup(ctx)) || !(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <new description>`)
  await ctx.sock.groupUpdateDescription(ctx.from, ctx.text)
  await ctx.reply('✅ Group description updated!')
}, { category: 'group', groupOnly: true, adminOnly: true, botAdminRequired: true })

cmd(['linkgc', 'link', 'ginvite'], async (ctx) => {
  if (!(await needGroup(ctx)) || !(await needBotAdmin(ctx))) return
  const code = await ctx.sock.groupInviteCode(ctx.from)
  await ctx.reply(`🔗 *Group Invite Link:*\nhttps://chat.whatsapp.com/${code}`)
}, { category: 'group', groupOnly: true, botAdminRequired: true })

cmd(['revoke', 'grevoke', 'revokelink'], async (ctx) => {
  if (!(await needGroup(ctx)) || !(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  const code = await ctx.sock.groupRevokeInvite(ctx.from)
  await ctx.reply(`🔄 *Group Link Revoked!*\nNew Link: https://chat.whatsapp.com/${code}`)
}, { category: 'group', groupOnly: true, adminOnly: true, botAdminRequired: true })

cmd(['listadmin', 'listadmins', 'tagadmins', 'admininform'], async (ctx) => {
  if (!(await needGroup(ctx))) return
  const meta = await getGroupMeta(ctx.sock, ctx.from)
  const admins = (meta?.participants || []).filter((p) => p.admin)
  const mentions = admins.map((a) => a.id)
  const text = `🛡️ *Group Admins (${admins.length}):*\n` + admins.map((a, i) => `${i + 1}. @${norm(a.id)}`).join('\n')
  await ctx.send({ text, mentions })
}, { category: 'group', groupOnly: true })

cmd(['warn', 'unwarn', 'resetwarn', 'warns'], async (ctx) => {
  if (!(await needGroup(ctx)) || !(await needAdmin(ctx))) return
  const target = getTargetJid(ctx)
  if (!target) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} @user`)
  const warns = getSetting(ctx.from, 'warns', {})
  const key = norm(target)
  if (ctx.cmdName === 'warns') {
    return ctx.reply(`⚠️ Warnings for +${key}: ${warns[key] || 0}/3`)
  }
  if (ctx.cmdName === 'resetwarn' || ctx.cmdName === 'unwarn') {
    warns[key] = ctx.cmdName === 'unwarn' ? Math.max(0, (warns[key] || 0) - 1) : 0
    setSetting(ctx.from, 'warns', warns)
    return ctx.reply(`✅ Warnings updated for +${key}: ${warns[key]}/3`)
  }
  warns[key] = (warns[key] || 0) + 1
  setSetting(ctx.from, 'warns', warns)
  await ctx.reply(`⚠️ *Warning ${warns[key]}/3* issued to @${key}!`)
}, { category: 'group', groupOnly: true, adminOnly: true })

cmd(['demoteall', 'removeadmins', 'dismissall'], async (ctx) => {
  if (!(await needGroup(ctx)) || !(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  const meta = await getGroupMeta(ctx.sock, ctx.from)
  const targets = (meta?.participants || []).filter((p) => p.admin && p.admin !== 'superadmin' && norm(p.id) !== norm(ctx.botNumber)).map((p) => p.id)
  if (!targets.length) return ctx.reply('ℹ️ No admins to demote.')
  await ctx.sock.groupParticipantsUpdate(ctx.from, targets, 'demote')
  await ctx.reply(`⬇️ Demoted ${targets.length} admins.`)
}, { category: 'group', groupOnly: true, adminOnly: true, botAdminRequired: true })

cmd('promoteall', async (ctx) => {
  if (!(await needGroup(ctx)) || !(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  const meta = await getGroupMeta(ctx.sock, ctx.from)
  const targets = (meta?.participants || []).filter((p) => !p.admin).map((p) => p.id)
  if (!targets.length) return ctx.reply('ℹ️ All members are already admins.')
  await ctx.sock.groupParticipantsUpdate(ctx.from, targets, 'promote')
  await ctx.reply(`⬆️ Promoted ${targets.length} members.`)
}, { category: 'group', groupOnly: true, adminOnly: true, botAdminRequired: true })

cmd(['kickall', 'kickoffline'], async (ctx) => {
  if (!(await needGroup(ctx)) || !(await needOwner(ctx)) || !(await needBotAdmin(ctx))) return
  const meta = await getGroupMeta(ctx.sock, ctx.from)
  const targets = (meta?.participants || []).filter((p) => !p.admin && norm(p.id) !== norm(ctx.botNumber)).map((p) => p.id)
  if (!targets.length) return ctx.reply('ℹ️ No non-admin members to remove.')
  await ctx.sock.groupParticipantsUpdate(ctx.from, targets.slice(0, 50), 'remove')
  await ctx.reply(`🚪 Removed ${Math.min(targets.length, 50)} members.`)
}, { category: 'group', groupOnly: true, ownerOnly: true, botAdminRequired: true })

cmd(['groupinfo', 'ginfo', 'membercount', 'groupstats', 'groupstatus', 'gcjid'], async (ctx) => {
  if (!(await needGroup(ctx))) return
  const meta = await getGroupMeta(ctx.sock, ctx.from)
  if (ctx.cmdName === 'gcjid') return ctx.reply(`🆔 *Group JID:* \`${ctx.from}\``)
  const admins = (meta?.participants || []).filter((p) => p.admin).length
  await ctx.reply(
    `👥 *GROUP INFO*\n` +
    `• *Name:* ${meta?.subject || '-'}\n` +
    `• *JID:* \`${ctx.from}\`\n` +
    `• *Members:* ${meta?.participants?.length || 0}\n` +
    `• *Admins:* ${admins}\n` +
    `• *Description:* ${meta?.desc || 'None'}`
  )
}, { category: 'group', groupOnly: true })

cmd(['setgrouppp', 'gcpp', 'grouplogo', 'setgrouppfp'], async (ctx) => {
  if (!(await needGroup(ctx)) || !(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  const quoted = ctx.m?.quoted?.message || ctx.m?.message
  const dl = await downloadMediaFromMessage(quoted).catch(() => null)
  if (!dl?.buffer) return ctx.reply('❌ Kisi image par reply karein!')
  await ctx.sock.updateProfilePicture(ctx.from, dl.buffer)
  await ctx.reply('✅ Group profile picture updated!')
}, { category: 'group', groupOnly: true, adminOnly: true, botAdminRequired: true })

cmd(['approveall', 'acceptall', 'accept', 'declineall', 'joinrequest'], async (ctx) => {
  if (!(await needGroup(ctx)) || !(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  try {
    const reqs = await ctx.sock.groupRequestParticipantsList(ctx.from)
    if (!reqs?.length) return ctx.reply('ℹ️ Koi pending join request nahi hai.')
    const action = ctx.cmdName === 'declineall' ? 'reject' : 'approve'
    await ctx.sock.groupRequestParticipantsUpdate(ctx.from, reqs.map((r) => r.jid), action)
    await ctx.reply(`✅ ${action === 'approve' ? 'Approved' : 'Declined'} ${reqs.length} join requests.`)
  } catch (e) {
    await ctx.reply(`❌ Request update failed: ${e.message}`)
  }
}, { category: 'group', groupOnly: true, adminOnly: true, botAdminRequired: true })

cmd(['disappearing', 'lock', 'unlock'], async (ctx) => {
  if (!(await needGroup(ctx)) || !(await needAdmin(ctx)) || !(await needBotAdmin(ctx))) return
  if (ctx.cmdName === 'lock') {
    await ctx.sock.groupSettingUpdate(ctx.from, 'locked')
    return ctx.reply('🔒 Group settings locked (Admins only).')
  }
  if (ctx.cmdName === 'unlock') {
    await ctx.sock.groupSettingUpdate(ctx.from, 'unlocked')
    return ctx.reply('🔓 Group settings unlocked.')
  }
  const days = Number(ctx.text) || 7
  await ctx.sock.groupToggleEphemeral(ctx.from, days * 86400)
  await ctx.reply(`⏳ Disappearing messages set to ${days} days.`)
}, { category: 'group', groupOnly: true, adminOnly: true, botAdminRequired: true })

cmd(['left', 'out', 'leftall'], async (ctx) => {
  if (!needOwner(ctx)) return
  if (ctx.cmdName === 'leftall') {
    const groups = await ctx.sock.groupFetchAllParticipating()
    const ids = Object.keys(groups || {})
    for (const id of ids) await ctx.sock.groupLeave(id).catch(() => {})
    return ctx.reply(`👋 Left ${ids.length} groups.`)
  }
  if (!(await needGroup(ctx))) return
  await ctx.reply('👋 Leaving group...')
  await ctx.sock.groupLeave(ctx.from)
}, { category: 'group', ownerOnly: true })

cmd('listgc', async (ctx) => {
  const groups = await ctx.sock.groupFetchAllParticipating()
  const list = Object.values(groups || {})
  await ctx.reply(`👥 *Bot Groups (${list.length}):*\n${list.slice(0, 40).map((g, i) => `${i + 1}. ${g.subject} (${g.participants?.length || 0})`).join('\n') || 'None'}`)
}, { category: 'group' })

cmd(['creategroup', 'newgc'], async (ctx) => {
  if (!needOwner(ctx)) return
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <group name>`)
  const res = await ctx.sock.groupCreate(ctx.text, [ctx.sender])
  await ctx.reply(`✅ Group created: *${ctx.text}* (\`${res?.id}\`)`)
}, { category: 'group', ownerOnly: true })

cmd(['joingc', 'joincommunity'], async (ctx) => {
  if (!needOwner(ctx)) return
  const code = String(ctx.text || '').split('/').pop().split('?')[0].trim()
  if (!code) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <invite_link>`)
  const res = await ctx.sock.groupAcceptInvite(code)
  await ctx.reply(`✅ Joined group: \`${res}\``)
}, { category: 'group', ownerOnly: true })

cmd(['randommember', 'online', 'topactive', 'silenttag'], async (ctx) => {
  if (!(await needGroup(ctx))) return
  const meta = await getGroupMeta(ctx.sock, ctx.from)
  const parts = meta?.participants || []
  if (ctx.cmdName === 'randommember') {
    const chosen = pick(parts)
    return ctx.send({ text: `🎲 *Random Member:* @${norm(chosen?.id)}`, mentions: [chosen?.id].filter(Boolean) })
  }
  const mentions = parts.map((p) => p.id)
  if (ctx.cmdName === 'silenttag') {
    return ctx.send({ text: ctx.text || '📢 Attention!', mentions })
  }
  await ctx.reply(`👥 *${ctx.cmdName.toUpperCase()}:* ${parts.length} members in group.`)
}, { category: 'group', groupOnly: true })

cmd(['setshayari', 'testwelcome', 'testgoodbye', 'welcomeinfo', 'welcomefont', 'welcomepic', 'gcfrwrd', 'r', 'rtest'], async (ctx) => {
  if (!(await needGroup(ctx))) return
  if (ctx.cmdName === 'setshayari' || ctx.cmdName === 'welcomefont' || ctx.cmdName === 'welcomepic') {
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <value>`)
    setSetting(ctx.from, ctx.cmdName, ctx.text)
    return ctx.reply(`✅ Saved *${ctx.cmdName}*: ${ctx.text}`)
  }
  await ctx.reply(`👥 *${ctx.cmdName.toUpperCase()}:* Welcome/Goodbye preview active for @${norm(ctx.sender)}.`)
}, { category: 'group', groupOnly: true })

module.exports = { COMMANDS }
