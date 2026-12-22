'use strict'

const fs = require('fs')
const path = require('path')
const vm = require('vm')

const CATEGORY_ORDER = [
  'system',
  'owner',
  'ghost',
  'admin',
  'group',
  'ai',
  'tools',
  'toolkits',
  'hack',
  'fonts',
  'whatsapp support',
  'download',
  'settings',
  'channel & poll',
  'fun',
  'girls',
  'boys',
  'anime gift',
  'islamic',
  'custom',
  'misc'
]

const CATEGORY_LABELS = {
  system: '⚙️ SYSTEM & CORE',
  owner: '👑 OWNER & SESSION',
  ghost: '👻 GHOST & PROTECTION',
  admin: '🛡️ ADMIN',
  group: '👥 GROUP MANAGEMENT',
  ai: '🤖 AI & AUTOMATION',
  tools: '🧰 TOOLS, STICKERS & AUDIO',
  toolkits: '🛠️ TOOLKITS',
  hack: '💻 HACK (DEFENSE & CYBER)',
  fonts: '🔤 FONTS & STYLING',
  'whatsapp support': '📩 WHATSAPP SUPPORT',
  download: '📥 DOWNLOADERS',
  settings: '🎛️ SETTINGS',
  'channel & poll': '📢 CHANNEL & POLL',
  fun: '🎮 FUN & GAMES',
  girls: '🌸 GIRLS',
  boys: '⚡ BOYS',
  'anime gift': '🎌 ANIME',
  islamic: '🕌 ISLAMIC',
  custom: '🧩 CUSTOM COMMANDS',
  misc: '📡 MISC (EVENT HANDLERS)'
}

// Process-wide singleton state so index.js & commands.js always share the exact same live registry
if (!global.__AITMAD_REG_STATE__) {
  global.__AITMAD_REG_STATE__ = {
    commandMap: new Map(),
    commandEntries: [],
    multiWordNames: []
  }
}

const state = global.__AITMAD_REG_STATE__
const commandMap = state.commandMap
const COMMANDS = commandMap
const commandEntries = state.commandEntries

const CUSTOM_COMMANDS_FILE = path.join(__dirname, '..', 'data', 'custom_commands.json')
const CUSTOM_COMMANDS_DIR = path.join(__dirname, '..', 'commands', 'custom')

function safeCmdFilename(cleanName) {
  return String(cleanName || 'cmd').replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '') || 'custom_cmd'
}

function writeCustomCommandJsFile(cleanName, { aliases = [], category = 'custom', description = '', ownerOnly = false, code = '' }) {
  try {
    if (!fs.existsSync(CUSTOM_COMMANDS_DIR)) fs.mkdirSync(CUSTOM_COMMANDS_DIR, { recursive: true })
    const filePath = path.join(CUSTOM_COMMANDS_DIR, `${safeCmdFilename(cleanName)}.js`)
    const fileBody = `'use strict'
// Auto-generated custom command from Web Dashboard: .${cleanName}
const __customCode = ${JSON.stringify(String(code || '').trim())}
module.exports = {
  name: ${JSON.stringify(cleanName)},
  aliases: ${JSON.stringify(aliases)},
  category: ${JSON.stringify(category)},
  description: ${JSON.stringify(description)},
  ownerOnly: ${Boolean(ownerOnly)},
  code: __customCode,
  filePath: __filename
}
`
    fs.writeFileSync(filePath, fileBody, 'utf8')
    return filePath
  } catch (_) {
    return ''
  }
}

