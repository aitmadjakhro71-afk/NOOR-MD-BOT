'use strict'

const { fetchJson, getSetting, setSetting, sessionModeKey, pick } = require('../lib/core')
const { cmd, COMMANDS } = require('../lib/registry')

const ALLAH_NAMES = [
  '1. Ar-Rahman (الرحمن) — The Most Gracious',
  '2. Ar-Rahim (الرحيم) — The Most Merciful',
  '3. Al-Malik (الملك) — The King',
  '4. Al-Quddus (القدوس) — The Most Sacred',
  '5. As-Salam (السلام) — The Source of Peace',
  '6. Al-Mu’min (المؤمن) — The Guardian of Faith',
  '7. Al-Muhaymin (المهيمن) — The Protector',
  '8. Al-Aziz (العزيز) — The Almighty',
  '9. Al-Jabbar (الجبار) — The Compeller',
  '10. Al-Mutakabbir (المتكبر) — The Supreme',
  '11. Al-Khaliq (الخالق) — The Creator',
  '12. Al-Bari’ (البارئ) — The Evolver',
  '13. Al-Musawwir (المصور) — The Fashioner',
  '14. Al-Ghaffar (الغفار) — The Ever-Forgiving',
  '15. Al-Qahhar (القهار) — The Subduer'
]

const KALIMAS = [
  '1st Kalima (Tayyab): لا إله إلا الله محمد رسول الله',
  '2nd Kalima (Shahadat): أشهد أن لا إله إلا الله وحده لا شريك له وأشهد أن محمداً عبده ورسوله',
  '3rd Kalima (Tamjeed): سبحان الله والحمد لله ولا إله إلا الله والله أكبر ولا حول ولا قوة إلا بالله العلي العظيم',
  '4th Kalima (Tauheed): لا إله إلا الله وحده لا شريك له له الملك وله الحمد يحيي ويميت وهو حي لا يموت أبداً أبداً',
  '5th Kalima (Istighfar): أستغفر الله ربي من كل ذنب أذنبته عمداً أو خطأً سراً أو علانية وأتوب إليه',
  '6th Kalima (Radde Kufr): اللهم إني أعوذ بك من أن أشرك بك شيئاً وأنا أعلم به وأستغفرك لما لا أعلم به'
]

const DUAS = {
  iftar: 'اَللّٰهُمَّ اِنِّی لَکَ صُمْتُ وَبِکَ اٰمَنْتُ وَعَلَیْکَ تَوَکَّلْتُ وَعَلٰی رِزْقِکَ اَفْطَرْتُ',
  safar: 'سُبْحَانَ الَّذِی سَخَّرَ لَنَا هٰذَا وَمَا كُنَّا لَهُ مُقْرِنِینَ وَإِنَّا إِلٰى رَبِّنَا لَمُنْقَلِبُونَ',
  parents: 'رَبِّ ارْحَمْهُمَا كَمَا رَبَّيَانِي صَغِيرًا',
  durood: 'اَللّٰهُمَّ صَلِّ عَلٰی مُحَمَّدٍ وَّعَلٰی اٰلِ مُحَمَّدٍ کَمَا صَلَّیْتَ عَلٰی اِبْرَاهِیْمَ وَعَلٰی اٰلِ اِبْرَاهِیْمَ اِنَّکَ حَمِیْدٌ مَّجِیْدٌ',
  istighfar: 'أَسْتَغْفِرُ اللّٰهَ الَّذِي لَا إِلٰهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ وَأَتُوبُ إِلَيْهِ',
  azkar: 'سُبْحَانَ اللّٰهِ وَبِحَمْدِهِ، سُبْحَانَ اللّٰهِ الْعَظِيمِ'
}

const HADITHS = [
  'The best among you are those who have the best manners and character. (Sahih al-Bukhari)',
  'Actions are judged by intentions, and every person will get what they intended. (Sahih al-Bukhari)',
  'Cleanliness is half of faith. (Sahih Muslim)',
  'A good word is charity. (Sahih al-Bukhari)',
  'He who does not show mercy to others will not be shown mercy. (Sahih al-Bukhari)',
  'Seek knowledge from the cradle to the grave.'
]

const ISLAMIC_QUIZ = [
  { q: 'How many Surahs are in the Holy Quran?', a: '114 Surahs' },
  { q: 'Which is the longest Surah in the Quran?', a: 'Surah Al-Baqarah' },
  { q: 'Which is the shortest Surah in the Quran?', a: 'Surah Al-Kawthar' },
  { q: 'How many pillars of Islam are there?', a: '5 Pillars' },
  { q: 'In which Islamic month was the Quran first revealed?', a: 'Ramadan' }
]

