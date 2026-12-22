'use strict'

const fs = require('fs')
const axios = require('axios')
const {
  DL_UA,
  dlTmpPath,
  rmTmp,
  runCmd,
  fetchJson,
  fetchBuffer,
  safeReq
} = require('../lib/core')
const { registerCommand } = require('../lib/registry')

function extractYtId(url) {
  const m = String(url || '').match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([A-Za-z0-9_-]{11})/)
  return m ? m[1] : ''
}

async function searchYouTube(query) {
  const ytSearch = safeReq('yt-search', null)
  if (ytSearch) {
    try {
      const r = await ytSearch(query)
      if (r?.videos?.length) return r.videos
    } catch (_) {}
  }
  // Keyless fallback via Piped public search
  const instances = ['https://pipedapi.kavin.rocks', 'https://api.piped.private.coffee', 'https://pipedapi.in.projectsegfau.lt']
  for (const base of instances) {
    try {
      const d = await fetchJson(`${base}/search?q=${encodeURIComponent(query)}&filter=videos`, { timeout: 10000 })
      const items = d?.items || []
      if (items.length) {
        return items.map((v) => ({
          title: v.title,
          url: v.url?.startsWith('http') ? v.url : `https://www.youtube.com${v.url}`,
          timestamp: v.duration ? `${Math.floor(v.duration / 60)}:${String(v.duration % 60).padStart(2, '0')}` : 'N/A',
          author: { name: v.uploaderName || 'YouTube' },
          views: v.views || 0
        }))
      }
    } catch (_) {}
  }
  // Direct YouTube HTML search scrape fallback (no API key needed)
  try {
    const htmlBuf = await fetchBuffer(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`, { timeout: 12000 })
    const html = htmlBuf.toString('utf8')
    const ids = [...html.matchAll(/"videoId":"([A-Za-z0-9_-]{11})"/g)].map((m) => m[1])
    const uniqueIds = [...new Set(ids)].slice(0, 6)
    if (uniqueIds.length) {
      return uniqueIds.map((id) => ({
        title: query,
        url: `https://www.youtube.com/watch?v=${id}`,
        timestamp: 'N/A',
        author: { name: 'YouTube' },
        views: 0
      }))
    }
  } catch (_) {}
  return []
}

async function ytdlpDownload(url, audioOnly = false) {
  const ext = audioOnly ? 'mp3' : 'mp4'
  const outP = dlTmpPath(ext)
  let ffmpegBin = ''
  try { ffmpegBin = require('ffmpeg-static') || '' } catch (_) {}
  const hasFfmpeg = Boolean(ffmpegBin && fs.existsSync(ffmpegBin))
  const common = ['--no-playlist', '--no-warnings', '--no-check-certificates', '--geo-bypass', '--user-agent', DL_UA]
  if (hasFfmpeg) common.push('--ffmpeg-location', ffmpegBin)
  try {
    const argsList = audioOnly
      ? (hasFfmpeg
          ? [
              [...common, '-f', 'bestaudio/best', '-x', '--audio-format', 'mp3', '--audio-quality', '5', '-o', outP, url],
              [...common, '-f', 'bestaudio[ext=m4a]/bestaudio/best', '-o', outP, url]
            ]
          : [[...common, '-f', 'bestaudio[ext=m4a]/bestaudio/best', '-o', outP, url]])
      : [
          [...common, '-f', 'best[ext=mp4][filesize<45M]/best[filesize<45M]/best', '-o', outP, url],
          [...common, '-f', 'mp4/best', '-o', outP, url]
        ]
    for (const args of argsList) {
      try {
        rmTmp(outP)
        await runCmd('yt-dlp', args, 90000)
        if (fs.existsSync(outP) && fs.statSync(outP).size > 1000) {
          return fs.readFileSync(outP)
        }
        // Check alternate extensions written by yt-dlp
        for (const altExt of ['mp3', 'm4a', 'webm', 'opus', 'mp4', 'mkv']) {
          const altP = outP.replace(/\.[^.]+$/, `.${altExt}`)
          if (fs.existsSync(altP) && fs.statSync(altP).size > 1000) {
            const buf = fs.readFileSync(altP)
            rmTmp(altP)
            return buf
          }
        }
      } catch (_) {}
    }
  } finally {
    rmTmp(outP)
  }
  throw new Error('yt-dlp unavailable or failed')
}

