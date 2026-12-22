'use strict'

const { fetchJson, fetchBuffer, norm } = require('../lib/core')
const { registerCommand } = require('../lib/registry')

const ANIME_COMMANDS = [
  { name: 'angry', otaku: 'angry', waifu: null, verb: 'is angry at' },
  { name: 'animegift', otaku: 'gift', waifu: 'happy', verb: 'sent an anime gift to' },
  { name: 'animekick', otaku: 'kick', waifu: 'kick', verb: 'kicked' },
  { name: 'baka', otaku: 'baka', waifu: null, verb: 'called baka on' },
  { name: 'bite', otaku: 'bite', waifu: 'bite', verb: 'bit' },
  { name: 'bleh', otaku: 'bleh', waifu: null, verb: 'stuck out their tongue at' },
  { name: 'blowkiss', otaku: 'airkiss', waifu: 'kiss', verb: 'blew a kiss to' },
  { name: 'blush', otaku: 'blush', waifu: 'blush', verb: 'blushed at' },
  { name: 'bonk', otaku: 'bonk', waifu: 'bonk', verb: 'bonked' },
  { name: 'bored', otaku: 'bored', waifu: null, verb: 'is bored with' },
  { name: 'carry', otaku: 'carry', waifu: null, verb: 'carried' },
  { name: 'clap', otaku: 'clap', waifu: null, verb: 'clapped for' },
  { name: 'confused', otaku: 'confused', waifu: null, verb: 'is confused by' },
  { name: 'cry', otaku: 'cry', waifu: 'cry', verb: 'cried because of' },
  { name: 'cuddle', otaku: 'cuddle', waifu: 'cuddle', verb: 'cuddled' },
  { name: 'dance', otaku: 'dance', waifu: 'dance', verb: 'danced with' },
  { name: 'facepalm', otaku: 'facepalm', waifu: null, verb: 'facepalmed at' },
  { name: 'feed', otaku: 'feed', waifu: 'feed', verb: 'fed' },
  { name: 'handhold', otaku: 'handhold', waifu: 'handhold', verb: 'held hands with' },
  { name: 'handshake', otaku: 'handshake', waifu: null, verb: 'shook hands with' },
  { name: 'happy', otaku: 'happy', waifu: 'happy', verb: 'is happy with' },
  { name: 'highfive', otaku: 'highfive', waifu: 'highfive', verb: 'high-fived' },
  { name: 'hug', otaku: 'hug', waifu: 'hug', verb: 'hugged' },
  { name: 'kabedon', otaku: 'kabedon', waifu: null, verb: 'did a kabedon on' },
  { name: 'kiss', otaku: 'kiss', waifu: 'kiss', verb: 'kissed' },
  { name: 'lappillow', otaku: 'lappillow', waifu: null, verb: 'gave a lap pillow to' },
  { name: 'laugh', otaku: 'laugh', waifu: null, verb: 'laughed at' },
  { name: 'lurk', otaku: 'lurk', waifu: null, verb: 'is lurking on' },
  { name: 'nod', otaku: 'nod', waifu: null, verb: 'nodded at' },
  { name: 'nom', otaku: 'nom', waifu: 'nom', verb: 'nommed' },
  { name: 'nope', otaku: 'nope', waifu: null, verb: 'said nope to' },
  { name: 'nya', otaku: 'nya', waifu: 'neko', verb: 'nyaa-ed at' },
  { name: 'pat', otaku: 'pat', waifu: 'pat', verb: 'patted' },
  { name: 'peck', otaku: 'peck', waifu: null, verb: 'pecked' },
  { name: 'poke', otaku: 'poke', waifu: 'poke', verb: 'poked' },
  { name: 'pout', otaku: 'pout', waifu: null, verb: 'pouted at' },
  { name: 'punch', otaku: 'punch', waifu: null, verb: 'punched' },
  { name: 'run', otaku: 'run', waifu: null, verb: 'ran away from' },
  { name: 'salute', otaku: 'salute', waifu: null, verb: 'saluted' },
  { name: 'shake', otaku: 'shake', waifu: null, verb: 'shook' },
  { name: 'shocked', otaku: 'shocked', waifu: null, verb: 'is shocked by' },
  { name: 'shoot', otaku: 'shoot', waifu: null, verb: 'shot' },
  { name: 'shrug', otaku: 'shrug', waifu: null, verb: 'shrugged at' },
  { name: 'sip', otaku: 'sip', waifu: null, verb: 'sipped tea watching' },
  { name: 'slap', otaku: 'slap', waifu: 'slap', verb: 'slapped' },
  { name: 'sleep', otaku: 'sleep', waifu: null, verb: 'fell asleep on' },
  { name: 'smile', otaku: 'smile', waifu: 'smile', verb: 'smiled at' },
  { name: 'smug', otaku: 'smug', waifu: 'smug', verb: 'looked smug at' },
  { name: 'spin', otaku: 'spin', waifu: null, verb: 'spun around with' },
  { name: 'stare', otaku: 'stare', waifu: null, verb: 'stared at' },
  { name: 'tableflip', otaku: 'tableflip', waifu: null, verb: 'flipped a table at' },
  { name: 'teehee', otaku: 'teehee', waifu: null, verb: 'went teehee at' },
  { name: 'think', otaku: 'think', waifu: null, verb: 'is thinking about' },
  { name: 'thumbsup', otaku: 'thumbsup', waifu: null, verb: 'gave a thumbs up to' },
  { name: 'tickle', otaku: 'tickle', waifu: null, verb: 'tickled' },
  { name: 'wag', otaku: 'wag', waifu: null, verb: 'wagged their tail at' },
  { name: 'wave', otaku: 'wave', waifu: 'wave', verb: 'waved at' },
  { name: 'wink', otaku: 'wink', waifu: 'wink', verb: 'winked at' },
  { name: 'yawn', otaku: 'yawn', waifu: null, verb: 'yawned at' },
  { name: 'yeet', otaku: 'yeet', waifu: 'yeet', verb: 'yeeted' }
]

