'use strict'

const { pick, fetchBuffer, norm } = require('../lib/core')
const { registerCommand } = require('../lib/registry')

const GIRL_AESTHETICS = [
  '🌸 Soft Pastel Pink • Vanilla Latte • Golden Hour Sunlight • Pearl Clips',
  '🦋 Lavender Haze • Polaroid Memories • Iced Matcha • Silk Ribbons',
  '🌙 Midnight Velvet • Fairy Lights • Rainy Window • Cozy Cardigan',
  '🍓 Strawberry Milkshake • Vintage Denim • Sunflowers • Handwritten Journals'
]
const GIRL_BIOS = [
  '✨ Creating my own sunshine 🌸 | Soft heart, strong mind',
  '🦋 Dreaming in pastel, living in purpose 💫',
  '🌷 Graceful, grateful & growing every day ✨',
  '☕ Coffee in one hand, confidence in the other 💅',
  '🌙 Quietly leveling up | Kindness is my superpower 💖'
]
const GIRL_CAPTIONS = [
  'Confidence is the best outfit — rock it and own it. ✨',
  'Leave a little sparkle wherever you go. 🌸',
  'Good vibes, soft light, and peaceful mind. 🦋',
  'Be your own kind of beautiful. 💖',
  'Smiling through every season. 🌷'
]
const GIRL_DARES = [
  'Send a voice note singing your favorite chorus!',
  'Change your WhatsApp bio to "I love pineapples on pizza 🍍" for 1 hour.',
  'Send the 5th photo in your gallery (or describe it honestly!).',
  'Compliment 3 people in this chat right now.',
  'Type a message with your eyes closed without using backspace!'
]
const GIRL_TRUTHS = [
  'What is the most embarrassing song on your playlist?',
  'Who was your very first celebrity crush?',
  'What is one habit you secretly wish you could break?',
  'Have you ever pretended to be asleep to avoid replying to someone?',
  'What is the nicest compliment you have ever received?'
]
const GIRL_FASHION = [
  '👗 *Chic Casual:* Oversized pastel blazer + white tee + high-waist straight jeans + white sneakers.',
  '✨ *Festive Glam:* Flowy organza kurti + pearl jhumkas + block heels + soft dewy makeup.',
  '🌸 *Cozy Aesthetic:* Ribbed knit cardigan + pleated midi skirt + tote bag + minimalist gold hoops.'
]
const GIRL_HAIRSTYLES = [
  '💇‍♀️ *Messy Claw-Clip Updo:* Twist hair loosely, secure with a matte claw clip, and pull two soft face-framing strands.',
  '🎀 *Half-Up Satin Ribbon:* Curl the ends softly, tie the top half back, and add a silk bow.',
  '🌊 *Heatless Overnight Waves:* Braid damp hair into two loose Dutch braids before sleep and finger-comb in the morning.'
]
const GIRL_MAKEUP = [
  '💄 *5-Min Dewy Look:* Hydrating primer + tinted moisturizer + cream blush on cheeks & nose + clear brow gel + tinted lip balm.',
  '✨ *Soft Winged Glam:* Neutral shimmer lid + thin brown eyeliner wing + mascara + peachy-nude matte lipstick.'
]
const GIRL_OUTFITS = [
  '👚 *Monochrome Cream:* Cream linen shirt + beige wide-leg trousers + tan loafers + gold watch.',
  '🌸 *Floral Brunch:* Sage green floral midi dress + white strappy sandals + mini crossbody bag.'
]
const GIRL_SKINCARE = [
  '🧴 *Morning Routine:* Gentle Cleanser → Vitamin C Serum → Lightweight Moisturizer → SPF 50 Sunscreen.',
  '🌙 *Night Routine:* Micellar Water → Hydrating Cleanser → Niacinamide / Hyaluronic Serum → Barrier Repair Cream.'
]
const GIRL_RECIPES = [
  '🍓 *Iced Strawberry Matcha:* Blend 4 strawberries with 1 tbsp honey at the bottom of a glass, add ice + oat/dairy milk, top with whisked matcha!',
  '🍝 *10-Min Creamy Garlic Pasta:* Boil penne, sauté garlic in butter + olive oil, add cream, parmesan, chili flakes & pasta water. Toss and enjoy!'
]
const GIRL_POETRY = [
  'Phoolon ki tarah muskurana seekho,\nHar gham ko hawaon me udana seekho.',
  'Chand se poochha tha tera pata humne,\nUsne kaha jo roshni baante wahi hai tu.'
]
const GIRL_SHAYARI = [
  'Nazakat bhi hai, shokhi bhi hai adaon me,\nJaise khushboo basi ho subah ki hawaon me. 🌸',
  'Muskurahat teri har dard ki dawa ban jaaye,\nTu jahan jaaye wahan khushiyon ki hawa chal jaaye. ✨'
]
const GIRL_QUOTES = [
  'She remembered who she was, and the game changed. ✨',
  'A strong woman looks a challenge in the eye and gives it a wink. 😉',
  'Elegance is when the inside is as beautiful as the outside. 🌸'
]
const GIRL_SAD = [
  'Kuch baatein dil me hi reh jaati hain, aur muskurahat unka parda ban jaati hai. 🥀',
  'Khamoshi kabhi kabhi sabse zyada shor karti hai. 🌙'
]
const GIRL_LOVE = [
  'Sacha pyaar lafzon ka mohtaj nahi hota, wo har khamoshi me mehsoos hota hai. 💖',
  'Tumhari ek muskurahat mera poora din roshan kar deti hai. 🌸'
]
const GIRL_MOTIVATION = [
  'You are capable of amazing things — keep going, queen! 👑',
  'Small steps every day build the life you dreamed of. ✨'
]
const GIRL_HOROSCOPES = [
  '♈ Aries: Bold energy today — take that creative leap!',
  '♉ Taurus: Comfort & good news are heading your way.',
  '♊ Gemini: A fun conversation will brighten your evening.',
  '♋ Cancer: Trust your intuition; someone appreciates you deeply.',
  '♌ Leo: Your confidence inspires everyone around you today.',
  '♍ Virgo: Organization brings unexpected peace today.',
  '♎ Libra: Balance and harmony surround your relationships.',
  '♏ Scorpio: Deep focus will help you finish a big goal.',
  '♐ Sagittarius: Adventure or new learning sparks joy today.',
  '♑ Capricorn: Steady effort pays off sooner than you think.',
  '♒ Aquarius: Fresh ideas flow effortlessly — write them down!',
  '♓ Pisces: Gentle creativity and kindness bring luck today.'
]
const GIRL_USERNAMES = [
  'velvet.blossom', 'pastel.aurora', 'moonlit.petal', 'honey.serene', 'starry.haze', 'pearl.meadow'
]