async function resolveYtInnertube(url, audioOnly = false) {
  const vid = extractYtId(url)
  if (!vid) return null
  const clients = [
    {
      name: 'ANDROID_VR',
      ua: 'com.google.android.apps.youtube.vr.oculus/1.56.21 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
      context: { client: { clientName: 'ANDROID_VR', clientVersion: '1.56.21', androidSdkVersion: 32, osName: 'Android', osVersion: '12L', hl: 'en', gl: 'US' } }
    },
    {
      name: 'IOS',
      ua: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
      context: { client: { clientName: 'IOS', clientVersion: '20.10.4', deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.3.2.22D82', hl: 'en', gl: 'US' } }
    },
    {
      name: 'ANDROID',
      ua: 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip',
      context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 34, hl: 'en', gl: 'US' } }
    },
    {
      name: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER',
      ua: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) Version/6.0 TV Safari/537.36',
      context: { client: { clientName: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER', clientVersion: '2.0', hl: 'en', gl: 'US' }, thirdParty: { embedUrl: 'https://www.youtube.com/' } }
    }
  ]
  for (const c of clients) {
    try {
      const res = await axios.post(
        'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
        { context: c.context, videoId: vid, contentCheckOk: true, racyCheckOk: true },
        { headers: { 'Content-Type': 'application/json', 'User-Agent': c.ua, Origin: 'https://www.youtube.com' }, timeout: 15000 }
      )
      const sd = res.data?.streamingData
      if (!sd) continue
      const formats = audioOnly
        ? (sd.adaptiveFormats || []).filter((f) => String(f.mimeType || '').startsWith('audio/') && f.url)
        : (sd.formats || []).filter((f) => String(f.mimeType || '').startsWith('video/mp4') && f.url)
      formats.sort((a, b) => (audioOnly ? (b.bitrate || 0) - (a.bitrate || 0) : (Number(a.contentLength) || 0) - (Number(b.contentLength) || 0)))
      const picked = formats.find((f) => !f.contentLength || Number(f.contentLength) < 55 * 1024 * 1024) || formats[0]
      if (picked?.url) {
        // IMPORTANT: Use the EXACT matching client User-Agent so YouTube CDN doesn't return 403
        const buf = await fetchBuffer(picked.url, {
          timeout: 45000,
          headers: { 'User-Agent': c.ua, Accept: '*/*', Referer: 'https://www.youtube.com/' }
        })
        if (buf && buf.length > 4000) return buf
      }
    } catch (_) {}
  }
  return null
}

async function resolveInvidiousAndLoader(url, audioOnly = false) {
  const vid = extractYtId(url)
  if (vid) {
    const invInstances = ['https://inv.nadeko.net', 'https://invidious.nerdvpn.de', 'https://yt.artemislena.eu', 'https://invidious.jing.rocks']
    for (const base of invInstances) {
      try {
        const d = await fetchJson(`${base}/api/v1/videos/${vid}`, { timeout: 12000 })
        const list = audioOnly
          ? (d?.adaptiveFormats || []).filter((f) => String(f.type || '').startsWith('audio/') && f.url)
          : (d?.formatStreams || []).filter((f) => f.url)
        if (list[0]?.url) {
          const buf = await fetchBuffer(list[0].url, { timeout: 45000 })
          if (buf && buf.length > 4000) return buf
        }
      } catch (_) {}
    }
  }
  // Loader.to / Savenow.to polling endpoints (multiple live hosts)
  const fmt = audioOnly ? 'mp3' : '360'
  const loaderHosts = [
    'https://p.savenow.to',
    'https://p.oceansaver.in',
    'https://ab.cococococ.com'
  ]
  for (const host of loaderHosts) {
    try {
      const init = await fetchJson(
        `${host}/ajax/download.php?copyright=0&format=${fmt}&url=${encodeURIComponent(url)}&api=dfcb6d76f2f6a9894gjkege8a4ab232222`,
        { timeout: 15000, headers: { Referer: 'https://en.loader.to/', Origin: 'https://en.loader.to' } }
      )
      if (!init?.id) continue
      const progHosts = [host, 'https://p.oceansaver.in', 'https://p.savenow.to']
      for (let i = 0; i < 14; i++) {
        await new Promise((r) => setTimeout(r, 2000))
        let done = null
        for (const ph of progHosts) {
          try {
            const p = await fetchJson(`${ph}/ajax/progress.php?id=${encodeURIComponent(init.id)}`, { timeout: 10000 })
            if (p?.download_url) { done = p.download_url; break }
            if (p?.success === 1 && p?.text === 'Error') break
          } catch (_) {}
        }
        if (done) {
          const buf = await fetchBuffer(done, { timeout: 55000 })
          if (buf && buf.length > 4000) return buf
          break
        }
      }
    } catch (_) {}
  }
  return null
}

async function resolvePublicYtApis(url, audioOnly = false) {
  const enc = encodeURIComponent(url)
  const isYt = /youtube\.com|youtu\.be/i.test(url)
  const apiUrls = isYt
    ? (audioOnly
        ? [
            `https://apis.davidcyriltech.my.id/download/ytmp3?url=${enc}`,
            `https://api.siputzx.my.id/api/d/ytmp3?url=${enc}`,
            `https://api.giftedtech.web.id/api/download/ytmp3?apikey=gifted&url=${enc}`,
            `https://api.agatz.xyz/api/ytmp3?url=${enc}`,
            `https://bk9.fun/download/youtube?url=${enc}`,
            `https://api.vreden.my.id/api/ytmp3?url=${enc}`,
            `https://api.ryzendesu.vip/api/downloader/ytmp3?url=${enc}`
          ]
        : [
            `https://apis.davidcyriltech.my.id/download/ytmp4?url=${enc}`,
            `https://api.siputzx.my.id/api/d/ytmp4?url=${enc}`,
            `https://api.giftedtech.web.id/api/download/ytmp4?apikey=gifted&url=${enc}`,
            `https://api.agatz.xyz/api/ytmp4?url=${enc}`,
            `https://bk9.fun/download/youtube?url=${enc}`,
            `https://api.vreden.my.id/api/ytmp4?url=${enc}`,
            `https://api.ryzendesu.vip/api/downloader/ytmp4?url=${enc}`
          ])
    : [
        `https://api.siputzx.my.id/api/d/all?url=${enc}`,
        `https://apis.davidcyriltech.my.id/download/all?url=${enc}`,
        `https://api.agatz.xyz/api/downloader?url=${enc}`,
        `https://api.ryzendesu.vip/api/downloader/all?url=${enc}`,
        `https://bk9.fun/download/alldownload?url=${enc}`
      ]

  for (const ep of apiUrls) {
    try {
      const d = await fetchJson(ep, { timeout: 18000 })
      const dlUrl =
        d?.result?.download_url ||
        d?.result?.url ||
        d?.result?.dl_link ||
        d?.data?.dl ||
        d?.data?.url ||
        d?.data?.downloadUrl ||
        (audioOnly ? (d?.BK9?.audio || d?.result?.audio) : (d?.BK9?.video || d?.result?.video)) ||
        d?.url ||
        d?.download_url
      if (dlUrl && /^https?:\/\//i.test(dlUrl)) {
        const buf = await fetchBuffer(dlUrl, { timeout: 45000 })
        if (buf && buf.length > 4000) return buf
      }
    } catch (_) {}
  }

  // Piped direct streams fallback
  const vid = extractYtId(url)
  if (vid) {
    for (const base of ['https://pipedapi.kavin.rocks', 'https://api.piped.private.coffee']) {
      try {
        const s = await fetchJson(`${base}/streams/${vid}`, { timeout: 12000 })
        const list = audioOnly ? (s?.audioStreams || []) : (s?.videoStreams || []).filter((v) => !v.videoOnly)
        const stream = list[0]
        if (stream?.url) {
          const buf = await fetchBuffer(stream.url, { timeout: 45000 })
          if (buf && buf.length > 4000) return buf
        }
      } catch (_) {}
    }
  }
  return null
}

async function resolveCobalt(url, audioOnly = false) {
  const endpoints = ['https://api.cobalt.tools/', 'https://cobalt-api.kwiatekmiki.com/']
  for (const ep of endpoints) {
    try {
      const res = await axios.post(
        ep,
        { url, downloadMode: audioOnly ? 'audio' : 'auto', audioFormat: 'mp3', videoQuality: '720' },
        { headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': DL_UA }, timeout: 18000 }
      )
      const dlUrl = res.data?.url || res.data?.picker?.[0]?.url
      if (dlUrl) {
        const buf = await fetchBuffer(dlUrl, { timeout: 45000 })
        if (buf && buf.length > 4000) return buf
      }
    } catch (_) {}
  }
  return null
}

async function handleMediaDownload(ctx, audioOnly = false, label = 'Download') {
  const q = (ctx.text || ctx.m?.quoted?.text || '').trim()
  if (!q) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <url or search query>`)

  let targetUrl = /^https?:\/\//i.test(q) ? q : ''
  let title = q
  if (!targetUrl) {
    const vids = await searchYouTube(q)
    if (!vids.length) return ctx.reply(`❌ "${q}" ke liye koi result nahi mila.`)
    targetUrl = vids[0].url
    title = vids[0].title || q
  }

  let buf = null
  const isYtUrl = /youtube\.com|youtu\.be/i.test(targetUrl)

  // 1) TikTok direct TikWM resolver
  if (!buf && /tiktok\.com/i.test(targetUrl)) {
    try {
      const tk = await fetchJson(`https://www.tikwm.com/api/?url=${encodeURIComponent(targetUrl)}`, { timeout: 15000 })
      const tkUrl = audioOnly ? (tk?.data?.music || tk?.data?.play) : (tk?.data?.play || tk?.data?.wmplay)
      if (tkUrl) {
        const b = await fetchBuffer(tkUrl, { timeout: 35000 })
        if (b && b.length > 4000) buf = b
      }
    } catch (_) {}
  }

  // 2) Direct YouTube Innertube API (no third-party wrapper needed!)
  if (!buf && isYtUrl) {
    try { buf = await resolveYtInnertube(targetUrl, audioOnly) } catch (_) {}
  }

  // 3) Try yt-dlp directly if installed on server
  if (!buf) {
    try { buf = await ytdlpDownload(targetUrl, audioOnly) } catch (_) {}
  }

  // 4) Public multi-platform & YouTube downloader APIs
  if (!buf) {
    try { buf = await resolvePublicYtApis(targetUrl, audioOnly) } catch (_) {}
  }

  // 5) Invidious & Loader.to fallback (YouTube)
  if (!buf && isYtUrl) {
    try { buf = await resolveInvidiousAndLoader(targetUrl, audioOnly) } catch (_) {}
  }

  // 6) Cobalt API fallback
  if (!buf) {
    try { buf = await resolveCobalt(targetUrl, audioOnly) } catch (_) {}
  }

  if (!buf) {
    return ctx.reply(`⚠️ *${label}:* ${title}\n🔗 ${targetUrl}\n_(Server se direct file fetch nahi ho saki — link upar hai, dobara try karein.)_`)
  }
  if (audioOnly) {
    await ctx.send({ audio: buf, mimetype: 'audio/mpeg', ptt: false, fileName: `${title.slice(0, 40)}.mp3` })
  } else {
    await ctx.send({ video: buf, caption: `🎬 *${title}*` })
  }
}