async function fetchAnimeGifUrl(spec) {
  // 1) Try OtakuGIFs
  try {
    const d = await fetchJson(`https://api.otakugifs.xyz/gif?reaction=${encodeURIComponent(spec.otaku)}`, { timeout: 10000 })
    if (d?.url) return d.url
  } catch (_) {}
  // 2) Try nekos.best
  try {
    const d = await fetchJson(`https://nekos.best/api/v2/${encodeURIComponent(spec.otaku)}`, { timeout: 10000 })
    if (d?.results?.[0]?.url) return d.results[0].url
  } catch (_) {}
  // 3) Try waifu.pics
  if (spec.waifu) {
    try {
      const d = await fetchJson(`https://api.waifu.pics/sfw/${encodeURIComponent(spec.waifu)}`, { timeout: 10000 })
      if (d?.url) return d.url
    } catch (_) {}
  }
  return null
}

for (const spec of ANIME_COMMANDS) {
  registerCommand({
    name: spec.name,
    category: 'anime gift',
    description: `Send an anime ${spec.name} reaction GIF`,
    usage: `${spec.name} [@user]`,
    handler: async (ctx) => {
      const target = ctx.m.mentionedJid?.[0] || ctx.m.quoted?.sender || null
      const senderTag = `@${norm(ctx.sender)}`
      const targetTag = target ? `@${norm(target)}` : 'everyone'
      const caption = `🎌 ${senderTag} ${spec.verb} ${targetTag}!`
      const mentions = target ? [ctx.sender, target] : [ctx.sender]

      const url = await fetchAnimeGifUrl(spec)
      if (!url) {
        return ctx.send({ text: `${caption}\n_(GIF API temporarily unavailable)_`, mentions })
      }
      try {
        const buf = await fetchBuffer(url, { timeout: 15000 })
        if (url.endsWith('.mp4')) {
          await ctx.send({ video: buf, gifPlayback: true, caption, mentions })
        } else {
          await ctx.send({ image: buf, caption, mentions })
        }
      } catch (_) {
        await ctx.send({ text: `${caption}\n🔗 ${url}`, mentions })
      }
    }
  })
}
