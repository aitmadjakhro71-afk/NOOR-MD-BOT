'use strict'

const { pick, fetchJson, norm, funQuizState } = require('../lib/core')
const { registerCommand } = require('../lib/registry')

const EIGHT_BALL = [
  '🎱 Yes, definitely!', '🎱 It is certain.', '🎱 Without a doubt.', '🎱 Most likely.',
  '🎱 Ask again later.', '🎱 Better not tell you now.', '🎱 Don’t count on it.', '🎱 Very doubtful.'
]
const TRUTHS = [
  'What is your biggest secret fear?',
  'Who was the last person you stalked on social media?',
  'What is the weirdest dream you have ever had?',
  'Have you ever blamed someone else for something you did?'
]
const DARES = [
  'Send a voice note saying "I am the coolest person in this group!"',
  'Use only emojis for your next 3 messages.',
  'Tag the person you trust most in this chat and say thank you.',
  'Tell an embarrassing story in 2 sentences!'
]
const CHALLENGES = [
  'Type the alphabet backwards in 15 seconds!',
  'Send a selfie of your current workspace or desk.',
  'Write a 2-line poem using the word "biryani".',
  'Go 10 minutes without checking your phone after this!'
]
const COMPLIMENTS = [
  'Your energy makes every conversation better! ✨',
  'You have a great sense of humor and a kind heart. 💛',
  'Honestly, you’re smarter and stronger than you give yourself credit for! 🌟',
  'People feel comfortable around you — that’s a rare superpower.'
]
const FLIRTS = [
  'Are you Wi-Fi? Because I’m feeling a super strong connection. 😉',
  'Do you have a map? I just got lost in your eyes. ✨',
  'If beauty were time, you’d be an eternity. 💖'
]
const PICKUPS = [
  'Excuse me, is your name Google? Because you have everything I’ve been searching for.',
  'Are you a magician? Whenever I look at your messages, everyone else disappears.',
  'Do you believe in love at first text, or should I message you again?'
]
const FORTUNES = [
  '🔮 Good news is arriving within the next 48 hours.',
  '🔮 A small risk you take this week will pay off big.',
  '🔮 Someone you haven’t spoken to in a while is thinking of you.',
  '🔮 Focus on one main goal today — clarity is on your side.'
]
const PUNS = [
  'I used to play piano by ear, now I use my hands.',
  'Time flies like an arrow. Fruit flies like a banana.',
  'I’m reading a book on anti-gravity — it’s impossible to put down!',
  'Parallel lines have so much in common. It’s a shame they’ll never meet.'
]
const ROASTS = [
  'You bring everyone so much joy… when you leave the chat. 😂',
  'I’d agree with you, but then we’d both be wrong.',
  'You’re like a cloud — when you disappear, it’s a beautiful day!',
  'Your secrets are safe with me. I wasn’t even listening.'
]
const NEVER_HAVE_I = [
  'Never have I ever texted the wrong person a screenshot about them.',
  'Never have I ever pretended to be busy just to stay home.',
  'Never have I ever dropped my phone on my face while lying in bed.',
  'Never have I ever laughed at a serious moment.'
]
const WOULD_YOU_RATHER = [
  'Would you rather have free Wi-Fi everywhere for life OR free food everywhere for life?',
  'Would you rather be able to speak every language fluently OR talk to animals?',
  'Would you rather travel 100 years into the past OR 100 years into the future?',
  'Would you rather never use social media again OR never watch movies/TV again?'
]
const EMOJI_QUIZZES = [
  { q: '🦁👑', a: 'the lion king' },
  { q: '🕷️🧑', a: 'spiderman' },
  { q: '❄️👸', a: 'frozen' },
  { q: '⚡👓🪄', a: 'harry potter' },
  { q: '🦇👨🌃', a: 'batman' },
  { q: '🚢❄️💔', a: 'titanic' }
]
const QUIZ_FUN = [
  { q: 'Which planet is known as the Red Planet?', a: 'mars' },
  { q: 'What is the capital of Pakistan?', a: 'islamabad' },
  { q: 'How many continents are there on Earth?', a: '7' },
  { q: 'What gas do plants absorb from the atmosphere?', a: 'carbon dioxide' },
  { q: 'Who painted the Mona Lisa?', a: 'leonardo da vinci' }
]
const RIDDLES = [
  { q: 'What has keys but can’t open locks?', a: 'piano' },
  { q: 'The more you take, the more you leave behind. What am I?', a: 'footsteps' },
  { q: 'What gets wetter the more it dries?', a: 'towel' },
  { q: 'I speak without a mouth and hear without ears. What am I?', a: 'echo' }
]