registerCommand({ name: 'song', category: 'download', description: 'Search and download song as MP3', usage: 'song <name|url>', handler: (ctx) => handleMediaDownload(ctx, true, 'Song') })
registerCommand({ name: 'naat', category: 'download', description: 'Search and download Naat Sharif as MP3', usage: 'naat <name>', handler: (ctx) => { if (ctx.text && !/naat/i.test(ctx.text)) ctx.text = `${ctx.text} naat`; return handleMediaDownload(ctx, true, 'Naat') } })
registerCommand({ name: 'video', category: 'download', description: 'Search and download video (MP4)', usage: 'video <name|url>', handler: (ctx) => handleMediaDownload(ctx, false, 'Video') })
registerCommand({ name: 'video1', category: 'download', description: 'Alternate video downloader', usage: 'video1 <name|url>', handler: (ctx) => handleMediaDownload(ctx, false, 'Video') })
registerCommand({ name: 'drama', category: 'download', description: 'Search & fetch drama episode video/link', usage: 'drama <name>', handler: (ctx) => handleMediaDownload(ctx, false, 'Drama') })
registerCommand({ name: 'cartoon', category: 'download', description: 'Search & fetch cartoon video/link', usage: 'cartoon <name>', handler: (ctx) => handleMediaDownload(ctx, false, 'Cartoon') })
registerCommand({ name: 'movie', category: 'download', description: 'Search movie info & trailers', usage: 'movie <title>', handler: async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}movie <title>`)
  try {
    const d = await fetchJson(`https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(ctx.text)}`)
    const summary = String(d.summary || '').replace(/<[^>]+>/g, '')
    await ctx.reply(`🎬 *${d.name}*\n• *Rating:* ${d.rating?.average || 'N/A'}\n• *Genres:* ${(d.genres || []).join(', ')}\n• *Premiered:* ${d.premiered || 'N/A'}\n\n${summary.slice(0, 500)}`)
  } catch (_) {
    return handleMediaDownload(ctx, false, 'Movie Trailer')
  }
} })
registerCommand({ name: 'moviedl', category: 'download', description: 'Search & download movie trailer/clip', usage: 'moviedl <title|url>', handler: (ctx) => handleMediaDownload(ctx, false, 'Movie') })

registerCommand({
  name: 'yts',
  category: 'download',
  description: 'Search YouTube videos',
  usage: 'yts <query>',
  handler: async (ctx) => {
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}yts <search query>`)
    const vids = await searchYouTube(ctx.text)
    if (!vids.length) return ctx.reply('❌ No YouTube results found.')
    const out = vids.slice(0, 6).map((v, i) => `${i + 1}. *${v.title}*\n   ⏱️ ${v.timestamp} | 🔗 ${v.url}`).join('\n\n')
    await ctx.reply(`🔎 *YouTube Search: ${ctx.text}*\n\n${out}`)
  }
})

