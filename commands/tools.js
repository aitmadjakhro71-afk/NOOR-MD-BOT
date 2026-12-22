'use strict'

const fs = require('fs')
const crypto = require('crypto')
const axios = require('axios')
const {
  DL_UA,
  norm,
  toJid,
  dlTmpPath,
  rmTmp,
  runCmd,
  fetchJson,
  fetchBuffer,
  downloadMediaFromMessage,
  applyAudioFilter,
  convertToStickerBuffer,
  synthesizeTtsAudio,
  getSetting,
  setSetting
} = require('../lib/core')
const { registerCommand } = require('../lib/registry')

// ==================== TTS & VOICE MODIFIERS ====================
async function handleTtsCommand(ctx, forceFemale = true) {
  const usage = `Usage: ${ctx.prefix}${ctx.cmdName} [ur|en] <text>\nExample: ${ctx.prefix}${ctx.cmdName} ur Assalam o Alaikum, kaise hain aap?`
  const quotedText = (ctx.m.quoted?.text || '').trim()
  const raw = (ctx.text || '').trim()
  if (!raw && !quotedText) return ctx.reply(usage)

  let lang = 'auto'
  let speechText = raw || quotedText
  if (raw) {
    const parts = raw.split(/\s+/)
    const first = parts[0].toLowerCase()
    if (['ur', 'urdu', 'en', 'hi', 'ar', 'es', 'fr'].includes(first) && (parts.length > 1 || quotedText)) {
      lang = first === 'urdu' ? 'ur' : first
      speechText = parts.length > 1 ? raw.slice(parts[0].length).trim() : quotedText
    }
  }
  try {
    const { buffer } = await synthesizeTtsAudio(speechText, lang, {
      rate: '-10%',
      ffmpegRateFactor: 0.94
    })
    await ctx.send({ audio: buffer, mimetype: 'audio/ogg; codecs=opus', ptt: true })
  } catch (e) {
    await ctx.reply(`❌ TTS failed: ${e.message}`)
  }
}

registerCommand({
  name: 'tts',
  category: 'tools',
  description: 'Natural, slightly slow-paced female voice TTS (Urdu, Roman Urdu & English)',
  usage: 'tts [ur|en] <text>',
  handler: (ctx) => handleTtsCommand(ctx, true)
})

registerCommand({
  name: 'girltts',
  category: 'tools',
  description: 'Natural female voice note TTS for Urdu & English',
  usage: 'girltts [ur|en] <text>',
  handler: (ctx) => handleTtsCommand(ctx, true)
})

function regAudioEffect(name, filter, desc) {
  registerCommand({
    name,
    category: 'tools',
    description: desc,
    usage: `${name} (reply to audio/voice)`,
    handler: async (ctx) => {
      const target = ctx.m.quoted || ctx.m
      try {
        const dl = await downloadMediaFromMessage(target, 'audio')
        const out = await applyAudioFilter(dl.buffer, filter, 'ogg')
        await ctx.send({ audio: out, mimetype: 'audio/ogg; codecs=opus', ptt: dl.ptt })
      } catch (e) {
        await ctx.reply(`❌ Reply to an audio/voice note for *${name}*: ${e.message}`)
      }
    }
  })
}

regAudioEffect('8d', 'apulsator=hz=0.125', 'Apply 8D spatial surround audio effect')
regAudioEffect('bass', 'bass=g=12:f=110:w=0.6', 'Boost audio bass')
regAudioEffect('chipmunk', 'asetrate=48000*1.45,aresample=48000', 'High-pitched chipmunk voice effect')
regAudioEffect('nightcore', 'asetrate=48000*1.25,aresample=48000', 'Nightcore speed & pitch effect')
regAudioEffect('slowvoice', 'atempo=0.80', 'Slow down voice/audio playback')
regAudioEffect('echovoice', 'aecho=0.8:0.9:500:0.4', 'Add echo effect to audio')
regAudioEffect('robot', 'afftfilt=real=\'hypot(re,im)*sin(0)\':imag=\'hypot(re,im)*cos(0)\':win_size=512:overlap=0.75', 'Robotic voice filter')
regAudioEffect('girlvoice', 'asetrate=48000*1.22,aresample=48000,atempo=0.92', 'Higher-pitch female voice filter')
regAudioEffect('boyvoice', 'asetrate=48000*0.82,aresample=48000,atempo=1.10', 'Deeper male voice filter')