function registerCommand(opts) {
  if (!opts || typeof opts.handler !== 'function') return null
  const names = (Array.isArray(opts.name) ? opts.name : [opts.name])
    .map((n) => String(n || '').trim().replace(/^[.!/]+/, '').toLowerCase())
    .filter(Boolean)
  if (!names.length) return null

  const primary = names[0]
  const category = String(opts.category || 'misc').trim().toLowerCase()

  const existingPrimary = commandMap.get(primary)
  if (existingPrimary && (opts.replace || opts.isCustom)) {
    const idx = commandEntries.indexOf(existingPrimary)
    if (idx !== -1) commandEntries.splice(idx, 1)
    for (const oldName of existingPrimary.allNames) {
      if (commandMap.get(oldName) === existingPrimary) {
        commandMap.delete(oldName)
      }
    }
  }

  const entry = {
    name: primary,
    aliases: names.slice(1),
    allNames: names,
    category,
    description: opts.description || `${primary} command`,
    usage: opts.usage || primary,
    ownerOnly: Boolean(opts.ownerOnly),
    adminOnly: Boolean(opts.adminOnly),
    groupOnly: Boolean(opts.groupOnly),
    botAdminRequired: Boolean(opts.botAdminRequired),
    isCustom: Boolean(opts.isCustom),
    handler: opts.handler
  }

  commandEntries.push(entry)
  for (const n of names) {
    commandMap.set(n, entry)
    if (n.includes(' ') && !state.multiWordNames.includes(n)) {
      state.multiWordNames.push(n)
    }
  }
  state.multiWordNames.sort((a, b) => b.length - a.length)
  return entry
}

function cmd(nameOrAliases, handler, extra = {}) {
  if (typeof nameOrAliases === 'object' && !Array.isArray(nameOrAliases) && nameOrAliases !== null) {
    return registerCommand(nameOrAliases)
  }
  return registerCommand({
    name: nameOrAliases,
    handler,
    category: extra.category || 'tools',
    description: extra.description,
    usage: extra.usage,
    ownerOnly: extra.ownerOnly,
    adminOnly: extra.adminOnly,
    groupOnly: extra.groupOnly,
    botAdminRequired: extra.botAdminRequired,
    isCustom: extra.isCustom,
    replace: extra.replace
  })
}

function getCommand(name) {
  if (!name) return null
  const clean = String(name).trim().replace(/^[.!/]+/, '').toLowerCase()
  return commandMap.get(clean) || null
}

function matchCommand(bodyAfterPrefix) {
  const raw = String(bodyAfterPrefix || '').trim()
  if (!raw) return null
  const lower = raw.toLowerCase()

  for (const mw of state.multiWordNames) {
    if (lower === mw || lower.startsWith(mw + ' ') || lower.startsWith(mw + '\n')) {
      const entry = commandMap.get(mw)
      if (entry) {
        return {
          entry,
          cmdName: mw,
          argsText: raw.slice(mw.length).trim()
        }
      }
    }
  }

  const firstSpace = raw.search(/\s/)
  const cmdName = (firstSpace === -1 ? raw : raw.slice(0, firstSpace)).toLowerCase()
  const argsText = firstSpace === -1 ? '' : raw.slice(firstSpace + 1).trim()
  const entry = commandMap.get(cmdName)
  if (!entry) return null
  return { entry, cmdName, argsText }
}

function getAllCommands() {
  return commandEntries.slice()
}

function getTotalCommandNamesCount() {
  return commandMap.size
}

function getCommandsByCategory(category) {
  const cat = String(category || '').trim().toLowerCase()
  return commandEntries.filter((e) => e.category === cat)
}

function getCategories() {
  const seen = new Set(commandEntries.map((e) => e.category))
  const ordered = CATEGORY_ORDER.filter((c) => seen.has(c))
  for (const c of seen) {
    if (!ordered.includes(c)) ordered.push(c)
  }
  return ordered
}

// ==================== CUSTOM COMMANDS (WEB UI) ====================

