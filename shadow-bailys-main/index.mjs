import * as baileysNamespace from '@whiskeysockets/baileys';

const baileys =
  baileysNamespace &&
  typeof baileysNamespace.makeWASocket !== 'function' &&
  baileysNamespace.default &&
  typeof baileysNamespace.default === 'object'
    ? { ...baileysNamespace, ...baileysNamespace.default }
    : baileysNamespace;

export const CHANNEL_JID = '120363427361642657@newsletter';
const ANDROID_BROWSER = ['Android', 'Chrome', '136.0.7103.93'];

const baseMakeWASocket =
  typeof baileys?.makeWASocket === 'function'
    ? baileys.makeWASocket
    : typeof baileys?.default === 'function'
      ? baileys.default
      : null;

export const Browsers = {
  ...(baileys?.Browsers || {}),
  android:
    typeof baileys?.Browsers?.android === 'function'
      ? baileys.Browsers.android
      : (client = 'Chrome') => ['Android', client, '136.0.7103.93']
};

export function makeWASocket(config = {}) {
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

export function unwrapViewOnceMessage(message) {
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

export async function followChannelWithConsent(socket, { confirmed = false } = {}) {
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

export * from '@whiskeysockets/baileys';
export default makeWASocket;