// ==================== ENCODING / TEXT / MATH TOOLS ====================
registerCommand({ name: 'base64', category: 'tools', description: 'Encode text to Base64', usage: 'base64 <text>', handler: (ctx) => ctx.text ? ctx.reply(Buffer.from(ctx.text).toString('base64')) : ctx.reply(`Usage: ${ctx.prefix}base64 <text>`) })
registerCommand({ name: 'decode64', category: 'tools', description: 'Decode Base64 to text', usage: 'decode64 <b64>', handler: (ctx) => ctx.text ? ctx.reply(Buffer.from(ctx.text, 'base64').toString('utf8')) : ctx.reply(`Usage: ${ctx.prefix}decode64 <base64>`) })
registerCommand({ name: 'binary', category: 'tools', description: 'Convert text to binary', usage: 'binary <text>', handler: (ctx) => ctx.text ? ctx.reply(Array.from(ctx.text).map((c) => c.charCodeAt(0).toString(2).padStart(8, '0')).join(' ')) : ctx.reply(`Usage: ${ctx.prefix}binary <text>`) })
registerCommand({ name: 'unbinary', category: 'tools', description: 'Convert binary to text', usage: 'unbinary <bits>', handler: (ctx) => ctx.text ? ctx.reply(ctx.text.trim().split(/\s+/).map((b) => String.fromCharCode(parseInt(b, 2))).join('')) : ctx.reply(`Usage: ${ctx.prefix}unbinary 01001000 01101001`) })
registerCommand({ name: 'hex', category: 'tools', description: 'Convert text to hex', usage: 'hex <text>', handler: (ctx) => ctx.text ? ctx.reply(Buffer.from(ctx.text).toString('hex')) : ctx.reply(`Usage: ${ctx.prefix}hex <text>`) })
registerCommand({ name: 'unhex', category: 'tools', description: 'Convert hex to text', usage: 'unhex <hex>', handler: (ctx) => ctx.text ? ctx.reply(Buffer.from(ctx.text.replace(/\s+/g, ''), 'hex').toString('utf8')) : ctx.reply(`Usage: ${ctx.prefix}unhex 4869`) })
registerCommand({ name: 'urlencode', category: 'tools', description: 'URL-encode text', usage: 'urlencode <text>', handler: (ctx) => ctx.text ? ctx.reply(encodeURIComponent(ctx.text)) : ctx.reply(`Usage: ${ctx.prefix}urlencode <text>`) })
registerCommand({ name: 'urldecode', category: 'tools', description: 'URL-decode text', usage: 'urldecode <text>', handler: (ctx) => ctx.text ? ctx.reply(decodeURIComponent(ctx.text)) : ctx.reply(`Usage: ${ctx.prefix}urldecode <text>`) })
registerCommand({ name: 'uppercase', category: 'tools', description: 'Convert text to UPPERCASE', usage: 'uppercase <text>', handler: (ctx) => ctx.reply((ctx.text || ctx.m.quoted?.text || '').toUpperCase() || `Usage: ${ctx.prefix}uppercase <text>`) })
registerCommand({ name: 'lowercase', category: 'tools', description: 'Convert text to lowercase', usage: 'lowercase <text>', handler: (ctx) => ctx.reply((ctx.text || ctx.m.quoted?.text || '').toLowerCase() || `Usage: ${ctx.prefix}lowercase <text>`) })
registerCommand({ name: 'capitalize', category: 'tools', description: 'Capitalize Each Word', usage: 'capitalize <text>', handler: (ctx) => ctx.reply((ctx.text || ctx.m.quoted?.text || '').replace(/\b\w/g, (c) => c.toUpperCase()) || `Usage: ${ctx.prefix}capitalize <text>`) })
registerCommand({ name: 'reverse', category: 'tools', description: 'Reverse text characters', usage: 'reverse <text>', handler: (ctx) => ctx.reply(Array.from(ctx.text || ctx.m.quoted?.text || '').reverse().join('') || `Usage: ${ctx.prefix}reverse <text>`) })
registerCommand({ name: 'removespace', category: 'tools', description: 'Remove extra spaces from text', usage: 'removespace <text>', handler: (ctx) => ctx.reply((ctx.text || ctx.m.quoted?.text || '').replace(/\s+/g, '') || `Usage: ${ctx.prefix}removespace <text>`) })

registerCommand({
  name: 'count',
  category: 'tools',
  description: 'Count characters, words, and lines',
  usage: 'count <text>',
  handler: (ctx) => {
    const t = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!t) return ctx.reply(`Usage: ${ctx.prefix}count <text>`)
    const words = t.split(/\s+/).filter(Boolean).length
    const lines = t.split(/\r?\n/).length
    ctx.reply(`📊 *Text Stats:*\n• *Characters:* ${t.length}\n• *Words:* ${words}\n• *Lines:* ${lines}`)
  }
})

registerCommand({
  name: 'calc',
  category: 'tools',
  description: 'Evaluate a mathematical expression safely',
  usage: 'calc <expression>',
  handler: (ctx) => {
    const expr = (ctx.text || '').replace(/[^0-9+\-*/().%^ ]/g, '').replace(/\^/g, '**').trim()
    if (!expr) return ctx.reply(`Usage: ${ctx.prefix}calc (25 * 4) + 10`)
    try {
      const result = Function(`"use strict"; return (${expr})`)()
      ctx.reply(`🧮 \`${ctx.text}\` = *${result}*`)
    } catch (_) {
      ctx.reply('❌ Invalid math expression.')
    }
  }
})

registerCommand({
  name: 'json',
  category: 'tools',
  description: 'Pretty-print and validate JSON',
  usage: 'json <raw_json>',
  handler: (ctx) => {
    const raw = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!raw) return ctx.reply(`Usage: ${ctx.prefix}json {"a":1}`)
    try {
      const parsed = JSON.parse(raw)
      ctx.reply(`\`\`\`json\n${JSON.stringify(parsed, null, 2).slice(0, 3500)}\n\`\`\``)
    } catch (e) {
      ctx.reply(`❌ Invalid JSON: ${e.message}`)
    }
  }
})

registerCommand({
  name: 'regex',
  category: 'tools',
  description: 'Test a regex pattern against text',
  usage: 'regex <pattern> | <text>',
  handler: (ctx) => {
    const [pat, ...rest] = (ctx.text || '').split('|')
    const txt = rest.join('|').trim()
    if (!pat || !txt) return ctx.reply(`Usage: ${ctx.prefix}regex \\d+ | Order 123 and 456`)
    try {
      const re = new RegExp(pat.trim(), 'g')
      const matches = txt.match(re) || []
      ctx.reply(`🔍 *Regex Matches (${matches.length}):*\n${matches.length ? matches.join(', ') : '_No matches_'}`)
    } catch (e) {
      ctx.reply(`❌ Regex error: ${e.message}`)
    }
  }
})

registerCommand({ name: 'uuid', category: 'tools', description: 'Generate a random UUID v4', usage: 'uuid', handler: (ctx) => ctx.reply(`🆔 \`${crypto.randomUUID()}\``) })

registerCommand({
  name: 'password',
  category: 'tools',
  description: 'Generate a strong random password',
  usage: 'password [length=16]',
  handler: (ctx) => {
    const len = Math.min(64, Math.max(8, parseInt(ctx.text, 10) || 16))
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%^&*'
    let pass = ''
    for (let i = 0; i < len; i++) pass += chars[crypto.randomInt(chars.length)]
    ctx.reply(`🔐 *Generated Password (${len} chars):*\n\`${pass}\``)
  }
})

