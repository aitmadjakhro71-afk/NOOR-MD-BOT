'use strict'

const {
  fetchJson,
  fetchBuffer,
  getSetting,
  setSetting,
  sessionModeKey,
  norm,
  toJid,
  needOwner,
  parseOnOff
} = require('../lib/core')
const { cmd, COMMANDS } = require('../lib/registry')
const { handleMediaDownload } = require('./download')

async function handleGenericDownload(ctx, platform) {
  const query = String(ctx.text || '').trim()
  if (!query) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <url_or_query>`)
  const audioOnly = /mp3|audio|^sp$/i.test(ctx.cmdName)
  try {
    // Direct TikTok handler via TikWM
    if (/tiktok\.com/i.test(query)) {
      const tk = await fetchJson(`https://www.tikwm.com/api/?url=${encodeURIComponent(query)}`, { timeout: 15000 }).catch(() => null)
      const mediaUrl = audioOnly ? (tk?.data?.music || tk?.data?.play) : tk?.data?.play
      if (mediaUrl) {
        const buf = await fetchBuffer(mediaUrl, { timeout: 35000 })
        if (audioOnly) {
          return ctx.send({ audio: buf, mimetype: 'audio/mpeg', ptt: false })
        }
        return ctx.send({ video: buf, caption: `🎵 *${platform.toUpperCase()} Downloaded*` })
      }
    }
    // Route through the full multi-fallback downloader in commands/download.js
    return await handleMediaDownload(ctx, audioOnly, platform.toUpperCase())
  } catch (e) {
    await ctx.reply(`❌ ${platform} download error: ${e.message}`)
  }
}

cmd(['mp3', 'ytmp3', 'play', 'audio', 'ytdl'], async (ctx) => handleMediaDownload(ctx, true, 'YouTube Audio'), { category: 'download' })
cmd(['mp4', 'ytmp4', 'ytv', 'ytpost'], async (ctx) => handleMediaDownload(ctx, false, 'YouTube Video'), { category: 'download' })
cmd(['tt', 'tiktokdl', 'tiktok1', 'tiktok2', 'tiktok3', 'ttdl', 'ttmp3', 'tiktoksearch', 'tiktoksearch2', 'tsticker'], async (ctx) => handleGenericDownload(ctx, 'TikTok'), { category: 'download' })
cmd(['ig', 'instagramdl', 'igdl', 'igdl3', 'insta', 'igmp3'], async (ctx) => handleGenericDownload(ctx, 'Instagram'), { category: 'download' })
cmd(['facebookdl', 'facebook', 'fbdl'], async (ctx) => handleGenericDownload(ctx, 'Facebook'), { category: 'download' })
cmd(['x', 'twitterdl'], async (ctx) => handleGenericDownload(ctx, 'Twitter/X'), { category: 'download' })
cmd(['sp'], async (ctx) => handleGenericDownload(ctx, 'Spotify'), { category: 'download' })
cmd(['gitclone'], async (ctx) => {
  const url = String(ctx.text || '').trim()
  if (!url.includes('github.com')) return ctx.reply(`Usage: ${ctx.prefix}gitclone https://github.com/user/repo`)
  const clean = url.replace(/\.git$/, '').replace(/\/$/, '')
  const zipUrl = `${clean}/archive/refs/heads/main.zip`
  try {
    const buf = await fetchBuffer(zipUrl)
    await ctx.send({ document: buf, mimetype: 'application/zip', fileName: `${clean.split('/').pop()}.zip` })
  } catch (e) {
    await ctx.reply(`❌ GitClone error: ${e.message}`)
  }
}, { category: 'download' })

cmd(['dl', 'playstore', 'mediafire', 'gdrive', 'megadl', 'ringtone'], async (ctx) => handleGenericDownload(ctx, ctx.cmdName), { category: 'download' })

cmd('autodl', async (ctx) => {
  if (!needOwner(ctx)) return
  const scope = sessionModeKey(ctx.botNumber)
  const parsed = parseOnOff(ctx.text)
  const next = parsed === null ? !getSetting(scope, 'autodl', false) : parsed
  setSetting(scope, 'autodl', next)
  await ctx.reply(`📥 *Auto-Downloader:* ${next ? 'ON ✅' : 'OFF ❌'}`)
}, { category: 'download', ownerOnly: true })

cmd(['status', 'dp', 'botdp'], async (ctx) => {
  const target = ctx.m?.quoted?.sender || toJid(norm(ctx.text || ctx.sender))
  try {
    const ppUrl = await ctx.sock.profilePictureUrl(target, 'image')
    const buf = await fetchBuffer(ppUrl)
    await ctx.send({ image: buf, caption: `🖼️ *Profile Picture:* +${norm(target)}` })
  } catch (_) {
    await ctx.reply('❌ Profile picture private hai ya available nahi.')
  }
}, { category: 'download' })

cmd('removepp', async (ctx) => {
  if (!needOwner(ctx)) return
  try {
    await ctx.sock.removeProfilePicture(toJid(ctx.botNumber))
    await ctx.reply('✅ Bot profile picture removed.')
  } catch (e) {
    await ctx.reply(`❌ Remove PP failed: ${e.message}`)
  }
}, { category: 'download', ownerOnly: true })

cmd('thumbnail', async (ctx) => {
  const q = String(ctx.text || '').trim()
  if (!q) return ctx.reply(`Usage: ${ctx.prefix}thumbnail <youtube_url_or_video_id>`)
  const m = q.match(/(?:v=|youtu\.be\/|shorts\/)([A-Za-z0-9_-]{11})/)
  const id = m ? m[1] : (/^[A-Za-z0-9_-]{11}$/.test(q) ? q : '')
  if (!id) return ctx.reply('❌ Valid YouTube URL ya Video ID dein.')
  try {
    const buf = await fetchBuffer(`https://img.youtube.com/vi/${id}/maxresdefault.jpg`)
    await ctx.send({ image: buf, caption: `🖼️ *YouTube Thumbnail (${id})*` })
  } catch (e) {
    await ctx.reply(`❌ Thumbnail fetch error: ${e.message}`)
  }
}, { category: 'download' })

module.exports = { COMMANDS }