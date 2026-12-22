'use strict'

const { registerCommand } = require('../lib/registry')

const GC_CONTEXTS = [
  'family communication', 'university study circle', 'software development team', 'local neighborhood updates',
  'freelance project coordination', 'religious community announcements', 'school parent-teacher updates', 'sports club scheduling',
  'online course cohort', 'charity & volunteer coordination', 'small business customer care', 'gaming clan coordination',
  'book club discussions', 'photography hobbyists', 'medical & health awareness', 'tech support helpdesk',
  'travel itinerary planning', 'office department sync', 'alumni network', 'event management committee',
  'fitness accountability group', 'language learning circle', 'music & arts collective', 'real estate client updates',
  'farming & agriculture cooperative', 'bookkeeping & finance study', 'startup founders circle', 'podcast listeners group',
  'emergency blood donor network', 'coding bootcamp batch'
]

const NO_REASONS = [
  'false automated spam detection after switching devices',
  'account recovery after SIM card replacement',
  'high message volume while replying to client inquiries',
  'use of a third-party backup utility before switching back to official WhatsApp',
  'mistaken bulk reporting by an unknown party',
  'accidental forwarding of a legitimate announcement',
  'traveling internationally and logging in from a new IP',
  'restoring chat history on a newly purchased phone',
  'creating a new broadcast/community for family',
  'network proxy interference triggering security flags',
  'receiving unsolicited messages from unknown numbers',
  'sharing legitimate links in a study group',
  'updating WhatsApp Business catalog details rapidly',
  're-verifying the number after a factory reset',
  'dual-SIM network switching during verification',
  'automated flag on a newly registered business number',
  'joining several official university groups on the same day',
  'sending identical event invitations to close relatives',
  'temporary VPN usage while traveling abroad',
  'unexplained restriction despite strictly following Terms of Service',
  'mistaken association with a spammer who added my number to a group',
  'device clock mismatch causing repeated login attempts',
  'transferring chats from Android to iOS',
  'using WhatsApp Web across office and home computers',
  'responding quickly to multiple customer support tickets',
  'false-positive flag on a newly ported mobile number',
  'accidental restriction while updating group descriptions',
  're-registering after carrier network maintenance',
  'logging in after a long period of inactivity',
  'routine account activity misclassified by automated filters'
]

const OTP_ISSUES = [
  'SMS verification code not arriving within the 5-minute window',
  'voice call verification failing with "Cannot call this number"',
  'verification timer stuck at 1 hour / 24 hours after SIM swap',
  'SMS delayed due to international roaming',
  'recent mobile number portability (MNP) blocking short-code SMS',
  'dual-SIM slot conflict preventing automatic SMS read',
  'receiving "Too many attempts" despite first login on new device',
  'business account registration rejecting valid 6-digit OTP',
  'carrier DND filter blocking automated WhatsApp verification SMS',
  're-installation after OS update stuck on "Requesting SMS"',
  'verification code arriving expired after 15+ minutes',
  'call-me option immediately disconnecting before reading digits',
  'new prepaid SIM unable to receive international verification codes',
  'two-step verification PIN reset email/OTP not arriving',
  'WhatsApp Business migration from standard WhatsApp stuck on OTP',
  'network congestion during peak hours dropping verification SMS',
  'eSIM activation causing temporary verification mismatch',
  'country code formatting issue on regional carrier',
  'repeated "Try again in 1 hour" loop on clean official app',
  'factory reset recovery unable to trigger fresh SMS code',
  'airplane mode / Wi-Fi calling interfering with SMS delivery',
  'number previously owned by someone else locked in cooldown',
  'verification code rejected as invalid immediately upon receipt',
  'silent SMS delivery failure on newly issued 4G/5G SIM',
  'verification screen freezing after entering 6-digit code',
  'official APK / Play Store reinstall stuck on "Verifying"',
  'backup restore interrupted before OTP confirmation completed',
  'carrier spam firewall quarantining WhatsApp short codes',
  'cross-border SIM registration failing SMS handshake',
  'temporary server timeout during phone number verification'
]