// TikTok Downloader (TikWM API)
registerCommand({
  name: 'tiktok',
  category: 'download',
  description: 'Download TikTok video without watermark',
  usage: 'tiktok <url>',
  handler: async (ctx) => {
    const url = (ctx.text || '').trim()
    if (!/tiktok\.com/i.test(url)) return ctx.reply(`Usage: ${ctx.prefix}tiktok <tiktok_url>`)
    try {
      const d = await fetchJson(`https://www.tikwm.com/api/?url=${encodeURIComponent(url)}`, { timeout: 15000 })
      const vidUrl = d?.data?.play
      if (!vidUrl) throw new Error('Video URL not found')
      const buf = await fetchBuffer(vidUrl, { timeout: 25000 })
      await ctx.send({ video: buf, caption: `🎵 *TikTok:* ${d.data.title || 'Downloaded'}` })
    } catch (e) {
      await ctx.reply(`❌ TikTok download failed: ${e.message}`)
    }
  }
})

// Instagram Downloaders
async function handleInstagram(ctx) {
  const url = (ctx.text || '').trim()
  if (!/instagram\.com/i.test(url)) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <instagram_url>`)
  return handleMediaDownload(ctx, false, 'Instagram')
}
registerCommand({ name: 'instagram', category: 'download', description: 'Download Instagram Reel/Post', usage: 'instagram <url>', handler: handleInstagram })
registerCommand({ name: 'ig3', category: 'download', description: 'Instagram downloader v3', usage: 'ig3 <url>', handler: handleInstagram })
registerCommand({ name: 'igdl2', category: 'download', description: 'Instagram downloader v2', usage: 'igdl2 <url>', handler: handleInstagram })
registerCommand({ name: 'igdl4', category: 'download', description: 'Instagram downloader v4', usage: 'igdl4 <url>', handler: handleInstagram })

registerCommand({ name: 'fb', category: 'download', description: 'Download Facebook video', usage: 'fb <url>', handler: (ctx) => { if (!/facebook\.com|fb\.watch/i.test(ctx.text || '')) return ctx.reply(`Usage: ${ctx.prefix}fb <facebook_url>`); return handleMediaDownload(ctx, false, 'Facebook') } })
registerCommand({ name: 'twitter', category: 'download', description: 'Download Twitter/X video', usage: 'twitter <url>', handler: (ctx) => { if (!/twitter\.com|x\.com/i.test(ctx.text || '')) return ctx.reply(`Usage: ${ctx.prefix}twitter <x_url>`); return handleMediaDownload(ctx, false, 'Twitter/X') } })
registerCommand({ name: 'capcut', category: 'download', description: 'Download CapCut template video', usage: 'capcut <url>', handler: (ctx) => { if (!/capcut\.com/i.test(ctx.text || '')) return ctx.reply(`Usage: ${ctx.prefix}capcut <capcut_url>`); return handleMediaDownload(ctx, false, 'CapCut') } })

registerCommand({
  name: 'spotify',
  category: 'download',
  description: 'Search & download Spotify track via YouTube audio match',
  usage: 'spotify <song or spotify_url>',
  handler: async (ctx) => {
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}spotify <song name or URL>`)
    let query = ctx.text.trim()
    if (/open\.spotify\.com/i.test(query)) {
      try {
        const html = await fetchJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(query)}`)
        if (html?.title) query = html.title
      } catch (_) {}
    }
    ctx.text = query
    return handleMediaDownload(ctx, true, 'Spotify Track')
  }
})

// Pinterest
async function handlePinterest(ctx, mode = 'img') {
  const q = (ctx.text || '').trim()
  if (!q) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <url or search query>`)
  if (/pinterest\.com|pin\.it/i.test(q)) {
    return handleMediaDownload(ctx, false, 'Pinterest')
  }
  try {
    const buf = await fetchBuffer(`https://image.pollinations.ai/prompt/${encodeURIComponent(`pinterest aesthetic photography ${q}`)}?width=720&height=1080&nologo=true`, { timeout: 20000 })
    await ctx.send({ image: buf, caption: `📌 *Pinterest (${mode}):* ${q}` })
  } catch (e) {
    await ctx.reply(`❌ Pinterest failed: ${e.message}`)
  }
}
registerCommand({ name: 'pinterest', category: 'download', description: 'Download or search Pinterest media', usage: 'pinterest <url|query>', handler: (ctx) => handlePinterest(ctx, 'pin') })
registerCommand({ name: 'pinterestimg', category: 'download', description: 'Fetch Pinterest image', usage: 'pinterestimg <url|query>', handler: (ctx) => handlePinterest(ctx, 'image') })
registerCommand({ name: 'pinterestvid', category: 'download', description: 'Download Pinterest video', usage: 'pinterestvid <url>', handler: (ctx) => handlePinterest(ctx, 'video') })