const EMOJI_LETTER_MAP = {
  a: '🅰️', b: '🅱️', c: '©️', d: '🇩', e: '📧', f: '🎏', g: '🇬', h: '♓', i: 'ℹ️',
  j: '🇯', k: '🇰', l: '🇱', m: 'Ⓜ️', n: '🇳', o: '🅾️', p: '🅿️', q: '🇶', r: '®️',
  s: '💲', t: '✝️', u: '🇺', v: '✌️', w: '🇼', x: '❌', y: '🇾', z: '💤'
}

registerCommand({
  name: '8ball',
  category: 'fun',
  description: 'Ask the magic 8-ball a yes/no question',
  usage: '8ball <question>',
  handler: async (ctx) => {
    if (!ctx.text) return ctx.reply(`Usage: ${ctx.prefix}8ball Will I be rich?`)
    await ctx.reply(`*Question:* ${ctx.text}\n${pick(EIGHT_BALL)}`)
  }
})

registerCommand({ name: 'coin', category: 'fun', description: 'Flip a coin', usage: 'coin', handler: (ctx) => ctx.reply(`🪙 Coin Flip: *${Math.random() < 0.5 ? 'HEADS' : 'TAILS'}*!`) })
registerCommand({ name: 'dice', category: 'fun', description: 'Roll a 6-sided dice', usage: 'dice', handler: (ctx) => ctx.reply(`🎲 You rolled a *${Math.floor(Math.random() * 6) + 1}*!`) })
registerCommand({ name: 'truth', category: 'fun', description: 'Random truth question', usage: 'truth', handler: (ctx) => ctx.reply(`🤔 *TRUTH:*\n${pick(TRUTHS)}`) })
registerCommand({ name: 'dare', category: 'fun', description: 'Random dare challenge', usage: 'dare', handler: (ctx) => ctx.reply(`🔥 *DARE:*\n${pick(DARES)}`) })
registerCommand({ name: 'truthdare', category: 'fun', description: 'Random Truth or Dare', usage: 'truthdare', handler: (ctx) => ctx.reply(Math.random() < 0.5 ? `🤔 *TRUTH:*\n${pick(TRUTHS)}` : `🔥 *DARE:*\n${pick(DARES)}`) })
registerCommand({ name: 'challenge', category: 'fun', description: 'Get a fun challenge', usage: 'challenge', handler: (ctx) => ctx.reply(`⚡ *CHALLENGE:*\n${pick(CHALLENGES)}`) })
registerCommand({ name: 'flirt', category: 'fun', description: 'Send a smooth flirt line', usage: 'flirt', handler: (ctx) => ctx.reply(`😉 ${pick(FLIRTS)}`) })
registerCommand({ name: 'pickup', category: 'fun', description: 'Get a pickup line', usage: 'pickup', handler: (ctx) => ctx.reply(`💘 ${pick(PICKUPS)}`) })
registerCommand({ name: 'fortune', category: 'fun', description: 'Read your fortune', usage: 'fortune', handler: (ctx) => ctx.reply(pick(FORTUNES)) })
registerCommand({ name: 'pun', category: 'fun', description: 'Get a witty pun', usage: 'pun', handler: (ctx) => ctx.reply(`😜 *Pun:* ${pick(PUNS)}`) })
registerCommand({ name: 'neverhavei', category: 'fun', description: 'Never Have I Ever prompt', usage: 'neverhavei', handler: (ctx) => ctx.reply(`🙈 ${pick(NEVER_HAVE_I)}`) })
registerCommand({ name: 'wouldyourather', category: 'fun', description: 'Would You Rather question', usage: 'wouldyourather', handler: (ctx) => ctx.reply(`⚖️ ${pick(WOULD_YOU_RATHER)}`) })

registerCommand({
  name: 'choose',
  category: 'fun',
  description: 'Randomly choose between options separated by | or ,',
  usage: 'choose Pizza | Burger | Biryani',
  handler: async (ctx) => {
    const raw = (ctx.text || '').trim()
    const opts = raw.split(/[|,]/).map((s) => s.trim()).filter(Boolean)
    if (opts.length < 2) return ctx.reply(`Usage: ${ctx.prefix}choose Option 1 | Option 2`)
    await ctx.reply(`🎯 I choose: *${pick(opts)}*`)
  }
})