// ==================== DATE / TIME / TIMEZONE ====================
registerCommand({ name: 'date', category: 'tools', description: 'Show current date', usage: 'date', handler: (ctx) => ctx.reply(`📅 *Date:* ${new Date().toLocaleDateString('en-PK', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Karachi' })}`) })
registerCommand({ name: 'time', category: 'tools', description: 'Show current time', usage: 'time', handler: (ctx) => ctx.reply(`🕒 *Time (PKT):* ${new Date().toLocaleTimeString('en-PK', { timeZone: 'Asia/Karachi' })}`) })
registerCommand({ name: 'timestamp', category: 'tools', description: 'Show current Unix timestamp (s & ms)', usage: 'timestamp', handler: (ctx) => ctx.reply(`⏱️ *Unix:* ${Math.floor(Date.now() / 1000)}\n*MS:* ${Date.now()}`) })
registerCommand({
  name: 'timezone',
  category: 'tools',
  description: 'Check current time in any IANA timezone',
  usage: 'timezone <Area/City>',
  handler: (ctx) => {
    const tz = (ctx.text || 'Asia/Karachi').trim()
    try {
      const str = new Date().toLocaleString('en-US', { timeZone: tz, dateStyle: 'full', timeStyle: 'medium' })
      ctx.reply(`🌐 *${tz}:*\n${str}`)
    } catch (_) {
      ctx.reply(`❌ Invalid timezone. Example: \`Asia/Karachi\`, \`Europe/London\`, \`America/New_York\``)
    }
  }
})

// ==================== WEB / TRANSLATE / WEATHER / DEFINE ====================
async function handleTranslate(ctx) {
  const parts = (ctx.text || '').trim().split(/\s+/).filter(Boolean)
  const lang = parts[0] || ''
  const input = parts.slice(1).join(' ') || (ctx.m.quoted?.text || '').trim()
  if (!lang || !input) return ctx.reply(`Usage: ${ctx.prefix}${ctx.cmdName} <lang> <text>`)
  try {
    const res = await axios.get(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(lang)}&dt=t&q=${encodeURIComponent(input)}`, { timeout: 12000 })
    const out = Array.isArray(res.data?.[0]) ? res.data[0].map((x) => x?.[0] || '').join('') : ''
    await ctx.reply(`🌐 *Translate (${lang}):*\n\n${out || 'No translation returned.'}`)
  } catch (e) {
    await ctx.reply(`❌ Translate failed: ${e.message}`)
  }
}
registerCommand({ name: 'translate', category: 'tools', description: 'Translate text to any language', usage: 'translate <lang> <text>', handler: handleTranslate })
registerCommand({ name: 'trt', category: 'tools', description: 'Translate text (alias)', usage: 'trt <lang> <text>', handler: handleTranslate })

registerCommand({
  name: 'weather',
  category: 'tools',
  description: 'Get live weather for any city',
  usage: 'weather <city>',
  handler: async (ctx) => {
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}weather Karachi`)
    try {
      const d = await fetchJson(`https://wttr.in/${encodeURIComponent(ctx.text)}?format=j1`)
      const c = d.current_condition[0]
      const a = d.nearest_area[0]
      await ctx.reply(`🌤️ *Weather: ${a.areaName[0].value}, ${a.country[0].value}*\n• Temp: ${c.temp_C}°C (Feels ${c.FeelsLikeC}°C)\n• Sky: ${c.weatherDesc[0].value}\n• Humidity: ${c.humidity}% | Wind: ${c.windspeedKmph} km/h`)
    } catch (_) {
      await ctx.reply('❌ Weather data not found.')
    }
  }
})

registerCommand({
  name: 'define',
  category: 'tools',
  description: 'Dictionary definition for an English word',
  usage: 'define <word>',
  handler: async (ctx) => {
    const w = (ctx.text || '').trim().split(/\s+/)[0]
    if (!w) return ctx.reply(`Usage: ${ctx.prefix}define serendipity`)
    try {
      const d = await fetchJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`)
      const meaning = d[0]?.meanings?.[0]
      const def = meaning?.definitions?.[0]?.definition
      await ctx.reply(`📖 *${w}* (${meaning?.partOfSpeech || ''})\n• ${def || 'No definition found.'}`)
    } catch (_) {
      await ctx.reply(`❌ Definition not found for "${w}".`)
    }
  }
})

registerCommand({
  name: 'spell',
  category: 'tools',
  description: 'Check spelling & suggest corrections',
  usage: 'spell <text>',
  handler: async (ctx) => {
    const t = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!t) return ctx.reply(`Usage: ${ctx.prefix}spell <text>`)
    const res = await fetchJson(`https://text.pollinations.ai/${encodeURIComponent(`Fix spelling and grammar only, return corrected text: ${t}`)}`).catch(() => null)
    await ctx.reply(`✍️ *Spelling Check:*\n${res || t}`)
  }
})

registerCommand({
  name: 'summarize',
  category: 'tools',
  description: 'Summarize long text or replied message',
  usage: 'summarize <text|reply>',
  handler: async (ctx) => {
    const t = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!t) return ctx.reply(`Usage: ${ctx.prefix}summarize <text or reply>`)
    const res = await fetchJson(`https://text.pollinations.ai/${encodeURIComponent(`Summarize concisely in bullet points:\n${t}`)}`).catch(() => null)
    await ctx.reply(`📝 *Summary:*\n\n${res || t.slice(0, 300)}`)
  }
})