// APK & Aptoide
async function handleApk(ctx) {
  const q = (ctx.text || '').trim()
  if (!q) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <app name>`)
  try {
    const d = await fetchJson(`https://ws75.aptoide.com/api/7/apps/search?query=${encodeURIComponent(q)}&limit=3`, { timeout: 12000 })
    const app = d?.datalist?.list?.[0]
    if (!app) return ctx.reply(`❌ "${q}" APK not found on Aptoide.`)
    const dlUrl = app.file?.path_alt || app.file?.path
    const sizeMb = app.size ? (app.size / 1024 / 1024).toFixed(1) : 'N/A'
    await ctx.reply(
      `📦 *APK Found: ${app.name}*\n` +
      `• *Package:* ${app.package}\n` +
      `• *Version:* ${app.file?.vername || 'N/A'}\n` +
      `• *Size:* ${sizeMb} MB\n` +
      `• *Download:* ${dlUrl || 'Unavailable'}`
    )
  } catch (e) {
    await ctx.reply(`❌ APK search failed: ${e.message}`)
  }
}
registerCommand({ name: 'apk', category: 'download', description: 'Search and get APK download info', usage: 'apk <app_name>', handler: handleApk })
registerCommand({ name: 'aptoide', category: 'download', description: 'Search Aptoide store for Android apps', usage: 'aptoide <app_name>', handler: handleApk })

