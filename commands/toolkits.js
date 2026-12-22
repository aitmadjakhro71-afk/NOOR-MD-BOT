'use strict'

const { registerCommand } = require('../lib/registry')

registerCommand({
  name: 'aivideo',
  category: 'toolkits',
  description: 'Guide & prompt builder for AI video creation workflows',
  usage: 'aivideo <topic>',
  handler: async (ctx) => {
    const topic = (ctx.text || 'cinematic nature timelapse').trim()
    await ctx.reply(
      `🎬 *AI VIDEO TOOLKIT*\n\n` +
      `• *Topic:* ${topic}\n` +
      `• *Recommended Prompt:* "Ultra-detailed cinematic 4K shot of ${topic}, smooth gimbal movement, golden hour lighting, shallow depth of field, 24fps film grain."\n` +
      `• *Free/Creator Tools:* Runway Gen-3, Kling AI, Luma Dream Machine, Pika Labs, CapCut AI.`
    )
  }
})

registerCommand({
  name: 'termuxcourse',
  category: 'toolkits',
  description: 'Structured beginner-to-intermediate Termux & Node.js setup course',
  usage: 'termuxcourse [lesson_number 1-5]',
  handler: async (ctx) => {
    const lessons = {
      '1': '📘 *Lesson 1: Termux Setup*\n`pkg update && pkg upgrade -y`\n`pkg install git nodejs ffmpeg python -y`\n`termux-setup-storage`',
      '2': '📘 *Lesson 2: Git & Cloning*\n`git clone <repo_url>`\n`cd <folder>`\n`npm install`',
      '3': '📘 *Lesson 3: Process Management (PM2)*\n`npm i -g pm2`\n`pm2 start index.js --name bot`\n`pm2 logs bot`',
      '4': '📘 *Lesson 4: File & Permissions*\n`ls -la`, `chmod +x script.sh`, `nano .env`',
      '5': '📘 *Lesson 5: Keeping Bot Alive*\nUse `termux-wake-lock` and PM2 startup scripts so Node.js stays running.'
    }
    const n = String(ctx.text || '').trim()
    if (lessons[n]) return ctx.reply(lessons[n])
    await ctx.reply(
      `🐧 *TERMUX COMPLETE COURSE*\n\n` +
      Object.values(lessons).join('\n\n')
    )
  }
})

registerCommand({
  name: 'tiktokusa',
  category: 'toolkits',
  description: 'Legitimate guide for creating & growing a US-region TikTok Creator account',
  usage: 'tiktokusa',
  handler: async (ctx) => {
    await ctx.reply(
      `🇺🇸 *TIKTOK USA CREATOR GUIDE*\n\n` +
      `1. Use a clean region-matched SIM/eSIM or US Apple/Google Store region for official app download.\n` +
      `2. Set device language to English (US) and timezone to America/New_York.\n` +
      `3. Warm up the account for 3–5 days by watching, liking, and commenting on US niche content before posting.\n` +
      `4. Post original 60s+ vertical (9:16) 1080p videos to qualify for the Creator Rewards Program.`
    )
  }
})

registerCommand({
  name: 'watchtime',
  category: 'toolkits',
  description: 'Calculate watchtime hours needed & daily viewer targets',
  usage: 'watchtime <current_hours> [target_hours=4000]',
  handler: async (ctx) => {
    const parts = (ctx.text || '').trim().split(/\s+/)
    const current = Math.max(0, parseFloat(parts[0]) || 0)
    const target = Math.max(1, parseFloat(parts[1]) || 4000)
    const remaining = Math.max(0, target - current)
    const perDay30 = (remaining / 30).toFixed(1)
    const avg10MinViews = Math.ceil((remaining * 60) / 5) // assuming 5 min avg view duration
    await ctx.reply(
      `⏱️ *WATCHTIME CALCULATOR*\n\n` +
      `• *Current:* ${current} hrs\n` +
      `• *Target:* ${target} hrs\n` +
      `• *Remaining:* ${remaining.toFixed(1)} hrs\n` +
      `• *30-Day Pace:* ${perDay30} hrs/day\n` +
      `• *Est. Views Needed (at 5 min avg):* ~${avg10MinViews.toLocaleString()} views`
    )
  }
})