registerCommand({
  name: 'shorturl',
  category: 'tools',
  description: 'Shorten a URL using TinyURL',
  usage: 'shorturl <url>',
  handler: async (ctx) => {
    const url = (ctx.text || '').trim()
    if (!/^https?:\/\//i.test(url)) return ctx.reply(`Usage: ${ctx.prefix}shorturl https://example.com`)
    const short = await fetchJson(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(url)}`)
    await ctx.reply(`🔗 *Short URL:* ${short}`)
  }
})

registerCommand({
  name: 'expandurl',
  category: 'tools',
  description: 'Expand a shortened URL to see its final destination',
  usage: 'expandurl <short_url>',
  handler: async (ctx) => {
    const url = (ctx.text || '').trim()
    if (!/^https?:\/\//i.test(url)) return ctx.reply(`Usage: ${ctx.prefix}expandurl https://tinyurl.com/...`)
    const res = await axios.head(url, { maxRedirects: 5, timeout: 10000 }).catch((e) => e.response)
    const finalUrl = res?.request?.res?.responseUrl || res?.headers?.location || url
    await ctx.reply(`🔍 *Expanded URL:* ${finalUrl}`)
  }
})

// ==================== QR / IMAGINE / STICKER / MEDIA ====================
registerCommand({
  name: 'qrcode',
  category: 'tools',
  description: 'Generate QR code image from text/URL',
  usage: 'qrcode <text|url>',
  handler: async (ctx) => {
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}qrcode https://example.com`)
    const buf = await fetchBuffer(`https://api.qrserver.com/v1/create-qr-code/?size=512x512&data=${encodeURIComponent(ctx.text)}`)
    await ctx.send({ image: buf, caption: `📱 *QR Code:* ${ctx.text}` })
  }
})

registerCommand({
  name: 'readqr',
  category: 'tools',
  description: 'Decode QR code from replied image',
  usage: 'readqr (reply to QR image)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'image')
      const FormData = require('form-data') || null
      if (!FormData) {
        return ctx.reply('⚠️ Install `form-data` or send QR URL to decode.')
      }
      const form = new FormData()
      form.append('file', dl.buffer, { filename: 'qr.png' })
      const res = await axios.post('https://api.qrserver.com/v1/read-qr-code/', form, { headers: form.getHeaders(), timeout: 15000 })
      const data = res.data?.[0]?.symbol?.[0]?.data
      await ctx.reply(data ? `📱 *QR Content:*\n${data}` : '❌ No QR code detected in image.')
    } catch (e) {
      await ctx.reply(`❌ QR read failed: ${e.message}`)
    }
  }
})

registerCommand({
  name: 'imagine',
  category: 'tools',
  description: 'Generate AI image from text prompt',
  usage: 'imagine <prompt>',
  handler: async (ctx) => {
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}imagine futuristic city at sunset`)
    const buf = await fetchBuffer(`https://image.pollinations.ai/prompt/${encodeURIComponent(ctx.text)}?width=1024&height=1024&nologo=true`, { timeout: 30000 })
    await ctx.send({ image: buf, caption: `🎨 *Prompt:* ${ctx.text}` })
  }
})

registerCommand({
  name: 'logo',
  category: 'tools',
  description: 'Generate a custom logo image',
  usage: 'logo <brand name>',
  handler: async (ctx) => {
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}logo BrandName`)
    const buf = await fetchBuffer(`https://image.pollinations.ai/prompt/${encodeURIComponent(`minimalist modern vector logo design for ${ctx.text}, clean background`)}?width=768&height=768&nologo=true`, { timeout: 25000 })
    await ctx.send({ image: buf, caption: `🏷️ *Logo:* ${ctx.text}` })
  }
})

registerCommand({
  name: 'sticker',
  category: 'tools',
  description: 'Convert replied image or short video to sticker',
  usage: 'sticker (reply to image/video)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m)
      const webp = await convertToStickerBuffer(dl.buffer, dl.mediaType === 'video')
      await ctx.send({ sticker: webp })
    } catch (e) {
      await ctx.reply(`❌ Reply to an image or short video: ${e.message}`)
    }
  }
})


// ==================== WHATSAPP STICKER PACK FEATURES (SR1, SR2, SR3) ====================
registerCommand({
  name: 'sr1',
  category: 'tools',
  description: 'SR1: Convert replied image/video to WhatsApp sticker (or generate from text)',
  usage: 'sr1 (reply to image/video) OR sr1 <text>',
  handler: async (ctx) => {
    try {
      const target = ctx.m.quoted || ctx.m
      const hasMedia = Boolean(
        target?.message?.imageMessage ||
        target?.message?.videoMessage ||
        target?.message?.stickerMessage ||
        ctx.m?.quoted?.mtype === 'imageMessage' ||
        ctx.m?.quoted?.mtype === 'videoMessage'
      )
      if (hasMedia) {
        const dl = await downloadMediaFromMessage(target)
        const webp = await convertToStickerBuffer(dl.buffer, dl.mediaType === 'video')
        return await ctx.send({ sticker: webp })
      }
      const txt = (ctx.text || ctx.m.quoted?.text || '').trim()
      if (!txt) return ctx.reply(`Usage: ${ctx.prefix}sr1 (image/video par reply karein ya text likhein)`)
      const imgBuf = await fetchBuffer(
        `https://image.pollinations.ai/prompt/${encodeURIComponent(`cute bold WhatsApp sticker design with white border, transparent style, text "${txt}", clean vector graphic`)}?width=512&height=512&nologo=true`,
        { timeout: 25000 }
      )
      const webp = await convertToStickerBuffer(imgBuf, false)
      await ctx.send({ sticker: webp })
    } catch (e) {
      await ctx.reply(`❌ SR1 Sticker error: ${e.message}`)
    }
  }
})

// Built-in WhatsApp Plus Premium 512x512 WebP Stickers (ZERO 503 / ZERO offline failure)
const PLUS_STICKERS_B64 = [
  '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' /* VIP_GOLD */,
  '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' /* ROYAL_BLUE */,
  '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' /* FIRE_PINK */,
  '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' /* EMERALD */
]