function regText(name, title, list) {
  registerCommand({
    name,
    category: 'girls',
    description: `${title} generator`,
    usage: name,
    handler: async (ctx) => ctx.reply(`🌸 *${title}*\n\n${pick(list)}`)
  })
}

regText('girlaesthetic', 'Girl Aesthetic', GIRL_AESTHETICS)
regText('girlbio', 'Girl Bio Idea', GIRL_BIOS)
regText('girlcaption', 'Girl Caption', GIRL_CAPTIONS)
regText('girldare', 'Girl Dare', GIRL_DARES)
regText('girltruth', 'Girl Truth', GIRL_TRUTHS)
regText('girlfashion', 'Girl Fashion Tip', GIRL_FASHION)
regText('girlhairstyle', 'Hairstyle Idea', GIRL_HAIRSTYLES)
regText('girlmakeup', 'Makeup Tip', GIRL_MAKEUP)
regText('girloutfit', 'Outfit Idea', GIRL_OUTFITS)
regText('girlskincare', 'Skincare Routine', GIRL_SKINCARE)
regText('girlrecipe', 'Quick Recipe', GIRL_RECIPES)
regText('girlpoetry', 'Girl Poetry', GIRL_POETRY)
regText('girlshayari', 'Girl Shayari', GIRL_SHAYARI)
regText('girlquotes', 'Girl Quote', GIRL_QUOTES)
regText('girlsad', 'Sad Status', GIRL_SAD)
regText('girllove', 'Love Line', GIRL_LOVE)
regText('girlmotivation', 'Girl Motivation', GIRL_MOTIVATION)
regText('girlhoroscope', 'Daily Horoscope', GIRL_HOROSCOPES)

