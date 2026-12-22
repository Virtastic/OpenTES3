-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-278: THE ENGINE'S LUA SANDBOX, AS DATA, AND A STATIC CHECK OF mp/*.lua AGAINST IT.
--
-- Twice in one day a change passed this runner and then threw on every frame in the engine,
-- because the runner is plain Lua 5.1 with every library in reach and the engine is not:
--   * debug.traceback -- the sandbox has no `debug` library at all;
--   * a log line read obj.recordId on an object that was not loaded (see object checks in run.lua).
-- This file is the first half: what a script may name, derived from
-- openmw/components/lua/luastate.cpp (safeFunctions, safePackages, the restricted os) and
-- openmw/apps/openmw/mwlua/luabindings.cpp + luamanagerimp.cpp (which openmw.* package exists in
-- which script context). The SAME script runs on two interpreters -- PUC Lua 5.4.7 in the browser
-- (wasm-build/build-deps.sh, built without LUA_COMPAT_5_3) and LuaJIT (5.1) on the native sim
-- peer (server/Dockerfile.simpeer) -- so every library list below is the INTERSECTION of the two.
--
-- Escape hatch: a line carrying `-- sandbox-ok: <reason>` is not reported.
local M = {}

local function set(list) local t = {}; for _, k in ipairs(list) do t[k] = true end; return t end

-- luastate.cpp safeFunctions + _VERSION + getmetatable (tables only) + per-script print/_G/require.
M.GLOBALS = set({ 'assert', 'error', 'ipairs', 'next', 'pairs', 'pcall', 'select', 'tonumber', 'tostring',
  'type', 'unpack', 'xpcall', 'rawequal', 'rawget', 'rawset', 'setmetatable', 'getmetatable', '_VERSION',
  'print', '_G', 'require',
  'coroutine', 'math', 'string', 'table', 'utf8', 'os' })

-- Names that exist in plain Lua and that people reach for, with why the engine has none.
M.ABSENT = {
  debug = 'no debug library in the sandbox (debug.traceback throws "attempt to index nil")',
  io = 'no io library in the sandbox', load = 'not in safeFunctions', loadstring = 'not in safeFunctions',
  dofile = 'not in safeFunctions', loadfile = 'not in safeFunctions', setfenv = 'not in safeFunctions',
  getfenv = 'not in safeFunctions', collectgarbage = 'not in safeFunctions', rawlen = 'not in safeFunctions',
  module = 'not in the sandbox', package = 'not in the sandbox', newproxy = 'not in the sandbox',
  gcinfo = 'not in the sandbox', bit = 'not in the sandbox', bit32 = 'opened but not exposed to scripts',
  jit = 'not in the sandbox', arg = 'not in the sandbox',
}