registerCommand({
  name: 'terabox',
  category: 'download',
  description: 'Extract Terabox share link metadata',
  usage: 'terabox <terabox_url>',
  handler: async (ctx) => {
    const url = (ctx.text || '').trim()
    if (!/terabox|1024tera/i.test(url)) return ctx.reply(`Usage: ${ctx.prefix}terabox <terabox_share_url>`)
    await ctx.reply(`📦 *Terabox Link Detected:*\n🔗 ${url}\n\n_(Direct download mirror: open via browser or Terabox app if token-gated.)_`)
  }
})

registerCommand({
  name: 'tgpack',
  category: 'download',
  description: 'Fetch Telegram sticker pack info',
  usage: 'tgpack <t.me/addstickers/...>',
  handler: async (ctx) => {
    const m = String(ctx.text || '').match(/addstickers\/([A-Za-z0-9_]+)/i)
    if (!m) return ctx.reply(`Usage: ${ctx.prefix}tgpack https://t.me/addstickers/<pack_name>`)
    await ctx.reply(`🎭 *Telegram Sticker Pack:* \`${m[1]}\`\n🔗 https://t.me/addstickers/${m[1]}`)
  }
})

registerCommand({
  name: 'novel',
  category: 'download',
  description: 'Search Urdu/English novels & books via OpenLibrary',
  usage: 'novel <title>',
  handler: async (ctx) => {
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}novel <book title>`)
    const d = await fetchJson(`https://openlibrary.org/search.json?q=${encodeURIComponent(ctx.text)}&limit=4`, { timeout: 12000 })
    const docs = d?.docs || []
    if (!docs.length) return ctx.reply(`❌ No novel/book found for "${ctx.text}".`)
    const out = docs.map((b, i) => `${i + 1}. *${b.title}* — _${(b.author_name || ['Unknown'])[0]}_ (${b.first_publish_year || 'N/A'})\n   🔗 https://openlibrary.org${b.key}`).join('\n\n')
    await ctx.reply(`📚 *Novel / Book Search:*\n\n${out}`)
  }
})

