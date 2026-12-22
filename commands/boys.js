'use strict'

const { pick, fetchBuffer } = require('../lib/core')
const { registerCommand } = require('../lib/registry')

const BOY_ATTITUDE = [
  '😎 My attitude depends on how you treat me.',
  '⚡ Silence is the strongest reply to fools.',
  '🦁 Built different — I don’t compete, I dominate my own lane.',
  '🔥 Respect is earned, honesty is appreciated, loyalty is returned.'
]
const BOY_BIOS = [
  '⚡ Hustle in silence, let success make the noise.',
  '🎯 Focused on goals | Loyalty over everything 👑',
  '🖤 Simple guy with big dreams & zero excuses.',
  '🚀 Building my own empire brick by brick.'
]
const BOY_CAPTIONS = [
  'Stay real, stay humble, stay hungry. ⚡',
  'Less talk, more action. 🎯',
  'Keep your circle small and your vision big. 🔥',
  'Not lucky, just consistent. 💪'
]
const BOY_DARES = [
  'Send a voice note doing your best movie villain laugh!',
  'Change your status to "I talk to my plants 🌱" for 2 hours.',
  'Drop your screen time screenshot or tell us your hours!',
  'Say "Bhai tu mera hero hai" to the last person who texted in this group.'
]
const BOY_TRUTHS = [
  'What is the funniest excuse you ever gave to skip class or work?',
  'Who in this group would survive a zombie apocalypse longest?',
  'What is one thing you are surprisingly good at?',
  'Have you ever cried watching a movie? Which one?'
]
const BOY_MOTIVATION = [
  'Discipline beats motivation every single day. Show up! 💪',
  'Hard times create strong men — keep pushing forward. 🔥',
  'Don’t stop when you’re tired; stop when you’re done. ⚡'
]
const BOY_QUOTES = [
  'A man’s character is tested when nobody is watching.',
  'Dream big, work hard, stay focused, and surround yourself with good people.',
  'Confidence is quiet; insecurities are loud.'
]
const BOY_HOROSCOPES = [
  '♈ Aries: Strong leadership vibes today — take charge!',
  '♉ Taurus: Financial focus brings smart gains today.',
  '♊ Gemini: Quick wit opens a new opportunity.',
  '♋ Cancer: Family or close friends bring good energy.',
  '♌ Leo: Stand tall — your hard work gets noticed.',
  '♍ Virgo: Precision and planning pay off today.',
  '♎ Libra: Stay balanced and avoid unnecessary drama.',
  '♏ Scorpio: Intense focus helps you crack a tough problem.',
  '♐ Sagittarius: Time for an adventure or bold plan.',
  '♑ Capricorn: Patience + grind = guaranteed progress.',
  '♒ Aquarius: Think outside the box on a tech or work idea.',
  '♓ Pisces: Trust your gut and stay creative.'
]

function regBoyText(name, title, list) {
  registerCommand({
    name,
    category: 'boys',
    description: `${title} generator`,
    usage: name,
    handler: async (ctx) => ctx.reply(`⚡ *${title}*\n\n${pick(list)}`)
  })
}

regBoyText('boyattitude', 'Boy Attitude', BOY_ATTITUDE)
regBoyText('boybio', 'Boy Bio Idea', BOY_BIOS)
regBoyText('boycaption', 'Boy Caption', BOY_CAPTIONS)
regBoyText('boydare', 'Boy Dare', BOY_DARES)
regBoyText('boytruth', 'Boy Truth', BOY_TRUTHS)
regBoyText('boymotivation', 'Boy Motivation', BOY_MOTIVATION)
regBoyText('boyquotes', 'Boy Quote', BOY_QUOTES)
regBoyText('boyhoroscope', 'Daily Horoscope', BOY_HOROSCOPES)

registerCommand({
  name: 'boycompat',
  category: 'boys',
  description: 'Check fun compatibility score',
  usage: 'boycompat <name1> & <name2>',
  handler: async (ctx) => {
    const t = (ctx.text || '').trim()
    if (!t) return ctx.reply(`Usage: ${ctx.prefix}boycompat Ali & Hamza`)
    const pct = (Array.from(t).reduce((a, c) => a + c.charCodeAt(0), 0) % 51) + 50
    await ctx.reply(`⚡ *Boy Compatibility*\n\n• *Pair:* ${t}\n• *Match:* *${pct}%* 🔥`)
  }
})

registerCommand({
  name: 'boydp',
  category: 'boys',
  description: 'Generate stylish boy DP',
  usage: 'boydp [theme]',
  handler: async (ctx) => {
    try {
      const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(`stylish cool young man portrait avatar ${ctx.text || 'hoodie neon dark aesthetic'}`)}?width=512&height=512&nologo=true`
      const buf = await fetchBuffer(url, { timeout: 15000 })
      await ctx.send({ image: buf, caption: '⚡ *Boy DP*' })
    } catch (e) {
      await ctx.reply(`❌ Boy DP failed: ${e.message}`)
    }
  }
})

registerCommand({
  name: 'boywallpaper',
  category: 'boys',
  description: 'Generate cool boy phone wallpaper',
  usage: 'boywallpaper [theme]',
  handler: async (ctx) => {
    try {
      const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(`cool dark aesthetic phone wallpaper ${ctx.text || 'sports car cyberpunk night'}`)}?width=720&height=1280&nologo=true`
      const buf = await fetchBuffer(url, { timeout: 15000 })
      await ctx.send({ image: buf, caption: '⚡ *Boy Wallpaper*' })
    } catch (e) {
      await ctx.reply(`❌ Boy Wallpaper failed: ${e.message}`)
    }
  }
})