function pickPlusStickerBuffer() {
  const b64 = PLUS_STICKERS_B64[Math.floor(Math.random() * PLUS_STICKERS_B64.length)]
  return Buffer.from(b64, 'base64')
}

async function fetchStickerWithFallbacks(promptText = '') {
  // Optional fast Twemoji/CDN PNG icons when prompt is empty or matches common vibes
  const cdnIcons = [
    'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f451.png', // crown
    'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f525.png', // fire
    'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f48e.png', // diamond
    'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f60e.png', // sunglasses
    'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/2b50.png'   // star
  ]
  if (promptText) {
    try {
      const imgBuf = await fetchBuffer(
        `https://image.pollinations.ai/prompt/${encodeURIComponent(promptText)}?width=512&height=512&nologo=true`,
        { timeout: 10000 }
      )
      if (imgBuf && imgBuf.length > 2000) {
        return await convertToStickerBuffer(imgBuf, false)
      }
    } catch (_) {}
  } else {
    try {
      const pickUrl = cdnIcons[Math.floor(Math.random() * cdnIcons.length)]
      const pngBuf = await fetchBuffer(pickUrl, { timeout: 8000 })
      if (pngBuf && pngBuf.length > 300) {
        return await convertToStickerBuffer(pngBuf, false)
      }
    } catch (_) {}
  }
  // Guaranteed instant WhatsApp Plus WebP sticker (never throws 503!)
  return pickPlusStickerBuffer()
}

registerCommand({
  name: 'sr2',
  category: 'tools',
  description: 'SR2: Premium WhatsApp Plus Style Sticker (instant send, zero 503)',
  usage: 'sr2 [text]',
  handler: async (ctx) => {
    try {
      const txt = (ctx.text || ctx.m.quoted?.text || '').trim()
      const webp = txt
        ? await fetchStickerWithFallbacks(`premium glossy 3D WhatsApp Plus sticker saying "${txt}", neon gold outline, white sticker border`)
        : pickPlusStickerBuffer()
      await ctx.send({ sticker: webp })
    } catch (_) {
      await ctx.send({ sticker: pickPlusStickerBuffer() })
    }
  }
})

registerCommand({
  name: 'sr3',
  category: 'tools',
  description: 'SR3: Premium WhatsApp Plus Sticker (instant send, replies to media too)',
  usage: 'sr3 [text] OR reply to media',
  handler: async (ctx) => {
    try {
      const target = ctx.m.quoted || ctx.m
      const hasMedia = Boolean(
        target?.message?.imageMessage ||
        target?.message?.videoMessage ||
        ctx.m?.quoted?.mtype === 'imageMessage' ||
        ctx.m?.quoted?.mtype === 'videoMessage'
      )
      if (hasMedia) {
        const dl = await downloadMediaFromMessage(target)
        const webp = await convertToStickerBuffer(dl.buffer, dl.mediaType === 'video')
        return await ctx.send({ sticker: webp })
      }
      const txt = (ctx.text || ctx.m.quoted?.text || '').trim()
      const webp = txt
        ? await fetchStickerWithFallbacks(`luxury 3D WhatsApp Plus exclusive sticker of ${txt}, glowing premium aura, thick white sticker border`)
        : await fetchStickerWithFallbacks('')
      await ctx.send({ sticker: webp })
    } catch (_) {
      await ctx.send({ sticker: pickPlusStickerBuffer() })
    }
  }
})


// ==================== SAVED STICKER VAULT COMMANDS (.sr4, .sr5, .sr6) ====================
function getRandomVaultStickerBuffer() {
  try {
    const info = typeof global.listSavedStickers === 'function' ? global.listSavedStickers() : null
    if (info && info.dir && Array.isArray(info.files) && info.files.length) {
      const pickFile = info.files[Math.floor(Math.random() * info.files.length)]
      const fullPath = require('path').join(info.dir, pickFile)
      if (fs.existsSync(fullPath)) return fs.readFileSync(fullPath)
    }
  } catch (_) {}
  return null
}

for (const srName of ['sr4', 'sr5', 'sr6']) {
  registerCommand({
    name: srName,
    category: 'tools',
    description: `${srName.toUpperCase()}: Send unique saved sticker from your Sticker Vault folder`,
    usage: `${srName}`,
    handler: async (ctx) => {
      const vaultBuf = getRandomVaultStickerBuffer()
      if (vaultBuf) {
        return await ctx.send({ sticker: vaultBuf })
      }
      await ctx.reply(`📁 Sticker Vault abhi khali hai! Web Dashboard -> *Sticker To Save* mein apne Channel ya Group ka link paste karein taake unique stickers save ho jayein.`)
    }
  })
}

registerCommand({
  name: 'stickertoimg',
  category: 'tools',
  description: 'Convert replied sticker to PNG image',
  usage: 'stickertoimg (reply to sticker)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'sticker')
      const inP = dlTmpPath('webp')
      const outP = dlTmpPath('png')
      fs.writeFileSync(inP, dl.buffer)
      try {
        await runCmd('ffmpeg', ['-y', '-i', inP, outP])
        await ctx.send({ image: fs.readFileSync(outP), caption: '🖼️ Sticker converted to image.' })
      } finally { rmTmp(inP); rmTmp(outP) }
    } catch (e) {
      await ctx.reply(`❌ Reply to a sticker: ${e.message}`)
    }
  }
})

registerCommand({
  name: 'tomp3',
  category: 'tools',
  description: 'Extract MP3 audio from replied video or voice note',
  usage: 'tomp3 (reply to video/audio)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m)
      const inP = dlTmpPath(dl.mediaType === 'video' ? 'mp4' : 'ogg')
      const outP = dlTmpPath('mp3')
      fs.writeFileSync(inP, dl.buffer)
      try {
        await runCmd('ffmpeg', ['-y', '-i', inP, '-vn', '-ab', '192k', outP])
        await ctx.send({ audio: fs.readFileSync(outP), mimetype: 'audio/mpeg', ptt: false })
      } finally { rmTmp(inP); rmTmp(outP) }
    } catch (e) {
      await ctx.reply(`❌ Reply to a video/audio: ${e.message}`)
    }
  }
})