registerCommand({
  name: 'decision',
  category: 'fun',
  description: 'Get a quick Yes/No/Maybe decision',
  usage: 'decision [question]',
  handler: (ctx) => ctx.reply(`⚖️ *Decision:* ${pick(['✅ Go for it!', '❌ Skip it!', '🤔 Wait a bit and decide.', '🔥 Do it right now!'])}`)
})

registerCommand({
  name: 'compliment',
  category: 'fun',
  description: 'Compliment a mentioned/replied user',
  usage: 'compliment [@user]',
  handler: async (ctx) => {
    const who = ctx.m.mentionedJid?.[0] || ctx.m.quoted?.sender || null
    const tag = who ? `@${norm(who)}` : 'You'
    await ctx.send({ text: `💛 ${tag} — ${pick(COMPLIMENTS)}`, mentions: who ? [who] : [] })
  }
})

registerCommand({
  name: 'complimentme',
  category: 'fun',
  description: 'Get a personal compliment',
  usage: 'complimentme',
  handler: (ctx) => ctx.send({ text: `💛 @${norm(ctx.sender)} — ${pick(COMPLIMENTS)}`, mentions: [ctx.sender] })
})

registerCommand({
  name: 'roast',
  category: 'fun',
  description: 'Playfully roast someone',
  usage: 'roast [@user]',
  handler: async (ctx) => {
    const who = ctx.m.mentionedJid?.[0] || ctx.m.quoted?.sender || ctx.sender
    await ctx.send({ text: `🔥 @${norm(who)}, ${pick(ROASTS)}`, mentions: [who] })
  }
})

registerCommand({
  name: 'insult',
  category: 'fun',
  description: 'Playful comeback/insult line',
  usage: 'insult [@user]',
  handler: async (ctx) => {
    const who = ctx.m.mentionedJid?.[0] || ctx.m.quoted?.sender || ctx.sender
    let line = pick(ROASTS)
    try {
      const d = await fetchJson('https://evilinsult.com/generate_insult.php?lang=en&type=json', { timeout: 6000 })
      if (d?.insult) line = d.insult
    } catch (_) {}
    await ctx.send({ text: `😈 @${norm(who)}: ${line}`, mentions: [who] })
  }
})

registerCommand({
  name: 'dadjoke',
  category: 'fun',
  description: 'Get a random dad joke',
  usage: 'dadjoke',
  handler: async (ctx) => {
    try {
      const d = await fetchJson('https://icanhazdadjoke.com/', { headers: { Accept: 'application/json' }, timeout: 8000 })
      if (d?.joke) return ctx.reply(`👨 *Dad Joke:*\n${d.joke}`)
    } catch (_) {}
    await ctx.reply(`👨 *Dad Joke:*\n${pick(PUNS)}`)
  }
})

registerCommand({
  name: 'joke',
  category: 'fun',
  description: 'Get a random joke',
  usage: 'joke',
  handler: async (ctx) => {
    try {
      const d = await fetchJson('https://official-joke-api.appspot.com/random_joke', { timeout: 8000 })
      if (d?.setup && d?.punchline) return ctx.reply(`😂 *Joke:*\n${d.setup}\n\n*${d.punchline}*`)
    } catch (_) {}
    await ctx.reply(`😂 *Joke:*\n${pick(PUNS)}`)
  }
})

registerCommand({
  name: 'fact',
  category: 'fun',
  description: 'Get an interesting random fact',
  usage: 'fact',
  handler: async (ctx) => {
    try {
      const d = await fetchJson('https://uselessfacts.jsph.pl/api/v2/facts/random?language=en', { timeout: 8000 })
      if (d?.text) return ctx.reply(`🧠 *Fun Fact:*\n${d.text}`)
    } catch (_) {}
    await ctx.reply('🧠 *Fun Fact:* Honey never spoils — archaeologists have found 3,000-year-old edible honey in Egyptian tombs!')
  }
})

registerCommand({
  name: 'quote',
  category: 'fun',
  description: 'Get an inspirational quote',
  usage: 'quote',
  handler: async (ctx) => {
    try {
      const d = await fetchJson('https://zenquotes.io/api/random', { timeout: 8000 })
      if (Array.isArray(d) && d[0]?.q) return ctx.reply(`📜 *"${d[0].q}"*\n— _${d[0].a || 'Unknown'}_`)
    } catch (_) {}
    await ctx.reply('📜 *"The best time to start was yesterday. The next best time is now."*')
  }
})

function calcPairScore(a, b) {
  const s = `${a.toLowerCase()}:${b.toLowerCase()}`
  let hash = 0
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) % 101
  return Math.max(15, hash)
}

