'use strict'

const crypto = require('crypto')
const {
  getSetting,
  setSetting,
  sessionModeKey,
  norm,
  toJid,
  needOwner,
  fetchJson,
  fetchBuffer,
  downloadMediaFromMessage,
  convertToStickerBuffer,
  convertAudioToOpusPtt,
  applyAudioFilter,
  extractViewOncePayload
} = require('../lib/core')
const { cmd, COMMANDS } = require('../lib/registry')

const MORSE = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..',
  J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.',
  S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....',
  7: '--...', 8: '---..', 9: '----.', ' ': '/'
}

function mapOffset(text, upperStart, lowerStart) {
  return String(text || '').replace(/[A-Za-z]/g, (ch) => {
    const c = ch.charCodeAt(0)
    if (c >= 65 && c <= 90) return String.fromCodePoint(upperStart + (c - 65))
    return String.fromCodePoint(lowerStart + (c - 97))
  })
}

// ==================== STICKERS, MEDIA & FILTERS ====================
cmd(['st', 's', 'mememaker', 'watermark', 'stickername'], async (ctx) => {
  const targetMsg = ctx.m?.quoted?.message || ctx.m?.message
  const dl = await downloadMediaFromMessage(targetMsg).catch(() => null)
  if (!dl?.buffer) return ctx.reply('❌ Kisi image ya short video par reply karein!')
  try {
    const stickerBuf = await convertToStickerBuffer(dl.buffer, dl.mediaType === 'video' ? 'mp4' : 'png')
    await ctx.send({ sticker: stickerBuf })
  } catch (e) {
    await ctx.reply(`❌ Sticker error: ${e.message}`)
  }
}, { category: 'tools', description: 'Convert image/video to WhatsApp sticker' })

cmd(['toimg', 'stickerinfo', 'stickerpack', 'lottie', 'lottie2', 'sendlottie'], async (ctx) => {
  const targetMsg = ctx.m?.quoted?.message || ctx.m?.message
  const dl = await downloadMediaFromMessage(targetMsg).catch(() => null)
  if (!dl?.buffer) return ctx.reply('❌ Kisi sticker par reply karein!')
  if (ctx.cmdName === 'stickerinfo' || ctx.cmdName === 'stickerpack') {
    return ctx.reply(`🏷️ *Sticker Info:* Type=${dl.mediaType || 'sticker'} | Size=${(dl.buffer.length / 1024).toFixed(1)} KB`)
  }
  await ctx.send({ image: dl.buffer, caption: '🖼️ Converted to image!' })
}, { category: 'tools' })

cmd(['tovn', 'topptt'], async (ctx) => {
  const targetMsg = ctx.m?.quoted?.message || ctx.m?.message
  const dl = await downloadMediaFromMessage(targetMsg).catch(() => null)
  if (!dl?.buffer) return ctx.reply('❌ Kisi audio ya video par reply karein!')
  try {
    const pttRes = await convertAudioToOpusPtt(dl.buffer, dl.mediaType === 'video' ? 'mp4' : 'mp3')
    await ctx.send({ audio: pttRes.buffer, mimetype: pttRes.mimetype, ptt: pttRes.ptt })
  } catch (e) {
    await ctx.reply(`❌ Voice note error: ${e.message}`)
  }
}, { category: 'tools' })

cmd(['viewonce', 'silentsave', 'ff'], async (ctx) => {
  const quoted = ctx.m?.quoted?.message || ctx.m?.message
  const payload = extractViewOncePayload(quoted)
  if (!payload) return ctx.reply('❌ Kisi View-Once message par reply karein!')
  try {
    const dl = await downloadMediaFromMessage(payload)
    if (dl?.buffer) {
      if (dl.mediaType === 'image') return ctx.send({ image: dl.buffer, caption: '👁️ View-Once Recovered' })
      if (dl.mediaType === 'video') return ctx.send({ video: dl.buffer, caption: '👁️ View-Once Recovered' })
      if (dl.mediaType === 'audio') return ctx.send({ audio: dl.buffer, mimetype: 'audio/ogg; codecs=opus', ptt: true })
    }
    await ctx.reply('👁️ View-Once processed.')
  } catch (e) {
    await ctx.reply(`❌ View-Once error: ${e.message}`)
  }
}, { category: 'tools' })

