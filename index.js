'use strict';

// === LIVE LOGS RING BUFFER (capped at 150 lines — zero RAM leak) ===
const MAX_LIVE_LOGS = 150;
global.botLiveLogs = global.botLiveLogs || [];
function pushLiveLog(level, args) {
    try {
        const msg = args.map((a) => {
            if (typeof a === 'string') return a;
            if (a && a.message) return a.message;
            try { return JSON.stringify(a); } catch (_) { return String(a); }
        }).join(' ').slice(0, 240);
        global.botLiveLogs.push({ ts: Date.now(), level, msg });
        if (global.botLiveLogs.length > MAX_LIVE_LOGS) {
            global.botLiveLogs.splice(0, global.botLiveLogs.length - MAX_LIVE_LOGS);
        }
    } catch (_) {}
}
const _origLog = console.log.bind(console);
const _origWarn = console.warn.bind(console);
const _origErr = console.error.bind(console);
console.log = (...a) => { pushLiveLog('INFO', a); _origLog(...a); };
console.warn = (...a) => { pushLiveLog('WARN', a); _origWarn(...a); };
console.error = (...a) => { pushLiveLog('ERROR', a); _origErr(...a); };



// Baileys package resolution: primary shadow-bailys with fallback to latest Baileys (baileys / @whiskeysockets/baileys)
const BAILEYS_CANDIDATES = Array.from(
    new Set(
        [
            process.env.BAILEYS_PKG,
            'shadow-bailys',
            'baileys',
            '@whiskeysockets/baileys'
        ].filter(Boolean)
    )
);

let BAILEYS_PKG = BAILEYS_CANDIDATES[0] || 'shadow-bailys';
let baileys = null;
let baileysPromise = null;

function resolveBaileysModule(mod) {
    if (!mod) return null;
    if (typeof mod.default === 'function' || typeof mod.makeWASocket === 'function') return mod;
    if (mod.default && (typeof mod.default.default === 'function' || typeof mod.default.makeWASocket === 'function')) {
        return mod.default;
    }
    return mod;
}

function getMakeSocketFn(lib) {
    if (!lib) return null;
    if (typeof lib.makeWASocket === 'function') return lib.makeWASocket;
    if (typeof lib.default === 'function') return lib.default;
    if (lib.default && typeof lib.default.makeWASocket === 'function') return lib.default.makeWASocket;
    return null;
}

function tryLoadBaileysSync() {
    if (baileys) return baileys;
    for (const pkg of BAILEYS_CANDIDATES) {
        try {
            const loaded = resolveBaileysModule(require(pkg));
            if (loaded && getMakeSocketFn(loaded)) {
                BAILEYS_PKG = pkg;
                baileys = loaded;
                global.__BAILEYS_MOD__ = baileys;
                return baileys;
            }
        } catch (err) {
            if (err && err.code === 'ERR_REQUIRE_ESM') {
                continue;
            }
        }
    }
    return null;
}

async function ensureBaileysLoaded() {
    const syncLoaded = tryLoadBaileysSync();
    if (syncLoaded) return syncLoaded;

    if (!baileysPromise) {
        baileysPromise = (async () => {
            for (const pkg of BAILEYS_CANDIDATES) {
                try {
                    const mod = resolveBaileysModule(await import(pkg));
                    if (mod && getMakeSocketFn(mod)) {
                        BAILEYS_PKG = pkg;
                        baileys = mod;
                        global.__BAILEYS_MOD__ = baileys;
                        return baileys;
                    }
                } catch (_) {}
            }
            throw new Error(
                `Failed to load any Baileys package (${BAILEYS_CANDIDATES.join(', ')})`
            );
        })();
    }
    return await baileysPromise;
}

tryLoadBaileysSync();

const { Boom } = require('@hapi/boom');
const P = require('pino');
const fs = require('fs');
const path = require('path');
const http = require('http');

// =====================================================================
// BOT IDENTITY & CONFIGURATION (NO DEFAULT AUTO-PAIRING NUMBER)
// =====================================================================
const BOT_TITLE = 'AITMAD MD BOT';
const OWNER_NAME = 'اعتماد';
const CHANNEL_URL = 'https://whatsapp.com/c2';

global.BOT_NAME = BOT_TITLE;
global.OWNER_NAME = OWNER_NAME;
global.owner = global.owner || '';
global.link = global.link || CHANNEL_URL;
global.prefa = global.prefa || ['.', '!', '#', '/', '@'];

const STORAGE_ROOT = process.env.RAILWAY_VOLUME_MOUNT_PATH
    ? path.resolve(process.env.RAILWAY_VOLUME_MOUNT_PATH)
    : (process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'database'));
try { fs.mkdirSync(STORAGE_ROOT, { recursive: true }); } catch (_) {}

const LEGACY_AUTH_DIR = path.join(__dirname, 'auth_info');
const PAIR_SESSIONS_DIR = path.join(__dirname, 'pair_sessions');
const VV_MEDIA_DIR = path.join(STORAGE_ROOT, 'vv-media');
const ANTIDELETE_MEDIA_DIR = path.join(STORAGE_ROOT, 'antidelete-media');
const STATUS_MEDIA_DIR = path.join(STORAGE_ROOT, 'status-media');
const CHAT_MEDIA_DIR = path.join(STORAGE_ROOT, 'chat-media');
try { fs.mkdirSync(CHAT_MEDIA_DIR, { recursive: true }); } catch (_) {}
global.CHAT_MEDIA_DIR = CHAT_MEDIA_DIR;
const STATE_FILE = path.join(STORAGE_ROOT, 'bot_state.json');
const STATS_FILE = path.join(STORAGE_ROOT, 'bot_stats.json');
const SETTINGS_FILE = path.join(STORAGE_ROOT, 'settings.json');
const MESSAGES_LOG_FILE = path.join(STORAGE_ROOT, 'messages_log.jsonl');
const STICKERS_DIR = path.join(STORAGE_ROOT, 'stickers');
const STICKER_HASHES_FILE = path.join(STICKERS_DIR, 'hashes.json');
const STICKER_SOURCES_FILE = path.join(STORAGE_ROOT, 'sticker_sources.json');

function ensureStickersDir() {
    try {
        if (!fs.existsSync(STICKERS_DIR)) {
            fs.mkdirSync(STICKERS_DIR, { recursive: true });
        }
        return true;
    } catch (e) {
        console.error('[STICKER-VAULT] Failed to create stickers folder:', e?.message || e);
        return false;
    }
}
ensureStickersDir();

function loadStickerHashes() {
    try {
        ensureStickersDir();
        if (fs.existsSync(STICKER_HASHES_FILE)) {
            const arr = JSON.parse(fs.readFileSync(STICKER_HASHES_FILE, 'utf8'));
            if (Array.isArray(arr)) return new Set(arr);
        }
    } catch (_) {}
    return new Set();
}

function saveStickerHashes(hashSet) {
    try {
        ensureStickersDir();
        fs.writeFileSync(STICKER_HASHES_FILE, JSON.stringify(Array.from(hashSet)), 'utf8');
    } catch (_) {}
}

function getStickerSources() {
    try {
        if (!fs.existsSync(STORAGE_ROOT)) fs.mkdirSync(STORAGE_ROOT, { recursive: true });
        if (fs.existsSync(STICKER_SOURCES_FILE)) {
            const arr = JSON.parse(fs.readFileSync(STICKER_SOURCES_FILE, 'utf8'));
            if (Array.isArray(arr)) return arr;
        }
    } catch (_) {}
    return [];
}

function saveStickerSources(list) {
    try {
        fs.mkdirSync(STORAGE_ROOT, { recursive: true });
        fs.writeFileSync(STICKER_SOURCES_FILE, JSON.stringify(list, null, 2), 'utf8');
    } catch (_) {}
}

const STICKER_EXT_RE = /\.(webp|mp4|webm|mov|ogg|mp3|m4a|wav)$/i;

function getStickerKindFromExt(ext) {
    const e = String(ext || '').toLowerCase().replace(/^\./, '');
    if (e === 'mp4' || e === 'webm' || e === 'mov') return 'video';
    if (e === 'ogg' || e === 'mp3' || e === 'm4a' || e === 'wav') return 'audio';
    return 'sticker';
}