registerCommand({
  name: 'girlusername',
  category: 'girls',
  description: 'Generate aesthetic girl usernames',
  usage: 'girlusername [name]',
  handler: async (ctx) => {
    const base = (ctx.text || 'angel').toLowerCase().replace(/[^a-z0-9]/g, '') || 'angel'
    const suggestions = [
      `${base}.blossom`, `softly.${base}`, `${base}.xoxo`, `velvet.${base}`, `${pick(GIRL_USERNAMES)}.${base.slice(0, 3)}`
    ]
    await ctx.reply(`🌸 *Aesthetic Usernames:*\n\n${suggestions.map((s) => `• \`${s}\``).join('\n')}`)
  }
})

registerCommand({
  name: 'girlcompat',
  category: 'girls',
  description: 'Check fun compatibility percentage',
  usage: 'girlcompat <name1> & <name2>',
  handler: async (ctx) => {
    const t = (ctx.text || '').trim()
    if (!t) return ctx.reply(`Usage: ${ctx.prefix}girlcompat Ayesha & Sara`)
    const pct = (Array.from(t).reduce((a, c) => a + c.charCodeAt(0), 0) % 51) + 50
    await ctx.reply(`💖 *Girl Compatibility*\n\n• *Pair:* ${t}\n• *Match:* *${pct}%* ✨`)
  }
})

async function sendGirlImage(ctx, title, url) {
  try {
    const buf = await fetchBuffer(url, { timeout: 15000 })
    await ctx.send({ image: buf, caption: `🌸 *${title}*` })
  } catch (e) {
    await ctx.reply(`❌ ${title} image fetch failed: ${e.message}`)
  }
}

registerCommand({
  name: 'girlavatar',
  category: 'girls',
  description: 'Generate cute aesthetic girl avatar',
  usage: 'girlavatar [seed]',
  handler: (ctx) => sendGirlImage(ctx, 'Girl Avatar', `https://api.dicebear.com/9.x/lorelei/png?seed=${encodeURIComponent(ctx.text || norm(ctx.sender) || Date.now())}`)
})

registerCommand({
  name: 'girldp',
  category: 'girls',
  description: 'Fetch aesthetic girl DP',
  usage: 'girldp [style]',
  handler: (ctx) => sendGirlImage(ctx, 'Girl DP', `https://image.pollinations.ai/prompt/${encodeURIComponent(`aesthetic cute girl portrait avatar ${ctx.text || 'pastel soft lighting'}`)}?width=512&height=512&nologo=true`)
})

registerCommand({
  name: 'girlportrait',
  category: 'girls',
  description: 'Generate artistic girl portrait',
  usage: 'girlportrait [theme]',
  handler: (ctx) => sendGirlImage(ctx, 'Girl Portrait', `https://image.pollinations.ai/prompt/${encodeURIComponent(`artistic digital portrait young woman ${ctx.text || 'floral golden hour'}`)}?width=768&height=768&nologo=true`)
})

registerCommand({
  name: 'girlwallpaper',
  category: 'girls',
  description: 'Generate aesthetic girl wallpaper',
  usage: 'girlwallpaper [theme]',
  handler: (ctx) => sendGirlImage(ctx, 'Girl Wallpaper', `https://image.pollinations.ai/prompt/${encodeURIComponent(`aesthetic pastel girly phone wallpaper ${ctx.text || 'cherry blossoms clouds'}`)}?width=720&height=1280&nologo=true`)
})