-- Library members present in BOTH LuaJIT and Lua 5.4.7 (no compat) and exposed read-only.
M.MEMBERS = {
  math = set({ 'abs', 'ceil', 'cos', 'deg', 'exp', 'floor', 'fmod', 'log', 'max', 'min', 'modf', 'rad', 'sin',
    'sqrt', 'tan', 'acos', 'asin', 'atan', 'pi', 'huge', 'random', 'randomseed' }),
  string = set({ 'byte', 'char', 'find', 'format', 'gmatch', 'gsub', 'len', 'lower', 'match', 'rep', 'reverse',
    'sub', 'upper' }),
  table = set({ 'concat', 'insert', 'remove', 'sort', 'unpack' }),
  coroutine = set({ 'create', 'resume', 'running', 'status', 'wrap', 'yield' }),
  os = set({ 'date', 'difftime', 'time' }),
  utf8 = set({ 'char', 'charpattern', 'codes', 'codepoint', 'len', 'offset' }),
}
-- The 5.1 names the engine puts back on the browser's 5.4 (components/lua/lua51compat.hpp, finding
-- 420), so OpenMW's own scripts and mods may use them on both builds. shipped.lua proves that each one
-- is there. scripts/mp is held to MEMBERS alone.
M.COMPAT = {
  math = set({ 'atan2', 'pow', 'log10', 'cosh', 'sinh', 'tanh', 'frexp', 'ldexp' }),
  table = set({ 'getn', 'maxn', 'foreach', 'foreachi' }),
}
M.MEMBER_WHY = {
  ['math.pow'] = 'gone in Lua 5.4 (browser): use x ^ y', ['math.atan2'] = 'gone in Lua 5.4 (browser)',
  ['math.log10'] = 'gone in Lua 5.4 (browser)', ['math.ldexp'] = 'gone in Lua 5.4 (browser)',
  ['math.frexp'] = 'gone in Lua 5.4 (browser)', ['math.cosh'] = 'gone in Lua 5.4 (browser)',
  ['math.sinh'] = 'gone in Lua 5.4 (browser)', ['math.tanh'] = 'gone in Lua 5.4 (browser)',
  ['math.tointeger'] = 'Lua 5.4 only (absent on the LuaJIT peer)', ['math.type'] = 'Lua 5.4 only',
  ['math.maxinteger'] = 'Lua 5.4 only', ['math.mininteger'] = 'Lua 5.4 only', ['math.ult'] = 'Lua 5.4 only',
  ['string.pack'] = 'Lua 5.4 only', ['string.unpack'] = 'Lua 5.4 only', ['string.packsize'] = 'Lua 5.4 only',
  ['table.move'] = 'not in LuaJIT without 5.2 compat', ['table.pack'] = 'not in LuaJIT without 5.2 compat',
  ['table.getn'] = 'gone in Lua 5.4 (browser)', ['table.maxn'] = 'gone in Lua 5.4 (browser)',
  ['table.foreach'] = 'gone in Lua 5.4 (browser)', ['table.foreachi'] = 'gone in Lua 5.4 (browser)',
  ['os.getenv'] = 'os has only date/difftime/time', ['os.exit'] = 'os has only date/difftime/time',
  ['os.clock'] = 'os has only date/difftime/time', ['os.execute'] = 'os has only date/difftime/time',
  ['os.remove'] = 'os has only date/difftime/time', ['os.rename'] = 'os has only date/difftime/time',
  ['os.tmpname'] = 'os has only date/difftime/time',
}