const GUIDES = {
  wuduguide: '💧 *Wudu Steps:* 1) Niyyah & Bismillah 2) Wash hands 3x 3) Rinse mouth 3x 4) Clean nose 3x 5) Wash face 3x 6) Wash arms to elbows 3x 7) Wipe head & ears 8) Wash feet to ankles 3x.',
  salahguide: '🕌 *Salah Guide:* Ensure Wudu, face Qibla, make Niyyah, Takbeer-e-Tahreema, Qiyam (Sana + Fatiha + Surah), Ruku, Qawmah, 2 Sujood, Tashahhud, Durood, Dua, Salam.',
  fastingguide: '🌙 *Fasting Guide:* Suhoor before Fajr, abstain from food/drink/sin from Fajr to Maghrib, break fast at Maghrib with dates/water and Iftar Dua.',
  zakatguide: '💰 *Zakat Guide:* 2.5% annual charity on eligible wealth held for 1 lunar year above Nisab threshold.',
  hajjguide: '🕋 *Hajj Guide:* Ihram -> Tawaf -> Sa’i -> Mina (8th Dhul Hijjah) -> Arafat (9th) -> Muzdalifah -> Rami Jamarat & Qurbani (10th) -> Tawaf al-Ifadah.',
  umrahguide: '🕋 *Umrah Guide:* Enter Ihram at Miqat -> Perform Tawaf around Kaaba -> Pray 2 Rakaat at Maqam Ibrahim -> Perform Sa’i between Safa & Marwah -> Halq/Taqsir.',
  jummahguide: '🕌 *Jummah Sunnah:* Ghusl, clean clothes, Miswak, perfume, early arrival, Surah Al-Kahf, abundant Durood, listen attentively to Khutbah.',
  eidguide: '🌙 *Eid Guide:* Ghusl, best clothes, eat odd number of dates (Eid-ul-Fitr), pay Fitrana before prayer, recite Takbeerat, Eid Salah (2 Rakaat).'
}

async function getPrayerTimes(city = 'Karachi', country = 'Pakistan') {
  const url = `https://api.aladhan.com/v1/timingsByCity?city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}&method=1`
  const res = await fetchJson(url)
  return res?.data || null
}

cmd(['prayertime', 'namaz', 'namaz2', 'nextnamaz', 'allnamaz', 'praytime'], async (ctx) => {
  const parts = String(ctx.text || 'Karachi, Pakistan').split(',').map((s) => s.trim())
  const city = parts[0] || 'Karachi'
  const country = parts[1] || 'Pakistan'
  try {
    const data = await getPrayerTimes(city, country)
    if (!data?.timings) return ctx.reply('❌ Prayer times fetch nahi ho sake. City name check karein.')
    const t = data.timings
    const hijri = data.date?.hijri
    await ctx.reply(
      `🕌 *PRAYER TIMES — ${city.toUpperCase()}*\n` +
      (hijri ? `📅 *Hijri:* ${hijri.day} ${hijri.month?.en} ${hijri.year} AH\n\n` : '\n') +
      `• *Fajr:* ${t.Fajr}\n` +
      `• *Sunrise:* ${t.Sunrise}\n` +
      `• *Dhuhr:* ${t.Dhuhr}\n` +
      `• *Asr:* ${t.Asr}\n` +
      `• *Maghrib:* ${t.Maghrib}\n` +
      `• *Isha:* ${t.Isha}`
    )
  } catch (e) {
    await ctx.reply(`❌ Prayer times error: ${e.message}`)
  }
}, { category: 'islamic', description: 'Get daily prayer timings for any city' })

cmd(['hijri', 'hijri2'], async (ctx) => {
  try {
    const data = await getPrayerTimes('Karachi', 'Pakistan')
    const h = data?.date?.hijri
    const g = data?.date?.gregorian
    if (h) {
      return ctx.reply(`📅 *Hijri Date:* ${h.day} ${h.month?.en} (${h.month?.ar}) ${h.year} AH\n📆 *Gregorian:* ${g?.date || new Date().toDateString()}`)
    }
  } catch (_) {}
  const formatted = new Intl.DateTimeFormat('en-TN-u-ca-islamic', { dateStyle: 'full' }).format(new Date())
  await ctx.reply(`📅 *Hijri Date:* ${formatted}`)
}, { category: 'islamic', description: 'Show current Islamic Hijri date' })

