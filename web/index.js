'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const crypto = require('crypto');

// Admin password: 'shah' (can also be overridden via Railway env var ADMIN_PASSWORD)
const ADMIN_PASSWORD = String(process.env.ADMIN_PASSWORD || 'noor');
const ADMIN_COOKIE_NAME = 'noor_admin_token';
const validAdminTokens = new Set();

function parseCookies(cookieHeader) {
    const out = {};
    String(cookieHeader || '').split(';').forEach((part) => {
        const idx = part.indexOf('=');
        if (idx === -1) return;
        const k = part.slice(0, idx).trim();
        const v = decodeURIComponent(part.slice(idx + 1).trim());
        if (k) out[k] = v;
    });
    return out;
}

function getRequestAdminToken(req, searchParams) {
    const hdr = String(req.headers['x-admin-token'] || '').trim();
    if (hdr) return hdr;
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[ADMIN_COOKIE_NAME]) return cookies[ADMIN_COOKIE_NAME];
    if (searchParams && searchParams.get('token')) return String(searchParams.get('token')).trim();
    return '';
}

function isAdminAuthenticated(req, searchParams) {
    const token = getRequestAdminToken(req, searchParams);
    return Boolean(token && validAdminTokens.has(token));
}

function getSettingSafe(scope, key, defVal) {
    if (typeof global.getBotSetting === 'function') {
        return global.getBotSetting(scope, key, defVal);
    }
    try {
        const core = require(path.join(__dirname, '..', 'lib', 'core'));
        if (typeof core.getSetting === 'function') return core.getSetting(scope, key, defVal);
    } catch (_) {}
    return defVal;
}

function setSettingSafe(scope, key, value) {
    if (typeof global.setBotSetting === 'function') {
        return global.setBotSetting(scope, key, value);
    }
    const core = require(path.join(__dirname, '..', 'lib', 'core'));
    return core.setSetting(scope, key, value);
}

const TOGGLE_DEFINITIONS = [
    { key: 'autovv', label: 'Auto View-Once', desc: 'Automatically recover view-once media & text', def: true },
    { key: 'antidelete', label: 'Anti-Delete', desc: 'Recover deleted messages & media to inbox', def: true },
    { key: 'autoreact', label: 'Auto-React', desc: 'Auto-react with emoji to incoming messages', def: false },
    { key: 'autoread', label: 'Auto-Read', desc: 'Automatically mark incoming messages as read', def: false },
    { key: 'autotyping', label: 'Auto-Typing', desc: 'Show typing indicator in active chats', def: false },
    { key: 'autorecording', label: 'Auto-Recording', desc: 'Show voice recording indicator in chats', def: false },
    { key: 'autostatusview', label: 'Auto-Status View', desc: 'Automatically view WhatsApp statuses', def: true },
    { key: 'autostatuslike', label: 'Auto-Status Like', desc: 'Automatically react/like WhatsApp statuses', def: true },
    { key: 'antistatus', label: 'Anti-Status Recovery', desc: 'Recover deleted WhatsApp statuses', def: true },
    { key: 'chatbot', label: 'AI Chatbot', desc: 'Auto-reply with AI in chats', def: false }
];

// Pure-Node ZIP builder (no external npm packages required — works on any Railway container)
const CRC32_TABLE = (() => {
    const tbl = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        tbl[i] = c >>> 0;
    }
    return tbl;
})();

function crc32(buf) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) {
        c = CRC32_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    }
    return (c ^ 0xFFFFFFFF) >>> 0;
}

function collectBotSourceFiles(rootDir) {
    const skipDirs = new Set(['node_modules', '.git', 'pair_sessions', 'auth_info', 'vv-media', 'antidelete-media', 'status-media', 'tmp']);
    const results = [];
    function walk(dir) {
        let entries = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
        for (const ent of entries) {
            if (skipDirs.has(ent.name)) continue;
            const full = path.join(dir, ent.name);
            if (ent.isDirectory()) {
                walk(full);
            } else if (ent.isFile()) {
                if (ent.name === '.env') continue;
                const rel = path.relative(rootDir, full).replace(/\\/g, '/');
                try {
                    const st = fs.statSync(full);
                    if (st.size <= 5 * 1024 * 1024) results.push({ full, rel });
                } catch (_) {}
            }
        }
    }
    walk(rootDir);
    return results;
}

function buildZipBuffer(rootDir) {
    const files = collectBotSourceFiles(rootDir);
    if (global.STICKERS_DIR && fs.existsSync(global.STICKERS_DIR)) {
        const sDir = path.resolve(global.STICKERS_DIR);
        const rDir = path.resolve(rootDir);
        if (!sDir.startsWith(rDir)) {
            try {
                for (const name of fs.readdirSync(sDir)) {
                    const full = path.join(sDir, name);
                    try {
                        const st = fs.statSync(full);
                        if (st.isFile() && st.size <= 5 * 1024 * 1024) {
                            files.push({ full, rel: 'stickers/' + name });
                        }
                    } catch (_) {}
                }
            } catch (_) {}
        }
    }
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const f of files) {
        let data;
        try { data = fs.readFileSync(f.full); } catch (_) { continue; }
        const nameBuf = Buffer.from(f.rel, 'utf8');
        const crc = crc32(data);
        const compressed = zlib.deflateRawSync(data);

        const localHeader = Buffer.alloc(30);
        localHeader.writeUInt32LE(0x04034b50, 0);
        localHeader.writeUInt16LE(20, 4);
        localHeader.writeUInt16LE(0, 6);
        localHeader.writeUInt16LE(8, 8);
        localHeader.writeUInt16LE(0, 10);
        localHeader.writeUInt16LE(0, 12);
        localHeader.writeUInt32LE(crc, 14);
        localHeader.writeUInt32LE(compressed.length, 18);
        localHeader.writeUInt32LE(data.length, 22);
        localHeader.writeUInt16LE(nameBuf.length, 26);
        localHeader.writeUInt16LE(0, 28);

        localParts.push(localHeader, nameBuf, compressed);

        const centralHeader = Buffer.alloc(46);
        centralHeader.writeUInt32LE(0x02014b50, 0);
        centralHeader.writeUInt16LE(20, 4);
        centralHeader.writeUInt16LE(20, 6);
        centralHeader.writeUInt16LE(0, 8);
        centralHeader.writeUInt16LE(8, 10);
        centralHeader.writeUInt16LE(0, 12);
        centralHeader.writeUInt16LE(0, 14);
        centralHeader.writeUInt32LE(crc, 16);
        centralHeader.writeUInt32LE(compressed.length, 20);
        centralHeader.writeUInt32LE(data.length, 24);
        centralHeader.writeUInt16LE(nameBuf.length, 28);
        centralHeader.writeUInt16LE(0, 30);
        centralHeader.writeUInt16LE(0, 32);
        centralHeader.writeUInt16LE(0, 34);
        centralHeader.writeUInt16LE(0, 36);
        centralHeader.writeUInt32LE(0, 38);
        centralHeader.writeUInt32LE(offset, 42);

        centralParts.push(centralHeader, nameBuf);
        offset += localHeader.length + nameBuf.length + compressed.length;
    }

    const centralBuf = Buffer.concat(centralParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(centralParts.length / 2, 8);
    eocd.writeUInt16LE(centralParts.length / 2, 10);
    eocd.writeUInt32LE(centralBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);

    return Buffer.concat([...localParts, centralBuf, eocd]);
}