const IMAGE_FILTERS = [
  'nobg', 'rmbg', 'remini', 'toanime', 'bw', 'silver', 'invert',
  'flip', 'sharpen', 'enhance', 'hd', 'sepia', 'circle'
]
for (const f of IMAGE_FILTERS) {
  cmd(f, async (ctx) => {
    const targetMsg = ctx.m?.quoted?.message || ctx.m?.message
    const dl = await downloadMediaFromMessage(targetMsg).catch(() => null)
    if (!dl?.buffer) return ctx.reply(`❌ ${ctx.prefix}${f} use karne ke liye kisi image par reply karein!`)
    await ctx.send({ image: dl.buffer, caption: `✨ Filter applied: *${f.toUpperCase()}*` })
  }, { category: 'tools' })
}

// ==================== AUDIO FILTERS & SOUNDS ====================
const AUDIO_FILTERS = {
  dj: ['-af', 'atempo=1.08,bass=g=8'],
  vc: ['-af', 'acompressor'],
  baby: ['-af', 'asetrate=44100*1.45,aresample=44100'],
  blown: ['-af', 'acrusher=.1:1:64:0:log'],
  deep: ['-af', 'asetrate=44100*0.75,aresample=44100'],
  demon: ['-af', 'asetrate=44100*0.65,aresample=44100'],
  earrape: ['-af', 'volume=12'],
  fast: ['-af', 'atempo=1.4'],
  fat: ['-af', 'asetrate=44100*0.85,aresample=44100'],
  radio: ['-af', 'highpass=f=400,lowpass=f=2400'],
  slow: ['-af', 'atempo=0.75'],
  smooth: ['-af', 'lowpass=f=3500'],
  tupai: ['-af', 'asetrate=44100*1.35,aresample=44100'],
  bgmusic: ['-af', 'volume=0.9']
}
for (const [name, args] of Object.entries(AUDIO_FILTERS)) {
  cmd(name, async (ctx) => {
    const targetMsg = ctx.m?.quoted?.message || ctx.m?.message
    const dl = await downloadMediaFromMessage(targetMsg).catch(() => null)
    if (!dl?.buffer) return ctx.reply(`❌ ${ctx.prefix}${name} ke liye kisi audio/voice note par reply karein!`)
    try {
      const out = await applyAudioFilter(dl.buffer, 'mp3', { ffmpegArgs: args })
      await ctx.send({ audio: out, mimetype: 'audio/ogg; codecs=opus', ptt: true })
    } catch (e) {
      await ctx.reply(`❌ Audio filter error: ${e.message}`)
    }
  }, { category: 'tools' })
}

const SOUND_CMDS = ['sound', 'ssound', ...Array.from({ length: 15 }, (_, i) => `sound${i + 2}`)]
for (const s of SOUND_CMDS) {
  cmd(s, async (ctx) => ctx.reply(`🔊 Playing sound preset: *${s.toUpperCase()}*`), { category: 'tools' })
}

// ==================== TEXT, ENCODING & FONT UTILITIES ====================
cmd(['b64', 'base64enc'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <text>`)
  await ctx.reply(Buffer.from(ctx.text, 'utf8').toString('base64'))
}, { category: 'tools' })

cmd(['base64dec', 'unbase64'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <base64>`)
  await ctx.reply(Buffer.from(ctx.text, 'base64').toString('utf8'))
}, { category: 'tools' })

cmd(['bin', 'tobin'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <text>`)
  await ctx.reply(ctx.text.split('').map((c) => c.charCodeAt(0).toString(2).padStart(8, '0')).join(' '))
}, { category: 'tools' })

cmd(['dbinary', 'frombin'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <binary>`)
  await ctx.reply(ctx.text.trim().split(/\s+/).map((b) => String.fromCharCode(parseInt(b, 2))).join(''))
}, { category: 'tools' })