function normalizeCommandName(rawName) {
  return String(rawName || '')
    .trim()
    .replace(/^[.!/]+/, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

function readCustomCommandsFile() {
  try {
    if (!fs.existsSync(CUSTOM_COMMANDS_FILE)) return []
    const raw = fs.readFileSync(CUSTOM_COMMANDS_FILE, 'utf8')
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch (_) {
    return []
  }
}

function writeCustomCommandsFile(list) {
  const dir = path.dirname(CUSTOM_COMMANDS_FILE)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(CUSTOM_COMMANDS_FILE, JSON.stringify(list, null, 2))
}

function wrapCustomHandler(cleanName, fn) {
  const fnStr = Function.prototype.toString.call(fn)
  const expectsSockFirst = /^\s*(?:async\s+)?(?:function\s*\w*\s*)?\(\s*(sock|client|conn|bot)\b/i.test(fnStr)
  return async function customCommandRunner(ctx) {
    try {
      if (ctx && ctx.m && !ctx.m.reply && typeof ctx.reply === 'function') {
        ctx.m.reply = ctx.reply
      }
      if (expectsSockFirst && fn.length >= 2 && ctx && ctx.sock && ctx.m) {
        return await fn(ctx.sock, ctx.m, ctx)
      }
      return await fn(ctx)
    } catch (err) {
      console.error(`[CUSTOM_CMD_ERR][.${cleanName}]`, err?.stack || err?.message || err)
      if (ctx && typeof ctx.reply === 'function') {
        await ctx.reply(`❌ Custom command (.${cleanName}) error: ${err?.message || err}`)
      }
    }
  }
}

function compileCustomCommandCode(cleanName, code) {
  const src = String(code || '').trim()
  if (!src) throw new Error('Command code is required.')

  const rootDir = path.join(__dirname, '..')
  const core = require('./core')
  let capturedHandler = null
  const localCmd = (n, h) => {
    if (typeof h === 'function') capturedHandler = h
    else if (n && typeof n.handler === 'function') capturedHandler = n.handler
  }
  const localReg = (opts) => {
    if (opts && typeof opts.handler === 'function') capturedHandler = opts.handler
  }

  const sandboxRequire = (modPath) => {
    const p = String(modPath || '').trim()
    if (p === '../lib/registry' || p === './lib/registry' || p.endsWith('/lib/registry')) {
      return {
        ...module.exports,
        COMMANDS: commandMap,
        cmd: localCmd,
        registerCommand: localReg
      }
    }
    if (p === '../lib/core' || p === './lib/core' || p.endsWith('/lib/core')) {
      return core
    }
    if (p.startsWith('./') || p.startsWith('../')) {
      const fromRoot = path.resolve(rootDir, p)
      if (fs.existsSync(fromRoot) || fs.existsSync(fromRoot + '.js')) return require(fromRoot)
      const fromCmds = path.resolve(rootDir, 'commands', p)
      if (fs.existsSync(fromCmds) || fs.existsSync(fromCmds + '.js')) return require(fromCmds)
    }
    return require(p)
  }

  const mod = { exports: {} }
  const sandbox = {
    require: sandboxRequire,
    module: mod,
    exports: mod.exports,
    __dirname: rootDir,
    __filename: path.join(rootDir, 'custom_command.js'),
    global,
    console,
    Buffer,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URL,
    URLSearchParams,
    process,
    fetch: typeof fetch !== 'undefined' ? fetch : undefined,
    AbortController: typeof AbortController !== 'undefined' ? AbortController : undefined,
    core,
    COMMANDS: commandMap,
    cmd: localCmd,
    registerCommand: localReg
  }
  const context = vm.createContext(sandbox)

  // 1) Full module / cmd() / registerCommand() / module.exports style
  if (/\b(cmd|registerCommand)\s*\(|\bmodule\.exports\b|\bexports\./.test(src)) {
    vm.runInContext(src, context, { timeout: 2000 })
    if (typeof capturedHandler === 'function') return wrapCustomHandler(cleanName, capturedHandler)
    if (typeof mod.exports === 'function') return wrapCustomHandler(cleanName, mod.exports)
    if (mod.exports && typeof mod.exports.handler === 'function') return wrapCustomHandler(cleanName, mod.exports.handler)
    if (mod.exports && typeof mod.exports.run === 'function') return wrapCustomHandler(cleanName, mod.exports.run)
    if (mod.exports && typeof mod.exports.execute === 'function') return wrapCustomHandler(cleanName, mod.exports.execute)
    throw new Error('Code used cmd/registerCommand/module.exports but did not export a handler function.')
  }

  // 2) Arrow function or function expression (strip trailing semicolons so "(fn;)" doesn't throw SyntaxError)
  const exprSrc = src.replace(/;+\s*$/, '')
  try {
    const maybeFn = vm.runInContext(`(${exprSrc})`, context, { timeout: 2000 })
    if (typeof maybeFn === 'function') return wrapCustomHandler(cleanName, maybeFn)
  } catch (_) {}

  // 3) Raw statements body: destructure ctx fields so reply(), sock, m, from, text, args all work
  const wrapped = `(async function(ctx) {
    const { sock, m, from, sender, botNumber, pushName, isGroup, isBot, isOwner, isAdmin, isBotAdmin, body, cmdName, text, args, prefix, reply, send } = ctx || {};
    ${src}
  })`
  const compiled = vm.runInContext(wrapped, context, { timeout: 2000 })
  if (typeof compiled !== 'function') {
    throw new Error('Could not compile command code into a handler function.')
  }
  return wrapCustomHandler(cleanName, compiled)
}

function addCustomCommand({ name, aliases = [], code, category = 'custom', description = '', ownerOnly = false }) {
  const cleanName = normalizeCommandName(name)
  if (!cleanName) throw new Error('Valid command name is required (e.g. test or .test).')

  const cleanAliases = (Array.isArray(aliases) ? aliases : String(aliases || '').split(','))
    .map(normalizeCommandName)
    .filter((a) => a && a !== cleanName)

  const allNames = [cleanName, ...new Set(cleanAliases)]
  const cleanCat = String(category || 'custom').trim().toLowerCase() || 'custom'
  const handler = compileCustomCommandCode(cleanName, code)

  const entry = registerCommand({
    name: allNames,
    category: cleanCat,
    description: description || `Custom command: ${cleanName}`,
    usage: cleanName,
    ownerOnly: Boolean(ownerOnly),
    isCustom: true,
    replace: true,
    handler
  })

  const list = readCustomCommandsFile().filter((item) => normalizeCommandName(item.name) !== cleanName)
  list.push({
    name: cleanName,
    aliases: cleanAliases,
    category: cleanCat,
    description: description || `Custom command: ${cleanName}`,
    ownerOnly: Boolean(ownerOnly),
    code: String(code || '').trim(),
    createdAt: new Date().toISOString()
  })
  writeCustomCommandsFile(list)
  const jsFilePath = writeCustomCommandJsFile(cleanName, { aliases: cleanAliases, category: cleanCat, description: entry.description, ownerOnly: Boolean(ownerOnly), code })
  entry.filePath = jsFilePath

  return entry
}

function deleteCustomCommand(name) {
  const cleanName = normalizeCommandName(name)
  if (!cleanName) return false

  const existing = commandMap.get(cleanName)
  if (existing && existing.isCustom) {
    const idx = commandEntries.indexOf(existing)
    if (idx !== -1) commandEntries.splice(idx, 1)
    for (const n of existing.allNames) {
      if (commandMap.get(n) === existing) commandMap.delete(n)
    }
  }

  const list = readCustomCommandsFile()
  const next = list.filter((item) => normalizeCommandName(item.name) !== cleanName)
  try {
    const jsPath = path.join(CUSTOM_COMMANDS_DIR, `${safeCmdFilename(cleanName)}.js`)
    if (fs.existsSync(jsPath)) fs.unlinkSync(jsPath)
  } catch (_) {}
  if (next.length !== list.length) {
    writeCustomCommandsFile(next)
    return true
  }
  return false
}

function listCustomCommands() {
  return readCustomCommandsFile()
}

function loadCustomCommands() {
  const list = readCustomCommandsFile()
  let loaded = 0
  for (const item of list) {
    try {
      const cleanName = normalizeCommandName(item.name)
      if (!cleanName || !item.code) continue
      const handler = compileCustomCommandCode(cleanName, item.code)
      const allNames = [cleanName, ...(Array.isArray(item.aliases) ? item.aliases.map(normalizeCommandName).filter(Boolean) : [])]
      registerCommand({
        name: allNames,
        category: String(item.category || 'custom').trim().toLowerCase() || 'custom',
        description: item.description || `Custom command: ${cleanName}`,
        usage: cleanName,
        ownerOnly: Boolean(item.ownerOnly),
        isCustom: true,
        replace: true,
        handler
      })
      loaded++
    } catch (err) {
      console.error(`[CUSTOM_CMD_LOAD_ERR] ${item?.name}:`, err?.message || err)
    }
  }
  return loaded
}

// ==================== LIVE MODULE RELOAD & CODE EDITOR ====================

const ROOT_DIR = path.resolve(__dirname, '..')
const COMMANDS_DIR = path.join(ROOT_DIR, 'commands')
const HANDLERS_DIR = path.join(ROOT_DIR, 'handlers')

const STANDARD_COMMAND_MODULES = [
  'system', 'owner', 'ghost', 'admin', 'group', 'ai', 'tools', 'toolkits',
  'hack', 'bug', 'fonts', 'support', 'download', 'settings', 'fun', 'girls',
  'boys', 'anime', 'islamic', 'channel_poll', 'legacy_core_owner',
  'legacy_group', 'legacy_download', 'legacy_tools', 'legacy_fun_anime'
]

function reloadAllCommandModules() {
  const prevEntries = commandEntries.slice()
  const prevMap = Array.from(commandMap.entries())
  const prevMulti = state.multiWordNames.slice()

  try {
    // Clear require cache for commands/* (except commands/custom) and handlers/misc.js
    for (const cacheKey of Object.keys(require.cache)) {
      const normalizedKey = path.resolve(cacheKey)
      const inCommands = normalizedKey.startsWith(COMMANDS_DIR + path.sep) && !normalizedKey.startsWith(CUSTOM_COMMANDS_DIR + path.sep)
      const inHandlers = normalizedKey.startsWith(HANDLERS_DIR + path.sep)
      if (inCommands || inHandlers) {
        delete require.cache[cacheKey]
      }
    }

    commandEntries.length = 0
    commandMap.clear()
    state.multiWordNames.length = 0

    const seenFiles = new Set()
    let reloadedModules = 0

    for (const modName of STANDARD_COMMAND_MODULES) {
      const modPath = path.join(COMMANDS_DIR, `${modName}.js`)
      if (fs.existsSync(modPath)) {
        seenFiles.add(modPath)
        require(modPath)
        reloadedModules++
      }
    }

    // Also load any additional .js files in commands/ (except custom/)
    if (fs.existsSync(COMMANDS_DIR)) {
      for (const entry of fs.readdirSync(COMMANDS_DIR)) {
        if (!entry.endsWith('.js')) continue
        const fullPath = path.join(COMMANDS_DIR, entry)
        if (!seenFiles.has(fullPath) && fs.statSync(fullPath).isFile()) {
          require(fullPath)
          reloadedModules++
        }
      }
    }

    const reloadedCustom = loadCustomCommands()
    return {
      reloadedModules,
      reloadedCustom,
      totalEntries: commandEntries.length,
      totalCommands: commandMap.size
    }
  } catch (err) {
    // Rollback live registry so bot stays functional on bad edit
    commandEntries.length = 0
    commandEntries.push(...prevEntries)
    commandMap.clear()
    for (const [k, v] of prevMap) commandMap.set(k, v)
    state.multiWordNames.length = 0
    state.multiWordNames.push(...prevMulti)
    throw err
  }
}

const ROOT_EDITABLE_FILES = [
  'index.js',
  'commands.js',
  'vv.js',
  'package.json',
  'railway.json'
]

function listEditableFiles() {
  const files = []
  const scanDir = (dir, relBase) => {
    if (!fs.existsSync(dir)) return
    for (const name of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, name)
      const rel = `${relBase}/${name}`
      const st = fs.statSync(full)
      if (st.isFile() && (name.endsWith('.js') || name.endsWith('.json'))) {
        files.push(rel)
      }
    }
  }
  for (const rootFile of ROOT_EDITABLE_FILES) {
    if (fs.existsSync(path.join(ROOT_DIR, rootFile))) files.push(rootFile)
  }
  scanDir(path.join(ROOT_DIR, 'web'), 'web')
  scanDir(COMMANDS_DIR, 'commands')
  scanDir(HANDLERS_DIR, 'handlers')
  scanDir(path.join(ROOT_DIR, 'lib'), 'lib')
  scanDir(path.join(ROOT_DIR, 'data'), 'data')
  return files
}

function resolveSafeBotFile(relPath) {
  const cleanRel = String(relPath || '').trim().replace(/^[/\\]+/, '').replace(/\\/g, '/')
  if (!cleanRel || cleanRel.includes('..') || cleanRel.startsWith('.env') || cleanRel.includes('node_modules') || cleanRel.startsWith('pair_sessions/') || cleanRel.startsWith('auth_info/')) {
    throw new Error('Invalid or restricted file path.')
  }
  if (!cleanRel.endsWith('.js') && !cleanRel.endsWith('.json')) {
    throw new Error('Only .js and .json files can be edited.')
  }
  const allowedPrefixes = ['web/', 'commands/', 'handlers/', 'lib/', 'data/']
  if (!ROOT_EDITABLE_FILES.includes(cleanRel) && !allowedPrefixes.some((p) => cleanRel.startsWith(p))) {
    throw new Error('File is not in the allowed editable bot paths.')
  }
  const absPath = path.resolve(ROOT_DIR, cleanRel)
  if (!absPath.startsWith(ROOT_DIR + path.sep)) {
    throw new Error('Path traversal rejected.')
  }
  return { cleanRel, absPath }
}

function readEditableFile(relPath) {
  const { cleanRel, absPath } = resolveSafeBotFile(relPath)
  if (!fs.existsSync(absPath)) throw new Error(`File not found: ${cleanRel}`)
  return { file: cleanRel, content: fs.readFileSync(absPath, 'utf8') }
}

function saveEditableFile(relPath, newContent) {
  const { cleanRel, absPath } = resolveSafeBotFile(relPath)
  const content = String(newContent ?? '')
  if (!content.trim()) throw new Error('File content cannot be empty.')

  // Syntax-check BEFORE writing to disk
  if (cleanRel.endsWith('.js')) {
    const Module = require('module')
    new vm.Script(Module.wrap(content), { filename: absPath })
  } else if (cleanRel.endsWith('.json')) {
    JSON.parse(content)
  }

  const existed = fs.existsSync(absPath)
  const prevContent = existed ? fs.readFileSync(absPath, 'utf8') : null
  const dir = path.dirname(absPath)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })

  fs.writeFileSync(absPath, content, 'utf8')

  const coreRestartFiles = ['index.js', 'web/index.js', 'package.json', 'railway.json', 'vv.js']
  if (coreRestartFiles.includes(cleanRel) || cleanRel.startsWith('web/')) {
    try {
      if (cleanRel === 'web/index.js' || cleanRel === 'vv.js') {
        delete require.cache[absPath]
      }
      return {
        ok: true,
        file: cleanRel,
        restartRequired: true,
        totalEntries: commandEntries.length,
        totalCommands: commandMap.size
      }
    } catch (err) {
      try {
        if (existed && prevContent !== null) fs.writeFileSync(absPath, prevContent, 'utf8')
      } catch (_) {}
      throw new Error(`Failed saving ${cleanRel} (rolled back): ${err?.message || err}`)
    }
  }

  if (cleanRel.startsWith('data/')) {
    return {
      ok: true,
      file: cleanRel,
      restartRequired: false,
      totalEntries: commandEntries.length,
      totalCommands: commandMap.size
    }
  }

  try {
    // If lib/core.js or handlers/misc.js changed, clear its cache too before reload
    if (cleanRel.startsWith('lib/') && cleanRel !== 'lib/registry.js') {
      delete require.cache[absPath]
    }
    const reloadInfo = reloadAllCommandModules()
    return { ok: true, file: cleanRel, restartRequired: false, ...reloadInfo }
  } catch (err) {
    // Rollback file content & reload previous working state
    try {
      if (existed && prevContent !== null) {
        fs.writeFileSync(absPath, prevContent, 'utf8')
      } else if (!existed && fs.existsSync(absPath)) {
        fs.unlinkSync(absPath)
      }
      reloadAllCommandModules()
    } catch (_) {}
    throw new Error(`Reload failed after saving ${cleanRel} (rolled back): ${err?.message || err}`)
  }
}

module.exports = {
  CATEGORY_ORDER,
  CATEGORY_LABELS,
  COMMANDS,
  registerCommand,
  cmd,
  getCommand,
  matchCommand,
  getAllCommands,
  getTotalCommandNamesCount,
  getCommandsByCategory,
  getCategories,
  normalizeCommandName,
  addCustomCommand,
  deleteCustomCommand,
  listCustomCommands,
  loadCustomCommands,
  CUSTOM_COMMANDS_DIR,
  reloadAllCommandModules,
  listEditableFiles,
  readEditableFile,
  saveEditableFile
}