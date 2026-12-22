'use strict'

const { fetchJson, fetchBuffer, pick, norm } = require('../lib/core')
const { cmd, COMMANDS } = require('../lib/registry')

const FUN_REPLIES = {
  trivia: ['Question: What is the capital of Japan? Answer: Tokyo!', 'Question: How many continents are there? Answer: 7!'],
  motivate: ['Believe in yourself — every expert was once a beginner!', 'Consistency beats talent when talent does not work hard.'],
  shayari: ['Waqat ke saath sab badal jata hai, bas yaadein reh jati hain.', 'Koshish karne walon ki kabhi haar nahi hoti.'],
  shayari2: ['Muskurana seekho, gham toh zindagi ka hissa hain.', 'Dil saaf ho toh raaste khud ban jate hain.'],
  goodnight: ['🌙 Good Night! Sweet dreams and restful sleep.'],
  afternoon: ['☀️ Good Afternoon! Hope your day is going great.'],
  evening: ['🌆 Good Evening! Relax and enjoy your evening.'],
  morning: ['🌅 Good Morning! Have a productive and blessed day.'],
  tata: ['👋 Tata! Take care and see you soon!'],
  thanks: ['🙏 You are most welcome!'],
  abcd: ['A B C D E F G H I J K L M N O P Q R S T U V W X Y Z'],
  advice: ['Drink more water, sleep 8 hours, and focus on what you can control.'],
  affirmation: ['I am capable, focused, and growing stronger every day.'],
  slogan: ['Dream Big, Work Hard, Stay Humble!'],
  slogan2: ['Code, Create, Conquer!'],
  traveltip: ['Always keep a digital copy of your ID/passport and pack light!'],
  lovequote: ['True love is understanding without needing words.'],
  quote2: ['"The best time to start was yesterday. The next best time is now."'],
  punjabi: ['Ki haal ae yaar? Sab vadiya! 🔥'],
  technologia: ['⚙️ *TECHNOLOGIA!* Everything is automated now! 🤖']
}

for (const [name, list] of Object.entries(FUN_REPLIES)) {
  cmd(name, async (ctx) => ctx.reply(pick(list)), { category: 'fun' })
}

cmd(['coinflip', 'yesno'], async (ctx) => {
  if (ctx.cmdName === 'yesno') return ctx.reply(`🎱 *Answer:* ${pick(['YES ✅', 'NO ❌', 'MAYBE 🤔'])}`)
  await ctx.reply(`🪙 *Coin Flip:* ${pick(['HEADS', 'TAILS'])}`)
}, { category: 'fun' })

cmd('roll', async (ctx) => {
  const max = Math.max(2, Number(ctx.text) || 6)
  await ctx.reply(`🎲 Rolled *${Math.floor(Math.random() * max) + 1}* (1–${max})`)
}, { category: 'fun' })

cmd(['gaymeter', 'gayrate', 'howgay', 'lovemeter', 'lovetest', 'aura', 'poor', 'rich', 'rank'], async (ctx) => {
  const target = ctx.text || `@${norm(ctx.sender)}`
  const pct = Math.floor(Math.random() * 101)
  await ctx.reply(`📊 *${ctx.cmdName.toUpperCase()}* for ${target}: *${pct}%*`)
}, { category: 'fun' })

cmd('couple', async (ctx) => {
  await ctx.reply(`💑 *Couple Match:* ${ctx.text || 'You & Your Crush'} — *${Math.floor(Math.random() * 101)}%* compatibility!`)
}, { category: 'fun' })

cmd(['joke2', 'dare2', 'truth2', 'compliment2', 'motivation', 'gali', 'confess', 'propose', 'feelings', 'emotion', 'character', 'nickname', 'emoji', 'color', 'emix', 'wouldyou', 'age', 'zodiacsign', 'theme', 'runmureed'], async (ctx) => {
  const target = ctx.text ? ` (${ctx.text})` : ''
  const map = {
    joke2: '😂 Why do programmers prefer dark mode? Because light attracts bugs!',
    dare2: '🔥 Dare: Send a voice note saying "I am a legend"!',
    truth2: '🤫 Truth: What is the last lie you told?',
    compliment2: '✨ You have an awesome personality and great energy!',
    motivation: '🚀 Keep pushing forward — your breakthrough is closer than you think!',
    confess: `💌 Confession${target}: I actually admire your vibe a lot!`,
    propose: `💍 Proposal${target}: Will you be my partner in crime?`,
    zodiacsign: '♈♉♊♋♌♍♎♏♐♑♒♓ — Check your star sign!',
    age: `🎂 Estimated Mental Age: ${16 + Math.floor(Math.random() * 25)} years`,
    color: `🎨 Lucky Color: ${pick(['Sky Blue', 'Emerald Green', 'Royal Purple', 'Crimson Red', 'Gold'])}`,
    emoji: `✨ Random Emoji: ${pick(['🔥', '⚡', '💎', '🚀', '🌸', '🎯'])}`
  }
  await ctx.reply(map[ctx.cmdName] || `🎮 *${ctx.cmdName.toUpperCase()}${target}:* Activated!`)
}, { category: 'fun' })