function detectMediaExtFromBuffer(buf, fallback = 'webp') {
    if (!Buffer.isBuffer(buf) || buf.length < 12) return fallback;
    if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'webp';
    if (buf.slice(4, 8).toString('ascii') === 'ftyp') return 'mp4';
    if (buf.slice(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return 'webm';
    if (buf.slice(0, 4).toString('ascii') === 'OggS') return 'ogg';
    if (buf.slice(0, 3).toString('ascii') === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return 'mp3';
    if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WAVE') return 'wav';
    return fallback;
}

function parseStickerNumber(fileName) {
    const m = String(fileName || '').match(/^sr_(\d+)_/i);
    return m ? parseInt(m[1], 10) : Number.MAX_SAFE_INTEGER;
}

function rebuildStickerHashes() {
    const cryptoMod = require('crypto');
    const set = new Set();
    try {
        ensureStickersDir();
        const files = fs.readdirSync(STICKERS_DIR).filter((n) => STICKER_EXT_RE.test(n));
        for (const n of files) {
            try {
                const buf = fs.readFileSync(path.join(STICKERS_DIR, n));
                set.add(cryptoMod.createHash('sha256').update(buf).digest('hex'));
            } catch (_) {}
        }
        saveStickerHashes(set);
    } catch (_) {}
    return set;
}

function saveUniqueStickerBuffer(buf, sourceMeta = '', extOverride = '') {
    try {
        if (!Buffer.isBuffer(buf) || buf.length < 100) return { saved: false, reason: 'invalid' };
        if (!ensureStickersDir()) return { saved: false, reason: 'stickers folder create failed' };
        const cryptoMod = require('crypto');
        const hash = cryptoMod.createHash('sha256').update(buf).digest('hex');
        const hashes = loadStickerHashes();
        if (hashes.has(hash)) return { saved: false, duplicate: true, hash };

        const cleanExt = String(extOverride || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const allowedExts = new Set(['webp', 'mp4', 'webm', 'mov', 'ogg', 'mp3', 'm4a', 'wav']);
        const ext = allowedExts.has(cleanExt) ? cleanExt : detectMediaExtFromBuffer(buf, 'webp');

        const existing = fs.readdirSync(STICKERS_DIR).filter((n) => STICKER_EXT_RE.test(n));
        let maxNum = 0;
        for (const n of existing) {
            const num = parseStickerNumber(n);
            if (num !== Number.MAX_SAFE_INTEGER && num > maxNum) maxNum = num;
        }
        const nextNum = maxNum + 1;
        const fileName = `sr_${nextNum}_${hash.slice(0, 8)}.${ext}`;
        fs.writeFileSync(path.join(STICKERS_DIR, fileName), buf);
        hashes.add(hash);
        saveStickerHashes(hashes);

        const info = listSavedStickers();
        const indexNum = Math.max(1, info.files.indexOf(fileName) + 1);
        console.log(`[STICKER-VAULT] Saved unique ${getStickerKindFromExt(ext)} ${fileName} (cmd: .sr${indexNum}, total: ${info.total}) from ${sourceMeta || 'chat'}`);
        return {
            saved: true,
            fileName,
            ext,
            kind: getStickerKindFromExt(ext),
            index: indexNum,
            command: `.sr${indexNum}`,
            total: info.total,
            commandRange: info.commandRange,
            hash
        };
    } catch (e) {
        return { saved: false, reason: e?.message || 'save error' };
    }
}

function listSavedStickers() {
    try {
        ensureStickersDir();
        const files = fs.readdirSync(STICKERS_DIR)
            .filter((n) => STICKER_EXT_RE.test(n))
            .sort((a, b) => {
                const na = parseStickerNumber(a);
                const nb = parseStickerNumber(b);
                if (na !== nb) return na - nb;
                return a.localeCompare(b);
            });
        const items = files.map((name, idx) => {
            const ext = (path.extname(name) || '.webp').slice(1).toLowerCase();
            let size = 0;
            try { size = fs.statSync(path.join(STICKERS_DIR, name)).size; } catch (_) {}
            return {
                name,
                index: idx + 1,
                command: `.sr${idx + 1}`,
                ext,
                kind: getStickerKindFromExt(ext),
                size
            };
        });
        const total = files.length;
        const commandRange = total === 0 ? 'None yet' : (total === 1 ? '.sr1' : `.sr1 – .sr${total}`);
        return { dir: STICKERS_DIR, folderName: 'stickers', total, commandRange, files, items };
    } catch (_) {
        return { dir: STICKERS_DIR, folderName: 'stickers', total: 0, commandRange: 'None yet', files: [], items: [] };
    }
}

function deleteSavedSticker(target) {
    try {
        ensureStickersDir();
        if (target === '__ALL__') {
            const files = fs.readdirSync(STICKERS_DIR).filter((n) => STICKER_EXT_RE.test(n));
            let removed = 0;
            for (const n of files) {
                try { fs.unlinkSync(path.join(STICKERS_DIR, n)); removed++; } catch (_) {}
            }
            saveStickerHashes(new Set());
            const info = listSavedStickers();
            return { ok: true, removed, total: info.total, commandRange: info.commandRange };
        }
        const safeName = path.basename(String(target || ''));
        if (!safeName || !STICKER_EXT_RE.test(safeName)) {
            return { ok: false, error: 'Invalid sticker filename' };
        }
        const full = path.join(STICKERS_DIR, safeName);
        if (!fs.existsSync(full)) {
            return { ok: false, error: 'File not found' };
        }
        fs.unlinkSync(full);
        rebuildStickerHashes();
        const info = listSavedStickers();
        return { ok: true, deleted: safeName, total: info.total, commandRange: info.commandRange };
    } catch (e) {
        return { ok: false, error: e?.message || 'Delete failed' };
    }
}

function parseChannelCode(urlOrCode) {
    const raw = String(urlOrCode || '').trim().split(/[?&#]/)[0].replace(/\/+$/, '');
    const m = raw.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i);
    if (m) return m[1];
    if (/^[A-Za-z0-9_-]{12,45}$/.test(raw) && !raw.includes('@') && !raw.includes('/')) return raw;
    return '';
}

function decodeBinaryNodeStrings(node, out = [], seen = new Set()) {
    if (!node) return out;
    if (typeof node === 'string') {
        out.push(node);
        return out;
    }
    if (Buffer.isBuffer(node) || node instanceof Uint8Array) {
        try { out.push(Buffer.from(node).toString('utf8')); } catch (_) {}
        return out;
    }
    if (typeof node !== 'object') return out;
    if (seen.has(node)) return out;
    seen.add(node);
    if (Array.isArray(node)) {
        for (const item of node) decodeBinaryNodeStrings(item, out, seen);
        return out;
    }
    for (const k of Object.keys(node)) {
        const v = node[k];
        if (typeof v === 'string') out.push(v);
        else decodeBinaryNodeStrings(v, out, seen);
    }
    return out;
}

function extractNewsletterIdAndName(rawObj) {
    const textBlob = decodeBinaryNodeStrings(rawObj).join('\n');
    const normalized = textBlob
        .replace(/\\u0040/gi, '@')
        .replace(/%40/gi, '@');
    const mJid = normalized.match(/(\d{10,25}@newsletter)/i);
    let name = '';
    const mName = normalized.match(/"name"\s*:\s*\{\s*"text"\s*:\s*"([^"]+)"/)
        || normalized.match(/"name"\s*:\s*"([^"]+)"/);
    if (mName && mName[1]) name = mName[1].trim();
    return { id: mJid ? mJid[1] : '', name };
}

function getConnectedSessionsForChannel() {
    return SessionManager.getAllSessions().filter((s) => {
        if (!s?.sock) return false;
        const st = String(s.connectionStatus || '').toLowerCase();
        return st === 'open' || st === 'connected' || Boolean(s.sock?.user?.id);
    });
}

async function resolveChannelMeta(sock, rawInput) {
    const raw = String(rawInput || '').trim();
    if (raw.includes('@newsletter')) {
        return { id: raw.split(/[?&#\s]/)[0], name: '' };
    }
    const code = parseChannelCode(raw);
    if (!code) return { id: '', name: '' };

    // 1) Baileys newsletterMetadata helper (both lowercase & uppercase)
    if (typeof sock?.newsletterMetadata === 'function') {
        for (const mode of ['invite', 'INVITE']) {
            try {
                const meta = await sock.newsletterMetadata(mode, code);
                const id = meta?.id || meta?.jid || meta?.thread_metadata?.id || meta?.result?.id || '';
                const name = meta?.name || meta?.thread_metadata?.name?.text || meta?.result?.name || '';
                if (id && String(id).includes('@newsletter')) return { id: String(id), name };
                const extracted = extractNewsletterIdAndName(meta);
                if (extracted.id) return { id: extracted.id, name: name || extracted.name };
            } catch (_) {}
        }
    }

    // 2) Raw WhatsApp newsletter IQ query (with Buffer-safe decoding)
    if (typeof sock?.query === 'function') {
        for (const toAddr of ['@s.whatsapp.net', 's.whatsapp.net']) {
            try {
                const tagId = typeof sock.generateMessageTag === 'function' ? sock.generateMessageTag() : String(Date.now());
                const iqRes = await sock.query({
                    tag: 'iq',
                    attrs: { id: tagId, type: 'get', xmlns: 'newsletter', to: toAddr },
                    content: [{ tag: 'metadata', attrs: { key: code, type: 'invite' } }]
                });
                const extracted = extractNewsletterIdAndName(iqRes);
                if (extracted.id) return extracted;
            } catch (_) {}
        }

        // 3) Raw w:mex GraphQL metadata query (xwa2_newsletter_metadata) — multiple known query_ids
        const queryIds = ['6620195908089573', '6563316087068696'];
        for (const qid of queryIds) {
            for (const toAddr of ['@s.whatsapp.net', 's.whatsapp.net']) {
                try {
                    const tagId = typeof sock.generateMessageTag === 'function' ? sock.generateMessageTag() : String(Date.now());
                    const payload = {
                        variables: {
                            input: { key: code, type: 'INVITE', view_role: 'GUEST' },
                            fetch_viewer_metadata: true,
                            fetch_full_image: false,
                            fetch_creation_time: false
                        }
                    };
                    const mexRes = await sock.query({
                        tag: 'iq',
                        attrs: { id: tagId, type: 'get', xmlns: 'w:mex', to: toAddr },
                        content: [{
                            tag: 'query',
                            attrs: { query_id: qid },
                            content: Buffer.from(JSON.stringify(payload), 'utf8')
                        }]
                    });
                    const extracted = extractNewsletterIdAndName(mexRes);
                    if (extracted.id) return extracted;
                } catch (_) {}
            }
        }
    }

    // 4) Public webpage scrape fallback (https://whatsapp.com/channel/<code>)
    try {
        const axiosMod = require('axios');
        const page = await axiosMod.get(`https://whatsapp.com/channel/${encodeURIComponent(code)}`, {
            timeout: 12000,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                'Accept-Language': 'en-US,en;q=0.9'
            }
        });
        const html = String(page.data || '').replace(/\\u0040/gi, '@').replace(/%40/gi, '@');
        const mJid = html.match(/(\d{10,25}@newsletter)/i);
        const titleM = html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i);
        const name = titleM ? titleM[1].replace(/\s*\|\s*WhatsApp.*$/i, '').trim() : '';
        if (mJid) return { id: mJid[1], name };
        return { id: '', name, code };
    } catch (_) {}

    return { id: '', name: '', code };
}

async function followSingleSession(sock, jid) {
    let lastErr = null;
    if (typeof sock?.newsletterFollow === 'function') {
        try {
            await sock.newsletterFollow(jid);
            return true;
        } catch (e) { lastErr = e; }
    }
    if (typeof sock?.newsletterMsg === 'function') {
        try {
            await sock.newsletterMsg(jid, { type: 'FOLLOW' });
            return true;
        } catch (e) { lastErr = e; }
    }
    if (typeof sock?.query === 'function') {
        try {
            const tagId = typeof sock.generateMessageTag === 'function' ? sock.generateMessageTag() : String(Date.now());
            const payload = { variables: { newsletter_id: jid } };
            await sock.query({
                tag: 'iq',
                attrs: { id: tagId, type: 'get', xmlns: 'w:mex', to: '@s.whatsapp.net' },
                content: [{
                    tag: 'query',
                    attrs: { query_id: '7871414976211147' },
                    content: Buffer.from(JSON.stringify(payload), 'utf8')
                }]
            });
            return true;
        } catch (e) { lastErr = e; }
    }
    if (lastErr) throw lastErr;
    throw new Error('newsletterFollow / newsletterMsg not supported by this Baileys socket');
}

async function followChannelAllSessions(inputUrl) {
    const raw = String(inputUrl || '').trim();
    const isDirectJid = raw.includes('@newsletter');
    const code = parseChannelCode(raw);
    if (!isDirectJid && !code) {
        throw new Error('Valid WhatsApp Channel link ya @newsletter JID dein.');
    }
    const sessions = getConnectedSessionsForChannel();
    if (!sessions.length) throw new Error('Koi active/connected WhatsApp session nahi mili.');

    const results = [];
    let channelId = isDirectJid ? raw.split(/[?&#\s]/)[0] : '';
    let channelName = '';

    for (const s of sessions) {
        const sock = s.sock;
        try {
            if (!channelId) {
                const meta = await resolveChannelMeta(sock, raw);
                if (meta.id) channelId = meta.id;
                if (meta.name) channelName = meta.name;
            }
            if (!channelId) {
                throw new Error('Channel JID resolve nahi hua — link check karein ya direct @newsletter JID paste karein');
            }
            await followSingleSession(sock, channelId);
            results.push({ sessionId: s.id, ok: true });
        } catch (e) {
            results.push({ sessionId: s.id, ok: false, error: e?.message || String(e) });
        }
    }
    const followed = results.filter((r) => r.ok).length;
    const failed = results.filter((r) => !r.ok).length;
    const firstErr = results.find((r) => !r.ok)?.error || '';
    return {
        ok: followed > 0,
        code,
        channelId,
        channelName,
        followed,
        failed,
        error: followed > 0 ? '' : (firstErr || 'Follow failed'),
        results
    };
}

function unwrapStickerMessage(rawMsg) {
    let m = rawMsg?.message || rawMsg;
    for (let i = 0; i < 6 && m && typeof m === 'object'; i++) {
        if (m.stickerMessage) return m.stickerMessage;
        if (m.ephemeralMessage?.message) { m = m.ephemeralMessage.message; continue; }
        if (m.viewOnceMessage?.message) { m = m.viewOnceMessage.message; continue; }
        if (m.viewOnceMessageV2?.message) { m = m.viewOnceMessageV2.message; continue; }
        if (m.deviceSentMessage?.message) { m = m.deviceSentMessage.message; continue; }
        break;
    }
    return null;
}

async function downloadStickerBufferSafe(lib, stk) {
    if (!stk) return null;
    const dlFn = lib?.downloadContentFromMessage;
    if (typeof dlFn === 'function' && stk.mediaKey && stk.directPath) {
        try {
            const stream = await dlFn(stk, 'sticker');
            const chunks = [];
            for await (const ch of stream) chunks.push(ch);
            const buf = Buffer.concat(chunks);
            if (buf.length >= 100) return buf;
        } catch (_) {}
    }
    // Fallback for unencrypted newsletter/channel media URLs (or missing mediaKey)
    const dp = stk.directPath ? (String(stk.directPath).startsWith('/') ? stk.directPath : '/' + stk.directPath) : '';
    const candidates = [
        stk.url || '',
        dp ? `https://mmg.whatsapp.net${dp}` : ''
    ].filter((u) => u && /^https?:\/\//i.test(u));

    const axiosMod = require('axios');
    for (const url of candidates) {
        try {
            const resp = await axiosMod.get(url, {
                responseType: 'arraybuffer',
                timeout: 15000,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
                }
            });
            const buf = Buffer.from(resp.data || []);
            if (buf.length >= 100) return buf;
        } catch (_) {}
    }
    return null;
}

function collectBinaryMessageNodes(node, out = [], seen = new Set()) {
    if (!node || typeof node !== 'object') return out;
    if (seen.has(node)) return out;
    seen.add(node);
    if (Array.isArray(node)) {
        for (const item of node) collectBinaryMessageNodes(item, out, seen);
        return out;
    }
    if (node.tag === 'message') {
        out.push(node);
        return out;
    }
    if (Array.isArray(node.content)) {
        for (const child of node.content) collectBinaryMessageNodes(child, out, seen);
    }
    return out;
}

function decodeChannelMessagesResponse(res, targetJid, baileysLib) {
    if (!res) return [];
    // Case 1: Already an array of message objects
    if (Array.isArray(res)) return res;
    if (Array.isArray(res?.messages)) return res.messages;

    // Case 2: Baileys BinaryNode (iq -> messages -> message -> plaintext)
    const msgNodes = collectBinaryMessageNodes(res);
    if (!msgNodes.length) return [];

    const protoMsg = baileysLib?.proto?.Message || baileysLib?.WAProto?.Message || null;
    const decoded = [];
    for (const mn of msgNodes) {
        const serverId = mn?.attrs?.server_id || mn?.attrs?.id || '';
        const children = Array.isArray(mn.content) ? mn.content : [];
        const ptNode = children.find((c) => c && c.tag === 'plaintext')
            || children.find((c) => c && c.tag === 'message');
        if (!ptNode || !ptNode.content) continue;
        try {
            const rawBytes = Buffer.isBuffer(ptNode.content)
                ? ptNode.content
                : (ptNode.content instanceof Uint8Array ? Buffer.from(ptNode.content) : null);
            if (!rawBytes || !rawBytes.length) continue;
            if (protoMsg && typeof protoMsg.decode === 'function') {
                const msg = protoMsg.decode(rawBytes);
                if (msg) {
                    decoded.push({
                        key: { id: String(serverId || Date.now()), remoteJid: targetJid },
                        serverId: String(serverId || ''),
                        mediatype: ptNode?.attrs?.mediatype || '',
                        message: msg
                    });
                }
            }
        } catch (_) {}
    }
    return decoded;
}

async function fetchChannelMessagesFlexible(sock, targetJid, count = 100, inviteCode = '', baileysLib = null) {
    if (!baileysLib) {
        try { baileysLib = await ensureBaileysLoaded(); } catch (_) {
            try { baileysLib = require('@whiskeysockets/baileys'); } catch (__) {}
        }
    }
    const attempts = [];
    if (typeof sock?.newsletterFetchMessages === 'function') {
        attempts.push({ name: 'helper:jid', fn: () => sock.newsletterFetchMessages('jid', targetJid, count) });
        attempts.push({ name: 'helper:direct', fn: () => sock.newsletterFetchMessages(targetJid, count) });
        if (inviteCode) {
            attempts.push({ name: 'helper:invite', fn: () => sock.newsletterFetchMessages('invite', inviteCode, count) });
        }
    }
    if (typeof sock?.query === 'function') {
        for (const toAddr of ['@s.whatsapp.net', 's.whatsapp.net']) {
            attempts.push({
                name: `iq:jid:${toAddr}`,
                fn: () => {
                    const tagId = typeof sock.generateMessageTag === 'function' ? sock.generateMessageTag() : String(Date.now());
                    return sock.query({
                        tag: 'iq',
                        attrs: { id: tagId, type: 'get', xmlns: 'newsletter', to: toAddr },
                        content: [{ tag: 'messages', attrs: { count: String(count), type: 'jid', jid: targetJid } }]
                    });
                }
            });
            if (inviteCode) {
                attempts.push({
                    name: `iq:invite:${toAddr}`,
                    fn: () => {
                        const tagId = typeof sock.generateMessageTag === 'function' ? sock.generateMessageTag() : String(Date.now());
                        return sock.query({
                            tag: 'iq',
                            attrs: { id: tagId, type: 'get', xmlns: 'newsletter', to: toAddr },
                            content: [{ tag: 'messages', attrs: { count: String(count), type: 'invite', key: inviteCode } }]
                        });
                    }
                });
            }
        }
    }

    const errors = [];
    let bestList = [];
    let usedMethod = '';
    for (const att of attempts) {
        try {
            const res = await att.fn();
            const parsed = decodeChannelMessagesResponse(res, targetJid, baileysLib);
            if (parsed.length > bestList.length) {
                bestList = parsed;
                usedMethod = att.name;
            }
            if (bestList.length > 0) break;
            errors.push(`${att.name}:empty`);
        } catch (e) {
            errors.push(`${att.name}:${e?.message || e}`);
        }
    }

    // Try fetching older pages using `before` cursor if we got a full page
    if (bestList.length >= 20 && typeof sock?.query === 'function') {
        const seenIds = new Set(bestList.map((m) => String(m?.serverId || m?.key?.id || '')));
        let cursor = bestList
            .map((m) => parseInt(m?.serverId || m?.key?.id || '0', 10))
            .filter((n) => Number.isFinite(n) && n > 0)
            .sort((a, b) => a - b)[0];
        for (let page = 0; page < 4 && cursor; page++) {
            try {
                const tagId = typeof sock.generateMessageTag === 'function' ? sock.generateMessageTag() : String(Date.now());
                const res = await sock.query({
                    tag: 'iq',
                    attrs: { id: tagId, type: 'get', xmlns: 'newsletter', to: '@s.whatsapp.net' },
                    content: [{ tag: 'messages', attrs: { count: '100', type: 'jid', jid: targetJid, before: String(cursor) } }]
                });
                const more = decodeChannelMessagesResponse(res, targetJid, baileysLib);
                let added = 0;
                let nextMin = cursor;
                for (const m of more) {
                    const idStr = String(m?.serverId || m?.key?.id || '');
                    const idNum = parseInt(idStr, 10);
                    if (Number.isFinite(idNum) && idNum > 0 && idNum < nextMin) nextMin = idNum;
                    if (!idStr || !seenIds.has(idStr)) {
                        if (idStr) seenIds.add(idStr);
                        bestList.push(m);
                        added++;
                    }
                }
                if (added === 0 || nextMin >= cursor) break;
                cursor = nextMin;
            } catch (_) { break; }
        }
    }

    if (!bestList.length) {
        console.warn(`[STICKER-VAULT] 0 channel messages fetched for ${targetJid}. Attempts: ${errors.join(' | ')}`);
    } else {
        console.log(`[STICKER-VAULT] Fetched ${bestList.length} channel messages via ${usedMethod} for ${targetJid}`);
    }
    return bestList;
}

function isWebpBuffer(buf) {
    return Buffer.isBuffer(buf)
        && buf.length >= 12
        && buf.slice(0, 4).toString('ascii') === 'RIFF'
        && buf.slice(8, 12).toString('ascii') === 'WEBP';
}

function isWebsiteStickerUrl(rawUrl) {
    const raw = String(rawUrl || '').trim();
    if (!/^https?:\/\//i.test(raw)) return false;
    if (/whatsapp\.com\/channel\//i.test(raw)) return false;
    if (/chat\.whatsapp\.com\//i.test(raw)) return false;
    if (raw.includes('@newsletter') || raw.includes('@g.us')) return false;
    return true;
}

function convertBufferToStickerWebp(inputBuf, extHint = 'png') {
    return new Promise((resolve) => {
        if (!Buffer.isBuffer(inputBuf) || inputBuf.length < 100) return resolve(null);
        if (isWebpBuffer(inputBuf)) return resolve(inputBuf);
        let ffmpegPath = 'ffmpeg';
        try {
            const ffStatic = require('ffmpeg-static');
            if (ffStatic) ffmpegPath = ffStatic;
        } catch (_) {}

        const osMod = require('os');
        const cpMod = require('child_process');
        const uid = `stk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const safeExt = /^[a-z0-9]{2,5}$/i.test(extHint) ? extHint.toLowerCase() : 'png';
        const inPath = path.join(osMod.tmpdir(), `${uid}.${safeExt}`);
        const outPath = path.join(osMod.tmpdir(), `${uid}.webp`);
        const cleanup = () => {
            try { if (fs.existsSync(inPath)) fs.unlinkSync(inPath); } catch (_) {}
            try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch (_) {}
        };

        try {
            fs.writeFileSync(inPath, inputBuf);
        } catch (_) {
            cleanup();
            return resolve(null);
        }

        const isAnimated = safeExt === 'gif';
        const args = [
            '-y',
            '-i', inPath,
            '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000',
            '-vcodec', 'libwebp',
            '-lossless', '0',
            '-q:v', '75',
            '-preset', 'default',
            ...(isAnimated ? ['-loop', '0', '-t', '6'] : ['-frames:v', '1']),
            '-an',
            outPath
        ];

        try {
            const proc = cpMod.spawn(ffmpegPath, args, { stdio: 'ignore' });
            const timer = setTimeout(() => {
                try { proc.kill('SIGKILL'); } catch (_) {}
                cleanup();
                resolve(null);
            }, 20000);
            proc.on('error', () => {
                clearTimeout(timer);
                cleanup();
                resolve(null);
            });
            proc.on('close', (code) => {
                clearTimeout(timer);
                if (code === 0 && fs.existsSync(outPath)) {
                    try {
                        const webp = fs.readFileSync(outPath);
                        cleanup();
                        return resolve(isWebpBuffer(webp) ? webp : null);
                    } catch (_) {}
                }
                cleanup();
                resolve(null);
            });
        } catch (_) {
            cleanup();
            resolve(null);
        }
    });
}

function extractStickerUrlsFromHtml(html, baseUrl) {
    const out = new Set();
    const text = String(html || '');
    const addCandidate = (rawCandidate) => {
        if (!rawCandidate) return;
        let clean = String(rawCandidate)
            .replace(/&amp;/gi, '&')
            .replace(/\\u002F/gi, '/')
            .replace(/\\\//g, '/')
            .trim()
            .replace(/^['"]|['"]$/g, '');
        if (!clean || clean.startsWith('data:') || clean.startsWith('blob:')) return;
        if (/(\.svg|\.ico|favicon|sprite|spacer|pixel|tracking|avatar|logo)/i.test(clean)) return;
        let abs = '';
        try {
            abs = new URL(clean, baseUrl).href;
        } catch (_) { return; }
        if (!/^https?:\/\//i.test(abs)) return;
        if (/\.(mp4|webm|mov|webp|png|jpe?g|gif|ogg|mp3)(\?|#|$)/i.test(abs) || /sticker|emoji|tenor|giphy/i.test(abs)) {
            out.add(abs);
        }
    };

    // Match <video>, <source>, <img> attributes including poster, src, data-src, etc.
    const attrRe = /(?:data-video|data-src|data-original|data-lazy-src|data-url|src)\s*=\s*["']([^"']+)["']/gi;
    let m;
    while ((m = attrRe.exec(text)) !== null) addCandidate(m[1]);

    const srcsetRe = /srcset\s*=\s*["']([^"']+)["']/gi;
    while ((m = srcsetRe.exec(text)) !== null) {
        const parts = m[1].split(',');
        const last = parts[parts.length - 1] || '';
        const urlPart = last.trim().split(/\s+/)[0];
        if (urlPart) addCandidate(urlPart);
    }

    // Match direct video/audio/sticker URLs embedded in inline JSON or scripts
    const directRe = /https?:\\?\/\\?\/[^"'\s<>)]+\.(?:mp4|webm|mov|webp|png|jpe?g|gif|ogg|mp3)(?:\?[^"'\s<>)]*)?/gi;
    while ((m = directRe.exec(text)) !== null) addCandidate(m[0]);

    // Prioritize video-with-sound (.mp4/.webm/.mov) and .webp first!
    const score = (u) => {
        if (/\.(mp4|webm|mov)(\?|#|$)/i.test(u)) return 0;
        if (/\.(ogg|mp3)(\?|#|$)/i.test(u)) return 1;
        if (/\.webp(\?|#|$)/i.test(u)) return 2;
        if (/\.gif(\?|#|$)/i.test(u)) return 3;
        return 4;
    };
    const list = Array.from(out);
    list.sort((a, b) => score(a) - score(b));
    return list;
}

async function uploadStickerBuffer(buf, originalName = '', mime = '') {
    try {
        if (!Buffer.isBuffer(buf) || buf.length < 100) return { saved: false, reason: 'invalid file' };
        const extFromName = (path.extname(String(originalName || '')).slice(1) || '').toLowerCase();
        const m = String(mime || '').toLowerCase();

        // Keep video & audio stickers AS-IS with sound intact!
        if (['mp4', 'webm', 'mov', 'ogg', 'mp3', 'm4a', 'wav'].includes(extFromName) || m.startsWith('video/') || m.startsWith('audio/')) {
            let ext = extFromName;
            if (!['mp4', 'webm', 'mov', 'ogg', 'mp3', 'm4a', 'wav'].includes(ext)) {
                if (m.includes('webm')) ext = 'webm';
                else if (m.includes('ogg')) ext = 'ogg';
                else if (m.includes('mpeg') || m.includes('mp3')) ext = 'mp3';
                else if (m.includes('wav')) ext = 'wav';
                else if (m.includes('m4a') || m.includes('mp4')) ext = m.startsWith('audio/') ? 'm4a' : 'mp4';
                else ext = detectMediaExtFromBuffer(buf, m.startsWith('audio/') ? 'mp3' : 'mp4');
            }
            return saveUniqueStickerBuffer(buf, `upload:${originalName || ext}`, ext);
        }

        // Keep WebP as-is (preserves animation too!)
        if (isWebpBuffer(buf) || extFromName === 'webp' || m.includes('webp')) {
            return saveUniqueStickerBuffer(buf, `upload:${originalName || 'sticker.webp'}`, 'webp');
        }

        // Convert PNG/JPG/GIF to WebP (keeps GIF animation!)
        let convExt = 'png';
        if (extFromName === 'gif' || m.includes('gif')) convExt = 'gif';
        else if (['jpg', 'jpeg'].includes(extFromName) || m.includes('jpeg')) convExt = 'jpg';
        const webp = await convertBufferToStickerWebp(buf, convExt);
        if (!webp) return { saved: false, reason: 'webp conversion failed' };
        return saveUniqueStickerBuffer(webp, `upload:${originalName || 'sticker'}`, 'webp');
    } catch (e) {
        return { saved: false, reason: e?.message || 'upload error' };
    }
}

async function importStickersFromWebsite(rawUrl) {
    ensureStickersDir();
    const axiosMod = require('axios');
    const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,video/mp4,video/webm,audio/*,image/webp,image/*,*/*;q=0.8'
    };

    const MAX_STICKERS_PER_RUN = 80;
    let scanned = 0;
    let foundStickers = 0;
    let newlySaved = 0;
    let newlyVideos = 0;
    let duplicates = 0;
    let failedDownloads = 0;
    let note = '';
    let label = rawUrl;

    try {
        const parsed = new URL(rawUrl);
        label = parsed.hostname + (parsed.pathname && parsed.pathname !== '/' ? parsed.pathname.slice(0, 28) : '');
    } catch (_) {}

    const saveOneMedia = async (mediaUrl, knownBuf = null, knownContentType = '') => {
        let buf = knownBuf;
        let ctype = String(knownContentType || '').toLowerCase();
        if (!buf) {
            const resp = await axiosMod.get(mediaUrl, {
                responseType: 'arraybuffer',
                timeout: 20000,
                maxContentLength: 15 * 1024 * 1024,
                headers
            });
            buf = Buffer.from(resp.data || []);
            ctype = String(resp.headers?.['content-type'] || '').toLowerCase();
        }
        if (!Buffer.isBuffer(buf) || buf.length < 1500) return { saved: false, skipped: true };

        // Preserve VIDEO/SOUND stickers (.mp4/.webm/.mov) and AUDIO (.ogg/.mp3/.wav/.m4a) WITHOUT stripping sound!
        const isVideo = ctype.startsWith('video/') || /\.(mp4|webm|mov)(\?|#|$)/i.test(mediaUrl);
        const isAudio = ctype.startsWith('audio/') || /\.(ogg|mp3|m4a|wav)(\?|#|$)/i.test(mediaUrl);
        if (isVideo || isAudio) {
            let ext = isAudio ? 'mp3' : 'mp4';
            if (ctype.includes('webm') || /\.webm(\?|#|$)/i.test(mediaUrl)) ext = 'webm';
            else if (ctype.includes('mov') || /\.mov(\?|#|$)/i.test(mediaUrl)) ext = 'mov';
            else if (ctype.includes('ogg') || /\.ogg(\?|#|$)/i.test(mediaUrl)) ext = 'ogg';
            else if (ctype.includes('wav') || /\.wav(\?|#|$)/i.test(mediaUrl)) ext = 'wav';
            else if (/\.m4a(\?|#|$)/i.test(mediaUrl)) ext = 'm4a';
            else ext = detectMediaExtFromBuffer(buf, ext);
            return saveUniqueStickerBuffer(buf, rawUrl, ext);
        }

        // Preserve WebP directly (keeps animated WebP intact!)
        if (isWebpBuffer(buf)) {
            return saveUniqueStickerBuffer(buf, rawUrl, 'webp');
        }

        // Convert PNG/JPG/GIF to WebP (GIF stays animated!)
        let ext = 'png';
        if (ctype.includes('gif') || /\.gif(\?|#|$)/i.test(mediaUrl)) ext = 'gif';
        else if (ctype.includes('jpeg') || ctype.includes('jpg') || /\.jpe?g(\?|#|$)/i.test(mediaUrl)) ext = 'jpg';
        const converted = await convertBufferToStickerWebp(buf, ext);
        if (!converted) return { saved: false, failed: true };
        return saveUniqueStickerBuffer(converted, rawUrl, 'webp');
    };

    const headResp = await axiosMod.get(rawUrl, {
        responseType: 'arraybuffer',
        timeout: 20000,
        maxContentLength: 18 * 1024 * 1024,
        headers
    });
    const contentType = String(headResp.headers?.['content-type'] || '').toLowerCase();
    const bodyBuf = Buffer.from(headResp.data || []);

    const isDirectMedia = contentType.startsWith('image/')
        || contentType.startsWith('video/')
        || contentType.startsWith('audio/')
        || isWebpBuffer(bodyBuf)
        || /\.(mp4|webm|mov|webp|png|jpe?g|gif|ogg|mp3)(\?|#|$)/i.test(rawUrl);

    if (isDirectMedia) {
        scanned = 1;
        foundStickers = 1;
        try {
            const saved = await saveOneMedia(rawUrl, bodyBuf, contentType);
            if (saved?.saved) {
                newlySaved++;
                if (saved.kind === 'video' || saved.kind === 'audio') newlyVideos++;
            } else if (saved?.duplicate) duplicates++;
            else failedDownloads++;
        } catch (_) {
            failedDownloads++;
        }
    } else {
        const html = bodyBuf.toString('utf8');
        const titleM = html.match(/<title[^>]*>([^<]{1,80})<\/title>/i);
        if (titleM && titleM[1]) label = titleM[1].replace(/\s+/g, ' ').trim();

        const candidates = extractStickerUrlsFromHtml(html, rawUrl).slice(0, MAX_STICKERS_PER_RUN);
        scanned = candidates.length;
        for (const mediaUrl of candidates) {
            try {
                const saved = await saveOneMedia(mediaUrl);
                if (saved?.skipped) continue;
                foundStickers++;
                if (saved?.saved) {
                    newlySaved++;
                    if (saved.kind === 'video' || saved.kind === 'audio') newlyVideos++;
                } else if (saved?.duplicate) duplicates++;
                else failedDownloads++;
            } catch (_) {
                failedDownloads++;
            }
        }
    }

    const sources = getStickerSources();
    if (!sources.some((x) => x.raw === rawUrl || x.jid === rawUrl)) {
        sources.push({ jid: rawUrl, raw: rawUrl, label, kind: 'website', addedAt: new Date().toISOString() });
        saveStickerSources(sources);
    }

    if (newlySaved > 0) {
        note = `Website se ${newlySaved} naye item(s) save hue`
            + (newlyVideos ? ` (${newlyVideos} video/sound wale 🔊)` : '')
            + (duplicates ? ` | ${duplicates} duplicate skip` : '')
            + (failedDownloads ? ` | ${failedDownloads} fail` : '') + '!';
    } else if (duplicates > 0) {
        note = `Website ke sab ${duplicates} item(s) pehle se stickers/ folder mein saved hain (duplicates skip hue).`;
    } else if (scanned === 0) {
        note = 'Is webpage par koi direct sticker/video/audio URL nahi mila (JS-loaded site ho sakti hai — direct .mp4/.webp link ya Upload button use karein).';
    } else {
        note = `${scanned} link(s) check hue lekin koi naya valid item save nahi ho saka` + (failedDownloads ? ` (${failedDownloads} download/convert fail)` : '.');
    }

    const vaultInfo = listSavedStickers();
    return {
        ok: true,
        resolved: true,
        source: { jid: rawUrl, label, kind: 'website' },
        scanned,
        foundStickers,
        newlySaved,
        newlyVideos,
        duplicates,
        failedDownloads,
        totalSaved: vaultInfo.total,
        commandRange: vaultInfo.commandRange,
        folderName: vaultInfo.folderName,
        error: '',
        note,
        sources
    };
}

async function setStickerSourceAndFetch(inputUrl) {
    ensureStickersDir();
    const raw = String(inputUrl || '').trim();
    if (!raw) throw new Error('Channel link, Group JID/link ya Website sticker URL dein.');
    if (isWebsiteStickerUrl(raw)) {
        return await importStickersFromWebsite(raw);
    }
    const sessions = getConnectedSessionsForChannel();
    const sock = sessions[0]?.sock || null;

    let targetJid = '';
    let label = raw;
    let kind = 'group';
    let newlySaved = 0;
    let duplicates = 0;
    let foundStickers = 0;
    let scanned = 0;
    let failedDownloads = 0;
    let note = '';

    const chanCode = parseChannelCode(raw);
    const grpMatch = raw.match(/chat\.whatsapp\.com\/([A-Za-z0-9_-]+)/i);

    if (raw.includes('@newsletter') || chanCode) {
        kind = 'channel';
        for (const s of sessions) {
            if (!s?.sock) continue;
            const meta = await resolveChannelMeta(s.sock, raw);
            if (meta.id) {
                targetJid = meta.id;
                label = meta.name || label;
                await followSingleSession(s.sock, targetJid).catch(() => {});
                break;
            }
            if (meta.name && label === raw) label = meta.name;
        }
        if (!targetJid) targetJid = raw.includes('@newsletter') ? raw.split(/[?&#\s]/)[0] : `channel_code:${chanCode}`;
    } else if (grpMatch) {
        kind = 'group';
        if (sock && typeof sock.groupGetInviteInfo === 'function') {
            try {
                const info = await sock.groupGetInviteInfo(grpMatch[1]);
                targetJid = info?.id || '';
                label = info?.subject || raw;
            } catch (_) {}
        }
        if (!targetJid && sock && typeof sock.groupAcceptInvite === 'function') {
            try {
                const gid = await sock.groupAcceptInvite(grpMatch[1]);
                if (gid) targetJid = gid;
            } catch (_) {}
        }
        if (!targetJid) targetJid = `group_code:${grpMatch[1]}`;
    } else {
        targetJid = raw.split(/[?&#\s]/)[0];
        kind = targetJid.endsWith('@newsletter') ? 'channel' : 'group';
    }

    const resolved = targetJid.endsWith('@newsletter') || targetJid.endsWith('@g.us');

    // Add OR upgrade existing placeholder entry (e.g. channel_code: -> real @newsletter JID)
    const sources = getStickerSources();
    const existingIdx = sources.findIndex((x) =>
        (x.raw && x.raw === raw) || (x.jid && x.jid === targetJid)
    );
    if (existingIdx >= 0) {
        const prev = sources[existingIdx];
        const prevUnresolved = String(prev.jid || '').startsWith('channel_code:') || String(prev.jid || '').startsWith('group_code:');
        if (resolved && prevUnresolved) {
            sources[existingIdx] = {
                ...prev,
                jid: targetJid,
                label: label || prev.label || raw,
                kind,
                updatedAt: new Date().toISOString()
            };
            saveStickerSources(sources);
        } else if (label && label !== raw && prev.label === raw) {
            sources[existingIdx] = { ...prev, label };
            saveStickerSources(sources);
        }
    } else {
        sources.push({ jid: targetJid, raw, label, kind, addedAt: new Date().toISOString() });
        saveStickerSources(sources);
    }

    // Fetch existing posted stickers from channel (supports BinaryNode + plaintext protobuf decoding + pagination)
    if (kind === 'channel' && sock && targetJid.endsWith('@newsletter')) {
        let baileysLib = null;
        try { baileysLib = await ensureBaileysLoaded(); } catch (_) {
            try { baileysLib = require('@whiskeysockets/baileys'); } catch (__) {}
        }
        const msgs = await fetchChannelMessagesFlexible(sock, targetJid, 100, chanCode, baileysLib);
        scanned = msgs.length;
        if (msgs.length) {
            for (const hm of msgs) {
                const stk = unwrapStickerMessage(hm);
                if (!stk) continue;
                foundStickers++;
                try {
                    const buf = await downloadStickerBufferSafe(baileysLib, stk);
                    if (!buf) {
                        failedDownloads++;
                        continue;
                    }
                    const saved = saveUniqueStickerBuffer(buf, targetJid);
                    if (saved.saved) newlySaved++;
                    else if (saved.duplicate) duplicates++;
                } catch (_) {
                    failedDownloads++;
                }
            }
            if (foundStickers === 0) {
                note = `Channel ke ${scanned} messages scan hue lekin koi sticker nahi mila. Naye stickers aate hi stickers/ folder mein auto-save honge.`;
            } else if (newlySaved > 0) {
                note = `${scanned} messages scan hue, ${newlySaved} naye sticker(s) stickers/ folder mein save ho gaye!` + (failedDownloads ? ` (${failedDownloads} download fail)` : '');
            } else if (duplicates > 0) {
                note = `Sab ${duplicates} sticker(s) pehle se stickers/ folder mein saved hain (duplicates skip hue).`;
            } else if (failedDownloads > 0) {
                note = `${foundStickers} sticker(s) mile lekin WhatsApp media download nahi ho saka (${failedDownloads} failed).`;
            }
        } else {
            note = 'Channel JID resolve ho gaya hai, lekin WhatsApp server se purane messages fetch nahi hue (0 returned). Live Logs check karein — naye stickers post hote hi auto-save honge.';
        }
    } else if (kind === 'channel' && !resolved) {
        note = sock
            ? 'Channel JID resolve nahi hua (link check karein ya direct @newsletter JID paste karein).'
            : 'Koi active WhatsApp session connected nahi hai — pehle WhatsApp connect karein.';
    } else if (kind === 'group') {
        note = resolved
            ? 'Group watch list mein add ho gaya hai — is group mein aane wale sab naye unique stickers stickers/ folder mein auto-save honge.'
            : 'Group JID resolve nahi hua — direct @g.us JID ya valid invite link dein.';
    }

    const vaultInfo = listSavedStickers();
    return {
        ok: resolved,
        resolved,
        source: { jid: targetJid, label, kind },
        scanned,
        foundStickers,
        newlySaved,
        duplicates,
        failedDownloads,
        totalSaved: vaultInfo.total,
        commandRange: vaultInfo.commandRange,
        folderName: vaultInfo.folderName,
        error: resolved ? '' : note,
        note,
        sources
    };
}

function isWatchedStickerChat(remoteJid) {
    if (!remoteJid) return false;
    const sources = getStickerSources();
    if (!sources.length) return false;
    const r = String(remoteJid).toLowerCase();
    return sources.some((s) => s.jid && String(s.jid).toLowerCase() === r);
}

global.STICKERS_DIR = STICKERS_DIR;
global.ensureStickersDir = ensureStickersDir;
global.saveUniqueStickerBuffer = saveUniqueStickerBuffer;
global.listSavedStickers = listSavedStickers;
global.getStickerSources = getStickerSources;
global.followChannelAllSessions = followChannelAllSessions;
global.setStickerSourceAndFetch = setStickerSourceAndFetch;
global.deleteSavedSticker = deleteSavedSticker;
global.uploadStickerBuffer = uploadStickerBuffer;
global.STICKER_EXT_RE = STICKER_EXT_RE;
const MAX_DISK_MESSAGES_RETURN = 100;

function extractSimpleMsgInfo(rawMsg) {
    try {
        const m = rawMsg?.message;
        if (!m || typeof m !== 'object') return null;
        let inner = m;
        for (let i = 0; i < 8 && inner && typeof inner === 'object'; i++) {
            if (inner.ephemeralMessage?.message) { inner = inner.ephemeralMessage.message; continue; }
            if (inner.viewOnceMessage?.message) { inner = inner.viewOnceMessage.message; continue; }
            if (inner.viewOnceMessageV2?.message) { inner = inner.viewOnceMessageV2.message; continue; }
            if (inner.viewOnceMessageV2Extension?.message) { inner = inner.viewOnceMessageV2Extension.message; continue; }
            if (inner.deviceSentMessage?.message) { inner = inner.deviceSentMessage.message; continue; }
            if (inner.editedMessage?.message?.protocolMessage?.editedMessage) { inner = inner.editedMessage.message.protocolMessage.editedMessage; continue; }
            if (inner.editedMessage?.message) { inner = inner.editedMessage.message; continue; }
            if (inner.documentWithCaptionMessage?.message) { inner = inner.documentWithCaptionMessage.message; continue; }
            if (inner.futureProofMessage?.message) { inner = inner.futureProofMessage.message; continue; }
            break;
        }
        let type = 'text';
        let text = '';
        let contactName = '';
        let contactPhone = '';
        if (typeof inner.conversation === 'string' && inner.conversation.trim()) {
            text = inner.conversation.trim();
        } else if (inner.extendedTextMessage?.text) {
            text = String(inner.extendedTextMessage.text).trim();
        } else if (inner.contactMessage) {
            type = 'contact';
            contactName = String(inner.contactMessage.displayName || 'Contact');
            const vcard = String(inner.contactMessage.vcard || '');
            const tel = vcard.match(/TEL[^:]*:([^\r\n]+)/i);
            contactPhone = tel ? tel[1].trim() : '';
            text = `Contact: ${contactName}${contactPhone ? ' (' + contactPhone + ')' : ''}`;
        } else if (inner.contactsArrayMessage?.contacts?.length) {
            type = 'contact';
            const names = inner.contactsArrayMessage.contacts.map((c) => c.displayName || 'Contact').slice(0, 5);
            contactName = names.join(', ');
            text = `Contacts: ${contactName}`;
        } else if (inner.imageMessage) {
            type = 'image';
            text = String(inner.imageMessage.caption || '[Image]');
        } else if (inner.videoMessage || inner.ptvMessage) {
            type = 'video';
            text = String((inner.videoMessage || inner.ptvMessage).caption || '[Video]');
        } else if (inner.audioMessage) {
            type = inner.audioMessage.ptt ? 'voice' : 'audio';
            text = inner.audioMessage.ptt ? '[Voice Note]' : '[Audio]';
        } else if (inner.stickerMessage) {
            type = 'sticker';
            text = '[Sticker]';
        } else if (inner.documentMessage) {
            type = 'document';
            text = `[Document: ${inner.documentMessage.fileName || 'file'}]`;
        } else {
            return null;
        }
        if (
            m.viewOnceMessage || m.viewOnceMessageV2 || m.viewOnceMessageV2Extension ||
            inner.imageMessage?.viewOnce || inner.videoMessage?.viewOnce ||
            inner.ptvMessage?.viewOnce || inner.audioMessage?.viewOnce
        ) {
            type = `viewonce_${type}`;
        }
        return { type, text: text.slice(0, 500), contactName, contactPhone };
    } catch (_) {
        return null;
    }
}

const __persistedMsgIds = new Set();
let __persistWriteCount = 0;
function persistMessageToDisk(sessionId, rawMsg, extraMedia = null) {
    try {
        if (!rawMsg?.key?.id || rawMsg.key.remoteJid === 'status@broadcast') return;
        const hasNewMedia = Boolean(extraMedia && extraMedia.mediaUrl);
        const dedupKey = `${String(sessionId || '')}:${String(rawMsg.key.id)}:${hasNewMedia ? 'm' : 't'}`;
        if (__persistedMsgIds.has(dedupKey)) return;
        const info = extractSimpleMsgInfo(rawMsg);
        if (!info) return;
        __persistedMsgIds.add(dedupKey);
        if (__persistedMsgIds.size > 600) {
            const first = __persistedMsgIds.values().next().value;
            __persistedMsgIds.delete(first);
        }
        const rawTs = rawMsg.messageTimestamp;
        const tsNum = typeof rawTs === 'object' && rawTs !== null ? Number(rawTs.low || 0) : Number(rawTs || 0);
        const msgTs = tsNum > 1000000000 ? (tsNum > 1e12 ? tsNum : tsNum * 1000) : Date.now();
        const chatJid = String(rawMsg.key.remoteJid || '');
        const senderJid = String(rawMsg.key.participant || rawMsg.key.remoteJid || '');
        const entry = {
            id: rawMsg.key.id,
            sessionId: String(sessionId || ''),
            chat: chatJid,
            sender: senderJid,
            senderName: String(rawMsg.pushName || rawMsg.verifiedBizName || ''),
            fromMe: Boolean(rawMsg.key.fromMe),
            type: info.type,
            text: info.text,
            contactName: info.contactName || '',
            contactPhone: info.contactPhone || '',
            mediaFile: (extraMedia && extraMedia.mediaFile) ? String(extraMedia.mediaFile) : '',
            mediaUrl: (extraMedia && extraMedia.mediaUrl) ? String(extraMedia.mediaUrl) : '',
            mimetype: (extraMedia && extraMedia.mimetype) ? String(extraMedia.mimetype) : '',
            ts: msgTs
        };
        fs.appendFileSync(MESSAGES_LOG_FILE, JSON.stringify(entry) + '\n', 'utf8');
        // Rotate disk log only every 50 writes and if it exceeds 5 MB (reduces sync I/O latency)
        __persistWriteCount += 1;
        if (__persistWriteCount % 50 === 0) {
            try {
                const st = fs.statSync(MESSAGES_LOG_FILE);
                if (st.size > 5 * 1024 * 1024) {
                    const lines = fs.readFileSync(MESSAGES_LOG_FILE, 'utf8').trim().split('\n');
                    const kept = lines.slice(-2000);
                    fs.writeFileSync(MESSAGES_LOG_FILE, kept.join('\n') + '\n', 'utf8');
                }
            } catch (_) {}
        }
    } catch (_) {}
}

function saveChatMediaTrimSafe() {
    try {
        if (!fs.existsSync(CHAT_MEDIA_DIR)) return;
        const files = fs.readdirSync(CHAT_MEDIA_DIR).map((name) => {
            const full = path.join(CHAT_MEDIA_DIR, name);
            try { return { full, mtime: fs.statSync(full).mtimeMs }; } catch (_) { return null; }
        }).filter(Boolean).sort((a, b) => b.mtime - a.mtime);
        if (files.length > 350) {
            for (const f of files.slice(350)) {
                try { fs.unlinkSync(f.full); } catch (_) {}
            }
        }
    } catch (_) {}
}

function unwrapChatMediaNode(rawMsg) {
    let m = rawMsg?.message;
    for (let i = 0; i < 10 && m && typeof m === 'object'; i++) {
        if (m.ephemeralMessage?.message) { m = m.ephemeralMessage.message; continue; }
        if (m.viewOnceMessage?.message) { m = m.viewOnceMessage.message; continue; }
        if (m.viewOnceMessageV2?.message) { m = m.viewOnceMessageV2.message; continue; }
        if (m.viewOnceMessageV2Extension?.message) { m = m.viewOnceMessageV2Extension.message; continue; }
        if (m.deviceSentMessage?.message) { m = m.deviceSentMessage.message; continue; }
        if (m.editedMessage?.message?.protocolMessage?.editedMessage) { m = m.editedMessage.message.protocolMessage.editedMessage; continue; }
        if (m.editedMessage?.message) { m = m.editedMessage.message; continue; }
        if (m.documentWithCaptionMessage?.message) { m = m.documentWithCaptionMessage.message; continue; }
        if (m.futureProofMessage?.message) { m = m.futureProofMessage.message; continue; }
        break;
    }
    if (!m || typeof m !== 'object') return null;
    if (m.audioMessage) return { kind: 'audio', node: m.audioMessage, ext: m.audioMessage.ptt ? 'ogg' : 'mp3', mimetype: m.audioMessage.mimetype || (m.audioMessage.ptt ? 'audio/ogg; codecs=opus' : 'audio/mpeg') };
    if (m.stickerMessage) return { kind: 'sticker', node: m.stickerMessage, ext: 'webp', mimetype: m.stickerMessage.mimetype || 'image/webp' };
    if (m.imageMessage) return { kind: 'image', node: m.imageMessage, ext: 'jpg', mimetype: m.imageMessage.mimetype || 'image/jpeg' };
    if (m.videoMessage || m.ptvMessage) {
        const vNode = m.videoMessage || m.ptvMessage;
        return { kind: 'video', node: vNode, ext: 'mp4', mimetype: vNode.mimetype || 'video/mp4' };
    }
    return null;
}

async function saveChatMediaAndPersist(lib, sessionId, rawMsg) {
    try {
        persistMessageToDisk(sessionId, rawMsg);
        const media = unwrapChatMediaNode(rawMsg);
        if (!media || !media.node || typeof lib?.downloadContentFromMessage !== 'function') return;
        const safeId = String(rawMsg?.key?.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
        if (!safeId) return;
        let ext = media.ext;
        const mt = String(media.mimetype || '').toLowerCase();
        if (media.kind === 'image') {
            if (mt.includes('png')) ext = 'png';
            else if (mt.includes('webp')) ext = 'webp';
            else if (mt.includes('gif')) ext = 'gif';
        } else if (media.kind === 'video') {
            if (mt.includes('webm')) ext = 'webm';
            else if (mt.includes('quicktime') || mt.includes('mov')) ext = 'mov';
            else if (mt.includes('3gpp')) ext = '3gp';
            else ext = 'mp4';
        } else if (media.kind === 'audio') {
            if (mt.includes('ogg') || mt.includes('opus')) ext = 'ogg';
            else if (mt.includes('m4a') || mt.includes('mp4')) ext = 'm4a';
            else if (mt.includes('aac')) ext = 'aac';
            else if (mt.includes('wav')) ext = 'wav';
            else ext = 'mp3';
        }
        const fileName = `${safeId}.${ext}`;
        const outPath = path.join(CHAT_MEDIA_DIR, fileName);
        if (!fs.existsSync(outPath)) {
            const stream = await lib.downloadContentFromMessage(media.node, media.kind);
            const chunks = [];
            let total = 0;
            for await (const chunk of stream) {
                chunks.push(chunk);
                total += chunk.length;
                if (total > 15 * 1024 * 1024) return;
            }
            if (total < 100) return;
            fs.mkdirSync(CHAT_MEDIA_DIR, { recursive: true });
            fs.writeFileSync(outPath, Buffer.concat(chunks));
            saveChatMediaTrimSafe();
        }
        persistMessageToDisk(sessionId, rawMsg, {
            mediaFile: fileName,
            mediaUrl: `/api/media/chat/${encodeURIComponent(fileName)}`,
            mimetype: media.mimetype
        });
    } catch (_) {}
}

global.persistMessageToDisk = persistMessageToDisk;

function readRecentMessagesFromDisk(sessionId, limit = MAX_DISK_MESSAGES_RETURN) {
    try {
        if (!fs.existsSync(MESSAGES_LOG_FILE)) return [];
        const raw = fs.readFileSync(MESSAGES_LOG_FILE, 'utf8').trim();
        if (!raw) return [];
        const lines = raw.split('\n');
        const out = [];
        for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) {
            try {
                const item = JSON.parse(lines[i]);
                if (sessionId && item.sessionId && String(item.sessionId) !== String(sessionId)) continue;
                out.push(item);
            } catch (_) {}
        }
        return out;
    } catch (_) {
        return [];
    }
}
const WEB_PORT = Number(
    process.env.PORT || process.env.SERVER_PORT || process.env.WEB_PORT || 3000
);
const RESET_OLD_SESSION = process.env.RESET_OLD_SESSION === 'true';

// Global synced session map for commands.js (.arc, .follow, .unfollow, .sessions)
if (!(global.shadowSessions instanceof Map)) {
    global.shadowSessions = new Map();
}

// Separate command handler & view-once modules (safe-loaded)
let installViewOnceCache = () => {};
let captureViewOnceMessage = () => {};
let getExternalVvStats = null;
let listViewOnceVault = () => [];
let clearViewOnceCache = () => false;
try {
    const vvMod = require('./vv.js');
    if (typeof vvMod?.installViewOnceCache === 'function') {
        installViewOnceCache = vvMod.installViewOnceCache;
    }
    if (typeof vvMod?.captureViewOnceMessage === 'function') {
        captureViewOnceMessage = vvMod.captureViewOnceMessage;
    }
    if (typeof vvMod?.getViewOnceStats === 'function') {
        getExternalVvStats = vvMod.getViewOnceStats;
    }
    if (typeof vvMod?.listViewOnceVault === 'function') {
        listViewOnceVault = vvMod.listViewOnceVault;
    }
    if (typeof vvMod?.clearViewOnceCache === 'function') {
        clearViewOnceCache = vvMod.clearViewOnceCache;
    }
} catch (err) {
    console.warn('[VV-CACHE] vv.js optional load warning:', err?.message || err);
}

let handleMessage = async () => {};
let listAntiDeleteVault = () => [];
let clearAntiDeleteCache = () => false;
try {
    handleMessage = require('./commands.js');
    if (typeof handleMessage?.listAntiDeleteVault === 'function') {
        listAntiDeleteVault = handleMessage.listAntiDeleteVault;
    }
    if (typeof handleMessage?.clearAntiDeleteCache === 'function') {
        clearAntiDeleteCache = handleMessage.clearAntiDeleteCache;
    }
} catch (err) {
    console.warn('[COMMANDS] commands.js load warning:', err?.message || err);
}

// Shared raw message cache for commands.js / anti-delete compatibility across all sessions
const messageCache = new Map();
global.rawMsgCache = messageCache;
const MAX_CACHE_ITEMS = 20;
const MAX_GLOBAL_CACHE_ITEMS = 45;
const BOT_START_TIME = Date.now();
let latestWaVersion = [2, 3000, 1027934701];
let lastWaVersionFetchAt = 0;
const manualCloseSocks = new WeakSet();

// =====================================================================
// STATUS VAULT & AUTO-STATUS STATE (View / Like / Anti-Delete Status)
// =====================================================================
const statusCache = new Map(); // msgId -> { key, sender, pushName, timestamp, mtype, text, caption, mediaFile, mimetype, ptt, recovered }
const MAX_STATUS_CACHE = 15;
const statusStats = {
    viewed: 0,
    liked: 0,
    cached: 0,
    recovered: 0,
    failed: 0
};
const recentRecoveredStatuses = [];

function getSessionSetting(sessionId, key, defVal) {
    const clean = normalizePhone(sessionId, sessionId);
    const scope = `session:${clean}`;
    if (typeof global.getBotSetting === 'function') {
        return global.getBotSetting(scope, key, defVal);
    }
    try {
        if (fs.existsSync(SETTINGS_FILE)) {
            const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
            const fullKey = `${scope}:${key}`;
            if (raw && Object.prototype.hasOwnProperty.call(raw, fullKey)) {
                return raw[fullKey];
            }
        }
    } catch (_) {}
    return defVal;
}

const SESSION_BRANDS_FILE = path.join(__dirname, 'database', 'session_brands.json');

function getSessionBrandSafe(sessionId) {
    const clean = normalizePhone(sessionId, sessionId);
    if (typeof global.getSessionBrand === 'function') {
        return global.getSessionBrand(clean);
    }
    let diskBrand = null;
    try {
        if (fs.existsSync(SESSION_BRANDS_FILE)) {
            const raw = JSON.parse(fs.readFileSync(SESSION_BRANDS_FILE, 'utf8'));
            if (raw && typeof raw[clean] === 'object') diskBrand = raw[clean];
        }
    } catch (_) {}
    const fromSetting = getSessionSetting(clean, 'brand', null);
    const saved = (fromSetting && typeof fromSetting === 'object')
        ? { ...(diskBrand || {}), ...fromSetting }
        : diskBrand;
    if (saved && typeof saved === 'object') {
        return {
            name: saved.name || BOT_TITLE,
            ownerName: saved.ownerName || OWNER_NAME,
            owner: saved.owner !== undefined ? saved.owner : (global.owner || ''),
            channel: saved.channel || CHANNEL_URL,
            _customName: Boolean(saved.name),
            _customOwnerName: Boolean(saved.ownerName)
        };
    }
    return {
        name: BOT_TITLE,
        ownerName: OWNER_NAME,
        owner: global.owner || '',
        channel: CHANNEL_URL,
        _customName: false,
        _customOwnerName: false
    };
}

function setSessionBrandSafe(sessionId, patch) {
    const clean = normalizePhone(sessionId, sessionId);
    if (!clean) return getSessionBrandSafe(sessionId);
    try {
        const coreMod = require('./lib/core');
        if (coreMod) {
            const sc = coreMod.sessionModeKey(clean);
            if (patch?.name) coreMod.setSetting(sc, 'botName', patch.name);
            if (patch?.ownerName) coreMod.setSetting(sc, 'ownerName', patch.ownerName);
            if (typeof coreMod.setSessionBrand === 'function') {
                coreMod.setSessionBrand(clean, patch);
            }
        }
    } catch (_) {}
    if (!global.sessionBrands || typeof global.sessionBrands !== 'object') global.sessionBrands = {};
    global.sessionBrands[clean] = { ...(global.sessionBrands[clean] || {}), ...patch };
    const scope = `session:${clean}`;
    if (typeof global.setBotSetting === 'function') {
        const cur = (typeof global.getBotSetting === 'function' ? global.getBotSetting(scope, 'brand', {}) : {}) || {};
        global.setBotSetting(scope, 'brand', { ...cur, ...patch });
    }
    try {
        let raw = {};
        if (fs.existsSync(SETTINGS_FILE)) {
            raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) || {};
        }
        const fullKey = `${scope}:brand`;
        const cur = (raw[fullKey] && typeof raw[fullKey] === 'object') ? raw[fullKey] : {};
        raw[fullKey] = { ...cur, ...patch };
        fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
        fs.writeFileSync(SETTINGS_FILE, JSON.stringify(raw, null, 2));
    } catch (_) {}
    try {
        let bRaw = {};
        if (fs.existsSync(SESSION_BRANDS_FILE)) {
            bRaw = JSON.parse(fs.readFileSync(SESSION_BRANDS_FILE, 'utf8')) || {};
        }
        const bCur = (bRaw[clean] && typeof bRaw[clean] === 'object') ? bRaw[clean] : {};
        bRaw[clean] = { ...bCur, ...patch };
        fs.mkdirSync(path.dirname(SESSION_BRANDS_FILE), { recursive: true });
        fs.writeFileSync(SESSION_BRANDS_FILE, JSON.stringify(bRaw, null, 2));
    } catch (_) {}
    return getSessionBrandSafe(clean);
}

function createSimpleCacheStore(maxEntries = 1000) {
    const store = new Map();
    return {
        get(key) {
            return store.get(key);
        },
        set(key, val) {
            if (store.size >= maxEntries) {
                const oldest = store.keys().next().value;
                if (oldest !== undefined) store.delete(oldest);
            }
            store.set(key, val);
        },
        del(key) {
            store.delete(key);
        },
        flushAll() {
            store.clear();
        }
    };
}

// Self-healing Signal session recovery scoped to a specific session's isolated authDir
async function healBrokenSession(session, sock, jidOrSender, wipeCorruptFiles = false) {
    try {
        if (!session || !sock || !jidOrSender) return;
        const raw = String(jidOrSender);
        const userPart = raw.split('@')[0].split(':')[0].replace(/[^0-9A-Za-z._-]/g, '');
        if (!userPart) return;

        const now = Date.now();
        const prev = session.lastSessionHealAt.get(userPart) || 0;
        if (now - prev < 15000) return;
        session.lastSessionHealAt.set(userPart, now);

        if (wipeCorruptFiles && session.authDir && fs.existsSync(session.authDir)) {
            const files = fs.readdirSync(session.authDir);
            const clearedIds = {};
            let removed = 0;
            for (const f of files) {
                if (f.startsWith(`session-${userPart}`) && f.endsWith('.json')) {
                    const sessionKey = f.slice('session-'.length, -'.json'.length);
                    clearedIds[sessionKey] = null;
                    try {
                        fs.unlinkSync(path.join(session.authDir, f));
                        removed++;
                    } catch (_) {}
                }
            }
            if (Object.keys(clearedIds).length > 0 && typeof sock?.authState?.keys?.set === 'function') {
                try {
                    await sock.authState.keys.set({ session: clearedIds });
                } catch (_) {}
            }
            if (removed > 0) {
                console.log(`[SIGNAL-HEAL][${session.id}] Cleared ${removed} stale session file(s) for ${userPart}`);
            }
        }

        if (typeof sock.assertSessions === 'function') {
            await sock.assertSessions([raw], true);
            console.log(`[SIGNAL-HEAL][${session.id}] Refreshed Signal session for ${raw}`);
        }
    } catch (err) {
        console.warn(`[SIGNAL-HEAL][${session?.id || '?'}] Session refresh warning:`, err?.message || err);
    }
}

function createBaileysLogger(session) {
    const base = P({ level: 'error' });
    const inspectLogArgs = (args) => {
        try {
            const first = args[0];
            const msg = typeof first === 'string' ? first : (first?.err?.message || first?.msg || '');
            if (/Over 2000 messages into the future|No matching sessions found|Bad MAC/i.test(String(msg))) {
                const target = first?.sender || first?.key?.participant || first?.key?.remoteJid || session?.sock?.user?.id;
                if (target && session?.sock) {
                    healBrokenSession(session, session.sock, target, true);
                }
            }
        } catch (_) {}
    };
    const wrap = (logger) => ({
        level: logger.level,
        trace: (...a) => logger.trace(...a),
        debug: (...a) => logger.debug(...a),
        info: (...a) => logger.info(...a),
        warn: (...a) => { inspectLogArgs(a); return logger.warn(...a); },
        error: (...a) => { inspectLogArgs(a); return logger.error(...a); },
        fatal: (...a) => { inspectLogArgs(a); return logger.fatal(...a); },
        child: (bindings) => wrap(logger.child(bindings))
    });
    return wrap(base);
}

const botState = {
    prefix: '.',
    isPublic: true,
    owners: [],
    autovv: true,
    autostatusview: true,
    autostatuslike: true,
    antistatus: true
};

const botStats = {
    messages: {
        total: 0,
        received: 0,
        sent: 0
    },
    viewOnce: {
        total: 0,
        saved: 0,
        failed: 0,
        photos: 0,
        videos: 0,
        voices: 0
    },
    recentViewOnce: []
};

function loadBotState() {
    try {
        if (!fs.existsSync(STATE_FILE)) return;
        const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
        Object.assign(botState, raw);
        if (!Array.isArray(botState.owners)) {
            botState.owners = [];
        }
        if (typeof botState.autovv !== 'boolean') botState.autovv = true;
        if (typeof botState.autostatusview !== 'boolean') botState.autostatusview = true;
        if (typeof botState.autostatuslike !== 'boolean') botState.autostatuslike = true;
        if (typeof botState.antistatus !== 'boolean') botState.antistatus = true;
    } catch (_) {}
}

function saveBotState() {
    try {
        fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
        fs.writeFileSync(STATE_FILE, JSON.stringify(botState, null, 2));
    } catch (_) {}
}

global.botState = botState;
global.saveBotState = saveBotState;

function loadBotStats() {
    try {
        if (!fs.existsSync(STATS_FILE)) return;
        const raw = JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
        if (raw?.messages) Object.assign(botStats.messages, raw.messages);
        if (raw?.viewOnce) Object.assign(botStats.viewOnce, raw.viewOnce);
        if (Array.isArray(raw?.recentViewOnce)) {
            botStats.recentViewOnce = raw.recentViewOnce.slice(0, 25);
        }
        if (raw?.statusStats && typeof raw.statusStats === 'object') {
            Object.assign(statusStats, raw.statusStats);
        }
    } catch (_) {}
}

let statsSaveTimeout = null;
function scheduleSaveBotStats() {
    if (statsSaveTimeout) return;
    statsSaveTimeout = setTimeout(() => {
        statsSaveTimeout = null;
        try {
            fs.mkdirSync(path.dirname(STATS_FILE), { recursive: true });
            fs.writeFileSync(STATS_FILE, JSON.stringify({ ...botStats, statusStats }, null, 2));
        } catch (_) {}
    }, 1500);
}

loadBotState();
loadBotStats();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function logErr(tag, err) {
    if (err && (tag === 'UNCAUGHT_EXCEPTION' || tag === 'WEB-SERVER' || err.name === 'SyntaxError')) {
        console.error(`[${tag}]`, err.stack || err.message || err);
    } else {
        console.error(`[${tag}]`, err?.message || err);
    }
}

function normalizePhone(raw, fallback = '') {
    let digits = String(raw || '').replace(/[^0-9]/g, '');
    if (!digits && fallback) digits = String(fallback).replace(/[^0-9]/g, '');
    if (digits.startsWith('0') && digits.length === 11) {
        return '92' + digits.slice(1);
    }
    if (digits.length === 10 && digits.startsWith('3')) {
        return '92' + digits;
    }
    return digits;
}

function sanitizeSessionId(rawId) {
    return String(rawId || '').replace(/[^0-9A-Za-z._-]/g, '');
}

function jidToNumber(jid = '') {
    return String(jid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
}

function formatDetailedUptime(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const days = Math.floor(totalSec / 86400);
    const hrs = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    return `${days}d ${hrs}h ${mins}m ${secs}s`;
}

// =====================================================================
// DISK & FOLDER STORAGE METRICS HELPERS
// =====================================================================
function formatBytes(bytes) {
    const b = Number(bytes || 0);
    if (b >= 1024 ** 3) return `${(b / (1024 ** 3)).toFixed(2)} GB`;
    if (b >= 1024 ** 2) return `${(b / (1024 ** 2)).toFixed(2)} MB`;
    if (b >= 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${b} B`;
}

function getDiskStatsSafe() {
    try {
        if (typeof fs.statfsSync === 'function') {
            const st = fs.statfsSync(__dirname);
            const blockSize = Number(st.bsize || st.frsize || 4096);
            const totalBytes = Number(st.blocks || 0) * blockSize;
            const freeBytes = Number(st.bavail ?? st.bfree ?? 0) * blockSize;
            const usedBytes = Math.max(0, totalBytes - freeBytes);
            return {
                supported: true,
                totalBytes,
                freeBytes,
                usedBytes,
                totalMB: Number((totalBytes / (1024 ** 2)).toFixed(1)),
                freeMB: Number((freeBytes / (1024 ** 2)).toFixed(1)),
                usedMB: Number((usedBytes / (1024 ** 2)).toFixed(1)),
                totalGB: Number((totalBytes / (1024 ** 3)).toFixed(2)),
                freeGB: Number((freeBytes / (1024 ** 3)).toFixed(2)),
                usedGB: Number((usedBytes / (1024 ** 3)).toFixed(2)),
                usedPercent: totalBytes > 0 ? Number(((usedBytes / totalBytes) * 100).toFixed(1)) : 0,
                totalFormatted: formatBytes(totalBytes),
                freeFormatted: formatBytes(freeBytes),
                usedFormatted: formatBytes(usedBytes)
            };
        }
    } catch (_) {}
    return {
        supported: false,
        totalBytes: 0,
        freeBytes: 0,
        usedBytes: 0,
        totalMB: 0,
        freeMB: 0,
        usedMB: 0,
        totalGB: 0,
        freeGB: 0,
        usedGB: 0,
        usedPercent: 0,
        totalFormatted: 'N/A',
        freeFormatted: 'N/A',
        usedFormatted: 'N/A'
    };
}

function getFolderStatsSafe(dirPath) {
    let totalBytes = 0;
    let fileCount = 0;
    const walk = (p) => {
        try {
            if (!fs.existsSync(p)) return;
            const entries = fs.readdirSync(p, { withFileTypes: true });
            for (const entry of entries) {
                const full = path.join(p, entry.name);
                if (entry.isDirectory()) {
                    walk(full);
                } else if (entry.isFile()) {
                    fileCount += 1;
                    try {
                        totalBytes += fs.statSync(full).size;
                    } catch (_) {}
                }
            }
        } catch (_) {}
    };
    walk(dirPath);
    return {
        exists: fs.existsSync(dirPath),
        fileCount,
        sizeBytes: totalBytes,
        sizeMB: Number((totalBytes / (1024 ** 2)).toFixed(2)),
        sizeFormatted: formatBytes(totalBytes)
    };
}

// =====================================================================
// MULTI-SESSION MANAGER (MANUAL PAIRING ONLY)
// SECTION 1: PAIRING SECTION (Unregistered Only -> Ubuntu/Chrome Pairing)
// SECTION 2: ANDROID SECTION (Registered Only -> Connected + VV)
// =====================================================================
const SessionManager = (() => {
    const LATEST_CHROME_VERSION = '136.0.7103.93';

    const CHROME_PAIRING_IDENTITY = {
        section: 'CHROME_PAIR',
        platform: 'Ubuntu',
        osName: 'Ubuntu Linux',
        osVersion: '20.0.04',
        clientName: 'Google Chrome',
        clientVersion: LATEST_CHROME_VERSION,
        browser: ['Ubuntu', 'Chrome', '20.0.04'],
        label: 'Section 1: Chrome Pairing (Ubuntu/Chrome)'
    };

    const ANDROID_MAIN_IDENTITY = {
        section: 'ANDROID',
        platform: 'Android',
        osName: 'Android',
        osVersion: '14',
        clientName: 'Google Chrome',
        clientVersion: LATEST_CHROME_VERSION,
        browser: ['Android', 'Chrome', LATEST_CHROME_VERSION],
        label: `Section 2: Android Main (${LATEST_CHROME_VERSION})`
    };

    const sessions = new Map();

    function syncShadowSession(session) {
        try {
            if (!session) return;
            const key = normalizePhone(session.id, session.phone || session.id);
            if (!key) return;
            if (session.sock && session.currentSessionSection === 'ANDROID' && session.connectionStatus === 'open') {
                global.shadowSessions.set(key, session.sock);
            } else {
                const existing = global.shadowSessions.get(key);
                if (!existing || existing === session.sock || session.connectionStatus === 'close') {
                    global.shadowSessions.delete(key);
                }
            }
        } catch (_) {}
    }

    function createSessionInstance(rawSessionId) {
        const cleanId = sanitizeSessionId(normalizePhone(rawSessionId, rawSessionId));
        if (!cleanId) {
            throw new Error('Invalid session ID / phone number.');
        }
        if (sessions.has(cleanId)) {
            return sessions.get(cleanId);
        }

        const authDir = path.join(PAIR_SESSIONS_DIR, cleanId);
        const instance = {
            id: cleanId,
            phone: cleanId,
            authDir,
            sock: null,
            connectionStatus: 'idle',
            currentSessionSection: isSessionRegistered(null, authDir) ? 'ANDROID' : 'CHROME_PAIR',
            latestPairingCode: '',
            isStarting: false,
            pairingRequested: false,
            reconnectTimer: null,
            consecutive401Count: 0,
            consecutive405Count: 0,
            useWebBrowserFallback: false,
            pendingPairWaiter: null,
            connectedAt: null,
            pdoRequestedIds: new Set(),
            seenStatusIds: new Set(),
            lastSessionHealAt: new Map(),
            rawStanzaInfo: new Map(),
            messageCache: new Map(),
            msgRetryCounterCache: createSimpleCacheStore(250),
            stats: {
                messages: { total: 0, received: 0, sent: 0 }
            }
        };

        sessions.set(cleanId, instance);
        return instance;
    }

    function getSession(sessionId) {
        const cleanId = sanitizeSessionId(normalizePhone(sessionId, sessionId));
        return sessions.get(cleanId) || null;
    }

    function getAllSessions() {
        return Array.from(sessions.values());
    }

    function getActiveIdentity(sectionMode = 'CHROME_PAIR') {
        return sectionMode === 'ANDROID'
            ? ANDROID_MAIN_IDENTITY
            : CHROME_PAIRING_IDENTITY;
    }

    function resolvePairingBrowser(baileysModule) {
        if (typeof baileysModule?.Browsers?.ubuntu === 'function') {
            try {
                const tuple = baileysModule.Browsers.ubuntu('Chrome');
                if (Array.isArray(tuple) && tuple.length === 3) return tuple;
            } catch (_) {}
        }
        if (typeof baileysModule?.Browsers?.macOS === 'function') {
            try {
                const tuple = baileysModule.Browsers.macOS('Chrome');
                if (Array.isArray(tuple) && tuple.length === 3) return tuple;
            } catch (_) {}
        }
        return CHROME_PAIRING_IDENTITY.browser;
    }

    function resolveAndroidMainBrowser(baileysModule) {
        if (typeof baileysModule?.Browsers?.android === 'function') {
            try {
                const tuple = baileysModule.Browsers.android('Chrome');
                if (Array.isArray(tuple) && tuple.length === 3) return tuple;
            } catch (_) {}
        }
        return ANDROID_MAIN_IDENTITY.browser;
    }

    function isSessionRegistered(state, authDir = null) {
        if (state?.creds?.registered) return true;
        if (!authDir) return false;
        try {
            const credsPath = path.join(authDir, 'creds.json');
            if (fs.existsSync(credsPath)) {
                const data = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
                return Boolean(data?.registered);
            }
        } catch (_) {}
        return false;
    }

    async function fetchLiveWaWebRevision() {
        try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 7000);
            try {
                const res = await fetch('https://web.whatsapp.com/sw.js', {
                    signal: controller.signal,
                    headers: {
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36'
                    }
                });
                const text = await res.text();
                const m = text.match(/client_revision["']?\s*[:=]\s*(\d{8,12})/i) || text.match(/2\.3000\.(\d{8,12})/);
                if (m && m[1]) {
                    const rev = Number(m[1]);
                    if (Number.isFinite(rev) && rev > 1000000000) {
                        return [2, 3000, rev];
                    }
                }
            } finally {
                clearTimeout(timer);
            }
        } catch (_) {}
        return null;
    }

    async function resolveLatestWaVersion(baileysModule, forceRefresh = false) {
        const now = Date.now();
        if (!forceRefresh && lastWaVersionFetchAt && (now - lastWaVersionFetchAt) < 10 * 60 * 1000) {
            return { version: latestWaVersion, isLatest: true };
        }
        if (typeof baileysModule?.fetchLatestWaWebVersion === 'function') {
            try {
                const live = await baileysModule.fetchLatestWaWebVersion({});
                if (Array.isArray(live?.version) && live.version.length === 3) {
                    latestWaVersion = live.version;
                    lastWaVersionFetchAt = now;
                    return live;
                }
            } catch (_) {}
        }
        const swVer = await fetchLiveWaWebRevision();
        if (swVer) {
            latestWaVersion = swVer;
            lastWaVersionFetchAt = now;
            return { version: swVer, isLatest: true };
        }
        if (typeof baileysModule?.fetchLatestBaileysVersion === 'function') {
            try {
                const fetched = await baileysModule.fetchLatestBaileysVersion();
                if (Array.isArray(fetched?.version) && fetched.version.length === 3) {
                    if (fetched.version[2] >= latestWaVersion[2]) {
                        latestWaVersion = fetched.version;
                    }
                    lastWaVersionFetchAt = now;
                    return { version: latestWaVersion, isLatest: Boolean(fetched?.isLatest) };
                }
            } catch (_) {}
        }
        return { version: latestWaVersion, isLatest: false };
    }

    function buildAuthConfig(baileysModule, state, sectionMode) {
        if (sectionMode === 'CHROME_PAIR') {
            return state;
        }
        if (
            typeof baileysModule?.makeCacheableSignalKeyStore === 'function' &&
            state?.creds &&
            state?.keys
        ) {
            return {
                creds: state.creds,
                keys: baileysModule.makeCacheableSignalKeyStore(state.keys, P({ level: 'silent' }))
            };
        }
        return state;
    }

    function getSocketConfig(baileysModule, version, authConfig, getMessageFn, sectionMode, markOnline = true, session = null) {
        const logger = createBaileysLogger(session);
        if (sectionMode === 'CHROME_PAIR') {
            const pairBrowser = resolvePairingBrowser(baileysModule);
            return {
                version,
                auth: authConfig,
                logger,
                printQRInTerminal: false,
                browser: pairBrowser,
                markOnlineOnConnect: false,
                syncFullHistory: false,
                generateHighQualityLinkPreview: false,
                connectTimeoutMs: 60000,
                defaultQueryTimeoutMs: 60000,
                keepAliveIntervalMs: 15000
            };
        }

        return {
            version,
            auth: authConfig,
            logger,
            printQRInTerminal: false,
            browser: session?.useWebBrowserFallback ? resolvePairingBrowser(baileysModule) : resolveAndroidMainBrowser(baileysModule),
            markOnlineOnConnect: Boolean(markOnline),
            emitOwnEvents: true,
            syncFullHistory: false,
            shouldSyncHistoryMessage: () => false,
            generateHighQualityLinkPreview: false,
            connectTimeoutMs: 45000,
            defaultQueryTimeoutMs: 45000,
            keepAliveIntervalMs: 15000,
            retryRequestDelayMs: 250,
            msgRetryCounterCache: session ? session.msgRetryCounterCache : createSimpleCacheStore(250),
            getMessage: getMessageFn
        };
    }

    function ensureSessionDirs(session = null) {
        try {
            if (!fs.existsSync(PAIR_SESSIONS_DIR)) {
                fs.mkdirSync(PAIR_SESSIONS_DIR, { recursive: true });
            }
            if (session?.authDir && !fs.existsSync(session.authDir)) {
                fs.mkdirSync(session.authDir, { recursive: true });
            }
        } catch (err) {
            console.error('[SESSION] Failed creating session directories:', err?.message || err);
        }
    }

    function wipeSessionAuthDir(session) {
        try {
            if (session?.authDir && fs.existsSync(session.authDir)) {
                fs.rmSync(session.authDir, { recursive: true, force: true });
            }
            ensureSessionDirs(session);
            return true;
        } catch (err) {
            console.error(`[SESSION][${session?.id || '?'}] Failed wiping auth dir:`, err?.message || err);
            return false;
        }
    }

    function resetStaleSessionIfEnabled() {
        if (!RESET_OLD_SESSION) return false;
        try {
            if (fs.existsSync(LEGACY_AUTH_DIR)) {
                fs.rmSync(LEGACY_AUTH_DIR, { recursive: true, force: true });
            }
            if (fs.existsSync(PAIR_SESSIONS_DIR)) {
                fs.rmSync(PAIR_SESSIONS_DIR, { recursive: true, force: true });
            }
            ensureSessionDirs();
            console.log('[SESSION] RESET_OLD_SESSION=true -> Wiped stale session directories.');
            return true;
        } catch (err) {
            console.error('[SESSION] Session reset failed:', err?.message || err);
            return false;
        }
    }

    function migrateLegacyAuthIfPresent() {
        try {
            const legacyCredsPath = path.join(LEGACY_AUTH_DIR, 'creds.json');
            if (!fs.existsSync(legacyCredsPath)) return;
            const creds = JSON.parse(fs.readFileSync(legacyCredsPath, 'utf8'));
            if (!creds?.registered) return;

            const legacyId = sanitizeSessionId(jidToNumber(creds?.me?.id || ''));
            if (!legacyId) return;

            const targetDir = path.join(PAIR_SESSIONS_DIR, legacyId);
            if (!fs.existsSync(path.join(targetDir, 'creds.json'))) {
                fs.mkdirSync(targetDir, { recursive: true });
                fs.cpSync(LEGACY_AUTH_DIR, targetDir, { recursive: true });
                console.log(`[SESSION] Migrated legacy auth_info -> pair_sessions/${legacyId}`);
            }
        } catch (err) {
            console.warn('[SESSION] Legacy auth migration warning:', err?.message || err);
        }
    }

    function discoverStoredSessionIds() {
        ensureSessionDirs();
        migrateLegacyAuthIfPresent();
        const ids = [];
        try {
            const entries = fs.readdirSync(PAIR_SESSIONS_DIR, { withFileTypes: true });
            for (const entry of entries) {
                if (!entry.isDirectory()) continue;
                const dirPath = path.join(PAIR_SESSIONS_DIR, entry.name);
                if (isSessionRegistered(null, dirPath)) {
                    ids.push(entry.name);
                }
            }
        } catch (err) {
            console.error('[SESSION] Failed scanning pair_sessions:', err?.message || err);
        }
        return ids;
    }

    function getSessionStats(session) {
        const active = getActiveIdentity(session?.currentSessionSection || 'CHROME_PAIR');
        const authFiles = session?.authDir && fs.existsSync(session.authDir)
            ? fs.readdirSync(session.authDir).length
            : 0;
        const pairFolders = fs.existsSync(PAIR_SESSIONS_DIR)
            ? fs.readdirSync(PAIR_SESSIONS_DIR).length
            : 0;
        const registered = isSessionRegistered(null, session?.authDir);
        const sBrand = getSessionBrandSafe(session?.id || session?.phone || '');
        const sAutovv = Boolean(getSessionSetting(session?.id || '', 'autovv', botState.autovv));
        return {
            sessionId: session?.id || '',
            phone: session?.phone || '',
            botName: sBrand.name,
            ownerName: sBrand.ownerName,
            autovv: sAutovv,
            connectedNumber: session?.sock?.user?.id ? jidToNumber(session.sock.user.id) : '',
            connectedName: session?.sock?.user?.name || session?.sock?.user?.verifiedName || '',
            section: active.section,
            platform: active.platform,
            osName: active.osName,
            osVersion: active.osVersion,
            clientName: active.clientName,
            clientVersion: active.clientVersion,
            browser: active.browser,
            label: active.label,
            registered,
            authFiles,
            pairFolders,
            status: session?.connectionStatus || 'idle',
            pairingCode: session?.latestPairingCode || '',
            cacheCount: session?.messageCache ? session.messageCache.size : 0,
            uptime: session?.connectedAt ? formatDetailedUptime(Date.now() - session.connectedAt) : '-',
            messages: session?.stats?.messages ? { ...session.stats.messages } : { total: 0, received: 0, sent: 0 }
        };
    }

    async function requestPrimaryPairingCode(session, sock, targetNumber) {
        if (session.currentSessionSection !== 'CHROME_PAIR') {
            throw new Error('Pairing is disabled in Android Main Section.');
        }
        const cleanNumber = normalizePhone(targetNumber, session.phone).replace(/[^0-9]/g, '');
        if (!cleanNumber || cleanNumber.length < 10) {
            throw new Error('Invalid phone number for pairing.');
        }
        if (sock?.authState?.creds?.registered) {
            throw new Error('Session is already registered.');
        }
        console.log(`[CHROME-PAIR][${session.id}] Requesting pairing code for ${cleanNumber} (WA ${latestWaVersion.join('.')})...`);
        const rawCode = await sock.requestPairingCode(cleanNumber);
        const formatted = String(rawCode || '').trim();
        if (!formatted) {
            throw new Error('Empty pairing code returned by WhatsApp servers.');
        }
        session.phone = cleanNumber;
        session.latestPairingCode = formatted;
        console.log('====================================================');
        console.log(`[CHROME-PAIR][${session.id}] Manual Pairing Code (${cleanNumber}): ${formatted}`);
        console.log('====================================================');
        if (typeof telegramBridge !== 'undefined' && telegramBridge && telegramBridge.enabled) {
            telegramBridge.notify(
                `🔑 Pairing Code Generated\n` +
                `• Number: ${cleanNumber}\n` +
                `• Code: ${formatted}`
            ).catch(() => {});
        }
        return { sessionId: session.id, phone: cleanNumber, code: formatted };
    }

    // Manual pairing ONLY — requires explicit valid phone number
    async function requestOnDemandPairingCode(rawPhone, branding = {}) {
        const target = normalizePhone(rawPhone, '');
        if (!target || target.length < 10 || target.length > 15) {
            throw new Error('Valid phone number likhein with country code (e.g. 923001234567)');
        }

        const cleanBotName = String(branding?.botName || '').trim().slice(0, 60);
        const cleanOwnerName = String(branding?.ownerName || '').trim().slice(0, 60);
        const brandPatch = {};
        if (cleanBotName) brandPatch.name = cleanBotName;
        if (cleanOwnerName) brandPatch.ownerName = cleanOwnerName;
        const existingBrand = getSessionBrandSafe(target);
        if (!existingBrand.owner) brandPatch.owner = target;
        if (Object.keys(brandPatch).length > 0) {
            setSessionBrandSafe(target, brandPatch);
        }

        const session = createSessionInstance(target);

        if (session.pendingPairWaiter) {
            try {
                clearTimeout(session.pendingPairWaiter.timer);
                session.pendingPairWaiter.reject(new Error('Superseded by a new pairing request'));
            } catch (_) {}
            session.pendingPairWaiter = null;
        }

        if (session.reconnectTimer) {
            clearTimeout(session.reconnectTimer);
            session.reconnectTimer = null;
        }

        if (session.sock) {
            manualCloseSocks.add(session.sock);
            try { session.sock.end(new Error('Switching this session to Pairing Section')); } catch (_) {}
            session.sock = null;
        }

        wipeSessionAuthDir(session);
        session.isStarting = false;
        session.pairingRequested = false;
        session.currentSessionSection = 'CHROME_PAIR';
        session.latestPairingCode = '';
        session.phone = target;
        session.connectedAt = null;
        session.consecutive401Count = 0;
        session.consecutive405Count = 0;
        session.useWebBrowserFallback = false;
        session.connectionStatus = 'connecting';
        syncShadowSession(session);

        console.log(`[CHROME-PAIR][${session.id}] Starting isolated Section 1 (Manual Pairing) for ${target}...`);

        return await new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                if (session.pendingPairWaiter && session.pendingPairWaiter.timer === timer) {
                    session.pendingPairWaiter = null;
                    reject(new Error('Pairing code timeout — dobara try karein'));
                }
            }, 45000);

            session.pendingPairWaiter = {
                timer,
                resolve: (info) => {
                    clearTimeout(timer);
                    session.pendingPairWaiter = null;
                    resolve(info);
                },
                reject: (err) => {
                    clearTimeout(timer);
                    session.pendingPairWaiter = null;
                    reject(err);
                }
            };

            startSession(session);
        });
    }

    async function reconnectSession(rawSessionId) {
        const session = getSession(rawSessionId);
        if (!session) {
            throw new Error('Session not found.');
        }
        if (session.reconnectTimer) {
            clearTimeout(session.reconnectTimer);
            session.reconnectTimer = null;
        }
        if (session.sock) {
            manualCloseSocks.add(session.sock);
            try { session.sock.end(new Error('Manual reconnect')); } catch (_) {}
            session.sock = null;
        }
        session.isStarting = false;
        session.pairingRequested = false;
        session.connectionStatus = 'connecting';
        syncShadowSession(session);
        startSession(session);
        return session.id;
    }

    async function logoutAndRemoveSession(rawSessionId) {
        const session = getSession(rawSessionId);
        if (!session) {
            throw new Error('Session not found.');
        }

        if (session.pendingPairWaiter) {
            try {
                clearTimeout(session.pendingPairWaiter.timer);
                session.pendingPairWaiter.reject(new Error('Session logged out'));
            } catch (_) {}
            session.pendingPairWaiter = null;
        }

        if (session.reconnectTimer) {
            clearTimeout(session.reconnectTimer);
            session.reconnectTimer = null;
        }

        if (session.sock) {
            manualCloseSocks.add(session.sock);
            try {
                if (typeof session.sock.logout === 'function') {
                    await session.sock.logout().catch(() => {});
                }
            } catch (_) {}
            try { session.sock.end(new Error('Session removed by user')); } catch (_) {}
            session.sock = null;
        }

        session.isStarting = false;
        session.pairingRequested = false;
        session.connectionStatus = 'close';
        session.latestPairingCode = '';
        syncShadowSession(session);

        try {
            if (session.authDir && fs.existsSync(session.authDir)) {
                fs.rmSync(session.authDir, { recursive: true, force: true });
            }
        } catch (err) {
            console.warn(`[SESSION][${session.id}] Auth dir removal warning:`, err?.message || err);
        }

        sessions.delete(session.id);
        global.shadowSessions.delete(session.id);
        return true;
    }

    return {
        CHROME_PAIRING_IDENTITY,
        ANDROID_MAIN_IDENTITY,
        createSessionInstance,
        getSession,
        getAllSessions,
        getActiveIdentity,
        isSessionRegistered,
        resolveLatestWaVersion,
        buildAuthConfig,
        getSocketConfig,
        ensureSessionDirs,
        wipeSessionAuthDir,
        resetStaleSessionIfEnabled,
        discoverStoredSessionIds,
        getSessionStats,
        requestPrimaryPairingCode,
        requestOnDemandPairingCode,
        reconnectSession,
        logoutAndRemoveSession,
        syncShadowSession
    };
})();

global.SessionManager = SessionManager;

function clearGlobalSessionCaches(sessionId = '') {
    const cleanSid = normalizePhone(sessionId, '');
    if (cleanSid) {
        const s = SessionManager.getSession(cleanSid);
        if (s) {
            if (s.messageCache) s.messageCache.clear();
            // Keep rawStanzaInfo, pdoRequestedIds & msgRetryCounterCache intact so active sessions NEVER disconnect or log out
        }
        return true;
    }
    if (statsSaveTimeout) {
        clearTimeout(statsSaveTimeout);
        statsSaveTimeout = null;
    }
    messageCache.clear();
    statusCache.clear();
    let sessionsCleared = 0;
    for (const s of SessionManager.getAllSessions()) {
        try {
            if (s.messageCache instanceof Map) s.messageCache.clear();
            // Keep pdoRequestedIds, rawStanzaInfo & msgRetryCounterCache intact so active sessions NEVER disconnect or log out
            s.stats.messages = { total: 0, received: 0, sent: 0 };
            sessionsCleared += 1;
        } catch (_) {}
    }

    botStats.messages = { total: 0, received: 0, sent: 0 };
    botStats.viewOnce = { total: 0, saved: 0, failed: 0, photos: 0, videos: 0, voices: 0 };
    botStats.recentViewOnce = [];
    statusStats.viewed = 0;
    statusStats.liked = 0;
    statusStats.cached = 0;
    statusStats.recovered = 0;
    statusStats.failed = 0;
    recentRecoveredStatuses.length = 0;

    if (fs.existsSync(STATS_FILE)) {
        try { fs.unlinkSync(STATS_FILE); } catch (_) {}
    }
    if (fs.existsSync(STATUS_MEDIA_DIR)) {
        for (const f of fs.readdirSync(STATUS_MEDIA_DIR)) {
            try { fs.unlinkSync(path.join(STATUS_MEDIA_DIR, f)); } catch (_) {}
        }
    }

    return { sessionsCleared };
}

global.clearGlobalSessionCaches = clearGlobalSessionCaches;

// =====================================================================
// AUTO STATUS VIEW / LIKE + ANTI-DELETE STATUS VAULT
// =====================================================================
function unwrapStatusMessage(msgObj) {
    let cur = msgObj || null;
    let guard = 0;
    while (cur && typeof cur === 'object' && guard < 12) {
        guard++;
        if (cur.ephemeralMessage?.message) { cur = cur.ephemeralMessage.message; continue; }
        if (cur.viewOnceMessage?.message) { cur = cur.viewOnceMessage.message; continue; }
        if (cur.viewOnceMessageV2?.message) { cur = cur.viewOnceMessageV2.message; continue; }
        if (cur.viewOnceMessageV2Extension?.message) { cur = cur.viewOnceMessageV2Extension.message; continue; }
        if (cur.documentWithCaptionMessage?.message) { cur = cur.documentWithCaptionMessage.message; continue; }
        if (cur.associatedChildMessage?.message) { cur = cur.associatedChildMessage.message; continue; }
        break;
    }
    return cur;
}

function getStatusMediaExt(kind, mimetype = '') {
    const mt = String(mimetype || '').toLowerCase();
    if (mt.includes('jpeg') || mt.includes('jpg')) return '.jpg';
    if (mt.includes('png')) return '.png';
    if (mt.includes('webp')) return '.webp';
    if (mt.includes('mp4')) return '.mp4';
    if (mt.includes('ogg') || mt.includes('opus')) return '.ogg';
    if (mt.includes('mp3') || mt.includes('mpeg')) return '.mp3';
    if (kind === 'image') return '.jpg';
    if (kind === 'video') return '.mp4';
    if (kind === 'audio') return '.ogg';
    return '.bin';
}

async function handleIncomingStatus(lib, session, sock, rawMsg) {
    try {
        if (!rawMsg?.key || rawMsg.key.remoteJid !== 'status@broadcast') return;
        if (rawMsg.key.fromMe) return;

        const participant = rawMsg.key.participant || rawMsg.key.participantAlt || rawMsg.participant || '';
        const participantAlt = rawMsg.key.participantAlt || '';
        const msgId = rawMsg.key.id;
        if (!msgId) return;

        const viewEnabled = Boolean(getSessionSetting(session.id, 'autostatusview', botState.autostatusview));
        const likeEnabled = Boolean(getSessionSetting(session.id, 'autostatuslike', botState.autostatuslike));
        const antiStatusEnabled = Boolean(getSessionSetting(session.id, 'antistatus', botState.antistatus));

        if (!(session.seenStatusIds instanceof Set)) session.seenStatusIds = new Set();
        const alreadyInteracted = session.seenStatusIds.has(msgId);
        if (!alreadyInteracted) {
            session.seenStatusIds.add(msgId);
            if (session.seenStatusIds.size > 600) {
                session.seenStatusIds.delete(session.seenStatusIds.values().next().value);
            }
        }

        // 1. Auto Status View
        if (viewEnabled && !alreadyInteracted) {
            let viewed = false;
            try {
                const viewKey = {
                    ...rawMsg.key,
                    remoteJid: 'status@broadcast',
                    id: msgId,
                    fromMe: false,
                    ...(participant ? { participant } : {})
                };
                if (typeof sock.readMessages === 'function') {
                    await sock.readMessages([viewKey]);
                    viewed = true;
                }
            } catch (_) {}
            if (!viewed && typeof sock.sendReceipt === 'function' && (participant || participantAlt)) {
                try {
                    await sock.sendReceipt('status@broadcast', participant || participantAlt, [msgId], 'read');
                    viewed = true;
                } catch (err) {
                    logErr(`STATUS-VIEW:${session.id}`, err);
                }
            }
            if (viewed) {
                statusStats.viewed += 1;
                scheduleSaveBotStats();
            }
        }

        // 2. Auto Status Like
        if (likeEnabled && !alreadyInteracted && (participant || participantAlt)) {
            try {
                const senderNum = jidToNumber(participantAlt || participant);
                const normalizedSender = senderNum ? `${senderNum}@s.whatsapp.net` : '';
                const ownNum = jidToNumber(sock?.user?.id || session?.phone || '');
                const normalizedOwn = ownNum ? `${ownNum}@s.whatsapp.net` : '';
                const jidList = Array.from(new Set([
                    participant,
                    participantAlt,
                    normalizedSender,
                    normalizedOwn
                ].filter(Boolean)));
                const reactKey = {
                    ...rawMsg.key,
                    remoteJid: 'status@broadcast',
                    id: msgId,
                    fromMe: false,
                    ...(participant ? { participant } : {})
                };
                await sock.sendMessage(
                    'status@broadcast',
                    { react: { text: '❤️', key: reactKey } },
                    { statusJidList: jidList }
                );
                statusStats.liked += 1;
                scheduleSaveBotStats();
            } catch (err) {
                logErr(`STATUS-LIKE:${session.id}`, err);
            }
        }

        // 3. Anti-Delete Status Cache (on arrival)
        if (!rawMsg.message) {
            requestResendIfEmpty(session, sock, rawMsg);
            return;
        }
        if (!antiStatusEnabled) return;
        if (statusCache.has(msgId)) return;

        const unwrapped = unwrapStatusMessage(rawMsg.message);
        if (!unwrapped || typeof unwrapped !== 'object') return;

        let kind = null;
        let mediaNode = null;
        if (unwrapped.imageMessage) { kind = 'image'; mediaNode = unwrapped.imageMessage; }
        else if (unwrapped.videoMessage || unwrapped.ptvMessage) { kind = 'video'; mediaNode = unwrapped.videoMessage || unwrapped.ptvMessage; }
        else if (unwrapped.audioMessage) { kind = 'audio'; mediaNode = unwrapped.audioMessage; }

        const text = unwrapped.conversation || unwrapped.extendedTextMessage?.text || '';
        const caption = mediaNode?.caption || '';
        const mimetype = mediaNode?.mimetype || '';
        const ptt = Boolean(mediaNode?.ptt);

        let mediaFile = null;
        if (kind && mediaNode && typeof lib?.downloadContentFromMessage === 'function') {
            try {
                const stream = await lib.downloadContentFromMessage(mediaNode, kind);
                const chunks = [];
                let total = 0;
                for await (const chunk of stream) {
                    chunks.push(chunk);
                    total += chunk.length;
                    if (total > 20 * 1024 * 1024) break;
                }
                if (total > 0 && total <= 20 * 1024 * 1024) {
                    fs.mkdirSync(STATUS_MEDIA_DIR, { recursive: true });
                    const ext = getStatusMediaExt(kind, mimetype);
                    const safeId = String(msgId).replace(/[^A-Za-z0-9._-]/g, '_');
                    const dest = path.join(STATUS_MEDIA_DIR, `status-${safeId}${ext}`);
                    fs.writeFileSync(dest, Buffer.concat(chunks));
                    mediaFile = dest;
                }
            } catch (err) {
                logErr(`STATUS-CACHE:${session.id}`, err);
            }
        }

        if (!kind && !text) return;

        while (statusCache.size >= MAX_STATUS_CACHE) {
            const oldestKey = statusCache.keys().next().value;
            if (!oldestKey) break;
            const old = statusCache.get(oldestKey);
            if (old?.mediaFile && fs.existsSync(old.mediaFile)) {
                try { fs.unlinkSync(old.mediaFile); } catch (_) {}
            }
            statusCache.delete(oldestKey);
        }

        statusCache.set(msgId, {
            id: msgId,
            sessionId: session.id,
            key: rawMsg.key,
            participant,
            senderNumber: jidToNumber(participantAlt || participant),
            pushName: rawMsg.pushName || '',
            timestamp: rawMsg.messageTimestamp ? Number(rawMsg.messageTimestamp) * 1000 : Date.now(),
            kind: kind || 'text',
            text,
            caption,
            mimetype,
            ptt,
            mediaFile,
            recovered: false
        });
        statusStats.cached += 1;
        scheduleSaveBotStats();
    } catch (err) {
        logErr(`STATUS-HANDLER:${session?.id || '?'}`, err);
    }
}

async function recoverDeletedStatus(session, sock, msgId, participantHint = '') {
    try {
        const antiStatusEnabled = Boolean(getSessionSetting(session?.id, 'antistatus', botState.antistatus));
        if (!antiStatusEnabled || !msgId) return;
        const cached = statusCache.get(msgId);
        if (!cached || cached.recovered) return;
        cached.recovered = true;

        const connectedNumber = jidToNumber(sock?.user?.id) || session.phone;
        if (!connectedNumber) return;
        const selfJid = `${connectedNumber}@s.whatsapp.net`;

        const senderJid = cached.participant || participantHint || '';
        const senderNum = cached.senderNumber || jidToNumber(senderJid) || 'Unknown';
        const timeStr = new Date(cached.timestamp || Date.now()).toLocaleString();
        const header =
            `🛡️ *ANTI-DELETE STATUS RECOVERED*\n` +
            `👤 *From:* @${senderNum}${cached.pushName ? ` (${cached.pushName})` : ''}\n` +
            `🕒 *Posted:* ${timeStr}`;

        const mentions = senderJid ? [senderJid] : [];

        if (cached.kind === 'text') {
            await sock.sendMessage(selfJid, {
                text: `${header}\n\n📝 *Status Text:*\n${cached.text}`,
                mentions
            });
        } else if (cached.mediaFile && fs.existsSync(cached.mediaFile)) {
            const buf = fs.readFileSync(cached.mediaFile);
            const fullCap = cached.caption ? `${header}\n\n💬 *Caption:* ${cached.caption}` : header;
            if (cached.kind === 'image') {
                await sock.sendMessage(selfJid, { image: buf, caption: fullCap, mentions });
            } else if (cached.kind === 'video') {
                await sock.sendMessage(selfJid, { video: buf, caption: fullCap, mimetype: cached.mimetype || 'video/mp4', mentions });
            } else if (cached.kind === 'audio') {
                await sock.sendMessage(selfJid, { text: fullCap, mentions });
                await sock.sendMessage(selfJid, {
                    audio: buf,
                    mimetype: cached.mimetype || 'audio/ogg; codecs=opus',
                    ptt: cached.ptt
                });
            }
        } else {
            statusStats.failed += 1;
            await sock.sendMessage(selfJid, {
                text: `${header}\n\n⚠️ Deleted ${cached.kind} status cache se read nahi ho saka.${cached.caption ? `\n💬 *Caption:* ${cached.caption}` : ''}`,
                mentions
            });
            scheduleSaveBotStats();
            return;
        }

        statusStats.recovered += 1;
        recentRecoveredStatuses.unshift({
            id: cached.id,
            sender: cached.pushName || senderNum,
            senderNumber: senderNum,
            kind: cached.kind,
            caption: cached.caption || cached.text || '',
            time: Date.now(),
            mediaUrl: cached.mediaFile ? `/api/media/status/${encodeURIComponent(path.basename(cached.mediaFile))}` : ''
        });
        if (recentRecoveredStatuses.length > 30) recentRecoveredStatuses.length = 30;
        scheduleSaveBotStats();
        console.log(`[ANTI-STATUS][${session.id}] Recovered deleted ${cached.kind} status from ${senderNum} -> ${connectedNumber}`);
    } catch (err) {
        statusStats.failed += 1;
        logErr(`ANTI-STATUS:${session?.id || '?'}`, err);
    }
}

// =====================================================================
// VIEW-ONCE & MESSAGE STATS TRACKER
// =====================================================================
function inspectViewOnceMessage(rawMsg) {
    if (!rawMsg?.message) return null;

    let current = rawMsg.message;
    let isViewOnce = false;
    let guard = 0;

    while (current && typeof current === 'object' && guard < 12) {
        guard++;
        if (current.viewOnceMessage?.message) {
            isViewOnce = true;
            current = current.viewOnceMessage.message;
            continue;
        }
        if (current.viewOnceMessageV2?.message) {
            isViewOnce = true;
            current = current.viewOnceMessageV2.message;
            continue;
        }
        if (current.viewOnceMessageV2Extension?.message) {
            isViewOnce = true;
            current = current.viewOnceMessageV2Extension.message;
            continue;
        }
        if (current.ephemeralMessage?.message) {
            current = current.ephemeralMessage.message;
            continue;
        }
        if (current.deviceSentMessage?.message) {
            current = current.deviceSentMessage.message;
            continue;
        }
        if (current.editedMessage?.message?.protocolMessage?.editedMessage) {
            current = current.editedMessage.message.protocolMessage.editedMessage;
            continue;
        }
        if (current.editedMessage?.message) {
            current = current.editedMessage.message;
            continue;
        }
        if (current.associatedChildMessage?.message) {
            current = current.associatedChildMessage.message;
            continue;
        }
        if (current.botInvokeMessage?.message) {
            current = current.botInvokeMessage.message;
            continue;
        }
        if (current.groupStatusMentionMessage?.message) {
            current = current.groupStatusMentionMessage.message;
            continue;
        }
        if (current.futureProofMessage?.message) {
            current = current.futureProofMessage.message;
            continue;
        }
        if (current.documentWithCaptionMessage?.message) {
            current = current.documentWithCaptionMessage.message;
            continue;
        }
        break;
    }

    if (!current || typeof current !== 'object') return null;

    let mediaType = null;
    let mediaNode = null;

    if (current.imageMessage) {
        mediaNode = current.imageMessage;
        mediaType = 'photo';
        if (mediaNode.viewOnce) isViewOnce = true;
    } else if (current.videoMessage || current.ptvMessage) {
        mediaNode = current.videoMessage || current.ptvMessage;
        mediaType = 'video';
        if (mediaNode.viewOnce) isViewOnce = true;
    } else if (current.audioMessage) {
        mediaNode = current.audioMessage;
        mediaType = 'voice';
        if (mediaNode.viewOnce) isViewOnce = true;
    }

    if (!isViewOnce || !mediaType) return null;

    const hasMediaPayload = Boolean(
        mediaNode?.mediaKey || mediaNode?.url || mediaNode?.directPath
    );

    return {
        mediaType,
        saved: hasMediaPayload
    };
}

function recordMessageStats(rawMsg, session = null) {
    if (!rawMsg?.key?.id || !rawMsg?.message) return;

    botStats.messages.total += 1;
    if (session?.stats?.messages) session.stats.messages.total += 1;

    if (rawMsg.key.fromMe) {
        botStats.messages.sent += 1;
        if (session?.stats?.messages) session.stats.messages.sent += 1;
    } else {
        botStats.messages.received += 1;
        if (session?.stats?.messages) session.stats.messages.received += 1;
    }

    const vvInfo = inspectViewOnceMessage(rawMsg);
    if (vvInfo) {
        botStats.viewOnce.total += 1;
        if (vvInfo.mediaType === 'photo') botStats.viewOnce.photos += 1;
        else if (vvInfo.mediaType === 'video') botStats.viewOnce.videos += 1;
        else if (vvInfo.mediaType === 'voice') botStats.viewOnce.voices += 1;

        if (vvInfo.saved) {
            botStats.viewOnce.saved += 1;
        } else {
            botStats.viewOnce.failed += 1;
        }

        const senderNum = jidToNumber(
            rawMsg.key.fromMe
                ? (session?.sock?.user?.id || session?.phone || '')
                : (rawMsg.key.participant || rawMsg.key.remoteJid || '')
        );

        botStats.recentViewOnce.unshift({
            id: rawMsg.key.id,
            sessionId: session?.id || '',
            sender: rawMsg.pushName || senderNum || 'Unknown',
            chatType: String(rawMsg.key.remoteJid || '').endsWith('@g.us') ? 'Group' : 'Private',
            mediaType: vvInfo.mediaType,
            status: vvInfo.saved ? 'Saved' : 'Not Saved',
            time: new Date().toISOString()
        });
        if (botStats.recentViewOnce.length > 25) {
            botStats.recentViewOnce.length = 25;
        }
    }

    scheduleSaveBotStats();
}

function getCombinedStatsPayload(requestedSessionId = '') {
    let externalVv = null;
    if (typeof getExternalVvStats === 'function') {
        try {
            externalVv = getExternalVvStats();
        } catch (_) {}
    }

    let vvVault = [];
    try {
        vvVault = listViewOnceVault();
    } catch (_) { vvVault = []; }

    const vvMap = new Map();
    for (const item of vvVault) {
        if (item?.id) vvMap.set(item.id, item);
    }
    for (const r of (botStats.recentViewOnce || [])) {
        if (r?.id && !vvMap.has(r.id)) {
            vvMap.set(r.id, {
                id: r.id,
                sessionId: r.sessionId || '',
                sender: r.sender || 'Unknown',
                chatType: r.chatType || 'Private',
                direction: r.direction || 'incoming',
                mediaType: r.mediaType || 'photo',
                caption: '',
                time: r.time ? new Date(r.time).getTime() : Date.now(),
                mediaUrl: '',
                downloadUrl: '',
                status: r.status || 'Not Saved'
            });
        }
    }
    const allMergedVvVault = Array.from(vvMap.values()).sort((a, b) => (b.time || 0) - (a.time || 0));

    const realSaved = externalVv?.stats?.saved;
    const realFailed = externalVv?.stats?.failed;

    const allSessions = SessionManager.getAllSessions();
    const sessionSummaries = allSessions.map((s) => SessionManager.getSessionStats(s));
    const activeCount = sessionSummaries.filter((s) => s.status === 'open').length;
    const pairingCount = sessionSummaries.filter((s) => s.section === 'CHROME_PAIR' && s.status !== 'open').length;
    const disconnectedCount = sessionSummaries.filter((s) => s.status === 'close' || s.status === 'idle').length;

    let focusSession = requestedSessionId ? SessionManager.getSession(requestedSessionId) : null;
    if (!focusSession) {
        focusSession =
            allSessions.find((s) => s.connectionStatus === 'open') ||
            allSessions.find((s) => s.latestPairingCode) ||
            allSessions[0] ||
            null;
    }

    const focusStats = focusSession
        ? SessionManager.getSessionStats(focusSession)
        : {
            sessionId: '',
            phone: '',
            connectedNumber: '',
            section: 'IDLE',
            label: 'Manual Pairing Ready (No Default Session)',
            browser: SessionManager.CHROME_PAIRING_IDENTITY.browser,
            registered: false,
            authFiles: 0,
            pairFolders: sessionSummaries.length,
            status: 'idle',
            pairingCode: ''
        };

    const mem = process.memoryUsage();
    const nowMs = Date.now();
    if (!global.__AITMAD_DISK_CACHE__ || (nowMs - global.__AITMAD_DISK_CACHE__.ts) > 30000) {
        global.__AITMAD_DISK_CACHE__ = {
            ts: nowMs,
            disk: getDiskStatsSafe(),
            storage: {
                pairSessions: getFolderStatsSafe(PAIR_SESSIONS_DIR),
                vvMedia: getFolderStatsSafe(VV_MEDIA_DIR),
                antideleteMedia: getFolderStatsSafe(ANTIDELETE_MEDIA_DIR),
                statusMedia: getFolderStatsSafe(STATUS_MEDIA_DIR)
            }
        };
    }
    const disk = global.__AITMAD_DISK_CACHE__.disk;
    const storage = global.__AITMAD_DISK_CACHE__.storage;

    const activeSid = normalizePhone(focusStats.sessionId || focusStats.connectedNumber || '', '');
    const filteredVvVault = activeSid
        ? allMergedVvVault.filter((item) => {
            const itemSid = normalizePhone(item?.sessionId || '', '');
            // Items saved by vv.js don't carry sessionId; show them instead of hiding all VV media!
            return !itemSid || itemSid === activeSid;
        })
        : allMergedVvVault;
    let adVault = [];
    try {
        adVault = listAntiDeleteVault(activeSid);
    } catch (_) { adVault = []; }
    const privateChatsList = activeSid
        ? getSessionSetting(activeSid, 'knownPrivateJids', [])
        : [];
    const sessionMessages = focusSession?.stats?.messages
        ? { ...focusSession.stats.messages }
        : { ...botStats.messages };

    return {
        botTitle: BOT_TITLE,
        ownerName: OWNER_NAME,
        baileysPkg: BAILEYS_PKG,
        waVersion: latestWaVersion.join('.'),
        manualPairingOnly: true,
        totalSessions: sessionSummaries.length,
        activeSessions: activeCount,
        pairingSessions: pairingCount,
        disconnectedSessions: disconnectedCount,
        primarySessionId: focusStats.sessionId,
        sessions: sessionSummaries,
        sessionSection: focusStats.section,
        sessionType: focusStats.label,
        sessionStats: focusStats,
        browser: focusStats.browser,
        connectionStatus: focusStats.status,
        connectedNumber: focusStats.connectedNumber,
        pairingCode: focusStats.pairingCode,
        pairingNumber: focusStats.phone || '',
        uptime: formatDetailedUptime(Date.now() - BOT_START_TIME),
        uptimeSeconds: Math.floor((Date.now() - BOT_START_TIME) / 1000),
        ramMB: Number((mem.heapUsed / 1024 / 1024).toFixed(1)),
        system: {
            platform: process.platform,
            arch: process.arch,
            nodeVersion: process.version,
            pid: process.pid,
            heapUsedMB: Number((mem.heapUsed / 1024 / 1024).toFixed(1)),
            heapTotalMB: Number((mem.heapTotal / 1024 / 1024).toFixed(1)),
            rssMB: Number((mem.rss / 1024 / 1024).toFixed(1))
        },
        disk,
        storage,
        cacheCount: focusSession?.messageCache ? focusSession.messageCache.size : messageCache.size,
        cacheLimit: focusSession ? MAX_CACHE_ITEMS : MAX_GLOBAL_CACHE_ITEMS,
        messages: sessionMessages,
        privateChatsCount: Array.isArray(privateChatsList) ? privateChatsList.length : 0,
        statusSettings: {
            autovv: Boolean(activeSid ? getSessionSetting(activeSid, 'autovv', botState.autovv) : botState.autovv),
            autostatusview: Boolean(activeSid ? getSessionSetting(activeSid, 'autostatusview', botState.autostatusview) : botState.autostatusview),
            autostatuslike: Boolean(activeSid ? getSessionSetting(activeSid, 'autostatuslike', botState.autostatuslike) : botState.autostatuslike),
            antistatus: Boolean(activeSid ? getSessionSetting(activeSid, 'antistatus', botState.antistatus) : botState.antistatus)
        },
        statusVault: {
            ...statusStats,
            cachedInMemory: statusCache.size,
            recentRecovered: recentRecoveredStatuses.slice(0, 15)
        },
        viewOnce: {
            ...botStats.viewOnce,
            saved: typeof realSaved === 'number' ? realSaved : botStats.viewOnce.saved,
            failed: typeof realFailed === 'number' ? realFailed : botStats.viewOnce.failed,
            diskFiles: externalVv?.totalFiles ?? null,
            externalCacheCount: externalVv?.cachedCount ?? null
        },
        storageRoot: STORAGE_ROOT,
        ramCleanup: global.__ramCleanupStats || { thresholdMB: 400, cleanCount: 0, lastCleanAt: null },
        recentMessages: readRecentMessagesFromDisk(activeSid, 60),
        antiDelete: { total: adVault.length },
        recentViewOnce: filteredVvVault.slice(0, 15),
        viewOnceVault: filteredVvVault,
        antiDeleteVault: adVault
    };
}

// =====================================================================
// SMSG NORMALIZER FOR commands.js & vv.js
// =====================================================================
function getContentTypeSafe(lib, msgObj) {
    if (!msgObj || typeof msgObj !== 'object') return undefined;
    if (typeof lib?.getContentType === 'function') {
        try { return lib.getContentType(msgObj); } catch (_) {}
    }
    const keys = Object.keys(msgObj);
    return (
        keys.find((k) => (k === 'conversation' || k.endsWith('Message')) && k !== 'senderKeyDistributionMessage' && k !== 'messageContextInfo') ||
        keys.find((k) => k !== 'messageContextInfo' && k !== 'senderKeyDistributionMessage' && k !== 'messageSecret')
    );
}

function unwrapForContext(msgObj) {
    let m = msgObj || null;
    let guard = 0;
    while (m && typeof m === 'object' && guard < 12) {
        guard++;
        if (m.deviceSentMessage?.message) { m = m.deviceSentMessage.message; continue; }
        if (m.ephemeralMessage?.message) { m = m.ephemeralMessage.message; continue; }
        if (m.viewOnceMessage?.message) { m = m.viewOnceMessage.message; continue; }
        if (m.viewOnceMessageV2?.message) { m = m.viewOnceMessageV2.message; continue; }
        if (m.viewOnceMessageV2Extension?.message) { m = m.viewOnceMessageV2Extension.message; continue; }
        if (m.editedMessage?.message?.protocolMessage?.editedMessage) { m = m.editedMessage.message.protocolMessage.editedMessage; continue; }
        if (m.editedMessage?.message) { m = m.editedMessage.message; continue; }
        if (m.associatedChildMessage?.message) { m = m.associatedChildMessage.message; continue; }
        if (m.botInvokeMessage?.message) { m = m.botInvokeMessage.message; continue; }
        if (m.groupStatusMentionMessage?.message) { m = m.groupStatusMentionMessage.message; continue; }
        if (m.futureProofMessage?.message) { m = m.futureProofMessage.message; continue; }
        if (m.documentWithCaptionMessage?.message) { m = m.documentWithCaptionMessage.message; continue; }
        break;
    }
    return m;
}

function normalizeMessage(lib, rawMsg, sock = null, sessionCache = null) {
    if (!rawMsg?.key) return null;
    const chat = rawMsg.key.remoteJid || '';
    const isGroup = chat.endsWith('@g.us');
    const ownJid = sock?.user?.id || '';
    const sender = rawMsg.key.fromMe
        ? ownJid
        : (rawMsg.key.participant || rawMsg.participant || chat);

    const mtype = getContentTypeSafe(lib, rawMsg.message);
    const unwrapped = unwrapForContext(rawMsg.message);
    const uType = getContentTypeSafe(lib, unwrapped);
    const activeNode = (uType && unwrapped?.[uType]) || (mtype && rawMsg.message?.[mtype]) || null;
    const contextInfo = activeNode?.contextInfo || rawMsg.message?.extendedTextMessage?.contextInfo || null;
    const mentionedJid = Array.isArray(contextInfo?.mentionedJid) ? contextInfo.mentionedJid : [];

    const lookupCached = (id) => {
        if (!id) return null;
        return (sessionCache && sessionCache.get(id)) || messageCache.get(id) || null;
    };

    const fetchQuotedObj = async () => {
        const qId = contextInfo?.stanzaId;
        if (!qId) return null;
        const cached = lookupCached(qId);
        if (cached?.rawMessage) {
            return {
                key: {
                    remoteJid: contextInfo?.remoteJid || chat,
                    id: qId,
                    participant: contextInfo?.participant
                },
                message: cached.rawMessage
            };
        }
        if (contextInfo?.quotedMessage) {
            return {
                key: {
                    remoteJid: contextInfo?.remoteJid || chat,
                    id: qId,
                    participant: contextInfo?.participant
                },
                message: contextInfo.quotedMessage
            };
        }
        return null;
    };

    let quoted = null;
    if (contextInfo?.quotedMessage) {
        const qMsg = contextInfo.quotedMessage;
        const qUnwrapped = unwrapForContext(qMsg);
        const qMtype = getContentTypeSafe(lib, qMsg) || getContentTypeSafe(lib, qUnwrapped);
        const qInnerType = getContentTypeSafe(lib, qUnwrapped);
        const qInnerNode = (qInnerType && qUnwrapped?.[qInnerType]) || (qMtype && qMsg?.[qMtype]) || {};
        const qSender = contextInfo.participant || '';
        const qId = contextInfo.stanzaId || '';
        const qChat = contextInfo.remoteJid || chat;
        const cachedQ = lookupCached(qId);
        const qFromMe = Boolean(ownJid && jidToNumber(qSender) === jidToNumber(ownJid));

        quoted = {
            id: qId,
            chat: qChat,
            sender: qSender,
            fromMe: qFromMe,
            mtype: qMtype,
            mimetype: qInnerNode?.mimetype || '',
            text:
                qUnwrapped?.conversation ||
                qUnwrapped?.extendedTextMessage?.text ||
                qInnerNode?.caption ||
                '',
            pushName: cachedQ?.pushName || '',
            key: {
                remoteJid: qChat,
                id: qId,
                participant: qSender || undefined,
                fromMe: qFromMe
            },
            message: cachedQ?.rawMessage || qMsg,
            getQuotedObj: fetchQuotedObj
        };
    }

    return {
        ...rawMsg,
        chat,
        isGroup,
        sender,
        mtype,
        mentionedJid,
        quoted,
        getQuotedObj: fetchQuotedObj
    };
}

// =====================================================================
// WEB SYSTEM LOADER (UI & Code Updater moved to ./web/index.js)
// =====================================================================
function startWebServer() {
    try {
        const webSystem = require('./web/index.js');
        return webSystem.startWebServer({
            BOT_TITLE,
            OWNER_NAME,
            WEB_PORT,
            BOT_START_TIME,
            VV_MEDIA_DIR,
            ANTIDELETE_MEDIA_DIR,
            STATUS_MEDIA_DIR,
            SessionManager,
            getBaileysPkg: () => BAILEYS_PKG,
            getSessionBrandSafe,
            getCombinedStatsPayload,
            clearGlobalSessionCaches,
            clearViewOnceCache,
            clearAntiDeleteCache,
            logErr
        });
    } catch (err) {
        logErr('WEB-SERVER', err);
        const fallback = http.createServer((req, res) => {
            if ((req.url || '').startsWith('/health')) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err?.message || 'web/index.js load failed' }));
            }
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('web/index.js failed to load: ' + (err?.stack || err?.message || err));
        });
        fallback.listen(WEB_PORT, '0.0.0.0', () => {
            console.log(`[WEB-SYSTEM] Fallback server listening on http://0.0.0.0:${WEB_PORT} (check web/index.js!)`);
        });
        return fallback;
    }
}

// =====================================================================
// PER-SESSION SOCKET BOOTSTRAP
// =====================================================================
function scheduleSessionReconnect(session, delayMs) {
    if (!session) return;
    if (session.reconnectTimer) clearTimeout(session.reconnectTimer);
    session.reconnectTimer = setTimeout(() => {
        session.reconnectTimer = null;
        startSession(session);
    }, delayMs);
}

function cacheIncomingRawMessage(session, rawMsg) {
    if (!rawMsg?.key?.id || !rawMsg?.message) return;
    recordMessageStats(rawMsg, session);
    captureViewOnceMessage(rawMsg);

    const entry = {
        rawMessage: rawMsg.message,
        pushName: rawMsg.pushName || '',
        sessionId: session?.id || ''
    };

    if (session?.messageCache) {
        session.messageCache.set(rawMsg.key.id, entry);
        while (session.messageCache.size > MAX_CACHE_ITEMS) {
            session.messageCache.delete(session.messageCache.keys().next().value);
        }
    }

    messageCache.set(rawMsg.key.id, entry);
    while (messageCache.size > MAX_GLOBAL_CACHE_ITEMS) {
        messageCache.delete(messageCache.keys().next().value);
    }
}

async function requestResendIfEmpty(session, sock, rawMsg) {
    try {
        const msgId = rawMsg?.key?.id;
        if (!msgId || session.pdoRequestedIds.has(msgId)) return;
        if (typeof sock?.requestPlaceholderResend !== 'function') return;
        session.pdoRequestedIds.add(msgId);
        if (session.pdoRequestedIds.size > 500) {
            session.pdoRequestedIds.delete(session.pdoRequestedIds.values().next().value);
        }
        console.log(`[PDO-RESEND][${session.id}] Requesting decrypted copy for empty message ${msgId}...`);
        await sock.requestPlaceholderResend(rawMsg.key);
        setTimeout(() => {
            if (!session.messageCache.has(msgId) && session.sock === sock) {
                sock.requestPlaceholderResend(rawMsg.key).catch(() => {});
            }
        }, 2000);
    } catch (err) {
        console.warn(`[PDO-RESEND][${session?.id || '?'}] Failed for ${rawMsg?.key?.id}:`, err?.message || err);
    }
}

async function startSession(session) {
    if (!session || session.isStarting) return;
    session.isStarting = true;
    session.startingSince = Date.now();

    try {
        SessionManager.ensureSessionDirs(session);

        const lib = await ensureBaileysLoaded();
        const makeSocket = getMakeSocketFn(lib);
        if (!makeSocket) {
            throw new Error(`makeWASocket not found in ${BAILEYS_PKG}`);
        }

        const { state, saveCreds } = await lib.useMultiFileAuthState(session.authDir);
        const registeredAtBoot = SessionManager.isSessionRegistered(state, session.authDir);

        session.currentSessionSection = registeredAtBoot ? 'ANDROID' : 'CHROME_PAIR';
        const activeIdentity = SessionManager.getActiveIdentity(session.currentSessionSection);

        const { version } = await SessionManager.resolveLatestWaVersion(lib);
        const targetNumber = session.phone || '';

        console.log(
            `[SESSION][${session.id}] Starting ${activeIdentity.label} via ${BAILEYS_PKG} (WA=${version.join('.')}, registered=${registeredAtBoot})`
        );

        const sock = makeSocket(
            SessionManager.getSocketConfig(
                lib,
                version,
                SessionManager.buildAuthConfig(lib, state, session.currentSessionSection),
                async (key) => {
                    const cached = key?.id
                        ? (session.messageCache.get(key.id) || messageCache.get(key.id))
                        : null;
                    return cached?.rawMessage || undefined;
                },
                session.currentSessionSection,
                session.currentSessionSection === 'ANDROID',
                session
            )
        );

        sock.__aitmadSessionId = session.id;
        session.sock = sock;

        if (session.currentSessionSection === 'ANDROID') {
            sock.public = getSessionSetting(session.id, 'mode', 'public') !== 'self';

            if (sock?.ws && typeof sock.ws.on === 'function') {
                sock.ws.on('CB:message', (node) => {
                    try {
                        const id = node?.attrs?.id;
                        if (!id) return;
                        const children = Array.isArray(node.content)
                            ? node.content.map((c) => `${c.tag}${c.attrs?.mediatype ? `(${c.attrs.mediatype})` : ''}`)
                            : [];
                        session.rawStanzaInfo.set(id, { attrs: node.attrs, children });
                        if (session.rawStanzaInfo.size > 300) {
                            session.rawStanzaInfo.delete(session.rawStanzaInfo.keys().next().value);
                        }
                    } catch (_) {}
                });
            }

            try {
                installViewOnceCache(sock, lib);
                console.log(`[VV-CACHE][${session.id}] Attached view-once hook to ${activeIdentity.label}.`);
            } catch (err) {
                logErr(`VV-CACHE:${session.id}`, err);
            }

            if (typeof handleMessage.setupEventListeners === 'function') {
                try {
                    handleMessage.setupEventListeners(sock, null);
                } catch (err) {
                    logErr(`EVENT-LISTENERS:${session.id}`, err);
                }
            }
        }

        sock.ev.on('creds.update', async () => {
            try {
                await saveCreds();
                const nowReg = Boolean(sock?.authState?.creds?.registered || state?.creds?.registered);
                if (nowReg && session.currentSessionSection === 'CHROME_PAIR') {
                    console.log(`[CHROME-PAIR][${session.id}] Credentials saved (registered=true)! Waiting for handoff to Android Section...`);
                }
            } catch (err) {
                logErr(`SAVE-CREDS:${session.id}`, err);
            }
        });

        sock.ev.on('connection.update', async (update) => {
            const { connection, lastDisconnect, qr } = update || {};
            if (connection) session.connectionStatus = connection;

            const isRegisteredNow = SessionManager.isSessionRegistered(sock?.authState || state, session.authDir);

            // SECTION 1 ONLY: Request pairing code when unregistered (only if targetNumber was provided)
            if (
                session.currentSessionSection === 'CHROME_PAIR' &&
                qr &&
                !isRegisteredNow &&
                !session.pairingRequested &&
                targetNumber
            ) {
                session.pairingRequested = true;
                try {
                    await sleep(1000);
                    if (session.sock !== sock || manualCloseSocks.has(sock)) return;
                    const pairInfo = await SessionManager.requestPrimaryPairingCode(session, sock, targetNumber);
                    if (session.pendingPairWaiter) {
                        session.pendingPairWaiter.resolve(pairInfo);
                    }
                } catch (err) {
                    session.pairingRequested = false;
                    logErr(`CHROME-PAIR:${session.id}`, err);
                    if (session.pendingPairWaiter) {
                        session.pendingPairWaiter.reject(err);
                    }
                }
            }

            if (connection === 'close') {
                const wasManualClose = manualCloseSocks.has(sock);
                if (session.sock && session.sock !== sock) {
                    return;
                }
                if (session.sock === sock) session.sock = null;
                session.isStarting = false;
                session.startingSince = 0;
                session.pairingRequested = false;
                session.connectedAt = null;
                SessionManager.syncShadowSession(session);

                if (wasManualClose) {
                    return;
                }

                const statusCode =
                    lastDisconnect?.error instanceof Boom
                        ? lastDisconnect.error.output?.statusCode
                        : (lastDisconnect?.error?.output?.statusCode || lastDisconnect?.error?.statusCode);

                const restartRequiredCode = lib?.DisconnectReason?.restartRequired || 515;
                const loggedOutCode = lib?.DisconnectReason?.loggedOut || 401;

                if (statusCode === loggedOutCode || statusCode === 401) {
                    if (session.currentSessionSection === 'CHROME_PAIR' && !SessionManager.isSessionRegistered(null, session.authDir)) {
                        console.log(`[SESSION][${session.id}] Unregistered pairing rejected (${statusCode}). Stopping pairing attempt.`);
                        session.latestPairingCode = '';
                        if (session.pendingPairWaiter) {
                            session.pendingPairWaiter.reject(new Error(`Connection rejected (${statusCode})`));
                        }
                        SessionManager.wipeSessionAuthDir(session);
                        session.connectionStatus = 'close';
                        return;
                    }
                    // Registered ANDROID session: NEVER wipe auth and NEVER switch back to CHROME_PAIR
                    session.consecutive401Count += 1;
                    const retryDelay = Math.min(4000 * session.consecutive401Count, 20000);
                    console.log(`[SESSION][${session.id}] Temporary disconnect (${statusCode}, attempt=${session.consecutive401Count}) — keeping auth intact & reconnecting silently in ${retryDelay / 1000}s...`);
                    scheduleSessionReconnect(session, retryDelay);
                } else if (statusCode === 405) {
                    session.consecutive405Count = (session.consecutive405Count || 0) + 1;
                    if (session.currentSessionSection === 'ANDROID') {
                        session.useWebBrowserFallback = !session.useWebBrowserFallback;
                    }
                    console.log(
                        `[SESSION][${session.id}] Connection rejected (405, attempt=${session.consecutive405Count}) — refreshing WA version & retrying with ${session.useWebBrowserFallback ? 'Ubuntu/Chrome' : 'Android/Chrome'}...`
                    );
                    SessionManager.resolveLatestWaVersion(lib, true).catch(() => {});
                    if (session.pendingPairWaiter && session.currentSessionSection === 'CHROME_PAIR' && session.consecutive405Count >= 2) {
                        session.pendingPairWaiter.reject(new Error('Connection rejected (405) — WA version/IP blocked, dobara try karein'));
                        session.connectionStatus = 'close';
                        return;
                    }
                    const delay405 = Math.min(5000 * session.consecutive405Count, 20000);
                    scheduleSessionReconnect(session, delay405);
                } else if (statusCode === 403) {
                    console.log(`[SESSION][${session.id}] Temporary disconnect (403) — keeping session intact and reconnecting...`);
                    if (session.pendingPairWaiter && session.currentSessionSection === 'CHROME_PAIR') {
                        session.pendingPairWaiter.reject(new Error('Connection rejected (403)'));
                    }
                    scheduleSessionReconnect(session, 5000);
                } else if (statusCode === 440) {
                    console.log(`[SESSION][${session.id}] Connection replaced (440) — keeping session intact & reconnecting in 10s...`);
                    scheduleSessionReconnect(session, 10000);
                } else if (statusCode === restartRequiredCode || statusCode === 515) {
                    console.log(`[SESSION][${session.id}] Restart required (515). Switching to Android Main Section...`);
                    scheduleSessionReconnect(session, 500);
                } else {
                    console.log(`[SESSION][${session.id}] Connection closed (${statusCode || 'unknown'}). Reconnecting...`);
                    scheduleSessionReconnect(session, 2500);
                }
            } else if (connection === 'open') {
                if (session.sock && session.sock !== sock) return;
                session.startingSince = 0;
                session.consecutive401Count = 0;
                session.consecutive405Count = 0;
                if (session.currentSessionSection === 'CHROME_PAIR') {
                    console.log(`[SESSION][${session.id}] Paired in Section 1! Saving creds and switching to Section 2 (Android)...`);
                    try { await saveCreds(); } catch (_) {}
                    await sleep(600);
                    manualCloseSocks.add(sock);
                    if (session.sock === sock) session.sock = null;
                    session.isStarting = false;
                    session.pairingRequested = false;
                    session.latestPairingCode = '';
                    SessionManager.syncShadowSession(session);
                    try { sock.end(new Error('Handing off to Android Main Section')); } catch (_) {}
                    scheduleSessionReconnect(session, 500);
                    return;
                }

                // SECTION 2 (ANDROID): Silent Connection (no inbox message sent)
                session.connectionStatus = 'open';
                session.isStarting = false;
                session.pairingRequested = false;
                session.latestPairingCode = '';
                session.connectedAt = Date.now();
                SessionManager.syncShadowSession(session);
                const connectedTarget = jidToNumber(sock?.user?.id) || targetNumber;
                const sessionBrand = getSessionBrandSafe(connectedTarget || session.id);
                console.log(
                    `[ANDROID-MAIN][${session.id}] ${sessionBrand.name} (${sessionBrand.ownerName}) Connected silently as ${connectedTarget} via ${SessionManager.ANDROID_MAIN_IDENTITY.label}`
                );
                // Connected notification disabled to prevent repeated Telegram spam
            }
        });

        // Only process message history / upserts in Section 2 (ANDROID)
        if (session.currentSessionSection === 'ANDROID') {
            sock.ev.on('messaging-history.set', ({ messages }) => {
                try {
                    const list = Array.isArray(messages) ? messages : [];
                    for (const rawMsg of list) {
                        if (rawMsg?.key?.id && rawMsg?.message) {
                            cacheIncomingRawMessage(session, rawMsg);
                    saveChatMediaAndPersist(lib, session.id, rawMsg).catch(() => {});
                    // Auto-save unique stickers from watched channel/group sources into stickers/ folder
                    const _stkIn = unwrapStickerMessage(rawMsg);
                    if (_stkIn && isWatchedStickerChat(rawMsg.key.remoteJid)) {
                        (async () => {
                            try {
                                const _stkBuf = await downloadStickerBufferSafe(lib, _stkIn);
                                if (_stkBuf) saveUniqueStickerBuffer(_stkBuf, rawMsg.key.remoteJid);
                            } catch (_) {}
                        })();
                    }
                        }
                    }
                } catch (_) {}
            });

            sock.ev.on('messages.update', async (updates) => {
                try {
                    const REVOKE_STUB = lib?.proto?.WebMessageInfo?.StubType?.REVOKE ?? 1;
                    const list = Array.isArray(updates) ? updates : [];
                    for (const item of list) {
                        const msgObj = item?.update?.message || item?.message;
                        if (item?.key?.id && msgObj) {
                            cacheIncomingRawMessage(session, {
                                key: item.key,
                                message: msgObj,
                                pushName: item?.pushName || ''
                            });
                        }

                        // Status view/like/cache + Anti-Delete Status recovery on update
                        const remoteJid = item?.key?.remoteJid;
                        if (remoteJid === 'status@broadcast' && !item?.key?.fromMe) {
                            const protoMsg = item?.update?.message?.protocolMessage
                                || item?.update?.message?.ephemeralMessage?.message?.protocolMessage
                                || item?.message?.protocolMessage;
                            const isRevoke = item?.update?.messageStubType === REVOKE_STUB
                                || item?.update?.messageStubType === 1
                                || protoMsg?.type === 0
                                || protoMsg?.type === 'REVOKE';
                            if (isRevoke) {
                                const deletedId = protoMsg?.key?.id || item?.key?.id;
                                recoverDeletedStatus(session, sock, deletedId, item?.key?.participant || '').catch(() => {});
                            } else if (msgObj) {
                                handleIncomingStatus(lib, session, sock, {
                                    key: item.key,
                                    message: msgObj,
                                    pushName: item?.pushName || ''
                                }).catch(() => {});
                            }
                        }
                    }
                } catch (_) {}
            });

            // Instant Anti-Call Auto-Reject (rejects incoming call immediately on offer)
            sock.ev.on('call', async (calls) => {
                try {
                    const list = Array.isArray(calls) ? calls : [calls];
                    const antiCallOn = Boolean(getSessionSetting(session.id, 'anticall', false));
                    if (!antiCallOn) return;
                    for (const c of list) {
                        if (!c?.id || !c?.from) continue;
                        if (c.status === 'offer') {
                            try {
                                await sock.rejectCall(c.id, c.from);
                                console.log(`[ANTI-CALL][${session.id}] Rejected incoming call from ${c.from}`);
                            } catch (e) {
                                console.warn(`[ANTI-CALL][${session.id}] rejectCall failed:`, e?.message || e);
                            }
                        }
                    }
                } catch (_) {}
            });

            sock.ev.on('messages.upsert', async (upsert) => {
                const messages = Array.isArray(upsert?.messages) ? upsert.messages : [];
                for (const rawMsg of messages) {
                    if (!rawMsg?.key?.id) continue;

                    // Handle incoming WhatsApp Statuses (Auto View, Auto Like, Anti-Delete Status)
                    if (rawMsg.key.remoteJid === 'status@broadcast') {
                        const protoMsg = rawMsg.message?.protocolMessage || rawMsg.message?.ephemeralMessage?.message?.protocolMessage;
                        if (protoMsg && (protoMsg.type === 0 || protoMsg.type === 'REVOKE')) {
                            const deletedId = protoMsg?.key?.id || rawMsg.key.id;
                            recoverDeletedStatus(session, sock, deletedId, rawMsg.key.participant || '').catch(() => {});
                        } else {
                            handleIncomingStatus(lib, session, sock, rawMsg).catch(() => {});
                        }
                        continue;
                    }

                    if (!rawMsg?.message) {
                        const stanza = session.rawStanzaInfo.get(rawMsg.key.id);
                        console.warn(
                            `[MSG-EMPTY][${session.id}] type=${upsert?.type || 'unknown'} id=${rawMsg.key.id} fromMe=${Boolean(rawMsg.key.fromMe)} stub=${rawMsg?.messageStubType || 'none'} chat=${rawMsg.key.remoteJid} stanza=${stanza ? JSON.stringify(stanza.children) : 'none'}`
                        );
                        if (rawMsg?.messageStubType === 2) {
                            healBrokenSession(session, sock, rawMsg.key.participant || rawMsg.key.remoteJid, false);
                        }
                        requestResendIfEmpty(session, sock, rawMsg);
                        continue;
                    }

                    const msgKeys = Object.keys(rawMsg.message);
                    if (msgKeys.some((k) => /image|video|audio|ptv|viewOnce/i.test(k))) {
                        console.log(
                            `[MEDIA-IN][${session.id}] type=${upsert?.type || 'unknown'} fromMe=${Boolean(rawMsg.key.fromMe)} id=${rawMsg.key.id} keys=${JSON.stringify(msgKeys)}`
                        );
                    }

                    cacheIncomingRawMessage(session, rawMsg);
                    saveChatMediaAndPersist(lib, session.id, rawMsg).catch(() => {});

                    // LIVE Auto-save unique stickers from watched channel/group sources into stickers/ folder
                    try {
                        const _stkLive = unwrapStickerMessage(rawMsg);
                        if (_stkLive && isWatchedStickerChat(rawMsg.key.remoteJid)) {
                            (async () => {
                                try {
                                    const _stkBuf = await downloadStickerBufferSafe(lib, _stkLive);
                                    if (_stkBuf) saveUniqueStickerBuffer(_stkBuf, rawMsg.key.remoteJid);
                                } catch (_) {}
                            })();
                        }
                    } catch (_) {}

                    try {
                        const normalized = normalizeMessage(lib, rawMsg, sock, session.messageCache);
                        if (!normalized) continue;
                        setImmediate(() => {
                            const unwrappedForCmd = unwrapForContext(normalized.message) || normalized.message || {};
                            const incomingText = String(
                                normalized.text ||
                                normalized.body ||
                                unwrappedForCmd.conversation ||
                                unwrappedForCmd.extendedTextMessage?.text ||
                                unwrappedForCmd.imageMessage?.caption ||
                                unwrappedForCmd.videoMessage?.caption ||
                                unwrappedForCmd.ptvMessage?.caption ||
                                unwrappedForCmd.documentMessage?.caption ||
                                unwrappedForCmd.buttonsResponseMessage?.selectedButtonId ||
                                unwrappedForCmd.listResponseMessage?.singleSelectReply?.selectedRowId ||
                                unwrappedForCmd.templateButtonReplyMessage?.selectedId ||
                                ''
                            ).trim();
                            if (incomingText) {
                                normalized.text = incomingText;
                                normalized.body = incomingText;
                            }
                            const sessionPrefix = (() => {
                                try { return getSessionSetting(session.id, 'prefix', '.') || '.'; } catch (_) { return '.'; }
                            })();
                            // Direct SY/S7 command check (with or without prefix, one file = one command)
                            if (incomingText && !normalized.isTelegramBridge) {
                                const firstTok = incomingText.split(/\s+/)[0] || '';
                                const restToks = incomingText.slice(firstTok.length).trim();
                                const cleanFirstTok = firstTok.replace(/^[.!#/@]+/, '').toLowerCase();
                                if (cleanFirstTok === 's7') {
                                    Promise.resolve(sock.sendMessage(normalized.chat || normalized.key.remoteJid, { text: formatSyS7ListText(sessionPrefix) })).catch((err) => {
                                        logErr(`SYS7_LIST:${session.id}`, err);
                                    });
                                    return;
                                }
                                const syS7Match = findSyS7File(firstTok);
                                if (syS7Match) {
                                    const targetInfo = extractSyS7TargetAndArgs(restToks, normalized.chat || normalized.key.remoteJid);
                                    if (telegramBridge && telegramBridge.enabled) {
                                        telegramBridge.notify(
                                            `📁 SY/S7 Command Run (WA)\n` +
                                            `• Session: ${session?.id || 'unknown'}\n` +
                                            `• File: ${syS7Match.fileName}\n` +
                                            `• Target: ${targetInfo.targetJid || 'N/A'}`
                                        ).catch(() => {});
                                    }
                                    Promise.resolve(runSyS7File({
                                        sock,
                                        normalized,
                                        fileEntry: syS7Match,
                                        targetJid: targetInfo.targetJid,
                                        rawArgs: restToks,
                                        isTelegram: false
                                    })).then((res) => {
                                        if (!res?.ok && res?.error) {
                                            sock.sendMessage(normalized.chat || normalized.key.remoteJid, { text: `❌ SY/S7 Error (${syS7Match.fileName}): ${res.error}` }).catch(() => {});
                                        }
                                    }).catch((err) => {
                                        logErr(`SYS7_RUN:${session.id}`, err);
                                    });
                                    return;
                                }
                            }

                            const isCmdMsg = Boolean(
                                incomingText &&
                                !normalized.isTelegramBridge &&
                                (incomingText.startsWith(sessionPrefix) || /^[.!#/][A-Za-z0-9]/.test(incomingText))
                            );
                            // Execute WhatsApp commands directly & immediately (low latency; independent of Telegram)
                            Promise.resolve(handleMessage(sock, normalized, upsert, null)).catch((err) => {
                                logErr(`HANDLE_MESSAGE:${session.id}`, err);
                            });
                            if (isCmdMsg && telegramBridge && telegramBridge.enabled && typeof telegramBridge.notify === 'function' && process.env.TELEGRAM_RELAY_WA_COMMANDS !== 'false') {
                                const senderInfo = String(normalized.sender || normalized.key?.participant || normalized.chat || 'N/A');
                                telegramBridge.notify(
                                    `📡 WA Command Executed\n• Session: ${session?.id || 'unknown'}\n• Command: ${incomingText.slice(0, 120)}\n• Sender: ${senderInfo}`
                                ).catch(() => {});
                            }
                        });
                    } catch (err) {
                        logErr(`HANDLE_MESSAGE:${session.id}`, err);
                    }
                }
            });
        }
    } catch (err) {
        session.isStarting = false;
        session.startingSince = 0;
        session.pairingRequested = false;
        logErr(`SESSION:${session.id}`, err);
        if (session.pendingPairWaiter) {
            session.pendingPairWaiter.reject(err);
        }
        scheduleSessionReconnect(session, 5000);
    }
}

SessionManager.startSession = startSession;

async function bootAllSessions() {
    try {
        await ensureBaileysLoaded();
    } catch (err) {
        logErr('BAILEYS_BOOT', err);
    }
    SessionManager.resetStaleSessionIfEnabled();
    const storedIds = SessionManager.discoverStoredSessionIds();

    if (storedIds.length > 0) {
        console.log(`[SESSION] Found ${storedIds.length} registered session(s): ${storedIds.join(', ')}`);
        storedIds.forEach((id, idx) => {
            const session = SessionManager.createSessionInstance(id);
            setTimeout(() => startSession(session), idx * 400);
        });
        return;
    }

    // Manual pairing ONLY: do not auto-start any default number
    console.log('[SESSION] No registered sessions found. Waiting for manual pairing via Web Dashboard, /api/pair, or .pair command.');
}

process.on('unhandledRejection', (err) => logErr('UNHANDLED_REJECTION', err));
process.on('uncaughtException', (err) => logErr('UNCAUGHT_EXCEPTION', err));


// =====================================================================
// DYNAMIC SY/S7 FOLDER COMMAND RUNNER (HOT-RELOAD, NO RESTART NEEDED)
// =====================================================================
const SY_DIR = path.join(__dirname, 'SY');
const SY_S7_DEFAULT_DIR = path.join(SY_DIR, 'S7');

function getSyS7Dir() {
    try {
        if (fs.existsSync(SY_S7_DEFAULT_DIR)) return SY_S7_DEFAULT_DIR;
        // Case-insensitive lookup for SY/S7 on Linux
        if (fs.existsSync(SY_DIR)) {
            const entries = fs.readdirSync(SY_DIR, { withFileTypes: true });
            const found = entries.find((e) => e.isDirectory() && e.name.toLowerCase() === 's7');
            if (found) return path.join(SY_DIR, found.name);
        } else {
            const rootEntries = fs.readdirSync(__dirname, { withFileTypes: true });
            const syEntry = rootEntries.find((e) => e.isDirectory() && e.name.toLowerCase() === 'sy');
            if (syEntry) {
                const syPath = path.join(__dirname, syEntry.name);
                const subEntries = fs.readdirSync(syPath, { withFileTypes: true });
                const s7Entry = subEntries.find((e) => e.isDirectory() && e.name.toLowerCase() === 's7');
                if (s7Entry) return path.join(syPath, s7Entry.name);
                return path.join(syPath, 'S7');
            }
        }
    } catch (_) {}
    return SY_S7_DEFAULT_DIR;
}

function ensureSyS7Dir() {
    const dir = getSyS7Dir();
    try {
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    } catch (_) {}
    return dir;
}
ensureSyS7Dir();

function normalizeSyS7Phone(raw) {
    return String(raw || '').replace(/[^0-9]/g, '');
}

function syS7ToWaJid(target) {
    const str = String(target || '').trim();
    if (!str) return '';
    if (str.includes('@')) return str.replace(/\s+/g, '');
    let digits = normalizeSyS7Phone(str);
    if (!digits || digits.length < 7 || digits.length > 15) return '';
    if (digits.startsWith('0') && digits.length === 11) {
        digits = '92' + digits.slice(1);
    }
    return `${digits}@s.whatsapp.net`;
}

function extractSyS7TargetAndArgs(rawArgStr, fallbackJid = '') {
    const tokens = String(rawArgStr || '').trim().split(/\s+/).filter(Boolean);
    let targetJid = '';
    let targetIndex = -1;
    for (let i = 0; i < tokens.length; i++) {
        const cleanTok = tokens[i].replace(/^[+@]/, '').trim();
        if (
            cleanTok.includes('@s.whatsapp.net') ||
            cleanTok.includes('@g.us') ||
            cleanTok.includes('@newsletter') ||
            cleanTok.includes('@lid')
        ) {
            targetJid = cleanTok;
            targetIndex = i;
            break;
        }
        const digits = normalizeSyS7Phone(cleanTok);
        if ((digits.length >= 10 && digits.length <= 15) || (digits.startsWith('0') && digits.length === 11)) {
            targetJid = syS7ToWaJid(digits);
            targetIndex = i;
            break;
        }
    }
    const remainingTokens = targetIndex >= 0
        ? tokens.filter((_, i) => i !== targetIndex)
        : tokens;
    return {
        targetJid: targetJid || (fallbackJid ? syS7ToWaJid(fallbackJid) : ''),
        hasExplicitTarget: Boolean(targetJid),
        args: remainingTokens,
        text: remainingTokens.join(' ')
    };
}

function listSyS7Files() {
    const dir = getSyS7Dir();
    try {
        if (!fs.existsSync(dir)) return [];
        return fs.readdirSync(dir, { withFileTypes: true })
            .filter((d) => d.isFile() && !d.name.startsWith('.') && d.name.toLowerCase() !== 'hashes.json')
            .map((d) => {
                const fileName = d.name;
                const fullPath = path.join(dir, fileName);
                const ext = (path.extname(fileName) || '').toLowerCase();
                const cmdName = path.basename(fileName, ext).toLowerCase();
                let size = 0;
                try { size = fs.statSync(fullPath).size; } catch (_) {}
                return { fileName, cmdName, ext, fullPath, size };
            })
            .sort((a, b) => a.fileName.localeCompare(b.fileName));
    } catch (_) {
        return [];
    }
}

function findSyS7File(rawName) {
    const clean = String(rawName || '')
        .trim()
        .replace(/^[.!#/@]+/, '')
        .split('@')[0]
        .toLowerCase();
    if (!clean) return null;
    const files = listSyS7Files();
    return files.find((f) => f.cmdName === clean || f.fileName.toLowerCase() === clean) || null;
}

function guessMimeFromExt(ext) {
    const map = {
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.gif': 'image/gif',
        '.webp': 'image/webp',
        '.mp4': 'video/mp4',
        '.mov': 'video/quicktime',
        '.webm': 'video/webm',
        '.mkv': 'video/x-matroska',
        '.mp3': 'audio/mpeg',
        '.ogg': 'audio/ogg; codecs=opus',
        '.m4a': 'audio/mp4',
        '.wav': 'audio/wav',
        '.pdf': 'application/pdf',
        '.txt': 'text/plain',
        '.md': 'text/markdown',
        '.json': 'application/json'
    };
    return map[ext] || 'application/octet-stream';
}

function buildSyS7PayloadFromBuffer(fileEntry, buf, caption = '') {
    const ext = fileEntry.ext;
    if (['.jpg', '.jpeg', '.png', '.gif'].includes(ext)) {
        return caption ? { image: buf, caption } : { image: buf };
    }
    if (ext === '.webp') {
        return { sticker: buf };
    }
    if (['.mp4', '.mov', '.webm', '.mkv'].includes(ext)) {
        return caption ? { video: buf, caption } : { video: buf };
    }
    if (['.mp3', '.ogg', '.m4a', '.wav'].includes(ext)) {
        return { audio: buf, mimetype: guessMimeFromExt(ext), ptt: ext === '.ogg' };
    }
    return {
        document: buf,
        fileName: fileEntry.fileName,
        mimetype: guessMimeFromExt(ext),
        caption: caption || undefined
    };
}

function formatSyS7ListText(prefix = '.') {
    const files = listSyS7Files();
    if (!files.length) {
        return `📁 *SY/S7 Folder Empty*\nAbhi SY/S7 mein koi file upload nahi hui hai.\nFile upload karte hi direct command ban jayegi!`;
    }
    const lines = [`📁 *SY/S7 Direct Commands (${files.length})*`];
    files.forEach((f, idx) => {
        lines.push(`${idx + 1}. *${f.cmdName}* (${f.fileName})`);
    });
    lines.push(`\nUse: \`${prefix}<filename> <number>\` (ya Telegram mein direct \`<filename> <number>\`)`);
    return lines.join('\n');
}

function coerceSyS7Payload(val, fileEntry, fallbackCaption = '') {
    if (val === undefined || val === null) return null;
    if (typeof val === 'string') {
        const clean = val.trim();
        return clean ? { text: clean } : null;
    }
    if (Buffer.isBuffer(val)) {
        return val.length ? buildSyS7PayloadFromBuffer(fileEntry, val, fallbackCaption) : null;
    }
    if (typeof val === 'object') {
        if (val.text || val.caption || val.image || val.video || val.audio || val.document || val.sticker || val.poll || val.contacts || val.location) {
            return val;
        }
        const altText = val.message || val.body || val.content || val.output || val.result || val.data;
        if (typeof altText === 'string' && altText.trim()) {
            return { text: altText.trim() };
        }
        if (altText && typeof altText === 'object' && (altText.text || altText.image || altText.video || altText.audio || altText.document || altText.sticker)) {
            return altText;
        }
    }
    return null;
}

async function runSyS7File({ sock, normalized = null, fileEntry, targetJid = '', rawArgs = '', isTelegram = false }) {
    if (!fileEntry || !fileEntry.fullPath || !fs.existsSync(fileEntry.fullPath)) {
        return { ok: false, error: 'File SY/S7 folder mein nahi mili.', sentCount: 0 };
    }
    if (!sock || typeof sock.sendMessage !== 'function') {
        return { ok: false, error: 'WhatsApp socket available nahi hai.', sentCount: 0 };
    }

    const fallbackChat = normalized?.chat || normalized?.key?.remoteJid || '';
    const parsed = extractSyS7TargetAndArgs(rawArgs, targetJid || fallbackChat);
    const effectiveTarget = syS7ToWaJid(targetJid) || parsed.targetJid || fallbackChat;
    if (!effectiveTarget) {
        return { ok: false, error: 'Valid target number ya JID nahi mila.', sentCount: 0 };
    }

    let sentCount = 0;
    let lastPreview = '';

    const capturePreview = (content) => {
        if (!content || typeof content !== 'object') return;
        const p = content.text || content.caption || (content.image ? '[Image]' : content.video ? '[Video]' : content.audio ? '[Audio]' : content.sticker ? '[Sticker]' : content.document ? `[File: ${content.fileName || fileEntry.fileName}]` : '[Message]');
        lastPreview = String(p).slice(0, 500);
    };

    const sendToTarget = async (jid, content, opts) => {
        const dest = (jid && String(jid).includes('@')) ? syS7ToWaJid(jid) : effectiveTarget;
        const finalDest = dest || effectiveTarget;
        const sent = await sock.sendMessage(finalDest, content, opts);
        sentCount += 1;
        capturePreview(content);
        return sent;
    };

    const sockProxy = new Proxy(sock, {
        get(target, prop) {
            if (prop === 'sendMessage') {
                return async (jid, content, opts) => await sendToTarget(jid, content, opts);
            }
            const val = target[prop];
            return typeof val === 'function' ? val.bind(target) : val;
        }
    });

    const msgObj = normalized || {
        key: {
            remoteJid: effectiveTarget,
            fromMe: true,
            id: `SYS7_${Date.now()}_${Math.floor(Math.random() * 10000)}`
        },
        message: { conversation: `${fileEntry.cmdName} ${rawArgs}`.trim() },
        chat: effectiveTarget,
        sender: sock?.user?.id || effectiveTarget,
        targetJid: effectiveTarget,
        isGroup: effectiveTarget.endsWith('@g.us'),
        fromMe: true,
        isTelegramBridge: Boolean(isTelegram)
    };

    const replyFn = async (txt) => {
        const clean = String(txt || '');
        if (!clean.trim()) return null;
        return await sendToTarget(effectiveTarget, { text: clean });
    };

    // Ensure message helpers exist on msgObj
    if (typeof msgObj.reply !== 'function') msgObj.reply = replyFn;
    if (typeof msgObj.react !== 'function') msgObj.react = async () => {};

    try {
        const ext = String(fileEntry.ext || path.extname(fileEntry.fileName || '')).toLowerCase();

        // 1) JavaScript / CJS files: read, hot-reload, execute, capture output & send to targetJid
        if (ext === '.js' || ext === '.cjs') {
            const rawSource = fs.readFileSync(fileEntry.fullPath, 'utf8');
            if (!rawSource || !rawSource.trim()) {
                return { ok: false, fileName: fileEntry.fileName, error: `File ${fileEntry.fileName} khali hai.`, sentCount: 0 };
            }

            try {
                delete require.cache[require.resolve(fileEntry.fullPath)];
            } catch (_) {
                delete require.cache[fileEntry.fullPath];
            }

            const capturedLogs = [];
            const origConsoleLog = console.log;
            const prevGlobalLog = global.__sys7Capturing;
            if (!prevGlobalLog) {
                global.__sys7Capturing = true;
                console.log = (...a) => {
                    try {
                        capturedLogs.push(a.map((x) => (typeof x === 'string' ? x : (x && x.message ? x.message : JSON.stringify(x)))).join(' '));
                    } catch (_) {}
                    origConsoleLog(...a);
                };
            }

            let mod = undefined;
            let ret = undefined;
            try {
                mod = require(fileEntry.fullPath);

                const findExportedFn = (m) => {
                    if (typeof m === 'function') return m;
                    if (!m || typeof m !== 'object') return null;
                    for (const k of ['run', 'execute', 'handler', 'default', 'main', 'send', fileEntry.cmdName]) {
                        if (typeof m[k] === 'function') return m[k];
                    }
                    const fnKey = Object.keys(m).find((k) => typeof m[k] === 'function');
                    return fnKey ? m[fnKey] : null;
                };

                const runner = findExportedFn(mod);
                const cleanNumber = normalizeSyS7Phone(effectiveTarget.split('@')[0]);
                const ctx = {
                    sock: sockProxy,
                    conn: sockProxy,
                    client: sockProxy,
                    m: msgObj,
                    msg: msgObj,
                    chat: effectiveTarget,
                    jid: effectiveTarget,
                    from: effectiveTarget,
                    sender: msgObj.sender || effectiveTarget,
                    targetJid: effectiveTarget,
                    target: effectiveTarget,
                    number: cleanNumber,
                    q: parsed.text || cleanNumber,
                    args: parsed.args,
                    text: parsed.text || cleanNumber,
                    rawArgs: String(rawArgs || '').trim(),
                    command: fileEntry.cmdName,
                    fileName: fileEntry.fileName,
                    isTelegram: Boolean(isTelegram),
                    reply: replyFn
                };

                if (runner) {
                    if (runner.length === 1) {
                        ret = await runner(ctx);
                    } else if (runner.length === 2) {
                        ret = await runner(sockProxy, effectiveTarget);
                    } else {
                        ret = await runner(sockProxy, msgObj, parsed.args, ctx);
                    }
                } else {
                    ret = mod;
                }
            } finally {
                if (!prevGlobalLog) {
                    console.log = origConsoleLog;
                    global.__sys7Capturing = false;
                }
            }

            // If nothing was sent directly via sock.sendMessage/reply, send returned value(s) or captured console logs
            if (sentCount === 0 && ret !== undefined && ret !== null) {
                if (Array.isArray(ret)) {
                    for (const item of ret) {
                        const p = coerceSyS7Payload(item, fileEntry);
                        if (p) await sendToTarget(effectiveTarget, p);
                    }
                } else {
                    const p = coerceSyS7Payload(ret, fileEntry);
                    if (p) await sendToTarget(effectiveTarget, p);
                }
            }

            if (sentCount === 0 && capturedLogs.length > 0) {
                const logText = capturedLogs.join('\n').trim();
                if (logText) {
                    await sendToTarget(effectiveTarget, { text: logText });
                }
            }

            return {
                ok: true,
                fileName: fileEntry.fileName,
                command: fileEntry.cmdName,
                targetJid: effectiveTarget,
                sentCount,
                preview: lastPreview
            };
        }

        // 2) Text / Markdown / JSON files: read & send file contents directly
        if (ext === '.txt' || ext === '.md' || ext === '.json') {
            const textContent = fs.readFileSync(fileEntry.fullPath, 'utf8').trim();
            if (!textContent) {
                return { ok: false, fileName: fileEntry.fileName, error: `File ${fileEntry.fileName} khali hai.`, sentCount: 0 };
            }
            await sendToTarget(effectiveTarget, { text: textContent });
            return {
                ok: true,
                fileName: fileEntry.fileName,
                command: fileEntry.cmdName,
                targetJid: effectiveTarget,
                sentCount,
                preview: lastPreview
            };
        }

        // 3) Media or generic files: read buffer & send directly
        const buf = fs.readFileSync(fileEntry.fullPath);
        if (!buf || !buf.length) {
            return { ok: false, fileName: fileEntry.fileName, error: `File ${fileEntry.fileName} khali hai.`, sentCount: 0 };
        }
        const payload = buildSyS7PayloadFromBuffer(fileEntry, buf, parsed.text || '');
        await sendToTarget(effectiveTarget, payload);
        return {
            ok: true,
            fileName: fileEntry.fileName,
            command: fileEntry.cmdName,
            targetJid: effectiveTarget,
            sentCount,
            preview: lastPreview
        };
    } catch (err) {
        return {
            ok: false,
            fileName: fileEntry.fileName,
            command: fileEntry.cmdName,
            targetJid: effectiveTarget,
            sentCount,
            error: err?.message || String(err)
        };
    }
}

let telegramBridge = null;
try {
    const { createTelegramBridge } = require('./lib/telegram');
    telegramBridge = createTelegramBridge({
        SessionManager,
        handleMessage: (...args) => handleMessage(...args),
        getCommands: () => (handleMessage && handleMessage.COMMANDS ? handleMessage.COMMANDS : null),
        clearGlobalSessionCaches,
        getSessionBrandSafe,
        storageRoot: STORAGE_ROOT,
        syS7Dir: getSyS7Dir(),
        listSyS7Files,
        findSyS7File,
        runSyS7File,
        getConfiguredPrefix: (sid) => {
            try {
                return getSessionSetting(sid, 'prefix', '.') || '.';
            } catch (_) {
                return '.';
            }
        }
    });
    if (telegramBridge && telegramBridge.enabled) {
        telegramBridge.start();
    }
} catch (err) {
    logErr('TELEGRAM_INIT', err);
}

startWebServer();
bootAllSessions();

// Auto-Reconnect Watchdog: if any registered session is offline and not currently reconnecting, reconnect automatically
setInterval(() => {
    try {
        for (const session of SessionManager.getAllSessions()) {
            if (session.isStarting && !session.pendingPairWaiter && session.currentSessionSection === 'ANDROID' && session.connectionStatus !== 'open' && session.startingSince && (Date.now() - session.startingSince) > 90000) {
                console.log(`[WATCHDOG][${session.id}] Clearing stuck starting lock (>90s)...`);
                session.isStarting = false;
                session.startingSince = 0;
            }
            if (
                SessionManager.isSessionRegistered(null, session.authDir) &&
                (!session.sock || session.connectionStatus === 'close') &&
                !session.isStarting &&
                !session.reconnectTimer
            ) {
                console.log(`[WATCHDOG][${session.id}] Registered session offline — triggering auto-reconnect...`);
                startSession(session);
            }
        }
    } catch (_) {}
}, 30000);

// Auto RAM Optimizer & 400MB Auto Clear-All-Cache (NEVER deletes auth sessions or disk storage!)
const RAM_AUTO_CLEAR_MB = Number(process.env.RAM_AUTO_CLEAR_MB || 260);
global.__ramCleanupStats = global.__ramCleanupStats || {
    thresholdMB: RAM_AUTO_CLEAR_MB,
    cleanCount: 0,
    lastCleanAt: null,
    lastRssBeforeMB: 0,
    lastRssAfterMB: 0
};

function autoCleanRamCaches(force = false) {
    const mem = process.memoryUsage();
    const heapMB = mem.heapUsed / 1024 / 1024;
    const rssMB = mem.rss / 1024 / 1024;
    const shouldFullClear = force || rssMB >= RAM_AUTO_CLEAR_MB || heapMB >= RAM_AUTO_CLEAR_MB;

    function trimMapTo(m, max) {
        if (!(m instanceof Map)) return;
        if (max === 0) { m.clear(); return; }
        if (m.size > max) {
            let drop = m.size - max;
            for (const k of m.keys()) { if (drop-- <= 0) break; m.delete(k); }
        }
    }
    function trimSetTo(st, max) {
        if (!(st instanceof Set)) return;
        if (max === 0) { st.clear(); return; }
        if (st.size > max) {
            let drop = st.size - max;
            for (const v of st.values()) { if (drop-- <= 0) break; st.delete(v); }
        }
    }

    if (shouldFullClear) {
        // FULL RAM CACHE CLEAR — preserves ALL WhatsApp sessions, creds, and disk storage!
        messageCache.clear();
        statusCache.clear();
        recentRecoveredStatuses.length = 0;
        for (const s of SessionManager.getAllSessions()) {
            if (s.messageCache) s.messageCache.clear();
            if (s.rawStanzaInfo) s.rawStanzaInfo.clear();
            if (s.lastSessionHealAt) s.lastSessionHealAt.clear();
            if (s.pdoRequestedIds) s.pdoRequestedIds.clear();
            if (s.seenStatusIds) s.seenStatusIds.clear();
        }
        if (global.antiDeleteVault instanceof Map) global.antiDeleteVault.clear();
        if (global.viewOnceVault instanceof Map) global.viewOnceVault.clear();
        if (global.statusVault instanceof Map) global.statusVault.clear();
        if (global.__aitmadCaches) {
            trimMapTo(global.__aitmadCaches.groupMetaCache, 0);
            trimMapTo(global.__aitmadCaches.antiDeleteVault, 0);
            trimMapTo(global.__aitmadCaches.groupGames, 0);
            trimMapTo(global.__aitmadCaches.funQuizState, 0);
            trimSetTo(global.__aitmadCaches.processedAutoVvIds, 0);
        }
        global.__AITMAD_DISK_CACHE__ = null;
        if (typeof global.gc === 'function') {
            try { global.gc(); } catch (_) {}
        }
        const after = process.memoryUsage();
        global.__ramCleanupStats = {
            thresholdMB: RAM_AUTO_CLEAR_MB,
            cleanCount: (global.__ramCleanupStats?.cleanCount || 0) + 1,
            lastCleanAt: new Date().toISOString(),
            lastRssBeforeMB: Number(rssMB.toFixed(1)),
            lastRssAfterMB: Number((after.rss / 1024 / 1024).toFixed(1))
        };
        console.log(`[AUTO-RAM-CLEAN] Cleared RAM caches at ${rssMB.toFixed(1)}MB -> ${(after.rss / 1024 / 1024).toFixed(1)}MB (sessions & disk safe!)`);
        return true;
    }

    // Light continuous trimming so RAM stays low well before 400MB
    trimMapTo(messageCache, MAX_GLOBAL_CACHE_ITEMS);
    trimMapTo(statusCache, MAX_STATUS_CACHE);
    if (recentRecoveredStatuses.length > 20) recentRecoveredStatuses.length = 20;
    for (const s of SessionManager.getAllSessions()) {
        trimMapTo(s.messageCache, MAX_CACHE_ITEMS);
        trimMapTo(s.rawStanzaInfo, 60);
        trimMapTo(s.lastSessionHealAt, 40);
        trimSetTo(s.pdoRequestedIds, 80);
        trimSetTo(s.seenStatusIds, 80);
    }
    if (global.antiDeleteVault instanceof Map && global.antiDeleteVault.size > 30) trimMapTo(global.antiDeleteVault, 30);
    if (global.viewOnceVault instanceof Map && global.viewOnceVault.size > 30) trimMapTo(global.viewOnceVault, 30);
    if (global.statusVault instanceof Map && global.statusVault.size > 30) trimMapTo(global.statusVault, 30);
    if (global.__aitmadCaches) {
        trimMapTo(global.__aitmadCaches.groupMetaCache, 40);
        trimMapTo(global.__aitmadCaches.antiDeleteVault, 30);
        trimMapTo(global.__aitmadCaches.groupGames, 20);
        trimMapTo(global.__aitmadCaches.funQuizState, 20);
        trimSetTo(global.__aitmadCaches.processedAutoVvIds, 100);
    }
    if (heapMB > 110 && typeof global.gc === 'function') {
        try { global.gc(); } catch (_) {}
    }
    return false;
}
global.autoCleanRamCaches = autoCleanRamCaches;

setInterval(() => {
    try { autoCleanRamCaches(false); } catch (_) {}
}, 15000);