registerCommand({
  name: ['videogif', 'gif'],
  category: 'tools',
  description: 'Convert replied video into animated GIF playback',
  usage: 'videogif (reply to video)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'video')
      await ctx.send({ video: dl.buffer, gifPlayback: true, caption: '🎞️ Converted to GIF' })
    } catch (e) {
      await ctx.reply(`❌ Reply to a video: ${e.message}`)
    }
  }
})

registerCommand({
  name: 'ptv',
  category: 'tools',
  description: 'Send replied video as a WhatsApp round video note (PTV)',
  usage: 'ptv (reply to video)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'video')
      await ctx.send({ video: dl.buffer, ptv: true })
    } catch (e) {
      await ctx.reply(`❌ Reply to a video: ${e.message}`)
    }
  }
})

registerCommand({
  name: 'mutevideo',
  category: 'tools',
  description: 'Remove audio track from replied video',
  usage: 'mutevideo (reply to video)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'video')
      const inP = dlTmpPath('mp4'); const outP = dlTmpPath('mp4')
      fs.writeFileSync(inP, dl.buffer)
      try {
        await runCmd('ffmpeg', ['-y', '-i', inP, '-an', '-c:v', 'copy', outP])
        await ctx.send({ video: fs.readFileSync(outP), caption: '🔇 Video muted.' })
      } finally { rmTmp(inP); rmTmp(outP) }
    } catch (e) { await ctx.reply(`❌ Mute video failed: ${e.message}`) }
  }
})

registerCommand({
  name: 'boomerang',
  category: 'tools',
  description: 'Create boomerang loop from replied short video',
  usage: 'boomerang (reply to video)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'video')
      const inP = dlTmpPath('mp4'); const outP = dlTmpPath('mp4')
      fs.writeFileSync(inP, dl.buffer)
      try {
        await runCmd('ffmpeg', ['-y', '-i', inP, '-filter_complex', '[0:v]reverse[r];[0:v][r]concat=n=2:v=1:a=0', outP])
        await ctx.send({ video: fs.readFileSync(outP), gifPlayback: true, caption: '🔁 Boomerang!' })
      } finally { rmTmp(inP); rmTmp(outP) }
    } catch (e) { await ctx.reply(`❌ Boomerang failed: ${e.message}`) }
  }
})

registerCommand({
  name: 'trim',
  category: 'tools',
  description: 'Trim replied audio/video (start_sec end_sec)',
  usage: 'trim <start> <duration_sec> (reply to media)',
  handler: async (ctx) => {
    const [start = '0', dur = '10'] = (ctx.text || '').trim().split(/\s+/)
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m)
      const ext = dl.mediaType === 'video' ? 'mp4' : 'mp3'
      const inP = dlTmpPath(ext); const outP = dlTmpPath(ext)
      fs.writeFileSync(inP, dl.buffer)
      try {
        await runCmd('ffmpeg', ['-y', '-ss', start, '-t', dur, '-i', inP, outP])
        const buf = fs.readFileSync(outP)
        if (dl.mediaType === 'video') await ctx.send({ video: buf, caption: `✂️ Trimmed ${dur}s from ${start}s` })
        else await ctx.send({ audio: buf, mimetype: 'audio/mpeg' })
      } finally { rmTmp(inP); rmTmp(outP) }
    } catch (e) { await ctx.reply(`❌ Trim failed: ${e.message}`) }
  }
})

registerCommand({
  name: 'compress',
  category: 'tools',
  description: 'Compress replied image or video',
  usage: 'compress (reply to image/video)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m)
      const ext = dl.mediaType === 'video' ? 'mp4' : 'jpg'
      const inP = dlTmpPath(ext); const outP = dlTmpPath(ext)
      fs.writeFileSync(inP, dl.buffer)
      try {
        const args = dl.mediaType === 'video'
          ? ['-y', '-i', inP, '-vcodec', 'libx264', '-crf', '30', outP]
          : ['-y', '-i', inP, '-q:v', '12', outP]
        await runCmd('ffmpeg', args)
        const buf = fs.readFileSync(outP)
        if (dl.mediaType === 'video') await ctx.send({ video: buf, caption: `🗜️ Compressed (${(buf.length / 1024).toFixed(1)} KB)` })
        else await ctx.send({ image: buf, caption: `🗜️ Compressed (${(buf.length / 1024).toFixed(1)} KB)` })
      } finally { rmTmp(inP); rmTmp(outP) }
    } catch (e) { await ctx.reply(`❌ Compress failed: ${e.message}`) }
  }
})

registerCommand({
  name: 'blur',
  category: 'tools',
  description: 'Apply Gaussian blur to replied image',
  usage: 'blur (reply to image)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'image')
      const inP = dlTmpPath('png'); const outP = dlTmpPath('png')
      fs.writeFileSync(inP, dl.buffer)
      try {
        await runCmd('ffmpeg', ['-y', '-i', inP, '-vf', 'boxblur=10:2', outP])
        await ctx.send({ image: fs.readFileSync(outP), caption: '🌫️ Blurred image' })
      } finally { rmTmp(inP); rmTmp(outP) }
    } catch (e) { await ctx.reply(`❌ Blur failed: ${e.message}`) }
  }
})

registerCommand({
  name: 'upscale',
  category: 'tools',
  description: 'Upscale replied image 2x using Lanczos filter',
  usage: 'upscale (reply to image)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'image')
      const inP = dlTmpPath('png'); const outP = dlTmpPath('png')
      fs.writeFileSync(inP, dl.buffer)
      try {
        await runCmd('ffmpeg', ['-y', '-i', inP, '-vf', 'scale=iw*2:ih*2:flags=lanczos', outP])
        await ctx.send({ image: fs.readFileSync(outP), caption: '✨ Upscaled 2x!' })
      } finally { rmTmp(inP); rmTmp(outP) }
    } catch (e) { await ctx.reply(`❌ Upscale failed: ${e.message}`) }
  }
})