cmd(['quran', 'ayat', 'ayat2', 'surah'], async (ctx) => {
  const q = String(ctx.text || '1:1').trim()
  try {
    if (/^\d+:\d+$/.test(q)) {
      const [ar, en] = await Promise.all([
        fetchJson(`https://api.alquran.cloud/v1/ayah/${q}/ar.alafasy`),
        fetchJson(`https://api.alquran.cloud/v1/ayah/${q}/en.asad`)
      ])
      const aData = ar?.data
      const eData = en?.data
      if (!aData) return ctx.reply('❌ Ayat nahi mili. Example: `.ayat 2:255`')
      return ctx.reply(
        `📖 *Surah ${aData.surah?.englishName} (${q})*\n\n` +
        `${aData.text}\n\n` +
        `*Translation:* ${eData?.text || ''}`
      )
    }
    const surahNum = /^\d+$/.test(q) ? q : '1'
    const res = await fetchJson(`https://api.alquran.cloud/v1/surah/${surahNum}/en.asad`)
    const s = res?.data
    if (!s) return ctx.reply('❌ Surah nahi mili. Example: `.surah 1` ya `.ayat 2:255`')
    const sample = (s.ayahs || []).slice(0, 7).map((a) => `${a.numberInSurah}. ${a.text}`).join('\n')
    await ctx.reply(`📖 *Surah ${s.englishName} (${s.name})*\nAyahs: ${s.numberOfAyahs}\n\n${sample}`)
  } catch (e) {
    await ctx.reply(`❌ Quran API error: ${e.message}`)
  }
}, { category: 'islamic', description: 'Read Quran Ayah or Surah' })

cmd('quransearch', async (ctx) => {
  const q = String(ctx.text || '').trim()
  if (!q) return ctx.reply(`Usage: ${ctx.prefix}quransearch <keyword>`)
  try {
    const res = await fetchJson(`https://api.alquran.cloud/v1/search/${encodeURIComponent(q)}/all/en.asad`)
    const matches = res?.data?.matches || []
    if (!matches.length) return ctx.reply(`❌ "${q}" ke liye koi Quran match nahi mila.`)
    const lines = matches.slice(0, 5).map((m) => `• *${m.surah?.englishName} (${m.surah?.number}:${m.numberInSurah}):* ${m.text}`)
    await ctx.reply(`🔎 *Quran Search: "${q}"*\n\n${lines.join('\n\n')}`)
  } catch (e) {
    await ctx.reply(`❌ Search error: ${e.message}`)
  }
}, { category: 'islamic', description: 'Search verses in the Holy Quran' })

cmd('allahname', async (ctx) => {
  await ctx.reply(`✨ *Asma-ul-Husna (Names of Allah)*\n\n${ALLAH_NAMES.join('\n')}`)
}, { category: 'islamic', description: 'Display Names of Allah (Asma-ul-Husna)' })

cmd('kalima', async (ctx) => {
  await ctx.reply(`☪️ *6 Kalimas of Islam*\n\n${KALIMAS.join('\n\n')}`)
}, { category: 'islamic', description: 'Display the 6 Kalimas' })

cmd('pillarsislam', async (ctx) => {
  await ctx.reply('🕌 *5 Pillars of Islam:*\n1. Shahadah (Faith)\n2. Salah (Prayer)\n3. Zakat (Charity)\n4. Sawm (Fasting in Ramadan)\n5. Hajj (Pilgrimage to Makkah)')
}, { category: 'islamic', description: 'List the 5 Pillars of Islam' })

cmd('pillarsiman', async (ctx) => {
  await ctx.reply('✨ *6 Pillars of Iman (Faith):*\n1. Belief in Allah\n2. Belief in Angels\n3. Belief in Revealed Books\n4. Belief in Prophets\n5. Belief in Day of Judgment\n6. Belief in Qadr (Divine Decree)')
}, { category: 'islamic', description: 'List the 6 Pillars of Iman' })

cmd(['dua', 'duacat', 'duahelp'], async (ctx) => {
  await ctx.reply(
    `🤲 *Daily Masnoon Duas*\n\n` +
    `• *Iftar:* ${DUAS.iftar}\n` +
    `• *Safar:* ${DUAS.safar}\n` +
    `• *Parents:* ${DUAS.parents}\n` +
    `• *Istighfar:* ${DUAS.istighfar}`
  )
}, { category: 'islamic', description: 'Collection of daily Masnoon Duas' })