for (const [cmdName, title, emoji] of [
  ['compatibility', 'Compatibility Test', '💞'],
  ['friendship', 'Friendship Meter', '🤝'],
  ['love', 'Love Meter', '❤️'],
  ['ship', 'Ship Meter', '💘']
]) {
  registerCommand({
    name: cmdName,
    category: 'fun',
    description: `Fun ${title}`,
    usage: `${cmdName} @user1 @user2`,
    handler: async (ctx) => {
      const m1 = ctx.m.mentionedJid?.[0] || ctx.sender
      const m2 = ctx.m.mentionedJid?.[1] || ctx.m.quoted?.sender
      const args = (ctx.text || '').trim()
      const name1 = m2 ? `@${norm(m1)}` : (args.split(/&|,|\s+/)[0] || `@${norm(ctx.sender)}`)
      const name2 = m2 ? `@${norm(m2)}` : (args.split(/&|,|\s+/)[1] || 'Someone Special')
      const pct = calcPairScore(name1, name2)
      const bar = '█'.repeat(Math.round(pct / 10)) + '░'.repeat(10 - Math.round(pct / 10))
      const mentions = [m1, m2].filter((j) => j && j.includes('@'))
      await ctx.send({
        text: `${emoji} *${title}*\n\n• *Pair:* ${name1} + ${name2}\n• *Score:* *${pct}%* [${bar}]`,
        mentions
      })
    }
  })
}

registerCommand({
  name: 'emojify',
  category: 'fun',
  description: 'Convert text into emoji letters',
  usage: 'emojify <text>',
  handler: async (ctx) => {
    const t = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!t) return ctx.reply(`Usage: ${ctx.prefix}emojify hello`)
    const out = Array.from(t.toLowerCase()).map((c) => EMOJI_LETTER_MAP[c] || c).join(' ')
    await ctx.reply(out)
  }
})

registerCommand({
  name: 'mock',
  category: 'fun',
  description: 'Convert text to mocking SpongeBob case',
  usage: 'mock <text>',
  handler: async (ctx) => {
    const t = (ctx.text || ctx.m.quoted?.text || '').trim()
    if (!t) return ctx.reply(`Usage: ${ctx.prefix}mock hello world`)
    const out = Array.from(t).map((c, i) => (i % 2 ? c.toUpperCase() : c.toLowerCase())).join('')
    await ctx.reply(`🥴 ${out}`)
  }
})

registerCommand({
  name: 'emojiquiz',
  category: 'fun',
  description: 'Start an Emoji Movie Quiz',
  usage: 'emojiquiz',
  handler: async (ctx) => {
    const item = pick(EMOJI_QUIZZES)
    funQuizState.set(`emoji:${ctx.from}`, item.a)
    await ctx.reply(`🎬 *EMOJI QUIZ*\nGuess the movie: ${item.q}\n\nReply with *${ctx.prefix}emojiquizanswer <guess>*`)
  }
})

registerCommand({
  name: 'emojiquizanswer',
  category: 'fun',
  description: 'Answer the active Emoji Quiz',
  usage: 'emojiquizanswer <guess>',
  handler: async (ctx) => {
    const ans = funQuizState.get(`emoji:${ctx.from}`)
    if (!ans) return ctx.reply(`No active emoji quiz! Start one with *${ctx.prefix}emojiquiz*`)
    const guess = (ctx.text || '').trim().toLowerCase()
    if (!guess) return ctx.reply(`Usage: ${ctx.prefix}emojiquizanswer <your guess>`)
    if (guess === ans || ans.includes(guess) && guess.length >= 4) {
      funQuizState.delete(`emoji:${ctx.from}`)
      return ctx.reply(`🎉 Correct! The answer was *${ans.toUpperCase()}*!`)
    }
    await ctx.reply(`❌ Nope! Try again or start a new one with *${ctx.prefix}emojiquiz*.`)
  }
})

registerCommand({
  name: 'quizfun',
  category: 'fun',
  description: 'Start a quick trivia quiz',
  usage: 'quizfun',
  handler: async (ctx) => {
    const item = pick(QUIZ_FUN)
    funQuizState.set(`quiz:${ctx.from}`, item.a)
    await ctx.reply(`❓ *TRIVIA QUIZ*\n${item.q}\n\nAnswer with *${ctx.prefix}quizanswer <answer>*`)
  }
})

