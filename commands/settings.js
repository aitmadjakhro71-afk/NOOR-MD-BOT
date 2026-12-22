'use strict'

const fs = require('fs')
const {
  getSetting,
  setSetting,
  deleteSetting,
  sessionModeKey,
  needOwner,
  needAdmin,
  dlTmpPath,
  rmTmp,
  runCmd,
  fetchBuffer
} = require('../lib/core')
const { registerCommand } = require('../lib/registry')

registerCommand({
  name: 'setprefix',
  category: 'settings',
  ownerOnly: true,
  description: 'Change bot command prefix',
  usage: 'setprefix <symbol>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const p = String(ctx.text || '').trim().slice(0, 3)
    if (!p) return ctx.reply(`Usage: ${ctx.prefix}setprefix <prefix>\nCurrent: \`${ctx.prefix}\``)
    setSetting(sessionModeKey(ctx.botNumber), 'prefix', p)
    await ctx.reply(`✅ Bot prefix updated to: \`${p}\``)
  }
})

registerCommand({
  name: 'setwelcome',
  category: 'settings',
  adminOnly: true,
  description: 'Set custom group welcome message (@user, @group placeholders)',
  usage: 'setwelcome <text>',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx))) return
    const txt = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!txt) return ctx.reply(`Usage: ${ctx.prefix}setwelcome Welcome @user to @group!`)
    setSetting(ctx.from, 'welcomeMsg', txt)
    setSetting(ctx.from, 'welcome', true)
    await ctx.reply(`✅ Custom welcome message saved and enabled!`)
  }
})

registerCommand({
  name: 'setgoodbye',
  category: 'settings',
  adminOnly: true,
  description: 'Set custom group goodbye message (@user, @group placeholders)',
  usage: 'setgoodbye <text>',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx))) return
    const txt = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!txt) return ctx.reply(`Usage: ${ctx.prefix}setgoodbye Goodbye @user!`)
    setSetting(ctx.from, 'goodbyeMsg', txt)
    setSetting(ctx.from, 'bye', true)
    await ctx.reply(`✅ Custom goodbye message saved and enabled!`)
  }
})

registerCommand({
  name: 'setantilinkwarn',
  category: 'settings',
  adminOnly: true,
  description: 'Set max antilink warnings before kick',
  usage: 'setantilinkwarn <1-10>',
  handler: async (ctx) => {
    if (!(await needAdmin(ctx))) return
    const n = parseInt(ctx.text, 10)
    if (!Number.isFinite(n) || n < 1 || n > 10) {
      return ctx.reply(`Usage: ${ctx.prefix}setantilinkwarn <1-10>\nCurrent: ${getSetting(ctx.from, 'antilinkWarnLimit', 3)}`)
    }
    setSetting(ctx.from, 'antilinkWarnLimit', n)
    await ctx.reply(`✅ Anti-Link warning limit set to *${n}* warnings.`)
  }
})

registerCommand({
  name: 'setmenudp',
  category: 'settings',
  ownerOnly: true,
  description: 'Set menu header image URL',
  usage: 'setmenudp <image_url>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const url = (ctx.text || '').trim()
    if (!/^https?:\/\//i.test(url)) return ctx.reply(`Usage: ${ctx.prefix}setmenudp <https://image-url>`)
    setSetting(sessionModeKey(ctx.botNumber), 'menuDp', url)
    await ctx.reply(`✅ Menu DP URL saved!`)
  }
})

registerCommand({
  name: 'resetmenudp',
  category: 'settings',
  ownerOnly: true,
  description: 'Reset menu header image to default',
  usage: 'resetmenudp',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    deleteSetting(sessionModeKey(ctx.botNumber), 'menuDp')
    await ctx.reply(`✅ Menu DP reset to default.`)
  }
})

registerCommand({
  name: 'setmenuaudio',
  category: 'settings',
  ownerOnly: true,
  description: 'Set menu audio URL',
  usage: 'setmenuaudio <audio_url>',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    const url = (ctx.text || '').trim()
    if (!/^https?:\/\//i.test(url)) return ctx.reply(`Usage: ${ctx.prefix}setmenuaudio <https://audio-url>`)
    setSetting(sessionModeKey(ctx.botNumber), 'menuAudio', url)
    await ctx.reply(`✅ Menu audio URL saved!`)
  }
})

registerCommand({
  name: 'resetmenuaudio',
  category: 'settings',
  ownerOnly: true,
  description: 'Reset menu audio to default (disabled)',
  usage: 'resetmenuaudio',
  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return
    deleteSetting(sessionModeKey(ctx.botNumber), 'menuAudio')
    await ctx.reply(`✅ Menu audio removed.`)
  }
})

registerCommand({
  name: 'attp',
  category: 'settings',
  description: 'Create animated/colorful text sticker',
  usage: 'attp <text>',
  handler: async (ctx) => {
    const text = (ctx.text || ctx.m.quoted?.text || '').trim().slice(0, 60)
    if (!text) return ctx.reply(`Usage: ${ctx.prefix}attp <text>`)
    const outWebp = dlTmpPath('webp')
    try {
      const safeText = text.replace(/[:'\\]/g, '')
      await runCmd('ffmpeg', [
        '-y', '-f', 'lavfi', '-i', 'color=c=black@0.0:s=512x512:d=2,format=rgba',
        '-vf', `drawtext=text='${safeText}':fontcolor=yellow:fontsize=56:x=(w-text_w)/2:y=(h-text_h)/2:borderw=3:bordercolor=black`,
        '-vcodec', 'libwebp', '-loop', '0', '-t', '2', outWebp
      ])
      if (fs.existsSync(outWebp) && fs.statSync(outWebp).size > 100) {
        await ctx.send({ sticker: fs.readFileSync(outWebp) })
        return
      }
    } catch (_) {
    } finally {
      rmTmp(outWebp)
    }
    // Fallback to API-based attp/ttp sticker image
    try {
      const url = `https://dummyimage.com/512x512/111827/facc15.png&text=${encodeURIComponent(text)}`
      const buf = await fetchBuffer(url)
      await ctx.send({ image: buf, caption: `🎨 *ATTP:* ${text}` })
    } catch (e) {
      await ctx.reply(`❌ ATTP failed: ${e.message}`)
    }
  }
})