registerCommand({
  name: 'web2zip',
  category: 'download',
  description: 'Fetch webpage HTML source and deliver as a downloadable .html/.zip package',
  usage: 'web2zip <url>',
  handler: async (ctx) => {
    const url = (ctx.text || '').trim()
    if (!/^https?:\/\//i.test(url)) return ctx.reply(`Usage: ${ctx.prefix}web2zip https://example.com`)
    const html = await fetchBuffer(url, { timeout: 15000 })
    const htmlP = dlTmpPath('html')
    const zipP = dlTmpPath('zip')
    fs.writeFileSync(htmlP, html)
    try {
      await runCmd('zip', ['-j', zipP, htmlP])
      await ctx.send({ document: fs.readFileSync(zipP), mimetype: 'application/zip', fileName: 'website.zip', caption: `🌐 Archived: ${url}` })
    } catch (_) {
      await ctx.send({ document: html, mimetype: 'text/html', fileName: 'index.html', caption: `🌐 HTML Source: ${url}` })
    } finally { rmTmp(htmlP); rmTmp(zipP) }
  }
})

registerCommand({
  name: 'xgirl',
  category: 'download',
  description: 'Fetch stylish SFW anime/aesthetic wallpaper',
  usage: 'xgirl [theme]',
  handler: async (ctx) => {
    const d = await fetchJson('https://api.waifu.pics/sfw/waifu', { timeout: 10000 })
    const buf = await fetchBuffer(d.url)
    await ctx.send({ image: buf, caption: '🌸 *Wallpaper*' })
  }
})

module.exports = { searchYouTube, handleMediaDownload }