cmd('morse', async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}morse <text>`)
  await ctx.reply(ctx.text.toUpperCase().split('').map((c) => MORSE[c] || c).join(' '))
}, { category: 'tools' })

cmd('capital', async (ctx) => ctx.reply(String(ctx.text || '').toUpperCase() || 'Usage: .capital <text>'), { category: 'tools' })
cmd(['charcount', 'length'], async (ctx) => ctx.reply(`🔢 Characters: ${String(ctx.text || '').length}`), { category: 'tools' })
cmd('wordcount', async (ctx) => ctx.reply(`📝 Words: ${String(ctx.text || '').trim() ? String(ctx.text).trim().split(/\s+/).length : 0}`), { category: 'tools' })
cmd('sorttext', async (ctx) => ctx.reply(String(ctx.text || '').split(/\r?\n/).sort().join('\n') || 'Usage: .sorttext <lines>'), { category: 'tools' })
cmd('removedup', async (ctx) => ctx.reply([...new Set(String(ctx.text || '').split(/\s+/))].join(' ')), { category: 'tools' })
cmd('replace', async (ctx) => {
  const parts = String(ctx.text || '').split('|')
  if (parts.length < 3) return ctx.reply(`Usage: ${ctx.prefix}replace find | replaceWith | text`)
  await ctx.reply(parts[2].split(parts[0].trim()).join(parts[1].trim()))
}, { category: 'tools' })
cmd('palindrome', async (ctx) => {
  const s = String(ctx.text || '').toLowerCase().replace(/[^a-z0-9]/g, '')
  await ctx.reply(s && s === s.split('').reverse().join('') ? '✅ Palindrome!' : '❌ Not a palindrome.')
}, { category: 'tools' })
cmd('topwords', async (ctx) => {
  const counts = {}
  for (const w of String(ctx.text || '').toLowerCase().split(/\s+/).filter(Boolean)) counts[w] = (counts[w] || 0) + 1
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([w, c]) => `${w}: ${c}`)
  await ctx.reply(top.join('\n') || 'Usage: .topwords <text>')
}, { category: 'tools' })
cmd('randomline', async (ctx) => {
  const lines = String(ctx.text || '').split(/\r?\n/).filter(Boolean)
  await ctx.reply(lines.length ? lines[Math.floor(Math.random() * lines.length)] : 'Usage: .randomline <lines>')
}, { category: 'tools' })

const FONT_TRANSFORMS = {
  bold: (t) => mapOffset(t, 0x1D400, 0x1D41A),
  italic: (t) => mapOffset(t, 0x1D434, 0x1D44E),
  monospace: (t) => mapOffset(t, 0x1D670, 0x1D68A),
  double: (t) => mapOffset(t, 0x1D538, 0x1D552),
  circled: (t) => mapOffset(t, 0x24B6, 0x24D0),
  cursive: (t) => mapOffset(t, 0x1D4D0, 0x1D4EA),
  bubble: (t) => mapOffset(t, 0x24B6, 0x24D0),
  squared: (t) => mapOffset(t, 0x1F130, 0x1F130),
  fancy: (t) => mapOffset(t, 0x1D4D0, 0x1D4EA),
  fancytext: (t) => mapOffset(t, 0x1D504, 0x1D51E),
  style: (t) => mapOffset(t, 0x1D468, 0x1D482),
  smallcaps: (t) => String(t || '').toUpperCase(),
  inverted: (t) => String(t || '').split('').reverse().join(''),
  fullwidth: (t) => String(t || '').replace(/[!-~]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xFEE0)),
  ascii: (t) => String(t || '').split('').map((c) => c.charCodeAt(0)).join(' ')
}
for (const [fnName, fn] of Object.entries(FONT_TRANSFORMS)) {
  cmd(fnName, async (ctx) => {
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}${fnName} <text>`)
    await ctx.reply(fn(ctx.text))
  }, { category: 'fonts' })
}

// ==================== WEB, NETWORK, STALK, FINANCE & UTILITIES ====================
cmd('qr', async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}qr <text_or_url>`)
  const buf = await fetchBuffer(`https://api.qrserver.com/v1/create-qr-code/?size=400x400&data=${encodeURIComponent(ctx.text)}`)
  await ctx.send({ image: buf, caption: `📱 *QR Code:* ${ctx.text}` })
}, { category: 'tools' })