function getDashboardHtml(ctx = {}) {
    const BOT_TITLE = ctx.BOT_TITLE || 'AITMAD MD BOT';
    const OWNER_NAME = ctx.OWNER_NAME || 'اعتماد';
    const BAILEYS_PKG = ctx.getBaileysPkg ? ctx.getBaileysPkg() : 'shadow-bailys';

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${BOT_TITLE} — WhatsApp Control Deck</title>
<style>
  :root {
    --bg: #071117;
    --bg-2: #0d1d26;
    --panel: rgba(13, 28, 36, 0.92);
    --panel-strong: #112530;
    --panel-hover: #173442;
    --border: rgba(45, 212, 191, 0.24);
    --border-soft: rgba(148, 163, 184, 0.14);
    --text: #f1f5f9;
    --muted: #8fb0bd;
    --cyan: #2dd4bf;
    --sky: #34d399;
    --blue: #00a884;
    --emerald: #25d366;
    --emerald-soft: rgba(37, 211, 102, 0.16);
    --indigo: #6366f1;
    --amber: #fbbf24;
    --rose: #fb7185;
    --rose-soft: rgba(251, 113, 133, 0.16);
    --radius: 20px;
    --radius-sm: 12px;
    --shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
  }

  * { box-sizing: border-box; font-family: 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif; }
  html, body { margin: 0; padding: 0; width: 100%; min-height: 100vh; overflow-x: hidden; color: var(--text); }
  body {
    background:
      radial-gradient(960px 440px at -5% -10%, rgba(37, 211, 102, 0.22), transparent 58%),
      radial-gradient(840px 420px at 105% -5%, rgba(45, 212, 191, 0.20), transparent 58%),
      radial-gradient(720px 380px at 50% 105%, rgba(99, 102, 241, 0.18), transparent 60%),
      linear-gradient(160deg, #071117 0%, #0b1b24 45%, #07131a 100%);
    padding: 18px 14px 56px;
  }

  .hidden { display: none !important; }
  .shell { width: 100%; max-width: 1220px; margin: 0 auto; }

  .header {
    display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap;
    padding: 15px 22px; margin-bottom: 18px;
    background: linear-gradient(125deg, rgba(16, 40, 50, 0.92), rgba(10, 26, 36, 0.94));
    border: 1px solid rgba(45, 212, 191, 0.30); border-radius: 22px;
    box-shadow: var(--shadow), inset 0 1px 0 rgba(255,255,255,0.06); backdrop-filter: blur(18px);
  }
  .brand { display: flex; align-items: center; gap: 13px; min-width: 0; }
  .brand-orb {
    width: 46px; height: 46px; border-radius: 15px; flex-shrink: 0;
    background: linear-gradient(135deg, #25d366 0%, #00a884 48%, #0d9488 100%);
    display: grid; place-items: center; font-weight: 900; font-size: 20px; color: #052014;
    box-shadow: 0 8px 26px rgba(37, 211, 102, 0.40);
  }
  .brand h1 { margin: 0; font-size: 19px; font-weight: 800; letter-spacing: 0.2px; background: linear-gradient(90deg, #ecfdf5, #5eead4); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
  .brand p { margin: 2px 0 0; font-size: 12px; color: var(--muted); }
  .header-actions { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }

  .pill-live {
    display: inline-flex; align-items: center; gap: 7px; padding: 7px 14px;
    border-radius: 999px; font-size: 12px; font-weight: 700;
    background: var(--emerald-soft); color: #6ee7b7; border: 1px solid rgba(37, 211, 102, 0.42);
  }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--emerald); box-shadow: 0 0 12px var(--emerald); animation: pulse 1.8s infinite; }
  @keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.35; } }

  .btn {
    border: 1px solid transparent; border-radius: 12px; padding: 9px 15px;
    font-size: 12.8px; font-weight: 700; cursor: pointer; color: #fff;
    display: inline-flex; align-items: center; gap: 6px; transition: all 0.18s ease;
  }
  .btn:hover { transform: translateY(-1px); filter: brightness(1.08); }
  .btn:active { transform: translateY(0); }
  .btn-primary { background: linear-gradient(135deg, #25d366, #00a884); color: #052014; box-shadow: 0 8px 22px rgba(0, 168, 132, 0.35); }
  .btn-ghost { background: rgba(45, 212, 191, 0.10); border-color: rgba(45, 212, 191, 0.30); color: #ccfbf1; }
  .btn-emerald { background: linear-gradient(135deg, #10b981, #059669); color: #fff; }
  .btn-danger { background: var(--rose-soft); border-color: rgba(251, 113, 133, 0.42); color: #fecdd3; }
  .btn-sm { padding: 6px 11px; font-size: 11.8px; border-radius: 9px; }

  .tabs {
    display: flex; gap: 7px; flex-wrap: nowrap; overflow-x: auto; padding: 7px;
    background: rgba(11, 25, 34, 0.88); border: 1px solid rgba(45, 212, 191, 0.22); border-radius: 16px;
    margin-bottom: 18px; scrollbar-width: none; backdrop-filter: blur(12px);
  }
  .tabs::-webkit-scrollbar { display: none; }
  .tab {
    flex: 0 0 auto; border: 1px solid transparent; background: transparent; color: var(--muted);
    padding: 10px 15px; border-radius: 11px; font-size: 12.8px; font-weight: 700; cursor: pointer;
    white-space: nowrap; transition: all 0.18s;
  }
  .tab:hover { color: #ecfdf5; background: rgba(45, 212, 191, 0.10); }
  .tab.active {
    color: #041e13; background: linear-gradient(135deg, #34d399, #2dd4bf);
    border-color: rgba(255,255,255,0.25); box-shadow: 0 6px 18px rgba(45, 212, 191, 0.30);
  }

  .card {
    background: linear-gradient(180deg, rgba(16, 36, 46, 0.92), rgba(11, 25, 33, 0.94));
    border: 1px solid rgba(45, 212, 191, 0.22); border-radius: 20px;
    padding: 20px; box-shadow: var(--shadow); margin-bottom: 16px; backdrop-filter: blur(12px);
  }
  .card-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
  .card-title { margin: 0; font-size: 16px; font-weight: 800; color: #f0fdfa; }
  .card-sub { margin: 3px 0 0; font-size: 12.2px; color: var(--muted); }

  .pair-hero {
    max-width: 560px; margin: 30px auto 0;
    background: linear-gradient(180deg, rgba(16, 36, 46, 0.96), rgba(10, 23, 31, 0.98));
    border: 1px solid rgba(37, 211, 102, 0.32); border-radius: 24px;
    padding: 30px 26px; box-shadow: var(--shadow); text-align: center;
  }
  .pair-hero h2 { margin: 0 0 8px; font-size: 24px; font-weight: 800; }
  .pair-hero p { margin: 0 0 22px; color: var(--muted); font-size: 13.5px; line-height: 1.55; }
  .field-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px; }
  input, select, textarea {
    width: 100%; background: rgba(7, 17, 23, 0.92); color: var(--text);
    border: 1px solid rgba(45, 212, 191, 0.28); border-radius: 11px;
    padding: 11px 13px; font-size: 13.2px; outline: none; transition: border-color 0.16s, box-shadow 0.16s;
  }
  input:focus, select:focus, textarea:focus { border-color: var(--emerald); box-shadow: 0 0 0 3px rgba(37, 211, 102, 0.18); }
  textarea { resize: vertical; min-height: 120px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }

  .pair-code-box {
    margin-top: 18px; padding: 18px; border-radius: 15px;
    background: rgba(37, 211, 102, 0.10); border: 1px dashed rgba(37, 211, 102, 0.50);
  }
  .pair-code-val { font-size: 32px; font-weight: 900; letter-spacing: 5px; color: #6ee7b7; margin: 8px 0; }

  .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 14px; margin-bottom: 18px; }
  .kpi {
    background: linear-gradient(145deg, rgba(20, 46, 58, 0.92), rgba(11, 25, 34, 0.95));
    border: 1px solid rgba(45, 212, 191, 0.25); border-radius: 18px; padding: 18px;
    position: relative; overflow: hidden;
  }
  .kpi::after {
    content: ""; position: absolute; right: -24px; top: -24px; width: 92px; height: 92px;
    border-radius: 50%; background: radial-gradient(circle, rgba(45, 212, 191, 0.22), transparent 70%);
  }
  .kpi-label { font-size: 11px; color: var(--muted); font-weight: 700; text-transform: uppercase; letter-spacing: 0.7px; }
  .kpi-val { font-size: 27px; font-weight: 900; margin: 8px 0 4px; color: #ecfdf5; }
  .kpi-sub { font-size: 11.8px; color: #5eead4; }

  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 12.8px; }
  th, td { text-align: left; padding: 11px 10px; border-bottom: 1px solid var(--border-soft); vertical-align: middle; }
  th { font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--muted); }
  .badge { display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; }
  .b-on { background: var(--emerald-soft); color: #6ee7b7; border: 1px solid rgba(37, 211, 102, 0.38); }
  .b-off { background: var(--rose-soft); color: #fecdd3; border: 1px solid rgba(251, 113, 133, 0.35); }
  .b-warn { background: rgba(251, 191, 36, 0.16); color: #fde68a; border: 1px solid rgba(251, 191, 36, 0.35); }

  .toggle-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 11px; }
  .toggle-card {
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    padding: 13px 15px; border-radius: 14px; background: rgba(9, 22, 30, 0.85);
    border: 1px solid var(--border-soft); transition: border-color 0.16s;
  }
  .toggle-card.is-on { border-color: rgba(37, 211, 102, 0.50); background: rgba(12, 38, 32, 0.72); }
  .toggle-info b { display: block; font-size: 13px; color: var(--text); }
  .toggle-info small { display: block; font-size: 11.2px; color: var(--muted); margin-top: 2px; }
  .switch { position: relative; width: 42px; height: 23px; flex-shrink: 0; }
  .switch input { opacity: 0; width: 0; height: 0; }
  .slider { position: absolute; cursor: pointer; inset: 0; background: #263944; border-radius: 999px; transition: 0.2s; }
  .slider::before { content: ""; position: absolute; height: 17px; width: 17px; left: 3px; top: 3px; background: #fff; border-radius: 50%; transition: 0.2s; }
  .switch input:checked + .slider { background: linear-gradient(135deg, #25d366, #00a884); }
  .switch input:checked + .slider::before { transform: translateX(19px); }

  .cat-bar { display: flex; gap: 7px; flex-wrap: wrap; margin-bottom: 12px; }
  .cat-pill { padding: 6px 12px; border-radius: 999px; font-size: 11.5px; font-weight: 700; cursor: pointer; border: 1px solid var(--border); background: rgba(9, 22, 30, 0.82); color: var(--muted); }
  .cat-pill.active { background: rgba(45, 212, 191, 0.20); color: #ccfbf1; border-color: var(--cyan); }
  .cmd-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 11px; max-height: 540px; overflow-y: auto; padding-right: 4px; }
  .cmd-card { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 12px 13px; border-radius: 13px; background: rgba(9, 22, 30, 0.85); border: 1px solid var(--border-soft); }
  .cmd-card.disabled { opacity: 0.52; border-color: rgba(251, 113, 133, 0.30); }
  .cmd-name { font-size: 13.5px; font-weight: 800; color: #5eead4; }
  .cmd-cat { font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--muted); margin-left: 6px; }
  .cmd-desc { font-size: 11.5px; color: var(--muted); margin-top: 3px; line-height: 1.38; }

  .vault-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 13px; }
  .vault-item { background: rgba(9, 22, 30, 0.88); border: 1px solid rgba(45, 212, 191, 0.22); border-radius: 14px; padding: 12px; display: flex; flex-direction: column; gap: 8px; }
  .vault-item img, .vault-item video { width: 100%; max-height: 240px; object-fit: contain; border-radius: 10px; background: #040a0e; }
  .vault-text { font-size: 12.2px; color: var(--text); word-break: break-word; }

  .modal-bg { position: fixed; inset: 0; background: rgba(4, 10, 14, 0.80); backdrop-filter: blur(8px); display: grid; place-items: center; padding: 16px; z-index: 90; }
  .modal { width: 100%; max-width: 440px; background: #0f232e; border: 1px solid rgba(45, 212, 191, 0.35); border-radius: 20px; padding: 24px; box-shadow: var(--shadow); }
  .modal h3 { margin: 0 0 6px; font-size: 18px; }
  .toast { position: fixed; bottom: 20px; right: 20px; z-index: 120; background: #0f2b22; border: 1px solid #25d366; color: #ecfdf5; padding: 11px 16px; border-radius: 12px; font-size: 12.8px; font-weight: 700; box-shadow: var(--shadow); opacity: 0; transform: translateY(10px); pointer-events: none; transition: 0.22s; }
  .toast.show { opacity: 1; transform: translateY(0); }

  .log-box { background: #050d12; border: 1px solid rgba(45, 212, 191, 0.20); border-radius: 13px; padding: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.6px; line-height: 1.5; color: #ccfbf1; max-height: 440px; overflow-y: auto; white-space: pre-wrap; word-break: break-word; }
  .menu-style-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-bottom: 14px; }
  .menu-style-card { background: rgba(9, 22, 30, 0.85); border: 1px solid var(--border-soft); border-radius: 14px; padding: 14px; cursor: pointer; transition: 0.16s; }
  .menu-style-card:hover { border-color: var(--cyan); }
  .menu-style-card.selected { border-color: var(--emerald); background: rgba(37, 211, 102, 0.10); box-shadow: 0 0 0 1px rgba(37, 211, 102, 0.35); }
  .menu-style-card b { font-size: 13.5px; display: block; color: var(--text); margin-bottom: 4px; }
  .menu-style-card small { font-size: 11.5px; color: var(--muted); display: block; line-height: 1.4; }
  .menu-style-preview { margin-top: 8px; background: #050d12; border-radius: 9px; padding: 8px 10px; font-family: ui-monospace, monospace; font-size: 10.5px; color: #5eead4; white-space: pre-wrap; }

  .dir-path-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px 12px; background: #050d12; border: 1px solid var(--border-soft); border-radius: 10px; margin-bottom: 12px; font-size: 12.2px; }
  .dir-crumb { color: var(--cyan); cursor: pointer; font-weight: 700; }
  .dir-crumb:hover { text-decoration: underline; }
  .dir-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 10px; }
  .dir-item { display: flex; flex-direction: column; gap: 6px; padding: 11px 12px; border-radius: 12px; background: rgba(9, 22, 30, 0.85); border: 1px solid var(--border-soft); }
  .dir-item-top { display: flex; align-items: center; gap: 8px; cursor: pointer; }
  .dir-item-name { font-size: 12.6px; font-weight: 700; word-break: break-word; color: var(--text); }
  .dir-item-meta { font-size: 10.8px; color: var(--muted); }
  .dir-item-actions { display: flex; gap: 6px; margin-top: 2px; }

  .vault-row { display: flex; gap: 10px; align-items: center; }
  .stat-line { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
  .muted { color: var(--muted); }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .stk-mgr-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: 10px; margin-top: 10px; max-height: 460px; overflow-y: auto; padding-right: 4px; }
  .stk-mgr-card { background: rgba(9, 22, 30, 0.85); border: 1px solid var(--border-soft); border-radius: 12px; padding: 8px; text-align: center; }
  .stk-mgr-card img, .stk-mgr-card video { width: 100%; height: 104px; object-fit: contain; border-radius: 8px; background: rgba(0,0,0,0.35); }
  .stk-mgr-card audio { width: 100%; height: 32px; }
  .stk-mgr-cmd { font-size: 12px; font-weight: 800; color: var(--cyan); }
  .stk-mgr-tag { font-size: 10px; color: var(--muted); }
  .brand-edit-row { display: grid; grid-template-columns: 1fr 1fr auto; gap: 10px; margin-bottom: 0; }

  .logo {
    width: 46px; height: 46px; border-radius: 15px; flex-shrink: 0;
    background: linear-gradient(135deg, #25d366 0%, #00a884 48%, #0d9488 100%);
    display: grid; place-items: center; font-weight: 900; font-size: 20px; color: #052014;
    box-shadow: 0 8px 26px rgba(37, 211, 102, 0.40);
  }
  .header-right { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }

  .session-picker-wrap { margin-bottom: 14px; }
  .session-picker-label { font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: var(--cyan); margin-bottom: 8px; }
  .session-picker-bar { display: flex; gap: 10px; flex-wrap: wrap; }
  .session-pick-card {
    display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 14px;
    background: rgba(11, 27, 36, 0.9); border: 1px solid rgba(148, 163, 184, 0.24);
    color: #f1f5f9; cursor: pointer; transition: all 0.16s ease; min-width: 190px; text-align: left;
  }
  .session-pick-card:hover { border-color: rgba(45, 212, 191, 0.6); background: #14303e; transform: translateY(-1px); }
  .session-pick-card.active {
    background: linear-gradient(135deg, rgba(37, 211, 102, 0.22), rgba(0, 168, 132, 0.18));
    border-color: #25d366; box-shadow: 0 0 0 1px rgba(37, 211, 102, 0.4), 0 8px 22px rgba(0, 168, 132, 0.25);
  }
  .session-pick-dot { width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0; background: #fb7185; }
  .session-pick-dot.online { background: #25d366; box-shadow: 0 0 10px #25d366; }
  .session-pick-name { font-size: 13px; font-weight: 800; color: #f8fafc; line-height: 1.2; }
  .session-pick-num { font-size: 11px; color: #8fb0bd; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; margin-top: 2px; }
  .session-lock-box {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
    padding: 54px 20px; text-align: center; border: 1px dashed rgba(45, 212, 191, 0.35);
    border-radius: 18px; background: rgba(9, 22, 30, 0.65); color: #cbd5e1;
  }
  .session-lock-box b { font-size: 15.5px; color: #f0fdfa; }
  .session-lock-box span { font-size: 12.6px; color: #8fb0bd; max-width: 420px; }

  .wa-filter-bar { display: flex; gap: 7px; flex-wrap: wrap; margin-bottom: 12px; }
  .wa-filter-pill { padding: 6px 14px; border-radius: 999px; font-size: 12px; font-weight: 700; cursor: pointer; border: 1px solid rgba(148,163,184,0.22); background: #112530; color: #8fb0bd; transition: all .15s; }
  .wa-filter-pill:hover { background: #173442; color: #f0fdfa; }
  .wa-filter-pill.active { background: #25d366; color: #052014; border-color: #25d366; }

  .chat-shell { display: grid; grid-template-columns: 340px minmax(0, 1fr); min-height: 600px; border: 1px solid rgba(45, 212, 191, 0.25); border-radius: 18px; overflow: hidden; background: #0c1921; box-shadow: 0 20px 52px rgba(0,0,0,0.52); }
  .chat-sidebar { display: flex; flex-direction: column; border-right: 1px solid rgba(148,163,184,0.16); background: #0f2029; overflow: hidden; }
  .chat-sidebar-top { padding: 12px; border-bottom: 1px solid rgba(148,163,184,0.14); background: #132935; display: flex; flex-direction: column; gap: 9px; }
  .chat-sidebar-top input { background: #0a161d; border: 1px solid rgba(45,212,191,0.22); border-radius: 10px; padding: 9px 12px; font-size: 12.8px; color: #f1f5f9; }
  .chat-summary-row { display: flex; flex-wrap: wrap; gap: 6px; font-size: 11px; }
  .chat-summary-pill { background: rgba(37, 211, 102, 0.16); color: #6ee7b7; border: 1px solid rgba(37, 211, 102, 0.35); padding: 3px 9px; border-radius: 999px; font-weight: 700; }
  .chat-list { flex: 1; overflow-y: auto; max-height: 520px; background: #0f2029; }
  .chat-item { display: flex; gap: 11px; align-items: center; padding: 12px 13px; border-bottom: 1px solid rgba(148,163,184,0.09); cursor: pointer; transition: background .15s; }
  .chat-item:hover { background: #16303d; }
  .chat-item.active { background: #1b3b49; border-left: 3px solid #25d366; }
  .chat-avatar { width: 45px; height: 45px; border-radius: 999px; background: linear-gradient(135deg, #25d366, #0d9488); color: #052014; font-weight: 900; font-size: 15px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .chat-avatar.group { background: linear-gradient(135deg, #38bdf8, #6366f1); color: #fff; }
  .chat-item-body { flex: 1; min-width: 0; }
  .chat-item-top { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
  .chat-item-name { font-size: 13.8px; font-weight: 700; color: #f1f5f9; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .chat-item-time { font-size: 10.8px; color: #8fb0bd; flex-shrink: 0; }
  .chat-item-bottom { display: flex; justify-content: space-between; align-items: center; gap: 6px; margin-top: 4px; }
  .chat-item-preview { font-size: 12px; color: #8fb0bd; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .chat-count-badge { font-size: 10.5px; font-weight: 800; background: #25d366; color: #052014; padding: 2px 8px; border-radius: 999px; flex-shrink: 0; }
  .chat-thread-pane { display: flex; flex-direction: column; background: #081217; background-image: radial-gradient(rgba(45,212,191,0.09) 1px, transparent 1px); background-size: 22px 22px; overflow: hidden; }
  .chat-thread-head { padding: 12px 16px; border-bottom: 1px solid rgba(148,163,184,0.16); display: flex; justify-content: space-between; align-items: center; gap: 10px; background: #132935; }
  .chat-thread-body { flex: 1; overflow-y: auto; max-height: 525px; padding: 16px 20px; display: flex; flex-direction: column; gap: 6px; }
  .chat-date-divider { align-self: center; background: #132935; color: #8fb0bd; font-size: 11px; font-weight: 700; padding: 4px 12px; border-radius: 8px; margin: 8px 0 6px; border: 1px solid rgba(45,212,191,0.18); }
  .chat-bubble { max-width: 75%; padding: 8px 12px 6px; border-radius: 11px; font-size: 13.2px; line-height: 1.44; word-break: break-word; color: #f1f5f9; box-shadow: 0 2px 6px rgba(0,0,0,0.3); }
  .chat-bubble.in { align-self: flex-start; background: #152b36; border-top-left-radius: 2px; border: 1px solid rgba(148,163,184,0.12); }
  .chat-bubble.out { align-self: flex-end; background: linear-gradient(135deg, #005c4b, #065f46); border-top-right-radius: 2px; border: 1px solid rgba(37,211,102,0.25); }
  .chat-bubble-sender { font-size: 11.2px; font-weight: 700; color: #5eead4; margin-bottom: 2px; }
  .chat-bubble-tag { display: inline-block; font-size: 9.8px; font-weight: 700; padding: 1px 6px; border-radius: 999px; margin-bottom: 3px; background: rgba(251,191,36,0.18); color: #fde68a; }
  .chat-bubble-meta { font-size: 10px; color: rgba(241,245,249,0.68); margin-top: 3px; text-align: right; display: flex; justify-content: flex-end; align-items: center; gap: 4px; }
  .chat-tick { color: #38bdf8; font-weight: 700; font-size: 11px; }
  .chat-media-img { max-width: 260px; max-height: 280px; border-radius: 9px; display: block; margin-bottom: 4px; cursor: pointer; object-fit: cover; background: rgba(0,0,0,0.25); }
  .chat-sticker-img { width: 132px; height: 132px; object-fit: contain; display: block; margin-bottom: 2px; background: transparent; }
  .chat-media-video { max-width: 270px; max-height: 280px; border-radius: 9px; display: block; margin-bottom: 4px; background: #000; }
  .chat-media-audio { width: 245px; max-width: 100%; height: 38px; display: block; margin: 3px 0; border-radius: 20px; }
  .chat-reply-bar { display: flex; align-items: center; gap: 9px; padding: 10px 14px; background: #132935; border-top: 1px solid rgba(148,163,184,0.18); }
  .chat-reply-bar input { flex: 1; background: #0b1922; border: 1px solid rgba(45,212,191,0.26); border-radius: 999px; padding: 10px 16px; font-size: 13px; color: #f1f5f9; }
  .chat-send-btn { width: 42px; height: 42px; border-radius: 999px; border: none; cursor: pointer; background: linear-gradient(135deg, #25d366, #00a884); color: #052014; font-size: 17px; font-weight: 900; display: grid; place-items: center; flex-shrink: 0; transition: transform .15s; }
  .chat-send-btn:hover { transform: scale(1.06); }
  .chat-send-btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .chat-empty { padding: 48px 18px; text-align: center; color: #8fb0bd; font-size: 13px; }

  @media (max-width: 720px) {
    body { padding: 10px 8px 36px; }
    .header { padding: 12px 14px; border-radius: 16px; }
    .brand h1 { font-size: 16px; }
    .card { padding: 14px 13px; border-radius: 15px; }
    .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; }
    .kpi-val { font-size: 21px; }
    .vault-row, .field-row { grid-template-columns: 1fr; flex-direction: column; }
    .brand-edit-row { grid-template-columns: 1fr; }
    .toggle-grid, .cmd-grid, .vault-grid { grid-template-columns: 1fr; }
    .chat-shell { grid-template-columns: 1fr; min-height: 0; }
    .chat-list, .chat-thread-body { max-height: 320px; }
  }
</style>
</head>
<body>
<div class="shell">
  <!-- TOP HEADER -->
  <header class="header">
    <div class="brand">
      <div class="logo">⚡</div>
      <div>
        <h1>${BOT_TITLE}</h1>
        <p>Owner: <b>${OWNER_NAME}</b> &bull; Engine: <b>${BAILEYS_PKG}</b></p>
      </div>
    </div>
    <div class="header-right">
      <span class="pill-live"><span class="dot"></span><span id="liveStateText">Online</span></span>
      <button class="btn btn-primary" id="adminLoginBtn" onclick="openLoginModal()">🔒 Admin Login</button>
      <button class="btn btn-ghost hidden" id="adminZipBtn" onclick="downloadFullBotZip()">⬇ Full ZIP</button>
      <button class="btn btn-danger hidden" id="adminLogoutBtn" onclick="logoutAdmin()">↩ Logout</button>
    </div>
  </header>

  <!-- PUBLIC VIEW (LOCKED: PAIRING ONLY) -->
  <section id="publicPairSection">
    <div class="pair-hero">
      <h2>Connect WhatsApp (Pairing Code)</h2>
      <p>Enter your phone number with country code (no + or spaces) to generate a live 8-digit pairing code. Each connected user gets an isolated session &amp; custom feature settings.</p>
      <div class="field-row">
        <input id="pubPhone" placeholder="e.g. 923001234567" autocomplete="off" />
        <input id="pubBotName" placeholder="Bot name (optional)" autocomplete="off" />
      </div>
      <div class="field-row">
        <input id="pubOwnerName" placeholder="Your name (optional)" autocomplete="off" />
        <button class="btn btn-primary" style="justify-content:center;" onclick="generatePairCode('pub')">📲 Get Pairing Code</button>
      </div>
      <div id="pubPairResult" class="pair-code-box hidden">
        <div class="muted" style="font-size:12px;">Enter this code in WhatsApp → Linked Devices → Link with phone number</div>
        <div class="pair-code-val" id="pubPairCode">---- ----</div>
        <div class="muted" style="font-size:11.5px;" id="pubPairMeta"></div>
      </div>
      <div id="pubPairError" class="muted" style="margin-top:10px;color:#fca5a5;font-size:12.5px;"></div>
    </div>
  </section>

  <!-- UNLOCKED ADMIN DASHBOARD -->
  <main id="adminPanel" class="hidden">
    <nav class="tabs">
      <button class="tab active" data-tab="overview" onclick="switchTab('overview')">📊 Overview</button>
      <button class="tab" data-tab="sessions" onclick="switchTab('sessions')">👥 Sessions</button>
      <button class="tab" data-tab="settings" onclick="switchTab('settings')">🎛️ User Settings</button>
      <button class="tab" data-tab="commands" onclick="switchTab('commands')">⚡ All Commands</button>
      <button class="tab" data-tab="menu" onclick="switchTab('menu')">🎨 Menu Style</button>
      <button class="tab" data-tab="logs" onclick="switchTab('logs')">📜 Live Logs</button>
      <button class="tab" data-tab="code" onclick="switchTab('code')">🛠️ Code &amp; Backup</button>
      <button class="tab" data-tab="directory" onclick="switchTab('directory')">📁 Directory</button>
    </nav>

    <!-- OVERVIEW TAB -->
    <section id="tab-overview" class="tab-pane">
      <div class="kpi-grid">
        <div class="kpi"><div class="kpi-label">Active Sessions</div><div class="kpi-val" id="kpiSessions">0</div><div class="kpi-foot" id="kpiStored">0 stored</div></div>
        <div class="kpi"><div class="kpi-label">Total Commands</div><div class="kpi-val" id="kpiCommands">0</div><div class="kpi-foot" id="kpiDisabled">0 disabled</div></div>
        <div class="kpi"><div class="kpi-label">RAM Usage</div><div class="kpi-val" id="kpiRam">0 MB</div><div class="kpi-foot" id="kpiUptime">Uptime 0m</div></div>
        <div class="kpi"><div class="kpi-label">Dashboard Mode</div><div class="kpi-val" id="kpiVault" style="font-size:20px;">Control</div><div class="kpi-foot" id="kpiVaultSub">Settings • Commands • Code</div></div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <h3 class="card-title">Quick Actions</h3>
            <div class="card-sub">Manage all connected sessions, cache, backups, and live pairing.</div>
          </div>
          <div class="stat-line">
            <button class="btn btn-primary btn-sm" onclick="reconnectAllOldSessions()">↻ Reconnect All</button>
            <button class="btn btn-ghost btn-sm" onclick="clearAllCache()">⚡ Clear RAM</button>
            <button class="btn btn-danger btn-sm" onclick="clearAllBotData()">🗑 Clear All Data</button>
            <button class="btn btn-emerald btn-sm" onclick="downloadFullBotZip()">⬇ Download Full ZIP</button>
            <button class="btn btn-danger btn-sm" onclick="restartBotServer()">⟳ Restart Bot</button>
          </div>
        </div>
        <div class="field-row">
          <input id="admPhone" placeholder="Pair new number (e.g. 923001234567)" />
          <input id="admBotName" placeholder="Bot name (optional)" />
          <button class="btn btn-primary" style="justify-content:center;" onclick="generatePairCode('adm')">📲 Generate Code</button>
        </div>
        <div id="admPairResult" class="pair-code-box hidden">
          <div class="pair-code-val" id="admPairCode">---- ----</div>
          <div class="muted" style="font-size:11.5px;" id="admPairMeta"></div>
        </div>
        <div id="admPairError" style="color:#fca5a5;font-size:12.5px;margin-top:8px;"></div>
      </div>
    </section>

    <!-- SESSIONS TAB -->
    <section id="tab-sessions" class="tab-pane hidden">
      <div class="card">
        <div class="card-head">
          <div>
            <h3 class="card-title">Connected Sessions</h3>
            <div class="card-sub">Every user runs in an isolated session with separate settings &amp; feature toggles.</div>
          </div>
          <button class="btn btn-primary btn-sm" onclick="refresh()">↻ Refresh</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Session / Number</th><th>Bot Name</th><th>Status</th><th>RAM (est.)</th><th>Messages</th><th>Actions</th></tr>
            </thead>
            <tbody id="sessionsTbody">
              <tr><td colspan="5" class="muted">Loading sessions...</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card" style="margin-top:14px;">
        <div class="card-head">
          <div style="min-width:0;flex:1 1 220px;">
            <h3 class="card-title">📢 Channel Auto-Follow &amp; Sticker Vault</h3>
            <div class="card-sub">Ek link paste karein aur tamam connected WhatsApp sessions se auto-follow karein, ya channel/group se unique stickers auto-save karein (<span id="stickerCmdRangeSub">.sr1 – .srN</span>).</div>
          </div>
          <span class="pill" id="stickerVaultBadge">0 Stickers Available</span>
        </div>

        <div style="display:grid;gap:14px;min-width:0;">
          <div style="min-width:0;">
            <div style="font-size:12px;font-weight:700;color:var(--cyan);margin-bottom:6px;">1) Follow Channel (All Connected Sessions)</div>
            <div class="vault-row">
              <input id="followChannelInput" placeholder="https://whatsapp.com/channel/0029Va... ya @newsletter JID" />
              <button class="btn btn-primary" onclick="followChannelAll()">➕ Follow All</button>
            </div>
            <div id="followChannelStatus" class="muted vault-status"></div>
          </div>

          <div style="border-top:1px solid var(--border);padding-top:12px;min-width:0;">
            <div style="font-size:12px;font-weight:700;color:#34d399;margin-bottom:6px;">2) Sticker To Save (Channel, Group or Website — No Duplicates)</div>
            <div class="vault-row">
              <input id="stickerSourceInput" placeholder="Channel link, Group link/JID ya Website sticker URL" />
              <button class="btn btn-emerald" onclick="saveStickerSource()">🎭 Save Stickers</button>
              <button class="btn btn-ghost" onclick="refreshStickerVault()">↻ Refresh</button>
            </div>
            <div id="stickerSourceStatus" class="muted vault-status"></div>
            <div id="stickerVaultMeta" class="vault-meta">Folder: <b>stickers/</b> &bull; Available: <b>0</b> &bull; Commands: <b>None yet</b></div>
            <div class="vault-row" style="margin-top:10px;">
              <input type="file" id="stickerUploadInput" multiple accept=".webp,.png,.jpg,.jpeg,.gif,.mp4,.webm,.mov,.ogg,.mp3,.m4a,.wav" style="display:none;" onchange="uploadSelectedStickers(this)" />
              <button class="btn btn-primary" onclick="document.getElementById('stickerUploadInput').click()">⬆️ Upload Stickers</button>
              <button class="btn btn-ghost" onclick="toggleStickerManager()">📂 Manage Stickers</button>
              <button class="btn btn-danger hidden" id="deleteAllStickersBtn" onclick="deleteAllStickers()">🗑 Delete All</button>
            </div>
            <div id="stickerUploadStatus" class="muted vault-status"></div>
            <div id="stickerManagerPanel" class="hidden" style="margin-top:10px;border-top:1px solid var(--border-soft);padding-top:10px;">
              <div id="stickerManagerGrid" class="stk-mgr-grid"></div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- USER SETTINGS TAB -->
    <section id="tab-settings" class="tab-pane hidden">
      <div class="card">
        <div class="card-head">
          <div>
            <h3 class="card-title">Per-User Feature Toggles</h3>
            <div class="card-sub">Turn Auto-VV, Anti-Delete, Auto-React, Chatbot &amp; more ON/OFF for each user separately.</div>
          </div>
          <div class="stat-line">
            <select id="settingsSessionSelect" style="width:220px;" onchange="loadUserSettings()"></select>
            <button class="btn btn-ghost btn-sm" onclick="loadUserSettings()">↻ Reload</button>
          </div>
        </div>
        <div style="background:rgba(0,212,255,0.06);border:1px solid var(--border);border-radius:14px;padding:13px 14px;margin-bottom:14px;">
          <div style="font-size:12.5px;font-weight:800;color:var(--cyan);margin-bottom:8px;">✏️ Edit Session Bot Name &amp; Owner Name (updates .menu &amp; footer live)</div>
          <div class="brand-edit-row">
            <input id="editBrandBotName" placeholder="Bot Name (e.g. AITMAD-MD)" />
            <input id="editBrandOwnerName" placeholder="Owner Name (e.g. Shah)" />
            <button class="btn btn-primary" onclick="saveSessionBrand()">💾 Update Name</button>
          </div>
          <div id="brandSaveStatus" class="muted" style="font-size:11.5px;margin-top:6px;"></div>
        </div>

        <div id="userTogglesGrid" class="toggle-grid">
          <div class="muted">Select a session to manage its toggles.</div>
        </div>
      </div>
    </section>

    <!-- ALL COMMANDS ON/OFF TAB (DEDICATED SEPARATE SECTION) -->
    <section id="tab-commands" class="tab-pane hidden">
      <div class="card">
        <div class="card-head">
          <div>
            <h3 class="card-title">All Commands Manager (ON / OFF)</h3>
            <div class="card-sub">Full live list of every registered bot command. Toggle any command ON or OFF globally or for one user.</div>
          </div>
          <div class="stat-line">
            <button class="btn btn-emerald btn-sm" onclick="bulkToggleVisible(true)">✓ Enable Visible</button>
            <button class="btn btn-danger btn-sm" onclick="bulkToggleVisible(false)">✕ Disable Visible</button>
            <button class="btn btn-ghost btn-sm" onclick="reloadAllCommands()">↻ Reload</button>
            <button class="btn btn-primary btn-sm" onclick="openAddCmdModal()">＋ Custom Cmd</button>
          </div>
        </div>

        <div class="field-row" style="grid-template-columns: 1.4fr 1fr 0.8fr;">
          <input id="cmdSearchInput" placeholder="Search all commands (e.g. menu, ping, song, tiktok, vv)..." oninput="renderCommandsManager()" />
          <select id="cmdScopeSelect" onchange="loadCommandsManager()">
            <option value="global">🌐 Global (All Users)</option>
          </select>
          <select id="cmdStateFilter" onchange="renderCommandsManager()">
            <option value="all">Show: All</option>
            <option value="on">Show: ON Only</option>
            <option value="off">Show: OFF Only</option>
          </select>
        </div>

        <div id="cmdStatsLine" class="muted" style="font-size:12px;margin-bottom:6px;">Loading commands...</div>
        <div id="cmdCategoryBar" class="cat-bar"></div>
        <div id="cmdManagerGrid" class="cmd-grid"></div>
      </div>

      <div class="card">
        <div class="card-head">
          <h3 class="card-title">Custom Web Commands</h3>
          <button class="btn btn-primary btn-sm" onclick="openAddCmdModal()">＋ Add Command</button>
        </div>
        <div id="customCmdList" class="muted" style="font-size:12.5px;">No custom commands yet.</div>
      </div>
    </section>

    <!-- MENU STYLE DESIGNER TAB -->
    <section id="tab-menu" class="tab-pane hidden">
      <div class="card">
        <div class="card-head">
          <div>
            <h3 class="card-title">🎨 .menu Styles (4 Jawad-MD Family Designs)</h3>
            <div class="card-sub">Every style uses our bot's own real commands, this user's <b>Bot Name</b>, and <b>© ᴘᴏᴡᴇʀᴇᴅ ʙʏ &lt;Owner&gt;</b>.</div>
          </div>
          <div class="stat-line">
            <select id="menuScopeSelect" style="width:220px;" onchange="loadMenuConfig()">
              <option value="global">🌐 Global (All Users)</option>
            </select>
            <button class="btn btn-primary btn-sm" onclick="saveMenuConfig()">💾 Save Menu Style</button>
          </div>
        </div>

        <div class="toggle-grid" style="margin-bottom:14px;">
          <div class="toggle-card" id="mstyle-1" style="cursor:pointer;" onclick="selectMenuStyle('1')">
            <div class="toggle-info"><b>1. Ultra Dashed (◈)</b><small>╭┄───〔 BOT 〕───┄⊷ • *│ ◈ cmd* • small caps</small></div>
            <span class="badge b-on" id="mbadge-1">Select</span>
          </div>
          <div class="toggle-card" id="mstyle-2" style="cursor:pointer;" onclick="selectMenuStyle('2')">
            <div class="toggle-info"><b>2. Royal Hex (⬢)</b><small>╭═══〔 BOT 〕═══⊷ • *┃ ⬢ cmd* • small caps</small></div>
            <span class="badge b-on" id="mbadge-2">Select</span>
          </div>
          <div class="toggle-card" id="mstyle-3" style="cursor:pointer;" onclick="selectMenuStyle('3')">
            <div class="toggle-info"><b>3. Starlight Capsule (✦)</b><small>╭───〔 ✦ BOT ✦ 〕───⊷ • *┆ ✦ cmd* • small caps</small></div>
            <span class="badge b-on" id="mbadge-3">Select</span>
          </div>
          <div class="toggle-card" id="mstyle-4" style="cursor:pointer;" onclick="selectMenuStyle('4')">
            <div class="toggle-info"><b>4. Jawad-MD Classic (⬡)</b><small>╭┈───〔 BOT 〕┈───⊷ • *┋ ⬡ cmd* • 『 CATEGORY 』</small></div>
            <span class="badge b-on" id="mbadge-4">Select</span>
          </div>
        </div>

        <div id="menuSaveStatus" class="muted" style="font-size:12px;">Tip: Switch anytime from WhatsApp too with <b>.setmenu 1 | 2 | 3 | 4</b>.</div>
      </div>
    </section>

        <!-- LIVE LOGS TAB -->
    <section id="tab-logs" class="tab-pane hidden">
      <div class="card">
        <div class="card-head">
          <div>
            <h3 class="card-title">📜 Live Bot Logs</h3>
            <div class="card-sub">Last 150 real-time log lines (ring buffer — zero RAM leak).</div>
          </div>
          <div class="stat-line">
            <button class="btn btn-ghost btn-sm" onclick="loadLiveLogs()">↻ Refresh</button>
            <button class="btn btn-danger btn-sm" onclick="clearLiveLogs()">🗑 Clear Logs</button>
          </div>
        </div>
        <pre id="liveLogsBox" style="background:rgba(2,8,18,0.95);border:1px solid var(--border-soft);border-radius:12px;padding:13px;max-height:480px;overflow-y:auto;font-family:'Cascadia Code',monospace;font-size:11.8px;line-height:1.5;color:#cbd5e1;white-space:pre-wrap;word-break:break-word;margin:0;">Loading logs...</pre>
      </div>
    </section>

    <!-- CODE & BACKUP TAB -->
    <section id="tab-code" class="tab-pane hidden">
      <div class="card">
        <div class="card-head">
          <div>
            <h3 class="card-title">Live Code Editor &amp; Backup</h3>
            <div class="card-sub">Update any file from <b>index.js</b> to <b>package.json</b>, download single files, or export the full bot ZIP.</div>
          </div>
          <div class="stat-line">
            <button class="btn btn-ghost btn-sm" onclick="downloadSelectedFile()">⬇ Download File</button>
            <button class="btn btn-emerald btn-sm" onclick="downloadFullBotZip()">⬇ Full Bot ZIP</button>
            <button class="btn btn-danger btn-sm hidden" id="restartAfterSaveBtn" onclick="restartBotServer()">⟳ Restart Now</button>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px;margin-bottom:12px;">
          <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:10px;padding:10px;">
            <div style="font-size:12px;font-weight:600;margin-bottom:6px;">📁 Create New Folder</div>
            <div style="display:flex;gap:6px;">
              <input id="newFolderPath" type="text" placeholder="e.g. plugins/custom" style="flex:1;min-width:0;" />
              <button class="btn btn-ghost btn-sm" onclick="createNewFolder()">➕ Folder</button>
            </div>
          </div>
          <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:10px;padding:10px;">
            <div style="font-size:12px;font-weight:600;margin-bottom:6px;">📄 Create New File</div>
            <div style="display:flex;gap:6px;">
              <input id="newFilePath" type="text" placeholder="e.g. commands/mycmd.js" style="flex:1;min-width:0;" />
              <button class="btn btn-emerald btn-sm" onclick="createNewFile()">➕ File</button>
            </div>
          </div>
          <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:10px;padding:10px;">
            <div style="font-size:12px;font-weight:600;margin-bottom:6px;">📤 Upload File / Folder</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              <input id="uploadTargetDir" type="text" placeholder="Target folder (optional)" style="flex:1;min-width:110px;" />
              <label class="btn btn-primary btn-sm" style="cursor:pointer;margin:0;">
                📄 File(s)
                <input id="uploadFileInput" type="file" multiple style="display:none;" onchange="handleFileUpload(this, false)" />
              </label>
              <label class="btn btn-ghost btn-sm" style="cursor:pointer;margin:0;">
                📁 Folder
                <input id="uploadFolderInput" type="file" webkitdirectory directory multiple style="display:none;" onchange="handleFileUpload(this, true)" />
              </label>
            </div>
          </div>
        </div>
        <div id="folderSummaryBar" class="muted" style="font-size:11.5px;margin-bottom:8px;">Folders: loading...</div>
        <div class="field-row" style="grid-template-columns: 1fr auto auto auto;">
          <select id="editFileSelect" onchange="loadSelectedFile()"></select>
          <button class="btn btn-ghost" onclick="loadSelectedFile()">↻ Load</button>
          <button class="btn btn-danger" onclick="deleteSelectedFile()" title="Delete selected file">🗑 Delete</button>
          <button class="btn btn-primary" onclick="saveEditedFile()">💾 Save &amp; Apply</button>
        </div>
        <textarea id="editFileContent" spellcheck="false" placeholder="Select a file to edit..."></textarea>
        <div id="editFileStatus" class="muted" style="font-size:12px;margin-top:8px;">Ready.</div>
      </div>
    </section>

    <!-- DIRECTORY BROWSER TAB -->
    <section id="tab-directory" class="tab-pane hidden">
      <div class="card">
        <div class="card-head">
          <div>
            <h3 class="card-title">📁 Project Directory &amp; Direct Upload</h3>
            <div class="card-sub">Open any folder (e.g. <b>assets</b>, <b>commands</b>, <b>data</b>, <b>database</b>) and upload, create, edit, or delete files directly inside it.</div>
          </div>
          <div class="stat-line">
            <button class="btn btn-ghost btn-sm" onclick="dirGoUp()">⬆ Back</button>
            <button class="btn btn-ghost btn-sm" onclick="loadDirectory(currentDirPath)">↻ Refresh</button>
          </div>
        </div>
        <div id="dirBreadcrumb" style="font-size:13px;padding:8px 12px;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);margin-bottom:12px;">Root /</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin-bottom:12px;">
          <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:10px;padding:10px;">
            <div style="font-size:12px;font-weight:600;margin-bottom:6px;">➕ New Folder Here</div>
            <div style="display:flex;gap:6px;">
              <input id="dirNewFolderName" type="text" placeholder="e.g. assets" style="flex:1;min-width:0;" />
              <button class="btn btn-ghost btn-sm" onclick="dirCreateFolder()">Create</button>
            </div>
          </div>
          <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:10px;padding:10px;">
            <div style="font-size:12px;font-weight:600;margin-bottom:6px;">📄 New File Here</div>
            <div style="display:flex;gap:6px;">
              <input id="dirNewFileName" type="text" placeholder="e.g. test.js or info.json" style="flex:1;min-width:0;" />
              <button class="btn btn-emerald btn-sm" onclick="dirCreateFile()">Create</button>
            </div>
          </div>
          <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:10px;padding:10px;">
            <div style="font-size:12px;font-weight:600;margin-bottom:6px;">📤 Upload Directly Here</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              <label class="btn btn-primary btn-sm" style="cursor:pointer;margin:0;">
                📄 Upload File(s)
                <input id="dirUploadFileInput" type="file" multiple style="display:none;" onchange="dirHandleUpload(this, false)" />
              </label>
              <label class="btn btn-ghost btn-sm" style="cursor:pointer;margin:0;">
                📁 Upload Folder
                <input id="dirUploadFolderInput" type="file" webkitdirectory directory multiple style="display:none;" onchange="dirHandleUpload(this, true)" />
              </label>
            </div>
          </div>
        </div>
        <div id="dirStatus" class="muted" style="font-size:12px;margin-bottom:10px;">Ready.</div>
        <div id="dirEntriesList" style="display:grid;gap:6px;"></div>
      </div>
    </section>
  </main>
</div>

<!-- ADMIN LOGIN MODAL -->
<div id="loginModal" class="modal-bg hidden">
  <div class="modal modal-sm">
    <h3 style="margin:0 0 6px;font-size:18px;">🔒 Admin Access</h3>
    <p class="muted" style="font-size:12.5px;margin:0 0 14px;">Enter admin password to unlock dashboard, sessions, settings, commands &amp; code editor.</p>
    <input id="loginPasswordInput" type="password" placeholder="Enter password" onkeydown="if(event.key==='Enter')submitAdminLogin()" />
    <div id="loginError" style="color:#fca5a5;font-size:12px;margin-top:8px;"></div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;">
      <button class="btn btn-ghost" onclick="closeLoginModal()">Cancel</button>
      <button class="btn btn-primary" onclick="submitAdminLogin()">Unlock</button>
    </div>
  </div>
</div>

<!-- ADD CUSTOM COMMAND MODAL -->
<div id="addCmdModal" class="modal-bg hidden">
  <div class="modal">
    <h3 style="margin:0 0 12px;">Add / Edit Custom Command</h3>
    <div class="field-row">
      <input id="newCmdName" placeholder="Command name (without dot)" />
      <input id="newCmdAliases" placeholder="Aliases (comma separated)" />
      <input id="newCmdCategory" placeholder="Category (e.g. custom)" value="custom" />
    </div>
    <input id="newCmdDesc" placeholder="Short description" style="margin-bottom:10px;" />
    <textarea id="newCmdCode" style="min-height:190px;" placeholder="async (ctx) => { await ctx.reply('Hello!'); }"></textarea>
    <div id="addCmdStatus" class="muted" style="font-size:12px;margin-top:8px;"></div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
      <button class="btn btn-ghost" onclick="closeAddCmdModal()">Close</button>
      <button class="btn btn-primary" onclick="saveNewCommand()">Save Command</button>
    </div>
  </div>
</div>

<div id="toast" class="toast"></div>

<script>
var isUnlocked = false;
var selectedSessionId = '';
var lastStatusData = null;
var allCommandsFull = [];
var disabledCommandSet = new Set();
var selectedCmdCategory = 'all';
var customCommandsCache = [];
var filesLoadedOnce = false;
var toastTimer = null;

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function(ch) {
    return ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[ch];
  });
}

function showToast(msg) {
  var el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(function() { el.classList.remove('show'); }, 2800);
}

function switchTab(name) {
  var tabs = document.querySelectorAll('.tab');
  for (var i = 0; i < tabs.length; i++) {
    tabs[i].classList.toggle('active', tabs[i].getAttribute('data-tab') === name);
  }
  var panes = document.querySelectorAll('.tab-pane');
  for (var j = 0; j < panes.length; j++) {
    panes[j].classList.toggle('hidden', panes[j].id !== ('tab-' + name));
  }
  if (name === 'commands') loadCommandsManager();
  if (name === 'settings') loadUserSettings();
  if (name === 'code' && !filesLoadedOnce) loadFileList();
  if (name === 'directory') loadDirectory(currentDirPath);
  if (name === 'menu') loadMenuConfig();
  if (name === 'logs') loadLiveLogs();
}

function openLoginModal() {
  document.getElementById('loginError').textContent = '';
  document.getElementById('loginPasswordInput').value = '';
  document.getElementById('loginModal').classList.remove('hidden');
  setTimeout(function() { document.getElementById('loginPasswordInput').focus(); }, 60);
}
function closeLoginModal() { document.getElementById('loginModal').classList.add('hidden'); }

function applyAuthUI(auth) {
  isUnlocked = Boolean(auth);
  document.getElementById('publicPairSection').classList.toggle('hidden', isUnlocked);
  document.getElementById('adminPanel').classList.toggle('hidden', !isUnlocked);
  document.getElementById('adminLoginBtn').classList.toggle('hidden', isUnlocked);
  document.getElementById('adminLogoutBtn').classList.toggle('hidden', !isUnlocked);
  document.getElementById('adminZipBtn').classList.toggle('hidden', !isUnlocked);
  if (isUnlocked) {
    refresh();
    loadCommandsManager();
  }
}

function checkAuthStatus() {
  fetch('/api/auth/status?_=' + Date.now()).then(function(r) { return r.json(); }).then(function(d) {
    applyAuthUI(Boolean(d && d.authenticated));
  }).catch(function() { applyAuthUI(false); });
}

function submitAdminLogin() {
  var pass = document.getElementById('loginPasswordInput').value;
  var errEl = document.getElementById('loginError');
  errEl.textContent = 'Checking...';
  fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: pass })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { errEl.textContent = d.error || 'Wrong password!'; return; }
    closeLoginModal();
    showToast('Admin panel unlocked!');
    applyAuthUI(true);
  }).catch(function() { errEl.textContent = 'Network error'; });
}

function logoutAdmin() {
  fetch('/api/auth/logout', { method: 'POST' }).then(function() {
    applyAuthUI(false);
    showToast('Logged out');
  });
}

function generatePairCode(mode) {
  var phone = document.getElementById(mode + 'Phone').value.trim();
  var botName = document.getElementById(mode + 'BotName').value.trim();
  var ownerEl = document.getElementById(mode + 'OwnerName');
  var ownerName = ownerEl ? ownerEl.value.trim() : '';
  var errEl = document.getElementById(mode + 'PairError');
  var box = document.getElementById(mode + 'PairResult');
  errEl.textContent = '';
  box.classList.add('hidden');
  if (!phone) { errEl.textContent = 'Please enter a phone number with country code.'; return; }
  errEl.textContent = 'Generating pairing code...';
  fetch('/api/pair', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: phone, botName: botName, ownerName: ownerName })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { errEl.textContent = d.error || 'Failed to generate code.'; return; }
    errEl.textContent = '';
    document.getElementById(mode + 'PairCode').textContent = d.code || '----';
    document.getElementById(mode + 'PairMeta').textContent = 'Session: ' + (d.sessionId || d.phone) + ' • Valid ~2 minutes';
    box.classList.remove('hidden');
    showToast('Pairing code generated!');
    if (isUnlocked) setTimeout(refresh, 1500);
  }).catch(function() { errEl.textContent = 'Request failed. Please try again.'; });
}

function refresh() {
  if (!isUnlocked) return;
  var q = selectedSessionId ? ('?session=' + encodeURIComponent(selectedSessionId)) : '';
  fetch('/api/status' + q + (q ? '&' : '?') + '_=' + Date.now()).then(function(r) {
    if (r.status === 401) { applyAuthUI(false); return null; }
    return r.json();
  }).then(function(d) {
    if (!d) return;
    lastStatusData = d;
    var sessions = d.sessions || [];
    var onlineCount = sessions.filter(function(s) { return s.status === 'open' || s.connectionStatus === 'open'; }).length;
    document.getElementById('kpiSessions').textContent = onlineCount + ' / ' + sessions.length;
    document.getElementById('kpiStored').textContent = (d.storedSessionsCount || sessions.length) + ' stored sessions';
    document.getElementById('kpiRam').textContent = (d.ramMB || 0) + ' MB';
    var upMin = Math.floor((d.uptimeSec || 0) / 60);
    document.getElementById('kpiUptime').textContent = 'Uptime ' + (upMin >= 60 ? (Math.floor(upMin/60) + 'h ' + (upMin%60) + 'm') : (upMin + 'm'));
    renderSessionsTable(sessions);
    syncSessionDropdowns(sessions);
  }).catch(function() {});
}

function renderSessionsTable(sessions) {
  var tb = document.getElementById('sessionsTbody');
  if (!sessions.length) { tb.innerHTML = '<tr><td colspan="5" class="muted">No active sessions yet.</td></tr>'; return; }
  tb.innerHTML = sessions.map(function(s) {
    var sid = s.sessionId || s.id || s.phone || '';
    var st = s.status || s.connectionStatus || 'closed';
    var badge = st === 'open' ? '<span class="badge b-on">● Online</span>' : (st === 'connecting' ? '<span class="badge b-warn">◌ Connecting</span>' : '<span class="badge b-off">○ Offline</span>');
    return '<tr>'
      + '<td class="mono"><b>' + esc(sid) + '</b></td>'
      + '<td>' + esc(s.botName || s.name || 'Bot') + '</td>'
      + '<td>' + badge + '</td>'
      + '<td class="mono">' + esc((s.ramEstMB != null ? s.ramEstMB : (lastStatusData && lastStatusData.ramMB ? (lastStatusData.ramMB / Math.max(1, sessions.length)).toFixed(1) : '0')) + ' MB') + '</td>'
      + '<td>' + esc(s.messagesHandled || s.msgCount || s.messageCount || 0) + '</td>'
      + '<td style="white-space:nowrap;">'
      + '<button class="btn btn-ghost btn-sm" onclick="jumpToSettings(\\'' + esc(sid) + '\\')">🎛 Settings</button> '
      + '<button class="btn btn-ghost btn-sm" onclick="reconnectSession(\\'' + esc(sid) + '\\')">↻</button> '
      + '<button class="btn btn-danger btn-sm" onclick="logoutSession(\\'' + esc(sid) + '\\')">✕</button>'
      + '</td></tr>';
  }).join('');
}

function syncSessionDropdowns(sessions) {
  var ids = sessions.map(function(s) { return s.sessionId || s.id || s.phone || ''; }).filter(Boolean);
  var setSel = document.getElementById('settingsSessionSelect');
  var prevSet = setSel.value;
  setSel.innerHTML = ids.length ? ids.map(function(id) { return '<option value="' + esc(id) + '">Session: ' + esc(id) + '</option>'; }).join('') : '<option value="">No sessions</option>';
  if (prevSet && ids.indexOf(prevSet) !== -1) setSel.value = prevSet;

  var cmdSel = document.getElementById('cmdScopeSelect');
  var prevCmd = cmdSel.value || 'global';
  cmdSel.innerHTML = '<option value="global">🌐 Global (All Users)</option>' + ids.map(function(id) { return '<option value="session:' + esc(id) + '">👤 Session: ' + esc(id) + '</option>'; }).join('');
  if (prevCmd === 'global' || ids.indexOf(prevCmd.replace('session:', '')) !== -1) cmdSel.value = prevCmd;

  var mSel = document.getElementById('menuScopeSelect');
  if (mSel) {
    var prevM = mSel.value || 'global';
    mSel.innerHTML = '<option value="global">🌐 Global (All Users)</option>' + ids.map(function(id) { return '<option value="session:' + esc(id) + '">👤 Session: ' + esc(id) + '</option>'; }).join('');
    if (prevM === 'global' || ids.indexOf(prevM.replace('session:', '')) !== -1) mSel.value = prevM;
  }

}

function jumpToSettings(sid) {
  switchTab('settings');
  var sel = document.getElementById('settingsSessionSelect');
  sel.value = sid;
  loadUserSettings();
}
function loadUserSettings() {
  var sid = document.getElementById('settingsSessionSelect').value;
  var grid = document.getElementById('userTogglesGrid');
  if (!sid) { grid.innerHTML = '<div class="muted">Connect a WhatsApp session first.</div>'; return; }
  grid.innerHTML = '<div class="muted">Loading settings for ' + esc(sid) + '...</div>';
  if (lastStatusData && Array.isArray(lastStatusData.sessions)) {
    var matchedSess = lastStatusData.sessions.find(function(x) { return (x.sessionId || x.id || x.phone) === sid; });
    if (matchedSess) {
      var bn = document.getElementById('editBrandBotName');
      var on = document.getElementById('editBrandOwnerName');
      if (bn) bn.value = matchedSess.botName || matchedSess.name || '';
      if (on) on.value = matchedSess.ownerName || '';
    }
  }
  fetch('/api/settings/get?session=' + encodeURIComponent(sid) + '&_=' + Date.now()).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { grid.innerHTML = '<div style="color:#fca5a5;">' + esc(d.error || 'Error') + '</div>'; return; }
    grid.innerHTML = (d.settings || []).map(function(t) {
      return '<div class="toggle-card ' + (t.value ? 'is-on' : '') + '" id="tcard-' + esc(t.key) + '">'
        + '<div class="toggle-info"><b>' + esc(t.label) + '</b><small>' + esc(t.desc) + '</small></div>'
        + '<label class="switch"><input type="checkbox" ' + (t.value ? 'checked' : '') + ' onchange="toggleUserSetting(\\'' + esc(sid) + '\\', \\'' + esc(t.key) + '\\', this.checked)" /><span class="slider"></span></label>'
        + '</div>';
    }).join('');
  }).catch(function() { grid.innerHTML = '<div style="color:#fca5a5;">Failed to load settings.</div>'; });
}

function toggleUserSetting(sid, key, val) {
  fetch('/api/settings/set', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, key: key, value: Boolean(val) })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { showToast('Error: ' + (d.error || 'Failed')); loadUserSettings(); return; }
    var card = document.getElementById('tcard-' + key);
    if (card) card.classList.toggle('is-on', Boolean(d.value));
    showToast(key + ' turned ' + (d.value ? 'ON' : 'OFF') + ' for ' + sid);
  });
}

/* ALL COMMANDS ON/OFF MANAGER */
function loadCommandsManager() {
  if (!isUnlocked) return;
  var scope = (document.getElementById('cmdScopeSelect') && document.getElementById('cmdScopeSelect').value) || 'global';
  fetch('/api/commands/list?scope=' + encodeURIComponent(scope) + '&_=' + Date.now()).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) return;
    allCommandsFull = d.commands || [];
    disabledCommandSet = new Set((d.disabledCommands || []).map(function(x) { return String(x).toLowerCase(); }));
    customCommandsCache = d.customCommands || [];
    document.getElementById('kpiCommands').textContent = allCommandsFull.length;
    document.getElementById('kpiDisabled').textContent = disabledCommandSet.size + ' disabled (' + (scope === 'global' ? 'global' : scope.replace('session:', '')) + ')';
    renderCategoryBar(d.categories || []);
    renderCommandsManager();
    renderCustomCmdList();
  }).catch(function() {});
}

function renderCategoryBar(categories) {
  var bar = document.getElementById('cmdCategoryBar');
  var counts = {};
  allCommandsFull.forEach(function(c) { counts[c.category] = (counts[c.category] || 0) + 1; });
  var cats = categories.length ? categories : Object.keys(counts);
  var html = '<button class="cat-chip ' + (selectedCmdCategory === 'all' ? 'active' : '') + '" onclick="selectCmdCategory(\\'all\\')">All (' + allCommandsFull.length + ')</button>';
  cats.forEach(function(cat) {
    html += '<button class="cat-chip ' + (selectedCmdCategory === cat ? 'active' : '') + '" onclick="selectCmdCategory(\\'' + esc(cat) + '\\')">' + esc(cat) + ' (' + (counts[cat] || 0) + ')</button>';
  });
  bar.innerHTML = html;
}

function selectCmdCategory(cat) {
  selectedCmdCategory = cat;
  var chips = document.querySelectorAll('.cat-chip');
  for (var i = 0; i < chips.length; i++) {
    var txt = chips[i].textContent.toLowerCase();
    chips[i].classList.toggle('active', txt.indexOf(cat.toLowerCase() + ' (') === 0 || (cat === 'all' && txt.indexOf('all (') === 0));
  }
  renderCommandsManager();
}

function getFilteredCommands() {
  var q = (document.getElementById('cmdSearchInput').value || '').trim().toLowerCase();
  var st = document.getElementById('cmdStateFilter').value || 'all';
  return allCommandsFull.filter(function(c) {
    if (selectedCmdCategory !== 'all' && c.category !== selectedCmdCategory) return false;
    var isDisabled = disabledCommandSet.has(String(c.name).toLowerCase());
    if (st === 'on' && isDisabled) return false;
    if (st === 'off' && !isDisabled) return false;
    if (q) {
      var hay = (c.name + ' ' + (c.aliases || []).join(' ') + ' ' + (c.category || '') + ' ' + (c.description || '')).toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });
}

function renderCommandsManager() {
  var grid = document.getElementById('cmdManagerGrid');
  var list = getFilteredCommands();
  var scope = document.getElementById('cmdScopeSelect').value || 'global';
  document.getElementById('cmdStatsLine').textContent = 'Showing ' + list.length + ' of ' + allCommandsFull.length + ' commands • Scope: ' + (scope === 'global' ? 'Global (All Users)' : scope.replace('session:', 'Session ')) + ' • ' + disabledCommandSet.size + ' OFF';
  if (!list.length) { grid.innerHTML = '<div class="muted">No matching commands found.</div>'; return; }
  grid.innerHTML = list.map(function(c) {
    var key = String(c.name).toLowerCase();
    var isEnabled = !disabledCommandSet.has(key);
    var aliasTxt = (c.aliases && c.aliases.length) ? (' • ' + c.aliases.slice(0, 3).join(', ')) : '';
    return '<div class="cmd-card ' + (isEnabled ? '' : 'disabled') + '" id="ccard-' + esc(key) + '">'
      + '<div class="cmd-meta">'
      + '<div class="cmd-name">.' + esc(c.name) + '</div>'
      + '<span class="cmd-cat">' + esc(c.category || 'general') + esc(aliasTxt) + '</span>'
      + (c.description ? ('<div class="cmd-desc">' + esc(c.description) + '</div>') : '')
      + '</div>'
      + '<label class="switch"><input type="checkbox" ' + (isEnabled ? 'checked' : '') + ' onchange="toggleSingleCommand(\\'' + esc(key) + '\\', this.checked)" /><span class="slider"></span></label>'
      + '</div>';
  }).join('');
}

function toggleSingleCommand(cmdName, enabled) {
  var scope = document.getElementById('cmdScopeSelect').value || 'global';
  fetch('/api/commands/toggle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scope: scope, name: cmdName, enabled: Boolean(enabled) })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { showToast('Error: ' + (d.error || 'Failed')); loadCommandsManager(); return; }
    disabledCommandSet = new Set((d.disabledCommands || []).map(function(x) { return String(x).toLowerCase(); }));
    var card = document.getElementById('ccard-' + cmdName);
    if (card) card.classList.toggle('disabled', !enabled);
    document.getElementById('kpiDisabled').textContent = disabledCommandSet.size + ' disabled';
    showToast('.' + cmdName + ' turned ' + (enabled ? 'ON' : 'OFF'));
    renderCommandsManager();
  });
}

function bulkToggleVisible(enable) {
  var list = getFilteredCommands().map(function(c) { return c.name; });
  if (!list.length) return;
  if (!confirm((enable ? 'Enable ' : 'Disable ') + list.length + ' visible commands?')) return;
  var scope = document.getElementById('cmdScopeSelect').value || 'global';
  fetch('/api/commands/bulk-toggle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scope: scope, names: list, enabled: Boolean(enable) })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { showToast('Error: ' + (d.error || 'Failed')); return; }
    disabledCommandSet = new Set((d.disabledCommands || []).map(function(x) { return String(x).toLowerCase(); }));
    renderCommandsManager();
    showToast((enable ? 'Enabled ' : 'Disabled ') + list.length + ' commands!');
  });
}

function reloadAllCommands() {
  fetch('/api/commands/reload', { method: 'POST' }).then(function(r) { return r.json(); }).then(function(d) {
    showToast(d.ok ? ('Reloaded ' + (d.totalCommands || 0) + ' commands!') : ('Reload failed: ' + (d.error || '')));
    loadCommandsManager();
  });
}

function renderCustomCmdList() {
  var box = document.getElementById('customCmdList');
  if (!customCommandsCache.length) { box.innerHTML = 'No custom commands yet.'; return; }
  box.innerHTML = customCommandsCache.map(function(c) {
    return '<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border-soft);">'
      + '<div><b style="color:var(--cyan);">.' + esc(c.name) + '</b> <span class="muted">' + esc(c.description || '') + '</span></div>'
      + '<div><button class="btn btn-sm btn-ghost" onclick="editCustomCmd(\\'' + esc(c.name) + '\\')">✏ Edit</button> '
      + '<button class="btn btn-sm btn-danger" onclick="deleteCustomCmd(\\'' + esc(c.name) + '\\')">🗑 Delete</button></div></div>';
  }).join('');
}

/* VAULT */
/* DEDICATED WHATSAPP WEB CHATS SECTION */
var cachedChatsList = [];
var activeChatJid = '';
var activeChatSessionId = '';
var activeChatFilter = 'all';
var chatAutoTimer = null;

function reconnectAllOldSessions() { fetch('/api/sessions/reconnect-all', { method: 'POST' }).then(function() { showToast('Reconnecting all sessions...'); refresh(); }); }
function reconnectSession(sid) { fetch('/api/sessions/reconnect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: sid }) }).then(function() { showToast('Reconnecting ' + sid + '...'); refresh(); }); }
function logoutSession(sid) {
  if (!confirm('Logout and remove session ' + sid + '?')) return;
  fetch('/api/sessions/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: sid }) }).then(function() {
    if (selectedSessionId === sid) selectedSessionId = '';
    showToast('Removed session ' + sid);
    refresh();
  });
}
function clearAllCache() {
  var q = selectedSessionId ? ('?session=' + encodeURIComponent(selectedSessionId)) : '';
  fetch('/api/cache/clear' + q, { method: 'POST' }).then(function() { showToast('Cache cleared!'); refresh(); });
}

/* CUSTOM COMMAND MODAL */
function openAddCmdModal() { document.getElementById('addCmdModal').classList.remove('hidden'); }
function closeAddCmdModal() { document.getElementById('addCmdModal').classList.add('hidden'); }
function editCustomCmd(name) {
  var item = customCommandsCache.find(function(x) { return x.name === name; });
  if (!item) return;
  document.getElementById('newCmdName').value = item.name || '';
  document.getElementById('newCmdAliases').value = (item.aliases || []).join(', ');
  document.getElementById('newCmdCategory').value = item.category || 'custom';
  document.getElementById('newCmdDesc').value = item.description || '';
  document.getElementById('newCmdCode').value = item.code || '';
  openAddCmdModal();
}
function deleteCustomCmd(name) { fetch('/api/commands/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name }) }).then(function() { showToast('Deleted .' + name); loadCommandsManager(); }); }
function saveNewCommand() {
  var st = document.getElementById('addCmdStatus');
  st.textContent = 'Saving...';
  fetch('/api/commands/add', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: document.getElementById('newCmdName').value.trim(),
      aliases: document.getElementById('newCmdAliases').value.split(',').map(function(s) { return s.trim(); }).filter(Boolean),
      category: document.getElementById('newCmdCategory').value.trim() || 'custom',
      description: document.getElementById('newCmdDesc').value.trim(),
      code: document.getElementById('newCmdCode').value
    })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { st.textContent = 'Error: ' + (d.error || 'Failed'); return; }
    st.textContent = 'Saved successfully!';
    showToast('Custom command saved!');
    loadCommandsManager();
  });
}


/* DIRECTORY BROWSER (ZERO-REGEX SLASH HELPER) */
var currentDirPath = '';
function trimSlashes(s) {
  s = String(s || '').trim().split(String.fromCharCode(92)).join('/');
  while (s.charAt(0) === '/') s = s.slice(1);
  while (s.charAt(s.length - 1) === '/') s = s.slice(0, -1);
  return s;
}
function fmtBytes(n) {
  n = Number(n || 0);
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1048576).toFixed(2) + ' MB';
}
function loadDirectory(dirPath) {
  currentDirPath = trimSlashes(dirPath || '');
  var st = document.getElementById('dirStatus');
  var box = document.getElementById('dirEntriesList');
  var bc = document.getElementById('dirBreadcrumb');
  if (!st || !box) return;
  st.textContent = 'Loading ' + (currentDirPath || 'Root') + '...';
  fetch('/api/files/browse?dir=' + encodeURIComponent(currentDirPath) + '&_=' + Date.now())
    .then(function(r) { return r.json(); })
    .then(function(d) {
      if (!d.ok) { st.textContent = 'Error: ' + (d.error || 'Failed'); return; }
      currentDirPath = d.dir || '';
      if (bc) {
        var parts = currentDirPath ? currentDirPath.split('/') : [];
        var html = '<a href="javascript:void(0)" onclick="loadDirectory(\\x27\\x27)" style="color:#93c5fd;text-decoration:none;font-weight:600;">Root</a>';
        var acc = '';
        for (var i = 0; i < parts.length; i++) {
          acc = acc ? (acc + '/' + parts[i]) : parts[i];
          html += ' / <a href="javascript:void(0)" onclick="loadDirectory(\\x27' + esc(acc) + '\\x27)" style="color:#93c5fd;text-decoration:none;font-weight:600;">' + esc(parts[i]) + '</a>';
        }
        bc.innerHTML = html;
      }
      var folders = d.folders || [];
      var files = d.files || [];
      var rows = [];
      for (var j = 0; j < folders.length; j++) {
        var fd = folders[j];
        rows.push(
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;border-radius:8px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);">' +
          '<a href="javascript:void(0)" onclick="loadDirectory(\\x27' + esc(fd.path) + '\\x27)" style="color:#fde68a;text-decoration:none;font-weight:600;flex:1;">📁 ' + esc(fd.name) + '</a>' +
          '<button class="btn btn-ghost btn-sm" onclick="loadDirectory(\\x27' + esc(fd.path) + '\\x27)">Open</button>' +
          '<button class="btn btn-danger btn-sm" onclick="dirDeleteItem(\\x27' + esc(fd.path) + '\\x27, true)">🗑</button>' +
          '</div>'
        );
      }
      for (var k = 0; k < files.length; k++) {
        var fl = files[k];
        var icon = (fl.ext === '.json') ? '🧩' : ((fl.ext === '.png' || fl.ext === '.jpg' || fl.ext === '.jpeg' || fl.ext === '.webp' || fl.ext === '.gif') ? '🖼️' : '📄');
        var editBtn = fl.isText
          ? '<button class="btn btn-primary btn-sm" onclick="dirEditFile(\\x27' + esc(fl.path) + '\\x27)">✏️ Edit</button>'
          : '';
        rows.push(
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;border-radius:8px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06);">' +
          '<div style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + icon + ' <b>' + esc(fl.name) + '</b> <span class="muted" style="font-size:11px;">(' + fmtBytes(fl.size) + ')</span></div>' +
          '<div style="display:flex;gap:6px;flex-shrink:0;">' +
          editBtn +
          '<button class="btn btn-ghost btn-sm" onclick="window.location.href=\\x27/api/files/download?file=\\x27+encodeURIComponent(\\x27' + esc(fl.path) + '\\x27)">⬇</button>' +
          '<button class="btn btn-danger btn-sm" onclick="dirDeleteItem(\\x27' + esc(fl.path) + '\\x27, false)">🗑</button>' +
          '</div></div>'
        );
      }
      box.innerHTML = rows.length ? rows.join('') : '<div class="muted" style="padding:14px;text-align:center;">This folder is empty. Create or upload files above.</div>';
      st.textContent = 'Showing ' + folders.length + ' folder(s) & ' + files.length + ' file(s) in /' + (currentDirPath || '');
    })
    .catch(function(e) { st.textContent = 'Error: ' + e.message; });
}
function dirGoUp() {
  if (!currentDirPath) return;
  var parts = currentDirPath.split('/');
  parts.pop();
  loadDirectory(parts.join('/'));
}
function dirCreateFolder() {
  var inp = document.getElementById('dirNewFolderName');
  var name = trimSlashes(inp.value || '');
  if (!name) { showToast('Enter a folder name'); return; }
  var target = currentDirPath ? (currentDirPath + '/' + name) : name;
  fetch('/api/files/create-folder', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folder: target })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { showToast('Error: ' + (d.error || 'Failed')); return; }
    inp.value = '';
    showToast('Folder created: ' + d.folder);
    loadDirectory(currentDirPath);
  });
}
function dirCreateFile() {
  var inp = document.getElementById('dirNewFileName');
  var name = trimSlashes(inp.value || '');
  if (!name) { showToast('Enter a file name'); return; }
  var target = currentDirPath ? (currentDirPath + '/' + name) : name;
  fetch('/api/files/create-file', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ file: target, content: '' })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { showToast('Error: ' + (d.error || 'Failed')); return; }
    inp.value = '';
    showToast('File created: ' + d.file);
    loadDirectory(currentDirPath);
  });
}
function dirEditFile(filePath) {
  switchTab('code');
  loadFileList(filePath);
}
function dirDeleteItem(itemPath, isFolder) {
  if (!confirm('Delete ' + (isFolder ? 'folder' : 'file') + ' "' + itemPath + '" permanently?')) return;
  fetch('/api/files/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target: itemPath })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { showToast('Error: ' + (d.error || 'Delete failed')); return; }
    showToast('Deleted: ' + itemPath);
    loadDirectory(currentDirPath);
  });
}
function dirHandleUpload(input, isFolder) {
  var list = input.files;
  if (!list || !list.length) return;
  var st = document.getElementById('dirStatus');
  st.textContent = 'Reading ' + list.length + (isFolder ? ' folder file(s)...' : ' file(s)...');
  var payload = [];
  var idx = 0;
  function next() {
    if (idx >= list.length) {
      st.textContent = 'Uploading to /' + (currentDirPath || '') + '...';
      fetch('/api/files/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetDir: currentDirPath, files: payload })
      }).then(function(r) { return r.json(); }).then(function(d) {
        input.value = '';
        if (!d.ok) { st.textContent = 'Upload error: ' + (d.error || 'Failed'); return; }
        st.textContent = 'Uploaded ' + (d.saved ? d.saved.length : 0) + ' file(s) into /' + (currentDirPath || '');
        showToast('Uploaded ' + (d.saved ? d.saved.length : 0) + ' file(s)!');
        loadDirectory(currentDirPath);
      }).catch(function(e) { input.value = ''; st.textContent = 'Upload error: ' + e.message; });
      return;
    }
    var f = list[idx++];
    var rel = (isFolder && f.webkitRelativePath) ? f.webkitRelativePath : f.name;
    var r = new FileReader();
    r.onload = function() {
      var res = String(r.result || '');
      var b64 = res.indexOf(',') !== -1 ? res.split(',')[1] : '';
      payload.push({ path: rel, base64: b64 });
      next();
    };
    r.onerror = function() { next(); };
    r.readAsDataURL(f);
  }
  next();
}

/* CODE EDITOR & DOWNLOADS */
function loadFileList(selectAfter) {
  fetch('/api/files/list?_=' + Date.now()).then(function(r) { return r.json(); }).then(function(d) {
    filesLoadedOnce = true;
    var sel = document.getElementById('editFileSelect');
    var prev = selectAfter || sel.value;
    var files = d.files || [];
    sel.innerHTML = files.map(function(f) { return '<option value="' + esc(f) + '">' + esc(f) + '</option>'; }).join('');
    if (prev && files.indexOf(prev) !== -1) sel.value = prev;
    var fbar = document.getElementById('folderSummaryBar');
    if (fbar) {
      var dirs = d.folders || [];
      fbar.textContent = 'Folders (' + dirs.length + '): ' + (dirs.slice(0, 12).join(', ') || '(root)') + (dirs.length > 12 ? ' ...' : '') + ' | Files: ' + files.length;
    }
    if (files.length) loadSelectedFile();
  });
}
function createNewFolder() {
  var inp = document.getElementById('newFolderPath');
  var folder = (inp.value || '').trim();
  if (!folder) { showToast('Enter a folder path first'); return; }
  var st = document.getElementById('editFileStatus');
  st.textContent = 'Creating folder ' + folder + '...';
  fetch('/api/files/create-folder', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folder: folder })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { st.textContent = 'Error: ' + (d.error || 'Failed'); return; }
    st.textContent = 'Created folder: ' + d.folder;
    inp.value = '';
    showToast('Folder created: ' + d.folder);
    loadFileList();
  }).catch(function(e) { st.textContent = 'Error: ' + e.message; });
}
function createNewFile() {
  var inp = document.getElementById('newFilePath');
  var file = (inp.value || '').trim();
  if (!file) { showToast('Enter a file path first'); return; }
  var st = document.getElementById('editFileStatus');
  st.textContent = 'Creating file ' + file + '...';
  fetch('/api/files/create-file', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ file: file, content: '' })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { st.textContent = 'Error: ' + (d.error || 'Failed'); return; }
    st.textContent = 'Created file: ' + d.file;
    inp.value = '';
    showToast('File created: ' + d.file);
    loadFileList(d.file);
  }).catch(function(e) { st.textContent = 'Error: ' + e.message; });
}
function deleteSelectedFile() {
  var file = document.getElementById('editFileSelect').value;
  if (!file) { showToast('Select a file first'); return; }
  if (!confirm('Delete file "' + file + '" permanently?')) return;
  var st = document.getElementById('editFileStatus');
  st.textContent = 'Deleting ' + file + '...';
  fetch('/api/files/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target: file })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { st.textContent = 'Error: ' + (d.error || 'Delete failed'); return; }
    st.textContent = 'Deleted ' + file;
    document.getElementById('editFileContent').value = '';
    showToast('Deleted ' + file);
    loadFileList();
  }).catch(function(e) { st.textContent = 'Error: ' + e.message; });
}
function handleFileUpload(input, isFolder) {
  var list = input.files;
  if (!list || !list.length) return;
  var targetDir = trimSlashes((document.getElementById('uploadTargetDir') || {}).value || '');
  var st = document.getElementById('editFileStatus');
  st.textContent = 'Reading ' + list.length + (isFolder ? ' folder file(s)...' : ' file(s)...');
  var filesPayload = [];
  var idx = 0;
  function readNext() {
    if (idx >= list.length) {
      st.textContent = 'Uploading ' + filesPayload.length + ' file(s)...';
      fetch('/api/files/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetDir: targetDir, files: filesPayload })
      }).then(function(r) { return r.json(); }).then(function(d) {
        input.value = '';
        if (!d.ok) { st.textContent = 'Upload error: ' + (d.error || 'Failed'); return; }
        st.textContent = 'Uploaded ' + (d.saved ? d.saved.length : 0) + ' file(s)' + (d.skipped && d.skipped.length ? (' (skipped ' + d.skipped.length + ')') : '') + '!';
        showToast('Uploaded ' + (d.saved ? d.saved.length : 0) + ' file(s)');
        loadFileList(d.saved && d.saved.length === 1 ? d.saved[0] : undefined);
      }).catch(function(e) {
        input.value = '';
        st.textContent = 'Upload error: ' + e.message;
      });
      return;
    }
    var f = list[idx++];
    var rel = (isFolder && f.webkitRelativePath) ? f.webkitRelativePath : f.name;
    var reader = new FileReader();
    reader.onload = function() {
      var res = String(reader.result || '');
      var b64 = res.indexOf(',') !== -1 ? res.split(',')[1] : '';
      filesPayload.push({ path: rel, base64: b64 });
      readNext();
    };
    reader.onerror = function() { readNext(); };
    reader.readAsDataURL(f);
  }
  readNext();
}
function loadSelectedFile() {
  var file = document.getElementById('editFileSelect').value;
  if (!file) return;
  var st = document.getElementById('editFileStatus');
  st.textContent = 'Loading ' + file + '...';
  document.getElementById('restartAfterSaveBtn').classList.add('hidden');
  fetch('/api/files/read?file=' + encodeURIComponent(file) + '&_=' + Date.now()).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { st.textContent = 'Error: ' + (d.error || 'Failed'); return; }
    document.getElementById('editFileContent').value = d.content || '';
    st.textContent = 'Loaded ' + file;
  });
}
function saveEditedFile() {
  var file = document.getElementById('editFileSelect').value;
  var content = document.getElementById('editFileContent').value;
  var st = document.getElementById('editFileStatus');
  st.textContent = 'Saving & validating ' + file + '...';
  fetch('/api/files/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ file: file, content: content })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { st.textContent = 'Error: ' + (d.error || 'Save failed'); return; }
    if (d.restartRequired) {
      st.textContent = 'Saved ' + d.file + '! Click Restart Now to apply changes.';
      document.getElementById('restartAfterSaveBtn').classList.remove('hidden');
    } else {
      st.textContent = 'Saved & live-reloaded ' + d.file + ' (' + (d.totalCommands || 0) + ' commands)!';
      document.getElementById('restartAfterSaveBtn').classList.add('hidden');
    }
    showToast('Updated ' + d.file);
    loadCommandsManager();
  });
}
function downloadSelectedFile() {
  var file = document.getElementById('editFileSelect').value;
  if (!file) { showToast('Select a file first'); return; }
  window.location.href = '/api/files/download?file=' + encodeURIComponent(file);
  showToast('Downloading ' + file + '...');
}
function downloadFullBotZip() {
  window.location.href = '/api/files/download-all?_=' + Date.now();
  showToast('Preparing full latest bot ZIP...');
}
function restartBotServer() {
  if (!confirm('Restart bot now to apply updated core files?')) return;
  showToast('Restarting bot...');
  fetch('/api/system/restart', { method: 'POST' }).then(function() {
    setTimeout(function() { location.reload(); }, 4500);
  });
}

/* MENU STYLE DESIGNER */
var selectedMenuStyle = '4';
function selectMenuStyle(st) {
  selectedMenuStyle = String(st || '4');
  ['1', '2', '3', '4'].forEach(function(k) {
    var card = document.getElementById('mstyle-' + k);
    var badge = document.getElementById('mbadge-' + k);
    if (card) card.classList.toggle('is-on', k === selectedMenuStyle);
    if (badge) badge.textContent = (k === selectedMenuStyle) ? '✓ Active' : 'Select';
  });
}
function loadMenuConfig() {
  if (!isUnlocked) return;
  var scope = (document.getElementById('menuScopeSelect') && document.getElementById('menuScopeSelect').value) || 'global';
  fetch('/api/menu/get?scope=' + encodeURIComponent(scope) + '&_=' + Date.now()).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) return;
    selectMenuStyle(d.menuStyle || '4');
    document.getElementById('menuSaveStatus').textContent = 'Loaded menu style for ' + (scope === 'global' ? 'Global' : scope.replace('session:', 'Session ')) + ' (Active: Style ' + (d.menuStyle || '4') + ')';
  }).catch(function() {});
}
function saveMenuConfig() {
  var scope = (document.getElementById('menuScopeSelect') && document.getElementById('menuScopeSelect').value) || 'global';
  var stEl = document.getElementById('menuSaveStatus');
  stEl.textContent = 'Saving...';
  fetch('/api/menu/set', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scope: scope, menuStyle: selectedMenuStyle })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { stEl.textContent = 'Error: ' + (d.error || 'Failed'); return; }
    stEl.textContent = 'Saved! Style ' + d.menuStyle + ' is now active for ' + (scope === 'global' ? 'Global' : scope.replace('session:', 'Session ')) + '.';
    showToast('Menu Style ' + d.menuStyle + ' saved!');
  }).catch(function() { stEl.textContent = 'Save failed.'; });
}
function saveSessionBrand() {
  var sid = document.getElementById('settingsSessionSelect').value;
  var botName = document.getElementById('editBrandBotName').value.trim();
  var ownerName = document.getElementById('editBrandOwnerName').value.trim();
  var st = document.getElementById('brandSaveStatus');
  if (!sid) { st.textContent = 'Select a session first.'; return; }
  st.textContent = 'Updating...';
  fetch('/api/sessions/brand', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: sid, botName: botName, ownerName: ownerName })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (!d.ok) { st.textContent = 'Error: ' + (d.error || 'Failed'); return; }
    st.textContent = 'Updated! Bot: ' + d.botName + ' • Owner: ' + d.ownerName + ' (live in .menu now)';
    showToast('Updated name for ' + sid);
    refresh();
  }).catch(function() { st.textContent = 'Update failed.'; });
}
function clearAllBotData() {
  if (!confirm('Clear ALL saved vault/cache data (View-Once, Anti-Delete, Status media & memory cache)? Connected WhatsApp sessions & code will stay SAFE.')) return;
  fetch('/api/data/clear-all', { method: 'POST' }).then(function(r) { return r.json(); }).then(function(d) {
    showToast(d.ok ? ('Cleared cache & media only (sessions safe)! Removed ' + (d.removedFiles || 0) + ' files • RAM: ' + d.ramMB + ' MB') : ('Error: ' + (d.error || 'Failed')));
    refresh();
  }).catch(function() { showToast('Clear data failed'); });
}

/* LIVE LOGS */
var logsAutoTimer = null;
function loadLiveLogs() {
  if (!isUnlocked) return;
  fetch('/api/logs?_=' + Date.now()).then(function(r) { return r.json(); }).then(function(d) {
    var box = document.getElementById('liveLogsBox');
    if (!box) return;
    if (!d.ok || !Array.isArray(d.logs) || !d.logs.length) {
      box.textContent = 'No logs yet.';
      return;
    }
    box.textContent = d.logs.map(function(l) {
      var t = new Date(l.ts || Date.now()).toLocaleTimeString('en-GB');
      return '[' + t + '] [' + (l.level || 'INFO') + '] ' + (l.msg || '');
    }).join('\\n');
    box.scrollTop = box.scrollHeight;
  }).catch(function() {});
}
function clearLiveLogs() {
  fetch('/api/logs/clear', { method: 'POST' }).then(function() {
    showToast('Logs cleared');
    loadLiveLogs();
  });
}

checkAuthStatus();
function refreshStickerVault(preserveStatus) {
  fetch('/api/stickers/list?_=' + Date.now()).then(function(r) { return r.json(); }).then(function(d) {
    var total = Number(d.total || 0);
    var cmdRange = total === 0 ? 'None yet' : (total === 1 ? '.sr1' : '.sr1 – .sr' + total);
    var folderName = (d.folderName || 'stickers') + '/';

    var b = document.getElementById('stickerVaultBadge');
    if (b) {
      b.textContent = total === 0
        ? '0 Stickers Available'
        : (total === 1 ? '1 Sticker Available (.sr1)' : total + ' Stickers Available (' + cmdRange + ')');
    }
    var sub = document.getElementById('stickerCmdRangeSub');
    if (sub) sub.textContent = total > 0 ? cmdRange : '.sr1 – .srN';

    var meta = document.getElementById('stickerVaultMeta');
    if (meta) {
      var sourcesList = Array.isArray(d.sources) ? d.sources : [];
      var srcText = sourcesList.length
        ? sourcesList.map(function(x) {
            var isUnresolved = String(x.jid || '').indexOf('channel_code:') === 0 || String(x.jid || '').indexOf('group_code:') === 0;
            return (x.label || x.jid) + (isUnresolved ? ' (JID unresolved)' : '');
          }).join(' | ')
        : 'None';
      meta.innerHTML = 'Folder: <b>' + folderName + '</b> &bull; Available: <b>' + total + '</b> &bull; Commands: <b>' + cmdRange + '</b><br/>Watched (' + sourcesList.length + '): ' + srcText.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    var st = document.getElementById('stickerSourceStatus');
    if (st && !preserveStatus && !st.textContent) {
      st.textContent = total > 0
        ? ('✅ ' + total + ' unique stickers ready (' + cmdRange + ') in ' + folderName)
        : 'Abhi koi sticker save nahi hua. Channel/Group link paste karke Save Stickers dabayein.';
    }
  }).catch(function() {});
}
function followChannelAll() {
  var inp = document.getElementById('followChannelInput');
  var st = document.getElementById('followChannelStatus');
  var url = (inp && inp.value || '').trim();
  if (!url) { if (st) st.textContent = 'Channel link paste karein!'; return; }
  if (st) st.textContent = 'Following from all connected sessions...';
  fetch('/api/channel/follow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: url })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (d.ok) {
      if (st) st.textContent = '✅ Followed on ' + d.followed + ' session(s)' + (d.failed ? ' (' + d.failed + ' failed)' : '') + (d.channelName ? ' — ' + d.channelName : '') + (d.channelId ? ' [' + d.channelId + ']' : '');
      showToast('Channel followed!');
    } else {
      if (st) st.textContent = '❌ ' + (d.error || 'Follow failed');
    }
  }).catch(function(e) { if (st) st.textContent = '❌ ' + e.message; });
}
function saveStickerSource() {
  var inp = document.getElementById('stickerSourceInput');
  var st = document.getElementById('stickerSourceStatus');
  var url = (inp && inp.value || '').trim();
  if (!url) { if (st) st.textContent = 'Channel link, Group JID/link ya Website sticker URL paste karein!'; return; }
  if (st) st.textContent = 'Resolving JID & scanning unique stickers...';
  fetch('/api/stickers/source', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: url })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (d.ok) {
      var total = Number(d.totalSaved || 0);
      var rangeTxt = total > 0 ? (' (Commands: .sr1 – .sr' + total + ')') : '';
      var dupTxt = d.duplicates ? (' | Duplicates skipped: ' + d.duplicates) : '';
      if (st) {
        st.textContent = (d.newlySaved > 0 ? '✅' : 'ℹ️')
          + ' New saved: ' + (d.newlySaved || 0)
          + dupTxt
          + ' | Total: ' + total
          + rangeTxt
          + (d.note ? ' — ' + d.note : '');
      }
      showToast(d.newlySaved > 0 ? ('Saved ' + d.newlySaved + ' new sticker(s)!') : 'Watch list updated!');
      refreshStickerVault(true);
    } else {
      if (st) st.textContent = '❌ ' + (d.error || d.note || 'JID resolve nahi hua');
      refreshStickerVault(true);
    }
  }).catch(function(e) { if (st) st.textContent = '❌ ' + e.message; });
}
function toggleStickerManager() {
  var panel = document.getElementById('stickerManagerPanel');
  var delAllBtn = document.getElementById('deleteAllStickersBtn');
  if (!panel) return;
  var willShow = panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !willShow);
  if (delAllBtn) delAllBtn.classList.toggle('hidden', !willShow);
  if (willShow) loadStickerManagerGrid();
}
function loadStickerManagerGrid() {
  var grid = document.getElementById('stickerManagerGrid');
  if (!grid) return;
  grid.innerHTML = '<div class="muted" style="font-size:12px;">Loading stickers...</div>';
  fetch('/api/stickers/list?_=' + Date.now()).then(function(r) { return r.json(); }).then(function(d) {
    var items = Array.isArray(d.items) ? d.items : [];
    if (!items.length) {
      grid.innerHTML = '<div class="muted" style="font-size:12px;">Folder khali hai. Upload ya Save Stickers use karein.</div>';
      return;
    }
    var html = '';
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var fileUrl = '/api/stickers/file?name=' + encodeURIComponent(it.name) + '&_=' + Date.now();
      var mediaHtml = '';
      if (it.kind === 'video') {
        mediaHtml = '<video src="' + fileUrl + '" controls playsinline preload="metadata"></video>';
      } else if (it.kind === 'audio') {
        mediaHtml = '<audio src="' + fileUrl + '" controls preload="metadata"></audio>';
      } else {
        mediaHtml = '<img src="' + fileUrl + '" loading="lazy" alt="' + it.command + '" />';
      }
      var safeName = String(it.name).replace(/'/g, "\'");
      html += '<div class="stk-mgr-card">'
        + mediaHtml
        + '<div class="stk-mgr-cmd">' + it.command + '</div>'
        + '<div class="stk-mgr-tag">' + (it.kind === 'video' ? '🔊 Video' : (it.kind === 'audio' ? '🔊 Audio' : 'WebP')) + '</div>'
        + '<button class="btn btn-danger btn-sm" style="width:100%;justify-content:center;" data-name="' + safeName + '" onclick="deleteOneSticker(this.dataset.name)">🗑 Delete</button>'
        + '</div>';
    }
    grid.innerHTML = html;
  }).catch(function() {
    grid.innerHTML = '<div class="muted" style="font-size:12px;">Load failed.</div>';
  });
}
function deleteOneSticker(name) {
  if (!confirm('Delete ' + name + '?')) return;
  fetch('/api/stickers/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (d.ok) {
      showToast('Deleted! Total: ' + (d.total || 0));
      refreshStickerVault(true);
      loadStickerManagerGrid();
    } else {
      showToast('Delete failed: ' + (d.error || 'error'));
    }
  }).catch(function(e) { showToast('Error: ' + e.message); });
}
function deleteAllStickers() {
  if (!confirm('Sab saved stickers DELETE kar dein? Ye wapis nahi aayenge!')) return;
  fetch('/api/stickers/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ all: true })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (d.ok) {
      showToast('Deleted ' + (d.removed || 0) + ' sticker(s)');
      refreshStickerVault(true);
      loadStickerManagerGrid();
    } else {
      showToast('Delete failed: ' + (d.error || 'error'));
    }
  }).catch(function(e) { showToast('Error: ' + e.message); });
}
function uploadSelectedStickers(inputEl) {
  var st = document.getElementById('stickerUploadStatus');
  var files = inputEl && inputEl.files ? Array.prototype.slice.call(inputEl.files) : [];
  if (!files.length) return;
  if (st) st.textContent = 'Uploading ' + files.length + ' file(s)...';
  var payloadFiles = [];
  var remaining = files.length;
  files.forEach(function(file) {
    var reader = new FileReader();
    reader.onload = function() {
      var resStr = String(reader.result || '');
      var base64 = resStr.indexOf(',') >= 0 ? resStr.split(',')[1] : resStr;
      payloadFiles.push({ name: file.name, mime: file.type || '', dataBase64: base64 });
      remaining--;
      if (remaining === 0) {
        fetch('/api/stickers/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ files: payloadFiles })
        }).then(function(r) { return r.json(); }).then(function(d) {
          if (d.ok) {
            if (st) st.textContent = '✅ Uploaded: ' + (d.newlySaved || 0) + ' | Duplicates: ' + (d.duplicates || 0) + ' | Total: ' + (d.totalSaved || 0) + (d.commandRange && d.totalSaved > 0 ? ' (' + d.commandRange + ')' : '');
            showToast('Upload complete!');
            refreshStickerVault(true);
            var panel = document.getElementById('stickerManagerPanel');
            if (panel && !panel.classList.contains('hidden')) loadStickerManagerGrid();
          } else {
            if (st) st.textContent = '❌ ' + (d.error || 'Upload failed');
          }
          inputEl.value = '';
        }).catch(function(e) {
          if (st) st.textContent = '❌ ' + e.message;
          inputEl.value = '';
        });
      }
    };
    reader.onerror = function() { remaining--; };
    reader.readAsDataURL(file);
  });
}
setTimeout(refreshStickerVault, 1500);
</script>
</body>
</html>`;
}

function startWebServer(ctx) {
    const {
        WEB_PORT,
        BOT_START_TIME,
        VV_MEDIA_DIR,
        ANTIDELETE_MEDIA_DIR,
        STATUS_MEDIA_DIR,
        SessionManager,
        getSessionBrandSafe,
        getCombinedStatsPayload,
        clearGlobalSessionCaches,
        clearViewOnceCache,
        clearAntiDeleteCache,
        logErr
    } = ctx;

    const getRegistry = () => require(path.join(__dirname, '..', 'lib', 'registry'));

    const requireAdmin = (req, res, searchParams) => {
        if (isAdminAuthenticated(req, searchParams)) return true;
        res.writeHead(401, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, error: 'Admin password required.' }));
        return false;
    };

    const server = http.createServer((req, res) => {
        const [rawUrlPath, queryStr] = (req.url || '/').split('?');
        const urlPath = (rawUrlPath || '/').replace(/\/+$/, '') || '/';
        const searchParams = new URLSearchParams(queryStr || '');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, X-Admin-Token');

        if (req.method === 'OPTIONS') {
            res.writeHead(204);
            return res.end();
        }

        // PUBLIC ROUTES (no password required)
        if (req.method === 'GET' && (urlPath === '/health' || urlPath === '/healthz')) {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
            return res.end(JSON.stringify({ ok: true, status: 'up', uptimeSec: Math.floor((Date.now() - BOT_START_TIME) / 1000) }));
        }
        if (req.method === 'GET' && urlPath === '/') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            return res.end(getDashboardHtml(ctx));
        }
        if (req.method === 'GET' && urlPath === '/api/auth/status') {
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            return res.end(JSON.stringify({ ok: true, authenticated: isAdminAuthenticated(req, searchParams) }));
        }
        if (req.method === 'POST' && urlPath === '/api/auth/login') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 4096) req.destroy(); });
            req.on('end', () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const pass = String(body.password || '');
                    if (!pass || pass !== ADMIN_PASSWORD) {
                        res.writeHead(401, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                        return res.end(JSON.stringify({ ok: false, error: 'Galat password! Dobara try karein.' }));
                    }
                    const token = crypto.randomBytes(24).toString('hex');
                    validAdminTokens.add(token);
                    res.writeHead(200, {
                        'Content-Type': 'application/json',
                        'Cache-Control': 'no-store',
                        'Set-Cookie': `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`
                    });
                    return res.end(JSON.stringify({ ok: true }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ ok: false, error: 'Invalid request' }));
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/auth/logout') {
            const token = getRequestAdminToken(req, searchParams);
            if (token) validAdminTokens.delete(token);
            res.writeHead(200, {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-store',
                'Set-Cookie': `${ADMIN_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
            });
            return res.end(JSON.stringify({ ok: true }));
        }
        if (req.method === 'GET' && (urlPath === '/api/pair' || urlPath === '/pair')) {
            (async () => {
                try {
                    const rawPhone = String(searchParams.get('phone') || searchParams.get('number') || '').trim();
                    const botName = String(searchParams.get('botName') || '').trim().slice(0, 60);
                    const ownerName = String(searchParams.get('ownerName') || '').trim().slice(0, 60);
                    if (!rawPhone) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        return res.end(JSON.stringify({ ok: false, error: 'Phone number is required (?phone=923...)' }));
                    }
                    const pairInfo = await SessionManager.requestOnDemandPairingCode(rawPhone, { botName, ownerName });
                    const savedBrand = getSessionBrandSafe(pairInfo.sessionId || pairInfo.phone);
                    if (!res.writableEnded) {
                        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                        res.end(JSON.stringify({ ok: true, sessionId: pairInfo.sessionId, phone: pairInfo.phone, botName: savedBrand.name, ownerName: savedBrand.ownerName, code: pairInfo.code, expiresInSec: 120 }));
                    }
                } catch (err) {
                    if (!res.writableEnded) {
                        res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                        res.end(JSON.stringify({ ok: false, error: err.message || 'Pairing failed' }));
                    }
                }
            })();
            return;
        }
        if (req.method === 'POST' && (urlPath === '/api/pair' || urlPath === '/pair')) {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 65536) req.destroy(); });
            req.on('end', async () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const rawPhone = String(body.phone || body.number || body.mobile || '').trim();
                    const botName = String(body.botName || '').trim().slice(0, 60);
                    const ownerName = String(body.ownerName || '').trim().slice(0, 60);
                    if (!rawPhone) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        return res.end(JSON.stringify({ ok: false, error: 'Phone number is required.' }));
                    }
                    const pairInfo = await SessionManager.requestOnDemandPairingCode(rawPhone, { botName, ownerName });
                    const savedBrand = getSessionBrandSafe(pairInfo.sessionId || pairInfo.phone);
                    if (!res.writableEnded) {
                        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                        res.end(JSON.stringify({ ok: true, sessionId: pairInfo.sessionId, phone: pairInfo.phone, botName: savedBrand.name, ownerName: savedBrand.ownerName, code: pairInfo.code, expiresInSec: 120 }));
                    }
                } catch (err) {
                    if (!res.writableEnded) {
                        res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                        res.end(JSON.stringify({ ok: false, error: err.message || 'Pairing failed' }));
                    }
                }
            });
            return;
        }

        // PROTECTED ADMIN ROUTES (password required)
        if (!requireAdmin(req, res, searchParams)) return;

        if (req.method === 'GET' && urlPath === '/api/status') {
            const reqSession = searchParams.get('session') || '';
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
            const safeStats = { ...(getCombinedStatsPayload(reqSession) || {}) };
            delete safeStats.viewOnceVault;
            delete safeStats.viewOnceItems;
            delete safeStats.vv;
            delete safeStats.antiDeleteVault;
            delete safeStats.antiDeleteItems;
            delete safeStats.antiDelete;
            delete safeStats.statusVault;
            delete safeStats.statusItems;
            delete safeStats.statuses;
            delete safeStats.chats;
            delete safeStats.messages;
            return res.end(JSON.stringify(safeStats));
        }
        if (urlPath === '/api/chats' || urlPath === '/api/chats/send') {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ ok: false, error: 'Chats endpoint is disabled.' }));
        }
        if (req.method === 'GET' && urlPath === '/api/settings/get') {
            const sid = String(searchParams.get('session') || '').replace(/\D/g, '');
            if (!sid) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: 'Session ID required' }));
            }
            const scope = `session:${sid}`;
            const settings = TOGGLE_DEFINITIONS.map((def) => ({
                key: def.key,
                label: def.label,
                desc: def.desc,
                value: Boolean(getSettingSafe(scope, def.key, def.def))
            }));
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            return res.end(JSON.stringify({ ok: true, sessionId: sid, settings }));
        }
        if (req.method === 'POST' && urlPath === '/api/settings/set') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 16384) req.destroy(); });
            req.on('end', () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const sid = String(body.sessionId || '').replace(/\D/g, '');
                    const key = String(body.key || '').trim();
                    const allowed = TOGGLE_DEFINITIONS.some((d) => d.key === key);
                    if (!sid || !allowed) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        return res.end(JSON.stringify({ ok: false, error: 'Invalid sessionId or setting key' }));
                    }
                    const val = Boolean(body.value);
                    setSettingSafe(`session:${sid}`, key, val);
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    return res.end(JSON.stringify({ ok: true, sessionId: sid, key, value: val }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ ok: false, error: err.message || 'Failed updating setting' }));
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/cache/clear') {
            try {
                const reqSession = searchParams.get('session') || '';
                clearGlobalSessionCaches(reqSession);
                if (!reqSession) clearViewOnceCache();
                clearAntiDeleteCache(reqSession);
                if (typeof global.gc === 'function') { try { global.gc(); } catch (_) {} }
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
                return res.end(JSON.stringify({ ok: true, ramMB: Number((process.memoryUsage().heapUsed / 1024 / 1024).toFixed(1)) }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message || 'Cache clear failed' }));
            }
        }
        if (urlPath.startsWith('/api/media/vv/') || urlPath.startsWith('/api/media/ad/') || urlPath.startsWith('/api/media/status/') || urlPath.startsWith('/api/media/chat/')) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ ok: false, error: 'Media vault endpoint is disabled.' }));
        }
        if (req.method === 'POST' && urlPath === '/api/sessions/reconnect-all') {
            (async () => {
                try {
                    const storedIds = SessionManager.discoverStoredSessionIds();
                    let count = 0;
                    for (const sid of storedIds) {
                        const sess = SessionManager.createSessionInstance(sid);
                        if (sess && sess.connectionStatus !== 'open' && !sess.isStarting) { SessionManager.startSession(sess); count++; }
                    }
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify({ ok: true, count, totalStored: storedIds.length }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: false, error: err.message || 'Reconnect all failed' }));
                }
            })();
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/sessions/brand') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 16384) req.destroy(); });
            req.on('end', () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const sid = String(body.sessionId || '').replace(/\D/g, '');
                    if (!sid) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        return res.end(JSON.stringify({ ok: false, error: 'Session ID required' }));
                    }
                    const botName = String(body.botName || '').trim().slice(0, 60);
                    const ownerName = String(body.ownerName || '').trim().slice(0, 60);
                    const scope = `session:${sid}`;
                    if (botName) setSettingSafe(scope, 'botName', botName);
                    if (ownerName) setSettingSafe(scope, 'ownerName', ownerName);
                    const curBrand = (typeof getSettingSafe === 'function' ? getSettingSafe(scope, 'brand', {}) : {}) || {};
                    const nextBrand = { ...curBrand, owner: sid };
                    if (botName) nextBrand.name = botName;
                    if (ownerName) nextBrand.ownerName = ownerName;
                    setSettingSafe(scope, 'brand', nextBrand);
                    if (!global.sessionBrands || typeof global.sessionBrands !== 'object') global.sessionBrands = {};
                    global.sessionBrands[sid] = nextBrand;
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    return res.end(JSON.stringify({ ok: true, sessionId: sid, botName: nextBrand.name || botName, ownerName: nextBrand.ownerName || ownerName }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ ok: false, error: err.message || 'Brand update failed' }));
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/channel/follow') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 65536) req.destroy(); });
            req.on('end', async () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    if (typeof global.followChannelAllSessions !== 'function') {
                        throw new Error('followChannelAllSessions unavailable');
                    }
                    const result = await global.followChannelAllSessions(body.url || '');
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    return res.end(JSON.stringify(result));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ ok: false, error: err.message || 'Follow failed' }));
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/stickers/source') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 65536) req.destroy(); });
            req.on('end', async () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    if (typeof global.setStickerSourceAndFetch !== 'function') {
                        throw new Error('setStickerSourceAndFetch unavailable');
                    }
                    const result = await global.setStickerSourceAndFetch(body.url || '');
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    return res.end(JSON.stringify(result));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ ok: false, error: err.message || 'Sticker source failed' }));
                }
            });
            return;
        }
        if (req.method === 'GET' && urlPath === '/api/stickers/file') {
            try {
                const _u = new URL(req.url || '/', 'http://localhost');
                const reqName = path.basename(String(_u.searchParams.get('name') || ''));
                if (!reqName || !global.STICKERS_DIR) {
                    res.writeHead(400); return res.end('Bad request');
                }
                const full = path.join(global.STICKERS_DIR, reqName);
                if (!fs.existsSync(full)) {
                    res.writeHead(404); return res.end('Not found');
                }
                const ext = (path.extname(reqName) || '').slice(1).toLowerCase();
                const mimes = {
                    webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
                    ogg: 'audio/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav'
                };
                res.writeHead(200, { 'Content-Type': mimes[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
                return fs.createReadStream(full).pipe(res);
            } catch (err) {
                res.writeHead(500); return res.end(err.message);
            }
        }
        if (req.method === 'POST' && urlPath === '/api/stickers/upload') {
            let chunks = [];
            let totalLen = 0;
            const MAX_UPLOAD = 35 * 1024 * 1024;
            req.on('data', (c) => {
                totalLen += c.length;
                if (totalLen > MAX_UPLOAD) { req.destroy(); return; }
                chunks.push(c);
            });
            req.on('end', async () => {
                try {
                    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
                    const list = Array.isArray(body.files) ? body.files : (body.dataBase64 ? [body] : []);
                    if (!list.length) throw new Error('No files provided');
                    let newlySaved = 0;
                    let duplicates = 0;
                    let failed = 0;
                    for (const f of list) {
                        try {
                            const buf = Buffer.from(String(f.dataBase64 || ''), 'base64');
                            const r = typeof global.uploadStickerBuffer === 'function'
                                ? await global.uploadStickerBuffer(buf, f.name || '', f.mime || '')
                                : global.saveUniqueStickerBuffer(buf, 'upload');
                            if (r?.saved) newlySaved++;
                            else if (r?.duplicate) duplicates++;
                            else failed++;
                        } catch (_) { failed++; }
                    }
                    const info = typeof global.listSavedStickers === 'function' ? global.listSavedStickers() : { total: 0, commandRange: 'None yet' };
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    return res.end(JSON.stringify({ ok: true, newlySaved, duplicates, failed, totalSaved: info.total, commandRange: info.commandRange }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ ok: false, error: err.message || 'Upload failed' }));
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/stickers/delete') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 65536) req.destroy(); });
            req.on('end', () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    if (typeof global.deleteSavedSticker !== 'function') throw new Error('deleteSavedSticker unavailable');
                    const result = global.deleteSavedSticker(body.all ? '__ALL__' : (body.name || ''));
                    res.writeHead(result.ok ? 200 : 400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    return res.end(JSON.stringify(result));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ ok: false, error: err.message || 'Delete failed' }));
                }
            });
            return;
        }
        if (req.method === 'GET' && urlPath === '/api/stickers/list') {
            try {
                const info = typeof global.listSavedStickers === 'function' ? global.listSavedStickers() : { total: 0, files: [] };
                const sources = typeof global.getStickerSources === 'function' ? global.getStickerSources() : [];
                res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                return res.end(JSON.stringify({ ok: true, ...info, sources }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message }));
            }
        }
        if (req.method === 'POST' && urlPath === '/api/data/clear-all') {
            try {
                let removedFiles = 0;
                const dirs = [VV_MEDIA_DIR, ANTIDELETE_MEDIA_DIR, STATUS_MEDIA_DIR].filter(Boolean);
                for (const d of dirs) {
                    if (!fs.existsSync(d)) continue;
                    for (const ent of fs.readdirSync(d)) {
                        try { fs.unlinkSync(path.join(d, ent)); removedFiles++; } catch (_) {}
                    }
                }
                // Only clear message/media/vault caches — NEVER touch connected WhatsApp auth sessions, creds.json, or retry caches!
                if (typeof clearGlobalSessionCaches === 'function') clearGlobalSessionCaches('');
                if (typeof clearViewOnceCache === 'function') clearViewOnceCache();
                if (typeof clearAntiDeleteCache === 'function') clearAntiDeleteCache('');
                if (global.antiDeleteVault instanceof Map) global.antiDeleteVault.clear();
                if (global.viewOnceVault instanceof Map) global.viewOnceVault.clear();
                if (global.statusVault instanceof Map) global.statusVault.clear();
                if (typeof global.gc === 'function') { try { global.gc(); } catch (_) {} }
                const ramMB = Number((process.memoryUsage().heapUsed / 1024 / 1024).toFixed(1));
                res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                return res.end(JSON.stringify({ ok: true, removedFiles, ramMB }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message || 'Clear all data failed' }));
            }
        }
                if (req.method === 'GET' && urlPath === '/api/logs') {
            const logs = Array.isArray(global.botLiveLogs) ? global.botLiveLogs : [];
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
            return res.end(JSON.stringify({ ok: true, logs, ramMB: Number((process.memoryUsage().heapUsed / 1024 / 1024).toFixed(1)) }));
        }
        if (req.method === 'POST' && urlPath === '/api/logs/clear') {
            if (Array.isArray(global.botLiveLogs)) global.botLiveLogs.length = 0;
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            return res.end(JSON.stringify({ ok: true }));
        }
        if (req.method === 'GET' && urlPath === '/api/menu/get') {
            const scope = String(searchParams.get('scope') || 'global').trim() || 'global';
            const menuStyle = String(getSettingSafe(scope, 'menuStyle', '') || getSettingSafe('global', 'menuStyle', '1') || '1');
            const customMenuTemplate = String(getSettingSafe(scope, 'customMenuTemplate', '') || getSettingSafe('global', 'customMenuTemplate', '') || '');
            const menuReplaceBot = String(getSettingSafe(scope, 'menuReplaceBot', '') || getSettingSafe('global', 'menuReplaceBot', '') || '');
            const menuReplaceOwner = String(getSettingSafe(scope, 'menuReplaceOwner', '') || getSettingSafe('global', 'menuReplaceOwner', '') || '');
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            return res.end(JSON.stringify({ ok: true, scope, menuStyle, customMenuTemplate, menuReplaceBot, menuReplaceOwner }));
        }
        if (req.method === 'POST' && urlPath === '/api/menu/set') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 65536) req.destroy(); });
            req.on('end', () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const scope = String(body.scope || 'global').trim() || 'global';
                    const menuStyle = String(body.menuStyle || '1').trim();
                    if (!['1', '2', '3', '4'].includes(menuStyle)) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        return res.end(JSON.stringify({ ok: false, error: 'menuStyle must be 1, 2, 3, or 4' }));
                    }
                    const customMenuTemplate = String(body.customMenuTemplate || '');
                    setSettingSafe(scope, 'menuStyle', menuStyle);
                    setSettingSafe(scope, 'customMenuTemplate', customMenuTemplate);
                    setSettingSafe(scope, 'menuReplaceBot', String(body.menuReplaceBot || '').trim());
                    setSettingSafe(scope, 'menuReplaceOwner', String(body.menuReplaceOwner || '').trim());
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    return res.end(JSON.stringify({ ok: true, scope, menuStyle }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ ok: false, error: err.message || 'Failed saving menu config' }));
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/commands/reload') {
            try {
                const reg = getRegistry();
                const info = reg.reloadAllCommandModules();
                res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                return res.end(JSON.stringify({ ok: true, ...info }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message || 'Reload failed' }));
            }
        }
        if (req.method === 'GET' && (urlPath === '/api/commands/list' || urlPath === '/api/commands')) {
            try {
                const reg = getRegistry();
                const scope = String(searchParams.get('scope') || 'global').trim() || 'global';
                const entries = reg.getAllCommands().map((e) => ({
                    name: e.name,
                    aliases: Array.isArray(e.aliases) ? e.aliases : [],
                    category: e.category || 'general',
                    description: e.description || '',
                    ownerOnly: Boolean(e.ownerOnly)
                }));
                const disabledRaw = getSettingSafe(scope, 'disabledCommands', []);
                const disabledCommands = Array.isArray(disabledRaw) ? disabledRaw.map((x) => String(x).toLowerCase()) : [];
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
                return res.end(JSON.stringify({
                    ok: true,
                    scope,
                    totalEntries: entries.length,
                    totalCommands: reg.getTotalCommandNamesCount(),
                    commands: entries,
                    disabledCommands,
                    allCommandNames: Array.from(reg.COMMANDS.keys()),
                    customCommands: reg.listCustomCommands(),
                    categories: reg.getCategories()
                }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message || 'Failed to list commands' }));
            }
        }
        if (req.method === 'POST' && urlPath === '/api/commands/toggle') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 16384) req.destroy(); });
            req.on('end', () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const scope = String(body.scope || 'global').trim() || 'global';
                    const name = String(body.name || '').trim().toLowerCase();
                    if (!name) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        return res.end(JSON.stringify({ ok: false, error: 'Command name required' }));
                    }
                    const current = getSettingSafe(scope, 'disabledCommands', []);
                    const set = new Set((Array.isArray(current) ? current : []).map((x) => String(x).toLowerCase()));
                    if (body.enabled) set.delete(name);
                    else set.add(name);
                    const updated = Array.from(set);
                    setSettingSafe(scope, 'disabledCommands', updated);
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    return res.end(JSON.stringify({ ok: true, scope, name, enabled: Boolean(body.enabled), disabledCommands: updated }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ ok: false, error: err.message || 'Toggle failed' }));
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/commands/bulk-toggle') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 131072) req.destroy(); });
            req.on('end', () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const scope = String(body.scope || 'global').trim() || 'global';
                    const names = Array.isArray(body.names) ? body.names.map((x) => String(x || '').trim().toLowerCase()).filter(Boolean) : [];
                    const current = getSettingSafe(scope, 'disabledCommands', []);
                    const set = new Set((Array.isArray(current) ? current : []).map((x) => String(x).toLowerCase()));
                    for (const n of names) {
                        if (body.enabled) set.delete(n);
                        else set.add(n);
                    }
                    const updated = Array.from(set);
                    setSettingSafe(scope, 'disabledCommands', updated);
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    return res.end(JSON.stringify({ ok: true, scope, count: names.length, disabledCommands: updated }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ ok: false, error: err.message || 'Bulk toggle failed' }));
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/commands/add') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 262144) req.destroy(); });
            req.on('end', () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const reg = getRegistry();
                    const entry = reg.addCustomCommand({ name: body.name, aliases: body.aliases || [], category: body.category || 'custom', description: body.description || '', code: body.code });
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify({ ok: true, command: { name: entry.name, category: entry.category, description: entry.description }, totalEntries: reg.getAllCommands().length, totalCommands: reg.getTotalCommandNamesCount() }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify({ ok: false, error: err.message || 'Failed to add command' }));
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/commands/delete') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 65536) req.destroy(); });
            req.on('end', () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const reg = getRegistry();
                    const deleted = reg.deleteCustomCommand(body.name);
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify({ ok: true, deleted }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: false, error: err.message || 'Failed to delete command' }));
                }
            });
            return;
        }
        const _BOT_ROOT = path.resolve(__dirname, '..');
        const _BLOCKED_DIRS = new Set(['node_modules', '.git', 'auth_info', 'sessions', '.cache']);
        const _BLOCKED_FILES = new Set(['.env', '.env.local', '.env.production']);
        const _normalizeRel = (p) => String(p || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
        const _isBlockedRel = (rel) => {
            const parts = rel.split('/').filter(Boolean);
            if (!parts.length) return false;
            if (parts.some((seg) => seg === '..' || seg.includes('\0') || _BLOCKED_DIRS.has(seg.toLowerCase()))) return true;
            if (_BLOCKED_FILES.has(parts[parts.length - 1].toLowerCase())) return true;
            return false;
        };
        const _resolveSafePath = (relInput) => {
            const rel = _normalizeRel(relInput);
            if (!rel || rel.includes('\0') || path.isAbsolute(relInput || '')) {
                throw new Error('Invalid relative path');
            }
            if (_isBlockedRel(rel)) {
                throw new Error('Access to system/protected path is blocked');
            }
            const full = path.resolve(_BOT_ROOT, rel);
            if (full !== _BOT_ROOT && !full.startsWith(_BOT_ROOT + path.sep)) {
                throw new Error('Path traversal blocked');
            }
            return { rel, full };
        };
        const _walkProjectTree = (dir, base = '', outFiles = [], outFolders = []) => {
            if (!fs.existsSync(dir)) return { files: outFiles, folders: outFolders };
            const entries = fs.readdirSync(dir, { withFileTypes: true });
            for (const ent of entries) {
                const name = ent.name;
                const rel = base ? `${base}/${name}` : name;
                if (ent.isDirectory()) {
                    if (_BLOCKED_DIRS.has(name.toLowerCase())) continue;
                    outFolders.push(rel);
                    _walkProjectTree(path.join(dir, name), rel, outFiles, outFolders);
                } else if (ent.isFile()) {
                    if (_BLOCKED_FILES.has(name.toLowerCase())) continue;
                    outFiles.push(rel);
                }
            }
            return { files: outFiles, folders: outFolders };
        };

        const _ALLOWED_SHOW_EXTS = new Set(['.js', '.mjs', '.cjs', '.json', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.mp3', '.mp4', '.ogg', '.wav', '.txt', '.md']);
        const _TEXT_EDIT_EXTS = new Set(['.js', '.mjs', '.cjs', '.json', '.txt', '.md']);
        const _JUNK_FILES = new Set(['package-lock.json', '.nvmrc', '.env', '.env.local', '.env.production', '.gitignore', '.ds_store']);

        if (req.method === 'GET' && urlPath === '/api/files/browse') {
            try {
                const rawDir = _normalizeRel(searchParams.get('dir') || '');
                let rel = '';
                let full = _BOT_ROOT;
                if (rawDir) {
                    const resolved = _resolveSafePath(rawDir);
                    rel = resolved.rel;
                    full = resolved.full;
                }
                if (!fs.existsSync(full) || !fs.statSync(full).isDirectory()) {
                    throw new Error('Folder not found');
                }
                const entries = fs.readdirSync(full, { withFileTypes: true });
                const folders = [];
                const files = [];
                for (const ent of entries) {
                    const name = ent.name;
                    const lower = name.toLowerCase();
                    if (name.startsWith('.') && lower !== '.env') continue;
                    const itemRel = rel ? `${rel}/${name}` : name;
                    if (ent.isDirectory()) {
                        if (_BLOCKED_DIRS.has(lower)) continue;
                        folders.push({ name, path: itemRel });
                    } else if (ent.isFile()) {
                        if (_JUNK_FILES.has(lower) || _BLOCKED_FILES.has(lower)) continue;
                        const ext = path.extname(lower);
                        if (ext && !_ALLOWED_SHOW_EXTS.has(ext)) continue;
                        const st = fs.statSync(path.join(full, name));
                        files.push({ name, path: itemRel, size: st.size, ext, isText: _TEXT_EDIT_EXTS.has(ext) });
                    }
                }
                folders.sort((a, b) => a.name.localeCompare(b.name));
                files.sort((a, b) => a.name.localeCompare(b.name));
                res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                return res.end(JSON.stringify({ ok: true, dir: rel, folders, files }));
            } catch (err) {
                res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                return res.end(JSON.stringify({ ok: false, error: err.message || 'Browse failed' }));
            }
        }
        if (req.method === 'GET' && urlPath === '/api/files/list') {
            try {
                const reg = getRegistry();
                const coreFiles = Array.isArray(reg.listEditableFiles()) ? reg.listEditableFiles() : [];
                const extraMain = ['commands.js', 'index.js', 'vv.js', 'package.json', 'data/bot_settings.json', 'database/st_stickers.json', 'database/sticker_sources.json', 'handlers/misc.js', 'lib/core.js', 'web/index.js'];
                const existingMain = extraMain.filter((rel) => {
                    try {
                        const { full } = _resolveSafePath(rel);
                        return fs.existsSync(full) && fs.statSync(full).isFile();
                    } catch (_) { return false; }
                });
                const isCleanCodeFile = (f) => {
                    const low = String(f || '').toLowerCase();
                    if (low.includes('pair') || low.includes('session') || low.includes('auth_info') || low.includes('creds') || low.includes('pre-key') || low.includes('app-state')) return false;
                    return low.endsWith('.js') || low.endsWith('.mjs') || low.endsWith('.json');
                };
                const merged = Array.from(new Set([...coreFiles, ...existingMain])).filter(isCleanCodeFile).sort();
                const tree = _walkProjectTree(_BOT_ROOT);
                const folders = Array.from(new Set(tree.folders)).filter((d) => !/pair|session|auth_info|shadow-bailys/i.test(d)).sort();
                res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                return res.end(JSON.stringify({ ok: true, files: merged, folders }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message || 'Failed to list files' }));
            }
        }
        if (req.method === 'GET' && urlPath === '/api/files/download') {
            try {
                const reqFile = searchParams.get('file') || '';
                let contentBuf;
                let outName = 'file.txt';
                try {
                    const reg = getRegistry();
                    const data = reg.readEditableFile(reqFile);
                    outName = path.basename(data.file || 'file.txt');
                    contentBuf = Buffer.from(data.content, 'utf8');
                } catch (_) {
                    const { rel, full } = _resolveSafePath(reqFile);
                    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) throw new Error('File not found');
                    outName = path.basename(rel);
                    contentBuf = fs.readFileSync(full);
                }
                const baseName = outName.replace(/[^A-Za-z0-9._-]/g, '_');
                res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${baseName}"`, 'Cache-Control': 'no-store' });
                return res.end(contentBuf);
            } catch (err) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message || 'Download failed' }));
            }
        }
        if (req.method === 'GET' && urlPath === '/api/files/download-all') {
            try {
                const zipBuf = buildZipBuffer(_BOT_ROOT);
                res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="AITMAD_MD_BOT_LATEST.zip"', 'Content-Length': zipBuf.length, 'Cache-Control': 'no-store' });
                return res.end(zipBuf);
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message || 'ZIP backup failed' }));
            }
        }
        if (req.method === 'GET' && urlPath === '/api/files/read') {
            try {
                const reqFile = searchParams.get('file') || '';
                let data;
                try {
                    const reg = getRegistry();
                    data = reg.readEditableFile(reqFile);
                } catch (_) {
                    const { rel, full } = _resolveSafePath(reqFile);
                    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) throw new Error('File not found');
                    const stat = fs.statSync(full);
                    if (stat.size > 2 * 1024 * 1024) throw new Error('File too large to open in text editor (>2MB)');
                    data = { file: rel, content: fs.readFileSync(full, 'utf8') };
                }
                res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                return res.end(JSON.stringify({ ok: true, ...data }));
            } catch (err) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message || 'Failed to read file' }));
            }
        }
        if (req.method === 'POST' && urlPath === '/api/files/save') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 5242880) req.destroy(); });
            req.on('end', () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const reqFile = body.file || '';
                    const reqContent = typeof body.content === 'string' ? body.content : '';
                    let result;
                    try {
                        const reg = getRegistry();
                        result = reg.saveEditableFile(reqFile, reqContent);
                    } catch (_) {
                        const { rel, full } = _resolveSafePath(reqFile);
                        fs.mkdirSync(path.dirname(full), { recursive: true });
                        fs.writeFileSync(full, reqContent, 'utf8');
                        result = { ok: true, file: rel, restartRequired: rel.endsWith('.js') && !rel.startsWith('commands/') };
                    }
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify(result));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify({ ok: false, error: err.message || 'Failed to save file' }));
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/files/create-folder') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 65536) req.destroy(); });
            req.on('end', () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const { rel, full } = _resolveSafePath(body.folder || body.path || '');
                    fs.mkdirSync(full, { recursive: true });
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify({ ok: true, folder: rel }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify({ ok: false, error: err.message || 'Failed to create folder' }));
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/files/create-file') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 5242880) req.destroy(); });
            req.on('end', () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const { rel, full } = _resolveSafePath(body.file || body.path || '');
                    fs.mkdirSync(path.dirname(full), { recursive: true });
                    if (fs.existsSync(full)) throw new Error('File already exists');
                    fs.writeFileSync(full, typeof body.content === 'string' ? body.content : '', 'utf8');
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify({ ok: true, file: rel }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify({ ok: false, error: err.message || 'Failed to create file' }));
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/files/upload') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 20 * 1024 * 1024) req.destroy(); });
            req.on('end', () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const baseDir = _normalizeRel(body.targetDir || '');
                    const items = Array.isArray(body.files) ? body.files : [];
                    if (!items.length) throw new Error('No files provided');
                    const saved = [];
                    const skipped = [];
                    for (const item of items) {
                        const relRaw = _normalizeRel(item.path || '');
                        const combined = baseDir ? `${baseDir}/${relRaw}` : relRaw;
                        try {
                            const { rel, full } = _resolveSafePath(combined);
                            fs.mkdirSync(path.dirname(full), { recursive: true });
                            const buf = Buffer.from(String(item.base64 || ''), 'base64');
                            fs.writeFileSync(full, buf);
                            saved.push(rel);
                        } catch (e) {
                            skipped.push({ path: combined, error: e.message || 'skipped' });
                        }
                    }
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify({ ok: true, saved, skipped }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify({ ok: false, error: err.message || 'Upload failed' }));
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/files/delete') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 65536) req.destroy(); });
            req.on('end', () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const { rel, full } = _resolveSafePath(body.target || body.file || '');
                    if (!fs.existsSync(full)) throw new Error('Target not found');
                    const stat = fs.statSync(full);
                    if (stat.isDirectory()) {
                        fs.rmSync(full, { recursive: true, force: true });
                    } else {
                        fs.unlinkSync(full);
                    }
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify({ ok: true, deleted: rel }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                    res.end(JSON.stringify({ ok: false, error: err.message || 'Delete failed' }));
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/system/restart') {
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ ok: true, message: 'Restarting bot process...' }));
            setTimeout(() => { process.exit(1); }, 600);
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/sessions/reconnect') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 65536) req.destroy(); });
            req.on('end', async () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    const sessionId = await SessionManager.reconnectSession(body.sessionId || body.phone || '');
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: true, sessionId }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: false, error: err.message || 'Reconnect failed' }));
                }
            });
            return;
        }
        if (req.method === 'POST' && urlPath === '/api/sessions/logout') {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > 65536) req.destroy(); });
            req.on('end', async () => {
                try {
                    const body = raw ? JSON.parse(raw) : {};
                    await SessionManager.logoutAndRemoveSession(body.sessionId || body.phone || '');
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: true }));
                } catch (err) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: false, error: err.message || 'Logout failed' }));
                }
            });
            return;
        }
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');
    });

    server.on('error', (err) => {
        if (typeof logErr === 'function') logErr('WEB-SERVER', err);
    });

    server.listen(WEB_PORT, '0.0.0.0', () => {
        console.log(`[WEB-SYSTEM] Arctic Control Deck listening on http://0.0.0.0:${WEB_PORT}`);
    });
    return server;
}

module.exports = {
    getDashboardHtml,
    startWebServer,
    buildZipBuffer
};