registerCommand({
  name: 'quizanswer',
  category: 'fun',
  description: 'Answer the active trivia quiz',
  usage: 'quizanswer <answer>',
  handler: async (ctx) => {
    const ans = funQuizState.get(`quiz:${ctx.from}`)
    if (!ans) return ctx.reply(`No active quiz! Start one with *${ctx.prefix}quizfun*`)
    const guess = (ctx.text || '').trim().toLowerCase()
    if (!guess) return ctx.reply(`Usage: ${ctx.prefix}quizanswer <answer>`)
    if (guess === ans) {
      funQuizState.delete(`quiz:${ctx.from}`)
      return ctx.reply(`🎉 Spot on! *${ans.toUpperCase()}* is right!`)
    }
    await ctx.reply(`❌ Incorrect! Try again.`)
  }
})

registerCommand({
  name: 'riddle',
  category: 'fun',
  description: 'Get a brain-teaser riddle',
  usage: 'riddle',
  handler: async (ctx) => {
    const item = pick(RIDDLES)
    funQuizState.set(`riddle:${ctx.from}`, item.a)
    await ctx.reply(`🧩 *RIDDLE*\n${item.q}\n\nAnswer with *${ctx.prefix}riddleanswer <answer>*`)
  }
})

registerCommand({
  name: 'riddleanswer',
  category: 'fun',
  description: 'Answer the active riddle',
  usage: 'riddleanswer <answer>',
  handler: async (ctx) => {
    const ans = funQuizState.get(`riddle:${ctx.from}`)
    if (!ans) return ctx.reply(`No active riddle! Start one with *${ctx.prefix}riddle*`)
    const guess = (ctx.text || '').trim().toLowerCase()
    if (!guess) return ctx.reply(`Usage: ${ctx.prefix}riddleanswer <answer>`)
    if (guess.includes(ans)) {
      funQuizState.delete(`riddle:${ctx.from}`)
      return ctx.reply(`🎉 You solved it! Answer: *${ans.toUpperCase()}*`)
    }
    await ctx.reply(`❌ Not quite! Think again.`)
  }
})

registerCommand({ name: 'luck', category: 'fun', description: 'Check today’s luck meter', usage: 'luck', handler: (ctx) => ctx.reply(`🍀 Your luck today: *${Math.floor(Math.random() * 101)}%*`) })
registerCommand({ name: 'mood', category: 'fun', description: 'Detect your current mood', usage: 'mood', handler: (ctx) => ctx.reply(`🎭 Detected Mood: *${pick(['😎 Chill', '🔥 Unstoppable', '😴 Sleepy', '✨ Inspired', '😂 Chaotic Good', '☕ Needs Coffee'])}*`) })
registerCommand({ name: 'magic', category: 'fun', description: 'Cast a random fun magic spell', usage: 'magic', handler: (ctx) => ctx.reply(`🪄 *Abracadabra!* ${pick(['Unlimited Wi-Fi speed granted ⚡', 'Zero Monday blues unlocked ✨', 'Extra biryani luck activated 🍛'])}`) })
registerCommand({ name: 'predict', category: 'fun', description: 'Predict your near future', usage: 'predict [topic]', handler: (ctx) => ctx.reply(`🔮 *Prediction:* ${pick(['A pleasant surprise is coming soon!', 'You will laugh hard today.', 'A great opportunity is just around the corner.'])}`) })
registerCommand({
  name: 'random',
  category: 'fun',
  description: 'Generate random number between 1 and max (default 100)',
  usage: 'random [max]',
  handler: (ctx) => {
    const max = Math.max(2, parseInt(ctx.text, 10) || 100)
    ctx.reply(`🎲 Random (1–${max}): *${Math.floor(Math.random() * max) + 1}*`)
  }
})
registerCommand({
  name: 'rate',
  category: 'fun',
  description: 'Rate anything out of 10',
  usage: 'rate <something>',
  handler: (ctx) => {
    const item = ctx.text || 'that'
    const score = (Math.floor(Math.random() * 10) + 1)
    ctx.reply(`⭐ I rate *${item}* a solid *${score}/10*!`)
  }
})
registerCommand({
  name: 'storyfun',
  category: 'fun',
  description: 'Generate a mini fun story',
  usage: 'storyfun [character]',
  handler: (ctx) => {
    const hero = ctx.text || `@${norm(ctx.sender)}`
    ctx.send({
      text: `📖 *Mini Story:* One day, ${hero} accidentally ordered 100 samosas instead of 10—and became the most popular legend in the entire neighborhood! 🥟✨`,
      mentions: ctx.text ? [] : [ctx.sender]
    })
  }
})
