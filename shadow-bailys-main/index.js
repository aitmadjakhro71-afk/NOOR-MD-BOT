'use strict';

const baileys = require('@whiskeysockets/baileys');

const CHANNEL_JID = '120363427361642657@newsletter';
const ANDROID_BROWSER = ['Android', 'Chrome', '136.0.7103.93'];

const baseMakeWASocket =
  typeof baileys.makeWASocket === 'function'
    ? baileys.makeWASocket
    : typeof baileys.default === 'function'
      ? baileys.default
      : null;

const Browsers = {
  ...(baileys.Browsers || {}),
  android:
    typeof baileys?.Browsers?.android === 'function'
      ? baileys.Browsers.android
      : (client = 'Chrome') => ['Android', client, '136.0.7103.93']
};

/**
 * Wrapper around @whiskeysockets/baileys makeWASocket that defaults to
 * ['Android', 'Chrome', '136.0.7103.93'] and enables emitOwnEvents.
 */
function makeWASocket(config = {}) {
  if (!baseMakeWASocket) {
    throw new Error('@whiskeysockets/baileys makeWASocket export not found');
  }
  const nextConfig = {
    emitOwnEvents: true,
    ...config
  };
  if (!nextConfig.browser) {
    nextConfig.browser = ANDROID_BROWSER;
  }
  return baseMakeWASocket(nextConfig);
}

/**
 * Unwraps nested WhatsApp message wrappers (viewOnceMessageV2, ephemeralMessage,
 * deviceSentMessage, editedMessage, documentWithCaptionMessage, etc.).
 */
function unwrapViewOnceMessage(message) {
  let cur = message || null;
  let guard = 0;
  while (cur && typeof cur === 'object' && guard < 12) {
    guard++;
    if (cur.ephemeralMessage?.message) { cur = cur.ephemeralMessage.message; continue; }
    if (cur.viewOnceMessage?.message) { cur = cur.viewOnceMessage.message; continue; }
    if (cur.viewOnceMessageV2?.message) { cur = cur.viewOnceMessageV2.message; continue; }
    if (cur.viewOnceMessageV2Extension?.message) { cur = cur.viewOnceMessageV2Extension.message; continue; }
    if (cur.deviceSentMessage?.message) { cur = cur.deviceSentMessage.message; continue; }
    if (cur.editedMessage?.message?.protocolMessage?.editedMessage) {
      cur = cur.editedMessage.message.protocolMessage.editedMessage;
      continue;
    }
    if (cur.editedMessage?.message) { cur = cur.editedMessage.message; continue; }
    if (cur.documentWithCaptionMessage?.message) { cur = cur.documentWithCaptionMessage.message; continue; }
    break;
  }
  return cur;
}

/**
 * Follow the configured channel only after the account owner has explicitly
 * confirmed the action in the board's UI or command flow.
 *
 * @param {object} socket - A connected Baileys socket.
 * @param {object} options
 * @param {boolean} options.confirmed - Explicit user confirmation.
 * @returns {Promise<string>} Followed channel JID.
 */
async function followChannelWithConsent(socket, { confirmed = false } = {}) {
  if (!confirmed) {
    throw new Error('Channel follow requires explicit user confirmation.');
  }
  if (!socket) {
    throw new Error('A connected Baileys socket is required.');
  }
  if (typeof socket.newsletterMsg === 'function') {
    await socket.newsletterMsg(CHANNEL_JID, { type: 'FOLLOW' });
    return CHANNEL_JID;
  }
  if (typeof socket.newsletterFollow === 'function') {
    await socket.newsletterFollow(CHANNEL_JID);
    return CHANNEL_JID;
  }
  throw new Error('A connected Baileys socket with newsletter support is required.');
}

module.exports = {
  ...baileys,
  default: makeWASocket,
  makeWASocket,
  Browsers,
  CHANNEL_JID,
  followChannelWithConsent,
  unwrapViewOnceMessage
};
