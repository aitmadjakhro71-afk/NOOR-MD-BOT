'use strict'

const {
  getSetting,
  setSetting,
  parseOnOff,
  sessionModeKey,
  askMetaAiBridge
} = require('../lib/core')
const { registerCommand } = require('../lib/registry')

function makeAiCommand(name, label, persona = '') {
  registerCommand({
    name,
    category: 'ai',
    description: `Ask ${label} via Meta AI Bridge (no API key needed)`,
    usage: `${name} <prompt>`,
    handler: async (ctx) => {
      const prompt = (ctx.text || ctx.m.quoted?.text || '').trim()
      if (!prompt) return ctx.reply(`Usage: ${ctx.prefix}${name} <your question>`)
      try {
        const answer = await askMetaAiBridge(ctx.sock, prompt, { persona: persona || name })
        if (!answer) throw new Error('Empty response')
        await ctx.reply(`🤖 *${label} (Meta AI Bridge)*\n\n${answer.slice(0, 3500)}`)
      } catch (err) {
        await ctx.reply(`❌ ${label} error: ${err?.message || 'Try again later.'}`)
      }
    }
  })
}

makeAiCommand('chat', 'AI Chat', 'Meta AI')
makeAiCommand('gemini', 'Google Gemini', 'Gemini via Meta AI')
makeAiCommand('gpt', 'ChatGPT', 'ChatGPT via Meta AI')
makeAiCommand('mistral', 'Mistral AI', 'Mistral via Meta AI')

registerCommand({
  name: 'chatbot',
  category: 'ai',
  description: 'Toggle automatic Meta AI Bridge chatbot replies in this chat',
  usage: 'chatbot on/off',
  handler: async (ctx) => {
    const scope = sessionModeKey(ctx.botNumber)
    const on = parseOnOff(ctx.text)
    if (on === null) {
      const cur = getSetting(scope, 'chatbot', getSetting(ctx.from, 'chatbot', false))
      return ctx.reply(`🤖 *Meta AI Chatbot:* ${cur ? 'ON ✅' : 'OFF ❌'}\nUsage: ${ctx.prefix}chatbot on/off`)
    }
    setSetting(scope, 'chatbot', on)
    setSetting(ctx.from, 'chatbot', on)
    await ctx.reply(`🤖 *Meta AI Chatbot* is now *${on ? 'ON ✅' : 'OFF ❌'}*.`)
  }
})