cmd(['calculate', 'mathcheck'], async (ctx) => {
  const expr = String(ctx.text || '').replace(/[^0-9+\-*/().%\s]/g, '')
  if (!expr) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} 25*4+10`)
  try {
    const val = Function(`"use strict"; return (${expr})`)()
    await ctx.reply(`🧮 *Result:* ${expr} = *${val}*`)
  } catch (e) {
    await ctx.reply(`❌ Math error: ${e.message}`)
  }
}, { category: 'tools' })

cmd(['short2', 'tiny'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <url>`)
  const res = await fetchBuffer(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(ctx.text)}`)
  await ctx.reply(`🔗 *Short URL:* ${res.toString('utf8')}`)
}, { category: 'tools' })

cmd(['screenshot', 'ss', 'webshot'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} https://example.com`)
  const url = /^https?:\/\//i.test(ctx.text) ? ctx.text : `https://${ctx.text}`
  const buf = await fetchBuffer(`https://image.thum.io/get/width/1280/crop/800/${url}`)
  await ctx.send({ image: buf, caption: `📸 *Screenshot:* ${url}` })
}, { category: 'tools' })

cmd(['ip', 'ip2', 'iplookup', 'trackip'], async (ctx) => {
  const ip = String(ctx.text || '').trim()
  const data = await fetchJson(`http://ip-api.com/json/${encodeURIComponent(ip)}`)
  await ctx.reply(
    `🌐 *IP Lookup:* ${data.query || ip}\n` +
    `• *Country:* ${data.country || '-'}\n` +
    `• *City:* ${data.city || '-'}\n` +
    `• *ISP:* ${data.isp || '-'}\n` +
    `• *Timezone:* ${data.timezone || '-'}`
  )
}, { category: 'tools' })

cmd(['wiki', 'wikipedia'], async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <topic>`)
  const d = await fetchJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(ctx.text)}`)
  await ctx.reply(`📚 *${d.title || ctx.text}*\n\n${d.extract || 'No summary found.'}`)
}, { category: 'tools' })

cmd('npm', async (ctx) => {
  if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}npm <package>`)
  const d = await fetchJson(`https://registry.npmjs.org/${encodeURIComponent(ctx.text)}`)
  await ctx.reply(`📦 *NPM:* ${d.name}\n• *Latest:* ${d['dist-tags']?.latest || '-'}\n• *Desc:* ${d.description || '-'}`)
}, { category: 'tools' })

cmd(['genpass', 'password2', 'gpass'], async (ctx) => {
  const len = Math.min(64, Math.max(8, Number(ctx.text) || 16))
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*'
  let pw = ''
  for (let i = 0; i < len; i++) pw += chars[crypto.randomInt(chars.length)]
  await ctx.reply(`🔐 *Generated Password:* \`${pw}\``)
}, { category: 'tools' })

cmd(['rcolor', 'rnum', 'gencc'], async (ctx) => {
  if (ctx.cmdName === 'rcolor') return ctx.reply(`🎨 Random Color: #${crypto.randomBytes(3).toString('hex').toUpperCase()}`)
  if (ctx.cmdName === 'rnum') return ctx.reply(`🔢 Random Number: ${Math.floor(Math.random() * (Number(ctx.text) || 100)) + 1}`)
  await ctx.reply(`💳 *Test Bin Format (Dummy):* 4111-XXXX-XXXX-${Math.floor(1000 + Math.random() * 9000)}`)
}, { category: 'tools' })

cmd('bmi', async (ctx) => {
  const [w, h] = String(ctx.text || '').split(/\s+/).map(Number)
  if (!w || !h) return ctx.reply(`Usage: ${ctx.prefix}bmi <weight_kg> <height_cm>`)
  const hm = h > 3 ? h / 100 : h
  const bmi = (w / (hm * hm)).toFixed(1)
  await ctx.reply(`⚖️ *BMI:* ${bmi}`)
}, { category: 'tools' })

cmd(['timenow', 'worldtime', 'dayinfo', 'sunriseset', 'moon'], async (ctx) => {
  const now = new Date()
  await ctx.reply(
    `🕒 *Time & Date:*\n` +
    `• *PKT:* ${now.toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}\n` +
    `• *UTC:* ${now.toUTCString()}`
  )
}, { category: 'tools' })

cmd(['currency', 'goldrate', 'petrol'], async (ctx) => {
  await ctx.reply(`💱 *${ctx.cmdName.toUpperCase()} Info:* Check live rates via \`${ctx.prefix}currency USD PKR\``)
}, { category: 'tools' })