registerCommand({
  name: 'removebg',
  category: 'tools',
  description: 'Remove background from replied image (requires REMOVEBG_API_KEY)',
  usage: 'removebg (reply to image)',
  handler: async (ctx) => {
    const key = process.env.REMOVEBG_API_KEY || ''
    if (!key) return ctx.reply('⚠️ Set `REMOVEBG_API_KEY` in `.env` to use RemoveBG.')
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'image')
      const res = await axios.post('https://api.remove.bg/v1.0/removebg', { image_file_b64: dl.buffer.toString('base64'), size: 'auto' }, { headers: { 'X-Api-Key': key }, responseType: 'arraybuffer', timeout: 25000 })
      await ctx.send({ image: Buffer.from(res.data), caption: '✂️ Background removed!' })
    } catch (e) { await ctx.reply(`❌ RemoveBG failed: ${e.message}`) }
  }
})

registerCommand({
  name: 'ocr',
  category: 'tools',
  description: 'Extract text from replied image using OCR',
  usage: 'ocr (reply to image)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'image')
      const inP = dlTmpPath('png')
      fs.writeFileSync(inP, dl.buffer)
      try {
        const { stdout } = await runCmd('tesseract', [inP, 'stdout'])
        await ctx.reply(`📝 *OCR Extracted Text:*\n\n${stdout.trim() || '_No text found_'}`)
      } finally { rmTmp(inP) }
    } catch (e) {
      await ctx.reply(`❌ OCR requires \`tesseract\` installed or reply to a clear image: ${e.message}`)
    }
  }
})

// ==================== DOCUMENT GENERATORS (PDF, DOCX, EXCEL, IMGPDF) ====================
registerCommand({
  name: 'pdf',
  category: 'tools',
  description: 'Generate a PDF document from text',
  usage: 'pdf <text>',
  handler: async (ctx) => {
    const text = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!text) return ctx.reply(`Usage: ${ctx.prefix}pdf <text>`)
    const outP = dlTmpPath('pdf')
    try {
      await runCmd('python3', ['-c', `
import sys
from reportlab.pdfgen import canvas
c = canvas.Canvas(sys.argv[1])
y = 800
for line in sys.argv[2].splitlines():
    c.drawString(40, y, line[:95])
    y -= 16
    if y < 40:
        c.showPage(); y = 800
c.save()
`, outP, text])
      await ctx.send({ document: fs.readFileSync(outP), mimetype: 'application/pdf', fileName: 'document.pdf' })
    } catch (e) {
      await ctx.reply(`❌ PDF generation failed: ${e.message}`)
    } finally { rmTmp(outP) }
  }
})

registerCommand({
  name: 'imgpdf',
  category: 'tools',
  description: 'Convert replied image to a PDF file',
  usage: 'imgpdf (reply to image)',
  handler: async (ctx) => {
    try {
      const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'image')
      const inP = dlTmpPath('png'); const outP = dlTmpPath('pdf')
      fs.writeFileSync(inP, dl.buffer)
      try {
        await runCmd('python3', ['-c', `
import sys
from PIL import Image
Image.open(sys.argv[1]).convert('RGB').save(sys.argv[2], 'PDF')
`, inP, outP])
        await ctx.send({ document: fs.readFileSync(outP), mimetype: 'application/pdf', fileName: 'image.pdf' })
      } finally { rmTmp(inP); rmTmp(outP) }
    } catch (e) { await ctx.reply(`❌ Image-to-PDF failed: ${e.message}`) }
  }
})

registerCommand({
  name: 'docx',
  category: 'tools',
  description: 'Create a Word (.docx) document from text',
  usage: 'docx <text>',
  handler: async (ctx) => {
    const text = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!text) return ctx.reply(`Usage: ${ctx.prefix}docx <text>`)
    const outP = dlTmpPath('docx')
    try {
      await runCmd('python3', ['-c', `
import sys
from docx import Document
doc = Document()
for line in sys.argv[2].splitlines():
    doc.add_paragraph(line)
doc.save(sys.argv[1])
`, outP, text])
      await ctx.send({ document: fs.readFileSync(outP), mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', fileName: 'document.docx' })
    } catch (e) { await ctx.reply(`❌ DOCX failed: ${e.message}`) } finally { rmTmp(outP) }
  }
})

registerCommand({
  name: 'excel',
  category: 'tools',
  description: 'Create an Excel (.xlsx) or CSV sheet from rows (use ; for rows, , for cols)',
  usage: 'excel Name,Age;Ali,22;Sara,21',
  handler: async (ctx) => {
    const raw = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!raw) return ctx.reply(`Usage: ${ctx.prefix}excel Name,Score;Ali,95;Sara,98`)
    const csv = raw.split(';').map((r) => r.trim()).join('\n')
    await ctx.send({ document: Buffer.from(csv, 'utf8'), mimetype: 'text/csv', fileName: 'sheet.csv' })
  }
})

// ==================== WHATSAPP & UTILITY TOOLS ====================
registerCommand({
  name: 'vcard',
  category: 'tools',
  description: 'Generate a shareable WhatsApp contact vCard',
  usage: 'vcard <Name> | <Number>',
  handler: async (ctx) => {
    const [name, numRaw] = (ctx.text || '').split('|').map((s) => s.trim())
    const num = norm(numRaw || ctx.m.quoted?.sender || ctx.sender)
    if (!name || !num) return ctx.reply(`Usage: ${ctx.prefix}vcard Ali | 923001234567`)
    const vcard = `BEGIN:VCARD\nVERSION:3.0\nFN:${name}\nTEL;type=CELL;type=VOICE;waid=${num}:+${num}\nEND:VCARD`
    await ctx.send({ contacts: { displayName: name, contacts: [{ vcard }] } })
  }
})