-- openmw.* packages per script context (luabindings.cpp init*Packages; storage and interfaces from
-- luamanagerimp.cpp / scriptscontainer.cpp; self from localscripts.cpp). Player = local + player.
local common = { 'openmw.async', 'openmw.markup', 'openmw.util', 'openmw.vfs', 'openmw.interfaces' }
local function ctx(extra) local l = {}; for _, v in ipairs(common) do l[#l + 1] = v end
  for _, v in ipairs(extra) do l[#l + 1] = v end; return set(l) end
local localPk = { 'openmw.animation', 'openmw.core', 'openmw.mp', 'openmw.types', 'openmw.nearby', 'openmw.self',
  'openmw.storage' }
local playerPk = { 'openmw.ambient', 'openmw.camera', 'openmw.debug', 'openmw.input', 'openmw.postprocessing',
  'openmw.ui' }
for _, v in ipairs(localPk) do playerPk[#playerPk + 1] = v end
M.PACKAGES = {
  global = ctx({ 'openmw.core', 'openmw.mp', 'openmw.types', 'openmw.world', 'openmw.storage' }),
  ['local'] = ctx(localPk),
  player = ctx(playerPk),
  menu = ctx({ 'openmw.core', 'openmw.ambient', 'openmw.mp', 'openmw.ui', 'openmw.menu', 'openmw.input',
    'openmw.storage' }),
}

-- ------------------------------------------------------------------ lexer (5.1 + 5.4 tokens)
local KW = set({ 'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function', 'goto', 'if', 'in',
  'local', 'nil', 'not', 'or', 'repeat', 'return', 'then', 'true', 'until', 'while' })
local OPS3 = set({ '...' })
local OPS2 = set({ '==', '~=', '<=', '>=', '..', '//', '<<', '>>', '::' })

function M.lex(src)
  local toks, i, line, n = {}, 1, 1, #src
  local function push(t, v) toks[#toks + 1] = { t = t, v = v, line = line } end
  local function longBracket(at)
    local eq = src:match('^%[(=*)%[', at)
    if not eq then return nil end
    local close = ']' .. eq .. ']'
    local s, e = src:find(close, at + #eq + 2, true)
    e = e or n
    local body = src:sub(at, e)
    local _, nl = body:gsub('\n', '')
    return e, nl
  end
  while i <= n do
    local c = src:sub(i, i)
    if c == '\n' then line = line + 1; i = i + 1
    elseif c:match('%s') then i = i + 1
    elseif src:sub(i, i + 1) == '--' then
      local e, nl = longBracket(i + 2)
      if e then line = line + nl; i = e + 1
      else local s = src:find('\n', i, true); i = s or n + 1 end
    elseif c:match('[%a_]') then
      local w = src:match('^[%w_]+', i); push(KW[w] and 'kw' or 'name', w); i = i + #w
    elseif c:match('%d') or (c == '.' and src:sub(i + 1, i + 1):match('%d')) then
      local w = src:match('^0[xX][%x%.]*[pP][%+%-]?%d+', i) or src:match('^0[xX][%x%.]*', i)
        or src:match('^%d*%.?%d*[eE][%+%-]?%d+', i) or src:match('^%d*%.?%d*', i)
      push('num', w); i = i + #w
    elseif c == '"' or c == "'" then
      local j = i + 1
      while j <= n do
        local d = src:sub(j, j)
        if d == '\\' then if src:sub(j + 1, j + 1) == '\n' then line = line + 1 end; j = j + 2
        elseif d == c then break
        elseif d == '\n' then line = line + 1; j = j + 1
        else j = j + 1 end
      end
      push('str', src:sub(i + 1, j - 1)); i = j + 1
    elseif c == '[' and src:match('^%[=*%[', i) then
      local e, nl = longBracket(i)
      push('str', ''); line = line + nl; i = e + 1
    else
      local three, two = src:sub(i, i + 2), src:sub(i, i + 1)
      if OPS3[three] then push('op', three); i = i + 3
      elseif OPS2[two] then push('op', two); i = i + 2
      else push('op', c); i = i + 1 end
    end
  end
  toks[#toks + 1] = { t = 'eof', v = '<eof>', line = line }
  return toks
end

-- ------------------------------------------------------------------ the scan
-- Returns a list of { line, kind, msg } and the list of require()s { line, name, guarded }.
-- `extra`: library members allowed besides MEMBERS (M.COMPAT).
function M.scan(src, extra)
  local toks = M.lex(src)
  local out, requires = {}, {}
  local okLines = {}
  local ln = 0
  for l in (src .. '\n'):gmatch('([^\n]*)\n') do
    ln = ln + 1
    if l:find('%-%-%s*sandbox%-ok') then okLines[ln] = true end
  end
  local function report(line, kind, msg)
    if not okLines[line] then out[#out + 1] = { line = line, kind = kind, msg = msg } end
  end
  local scopes = { {} }
  local function declare(nm) scopes[#scopes][nm] = true end
  local function isLocal(nm) for k = #scopes, 1, -1 do if scopes[k][nm] then return true end end; return false end
  local function pushScope() scopes[#scopes + 1] = {} end
  local function popScope() if #scopes > 1 then scopes[#scopes] = nil end end
  local brackets = {}           -- innermost '(' '[' '{'
  local forPending = 0          -- `for` opened a scope whose `do` must not open another
  local topGlobals = {}         -- names assigned as globals anywhere (defined for later reads)
  local reads = {}
  local i = 1
  local function tk(k) return toks[k] or toks[#toks] end
  while tk(i).t ~= 'eof' do
    local t = tk(i)
    local v = t.v
    local adv = true
    if t.t == 'kw' then
      if v == 'goto' then report(t.line, 'syntax', '`goto` does not parse on the LuaJIT peer (5.1)')
      elseif v == 'function' then
        -- function [name{.name}[:name]] (params)
        local j = i + 1
        local isMethod = false
        if tk(j).t == 'name' then
          local first = tk(j)
          local isLocalFn = tk(i - 1).v == 'local' and tk(i - 1).t == 'kw'
          if isLocalFn then declare(first.v)
          elseif not isLocal(first.v) then
            if tk(j + 1).v == '(' then topGlobals[first.v] = true
              report(first.line, 'implicit-global', 'function `' .. first.v .. '` is a global (missing `local`?)')
            else reads[#reads + 1] = { tok = first, idx = j } end
          end
          j = j + 1
          while tk(j).v == '.' or tk(j).v == ':' do
            if tk(j).v == ':' then isMethod = true end
            j = j + 2
          end
        end
        pushScope()
        if isMethod then declare('self') end
        if tk(j).v == '(' then
          j = j + 1
          while tk(j).v ~= ')' and tk(j).t ~= 'eof' do
            if tk(j).t == 'name' then declare(tk(j).v) end
            j = j + 1
          end
          i = j + 1
        else i = j end
        adv = false
      elseif v == 'local' then
        if tk(i + 1).v ~= 'function' then
          local j = i + 1
          while tk(j).t == 'name' do
            declare(tk(j).v); j = j + 1
            if tk(j).v == '<' then j = j + 3 end      -- <const>/<close> (5.4 only; luac5.4 checks it)
            if tk(j).v == ',' then j = j + 1 else break end
          end
          i = j; adv = false
        end
      elseif v == 'for' then
        pushScope(); forPending = forPending + 1
        local j = i + 1
        while tk(j).t == 'name' do declare(tk(j).v); j = j + 1; if tk(j).v == ',' then j = j + 1 else break end end
        i = j; adv = false
      elseif v == 'do' then
        if forPending > 0 then forPending = forPending - 1 else pushScope() end
      elseif v == 'then' or v == 'repeat' then pushScope()
      elseif v == 'elseif' or v == 'else' then popScope(); if v == 'else' then pushScope() end
      elseif v == 'end' or v == 'until' then popScope()
      end
    elseif t.t == 'op' then
      if v == '(' or v == '[' or v == '{' then brackets[#brackets + 1] = v
      elseif v == ')' or v == ']' or v == '}' then brackets[#brackets] = nil
      elseif v == '//' then report(t.line, 'syntax', 'integer division `//` does not parse on the LuaJIT peer')
      elseif v == '<<' or v == '>>' or v == '&' or v == '|' then
        report(t.line, 'syntax', 'bitwise operator `' .. v .. '` does not parse on the LuaJIT peer')
      elseif v == '~' and tk(i + 1).v ~= '=' then
        report(t.line, 'syntax', 'bitwise `~` does not parse on the LuaJIT peer')
      elseif v == '::' then report(t.line, 'syntax', 'labels do not parse on the LuaJIT peer')
      end
    elseif t.t == 'name' then
      local prev, nxt = tk(i - 1), tk(i + 1)
      local isField = prev.v == '.' or prev.v == ':' or prev.v == 'goto' or prev.v == '::'
      local isKey = brackets[#brackets] == '{' and nxt.v == '=' and (prev.v == '{' or prev.v == ',' or prev.v == ';')
      if not isField and not isKey and not isLocal(v) then
        if nxt.v == '=' and brackets[#brackets] == nil then
          topGlobals[v] = true
          if M.GLOBALS[v] then report(t.line, 'implicit-global', 'assigns the sandbox global `' .. v .. '`')
          else report(t.line, 'implicit-global', '`' .. v .. '` is assigned as a global (missing `local`?)') end
        else
          reads[#reads + 1] = { tok = t, idx = i }
        end
      end
    end
    if adv then i = i + 1 end
  end
  -- Reads are judged after the walk so a global defined lower in the file still counts.
  for _, r in ipairs(reads) do
    local nm, line, k = r.tok.v, r.tok.line, r.idx
    if M.GLOBALS[nm] then
      local lib = M.MEMBERS[nm]
      if lib and tk(k + 1).v == '.' and tk(k + 2).t == 'name' then
        local mem = tk(k + 2).v
        if not lib[mem] and not (extra and extra[nm] and extra[nm][mem]) then
          report(line, 'library', '`' .. nm .. '.' .. mem .. '` does not exist in the engine sandbox'
            .. (M.MEMBER_WHY[nm .. '.' .. mem] and (' (' .. M.MEMBER_WHY[nm .. '.' .. mem] .. ')') or ''))
        elseif nm == 'math' and mem == 'atan' and tk(k + 3).v == '(' then
          -- math.atan(y, x) is atan2 in Lua 5.4 only; LuaJIT ignores the second argument.
          local depth, j = 0, k + 3
          repeat
            local v2 = tk(j).v
            if v2 == '(' or v2 == '{' or v2 == '[' then depth = depth + 1
            elseif v2 == ')' or v2 == '}' or v2 == ']' then depth = depth - 1
            elseif v2 == ',' and depth == 1 then
              report(line, 'library', '`math.atan(y, x)` is atan2 only in Lua 5.4: LuaJIT drops x (write the quadrant out)')
              break
            end
            j = j + 1
          until depth == 0 or tk(j).t == 'eof'
        elseif tk(k + 3).v == '=' then
          report(line, 'library', '`' .. nm .. '.' .. mem .. '` is assigned: sandbox libraries are read-only')
        end
      end
      if nm == 'require' then
        local guarded = tk(k - 2).v == 'pcall' and tk(k - 1).v == '(' and tk(k + 1).v == ','
        local s = tk(k + 1).t == 'str' and tk(k + 1)
          or (tk(k + 1).v == '(' and tk(k + 2).t == 'str' and tk(k + 2))
          or (guarded and tk(k + 2).t == 'str' and tk(k + 2))
        if s then requires[#requires + 1] = { line = line, name = s.v, guarded = guarded } end
      end
    elseif not topGlobals[nm] then
      report(line, 'global', '`' .. nm .. '` is not a sandbox global and not defined in this file'
        .. (M.ABSENT[nm] and (' (' .. M.ABSENT[nm] .. ')') or ''))
    end
  end
  table.sort(out, function(a, b) return a.line < b.line end)
  return out, requires
end

-- Which lines lie inside `-- @testhook begin/end` (stripped from release builds).
function M.testhookLines(src)
  local inside, ln, lines = false, 0, {}
  for l in (src .. '\n'):gmatch('([^\n]*)\n') do
    ln = ln + 1
    if l:match('^%s*%-%- @testhook begin') then inside = true
    elseif l:match('^%s*%-%- @testhook end') then inside = false
    elseif inside then lines[ln] = true end
  end
  return lines
end

-- Script contexts from mp.omwscripts, propagated through scripts.mp.* requires.
function M.contexts(omwscripts, sources)
  local ctxOf = {}
  local function add(mod, c) ctxOf[mod] = ctxOf[mod] or {}; local new = not ctxOf[mod][c]; ctxOf[mod][c] = true; return new end
  for l in omwscripts:gmatch('[^\n]+') do
    local kinds, path = l:match('^([%u,_]+):%s*scripts/mp/([%w_]+)%.lua')
    if kinds then
      for kind in kinds:gmatch('[^,]+') do
        local c = (kind == 'GLOBAL' and 'global') or (kind == 'PLAYER' and 'player') or (kind == 'MENU' and 'menu')
          or 'local'
        add(path, c)
      end
    end
  end
  local changed = true
  while changed do
    changed = false
    for mod, cs in pairs(ctxOf) do
      local src = sources[mod]
      if src then
        local _, reqs = M.scan(src)
        for _, r in ipairs(reqs) do
          local sub = r.name:match('^scripts%.mp%.([%w_]+)$')
          if sub and sources[sub] then
            for c in pairs(cs) do if add(sub, c) then changed = true end end
          end
        end
      end
    end
  end
  return ctxOf
end

-- The whole check over a directory of mp sources. Returns { file, line, kind, msg, testhook }.
function M.checkAll(dir, readFile, names, omwscripts)
  local sources = {}
  for _, nm in ipairs(names) do sources[nm] = readFile(dir .. nm .. '.lua') end
  local ctxOf = M.contexts(omwscripts, sources)
  local all = {}
  for _, nm in ipairs(names) do
    local src = sources[nm]
    local th = M.testhookLines(src)
    local issues, reqs = M.scan(src)
    for _, r in ipairs(reqs) do
      if r.name:match('^openmw%.') and not r.guarded then
        if not ctxOf[nm] then
          issues[#issues + 1] = { line = r.line, kind = 'require',
            msg = 'requires ' .. r.name .. ' but no script context loads this file (not in mp.omwscripts nor required)' }
        else
          for c in pairs(ctxOf[nm]) do
            if not M.PACKAGES[c][r.name] then
              issues[#issues + 1] = { line = r.line, kind = 'require',
                msg = 'requires ' .. r.name .. ' unguarded, but this file is loaded in a ' .. c
                  .. ' script where that package does not exist (use pcall(require, ...))' }
            end
          end
        end
      elseif r.name:match('^scripts%.mp%.') and not r.guarded and not sources[r.name:match('^scripts%.mp%.(.*)$')] then
        issues[#issues + 1] = { line = r.line, kind = 'require', msg = 'requires ' .. r.name .. ' which does not exist' }
      end
    end
    for _, it in ipairs(issues) do
      all[#all + 1] = { file = nm .. '.lua', line = it.line, kind = it.kind, msg = it.msg, testhook = th[it.line] or false }
    end
  end
  table.sort(all, function(a, b) if a.file ~= b.file then return a.file < b.file end; return a.line < b.line end)
  return all, ctxOf
end

-- ------------------------------------------------------------------ a sandbox ENV for executing
-- The runner's chunks run with this instead of _G, so `debug`, `io`, `loadstring`... are nil
-- exactly as in the engine. `require` is the runner's own (its stubs answer openmw.*); print goes
-- through _G.print at call time so the stubs' capture still sees it.
function M.env(G, extra)
  G = G or _G
  local base = {}
  for nm in pairs(M.GLOBALS) do base[nm] = G[nm] end
  base.print = function(...) return G.print(...) end
  base.unpack = G.unpack or G.table.unpack
  local function ro(name)
    local real, allowed, more = G[name], M.MEMBERS[name], extra and extra[name] or {}
    return setmetatable({}, { __index = function(_, k)
      if allowed[k] or more[k] then return real[k] end
      error('sandbox: ' .. name .. '.' .. tostring(k) .. ' does not exist in the engine', 2)
    end, __newindex = function(_, k) error('sandbox: ' .. name .. ' is read-only (' .. tostring(k) .. ')', 2) end })
  end
  for lib in pairs(M.MEMBERS) do base[lib] = ro(lib) end
  base.utf8 = G.utf8 or setmetatable({}, { __index = function(_, k) error('sandbox: utf8.' .. tostring(k) .. ' is not stubbed in the runner', 2) end })
  base.getmetatable = function(v)
    if type(v) ~= 'table' then error('getmetatable is allowed only for tables', 2) end
    return G.getmetatable(v)
  end
  local env = setmetatable({}, { __index = function(_, k)
    local v = base[k]
    if v ~= nil then return v end
    return nil   -- as in the engine: an absent global reads nil (debug.traceback -> index a nil value)
  end })
  env._G = env
  return env
end

-- A GameObject the engine can no longer resolve (its cell unloaded, or it was deleted), as
-- objectbindings.cpp behaves: id, contentFile, isValid(), sendEvent, tostring and == work
-- without the live object; every other field or method goes through Object::ptr() and throws
-- "Object is not available: <id>" (object.hpp). Use it for anything a test stores across frames.
function M.staleObject(id, fields)
  fields = fields or {}
  local o = { id = id, contentFile = fields.contentFile }
  return setmetatable(o, {
    __index = function(_, k)
      if k == 'isValid' then return function() return false end end
      if k == 'sendEvent' then return function() end end
      error('Object is not available: ' .. tostring(id), 2)
    end,
    __tostring = function() return 'object' .. tostring(id) .. ' (not available)' end,
  })
end

-- Every `mp.<name>` / `mpapi.<name>` a script reads (comments and strings ignored), for the
-- check against the bindings mwmp/luabindings.cpp actually registers. The runner's mp stub
-- answers ANY name with a no-op, so a typo or a binding that only a test build has was
-- invisible here and "attempt to call a nil value" in the engine.
function M.mpMembers(src)
  local toks, out = M.lex(src), {}
  for k = 1, #toks - 2 do
    local t = toks[k]
    if t.t == 'name' and (t.v == 'mp' or t.v == 'mpapi') and toks[k + 1].v == '.' and toks[k + 2].t == 'name'
      and not (toks[k - 1] and (toks[k - 1].v == '.' or toks[k - 1].v == ':')) then
      -- pcall(mp.x, ...) and `if mp.x then` / `mp.x and ...` probe for a binding on purpose.
      local guarded = (toks[k - 1] and toks[k - 1].v == '(' and toks[k - 2] and toks[k - 2].v == 'pcall')
        or (toks[k + 3] and (toks[k + 3].v == 'then' or toks[k + 3].v == 'and'))
      out[#out + 1] = { line = t.line, name = toks[k + 2].v, guarded = guarded or false }
    elseif t.t == 'name' and t.v == 'require' and toks[k + 1].v == '(' and toks[k + 2].v == 'openmw.mp'
      and toks[k + 3].v == ')' and toks[k + 4] and toks[k + 4].v == '.' then
      out[#out + 1] = { line = t.line, name = toks[k + 5].v }
    end
  end
  return out
end

-- The api["name"] bindings in mwmp/luabindings.cpp: all of them, and those only an
-- OMW_TEST_HOOKS engine has.
function M.mpBindings(cpp)
  local all, testOnly, inTest = {}, {}, false
  for l in (cpp .. '\n'):gmatch('([^\n]*)\n') do
    if l:match('^#ifdef OMW_TEST_HOOKS') then inTest = true
    elseif inTest and l:match('^#endif') then inTest = false end
    for nm in l:gmatch('api%["([%w_]+)"%]') do all[nm] = true; if inTest then testOnly[nm] = true end end
  end
  return all, testOnly
end

return M