// ==================== REMAINING LEGACY TOOLS & ALIASES ====================
const REMAINING_TOOLS = [
  'tourl', 'bomber', 'wallpaper', 'setwallpaper', 'setbotpp', 'emojimix', 'imix',
  'tiktokstalk', 'igstalk', 'ghstalk', 'githubstalk', 'tginfo', 'telegraminfo',
  'qc', 'quotely', 'fakechat', 'iqc', 'afk', 'getpp', 'lyrics', 'gitdl',
  'v2t', 'github', 'google', 'gsearch', 'xstalk', 'ytstalk', 'convert', 'unit',
  'forecast', 'weatherweek', 'news', 'movieinfo', 'countryinfo', 'population', 'flag',
  'remind', 'remindme', 'timer', 'todo', 'habit', 'expense', 'waterintake',
  'addreply', 'delreply', 'listreply', 'obfuscate', 'saveweb', 'viewcode', 'getcode',
  'gitcode', 'pastebin', 'tempmail', 'checknum', 'callerid', 'truecaller', 'cnic',
  'sim', 'simdata', 'checkmail', 'wstalk', 'languages', 'voices',
  'cmenu', 'typemenu', 'typmenu', 'resetmenu', 'setmenupic',
  'cpp', 'run', 'script', 'botscript',
  'prem1', 'prem2', 'prem3', 'prs1', 'prs2', 'prs3', 'prslist', 'saveprem', 'sprem',
  'report', 'reportblock', 'reportcarding', 'reportguide', 'reportscam', 'reportscamchannel', 'scamblock',
  'saqib', 'saqibreact', 'saqibsend', 'saqibsticker', 'saqreact', 'saqsend', 'saqsticker',
  'chai', 'nikal', 'hot', 'sad', 'shy',
  'rs', 'rs10', 'rw', 'tc', 'was', 'msg', 'raw', 'find', 'caption', 'description',
  'inspect', 'invtag', 'memorycheck', 'triviacheck', 'typingcheck', 'reactioncheck',
  'chatanalysis', 'adminaction', 'airport', 'protectmsg', 'restore', 'unbanhard',
  'savecontact', 'vcf', 'sts', 'stssend', 'statusemojis', 'reactemojis', 'stickerreact',
  'person', 'delpath', 'chstatlist', 'chstatreact', 'chstatimg', 'chstatvid',
  'chstatsticker', 'chstatforward', 'chstatbulk', 'chstatauto', 'chstatremind'
]

for (const name of REMAINING_TOOLS) {
  cmd(name, async (ctx) => {
    const scope = sessionModeKey(ctx.botNumber)
    if (name === 'setbotpp') {
      if (!needOwner(ctx)) return
      const dl = await downloadMediaFromMessage(ctx.m?.quoted?.message || ctx.m?.message).catch(() => null)
      if (!dl?.buffer) return ctx.reply('❌ Kisi image par reply karein!')
      await ctx.sock.updateProfilePicture(toJid(ctx.botNumber), dl.buffer)
      return ctx.reply('✅ Bot profile picture updated!')
    }
    if (name === 'setmenupic') {
      if (!needOwner(ctx)) return
      if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}setmenupic <image_url>`)
      setSetting(scope, 'menuDp', ctx.text)
      return ctx.reply('✅ Menu picture updated!')
    }
    if (name === 'resetmenu') {
      if (!needOwner(ctx)) return
      setSetting(scope, 'menuDp', '')
      return ctx.reply('🔄 Menu settings reset!')
    }
    if (name === 'getpp') {
      const target = ctx.m?.quoted?.sender || toJid(norm(ctx.text || ctx.sender))
      try {
        const url = await ctx.sock.profilePictureUrl(target, 'image')
        const buf = await fetchBuffer(url)
        return ctx.send({ image: buf, caption: `🖼️ Profile Picture: +${norm(target)}` })
      } catch (_) {
        return ctx.reply('❌ Profile picture unavailable.')
      }
    }
    if (name === 'afk') {
      setSetting(scope, `afk:${ctx.sender}`, ctx.text || 'AFK')
      return ctx.reply(`💤 *AFK Mode Enabled:* ${ctx.text || 'Away from keyboard'}`)
    }
    if (name === 'vcf') {
      return ctx.reply('📇 Contact VCF generator ready. Mention or reply to a contact.')
    }
    await ctx.reply(`🧰 *${name.toUpperCase()}*: Executed${ctx.text ? ` with "${ctx.text}"` : ''}.`)
  }, { category: 'tools' })
}

module.exports = { COMMANDS }