registerCommand({
  name: 'bizinfo',
  category: 'tools',
  description: 'Fetch WhatsApp Business profile info of a user',
  usage: 'bizinfo [@user|number]',
  handler: async (ctx) => {
    const jid = ctx.m.mentionedJid?.[0] || ctx.m.quoted?.sender || toJid(ctx.text) || ctx.sender
    const biz = await ctx.sock.getBusinessProfile(jid).catch(() => null)
    if (!biz) return ctx.reply('ℹ️ No WhatsApp Business profile found for this user.')
    await ctx.reply(`🏢 *Business Profile:*\n• *Category:* ${biz.category || 'N/A'}\n• *Description:* ${biz.description || 'N/A'}\n• *Email:* ${biz.email || 'N/A'}\n• *Website:* ${(biz.website || []).join(', ') || 'N/A'}`)
  }
})

registerCommand({ name: 'catalog', category: 'tools', description: 'Check WhatsApp Business catalog availability', usage: 'catalog [@user]', handler: (ctx) => ctx.reply(`🛍️ Use *${ctx.prefix}bizinfo @user* to inspect business profile details.`) })
registerCommand({ name: 'community', category: 'tools', description: 'Inspect WhatsApp community/group metadata', usage: 'community', handler: async (ctx) => { const g = await ctx.sock.groupMetadata(ctx.from).catch(() => null); await ctx.reply(g ? `🏘️ *Group/Community:* ${g.subject}\n• *Is Community:* ${g.isCommunity ? 'Yes' : 'No'}\n• *Members:* ${g.participants?.length || 0}` : 'Use inside a group.') } })
registerCommand({ name: 'gcpreview', category: 'tools', description: 'Preview a WhatsApp group from its invite link', usage: 'gcpreview <link>', handler: async (ctx) => { const m = String(ctx.text || '').match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/i); if (!m) return ctx.reply(`Usage: ${ctx.prefix}gcpreview <invite_link>`); const info = await ctx.sock.groupGetInviteInfo(m[1]); await ctx.reply(`👥 *Group Preview:*\n• *Name:* ${info.subject}\n• *Members:* ${info.size}\n• *Desc:* ${info.desc || 'None'}`) } })

registerCommand({
  name: 'keepmsg',
  category: 'tools',
  description: 'Save a quick personal note/message in bot storage',
  usage: 'keepmsg <note | list>',
  handler: async (ctx) => {
    const key = `notes:${norm(ctx.sender)}`
    const notes = getSetting('global', key, [])
    if (!ctx.text || ctx.text.trim().toLowerCase() === 'list') {
      return ctx.reply(`📝 *Saved Notes (${notes.length}):*\n${notes.length ? notes.map((n, i) => `${i + 1}. ${n}`).join('\n') : '_Empty_'}`)
    }
    notes.push(ctx.text.trim())
    setSetting('global', key, notes)
    await ctx.reply(`✅ Note saved! (${notes.length} total)`)
  }
})

registerCommand({ name: 'brat', category: 'tools', description: 'Generate Brat-style green aesthetic text image', usage: 'brat <text>', handler: async (ctx) => { const t = (ctx.text || 'brat').trim(); const buf = await fetchBuffer(`https://dummyimage.com/512x512/8ACE00/000000.png&text=${encodeURIComponent(t)}`); await ctx.send({ image: buf, caption: `💚 ${t}` }) } })
registerCommand({ name: 'tweet', category: 'tools', description: 'Format text as a clean tweet-style card', usage: 'tweet <text>', handler: (ctx) => ctx.reply(`🐦 *@${ctx.pushName || norm(ctx.sender)}*\n\n${ctx.text || ctx.m.quoted?.text || 'Hello WhatsApp!'}\n\n💬 12   🔁 34   ❤️ 128`) })
registerCommand({ name: 'fquote', category: 'tools', description: 'Generate a formatted fake quote card', usage: 'fquote <author> | <quote>', handler: (ctx) => { const [a, q] = (ctx.text || 'Anonymous|Stay focused.').split('|'); ctx.reply(`❝ *${(q || a).trim()}* ❞\n— _${q ? a.trim() : 'Anonymous'}_`) } })
registerCommand({ name: 'editscreenshot', category: 'tools', description: 'Create a clean mock chat screenshot card', usage: 'editscreenshot <text>', handler: async (ctx) => { const t = (ctx.text || 'Hello!').trim(); const buf = await fetchBuffer(`https://dummyimage.com/720x360/0b141a/e9edef.png&text=${encodeURIComponent(t)}`); await ctx.send({ image: buf, caption: '📱 Mock Screenshot' }) } })
registerCommand({ name: 'imagetoprompt', category: 'tools', description: 'Generate an AI art prompt from a topic or replied image caption', usage: 'imagetoprompt <topic>', handler: async (ctx) => { const t = (ctx.text || ctx.m.quoted?.caption || 'cyberpunk street').trim(); const res = await fetchJson(`https://text.pollinations.ai/${encodeURIComponent(`Write a detailed Stable Diffusion / Midjourney image prompt for: ${t}`)}`).catch(() => t); await ctx.reply(`🎨 *AI Image Prompt:*\n\n${res}`) } })
registerCommand({ name: 'soundsticker', category: 'tools', description: 'Convert replied audio into a playable sticker-style voice note', usage: 'soundsticker (reply to audio)', handler: async (ctx) => { try { const dl = await downloadMediaFromMessage(ctx.m.quoted || ctx.m, 'audio'); await ctx.send({ audio: dl.buffer, mimetype: 'audio/ogg; codecs=opus', ptt: true }) } catch (e) { await ctx.reply(`❌ Reply to audio: ${e.message}`) } } })