cmd('iftardua', async (ctx) => ctx.reply(`🌙 *Iftar Dua:*\n${DUAS.iftar}`), { category: 'islamic' })
cmd('safardua', async (ctx) => ctx.reply(`✈️ *Safar Dua:*\n${DUAS.safar}`), { category: 'islamic' })
cmd('parentsdua', async (ctx) => ctx.reply(`❤️ *Parents Dua:*\n${DUAS.parents}`), { category: 'islamic' })
cmd('durood', async (ctx) => ctx.reply(`ﷺ *Durood-e-Ibrahimi:*\n${DUAS.durood}`), { category: 'islamic' })
cmd('istighfar', async (ctx) => ctx.reply(`🤲 *Istighfar:*\n${DUAS.istighfar}`), { category: 'islamic' })
cmd('azkar', async (ctx) => ctx.reply(`📿 *Morning/Evening Azkar:*\n${DUAS.azkar}\n\n• SubhanAllah (33x)\n• Alhamdulillah (33x)\n• Allahu Akbar (34x)`), { category: 'islamic' })

cmd(['tasbeeh', 'zikr', 'zikrstart'], async (ctx) => {
  const scope = sessionModeKey(ctx.botNumber)
  const key = `tasbeeh:${ctx.sender}`
  if (ctx.cmdName === 'zikrstart' || ctx.text === 'reset') {
    setSetting(scope, key, 0)
    return ctx.reply('📿 *Tasbeeh Counter Reset:* 0\nRecite *SubhanAllah / Alhamdulillah / Allahu Akbar* and type `.tasbeeh` to count.')
  }
  const count = Number(getSetting(scope, key, 0)) + 1
  setSetting(scope, key, count)
  await ctx.reply(`📿 *Tasbeeh Count:* ${count}\n(Send \`${ctx.prefix}tasbeeh reset\` to reset)`)
}, { category: 'islamic', description: 'Interactive Tasbeeh / Zikr counter' })

cmd(['hadith', 'hadith2', 'dailyhadith'], async (ctx) => {
  await ctx.reply(`📜 *Hadith:*\n"${pick(HADITHS)}"`)
}, { category: 'islamic', description: 'Get an authentic Hadith reminder' })

cmd('islamicmonths', async (ctx) => {
  await ctx.reply('🌙 *12 Islamic Months:*\n1. Muharram\n2. Safar\n3. Rabi al-Awwal\n4. Rabi al-Thani\n5. Jumada al-Awwal\n6. Jumada al-Thani\n7. Rajab\n8. Sha’ban\n9. Ramadan\n10. Shawwal\n11. Dhul Qadah\n12. Dhul Hijjah')
}, { category: 'islamic' })

for (const [k, v] of Object.entries(GUIDES)) {
  cmd(k, async (ctx) => ctx.reply(v), { category: 'islamic', description: `Islamic ${k}` })
}

cmd(['islamicquiz', 'islamquiz'], async (ctx) => {
  const item = pick(ISLAMIC_QUIZ)
  await ctx.reply(`🧠 *Islamic Quiz*\n\n*Q:* ${item.q}\n*A:* ||${item.a}||`)
}, { category: 'islamic' })

cmd(['ramadancount', 'ramadanguide'], async (ctx) => {
  await ctx.reply('🌙 *Ramadan Reminder & Guide:*\nPrepare with Suhoor, 5 daily prayers, Taraweeh, Quran recitation, Sadaqah, and Istighfar. May Allah accept our fasts and prayers!')
}, { category: 'islamic' })

const MISC_ISLAMIC = [
  'charityideas', 'cleanliness', 'gooddeeds', 'halalearning', 'islamiccartoon',
  'islamicevent', 'islamicfact', 'islamicfamily', 'islamicmanners', 'islamicvideo',
  'islamicvocab', 'masjidadab', 'muslimcharacter', 'naatvideo', 'namemeaning',
  'neighborrights', 'patience', 'prophetvideo', 'quranadab', 'quranlearning',
  'repentance', 'sadaqah', 'salamadab', 'shukr', 'truthfulness'
]

for (const name of MISC_ISLAMIC) {
  cmd(name, async (ctx) => {
    const title = name.replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase()
    await ctx.reply(
      `🕌 *ISLAMIC REMINDER — ${title}*\n\n` +
      `• Practice sincerity (Ikhlas), patience (Sabr), gratitude (Shukr), and kindness to family & neighbors.\n` +
      `• *Hadith:* "${pick(HADITHS)}"`
    )
  }, { category: 'islamic', description: `Islamic guide for ${name}` })
}

module.exports = { COMMANDS }