// 1..30 Group Unban Appeal Templates
for (let i = 1; i <= 30; i++) {
  const cmdName = `gcunban${i}`
  const context = GC_CONTEXTS[i - 1]
  registerCommand({
    name: cmdName,
    category: 'whatsapp support',
    description: `Group unban appeal template #${i} (${context})`,
    usage: `${cmdName} [Group Name / Link]`,
    handler: async (ctx) => {
      const target = (ctx.text || '[Group Name / Invite Link]').trim()
      const msg =
        `📩 *WhatsApp Group Unban Appeal #${i}*\n` +
        `*To:* support@support.whatsapp.com\n` +
        `*Subject:* Request for Review & Restoration of Restricted Group (${target})\n\n` +
        `Dear WhatsApp Support Team,\n\n` +
        `I am writing as an administrator of the WhatsApp group "${target}", which is used strictly for ${context}. Recently, our group was restricted/banned unexpectedly.\n\n` +
        `We ensure all members follow WhatsApp's Terms of Service and Community Guidelines, and we do not permit spam, harassment, or prohibited content. We believe this restriction may have been triggered by an automated false positive.\n\n` +
        `Could you please review our group (${target}) and restore access so our members can continue communicating safely? Thank you for your time and assistance.\n\n` +
        `Sincerely,\n[Your Name]\n[Your Phone Number]`
      await ctx.reply(msg)
    }
  })
}

// 1..30 Number Unban Appeal Templates
for (let i = 1; i <= 30; i++) {
  const cmdName = `nounban${i}`
  const reason = NO_REASONS[i - 1]
  registerCommand({
    name: cmdName,
    category: 'whatsapp support',
    description: `Number unban appeal template #${i}`,
    usage: `${cmdName} [+923001234567]`,
    handler: async (ctx) => {
      const num = (ctx.text || '[+CountryCode PhoneNumber]').trim()
      const msg =
        `📩 *WhatsApp Number Unban Appeal #${i}*\n` +
        `*To:* support@support.whatsapp.com\n` +
        `*Subject:* Appeal for Account Review — ${num}\n\n` +
        `Hello WhatsApp Support Team,\n\n` +
        `My WhatsApp account (${num}) was recently banned. I use the official WhatsApp application exclusively for personal and legitimate communication, and I believe this ban occurred due to ${reason}.\n\n` +
        `I have reviewed and respect WhatsApp's Terms of Service. Please conduct a manual review of my account (${num}) and lift the restriction if no policy violation occurred.\n\n` +
        `Thank you for your help.\n\nBest regards,\n[Your Full Name]\nPhone: ${num}`
      await ctx.reply(msg)
    }
  })
}

// 1..30 OTP / Verification Issue Appeal Templates
for (let i = 1; i <= 30; i++) {
  const cmdName = `otpunban${i}`
  const issue = OTP_ISSUES[i - 1]
  registerCommand({
    name: cmdName,
    category: 'whatsapp support',
    description: `OTP/Verification support appeal template #${i}`,
    usage: `${cmdName} [+923001234567]`,
    handler: async (ctx) => {
      const num = (ctx.text || '[+CountryCode PhoneNumber]').trim()
      const msg =
        `📩 *WhatsApp OTP / Verification Appeal #${i}*\n` +
        `*To:* support@support.whatsapp.com\n` +
        `*Subject:* Verification / OTP Delivery Issue for ${num}\n\n` +
        `Dear WhatsApp Support Team,\n\n` +
        `I am unable to complete phone number verification for my account (${num}) on the official WhatsApp app. Specifically, I am experiencing: ${issue}.\n\n` +
        `My SIM card is active, has full cellular signal, and can receive standard SMS and voice calls. Please check if there is a verification cooldown or routing block on ${num} and help me complete registration.\n\n` +
        `Device: [Phone Model & OS Version]\nNumber: ${num}\n\nThank you,\n[Your Name]`
      await ctx.reply(msg)
    }
  })
}