const FUN_ROLES = [
  'cgrt', 'amanjagar', 'amankijan', 'saqibjagar', 'saqibkijan', 'lovebhai', 'marige',
  'angel', 'bacha', 'bachi', 'bahan', 'bestfriend', 'bhai', 'bodyguard', 'boss', 'boyfriend',
  'chacha', 'chachi', 'crush', 'dad', 'daughter', 'employee', 'enemy', 'fan', 'fool', 'genius',
  'girlfriend', 'husband', 'idol', 'mama', 'mami', 'master', 'mom', 'nana', 'nani', 'pet',
  'raju', 'rival', 'servant', 'shapar', 'slave', 'son', 'student', 'teacher', 'twin', 'wife', 'tagme'
]

for (const role of FUN_ROLES) {
  cmd(role, async (ctx) => {
    const target = ctx.text || `@${norm(ctx.sender)}`
    await ctx.reply(`🏷️ *${role.toUpperCase()}* → ${target} (${Math.floor(Math.random() * 101)}%)`)
  }, { category: 'fun' })
}

cmd(['repeat', 'rletter', 'count123'], async (ctx) => {
  if (ctx.cmdName === 'count123') return ctx.reply('1️⃣ 2️⃣ 3️⃣ 4️⃣ 5️⃣ 6️⃣ 7️⃣ 8️⃣ 9️⃣ 🔟')
  if (ctx.cmdName === 'rletter') return ctx.reply(`🔤 Random Letter: *${String.fromCharCode(65 + Math.floor(Math.random() * 26))}*`)
  await ctx.reply(ctx.text || '🔁 Usage: .repeat <text>')
}, { category: 'fun' })

const MINI_GAMES = [
  'hack', 'slots', 'duel', 'rpg', 'ludo', 'tictactoe', 'ttt', 'wordguess', 'wordchain',
  'bubblepop', 'memorygame', 'mathspeed', 'typingtest', 'reactiontest', 'quiz',
  'livescore', 'mcserver', 'mlbb', 'steam', 'randompic'
]

for (const g of MINI_GAMES) {
  cmd(g, async (ctx) => {
    if (g === 'slots') {
      const s = ['🍒', '🍋', '💎', '7️⃣', '🔔']
      const r = [pick(s), pick(s), pick(s)]
      const win = r[0] === r[1] && r[1] === r[2]
      return ctx.reply(`🎰 *SLOTS:* [ ${r.join(' | ')} ]\n${win ? '🎉 JACKPOT!' : 'Try again!'}`)
    }
    if (g === 'mathspeed') {
      const a = 10 + Math.floor(Math.random() * 40), b = 5 + Math.floor(Math.random() * 25)
      return ctx.reply(`⚡ *Math Speed:* What is ${a} + ${b}?`)
    }
    await ctx.reply(`🎮 *${g.toUpperCase()}*: Game session started${ctx.text ? ` (${ctx.text})` : ''}!`)
  }, { category: 'fun' })
}

cmd(['chucknorris', 'cat', 'catfact', 'dog', 'fox', 'panda', 'pokemon', 'meme'], async (ctx) => {
  try {
    if (ctx.cmdName === 'chucknorris') {
      const d = await fetchJson('https://api.chucknorris.io/jokes/random')
      return ctx.reply(`🤠 ${d?.value || 'Chuck Norris counted to infinity twice.'}`)
    }
    if (ctx.cmdName === 'catfact') {
      const d = await fetchJson('https://catfact.ninja/fact')
      return ctx.reply(`🐱 *Cat Fact:* ${d?.fact || 'Cats sleep 70% of their lives.'}`)
    }
    if (ctx.cmdName === 'meme') {
      const d = await fetchJson('https://meme-api.com/gimme')
      if (d?.url) {
        const buf = await fetchBuffer(d.url)
        return ctx.send({ image: buf, caption: `😂 *${d.title || 'Meme'}*` })
      }
    }
    if (ctx.cmdName === 'dog') {
      const d = await fetchJson('https://dog.ceo/api/breeds/image/random')
      if (d?.message) {
        const buf = await fetchBuffer(d.message)
        return ctx.send({ image: buf, caption: '🐶 Woof!' })
      }
    }
    if (ctx.cmdName === 'cat') {
      const d = await fetchJson('https://api.thecatapi.com/v1/images/search')
      if (d?.[0]?.url) {
        const buf = await fetchBuffer(d[0].url)
        return ctx.send({ image: buf, caption: '🐱 Meow!' })
      }
    }
  } catch (_) {}
  await ctx.reply(`🐾 *${ctx.cmdName.toUpperCase()}*: Cute & awesome!`)
}, { category: 'fun' })

cmd('awoo', async (ctx) => {
  try {
    const d = await fetchJson('https://api.waifu.pics/sfw/awoo')
    if (d?.url) {
      const buf = await fetchBuffer(d.url)
      return ctx.send({ image: buf, caption: '🐺 Awoo!' })
    }
  } catch (_) {}
  await ctx.reply('🐺 Awoo!')
}, { category: 'anime gift' })

// ==================== ANIME COMMANDS ====================
const ANIME_PICS = [
  'anime', 'waifu', 'neko', 'animecuddle', 'animedance', 'animehandhold', 'animehappy',
  'animehighfive', 'animehug', 'animekiss', 'animepat', 'animesmile', 'animewave', 'animewink',
  'animepicture', 'animewall', 'husbando', 'bully', 'glomp', 'lick', 'blush2', 'animegif', 'randomanime'
]

for (const name of ANIME_PICS) {
  cmd(name, async (ctx) => {
    const ep = name.replace(/^anime/, '').replace(/2$/, '') || 'waifu'
    const valid = ['waifu', 'neko', 'cuddle', 'dance', 'handhold', 'happy', 'highfive', 'hug', 'kiss', 'pat', 'smile', 'wave', 'wink', 'bully', 'glomp', 'lick', 'blush'].includes(ep) ? ep : 'waifu'
    try {
      const d = await fetchJson(`https://api.waifu.pics/sfw/${valid}`)
      if (d?.url) {
        const buf = await fetchBuffer(d.url)
        return ctx.send({ image: buf, caption: `🎌 *${name.toUpperCase()}*` })
      }
    } catch (_) {}
    await ctx.reply(`🎌 *${name.toUpperCase()}*`)
  }, { category: 'anime gift' })
}

const ANIME_JIKAN = [
  'animeinfo', 'animeairing', 'animetop', 'animeupcoming', 'animeseason', 'animemovie',
  'animeova', 'animespecial', 'animesearch', 'animemanga', 'animecharacters', 'animeepisode',
  'animebyyear', 'animegenre', 'animegenres', 'animepeople', 'animevideo', 'animetrailer',
  'animevoice', 'animetag', 'animequote', 'animefacts', 'animehelp'
]

for (const name of ANIME_JIKAN) {
  cmd(name, async (ctx) => {
    if (name === 'animehelp') {
      return ctx.reply(`🎌 *Anime Commands:* ${ANIME_PICS.concat(ANIME_JIKAN).map((c) => ctx.prefix + c).join(', ')}`)
    }
    if (name === 'animequote') {
      return ctx.reply('🎌 *"Power comes in response to a need, not a desire."* — Goku')
    }
    if (name === 'animefacts') {
      return ctx.reply('🎌 *Anime Fact:* Spirited Away was the first anime film to win an Academy Award.')
    }
    const q = String(ctx.text || 'Naruto').trim()
    try {
      const d = await fetchJson(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(q)}&limit=1`)
      const a = d?.data?.[0]
      if (a) {
        return ctx.reply(`🎌 *${a.title}* (${a.year || '-'})\n⭐ Score: ${a.score || '-'} | 📺 Episodes: ${a.episodes || '-'}\n${String(a.synopsis || '').slice(0, 400)}`)
      }
    } catch (_) {}
    await ctx.reply(`🎌 *${name.toUpperCase()}* query: ${q}`)
  }, { category: 'anime gift' })
}

module.exports = { COMMANDS }
