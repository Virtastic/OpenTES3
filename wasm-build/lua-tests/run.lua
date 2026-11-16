-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
-- Logic tests for the mp/ CLIENT scripts. Run with:
--   docker run --rm -v "$PWD:/repo" alpine:3 sh -c \
--     'apk add --no-cache lua5.1 >/dev/null && cd /repo && lua5.1 wasm-build/lua-tests/run.lua'
package.path = './openmw/files/data/?.lua;./wasm-build/lua-tests/?.lua;' .. package.path

local stubs = require('stubs')
-- OT3-278: THE CODE UNDER TEST RUNS IN THE ENGINE'S SANDBOX, NOT IN THIS FILE'S _G. Every
-- scripts.mp.* module and every dofile() of an mp script gets an environment holding only what
-- openmw/components/lua/luastate.cpp exposes (sandbox.lua), so `debug.traceback`, `io`,
-- `loadstring`, `os.getenv`, `math.pow`... fail here as they fail in the game. The TEST code
-- (this file) keeps the full Lua library.
local sandbox = require('sandbox')
-- Excerpts of mp code that a test runs with its own locals fall back to this, never to _G.
local SANDBOX_G = sandbox.env(_G)
do
  local MPDIR = './openmw/files/data/scripts/mp/'
  local function sandboxed(path, chunkname)
    local fn, err = loadfile(path)
    if not fn then error(err, 3) end
    setfenv(fn, sandbox.env(_G))
    return fn
  end
  table.insert(package.loaders, 2, function(name)
    local m = name:match('^scripts%.mp%.([%w_]+)$')
    if not m then return nil end
    local path = MPDIR .. m .. '.lua'
    local f = io.open(path); if not f then return nil end; f:close()
    return sandboxed(path)
  end)
  local rawDofile = dofile
  dofile = function(path)
    if type(path) == 'string' and path:find('/scripts/mp/', 1, true) then return sandboxed(path)() end
    return rawDofile(path)
  end
end
-- A Windows checkout (core.autocrlf) hands the source checks CRLF files; the checks look for
-- '\n'-delimited hunks. Normalise every read here so a check means the same on both hosts.
do
  local rawOpen = io.open
  io.open = function(path, mode)
    local f = rawOpen(path, mode)
    if not f or (mode and mode:find('w')) then return f end
    return setmetatable({}, { __index = function(_, k)
      if k == 'read' then return function(_, ...) local s = f:read(...); return type(s) == 'string' and s:gsub('\r\n', '\n') or s end end
      local v = f[k]; if type(v) == 'function' then return function(_, ...) return v(f, ...) end end; return v
    end })
  end
end
-- global.lua's text checks span the modules split out of it (OT3-238).
local function globalSrc()
  local MP = './openmw/files/data/scripts/mp/'
  return io.open(MP .. 'global.lua'):read('*a') .. '\n' .. io.open(MP .. 'avatars.lua'):read('*a')
end
local pass, fail = 0, 0
-- Every openmw.mp binding exists in browser and peer alike (DC5): the scripts call them
-- unguarded, so a hand-rolled mp mock answers any binding it does not name with a no-op.
local function mpStub(t) return setmetatable(t, { __index = function() return function() end end }) end

local function check(name, ok, detail)
  if ok then pass = pass + 1; print('  ok   ' .. name)
  else fail = fail + 1; print('  FAIL ' .. name .. (detail and ('  -- ' .. detail) or '')) end
end
-- OT3-278: guard.lua turns a throwing handler or tick into a log line, so `pcall(handler)` in a
-- test no longer sees the throw. Every such line printed outside a test that captures it on
-- purpose is collected here and fails the run at the end.
local guardLines = {}
do
  local rawPrint = print
  print = function(...)
    local parts = {}
    for i = 1, select('#', ...) do parts[i] = tostring((select(i, ...))) end
    local l = table.concat(parts, ' ')
    if l:find('^%[mp%] onUpdate tick %S+ failed: ') or l:find('^%[mp%] onFrame step %S+ failed: ')
      or l:find('^%[mp%] handler %S+ failed: ') or l:find('^%[mp%] entry %S+ failed: ') then
      guardLines[#guardLines + 1] = l
    end
    return rawPrint(...)
  end
end
local function fresh()
  for _, m in ipairs({ 'scripts.mp.net', 'scripts.mp.identity', 'scripts.mp.json', 'scripts.mp.outbox' }) do
    package.loaded[m] = nil
  end
end

-- ============================================================ net.lua: disconnect codes
-- A RESTART IS NOT A FAILURE. SHUTDOWN used to set the terminal Failed state, so every deploy
-- ejected every player into a modal they could only escape by reloading — and rolling restart,
-- built to prevent exactly that, could only have staggered the ejections.
print('net.lua — SessionDisconnect handling')
local function disconnectLeaves(code)
  fresh()
  local env = stubs.install({})
  local net = require('scripts.mp.net')
  local json = require('scripts.mp.json')
  net.onJson(json.encode({ t = 'SessionDisconnect', code = code, detail = 'test' }))
  return net.state, env
end

local st = disconnectLeaves('SHUTDOWN')
check('SHUTDOWN does not become the terminal Failed state', st ~= 'Failed', 'state=' .. tostring(st))
st = disconnectLeaves('SERVER_FULL')
check('SERVER_FULL is transient too', st ~= 'Failed', 'state=' .. tostring(st))

-- ...and the verdicts stay terminal. An auto-retry on these re-litigates a moderator's decision,
-- fights another live session, or hammers the server that just shed the client for flooding.
for _, code in ipairs({ 'BANNED', 'KICKED', 'SUPERSEDED', 'RATE', 'BAD_ENGINE', 'BAD_CONTENT' }) do
  st = disconnectLeaves(code)
  check(code .. ' stays terminal', st == 'Failed', 'state=' .. tostring(st))
end

-- The flag the page reads to say "the server is restarting" rather than "connection lost".
fresh()
local env = stubs.install({})
local net = require('scripts.mp.net')
local json = require('scripts.mp.json')
net.onJson(json.encode({ t = 'SessionDisconnect', code = 'SHUTDOWN', detail = 'server shutting down' }))
check('SHUTDOWN publishes serverRestarting for the page', env.calls.testSet['serverRestarting'] == '1')
check('a plain SHUTDOWN is not a recovering world', (env.calls.testSet['serverRecovering'] or '') == '')
-- OT3-278: refused because nothing simulates the world: still transient, flagged for the page,
-- and the first-dial grace is extended so a fresh joiner keeps redialling until it gets in.
fresh()
env = stubs.install({})
net = require('scripts.mp.net')
json = require('scripts.mp.json')
net.onJson(json.encode({ t = 'SessionDisconnect', code = 'SHUTDOWN', detail = 'the world is recovering', recovering = true }))
check('recovering SHUTDOWN stays transient', net.state ~= 'Failed', 'state=' .. tostring(net.state))
check('recovering SHUTDOWN publishes serverRecovering', env.calls.testSet['serverRecovering'] == '1')
do
  local f = assert(io.open('./openmw/files/data/scripts/mp/net.lua')):read('*a')
  check('recovering extends the first-dial grace (never-joined clients keep dialling)',
    f:find("if msg.recovering == true and not everJoined then\n            switchDeadline = core.getRealTime() + 60", 1, true) ~= nil)
end

-- ============================================================ net.lua: OT3-503 layer redirect
-- A layer is another copy of the world: the page reboots into the named /w/<layer> with a fresh
-- ticket. The REDIRECT close that follows is the move, not a failure, and nothing redials here.
print('net.lua — SessionRedirect (layers)')
do
  fresh()
  local env = stubs.install({ url = 'wss://play.example/w/vvardenfell' })
  local net = require('scripts.mp.net')
  local json = require('scripts.mp.json')
  net.onJson(json.encode({ t = 'SessionRedirect', wsPath = '/w/vvardenfell-l1', reason = 'test' }))
  local ask = env.calls.testSet['layerRedirect'] or ''
  check('a redirect asks the page to reboot into the named layer, same origin',
    ask:match('|wss://play%.example/w/vvardenfell%-l1$') ~= nil, 'layerRedirect=' .. ask)
  check('reconnects would go there too', env.calls.testSet['dialTarget'] == 'wss://play.example/w/vvardenfell-l1',
    tostring(env.calls.testSet['dialTarget']))
  net.onJson(json.encode({ t = 'SessionDisconnect', code = 'REDIRECT', detail = 'test' }))
  check('the REDIRECT close is not a failure', net.state ~= 'Failed', 'state=' .. tostring(net.state))
  local before = env.calls.connects
  net.onClose()
  net.tick()
  check('nothing redials: the page reboots us', env.calls.connects == before, 'connects ' .. before .. ' -> ' .. env.calls.connects)
end
do
  -- A path that is not /w/<id> (a host, a pattern) is never followed; the REDIRECT close then fails.
  fresh()
  local env = stubs.install({ url = 'wss://play.example/w/vvardenfell' })
  local net = require('scripts.mp.net')
  local json = require('scripts.mp.json')
  net.onJson(json.encode({ t = 'SessionRedirect', wsPath = '//evil.example/w/x', reason = 'test' }))
  check('a malformed redirect is ignored', env.calls.testSet['layerRedirect'] == nil)
  net.onJson(json.encode({ t = 'SessionDisconnect', code = 'REDIRECT', detail = 'test' }))
  check('and its close fails visibly', net.state == 'Failed', 'state=' .. tostring(net.state))
end

-- ============================================================ identity.lua: acquisition report
-- Closes the race that made drop conservation unenforceable: the inventory snapshot is a 2 s
-- diff, so pick-up-then-drop outruns the player's own declaration.
print('identity.lua — PlayerItemAcquired')
local function acquiredEvents(calls)
  local out = {}
  for _, c in ipairs(calls.events) do
    if c.name == 'PlayerItemAcquired' or c.name == 'mpItemAcquiredOut' then out[#out + 1] = c.body end
  end
  return out
end

fresh()
env = stubs.install({})
local identity = require('scripts.mp.identity')
env.setInventory({ { recordId = 'iron_dagger', count = 1 } })

-- THE GATE IS SHUT UNTIL WE KNOW WHAT THIS CHARACTER IS. Before a restore has applied or
-- chargen has finished, the engine's player is the raw TEMPLATE -- every attribute 30, every
-- skill 5, hand-to-hand 100 -- and broadcasting that made the server store it OVER the real
-- character. It never healed: the next restore re-applied the template doc and the client
-- reported it straight back. Reported as a Nord Barbarian whose stats were a flat 30 on relog.
identity.tick(0)
identity.tick(1.0)
check('nothing persistent is broadcast before the baseline is known',
  #acquiredEvents(env.calls) == 0,
  'the template would be stored over the real character, permanently')
-- ...the bars too (prod 1.7.13 "Control": an Orc due 57 health was saved at the template's 35).
local dynBefore = 0
for _, c in ipairs(env.calls.events) do if c.name == 'PlayerStatsDynamic' then dynBefore = dynBefore + 1 end end
check('no bars are broadcast before the baseline is known', dynBefore == 0, dynBefore .. ' PlayerStatsDynamic sent')

identity.markBaselineReady()   -- chargen finished (or the restore landed)
identity.tick(0)   -- first pass SEEDS the baseline
check('the first scan reports nothing', #acquiredEvents(env.calls) == 0,
  'reporting an existing inventory as freshly acquired would credit it twice')

env.setInventory({ { recordId = 'iron_dagger', count = 1 }, { recordId = 'gold_001', count = 25 } })
identity.tick(1.0) -- past ACQUIRE_INTERVAL
local got = acquiredEvents(env.calls)
check('a gain is reported', #got == 1 and got[1].id == 'gold_001' and got[1].n == 25,
  '#got=' .. #got)
-- s153 (#154): through global's record registry, never raw on the wire -- a just-made item's
-- LOCAL id in the server's credit ledger was folded into the doc beside its net id, and the
-- relog granted it twice.
local direct = 0
for _, c in ipairs(env.calls.events) do if c.name == 'PlayerItemAcquired' then direct = direct + 1 end end
check('a gain goes through global for its net id (mpItemAcquiredOut), never raw', direct == 0 and got[1] ~= nil,
  direct .. ' raw PlayerItemAcquired sent')

-- Only increases. A decrease is a drop, a sale or a use, and the server learns those from the
-- snapshot — reporting them here would credit the player for losing things.
env.setInventory({ { recordId = 'iron_dagger', count = 1 } })
identity.tick(2.0)
check('a loss is not reported as an acquisition', #acquiredEvents(env.calls) == 1,
  '#got=' .. #acquiredEvents(env.calls))

-- A rejoin must re-seed, or the whole restored inventory reads as newly acquired.
identity.reset()
env.setInventory({ { recordId = 'ebony_shield', count = 1 } })
identity.tick(3.0)
check('reset re-seeds rather than reporting the restored inventory',
  #acquiredEvents(env.calls) == 1, '#got=' .. #acquiredEvents(env.calls))

-- s153 #175: the server clears its credit ledger on each declaration and folds what is left
-- into the doc at logout. A gain credited AFTER the declaration that already counted it was
-- granted twice on relog. The credit must precede the declaration that first carries the item,
-- even when the acquire pass is not due in that frame.
print('identity.lua — a gain is credited before the declaration that carries it')
local function creditBeforeDeclaration(id)
  local credit, decl
  for i, c in ipairs(env.calls.events) do
    if c.name == 'mpItemAcquiredOut' and c.body.id == id and not credit then credit = i end
    if c.name == 'mpInventoryOut' and not decl then
      for _, e in ipairs(c.body.items or {}) do if e.id == id then decl = i end end
    end
  end
  return credit ~= nil and decl ~= nil and credit < decl, tostring(credit) .. ' vs ' .. tostring(decl)
end
identity.markBaselineReady() -- the reset above shut the gate
identity.tick(9.0)   -- seeds the acquire baseline; declares (inventory next due 11.0)
identity.tick(10.9)  -- acquire pass only (next due 11.15)
env.setInventory({ { recordId = 'ebony_shield', count = 1 }, { recordId = 'Generated:0x0', count = 1 } })
identity.tick(11.0)  -- declaration due, acquire not
identity.tick(11.2)
local okOrder, why = creditBeforeDeclaration('Generated:0x0')
check('the credit precedes the declaration (else the logout fold doubles it)', okOrder, why)

-- OT3-666 (s428, release sweep on fa334381): the server keeps every credit until the next
-- declaration and folds what is left into the record at logout. The declaration went out only
-- when the pack's fingerprint had changed, and a potion gained and drunk between two
-- declarations leaves the pack as declared: nothing was sent, the credit stayed, and the bottle
-- was back after the relog with its effect running. Every credit is now followed by a
-- declaration, at once when the credited count has already gone down again.
print('identity.lua — a gain used up before the next declaration is still declared (OT3-666)')
do
  fresh()
  env = stubs.install({})
  local id666 = require('scripts.mp.identity')
  local PACK = { { recordId = 'gold_001', count = 30 } }
  local BRANDY = 'p_vintagecomberrybrandy1'
  local function declarations()
    local out = {}
    for i, c in ipairs(env.calls.events) do if c.name == 'mpInventoryOut' then out[#out + 1] = { at = i, body = c.body } end end
    return out
  end
  local function credits()
    local out = {}
    for i, c in ipairs(env.calls.events) do if c.name == 'mpItemAcquiredOut' then out[#out + 1] = { at = i, body = c.body } end end
    return out
  end
  local function holds(decl, rec)
    for _, e in ipairs(decl.body.items or {}) do if e.id == rec then return true end end
    return false
  end
  env.setInventory(PACK)
  id666.markBaselineReady()
  id666.tick(100.0) -- seeds the baseline; the first declaration (next due 102.0)
  local d0 = #declarations()
  check('the pack is declared once at the start', d0 == 1, d0 .. ' declarations')
  id666.tick(100.5)
  id666.tick(102.1)
  check('an unchanged pack with no credit outstanding is not declared again', #declarations() == d0, #declarations() .. ' declarations')

  -- Gained at 102.3, drunk at 102.4: both inside one declaration interval (next due 104.1).
  env.setInventory({ PACK[1], { recordId = BRANDY, count = 1 } })
  id666.tick(102.4)
  local cr = credits()
  check('the gain is credited', #cr == 1 and cr[1].body.id == BRANDY and cr[1].body.n == 1, #cr .. ' credits')
  check('...and not declared yet (the 2 s beat)', #declarations() == d0)
  env.setInventory(PACK) -- drunk: the pack reads exactly as last declared
  id666.tick(102.7) -- the next acquisition pass sees the credited count go down
  local ds = declarations()
  check('a credited item used up before any declaration is declared at once, not at the 2 s beat',
    #ds == d0 + 1, #ds .. ' declarations by 102.7 (the next beat is 104.1)')
  check('...by a declaration without it, after its credit', ds[#ds] and not holds(ds[#ds], BRANDY) and ds[#ds].at > cr[1].at)
  id666.tick(103.0)
  id666.tick(104.2)
  id666.tick(106.3)
  check('...once: the credit is answered, an unchanged pack is silent again', #declarations() == d0 + 1, #declarations() .. ' declarations')

  -- Gained and KEPT: declared at the ordinary beat, once, with the item (nothing extra).
  local dk = #declarations()
  env.setInventory({ PACK[1], { recordId = BRANDY, count = 1 } })
  id666.tick(106.6)
  check('a gain that is kept is not declared early', #declarations() == dk)
  id666.tick(108.4)
  ds = declarations()
  check('...and is declared once at the beat, with the item', #ds == dk + 1 and holds(ds[#ds], BRANDY))
  id666.tick(110.5)
  check('...and not again', #declarations() == dk + 1)

  -- Two gained, one drunk inside the interval: declared at once with the one that is left.
  env.setInventory({ PACK[1], { recordId = BRANDY, count = 3 } })
  id666.tick(110.8)
  env.setInventory({ PACK[1], { recordId = BRANDY, count = 2 } })
  id666.tick(111.1)
  ds = declarations()
  local n
  for _, e in ipairs(ds[#ds].body.items or {}) do if e.id == BRANDY then n = e.n end end
  check('two gained, one used up at once: declared at once with what is left', #ds == dk + 2 and n == 2, #ds .. ' declarations, n=' .. tostring(n))

  -- A reset (disconnect) forgets the outstanding credit with the rest of the diff state.
  env.setInventory({ PACK[1], { recordId = BRANDY, count = 5 } })
  id666.tick(111.4)
  id666.reset()
  id666.markBaselineReady()
  env.setInventory(PACK)
  local dr = #declarations()
  id666.tick(120.0) -- the new session's first declaration
  id666.tick(120.3)
  id666.tick(122.1)
  check('after a reset only the session\'s first declaration goes out', #declarations() == dr + 1, (#declarations() - dr) .. ' declarations')
end

-- An active effect is judged against the book and the inventory (#359), so it waits behind the
-- same gate: a chargen cast / Fargoth's ring used in the census office went out first, was
-- refused as active_spell_unknown on prod, and the diff cache never sent it again.
print('identity.lua — active effects wait for the baseline, then follow the inventory')
fresh()
env = stubs.install({})
identity = require('scripts.mp.identity')
env.setInventory({ { recordId = 'ring_keley', count = 1 } })
env.setActive({ { id = 'ring_keley', activeSpellId = 7, temporary = true,
  effects = { { index = 0, magnitudeThisFrame = 5, minMagnitude = 5 } } } })
local function firstOf(name)
  for i, c in ipairs(env.calls.events) do if c.name == name then return i end end
end
identity.tick(0)
identity.tick(1.0)
check('no active effect goes out before the baseline', firstOf('mpActiveSpellsOut') == nil)
identity.markBaselineReady()
identity.tick(2.0)
local inv, act = firstOf('mpInventoryOut'), firstOf('mpActiveSpellsOut')
check('the running effect goes out once the gate opens, after the inventory that sources it',
  inv ~= nil and act ~= nil and inv < act, tostring(inv) .. ' vs ' .. tostring(act))

-- THE RESTORED EQUIPMENT REACHES THE SERVER (prod 2026-10-22, Addamasartus): the boot
-- template's outfit went out before the record landed, then the restore equipped the real set
-- and only REMEMBERED it as sent -- the server and the avatar kept the template, no weapon.
print('identity.lua — the restored equipment is sent, not assumed')
fresh()
env = stubs.install({})
do
  local eq = { [8] = { recordId = 'common_shirt_01' } }
  local A = package.loaded['openmw.types'].Actor
  A.getEquipment = function() return eq end
  A.setEquipment = function(_, slots) eq = {}; for k, id in pairs(slots) do eq[k] = { recordId = id } end end
  identity = require('scripts.mp.identity')
  env.setInventory({ { recordId = 'iron mace', count = 1 } })
  identity.tick(0)
  pcall(identity.applyRecord, { equipment = { ['16'] = 'iron mace' } })
  identity.equipRetryTick(1)
  identity.tick(2); identity.tick(3)
  local lastSent
  for _, c in ipairs(env.calls.events) do if c.name == 'mpEquipmentOut' then lastSent = c.body end end
  check('the last equipment sent is the restored set, with the weapon',
    lastSent ~= nil and lastSent.slots and lastSent.slots[16] == 'iron mace',
    lastSent and lastSent.slots and tostring(lastSent.slots[16]) or 'nothing sent')
end

-- ------------------------------------------------------------ identity.lua: a heal sticks
-- While the peer reports our bars, a potion raises the local bar between two reports and the
-- next report puts it back; the 4 Hz diff seldom saw it. The per-frame gain is claimed on
-- top of the peer's last word instead.
print('identity.lua — client heal claimed over the peer report')
local function dynEvents(calls)
  local out = {}
  for _, c in ipairs(calls.events) do
    if c.name == 'PlayerStatsDynamic' then out[#out + 1] = c.body end
  end
  return out
end
fresh()
env = stubs.install({})
identity = require('scripts.mp.identity')
identity.markBaselineReady()
env.dyn.health.current = 60
identity.notePeerBars(60)      -- the peer says 60/100
identity.tick(0)               -- seeds: 60
local n0 = #dynEvents(env.calls)
env.dyn.health.current = 75    -- frame: the potion ticked (+15)
identity.tick(0.05)
identity.notePeerBars(60)      -- the peer's next report resets the bar...
env.dyn.health.current = 60
identity.tick(0.10)
env.dyn.health.current = 62    -- ...and the potion keeps ticking (+2)
identity.tick(0.30)            -- past the 0.25 s diff
local got = dynEvents(env.calls)
check('the heal is claimed as peer + local gain, not the reset bar',
  #got == n0 + 1 and got[#got].hp.c == 77, 'events=' .. #got .. ' hp=' .. tostring(got[#got] and got[#got].hp.c))
identity.notePeerBars(40)      -- the peer hurts us: a report LOWER than local
env.dyn.health.current = 40
identity.tick(0.60)
got = dynEvents(env.calls)
check('a peer-authored drop is neither re-claimed nor echoed', #got == n0 + 1, 'events=' .. #got)
identity.notePeerBars(nil, 50, nil) -- the peer says magicka 50/50
env.dyn.magicka.current = 50
identity.tick(0.90)
env.dyn.magicka.current = 30       -- frame: we cast (-20)
identity.tick(0.95)
identity.notePeerBars(nil, 50, nil) -- the avatar never cast: its report refills the bar
env.dyn.magicka.current = 50
identity.tick(1.20)
got = dynEvents(env.calls)
check('the cost of a cast survives the refill from the avatar', got[#got].mp.c == 30, 'mp=' .. tostring(got[#got].mp.c))
identity.notePeerBars(40, nil, nil)
env.dyn.health.current = 40
identity.tick(1.50)                -- settle: base said = 100
local n1 = #dynEvents(env.calls)
env.dyn.health.base = 110          -- level-up: the maximum rises, current does not
identity.tick(1.80)
got = dynEvents(env.calls)
check('a raised maximum is claimed even with no change in current', #got == n1 + 1 and got[#got].hp and got[#got].hp.b == 110,
  'events=' .. #got .. ' b=' .. tostring(got[#got] and got[#got].hp and got[#got].hp.b))

-- ==================================================== social.lua: refusal text for the player
-- SocialResult carries a WIRE CODE. It was rendered straight into the UI, so a refused op
-- said things like "InviteSend: blocked" and a successful one said "InviteSend: ok".
--
-- These tables are pure Lua with no engine dependency, so unlike the rest of social.lua they can
-- be lifted out and actually EXECUTED rather than pattern-matched.
print('social.lua -- SocialResult is rendered in English')
do
  local f = io.open('./openmw/files/data/scripts/mp/social.lua')
  local src = f:read('*a'):gsub('\r\n', '\n'); f:close() -- a Windows checkout (autocrlf) hands back CRLF
  local chunk = src:match('(local SOCIAL_FAIL = .-\nend\n)')
  check('the message tables were found', chunk ~= nil)
  local socialText
  if chunk then
    socialText = assert((loadstring or load)(chunk .. '\nreturn socialText'))()
  end
  check('socialText loaded', type(socialText) == 'function')
  if type(socialText) == 'function' then
    -- No raw wire code reaches the player for any documented failure.
    for _, code in ipairs({ 'no_such_player', 'blocked', 'already_friends', 'self',
                            'too_many_requests', 'no_request', 'not_online', 'private' }) do
      local t = socialText('InviteAccept', false, code)
      check('"' .. code .. '" reads as a sentence', not t:find(code, 1, true), t)
    end
    -- Success is a sentence too. The old one was "InviteSend: ok".
    check('a sent invite says so', socialText('InviteSend', true, 'ok') == 'Invitation sent.',
      socialText('InviteSend', true, 'ok'))
    -- A friend request that crosses one already waiting completes on the spot.
    check('a crossed friend request says you are friends',
      socialText('FriendRequest', true, 'accepted') == 'You are now friends.',
      socialText('FriendRequest', true, 'accepted'))
    check('an ordinary friend request says it was sent',
      socialText('FriendRequest', true, 'sent') == 'Friend request sent.',
      socialText('FriendRequest', true, 'sent'))
    -- An unknown future code must still return text rather than nil-crashing the handler.
    check('an unknown code still returns text', type(socialText('X', false, 'nope')) == 'string')
  end
  -- The tables existing proves nothing if the handler still formats its own string. Pin the
  -- WIRING as well as the text, or this whole section can pass over dead code.
  local handler = src:match('MP_SocialResult = function%(data%)(.-)mp%.set')
  check('MP_SocialResult calls socialText', handler ~= nil and handler:find('socialText(', 1, true) ~= nil,
    'the handler is still building its own message')
end

-- ===================================================== combat.lua: a swing must not vanish
-- puppet.lua's onHit interceptor returns false and cancels the ENTIRE local damage chain
-- before this code runs. So anything that declines to forward here does not lose a message,
-- it loses the SWING: no damage, no miss, no sound. The player attacks and the game says
-- nothing at all.
--
-- This used to `return` whenever it had no epoch for the victim's cell — a condition the
-- server had already stopped caring about. server/src/core/combat.ts validates the epoch only
-- `if (target.epoch !== undefined)` and proves presence by proximity, and its own test
-- ("non-holder may omit epoch; proximity is the presence proof") pins that. The attacker is
-- USUALLY a non-holder, so this fired in ordinary play.
print('combat.lua -- an attack is always forwarded when it can be addressed')
do
  local env = stubs.install({})
  local combat = dofile('./openmw/files/data/scripts/mp/combat.lua')
  local cell, epoch = '0,0', nil
  combat.init({
    playerFn = function() return { id = 'me' } end,
    ownIdFn = function() return 1 end,
    ownCellKeyFn = function() return cell end,
    puppetObjOf = function() return nil end,
    epochOf = function() return epoch end,
    isHolderOf = function() return false end,
    cellKeyOfObj = function() return cell end,
    isPvpEnabled = function() return true end,
  })
  local victim = { isValid = function() return true end }
  local function lastHit()
    for i = #env.calls.events, 1, -1 do
      if env.calls.events[i].name == 'CombatHit' then return env.calls.events[i].body end
    end
    return nil
  end

  -- Phase 4C closed form: a REAL client swing is NEVER forwarded -- the peer's avatar
  -- resolves every melee natively. Only a TEST-hook swing (mpTest) rides the relay, which
  -- is what keeps s51/s58 as its regression guard. This also closes the mid-handoff double
  -- damage: there is no window where a real swing both forwards AND the avatar hits.
  epoch = nil
  local n0 = #env.calls.events
  combat.onPuppetHit({ victim = victim, damage = { health = 7 }, successful = true })
  check('a real swing is NOT forwarded (the peer avatar computes melee)',
    #env.calls.events == n0, 'a real client swing must be cancel-only in the one-peer model')

  -- The test hook still travels, and carries the cell so the server can route it. With no
  -- epoch yet it omits it rather than inventing one (the server proves presence by proximity).
  combat.onPuppetHit({ victim = victim, damage = { health = 7 }, successful = true, mpTest = true })
  local sent = lastHit()
  check('a test-hook swing (mpTest) is forwarded', sent ~= nil,
    'the relay must still carry mpTest hits for s51/s58')
  if sent then
    check('it carries the cell so the server can route it', sent.target.cellKey == cell)
    check('and omits the epoch rather than inventing one', sent.target.epoch == nil,
      'quoting an epoch we never received is the one thing the server rejects')
  end

  -- A known epoch travels on the test hook: that is what stops a mid-handoff hit landing on
  -- the wrong simulator.
  epoch = 42
  combat.onPuppetHit({ victim = victim, damage = { health = 7 }, successful = true, mpTest = true })
  local sent2 = lastHit()
  check('a known epoch is quoted', sent2 ~= nil and sent2.target.epoch == 42,
    tostring(sent2 and sent2.target.epoch))

  -- A test-hook MISS is a real outcome and must reach the victim too, or it plays on nobody.
  epoch = nil
  local before = #env.calls.events
  combat.onPuppetHit({ victim = victim, damage = {}, successful = false, mpTest = true })
  check('a test-hook MISS is forwarded as well as a hit', #env.calls.events > before)
  check('and is not silently promoted to a hit', lastHit().successful == false)

  -- Genuinely unaddressable even for a test hook: no cell, nothing the server could route on.
  cell = nil
  local n = #env.calls.events
  combat.onPuppetHit({ victim = victim, damage = { health = 7 }, successful = true, mpTest = true })
  check('a victim with no cell is still not sent', #env.calls.events == n)
end

-- ===================================================== combat.lua: magic hits, per effect
-- Backlog 249/250/251/254: the veto and the application are per EFFECT of the record, the
-- spell id crosses as a net id, a scroll's item id resolves through its enchantment, and a
-- reflection is not reflected again.
print('combat.lua -- a spell hit names which effects, and the owner applies only those')
do
  local env = stubs.install({})
  local core = require('openmw.core')
  local types = require('openmw.types')
  core.magic.spells.records['fire_bite'] = { id = 'fire_bite', effects = { { id = 'firedamage' }, { id = 'restorehealth' } } }
  core.magic.enchantments.records['sc_ench'] = { id = 'sc_ench', effects = { { id = 'firedamage' } } }
  types.Book = { record = function(id) return id == 'sc_fireball' and { enchant = 'sc_ench' } or nil end }
  local added = nil
  types.Actor.activeSpells = function() return { add = function(_, o) added = o end } end
  package.loaded['scripts.mp.world'] = nil
  local combat = dofile('./openmw/files/data/scripts/mp/combat.lua')
  local pvp = true
  combat.init({
    playerFn = function() return { id = 'me' } end,
    ownIdFn = function() return 1 end,
    puppetObjOf = function() return nil end,
    epochOf = function() return nil end,
    isHolderOf = function() return true end,
    cellKeyOfObj = function() return '0,0' end,
    isPvpEnabled = function() return pvp end,
  })
  local function lastSpell()
    for i = #env.calls.events, 1, -1 do
      if env.calls.events[i].name == 'CombatSpellHit' then return env.calls.events[i].body end
    end
    return nil
  end
  local mixed = { { id = 'firedamage', magnitude = 5, duration = 0, index = 0, beneficial = false },
                  { id = 'restorehealth', magnitude = 5, duration = 0, index = 1, beneficial = true } }
  combat.onPuppetSpellHit({ playerId = 2, effects = mixed, spellId = 'fire_bite', beneficial = false, ignoreReflect = true })
  local sent = lastSpell()
  check('the indexes that hit travel with the cast (250)',
    sent ~= nil and #sent.indexes == 2 and sent.indexes[1] == 0 and sent.indexes[2] == 1)
  check('and so does the reflect word (254)', sent ~= nil and sent.ignoreReflect == true)
  check('a mixed cast is not beneficial (249)', sent ~= nil and sent.beneficial == false)

  pvp = false
  local n0 = #env.calls.events
  combat.onPuppetSpellHit({ playerId = 2, effects = mixed, spellId = 'fire_bite', beneficial = false })
  sent = lastSpell()
  check('PvP off keeps the heal and drops the burn, not the whole cast (249)',
    #env.calls.events > n0 and sent.beneficial == true and #sent.indexes == 1 and sent.indexes[1] == 1
    and #sent.effects == 1 and sent.effects[1].id == 'restorehealth', tostring(sent and #sent.effects))
  n0 = #env.calls.events
  combat.onPuppetSpellHit({ playerId = 2, effects = { mixed[1] }, spellId = 'fire_bite', beneficial = false })
  check('an all-harmful cast at a player is vetoed under PvP off', #env.calls.events == n0)
  pvp = true

  -- Receive: only the named indexes, the record found through the item's enchantment.
  local me = { isValid = function() return true end }
  combat.init({
    playerFn = function() return me end, ownIdFn = function() return 1 end,
    puppetObjOf = function() return nil end, epochOf = function() return nil end,
    isHolderOf = function() return true end, cellKeyOfObj = function() return '0,0' end,
    isPvpEnabled = function() return true end,
  })
  added = nil
  combat.handlers.MP_CombatSpellHit({ target = { playerId = 1 }, spellId = 'fire_bite', indexes = { 1 }, ignoreReflect = true })
  check('the owner applies only the indexes that hit (250)',
    added ~= nil and #added.effects == 1 and added.effects[1] == 1 and added.id == 'fire_bite')
  check('and does not reflect a reflection (254)', added ~= nil and added.ignoreReflect == true)
  added = nil
  combat.handlers.MP_CombatSpellHit({ target = { playerId = 1 }, spellId = 'fire_bite' })
  check('no indexes = the whole record, as before', added ~= nil and #added.effects == 2 and added.ignoreReflect == false)
  added = nil
  combat.handlers.MP_CombatSpellHit({ target = { playerId = 1 }, spellId = 'fire_bite', indexes = { 7 } })
  check('an index past the record applies nothing', added == nil)
  added = nil
  combat.handlers.MP_CombatSpellHit({ target = { playerId = 1 }, spellId = 'sc_fireball' })
  check('a scroll resolves through its enchantment, by the item id (251)',
    added ~= nil and added.id == 'sc_fireball' and #added.effects == 1, tostring(added and added.id))
  local cb = io.open('./openmw/files/data/scripts/mp/combat.lua'):read('*a')
  check('the spell id crosses as a net id both ways (251)',
    cb:find('spellId = worldmp.toNet(data.spellId or effects[1].id)', 1, true) ~= nil
    and cb:find('local spellId = worldmp.toLocal(data.spellId)', 1, true) ~= nil)
  local pp = io.open('./openmw/files/data/scripts/mp/puppet.lua'):read('*a')
  check('puppet.lua words the cast beneficial only when EVERY hit is (249)',
    pp:find('if h.beneficial ~= true then beneficial = false end', 1, true) ~= nil)
  check('puppet.lua never forwards the actor\'s own ability/disease/blight/curse as a hit',
    pp:find("{ 'Ability', 'Disease', 'Blight', 'Curse' }", 1, true) ~= nil
    and pp:find('if not passiveSpell(h.spellId) then', 1, true) ~= nil
    and pp:find('if #effects == 0 then return end', 1, true) ~= nil)
  -- OT3-339: the player's blow on an NPC puppet reaches its client-class script (OnPCHitMe,
  -- HitOnMe <weapon>): the ammo first, else the weapon, as the engine's own onHit does.
  check('puppet.lua notes the player\'s blow for a client-class script (OT3-339)',
    pp:find("pcall(mp.notePcHit, self.object, attack.ammo or (weapon and weapon.recordId) or nil, attack.successful == true)", 1, true) ~= nil
    and pp:find('if not playerId and attack.attacker and types.Player.objectIsInstance(attack.attacker) then', 1, true) ~= nil)
  types.Book = nil
end

-- ===================================================== combat.lua: a friend's shot flies (OT3-517)
-- Our launches go out as CombatProjectile with net ids, at most the server's bucket; a friend's
-- comes in by fromId and flies from THEIR puppet through the cosmetic binding only. Never the
-- body's casterId, never a sim peer, never a malformed or far-off shot.
print('combat.lua -- our shots go out, a friend\'s shot flies cosmetic from their puppet (OT3-517)')
do
  local env = stubs.install({})
  package.loaded['scripts.mp.world'] = nil
  local launches = {}
  env.mp.takeProjectileLaunches = function() local l = launches; launches = {}; return l end
  local flown = {}
  env.mp.launchCosmeticProjectile = function(obj, kind, id, x, y, z, dx, dy, dz, speed)
    flown[#flown + 1] = { obj = obj, kind = kind, id = id, x = x, dx = dx, speed = speed }
    return true
  end
  local combat = dofile('./openmw/files/data/scripts/mp/combat.lua')
  local friend = { isValid = function() return true end, position = { x = 100, y = 0, z = 0 } }
  local other = { isValid = function() return true end, position = { x = 0, y = 0, z = 0 } }
  combat.init({
    playerFn = function() return { id = 'me' } end,
    ownIdFn = function() return 7 end,
    puppetObjOf = function(id) if id == 2 then return friend elseif id == 3 then return other end return nil end,
    epochOf = function() return nil end, isHolderOf = function() return false end,
    cellKeyOfObj = function() return '0,0' end, isPvpEnabled = function() return false end,
  })
  local function sent()
    local out = {}
    for _, e in ipairs(env.calls.events) do if e.name == 'CombatProjectile' then out[#out + 1] = e.body end end
    return out
  end
  launches = {
    { kind = 'arrow', id = 'iron arrow', x = 1, y = 2, z = 3, dx = 0, dy = 1, dz = 0, speed = 2500 },
    { kind = 'magic', id = 'fireball', x = 1, y = 2, z = 3, dx = 1, dy = 0, dz = 0, speed = 1 },
    { kind = 'banana', id = 'x', x = 1, y = 2, z = 3, dx = 1, dy = 0, dz = 0, speed = 1 },
  }
  combat.pollLaunches(0)
  local out = sent()
  check('our arrow and our spell bolt go out; an unknown kind does not', #out == 2, tostring(#out))
  check('the arrow names its record and the bolt its spell, with our id',
    out[1] and out[1].recordId == 'iron arrow' and out[1].spellId == nil and out[1].casterId == 7
    and out[2] and out[2].spellId == 'fireball' and out[2].recordId == nil
    and out[1].from.y == 2 and out[1].dir.y == 1 and out[1].speed == 2500)
  env.calls.events = {}
  for i = 1, 20 do launches[i] = { kind = 'arrow', id = 'iron arrow', x = 0, y = 0, z = 0, dx = 0, dy = 1, dz = 0, speed = 1 } end
  combat.pollLaunches(0)
  check('a burst past the bucket is not sent (it would only be dropped)', #sent() == 6, tostring(#sent()))
  env.calls.events = {}
  launches = { { kind = 'arrow', id = 'iron arrow', x = 0, y = 0, z = 0, dx = 0, dy = 1, dz = 0, speed = 1 } }
  combat.pollLaunches(1)
  check('and the bucket refills with time', #sent() == 1)

  local shot = { kind = 'arrow', recordId = 'iron arrow', from = { x = 120, y = 0, z = 0 },
    dir = { x = 0, y = 1, z = 0 }, speed = 2500, casterId = 3, fromId = 2 }
  combat.handlers.MP_CombatProjectile(shot)
  check('a friend\'s arrow flies from THEIR puppet (fromId), not the body\'s casterId',
    #flown == 1 and flown[1].obj == friend and flown[1].kind == 'arrow' and flown[1].id == 'iron arrow'
    and flown[1].speed == 2500, tostring(#flown))
  check('the page mirrors count what was sent and flown (projSent / projFlown)',
    env.calls.testSet.projSent == '9' and env.calls.testSet.projFlown == '1'
    and env.calls.testSet.projFlownLast == 'arrow:iron arrow:2', tostring(env.calls.testSet.projSent))
  local function rejected(label, mut)
    local b = {}
    for k, v in pairs(shot) do b[k] = v end
    mut(b)
    local n = #flown
    combat.handlers.MP_CombatProjectile(b)
    check(label, #flown == n)
  end
  rejected('an unknown shooter flies nothing', function(b) b.fromId = 99 end)
  rejected('a shot from far off the shooter flies nothing', function(b) b.from = { x = 5000, y = 0, z = 0 } end)
  rejected('a non-finite direction flies nothing', function(b) b.dir = { x = 0 / 0, y = 1, z = 0 } end)
  rejected('an absurd speed flies nothing', function(b) b.speed = 1e9 end)
  rejected('a magic shot without its spell flies nothing', function(b) b.kind = 'magic' end)
  rejected('an over-long id flies nothing', function(b) b.recordId = string.rep('a', 65) end)
  rejected('an unknown kind flies nothing', function(b) b.kind = 'banana' end)
  local n = #flown
  combat.handlers.MP_CombatProjectile({ kind = 'magic', spellId = 'fireball', from = shot.from, dir = shot.dir,
    speed = 1, fromId = 2 })
  check('a friend\'s spell bolt flies too', #flown == n + 1 and flown[#flown].kind == 'magic' and flown[#flown].id == 'fireball')
  n = #flown
  for _ = 1, 20 do combat.handlers.MP_CombatProjectile(shot) end
  check('a flood from one shooter is capped on the receiving side too', #flown - n < 20, tostring(#flown - n))
  env.mp.isSystem = function() return true end
  n = #flown
  env.advance(10)
  combat.handlers.MP_CombatProjectile(shot)
  check('the sim peer never flies one', #flown == n)

  -- THE SAFETY PROPERTY lives in C++: pin that a cosmetic shot never reaches the hit path.
  local pm = io.open('./openmw/apps/openmw/mwworld/projectilemanager.cpp'):read('*a')
  local hitAt = pm:find('MWMechanics::projectileHit(\n', 1, true) or pm:find('MWMechanics::projectileHit(', pm:find('void ProjectileManager::processHits', 1, true), true)
  local guardP = pm:find('if (projectileState.mCosmetic)\n', pm:find('void ProjectileManager::processHits', 1, true), true)
  local inflictAt = pm:find('cast.inflict(target', 1, true)
  local guardM = pm:find('if (magicBoltState.mCosmetic)\n', pm:find('void ProjectileManager::processHits', 1, true), true)
  check('processHits leaves a cosmetic arrow before projectileHit',
    guardP ~= nil and hitAt ~= nil and guardP < hitAt)
  check('and a cosmetic bolt before CastSpell::inflict', guardM ~= nil and inflictAt ~= nil and guardM < inflictAt)
  check('cosmetic shots are never saved',
    pm:find('if (projectile.mCosmetic)', 1, true) ~= nil and pm:find('if (bolt.mCosmetic)', 1, true) ~= nil)
  check('only the local player\'s launches are noted, and only on a client',
    select(2, pm:gsub('if %(MWMP::isClient%(%) && [a-z]+ == MWMechanics::getPlayer%(%)%)', '')) == 2)
  local lb = io.open('./openmw/apps/openmw/mwmp/luabindings.cpp'):read('*a')
  check('the binding flies from player puppets only, on a client only',
    lb:find('|| !isPlayerPuppet(ptr.getCellRef().getRefNum()))\n                return false;\n            for (const float v', 1, true) ~= nil)
  local g = globalSrc()
  check('global.lua drains our launches every Joined frame', g:find('combat.pollLaunches(now)', 1, true) ~= nil)
  package.loaded['scripts.mp.world'] = nil
end

-- ====================================== global.lua: a restore lands once on a ruled body
-- Backlog 248: the bar channel already carries what a Restore Health / Magicka or a Damage
-- Magicka did; mirroring the effect as well landed it twice.
print('global.lua -- restore/damage H/M effects are not mirrored (the bars carry them)')
do
  local g = globalSrc()
  local bc = g:match('local BAR_CARRIED_EFFECT = (%b{})')
  check('global.lua BAR_CARRIED_EFFECT drops restorehealth, restoremagicka and damagemagicka only',
    bc ~= nil and bc:find('restorehealth = true', 1, true) ~= nil and bc:find('restoremagicka = true', 1, true) ~= nil
    and bc:find('damagemagicka = true', 1, true) ~= nil and bc:find('fatigue', 1, true) == nil
    and bc:find('damagehealth', 1, true) == nil, tostring(bc))
  check('applied on both mirrors: MP_AvatarActiveSpells (peer) and MP_SelfActiveSpells (owner)',
    g:find('if localId then effects = av.withoutBarCarried(localId, effects) end', 1, true) ~= nil
    and g:find('local effects = localId and av.withoutBarCarried(localId, sp.effects or {}) or {}', 1, true) ~= nil)
  -- The helper itself, run: the record's restore index goes, the rest stay.
  local src = g:match('(local function magicRecordOf.-\nend)') .. '\n'
    .. g:match('(local BAR_CARRIED_EFFECT = .-local function withoutBarCarried.-\nend)')
    .. '\nreturn withoutBarCarried'
  stubs.install({})
  local core = require('openmw.core')
  core.magic.spells.records['heal_and_light'] = { effects = { { id = 'restorehealth' }, { id = 'light' }, { id = 'restorefatigue' } } }
  local f, lerr = loadstring(src)
  check('the helper loads on its own', f ~= nil, tostring(lerr))
  if f then
    local env = setmetatable({ core = core, ipairs = ipairs, pcall = pcall, types = require('openmw.types') }, { __index = SANDBOX_G })
    setfenv(f, env)
    local without = f()
    local kept = without('heal_and_light', { 0, 1, 2 })
    check('the restore index is dropped, light and fatigue stay', #kept == 2 and kept[1] == 1 and kept[2] == 2)
    local unknown = without('no_such_record', { 0, 1 })
    check('an unknown record is left alone', #unknown == 2)
  end
end

-- ============================================ every server->client event reaches a handler
-- A server->client event with no `MP_<name>` handler is not an error anywhere: it arrives,
-- matches nothing, and is dropped in silence. The server half looks complete and tested while
-- the feature is simply dead. Two were found exactly this way, by diffing every `sendEvent` in
-- server/src against every handler in scripts/mp.
print('client -- server events that must not be dropped on the floor')
do
  local g = globalSrc()
  local s = io.open('./openmw/files/data/scripts/mp/social.lua'):read('*a')
  -- WorldTimeRefused: m7.ts refuses a Rest under [rules] timeSkip and says so on purpose --
  -- "a Rest that silently does nothing gets pressed again and then reported as a bug".
  check('global.lua forwards MP_WorldTimeRefused',
    g:find('MP_WorldTimeRefused', 1, true) ~= nil,
    'a refused Rest is silent again')
  -- Backlog 359: the same record from the same owner never stacks on the avatar (eight adds
  -- of one Fortify Health custom spell were eight times the effect); distinct records still do.
  check('global.lua MP_AvatarActiveSpells stacks only distinct records per owner',
    g:find('local stack = (av.ownerActive[data.id][localId] or 0) <= 1', 1, true) ~= nil
      and g:find('caster = p.obj, stackable = stack,', 1, true) ~= nil
      and g:find('caster = p.obj, stackable = true,', 1, true) == nil,
    'a repeated active-effect add stacks again')
  -- Backlog 213/214/216/218: the engine's script notes are drained once joined and reach
  -- the three consumers; the object's OWN cell key travels; a scripted teleport lands on
  -- the holder; a persisted re-enable is applied at cell entry.
  local ob = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  -- Backlog 391: a minted test spell must clear the server's cost floor (#360, m7.ts
  -- minSpellCost = max(1, floor(mag x max(dur,1) / 100))) or s147/s148/s156 never register.
  check('global.lua mpMintSpell prices the spell at the server cost floor',
    g:find('cost = math.max(1, math.floor(data.magnitude * math.max(1, data.duration or 1) / 100)),', 1, true) ~= nil
      and g:find('cost = 1,', 1, true) == nil,
    'a minted spell costs 1 and the cost floor refuses it')
  -- OT3-592 (s175): chest:open:<net> adopts only a lootable body. Another client's test chest is a
  -- placeholder ITEM here (its author's dynamic record), which onActivate reads as a pickup: the
  -- open sent nothing and the guest's chest never registered. It is announced by net id instead.
  check('global.lua mpChestOpen adopts only a lootable net body, else announces it by net id',
    g:find("if o and o:isValid%(%) and objects%.isLootable%(o%) then%s+chestObj = o%s+else.-mp.sendEvent%('ContainerOpen', { net = data.netId, cellKey = ownCellKeyCache }%)%s+return") ~= nil
      and io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a'):find('objects.isLootable = isLootable', 1, true) ~= nil,
    'chest:open adopts a placeholder item again: the guest never opens the chest (s175)')
  check('global.lua drains mp.takeScriptNotes inside the Joined tick',
    g:find("if net.state == 'Joined' then.-scriptNotesTick%(%)") ~= nil and g:find('pcall(mp.takeScriptNotes)', 1, true) ~= nil)
  check("objects.onScriptNote sends ObjectEnabled under the OBJECT's cell key",
    ob:find("sendAddressed('ObjectEnabled', obj, { enabled = on, cellKey = n.cellKey, script = n.script, by = causerArg(n.by) })", 1, true) ~= nil)
  check('objects.onScriptNote asks the server for a scripted actor spawn',
    ob:find("outbox.send%('ObjectSpawnRequest', {%s*tempId = 0, actor = true") ~= nil) -- OT3-278: via the outbox
  check('WorldCellState applies persisted re-enables', ob:find('for _, refKey in ipairs(sectionOf(data.enabled)) do', 1, true) ~= nil)
  check('the peer tells the engine its avatars are placed (no fall damage of their own)',
    io.open('./openmw/files/data/scripts/mp/avatars.lua'):read('*a'):find('if mp.setAvatarsPlaced then pcall(mp.setAvatarsPlaced, placed) end', 1, true) ~= nil,
    'a still avatar falling through an unloaded floor is charged for it')
  check('WorldCellState never deletes or moves an item out of a pack',
    ob:find('not recentPickups[obj.id] and inWorld(obj) then', 1, true) ~= nil
      and ob:find('if obj and obj:isValid() and inWorld(obj) then\n                retry.teleport', 1, true) ~= nil
      and ob:find('return not (ok and parent ~= nil)', 1, true) ~= nil,
    'a carried pickup is removed from the inventory on the next cell entry')
  check('actors.notePosition rides ActorAI and the holder teleports on it',
    ac:find('position = { cell = tostring(cellName or ', 1, true) ~= nil and ac:find("retry.teleport(obj, tostring(p.cell or ''), util.vector3(p.x", 1, true) ~= nil)
  check('mpQuestSpawn places a forwarded PlaceAtPC at its spot',
    g:find("if type(data.x) == 'number' then", 1, true) ~= nil and g:find('world.getCellByName(key)', 1, true) ~= nil)
  -- EVERY SCRIPT MUST PARSE. A script with a syntax error is silently not attached by the
  -- engine ("Can't start ... avatar.lua: '}' expected"), and the body it belongs to just does
  -- nothing -- which read as a gameplay bug for an hour. The runner's Lua is 5.1 and the
  -- engine's 5.4, so this catches structure (a stray `end`), not every 5.4-only construct.
  for _, f in ipairs({ 'global', 'player', 'identity', 'world', 'actors', 'avatar', 'companion', 'puppet', 'combat', 'social', 'objects', 'net', 'admin', 'menu', 'quests', 'interp' }) do
    local fh = io.open('./openmw/files/data/scripts/mp/' .. f .. '.lua')
    if fh then
      local src = fh:read('*a'); fh:close()
      local fn, err = loadstring(src, f .. '.lua')
      check(f .. '.lua parses', fn ~= nil, tostring(err))
    end
  end
  -- The engine is Lua 5.4: math.atan2 / math.pow / unpack are gone there, and the runner's
  -- own Lua may still have them, so a script that passes here can still throw in the game.
  for _, f in ipairs({ 'global', 'player', 'identity', 'world', 'actors', 'avatar', 'companion', 'puppet', 'combat', 'social', 'objects', 'net' }) do
    local fh = io.open('./openmw/files/data/scripts/mp/' .. f .. '.lua')
    if fh then
      local src = fh:read('*a'); fh:close()
      check(f .. '.lua uses no Lua 5.1-only math/base functions (the engine is 5.4)',
        not src:find('math.atan2', 1, true) and not src:find('math.pow', 1, true)
        and not src:find('[^.]unpack%('))
    end
  end
  -- EVERY MP SCRIPT IS INSTALLED. The native peer (tier2, the prod and GHCR images) gets only
  -- the files openmw/files/data/CMakeLists.txt lists; the browser build and the harness peer
  -- (scripts mounted from the repo) see the whole folder. reconcile.lua shipped in 1.5.0
  -- unlisted, so every production peer died on "module not found: scripts.mp.reconcile" while
  -- every sweep passed: no holder, every client running its own NPCs (prod 2026-10-10..13).
  do
    local cm = io.open('./openmw/files/data/CMakeLists.txt'):read('*a')
    local ls = io.popen('ls ./openmw/files/data/scripts/mp')
    local missing, n = {}, 0
    for f in ls:lines() do
      if f:match('%.lua$') then
        n = n + 1
        if not cm:find('scripts/mp/' .. f, 1, true) then missing[#missing + 1] = f end
      end
    end
    ls:close()
    check('every scripts/mp/*.lua is in the CMake install list (the native peer gets nothing else)',
      n > 0 and #missing == 0, 'unlisted: ' .. table.concat(missing, ', ') .. ' (of ' .. n .. ')')
  end
  -- Self reconciliation must run ONCE PER FRAME against the newest sample, never per sample:
  -- a slow client receives the same pose many times between physics steps, and correcting on
  -- each one multiplied the gain into a runaway oscillation (300 units after one sword swing).
  local pl = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  check('player.lua reconciles the self pose in a per-frame tick, not in the MP_SelfState handler',
    pl:find('local function selfReconcileTick()', 1, true) ~= nil
    and pl:find("guard.step('movementTick.selfReconcileTick', selfReconcileTick) -- Phase 3", 1, true) ~= nil
    and not pl:find('local function onSelfState%(e%).-mp%.correctSelf.-local function selfReconcileTick'))
  -- The baseline gate reopens on EVERY connection for a finished character, not just when
  -- chargenstate first flips: identity.reset() shuts it on every tick outside Joined.
  check('global.lua re-sends MP_ChargenDone to the player script on every connection',
    g:find("mp%.sendEvent%('ChargenComplete', {}%).-p:sendEvent%('MP_ChargenDone', {}%)%s*end%s*chargenReported = true") ~= nil)
  local idn = io.open('./openmw/files/data/scripts/mp/identity.lua'):read('*a')
  check('identity.reset clears the baselineReady mirror',
    idn:find("baselineReady = false%s+mp%.set%('baselineReady', '0'%)") ~= nil)
  -- The peer attaches avatar.lua INSTEAD of puppet.lua, so the equipment push must land there
  -- too, or every avatar fights bare-handed (it did, until s138 tried to draw a bow).
  local av = io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  check('avatar.lua applies MP_Equip on the avatar body (setEquipment is Self-gated)',
    av:find('MP_Equip = function', 1, true) ~= nil and av:find("shared.equipWhenReady(types, self, pendingEquip, equipRetryUntil, now, 'avatar')", 1, true) ~= nil)
  check('social.lua tells the player why time did not pass',
    s:find('MP_WorldTimeRefused = function', 1, true) ~= nil)
  -- ...and world.lua hands the adopted hours back, or the refused player lives ahead of
  -- everyone else until the next periodic WorldTime.
  local w = io.open('./openmw/files/data/scripts/mp/world.lua'):read('*a')
  check('global.lua hands a refused rest to world.lua before the notice',
    g:find('MP_WorldTimeRefused = function(data) worldmp.timeRefused()', 1, true) ~= nil)
  check('world.lua gives back the hours a refused rest adopted',
    w:find('function worldmp.timeRefused()', 1, true) ~= nil
    and w:find('targetAbs = targetAbs - pendingJump', 1, true) ~= nil)
  -- Backlog 144/152/154/155: a guildmate's crime expels; form and fangs change on the standing
  -- body instead of rebuilding it (the peer's avatar was torn down mid-fight); the Mark rides
  -- the doc through the same restore as everything else.
  check('global.lua MP_PlayerCrime expels from the victim faction',
    g:find("types.NPC.expel(player, data.faction)", 1, true) ~= nil)
  check('global.lua sets werewolf form / vampire spell in place on an appearance change',
    g:find('types.NPC.setWerewolf(body, data.isWerewolf == true)', 1, true) ~= nil
    and g:find("{ 'race', 'head', 'hair', 'isMale', 'class', 'birthsign', 'name' }", 1, true) ~= nil
    and g:find('types.Actor.spells(obj):add(app.vampireSpell)', 1, true) ~= nil)
  check('identity.lua carries the mark both ways',
    idn:find("mp.sendEvent('PlayerMark', prog.mark)", 1, true) ~= nil
    and idn:find('pcall(mp.setMark, record.mark.cell', 1, true) ~= nil
    and idn:find('local ok, m = pcall(mp.getMark)', 1, true) ~= nil)
  -- SocialNotice: server-side notices worth surfacing.
  check('global.lua forwards MP_SocialNotice',
    g:find('MP_SocialNotice', 1, true) ~= nil,
    'a notice can evaporate with nobody told why')
  check('social.lua tells the player about it',
    s:find('MP_SocialNotice = function', 1, true) ~= nil)
  -- Backlog 275: a request or invite from someone in ANOTHER world only ever arrives in the
  -- FriendList snapshot, which rebuilt the panel in silence. Noticed once per acct.
  local fl = s:match('MP_FriendList = function%(data%)(.-)MP_FriendRequestReceived')
  check('social.lua MP_FriendList notices a newly present friend request and invite',
    fl ~= nil and fl:find("if not requestsSaid[acct] then", 1, true) ~= nil
    and fl:find("notice(tostring(name) .. ' sent you a friend request (O)')", 1, true) ~= nil
    and fl:find("if not invitesSaid[acct] then", 1, true) ~= nil
    and fl:find("notice(tostring(iv.name) .. ' invited you to join them (O)')", 1, true) ~= nil,
    'a cross-world request or invite is silent again')
  -- Backlog 276: AUTH_FAILED is not always a wrong password; the detail says which.
  check("global.lua does not blame every AUTH_FAILED on the password",
    g:find("AUTH_FAILED = 'sign-in was refused'", 1, true) ~= nil
    and g:find('if detail == why then detail = nil end', 1, true) ~= nil)
  -- Backlog 136: pose bit 3 is USE on both ends. player.lua sent inAir there and puppet.lua
  -- read it as a swing, so every landing in degraded mode played a phantom chop.
  local pp = io.open('./openmw/files/data/scripts/mp/puppet.lua'):read('*a')
  check('player.lua puts the use control in pose bit 3, not inAir',
    pl:find('self.controls.use ~= 0) or core.getRealTime() < forceUseUntil then flags = flags + 8', 1, true) ~= nil
    and not pl:find('isOnGround(self) then flags = flags + 8', 1, true))
  -- s171: the edges are latched as RECEIVED (a creature's bite is one 50 ms peer frame, which
  -- fell between frames of a slow client read off the render-delayed target).
  check('puppet.lua reads pose bit 3 as the swing, on both edges, latched per received pose',
    pp:find('local u = bit(e.flags, 3)', 1, true) ~= nil
    and pp:find('if u and not rxUse then pressLatch = true end', 1, true) ~= nil
    and pp:find('if rxUse and not u then releaseLatch = true end', 1, true) ~= nil
    and pp:find('showSwing(releaseLatch, pressLatch and releaseLatch)', 1, true) ~= nil
    and pp:find('prevUse', 1, true) == nil)
  -- Backlog 132: the movement-shaping effects reach the observer's puppet, or it pogos
  -- under a levitating friend.
  local vis = g:match('local VISIBLE_EFFECT = (%b{})')
  check('global.lua VISIBLE_EFFECT carries levitate, slowfall and waterwalking',
    vis ~= nil and vis:find('levitate = true', 1, true) ~= nil and vis:find('slowfall = true', 1, true) ~= nil
    and vis:find('waterwalking = true', 1, true) ~= nil, tostring(vis))
  -- Backlog 131: the cast the friend sees. The client sends it, and the field names are the
  -- ones server/src/core/combat.ts cast() validates.
  local cb = io.open('./openmw/files/data/scripts/mp/combat.lua'):read('*a')
  check('player.lua raises mpCombatCast on the use edge in the spell stance',
    pl:find("core.sendGlobalEvent('mpCombatCast', { spellId = spell.id })", 1, true) ~= nil)
  check('combat.lua sends CombatCast with spellId, casterId and kind',
    cb:find("mp.sendEvent('CombatCast', { spellId = worldmp.toNet(data.spellId), casterId = id, kind = 'spell' })", 1, true) ~= nil
    and g:find('eventHandlers.mpCombatCast = combat.onCast', 1, true) ~= nil)
  -- Backlog 197-202, 205, 211: movement feel on a real link.
  check('player.lua reconciles against where it stood at lastInputSeq, not where it is now (197)',
    pl:find('posRing[inputSeq % POS_RING_N] = { seq = inputSeq, x = p.x, y = p.y, z = p.z,', 1, true) ~= nil
    and pl:find('local pos = posAt(e.lastInputSeq) or self.position', 1, true) ~= nil)
  -- Dev box 2026-09-23, constant micro rubber-banding. Three halves of one loop:
  check('player.lua shifts each ring entry by the corrections sent since it was taken',
    pl:find('cx = frameCorrX, cy = frameCorrY, cz = frameCorrZ,', 1, true) ~= nil
    and pl:find('x = r.x + (corrX - r.cx)', 1, true) ~= nil
    and pl:find('corrX, corrY, corrZ = corrX + cx, corrY + cy, corrZ + cz', 1, true) ~= nil
    and pl:find('frameCorrX, frameCorrY, frameCorrZ = corrX, corrY, corrZ', 1, true) ~= nil)
  check('the avatar reports the seq it APPLIED, and the pose stream is stamped with that',
    av:find("core.sendGlobalEvent('mpAvatarApplied'", 1, true) ~= nil
    and g:find('lastInputSeq = appliedSeq[id] or 0,', 1, true) ~= nil
    and g:find('mpAvatarApplied = function(data)', 1, true) ~= nil)
  check('identity.lua always sends attribute damage, 0 included, so a cure reaches the avatar',
    io.open('./openmw/files/data/scripts/mp/identity.lua'):read('*a'):find("attributes[id .. '_damage'] = math.max(0, (st.damage or 0) - (drainedAttr[id] or 0))", 1, true) ~= nil)
  check("the sim peer's own dummy player is not a collision body for the avatars",
    pl:find('mp.setSelfCollisionBody(false)', 1, true) ~= nil)
  check('avatar.lua latches the jump and use edges until onUpdate consumes them (198)',
    av:find('if bit(data.flags, 2) and not timed then jumpLatch = true end', 1, true) ~= nil
    and av:find('local jump = jumpLatch or bit(input.flags, 2)', 1, true) ~= nil
    and av:find('strike.hold(useLatch or bit(input.flags, 3), body, core.getRealTime()) and 1 or 0', 1, true) ~= nil)
  -- prod 2026-10-16, rubber-banding hopping rock to rock: a timed jump fires when its SEGMENT
  -- plays, and waits for the body to be on the ground instead of being lost mid-air.
  check('avatar.lua fires a timed jump with its segment, once the body is on the ground',
    av:find('if j and not segJumpPrev then jumpDue = jumpDue or now end', 1, true) ~= nil
    and av:find('local fire = jumpDue ~= nil and ((okg and onGround) or (okw and swimming) or now - jumpDue >= JUMP_HOLD_S)', 1, true) ~= nil
    -- Jenkins #232: a 0.6 s hold ran out mid-hop and the avatar missed a jump the owner made.
    and av:find('local JUMP_HOLD_S = 1.5', 1, true) ~= nil)
  local pp = io.open('./openmw/files/data/scripts/mp/puppet.lua'):read('*a')
  -- 2026-10-19 two-browser capture: a friend's copy ran in place at a shoreline 130-250 u off for
  -- 20 s (swimming bob reset the 1-unit stuck clock; players are exempt from the far-gap snap).
  check('puppet.lua snaps a friend body that steers but does not arrive (wedged)',
    pp:find("if moved < WEDGE_MIN_MOVE or (tgtV < 20 and closed < WEDGE_MIN_CLOSE) then", 1, true) ~= nil
    and pp:find("requestSnap(target, 'wedged')", 1, true) ~= nil
    and pp:find("if wedgeSeen and now - wedgeSeen > 0.25 then wedgeAt = nil end", 1, true) ~= nil
    and pp:find("if actorKey == nil and steering and dist2d > WEDGE_GAP then", 1, true) ~= nil)
  check('puppet.lua runs to close a gap a walk cannot (s190)',
    pp:find('or (steering and dist2d > 48)', 1, true) ~= nil)
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check('actors.lua sets the run bit from how fast the body actually moved (s190: root-motion creatures)',
    ac:find('local measured = isNpc and 0 or actualSpeed(obj, pos)', 1, true) ~= nil and ac:find('math.max(speed, measured / 1.2)', 1, true) ~= nil)
  check('actors.lua prunes movedFrom (one entry per actor id ever streamed, for the life of the world)',
    ac:find('if now - old.t > 10 then movedFrom[k] = nil end', 1, true) ~= nil)
  check('player.lua does not reconcile against a hop in the air (s191), but never skips the hard snap',
    pl:find('if pos.air and dist <= SNAP_DIST then return end', 1, true) ~= nil
    and pl:find('air = air and now - airSince < HOP_S }', 1, true) ~= nil)
  check('player.lua sends only a jump the engine will make (on the ground or swimming)',
    pl:find('if not okg or onGround or (okw and swimming) then jumpLatched = true end', 1, true) ~= nil)
  check('puppet.lua flinches on a landed punch, not only on health (prod 2026-10-16)',
    (pp:match("'Hand To Hand Hit 2', self%)%s+end%s+flinch%(%)")) ~= nil)
  check('avatar.lua holds the last input through a retransmit stall (205)',
    av:find('local INPUT_HOLD_S = 1.0', 1, true) ~= nil)
  local ob = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  check('objects.lua sends the intended door state at activation and keeps it over a stale echo (199)',
    ob:find('pending.sent = st == types.Door.STATE.Opening', 1, true) ~= nil
    and ob:find("if pending.sent ~= open then sendAddressed('DoorState', obj, { open = open }) end", 1, true) ~= nil
    and ob:find('pending.sent ~= data.open', 1, true) ~= nil)
  check('global.lua does not follow-teleport across an exterior border the body walked (200)',
    g:find('if walked then return end', 1, true) ~= nil
    and g:find('parseExteriorKey(prevCell) ~= nil and parseExteriorKey(data.cellKey) ~= nil', 1, true) ~= nil)
  check('identity.lua diffs active effects at 0.1 s (201)',
    idn:find('active = 0.1, activesSave = 10.0 }', 1, true) ~= nil)
  check('puppet.lua near-tier snap 256 and a held run flag (211)',
    pp:find('local SNAP_BY_TIER = { [0] = 256', 1, true) ~= nil
    and pp:find('self.controls.run = run or now < runUntil', 1, true) ~= nil)
end

-- ============================== every server->client event, generically, the same way
-- The two hand-checked above were found by a diff; this is the diff, kept. Every
-- sendEvent('X') / relayCell('X') / relayAll('X') in server/src must meet an MP_X handler
-- somewhere in scripts/mp (or a C++ MP_X in mwmp/). One with none is dropped in silence.
print('client -- every server->client event has an MP_ handler')
do
  local srv = {}
  local ls = io.popen("find ./server/src -name '*.ts' -not -path '*/test/*'")
  for path in ls:lines() do
    local f = io.open(path); if f then srv[#srv + 1] = f:read('*a'); f:close() end
  end
  ls:close()
  local sent, seen = {}, {}
  for _, src in ipairs(srv) do
    for name in src:gmatch("sendEvent%('([%w_]+)'") do if not seen[name] then seen[name] = true; sent[#sent + 1] = name end end
    for name in src:gmatch("relay%a*%([^)]-'([%u][%w_]+)'") do if not seen[name] then seen[name] = true; sent[#sent + 1] = name end end
  end
  local lua = {}
  local lsl = io.popen("find ./openmw/files/data/scripts/mp -name '*.lua'")
  for path in lsl:lines() do local f = io.open(path); if f then lua[#lua + 1] = f:read('*a'); f:close() end end
  lsl:close()
  local cpp = {}
  local lsc = io.popen("find ./openmw/apps/openmw/mwmp -name '*.cpp'")
  for path in lsc:lines() do local f = io.open(path); if f then cpp[#cpp + 1] = f:read('*a'); f:close() end end
  lsc:close()
  local all = table.concat(lua, string.char(10)) .. string.char(10) .. table.concat(cpp, string.char(10))
  local missing = {}
  for _, name in ipairs(sent) do
    if not all:find('MP_' .. name, 1, true) then missing[#missing + 1] = name end
  end
  check(#sent .. ' server->client events all have a handler', #sent > 20 and #missing == 0, table.concat(missing, ', '))
end

-- ================================== container refusals are explained, and stay explained
-- A refused container op UNDOES the optimistic local take, so the item disappears out of the
-- player's inventory a moment after they picked it up. Silence there reads as the game eating
-- your loot.
--
-- The reason list is read out of the SERVER source rather than hardcoded here, so adding a
-- refusal reason server-side and forgetting the client fails this test instead of shipping.
print('objects.lua -- every container refusal the server can send is worded')
do
  local ts = io.open('./server/src/core/worldstate.ts'):read('*a')
  local lua = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  -- PER SERVER HANDLER. containerOp's reasons must be worded in MP_ContainerOpResult and
  -- take's in MP_ObjectTakeResult: a 'gone' means different things in each, and the first
  -- version of this scan pooled every reply(false, ...) in the file and pointed them all at
  -- the container handler.
  local function reasonsIn(fnName)
    local body = ts:match('private async ' .. fnName .. '%(.-\10  }')
    local out, seen = {}, {}
    for r in (body or ''):gmatch("reply%(false,%s*'([a-z_]+)'") do
      if not seen[r] then seen[r] = true; out[#out + 1] = r end
    end
    return out
  end
  for _, pair in ipairs({ { 'containerOp', 'MP_ContainerOpResult' }, { 'take', 'MP_ObjectTakeResult' }, { 'spawn', 'MP_ObjectSpawnRefused' } }) do
    local fnName, luaHandler = pair[1], pair[2]
    local handler = lua:match(luaHandler .. ' = function%(data%)(.-)\10end')
    check(luaHandler .. ' was found', handler ~= nil)
    local reasons = reasonsIn(fnName)
    check(fnName .. '() refusal reasons were discovered', #reasons > 0, '#' .. #reasons)
    for _, r in ipairs(reasons) do
      -- Match the MAPPING ENTRY (`reason = '...'`), not the bare word. A plain substring search
      -- passes on any mention -- including the comment right above the table, which is how the
      -- first version of this test passed its own negative control.
      check(fnName .. ' "' .. r .. '" is worded for the player',
        handler ~= nil and handler:find(r .. "%s*=%s*'") ~= nil,
        'the item vanishes (or never moves) with nothing said')
    end
  end
end

-- OT3-198: a stronghold guest is refused with 'guest' by BOTH take paths; the generic scan above
-- only words what it finds, so this pins that the server still sends it and the client says so.
print('objects.lua -- a stronghold guest is told why they cannot take')
do
  local ts = io.open('./server/src/core/worldstate.ts'):read('*a')
  local lua = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  check("containerOp refuses a read-only guest with 'guest'",
    (ts:match('private async containerOp%(.-\10  }') or ''):find("reply(false, 'guest'", 1, true) ~= nil)
  check("take refuses a read-only guest with 'guest'",
    (ts:match('private async take%(.-\10  }') or ''):find("reply(false, 'guest'", 1, true) ~= nil)
  for _, h in ipairs({ 'MP_ContainerOpResult', 'MP_ObjectTakeResult' }) do
    local body = lua:match(h .. ' = function%(data%)(.-)\10end') or ''
    check(h .. ' words the guest refusal', body:find("guest%s*=%s*'You are a guest here") ~= nil)
  end
end

-- ============================== objects.lua / player.lua: the barter window is a long window
-- Backlog 160/161/162. objects.lua needs types.Weapon.TYPE at load, which the stubs do not
-- carry, so these read the source: each check names the exact expression the fix hangs on.
print('objects.lua / player.lua -- a service window syncs for as long as it is open')
do
  local o = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  local p = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  -- 160: a live (merchant) watch never expires on the chest's 15 s clock; onBarterClose ends it.
  check('a live watch has no expiry (until_ = math.huge), a chest keeps CONTAINER_WATCH_SECONDS',
    o:find('until_ = live and math.huge or (now + CONTAINER_WATCH_SECONDS)', 1, true) ~= nil,
    'a trade longer than 15 s stops syncing')
  check('onBarterClose still ends every live watch',
    (o:match('function objects%.onBarterClose%(%)(.-)\nend') or ''):find('containerWatch[id] = nil', 1, true) ~= nil)
  -- 161: record ids cross the container wire in net form, as the drop path does.
  local c2i = o:match('local function countsToItems%(counts%)(.-)\nend') or ''
  check('ContainerOpen contents / put-take ids go out through worldmp.toNet', c2i:find('worldmp.toNet(id)', 1, true) ~= nil)
  -- OT3-126: a merchant's first open reports which entries restock, in wire form.
  local ocn = o:match('local function openContainerNow%(object, now, live, packAtOpen, pick%)(.-)\nend') or ''
  check('ContainerOpen carries the record\'s restockingItems (toNet) for a live merchant',
    ocn:find('.restockingItems', 1, true) ~= nil and ocn:find('worldmp.toNet(id)', 1, true) ~= nil
      and ocn:find('restocking = restocking', 1, true) ~= nil,
    'a merchant restocks its purse but never its stock')
  -- OT3-380: a plant or a Respawn-flagged container reports organic, so its views refill.
  check('ContainerOpen reports organic for a plant and for a Respawn-flagged container',
    ocn:find('rec.isOrganic == true or rec.isRespawning == true', 1, true) ~= nil
      and ocn:find('organic = isOrganic or nil', 1, true) ~= nil,
    'a Respawn-flagged chest never refills')
  local sco = o:match('function objects%.sendContainerOp%(obj, op, itemId, n, watch%)(.-)\nend') or ''
  check('sendContainerOp maps the item id toNet before it is pended and sent', sco:find('itemId = worldmp.toNet(itemId)', 1, true) ~= nil)
  local scc = o:match('local function setContainerContents%(obj, items%)(.-)\nend') or ''
  check('setContainerContents creates from worldmp.toLocal(entry.id)', scc:find('id = worldmp.toLocal(entry.id)', 1, true) ~= nil and scc:find('reconcile.reconcileInventory', 1, true) ~= nil,
    "a friend's potion is created under the author's local id")
  local acd = o:match('local function applyContainerDelta%(obj, itemId, dn%)(.-)\nend') or ''
  check('applyContainerDelta maps the wire id toLocal', acd:find('itemId = worldmp.toLocal(itemId)', 1, true) ~= nil)
  -- 162: the dialogue lock survives Dialogue -> Barter/Training/... -> Dialogue.
  check('player.lua releases the dialogue lock only when leaving every talking mode',
    p:find("local function talking(m) return m == 'Dialogue' or GOLD_SERVICE_MODES[m] ~= nil end", 1, true) ~= nil
    and p:find("if (talking(data.oldMode) or data.oldMode == 'Container') and not talking(data.newMode) then", 1, true) ~= nil,
    'Dialogue -> Barter fires mpDialogueClosed and a second player can open the merchant mid-trade')
  check('player.lua no longer releases on the bare Dialogue edge',
    p:find("if data.oldMode == 'Dialogue' and data.newMode ~= 'Dialogue' then", 1, true) == nil)
end

-- ================================ world.lua: the weather continuity handback is not an echo
-- A holder drops any WorldWeather for its own region, so it never applies its own echo back
-- onto itself. The server's CONTINUITY handback — the weather a region had before it went
-- dormant — is sent to the NEW HOLDER right after the grant, so that guard used to discard it
-- and the region kept whatever the client rolled at boot. Solo, that is a fresh roll every
-- session, which is the "weather is randomised on each load" report.
print('world.lua -- the weather handback survives the holder echo guard')
do
  local src = io.open('./openmw/files/data/scripts/mp/world.lua'):read('*a')
  local handler = src:match('handlers%.MP_WorldWeather = function%(data%)(.-)\nend')
  check('the handler was found', handler ~= nil)
  if handler then
    check('a holder still ignores its own echo',
      handler:find('isHolderOf(data.region)', 1, true) ~= nil)
    check('but honours the restore handback',
      handler:find('data.restore', 1, true) ~= nil,
      'the new holder discards the stored weather and re-rolls every session')
  end
end

-- ================================ world.lua: dayspassed is a function of the calendar
-- It used to be an offset learned from whatever this engine booted with, so every relog reset
-- it and no two engines agreed: DaysPassed-stamped timers (vampire incubation, lycanthropy)
-- misfired (backlog #150). Now: days since the vanilla start (16 Last Seed 3E 427 = day 1).
print('world.lua -- dayspassed counts from the vanilla start, on every engine alike')
do
  package.loaded['scripts.mp.world'] = nil
  stubs.install({})
  local okLoad, worldmp = pcall(require, 'scripts.mp.world')
  check('world.lua loads under the stubs', okLoad, tostring(worldmp))
  if okLoad then
    local d = worldmp.daysPassedOf
    check('the vanilla start is day 1', d({ year = 427, month = 8, day = 16, gameHour = 0 }) == 1,
      'got ' .. tostring(d({ year = 427, month = 8, day = 16, gameHour = 0 })))
    check('the hour does not move the day', d({ year = 427, month = 8, day = 16, gameHour = 23.9 }) == 1)
    check('the next morning is day 2', d({ year = 427, month = 8, day = 17, gameHour = 0 }) == 2)
    check('a month boundary counts the real month length (Last Seed has 31 days)',
      d({ year = 427, month = 9, day = 1, gameHour = 0 }) == 17)
    check('a year later is 366 (365-day calendar, no leap years)',
      d({ year = 428, month = 8, day = 16, gameHour = 0 }) == 366)
    check('before the start it clamps to 1, never 0 or negative',
      d({ year = 427, month = 1, day = 1, gameHour = 0 }) == 1)
  end
end

-- ================================ world.lua: a just-made item is credited when its record is acked
-- s108: equiptest made a record, the drop went out 1.1 s later, and the server refused it as
-- unowned (held 0): the per-event credit skipped a record with no net id yet and the 2 s
-- declaration had not named it. The held-back gain goes out in the ack handler itself.
print('world.lua -- a gain held for a record in flight is credited at its ack, not lost')
do
  package.loaded['scripts.mp.world'] = nil
  local env2 = stubs.install({})
  local types = package.loaded['openmw.types']
  local savedArmor = types.Armor
  types.Armor = { records = { ['Generated:0x5'] = { name = 'Made', value = 1 }, ['Generated:0x6'] = { name = 'Other' } } }
  local okLoad, worldmp = pcall(require, 'scripts.mp.world')
  check('world.lua loads under the stubs (credit test)', okLoad, tostring(worldmp))
  if okLoad then
    local function sent(name)
      local out = {}
      for _, c in ipairs(env2.calls.events) do if c.name == name then out[#out + 1] = c.body end end
      return out
    end
    worldmp.registerRecord('Generated:0x5')
    worldmp.creditOnRegister('Generated:0x5', 1)
    local create = sent('RecordCreate')[1]
    check('the record went out for a net id', create ~= nil)
    check('nothing is credited before the net id exists', #sent('PlayerItemAcquired') == 0)
    worldmp.handlers.MP_RecordCreateAck({ tempId = create and create.tempId, recordNetId = 'mp_armor_1' })
    local acq = sent('PlayerItemAcquired')
    check('the ack credits the held gain under the net id',
      #acq == 1 and acq[1].id == 'mp_armor_1' and acq[1].n == 1,
      '#acq=' .. #acq .. ' id=' .. tostring(acq[1] and acq[1].id))
    worldmp.handlers.MP_RecordCreateAck({ tempId = create and create.tempId, recordNetId = 'mp_armor_1' })
    check('a repeated ack credits nothing twice', #sent('PlayerItemAcquired') == 1)
    -- A refused record drops what it held: nothing may surface later under another id.
    worldmp.registerRecord('Generated:0x6')
    worldmp.creditOnRegister('Generated:0x6', 2)
    local creates = sent('RecordCreate')
    local t6 = creates[#creates] and creates[#creates].tempId
    worldmp.handlers.MP_RecordCreateRefused({ tempId = t6, reason = 'cap' })
    worldmp.handlers.MP_RecordCreateAck({ tempId = t6, recordNetId = 'mp_armor_2' })
    check('a refused record credits nothing', #sent('PlayerItemAcquired') == 1)
  end
  types.Armor = savedArmor
  package.loaded['scripts.mp.world'] = nil
end

-- ============================================================ identity.lua: the spell restore REPLACES
-- Reported from live play: a Redguard carrying Ancestor Guardian, a DUNMER power. applyChargen
-- runs buildPlayer(), which clears the spellbook and grants this character's race powers,
-- birthsign powers and autocalc spells. Phase 2 then restored the saved set by ADDING it, so the
-- two were unioned and anything the slot used to own survived a race it no longer is. The diff
-- could not clean up after it either: broadcasts are suppressed while `restoring`, and last.spells
-- is re-seeded from the union, so the stale power never surfaced as a removal.
print('identity.lua -- the rejoin spell restore replaces rather than merges')
fresh()
env = stubs.install({})
local identity = require('scripts.mp.identity')

-- What chargen just granted (this slot was a Dunmer before it was rebuilt).
env.spellbook:add('ancestor_guardian')
-- What the character actually owns, per the server doc.
identity.applyRecord({ stats = {}, spells = { 'adrenaline_rush' } })
identity.equipRetryTick(1.0) -- past the 0.5 s settle

local function bookIds()
  local out = {}
  for _, sp in ipairs(env.spellbook) do out[#out + 1] = sp.id end
  table.sort(out)
  return out
end
local ids = bookIds()
check('the saved spell is restored', #ids == 1 and ids[1] == 'adrenaline_rush',
  'book=' .. table.concat(ids, ','))
check('the power from the race this slot no longer is does not survive',
  #ids == 1 and ids[1] ~= 'ancestor_guardian',
  'book=' .. table.concat(ids, ',') .. ' -- the restore unioned instead of replacing')

-- The guard: a record with NO spells must not wipe what chargen just granted, or a character
-- whose doc predates spell persistence is stripped of its racial powers on every rejoin.
fresh()
env = stubs.install({})
identity = require('scripts.mp.identity')
env.spellbook:add('adrenaline_rush')
identity.applyRecord({ stats = {}, spells = {} })
identity.equipRetryTick(1.0)
check('an empty saved set leaves the chargen grant alone', #env.spellbook == 1,
  '#book=' .. #env.spellbook)

-- ====================================== identity.lua: stale ability EFFECTS are purged on restore
-- The attribute climb. A level-1 Redguard Acrobat with the Lady's Favor birthsign was reported
-- holding Endurance 225 and Personality 205, then 275/255 minutes later. Read against the actual
-- game records: Lady's Favor grants "lady's grace" (Fortify Endurance 25) and "lady's favor"
-- (Fortify Personality 25), and 175 = 7x25 while 225 = 9x25 -- the SAME ability applied seven
-- times, then nine, which is why both attributes carried an identical offset while the other six
-- sat still. The sheet shows getModified(), and CreatureStats recomputes base fatigue from the
-- MODIFIED attributes, which is why the fatigue bar tracked the inflation instead of exposing it.
--
-- Cause: the restore rebuilds the character in place, and nothing took the OLD effects off.
-- Spells::clear() and removeSpell() touch the spell LIST only, and activeSpells:remove() refuses
-- anything without Flag_Temporary, so a constant-effect ability could not be removed from script.
-- Every rebuild layered one more copy on the last.
print('identity.lua -- the restore purges stale ability effects before re-adding')
fresh()
env = stubs.install({})
local identity = require('scripts.mp.identity')

identity.applyRecord({ stats = {}, spells = { 'lady_s_grace' } })
identity.equipRetryTick(1.0)

local seq = table.concat(env.calls.seq, ',')
check('the active effects are purged during the restore',
  seq:find('clearActive', 1, true) ~= nil,
  'seq=' .. seq .. ' -- without this the birthsign fortify stacks once per rejoin')
-- ORDER is the contract: purge first, then re-add, so the engine re-applies each ability exactly
-- once on its next update (guarded by isSpellActive). Purging afterwards would strip the copy it
-- had just applied.
check('the purge happens BEFORE the spells are re-added',
  seq:find('clearActive', 1, true) < (seq:find('add:', 1, true) or math.huge),
  'seq=' .. seq)

-- OT3-505: the peer's avatar bodies follow the server's player-collision rule.
print('net.lua -- OT3-505 players do not block players on the peer (mp.setPlayerCollision)')
do
  local nl = io.open('./openmw/files/data/scripts/mp/net.lua'):read('*a')
  local body = nl:match('function net%.playerBodiesCollide%(flags%)\n(.-)\nend')
  local f = body and (loadstring or load)('return function(flags)\n' .. body .. '\nend')
  f = f and f()
  check('bodies pass only with playerCollision off and world pvp off',
    f ~= nil and f({ playerCollision = false }) == false and f({ playerCollision = false, pvp = false }) == false
    and f({ playerCollision = false, pvp = true }) == true and f({ playerCollision = true }) == true
    and f({}) == true and f(nil) == true)
  check('the welcome hands the rule to the engine behind an existence check',
    nl:find('if mp.setPlayerCollision then pcall(mp.setPlayerCollision, net.playerBodiesCollide(net.flags)) end', 1, true) ~= nil)
end

-- OT3-505: the stolen-items registry is reported on change, restored from the record, and
-- replaced by a trade; all behind the bindings' existence.
print('identity.lua -- OT3-505 stolen status: reported on change, restored at join')
do
  fresh()
  local env5 = stubs.install({})
  local mpPkg = package.loaded['openmw.mp']
  local engine, sets = { { item = 'iron dagger', owner = 'arrille', faction = false, count = 2 } }, {}
  rawset(mpPkg, 'getStolenItems', function() return engine end)
  rawset(mpPkg, 'setStolenItems', function(l) sets[#sets + 1] = l; engine = l end)
  local idn5 = require('scripts.mp.identity')
  local function sentStolen()
    local n, lastBody = 0, nil
    for _, c in ipairs(env5.calls.events) do if c.name == 'PlayerStolen' then n = n + 1; lastBody = c.body end end
    return n, lastBody
  end
  check('the registry is sent whole the first time', idn5.reportStolen() == true and select(1, sentStolen()) == 1
    and select(2, sentStolen()).list[1].item == 'iron dagger' and select(2, sentStolen()).list[1].count == 2)
  check('an unchanged registry is not sent again', idn5.reportStolen() == false and select(1, sentStolen()) == 1)
  engine = { { item = 'iron dagger', owner = 'arrille', faction = false, count = 3 }, { item = '', owner = 'x', count = 1 }, 'junk' }
  check('a change is sent, junk entries left out', idn5.reportStolen() == true and #select(2, sentStolen()).list == 1
    and select(2, sentStolen()).list[1].count == 3)
  check('the record replaces the registry and seeds the diff (no echo)',
    idn5.applyStolen({ { item = 'limeware bowl', owner = 'hlaalu', faction = true, count = 1 } }) == true
    and #sets == 1 and sets[1][1].faction == true and idn5.reportStolen() == false)
  check('a record without marks empties the registry', idn5.applyStolen(nil) == true and #sets[2] == 0)
  rawset(mpPkg, 'getStolenItems', false)
  rawset(mpPkg, 'setStolenItems', false)
  check('an engine without the bindings reports and applies nothing', idn5.reportStolen() == false and idn5.applyStolen({}) == false)
  rawset(mpPkg, 'getStolenItems', nil)
  rawset(mpPkg, 'setStolenItems', nil)
  local idSrc = io.open('./openmw/files/data/scripts/mp/identity.lua'):read('*a')
  local glSrc = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  local plSrc = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  check('wired: the progression diff reports, the restore applies, a trade hands the new list over',
    idSrc:find('identity.reportStolen() -- OT3-505', 1, true) ~= nil
    and idSrc:find('identity.applyStolen(record.stolen)', 1, true) ~= nil
    and glSrc:find("player:sendEvent('MP_SelfStolen', { list = data.stolen })", 1, true) ~= nil
    and plSrc:find('MP_SelfStolen = function(data) identity.applyStolen(data.list) end', 1, true) ~= nil)
end

-- OT3-505: a rest ambush in a peer-simulated cell is forwarded as a script spawn.
print('waitdialog.cpp / objects.lua -- OT3-505 the rest ambush is asked of the peer (a spawn note)')
do
  local wd = io.open('./openmw/apps/openmw/mwgui/waitdialog.cpp'):read('*a')
  check('the creature is rolled when the rest begins, and only a named one interrupts it',
    wd:find('mInterruptCreature = MWMechanics::getLevelledItem(list, true, world->getPrng());', 1, true) ~= nil
    and wd:find('if (!mInterruptCreature.empty())\n                            {\n                                mInterruptAt = hoursToWait - interruptAtHoursRemaining;', 1, true) ~= nil)
  check('the interruption leaves a spawn note for it, and the local roll stays for a world with no peer',
    wd:find('note.mKind = "spawn";', 1, true) ~= nil and wd:find('note.mRecordId = mInterruptCreature.serializeText();', 1, true) ~= nil
    and wd:find('else if (MWMP::localSpawnsEnabled())\n            MWBase::Environment::get().getWorld()->spawnRandomCreature(mInterruptCreatureList);', 1, true) ~= nil)
  fresh()
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  local envA = stubs.install({})
  local tyA = package.loaded['openmw.types']
  tyA.Weapon = tyA.Weapon or {}
  tyA.Weapon.TYPE = tyA.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local objA = require('scripts.mp.objects')
  objA.onScriptNote({ kind = 'spawn', recordId = 'rat', count = 1, cellKey = '-2,-9', x = 10, y = 20, z = 30, script = '' })
  local req
  for _, c in ipairs(envA.calls.events) do if c.name == 'ObjectSpawnRequest' then req = c.body end end
  check('a note with no script (the ambush) goes out as an actor ObjectSpawnRequest at the rolled spot',
    req ~= nil and req.actor == true and req.recordId == 'rat' and req.cellKey == '-2,-9' and req.count == 1
    and req.x == 10 and req.y == 20 and req.z == 30)
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
end

-- OT3-349: a script's move of the player names the jump it explains, and nothing else.
print('shared.lua -- OT3-349 a scripted same-cell jump names its script')
do
  local sh = require('scripts.mp.shared')
  local m = { script = 'telvosteleport1', cellKey = 'sadrith mora, wolverine hall', x = 100, y = 200, z = 0, at = 10 }
  check('a fresh move in the cell, landing where we are, names the script',
    sh.scriptJumpCause(m, 'sadrith mora, wolverine hall', 110, 190, 5, 10.5) == 'telvosteleport1')
  check('a stale move, another cell or another landing names nothing',
    sh.scriptJumpCause(m, 'sadrith mora, wolverine hall', 100, 200, 0, 12) == nil
    and sh.scriptJumpCause(m, '0,0', 100, 200, 0, 10.5) == nil
    and sh.scriptJumpCause(m, 'sadrith mora, wolverine hall', 900, 200, 0, 10.5) == nil
    and sh.scriptJumpCause(nil, 'x', 0, 0, 0, 0) == nil)
  check('a move outside any script is named "?" (the server then finds it unlisted)',
    sh.scriptJumpCause({ script = '', cellKey = 'c', x = 0, y = 0, z = 0, at = 0 }, 'c', 0, 0, 0, 0) == '?')
  local pl = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  check('wired: player.lua drains mp.takeSelfScriptMove every frame and names the cause on the jump',
    pl:find('pcall(mp.takeSelfScriptMove)', 1, true) ~= nil
    and pl:find('shared.scriptJumpCause(selfScriptMove, key, pos.x, pos.y, pos.z, now)', 1, true) ~= nil
    and pl:find('script = scriptCause })', 1, true) ~= nil)
end

-- OT3-348: the peer judges an avatar by its owner's PCKnownWerewolf (AvatarState.kw, AvatarKnownWerewolf).
print('avatars.lua / global.lua -- OT3-348 a known werewolf is one on the peer')
do
  local av = io.open('./openmw/files/data/scripts/mp/avatars.lua'):read('*a')
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  local cpp = io.open('./openmw/apps/openmw/mwmechanics/combat.cpp'):read('*a')
  check('applyAvatarDoc sets the flag from doc.kw, MP_AvatarKnownWerewolf keeps it on the doc and reapplies',
    av:find('pcall(mp.setAvatarKnownWerewolf, obj, doc.kw == 1)', 1, true) ~= nil
    and gl:find('MP_AvatarKnownWerewolf = function(data)', 1, true) ~= nil
    and gl:find("doc.kw = data.on == true and 1 or nil", 1, true) ~= nil)
  check('combat.cpp reads the avatar\'s own flag, the global only for this engine\'s player',
    cpp:find('MWMP::isAvatarKnownWerewolf(target.getCellRef().getRefNum())', 1, true) ~= nil
    and cpp:find('(!avatar && isPlayerOrAvatar(target)', 1, true) ~= nil)
end

-- OT3-469: the quick keys and map notes are reported on change (keys through global for net
-- ids), restored from the record, and never read before that restore.
print('identity.lua -- OT3-469 quick keys and map notes: reported on change, restored at join')
do
  fresh()
  local env6 = stubs.install({})
  local mpPkg = package.loaded['openmw.mp']
  local keys = { { type = 0, id = 'iron dagger' }, { type = 1, id = 'fire bite' }, { type = 3 } }
  local notes = { { cell = '#-2,-9', x = 10.5, y = -20, note = 'Fargoth' } }
  local setKeys, setNotes = {}, {}
  rawset(mpPkg, 'getQuickKeys', function() return keys end)
  rawset(mpPkg, 'setQuickKeys', function(l) setKeys[#setKeys + 1] = l; keys = l end)
  rawset(mpPkg, 'getMapNotes', function() return notes end)
  rawset(mpPkg, 'setMapNotes', function(l) setNotes[#setNotes + 1] = l; notes = l end)
  local idn6 = require('scripts.mp.identity')
  local function sent(name)
    local n, body = 0, nil
    for _, c in ipairs(env6.calls.events) do if c.name == name then n = n + 1; body = c.body end end
    return n, body
  end
  local k, n = idn6.reportUi()
  check('both are sent the first time (keys through global, nine of them)', k == true and n == true
    and select(1, sent('mpQuickKeysOut')) == 1 and #select(2, sent('mpQuickKeysOut')).list == 9
    and select(2, sent('mpQuickKeysOut')).list[2].id == 'fire bite' and select(2, sent('mpQuickKeysOut')).list[9].type == 3
    and select(1, sent('PlayerMapNotes')) == 1 and select(2, sent('PlayerMapNotes')).list[1].note == 'Fargoth')
  k, n = idn6.reportUi()
  check('unchanged: nothing is sent again', k == false and n == false and select(1, sent('mpQuickKeysOut')) == 1)
  notes = { notes[1], { cell = '', x = 0, y = 0 }, { cell = 'Balmora', x = 1, y = 2, note = string.rep('a', 400) } }
  k, n = idn6.reportUi()
  check('a new note is sent, a cell-less one left out, a long text cut', k == false and n == true
    and #select(2, sent('PlayerMapNotes')).list == 2 and #select(2, sent('PlayerMapNotes')).list[2].note == 256)
  local wk, wn = idn6.applyUi({ keys = { { type = 2, id = 'ring_x' }, { type = 7, id = 'bad' } }, notes = {} })
  check('the record is written (bad key types unassigned) and seeds the diff (no echo)',
    wk == true and wn == true and #setKeys == 1 and #setKeys[1] == 9 and setKeys[1][1].id == 'ring_x'
    and setKeys[1][2].type == 3 and #setNotes[1] == 0 and select(1, idn6.reportUi()) == false)
  rawset(mpPkg, 'getQuickKeys', false); rawset(mpPkg, 'setQuickKeys', false)
  rawset(mpPkg, 'getMapNotes', false); rawset(mpPkg, 'setMapNotes', false)
  local ak, an = idn6.applyUi({ keys = {}, notes = {} })
  local rk, rn = idn6.reportUi()
  check('an engine without the bindings reports and applies nothing', not ak and not an and not rk and not rn)
  rawset(mpPkg, 'getQuickKeys', nil); rawset(mpPkg, 'setQuickKeys', nil)
  rawset(mpPkg, 'getMapNotes', nil); rawset(mpPkg, 'setMapNotes', nil)
  local idSrc = io.open('./openmw/files/data/scripts/mp/identity.lua'):read('*a')
  local glSrc = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('wired: the progression tick reports, the restore applies with the selection, global maps the ids both ways',
    idSrc:find('identity.reportUi() -- OT3-469', 1, true) ~= nil
    and idSrc:find('identity.applyUi(ui)', 1, true) ~= nil
    and glSrc:find("mp.sendEvent('PlayerQuickKeys', { list = list })", 1, true) ~= nil
    and glSrc:find("if type(record.quickKeys) == 'table' then -- OT3-469", 1, true) ~= nil)
end

-- ================================ identity.lua: the restore reports a class it could not apply
-- The other half of the live report -- "the class too". applyChargen sets the class from
-- record.appearance.class, then phase 2 writes record.stats.attributes over the rebuilt character
-- as `.base`. The class bonus baked into those saved bases is whatever class was current when they
-- were CAPTURED and is never reconciled against the class now displayed, so the two can disagree
-- with nothing checking. The reported sheet read Acrobat (favoured Agility+Endurance) while its
-- bases carried the +10 pair on Strength+Agility, which only Crusader and Archer produce.
print('identity.lua -- a class the restore could not apply is reported, not hidden')
local function saidClassMismatch(env)
  for _, line in ipairs(env.calls.prints) do
    if line:find('CLASS MISMATCH', 1, true) then return line end
  end
  return nil
end

-- The stub character is a nightblade; the doc claims acrobat. That is the divergence.
fresh()
env = stubs.install({})
local identity = require('scripts.mp.identity')
identity.applyRecord({ stats = {}, appearance = { class = 'acrobat' } })
identity.equipRetryTick(1.0)
check('a class the engine did not end up with is reported',
  saidClassMismatch(env) ~= nil,
  'the sheet would show one class while the stats came from another, silently')

-- Self-silencing: agreeing class must say NOTHING, or the log is noise on every healthy restore.
fresh()
env = stubs.install({})
identity = require('scripts.mp.identity')
identity.applyRecord({ stats = {}, appearance = { class = 'nightblade' } })
identity.equipRetryTick(1.0)
check('an agreeing class is silent', saidClassMismatch(env) == nil,
  'got: ' .. tostring(saidClassMismatch(env)))

-- ============================================================ quests.lua: global sync fairness
-- Morrowind gates most quests on mwscript globals, and this loop is how they travel. It walked
-- pairs(store) -- an order Lua explicitly does not define -- and sent at most 24 per tick, so
-- above 24 changing globals WHICH ones got through was arbitrary and a quest global could sit
-- unsent indefinitely behind churning ones while the log showed a healthy rate-limited sync.
-- Reachable, not theoretical: the game ships scripts that set values every other frame.
print('quests.lua -- no global starves behind churning ones')
fresh()
env = stubs.install({})
local quests = require('scripts.mp.quests')
quests.init({ playerFn = function() return nil end })

local function globalUpdates(calls)
  local out = {}
  for _, c in ipairs(calls.events) do
    if c.name == 'GlobalVarUpdate' then out[#out + 1] = c.body.name end
  end
  return out
end

-- Seed: the first pass records what exists without broadcasting it.
for i = 1, 40 do env.setGlobal('churn' .. i, 0) end
env.setGlobal('quest_important', 0)
quests.tick(0)
check('the seeding pass broadcasts nothing', #globalUpdates(env.calls) == 0,
  'replaying every existing global on connect is not a change')

-- Now change far more than one tick can carry, including the one that matters.
for i = 1, 40 do env.setGlobal('churn' .. i, 1) end
env.setGlobal('quest_important', 1)

-- Drain over several ticks. DIFF_INTERVAL is 1s, so advance a second each time.
local seen = {}
for t = 1, 6 do
  quests.tick(t)
  for _, n in ipairs(globalUpdates(env.calls)) do seen[n] = true end
end
check('the quest global is not starved by 40 churning ones', seen['quest_important'] == true,
  'it can wait behind them forever when the send order is undefined')
local missing = 0
for i = 1, 40 do if not seen['churn' .. i] then missing = missing + 1 end end
check('every changed global eventually sends', missing == 0, missing .. ' never sent')

-- The rate limit must still hold, or this trades starvation for a packet flood.
fresh()
env = stubs.install({})
quests = require('scripts.mp.quests')
quests.init({ playerFn = function() return nil end })
for i = 1, 100 do env.setGlobal('g' .. i, 0) end
quests.tick(0)
for i = 1, 100 do env.setGlobal('g' .. i, 1) end
quests.tick(1)
check('one tick still respects the send budget', #globalUpdates(env.calls) <= 24,
  'sent ' .. #globalUpdates(env.calls) .. ' in a single tick')

-- OT3-528: Random100 is re-rolled EVERY frame by Morrowind.esm's always-running `Main`
-- (`Set Random100 to Random, 101`). Sent, it was a one-shot per second that kept the outbox
-- from ever draining (s127/s134 waited for outboxDepth 0 forever) and a doc write per second.
print('quests.lua -- Random100 (this engine\'s per-frame dice) never travels (OT3-528)')
fresh()
package.loaded['scripts.mp.quests'] = nil
env = stubs.install({})
quests = require('scripts.mp.quests')
quests.init({ playerFn = function() return nil end })
env.setGlobal('Random100', 7)
env.setGlobal('quest_control', 0)
quests.tick(0)
for t = 1, 5 do env.setGlobal('Random100', 10 + t); quests.tick(t) end
env.setGlobal('quest_control', 1)
quests.tick(6)
quests.onGlobalWritten('Random100', 99) -- the engine's write hook reports it every frame too
local sentNames = globalUpdates(env.calls)
local r100 = 0
for _, n in ipairs(sentNames) do if string.lower(n) == 'random100' then r100 = r100 + 1 end end
check('a re-rolled Random100 is never sent (diff or write hook); a quest global still is',
  r100 == 0 and sentNames[#sentNames] == 'quest_control', table.concat(sentNames, ','))
quests.handlers.MP_GlobalVarSync({ globals = { Random100 = 55, quest_control = 2 } })
quests.handlers.MP_GlobalVarUpdate({ name = 'random100', value = 66 })
local gv = require('openmw.world').mwscript.getGlobalVariables()
check('...and a stored or relayed Random100 is never applied over the local roll (a quest global is)',
  gv.Random100 == 15 and gv.random100 == nil and gv.quest_control == 2,
  tostring(gv.Random100) .. ' ' .. tostring(gv.random100) .. ' ' .. tostring(gv.quest_control))

-- ============================================================ quests.lua: a rejoin keeps the journal (OT3-454)
-- A JournalEntry sent on a half-open socket is lost; the rejoin's JournalSync used to apply the
-- server's older stage as authoritative and walk the engine back. Same epoch: the engine's stage
-- stands and is sent again. A new epoch (a moderator's edit, a restore): the sync rules.
print('quests.lua -- the rejoin sync never rolls back a stage the server never heard (OT3-454)')
do
  local function rig()
    fresh()
    package.loaded['scripts.mp.quests'] = nil
    local e = stubs.install({})
    local engine = {} -- questId -> stage
    local qt = setmetatable({}, { __index = function(_, id)
      return setmetatable({ addJournalEntry = function(self, i) engine[id] = i end },
        { __index = function(_, k) if k == 'stage' then return engine[id] end end,
          __newindex = function(_, k, v) if k == 'stage' then engine[id] = v end end })
    end })
    e.types.Player.quests = function() return qt end
    e.types.Player.addTopic = function() end
    local q = require('scripts.mp.quests')
    local player = {}
    q.init({ playerFn = function() return player end })
    return q, e, engine
  end
  local function sent(e, from, name)
    local out = {}
    for i = from + 1, #e.calls.events do
      local c = e.calls.events[i]
      if c.name == name then out[#out + 1] = c.body end
    end
    return out
  end
  -- same epoch
  local q, e, engine = rig()
  q.handlers.MP_JournalSync({ quests = { a = 10 }, journalLog = {}, topics = {}, epoch = 'c1:' })
  q.onQuestUpdate('a', 20) -- sent... into a dead socket
  q.onQuestUpdate('b', 5)
  engine.a, engine.b = 20, 5
  q.reset()
  local from = #e.calls.events
  q.handlers.MP_JournalSync({ quests = { a = 10 }, journalLog = {}, topics = {}, epoch = 'c1:' })
  local resent = {}
  for _, b in ipairs(sent(e, from, 'JournalEntry')) do resent[b.questId] = b.index end
  check('same journal: the engine keeps the stage the server never heard', engine.a == 20, 'engine a=' .. tostring(engine.a))
  check('...and it is sent again, with the quest the server lacks entirely', resent.a == 20 and resent.b == 5,
    'a=' .. tostring(resent.a) .. ' b=' .. tostring(resent.b))
  -- a new epoch is authoritative
  q, e, engine = rig()
  q.handlers.MP_JournalSync({ quests = { a = 10 }, journalLog = {}, topics = {}, epoch = 'c1:' })
  q.onQuestUpdate('a', 20); engine.a = 20
  q.reset()
  from = #e.calls.events
  q.handlers.MP_JournalSync({ quests = { a = 10 }, journalLog = {}, topics = {}, epoch = 'c1:fixed' })
  check('a new journal revision (moderator, restore) moves the stage down', engine.a == 10, 'engine a=' .. tostring(engine.a))
  check('...and sends nothing back', #sent(e, from, 'JournalEntry') == 0)
  -- an older server (no epoch): as before
  q, e, engine = rig()
  q.handlers.MP_JournalSync({ quests = { a = 10 }, journalLog = {}, topics = {} })
  q.onQuestUpdate('a', 20); engine.a = 20
  q.reset()
  q.handlers.MP_JournalSync({ quests = { a = 10 }, journalLog = {}, topics = {} })
  check('no epoch from the server: the sync rules, as before', engine.a == 10)
  package.loaded['scripts.mp.quests'] = nil
end

-- ============================================================ quests.lua: dialogue lock edges
-- Source checks (the engine's UI and death paths cannot run here). A ForceGreeting opens the
-- window with no activation, so no lock was taken and every result of the conversation was
-- dropped as nobody's (backlog 226); an NPC killed mid-conversation left the window open on the
-- corpse (backlog 228); the interaction watch expired 6 s into a conversation so a dialogue
-- result's local writes never travelled (backlog 222).
print('quests.lua -- forced greetings take the lock, a dead partner closes the window, locals flush on release')
do
  local q = io.open('./openmw/files/data/scripts/mp/quests.lua'):read('*a')
  local pl = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local g = globalSrc()
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check('player.lua reports a Dialogue window that opened without an activation (mpDialogueForced)',
    pl:find("data.newMode == 'Dialogue' and not talking(data.oldMode) and data.arg", 1, true) ~= nil
    and pl:find("core.sendGlobalEvent('mpDialogueForced', { target = data.arg })", 1, true) ~= nil)
  check('global.lua routes mpDialogueForced to quests.onDialogueForced',
    g:find('mpDialogueForced = function(data)', 1, true) ~= nil and g:find('quests.onDialogueForced(data.target)', 1, true) ~= nil)
  check('quests.onDialogueForced requests the lock as forced, unless already held or pending',
    q:find('function quests.onDialogueForced(obj)', 1, true) ~= nil and q:find('requestLock(obj, true)', 1, true) ~= nil
    and q:find('if lockPending and lockPending.id == obj.id then return end', 1, true) ~= nil)
  check('a forced grant sets lockHeld/lockDisposition like the activation path and does not re-activate',
    q:find('lockAllowOnce = not forced and obj.id or nil', 1, true) ~= nil
    and q:find('if player and not forced then\n            lockGrantedAt = core.getRealTime()\n            lockGrantFrames = 0\n            obj:activateBy(player)', 1, true) ~= nil)
  check('a forced denial closes the window the other holder owns',
    q:find("if forced then%s+local player = playerObj%(%)%s+if player then pcall%(function%(%) player:sendEvent%('MP_CloseDialogue', {}%) end%) end") ~= nil)
  check('actors.lua hands every MP_ActorDeath to the quest layer',
    ac:find('if obj and deps.actorDeathFn then pcall(deps.actorDeathFn, obj) end', 1, true) ~= nil
    and g:find("actorDeathFn = function%(obj%)%s+quests.onActorDeath%(obj%)") ~= nil)
  check('#110 an essential NPC death names sKilledEssential on every client, inside pcall',
    g:find("pcall%(function%(%)%s+if types.NPC.objectIsInstance%(obj%) and types.NPC.record%(obj%).isEssential then%s+notice%(core.getGMST%('sKilledEssential'%)%)") ~= nil)
  check('quests.onActorDeath closes the window on the lock holder and releases the lock',
    q:find("function quests.onActorDeath(obj)", 1, true) ~= nil
    and q:find("lockHeld:isValid%(%) and lockHeld.id == obj.id%) then return end%s+local player = playerObj%(%)%s+if player then pcall%(function%(%) player:sendEvent%('MP_CloseDialogue', {}%) end%) end%s+quests.releaseLock%('dead'%)") ~= nil)
  check('player.lua removes the Dialogue mode on MP_CloseDialogue',
    pl:find("MP_CloseDialogue = function()", 1, true) ~= nil and pl:find("I.UI.removeMode('Dialogue')", 1, true) ~= nil)
  check('the lock grant arms an open-ended member-var watch and the release flushes it',
    q:find('until_ = math.huge', 1, true) ~= nil and q:find('armLockWatch(obj)', 1, true) ~= nil
    and q:find('local okf, errf = pcall(flushMemberVars, watch)', 1, true) ~= nil)
  check('the re-run activation does not shorten the conversation watch back to 6 s',
    q:find('if lockHeld and lockHeld.id == object.id and memberWatch[object.id] then return end', 1, true) ~= nil)
end
-- ============================================================ quests.lua: running global scripts (219)
print('quests.lua -- running global scripts are diffed, chargen never travels, the sync starts what is missing')
fresh()
package.loaded['scripts.mp.quests'] = nil -- fresh() keeps it; this needs a module bound to THIS stub
env = stubs.install({})
local running = { 'Sleepers', 'CharGenBed', 'Startup' }
env.mp.runningGlobalScripts = function() return running end
local startedIds = {}
env.mp.startGlobalScript = function(id) startedIds[#startedIds + 1] = id end
quests = require('scripts.mp.quests')
quests.init({ playerFn = function() return nil end })
local function scriptUpdates(calls)
  local out = {}
  for _, c in ipairs(calls.events) do if c.name == 'GlobalScriptsUpdate' then out[#out + 1] = c.body end end
  return out
end
quests.tick(0)
local ups = scriptUpdates(env.calls)
check('the first poll reports the full running list as started', #ups == 1 and #ups[1].started == 1 and ups[1].started[1] == 'sleepers',
  'a script started before the socket opened (Startup) would otherwise never be persisted')
check('chargen and startup scripts never travel', #ups == 1 and #ups[1].stopped == 0)
running = { 'Sleepers', 'VampireCheck' }
quests.tick(5)
ups = scriptUpdates(env.calls)
check('a newly started script is sent as started, nothing else', #ups == 2 and #ups[2].started == 1 and ups[2].started[1] == 'vampirecheck' and #ups[2].stopped == 0)
running = { 'VampireCheck' }
quests.tick(10)
ups = scriptUpdates(env.calls)
check('a script that ended is sent as stopped', #ups == 3 and ups[3].stopped[1] == 'sleepers' and #ups[3].started == 0)
quests.tick(15)
check('no change, no event', #scriptUpdates(env.calls) == 3)
quests.handlers.MP_GlobalScriptsSync({ running = { 'MoveMehra', 'chargenstate' } })
check('the join sync starts the campaign scripts and skips chargen ones', #startedIds == 1 and startedIds[1] == 'MoveMehra')

-- ============================================================ quests.lua: global script locals survive a relog (OT3-278)
print('quests.lua -- a running global script\'s locals are sent on change and restored once it runs again')
fresh()
package.loaded['scripts.mp.quests'] = nil
env = stubs.install({})
do
  local scripts = { sleepers = { vars = { state = 0, timer = 0 }, running = true } }
  env.world.mwscript.getGlobalScript = function(id)
    local sc = scripts[string.lower(id)]
    if not sc then return nil end
    return { isRunning = sc.running, variables = sc.vars }
  end
  env.mp.runningGlobalScripts = function() local out = {} for id, sc in pairs(scripts) do if sc.running then out[#out + 1] = id end end return out end
  env.mp.startGlobalScript = function() end
  local q = require('scripts.mp.quests')
  q.init({ playerFn = function() return nil end })
  local function varEvents()
    local out = {}
    for _, c in ipairs(env.calls.events) do if c.name == 'GlobalScriptVars' then out[#out + 1] = c.body end end
    return out
  end
  q.tick(0)
  check('the first poll sends the locals once', #varEvents() == 1 and varEvents()[1].id == 'sleepers' and varEvents()[1].vars.state == 0)
  scripts.sleepers.vars.state = 30
  q.tick(5)
  local ev = varEvents()
  check('a change sends only what changed', #ev == 2 and ev[2].vars.state == 30 and ev[2].vars.timer == nil)
  q.tick(10)
  check('no change, no event', #varEvents() == 2)
  -- Relog: the engine starts the script fresh; the server hands the kept locals back.
  scripts.sleepers = { vars = { state = 0, timer = 0 }, running = false }
  q.handlers.MP_GlobalScriptsSync({ running = { 'sleepers' }, vars = { sleepers = { state = 30, timer = 2 } } })
  q.tick(10.1)
  check('not restored before the script runs', scripts.sleepers.vars.state == 0)
  scripts.sleepers.running = true
  q.tick(10.2)
  check('restored the moment it runs', scripts.sleepers.vars.state == 30 and scripts.sleepers.vars.timer == 2)
  q.tick(15)
  check('a restore is not echoed back as a change', #varEvents() == 2)
end

-- ============================================================ quests.lua: the server's script-class table (OT3-282)
print('quests.lua -- the checked-in table loads first; MP_ScriptClasses replaces it once, whole, on its last part')
fresh()
package.loaded['scripts.mp.quests'] = nil
env = stubs.install({})
local classCalls = {}
env.mp.setScriptClasses = function(t) classCalls[#classCalls + 1] = t end
quests = require('scripts.mp.quests')
quests.init({ playerFn = function() return nil end })
check('the checked-in (empty) table is applied at load', #classCalls == 1 and #classCalls[1].world == 0 and #classCalls[1].client == 0)
quests.handlers.MP_ScriptClasses({ world = { 'doorlock' }, client = { 'chargen_a' }, both = {}, part = 1, parts = 2 })
check('a first part of two applies nothing yet', #classCalls == 1, 'a half table would mark the second half Unclassified')
quests.handlers.MP_ScriptClasses({ world = { 'lookout' }, client = {}, both = { 'main' }, part = 2, parts = 2 })
local applied = classCalls[2]
check('the last part applies the merged table once', #classCalls == 2 and applied ~= nil
  and #applied.world == 2 and applied.world[1] == 'doorlock' and applied.world[2] == 'lookout'
  and #applied.client == 1 and applied.client[1] == 'chargen_a' and #applied.both == 1 and applied.both[1] == 'main')
quests.handlers.MP_ScriptClasses({ world = { 'x' } })
check('a single unnumbered frame is a whole table', #classCalls == 3 and #classCalls[3].world == 1 and #classCalls[3].client == 0)
env.mp.setScriptClasses = function() error('boom') end
local okThrow = pcall(quests.handlers.MP_ScriptClasses, { world = { 'y' }, part = 1, parts = 1 })
check('a failing engine binding is guarded, not raised', okThrow)

-- ============================================================ quests.lua: world-class globals stay off the character (OT3-285)
print('quests.lua -- a client never reports a world-class global script; the peer still does')
for _, sys in ipairs({ false, true }) do
  fresh()
  package.loaded['scripts.mp.quests'] = nil
  env = stubs.install({ system = sys })
  local runningNow = { 'Sleepers', 'DoorLockTimer' }
  env.mp.runningGlobalScripts = function() return runningNow end
  env.mp.setScriptClasses = function() end
  quests = require('scripts.mp.quests')
  quests.init({ playerFn = function() return nil end })
  quests.handlers.MP_ScriptClasses({ world = { 'doorlocktimer' }, client = { 'sleepers' }, both = {}, part = 1, parts = 1 })
  quests.tick(0)
  local u = scriptUpdates(env.calls)
  local got = {}
  for _, id in ipairs(u[1] and u[1].started or {}) do got[id] = true end
  if sys then
    check('the peer reports a world-class script it runs', #u == 1 and got.doorlocktimer and got.sleepers)
  else
    check('a client reports its own scripts but not the world-class one', #u == 1 and got.sleepers and not got.doorlocktimer)
  end
end

-- ============================================================ every mp script: declaration order
-- A `handlers.X = function ... end` placed ABOVE `local handlers = {}` does not assign into that
-- table. It indexes a GLOBAL called `handlers`, which is nil, and the whole module fails at LOAD
-- -- taking every script that requires it down with it. `loadfile` cannot see this: it compiles
-- the chunk and never runs the top level. This happened for real (objects.lua, the pickup veto:
-- the handler was written 200 lines above the declaration and parsed perfectly). Pure text, so
-- it runs without the engine, and it covers every local table, not just `handlers`.
print('scripts/mp/*.lua -- no local table is assigned into before it is declared')
local function assignedBeforeDeclared(src)
  local decl, bad, n = {}, {}, 0
  for line in (src .. '\n'):gmatch('(.-)\n') do
    n = n + 1
    local name = line:match('^local%s+([%a_][%w_]*)%s*=%s*{')
    if name and not decl[name] then decl[name] = n end
  end
  n = 0
  for line in (src .. '\n'):gmatch('(.-)\n') do
    n = n + 1
    local name = line:match('^%s*([%a_][%w_]*)%.[%a_][%w_]*%s*=')
    if name and decl[name] and n < decl[name] then bad[#bad + 1] = name .. ' at line ' .. n .. ' (declared at ' .. decl[name] .. ')' end
  end
  return bad
end
-- The guard must be able to FAIL: the exact shape of the real bug, inline.
local negative = assignedBeforeDeclared('local x = 1\nhandlers.foo = function() end\nlocal handlers = {}\nhandlers.bar = 1\n')
check('the scan catches an assignment above the declaration', #negative == 1 and negative[1]:find('^handlers at line 2') ~= nil,
  table.concat(negative, '; '))
local mpFiles = {}
local ls = io.popen('ls ./openmw/files/data/scripts/mp/*.lua 2>/dev/null')
if ls then for path in ls:lines() do mpFiles[#mpFiles + 1] = path end; ls:close() end
check('the mp scripts were found', #mpFiles >= 10, #mpFiles .. ' files')
for _, path in ipairs(mpFiles) do
  local f = io.open(path); local src = f:read('*a'); f:close()
  local bad = assignedBeforeDeclared(src)
  check(path:match('([^/]+)$') .. ' assigns into no table before declaring it', #bad == 0, table.concat(bad, '; '))
end

-- A `local function f` is nil above its own line: a call to it from an earlier function is a
-- runtime "attempt to call a nil value" the stubs only reach if that path executes. Caught
-- 2026-09-11 in quests.lua (npcAddr used by the member-var poller, declared 20 lines lower).
-- Static, so it needs no path to execute: every `local function NAME` in a file, and every
-- bare `NAME(` above that line that is not itself a declaration or a field access.
local function calledBeforeDeclared(src)
  local decl, bad, n = {}, {}, 0
  for line in (src .. '\n'):gmatch('(.-)\n') do
    n = n + 1
    local name = line:match('^local%s+function%s+([%a_][%w_]*)%s*%(')
    if name and not decl[name] then decl[name] = n end
  end
  n = 0
  for line in (src .. '\n'):gmatch('(.-)\n') do
    n = n + 1
    local code = line:gsub('%-%-.*$', '')
    for pre, name in code:gmatch('([^%w_%.:]?)([%a_][%w_]*)%s*%(') do
      if decl[name] and n < decl[name] and pre ~= '.' and pre ~= ':'
        and not code:match('^%s*local%s+function%s+' .. name .. '%s*%(')
        and not code:match('function%s+' .. name .. '%s*%(') then
        bad[#bad + 1] = name .. ' at line ' .. n .. ' (declared at ' .. decl[name] .. ')'
      end
    end
  end
  return bad
end
local negCall = calledBeforeDeclared('local function a()\n  return b()\nend\nlocal function b() return 1 end\n')
check('the scan catches a call above the local function declaration', #negCall == 1 and negCall[1]:find('^b at line 2') ~= nil,
  table.concat(negCall, '; '))
for _, path in ipairs(mpFiles) do
  local f = io.open(path); local src = f:read('*a'); f:close()
  local bad = calledBeforeDeclared(src)
  check(path:match('([^/]+)$') .. ' calls no local function above its declaration', #bad == 0, table.concat(bad, '; '))
end

-- ============================================ item states: one entry per stack (233, 234)
-- An index over stateful stacks was not an identity: one Soultrap kill on the peer filled all
-- three gems of a stack, two daggers of one record swapped conditions on every relog. Every
-- stack now sends {n=count,...}; the appliers walk the stacks in order and split a stack that
-- is bigger than its entry. A lockpick/probe/repair/light is tagged `own` (233): it wears only
-- on the client, so the server must not treat the drop as a raise-only refusal.
print('identity.lua -- item states carry n per stack, own for tools')
do
  fresh()
  env = stubs.install({})
  env.types.Lockpick = { name = 'Lockpick' }
  local id = require('scripts.mp.identity')
  id.markBaselineReady()
  env.setInventory({
    { recordId = 'pick_apprentice', count = 1, type = env.types.Lockpick, itemData = { condition = 10 } },
    { recordId = 'misc_soulgem_common', count = 1, itemData = { soul = 'scamp' } },
    { recordId = 'misc_soulgem_common', count = 2, itemData = {} },
    { recordId = 'gold_001', count = 40 },
  })
  id.tick(0)
  local inv
  for _, c in ipairs(env.calls.events) do if c.name == 'mpInventoryOut' then inv = c.body end end
  check('an inventory snapshot went out (mpInventoryOut, via global for the record registry)', inv ~= nil)
  local st = inv and inv.itemStates or {}
  local pick = st.pick_apprentice and st.pick_apprentice[1]
  check('a lockpick entry is tagged own with its condition and n',
    pick ~= nil and pick.own == true and pick.condition == 10 and pick.n == 1,
    pick and (tostring(pick.own) .. '/' .. tostring(pick.condition) .. '/' .. tostring(pick.n)) or 'nil')
  check('...and names its kind (t) so the server can check it (340)', pick ~= nil and pick.t == 'Lockpick', tostring(pick and pick.t))
  local gems = st.misc_soulgem_common or {}
  check('a filled gem and a stateless stack of two are two entries, in order',
    #gems == 2 and gems[1].n == 1 and gems[1].soul == 'scamp' and gems[2].n == 2 and gems[2].soul == nil,
    '#gems=' .. #gems)
  local gold = st.gold_001 or {}
  check('a stateless stack is a bare {n} (positions stay stable)', #gold == 1 and gold[1].n == 40 and gold[1].own == nil)
end

print('global.lua -- applyItemStates splits a stack to fit an entry; the peer report round-trips')
do
  local f = { read = function() return globalSrc() end, close = function() end }
  local src = f:read('*a'):gsub('\r\n', '\n'); f:close()
  local applyChunk = src:match('(local function applyItemStates%(.-\nend\n)')
  local snapChunk = src:match('(local function snapAvatarItemStates%(.-\nend\n)')
  check('applyItemStates and snapAvatarItemStates were found', applyChunk ~= nil and snapChunk ~= nil)
  -- A simple fake inventory: split() hands back a NEW object carrying the same itemData, and
  -- moveInto appends. NOT the engine's timing (the engine lowers a split's source AT ONCE and
  -- lands a moveInto at the END of the frame -- objectbindings.cpp): the engine-accurate model is
  -- frameworld.lua, and the same-frame cases are tested against it under 'reconcile.lua'. This
  -- block pins that global.lua's applyItemStates reaches reconcile.applyItemStates.
  local function fakeInventory(items)
    local inv = { items = items }
    function inv:getAll() return self.items end
    local function mk(recordId, count, data)
      local it = { recordId = recordId, count = count, itemData = data }
      function it:split(n)
        local copy = {}
        for k, v in pairs(self.itemData) do copy[k] = v end
        local piece = mk(self.recordId, n, copy)
        piece.fromSplit = self
        return piece
      end
      function it:moveInto(target)
        if self.fromSplit then self.fromSplit.count = self.fromSplit.count - self.count end
        target.items[#target.items + 1] = self
      end
      return it
    end
    for i, it in ipairs(items) do items[i] = mk(it.recordId, it.count, it.itemData or {}) end
    return inv
  end
  -- `types` is the chunk's only upvalue, in the engine's shape: Item.itemData(obj) is a FUNCTION
  -- on types.Item. Every reader used `obj.itemData`, which is nil on a real GameObject, so no
  -- condition, charge or soul ever left a client (s160 nil/nil/nil in #105).
  local fakeTypes = { Item = { itemData = function(it) return it.itemData end }, Actor = { inventory = function(obj) return obj end } }
  local ok, applyItemStates = pcall(function()
    package.loaded['scripts.mp.reconcile'] = nil
    return assert((loadstring or load)('local types, reconcile = ...\n' .. applyChunk .. '\nreturn applyItemStates'))(fakeTypes, require('scripts.mp.reconcile'))
  end)
  check('applyItemStates loads', ok and type(applyItemStates) == 'function', tostring(applyItemStates))
  if type(applyItemStates) == 'function' then
    local inv = fakeInventory({ { recordId = 'misc_soulgem_common', count = 3 } })
    local n = applyItemStates(inv, 'misc_soulgem_common', { { n = 1, soul = 'scamp' }, { n = 2 } })
    check('one entry wrote a state', n == 1, 'n=' .. tostring(n))
    check('the stack of 3 became a souled 1 and an empty 2',
      #inv.items == 2 and inv.items[1].count == 2 and inv.items[1].itemData.soul == nil
        and inv.items[2].count == 1 and inv.items[2].itemData.soul == 'scamp',
      #inv.items .. ' stacks')
    -- Two daggers, two conditions: each lands on its own stack, none on both.
    local inv2 = fakeInventory({ { recordId = 'iron_dagger', count = 1 }, { recordId = 'iron_dagger', count = 1 } })
    applyItemStates(inv2, 'iron_dagger', { { n = 1, condition = 300 }, { n = 1, condition = 12 } })
    check('two same-record stacks keep their own conditions',
      inv2.items[1].itemData.condition == 300 and inv2.items[2].itemData.condition == 12)
    -- A pre-234 doc entry (no n) still takes the whole stack.
    local inv3 = fakeInventory({ { recordId = 'iron_dagger', count = 1 } })
    applyItemStates(inv3, 'iron_dagger', { { condition = 5 } })
    check('an entry without n applies to the whole stack, as before', inv3.items[1].itemData.condition == 5 and #inv3.items == 1)
    -- The peer's report of that inventory: exactly one filled entry, the empty stack kept as {n}.
    local ok2, snap = pcall(function()
      -- OT3-447: the walk also counts bound items (shared.isBoundRecord, core passed through).
      local fakeShared = { isBoundRecord = function(_, id) return string.lower(id) == 'bound_dagger' end }
      return assert((loadstring or load)('local types, worldmp, shared, core = ...\n' .. snapChunk .. '\nreturn snapAvatarItemStates'))(fakeTypes, {}, fakeShared, {})
    end)
    check('snapAvatarItemStates loads', ok2 and type(snap) == 'function', tostring(snap))
    if type(snap) == 'function' then
      local states = snap(inv)
      local gems = states.misc_soulgem_common or {}
      local filled = 0
      for _, e in ipairs(gems) do if e.soul then filled = filled + 1 end end
      check('the peer reports the 3-stack as two entries with exactly one filled gem',
        #gems == 2 and filled == 1 and gems[1].n == 2 and gems[2].n == 1 and gems[2].soul == 'scamp',
        '#gems=' .. #gems .. ' filled=' .. filled)
      local _, bound = snap(fakeInventory({ { recordId = 'Bound_Dagger', count = 1 }, { recordId = 'iron_dagger', count = 1 } }))
      local _, none = snap(inv)
      check('OT3-447: the peer walk counts the bound dagger on the avatar (one copy), and nothing else',
        bound.bound_dagger == 1 and bound.iron_dagger == nil and next(none) == nil)
    end
  end
  -- Wiring: the owner's copy is applied in the GLOBAL script (split() is global-context), and
  -- every applier goes through the one walker.
  check('MP_SelfItemStates applies in global.lua and no longer forwards to player.lua',
    src:find("MP_SelfItemStates = function(data)\n        local player = playerScript()", 1, true) ~= nil
      and not src:find("toPlayer('MP_SelfItemStates'", 1, true))
  local uses = 0
  for _ in src:gmatch('pcall%(applyItemStates, inventory') do uses = uses + 1 end
  check('avatar apply, relog restore and MP_SelfItemStates all use applyItemStates', uses == 3, 'uses=' .. uses)
  local p = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  check('player.lua no longer carries its own item-state applier', not p:find('d.enchantmentCharge = st.charge', 1, true))
  check("player.lua answers itemstates:<id> with every stack's state", p:find("'^itemstate(s?):(.+)$'", 1, true) ~= nil)
  -- THE API SHAPE. mwlua/itemdata.cpp binds itemData as a function on types.Item; `obj.itemData`
  -- on a GameObject is nil, and every reader used that form (#105: s160 probed nil/nil/nil, the
  -- setcond: write threw inside its pcall, no wear/charge/soul ever reached the doc or a drop).
  local propReads = {}
  for _, f in ipairs({ 'global', 'identity', 'objects', 'player', 'avatar', 'puppet', 'actors', 'world' }) do
    local fh = io.open('./openmw/files/data/scripts/mp/' .. f .. '.lua')
    if fh then
      local body = fh:read('*a'); fh:close()
      for line in body:gmatch('[^\n]+') do
        local stripped = line:gsub('%-%-.*$', ''):gsub('types%.Item%.itemData', '')
        if stripped:find('%.itemData') then propReads[#propReads + 1] = f .. ': ' .. line end
      end
    end
  end
  check('every item-state reader calls types.Item.itemData(obj), never obj.itemData', #propReads == 0, table.concat(propReads, ' | '))
end

-- ============================================ mp.omwscripts: one line per script path
-- The engine keeps only the LAST line naming a path (components/lua/configuration.cpp), so
-- `NPC: x.lua` followed by `CREATURE: x.lua` attaches x.lua to creatures only. companion.lua
-- sat like that for weeks: no NPC ever carried it, and no companion ever followed anyone.
print('mp.omwscripts -- every script path is listed once')
do
  local f = io.open('./openmw/files/data/mp.omwscripts'); local cfg = f:read('*a'); f:close()
  local seen, dups = {}, {}
  for line in cfg:gmatch('[^' .. string.char(10) .. ']+') do
    line = line:gsub(string.char(13) .. '$', '')
    if not line:match('^%s*#') and not line:match('^%s*%+') then
      local path = line:match(':%s*(%S+%.lua)%s*$')
      if path then
        if seen[path] then dups[#dups + 1] = path end
        seen[path] = true
      end
    end
  end
  check('no script path appears on two lines (the first is silently dropped)', #dups == 0, table.concat(dups, ', '))
  -- ...AND EVERY PATH IS BAKED INTO THE NATIVE PEER. The browser bake copies scripts/mp/ whole
  -- (wasm-build/link-openmw.sh); the peer's resources/vfs come from files/data/CMakeLists.txt,
  -- one line per file. companion.lua was never added there: the peer ran without it for four
  -- days ("Resource 'scripts/mp/companion.lua' not found" in every Jenkins peer log), so the
  -- holder never reported a follow, a fight or a scripted travel, and the harness's script
  -- sync (which hid this locally) fails under Jenkins.
  local cm = io.open('./openmw/files/data/CMakeLists.txt'):read('*a')
  local missing = {}
  for path in pairs(seen) do
    if not cm:find(string.char(10) .. '%s*' .. path:gsub('%.', '%%.') .. '%s*' .. string.char(10)) then missing[#missing + 1] = path end
  end
  check('every mp.omwscripts path is listed in files/data/CMakeLists.txt (the peer image)', #missing == 0, table.concat(missing, ', '))
end

-- ============================================ backlog 453: the Follow activation gate
-- AiFollow::execute only ever turns mActive ON, and only while the leader is within
-- followDistance + 384 and in line of sight. A claim that arrives after the player has walked
-- off leaves the package permanently inactive and the companion rooted -- the peer log showed
-- "dest 1025 away; pos=(-12239,-70993,93)" repeating forever. companion.lua re-issues the
-- package once the leader is back in range; these pin the condition AND its bound, because an
-- unbounded re-issue would restart the package every poll for every NPC in every cell.
print('companion.lua -- a stalled Follow is re-issued when the leader comes back in range (453)')
do
  local cp = io.open('./openmw/files/data/scripts/mp/companion.lua'):read('*a')
  check('companion.lua re-issues a Follow only while the actor has NOT moved and the leader is in range',
    cp:find('local function reissueStalledFollow()', 1, true) ~= nil
      and cp:find('if moved then return end', 1, true) ~= nil
      and cp:find('if not okd or dist >= REISSUE_RANGE then return end', 1, true) ~= nil
      and cp:find("I.AI.startPackage({ type = 'Follow', target = target })", 1, true) ~= nil)
  check('the re-issue is bounded: MP only, at most one every few seconds, under the engine range',
    cp:find('if not (mpapi.isEnabled and mpapi.isEnabled()) then return end', 1, true) ~= nil
      and cp:find('if lastReissue and now - lastReissue < REISSUE_EVERY then return end', 1, true) ~= nil
      and tonumber(cp:match('local REISSUE_EVERY = (%d+)')) >= 2
      and tonumber(cp:match('local REISSUE_RANGE = (%d+)')) <= 450)
  check('it is driven from the 1 Hz poll, not from a bare onUpdate', cp:find('nextPoll = now + POLL', 1, true) < cp:find('            reissueStalledFollow()', 1, true))
  -- Escort is NOT re-issued: aiescort.cpp re-tests isInEscortRange every frame, so it resumes
  -- by itself -- and re-issuing it from here would need the destination, which only the
  -- holder's original claim carries.
  check('Escort is left alone (it has no activation latch, and its destination lives upstream)',
    cp:find("startPackage({ type = 'Escort'", 1, true) == nil)
end

print('actors.lua / global.lua -- scale: one actor scan per tick, chunked batches, a detach without the script is a no-op')
do
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  local g = globalSrc()
  -- Backlog 267: the holder bucketed nothing and rescanned every active actor once per held
  -- cell per tick, with a fresh pcall closure per actor per read.
  check('actors.tick buckets activeActors by cell ONCE and hands each held cell its list',
    ac:find("guard.entry('actors.actorsByCell', function() return next(held) and actorsByCell() or nil end)", 1, true) ~= nil
    and ac:find("guard.entry('actors.broadcastCell', broadcastCell, cellKey, cell.epoch, cell, now, byCell[cellKey] or {})", 1, true) ~= nil
    and ac:find('local function broadcastCell(cellKey, epoch, cell, now, live)', 1, true) ~= nil)
  check('actorPose pcalls module-level functions, not per-actor closures',
    ac:find('pcall(speedsOf, obj)', 1, true) ~= nil
    and ac:find('pcall(stanceOf, obj)', 1, true) ~= nil
    and not ac:find('local function actorPose(obj).-pcall%(function'))
  -- Backlog 271: the wire count is a u8; a cell of 256+ actors left the rest frozen.
  check('broadcastCell sends a big cell as several batches of at most 255',
    ac:find('for i = 1, #batch, 255 do', 1, true) ~= nil
    and ac:find('mp.sendActorMoveBatch(epoch, { table.unpack(batch, i, math.min(i + 254, #batch)) })', 1, true) ~= nil)
  -- s125 (#90/#91): removeScript threw on a creature that no longer had puppet.lua.
  check('mpPuppetDetached is a no-op on a body without puppet.lua',
    g:find("obj:hasScript('scripts/mp/puppet.lua') then", 1, true) ~= nil
    and g:find("pcall(obj.removeScript, obj, 'scripts/mp/puppet.lua')", 1, true) ~= nil)
end

-- ============================================ backlog 256-263: the information layer
print('information layer -- journal dates, map memory, menus, levels (backlog 256-263)')
do
  local q = io.open('./openmw/files/data/scripts/mp/quests.lua'):read('*a')
  local w = io.open('./openmw/files/data/scripts/mp/world.lua'):read('*a')
  local g = globalSrc()
  local p = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  -- 257: the dated log is replayed in order, through the stamping binding when it exists.
  check('JournalSync replays journalLog with ipairs before the quest map',
    (q:find("for _, e in ipairs(data.journalLog or {})", 1, true) or math.huge)
      < (q:find("for questId, index in pairs(data.quests or {})", 1, true) or 0))
  check('applyJournalEntry stamps through mp.addJournalEntryAt when stamped, else addJournalEntry',
    q:find('if stamp then', 1, true) ~= nil
      and q:find('mp.addJournalEntryAt(questId, index, stamp.d, stamp.m, stamp.dm)', 1, true) ~= nil
      and q:find('quest:addJournalEntry(index)', 1, true) ~= nil)
  check('a pre-player entry keeps its stamp and order through the retry',
    q:find("for _, e in ipairs(retry) do guard.entry('quests.pendingApply', applyJournalEntry, e.q, e.i, e.stamp, e.regress) end", 1, true) ~= nil)
  -- 259: only a named exterior becomes a visited location.
  local h = w:match('handlers%.MP_WorldMapExplored = function%(data%)(.-)\nend')
  check('MP_WorldMapExplored skips unnamed cells', h ~= nil
    and h:find("local name = okc and cell and cell.name or ''", 1, true) ~= nil
    and h:find("if name ~= '' then", 1, true) ~= nil and not h:find('local name = key', 1, true))
  -- 260: the welcome record's explored keys ride the same handler.
  check('the rejoin restore replays record.explored through MP_WorldMapExplored',
    g:find('worldmp.handlers.MP_WorldMapExplored({ cellKeys = record.explored })', 1, true) ~= nil)
  -- 263: the use bit is masked in a menu; the harness's forced press is not.
  check('inputTick masks the use bit while a UI mode is open',
    p:find('pcall(function() inMenu = I.UI.getMode() ~= nil end)', 1, true) ~= nil
      and p:find('if (c.use and c.use ~= 0 and not inMenu) or now < forceUseUntil then flags = flags + 8 end', 1, true) ~= nil)
  -- 256: the harness can spend a level.
  check("player.lua answers levelup:<a,b,c> with mp.applyLevelup",
    p:find("cmd:match('^levelup:(.+)$')", 1, true) ~= nil and p:find('mp.applyLevelup(attrs)', 1, true) ~= nil)
end

print('actors.lua / objects.lua -- NPC fidelity: run bit from motion, the dead skip the grant, pitch streams, peer polls doors')
do
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  local ob = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  -- #286: types.Actor.isRunning does not exist; bit 0 comes from speed vs walk speed.
  check('actorPose sets the run bit from animVel, never from a nonexistent isRunning',
    ac:find('if isNpc then running = animVel > 1.05 end', 1, true) ~= nil and ac:find('if running then flags = flags + 1 end', 1, true) ~= nil
    and not ac:find('pcall(isRunning', 1, true))
  -- #287: a dead snapshot entry is not teleported + re-killed at every re-anchor.
  check('the authority grant loop skips dead snapshot entries',
    ac:find('local obj = (not a.dead) and actorOf(a) or nil', 1, true) ~= nil)
  -- #291: the wire carries pitch; a flyer's pitch is read, not zeroed.
  check('actorPose streams the actor pitch',
    ac:find('pitch = obj.rotation:getPitch()', 1, true) ~= nil
    and not ac:find('pitch = 0,', 1, true))
  -- #289: the peer's 1 Hz poll reads door state over held cells and mutes network applies.
  check('the peer polls getDoorState over held cells and the DoorState apply mutes the poll',
    ob:find("sendAddressed('DoorState', obj, { open = open })", 1, true) ~= nil
    and ob:find('for _, c in ipairs(deps.heldCellsFn()) do addCell(c) end', 1, true) ~= nil
    and ob:find('doorStateWatch[obj.id] = data.open', 1, true) ~= nil
    and ac:find('function actors.heldCells()', 1, true) ~= nil)
end

print('melee depth -- armour/block progression rides the avatar, the stagger keeps the tap, the bar drop plays the blow (307, 309, 310)')
do
  local av = io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  local g = globalSrc()
  local p = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local pp = io.open('./openmw/files/data/scripts/mp/puppet.lua'):read('*a')
  local cl = io.open('./openmw/files/data-mw/scripts/omw/combat/local.lua'):read('*a')
  local clm = io.open('./fsroot/resources/vfs-mw/scripts/omw/combat/local.lua'):read('*a')
  -- #307: the engine's combat script asks the avatar interface when it has no SkillProgression.
  check('omw/combat/local.lua routes an armour use to I.MPAvatar when SkillProgression is absent',
    cl:find('elseif I.MPAvatar then', 1, true) ~= nil and cl:find('I.MPAvatar.skillUsed(skillid, 0)', 1, true) ~= nil)
  check('the fsroot mirror of combat/local.lua is the same file', cl == clm)
  check('avatar.lua provides the MPAvatar interface and takes _onSkillUse',
    av:find("interfaceName = 'MPAvatar'", 1, true) ~= nil and av:find('skillUsed = forwardSkillUse', 1, true) ~= nil
    and av:find('_onSkillUse = forwardSkillUse', 1, true) ~= nil)
  local fam = av:match('local SKILL_USE_FORWARDED = (%b{})')
  check('avatar.lua forwards the armour/block family only',
    fam ~= nil and fam:find('block = true', 1, true) ~= nil and fam:find('unarmored = true', 1, true) ~= nil
    and fam:find('heavyarmor = true', 1, true) ~= nil and not fam:find('blade', 1, true)
    and av:find('if not (SKILL_USE_FORWARDED[skillid] or (WEAPON_SKILL_HIT[skillid] and (useType or 0) == 0)) then return end', 1, true) ~= nil, tostring(fam))
  -- OT3-447: the weapon skills follow the avatar's real hit; the owner drops its own roll's use.
  local wfam = av:match('local WEAPON_SKILL_HIT = (%b{})')
  check("avatar.lua forwards a weapon skill's successful hit; player.lua drops the local one",
    wfam ~= nil and wfam:find('longblade = true', 1, true) ~= nil and wfam:find('marksman = true', 1, true) ~= nil
    and p:find("if type(params) == 'table' and (params.useType or 0) == 0 and params.mpForwarded ~= true then return false end", 1, true) ~= nil
    and p:find("addSkillUsedHandler(guard.hook('player.weaponUseGate', weaponUseGate))", 1, true) ~= nil, tostring(wfam))
  check('global.lua sends the use to the server as AvatarSkillUse with the owner id',
    g:find("mp.sendEvent('AvatarSkillUse', { id = id, skill = data.skill, useType = data.useType or 0 })", 1, true) ~= nil)
  -- THE DELIVERY INVARIANT. Server events reach Lua ONLY as global events (netmanager.cpp:
  -- addGlobalEvent("MP_" + name)), so an MP_ handler in player.lua fires only if some script
  -- forwards it (global.lua's toPlayer, or an object's sendEvent). #307 shipped with the
  -- server sending SelfSkillUse and player.lua counting it, both tested, and the forward
  -- between them missing: armour and block never progressed. Asserted for every handler.
  do
    local all = {}
    for _, name in ipairs({ 'global', 'actors', 'admin', 'avatar', 'combat', 'companion', 'identity', 'net', 'objects', 'puppet', 'quests', 'social', 'world', 'scriptfx' }) do
      local f = io.open('./openmw/files/data/scripts/mp/' .. name .. '.lua')
      if f then all[#all + 1] = f:read('*a'); f:close() end
    end
    local senders = table.concat(all, '\n')
    local orphans = {}
    for h in p:gmatch('\n%s+(MP_[%w_]+) = function') do
      if not (senders:find("toPlayer('" .. h .. "'", 1, true) or senders:find("sendEvent('" .. h .. "'", 1, true)
          or p:find("sendEvent('" .. h .. "'", 1, true)) then orphans[#orphans + 1] = h end
    end
    check('every MP_ handler in player.lua is forwarded by some script (server events arrive at global only)',
      #orphans == 0, table.concat(orphans, ', '))
  end
  check('player.lua counts MP_SelfSkillUse through I.SkillProgression',
    p:find('MP_SelfSkillUse = function(data)', 1, true) ~= nil
    and p:find('pcall(I.SkillProgression.skillUsed, data.skill, { useType = data.useType or 0, mpForwarded = true })', 1, true) ~= nil)
  -- #309: the use latch survives a stagger.
  check('avatar.lua keeps useLatch armed while the body is knocked down or in hit recovery',
    av:find('if not (mp.isKnockedDown(self.object)) then useLatch = false end', 1, true) ~= nil
    and not av:find('\n            useLatch = false\n', 1, true))
  -- #310: the feel comes from the bar drop, never from the local roll.
  check('puppet.lua no longer plays the local roll (no miss sound at all)',
    not pp:find("playSound3d('miss'", 1, true) and pp:find('lastSwingAt = core.getRealTime()', 1, true) ~= nil)
  check('puppet.lua plays Health Damage on an hp drop and a hand-to-hand hit on a fatigue-only drop after a swing',
    pp:find("if hpDrop then", 1, true) ~= nil and pp:find("core.sound.playSound3d('Health Damage', self)", 1, true) ~= nil
    and pp:find("elseif ftDrop and recent then", 1, true) ~= nil
    and pp:find("'Hand To Hand Hit' or 'Hand To Hand Hit 2'", 1, true) ~= nil
    and pp:find('if recent and lastSwingPos and I.Combat and I.Combat.spawnBloodEffect then', 1, true) ~= nil)
  -- #325: the peer rules follow the LAST SimReady, not the join-time flag.
  check('global.lua peer rules read the last SimReady (325)',
    g:find('if M.lastSimReady ~= nil then simulated = M.lastSimReady end', 1, true) ~= nil
    and g:find('av.lastSimReady = (data and data.ready) == true', 1, true) ~= nil
    and g:find('av.lastSimReady = nil', 1, true) ~= nil)
  -- #328: a degraded puppet keeps its script and cancels every swing.
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check('puppet.lua stays attached in degraded mode with the hit intercept armed (328)',
    pp:find('if degraded then return false end', 1, true) ~= nil
    and pp:find('MP_Detach = function(data)', 1, true) ~= nil
    and pp:find('degraded = data and data.degraded == true', 1, true) ~= nil
    and pp:find('if degraded then return end', 1, true) ~= nil
    and pp:find('actorKey = actorKey or degradedKey', 1, true) ~= nil
    and ac:find('for key in pairs(held) do detachActorPuppetsInCell(key, true) end', 1, true) ~= nil
    and ac:find("sendEvent('MP_Detach', { degraded = degraded == true })", 1, true) ~= nil)
  -- #330: the peer's per-player tables shrink on leave.
  check('global.lua drops avatarDocs and remoteIdentity on MP_PlayerLeaveWorld (330)',
    g:find('avatarDocs[data.id] = nil', 1, true) ~= nil and g:find('remoteIdentity[data.id] = nil', 1, true) ~= nil)
  -- Ids are reused: the next player's seqs start at 1, and a stale appliedSeq refused them all.
  local leave = g:match('MP_PlayerLeaveWorld = function%(data%)(.-)\n    end,') or ''
  local despawn = g:match('local function despawnPuppet%(id%)(.-)\nend') or ''
  check('global.lua drops appliedSeq/lastInputSeq on leave, not on a despawn (a rebuild keeps them)',
    leave:find('appliedSeq[data.id] = nil', 1, true) ~= nil and leave:find('lastInputSeq[data.id] = nil', 1, true) ~= nil
    and despawn ~= '' and despawn:find('appliedSeq[', 1, true) == nil)
end

print('global.lua -- a PlayerJoinWorld for a known id is a rename (OT3-297)')
do
  local g = globalSrc()
  local body = g:match('\n    MP_PlayerJoinWorld = (function%(data%).-\n    end),')
  check('global.lua MP_PlayerJoinWorld is extractable', body ~= nil)
  if body then
    local env = {
      roster = { { id = 7, name = 'player7' }, { id = 9, name = 'Bob' } },
      puppets = { [7] = { name = 'player7' } },
      plateState = { sig = 'old' },
      net = { playerId = 9 },
      mirrored = 0, chats = {},
    }
    env.mirrorRoster = function() env.mirrored = env.mirrored + 1 end
    env.toPlayer = function(ev, d) env.chats[#env.chats + 1] = d.text end
    setmetatable(env, { __index = SANDBOX_G })
    local chunk = assert((loadstring or load)('return ' .. body, 'joinworld'))
    if setfenv then setfenv(chunk, env) end
    local f = chunk()
    f({ id = 7, name = 'Alice' })
    check('a rename updates the roster entry in place (player list)',
      #env.roster == 2 and env.roster[1].name == 'Alice')
    check('a rename updates the puppet name and invalidates the plate signature (nameplate)',
      env.puppets[7].name == 'Alice' and env.plateState.sig == nil)
    check('a rename re-mirrors the roster and posts no "joined" line',
      env.mirrored == 1 and #env.chats == 0)
    env.plateState.sig = 'x'
    f({ id = 7, name = 'Alice' })
    check('the same name again changes nothing', env.mirrored == 1 and env.plateState.sig == 'x')
    f({ id = 11, name = 'Carol' })
    check('an unknown id still joins and is announced',
      #env.roster == 3 and env.roster[3].name == 'Carol' and env.mirrored == 2 and #env.chats == 1)
  end
end

print('global.lua -- a stored cell that no longer exists falls back to the Welcome respawn (backlog 317)')
do
  local g = globalSrc()
  check('restoreTick checks the stored cell exists before the teleport, and falls back to flags.respawn',
    g:find('if record.position and not cellExists(record.position.cellKey) then', 1, true) ~= nil
    and g:find('local fb = net.flags and net.flags.respawn', 1, true) ~= nil
    and (g:find('local function cellExists(cellKey)', 1, true) or math.huge)
      < (g:find('local function restoreTick()', 1, true) or 0))
  check('cellExists pcalls both the exterior and the named lookup',
    g:find('if gx then return world.getExteriorCell(gx, gy) end', 1, true) ~= nil
    and g:find('return world.getCellByName(cellKey)', 1, true) ~= nil)
  check('the player is told where they were moved',
    g:find("notice('Your last location no longer exists (a mod was removed); you were moved to '", 1, true) ~= nil)
end

-- Backlog 333-346 (adversarial review of the parallel commits): the client halves.
print('client -- review fixes 335/336/340/341/342/343/346 (source checks)')
do
  local q = io.open('./openmw/files/data/scripts/mp/quests.lua'):read('*a')
  local idn = io.open('./openmw/files/data/scripts/mp/identity.lua'):read('*a')
  local w = io.open('./openmw/files/data/scripts/mp/world.lua'):read('*a')
  local g = globalSrc()
  local av = io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  local p = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local pp = io.open('./openmw/files/data/scripts/mp/puppet.lua'):read('*a')
  -- 335: the echo guard is a per-quest SET of applied stages, not one slot.
  check('quests.lua keeps a per-quest set of applied stages and drops their echoes (335)',
    q:find('applied[questId][index] = core.getRealTime()', 1, true) ~= nil
    and q:find('if at and core.getRealTime() - at <= APPLIED_ECHO_S then return end', 1, true) ~= nil
    and q:find('\n    applied = {}\n', 1, true) ~= nil)
  -- 336: a refused declaration is forgotten at most 3 times per kind while it stands still.
  check('identity.lua caps forgetDeclared at 3 per kind until the fingerprint changes (336)',
    idn:find('local MAX_FORGETS = 3', 1, true) ~= nil and idn:find('if f.n > MAX_FORGETS then return end', 1, true) ~= nil
    and idn:find('\n    forgets = {}\n', 1, true) ~= nil)
  check('world.lua waits on a dependency only when it is in flight, and refuses an unsharable kind once (336)',
    w:find('if inFlight(enchant) then', 1, true) ~= nil and w:find('unsharable[localId] = true', 1, true) ~= nil
    and w:find('if unsharable[localId] or inFlight(localId) then return nil end', 1, true) ~= nil)
  -- 340: the item-state entry names its kind for the server.
  check('identity.lua sends the own-wear kind as t (340)', idn:find('st.t = OWN_WEAR_TYPES[t]', 1, true) ~= nil)
  -- 341: the ground read is an LObject call in avatar.lua; global.lua only prints.
  check('avatar.lua reads isOnGround on self and reports the landing (341)',
    av:find('pcall(types.Actor.isOnGround, self)', 1, true) ~= nil
    and av:find("core.sendGlobalEvent('mpAvatarLanded', { obj = self.object, top = fallTop, z = z })", 1, true) ~= nil
    and av:find("\n            guard.step('avatar.fallProbe', fallProbe)\n", 1, true) ~= nil) -- OT3-278: an isolated step
  check('global.lua no longer calls isOnGround on a GObject and prints from mpAvatarLanded (341)',
    not g:find('pcall(types.Actor.isOnGround, p.obj)', 1, true) and g:find('mpAvatarLanded = av.avatarLanded', 1, true) ~= nil
    and g:find("'[mp] avatar #%s landed from z=%s at z=%s (fell %s) hp=%s'", 1, true) ~= nil) -- OT3-278: guard.int, not %d
  -- 342: a player puppet is marked as such in the registry.
  check('puppet.lua marks a remote-player puppet with mp.setPlayerPuppet (342)',
    pp:find('if ok and on and playerId ~= nil then', 1, true) ~= nil
    and pp:find('local playerId = nil', 1, true) < pp:find('local function markPuppet(on)', 1, true))
  -- 343: an arrest dialogue never asks for the conversation lock.
  check('player.lua skips mpDialogueForced for the Dialogue mode MP_PlayerArrest opened (343)',
    p:find('arrestDialoguePending = core.getRealTime()', 1, true) ~= nil
    and p:find('if not okM then arrestDialoguePending = false end', 1, true) ~= nil -- OT3-278: reset when the window did not open
    and p:find('local arrest = arrestDialoguePending ~= false and core.getRealTime() - arrestDialoguePending < 5', 1, true) ~= nil
    and p:find("if okNpc and isNpc and not arrest then core.sendGlobalEvent('mpDialogueForced'", 1, true) ~= nil)
  -- 346: `local net` no longer shadows the module in the out-mappers.
  check('global.lua has no `local net` shadowing the net module (346)',
    select(2, g:gsub('\n%s+local net = ', '')) == 0)
end

print('leftovers -- holder loss detaches everything, the holder\'s corpse is the loot, followers ride the retry, revive/effects/AI settings travel, the bark and the block (227, 229, 293-297, 312)')
do
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  local g = globalSrc()
  local ob = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  local q = io.open('./openmw/files/data/scripts/mp/quests.lua'):read('*a')
  local p = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local ws = io.open('./server/src/core/worldstate.ts'):read('*a')
  local lb = io.open('./openmw/apps/openmw/mwmp/luabindings.cpp'):read('*a')
  -- #295: a lost holder is the peer, gone everywhere: every puppet detaches, not one cell's.
  check('a holder-lost Info resets every puppet and the whole mirror',
    ac:find('for key in pairs(held) do detachActorPuppetsInCell(key, true) end', 1, true) ~= nil
    and ac:find("sendEvent('MP_Detach', { degraded = true })", 1, true) ~= nil)
  -- #297: the holder reports the corpse through the first-opener path the moment it dies.
  check('the death edge hands the corpse to objects.onCorpse, which arms a ContainerOpen',
    ac:find('if deps.corpseFn then pcall(deps.corpseFn, obj) end', 1, true) ~= nil
    and g:find('corpseFn = objects.onCorpse', 1, true) ~= nil
    and ob:find('function objects.onCorpse(obj)', 1, true) ~= nil
    and ob:find('containerOpenPending[obj.id] = { obj = obj, at = core.getRealTime() }', 1, true) ~= nil)
  -- #294: the retry carries the followers.
  check('tryTeleport takes onLanded and the retry tick fires it',
    g:find('local tryTeleport = retry.teleport', 1, true) ~= nil
    and io.open('./openmw/files/data/scripts/mp/retry.lua'):read('*a'):find('function retry.teleport(obj, cellArg, pos, onLanded, opts)', 1, true) ~= nil
    and g:find('tryTeleport(p.obj, dest, util.vector3(data.x, data.y, data.z), carryFollowers)', 1, true) ~= nil)
  -- #293: the revive edge and its applier.
  check('the holder sends ActorRevive on the revive edge and clients apply it with mp.resurrect(obj)',
    ac:find("mp.sendEvent('ActorRevive', withAddr({ cellKey = cellKey, epoch = epoch }, obj))", 1, true) ~= nil
    and ac:find('actors.handlers.MP_ActorRevive = function(data)', 1, true) ~= nil
    and ac:find('pcall(mp.resurrect, obj)', 1, true) ~= nil
    and ws:find("'ActorDeath', 'ActorRevive'", 1, true) ~= nil
    and ws:find("if (name === 'ActorRevive') {", 1, true) ~= nil
    and lb:find('api["resurrect"] = [luaManager = context.mLuaManager](sol::optional<sol::object> who)', 1, true) ~= nil)
  -- #296: visible NPC magic travels by instance.
  check('the holder diffs visible actives into ActorEffects and puppets add/remove them',
    ac:find("mp.sendEvent('ActorEffects', withAddr({ cellKey = cellKey, epoch = epoch, add = add, remove = remove }, obj))", 1, true) ~= nil
    and ac:find('actors.handlers.MP_ActorEffects = function(data)', 1, true) ~= nil
    and ac:find('paralyze = true', 1, true) ~= nil
    and ws:find("'ActorCellChange', 'ActorEffects'", 1, true) ~= nil)
  -- #229: Fight/Flee/Alarm ride ActorDisposition from the holder and the talking client.
  check('AI settings ride ActorDisposition as `ai` and are applied to the base',
    ac:find('disposition = disp, ai = ai }', 1, true) ~= nil
    and ac:find("obj:sendEvent('mpSetStats', { ai = ai })", 1, true) ~= nil
    and q:find('lockAi = deps.aiSettingsFn and deps.aiSettingsFn(obj) or nil', 1, true) ~= nil
    and q:find('deps.dispositionOutFn(obj, now, aiChanged and ai or nil, lockDisposition)', 1, true) ~= nil
    and ws:find("const ai = body.get('ai');", 1, true) ~= nil)
  -- #227: the provoking shout on the puppet, through the new binding.
  -- OT3-278: ...replaced: viewers no longer roll it; the holder relays its engine's own pick.
  local plsrc = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  check('combat voices: the viewer roll stays, gated; the peer relays the line its AI picked as ActorSay (voice = true)',
    ac:find("actors.mayRollVoice(obj, core.getRealTime()) then", 1, true) ~= nil and ac:find("mp.say(obj, 'attack')", 1, true) ~= nil
    and ac:find("voice = true, about = about }, obj)", 1, true) ~= nil and ac:find('function actors.noteVoice(d)', 1, true) ~= nil
    and ac:find("if body then mp.sendEvent('ActorSay', body) end", 1, true) ~= nil
    and plsrc:find("if not (type(data) == 'table' and data.type == 'voice') then return end", 1, true) ~= nil
    and plsrc:find("if not mp.isSystem() then return end", 1, true) ~= nil
    and plsrc:find("core.sendGlobalEvent('mpVoiceNote'", 1, true) ~= nil)
  -- #385: the chargen sanctuary is the two vanilla cells by exact name, not any 'census'.
  do -- OT3-237: one copy of the shared helpers, in scripts/mp/shared.lua
    package.loaded['scripts.mp.shared'] = nil
    local sh = require('scripts.mp.shared')
    check('isChargenCell exact-matches the two vanilla chargen cells, and global/objects use the shared one',
      sh.isChargenCell('Seyda Neen, Census and Excise Office') and sh.isChargenCell('imperial prison ship')
      and not sh.isChargenCell('Vivec, Census and Excise Office') and not sh.isChargenCell(nil)
      and g:find('local isChargenCell = shared.isChargenCell', 1, true) ~= nil
      and ob:find('local isChargenCell = shared.isChargenCell', 1, true) ~= nil)
    -- OT3-447 (combat #15): bound records by GMST; the peer never fabricates one on an avatar.
    local gm = { sMagicBoundDaggerID = 'bound_dagger', sMagicBoundCuirassID = 'Bound_Cuirass' }
    local fakeCore = { getGMST = function(n) return gm[n] end }
    check('shared.isBoundRecord reads the bound GMSTs (any case); global.lua skips the avatar fabrication for one',
      sh.isBoundRecord(fakeCore, 'Bound_Dagger') and sh.isBoundRecord(fakeCore, 'bound_cuirass')
      and not sh.isBoundRecord(fakeCore, 'iron dagger')
      and g:find('if mp.isSystem() and shared.isBoundRecord(core, grantId) then', 1, true) ~= nil)
    -- OT3-629 (s454): the avatar keeps what its own running Bound effect conjured, and never
    -- takes a bound record from a doc; the owner never credits one as an acquisition.
    local gm2 = { sMagicBoundDaggerID = 'Bound_Dagger', sMagicBoundLeftGauntletID = 'bound_gauntlet_left',
      sMagicBoundRightGauntletID = 'bound_gauntlet_right' }
    local core2 = { getGMST = function(n) return gm2[n] end }
    local running = { { effects = { { id = 'boundDagger' } } }, { effects = { { id = 'boundgloves' }, { id = 'fortifyhealth' } } },
      { effects = { { id = 'boundcuirass' } } } } -- no GMST for the cuirass here: nothing kept for it
    local kept = sh.conjuredBoundRecords(core2, running)
    local n = 0; for _ in pairs(kept) do n = n + 1 end
    check('OT3-629: shared.conjuredBoundRecords maps running Bound effects to their records (gloves = both gauntlets)',
      kept.bound_dagger and kept.bound_gauntlet_left and kept.bound_gauntlet_right and n == 3
      and next(sh.conjuredBoundRecords(core2, {})) == nil
      and next(sh.conjuredBoundRecords(core2, { { effects = { { id = 'levitate' } } } })) == nil)
    local avb = io.open('./openmw/files/data/scripts/mp/avatars.lua'):read('*a')
    local idb = io.open('./openmw/files/data/scripts/mp/identity.lua'):read('*a')
    check('OT3-629: applyAvatarDoc keeps the conjured blade while its effect runs and grants no bound record from a doc; no bound acquisition',
      avb:find('for rid in pairs(shared.conjuredBoundRecords(core, types.Actor.activeSpells(obj))) do keep[rid] = true end', 1, true) ~= nil
      and avb:find('if not shared.isBoundRecord(core, rid) then items[#items + 1] = { id = rid, n = entry.n or 1 } end', 1, true) ~= nil
      and idb:find('if not isBoundRecord(item.recordId) then\n                    counts[item.recordId]', 1, true) ~= nil)
    check('the peer says how many copies of a bound item each avatar holds, on change (s454 reads it)',
      avb:find("if shared.isBoundRecord(core, item.recordId) then", 1, true) ~= nil
      and avb:find("'[mp] avatar #%s bound item %s count=%s'", 1, true) ~= nil
      and avb:find("'[mp] avatar #%s bound item %s count=0'", 1, true) ~= nil
      and avb:find('if ok and bound then noteBoundCounts(id, bound) end', 1, true) ~= nil)
    check('shared.cellKeyOf: grid for an exterior, lowercased name inside, nil for no cell',
      sh.cellKeyOf({ isExterior = true, gridX = -2, gridY = 3 }) == '-2,3'
      and sh.cellKeyOf({ isExterior = false, name = 'Balmora, Guild of Mages' }) == 'balmora, guild of mages'
      and sh.cellKeyOf(nil) == nil)
    check('shared.bit and shortestArc',
      sh.bit(5, 0) and not sh.bit(5, 1) and sh.bit(5, 2) and not sh.bit(nil, 0)
      and math.abs(sh.shortestArc(3 * math.pi / 2) + math.pi / 2) < 1e-9)
    local inv, equipped = {}, nil
    local T = { Actor = { inventory = function() return { getAll = function() return inv end } end,
                          setEquipment = function(_, slots) equipped = slots end } }
    local pend = { [1] = 'arrow' }
    local waited = sh.equipWhenReady(T, {}, pend, 10, 5, 't') == false and equipped == nil
    local lone, stack = { recordId = 'arrow', count = 1 }, { recordId = 'arrow', count = 23 }
    inv = { lone, stack }
    check('shared.equipWhenReady waits for the grant, then equips the largest stack by object',
      waited and sh.equipWhenReady(T, {}, pend, 10, 6, 't') == true and equipped[1] == stack)
    inv, equipped = {}, nil
    check('shared.equipWhenReady gives up waiting at the deadline and equips by record id',
      sh.equipWhenReady(T, {}, pend, 10, 11, 't') == true and equipped[1] == 'arrow')
  end
  -- #312: a block on the peer reaches the owner as a sound.
  check('the stats report drains mp.takeBlock and the owner plays it',
    g:find('local s = mp.takeBlock(p.obj)', 1, true) ~= nil
    and g:find('if entry.blk or avatarStatsLast[id] ~= key', 1, true) ~= nil
    and p:find("if type(data.blk) == 'string' then pcall(core.sound.playSound3d, data.blk, self) end", 1, true) ~= nil
    and lb:find('return takeBlockFor(ptr.getCellRef().getRefNum());', 1, true) ~= nil)
  -- #404: no MP_ChargenDone while a restore is still pending; the local is declared above it.
  check('chargenTick waits on pendingRestore, which is declared before it (404)',
    g:find('local pendingRestore = nil\n\nlocal function chargenTick()', 1, true) ~= nil
    and g:find('if pendingRestore then return end', 1, true) ~= nil
    and g:find('if pendingRestore then return end', 1, true) < g:find("mp.sendEvent('ChargenComplete', {})", 1, true)
    and select(2, g:gsub('local pendingRestore = nil', '')) == 1
    and p:find("if cmd == 'levelof' then", 1, true) ~= nil)
  -- #407: the first-dial grace is checked before UNREACHABLE gives up.
  local n = io.open('./openmw/files/data/scripts/mp/net.lua'):read('*a')
  check('UNREACHABLE_ATTEMPTS defers to the switchDeadline grace, 45 s on the first dial (407)',
    n:find('if not everJoined and reconnectAttempt >= UNREACHABLE_ATTEMPTS\n        and not (switchDeadline and core.getRealTime() < switchDeadline) then', 1, true) ~= nil
    and n:find('if switchDeadline == nil then switchDeadline = core.getRealTime() + 45 end', 1, true) ~= nil)
end

print('UX rows -- social OK lines reach the feed, the late host hears who went home, a guest\'s Rest is refused before the bed lies (29, 32, 262)')
do
  local g = globalSrc()
  local s = io.open('./openmw/files/data/scripts/mp/social.lua'):read('*a')
  local p = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a'):gsub('\r\n', '\n')
  local srv = io.open('./server/src/server.ts'):read('*a')
  -- #32: "Invitation sent." / "Sent home." / "Friend request sent." used to stay in the panel.
  local handler = s:match('MP_SocialResult = function%(data%)(.-)mp%.set')
  check('MP_SocialResult notices OK results too, machinery excepted',
    handler ~= nil and handler:find('if not SOCIAL_SILENT[data.op] then notice(status) end', 1, true) ~= nil
      and handler:find('if data.ok ~= true then notice(status) end', 1, true) == nil)
end

print('recv watchdog, the dead do not talk, svc:open, threat.lua gone, same-cell snap is not a door, revive in place (31, 33, 34, 76, 138, 231)')
do
  local n = io.open('./openmw/files/data/scripts/mp/net.lua'):read('*a')
  local idn = io.open('./openmw/files/data/scripts/mp/identity.lua'):read('*a')
  local p = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local g = globalSrc()
  -- #31: a half-open socket never fires onClose; the client hangs up itself when nothing
  -- has arrived for 75 s, and onClose (state == Joined) redials.
  check('net.lua stamps lastRecvAt on open and on every frame, and hangs up after 75 s of silence while Joined',
    n:find('local RECV_TIMEOUT_SECONDS = 75', 1, true) ~= nil
    and n:find('function net.onOpen()\n    lastRecvAt = core.getRealTime()', 1, true) ~= nil
    and n:find('function net.onJson(str)\n    lastRecvAt = core.getRealTime()', 1, true) ~= nil
    and n:find("if net.state ~= 'Joined' then return end\n    if now - lastRecvAt > RECV_TIMEOUT_SECONDS then", 1, true) ~= nil
    and n:find('mp.disconnect() -- onClose sees state == Joined and schedules the redial', 1, true) ~= nil)
  -- #33: the death edge closes the conversation client-side; the server drops the lock too
  -- (quests.test.ts "the holder dying releases the lock").
  check('identity.lua closes the Dialogue window on the death edge',
    idn:find("oneShot('PlayerDeath', {})", 1, true) ~= nil -- OT3-278: the edge rides the outbox
    and idn:find("oneShot('PlayerDeath', {})", 1, true) < idn:find("pcall(function() I.UI.removeMode('Dialogue') end)", 1, true))
  -- #34: svc:open:<Mode>[:<recordId>] / svc:close:<Mode>; barter:open/close stay as aliases.
  check('player.lua opens any service window through svc:open and keeps barter:open as its alias',
    p:find('local SERVICE_MODES = { Barter = true, Training = true, Travel = true, SpellCreation = true, Enchanting = true }', 1, true) ~= nil
    and p:find("if cmd == 'barter:open' then svcMode = 'Barter'", 1, true) ~= nil
    and p:find("svcMode, wantMerchant = cmd:match('^svc:open:(%a+):?(.*)$')", 1, true) ~= nil
    and p:find('I.UI.addMode(svcMode, { target = best })', 1, true) ~= nil
    and p:find("local closeMode = cmd == 'barter:close' and 'Barter' or cmd:match('^svc:close:(%a+)$')", 1, true) ~= nil
    and p:find('I.UI.removeMode(closeMode)', 1, true) ~= nil)
  -- #76: threat.lua was dead code (the relayed CombatHit shape never matched); gone with its
  -- call sites and its CMake entry.
  local cm = io.open('./openmw/files/data/CMakeLists.txt'):read('*a')
  check('threat.lua is gone and nothing requires it',
    io.open('./openmw/files/data/scripts/mp/threat.lua') == nil
    and cm:find('threat.lua', 1, true) == nil)
  for _, f in ipairs({ 'actors', 'combat', 'global', 'player', 'quests', 'puppet', 'avatar' }) do
    local src = io.open('./openmw/files/data/scripts/mp/' .. f .. '.lua'):read('*a')
    check(f .. ".lua does not require('scripts.mp.threat')", src:find("require('scripts.mp.threat')", 1, true) == nil)
  end
  -- #231/#74: a same-cell snap within SNAP_DIST is walked, not a door: no tryTeleport, so no
  -- land(false) zeroing the avatar's fall height mid-fall.
  check('MP_PlayerCellChange treats a same-cell snap within SNAP_DIST as walked',
    g:find('local sameCell = prevCell == data.cellKey', 1, true) ~= nil
    and g:find('local walked = (sameCell or (parseExteriorKey(prevCell) ~= nil and parseExteriorKey(data.cellKey) ~= nil))\n                    and (from - util.vector3(data.x, data.y, data.z)):length2() <= 256 * 256', 1, true) ~= nil
    and g:find('if walked then return end', 1, true) ~= nil)
  -- #138: revive in place through the per-actor resurrect (#293), on the peer and on clients.
  check('revivePuppet resurrects the standing body, moves it to the pose, clears the dead latch and pushes the bars',
    g:find('local function revivePuppet(id, cellArg, pose)', 1, true) ~= nil
    and g:find('pcall(mp.resurrect, p.obj)\n    if pose then tryTeleport(p.obj, cellArg, util.vector3(pose.x, pose.y, pose.z)) end\n    pcall(function() p.obj:sendEvent(\'MP_Revive\', {}) end)\n    pushStatsToPuppet(id)', 1, true) ~= nil
    and g:find('revivePuppet(data.id, remoteCell[data.id] and inviteCellArg(remoteCell[data.id]), pose)', 1, true) ~= nil
    and g:find('revivePuppet(data.id, destCellArg(), lastPose[data.id])', 1, true) ~= nil
    and g:find('THERE IS NO PER-ACTOR RESURRECT', 1, true) == nil)
end

-- ============================================================ net.lua: locker sha256 (backlog 299)
-- A locker boot knows each plugin's sha256 (the page hands them over as name=sha pairs); the
-- SessionHello manifest must carry them, matched case-insensitively, and omit the field for
-- anything the page could not hash so `names` worlds see exactly the old shape.
print('net.lua — manifest sha256 from the page')
do
  fresh()
  local env = stubs.install({ contentFiles = { 'builtin.omwscripts', 'Morrowind.esm', 'TR_Mainland.esm' },
    contentHashes = 'morrowind.esm=' .. string.rep('a', 64) .. ';tr_mainland.esm=' .. string.rep('b', 64) })
  local net = require('scripts.mp.net')
  local json = require('scripts.mp.json')
  net.onOpen()
  local hello
  for _, raw in ipairs(env.calls.json) do local m = json.decode(raw); if m.t == 'SessionHello' then hello = m end end
  check('SessionHello was sent', hello ~= nil)
  local m = hello and hello.manifest or {}
  check('a hashed plugin carries its sha256 regardless of name case',
    m[2] and m[2].name == 'Morrowind.esm' and m[2].sha256 == string.rep('a', 64)
    and m[3] and m[3].sha256 == string.rep('b', 64), hello and json.encode(m) or 'no hello')
  check('an unhashed file carries no sha256 field', m[1] and m[1].name == 'builtin.omwscripts' and m[1].sha256 == nil)
  fresh()
  env = stubs.install({ contentFiles = { 'Morrowind.esm' } })
  net = require('scripts.mp.net')
  net.onOpen()
  local plain
  for _, raw in ipairs(env.calls.json) do local d = json.decode(raw); if d.t == 'SessionHello' then plain = d end end
  check('no page hashes = the old manifest shape', plain and plain.manifest[1].sha256 == nil)
  check('no page sizes = size 0', plain and plain.manifest[1].size == 0)
  -- OT3-278 (editions): sizes the own-files page knew ride the same string.
  fresh()
  env = stubs.install({ contentFiles = { 'builtin.omwscripts', 'Morrowind.esm' }, contentHashes = 'size:morrowind.esm=79837557' })
  net = require('scripts.mp.net')
  net.onOpen()
  local sized
  for _, raw in ipairs(env.calls.json) do local d = json.decode(raw); if d.t == 'SessionHello' then sized = d end end
  check('a page-known size is on the entry', sized and sized.manifest[2].size == 79837557 and sized.manifest[2].sha256 == nil)
  check('an unknown size stays 0', sized and sized.manifest[1].size == 0)
end

-- ============================================================ net.lua: testHooks in the hello (OT3-302)
print('net.lua — SessionHello.testHooks only when the bake wrote buildflags')
do
  local function helloWith(flags)
    fresh()
    package.loaded['scripts.mp.buildflags'] = nil
    package.preload['scripts.mp.buildflags'] = flags and function() return flags end or nil
    local env = stubs.install({})
    local net = require('scripts.mp.net')
    local json = require('scripts.mp.json')
    net.onOpen()
    package.preload['scripts.mp.buildflags'] = nil
    package.loaded['scripts.mp.buildflags'] = nil
    for _, raw in ipairs(env.calls.json) do
      local m = json.decode(raw); if m.t == 'SessionHello' then return m, raw end
    end
  end
  local h, raw = helloWith(nil)
  check('no buildflags module: the hello carries no testHooks field', h ~= nil and h.testHooks == nil
    and not raw:find('testHooks', 1, true), raw)
  h = helloWith({ testHooks = true })
  check('buildflags testHooks = true: the hello says testHooks = true', h ~= nil and h.testHooks == true)
  h, raw = helloWith({ testHooks = false })
  check('buildflags testHooks = false: no field', h ~= nil and h.testHooks == nil, raw)
  local link = io.open('./wasm-build/link-openmw.sh'):read('*a')
  check("link-openmw.sh still writes exactly 'return { testHooks = true }'",
    link:find("echo 'return { testHooks = true }' > \"$MP_DST/buildflags.lua\"", 1, true) ~= nil)
end

print('creature swings, peer-run scripts, topics/talked-to persisted, AI done, avatar factions, crime witnesses (288, 217, 51, 230, 221, 145, 146)')
do
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  local pp = io.open('./openmw/files/data/scripts/mp/puppet.lua'):read('*a')
  local g = globalSrc()
  local q = io.open('./openmw/files/data/scripts/mp/quests.lua'):read('*a')
  local idn = io.open('./openmw/files/data/scripts/mp/identity.lua'):read('*a')
  local ws = io.open('./server/src/core/worldstate.ts'):read('*a')
  local qs = io.open('./server/src/core/quests.ts'):read('*a')
  local ps = io.open('./server/src/core/playerstate.ts'):read('*a')
  local lb = io.open('./openmw/apps/openmw/mwmp/luabindings.cpp'):read('*a')
  local snd = io.open('./openmw/apps/openmw/mwscript/soundextensions.cpp'):read('*a')
  local ai = io.open('./openmw/apps/openmw/mwmechanics/aisequence.cpp'):read('*a')
  local mm = io.open('./openmw/apps/openmw/mwmechanics/mechanicsmanagerimp.cpp'):read('*a')
  local cb = io.open('./openmw/apps/openmw/mwmechanics/combat.cpp'):read('*a')
  -- #288: the holder samples the AI's attack window into bit 3; creature puppets swing attack1..3.
  check('the holder sets the use bit from mp.isAttacking/spellcast and creature puppets play attack1..3',
    ac:find('if okU and using then flags = flags + 8 end', 1, true) ~= nil
    and ac:find('casting[refKeyOf(obj)]', 1, true) ~= nil -- the cast comes from companion.lua (s172)
    and lb:find('api["isAttacking"]', 1, true) ~= nil
    and pp:find("anim.hasGroup(self, 'attack' .. i)", 1, true) ~= nil
    and pp:find("startKey = 'start', stopKey = 'stop' })", 1, true) ~= nil)
  -- #217: the peer watches every scripted object in a held cell; a scripted Say is relayed.
  check('the peer arms open-ended member watches over held cells, with the cell key on the wire',
    g:find('heldCellsFn = function() return actors.heldCells() end, -- #217', 1, true) ~= nil
    and q:find('local function armHeldWatches(now)', 1, true) ~= nil
    and q:find('armCellWatches(cell, now, HELD_WATCH_POLL)', 1, true) ~= nil
    and q:find('poll = poll, until_ = math.huge, dialogue = dialogue,', 1, true) ~= nil
    and q:find('cellKey = (okk and key) or watch.cellKey }', 1, true) ~= nil
    and qs:find("const cellKey = named;", 1, true) ~= nil)
  check('OpSay on the peer becomes ActorSay and puppets core.sound.say the line',
    snd:find('MWMP::recordScriptNote({ "say"', 1, true) ~= nil
    and g:find("elseif n.kind == 'say' then", 1, true) ~= nil
    and ac:find("mp.sendEvent('ActorSay', body)", 1, true) ~= nil
    and ac:find('actors.handlers.MP_ActorSay = function(data)', 1, true) ~= nil
    and ac:find('pcall(core.sound.say, data.file, obj', 1, true) ~= nil
    and ws:find("'ActorEffects', 'ActorSay'", 1, true) ~= nil)
  -- #51: topics persist on the journal's doc and ride JournalSync through applyTopics.
  check('TopicsLearned is persisted (doc.topics) and JournalSync replays it via applyTopics',
    qs:find('doc.topics = [...set].slice(-MAX_TOPICS);', 1, true) ~= nil
    and qs:find("sendEvent('JournalSync', { quests, journalLog, topics, ", 1, true) ~= nil
    and q:find("if type(data.topics) == 'table' then guard.entry('JournalSync.topics', quests.applyTopics, data.topics) end", 1, true) ~= nil)
  -- #230: TalkedToPc read/written through the binding, persisted, re-applied by object id.
  check('talked-to NPCs are reported, persisted and re-flagged on relog',
    lb:find('api["talkedTo"]', 1, true) ~= nil and lb:find('api["setTalkedTo"]', 1, true) ~= nil
    and idn:find("oneShot('PlayerTalkedTo', { list = fresh })", 1, true) ~= nil
    and idn:find('elseif ok and not said and talkedTo[obj.id] then', 1, true) ~= nil
    and idn:find('function identity.applyTalkedTo(list)', 1, true) ~= nil
    and ps:find('PlayerTalkedTo: handleTalkedTo,', 1, true) ~= nil
    and g:find('MP_SelfTalkedTo = function(data)', 1, true) ~= nil)
  -- OT3-8: a cast is paired with its hits by net id; a "beneficial" hit loses its harmful effects.
  do
    local cb = io.open('./openmw/files/data/scripts/mp/combat.lua'):read('*a')
    check('spell hits pair with casts and the record decides Harmful',
      cb:find("mp.sendEvent('CombatCast', { spellId = worldmp.toNet(data.spellId)", 1, true) ~= nil
      and cb:find('core.magic.effects.records[e.id].harmful', 1, true) ~= nil)
  end
  -- OT3-16: skill books read are reported, persisted and flagged again at join.
  check('read skill books survive a relog (no second skill-up)',
    lb:find('api["usedIds"]', 1, true) ~= nil and lb:find('api["markUsed"]', 1, true) ~= nil
    and idn:find("oneShot('PlayerBooksRead', { list = fresh })", 1, true) ~= nil
    and idn:find('pcall(mp.markUsed, id)', 1, true) ~= nil
    and ps:find('PlayerBooksRead: handleBooksRead,', 1, true) ~= nil)
  -- #221: the holder's package completion reaches the puppet's flag.
  check('AiSequence completion is noted on the holder and written onto puppets',
    ai:find('{ "aidone", actor.getCellRef().getRefNum()', 1, true) ~= nil
    and ac:find('function actors.noteAiDone(n)', 1, true) ~= nil
    and ac:find('if puppetActors[refKeyOf(obj)] then pcall(mp.setAiPackageDone, obj) end', 1, true) ~= nil
    and lb:find('api["setAiPackageDone"]', 1, true) ~= nil)
  -- #145: disposition toward an avatar reads the avatar; the doc's factions land on it.
  check('getFightTerm reads disposition toward the avatar and AvatarState applies factions',
    cb:find('getDerivedDisposition(actor, avatar ? target : MWWorld::Ptr())', 1, true) ~= nil
    and mm:find('MWWorld::Ptr playerPtr = towardAvatar ? toward : getPlayer();', 1, true) ~= nil
    and lb:find('api["setAvatarFactions"]', 1, true) ~= nil
    and g:find('mp.setAvatarFactions(obj, list)', 1, true) ~= nil)
  -- #146: a witness that picked a fight on the thief's client is claimed to the holder.
  check("a client's crime-combat witness is claimed as ActorAI combat+crime and the server admits it",
    mm:find('MWMP::recordScriptNote({ "crimecombat"', 1, true) ~= nil
    and ac:find('combat = me, crime = true,', 1, true) ~= nil
    and ws:find("const crime = body.get('crime') === true;", 1, true) ~= nil
    and ws:find('(!crime && !this.talkingTo?.(ref.key, player.id))', 1, true) ~= nil)
end

print('#413 script notes are metered, not drained in one burst')
do
  local g = globalSrc()
  check('scriptNotesTick queues notes and sends at most NOTE_SENDS_PER_SEC a second',
    g:find('local NOTE_SENDS_PER_SEC = 20', 1, true) ~= nil
    and g:find('if not (fx and fx.take(n, now)) then queueNote(n) end', 1, true) ~= nil -- OT3-307: poses settle first
    and g:find('pendingNotes[#pendingNotes + 1] = n', 1, true) ~= nil
    and g:find('while #pendingNotes > 0 and noteSendCount < NOTE_SENDS_PER_SEC do', 1, true) ~= nil)
  local c = io.open('./openmw/apps/openmw/mwmp/puppets.cpp'):read('*a')
  check('recordScriptNote keeps one pending aidone per ref',
    c:find('if (pending.mKind == "aidone" && pending.mRef == note.mRef)', 1, true) ~= nil)
end

print('#414 armHeldWatches probes script.variables with pairs, never next')
do
  local q = io.open('./openmw/files/data/scripts/mp/quests.lua'):read('*a')
  check('quests.lua never calls next() on script.variables (userdata)', q:find('next(script.variables)', 1, true) == nil
    and q:find('for _ in pairs(script.variables) do hasVars = true; break end', 1, true) ~= nil)
end

print('#430 the peer body cannot die and never claims a fight for a cell it does not hold')
do
  local p = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  check('player.lua keeps the system peer in god mode from inputTick',
    p:find("local dbg = require('openmw.debug')", 1, true) ~= nil
    and p:find('if not dbg.isGodMode() then dbg.toggleGodMode() end', 1, true) ~= nil)
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check('noteCombat: a non-holder "fights ME" claim never leaves the system peer',
    ac:find('if foeId == nil or foeId ~= own or (mp.isSystem()) then return end', 1, true) ~= nil)
end

print('combat fix: the peer names who landed blows on an actor (avatar, summon, follower) for kill credit')
do
  fresh()
  package.loaded['scripts.mp.actors'] = nil
  stubs.install({ system = true })
  local bodies = { b3 = 3, b4 = 4 }
  package.loaded['scripts.mp.combat'] = { avatarPlayerOf = function(o) return bodies[o.id] end }
  local mp = package.loaded['openmw.mp']
  local oldSummoner = rawget(mp, 'summonerOf')
  mp.summonerOf = function(o) if o.id == 'scamp' then return { id = 'b4' } end return nil end
  local actors = require('scripts.mp.actors')
  actors.init({ ownIdFn = function() return 1 end, netIdOf = function() return 42 end, playerIdOf = function() return nil end })
  local mob = { id = 'mob' }
  actors.noteHitBy(mob, { id = 'b3' }, 100)          -- A's sword
  actors.noteHitBy(mob, { id = 'scamp' }, 110)       -- B's summon
  actors.noteHitBy(mob, { id = 'npc' }, 110)         -- a guard: nobody's credit
  local h = actors.hittersOf(mob, 120)
  check('the avatar and the summon\'s master are hitters, the NPC is not', #h == 2 and h[1] == 3 and h[2] == 4, table.concat(h, ','))
  check('a blow older than 30 s does not count', #actors.hittersOf(mob, 135) == 1 and actors.hittersOf(mob, 135)[1] == 4)
  actors.forgetHits(mob)
  check('a death forgets the list', #actors.hittersOf(mob, 120) == 0)
  local src = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check('ActorDeath carries hitters', src:find('hitters = (function() local h = actors.hittersOf(obj) return #h > 0 and h or nil end)(),', 1, true) ~= nil)
  local cs = io.open('./openmw/files/data/scripts/mp/companion.lua'):read('*a')
  check('companion.lua reports a landed blow (once a second per attacker)', cs:find("core.sendGlobalEvent('mpActorHitBy'", 1, true) ~= nil)
  mp.summonerOf = oldSummoner
  package.loaded['scripts.mp.combat'] = nil
  package.loaded['scripts.mp.actors'] = nil
end

print('s171 a puppet never echoes the holder\'s fight or travel back as the player\'s own claim')
do
  -- The peer's creature engages us -> MP_ActorAI stacks Combat on our puppet -> companion.lua
  -- reads it back -> noteCombat. Before s171 that went out as ActorAI {combat=me} and the
  -- server refused it ("combat claim without the conversation") every time a creature engaged.
  fresh()
  package.loaded['scripts.mp.actors'] = nil
  local env = stubs.install({})
  local talking = false
  package.loaded['scripts.mp.quests'] = { isTalkingTo = function() return talking end }
  local actors = require('scripts.mp.actors')
  local me = { id = 'player' }
  actors.init({ ownIdFn = function() return 7 end, netIdOf = function() return 42 end,
    playerIdOf = function(o) return o == me and 7 or nil end })
  local rat = { id = 'rat', isValid = function() return true end, cell = { isExterior = true, gridX = -2, gridY = -7 } }
  local function claims()
    local n = 0
    for _, c in ipairs(env.calls.events) do if c.name == 'ActorAI' then n = n + 1 end end
    return n
  end
  -- Travel: the package the record carried when first read (`initial`) and the one the holder
  -- relayed are never claimed back. A CHANGE a script made is (Fargoth's lookout, s184): that
  -- half was relaxed out of the conversation gate when s184's walk had no dialogue behind it.
  actors.noteCombat(rat, me)
  actors.noteTravel(rat, { x = 1, y = 2, z = 3 }, true)
  actors.handlers.MP_ActorAI({ ref = rat, cellKey = '-2,-7', travel = { x = 4, y = 5, z = 6 } })
  actors.noteTravel(rat, { x = 4, y = 5, z = 6 })
  check('a relayed fight, the initial travel or the relayed travel is not claimed outside a conversation', claims() == 0, 'claims=' .. claims())
  actors.noteTravel(rat, { x = 7, y = 8, z = 9 })
  check('...a travel a script started is, with no conversation', claims() == 1, 'claims=' .. claims())
  talking = true
  actors.noteCombat(rat, me)
  actors.noteTravel(rat, { x = 1, y = 2, z = 3 }, true)
  check('...and a taunt or AITravel from our own conversation still is', claims() == 3, 'claims=' .. claims())
  -- #77: the holder parks the NPC someone is talking to; companion.lua does the parking.
  local sent = {}
  rat.sendEvent = function(_, name, data) sent[#sent + 1] = name .. '=' .. tostring(data and data.on) end
  actors.handlers.MP_ActorAI({ ref = rat, cellKey = '-2,-7', hold = true })
  actors.handlers.MP_ActorAI({ ref = rat, cellKey = '-2,-7', hold = false })
  check('a dialogue hold reaches the NPC as MP_DialogueHold on, then off', table.concat(sent, ',') == 'MP_DialogueHold=true,MP_DialogueHold=false', table.concat(sent, ','))
  check('...and is not claimed back as travel or combat', claims() == 3, 'claims=' .. claims())
  package.loaded['scripts.mp.quests'] = nil
  package.loaded['scripts.mp.actors'] = nil
end

print('OT3-278 state F8: script-made AI state rides the actor snapshot and comes back on a grant')
do
  fresh()
  package.loaded['scripts.mp.actors'] = nil
  local env = stubs.install({})
  package.loaded['scripts.mp.quests'] = { isTalkingTo = function() return false end }
  local ai = { fight = 30, flee = 10, alarm = 0, hello = 30 }
  env.types.Actor.stats.ai = setmetatable({}, { __index = function(_, k)
    return function() return setmetatable({}, { __index = function(_, f) if f == 'base' then return ai[k] end end,
      __newindex = function(_, f, v) if f == 'base' then ai[k] = v end end }) end end })
  local fx = {}
  env.types.Actor.activeSpells = function() return setmetatable(fx, { __index = { add = function(_, o) fx._added = o end } }) end
  local actors = require('scripts.mp.actors')
  local held = {}
  actors.init({ ownIdFn = function() return 7 end, netIdOf = function() return nil end })
  local npc = { id = 'n1', isValid = function() return true end, contentFile = 'morrowind.esm',
    cell = { isExterior = true, gridX = 0, gridY = 0 }, position = { x = 0, y = 0, z = 0 } }
  npc.position = setmetatable({ x = 0, y = 0, z = 0 }, { __sub = function(a, b)
    local dx, dy, dz = a.x - b.x, a.y - b.y, a.z - b.z
    return { length = function() return math.sqrt(dx * dx + dy * dy + dz * dz) end } end })
  check('an untouched actor carries no AI delta (first sight is the base)', actors._aiDelta(npc) == nil)
  ai.fight, ai.hello = 90, 0 -- SetFight 90 / SetHello 0 from a quest script
  local d = actors._aiDelta(npc)
  check('a script-set Fight and Hello ride as deltas, nothing else', d and d.fight == 90 and d.hello == 0 and d.flee == nil and d.alarm == nil,
    d and ('fight=' .. tostring(d.fight) .. ' flee=' .. tostring(d.flee)) or 'nil')
  fx[1] = { id = 'paralysis_curse', temporary = true, effects = { { index = 0, duration = 60, durationLeft = 40, magnitudeThisFrame = 1 } } }
  fx[2] = { id = 'almost_over', temporary = true, effects = { { index = 0, duration = 30, durationLeft = 2 } } }
  fx[3] = { id = 'worn', temporary = true, fromEquipment = true, effects = { { index = 0, duration = 60, durationLeft = 50 } } }
  local e = actors._effectsDelta(npc)
  check('a long-lived effect on the NPC rides with its elapsed time; a nearly spent or worn one does not',
    e and #e == 1 and e[1].id == 'paralysis_curse' and e[1].elapsed == 20, e and (#e .. ' fx') or 'nil')
  -- The applier: a replacement peer re-adds the effect and the travel.
  local sent = {}
  npc.sendEvent = function(_, name, data) sent[#sent + 1] = { name = name, data = data } end
  actors._applyScriptState(npc, { travel = { x = 500, y = 0, z = 0 }, fx = e })
  check('a restored travel starts the Travel package again', sent[1] and sent[1].name == 'StartAIPackage' and sent[1].data.type == 'Travel')
  check('...and the restored effect resumes with its elapsed time', fx._added and fx._added.id == 'paralysis_curse' and fx._added.elapsed == 20
    and fx._added.magnitudes[0] == 1)
  check('...the travel is kept for the next snapshot until reached', actors._travelDelta(npc) and actors._travelDelta(npc).x == 500)
  actors._holderTravel['o:n1'] = { x = 10, y = 0, z = 0 }
  check('...and a reached destination is dropped', actors._travelDelta(npc) == nil)
  package.loaded['scripts.mp.quests'] = nil
  package.loaded['scripts.mp.actors'] = nil
end

print('OT3-278 state F4: the journal Topics-tab entries travel as INFO references and are replayed')
do
  fresh()
  package.loaded['scripts.mp.quests'] = nil
  local env = stubs.install({})
  local added = {}
  env.mp.addTopicEntry = function(t, i, a) added[#added + 1] = t .. '/' .. i .. '/' .. a end
  local topics = { background = { entries = { { id = '111', actor = 'Fargoth', text = 'never sent' } } } }
  env.types.Player.journal = function() return { topics = topics } end
  local q = require('scripts.mp.quests')
  q.init({ playerFn = function() return {} end })
  check('the replay adds each saved entry through mp.addTopicEntry', q.applyTopicEntries({ { t = 'background', i = '111', a = 'Fargoth' } }) == 1
    and added[1] == 'background/111/Fargoth', tostring(added[1]))
  check('...and a replayed entry is not reported back', q._freshTopicEntries() == nil)
  topics.background.entries[2] = { id = '222', actor = 'Arrille', text = 'never sent' }
  local fresh2 = q._freshTopicEntries()
  check('a new answer is reported once, as references only (no text)', fresh2 and #fresh2 == 1 and fresh2[1].i == '222'
    and fresh2[1].a == 'Arrille' and fresh2[1].text == nil)
  check('...and only once', q._freshTopicEntries() == nil)
  package.loaded['scripts.mp.quests'] = nil
end

print('OT3-278 state F9: MWScript is held for a returning character until its restore set is applied')
do
  stubs.install({})
  local enabled, toggles = true, 0
  package.loaded['openmw.debug'] = { isMWScriptEnabled = function() return enabled end,
    toggleMWScript = function() enabled = not enabled; toggles = toggles + 1 end }
  package.loaded['scripts.mp.restoregate'] = nil
  local gate = require('scripts.mp.restoregate')
  gate.close(0, 'welcome with record')
  check('the Welcome of a character with a record switches MWScript off', enabled == false)
  gate.tick(0.1, 0)
  gate.note('server', 0.2)
  check('...the server having sent the syncs is not enough: the record pass must have run', enabled == false)
  gate.tick(0.6, 1)
  check('...both landed: MWScript runs again', enabled == true and not gate.isClosed())
  check('...and the order was logged once', gate._state.log[#gate._state.log] == 'open(restored)')
  gate.close(10, 'again')
  gate.tick(10.1, 1)
  gate.tick(10 + gate.TIMEOUT_S, 1)
  check('a gate whose restore never completes opens on the timeout (never a frozen world)', enabled == true
    and gate._state.log[#gate._state.log] == 'open(timeout)')
  local p = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  local c = io.open('./server/src/net/connection.ts'):read('*a')
  check('only a character WITH a record is gated, never the sim peer', p:find("if not mp.isSystem() then toPlayer('MP_ScriptGate', { on = true }) end", 1, true) ~= nil)
  check('the server says RestoreDone after the three syncs', (c:find("sendEvent('RestoreDone'", 1, true) or 0) > (c:find('sendScriptsSync(this.player)', 1, true) or math.huge))
  package.loaded['openmw.debug'] = nil
  package.loaded['scripts.mp.restoregate'] = nil
end

print('OT3-278 state F7: script-changed faction reactions are reported and replayed')
do
  fresh()
  package.loaded['scripts.mp.quests'] = nil
  local env = stubs.install({})
  local fg = { id = 'Fighters Guild', reactions = { ['thieves guild'] = 0 } }
  env.core.factions = { records = { fg } }
  local consoled = {}
  env.mp.runConsole = function(line) consoled[#consoled + 1] = line end
  local q = require('scripts.mp.quests')
  q.init({ playerFn = function() return {} end })
  check('the replay runs SetFactionReaction for each stored pair',
    q.applyReactions({ { a = 'fighters guild', b = 'mages guild', v = 2 } }) == 1
    and consoled[1] == 'SetFactionReaction "fighters guild" "mages guild" 2', tostring(consoled[1]))
  local function sent() local n = {} for _, ev in ipairs(env.calls.events) do if ev.name == 'FactionReactions' then n[#n + 1] = ev.body end end return n end
  q.diffReactions(0)
  check('an unchanged reaction is not reported', #sent() == 0)
  fg.reactions['thieves guild'] = -3 -- ModFactionReaction from a dialogue result
  q.diffReactions(11)
  local s1 = sent()
  check('a script change is reported as the pair and its value', #s1 == 1 and s1[1].list[1].a == 'fighters guild'
    and s1[1].list[1].b == 'thieves guild' and s1[1].list[1].v == -3)
  q.diffReactions(22)
  check('...once', #sent() == 1)
  package.loaded['scripts.mp.quests'] = nil
end

print('220 a guest does not carry Dagoth Gares\' curse home from another campaign')
do
  fresh()
  package.loaded['scripts.mp.quests'] = nil
  local env = stubs.install({})
  local book, stage = { corprus = { id = 'corprus' } }, 0
  local function remove(_, id) book[id] = nil end
  env.types.Actor.spells = function() return setmetatable({}, { __index = function(_, k)
    if k == 'remove' then return remove end
    return book[k] end }) end
  env.types.Player.quests = function() return { a2_2_6thhouse = { stage = stage } } end
  local q = require('scripts.mp.quests')
  local said = nil
  q.init({ playerFn = function() return {} end, noticeFn = function(t) said = t end })
  q.dropBorrowedCurse({})
  check('at home, a curse our own campaign never earned is removed', book.corprus == nil and said ~= nil)
  book.corprus, stage, said = { id = 'corprus' }, 50, nil
  q.dropBorrowedCurse({})
  check('...one our own campaign did earn (A2_2_6thHouse 50) stays', book.corprus ~= nil and said == nil)
  package.loaded['scripts.mp.quests'] = nil
end

print('s149 the harness kill takes a LIVE fish, never the corpse or one already dying')
do
  -- The dead stay in the cell's actor list and a kill lands at the END of the frame: the first
  -- match was always the same fish, so four kills killed one and three bit on (#158).
  fresh()
  package.loaded['scripts.mp.actors'] = nil
  local env = stubs.install({})
  local cell = { isExterior = true, gridX = -3, gridY = -9 }
  local function fish(name, hp, dead)
    local scripts = {}
    return { name = name, recordId = 'slaughterfish_small', cell = cell, hp = hp, dead = dead,
      isValid = function() return true end,
      hasScript = function(_, s) return scripts[s] == true end,
      addScript = function(_, s) scripts[s] = true end }
  end
  local corpse, live1, live2 = fish('corpse', 0, true), fish('live1', 9, false), fish('live2', 9, false)
  env.world.activeActors = { corpse, live1, live2 }
  env.types.Player.objectIsInstance = function() return false end
  env.types.Actor.isDead = function(o) return o.dead end
  env.types.Actor.stats.dynamic.health = function(o) return { current = o.hp } end
  local actors = require('scripts.mp.actors')
  actors.init({ ownIdFn = function() return 7 end, ownCellKeyFn = function() return '-3,-9' end,
    isMpPuppetFn = function() return false end })
  local a1 = actors.killActorByRecord('slaughterfish_small')
  local a2 = actors.killActorByRecord('slaughterfish_small')
  local a3 = actors.killActorByRecord('slaughterfish_small')
  check('two kills in one frame take two different live fish',
    a1 and a2 and live1:hasScript('scripts/mp/selfkill.lua') and live2:hasScript('scripts/mp/selfkill.lua'))
  check('the corpse is never picked', not corpse:hasScript('scripts/mp/selfkill.lua'))
  check('with every live fish already dying, a third kill finds nothing', a3 == false)
  package.loaded['scripts.mp.actors'] = nil
end

print('s172 the avatar drops standing time from a backlog instead of lagging for good')
do
  local av = io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  check('a standing segment is skipped while the queue is beyond SEGS_LAG_S',
    av:find("while #segs > 1 and backlog > SEGS_LAG_S and (segs[1].d.move or 0) == 0 and (segs[1].d.side or 0) == 0 do", 1, true) ~= nil)
  local gl = globalSrc()
  check('the avatar stream gate sits under the 50 ms peer frame', gl:find('local AVATAR_STREAM_EVERY = 0.04', 1, true) ~= nil)
end

print('s177 a crowd costs no per-actor scan and no per-pose page call')
do
  local gl = globalSrc()
  local pp = io.open('./openmw/files/data/scripts/mp/puppet.lua'):read('*a')
  check('isMpPuppetFn is a lookup by body id, not a scan of every puppet',
    gl:find('local p = puppets[puppetBodies[obj.id] or false]', 1, true) ~= nil
    and gl:find('if p.obj:isValid() and p.obj.id == obj.id then return true end', 1, true) == nil)
  check('puppet.lua mirrors puppetRx at most twice a second', pp:find('if nowRx - rxMirrorAt >= 0.5 then', 1, true) ~= nil)
end

print('s172 a late pose is not a stop, and a puppet can catch a running owner')
do
  package.loaded['scripts.mp.interp'] = nil
  local Interp = dofile('./openmw/files/data/scripts/mp/interp.lua')
  local it = Interp.new()
  -- A target running +250 u/s along y, poses every 66 ms, then the stream is late.
  for i = 0, 5 do it:push({ t = i * 0.066, x = 0, y = i * 0.066 * 250, z = 0, yaw = 0, pitch = 0, flags = 1 }) end
  local newest = 5 * 0.066
  it:target(newest) -- the first read adopts the delay this stream wants
  local d = it:delay()
  -- 40 ms past the newest sample in render time (now = newest + delay + 0.04).
  local tg = it:target(newest + d + 0.04)
  check('a query past the newest pose carries on along the last step (was clamped to it)',
    tg ~= nil and tg.y > newest * 250 + 5, string.format('y %.1f, newest %.1f', tg and tg.y or -1, newest * 250))
  local far = it:target(newest + d + 1.0)
  check('...by at most EXTRAP_S of it (a real stop overshoots <= ~22 u at a run, s172 #175)',
    far ~= nil and far.y <= newest * 250 + 0.09 * 250 + 0.5, string.format('y %.1f', far and far.y or -1))
  check('the speed feed-forward keeps reading the run through a late pose',
    it:speed(newest + d + 0.04) > 200, string.format('speed %.0f', it:speed(newest + d + 0.04)))
  local vx, vy = it:velocity(newest + d + 0.04)
  check('velocity points the way the target walks (+y), for the ahead-of-target rule',
    math.abs(vx) < 1 and vy > 200, string.format('vx %.1f vy %.1f', vx, vy))
  local pp = io.open('./openmw/files/data/scripts/mp/puppet.lua'):read('*a')
  -- Facing +y (yaw 0). The body keeps the server's facing; movement goes where the target goes.
  local f, sd = Interp.bodyControls(0, 250, 0, 200, 1.25)
  check('walking +y while facing +y moves forward, no side step', f > 1 and math.abs(sd) < 1e-6, string.format('%.2f %.2f', f, sd))
  f, sd = Interp.bodyControls(0, -150, 0, 200, 1.25)
  check('a creature backing off while facing you moves BACKWARD, it does not turn round', f < -0.7 and math.abs(sd) < 1e-6, string.format('%.2f %.2f', f, sd))
  f, sd = Interp.bodyControls(150, 0, 0, 200, 1.25)
  check('a side-step to the right is sideMovement > 0, facing kept', math.abs(f) < 1e-6 and sd > 0.7, string.format('%.2f %.2f', f, sd))
  f, sd = Interp.bodyControls(0, 1000, 0, 200, 1.25)
  check('capped at PUPPET_MAX_SPEED', math.abs(f - 1.25) < 1e-6, string.format('%.2f', f))
  check('puppet.lua always takes the server facing and moves by bodyControls',
    pp:find('local yawErr = shortestArc((target.yaw or curYaw) - curYaw)', 1, true) ~= nil
    and pp:find('self.controls.yawChange = math.abs(yawErr) < YAW_DEADBAND and 0 or yawErr', 1, true) ~= nil
    and pp:find('Interp.bodyControls(cx, cy, curYaw, top, PUPPET_MAX_SPEED)', 1, true) ~= nil
    and pp:find('math.atan(dx, dy) - curYaw', 1, true) == nil)
  local cc = io.open('./openmw/apps/openmw/mwmechanics/character.cpp'):read('*a')
  check('puppet steering may exceed top speed to close a gap',
    pp:find('vx + dx / math.max(CATCHUP_S, dt or 0)', 1, true) ~= nil and pp:find('local PUPPET_MAX_SPEED = 1.25', 1, true) ~= nil)
  check('the engine honours it for puppets only',
    cc:find('MWMP::isPuppet(mPtr.getCellRef().getRefNum()) ? 1.25f : 1.f', 1, true) ~= nil)
  package.loaded['scripts.mp.interp'] = nil
end

print('players said NPCs are jerky and movement rubber-bandy: the render delay adapts to the stream (it was a fixed 40 ms, below one batch interval)')
do
  package.loaded['scripts.mp.interp'] = nil
  local Interp = dofile('./openmw/files/data/scripts/mp/interp.lua')
  local function feed(it, gaps, n, speed)
    local t, y = 0, 0
    for i = 1, n do
      local g = gaps[(i % #gaps) + 1]
      t = t + g
      it:push({ t = t, x = 0, y = t * speed, z = 0, yaw = 0, pitch = 0, flags = 1 })
    end
    return t
  end
  local steady = Interp.new(); feed(steady, { 0.066 }, 40, 140)
  check('a steady 15 Hz stream settles near one interval (not 40 ms)',
    steady:wantedDelay() >= 0.07 and steady:wantedDelay() <= 0.13, string.format('%.3f', steady:wantedDelay()))
  local jitter = Interp.new(); feed(jitter, { 0.033, 0.099 }, 40, 140)
  check('a jittery stream buys itself more buffer than a steady one', jitter:wantedDelay() > steady:wantedDelay() + 0.03,
    string.format('%.3f vs %.3f', jitter:wantedDelay(), steady:wantedDelay()))
  local slow = Interp.new(); feed(slow, { 0.2 }, 30, 140)
  check('a 5 Hz mid-tier stream is interpolated over its own interval', slow:wantedDelay() >= 0.2 and slow:wantedDelay() <= 0.30,
    string.format('%.3f', slow:wantedDelay()))
  local stop = Interp.new(); feed(stop, { 0.066 }, 20, 140); stop:push({ t = 99, x = 0, y = 0, z = 0, yaw = 0, pitch = 0, flags = 0 })
  check('a long silence (a stop, a cell load) is not read as jitter', stop:wantedDelay() < 0.13, string.format('%.3f', stop:wantedDelay()))
  -- RENDERED SMOOTHNESS at 60 fps. The server makes a pose every 66 ms (positions are exactly
  -- 140 u/s apart); the link delivers them bunched and late (arrival = made + 50 ms + a 0/30 ms
  -- jitter, so gaps alternate ~36/96 ms). Measured: the worst frame-to-frame speed against the
  -- real 140 u/s. REFERENCE = the previous interp.lua, verbatim in effect: samples stamped by
  -- ARRIVAL, a fixed 40 ms delay, extrapolation capped at 90 ms.
  local function arrivals()
    local out, prevA = {}, 0
    for i = 1, 80 do
      local g = i * 0.066
      local a = math.max(g + 0.05 + ((i % 2 == 0) and 0.03 or 0), prevA + 0.004)
      prevA = a
      out[#out + 1] = { t = a, y = g * 140 }
    end
    return out
  end
  local function legacyTarget(buf, rt)
    local n = #buf
    if rt <= buf[1].t then return buf[1] end
    for i = n, 1, -1 do
      if buf[i].t <= rt then
        local a, b = buf[i], buf[i + 1]
        if not b then
          local p, h = buf[i - 1], math.min(rt - a.t, 0.09)
          if not p or h <= 0 or a.t - p.t < 1e-3 then return a end
          return { y = a.y + (a.y - p.y) * h / (a.t - p.t) }
        end
        local k = (rt - a.t) / math.max(b.t - a.t, 1e-6)
        return { y = a.y + (b.y - a.y) * k }
      end
    end
    return buf[n]
  end
  local function worst(render)
    local arr, nxt, prevY, w = arrivals(), 1, nil, 0
    local last = arr[#arr].t - 0.1
    for now = 1.0, last, 1 / 60 do
      local fed = {}
      while arr[nxt] and arr[nxt].t <= now do nxt = nxt + 1 end
      for i = 1, nxt - 1 do fed[i] = arr[i] end
      local y = render(fed, nxt - 1, now)
      if y and prevY and now > 2.0 then w = math.max(w, math.abs(y - prevY) * 60 / 140) end
      prevY = y or prevY
    end
    return w
  end
  local itNew = Interp.new()
  local pushed = 0
  local wNew = worst(function(fed, n, now)
    while pushed < n do pushed = pushed + 1; itNew:push({ t = fed[pushed].t, x = 0, y = fed[pushed].y, z = 0, yaw = 0, pitch = 0, flags = 1 }) end
    local tg = itNew:target(now)
    return tg and tg.y
  end)
  local wOld = worst(function(fed, n, now)
    if n < 2 then return nil end
    local tg = legacyTarget(fed, now - 0.04)
    return tg and tg.y
  end)
  check('rendered speed stays within 1.4x of the real walking speed with the adaptive delay', wNew <= 1.4, string.format('worst %.2fx', wNew))
  check('...where the old fixed 40 ms delay on arrival stamps lurched well past it (the complaint)', wOld > wNew + 0.5, string.format('old %.2fx vs %.2fx', wOld, wNew))
  local pl = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  check('a self divergence under the dead zone is not corrected (players: slightly rubber-bandy)',
    pl:find('local CORRECT_DEADZONE = 5', 1, true) ~= nil and pl:find('if dist < CORRECT_DEADZONE then return end', 1, true) ~= nil
    and pl:find('if dist < 1 then return end', 1, true) == nil)
  local it = io.open('./openmw/files/data/scripts/mp/interp.lua'):read('*a')
  check('the delay is bounded and slewed, never a jump', it:find('local MAX_DELAY = 0.30', 1, true) ~= nil and it:find('local SLEW = 0.1', 1, true) ~= nil)
  package.loaded['scripts.mp.interp'] = nil
end

print('s120 a puppet that stays far from its owner is snapped to it (#179: 260 u off, under the 256 u snap)')
do
  -- The peer's NPC stands (or circles) 200 u from where the puppet is; the puppet cannot close it (blocked, as
  -- a body wedged on the player's capsule or a wall is). Before the fix nothing fired below 256 u while the
  -- body swayed; now 2 s past 128 u asks for the position.
  local names = { 'openmw.core', 'openmw.self', 'openmw.types', 'openmw.interfaces', 'openmw.mp', 'openmw.animation', 'scripts.mp.interp' }
  local saved = {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  local a1 = math.atan
  math.atan = function(y, x) if x then return math.atan2(y, x) end return a1(y) end
  local now = 0
  local function v3(x, y, z) return setmetatable({ x = x, y = y, z = z }, { __sub = function(p, q) return v3(p.x - q.x, p.y - q.y, p.z - q.z) end,
    __index = { length = function(p) return math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z) end } }) end
  local me = { controls = {}, position = v3(0, 0, 0), yaw = 0, object = {}, enableAI = function() end }
  me.rotation = { getYaw = function() return me.yaw end, getPitch = function() return 0 end }
  local snaps = {}
  package.loaded['openmw.core'] = { getRealTime = function() return now end, sound = { playSound3d = function() end },
    sendGlobalEvent = function(name, d) if name == 'mpSnapRequest' then snaps[#snaps + 1] = d end end }
  package.loaded['openmw.self'] = me
  package.loaded['openmw.types'] = { Actor = { STANCE = { Nothing = 0, Weapon = 1, Spell = 2 }, getStance = function() return 0 end,
    setStance = function() end, getRunSpeed = function() return 250 end, getWalkSpeed = function() return 150 end,
    EQUIPMENT_SLOT = { CarriedRight = 16 }, getEquipment = function() return nil end },
    Creature = { objectIsInstance = function() return false end }, Weapon = { objectIsInstance = function() return false end, TYPE = {} } }
  package.loaded['openmw.interfaces'] = {}
  package.loaded['openmw.mp'] = mpStub({ set = function() end })
  package.loaded['openmw.animation'] = { PRIORITY = { Weapon = 5, WeaponLowerBody = 1 }, BONE_GROUP = { LowerBody = 0, Torso = 1, LeftArm = 2, RightArm = 3 },
    hasGroup = function() return true end, playBlended = function() end }
  package.loaded['scripts.mp.interp'] = nil
  local pup = dofile('./openmw/files/data/scripts/mp/puppet.lua')
  pup.engineHandlers.onInit({ actorKey = 'o:eldafire' })
  local nextPose, dt, farAt = 0, 1 / 30, nil
  local function run(seconds, blocked, gap)
    local t0 = now
    while now < t0 + seconds do
      while nextPose <= now - 0.05 do
        pup.eventHandlers.MP_Pose({ x = 0, y = gap, z = 0, yaw = 0, pitch = 0, flags = 16, t = now })
        nextPose = nextPose + 0.05
      end
      pup.engineHandlers.onUpdate(dt)
      snaps = snaps
      local c = me.controls
      if not blocked then me.position = v3(0, me.position.y + (c.movement or 0) * 250 * dt, 0) end
      now = now + dt
    end
  end
  run(0.3, true, 0) -- placement (attach snap), then standing on the mark
  local function farSnaps() local n = 0; for _, d in ipairs(snaps) do if d.why == 'far' then n = n + 1 end end return n end
  run(1.5, true, 200) -- 200 u off and blocked: not yet two seconds
  local early = farSnaps()
  run(1.5, true, 200)
  check('a blocked puppet 200 u from its owner is snapped after ~2 s, not before', early == 0 and farSnaps() >= 1,
    string.format('far snaps at 1.5 s: %d, at 3.0 s: %d', early, farSnaps()))
  -- OT3-278 finding 27: a pose without t (Interp wedged) or without y/z (onUpdate threw every frame).
  local okM, errM = pcall(function()
    pup.eventHandlers.MP_Pose({ x = 0, flags = 16 })
    pup.eventHandlers.MP_Pose({ x = 0, y = 0, flags = 16, t = now })
    for _ = 1, 3 do pup.engineHandlers.onUpdate(dt); now = now + dt end
    run(0.3, true, 0)
  end)
  check('a pose without t, y or z is dropped: no throw in MP_Pose or the next frames, later poses still play', okM, tostring(errM))
  -- a FRIEND's puppet (playerId, no actorKey) is never far-snapped: on a slow link it trails farther
  -- than 128 u for seconds, and the pop is worse than the lag (s172 #180: five snaps in one walk)
  do
    package.loaded['scripts.mp.interp'] = nil
    local fr = dofile('./openmw/files/data/scripts/mp/puppet.lua')
    fr.engineHandlers.onInit({ playerId = 7 })
    snaps = {}
    me.position = v3(0, 0, 0)
    local t0 = now
    while now < t0 + 4 do
      while nextPose <= now - 0.05 do
        fr.eventHandlers.MP_Pose({ x = 0, y = 200, z = 0, yaw = 0, pitch = 0, flags = 0, t = now })
        nextPose = nextPose + 0.05
      end
      fr.engineHandlers.onUpdate(dt)
      now = now + dt
    end
    local n = 0; for _, d in ipairs(snaps) do if d.why == 'far' then n = n + 1 end end
    check('a friend puppet 200 u off for 4 s is not far-snapped', n == 0, 'far snaps: ' .. n)
  end
  -- ...BUT A FRIEND'S BODY THAT CANNOT GET THERE IS PUT THERE (2026-10-19 capture: a copy ran in
  -- place at a shoreline 130-250 u off for 20 s). Blocked (never moves) -> 'wedged' within ~1 s;
  -- chasing a friend who runs ahead (moving, not arriving) -> never.
  local function friendRun(seconds, blocked, targetY)
    package.loaded['scripts.mp.interp'] = nil
    local fr = dofile('./openmw/files/data/scripts/mp/puppet.lua')
    fr.engineHandlers.onInit({ playerId = 8 })
    snaps = {}
    me.position = v3(0, 0, 0)
    local t0 = now
    while now < t0 + seconds do
      while nextPose <= now - 0.05 do
        fr.eventHandlers.MP_Pose({ x = 0, y = targetY(now - t0), z = 0, yaw = 0, pitch = 0, flags = 1, t = now })
        nextPose = nextPose + 0.05
      end
      fr.engineHandlers.onUpdate(dt)
      if not blocked then me.position = v3(0, me.position.y + (me.controls.movement or 0) * 250 * dt, 0) end
      now = now + dt
    end
    local w = 0; for _, d in ipairs(snaps) do if d.why == 'wedged' then w = w + 1 end end
    return w
  end
  local wedgedBlocked = friendRun(1.6, true, function() return 200 end)
  check('a friend puppet wedged 200 u off is snapped within ~1 s', wedgedBlocked >= 1, 'wedged snaps: ' .. wedgedBlocked)
  local wedgedChasing = friendRun(4, false, function(t) return 150 + 200 * t end)
  check('a friend puppet chasing a friend who runs ahead is not snapped as wedged', wedgedChasing == 0, 'wedged snaps: ' .. wedgedChasing)
  -- and one that closes the gap in time is left alone (after a settle on the mark, which resets the timer)
  me.position = v3(0, 0, 0)
  run(0.5, false, 0)
  snaps = {}
  run(2.5, false, 200)
  check('a puppet that closes a 200 u gap on its own is not snapped for it', farSnaps() == 0, 'far snaps: ' .. farSnaps())
  math.atan = a1
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
end

print('s177 a near-tier puppet reads interp:speed once a frame, not twice (#175: 20 puppets missed the frame budget)')
do
  local pp = io.open('./openmw/files/data/scripts/mp/puppet.lua'):read('*a')
  local code = pp:gsub('%-%-[^\n]*', '') -- strip comments, so mentioning the call in prose does not count
  -- 1.7.15: speed is derived from the one velocity read, which reuses the frame's target sample.
  check('onUpdate reads the target velocity once and derives tgtV from it',
    (select(2, code:gsub('interp:speed%(', ''))) == 0 and (select(2, code:gsub('interp:velocity%(now, target%)', ''))) == 1
      and (select(2, code:gsub('interp:velocity%(', ''))) == 1, 'expected one interp:velocity(now, target) and no interp:speed')
end

print('s22 a body the engine holds dead above zero hp is said out loud (#178)')
do
  local gl = globalSrc()
  local pl = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  check('the peer says an avatar whose isDead disagrees with its bar', gl:find('dead-latch mismatch: isDead=%s', 1, true) ~= nil)
  check('the owner says it is dead-latched while the peer reports hp', pl:find('self is dead-latched while the peer reports hp', 1, true) ~= nil)
end

print('s120 the avatar says where each swing ends (#178: NPC hp froze after ~10 landed blows)')
do
  local av = io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  local np = io.open('./openmw/apps/openmw/mwclass/npc.cpp'):read('*a')
  check('avatar.lua logs the release and a use held past 3 s',
    av:find("pressProbe('release')", 1, true) ~= nil and av:find("pressProbe('held '", 1, true) ~= nil)
  check('Npc::hit logs each avatar blow and its fate',
    np:find('[mp] avatar blow: strength=', 1, true) ~= nil and np:find('say("out of reach")', 1, true) ~= nil)
end

print('s131 a friend death is counted from the bars, not sampled off the puppet (#179, #181)')
do
  local gl = globalSrc()
  check('global.lua counts a puppet death in MP_PlayerStatsDynamic and mirrors puppetDeaths',
    gl:find("puppetDeaths[key] = (puppetDeaths[key] or 0) + 1", 1, true) ~= nil
    and gl:find("local key = kit.idKey(data.id)", 1, true) ~= nil
    and gl:find("mp.set('puppetDeaths', json.encode(puppetDeaths))", 1, true) ~= nil)
end

print('s138 the avatar says where each arrow ends (#186)')
do
  local cb = io.open('./openmw/apps/openmw/mwmechanics/combat.cpp'):read('*a')
  check('projectileHit logs an avatar arrow with its victim', cb:find('[mp] avatar arrow hit: victim=', 1, true) ~= nil)
end

print('s66 the sim peer dummy player never takes a blow meant for a player beside it')
do
  local cb = io.open('./openmw/apps/openmw/mwmechanics/combat.cpp'):read('*a')
  check('getHitContact skips the headless peer own player',
    cb:find('if (sHeadlessPeer && target == peerDummy)', 1, true) ~= nil)
end

print('s157 the actor probe reports the body the holder drives, not a local twin')
do
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check('a puppeted body replaces a local-only twin in the probe',
    ac:find('if probe[rec] and puppeted and not probe[rec].puppet then', 1, true) ~= nil)
end

print('s172 the sim peer dummy player blocks nobody')
do
  local ac = io.open('./openmw/apps/openmw/mwmechanics/actors.cpp'):read('*a')
  local wi = io.open('./openmw/apps/openmw/mwworld/worldimp.cpp'):read('*a')
  check('actors.cpp turns off the headless peer player collision body',
    ac:find('world->setActorCollisionBody(actor.getPtr(), false);', 1, true) ~= nil)
  check('World::setActorCollisionBody only toggles the body (the actor still walks on the world)',
    wi:find('physicActor->enableCollisionBody(external); // a no-op when unchanged', 1, true) ~= nil)
end

print('#431 a fresh holder streams no bars for a cell until the world record has answered')
do
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check('broadcastCell gates ActorStatsDynamic on cell.recorded',
    ac:find('if cell.recorded and (not tracked.nextStats or now >= tracked.nextStats) then', 1, true) ~= nil)
  check('noteCellDeaths marks the cell recorded only after the post-load ResyncRequest',
    ac:find('if held[cellKey] and held[cellKey].resynced then held[cellKey].recorded = true end', 1, true) ~= nil)
  local ob = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  check('MP_WorldCellState hands the record to the holder even with no deaths in it',
    ob:find("if deps.cellDeathsFn then guard.entry('WorldCellState.deaths', deps.cellDeathsFn, data.cellKey, data.deaths or {}) end", 1, true) ~= nil
    and ob:find('#data.deaths > 0 then deps.cellDeathsFn', 1, true) == nil)
end

print('s157 #187 a holder retries a recorded death whose key did not resolve on the first answer')
do
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check('noteCellDeaths keeps a held cell death keys for a bounded retry',
    ac:find('h.cellKey, h.deathKeys, h.deathUntil = cellKey, keys, core.getRealTime() + DEATH_RETRY_SECONDS', 1, true) ~= nil)
  check('the holder tick retries them until they read dead, then says so if they never did',
    ac:find("if cell.deathKeys then guard.entry('actors.killRecorded', killRecorded, cell, now) end", 1, true) ~= nil
    and ac:find('[mp] recorded deaths never applied in ', 1, true) ~= nil)
end

print('#432 the peer says what a forwarded spell hit did')
do
  local c = io.open('./openmw/files/data/scripts/mp/combat.lua'):read('*a')
  check('MP_CombatSpellHit prints resolved victim and hp on the system peer',
    c:find('[mp] CombatSpellHit on peer: spell=%s net=%s ref=%s cell=%s resolved=%s hp=%s', 1, true) ~= nil)
end

print('#460 the harness rest reports what it healed, so the claim needs no read (s150 in #111/#114/#115/#116)')
do
  -- Three tries. Inline, the rest lost to the MP_SelfStats write queued earlier in the frame;
  -- queued (addAction) it lost to the write queued LATER in the same frame one time in three
  -- (#116: own bar 35, claim 35+0). Either way the read that measures the raise sees the
  -- report. So restHours runs inline on the real stat and RETURNS the raise; player.lua banks
  -- it into identity (bankGain) and nothing is read.
  local lb = io.open('./openmw/apps/openmw/mwmp/luabindings.cpp'):read('*a')
  local pl = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local body = lb:match('api%["restHours"%](.-)api%["getLoginTicket"%]')
  check('mp.restHours rests inline and returns the hp/mp/ft it healed',
    body ~= nil and body:find('luaManager->addAction(', 1, true) == nil
    and body:find('getMechanicsManager()->rest(1, sleep)', 1, true) ~= nil
    and body:find('res["hp"] = stats.getHealth().getCurrent() - hp0', 1, true) ~= nil)
  check('player.lua banks what the rest healed into the claim',
    pl:find('local ok, healed = pcall(function() return mp.restHours(tonumber(sleepHours), true) end)', 1, true) ~= nil
    and pl:find("if ok and type(healed) == 'table' then identity.bankGain(healed) end", 1, true) ~= nil)
end
print('#461 a client heal reaches the avatar in full: the claim carries the GAIN, not the bar')
do
  -- THE LADDER (s165: a 10x5 restore landed +6..+10 of 50; s150: a rest +0). identity.lua
  -- claimed `last report + gain`; the server applied a claim only if it was ABOVE the doc.
  -- After the first raise landed, every claim until the avatar's next report came back was
  -- built on the OLD report -- below the doc, ignored as an echo -- and the client had
  -- already zeroed the gain it was built from. Here the real identity.lua runs against a
  -- model of the peer round trip (report on change, LAT frames each way) and a server that
  -- applies `d` on top of its doc; the heal must land whole, and a peer-authored drop
  -- between two claims must not be undone by them.
  fresh()
  env = stubs.install({})
  identity = require('scripts.mp.identity')
  identity.markBaselineReady()
  local LAT, dt = 2, 0.2
  local doc, avatar, reports, restores, t = 35, 35, {}, {}, 0
  local lastKey, lastAt = nil, -10
  env.dyn.health.base = 95
  env.dyn.health.current = 35
  local function serverApply(body)
    local hp = body.hp
    if not hp then return end
    -- playerstate.ts raise(): `d` on top of the doc when present, else the absolute bar
    local want = math.min(hp.d ~= nil and (doc + math.max(0, hp.d)) or hp.c, 95)
    if want > doc + 0.5 then doc = want; restores[#restores + 1] = { at = t + LAT * dt, hp = doc } end
  end
  local function frame(heal)
    identity.tick(t)
    for _, c in ipairs(env.calls.events) do if c.name == 'PlayerStatsDynamic' then serverApply(c.body) end end
    env.calls.events = {}
    if heal then env.dyn.health.current = math.min(95, env.dyn.health.current + heal) end
    for i = #restores, 1, -1 do if restores[i].at <= t then avatar = restores[i].hp; table.remove(restores, i) end end
    local key = string.format('%.1f', avatar)
    if key ~= lastKey or t - lastAt >= 3 then lastKey, lastAt = key, t; reports[#reports + 1] = { at = t + 2 * LAT * dt, hp = avatar } end
    for i = #reports, 1, -1 do
      if reports[i].at <= t then
        identity.notePeerBars(reports[i].hp, 50, 100); env.dyn.health.current = reports[i].hp; table.remove(reports, i)
      end
    end
    t = t + dt; env.advance(dt)
  end
  for _ = 1, 10 do frame() end
  for _ = 1, 25 do frame(2) end -- a 10/s restore for 5 s at 5 fps: +50
  for _ = 1, 30 do frame() end
  check('a 50-point restore over 5 s reaches the avatar whole (461: it landed +6..+10)',
    avatar >= 84 and avatar <= 86, 'avatar=' .. tostring(avatar))
  -- The peer hurts us between two claims: the report is lower, and the next local gain is
  -- claimed on top of the BITE, not on top of the bar we had before it.
  avatar = 60; doc = 60
  for _ = 1, 20 do frame() end
  for _ = 1, 5 do frame(2) end -- +10 local
  for _ = 1, 20 do frame() end
  check('a peer-authored drop stays, and the gain after it lands on the dropped bar', avatar >= 69 and avatar <= 71, 'avatar=' .. tostring(avatar))
  -- s150's shape: one +24 in a frame the peer's word has gone stale (a long rest frame, no
  -- report processed for PEER_RULES_S). The client-authoritative snapshot used to zero the
  -- gain; it must carry it as `d` too, since the server may still be inside its own window.
  fresh()
  env = stubs.install({})
  identity = require('scripts.mp.identity')
  identity.markBaselineReady()
  env.dyn.health.base = 95
  env.dyn.health.current = 35
  identity.notePeerBars(35, 50, 100)
  identity.tick(0)
  env.calls.events = {}
  env.advance(6); env.dyn.health.current = 59 -- the rest landed; the last report is 6 s old
  identity.tick(6)
  local snap
  for _, c in ipairs(env.calls.events) do if c.name == 'PlayerStatsDynamic' then snap = c.body end end
  check('the stale-peer snapshot says the gain too (460: the rest\'s +24 was zeroed unsaid)',
    snap ~= nil and snap.hp and snap.hp.c == 59 and snap.hp.d == 24, snap and snap.hp and ('c=' .. tostring(snap.hp.c) .. ' d=' .. tostring(snap.hp.d)) or 'no snapshot')
  check('the mirror names the last hp claim for the scenarios', env.calls.testSet['hpClaim'] == '59+24', tostring(env.calls.testSet['hpClaim']))
  -- #116's shape (460, third try): the rest and a peer report land in the SAME frame, and
  -- the report's write wins the local bar before any read sees the raise -- the local bar
  -- reads 35 after a rest that healed 24. restHours returns what it healed and player.lua
  -- banks it; the claim must carry the 24 with nothing to measure.
  fresh()
  env = stubs.install({})
  identity = require('scripts.mp.identity')
  identity.markBaselineReady()
  env.dyn.health.base = 95
  env.dyn.health.current = 35
  identity.notePeerBars(35, 50, 100)
  identity.tick(0)
  env.calls.events = {}
  identity.bankGain({ hp = 24, mp = 0, ft = 12 }) -- the rest, as restHours reported it
  identity.notePeerBars(35, 50, 100) -- the same-frame report: the local bar stays 35
  env.dyn.health.current = 35
  env.advance(0.3); identity.tick(0.3)
  local banked
  for _, c in ipairs(env.calls.events) do if c.name == 'PlayerStatsDynamic' then banked = c.body end end
  check('a banked rest is claimed although the local bar never showed it (460, #116: 35+0)',
    banked ~= nil and banked.hp and banked.hp.d == 24, banked and banked.hp and ('c=' .. tostring(banked.hp.c) .. ' d=' .. tostring(banked.hp.d)) or 'no claim')
  -- ...and once: the per-frame tracker must not count the same raise again when it does see it.
  env.calls.events = {}
  identity.notePeerBars(59, 50, 100) -- the AvatarRestore came back (noted, THEN written, as MP_SelfStats does)
  env.dyn.health.current = 59
  env.advance(0.3); identity.tick(0.6)
  local twice = false
  for _, c in ipairs(env.calls.events) do if c.name == 'PlayerStatsDynamic' and c.body.hp and (c.body.hp.d or 0) > 0 then twice = true end end
  check('the banked gain is not claimed a second time', not twice)
end

print('#480 a puppet stops following after a far teleport: only the tracked body answers, and it stands in a loaded cell')
do
  local g = globalSrc()
  local pp = io.open('./openmw/files/data/scripts/mp/puppet.lua'):read('*a')
  check('puppet.lua names the asking body on every mpSnapRequest',
    pp:find('{ id = playerId, actorKey = actorKey, obj = self.object, x = target.x', 1, true) ~= nil)
  check('global.lua mpSnapRequest ignores a snap from a body it does not track',
    g:find('if p and data.obj ~= nil and p.obj ~= data.obj then return end', 1, true) ~= nil)
  check('despawnPuppet retries a remove() refused mid-teleport instead of forgetting the body',
    g:find('    retry.remove(p.obj)\n', 1, true) ~= nil
    and g:find('retry.tick(now) end) -- a teleport that threw last frame lands now; a refused remove too (480)', 1, true) ~= nil)
  check('spawnPuppet skips a pose outside the loaded neighbourhood (a lagging avatar two cells back)',
    g:find('if not poseInView(pose) then return end', 1, true) ~= nil
    and g:find("visibleFrom(ownCellKeyCache, math.floor(pose.x / 8192) .. ',' .. math.floor(pose.y / 8192))", 1, true) ~= nil)
  -- The cell arithmetic itself, run: floor, not truncation, or every negative cell is off by one.
  local key = function(x, y) return math.floor(x / 8192) .. ',' .. math.floor(y / 8192) end
  check('the pose cell key floors like ESM::positionToExteriorCellLocation',
    key(-12288, -69632) == '-2,-9' and key(-12500, -53100) == '-2,-7' and key(-1, -1) == '-1,-1' and key(0, 8191) == '0,0')
end

print('avatar bookkeeping: a despawned body leaves the registry and the scene, a rebuilt one gets the effects back')
do
  local g = globalSrc()
  local idn = io.open('./openmw/files/data/scripts/mp/identity.lua'):read('*a')
  check('a refused remove() disables the body at once (no solid ghost while the retry waits)',
    io.open('./openmw/files/data/scripts/mp/retry.lua'):read('*a'):find('pcall(function() obj.enabled = false end)', 1, true) ~= nil)
  check('the remove retry has no deadline, on a once-a-second cadence',
    io.open('./openmw/files/data/scripts/mp/retry.lua'):read('*a'):find('if pcall(function() r.obj:remove() end) then removes[id] = nil else r.at = now + 1 end', 1, true) ~= nil)
  check('despawnPuppet takes the body out of the avatar registry',
    g:find('pcall(mp.setAvatar, p.obj, false)', 1, true) ~= nil)
  check('the owner re-sends its active effects when its look (the peer rebuild keys) changes',
    idn:find("for i, k in ipairs({ 'race', 'head', 'hair', 'isMale', 'class', 'birthsign', 'name' }) do look[i] = tostring(app[k]) end", 1, true) ~= nil
    and idn:find('lastLook = look\r?\n%s*identity%.resyncActive%(%)') ~= nil
    and g:find("for _, k in ipairs({ 'race', 'head', 'hair', 'isMale', 'class', 'birthsign', 'name' }) do", 1, true) ~= nil)
  check('a template body and a failed record build are logged',
    g:find("built from the template (no appearance yet)", 1, true) ~= nil
    and g:find('[mp] WARNING puppet record build failed for #%s', 1, true) ~= nil)
end

print('#481 the overlay hold leaves the engine in Interface when on and off drain in one frame')
do
  -- The REAL omw/ui.lua against a model of the engine's deferral: _setUiModeStack is a delayed
  -- action (uibindings.cpp addAction) and the _onUiModeChanged callback lands after it, so
  -- I.UI's own stack mirror learns of a setMode only on the next frame.
  local engine, queued = {}, {}
  local uiStub = {
    _getAllUiModes = function() return { Interface = 'Interface', Dialogue = 'Dialogue' } end,
    _getAllWindowIds = function() return {} end,
    _getAllowedWindows = function() return {} end,
    _setWindowDisabled = function() end,
    _setUiModeStack = function(modes) local c = {}; for i, m in ipairs(modes) do c[i] = m end; queued[#queued + 1] = c end,
    _getUiModeStack = function() return engine end,
  }
  local saved = {}
  for _, m in ipairs({ 'openmw.ui', 'openmw.util', 'openmw.self', 'openmw.core', 'openmw.ambient' }) do saved[m] = package.loaded[m] end
  package.loaded['openmw.ui'] = uiStub
  package.loaded['openmw.util'] = { makeReadOnly = function(t) return t end, makeStrictReadOnly = function(t) return t end }
  package.loaded['openmw.self'] = { sendEvent = function() end }
  package.loaded['openmw.core'] = { sendGlobalEvent = function() end }
  package.loaded['openmw.ambient'] = { playSound = function() end, isSoundPlaying = function() return false end }
  local omwui = assert(loadfile('./openmw/files/data/scripts/omw/ui.lua'))()
  for m, v in pairs(saved) do package.loaded[m] = v end
  local function frame()
    if #queued == 0 then return end
    engine = queued[#queued]; queued = {}
    omwui.engineHandlers._onUiModeChanged(true)
  end
  -- player.lua's own uimode handler, cut from the source so the test runs what ships.
  local p = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local s = p:find("local ui_mode = cmd:match('^uimode:(%a+)$')", 1, true)
  local _, e = p:find("I.UI.removeMode('Interface') end", s, true)
  local src = p:sub(s, e)
  local function runner(chunkSrc)
    return function(cmd)
      local env = { I = { UI = omwui.interface }, cmd = cmd, pcall = pcall }
      setfenv(assert(loadstring(chunkSrc)), env)()
    end
  end
  local run = runner(src)
  run('uimode:on'); frame()
  check('uimode:on puts the engine in Interface', engine[1] == 'Interface' and omwui.interface.getMode() == 'Interface')
  -- Escape, then O, then Escape, all before the next frame drains the queue (s99 step 4 in
  -- #117 at the harness frame rate; a quick T-Escape in play).
  run('uimode:off'); run('uimode:on'); run('uimode:off'); frame()
  check('off/on/off in one frame leaves no mode on the engine', #engine == 0 and omwui.interface.getMode() == nil)
  run('uimode:on'); run('uimode:off'); frame()
  check('on/off in one frame leaves no mode on the engine', #engine == 0 and omwui.interface.getMode() == nil)
  -- The regression, run: the setMode this replaced never told the mirror, so the same drain
  -- stuck the engine in Interface.
  local stuck = runner((src:gsub("I%.UI%.addMode%('Interface'", "I.UI.setMode('Interface'")))
  stuck('uimode:on'); stuck('uimode:off'); frame()
  check("(proof) setMode + removeMode in one frame left the engine in Interface -- the #117 trace",
    engine[1] == 'Interface')
  omwui.interface.setMode(); frame()
  -- A window the engine had open underneath (a reconnect hold over a dialogue) is kept.
  engine = { 'Dialogue' }; omwui.engineHandlers._onUiModeChanged(false)
  run('uimode:on'); frame()
  check('the hold stacks on an engine window instead of replacing it', omwui.interface.getMode() == 'Interface' and engine[1] == 'Dialogue')
  run('uimode:off'); frame()
  check('releasing the hold hands the engine window back', omwui.interface.getMode() == 'Dialogue' and #engine == 1)
end

print('the avatar catches up instead of dragging the player back (prod 2026-10-22, Addamasartus)')
do
  local p = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local s = p:find('local CATCHUP_MAX, CATCHUP_COOLDOWN_S', 1, true)
  local e = p:find('\nlocal function selfReconcileTick()', s, true)
  local function run(opts)
    local sent = {}
    local vec = function(x, y, z) return setmetatable({ x = x, y = y, z = z }, { __add = function(a, b) return { x = a.x + b.x, y = a.y + b.y, z = a.z + b.z } end }) end
    local env = setmetatable({
      types = { Actor = { isOnGround = function() return opts.ground ~= false end, isSwimming = function() return false end } },
      nearby = { COLLISION_TYPE = { World = 1, HeightMap = 2 }, castRay = function() return { hit = opts.wall == true } end },
      util = { vector3 = vec }, self = { position = vec(300, 0, 0) }, cellKey = function() return 'Addamasartus' end,
      mp = { set = function() end, sendEvent = function(name, body) sent[#sent + 1] = { name = name, body = body } end },
      inputSeq = 42, TELEPORT_GRACE_S = 4,
    }, { __index = SANDBOX_G })
    local chunk = assert(loadstring(p:sub(s, e) .. '\nreturn tryCatchUp'))
    setfenv(chunk, env)
    local try = chunk()
    local ok = try({ x = 0, y = 0, z = 0, refused = opts.refused }, opts.dist or 300, 10)
    local again
    if opts.twice then again = try({ x = 0, y = 0, z = 0 }, 300, 11) end
    return ok, sent, env, again
  end
  local ok, sent, env = run({})
  check('a stuck avatar within reach, ground under us, nothing between: we declare our own spot',
    ok and #sent == 1 and sent[1].name == 'PlayerCellChange' and sent[1].body.x == 300 and env.teleportTo and env.latestSelf == nil)
  ok, sent = run({ wall = true })
  check('...not through a wall: the snap runs instead', not ok and #sent == 0)
  ok, sent = run({ dist = 500 })
  check('...not past CATCHUP_MAX', not ok and #sent == 0)
  ok, sent = run({ ground = false })
  check('...not from mid-air', not ok and #sent == 0)
  local _, _, _, again = run({ twice = true })
  check('...once per cooldown: a second gap inside it is the snap\'s', again == false)
  ok, sent = run({ refused = true })
  check('...never against a refused move (the WoW model\'s correction): the server meant it', not ok and #sent == 0)
  local g = globalSrc()
  check('global.lua marks every self-state entry as a refusal under clientAuthority',
    g:find('e.refused = (net.flags and net.flags.clientAuthority) == true', 1, true) ~= nil)
  check('the reconciliation tries the catch-up before the snap',
    p:find('if tryCatchUp(e, dist, now) then return end', 1, true) ~= nil)
end

print('#482 snapto lands on the ground: a hard-coded z under the terrain no longer drops the body into the sea')
do
  local p = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local g = globalSrc()
  -- The snapto handler, cut from the source and run against a recording core.
  local s = p:find("local snX, snY, snZ = cmd:match('^snapto:", 1, true)
  local _, e = p:find("onGround = true })\n        end", s, true)
  local sent = {}
  local env = { tonumber = tonumber, cmd = 'snapto:-12500,-53100,512',
    core = { sendGlobalEvent = function(name, body) sent[#sent + 1] = { name = name, body = body } end } }
  setfenv(assert(loadstring(p:sub(s, e))), env)()
  check('snapto asks the global snap for onGround (s170 SPOT z=512 is 360 u under the LAND surface)',
    #sent == 1 and sent[1].name == 'mpSelfSnap' and sent[1].body.onGround == true
    and sent[1].body.x == -12500 and sent[1].body.y == -53100 and sent[1].body.z == 512)
  check('mpSelfSnap hands onGround to the engine teleport (World::adjustPosition force=true)',
    g:find('player:teleport(player.cell, util.vector3(data.x, data.y, data.z), { onGround = data.onGround == true })', 1, true) ~= nil)
  check('tpz: keeps a deliberate fall (no onGround)',
    p:find("core.sendGlobalEvent('mpSelfSnap', { x = pos.x, y = pos.y, z = pos.z + tonumber(tdz) })", 1, true) ~= nil)
  check('the reconciliation snap keeps a levitating pose (no onGround)',
    p:find("core.sendGlobalEvent('mpSelfSnap', { x = e.x, y = e.y, z = e.z })", 1, true) ~= nil)
end

print('#484 the sim peer ignores PlayerLeaveView: every player is in its view, the avatar stays')
do
  local g = globalSrc()
  -- The handler, cut from the source and run twice: as the peer and as a client.
  local s = g:find('MP_PlayerLeaveView = function(data)', 1, true)
  local _, e = g:find('lastPose[data.id] = nil\n    end,', s, true)
  local function run(system)
    local despawned = {}
    local env = { remoteCell = { [3] = '-3,-9' }, lastPose = { [3] = { x = 1, y = 2, z = 3 } },
      despawnPuppet = function(id) despawned[#despawned + 1] = id end,
      mp = { isSystem = function() return system end } }
    setfenv(assert(loadstring('local handlers = {' .. g:sub(s, e) .. '}\nhandlers.MP_PlayerLeaveView({ id = 3 })')), env)()
    return despawned, env.remoteCell[3], env.lastPose[3]
  end
  local despawned, cell, pose = run(true)
  check('on the peer LeaveView removes nothing and keeps remoteCell/lastPose (the next MoveBatch could not respawn without them)',
    #despawned == 0 and cell == '-3,-9' and pose ~= nil)
  despawned, cell, pose = run(false)
  check('on a client LeaveView still despawns the puppet and forgets the player',
    #despawned == 1 and despawned[1] == 3 and cell == nil and pose == nil)
end

-- ------------------------------------------------------------ rolled magnitudes cross bodies
-- The avatar re-rolled every ranged effect it mirrored (Fortify Speed 5-15, Burden, Levitate)
-- and moved at a different speed from its owner for the whole duration.
print('active effects carry their ROLLED magnitude both ways')
do
  local g = globalSrc()
  local idn = io.open('./openmw/files/data/scripts/mp/identity.lua'):read('*a')
  local cpp = io.open('./openmw/apps/openmw/mwlua/magicbindings.cpp'):read('*a')
  check('identity.lua sends the owner roll with each effect (-1 = none)',
    idn:find("mags[#idx] = type(m) == 'number' and m or -1", 1, true) ~= nil
    and idn:find("add[#add + 1] = { key = key, id = sp.id, effects = sp.effects, mags = sp.mags }", 1, true) ~= nil)
  check('identity.lua holds an instance that is not rolled yet for a tick',
    idn:find("if m == 0 and (e.minMagnitude or 0) > 0 then rolled = false end", 1, true) ~= nil)
  check('mpActiveSpellsOut forwards mags',
    g:find("out[i] = { key = e.key, id = worldmp.toNet(e.id), effects = e.effects, mags = e.mags }", 1, true) ~= nil)
  check('the peer reports the avatar roll back to the owner',
    g:find("{ id = worldmp.toNet(sp.id), effects = idx, mags = mags }", 1, true) ~= nil)
  local _, n = g:gsub('magnitudes = av%.rolledMagnitudes%(sp%),', '')
  check('both appliers (avatar and self) pass the roll to activeSpells:add', n == 2)
  check('the engine pins a passed roll as min == max, capped at the record max',
    cpp:find('effect.mMinMagnitude = effect.mMaxMagnitude = std::clamp(*m, 0.f, std::max(0.f, cap));', 1, true) ~= nil)
  local s0 = g:find('local function rolledMagnitudes(sp)', 1, true)
  local _, e0 = g:find('\n    return out\nend\n', s0, true)
  local env = { ipairs = ipairs, type = type }
  local rm = setfenv(assert(loadstring(g:sub(s0, e0) .. 'return rolledMagnitudes')), env)()
  local m = rm({ effects = { 0, 2, 5 }, mags = { 12, -1, 7.5 } })
  check('rolledMagnitudes keys by effect index and drops -1', m[0] == 12 and m[2] == nil and m[5] == 7.5)
  check('rolledMagnitudes of an older sender (no mags) is empty: the engine rolls', next(rm({ effects = { 0 } })) == nil)
end

print('s171 a creature bite held for one peer frame is shown on a client that saw no frame of it')
do
  -- The real puppet.lua, stubbed engine. A rat's use bit is set on ONE peer frame: two poses
  -- (8 then 0) arrive between two client frames. Before s171 the edge was read off the
  -- render-delayed target in onUpdate and a slow client (s171 measured the rat biting the
  -- player 35 -> 12 hp while its puppet stood idle) never saw it.
  local names = { 'openmw.core', 'openmw.self', 'openmw.types', 'openmw.interfaces', 'openmw.mp', 'openmw.animation', 'scripts.mp.interp' }
  local saved = {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  local played = {}
  local hpStat = { base = 20, current = 20 }
  local vec = function(x, y, z) return { x = x, y = y, z = z } end
  local now = 10
  package.loaded['openmw.core'] = { getRealTime = function() return now end, sendGlobalEvent = function() end,
    sound = { playSound3d = function() end } }
  package.loaded['openmw.self'] = { object = {}, controls = {}, position = vec(0, 0, 0),
    rotation = { getYaw = function() return 0 end, getPitch = function() return 0 end }, enableAI = function() end }
  package.loaded['openmw.types'] = {
    Actor = { STANCE = { Nothing = 0, Weapon = 1, Spell = 2 }, getStance = function() return 1 end, setStance = function() end,
      stats = { dynamic = { health = function() return hpStat end, magicka = function() return nil end, fatigue = function() return nil end } } },
    Creature = { objectIsInstance = function() return true end },
  }
  package.loaded['openmw.interfaces'] = {}
  package.loaded['openmw.mp'] = mpStub({ set = function() end })
  package.loaded['openmw.animation'] = { PRIORITY = { Weapon = 5, Hit = 4, WeaponLowerBody = 1 }, BONE_GROUP = { LowerBody = 0, Torso = 1, LeftArm = 2, RightArm = 3 }, hasGroup = function(_, g) return g == 'attack1' or g == 'hit1' end,
    playBlended = function(_, group, o) played[#played + 1] = group .. ':' .. tostring(o.startKey) .. '>' .. tostring(o.stopKey) end }
  package.loaded['scripts.mp.interp'] = nil
  local pup = dofile('./openmw/files/data/scripts/mp/puppet.lua')
  pup.engineHandlers.onInit({ actorKey = 'o:rat' })
  local pose = function(fl) return { x = 0, y = 0, z = 0, yaw = 0, pitch = 0, flags = fl, t = now } end
  pup.eventHandlers.MP_Pose(pose(16)); pup.engineHandlers.onUpdate(0.5)
  now = now + 0.05; pup.eventHandlers.MP_Pose(pose(24))
  now = now + 0.05; pup.eventHandlers.MP_Pose(pose(16))
  now = now + 0.5; pup.engineHandlers.onUpdate(0.5)
  check('a one-frame bite plays the whole attack once', #played == 1 and played[1] == 'attack1:start>stop', table.concat(played, ' '))
  now = now + 0.5; pup.engineHandlers.onUpdate(0.5)
  check('...and never again without a new edge', #played == 1, table.concat(played, ' '))
  -- A fast client sees the press and the release in two frames: still the whole bite, never
  -- cut to its recovery half by the release (what a player saw of every bite before s171).
  now = now + 0.05; pup.eventHandlers.MP_Pose(pose(24)); pup.engineHandlers.onUpdate(0.05)
  now = now + 0.05; pup.eventHandlers.MP_Pose(pose(16)); pup.engineHandlers.onUpdate(0.05)
  check('press and release in separate frames: one whole bite, not cut by the release', #played == 2 and played[2] == 'attack1:start>stop', table.concat(played, ' '))
  -- A blow the holder applied: the puppet flinches, as the holder's actor did; the kill does not.
  pup.eventHandlers.MP_Stats({ hp = { c = 12, b = 20 } })
  check('a landed hit (hp drop) plays a hit reaction on the puppet', #played == 3 and played[3] == 'hit1:nil>nil', table.concat(played, ' '))
  pup.eventHandlers.MP_Stats({ hp = { c = 0, b = 20 } })
  check('...but not the killing blow', #played == 3, table.concat(played, ' '))
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
end

print('ar5tbvgs a degraded puppet unloaded with its inactive cell re-arms on the peer\'s next pose')
do
  -- The real puppet.lua. The engine unloads an inactive object's scripts through onSave and
  -- reloads them through onLoad (ScriptTracker). Before the fix a degraded puppet (a holder-lost
  -- Info while the player was indoors) came back keyless with AI off; poses never re-armed it.
  local names = { 'openmw.core', 'openmw.self', 'openmw.types', 'openmw.interfaces', 'openmw.mp', 'openmw.animation', 'scripts.mp.interp' }
  local saved = {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  local now, ai, snap = 10, nil, nil
  local vec = function(x, y, z) return { x = x, y = y, z = z } end
  package.loaded['openmw.core'] = { getRealTime = function() return now end, sound = { playSound3d = function() end },
    sendGlobalEvent = function(name, d) if name == 'mpSnapRequest' then snap = d end end }
  package.loaded['openmw.self'] = { object = {}, controls = {}, position = vec(0, 0, 0),
    rotation = { getYaw = function() return 0 end, getPitch = function() return 0 end }, enableAI = function(_, on) ai = on end }
  package.loaded['openmw.types'] = { Actor = { STANCE = { Nothing = 0, Weapon = 1, Spell = 2 }, getStance = function() return 0 end } }
  package.loaded['openmw.interfaces'] = {}
  package.loaded['openmw.mp'] = mpStub({ set = function() end })
  package.loaded['openmw.animation'] = {}
  local pose = function() return { x = 300, y = 0, z = 0, yaw = 0, pitch = 0, flags = 0, t = now } end
  local function reload(pup)
    local state = pup.engineHandlers.onSave()
    package.loaded['scripts.mp.interp'] = nil
    local fresh = dofile('./openmw/files/data/scripts/mp/puppet.lua')
    fresh.engineHandlers.onLoad(state)
    return fresh
  end
  package.loaded['scripts.mp.interp'] = nil
  local pup = dofile('./openmw/files/data/scripts/mp/puppet.lua')
  pup.engineHandlers.onInit({ actorKey = 'o:guard' })
  pup.eventHandlers.MP_Detach({ degraded = true })
  pup.eventHandlers.MP_Detach({ degraded = true }) -- a second outage before any pose
  pup = reload(pup)
  check('a degraded puppet reloaded keeps its own AI on', ai == true, tostring(ai))
  pup.eventHandlers.MP_Pose(pose())
  now = now + 0.5; pup.engineHandlers.onUpdate(0.5)
  check('...and the next pose re-arms it under its own key', ai == false and snap ~= nil and snap.actorKey == 'o:guard',
    'ai=' .. tostring(ai) .. ' snap=' .. tostring(snap and snap.actorKey))
  -- A live puppet still reloads live; a detached script (no key, not degraded) leaves the AI alone.
  snap = nil
  pup = reload(pup)
  pup.eventHandlers.MP_Pose(pose())
  now = now + 0.5; pup.engineHandlers.onUpdate(0.5)
  check('a live puppet reloads driving the same actor', ai == false and snap ~= nil and snap.actorKey == 'o:guard',
    'ai=' .. tostring(ai) .. ' snap=' .. tostring(snap and snap.actorKey))
  pup.eventHandlers.MP_Detach({})
  ai = nil
  reload(pup)
  check('a detached script never switches the AI off on reload', ai == nil, tostring(ai))
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
end

print('s171 a charging creature\'s puppet keeps up with it and arrives with it')
do
  -- The real puppet.lua against a stub character controller (movement x walk/run speed, yaw
  -- applied in full) at 30 fps. The peer's rat stands 600 u off, runs at the player at its run
  -- speed and stops 140 u short; poses at 20 Hz, 50 ms in flight. Before s171 (dist / 96 with no
  -- feed-forward) the puppet trailed by 121-128 u and got there 1.2 s after the peer's rat.
  local names = { 'openmw.core', 'openmw.self', 'openmw.types', 'openmw.interfaces', 'openmw.mp', 'openmw.animation', 'scripts.mp.interp' }
  local saved = {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  local a1 = math.atan
  math.atan = function(y, x) if x then return math.atan2(y, x) end return a1(y) end -- the client's Lua 5.4
  local RUN, WALK, now = 250, 147, 0
  local function v3(x, y, z) return setmetatable({ x = x, y = y, z = z }, { __sub = function(p, q) return v3(p.x - q.x, p.y - q.y, p.z - q.z) end,
    __index = { length = function(p) return math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z) end } }) end
  local me = { controls = {}, position = v3(0, 600, 0), yaw = 0, object = {}, enableAI = function() end }
  me.rotation = { getYaw = function() return me.yaw end, getPitch = function() return 0 end }
  package.loaded['openmw.core'] = { getRealTime = function() return now end, sound = { playSound3d = function() end },
    sendGlobalEvent = function(name, d) if name == 'mpSnapRequest' then me.snap = d end end }
  package.loaded['openmw.self'] = me
  package.loaded['openmw.types'] = { Actor = { STANCE = { Nothing = 0, Weapon = 1, Spell = 2 }, getStance = function() return 1 end,
    setStance = function() end, getRunSpeed = function() return RUN end, getWalkSpeed = function() return WALK end },
    Creature = { objectIsInstance = function() return true end } }
  package.loaded['openmw.interfaces'] = {}
  package.loaded['openmw.mp'] = mpStub({ set = function() end })
  package.loaded['openmw.animation'] = { PRIORITY = { Weapon = 5, WeaponLowerBody = 1 }, BONE_GROUP = { LowerBody = 0, Torso = 1, LeftArm = 2, RightArm = 3 }, hasGroup = function() return false end, playBlended = function() end }
  package.loaded['scripts.mp.interp'] = nil
  local pup = dofile('./openmw/files/data/scripts/mp/puppet.lua')
  pup.engineHandlers.onInit({ actorKey = 'o:rat' })
  local function truth(t) return t < 1 and 600 or math.max(140, 600 - RUN * (t - 1)) end
  local nextPose, dt, worst, arrived = 0, 1 / 30, 0, nil
  while now < 5 do
    while nextPose <= now - 0.05 do
      local y = truth(nextPose)
      pup.eventHandlers.MP_Pose({ x = 0, y = y, z = 0, yaw = math.pi, pitch = 0, flags = 16 + ((y > 140 and nextPose >= 1) and 1 or 0), t = now })
      nextPose = nextPose + 0.05
    end
    pup.engineHandlers.onUpdate(dt)
    if me.snap then me.position = v3(me.snap.x, me.snap.y, me.snap.z); me.snap = nil end
    local c = me.controls
    me.yaw = me.yaw + (c.yawChange or 0)
    local step = (c.movement or 0) * (c.run and RUN or WALK) * dt
    me.position = v3(me.position.x + math.sin(me.yaw) * step, me.position.y + math.cos(me.yaw) * step, 0)
    now = now + dt
    if now > 1.2 and truth(now) > 140 then worst = math.max(worst, math.abs(me.position.y - truth(now))) end
    if not arrived and now > 1 and me.position.y <= 150 then arrived = now end
  end
  check('while it charges the puppet trails the peer by < 80 u (was 128)', worst < 80, string.format('worst %.0f u', worst))
  check('the puppet arrives within 0.4 s of the peer\'s rat (was 1.2 s)', arrived ~= nil and arrived - (1 + 460 / RUN) < 0.4,
    string.format('arrived %s, peer %.2f', tostring(arrived), 1 + 460 / RUN))
  math.atan = a1
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
end

print('s120 an NPC puppet keeps walking with its owner while it shows the owner\'s swings')
do
  -- The peer's NPC strafes +/-150 u at walk speed and swings every 1.3 s (the use bit up 0.6 s):
  -- OpenMW's AI moves while it attacks. The stub engine moves an actor only while no clip holds
  -- its legs at Movement or above (an NPC's movement comes from its legs' animation) and sways
  -- it 1.5 u a frame instead. Before s120 the swing took every bone group at Weapon: the puppet
  -- stood through most of each cycle and the fight happened 150-250 u from where players saw it.
  local names = { 'openmw.core', 'openmw.self', 'openmw.types', 'openmw.interfaces', 'openmw.mp', 'openmw.animation', 'scripts.mp.interp' }
  local saved = {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  local a1 = math.atan
  math.atan = function(y, x) if x then return math.atan2(y, x) end return a1(y) end
  local RUN, WALK, now = 250, 150, 0
  local function v3(x, y, z) return setmetatable({ x = x, y = y, z = z }, { __sub = function(p, q) return v3(p.x - q.x, p.y - q.y, p.z - q.z) end,
    __index = { length = function(p) return math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z) end } }) end
  local me = { controls = {}, position = v3(0, 0, 0), yaw = 0, object = {}, enableAI = function() end }
  me.rotation = { getYaw = function() return me.yaw end, getPitch = function() return 0 end }
  package.loaded['openmw.core'] = { getRealTime = function() return now end, sound = { playSound3d = function() end },
    sendGlobalEvent = function(name, d) if name == 'mpSnapRequest' then me.snap = d end end }
  package.loaded['openmw.self'] = me
  package.loaded['openmw.types'] = { Actor = { STANCE = { Nothing = 0, Weapon = 1, Spell = 2 }, getStance = function() return 1 end,
    setStance = function() end, getRunSpeed = function() return RUN end, getWalkSpeed = function() return WALK end,
    EQUIPMENT_SLOT = { CarriedRight = 16 }, getEquipment = function() return nil end },
    Creature = { objectIsInstance = function() return false end }, Weapon = { objectIsInstance = function() return false end, TYPE = {} } }
  package.loaded['openmw.interfaces'] = {}
  package.loaded['openmw.mp'] = mpStub({ set = function() end })
  local P = { Movement = 3, Hit = 4, Weapon = 5, WeaponLowerBody = 1 }
  local legs, clipUntil = 0, -1
  package.loaded['openmw.animation'] = { PRIORITY = P, BONE_GROUP = { LowerBody = 0, Torso = 1, LeftArm = 2, RightArm = 3 },
    hasGroup = function() return true end,
    playBlended = function(_, _, o) local p = o.priority
      legs = type(p) == 'table' and (p[0] or 0) or p
      clipUntil = o.autoDisable == false and math.huge or now + 0.6 end }
  package.loaded['scripts.mp.interp'] = nil
  local pup = dofile('./openmw/files/data/scripts/mp/puppet.lua')
  pup.engineHandlers.onInit({ actorKey = 'o:eldafire' })
  -- a triangle wave 0 -> +150 -> -150 -> +150 ... at 150 u/s
  local function truth(t) local ph = (t * WALK + 150) % 600; return ph < 300 and ph - 150 or 450 - ph end
  local function yawAt(t) local ph = (t * WALK + 150) % 600; return ph < 300 and math.pi / 2 or -math.pi / 2 end
  local nextPose, dt, worst, sway = 0, 1 / 30, 0, 1.5
  while now < 12 do
    while nextPose <= now - 0.05 do
      local use = (nextPose % 1.3) < 0.6 and 8 or 0
      pup.eventHandlers.MP_Pose({ x = truth(nextPose), y = 0, z = 0, yaw = yawAt(nextPose), pitch = 0, flags = 16 + use, t = now })
      nextPose = nextPose + 0.05
    end
    pup.engineHandlers.onUpdate(dt)
    if me.snap then me.position = v3(me.snap.x, me.snap.y, me.snap.z); me.snap = nil end
    local c = me.controls
    me.yaw = me.yaw + (c.yawChange or 0)
    if now < clipUntil and legs >= P.Movement then
      sway = -sway; me.position = v3(me.position.x + sway, me.position.y, 0)
    else
      local step = (c.movement or 0) * (c.run and RUN or WALK) * dt
      me.position = v3(me.position.x + math.sin(me.yaw) * step, me.position.y + math.cos(me.yaw) * step, 0)
    end
    now = now + dt
    if now > 1 then worst = math.max(worst, math.abs(me.position.x - truth(now - 0.125))) end
  end
  check('an NPC puppet keeps within 80 u of its owner while the owner swings (was frozen)', worst < 80, string.format('worst %.0f u', worst))
  math.atan = a1
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
end

print('s172 a friend\'s or an NPC\'s blow plays keys that exist; a puppet\'s speed is not ramped twice')
do
  -- Every key a puppet plays must exist in the retail animations: Animation::reset refuses a
  -- missing one SILENTLY. The follow sections are small/medium/large only (Morrowind.bsa:
  -- 'weapononehand: chop small follow stop' and no size-less one), so a friend's or an NPC's
  -- swing released into nothing and its wind-up stayed held.
  local names = { 'openmw.core', 'openmw.self', 'openmw.types', 'openmw.interfaces', 'openmw.mp', 'openmw.animation', 'scripts.mp.interp' }
  local saved = {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  local played, now = {}, 10
  package.loaded['openmw.core'] = { getRealTime = function() return now end, sendGlobalEvent = function() end, sound = { playSound3d = function() end } }
  package.loaded['openmw.self'] = { object = {}, controls = {}, position = { x = 0, y = 0, z = 0 },
    rotation = { getYaw = function() return 0 end, getPitch = function() return 0 end }, enableAI = function() end }
  package.loaded['openmw.types'] = {
    Actor = { STANCE = { Nothing = 0, Weapon = 1, Spell = 2 }, getStance = function() return 1 end, setStance = function() end,
      EQUIPMENT_SLOT = { CarriedRight = 16 }, getEquipment = function() return nil end },
    Creature = { objectIsInstance = function() return false end },
    Weapon = { objectIsInstance = function() return false end, TYPE = {} },
  }
  package.loaded['openmw.interfaces'] = {}
  package.loaded['openmw.mp'] = mpStub({ set = function() end })
  -- AS THE ENGINE DOES IT: a group still held (autoDisable = false) is NOT restarted by playing it
  -- again -- Animation::play only updates its priority -- until it is cancelled. With the stub
  -- that played every call, a held wind-up and a blow that never ran looked like a swing here
  -- (launch video 2026-10-20: a friend's sword raised through the whole fight).
  local held, pris = {}, {}
  package.loaded['openmw.animation'] = { PRIORITY = { Weapon = 5, Block = 6, Hit = 4, WeaponLowerBody = 1 }, BONE_GROUP = { LowerBody = 0, Torso = 1, LeftArm = 2, RightArm = 3 }, hasGroup = function() return true end,
    cancel = function(_, group) held[group] = nil end,
    playBlended = function(_, group, o)
      pris[#pris + 1] = o.priority
      if held[group] then return end
      if o.autoDisable == false then held[group] = true end
      played[#played + 1] = group .. ':' .. tostring(o.startKey) .. '>' .. tostring(o.stopKey)
    end }
  package.loaded['scripts.mp.interp'] = nil
  local pup = dofile('./openmw/files/data/scripts/mp/puppet.lua')
  pup.engineHandlers.onInit({ playerId = 7 })
  local pose = function(fl) return { x = 0, y = 0, z = 0, yaw = 0, pitch = 0, flags = fl, t = now } end
  pup.eventHandlers.MP_Pose(pose(16)); pup.engineHandlers.onUpdate(0.05)
  now = now + 0.05; pup.eventHandlers.MP_Pose(pose(24)); pup.engineHandlers.onUpdate(0.05)
  now = now + 0.5; pup.eventHandlers.MP_Pose(pose(16)); pup.engineHandlers.onUpdate(0.05)
  check('a friend\'s swing: wind-up to min attack on the press, the strike to the hit on the release',
    played[1] == 'handtohand:chop start>chop min attack' and played[2] == 'handtohand:chop max attack>chop hit', table.concat(played, ' '))
  -- THE FOLLOW IS ONE SECTION, after the strike: played as one range to Small Follow Stop the blow
  -- ran through the large, medium and small recoveries back to back (s194, Jenkins #254).
  now = now + 0.5; pup.engineHandlers.onUpdate(0.05)
  check('...then ONE follow section once the strike has run', played[3] == 'handtohand:chop small follow start>chop small follow stop' and #played == 3, table.concat(played, ' '))
  -- ...and the NEXT swing winds up again rather than finding its group still running.
  now = now + 0.5; pup.eventHandlers.MP_Pose(pose(24)); pup.engineHandlers.onUpdate(0.05)
  check('a second swing winds up again', played[4] == 'handtohand:chop start>chop min attack', table.concat(played, ' '))
  -- A new wind-up before the last blow's recovery: the recovery is dropped, not played over it.
  now = now + 0.5; pup.eventHandlers.MP_Pose(pose(16)); pup.engineHandlers.onUpdate(0.05)
  now = now + 0.05; pup.eventHandlers.MP_Pose(pose(24)); pup.engineHandlers.onUpdate(0.05)
  now = now + 1.0; pup.engineHandlers.onUpdate(0.05)
  check('a wind-up drops a pending recovery', played[6] == 'handtohand:chop start>chop min attack' and #played == 6, table.concat(played, ' '))
  -- Never the engine's own weapon priority (Weapon up, WeaponLowerBody legs): Animation::play erases
  -- an equal one, and the character's weapon idle went with it (frozen half-turn, 2026-10-21).
  local allAbove = #pris > 0
  for _, p in ipairs(pris) do if not (p[1] == 6 and p[2] == 6 and p[3] == 6 and p[0] == 1) then allAbove = false end end
  check('every swing half plays at Block on the upper body, WeaponLowerBody on the legs', allAbove)
  -- A HAIR OF TURN IS A TURN (character.cpp: any non-zero rotation is the turn state, its clip at a
  -- speed proportional to it): facing within ~1 degree sends no turn, so the stance idle plays
  -- instead of a turn clip frozen at near-zero speed (s194, Jenkins #256: turnleft1h after a blow).
  local ctl = package.loaded['openmw.self'].controls
  now = now + 2; pup.eventHandlers.MP_Pose({ x = 0, y = 0, z = 0, yaw = 0.005, pitch = 0, flags = 16, t = now })
  now = now + 0.3; pup.engineHandlers.onUpdate(0.05)
  check('facing within the deadband sends no turn', ctl.yawChange == 0, tostring(ctl.yawChange))
  now = now + 0.5; pup.eventHandlers.MP_Pose({ x = 0, y = 0, z = 0, yaw = 0.5, pitch = 0, flags = 16, t = now })
  now = now + 0.3; pup.engineHandlers.onUpdate(0.05)
  check('...a real turn still turns', ctl.yawChange and ctl.yawChange > 0.1, tostring(ctl.yawChange))
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
  local cpp = io.open('./openmw/apps/openmw/mwmechanics/character.cpp'):read('*a')
  check('character.cpp does not smooth a puppet\'s speed a second time (the peer already did)',
    cpp:find('if (isFirstPersonPlayer || MWMP::isPuppet(mPtr.getCellRef().getRefNum()))', 1, true) ~= nil)
end

print('an avatar moves for exactly as long as its owner simulated, and its poses match the owner\'s ring')
do
  -- The real avatar.lua at the peer's 20 fps against a stub controller (movement x run speed).
  -- The owner runs straight at 30 Hz inputs; at t=1 its engine hitches for 1 s of wall clock but
  -- simulates only 200 ms (the engine's per-frame cap). Before simMs the avatar ran the whole
  -- second and the owner was yanked ~200 u forward; now both cover the same ground.
  local names = { 'openmw.core', 'openmw.self', 'openmw.types', 'openmw.interfaces', 'openmw.mp', 'openmw.util' }
  local saved = {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  local RUN, now = 250, 0
  local v3
  local mt = {}
  mt.__add = function(p, q) return v3(p.x + q.x, p.y + q.y, p.z + q.z) end
  mt.__sub = function(p, q) return v3(p.x - q.x, p.y - q.y, p.z - q.z) end
  mt.__mul = function(p, k) return v3(p.x * k, p.y * k, p.z * k) end
  mt.__div = function(p, k) return v3(p.x / k, p.y / k, p.z / k) end
  mt.__index = { length = function(p) return math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z) end }
  v3 = function(x, y, z) return setmetatable({ x = x, y = y, z = z }, mt) end
  local me = { controls = {}, position = v3(0, 0, 0), object = { id = 'av' }, enableAI = function() end,
    rotation = { getYaw = function() return 0 end, getPitch = function() return 0 end } }
  local applied = {}
  package.loaded['openmw.core'] = { getRealTime = function() return now end,
    sendGlobalEvent = function(name, d) if name == 'mpAvatarApplied' then applied[#applied + 1] = d end end }
  package.loaded['openmw.self'] = me
  package.loaded['openmw.types'] = { Actor = { STANCE = { Nothing = 0, Weapon = 1 }, getStance = function() return 0 end,
    setStance = function() end, inventory = function() return { getAll = function() return {} end } end } }
  package.loaded['openmw.interfaces'] = {}
  package.loaded['openmw.mp'] = mpStub({})
  package.loaded['openmw.util'] = { vector3 = v3 }
  -- One replay: the owner runs 0.2-2.5 s at 60 fps (a 1 s hitch at t=1 simulating 200 ms);
  -- `jitter` holds every input sent in the first 200 ms of each half second back to its end,
  -- the late bursts a loaded link delivers. Returns the avatar's lag behind the owner at 2.4 s.
  local function replay(jitter)
    for i = #applied, 1, -1 do applied[i] = nil end
    me.position = v3(0, 0, 0); me.controls = {}
    local av = dofile('./openmw/files/data/scripts/mp/avatar.lua')
    local owner, ring, seq, acc = 0, {}, 0, 0
    local inflight = {} -- {arriveAt, data}
    local LAT = 0.04
    local t, frame = 0, 0
    local ownerNext, peerNext, lagAt24 = 0, 0, nil
    while t < 3 do
      if t >= ownerNext then
        local dt = 1 / 60
        if t >= 1 and t < 1 + 1 / 60 then ownerNext = t + 1; dt = 0.2 else ownerNext = t + 1 / 60 end -- the hitch
        local mv = (t >= 0.2 and t < 2.5) and 1 or 0 -- starts at rest (as a join does); stops at 2.5 s
        frame = frame + 1
        -- As player.lua: the ring entry and the input go out BEFORE this frame's physics, carrying
        -- the time simulated since the last one; this frame's time belongs to the next input.
        if frame % 2 == 0 or dt > 0.1 then
          seq = seq + 1
          ring[seq] = owner
          local at = t + LAT
          if jitter and (t % 0.5) < 0.2 then at = t - (t % 0.5) + 0.2 + LAT end
          inflight[#inflight + 1] = { at = at, d = { id = 1, seq = seq, move = mv, side = 0, yaw = 0, pitch = 0, flags = 1, simMs = math.floor(acc * 1000 + 0.5) } }
          acc = 0
        end
        owner = owner + RUN * mv * dt; acc = acc + dt
      end
      if t >= peerNext then
        now = t
        local keep = {}
        for _, m in ipairs(inflight) do if m.at <= t then av.eventHandlers.mpAvatarInput(m.d) else keep[#keep + 1] = m end end
        inflight = keep
        av.engineHandlers.onUpdate(0.05)
        local c = me.controls
        me.position = v3(0, me.position.y + (c.movement or 0) * RUN * 0.05, 0)
        peerNext = t + 0.05
        if not lagAt24 and t >= 2.4 then lagAt24 = owner - me.position.y end
      end
      t = t + 0.001
    end
    local worst, worstSeq = 0, 0
    for i = 10, #applied do
      local a = applied[i]
      if ring[a.seq] and math.abs(a.y - ring[a.seq]) > worst then worst, worstSeq = math.abs(a.y - ring[a.seq]), a.seq end
    end
    return { final = me.position.y - owner, worst = worst, worstSeq = worstSeq, seq = seq, lag = lagAt24 }
  end
  local r = replay(false)
  check('after the hitch the avatar stands where its owner does (was ~200 u ahead)',
    math.abs(r.final) < 10, string.format('avatar-owner %.0f', r.final))
  -- Exact while the controls hold; at a start or stop the owner's 60 fps controls change between
  -- two 30 Hz inputs, which is one frame of movement (4-8 u at a run) for that one sample.
  check('every pose matches the owner\'s ring entry for its seq to < 8 u', r.worst < 8,
    string.format('worst %.1f u at seq %d of %d', r.worst, r.worstSeq, r.seq))
  -- LATE BURSTS DO NOT PILE UP (s172 #159). A dry queue lost the rest of each frame, the time
  -- came in later anyway, and a continuous run only fell further behind until the cap dropped
  -- real movement. The body keeps moving and owes the time.
  local j = replay(true)
  check('with late input bursts the avatar trails a running owner by < 0.35 s of running (0.44 before)',
    j.lag ~= nil and j.lag < 0.35 * RUN, string.format('lag %.0f u (%.2f s)', j.lag or -1, (j.lag or 0) / RUN))
  check('...and stops where the owner stopped', math.abs(j.final) < 10, string.format('avatar-owner %.0f', j.final))
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
end

print('s172 an NPC\'s spell cast reaches other screens (reported from the actor, not the global script)')
do
  local cp = io.open('./openmw/files/data/scripts/mp/companion.lua'):read('*a')
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  local gl = globalSrc()
  check('companion.lua reads the cast on the actor and reports it on change',
    cp:find("isPlaying(self, 'spellcast')", 1, true) ~= nil and cp:find("sendGlobalEvent('mpActorCasting'", 1, true) ~= nil)
  check('actors.lua no longer requires openmw.animation in the global script (it threw every time)',
    ac:find("require('openmw.animation').isPlaying(obj, 'spellcast')", 1, true) == nil and ac:find('casting[refKeyOf(obj)]', 1, true) ~= nil)
  check('global.lua routes mpActorCasting to actors.noteCasting', gl:find('actors.noteCasting(', 1, true) ~= nil)
end

print('s175 a put racing a network apply reaches the server (the rebase expects the applied store)')
do
  local o = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  check('setContainerContents, applyContainerDelta and a refused put\'s return (OT3-278) record what the store will hold',
    select(2, o:gsub('watch%.expect, watch%.expectFrame = expect', '')) == 3)
  check('the rebase poll diffs against the expected store once the apply has had its frames',
    o:find('elseif frameNo < watch.expectFrame and not final then', 1, true) ~= nil and o:find('watch.last = watch.expect', 1, true) ~= nil)
  check('objects.tick counts frames', o:find('function objects.tick(now)' .. string.char(10) .. '    frameNo = frameNo + 1', 1, true) ~= nil
    or o:find('function objects.tick(now)' .. string.char(13, 10) .. '    frameNo = frameNo + 1', 1, true) ~= nil)
end

print('s172 a copy keeps pace with a walking friend instead of stop-starting behind them')
do
  -- The real puppet.lua against a stub controller that honours the 1.25 puppet speed margin
  -- (character.cpp). The friend walks straight at 147 u/s for 4 s; poses at 15 Hz, 50 ms in
  -- flight; 30 fps frames. The hysteresis stopped the copy at 4 u and waited for 24 u every
  -- ~170 ms: a stutter, and ~14 u lost on average (s172 #172).
  local names = { 'openmw.core', 'openmw.self', 'openmw.types', 'openmw.interfaces', 'openmw.mp', 'openmw.animation', 'scripts.mp.interp' }
  local saved = {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  local a1 = math.atan
  math.atan = function(y, x) if x then return math.atan2(y, x) end return a1(y) end
  local RUN, WALK, now = 250, 147, 0
  local function v3(x, y, z) return setmetatable({ x = x, y = y, z = z }, { __sub = function(p, q) return v3(p.x - q.x, p.y - q.y, p.z - q.z) end,
    __index = { length = function(p) return math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z) end } }) end
  local me = { controls = {}, position = v3(0, 0, 0), yaw = 0, object = {}, enableAI = function() end }
  me.rotation = { getYaw = function() return me.yaw end, getPitch = function() return 0 end }
  package.loaded['openmw.core'] = { getRealTime = function() return now end, sound = { playSound3d = function() end },
    sendGlobalEvent = function(name, d) if name == 'mpSnapRequest' then me.snap = d end end }
  package.loaded['openmw.self'] = me
  package.loaded['openmw.types'] = { Actor = { STANCE = { Nothing = 0, Weapon = 1, Spell = 2 }, getStance = function() return 1 end,
    setStance = function() end, getRunSpeed = function() return RUN end, getWalkSpeed = function() return WALK end },
    Creature = { objectIsInstance = function() return false end } }
  package.loaded['openmw.interfaces'] = {}
  package.loaded['openmw.mp'] = mpStub({ set = function() end })
  package.loaded['openmw.animation'] = { PRIORITY = { Weapon = 5, WeaponLowerBody = 1 }, BONE_GROUP = { LowerBody = 0, Torso = 1, LeftArm = 2, RightArm = 3 }, hasGroup = function() return false end, playBlended = function() end }
  package.loaded['scripts.mp.interp'] = nil
  local pup = dofile('./openmw/files/data/scripts/mp/puppet.lua')
  pup.engineHandlers.onInit({ playerId = 7 })
  local nextPose, dt, stops, frames, gapSum = 0, 1 / 30, 0, 0, 0
  local inflight = {}
  while now < 4 do
    while nextPose <= now do
      inflight[#inflight + 1] = { at = nextPose + 0.05, p = { x = 0, y = WALK * nextPose, z = 0, yaw = 0, pitch = 0, flags = 0, t = nextPose + 0.05 } }
      nextPose = nextPose + 1 / 15
    end
    local keep = {}
    for _, m in ipairs(inflight) do if m.at <= now then pup.eventHandlers.MP_Pose(m.p) else keep[#keep + 1] = m end end
    inflight = keep
    pup.engineHandlers.onUpdate(dt)
    if me.snap then me.position = v3(me.snap.x, me.snap.y, me.snap.z); me.snap = nil end
    local c = me.controls
    local step = math.min(c.movement or 0, 1.25) * (c.run and RUN or WALK) * dt
    me.position = v3(me.position.x + math.sin(me.yaw) * step, me.position.y + math.cos(me.yaw) * step, 0)
    me.yaw = me.yaw + (c.yawChange or 0)
    if now >= 2 then
      frames = frames + 1
      if (c.movement or 0) == 0 then stops = stops + 1 end
      gapSum = gapSum + (WALK * now - me.position.y)
    end
    now = now + dt
  end
  check('the copy never stops while its friend walks (t 2-4 s)', stops == 0, string.format('%d of %d frames at movement 0', stops, frames))
  check('...and trails the friend by little more than the render delay and flight (< 35 u)', gapSum / frames < 35, string.format('mean gap %.1f u', gapSum / frames))
  math.atan = a1
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
end

print('s117 a companion copy settles on a stopped target at 5 fps (200 ms frames)')
do
  -- The real puppet.lua against a stub character controller (movement x walk/run speed, yaw
  -- applied in full) at 30 fps. The peer's rat stands 600 u off, runs at the player at its run
  -- speed and stops 140 u short; poses at 20 Hz, 50 ms in flight. Before s171 (dist / 96 with no
  -- feed-forward) the puppet trailed by 121-128 u and got there 1.2 s after the peer's rat.
  local names = { 'openmw.core', 'openmw.self', 'openmw.types', 'openmw.interfaces', 'openmw.mp', 'openmw.animation', 'scripts.mp.interp' }
  local saved = {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  local a1 = math.atan
  math.atan = function(y, x) if x then return math.atan2(y, x) end return a1(y) end -- the client's Lua 5.4
  local RUN, WALK, now = 250, 147, 0
  local function v3(x, y, z) return setmetatable({ x = x, y = y, z = z }, { __sub = function(p, q) return v3(p.x - q.x, p.y - q.y, p.z - q.z) end,
    __index = { length = function(p) return math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z) end } }) end
  local me = { controls = {}, position = v3(0, 600, 0), yaw = 0, object = {}, enableAI = function() end }
  me.rotation = { getYaw = function() return me.yaw end, getPitch = function() return 0 end }
  package.loaded['openmw.core'] = { getRealTime = function() return now end, sound = { playSound3d = function() end },
    sendGlobalEvent = function(name, d) if name == 'mpSnapRequest' then me.snap = d end end }
  package.loaded['openmw.self'] = me
  package.loaded['openmw.types'] = { Actor = { STANCE = { Nothing = 0, Weapon = 1, Spell = 2 }, getStance = function() return 1 end,
    setStance = function() end, getRunSpeed = function() return RUN end, getWalkSpeed = function() return WALK end },
    Creature = { objectIsInstance = function() return true end } }
  package.loaded['openmw.interfaces'] = {}
  package.loaded['openmw.mp'] = mpStub({ set = function() end })
  package.loaded['openmw.animation'] = { PRIORITY = { Weapon = 5, WeaponLowerBody = 1 }, BONE_GROUP = { LowerBody = 0, Torso = 1, LeftArm = 2, RightArm = 3 }, hasGroup = function() return false end, playBlended = function() end }
  package.loaded['scripts.mp.interp'] = nil
  local pup = dofile('./openmw/files/data/scripts/mp/puppet.lua')
  pup.engineHandlers.onInit({ actorKey = 'o:rat' })
  -- The peer's NPC is placed (the attach snap lands the copy on it), then steps 50 u to the SIDE
  -- and stands. The client runs 5 fps (200 ms frames, the engine cap), a puppet's speed is not
  -- ramped (character.cpp), and the engine moves the body along the heading it HAD this frame,
  -- turning after. Full speed with the target to the side then circled it for a minute (s117).
  me.position = v3(0, 60, 0)
  local nextPose, dt, moved, prev = 0, 0.2, 0, nil
  while now < 12 do
    while nextPose <= now - 0.05 do
      local tx, ty = 0, 0
      if nextPose >= 1 then tx, ty = 45, 20 end
      pup.eventHandlers.MP_Pose({ x = tx, y = ty, z = 0, yaw = 0, pitch = 0, flags = 0, t = now })
      nextPose = nextPose + 0.05
    end
    pup.engineHandlers.onUpdate(dt)
    if me.snap then me.position = v3(me.snap.x, me.snap.y, me.snap.z); me.snap = nil end
    local c = me.controls
    local step = (c.movement or 0) * (c.run and RUN or WALK) * dt
    me.position = v3(me.position.x + math.sin(me.yaw) * step, me.position.y + math.cos(me.yaw) * step, 0)
    me.yaw = me.yaw + (c.yawChange or 0) -- the turn lands after the step
    if now > 9 and prev then moved = moved + (me.position - prev):length() end
    prev = me.position
    now = now + dt
  end
  check('the copy holds still once it reaches a stopped target (moved < 10 u in the last 3 s)', moved < 10, string.format('moved %.0f u', moved))
  math.atan = a1
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
end

print('s175 a weather change reaches the other players as the transition starts')
do
  local w = io.open('./openmw/files/data/scripts/mp/world.lua'):read('*a')
  check('MP_WorldWeather applies `next` when the holder is mid-transition, not only `current`',
    w:find("data.next ~= data.current) and data.next or data.current", 1, true) ~= nil
    and w:find('weatherRecordAt(target)', 1, true) ~= nil)
  -- The engine exposes these ONLY as (cell) overloads; called bare they throw inside the pcall
  -- and the holder never speaks (every region read as a silent holder, #148).
  check('the weather holder reads the sky WITH a cell (getCurrent/getNext/getTransition)',
    w:find('core.weather.getCurrent(cell)', 1, true) ~= nil and w:find('core.weather.getNext(cell)', 1, true) ~= nil
    and w:find('core.weather.getTransition(cell)', 1, true) ~= nil and w:find('core.weather.getCurrent()', 1, true) == nil)
end

-- WRONG BY CONSTRUCTION, SWALLOWED BY A PCALL. Each of these threw on every call and the pcall
-- around it hid it for months; the checks read the engine's own bindings so a stub cannot
-- invent an API the engine does not have.
print('engine API calls the pcalls were hiding')
do
  local function read(p) return io.open(p):read('*a') end
  local mp = './openmw/files/data/scripts/mp/'
  local animCpp = read('./openmw/apps/openmw/mwlua/animationbindings.cpp')
  local missing = {}
  for _, f in ipairs({ 'puppet.lua', 'companion.lua' }) do
    local src = read(mp .. f)
    for name in src:gmatch("anim%.(%w+)%(") do
      if not animCpp:find('api["' .. name .. '"]', 1, true) then missing[#missing + 1] = f .. ':anim.' .. name end
    end
    for name in src:gmatch("require%('openmw%.animation'%)%.(%w+)%(") do
      if not animCpp:find('api["' .. name .. '"]', 1, true) then missing[#missing + 1] = f .. ':animation.' .. name end
    end
  end
  check('every openmw.animation function the local scripts call is bound by the engine',
    #missing == 0, table.concat(missing, ' '))
  -- `enabled` is a GObject PROPERTY; there is no setEnabled method.
  local objCpp = read('./openmw/apps/openmw/mwlua/objectbindings.cpp')
  local calls = {}
  for _, f in ipairs({ 'global.lua', 'objects.lua', 'actors.lua', 'quests.lua', 'world.lua' }) do
    if read(mp .. f):find(':setEnabled(', 1, true) then calls[#calls + 1] = f end
  end
  check('no script calls obj:setEnabled (the engine binds obj.enabled, a property)',
    #calls == 0 and not objCpp:find('objectT["setEnabled"]', 1, true)
    and objCpp:find('objectT["enabled"] = sol::property(isEnabled, setEnabled)', 1, true) ~= nil, table.concat(calls, ' '))
  -- Self-gated setters (a `const SelfObject&` first argument, or a stat's asSelfObject cache)
  -- cannot succeed from the global script: they have to travel to the actor's own script.
  local gated = {}
  for _, cpp in ipairs({ 'types/actor.cpp', 'magicbindings.cpp', 'animationbindings.cpp' }) do
    for name in read('./openmw/apps/openmw/mwlua/' .. cpp):gmatch('%["(%w+)"%]%s*=%s*%[[^%]]*%]%(const SelfObject&') do
      gated[#gated + 1] = name
    end
  end
  local offenders = {}
  for _, f in ipairs({ 'global.lua', 'objects.lua', 'actors.lua', 'quests.lua', 'world.lua', 'combat.lua', 'admin.lua', 'net.lua' }) do
    for line in read(mp .. f):gmatch('[^\n]+') do
      if not line:match('^%s*%-%-') then
        for _, name in ipairs(gated) do
          if line:find('%.' .. name .. '%(') then offenders[#offenders + 1] = f .. ':' .. name end
        end
        if line:find('stats%.[%w%.%[%]]+%(%w+%)%.%a+%s*=[^=]') then offenders[#offenders + 1] = f .. ':stat setter' end
      end
    end
  end
  check('the global-context scripts call no Self-gated setter (found ' .. #gated .. ' in the bindings)',
    #gated >= 5 and #offenders == 0, table.concat(offenders, ' '))

  -- ...and the actor's own script applies what the global script now sends it.
  local names = { 'openmw.self', 'openmw.core', 'openmw.types', 'openmw.interfaces' }
  local saved = {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  local fight, equipped = { base = 30 }, nil
  local me = { object = {} }
  package.loaded['openmw.self'] = me
  package.loaded['openmw.core'] = { getRealTime = function() return 0 end }
  package.loaded['openmw.types'] = { Actor = {
    stats = { dynamic = {}, ai = { fight = function(o) return o == me and fight or nil end } },
    setEquipment = function(o, slots) if o == me then equipped = slots end end } }
  package.loaded['openmw.interfaces'] = {}
  local comp = dofile(mp .. 'companion.lua')
  comp.eventHandlers.mpSetStats({ ai = { fight = 90 } })
  check('companion.lua writes Fight/Flee/Alarm on itself (mpSetStats ai)', fight.base == 90, tostring(fight.base))
  comp.eventHandlers.mpSetEquipment({ [16] = 'iron dagger' })
  check('companion.lua equips itself from mpSetEquipment', equipped and equipped[16] == 'iron dagger')
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
end

print('s124 a dialogue result noticed just after the window closed still sends its claim')
do
  local q = io.open('./openmw/files/data/scripts/mp/quests.lua'):read('*a')
  local qs = io.open('./server/src/core/quests.ts'):read('*a')
  local grace = tonumber(q:match('local RELEASED_GRACE_S = (%d+)'))
  local server = tonumber(qs:match('RECENT_LOCK_MS = ([%d_]+);') and qs:match('RECENT_LOCK_MS = ([%d_]+);'):gsub('_', '') or nil)
  check('isTalkingTo honours a grace after release, inside the server\'s RECENT_LOCK_MS',
    grace ~= nil and server ~= nil and grace * 1000 < server and q:find('releasedId, releasedAt = obj.id, core.getRealTime()', 1, true) ~= nil,
    string.format('client %s s, server %s ms', tostring(grace), tostring(server)))
end

-- ============================================================ reconcile.lua against an engine-shaped frame
-- Backlog 507 and the MP-READINESS-AUDIT same-frame class. frameworld.lua applies changes the way
-- the engine does (removals at once, adds at the end of the frame); `frame()` is the tail of an
-- engine frame: the global onUpdate ends (reconcile.nextFrame) and applyDelayedActions runs.
print('reconcile.lua — inventories under the engine\'s end-of-frame rule')
do
  -- Its frame counter advances ONLY at the end of the global onUpdate; a player or object script
  -- has its own copy of the module, whose in-flight adds would never expire.
  local offenders = {}
  for _, name in ipairs({ 'player', 'identity', 'social', 'puppet', 'avatar', 'companion', 'selfkill', 'interp', 'menu' }) do
    local f = io.open('./openmw/files/data/scripts/mp/' .. name .. '.lua')
    if f then
      local src = f:read('*a'); f:close()
      if src:find("require('scripts.mp.reconcile')", 1, true) then offenders[#offenders + 1] = name end
    end
  end
  local g = globalSrc()
  check('reconcile.lua is required only in the global context, and the global onUpdate ends the frame',
    #offenders == 0 and g:find("tickStep('reconcile.nextFrame', reconcile.nextFrame)\n        end,", 1, true) ~= nil, table.concat(offenders, ', '))
  -- The call sites the behavioural cases below stand for: revert any of them and this fails.
  local ad = g:match('local function applyAvatarDoc%(id%)(.-)\nend\n') or ''
  local pe = g:match('local function pushEquipmentToPuppet%(id%)(.-)\nend\n') or ''
  local rt = g:match('local function restoreTick%(%)(.-)\nend\n') or ''
  check('applyAvatarDoc reconciles through reconcile.reconcileInventory and reruns while anything is in flight',
    ad:find('reconcile.reconcileInventory(', 1, true) ~= nil and ad:find('avatarDocDirty[id] = true', 1, true) ~= nil)
  check('OT3-480: a resume into a live engine skips the inventory grant and re-declares',
    rt:find('if record.liveEngine and only == nil then', 1, true) ~= nil and rt:find("kind = 'PlayerInventory'", 1, true) ~= nil
      and g:find("wasJoined and net.authPath == 'resume'", 1, true) ~= nil)
  check('MP_AvatarState only marks the avatar; avatarDocTick applies once per frame',
    g:find('avatarDocDirty[data.id] = true', 1, true) ~= nil and g:find('avatarDocTick()', 1, true) ~= nil)
  check('pushEquipmentToPuppet counts what is in flight (reconcile.held), so a spawn grants an equipped item once',
    pe:find('reconcile.held(inventory, key, grantId) == 0', 1, true) ~= nil and pe:find('countOf', 1, true) == nil)
  check('the rejoin restore applies item states in a later frame (selfStatesTick), not in the grant frame',
    rt:find('pendingSelfStates = {', 1, true) ~= nil and rt:find('applyItemStates', 1, true) == nil)
  check('world-given spells wait for a doc applied in an earlier frame',
    g:find('reconcile.worldGivenSpells(present, docSpells', 1, true) ~= nil)
end
do
  package.loaded['scripts.mp.reconcile'] = nil
  local R = require('scripts.mp.reconcile')
  local FW = require('frameworld')
  local function world()
    local W = FW.new()
    return W, function() R.nextFrame(); W.endFrame() end
  end
  local function recon(W, inv, items, extra)
    local o = { inventory = inv, items = items, createObject = W.createObject, key = 'av', shed = true }
    for k, v in pairs(extra or {}) do o[k] = v end
    return R.reconcileInventory(o)
  end

  -- The stub itself must behave like objectbindings.cpp, or nothing below means anything.
  do
    local W, frame = world()
    local inv = W.inventory()
    inv:put('gem', 3)
    local piece = inv:getAll()[1]:split(1)
    local afterSplit = inv:countOf('gem')
    piece:moveInto(inv)
    local beforeFrame, pieceCount = inv:countOf('gem'), piece.count
    frame()
    check('frameworld: split lowers the stack at once, a moved piece reads 0, and it lands only at the end of the frame',
      afterSplit == 2 and pieceCount == 0 and beforeFrame == 2 and inv:countOf('gem') == 3)
    local threw = not pcall(function() piece:moveInto(inv) end)
    check("frameworld: moving an object that already says 0 throws, as the engine's removeFn does", threw)
  end

  -- #1 SOUL GEMS. A stack of three walked as {n=2},{n=1,soul}: exactly one gem gets the soul.
  do
    local W, frame = world()
    local inv = W.inventory()
    inv:put('misc_soulgem_common', 3)
    local n = R.applyItemStates(inv, 'misc_soulgem_common', { { n = 2 }, { n = 1, soul = 'mudcrab' } }, W.itemData, 'self')
    frame()
    check('item states: a soul for one gem fills ONE gem, not the whole stack of three',
      n == 1 and inv:countWhere('misc_soulgem_common', 'soul', 'mudcrab') == 1 and inv:countOf('misc_soulgem_common') == 3,
      string.format('applied=%d souled=%d total=%d', n, inv:countWhere('misc_soulgem_common', 'soul', 'mudcrab'), inv:countOf('misc_soulgem_common')))
  end
  do
    local W, frame = world()
    local inv = W.inventory()
    inv:put('iron_cuirass', 4)
    R.applyItemStates(inv, 'iron_cuirass', { { n = 1 }, { n = 2, condition = 50 }, { n = 1 } }, W.itemData, 'self')
    frame()
    check('item states: a worn pair in the middle of a stack of four wears two, and the pack still holds four',
      inv:countWhere('iron_cuirass', 'condition', 50) == 2 and inv:countOf('iron_cuirass') == 4)
  end

  -- #2 TWO DOCS IN ONE FRAME. The avatar must hold what the doc says once the frame is over.
  do
    local W, frame = world()
    local inv = W.inventory()
    recon(W, inv, { { id = 'iron_cuirass', n = 3 } })
    recon(W, inv, { { id = 'iron_cuirass', n = 3 } })
    frame()
    check('avatar: the same doc twice in one frame grants the shortfall once (not 6 cuirasses)',
      inv:countOf('iron_cuirass') == 3, 'got ' .. inv:countOf('iron_cuirass'))
    recon(W, inv, { { id = 'iron_cuirass', n = 5 } })
    recon(W, inv, { { id = 'iron_cuirass', n = 7 } })
    frame()
    check('avatar: a rising count seen twice in one frame lands at the latest figure',
      inv:countOf('iron_cuirass') == 7, 'got ' .. inv:countOf('iron_cuirass'))
  end

  -- #3 A DROP WHILE ADDS ARE IN FLIGHT. Doc says 5 (queued), then 0, in one frame: the pass says
  -- it is not done, and the next frame's pass finishes it.
  do
    local W, frame = world()
    local inv = W.inventory()
    recon(W, inv, { { id = 'iron_cuirass', n = 5 } })
    local r = recon(W, inv, {})
    frame()
    local between = inv:countOf('iron_cuirass')
    local r2 = recon(W, inv, {})
    frame()
    check('avatar: a drop landing while the grant is in flight is finished on the next frame, not left behind',
      r.pending == true and between == 5 and inv:countOf('iron_cuirass') == 0 and r2.pending == false,
      string.format('pending=%s between=%d after=%d', tostring(r.pending), between, inv:countOf('iron_cuirass')))
  end

  -- #4 SPAWN: the doc grant and the equipment grant in one frame hand over ONE item.
  do
    local W, frame = world()
    local inv = W.inventory()
    recon(W, inv, { { id = 'dwemer_cuirass', n = 1 } }, { keep = { dwemer_cuirass = true } })
    for _ = 1, 2 do -- pushEquipmentToPuppet runs twice at spawn
      if R.held(inv, 'av', 'dwemer_cuirass') == 0 then R.moveInto(W.createObject('dwemer_cuirass', 1), inv, 'av', 'dwemer_cuirass') end
    end
    frame()
    check('avatar spawn: the equipped cuirass is granted once, not three times',
      inv:countOf('dwemer_cuirass') == 1, 'got ' .. inv:countOf('dwemer_cuirass'))
  end

  -- #5 ITEM STATES THEN A SECOND DOC IN THE SAME FRAME: the split pieces are in flight, not missing.
  do
    local W, frame = world()
    local inv = W.inventory()
    inv:put('iron_longsword', 3)
    R.applyItemStates(inv, 'iron_longsword', { { n = 1, condition = 10 }, { n = 2 } }, W.itemData, 'av')
    recon(W, inv, { { id = 'iron_longsword', n = 3 } })
    frame()
    check('avatar: a doc read in the frame an item state was split does not re-grant the split piece',
      inv:countOf('iron_longsword') == 3 and inv:countWhere('iron_longsword', 'condition', 10) == 1,
      'got ' .. inv:countOf('iron_longsword'))
  end

  -- #6 RELOG: states applied in the grant's own frame hit nothing; applied the next frame they land.
  do
    local W, frame = world()
    local inv = W.inventory()
    local r = R.reconcileInventory({ inventory = inv, items = { { id = 'misc_soulgem_grand', n = 2 } },
      createObject = W.createObject, key = 'self', shed = false })
    local tooSoon = R.applyItemStates(inv, 'misc_soulgem_grand', { { n = 1, soul = 'golden saint' }, { n = 1 } }, W.itemData, 'self')
    frame()
    local later = R.applyItemStates(inv, 'misc_soulgem_grand', { { n = 1, soul = 'golden saint' }, { n = 1 } }, W.itemData, 'self')
    frame()
    check('restore: item states wait for the grant to land (0 applied in its frame, 1 the next), and the soul survives the relog',
      r.pending == true and tooSoon == 0 and later == 1 and inv:countWhere('misc_soulgem_grand', 'soul', 'golden saint') == 1)
  end

  -- #7 A PLAYER'S OWN RESTORE never takes away what the debounced doc does not list.
  do
    local W, frame = world()
    local inv = W.inventory()
    inv:put('gold_001', 300)
    inv:put('ingred_marshmerrow_01', 2)
    R.reconcileInventory({ inventory = inv, items = { { id = 'gold_001', n = 261 } }, createObject = W.createObject, key = 'self', shed = false })
    frame()
    check('restore (shed=false): a surplus and an unlisted item stay -- picked up since the last flush',
      inv:countOf('gold_001') == 300 and inv:countOf('ingred_marshmerrow_01') == 2)
  end

  -- #9 A CONTAINER'S CANONICAL STATE TWICE IN ONE FRAME (ContainerState + WorldCellState on
  -- entry): it must hold the list, not twice the list.
  do
    local W, frame = world()
    local chest = W.inventory()
    chest:put('gold_001', 50)
    chest:put('iron_dagger', 1)
    local list = { { id = 'gold_001', n = 50 }, { id = 'misc_lockpick', n = 2 } }
    local function apply() return R.reconcileInventory({ inventory = chest, items = list, createObject = W.createObject, key = 'c:chest', shed = true }) end
    apply(); apply()
    frame()
    check('container: two canonical states in one frame hold the list once (no doubled loot)',
      chest:countOf('gold_001') == 50 and chest:countOf('misc_lockpick') == 2 and chest:countOf('iron_dagger') == 0,
      string.format('gold=%d picks=%d dagger=%d', chest:countOf('gold_001'), chest:countOf('misc_lockpick'), chest:countOf('iron_dagger')))
  end

  -- #8 PHANTOM SPELLS. The template NPC's spells on a fresh body are not the player's.
  do
    local tmpl = { present = { ['ancestor guardian'] = true, ['fireball'] = true, ['common disease'] = true },
      doc = { ['fireball'] = true } }
    local notYet = R.worldGivenSpells(tmpl.present, tmpl.doc, {}, nil)
    local g = R.generation()
    local sameFrame = R.worldGivenSpells(tmpl.present, tmpl.doc, {}, g)
    R.nextFrame()
    local later = R.worldGivenSpells({ fireball = true, ['common disease'] = true }, tmpl.doc, {}, g)
    check('world-given spells: none before the doc is applied, none in its frame, then only what the doc lacks',
      #notYet == 0 and #sameFrame == 0 and #later == 1 and later[1] == 'common disease',
      string.format('notYet=%d sameFrame=%d later=%s', #notYet, #sameFrame, table.concat(later, ',')))
  end

  -- OT3-278: a re-applied doc sheds only what a doc granted, never what the peer gave the body.
  do
    local first = R.spellsToShed({ ['ancestor guardian'] = true, fireball = true }, { fireball = true }, nil)
    check('first doc on a body: the template kit is shed', #first == 1 and first[1] == 'ancestor guardian', table.concat(first, ','))
    local granted = { fireball = true, ['bound dagger'] = true }
    local body = { fireball = true, ['bound dagger'] = true, ['rust chancre'] = true } -- caught on the peer
    local later = R.spellsToShed(body, { fireball = true, ['bound dagger'] = true }, granted)
    check('a later doc (an inventory change) keeps a disease caught on the peer it could not know of', #later == 0, table.concat(later, ','))
    local cured = R.spellsToShed(body, { fireball = true }, granted)
    check('...while a spell an earlier doc granted and this one drops is shed', #cured == 1 and cured[1] == 'bound dagger', table.concat(cured, ','))
    local reported = R.spellsToShed({ fireball = true, ['rust chancre'] = true }, { fireball = true },
      { fireball = true, ['rust chancre'] = true })
    check('...and the disease once the record listed it and the owner cured it', #reported == 1 and reported[1] == 'rust chancre')
  end
end

-- ============================================================ every MP_ handler, exercised
-- MP-READINESS-AUDIT item 3: of ~127 MP_ handlers 3 were executed by any test. A handler that
-- throws takes its whole subsystem down SILENTLY (the engine logs it and carries on), so the
-- floor every one of them must meet is: a malformed server event -- an empty body, or none --
-- does not throw. global.lua is loaded WHOLE here (its merged modules included), with engine
-- calls the stubs do not model answered by a permissive stand-in: this exercises the handlers'
-- own logic against bad input, not the engine.
print('global.lua -- every MP_ handler in the global context survives an empty and a nil body')
do
  for _, m in ipairs({ 'scripts.mp.net', 'scripts.mp.identity', 'scripts.mp.json', 'scripts.mp.objects', 'scripts.mp.actors',
      'scripts.mp.combat', 'scripts.mp.quests', 'scripts.mp.world', 'scripts.mp.admin', 'scripts.mp.reconcile' }) do
    package.loaded[m] = nil
  end
  local env = stubs.install({ system = true })
  -- ANYTHING: an engine value the stubs do not model. Indexing, calling and arithmetic answer
  -- with another stand-in (arithmetic with 0), so a handler's own logic runs to its end.
  local anything
  local mt = {}
  mt.__index = function() return anything end
  mt.__call = function() return anything end
  mt.__add = function() return 0 end; mt.__sub = mt.__add; mt.__mul = mt.__add; mt.__div = mt.__add
  mt.__unm = function() return 0 end
  mt.__concat = function(a, b) return tostring(type(a) == 'table' and '' or a) .. tostring(type(b) == 'table' and '' or b) end
  mt.__len = function() return 0 end
  mt.__tostring = function() return '<anything>' end
  anything = setmetatable({}, mt)
  local function permissive(t)
    local old = getmetatable(t)
    local oldIndex = old and old.__index
    return setmetatable(t, { __index = function(tbl, k)
      if oldIndex then
        local v = type(oldIndex) == 'function' and oldIndex(tbl, k) or oldIndex[k]
        if v ~= nil then return v end
      end
      return anything
    end })
  end
  -- The stubs answer an unnamed mp binding with nil; here it must be ANYTHING, or start()
  -- reads mp.isEnabled() as off and half the modules never get their deps.
  setmetatable(package.loaded['openmw.mp'], nil)
  for _, name in ipairs({ 'openmw.world', 'openmw.core', 'openmw.types', 'openmw.util', 'openmw.interfaces', 'openmw.mp' }) do
    permissive(package.loaded[name])
  end
  for _, sub in ipairs({ 'Actor', 'NPC', 'Item', 'Player' }) do permissive(env.types[sub]) end
  permissive(env.core.magic); permissive(env.world.mwscript)

  local okLoad, script = pcall(function() return assert(loadfile('./openmw/files/data/scripts/mp/global.lua'))() end)
  check('global.lua loads whole under the stubs (merged modules included)', okLoad and type(script) == 'table' and type(script.eventHandlers) == 'table',
    tostring(script))
  if okLoad and type(script) == 'table' and type(script.eventHandlers) == 'table' then
    -- What the engine does first: onInit runs start(), which hands every module its deps.
    local okInit, errInit = pcall(script.engineHandlers.onInit)
    check('global.lua onInit runs under the stubs (every module initialised)', okInit, tostring(errInit))
    local names = {}
    for name in pairs(script.eventHandlers) do if name:match('^MP_') then names[#names + 1] = name end end
    table.sort(names)
    local failures = {}
    for _, name in ipairs(names) do
      for _, body in ipairs({ 'empty', 'nil' }) do
        local ok, err = pcall(script.eventHandlers[name], body == 'empty' and {} or nil)
        if not ok then failures[#failures + 1] = name .. '(' .. body .. '): ' .. tostring(err):gsub('^.-:%d+: ', ''):sub(1, 90) end
      end
    end
    check(string.format('every MP_ handler survives an empty and a nil body (%d handlers, %d calls)', #names, #names * 2),
      #failures == 0, #failures .. ' threw:\n        ' .. table.concat(failures, '\n        '))

    -- s153 (#154): a pickup is said by its net id; a just-made record not registered yet is not
    -- reported at all (its declaration carries it once it has a net id).
    local from = #env.calls.events
    local okA, errA = pcall(function()
      script.eventHandlers.mpItemAcquiredOut({ id = 'Generated:0x7', n = 1 })
      script.eventHandlers.mpItemAcquiredOut({ id = 'iron_cuirass', n = 2 })
    end)
    local sent = {}
    for i = from + 1, #env.calls.events do
      local c = env.calls.events[i]
      if c.name == 'PlayerItemAcquired' then sent[#sent + 1] = tostring(c.body.id) .. 'x' .. tostring(c.body.n) end
    end
    check('an unregistered made record is not reported; an ordinary pickup is, by its id',
      okA and #sent == 1 and sent[1] == 'iron_cuirassx2', tostring(errA) .. ' sent: ' .. table.concat(sent, ','))

    -- s154 (#158): the invite can beat the Joined transition that queues the rejoin record; the
    -- record still in net must lose its stored position, or it takes the guest back where they
    -- logged out after the invite put them beside the host.
    local netm = package.loaded['scripts.mp.net']
    netm.playerRecord = { position = { cellKey = 'far', x = 1, y = 2, z = 3 }, inventory = {} }
    env.world.players[1] = { teleport = function() end } -- a client has a player to travel
    local okI, errI = pcall(script.eventHandlers.MP_InviteAccepted, { cellKey = 'host cell', x = 5, y = 6, z = 7 })
    env.world.players[1] = nil
    check('an invite ahead of the Joined transition strips the queued record position (s154)',
      okI and netm.playerRecord ~= nil and netm.playerRecord.position == nil and netm.playerRecord.inventory ~= nil, tostring(errI))
    netm.playerRecord = nil
  end
end


print('player.lua -- every MP_ handler in the player script survives an empty and a nil body')
do
  for _, m in ipairs({ 'scripts.mp.net', 'scripts.mp.identity', 'scripts.mp.json' }) do package.loaded[m] = nil end
  local env = stubs.install({})
  local anything
  local mt = {}
  mt.__index = function() return anything end
  mt.__call = function() return anything end
  mt.__add = function() return 0 end; mt.__sub = mt.__add; mt.__mul = mt.__add; mt.__div = mt.__add
  mt.__unm = function() return 0 end
  mt.__concat = function(a, b) return tostring(type(a) == 'table' and '' or a) .. tostring(type(b) == 'table' and '' or b) end
  mt.__len = function() return 0 end
  anything = setmetatable({}, mt)
  local function permissive(t)
    local old = getmetatable(t)
    local oldIndex = old and old.__index
    return setmetatable(t, { __index = function(tbl, k)
      if oldIndex then
        local v = type(oldIndex) == 'function' and oldIndex(tbl, k) or oldIndex[k]
        if v ~= nil then return v end
      end
      return anything
    end })
  end
  for _, name in ipairs({ 'openmw.core', 'openmw.types', 'openmw.util', 'openmw.interfaces', 'openmw.mp', 'openmw.self' }) do
    permissive(package.loaded[name])
  end
  for _, name in ipairs({ 'openmw.ui', 'openmw.async', 'openmw.input', 'openmw.nearby' }) do
    package.loaded[name] = permissive({})
  end
  for _, sub in ipairs({ 'Actor', 'NPC', 'Item', 'Player' }) do permissive(env.types[sub]) end
  local okLoad, script = pcall(function() return dofile('./openmw/files/data/scripts/mp/player.lua') end) -- sandboxed
  check('player.lua loads whole under the stubs', okLoad and type(script) == 'table' and type(script.eventHandlers) == 'table', tostring(script))
  if okLoad and type(script) == 'table' and type(script.eventHandlers) == 'table' then
    pcall(script.engineHandlers.onInit)
    local names, failures = {}, {}
    for name in pairs(script.eventHandlers) do if name:match('^MP_') then names[#names + 1] = name end end
    table.sort(names)
    for _, name in ipairs(names) do
      for _, body in ipairs({ 'empty', 'nil' }) do
        local ok, err = pcall(script.eventHandlers[name], body == 'empty' and {} or nil)
        if not ok then failures[#failures + 1] = name .. '(' .. body .. '): ' .. tostring(err):gsub('^.-:%d+: ', ''):sub(1, 90) end
      end
    end
    check(string.format('every MP_ handler in player.lua survives an empty and a nil body (%d handlers)', #names),
      #failures == 0 and #names >= 10, #failures .. ' threw:\n        ' .. table.concat(failures, '\n        '))
    -- OT3-278: a step of onFrame that throws is logged and the frame goes on (movementTick).
    local mpm = package.loaded['openmw.mp']
    local savedPoll, savedPrint = rawget(mpm, 'pollCommands'), _G.print
    mpm.pollCommands = function() error('boom in pollCommands') end
    local logged = {}
    _G.print = function(...) logged[#logged + 1] = table.concat({ ... }, ' ') end
    local okF, errF = pcall(script.engineHandlers.onFrame, 0.016)
    _G.print = savedPrint; mpm.pollCommands = savedPoll
    local saidIt = false
    for _, l in ipairs(logged) do if l:find('onFrame step pollCommands failed', 1, true) then saidIt = true end end
    check('player.lua onFrame isolates each step: a throwing pollCommands is logged, the frame does not abort',
      okF and saidIt, tostring(errF))
    -- OT3-278 finding 26: a SelfStats report with only hp.c (no b, no mp/ft) threw on '%.0f'.
    local saidS, savedP = {}, _G.print
    _G.print = function(...) saidS[#saidS + 1] = table.concat({ ... }, ' ') end
    local okS = pcall(script.eventHandlers.MP_SelfStats, { hp = { c = 12 }, mp = { b = 3 } })
    _G.print = savedP
    local failedS = false
    for _, l in ipairs(saidS) do if l:find('handler MP_SelfStats failed', 1, true) then failedS = true end end
    check('MP_SelfStats takes a report with only hp.c (missing b, a bar without c) without throwing',
      okS and not failedS and env.calls.testSet['selfStats'] == '12/0', table.concat(saidS, ' | '))
  end
end


-- ============================================================ net.lua: the ladder after a crash
-- s178: a player who got in through LOGIN (register refused: the account exists) lost the
-- server to a crash. The crash took the resume token with it, so the redial fell to register --
-- refused again -- and login, the rung that works, was never tried: triedLogin was still set
-- from the first join, and the client sat in Failed. A welcome now starts a fresh ladder.
print('net.lua -- a crash after a login join climbs the ladder again')
do
  fresh()
  local env = stubs.install({ password = 'pw' })
  local net = require('scripts.mp.net')
  local json = require('scripts.mp.json')
  local function authSent()
    net.onOpen()
    net.onJson(json.encode({ t = 'SessionHelloOk', serverName = 'test' }))
    local last = env.calls.json[#env.calls.json]
    return last and json.decode(last).t
  end
  local function refused(detail)
    net.onJson(json.encode({ t = 'SessionDisconnect', code = 'AUTH_FAILED', detail = detail }))
    net.onClose()
  end
  local function welcome(tok)
    net.onJson(json.encode({ t = 'SessionWelcome', playerId = 7, sessionToken = tok, motd = '', characters = {} }))
  end
  net.start()
  local first = authSent()
  refused('account already exists')
  local second = authSent()
  welcome('tok1')
  check('the first join is register, then login', first == 'SessionRegister' and second == 'SessionLoginRequest',
    tostring(first) .. ' then ' .. tostring(second))

  -- The crash: the socket drops, the redial presents the resume token, the new process never
  -- heard of it.
  net.state = 'Joined'
  net.resumeToken = 'tok1' -- the engine parks it (the stub's setResumeToken keeps nothing)
  net.onClose()
  env.advance(120); net.tick()
  local r = authSent()
  refused('resume token expired or unknown')
  local steps, rung = { r }, nil
  for _ = 1, 3 do
    if net.state == 'Failed' then break end
    rung = authSent()
    steps[#steps + 1] = rung
    if rung == 'SessionLoginRequest' then break end
    refused('account already exists')
  end
  check('after a crash the ladder reaches login instead of Failed',
    rung == 'SessionLoginRequest' and net.state ~= 'Failed',
    table.concat(steps, ' -> ') .. ' / state=' .. tostring(net.state))
end

-- ============================================================ net.lua: the second drop of a page
-- Prod 2026-10-14/16/18: a page's first drop resumed in place, its second was refused "resume
-- token expired or unknown" -- the redial presented the token the FIRST resume had already spent
-- (net.resumeToken was never refreshed at Welcome), fell to the spent boot ticket and rebooted.
print('net.lua -- every drop resumes with the token the last Welcome handed out')
do
  fresh()
  local env = stubs.install({ resumeToken = 'tok0' }) -- a reload: the stored token from last time
  local net = require('scripts.mp.net')
  local json = require('scripts.mp.json')
  local function authSent()
    net.onOpen()
    net.onJson(json.encode({ t = 'SessionHelloOk', serverName = 'test' }))
    return json.decode(env.calls.json[#env.calls.json])
  end
  local function welcome(tok)
    net.onJson(json.encode({ t = 'SessionWelcome', playerId = 7, sessionToken = tok, motd = '', characters = {} }))
  end
  local function drop()
    net.onClose()
    env.advance(120); net.tick()
    return authSent()
  end
  net.start()
  local first = authSent()
  welcome('tok1')
  local second = drop()
  welcome('tok2')
  local third = drop()
  check('boot resumes with the stored token, each drop with the latest Welcome token',
    first.t == 'SessionResume' and first.token == 'tok0'
      and second.t == 'SessionResume' and second.token == 'tok1'
      and third.t == 'SessionResume' and third.token == 'tok2',
    tostring(first.token) .. ' / ' .. tostring(second.token) .. ' / ' .. tostring(third.token))
end

-- ============================================================ net.lua: a world still booting
-- 2026-10-26: a cached engine dialled before the world listened; the gateway refused the
-- upgrade twice and the second close asked the page for a fresh ticket (reconnecting was
-- latched by the first) -- the dial loop stopped and 10 s later read "sign-in was refused".
print('net.lua -- refused dials before the first join keep retrying, no ticket rescue')
do
  fresh()
  local env = stubs.install({}) -- SSO: no password, no resume token
  local net = require('scripts.mp.net')
  net.start()
  for _ = 1, 4 do net.onClose(); env.advance(5); net.tick() end
  check('pre-join refusals stay in the dial loop and never ask for a fresh ticket',
    env.calls.testSet.needFreshTicket == nil and net.state ~= 'Failed',
    'needFreshTicket=' .. tostring(env.calls.testSet.needFreshTicket) .. ' state=' .. tostring(net.state))
end

print('friend sync: a friend\'s puppet jumps on a slow client, and a teleport is not walked')
do
  -- The real puppet.lua, a friend (playerId), poses at the server's 66 ms tick.
  local names = { 'openmw.core', 'openmw.self', 'openmw.types', 'openmw.interfaces', 'openmw.mp', 'openmw.animation', 'scripts.mp.interp' }
  local saved = {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  local a1 = math.atan
  math.atan = function(y, x) if x then return math.atan2(y, x) end return a1(y) end
  local now = 0
  local function v3(x, y, z) return setmetatable({ x = x, y = y, z = z }, { __sub = function(p, q) return v3(p.x - q.x, p.y - q.y, p.z - q.z) end,
    __index = { length = function(p) return math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z) end } }) end
  local me = { controls = {}, position = v3(0, 0, 0), object = {}, enableAI = function() end }
  me.rotation = { getYaw = function() return 0 end, getPitch = function() return 0 end }
  local snaps = {}
  package.loaded['openmw.core'] = { getRealTime = function() return now end, sound = { playSound3d = function() end },
    sendGlobalEvent = function(name, d) if name == 'mpSnapRequest' then snaps[#snaps + 1] = d end end }
  package.loaded['openmw.self'] = me
  package.loaded['openmw.types'] = { Actor = { STANCE = { Nothing = 0, Weapon = 1, Spell = 2 }, getStance = function() return 0 end,
    setStance = function() end, getRunSpeed = function() return 250 end, getWalkSpeed = function() return 150 end } }
  package.loaded['openmw.interfaces'] = {}
  package.loaded['openmw.mp'] = mpStub({ set = function() end })
  package.loaded['openmw.animation'] = {}
  local function friend()
    package.loaded['scripts.mp.interp'] = nil
    local pup = dofile('./openmw/files/data/scripts/mp/puppet.lua')
    pup.engineHandlers.onInit({ playerId = 7 })
    return pup
  end
  -- Jumps: one pose with bit 2 every 0.5 s, the friend standing still; the client at 9 fps (110 ms
  -- frames, longer than the 66 ms a pose spans). Before: about two jumps in five were stepped over.
  local pup, jumps, nextPose, n = friend(), 0, 0, 0
  while now < 10 do
    while nextPose <= now do
      n = n + 1
      pup.eventHandlers.MP_Pose({ x = 0, y = 0, z = 0, yaw = 0, pitch = 0, flags = (n % 8 == 0) and 4 or 0, t = nextPose })
      nextPose = nextPose + 0.066
    end
    pup.engineHandlers.onUpdate(0.11)
    if me.controls.jump then jumps = jumps + 1 end
    now = now + 0.11
  end
  local sent = math.floor(n / 8)
  check('a 9 fps client plays every jump its friend made, once', jumps >= sent - 1 and jumps <= sent,
    string.format('%d jumps played of %d sent', jumps, sent))
  -- A respawn 3000 u away in the same cell. Before: the render-delayed target swept the line
  -- between the two spots, the distance snap landed on it, and the cooldown held it there.
  now, nextPose, snaps = 20, 20, {}
  me.position = v3(0, 0, 0)
  pup = friend()
  local function run(seconds, y)
    local t0 = now
    while now < t0 + seconds do
      while nextPose <= now do
        pup.eventHandlers.MP_Pose({ x = 0, y = y, z = 0, yaw = 0, pitch = 0, flags = 0, t = nextPose })
        nextPose = nextPose + 0.066
      end
      pup.engineHandlers.onUpdate(1 / 30)
      if #snaps > 0 then local s = snaps[#snaps]; me.position = v3(s.x, s.y, s.z) end
      now = now + 1 / 30
    end
  end
  run(1, 0)
  snaps = {}
  run(1.5, 3000)
  local bad = {}
  for _, s in ipairs(snaps) do if math.abs(s.y - 3000) > 1 then bad[#bad + 1] = string.format('%.0f', s.y) end end
  check('a friend who respawns 3000 u away is snapped there, never to a point between', #snaps >= 1 and #bad == 0,
    string.format('%d snaps, off-target at y=%s', #snaps, table.concat(bad, ',')))
  math.atan = a1
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
end

print('friend sync: the peer streams the avatar\'s body to friends and keeps a quick click')
do
  local g = globalSrc()
  check('a body entry (bit 7) precedes the seq-matched one, so an older server keeps today\'s pose',
    g:find('flags = e.flags + POSE_OBSERVER_BIT', 1, true) ~= nil
    and g:find('entries[#entries + 1] = e\n', 1, true) ~= nil
    and g:find('POSE_OBSERVER_BIT', 1, true) < g:find('entries[#entries + 1] = e\n', 1, true))
  check('a use press is latched until a stream entry carries it',
    g:find('if av.avatarUsing[data.id] then av.usePending[data.id] = true end', 1, true) ~= nil
    and g:find('((avatarUsing[id] or usePending[id]) and 8 or 0)', 1, true) ~= nil
    and g:find('if ok then jumpPending[id] = nil; usePending[id] = nil end', 1, true) ~= nil)
end

-- A LOST CONTAINER RACE MUST BE UNDONE. Two players take the last item at once; the winner's
-- Update (no byId, sent to the whole cell) reaches the loser BEFORE the loser's own refusal. It
-- was consumed as the loser's echo, the refusal then found no pending op, and the undo never ran:
-- the loser kept a copy of an item the server gave to somebody else.
print('objects.lua -- only an answered op consumes a ContainerUpdate echo')
do
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  env = stubs.install({})
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local objects = require('scripts.mp.objects')
  local said = {}
  objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return '0,0' end,
    noticeFn = function(t) said[#said + 1] = t end })
  local mine = objects.sendContainerOpByNet(7, 'take', 'iron dagger', 1, '0,0')
  objects.handlers.MP_ContainerUpdate({ net = 7, delta = { itemId = 'iron dagger', dn = -1 } }) -- the winner's
  objects.handlers.MP_ContainerOpResult({ opId = mine, ok = false, reason = 'gone' })
  local resync = 0
  for _, c in ipairs(env.calls.events) do if c.name == 'ResyncRequest' then resync = resync + 1 end end
  check('the refusal after another player\'s Update still undoes the take', resync == 1 and #said == 1,
    'resync=' .. resync .. ' notices=' .. #said)
  -- Our own success still consumes its echo: Result first, then the Update.
  local ok = objects.sendContainerOpByNet(7, 'take', 'iron dagger', 1, '0,0')
  objects.handlers.MP_ContainerOpResult({ opId = ok, ok = true })
  objects.handlers.MP_ContainerUpdate({ net = 7, delta = { itemId = 'iron dagger', dn = -1 } })
  objects.handlers.MP_ContainerOpResult({ opId = ok, ok = false, reason = 'gone' }) -- would undo if still pending
  check('an answered op still consumes its own echo', #said == 1, 'notices=' .. #said)
  -- Placements go into the cell the server names, not the receiver's own (the peer's dummy
  -- holds many cells; a client past a door still gets the old cell's late updates).
  local o = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  local _, n = o:gsub('cellArgFor%(data%.cellKey%)', '')
  check('ObjectPlace (and its OT3-611 re-adoption), ObjectMove and WorldCellState moves teleport into the named cell', n == 4, n .. ' of 4')
end

-- OT3-366: a trap that was there and is gone (a probe, a springing) is reported once; the server's
-- word removes it here and is not reported back.
print('objects.lua -- OT3-366 traps: a removal is reported once, a relayed one applied silently')
do
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  env = stubs.install({})
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local traps, cleared = { chest1 = { id = 'trap_fire00' }, chest2 = { id = 'trap_shock00' } }, {}
  local savedLockable = ty.Lockable
  ty.Lockable = setmetatable({
    getTrapSpell = function(o) return traps[o.id] end,
    setTrapSpell = function(o, s) cleared[#cleared + 1] = o.id; traps[o.id] = s end,
    objectIsInstance = function() return true end,
  }, { __index = savedLockable })
  local objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return '0,0' end, ownIdFn = function() return 1 end })
  local function obj(id) return { id = id, contentFile = 'morrowind.esm', isValid = function() return true end } end
  local c1, c2 = obj('chest1'), obj('chest2')
  local function trapsSent()
    local n = 0
    for _, c in ipairs(env.calls.events) do if c.name == 'ObjectTrap' then n = n + 1 end end
    return n
  end
  check('a first look only remembers the trap', objects.trapPoll(c1) == false and trapsSent() == 0)
  traps.chest1 = nil -- disarmed by a probe
  check('a trap gone is reported once, addressed', objects.trapPoll(c1) == true and trapsSent() == 1)
  check('and not again', objects.trapPoll(c1) == false and trapsSent() == 1)
  objects.trapPoll(c2)
  objects.handlers.MP_ObjectTrap({ ref = c2, cellKey = '0,0', byId = 99 })
  check('a relayed removal clears the trap and the poll does not report it back',
    cleared[#cleared] == 'chest2' and traps.chest2 == nil and objects.trapPoll(c2) == false and trapsSent() == 1)
  local o = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  check('wired: the cell poll runs it on clients, WorldCellState.traps applies, ObjectTrap goes through the outbox',
    o:find('if not peer then objects.trapPoll(obj) end -- OT3-366', 1, true) ~= nil
    and o:find("guard.entry('WorldCellState.traps'", 1, true) ~= nil and o:find('ObjectTrap = true', 1, true) ~= nil)
  ty.Lockable = savedLockable
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
end

-- OT3-475: a confiscation note becomes one Confiscated per stolen stack, addressed to the chest.
print('objects.lua -- OT3-475 confiscated goods are filed at the evidence chest')
do
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  env = stubs.install({})
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return '0,0' end, ownIdFn = function() return 1 end })
  local chest = { id = 'ev1', contentFile = 'morrowind.esm', isValid = function() return true end }
  objects.onScriptNote({ kind = 'confiscate', ref = chest, recordId = 'misc_dwrv_goblet00', count = 2, cellKey = 'vivec, hlaalu prison cells' })
  objects.onScriptNote({ kind = 'confiscate', ref = chest, recordId = '', count = 1, cellKey = 'x' })
  local sent = {}
  for _, c in ipairs(env.calls.events) do if c.name == 'Confiscated' then sent[#sent + 1] = c.body end end
  check('one Confiscated for the stack, at the chest in its cell; a nameless one is dropped',
    #sent == 1 and sent[1].ref == chest and sent[1].cellKey == 'vivec, hlaalu prison cells'
    and sent[1].itemId == 'misc_dwrv_goblet00' and sent[1].n == 2)
  local cpp = io.open('./openmw/apps/openmw/mwmechanics/mechanicsmanagerimp.cpp'):read('*a')
  check('the engine notes each moved stack on a multiplayer client',
    cpp:find('MWMP::effectNote("confiscate", targetContainer)', 1, true) ~= nil and cpp:find('note.mCount = toMove;', 1, true) ~= nil)
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
end

-- OT3-278 (containers): the holder seeds a first open on request; a refused put comes back; a
-- barter's purse delta is settled against what the server accepted.
print('objects.lua -- seed asks, refused puts and barter settlement (OT3-278)')
do
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  env = stubs.install({})
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return '0,0' end })
  local function near(a, b) return math.abs(a - b) <= 1 end
  -- Bought two items (values 100 and 50) for 300 gold; the 50 one was refused: 100 back.
  local send, back = objects.barterSettle(300, { { op = 'take', value = 100 }, { op = 'take', value = 50, refused = true } })
  check('a refused purchase is refunded at the trade\'s own price', near(back, 100) and near(send, 200), send .. ' / ' .. back)
  -- Sold one item for 40 (merchant -40); refused: the player pays the 40 back.
  send, back = objects.barterSettle(-40, { { op = 'put', value = 80, refused = true } })
  check('a refused sale is paid back and the purse keeps its gold', back == -40 and send == 0, send .. ' / ' .. back)
  send, back = objects.barterSettle(120, { { op = 'take', value = 60 } })
  check('an accepted trade sends its whole delta', send == 120 and back == 0)
  send, back = objects.barterSettle(10, { { op = 'take', value = 1000, refused = true }, { op = 'take', value = 0 } })
  check('a refund never exceeds what the trade paid', back <= 10 and send >= 0, send .. ' / ' .. back)
  local o = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  local h = o:sub((o:find('handlers.MP_ContainerSeedAsk', 1, true)))
  check('only the peer answers a seed ask, with a one-shot first-opener read',
    h:find('if not mp.isSystem() then return end', 1, true) ~= nil
    and h:find('containerOpenPending[obj.id] = { obj = obj, at = core.getRealTime(), live = live or nil, once = true }', 1, true) ~= nil)
  objects.handlers.MP_ContainerSeedAsk({ cellKey = '0,0', ref = { __refnum = { index = 1, contentFile = 0 } } })
  check('a browser ignores a seed ask', true)
  -- OT3-655: a container's levelled lists roll at resolve(); the peer has no window to do it.
  local resolveAt = h:find('pcall(function() types.Container.content(obj):resolve() end)', 1, true)
  check('the peer resolves a container before its seed read (levelled loot rolls at resolve)',
    resolveAt ~= nil and h:find('if types.Container.objectIsInstance(obj) then', 1, true) ~= nil
    and resolveAt < h:find('containerOpenPending[obj.id] = { obj = obj, at = core.getRealTime(), live = live or nil, once = true }', 1, true)
    and resolveAt > h:find('if not mp.isSystem() then return end', 1, true))
  local r = o:sub((o:find('handlers.MP_ContainerOpResult', 1, true)))
  check('a refused put moves the object back into the pack', r:find("elseif op.op == 'put' then", 1, true) ~= nil
    and r:find('piece:moveInto(inv)', 1, true) ~= nil)
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  -- A take still unanswered when the container's state lands is not in that state yet.
  local op = objects.sendContainerOpByNet(9, 'take', 'ingred_bread', 2, '0,0')
  local adj = objects.withPendingOps('n:9', { { id = 'ingred_bread', n = 3 }, { id = 'gold_001', n = 5 } })
  check('a state applies minus our unanswered take', #adj == 2 and adj[1].n == 1 and adj[2].n == 5)
  objects.handlers.MP_ContainerOpResult({ opId = op, ok = true })
  adj = objects.withPendingOps('n:9', { { id = 'ingred_bread', n = 3 } })
  check('an answered take is already in the state', adj[1].n == 3)
  check('a harvest is reported as the plant before it, then takes', o:find("for id, n in pairs(harvested or {}) do objects.sendContainerOp(object, 'take', id, n) end", 1, true) ~= nil
    and o:find('for id, n in pairs(harvested) do sent[id] = (sent[id] or 0) + n end', 1, true) ~= nil)
  check('a no-drop strip leaves the quest items the server names', ac:find('if item:isValid() and not keep[string.lower(item.recordId)] then item:remove() end', 1, true) ~= nil)
  check('the purse delta waits for the trade\'s ops', o:find('objects.barterSettleCheck(watch)', 1, true) ~= nil
    and o:find('objects.sendGoldOp(watch.obj, math.floor(nowGold - watch.gold))', 1, true) == nil)
end

-- A corpse's loot window and a pickpocket's Container window held the dialogue lock until the
-- looter left the cell: nobody else could loot or talk to that NPC ("talking to <them>").
print('quests.lua / player.lua -- a corpse takes no dialogue lock, a Container close releases one')
do
  local q = io.open('./openmw/files/data/scripts/mp/quests.lua'):read('*a')
  local pl = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local act = q:sub((q:find('function quests.onNpcActivate', 1, true)))
  check('onNpcActivate lets a dead NPC through before asking for a lock',
    act:find('if okDead and dead then return end', 1, true) ~= nil
    and act:find('if okDead and dead then return end', 1, true) < act:find('requestLock(obj)', 1, true))
  check('leaving a Container window releases the lock like leaving Dialogue',
    pl:find("if (talking(data.oldMode) or data.oldMode == 'Container') and not talking(data.newMode) then", 1, true) ~= nil)
end

-- A JUMP AFTER A PAUSE PLAYS. interp.lua stamps a sample that follows a pause at last.t + mean,
-- pulled toward arrival -- behind render time already scanned. The 1.6.0 scan (t > last scanned
-- render time) stepped over it: a friend who stood still for 0.3 s and jumped never left the
-- ground. Runs puppet.lua's own scan against the real interp.lua.
print('puppet.lua -- a late-stamped jump sample still plays')
do
  package.loaded['scripts.mp.interp'] = nil
  local Interp = require('scripts.mp.interp')
  local pp = io.open('./openmw/files/data/scripts/mp/puppet.lua'):read('*a')
  local a = pp:find('    local rt, jumped = now - interp:delay(), false', 1, true)
  local b = select(2, pp:find('    jumpPrimed = true', a, true))
  local scan = a and b and loadstring('local interp, now, bit, jumpPrimed = ...\n' .. pp:sub(a, b) .. '\nreturn jumped, jumpPrimed')
  check('the jump scan is where this test expects it', scan ~= nil)
  if scan then
    local function bit(f, n) return math.floor((f or 0) / 2 ^ n) % 2 >= 1 end
    local it, primed, played = Interp.new(), false, 0
    local function frame(now)
      it:target(now)
      local j; j, primed = scan(it, now, bit, primed)
      if j then played = played + 1 end
    end
    local t = 0
    for i = 1, 10 do t = i * 0.05; it:push({ t = t, x = 0, y = 0, z = 0, flags = 0 }); frame(t) end
    for k = 1, 6 do frame(t + k * 0.05) end -- standing still: no poses for 0.3 s
    t = t + 0.3
    it:push({ t = t, x = 0, y = 0, z = 0, flags = 4 }) -- the jump
    for k = 1, 10 do frame(t + k * 0.05) end
    check('a jump that follows a pause is played exactly once', played == 1, 'played ' .. played)
  end
end

-- ====================================== the WoW model on the peer: avatars stand where their owner is
print('global.lua -- the peer places an avatar on its owner\'s pose (clientAuthority)')
do
  local g = globalSrc()
  local a = g:find('function kit.placeAvatar(', 1, true)
  local b = a and select(2, g:find('\nend\n', a, true))
  local mk = a and b and loadstring('local remoteCell, isChargenCell, util, inviteCellArg = ...\nlocal kit = {}\n'
    .. g:sub(a, b) .. '\nreturn kit.placeAvatar')
  check('placeAvatar is where this test expects it', mk ~= nil)
  check('MP_MoveBatch places avatars only on the peer under clientAuthority',
    g:find("mp.isSystem() and net.flags and net.flags.clientAuthority == true then\n                    kit.placeAvatar(p.obj, e.id, e)", 1, true) ~= nil)
  local av = io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  check('a placed avatar is not walked from inputs', av:find('\n                moveAxis, sideAxis = 0, 0\n', 1, true) ~= nil)
  check('a placed avatar does not jump from inputs', av:find("if placed then\n                if jumpDue or jumpLatch then placedFatigue.jump(bit(ctl.flags, 1)) end -- a jump the owner's engine made\n                self.controls.jump = false", 1, true) ~= nil)
  check('the policy carries the placement mode', av:find('if data.placed ~= nil then placed = data.placed == true end', 1, true) ~= nil
    and g:find('mayHitMe = may, placed = placed', 1, true) ~= nil)
  if mk then
    local V = {}
    V.__index = V
    V.__sub = function(p, q) return setmetatable({ x = p.x - q.x, y = p.y - q.y, z = p.z - q.z }, V) end
    function V:length2() return self.x * self.x + self.y * self.y + self.z * self.z end
    local utilS = { vector3 = function(x, y, z) return setmetatable({ x = x, y = y, z = z }, V) end,
      transform = { rotateZ = function(r) return { yaw = r } end } }
    local function body(x, y, z)
      local o = { position = utilS.vector3(x, y, z), tp = {} }
      function o:isValid() return true end
      function o:teleport(cell, pos, opt) self.tp[#self.tp + 1] = { cell = cell, pos = pos, opt = opt }; self.position = pos end
      return o
    end
    local cells = { [7] = '3,4', [8] = 'imperial prison ship' }
    local place = mk(cells, function(k) return k == 'imperial prison ship' end, utilS,
      function(k) return k:match('^%-?%d+,%-?%d+$') and '' or k end)
    local o = body(0, 0, 0)
    place(o, 7, { x = 100, y = 0, z = 5, yaw = 1.5 })
    check('a moved owner moves the avatar there', #o.tp == 1 and o.tp[1].pos.x == 100 and o.tp[1].cell == '' and o.tp[1].opt.onGround == false)
    check('no rotation is passed: the body keeps the aim avatar.lua turns it to (pitch included)',
      o.tp[1] ~= nil and o.tp[1].opt.rotation == nil)
    place(o, 7, { x = 101, y = 0, z = 5, yaw = 1.5 })
    check('a rounding error does not nudge a body mid-swing', #o.tp == 1, tostring(#o.tp))
    local c = body(0, 0, 0)
    place(c, 8, { x = 50, y = 0, z = 0 })
    check('never into the chargen sanctuary', #c.tp == 0)
    local u = body(0, 0, 0)
    place(u, 9, { x = 50, y = 0, z = 0 })
    check('no cell yet, no placement', #u.tp == 0)
  end
end

-- ====================================== a placed avatar pays for its owner's movement
print('avatar.lua -- a placed body spends fatigue for running, swimming, sneaking and jumping (prod 2026-10-23)')
do
  local av = io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  local a = av:find('local placedFatigue = {}', 1, true)
  local b = a and select(2, av:find('\nfunction placedFatigue.jump(sneak)', a, true))
  b = b and select(2, av:find('\nend\n', b, true))
  local GM = { fFatigueRunBase = 5, fFatigueRunMult = 2, fFatigueSwimWalkBase = 2.5, fFatigueSwimWalkMult = 4,
    fFatigueSwimRunBase = 7, fFatigueSwimRunMult = 1, fFatigueSneakBase = 1.5, fFatigueSneakMult = 1.5,
    fFatigueJumpBase = 5, fFatigueJumpMult = 10 }
  local function mk(opts)
    local ft = { current = opts.ft or 100 }
    local env = setmetatable({
      core = { getGMST = function(k) return GM[k] end },
      self = {},
      types = { Actor = {
        stats = { dynamic = { fatigue = function() return ft end } },
        getEncumbrance = function() return opts.enc or 50 end,
        getCapacity = function() return opts.cap or 100 end,
        isSwimming = function() return opts.swim == true end,
      } },
    }, { __index = SANDBOX_G })
    local chunk = a and b and loadstring(av:sub(a, b) .. '\nreturn placedFatigue')
    if not chunk then return nil end
    setfenv(chunk, env)
    return chunk(), ft
  end
  local pf, ft = mk({})
  check('placedFatigue is where this test expects it', pf ~= nil)
  if pf then
    pf.move(1, 1, 0, true, false)
    check('a second of running costs fFatigueRunBase + encumbrance x fFatigueRunMult (5 + 0.5 x 2 = 6)',
      math.abs(ft.current - 94) < 1e-6, tostring(ft.current))
    pf, ft = mk({}); pf.move(1, 1, 0, false, false)
    check('walking on land costs nothing (as in the engine)', ft.current == 100, tostring(ft.current))
    pf, ft = mk({}); pf.move(0.5, 0.6, 0.8, true, false)
    check('scaled by time and by how hard the stick is pushed', math.abs(ft.current - (100 - 6 * 0.5)) < 1e-6, tostring(ft.current))
    pf, ft = mk({ swim = true }); pf.move(1, 1, 0, false, false)
    check('swimming at a walk costs the swim-walk rate', math.abs(ft.current - (100 - 4.5)) < 1e-6, tostring(ft.current))
    pf, ft = mk({}); pf.move(1, 1, 0, true, true)
    check('sneaking costs the sneak rate, run or not', math.abs(ft.current - (100 - 2.25)) < 1e-6, tostring(ft.current))
    pf, ft = mk({ enc = 150 }); pf.move(1, 1, 0, true, false)
    check('over capacity spends nothing (the engine does not move such a body either)', ft.current == 100)
    pf, ft = mk({}); pf.jump()
    check('a jump costs fFatigueJumpBase + encumbrance x fFatigueJumpMult (5 + 5 = 10)', math.abs(ft.current - 90) < 1e-6, tostring(ft.current))
    pf, ft = mk({ ft = 3 }); pf.jump()
    check('the bar stops at zero', ft.current == 0, tostring(ft.current))
    pf, ft = mk({ ft = -5 }); pf.jump()
    check('an already-negative bar is left as it is', ft.current == -5, tostring(ft.current))
  end
  check('the placed branch spends run fatigue before zeroing the axes',
    av:find('placedFatigue.move(frameDt, moveAxis, sideAxis, bit(ctl.flags, 0), bit(ctl.flags, 1))\n                moveAxis, sideAxis = 0, 0', 1, true) ~= nil)
  check('the placed branch charges a jump the owner made',
    av:find('if jumpDue or jumpLatch then placedFatigue.jump(bit(ctl.flags, 1)) end', 1, true) ~= nil)
  local pp = io.open('./openmw/files/data/scripts/mp/puppet.lua'):read('*a')
  check('puppet.lua remembers a punch this engine already voiced',
    pp:find('if not weapon and attack.successful and attack.damage and attack.damage.fatigue then lastPunchSoundAt = lastSwingAt end', 1, true) ~= nil)
  check('...and the fatigue drop does not voice it again',
    pp:find('if core.getRealTime() - lastPunchSoundAt > SWING_FEEL_WINDOW_S then', 1, true) ~= nil)
end

-- ====================================== a lowered base caps the avatar's bar
print('avatar.lua -- a base that drops pulls current down with it (prod 1.7.13: magicka 50/30)')
do
  local av = io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  local a = select(2, av:find('mpAvatarStats = function(stats)', 1, true))
  local b = a and av:find('\n        end,\n', a, true)
  local bars = {}
  local function bar(k) bars[k] = bars[k] or { base = 0, current = 0, modifier = 0 }; return function() return bars[k] end end
  local env = setmetatable({
    self = {}, print = function() end,
    types = { NPC = { objectIsInstance = function() return false end }, Actor = { stats = {
      level = function() return {} end, attributes = {},
      dynamic = { health = bar('hp'), magicka = bar('mp'), fatigue = bar('ft') },
    } } },
  }, { __index = SANDBOX_G })
  local chunk = a and b and loadstring('return function(stats)' .. av:sub(a + 1, b) .. ' end')
  check('mpAvatarStats is where this test expects it', chunk ~= nil)
  if chunk then
    setfenv(chunk, env)
    local apply = chunk()
    apply({ dynamic = { mp = { c = 50, b = 50 } } })
    apply({ dynamic = { mp = { b = 30 } } })
    check('a base-only restore that lowers magicka to 30 leaves it 30/30, not 50/30', bars.mp.current == 30 and bars.mp.base == 30)
    bars.mp.modifier = 20
    apply({ dynamic = { mp = { c = 45 } } })
    check('...while a Fortify still lifts the cap (45 of 30+20 stays)', bars.mp.current == 45)
  end
end

-- ====================================== a later doc never resets the peer's bars (OT3-278)
print('avatar.lua -- the first doc seeds a body\'s bars; a later doc\'s stale `c` does not reset them (OT3-278)')
do
  local av = io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  local a = select(2, av:find('mpAvatarStats = function(stats)', 1, true))
  local b = a and av:find('\n        end,\n', a, true)
  local function fresh()
    local bars = {}
    local function bar(k) bars[k] = bars[k] or { base = 0, current = 0, modifier = 0 }; return function() return bars[k] end end
    local env = setmetatable({
      self = {}, print = function() end,
      types = { NPC = { objectIsInstance = function() return false end }, Actor = { stats = {
        level = function() return {} end, attributes = {},
        dynamic = { health = bar('hp'), magicka = bar('mp'), fatigue = bar('ft') },
      } } },
    }, { __index = SANDBOX_G })
    local chunk = loadstring('return function(stats)' .. av:sub(a + 1, b) .. ' end')
    setfenv(chunk, env)
    return chunk(), bars
  end
  check('mpAvatarStats is where this test expects it', a ~= nil and b ~= nil)
  if a and b then
    local apply, bars = fresh()
    apply({ doc = true, dynamic = { hp = { c = 70, b = 80 }, mp = { c = 40, b = 50 }, ft = { c = 90, b = 100 } } })
    check('the first doc for a new body sets current health/magicka/fatigue',
      bars.hp.current == 70 and bars.mp.current == 40 and bars.ft.current == 90)
    bars.hp.current, bars.mp.current, bars.ft.current = 50, 20, 60 -- a hit, a cast, a sprint on the peer
    apply({ doc = true, dynamic = { hp = { c = 70, b = 90 }, mp = { c = 40, b = 50 }, ft = { c = 90, b = 100 } } })
    check('a second doc with stale currents leaves the bars where the peer had them',
      bars.hp.current == 50 and bars.mp.current == 20 and bars.ft.current == 60,
      bars.hp.current .. '/' .. bars.mp.current .. '/' .. bars.ft.current)
    check('...while its changed base (a level-up) applies', bars.hp.base == 90)
    apply({ doc = true, dynamic = { hp = { b = 90 }, mp = { b = 50 }, ft = { b = 100 } } })
    check('a base-only doc (what the server now sends mid-session) moves nothing', bars.hp.current == 50 and bars.mp.current == 20)
    apply({ dynamic = { hp = { c = 60, b = 90, g = 15 } } })
    check('a restore still adds its gain on top of the peer\'s bar', bars.hp.current == 65)
    apply({ doc = true, dynamic = { mp = { b = 10 } } })
    check('a lowered base still caps the bar', bars.mp.current == 10)
    local apply2, bars2 = fresh()
    apply2({ doc = true, level = 2 }) -- a doc with no bars yet (a fresh character)
    apply2({ doc = true, dynamic = { hp = { c = 33, b = 40 } } })
    check('the first doc that carries bars seeds them', bars2.hp.current == 33)
    -- OT3-501: this peer was a bystander (another peer held the player's cell and owned the bars);
    -- its body stood at the join-time seed. It becomes the canonical peer: the handover doc rules.
    local apply3, bars3 = fresh()
    apply3({ doc = true, dynamic = { hp = { c = 80, b = 80 }, mp = { c = 50, b = 50 }, ft = { c = 100, b = 100 } } })
    apply3({ doc = true, reseed = true, dynamic = { hp = { c = 20, b = 80 }, mp = { c = 5, b = 50 }, ft = { c = 60, b = 100 } } })
    check('a handover doc seeds the bars again (the previous peer\'s last report)',
      bars3.hp.current == 20 and bars3.mp.current == 5 and bars3.ft.current == 60,
      bars3.hp.current .. '/' .. bars3.mp.current .. '/' .. bars3.ft.current)
    bars3.hp.current = 12 -- a hit here, now that this body is the one that counts
    apply3({ doc = true, dynamic = { hp = { c = 20, b = 80 } } })
    check('...once: the next ordinary doc leaves this body\'s bars alone again', bars3.hp.current == 12)
    apply3({ reseed = true, dynamic = { hp = { c = 70, b = 80, g = 5 } } })
    check('reseed means nothing on a restore (not a doc)', bars3.hp.current == 17)
  end
  local avs = io.open('./openmw/files/data/scripts/mp/avatars.lua'):read('*a')
  check('applyAvatarDoc marks what it sends as a doc', avs:find("local st = { doc = true }", 1, true) ~= nil
    and avs:find("obj:sendEvent('mpAvatarStats', st)", 1, true) ~= nil)
end

-- ====================================== the avatar winds up as long as its owner held the button
print('avatar.lua -- a press during the follow-through still swings as hard as the owner held (prod 2026-10-23)')
do
  local av = io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  local a = av:find('local strike = {', 1, true)
  local b = a and select(2, av:find('\nfunction strike.hold(', a, true))
  b = b and select(2, av:find('\nend\n', b, true))
  local chunk = a and b and loadstring(av:sub(a, b) .. '\nreturn strike')
  check('strike is where this test expects it', chunk ~= nil)
  if chunk then
    local function fresh() return chunk() end
    -- The prod pattern: press at 0 while the body is busy, owner releases at 0.6, the body only
    -- reaches its wind-up at 0.5 -- so the raw input lets go 0.1 s into it (strength ~0).
    local s, held = fresh(), {}
    s.input(true, 0.0)
    for _, f in ipairs({ { 0.2, true, 'busy' }, { 0.5, true, 'windup' } }) do held[#held + 1] = s.hold(f[2], f[3], f[1]) end
    s.input(false, 0.6)
    check('held through the follow-through and into the wind-up', held[1] and held[2])
    check('still held after the owner let go, while the wind-up is shorter than their 0.6 s', s.hold(false, 'windup', 0.7) == true)
    check('...and at 1.05 s (0.55 s wound up)', s.hold(false, 'windup', 1.05) == true)
    check('released once it has wound up as long as the owner held', s.hold(false, 'windup', 1.15) == false)
    check('then it is the raw input again', s.hold(false, 'ready', 1.3) == false and s.pending == false)
    -- A tap stays a tap: released 0.05 s after the press, the wind-up is not stretched.
    s = fresh()
    s.input(true, 0); s.hold(true, 'windup', 0.02); s.input(false, 0.05)
    check('a tap is not turned into a charged blow', s.hold(false, 'windup', 0.1) == false)
    -- A press the body never acts on (no weapon drawn) is let go after START_WAIT_S.
    s = fresh()
    s.input(true, 0); s.input(false, 0.1)
    check('kept pressing while the body has not started', s.hold(false, 'ready', 1.0) == true)
    check('...but not for ever', s.hold(false, 'ready', 2.1) == false)
    -- A very long hold is capped.
    s = fresh()
    s.input(true, 0); s.hold(true, 'windup', 0.1); s.input(false, 5)
    check('the stretch is capped at MAX_HOLD_S', s.holdS == 1.5)
  end
  check('onUpdate routes use through strike.hold', av:find('strike.hold(useLatch or bit(input.flags, 3), body, core.getRealTime())', 1, true) ~= nil)
  check('mpAvatarInput feeds strike.input', av:find('strike.input(bit(data.flags, 3), core.getRealTime())', 1, true) ~= nil)
end

-- ====================================== a fall this engine measured reaches the claim
print('identity.lua -- the fall damage the engine did not apply is claimed as hp.fall (prod 2026-10-23)')
do
  local id = io.open('./openmw/files/data/scripts/mp/identity.lua'):read('*a')
  local a = id:find('local fall = { owed = 0, kd = false }', 1, true)
  local b = a and select(2, id:find('\nfunction identity.fallWatch()', a, true))
  b = b and select(2, id:find('\nend\n', b, true))
  local owed = {}
  local env = setmetatable({ identity = {}, mp = { takeFallDamage = function() return table.remove(owed, 1) or 0 end } },
    { __index = SANDBOX_G })
  local chunk = a and b and loadstring(id:sub(a, b) .. '\nreturn identity')
  check('fallWatch is where this test expects it', chunk ~= nil)
  if chunk then
    setfenv(chunk, env)
    local I = chunk()
    owed = { 0, 23.5, 0 }
    I.fallWatch(); I.fallWatch(); I.fallWatch()
    check('the engine\'s skipped fall damage is owed once', math.abs(I._fall.owed - 23.5) < 1e-6, tostring(I._fall.owed))
    env.mp.takeFallDamage = nil
    I.fallWatch()
    check('an engine without the binding owes nothing and does not throw', math.abs(I._fall.owed - 23.5) < 1e-6)
  end
  check('identity.tick takes falls every frame', id:find("    step('identity.fallWatch', function()\n        identity.fallWatch()\n    end)\n    step('identity.trackLocalChange', function()\n        trackLocalChange()", 1, true) ~= nil)
  check('the claim carries it as hp.fall', id:find('claim.hp.fall = math.floor(fall.owed * 10 + 0.5) / 10', 1, true) ~= nil)
  local ch = io.open('./openmw/apps/openmw/mwmechanics/character.cpp'):read('*a')
  check('character.cpp hands the skipped fall to MWMP', ch:find('if (isPlayer && MWMP::peerRulesBody())\n                                MWMP::recordFall(realHealthLost);', 1, true) ~= nil
    or ch:find('if (isPlayer && MWMP::peerRulesBody())\r\n                                MWMP::recordFall(realHealthLost);', 1, true) ~= nil)
  local lb = io.open('./openmw/apps/openmw/mwmp/luabindings.cpp'):read('*a')
  check('mp.takeFallDamage is bound', lb:find('api["takeFallDamage"]', 1, true) ~= nil)
end

-- ====================================== OT3-622: a client script's damage to its own player reaches the avatar
print('identity.lua -- a script loss the engine withheld is claimed as hp.script / ft.script (OT3-622)')
do
  local id = io.open('./openmw/files/data/scripts/mp/identity.lua'):read('*a')
  local a = id:find('local scriptLoss = { hp = 0, ft = 0 }', 1, true)
  local b = a and select(2, id:find('\nfunction identity.dropScriptLoss()', a, true))
  b = b and select(2, id:find('\n', b + 1, true))
  local owed = { [0] = {}, [2] = {} }
  local bars = { health = { current = 40, base = 100 }, fatigue = { current = 10, base = 100 } }
  local env = setmetatable({ identity = {}, self = {},
    mp = { takeSelfScriptLoss = function(i) return table.remove(owed[i] or {}, 1) or 0 end },
    Actor = { stats = { dynamic = { health = function() return bars.health end, fatigue = function() return bars.fatigue end } } } },
    { __index = SANDBOX_G })
  local chunk = a and b and loadstring(id:sub(a, b) .. '\nreturn identity')
  check('the script-loss block is where this test expects it', chunk ~= nil)
  if chunk then
    setfenv(chunk, env)
    local I = chunk()
    owed[0] = { 12.34, 0, 30 }; owed[2] = { 5 }
    I.scriptLossWatch(); I.scriptLossWatch(); I.scriptLossWatch()
    check('the withheld health loss is owed once', math.abs(I._scriptLoss.hp - 42.34) < 1e-6, tostring(I._scriptLoss.hp))
    check('the withheld fatigue loss too', math.abs(I._scriptLoss.ft - 5) < 1e-6)
    -- The peer rules: the claim carries it, on a bar built from the peer's word with no gain.
    local dyn = { hp = { c = 90, b = 100 }, ft = { c = 80, b = 100 } }
    local claim = { ft = { c = 70, b = 100, d = 3 } }
    local any = I.claimScriptLoss(claim, function(k) return ({ hp = 88 })[k] end, dyn)
    check('a claim is made', any == true)
    check('hp.script carries the tenths owed', claim.hp and claim.hp.script == 42.3, claim.hp and tostring(claim.hp.script))
    check('...on the peer\'s last word with d = 0 (never read as a heal)', claim.hp and claim.hp.c == 88 and claim.hp.d == 0 and claim.hp.b == 100)
    check('ft.script rides the existing fatigue claim, its gain kept', claim.ft.script == 5 and claim.ft.d == 3)
    check('the remainder below a tenth stays owed', math.abs(I._scriptLoss.hp - 0.04) < 1e-6 and I._scriptLoss.ft == 0)
    local none = {}
    check('nothing owed (under a tenth): no claim', I.claimScriptLoss(none, function() return nil end, dyn) == false and next(none) == nil)
    -- Our own bars rule again: applied here, health floored at 0.
    owed[0] = { 100 }; owed[2] = { 15 }
    I.scriptLossWatch()
    I.applyScriptLossLocally()
    check('applied locally when the peer\'s word is gone (health floored at 0)', bars.health.current == 0, tostring(bars.health.current))
    check('fatigue may go below 0 (a knockdown)', bars.fatigue.current == -5, tostring(bars.fatigue.current))
    check('and nothing is owed after', I._scriptLoss.hp == 0 and I._scriptLoss.ft == 0)
    env.mp.takeSelfScriptLoss = nil
    I.scriptLossWatch()
    check('an engine without the binding owes nothing and does not throw', I._scriptLoss.hp == 0)
  end
  check('identity.tick takes script losses every frame', id:find("step('identity.scriptLossWatch', function() identity.scriptLossWatch() end) -- OT3-622", 1, true) ~= nil)
  check('the peer-ruled claim carries them', id:find("if identity.claimScriptLoss(claim, function(k) return tracked[k].peer end, dyn) then any = true end", 1, true) ~= nil)
  check('our own bars rule: applied locally, dropped when dead', id:find("if wasDead then identity.dropScriptLoss() else identity.applyScriptLossLocally() end", 1, true) ~= nil)
  local se = io.open('./openmw/apps/openmw/mwscript/statsextensions.cpp'):read('*a')
  check('ModCurrent* withholds a loss on the peer-ruled player', se:find('if (withholdSelfLoss(ptr, mIndex, current, current + diff)) // OT3-622', 1, true) ~= nil)
  check('withholdSelfLoss records it for Lua', se:find('MWMP::recordSelfScriptLoss(index, loss);', 1, true) ~= nil)
  local lb = io.open('./openmw/apps/openmw/mwmp/luabindings.cpp'):read('*a')
  check('mp.takeSelfScriptLoss is bound', lb:find('api["takeSelfScriptLoss"]', 1, true) ~= nil)
end

-- ====================================== NPC gait and the face-the-talker turn
print('actors.lua -- NPCs walk from the formula; the held NPC turns to the talker (prod 2026-10-23)')
do
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check('the measured speed only feeds creatures', ac:find('local measured = isNpc and 0 or actualSpeed(obj, pos)', 1, true) ~= nil)
  check('a creature run has hysteresis (in 1.15, out 1.02)', ac:find("animVel > ((m and m.run) and 1.02 or 1.15)", 1, true) ~= nil)
  check('the speed is measured over 0.5 s, not 0.2', ac:find('if dt >= 0.5 then', 1, true) ~= nil)
  check('a hold with a talker turns the NPC toward their body',
    ac:find("deps.playerObjOf and deps.playerObjOf(data.by)", 1, true) ~= nil)
  -- The yaw formula itself: +Y is yaw 0, +X is +90 degrees (player.lua faceCmd uses atan(dx, dy)).
  local function yawOf(dx, dy)
    local len = math.sqrt(dx * dx + dy * dy)
    return math.acos(math.max(-1, math.min(1, dy / len))) * (dx < 0 and -1 or 1)
  end
  local near = function(a, b) return math.abs(a - b) < 1e-9 end
  check('facing +Y is yaw 0', near(yawOf(0, 5), 0))
  check('facing +X is +pi/2', near(yawOf(5, 0), math.pi / 2))
  check('facing -X is -pi/2', near(yawOf(-5, 0), -math.pi / 2))
  check('facing -Y is pi', near(math.abs(yawOf(0, -5)), math.pi))
  check('the formula in actors.lua is this one',
    ac:find('local yaw = math.acos(math.max(-1, math.min(1, d.y / len))) * (d.x < 0 and -1 or 1)', 1, true) ~= nil)
  local cp = io.open('./openmw/files/data/scripts/mp/companion.lua'):read('*a')
  check('companion.lua says what the hold did', cp:find("print(string.format('[mp] dialogue hold %s on %s", 1, true) ~= nil)
end

-- ====================================== the bug scan's fixes (2026-10-23)
print('scan fixes -- placement keeps the aim, fatigue follows the engine rules, puppets carry no mwscript')
do
  local g = globalSrc()
  check('placement passes no rotation (a yaw-only transform zeroed the pitch)',
    g:find("obj:teleport(inviteCellArg(key), tgt, { onGround = false })", 1, true) ~= nil
    and not g:find('rotation = util.transform.rotateZ(e.yaw or 0), onGround = false', 1, true))
  check('puppet records carry no template mwscript', g:find("local draft = { template = template, name = name, mwscript = '', model = '' }", 1, true) ~= nil)
  check('a refused puppet draft retries without the model before the template look',
    g:find("if not ok and app then", 1, true) ~= nil and g:find("draft.model = nil", 1, true) ~= nil)
  check('a paralyzed avatar stops its owner (kd)', g:find("getEffect('paralyze')", 1, true) ~= nil)
  local av = io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  local a = av:find('local placedFatigue = {}', 1, true)
  local b = a and select(2, av:find('\nfunction placedFatigue.jump(sneak)', a, true))
  b = b and select(2, av:find('\nend\n', b, true))
  local GM = { fFatigueRunBase = 5, fFatigueRunMult = 2, fFatigueSwimWalkBase = 2.5, fFatigueSwimWalkMult = 4,
    fFatigueSwimRunBase = 7, fFatigueSwimRunMult = 1, fFatigueSneakBase = 1.5, fFatigueSneakMult = 1.5,
    fFatigueJumpBase = 5, fFatigueJumpMult = 10 }
  local function mk(o)
    local ft = { current = 100 }
    local env = setmetatable({
      core = { getGMST = function(k) return GM[k] end }, self = { object = {} },
      mp = { isKnockedDown = function() return o.down == true end },
      types = { Actor = {
        stats = { dynamic = { fatigue = function() return ft end } },
        getEncumbrance = function() return o.enc or 50 end, getCapacity = function() return 100 end,
        isSwimming = function() return o.swim == true end,
        activeEffects = function() return { getEffect = function(_, id) return id == 'levitate' and { magnitude = o.fly and 10 or 0 } or nil end } end,
      } },
    }, { __index = SANDBOX_G })
    local chunk = a and b and loadstring(av:sub(a, b) .. '\nreturn placedFatigue')
    if not chunk then return nil end
    setfenv(chunk, env)
    return chunk(), ft
  end
  local pf, ft = mk({})
  check('placedFatigue (scan version) is where this test expects it', pf ~= nil)
  if pf then
    pf, ft = mk({ fly = true }); pf.move(1, 1, 0, true, false)
    check('running while levitating costs nothing (the engine: isrunning && !flying)', ft.current == 100, tostring(ft.current))
    pf, ft = mk({ swim = true }); pf.move(1, 1, 0, false, true)
    check('sneak toggled while swimming costs the swim rate, not the sneak rate', math.abs(ft.current - 95.5) < 1e-6, tostring(ft.current))
    for _, case in ipairs({ { 'sneaking', { }, true }, { 'swimming', { swim = true }, false }, { 'levitating', { fly = true }, false },
        { 'over-encumbered', { enc = 150 }, false }, { 'knocked down', { down = true }, false } }) do
      pf, ft = mk(case[2]); pf.jump(case[3])
      check('no jump fatigue while ' .. case[1] .. ' (the engine refuses that jump)', ft.current == 100, tostring(ft.current))
    end
    pf, ft = mk({}); pf.jump(false)
    check('a real jump still costs', math.abs(ft.current - 90) < 1e-6, tostring(ft.current))
  end
  check('the jump call passes the sneak flag', av:find('placedFatigue.jump(bit(ctl.flags, 1))', 1, true) ~= nil)
  check('a restore is capped at base + modifier (a Fortify raises the cap)', av:find('math.min(stat.base + (stat.modifier or 0), stat.current + d.g)', 1, true) ~= nil)
  local ac = io.open('./openmw/apps/openmw/mwmechanics/actors.cpp'):read('*a')
  check('the sim peer skips the greeting (its player is a dummy)', ac:find('static const bool simPeer = std::getenv("OPENMW_MP_SYSTEM") != nullptr;', 1, true) ~= nil)
  local cr = io.open('./openmw/apps/openmw/mwclass/creature.cpp'):read('*a')
  check('creature.cpp records an avatar\'s hit attempt (as npc.cpp)', select(2, cr:gsub('MWMechanics::isPlayerOrAvatar%(attacker%)', '')) >= 2)
  local mm = io.open('./openmw/apps/openmw/mwmechanics/mechanicsmanagerimp.cpp'):read('*a')
  check('a guard fighting an avatar keeps at it, and only its own pursuers join',
    mm:find('if (MWMechanics::isPlayerOrAvatar(target))', 1, true) ~= nil and mm:find('aiSeq.getActivePackage().getTarget() == target', 1, true) ~= nil)
end

-- ====================================== 1.7.0 B: NPC and creature sync (2026-10-23)
print('1.7.0 sync -- re-attach race, creature top speed, snap facing, orphans, beast skeleton, refused death')
do
  local M = './openmw/files/data/scripts/mp/'
  local g = io.open(M .. 'global.lua'):read('*a')
  local a = io.open(M .. 'actors.lua'):read('*a')
  local pu = io.open(M .. 'puppet.lua'):read('*a')
  local ob = io.open(M .. 'objects.lua'):read('*a')
  local pl = io.open(M .. 'player.lua'):read('*a')
  local det = g:find('mpPuppetDetached = function(data)', 1, true)
  local keep = det and g:find('if obj and obj:isValid() and actors.isPuppetedActor(obj) then return end', det, true)
  local rm = det and g:find("pcall(obj.removeScript, obj, 'scripts/mp/puppet.lua')", det, true)
  check('a re-attached puppet keeps its script (the detach hop checks first)', keep ~= nil and rm ~= nil and keep < rm)
  check('each actor pose names its key', a:find('e.actorKey = key', 1, true) ~= nil)
  check('a pose re-arms a puppet detached a moment ago',
    pu:find('if degraded or (actorKey == nil and playerId == nil and e.actorKey ~= nil) then', 1, true) ~= nil
    and pu:find('actorKey = actorKey or degradedKey or e.actorKey', 1, true) ~= nil)
  check('a creature puppet steers by its max speed (fly/swim)', pu:find('speedOf = types.Actor.getMaxSpeed', 1, true) ~= nil)
  local ab = io.open('./openmw/apps/openmw/mwlua/types/actor.cpp'):read('*a')
  check('types.Actor.getMaxSpeed is bound', ab:find('actor["getMaxSpeed"]', 1, true) ~= nil)
  check('a snap request carries the yaw', pu:find('yaw = target.yaw, why = why', 1, true) ~= nil)
  check('an actor snap keeps the facing', a:find("{ rotation = util.transform.rotateZ(pos.yaw) }", 1, true) ~= nil)
  check('a count-0 actor (expired summon) is gone to the peer', a:find('if obj.count == 0 then', 1, true) ~= nil
    and a:find('if obj and obj:isValid() and obj.count > 0 then', 1, true) ~= nil)
  check('a full cell state drops named-actor copies it lacks (never on the peer)',
    ob:find('if data.actorsComplete == true and data.cellKey and not (mp.isSystem()) then', 1, true) ~= nil)
  local obb = io.open('./openmw/apps/openmw/mwlua/objectbindings.cpp'):read('*a')
  check('a same-cell teleport does not re-add a running local script',
    obb:find('!world->getLocalScripts().isRunning(script, newPtr)', 1, true) ~= nil)
  check('a refused death stands up at the peer hp, baselined first',
    pl:find('if hp then identity.notePeerBars(hp) end', 1, true) ~= nil and g:find('if not data.standUp then teleportPlayerTo(data) end', 1, true) ~= nil)
  check('the probe marks bodies past processing range', a:find('> 7168 * 7168 or nil', 1, true) ~= nil)
end

-- ====================================== 1.7.0 D: stats counted once (2026-10-23)
print('1.7.0 stats -- modifier moves and worn restores are the avatar\'s; rest fatigue is claimed; a fall knocks down')
do
  local id = io.open('./openmw/files/data/scripts/mp/identity.lua'):read('*a')
  local a = id:find('local tracked = {', 1, true)
  local b = a and select(2, id:find('\ntrackLocalChange = function()', a, true))
  b = b and select(2, id:find('\nend\n', b, true))
  local function mk(o)
    local st = { health = { current = 50, base = 100, modifier = 0 }, magicka = { current = 40, base = 80, modifier = 0 },
      fatigue = { current = 30, base = 200, modifier = 0 } }
    local clock = { t = 0 }
    local env = setmetatable({
      identity = {}, self = {}, mp = {},
      core = { getSimulationTime = function() return clock.t end, getRealTime = function() return clock.t end },
      I = { UI = { getMode = function() return o.mode end } },
      Actor = { stats = { dynamic = {
        health = function() return st.health end, magicka = function() return st.magicka end, fatigue = function() return st.fatigue end } },
        activeSpells = function() return o.spells or {} end },
    }, { __index = SANDBOX_G })
    local chunk = a and b and loadstring(id:sub(a, b) .. '\nreturn tracked, trackLocalChange')
    if not chunk then return nil end
    setfenv(chunk, env)
    local tr, tick = chunk()
    return tr, tick, st, clock
  end
  local tr, tick, st, clock = mk({})
  check('trackLocalChange (1.7.0) is where this test expects it', tick ~= nil)
  if tick then
    tick()
    st.health.current = 70; st.health.modifier = 20; tick()
    check('a Fortify Health is not claimed as a heal (the avatar runs its copy)', tr.hp.delta == 0, tostring(tr.hp.delta))
    st.health.current = 50; st.health.modifier = 0; tick()
    check('...nor its expiry', tr.hp.delta == 0, tostring(tr.hp.delta))
    st.health.current = 60; tick()
    check('a real heal is still claimed', tr.hp.delta == 10, tostring(tr.hp.delta))
    st.magicka.current = 30; st.magicka.modifier = -10; tick()
    check('a Drain Magicka is not claimed as a spend', tr.mp.delta == 0, tostring(tr.mp.delta))
    st.fatigue.current = 60; tick()
    check('fatigue regen out of rest is not claimed', tr.ft.delta == 0, tostring(tr.ft.delta))
  end
  tr, tick, st, clock = mk({ mode = 'Rest' })
  if tick then
    tick(); st.fatigue.current = 90; tick()
    check('fatigue a rest restored is claimed', tr.ft.delta == 60, tostring(tr.ft.delta))
  end
  local ring = { { fromEquipment = true, effects = { { id = 'restorehealth', magnitudeThisFrame = 2 } } } }
  tr, tick, st, clock = mk({ spells = ring })
  if tick then
    tick(); clock.t = 5; st.health.current = 60; tick()
    check('a worn Restore Health ring\'s regen is the avatar\'s, not claimed again', math.abs(tr.hp.delta) < 1e-6, tostring(tr.hp.delta))
    clock.t = 6; st.health.current = 80; tick()
    check('a potion on top of it still counts', math.abs(tr.hp.delta - 18) < 1e-6, tostring(tr.hp.delta))
  end
  -- the fall's knockdown
  local fa = id:find('local fall = { owed = 0, kd = false }', 1, true)
  local fb = fa and select(2, id:find('\nfunction identity.fallWatch()', fa, true))
  fb = fb and select(2, id:find('\nend\n', fb, true))
  local kds = { false, true }
  local fenv = setmetatable({ identity = {}, mp = { takeFallDamage = function() return 0 end,
    takeFallKnockdown = function() return table.remove(kds, 1) end } }, { __index = SANDBOX_G })
  local fchunk = fa and fb and loadstring(id:sub(fa, fb) .. '\nreturn identity')
  if fchunk then
    setfenv(fchunk, fenv)
    local F = fchunk()
    F.fallWatch(); check('no knockdown, none owed', F._fall.kd == false)
    F.fallWatch(); check('the engine\'s fall knockdown is taken', F._fall.kd == true)
  end
  check('the claim carries the knockdown', id:find('if fall.kd then claim.hp.kd = true end', 1, true) ~= nil)
  local ch = io.open('./openmw/apps/openmw/mwmechanics/character.cpp'):read('*a')
  check('character.cpp records a fall knockdown for the avatar', ch:find('MWMP::recordFallKnockdown();', 1, true) ~= nil)
  local lb = io.open('./openmw/apps/openmw/mwmp/luabindings.cpp'):read('*a')
  check('mp.takeFallKnockdown and mp.setKnockedDown are bound', lb:find('api["takeFallKnockdown"]', 1, true) ~= nil and lb:find('api["setKnockedDown"]', 1, true) ~= nil)
  local g = globalSrc()
  check('the peer lays the avatar down on kd', g:find('if data.kd == true then pcall(mp.setKnockedDown, p.obj) end', 1, true) ~= nil)
end

-- ====================================== the dummy player's rules (1.7.0)
print('dummy-player fixes -- the peer\'s getPlayer() is nobody; rules reach the real player')
do
  local function src(p) return io.open(p):read('*a') end
  local ENG = './openmw/apps/openmw/'
  local g = globalSrc()
  local ax = src(ENG .. 'mwscript/aiextensions.cpp')
  check('scripted StartCombat Player on a puppet is noted (scriptcombat)',
    ax:find('"scriptcombat"', 1, true) ~= nil and ax:find('MWMP::isPuppet(actor.getCellRef().getRefNum())', 1, true) ~= nil)
  check('scriptcombat is claimed like crimecombat', g:find("n.kind == 'crimecombat' or n.kind == 'scriptcombat'", 1, true) ~= nil)

  -- 2. a guard's pursuit for a small crime
  local mm = src(ENG .. 'mwmechanics/mechanicsmanagerimp.cpp')
  check('a stacked AiPursue on a client is noted (crimepursue)', mm:find('"crimepursue"', 1, true) ~= nil)
  check('crimepursue is claimed with pursue = true', g:find('actors.noteCrimeCombat(n, true)', 1, true) ~= nil)
  local al = src('./openmw/files/data/scripts/mp/actors.lua')
  check('MP_ActorAI starts Pursue for a pursue claim', al:find("type = pursue and 'Pursue' or 'Combat'", 1, true) ~= nil)
  check('omw/ai.lua lets Pursue target an avatar (an NPC)',
    src('./openmw/files/data/scripts/omw/ai.lua'):find('if not types.NPC.objectIsInstance(args.target) then error("target must be a player")', 1, true) ~= nil)
  local ap = src(ENG .. 'mwmechanics/aipursue.cpp')
  check('the peer waits for the avatar\'s CrimeUpdate before dropping the chase',
    ap:find('if (targetIsAvatar && mAvatarBountyGrace > 0.f)', 1, true) ~= nil and ap:find('mAvatarBountyGrace = 0.f;', 1, true) ~= nil)
  do -- behaviour: noteCrimeCombat's body
    local a = al:find('\nfunction actors.noteCrimeCombat(n, pursue)', 1, true)
    local b = a and select(2, al:find('\nend\n', a, true))
    local sent = {}
    local env = setmetatable({
      actors = { epochOf = function() return 7 end }, held = {},
      deps = { ownIdFn = function() return 42 end },
      withAddr = function(t) return t end,
      mp = { sendEvent = function(name, body) sent[#sent + 1] = { name, body } end },
    }, { __index = SANDBOX_G })
    local chunk = a and b and loadstring(al:sub(a, b))
    check('noteCrimeCombat (pursue version) is where this test expects it', chunk ~= nil)
    if chunk then
      setfenv(chunk, env); chunk()
      local obj = { isValid = function() return true end }
      env.actors.noteCrimeCombat({ ref = obj, cellKey = 'balmora' }, true)
      env.actors.noteCrimeCombat({ ref = obj, cellKey = 'balmora' })
      check('a pursue claim names us, is a crime and asks for Pursue',
        sent[1] and sent[1][2].combat == 42 and sent[1][2].crime == true and sent[1][2].pursue == true)
      check('a combat claim carries no pursue', sent[2] and sent[2][2].pursue == nil)
      env.held.balmora = { epoch = 1 }
      env.actors.noteCrimeCombat({ ref = obj, cellKey = 'balmora' }, true)
      check('no claim for a cell we hold ourselves', #sent == 2)
    end
  end

  -- 3. a relayed fight on an avatar goes through startCombat
  local ls = src(ENG .. 'mwlua/localscripts.cpp')
  check('_startAiCombat on an avatar calls MechanicsManager::startCombat',
    ls:find('if (MWMP::isAvatar(target.ptr().getCellRef().getRefNum()))', 1, true) ~= nil
    and ls:find('getMechanicsManager()->startCombat(ptr, target.ptr(), nullptr);', 1, true) ~= nil
    and ls:find('#include "../mwmp/puppets.hpp"', 1, true) ~= nil)

  -- 4. a paid crime is per avatar
  local ac = src(ENG .. 'mwmechanics/actors.cpp')
  local pc = src(ENG .. 'mwmp/puppets.cpp')
  local lb = src(ENG .. 'mwmp/luabindings.cpp')
  check('reportCrime and the guard pursuit tie the crime id to the avatar',
    mm:find('MWMP::noteCrimeOffender(id, player.getCellRef().getRefNum());', 1, true) ~= nil
    and ac:find('MWMP::noteCrimeOffender(crimeId, criminal.getCellRef().getRefNum());', 1, true) ~= nil)
  -- OT3-504 crime #9: a witness keeps each avatar's crime per character (puppets.cpp
  -- WitnessCrime), each compared against THAT character's paid mark or the shared one.
  check('a witness compares against its offender\'s own paid id',
    pc:find('c.mCrimeId <= std::max(sharedPaidCrimeId, avatarPaidCrimeId(it->first))', 1, true) ~= nil
    and ac:find('MWMP::takePaidWitnessCrimes(witnessRef, world->getPlayer().getCrimeId());', 1, true) ~= nil
    and ac:find('if (npcStats.getCrimeId() <= world->getPlayer().getCrimeId())', 1, true) ~= nil)
  check('an avatar\'s crime never lands in the witness\'s one NpcStats crime id (OT3-504)',
    ac:find('crimeId, 0, 0);', 1, true) ~= nil
    and ac:find('}\n                else\n                    npcStats.setCrimeId(crimeId);', 1, true) ~= nil
    and mm:find('if (avatarCrime)\n                    MWMP::noteWitnessCrime(actor.getCellRef().getRefNum(), player.getCellRef().getRefNum(), id,', 1, true) ~= nil
    and mm:find('else\n                    observerStats.setCrimeId(id);', 1, true) ~= nil)
  check('puppets.cpp keeps per-avatar crime marks and clears them with the avatars',
    pc:find('void recordAvatarCrimePaid(ESM::RefNum avatar)', 1, true) ~= nil and pc:find('crimeMarks().clear();', 1, true) ~= nil)
  check('mp.recordCrimePaid(obj) pays one avatar, no argument the shared mark',
    lb:find('recordAvatarCrimePaid(who->as<MWLua::Object>().id());', 1, true) ~= nil
    and lb:find('getPlayer().recordCrimeId();', 1, true) ~= nil)
  do -- behaviour: the peer's CrimeUpdate pays the named avatar only
    package.loaded['scripts.mp.quests'] = nil
    local qenv = stubs.install({})
    qenv.mp.isSystem = function() return true end
    local paid = {}
    qenv.mp.recordCrimePaid = function(o) paid[#paid + 1] = o or 'shared' end
    qenv.mp.setAvatarBounty = function() end
    local q = require('scripts.mp.quests')
    local av = { isValid = function() return true end }
    q.init({ playerFn = function() return nil end, avatarObjFn = function(id) return id == 5 and av or nil end,
      allAvatarsFn = function() return { av } end, ownIdFn = function() return nil end })
    q.handlers.MP_CrimeUpdate({ bounty = 40, byId = 5 })
    q.handlers.MP_CrimeUpdate({ bounty = 0, byId = 5 })
    check('a named player\'s paid fine settles only their avatar', #paid == 1 and paid[1] == av, tostring(paid[1]))
    q.handlers.MP_CrimeUpdate({ bounty = 40, shared = true })
    q.handlers.MP_CrimeUpdate({ bounty = 0, shared = true })
    check('a shared fine still settles everything', #paid == 2 and paid[2] == 'shared', tostring(paid[2]))
    package.loaded['scripts.mp.quests'] = nil
  end

  do -- crime-law F2/F4: the server's CrimeCleared pays the CHARACTER and calms claim witnesses
    package.loaded['scripts.mp.quests'] = nil
    local qenv = stubs.install({})
    qenv.mp.isSystem = function() return true end
    local paid, keys, calmed = {}, {}, {}
    qenv.mp.recordCrimePaid = function(o) paid[#paid + 1] = o or 'shared' end
    qenv.mp.setAvatarBounty = function() end
    qenv.mp.setAvatarKey = function(o, k) keys[#keys + 1] = k end
    local q = require('scripts.mp.quests')
    local av = { isValid = function() return true end }
    q.init({ playerFn = function() return nil end, avatarObjFn = function(id) return id == 5 and av or nil end,
      allAvatarsFn = function() return { av } end, ownIdFn = function() return nil end,
      crimeCalmFn = function(id, body) calmed[#calmed + 1] = { id, body } end })
    -- A joiner: the bounty came in AvatarState, never a CrimeUpdate; the first fine is paid.
    q.handlers.MP_CrimeCleared({ byId = 5, ck = 'char-a' })
    check('CrimeCleared pays by character key, with no earlier figure seen', #paid == 1 and paid[1] == 'char-a', tostring(paid[1]))
    check('...files the body under that key', keys[1] == 'char-a')
    check('...and calms the witnesses of that player\'s client-judged crimes', #calmed == 1 and calmed[1][1] == 5 and calmed[1][2] == av)
    check('...and the bounty the peer reads is 0', q.avatarBountyFor(5, 99) == 0)
    -- Before the rebake: an engine without setAvatarKey must never get a string (it would
    -- read "no avatar" and forgive everyone): the body pays instead.
    qenv.mp.setAvatarKey = false -- (nil falls back to the stub default)
    q.handlers.MP_CrimeCleared({ byId = 5, ck = 'char-a' })
    check('an older engine pays the body, never the shared mark', paid[2] == av, tostring(paid[2]))
    q.handlers.MP_CrimeCleared({ byId = 6, ck = 'char-b' }) -- nobody here, old engine
    check('...and pays nothing when the body is not here', #paid == 2)
    package.loaded['scripts.mp.quests'] = nil
  end
  do -- crime-law F4: a theft witness's claimed fight ends with the thief's fine, nobody else's
    fresh()
    package.loaded['scripts.mp.actors'] = nil
    local env = stubs.install({})
    env.mp.isSystem = function() return true end
    package.loaded['scripts.mp.quests'] = { isTalkingTo = function() return false end }
    local actors = require('scripts.mp.actors')
    local thief, other = { id = 'thief' }, { id = 'other' }
    actors.init({ ownIdFn = function() return nil end, netIdOf = function() return 42 end,
      playerObjOf = function(id) return id == 7 and thief or id == 8 and other or nil end })
    local sent = {}
    local shop = { id = 'shop', isValid = function() return true end, cell = { isExterior = true, gridX = -2, gridY = -7 },
      sendEvent = function(_, name, data) sent[#sent + 1] = { name, data } end }
    actors.handlers.MP_ActorAI({ ref = shop, cellKey = '-2,-7', combat = 7, crime = true })
    local started = false
    for _, e in ipairs(sent) do if e[1] == 'StartAIPackage' and e[2].target == thief then started = true end end
    check('the claimed crime fight starts on the holder', started)
    sent = {}
    check('another player\'s fine calms nobody here', actors.calmCrimeWitnesses(8, other) == 0 and #sent == 0)
    check('the thief\'s fine stops that witness fighting the thief', actors.calmCrimeWitnesses(7, thief) == 1
      and sent[1] and sent[1][1] == 'MP_ScriptOrderSelf' and sent[1][2].kind == 'stopcombat' and sent[1][2].target == thief)
    check('...once', actors.calmCrimeWitnesses(7, thief) == 0)
    package.loaded['scripts.mp.quests'] = nil
    package.loaded['scripts.mp.actors'] = nil
  end
  do -- crime-law F7: a client applies the PlayerCrime total once and sends its base
    local gl = src('openmw/files/data/scripts/mp/global.lua')
    local ql = src('openmw/files/data/scripts/mp/quests.lua')
    check('MP_PlayerCrime with a total sets max(own, total), never adds it on top',
      gl:find("types.Player.setCrimeLevel(player, math.max(level, math.floor(data.total + 0.5)))", 1, true) ~= nil)
    check('the client CrimeUpdate carries the server base it last applied',
      ql:find("outbox.send('CrimeUpdate', { bounty = level, base = serverBounty, kind = kind })", 1, true) ~= nil)
  end
  check('crime-law F6: a phased victim is witnessed only by actors tagged into its phase',
    mm:find('if (victimMask != 0 && (MWMP::phaseMaskOf(actorRef) & victimMask) == 0)', 1, true) ~= nil)
  do -- crime-law F1/F2/F7: the engine keeps crime hostility per CHARACTER (source checks; C++)
    local cb = src(ENG .. 'mwmechanics/combat.cpp')
    check('getFightTerm adds the per-character grudge toward that avatar only',
      cb:find('fight += MWMP::avatarGrudge(actor.getCellRef().getRefNum(), target.getCellRef().getRefNum());', 1, true) ~= nil)
    check('an avatar\'s crime writes no shared Fight or disposition on a witness',
      mm:find('const bool avatarCrime = MWMP::isAvatar(player.getCellRef().getRefNum());', 1, true) ~= nil
      and mm:find('if (!avatarCrime)\n                    observerStats.setBaseDisposition', 1, true) ~= nil
      and mm:find('if (!avatarCrime)\n                    observerStats.modCrimeDispositionModifier', 1, true) ~= nil
      and mm:find('MWMP::addAvatarGrudge(actor.getCellRef().getRefNum(), player.getCellRef().getRefNum(),', 1, true) ~= nil)
    -- OT3-504: the vanilla calm (stopCombat(ptr): every fight) runs only for the local player's
    -- NpcStats crime id, which no avatar crime sets (checked above); a paid avatar's crime ends
    -- the fight and the pursuit with THAT avatar's body only.
    do
      local paidLoop = ac:find('for (const std::string& offender : paidOffenders)', 1, true)
      local stopOne = paidLoop and ac:find('seq.stopCombat(std::vector<MWWorld::Ptr>{ foe });', paidLoop, true)
      local pursueOne = stopOne and ac:find('package->getTypeId() == AiPackageTypeId::Pursue && package->getTarget() == foe', stopOne, true)
      check('a paid avatar crime stops the fight with that avatar only',
        paidLoop and stopOne and pursueOne and (pursueOne - paidLoop) < 1200
        and ac:find('MWMP::takeSettledGrudges(ptr.getCellRef().getRefNum())', 1, true) ~= nil)
    end
    check('crime marks are keyed by character and re-attach to a new body',
      pc:find('crimeOffenders()[crimeId] = key;', 1, true) ~= nil and pc:find('void setAvatarKey(ESM::RefNum avatar, const std::string& character)', 1, true) ~= nil
      and lb:find('api["setAvatarKey"]', 1, true) ~= nil and lb:find('recordCharacterCrimePaid(who->as<std::string>());', 1, true) ~= nil)
    local avs = src('openmw/files/data/scripts/mp/avatars.lua')
    check('avatars.lua files each body under its character key', avs:find('pcall(mp.setAvatarKey, obj, doc.ck)', 1, true) ~= nil)
  end

  -- 5. guards defend players against creatures
  check('a guard measures a creature against the player it fights, not the dummy',
    ac:find('getCombatTarget(combatTarget) && isPlayerOrAvatar(combatTarget)', 1, true) ~= nil
    and ac:find('getFightTerm(actor2, creatureFoe) >= 100', 1, true) ~= nil
    and not ac:find('getFightTerm(actor2, player) >= 100', 1, true))

  -- 6. a magic kill is murder
  local au = src(ENG .. 'mwmechanics/actorutil.cpp')
  check('getPlayerLeader reads the first side-with package aimed at a player or avatar',
    au:find('MWWorld::Ptr getPlayerLeader(const MWWorld::Ptr& actor)', 1, true) ~= nil
    and au:find('if (!package->sideWithTarget())', 1, true) ~= nil and au:find('if (isPlayerOrAvatar(target))', 1, true) ~= nil)
  check('an avatar\'s (or its companion\'s) killing spell reaches actorKilled as the caster',
    ac:find('const bool casterIsPlayer = isPlayerOrAvatar(caster);', 1, true) ~= nil
    and ac:find('creature, casterIsPlayer || !casterFollowsPlayer ? caster : player);', 1, true) ~= nil
    and not ac:find('if (caster == player || playerFollowers.find(caster) != playerFollowers.end())', 1, true))

  -- 7. companions
  mm = src(ENG .. 'mwmechanics/mechanicsmanagerimp.cpp')
  local cb = src(ENG .. 'mwmechanics/combat.cpp')
  check('friendlyHit applies to an avatar striking its companion', cb:find('if %(!isPlayerOrAvatar%(attacker%)%)\r?\n%s*return false;') ~= nil)
  check('a companion\'s kill is committed as its leader',
    mm:find('const MWWorld::Ptr leader = getPlayerLeader(attacker);', 1, true) ~= nil
    and mm:find('commitCrime(offender, victim, MWBase::MechanicsManager::OT_Murder);', 1, true) ~= nil)
  check('allies joining a fight never include a player or avatar', mm:find('if (follower != attacker && !isPlayerOrAvatar(follower))', 1, true) ~= nil)

  -- 8. crime disposition and calming
  mm = src(ENG .. 'mwmechanics/mechanicsmanagerimp.cpp')
  check('a witness\'s disposition is toward the avatar, never the dummy passed explicitly',
    mm:find('actor, MWMP::isAvatar(player.getCellRef().getRefNum()) ? player : MWWorld::Ptr());', 1, true) ~= nil)
  do
    -- OT3-504: the victim keeps an avatar's crime per criminal (noteWitnessCrime), the local
    -- player's in NpcStats; both before the avatar branch that returns.
    local victimAt = mm:find('victim.getClass().getNpcStats(victim).setCrimeId(id);', 1, true)
    local victimAvatarAt = mm:find('MWMP::noteWitnessCrime(victim.getCellRef().getRefNum(), offender, id, 0, 0);', 1, true)
    local reportedAt = mm:find('const ESM::RefNum offender = player.getCellRef().getRefNum();', 1, true)
    local avatarAt = reportedAt and mm:find('// The bounty belongs to the owner\'s client', reportedAt, true)
    check('the victim fights back and keeps the crime id before the avatar branch returns',
      victimAt and victimAvatarAt and avatarAt and reportedAt
      and reportedAt < victimAvatarAt and victimAvatarAt < avatarAt and reportedAt < victimAt and victimAt < avatarAt
      and select(2, mm:gsub('victim%.getClass%(%)%.getNpcStats%(victim%)%.setCrimeId%(id%);', '')) == 1)
  end

  -- 9. the interior range check on the peer
  local at = src(ENG .. 'mwlua/types/actor.cpp')
  check('isInActorsProcessingRange skips the worldspace check when sim anchors exist',
    at:find('if (MWBase::Environment::get().getWorld()->getSimAnchorPositions().empty()\r\n                && target.getCell()->getCell()->getWorldSpace()', 1, true) ~= nil
    or at:find('if (MWBase::Environment::get().getWorld()->getSimAnchorPositions().empty()\n                && target.getCell()->getCell()->getWorldSpace()', 1, true) ~= nil)

  -- 10. Command and AvoidDoor
  check('Command cannot take an avatar', src(ENG .. 'mwmechanics/spelleffects.cpp'):find('!caster.getClass().isActor() || MWMechanics::isPlayerOrAvatar(target)', 1, true) ~= nil)
  check('AvoidDoor never stacks on an avatar', src(ENG .. 'mwmechanics/aiavoiddoor.cpp'):find('if (MWMechanics::isPlayerOrAvatar(neighbor))', 1, true) ~= nil)

  -- 11. werewolves
  ac = src(ENG .. 'mwmechanics/actors.cpp')
  -- OT3-348: an avatar by its own owner's flag (the peer's global is always 0), the player by the global.
  check('PCKnownWerewolf applies to an avatar target', src(ENG .. 'mwmechanics/combat.cpp'):find('|| (avatar && MWMP::isAvatarKnownWerewolf(', 1, true) ~= nil)
  check('the guard pursuit skips a werewolf avatar',
    ac:find('if (body.getClass().isNpc() && body.getClass().getNpcStats(body).isWerewolf())', 1, true) ~= nil)

  -- 12. the peer never names itself as a combat target
  g = globalSrc()
  do
    local a = g:find('playerIdOf = function(obj)', 1, true)
    local guard = a and g:find('if not (mp.isSystem()) then', a, true)
    local loop = a and g:find('for _, pl in ipairs(world.players) do', a, true)
    check('playerIdOf skips world.players on the sim peer', guard and loop and guard < loop and guard - a < 400)
  end
end

print('1.7.0 NPC poses carry the peer sample time: interp.lua interpolates on it, and falls back to arrival without it')
do
  package.loaded['scripts.mp.interp'] = nil
  local Interp = dofile('./openmw/files/data/scripts/mp/interp.lua')
  -- The peer makes a pose every 50 ms; the link adds 20 ms plus 0/40 ms of jitter.
  local function feed(stamped, base)
    local it, prevA = Interp.new(), 0
    for i = 1, 80 do
      local made = i * 0.05
      local a = math.max(made + 0.02 + ((i % 2 == 0) and 0.04 or 0), prevA + 0.004)
      prevA = a
      it:push({ t = a, x = 0, y = made * 140, z = 0, yaw = 0, pitch = 0, flags = 1,
        st = stamped and ((base + i * 50) % 65536) or nil })
    end
    return it
  end
  local it = feed(true, 0)
  local worst, late = 0, false
  for i = 2, #it.buf do
    worst = math.max(worst, math.abs((it.buf[i].t - it.buf[i - 1].t) - 0.05))
    if it.buf[i].t > it.buf[i].at + 1e-9 then late = true end
  end
  check('stamped samples are spaced as they were MADE (50 ms), not as they arrived', worst < 0.002, string.format('%.4f', worst))
  check('a stamped sample is never timed after its own arrival', not late)
  local wrap = feed(true, 65536 - 40 * 50)
  local wworst = 0
  for i = 2, #wrap.buf do wworst = math.max(wworst, math.abs((wrap.buf[i].t - wrap.buf[i - 1].t) - 0.05)) end
  check('the u16 stamp wrapping at 65536 ms is not a gap', wworst < 0.002, string.format('%.4f', wworst))
  local old = feed(false, 0)
  check("no stamp (a player's pose): the arrival-time path, unchanged", old.buf[#old.buf].su == nil and old.buf[#old.buf].st == nil)
  local function worstSpeed(s)
    local w = 0
    local t0 = s.buf[#s.buf].at - 0.55 -- the 16-sample buffer holds the last ~0.8 s
    for f = 0, 24 do
      local now = t0 + f / 60
      s:target(now) -- as the puppet does each frame: settles the delay in use
      w = math.max(w, math.abs(s:speed(now) - 140))
    end
    return w
  end
  check('the rendered NPC speed is steadier on sample time than on arrival time',
    worstSpeed(feed(true, 0)) < worstSpeed(feed(false, 0)),
    string.format('%.1f vs %.1f u/s', worstSpeed(feed(true, 0)), worstSpeed(feed(false, 0))))
  local re = feed(true, 0)
  re:push({ t = re.buf[#re.buf].at + 0.05, x = 0, y = 0, z = 0, yaw = 0, pitch = 0, flags = 0, st = re.buf[#re.buf].st })
  check('a repeated stamp re-bases instead of stacking two samples on one instant',
    re.buf[#re.buf].t > re.buf[#re.buf - 1].t)
end

-- ============================================================ 1.7.1 quests.lua: journal never walks backwards
-- A relayed entry set quest.stage unconditionally, so a lagging engine's entry (or a log line
-- replayed under a later stage) moved a quest back. Only an authorised regression may.
print('1.7.1 quests.lua -- a network journal entry raises the stage; only a flagged regression lowers it')
local function questEnv()
  fresh()
  package.loaded['scripts.mp.quests'] = nil
  local e = stubs.install({})
  e.core.factions = { records = {} } -- quests.tick diffs these with a player present
  e.types.Player.getCrimeLevel = function() return 0 end
  local stages = {}
  e.types.Player.quests = function()
    return setmetatable({}, { __index = function(_, id)
      return setmetatable({}, {
        __index = function(_, k)
          if k == 'stage' then return stages[id] or 0 end
          if k == 'addJournalEntry' then return function(_, i) stages[id] = i end end
        end,
        __newindex = function(_, k, v) if k == 'stage' then stages[id] = v end end,
      })
    end })
  end
  local q = require('scripts.mp.quests')
  local player = { id = 'player' }
  q.init({ playerFn = function() return player end, ownCellKeyFn = function() return '0,0' end })
  return e, q, stages
end
do
  local e, q, stages = questEnv()
  q.handlers.MP_JournalEntry({ questId = 'mq', index = 40 })
  check('an entry raises the stage', stages.mq == 40)
  q.handlers.MP_JournalEntry({ questId = 'mq', index = 20 })
  check('a lower unflagged entry does not move the quest back', stages.mq == 40, tostring(stages.mq))
  q.handlers.MP_JournalEntry({ questId = 'mq', index = 10, regress = true })
  check('a flagged regression (a restart) lands', stages.mq == 10, tostring(stages.mq))
  q.handlers.MP_JournalSync({ quests = { mr = 10 }, journalLog = {
    { q = 'mr', i = 10, d = 1, m = 1, dm = 1 }, { q = 'mr', i = 20, d = 2, m = 1, dm = 2 }, { q = 'mr', i = 30, d = 3, m = 1, dm = 3 },
  } })
  check("JournalSync's map is the current stage over a log holding a restarted quest's later stages", stages.mr == 10, tostring(stages.mr))
  local sent = 0
  for _, c in ipairs(e.calls.events) do if c.name == 'JournalEntry' then sent = sent + 1 end end
  check('applying the network never echoes a JournalEntry back', sent == 0, sent .. ' sent')
end

print('1.7.1 quests.lua -- a replayed stage is an echo for a moment, not for the session; a local restart is sent')
do
  local e, q = questEnv()
  q.handlers.MP_JournalSync({ quests = { mq = 40 }, journalLog = {
    { q = 'mq', i = 20, d = 1, m = 1, dm = 1 }, { q = 'mq', i = 40, d = 2, m = 1, dm = 2 } } })
  local function sentStages()
    local out = {}
    for _, c in ipairs(e.calls.events) do if c.name == 'JournalEntry' then out[#out + 1] = c.body.index end end
    return out
  end
  q.onQuestUpdate('mq', 20) -- the engine's echo of the replayed log line, a frame later
  check('the echo of a replayed stage is swallowed', #sentStages() == 0)
  e.advance(60)
  q.onQuestUpdate('mq', 20) -- the player restarts the quest to a stage the log replayed
  local s = sentStages()
  check('a restart to a replayed stage, later in the session, is sent', #s == 1 and s[1] == 20, table.concat(s, ','))
  q.handlers.MP_JournalEntry({ questId = 'mq', index = 5, regress = true })
  q.onQuestUpdate('mq', 5)
  check('the echo of an applied regression is still swallowed', #sentStages() == 1)
end

do
  local e, q, stages = questEnv()
  q.handlers.MP_JournalSync({ quests = { mq = 10 }, journalLog = {
    { q = 'mq', i = 10, d = 1, m = 1, dm = 1 }, { q = 'mq', i = 20, d = 2, m = 1, dm = 2 }, { q = 'mq', i = 30, d = 3, m = 1, dm = 3 } } })
  for _, st in ipairs({ 10, 20, 30, 10 }) do q.onQuestUpdate('mq', st) end -- the engine's echoes, a frame later
  local n = 0
  for _, c in ipairs(e.calls.events) do if c.name == 'JournalEntry' then n = n + 1 end end
  check("a restarted quest's sync lands at the map stage and none of its log echoes travel", stages.mq == 10 and n == 0,
    'stage ' .. tostring(stages.mq) .. ', ' .. n .. ' sent')
end

print('1.7.1 quests.lua -- an AddTopic unlock (the engine known-topic set) is diffed and sent; an applied topic goes through addTopic')
do
  local e, q = questEnv()
  local known = { 'Background' }
  e.mp.knownTopics = function() return known end
  local added = {}
  e.types.Player.addTopic = function(_, id)
    if id == 'no such topic' then error('topic record not found') end
    added[#added + 1] = id
  end
  q.tick(0) -- baseline
  known = { 'Background', 'Dwemer Puzzle Box' } -- a dialogue result's AddTopic
  q.tick(1)
  local sent
  for _, c in ipairs(e.calls.events) do if c.name == 'TopicsLearned' then sent = c.body.topics end end
  check('a topic only AddTopic unlocked is sent', sent ~= nil and #sent == 1 and sent[1] == 'dwemer puzzle box',
    sent and table.concat(sent, ',') or 'nothing sent')
  q.handlers.MP_TopicsLearned({ topics = { 'Ald-ruhn', 'no such topic' } })
  check('a synced topic is applied through the engine addTopic', #added == 1 and added[1] == 'Ald-ruhn')
  local said = false
  for _, p in ipairs(e.calls.prints) do if p:find('addTopic "no such topic" failed', 1, true) then said = true end end
  check('a failed addTopic is printed', said)
  e.types.Player.addTopic = function(_, id) added[#added + 1] = id end
  q.handlers.MP_TopicsLearned({ topics = { 'no such topic' } })
  check('a failed topic is not marked applied, so the next sync retries it', added[#added] == 'no such topic')
end

print('1.7.1 quests.lua -- a world global after a relog outbids the stored seq')
do
  local e, q = questEnv()
  e.setGlobal('weather', 0)
  q.tick(0) -- baseline
  q.handlers.MP_GlobalVarSync({ globals = { weather = 3 }, seqs = { weather = 41 } })
  e.setGlobal('weather', 4)
  q.tick(1)
  local seq
  for _, c in ipairs(e.calls.events) do if c.name == 'GlobalVarUpdate' and c.body.name == 'weather' then seq = c.body.seq end end
  check("the client's next write is stamped above the server's stored seq", seq == 42, tostring(seq))
end

print("1.7.1 quests.lua -- a conversation watches its cell's scripted objects; a member var names the object's cell")
do
  local e, q = questEnv()
  local cell
  local function obj(id) return { id = id, recordId = id, contentFile = 'morrowind.esm', isValid = function() return true end,
    activateBy = function() end, cell = nil } end
  local npc, lever = obj('npc'), obj('lever')
  cell = { isExterior = true, gridX = 0, gridY = 1, getAll = function() return { npc, lever } end }
  npc.cell, lever.cell = cell, cell
  local scripts = { npc = { variables = { talked = 0 } }, lever = { variables = { state = 0 } } }
  e.world.mwscript.getLocalScript = function(o) return scripts[o.id] end
  q.onNpcActivate(npc, { id = 'player' })
  q.handlers.MP_DialogueLockResult({ ref = npc, granted = true })
  scripts.lever.variables.state = 1 -- the dialogue result: "lever"->Set state to 1
  e.advance(2)
  q.tick(2)
  local upd
  for _, c in ipairs(e.calls.events) do if c.name == 'MemberVarUpdate' and c.body.name == 'state' then upd = c.body end end
  check("a dialogue result's write to another object in the cell travels", upd ~= nil and upd.value == 1)
  check("the update names the object's own cell", upd ~= nil and upd.cellKey == '0,1', upd and tostring(upd.cellKey))
end

print("OT3-153 quests.lua -- a client-class script's own locals are filed outside a conversation; a replay never undoes them")
do
  local e, q = questEnv()
  local cell = { isExterior = false, name = 'Balmora, Eight Plates' }
  local player = { id = 'player', cell = cell }
  q.init({ playerFn = function() return player end, ownCellKeyFn = function() return 'Balmora, Eight Plates' end })
  local pub = { id = 'pub', recordId = 'dulnea ralaal', contentFile = 'morrowind.esm', isValid = function() return true end, cell = cell }
  local guard = { id = 'guard', recordId = 'guard', contentFile = 'morrowind.esm', isValid = function() return true end, cell = cell }
  cell.getAll = function() return { pub, guard } end
  local vars = { rent = 0, setup = 0, rentday = 0 }
  local scripts = { pub = { recordId = 'Pub_Balmora_Eight', variables = vars },
    guard = { recordId = 'guardscript', variables = { state = 0 } } }
  e.world.mwscript.getLocalScript = function(o) return scripts[o.id] end
  q.handlers.MP_ScriptClasses({ world = { 'guardscript' }, client = { 'pub_balmora_eight' }, both = {} })
  local function sent(name)
    local out
    for _, c in ipairs(e.calls.events) do if c.name == 'MemberVarUpdate' and c.body.name == name then out = c.body end end
    return out
  end
  -- Relog inside the inn: the first replay of the session restores the rental.
  for k, v in pairs({ rent = 1, setup = 1, rentday = 5 }) do q.handlers.MP_MemberVarUpdate({ ref = pub, name = k, value = v, replay = true }) end
  check('the first replay of a session restores the rental', vars.rent == 1 and vars.setup == 1 and vars.rentday == 5)
  q.tick(e.now())
  check('the restore itself is not echoed back', sent('rent') == nil)
  -- The day turned and the player changed cell: the script ends the rental by itself, nobody talking.
  vars.rent, vars.setup, vars.rentday = 0, 0, 0
  e.advance(6); q.tick(e.now())
  local r = sent('rent')
  check("the script's own end of rental is filed without a conversation", r ~= nil and r.value == 0, r and tostring(r.value) or 'nothing sent')
  check('it names the object cell', r ~= nil and r.cellKey == 'balmora, eight plates', r and tostring(r.cellKey))
  check("a world-class script's locals are not this client's to file", (function()
    scripts.guard.variables.state = 3; e.advance(6); q.tick(e.now()); return sent('state') == nil end)())
  -- Entering again: the server's replay (sent at entry, from before our update) must not undo it.
  q.handlers.MP_MemberVarUpdate({ ref = pub, name = 'rent', value = 1, replay = true })
  check('a later replay of a held client-class local is skipped', vars.rent == 0, tostring(vars.rent))
  -- Renting again in conversation, then leaving and re-entering: what the entry frame did is filed
  -- even though the scan only arms after it.
  vars.rent, vars.setup, vars.rentday = 1, 1, 9
  e.advance(1); q.tick(e.now())
  check('a new rental is filed', sent('rentday') ~= nil and sent('rentday').value == 9)
  e.advance(30); q.tick(e.now()) -- out of the cell long enough for the watch to lapse
  vars.rent, vars.setup = 0, 0 -- the entry frame's cleanup, before any scan
  e.advance(5); q.tick(e.now())
  check('the entry-frame cleanup is diffed against what the server holds', sent('setup') ~= nil and sent('setup').value == 0)
  q.reset()
  q.handlers.MP_ScriptClasses({ world = { 'guardscript' }, client = { 'pub_balmora_eight' }, both = {} })
  q.handlers.MP_MemberVarUpdate({ ref = pub, name = 'rent', value = 1, replay = true })
  check('after a reset (relog) the replay restores again', vars.rent == 1)
end

print("OT3-153 quests.lua -- with the class table off, OwnScripts names the rent scripts; nothing else is watched")
do
  local e, q = questEnv()
  local cell = { isExterior = false, name = 'Balmora, Eight Plates' }
  local player = { id = 'player', cell = cell }
  q.init({ playerFn = function() return player end, ownCellKeyFn = function() return 'balmora, eight plates' end })
  local pub = { id = 'pub', recordId = 'dulnea ralaal', contentFile = 'morrowind.esm', isValid = function() return true end, cell = cell }
  local npc = { id = 'npc', recordId = 'patron', contentFile = 'morrowind.esm', isValid = function() return true end, cell = cell }
  cell.getAll = function() return { pub, npc } end
  local scripts = { pub = { recordId = 'Pub_Balmora_Eight', variables = { rent = 1 } },
    npc = { recordId = 'lookoutScript', variables = { state = 0 } } }
  e.world.mwscript.getLocalScript = function(o) return scripts[o.id] end
  local function sent(name)
    for _, c in ipairs(e.calls.events) do if c.name == 'MemberVarUpdate' and c.body.name == name then return c.body end end
  end
  q.tick(e.now())
  scripts.pub.variables.rent = 0
  e.advance(6); q.tick(e.now())
  check('no table and no OwnScripts: nothing is watched outside a conversation (as before)', sent('rent') == nil)
  q.handlers.MP_OwnScripts({ ids = { 'pub_balmora_eight' } })
  e.advance(6); q.tick(e.now())
  scripts.pub.variables.rent = 1
  scripts.npc.variables.state = 2
  e.advance(2); q.tick(e.now())
  check('a named own script is filed outside a conversation', sent('rent') ~= nil and sent('rent').value == 1)
  check('an unnamed script is not', sent('state') == nil)
end

print('1.7.1/OT3-155 quests.lua -- a granted lock whose window never opens is released, after enough frames AND wall time')
do
  -- steps: list of seconds to advance before each quests.tick (one tick = one rendered frame)
  local function run(opens, steps, openAfter)
    local e, q = questEnv()
    local npc = { id = 'npc', recordId = 'npc', contentFile = 'morrowind.esm', isValid = function() return true end, activateBy = function() end }
    q.onNpcActivate(npc, { id = 'player' })
    q.handlers.MP_DialogueLockResult({ ref = npc, granted = true })
    if opens and not openAfter then q.onLockWindowOpened(npc) end
    for i, dt in ipairs(steps) do
      e.advance(dt); q.tick(e.now())
      if opens and openAfter == i then q.onLockWindowOpened(npc) end
    end
    for _, c in ipairs(e.calls.events) do if c.name == 'DialogueLock' and c.body.want == false then return true end end
    return false
  end
  local fast = {}
  local twoSec = {}
  for i = 1, 300 do fast[i] = 1 / 60 end -- 5 s at 60 fps
  for i = 1, 120 do twoSec[i] = 1 / 60 end
  check('no window, 60 fps: the lock is released (5 s)', run(false, fast) == true)
  check('the window opened at once: the lock is kept', run(true, fast) == false)
  check('no window, 60 fps, only 2 s: not yet released (3 s floor)', run(false, twoSec) == false)
  -- OT3-155 (s200): one 11 s stall, then the frames the window needs to open.
  check('a long stall right after the grant does not release before the window can open',
    run(true, { 11, 1, 1 }, 3) == false)
  -- 1 fps: the window opens on the 3rd frame, 3 s after the grant.
  check('at 1 fps the window opening on the 3rd frame keeps the lock', run(true, { 1, 1, 1, 1, 1, 1 }, 3) == false)
  check('at 1 fps with no window, released once 5 frames AND 3 s have passed', run(false, { 1, 1, 1, 1, 1 }) == true)
  check('at 1 fps with no window, 4 frames are not enough', run(false, { 1, 1, 1, 1 }) == false)
  check('one 11 s stall plus 4 frames: still 5 frames needed', run(false, { 11, 1, 1, 1 }) == false)
  check('no window after a stall and 5 frames: released (a non-talker still lets go)', run(false, { 11, 0.5, 0.5, 0.5, 0.5 }) == true)
end

print('OT3-352 (s340) quests.lua -- a release ack is not a refusal, and a grant nobody waits for is given back')
do
  local function wants(e)
    local out = {}
    for _, c in ipairs(e.calls.events) do if c.name == 'DialogueLock' then out[#out + 1] = c.body.want end end
    return out
  end
  -- The s340 sequence at 1-2 fps: grant, 'noopen' release, the late re-run activation asks again,
  -- then the server's ack of the release and the real grant arrive in that order.
  local e, q = questEnv()
  local npc = { id = 'npc', recordId = 'npc', contentFile = 'morrowind.esm', isValid = function() return true end, activateBy = function() end }
  q.onNpcActivate(npc, { id = 'player' })
  q.handlers.MP_DialogueLockResult({ ref = npc, granted = true })
  q.releaseLock('noopen')
  q.onNpcActivate(npc, { id = 'player' }) -- the re-run activation, after the release
  q.handlers.MP_DialogueLockResult({ ref = npc, granted = false, released = true })
  q.handlers.MP_DialogueLockResult({ ref = npc, granted = true })
  e.advance(5) -- past isTalkingTo's 4 s grace after the 'noopen' release
  check('the second grant is held (the ack did not answer the request)', q.isTalkingTo(npc) == true)
  local before = #wants(e)
  q.releaseLock('windowclosed')
  local w = wants(e)
  check('Goodbye then releases it on the server', #w == before + 1 and w[#w] == false)

  -- Without the mark (an old server), the grant that arrives unasked is given back at once.
  local e2, q2 = questEnv()
  q2.onNpcActivate(npc, { id = 'player' })
  q2.handlers.MP_DialogueLockResult({ ref = npc, granted = true })
  q2.releaseLock('noopen')
  q2.onNpcActivate(npc, { id = 'player' })
  q2.handlers.MP_DialogueLockResult({ ref = npc, granted = false }) -- unmarked ack: read as the refusal
  local n2 = #wants(e2)
  q2.handlers.MP_DialogueLockResult({ ref = npc, granted = true })
  local w2 = wants(e2)
  check('an orphan grant is released, never left parking the NPC', #w2 == n2 + 1 and w2[#w2] == false)

  -- A duplicate grant for the conversation we hold is not given back.
  local e3, q3 = questEnv()
  q3.onNpcActivate(npc, { id = 'player' })
  q3.handlers.MP_DialogueLockResult({ ref = npc, granted = true })
  local n3 = #wants(e3)
  q3.handlers.MP_DialogueLockResult({ ref = npc, granted = true })
  check('a repeated grant for the held NPC is kept', #wants(e3) == n3 and q3.isTalkingTo(npc) == true)
end

print('1.7.1 actors.lua -- a per-frame scripted move reaches the holder once, where the actor settles, with its facing')
do
  fresh()
  package.loaded['scripts.mp.actors'] = nil
  local env = stubs.install({})
  package.loaded['scripts.mp.quests'] = { isTalkingTo = function() return false end }
  local actors = require('scripts.mp.actors')
  actors.init({ ownIdFn = function() return 7 end, netIdOf = function() return 42 end })
  local npc = { id = 'npc', isValid = function() return true end, cell = { isExterior = true, gridX = 0, gridY = 0 } }
  local function claims()
    local out = {}
    for _, c in ipairs(env.calls.events) do if c.name == 'ActorAI' and c.body.position then out[#out + 1] = c.body end end
    return out
  end
  for i = 1, 60 do -- a script's Move, one frame at a time
    actors.notePosition(npc, '', { count = 0, x = i, y = 0, z = 0, rotZ = 1.5, cellKey = '0,0' })
    env.advance(1 / 60)
    actors.flushSettlingMoves(env.now())
  end
  check('no claim while the actor is still being moved', #claims() == 0, #claims() .. ' sent')
  env.advance(0.6)
  actors.flushSettlingMoves(env.now())
  local c = claims()
  check('one claim once it settles, at the final position and facing', #c == 1 and c[1].position.x == 60 and c[1].position.rotZ == 1.5,
    #c .. ' sent')
  actors.notePosition(npc, '', { count = 1, x = 5, y = 0, z = 0, cellKey = '0,0' })
  check('a one-shot move (PositionCell) is still sent at once', #claims() == 2)
end

print('1.7.1 retry.lua: a teleport or remove refused mid-teleport is retried, never lost')
do
  package.loaded['scripts.mp.retry'] = nil
  local retry = require('scripts.mp.retry')
  -- An engine-shaped object whose remove/teleport throw `fails` times, like a body whose
  -- teleport has not landed yet (count 0 until the end of the frame).
  local function body(id, removeFails, teleportFails)
    local o = { id = id, recordId = 'rec_' .. id, enabled = true, valid = true, at = nil, moves = 0 }
    function o:isValid() return self.valid end
    function o:remove()
      if removeFails > 0 then removeFails = removeFails - 1; error("Can't remove 0 of 0 items") end
      self.valid = false
    end
    function o:teleport(cell, pos, opts)
      if teleportFails > 0 then teleportFails = teleportFails - 1; error('already in the process of teleporting') end
      self.at = { cell = cell, pos = pos, opts = opts }; self.moves = self.moves + 1
    end
    return o
  end
  local said = {}
  local rawPrint = print
  print = function(s) said[#said + 1] = s end
  local a = body('a', 1, 0)
  local removedNow = retry.remove(a)
  print = rawPrint
  check('a refused remove reports false and disables the object at once', removedNow == false and a.enabled == false and a.valid)
  retry.tick(10)
  check('the next tick removes it', a.valid == false)
  check('the refusal is said once', #said == 1 and said[1]:find('remove refused for a', 1, true) ~= nil, said[1])

  local b = body('b', 0, 2)
  local landed = 0
  print = function(s) said[#said + 1] = s end
  local first = retry.teleport(b, 'Balmora', 1, function() landed = landed + 1 end)
  local second = retry.teleport(b, '', 2, function() landed = landed + 1 end, { rotation = 'r' })
  print = rawPrint
  check('two teleports refused in one frame both report false', first == false and second == false)
  check('the second refusal on the same object is not said again', #said == 2)
  check('pendingTeleport names the target it is going to', retry.pendingTeleport(b) and retry.pendingTeleport(b).pos == 2)
  retry.tick(20)
  check('the next tick lands the LATEST request, with its options', b.at and b.at.cell == '' and b.at.pos == 2 and b.at.opts.rotation == 'r' and b.moves == 1)
  check('its onLanded runs once', landed == 1)
  check('nothing is pending once it landed', retry.pendingTeleport(b) == nil)
  retry.tick(21)
  check('a landed teleport is not repeated', b.moves == 1)

  local c = body('c', 0, 0)
  check('a teleport the engine takes lands now', retry.teleport(c, '', 5) == true and c.moves == 1)

  local d = body('d', 0, 99)
  retry.teleport(d, '', 1)
  retry.tick(100)
  retry.tick(131)
  check('a teleport that never lands is dropped after 30 s', retry.pendingTeleport(d) == nil)

  local e = body('e', 1, 1)
  retry.teleport(e, '', 1)
  retry.remove(e)
  retry.tick(200)
  check('a remove cancels the queued teleport', e.valid == false and e.moves == 0)
  check('a teleport on an object waiting to be removed is refused', (function()
    local f = body('f', 5, 0)
    retry.remove(f)
    return retry.teleport(f, '', 1) == false and f.moves == 0
  end)())

  -- A follower queued by an onLanded during the tick is not lost to the table walk.
  local g, h = body('g', 0, 1), body('h', 0, 1)
  retry.teleport(g, '', 1, function() retry.teleport(h, '', 9) end)
  retry.tick(300)
  retry.tick(301)
  check('a teleport queued from onLanded lands on a later tick', g.moves == 1 and h.moves == 1 and h.at.pos == 9)

  local ob = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  local _, bare = ob:gsub('pcall%(function%(%) obj:remove%(%) end%)', '')
  check('objects.lua deletes, purges and resets go through retry.remove', select(2, ob:gsub('retry%.remove%(obj%)', '')) >= 4)
  check('objects.lua bare removes are only on objects it just created', bare == 3, tostring(bare)) -- OT3-278: + a refused ObjectPlace
end


print('1.7.1 actor and object moves go through retry.teleport: a refusal mid-teleport lands next frame')
do
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  local ob = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  check('actors.lua has no bare teleport left (cell change, scripted position, snap, handoff, facing)',
    ac:find('obj:teleport(', 1, true) == nil and select(2, ac:gsub('retry%.teleport%(obj, ', '')) == 5)
  check('MP_ActorCellChange retries its teleport',
    ac:find("retry.teleport(obj, cellArg, util.vector3(data.x or 0, data.y or 0, data.z or 0))", 1, true) ~= nil)
  check('the speaker-facing turn keeps rotation and onGround through the retry',
    ac:find('retry.teleport(obj, cellArg, pos, nil, { rotation = util.transform.rotateZ(yaw), onGround = true })', 1, true) ~= nil)
  check('ObjectMove and the cell state moved list retry their teleports',
    ob:find('retry.teleport(obj, cellArgFor(data.cellKey), util.vector3(data.x, data.y, data.z), nil,', 1, true) ~= nil
    and ob:find('retry.teleport(obj, cellArgFor(data.cellKey), util.vector3(m.x, m.y, m.z), nil,', 1, true) ~= nil)
end

print('1.7.1 a puppet re-attached while its cell change is in flight records the cell it is going to')
do
  fresh()
  package.loaded['scripts.mp.actors'] = nil
  package.loaded['scripts.mp.retry'] = nil
  local env = stubs.install({})
  env.types.Player.objectIsInstance = env.types.Player.objectIsInstance or function() return false end
  package.loaded['scripts.mp.quests'] = { isTalkingTo = function() return false end }
  local actors = require('scripts.mp.actors')
  actors.init({ ownIdFn = function() return 7 end, netIdOf = function() return 42 end, playerIdOf = function() return nil end })
  local events = {}
  -- Still standing in the shop: the teleport lands at the end of the frame.
  local npc = { id = 'npc1', recordId = 'fargoth', cell = { isExterior = false, name = 'Seyda Neen, Arrille\'s Tradehouse' } }
  function npc:isValid() return true end
  function npc:teleport() end
  function npc:addScript() end
  function npc:sendEvent(name) events[#events + 1] = name end
  actors.handlers.MP_ActorCellChange({ ref = npc, toCellKey = '-2,-9', x = 1, y = 2, z = 3 })
  actors.handlers.MP_ActorMoveBatch({ { ref = npc, x = 1, y = 2, z = 3, yaw = 0, pitch = 0, flags = 0 } })
  events = {}
  actors.handlers.MP_ActorAuthorityGrant({ cellKey = '-2,-9', epoch = 1 })
  local detached = false
  for _, e in ipairs(events) do if e == 'MP_Detach' then detached = true end end
  check('the destination cell\'s grant finds and detaches it', detached, table.concat(events, ','))
  -- Two frames on, with nothing queued, the actor's own cell rules again.
  pcall(actors.tick, 1); pcall(actors.tick, 2) -- the frame count is its first line; the stubs stop the rest
  local okK, key = pcall(actors.cellKeyFor, 'o:npc1', npc)
  check('two frames later obj.cell rules again', okK and key == "seyda neen, arrille's tradehouse", tostring(key))
  package.loaded['scripts.mp.quests'] = nil
  package.loaded['scripts.mp.actors'] = nil
end

print('OT3-204 an actor handed across a region border is puppeted by the old holder and never streamed by it')
do
  fresh()
  package.loaded['scripts.mp.actors'] = nil
  package.loaded['scripts.mp.retry'] = nil
  local env = stubs.install({})
  env.types.Player.objectIsInstance = env.types.Player.objectIsInstance or function() return false end
  package.loaded['scripts.mp.quests'] = { isTalkingTo = function() return false end }
  local actors = require('scripts.mp.actors')
  actors.init({ ownIdFn = function() return 7 end, netIdOf = function() return nil end, playerIdOf = function() return nil end })
  local scripts, events = {}, {}
  local rat = { id = 'rat1', recordId = 'rat', contentFile = 'morrowind.esm', count = 1, cell = { isExterior = true, gridX = 0, gridY = 0 } }
  function rat:isValid() return true end
  function rat:teleport() end
  function rat:addScript(path) scripts[#scripts + 1] = path end
  function rat:sendEvent(name) events[#events + 1] = name end
  actors.handlers.MP_ActorHandoff({ ref = rat, cellKey = '0,0', holderId = 9 })
  check('the old holder puppets its copy at once (AI off)', scripts[1] == 'scripts/mp/puppet.lua', tostring(scripts[1]))
  check('it is a puppet now', actors.isPuppetedActor(rat) == true)
  actors.handlers.MP_ActorHandoff({ ref = rat, cellKey = '0,0', holderId = 9 })
  check('a repeated handoff attaches once', #scripts == 1, tostring(#scripts))
  actors.handlers.MP_ActorHandoff({ cellKey = '0,0' })
  check('a handoff naming no actor is ignored', #scripts == 1)
  -- Handed back: the other peer's ActorCellChange detaches it and it is ours again.
  actors.handlers.MP_ActorCellChange({ ref = rat, toCellKey = '-1,0', x = 1, y = 2, z = 3 })
  local detached = false
  for _, e in ipairs(events) do if e == 'MP_Detach' then detached = true end end
  check('handed back, it is detached and simulated here again', detached and actors.isPuppetedActor(rat) == false)
  local src = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check('the holder broadcast skips an actor it handed off while it is still a puppet',
    src:find('elseif handedOff[refKeyOf(obj)] and puppetActors[refKeyOf(obj)] then', 1, true) ~= nil)
  check('reset forgets every handoff', (src:match('\nfunction actors%.reset%(%)\n(.-)\nend\n') or ''):find('    puppetActors = {}\n    handedOff = {}\n', 1, true) ~= nil)
  package.loaded['scripts.mp.quests'] = nil
  package.loaded['scripts.mp.actors'] = nil
end

print('1.7.1 rebuildPuppet respawns at the queued teleport or the last pose, not the lagging body')
do
  local g = globalSrc()
  local a = g:find('local function rebuildPuppet(id)', 1, true)
  local q = a and g:find('local queued = retry.pendingTeleport(p.obj)', a, true)
  local pick = a and g:find('local pos = (queued and queued.pos) or lastPose[id] or p.obj.position', a, true)
  local d = a and g:find('despawnPuppet(id)', a, true)
  check('the target is read before the despawn drops the queued move', q and pick and d and q < pick and pick < d)
end

print('1.7.1 a numeric id keys the same on Lua 5.4 and LuaJIT ("p:2", never "p:2.0")')
do
  local g = globalSrc()
  local body = g:match('(function kit%.idKey%(id%).-\nend)')
  local kit = {}
  local okL = body and pcall(assert((loadstring or load)('local kit = ...\n' .. body)), kit)
  check('kit.idKey loads on its own', okL and type(kit.idKey) == 'function')
  if okL then
    check('a double id keys as an integer', kit.idKey(2.0) == '2' and kit.idKey(2) == '2' and kit.idKey(123456789.0) == '123456789')
    check('a string id is left alone', kit.idKey('abc') == 'abc')
  end
  check('no player-id key in global.lua is built with tostring',
    g:find("'p:' .. tostring(", 1, true) == nil and g:find('m[tostring(id)]', 1, true) == nil
    and select(2, g:gsub("'p:' %.%. kit%.idKey%(id%)", '')) == 2)
  check('puppetDeaths keys by kit.idKey', g:find('local key = kit.idKey(data.id) -- json.encode wants string keys', 1, true) ~= nil)
  local ob = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  check('the netObjects mirrors key net ids with %.0f',
    ob:find("netObjs[string.format('%.0f', netId)]", 1, true) ~= nil and ob:find("netNames[string.format('%.0f', netId)]", 1, true) ~= nil)
end

print('1.7.1 GetLOS and GetDetected "Player" on the sim peer ask about the nearest avatar, not the dummy')
do
  local au = io.open('./openmw/apps/openmw/mwmechanics/actorutil.cpp'):read('*a')
  local ai = io.open('./openmw/apps/openmw/mwscript/aiextensions.cpp'):read('*a')
  local a = au:find('MWWorld::Ptr nearestAvatarTo(const MWWorld::Ptr& ptr)', 1, true)
  check('nearestAvatarTo is peer-only (singleplayer and clients get an empty Ptr)',
    a and au:find('static const bool simPeer = std::getenv("OPENMW_MP_SYSTEM") != nullptr;', a, true)
    and au:find('if (!simPeer || ptr.isEmpty() || ptr.getCell() == nullptr)\n            return MWWorld::Ptr();', a, true))
  check('...and only takes an avatar in the same room or outdoors with it',
    a and au:find('!MWMP::isAvatar(body.getCellRef().getRefNum())', a, true)
    and au:find('(there != here && !(there->isExterior() && here->isExterior()))', a, true))
  check('GetDetected and GetLOS resolve through it, falling back to searchPtr',
    ai:find('MWWorld::Ptr actor = searchActorOrAvatar(actorID, observer);', 1, true) ~= nil
    and ai:find('MWWorld::Ptr dest = searchActorOrAvatar(actorID, source);', 1, true) ~= nil
    and ai:find('return MWBase::Environment::get().getWorld()->searchPtr(id, true, false);', 1, true) ~= nil
    and select(2, ai:gsub('searchPtr%(actorID, true, false%)', '')) == 0)
end
print('1.7.1 GetDistance "Player" on the sim peer measures to the nearest avatar, falling back to searchPtr')
do
  local tx = io.open('./openmw/apps/openmw/mwscript/transformationextensions.cpp'):read('*a')
  local g = tx:find('class OpGetDistance', 1, true)
  local a = g and tx:find('to = MWMechanics::nearestAvatarTo(from);', g, true)
  local b = a and tx:find('if (to.isEmpty())\n                    to = MWBase::Environment::get().getWorld()->searchPtr(name, false);', a, true)
  check('OpGetDistance tries the nearest avatar for "player", then the unchanged lookup', a ~= nil and b ~= nil
    and tx:find('if (name == "player")', g, true) ~= nil)
end

print('1.7.1 quests.lua -- a failed restore, script start or script listing is printed, not swallowed')
do
  local e, q = questEnv()
  setmetatable(e.globals, { __newindex = function(_, k) error('no global ' .. k) end })
  e.mp.startGlobalScript = function() error('no such script') end
  local listed = 0
  e.mp.runningGlobalScripts = function() listed = listed + 1; error('engine refused') end
  q.handlers.MP_GlobalVarSync({ globals = { mp_missing = 1 } })
  q.handlers.MP_GlobalScriptsSync({ running = { 'MoveMehra' } })
  q.tick(0); q.tick(5); q.tick(10)
  local function said(s) local n = 0; for _, p in ipairs(e.calls.prints) do if p:find(s, 1, true) then n = n + 1 end end; return n end
  check('a global the sync cannot restore is printed', said('global "mp_missing" not restorable here') == 1)
  check('a campaign script that cannot start is printed', said('could not start "MoveMehra"') == 1)
  check('a failed script listing is printed once, not every poll', listed >= 2 and said('cannot list running scripts') == 1)
end


print('1.7.1 avatar.lua keeps its policy (placed, pvp, the avatar set) across a script reload')
do
  local names = { 'openmw.core', 'openmw.self', 'openmw.types', 'openmw.interfaces', 'openmw.mp', 'openmw.util' }
  local saved = {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  package.loaded['openmw.core'] = { getRealTime = function() return 0 end, sendGlobalEvent = function() end }
  package.loaded['openmw.self'] = { controls = {}, object = { id = 'av' }, enableAI = function() end }
  package.loaded['openmw.types'] = { Actor = { STANCE = { Nothing = 0, Weapon = 1 }, getStance = function() return 0 end,
    setStance = function() end, inventory = function() return { getAll = function() return {} end } end } }
  package.loaded['openmw.interfaces'] = {}
  package.loaded['openmw.mp'] = mpStub({})
  package.loaded['openmw.util'] = { vector3 = function(x, y, z) return { x = x, y = y, z = z } end }
  local okA, av = pcall(dofile, './openmw/files/data/scripts/mp/avatar.lua')
  check('avatar.lua loads under the stubs', okA and av and av.engineHandlers, tostring(av))
  if okA and av then
    local eh = av.engineHandlers
    check('avatar.lua has onSave and onLoad', type(eh.onSave) == 'function' and type(eh.onLoad) == 'function')
    av.eventHandlers.mpAvatarPolicy({ me = '1', placed = true, hands = { a1 = '1', a2 = '2' }, mayHitMe = { ['2'] = true } })
    local data = eh.onSave()
    local okB, again = pcall(dofile, './openmw/files/data/scripts/mp/avatar.lua')
    if okB and again then
      check('a fresh copy starts with no policy', again.engineHandlers.onSave().placed == false)
      again.engineHandlers.onLoad(data)
      local back = again.engineHandlers.onSave()
      check('onLoad restores placed and the pvp table (hands, who may hit me, me)',
        back.placed == true and back.pvp.hands.a1 == '1' and back.pvp.hands.a2 == '2' and back.pvp.mayHitMe['2'] == true and back.pvp.me == '1')
      again.engineHandlers.onLoad(nil)
      check('an empty save (an older body) is a no-op', again.engineHandlers.onSave().placed == true)
    end
  end
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
end

print('combat fix: one PvP rule on the peer -- every avatar->avatar damage source obeys the server pair table')
do
  local names = { 'openmw.core', 'openmw.self', 'openmw.types', 'openmw.interfaces', 'openmw.mp', 'openmw.util' }
  local saved = {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  local handler
  local removed = {}
  local actives = setmetatable({
    { activeSpellId = 's-npc', caster = { id = 'npc' } },
    { activeSpellId = 's-b', caster = { id = 'bodyB' } },   -- B's on-strike enchantment
    { activeSpellId = 's-c', caster = { id = 'bodyC' } },
  }, { __index = { remove = function(_, id) removed[id] = true end } })
  package.loaded['openmw.core'] = { getRealTime = function() return 0 end, sendGlobalEvent = function() end }
  package.loaded['openmw.self'] = { controls = {}, object = { id = 'bodyA' }, enableAI = function() end }
  package.loaded['openmw.types'] = { Actor = { STANCE = { Nothing = 0, Weapon = 1 }, getStance = function() return 0 end,
    setStance = function() end, inventory = function() return { getAll = function() return {} end } end,
    activeSpells = function() return actives end } }
  package.loaded['openmw.interfaces'] = { Combat = { addOnHitHandler = function(h) handler = h end } }
  local mpS = mpStub({})
  mpS.summonerOf = function(o) if o.id == 'scampB' then return { id = 'bodyB' } end if o.id == 'scampC' then return { id = 'bodyC' } end return nil end
  mpS.setAvatar = function() end
  package.loaded['openmw.mp'] = mpS
  package.loaded['openmw.util'] = { vector3 = function(x, y, z) return { x = x, y = y, z = z } end }
  local ok, av = pcall(dofile, './openmw/files/data/scripts/mp/avatar.lua')
  check('avatar.lua loads with a Combat interface', ok and av, tostring(av))
  if ok and av then
    pcall(av.engineHandlers.onActive)
    check('the hit veto is registered', type(handler) == 'function')
    local function hit(id) return handler({ attacker = { id = id } }) ~= false end
    -- Spawned, no PvpPairs yet: avatars.lua knows the bodies but nobody may hit (default deny).
    av.eventHandlers.mpAvatarPolicy({ me = '1', hands = { bodyA = '1', bodyB = '2' }, mayHitMe = {} })
    check('no table yet: another avatar cannot hit', not hit('bodyB'))
    check('no table yet: an NPC still hits', hit('npc'))
    -- A=1 duels B=2; C=3 has no consent. Followers count for their leader.
    av.eventHandlers.mpAvatarPolicy({ me = '1', hands = { bodyA = '1', bodyB = '2', bodyC = '3', guarB = '2', guarC = '3' },
      mayHitMe = { ['2'] = true } })
    check('melee/arrow from the duel partner lands', hit('bodyB'))
    check('melee/arrow from a player without consent is refused', not hit('bodyC'))
    check("the partner's summon lands", hit('scampB'))
    check("another player's summon is refused", not hit('scampC'))
    check("the partner's follower lands", hit('guarB'))
    check("another player's follower is refused", not hit('guarC'))
    check('an NPC is never judged', hit('npc'))
    pcall(av.engineHandlers.onUpdate, 0.016)
    check('an on-strike effect from a refused player is taken off', removed['s-c'] == true)
    check("the partner's and an NPC's effects stay", not removed['s-b'] and not removed['s-npc'])
    -- The duel ends: the server's next table lists nobody.
    av.eventHandlers.mpAvatarPolicy({ me = '1', hands = { bodyA = '1', bodyB = '2' }, mayHitMe = {} })
    check('after the duel the former partner is refused', not hit('bodyB') and not hit('scampB'))
  end
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
  local avs = io.open('./openmw/files/data/scripts/mp/avatars.lua'):read('*a')
  check('avatars.lua applies PvpPairs on the peer and pushes the policy at once',
    avs:find("MP_PvpPairs = function(data) if mp.isSystem() then M.applyPvpPairs(data) end end", 1, true) ~= nil
    and avs:find("M.pvpMay = may\n    pushAvatarPolicy()", 1, true) ~= nil)
end

print('1.7.1 silent failures are said: a refused drop that cannot go back, an avatar detach that throws')
do
  local g = globalSrc()
  local ob = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  check('the put-back moveInto of a refused drop logs its failure',
    ob:find("local okM, errM = pcall(function() obj:moveInto(types.Actor.inventory(player)) end)", 1, true) ~= nil
    and ob:find("[mp] refused drop of %s could not go back into the pack: %s", 1, true) ~= nil)
  check('the dead avatar detach hop is gone (DC4): nothing sent mpAvatarDetach',
    g:find('mpAvatarDetached', 1, true) == nil
    and io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a'):find('mpAvatarDetach', 1, true) == nil)
end
print('1.7.14 past chargen, every join: every window back, and the package if stage 1 lost it')
do
  local function join(stage, packed, reported)
    fresh(); package.loaded['scripts.mp.quests'] = nil
    local env = stubs.install({})
    local granted, allowed = {}, 0
    env.mp.allowAllWindows = function() allowed = allowed + 1 end
    env.types.Player.quests = function() return { a1_1_findspymaster = stage and { stage = stage } or nil } end
    env.types.Actor.inventory = function() return {
      getAll = function() return {} end,
      countOf = function(_, id) return (packed and id == 'bk_a1_1_caiuspackage') and 1 or 0 end,
    } end
    package.loaded['openmw.world'].createObject = function(id)
      return { moveInto = function() granted[#granted + 1] = id end }
    end
    local q = require('scripts.mp.quests')
    q.init({ playerFn = function() return { id = 'p' } end, chargenReportedFn = function() return reported end })
    -- The other tick passes are not stubbed for a live player; only the repair is under test.
    for t = 0, 5 do pcall(q.tick, t) end
    return allowed, granted
  end
  local a, g = join(1, false, true)
  check('a joined character past chargen gets every window allowed, once', a == 1, 'allowAllWindows x' .. a)
  check('stage 1 without the package gets it back', #g == 1 and g[1] == 'bk_a1_1_caiuspackage', #g .. ' granted')
  a, g = join(1, true, true)
  check('a character still carrying it is not given a second', #g == 0, #g .. ' granted')
  a, g = join(10, false, true)
  check('past stage 1 (handed to Caius) nothing is granted', #g == 0, #g .. ' granted')
  a, g = join(nil, false, false)
  check('nothing runs before chargen is reported (mid-chargen, restore pending)', a == 0 and #g == 0)
end
-- ============================== player.lua: release builds answer only the page's commands (OT3-6)
print('player.lua -- the omw.queue test hooks are off unless the bake wrote buildflags.lua')
do
  local p = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local d = p:find('local function dispatch(cmd)', 1, true)
  local g = p:find("if not TEST_HOOKS and not PAGE_COMMANDS[cmd:match('^[^:]*')] then return end", 1, true)
  local h = p:find("social:", d or 1, true)
  check('dispatch() drops a non-page command before any handler when TEST_HOOKS is off',
    d ~= nil and g ~= nil and h ~= nil and d < g and g < h)
  check('TEST_HOOKS reads scripts.mp.buildflags', p:find("pcall(require, 'scripts.mp.buildflags')", 1, true) ~= nil)
  local page = p:match('local PAGE_COMMANDS = (%b{})') or ''
  for _, c in ipairs({ 'vis', 'leaving', 'chatx', 'pause', 'profile', 'social', 'uimode', 'where' }) do
    check('page command ' .. c .. ' still runs in release', page:find(c .. ' = true', 1, true) ~= nil)
  end
  check('give stays a test hook', not page:find('give', 1, true))
  local link = io.open('./wasm-build/link-openmw.sh'):read('*a')
  check('link-openmw.sh writes buildflags.lua only under OMW_TEST_HOOKS=1',
    link:find('OMW_TEST_HOOKS:-0}" = 1', 1, true) ~= nil)
  local eng = io.open('./openmw/apps/openmw/engine.cpp'):read('*a')
  local gate, first = eng:find('#ifdef OMW_TEST_HOOKS', 1, true), eng:find('EMSCRIPTEN_KEEPALIVE void omw_debug_', 1, true)
  check('engine.cpp compiles the omw_debug_* exports only under OMW_TEST_HOOKS (OT3-13)', gate ~= nil and first ~= nil and gate < first)
end
-- ============================== OT3-278: test-hook additions (mwscript:, probe enabled/fight, PhaseShift mirror)
print('OT3-278 -- the new hooks exist in test builds and are blanked out of release bakes')
do
  local function rd(f) return io.open(f):read('*a') end
  local function strip(src)
    -- strip-testhooks.awk, in Lua: blank every -- @testhook begin .. end region
    local out, skip = {}, false
    for line in (src .. '\n'):gmatch('([^\n]*)\n') do
      if line:match('^%s*%-%- @testhook begin') then skip = true; out[#out + 1] = ''
      elseif line:match('^%s*%-%- @testhook end') then skip = false; out[#out + 1] = ''
      else out[#out + 1] = skip and '' or line end
    end
    return table.concat(out, '\n')
  end
  local pl, gl, ac = rd('./openmw/files/data/scripts/mp/player.lua'), rd('./openmw/files/data/scripts/mp/global.lua'),
    rd('./openmw/files/data/scripts/mp/actors.lua')
  check('player.lua dispatches mwscript:<record>:<line> to mpTestRunScript',
    pl:find("cmd:match('^mwscript:([^:]+):(.+)$')", 1, true) ~= nil and pl:find("core.sendGlobalEvent('mpTestRunScript'", 1, true) ~= nil)
  check('global.lua mpTestRunScript runs the line through mp.testRunResult on the nearest content ref',
    gl:find('mpTestRunScript = function(data)', 1, true) ~= nil and gl:find('pcall(mp.testRunResult, best', 1, true) ~= nil)
  check('mpTestRunScript is blanked out of the release bake', not strip(gl):find('mpTestRunScript', 1, true))
  check('mpTestSetEnabled / mpTestActivate are blanked out of the release bake',
    not strip(gl):find('mpTestSetEnabled', 1, true) and not strip(gl):find('mpTestActivate', 1, true))
  check('the actor probe carries enabled and fight (test builds)', ac:find('row.enabled = obj.enabled', 1, true) ~= nil
    and ac:find('row.fight = types.Actor.stats.ai.fight(obj).modified', 1, true) ~= nil)
  check('the probe fields and actorProbeOff are blanked out of the release bake',
    not strip(ac):find('row.fight', 1, true) and not strip(ac):find('actorProbeOff', 1, true)
    and strip(ac):find("mp.set('actorProbe', json.encode(probe))", 1, true) ~= nil)
  -- The party-world UI (OT3-273) owns the handler; it writes the same four fields for the harness.
  check('player.lua mirrors MP_PhaseShift as phaseShift', pl:find('MP_PhaseShift = pwOnShift', 1, true) ~= nil
    and pl:find("mp.set('phaseShift', json.encode(partyworld.shiftView(pwState)))", 1, true) ~= nil)
  local lb = rd('./openmw/apps/openmw/mwmp/luabindings.cpp')
  local g, b = lb:find('#ifdef OMW_TEST_HOOKS\n        // OT3-278', 1, true), lb:find('api["testRunResult"]', 1, true)
  local e = b and lb:find('#endif', b, true)
  check('mp.testRunResult is compiled only under OMW_TEST_HOOKS', g ~= nil and b ~= nil and e ~= nil and g < b)
  local dm = rd('./openmw/apps/openmw/mwdialogue/dialoguemanagerimp.hpp')
  local g2, t2 = dm:find('#ifdef OMW_TEST_HOOKS', 1, true), dm:find('void testRunResult(', 1, true)
  check('DialogueManager::testRunResult is compiled only under OMW_TEST_HOOKS', g2 ~= nil and t2 ~= nil and g2 < t2
    and dm:find('#endif', t2, true) ~= nil)
end
-- ============================== OT3-103: emotes and /me (client side)
print('chat -- action lines and emote animations')
do
  local function rd(f) return io.open(f):read('*a') end
  local pl, gl, pu, html = rd('./openmw/files/data/scripts/mp/player.lua'), rd('./openmw/files/data/scripts/mp/global.lua'),
    rd('./openmw/files/data/scripts/mp/puppet.lua'), rd('./play/index.html')
  check('chat history keeps the emote flag', pl:find('emote = data.emote == true or nil', 1, true) ~= nil)
  check("lastChatLine formats an action as '* Name text'", pl:find("line = '* ' .. tostring(data.from or '?') .. ' '", 1, true) ~= nil)
  check('global sends MP_Emote to the speaker\'s puppet, never to ourselves',
    gl:find("sendEvent('MP_Emote'", 1, true) ~= nil and gl:find('data.fromId ~= net.playerId', 1, true) ~= nil)
  check('puppet plays an emote only for a group the body has', pu:find('MP_Emote = function', 1, true) ~= nil
    and pu:find('anim.hasGroup(self, e.group)', 1, true) ~= nil)
  check('the feed renders an emote as an italic action line', html:find("class=\"ln c-say emote\">* ", 1, true) ~= nil)
end
-- ============================== OT3-114 / OT3-120: party frame + compass (client side)
print('social.lua -- PartyUpdate feeds the party frame and compass')
do
  local function rd(f) return io.open(f):read('*a') end
  local so, gl, pl = rd('./openmw/files/data/scripts/mp/social.lua'), rd('./openmw/files/data/scripts/mp/global.lua'),
    rd('./openmw/files/data/scripts/mp/player.lua')
  check('social.lua mirrors MP_PartyUpdate as partyFrame', so:find("MP_PartyUpdate = function(data)", 1, true) ~= nil
    and so:find("mp.set('partyFrame', json.encode(data.members or {}))", 1, true) ~= nil)
  check('leaving the party clears the frame', so:find("mp.set('partyFrame', '[]')", 1, true) ~= nil)
  check('global.lua forwards MP_PartyUpdate to the player script', gl:find("MP_PartyUpdate = function(data) toPlayer('MP_PartyUpdate', data) end", 1, true) ~= nil)
  check('the pose mirror carries yaw for the compass', pl:find('yaw = okY and yaw or nil', 1, true) ~= nil)
end
-- ============================== OT3-105: busy flag (client side)
print('player.lua -- the UI mode edge becomes the server busy flag')
do
  local function rd(f) return io.open(f):read('*a') end
  local pl, gl = rd('./openmw/files/data/scripts/mp/player.lua'), rd('./openmw/files/data/scripts/mp/global.lua')
  -- OT3-278 replaced the 14-mode list: every UI mode is busy (see the OT3-278 block below).
  check('a mode change sends mpUiBusy on the edge', pl:find('if busyNow ~= uiBusy or', 1, true) ~= nil
    and pl:find("core.sendGlobalEvent('mpUiBusy', { busy = busyNow })", 1, true) ~= nil)
  check('global forwards mpUiBusy as the UiBusy event', gl:find("mp.sendEvent('UiBusy', { busy = data.busy == true })", 1, true) ~= nil)
end
-- ============================== OT3-91: partied skill-gain bonus + reward notice (client side)
print('social.lua -- skill gain bonus while partied')
do
  local so = io.open('./openmw/files/data/scripts/mp/social.lua'):read('*a')
  local hr = io.open('./server/src/core/helperrewards.ts'):read('*a')
  local lua = so:match('local PARTY_SKILL_GAIN = ([%d%.]+)')
  local ts = hr:match('PARTY_SKILL_GAIN = ([%d%.]+)')
  check('PARTY_SKILL_GAIN is the same in Lua and the server', lua ~= nil and lua == ts, tostring(lua) .. ' vs ' .. tostring(ts))
  check('the bonus applies only in a party of two or more',
    so:find('party.id ~= 0 and #(party.members or {}) >= 2', 1, true) ~= nil
    and so:find('params.skillGain * PARTY_SKILL_GAIN', 1, true) ~= nil)
  check('registered under pcall (no SkillProgression must not break Social)', so:find('I.SkillProgression.addSkillUsedHandler', 1, true) ~= nil
    and so:find('pcall(function()\n    if I.SkillProgression', 1, true) ~= nil)
  local ad = io.open('./openmw/files/data/scripts/mp/admin.lua'):read('*a')
  check('AdminGive shows the reward note when the server sends one', ad:find('data.note', 1, true) ~= nil)
end
-- ============================== OT3-99: nameplates (executed unit: scripts/mp/nameplates.lua)
print('nameplates.lua -- selection, label, pooling, toggle')
do
  package.loaded['scripts.mp.nameplates'] = nil
  local np = dofile('./openmw/files/data/scripts/mp/nameplates.lua')
  check('label is the name alone without a title', np.label('Ann', nil) == 'Ann' and np.label('Ann', '') == 'Ann')
  check('label puts the rank title under the name', np.label('Ann', 'Knight') == 'Ann\nKnight')
  local plates = {}
  for i = 1, 30 do plates[#plates + 1] = { id = i, name = 'p' .. i, pos = { x = i * 100, y = 0, z = 0 } } end
  plates[#plates + 1] = { id = 99, name = 'far', pos = { x = 99999, y = 0, z = 0 } }
  local sel = np.select(plates, { x = 0, y = 0, z = 0 })
  check('at most 20 plates, nearest first', #sel == 20 and sel[1].id == 1 and sel[20].id == 20)
  check('nothing beyond MAX_DIST', (function() for _, p in ipairs(sel) do if p.id == 99 then return false end end return true end)())
  local created, shown, hidden = 0, 0, 0
  local function env(visible)
    return {
      cameraPos = function() return { x = 0, y = 0, z = 0 } end,
      posOf = function(o) return o.pos end,
      project = function(x, y, z) if visible then return x, y end return nil end,
      create = function() created = created + 1
        return { show = function() shown = shown + 1 end, hide = function() hidden = hidden + 1 end, destroy = function() end } end,
    }
  end
  local pl = np.new(env(true))
  local list = {}
  for i = 1, 25 do list[i] = { id = i, name = 'p' .. i, title = 'T', obj = { pos = { x = i * 50, y = 0, z = 0 } } } end
  pl.setPlates(list)
  check('no work between refreshes (rate limit)', pl.update(0.01) == 0 and created == 0)
  check('a refresh shows 20 plates', pl.update(0.2) == 20 and created == 20)
  pl.update(0.2)
  check('elements are pooled, never re-created', created == 20)
  pl.setEnabled(false)
  check('toggle off hides every plate and does no work', hidden >= 20 and pl.update(1) == 0)
  pl.setEnabled(true)
  pl.setPlates({ list[1] })
  pl.update(0.2)
  check('fewer bodies hide the spare elements', pl.update(0.2) == 1)
  local back = np.new(env(false))
  back.setPlates(list)
  check('a body behind the camera is not shown', back.update(0.2) == 0)
  -- OT3-278 finding 28: one plate with a nil id threw "table index is nil" and blanked them all.
  local bad = np.new(env(true))
  bad.setPlates({ { name = 'noid', obj = { pos = { x = 10, y = 0, z = 0 } } }, list[1], list[2] })
  local okB, nB = pcall(bad.update, 0.2)
  check('a plate with no id is skipped; the others still show', okB and nB == 2, tostring(nB))
  local pls = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  local cm = io.open('./openmw/files/data/CMakeLists.txt'):read('*a')
  check('plates is a page command (survives release)', (pls:match('local PAGE_COMMANDS = (%b{})') or ''):find('plates = true', 1, true) ~= nil)
  check('global resolves the rank name from game data and pushes MP_Nameplates',
    gl:find('core.factions.records[t.faction].ranks[t.rank].name', 1, true) ~= nil and gl:find("toPlayer('MP_Nameplates'", 1, true) ~= nil)
  check('nameplates.lua is installed by CMake', cm:find('scripts/mp/nameplates.lua', 1, true) ~= nil)
end
-- ============================== OT3-296: the party frame in the engine GUI (scripts/mp/partyui.lua)
print('partyui.lua -- rows, story tags, downed countdown, layout, setting, redraw on change')
do
  package.loaded['scripts.mp.partyui'] = nil
  local pu = require('scripts.mp.partyui')
  check('fraction: {cur, base} -> 0..1, clamped; bad pairs give nil',
    pu.fraction({ 50, 100 }) == 0.5 and pu.fraction({ 150, 100 }) == 1 and pu.fraction({ -5, 100 }) == 0
      and pu.fraction({ 1, 0 }) == nil and pu.fraction(nil) == nil and pu.fraction({ 'x', 1 }) == nil)
  check('near: same cell, or exteriors one cell apart (the page and the server agree), negative grids too',
    pu.near('Balmora', 'Balmora') and pu.near('3,4', '4,5') and not pu.near('3,4', '5,4') and pu.near('-1,-2', '0,-3')
      and not pu.near('Balmora', '3,4') and not pu.near(nil, '3,4') and not pu.near('', ''))
  check('headline: no party -> nothing; anchor -> "In your story"; viewing -> whose',
    pu.headline(nil) == nil and pu.headline({ inParty = false }) == nil
      and pu.headline({ inParty = true, youAnchor = true }) == 'In your story'
      and pu.headline({ inParty = true, viewing = 'party', anchorName = 'Bob' }) == "In Bob's story"
      and pu.headline({ inParty = true, viewing = 'party' }) == "In the party's story"
      and pu.headline({ inParty = true, viewing = 'own', anchorName = 'Bob' }) == 'In your own story'
      and pu.headline({ inParty = true, viewing = 'own' }) == nil)
  local members = {
    { acct = 'a1', name = 'Bob', playerId = 7, hp = { 30, 60 }, mp = { 10, 40 }, ft = { 80, 80 }, cell = '3,4', busy = true },
    { acct = 'a2', name = 'Cat', cell = '9,9' },
    { acct = 'a3', name = 'Dee' }, -- offline
    'junk',
  }
  local w = { inParty = true, viewing = 'party', anchorId = 'a1', anchorName = 'Bob' }
  local rows = pu.rows(members, { [7] = { bleedMs = 20000, paused = false, held = true, at = 100 } }, w, '3,4', 103)
  check('one row per member, junk skipped, server order', #rows == 3 and rows[1].name == 'Bob' and rows[3].name == 'Dee')
  local t1 = table.concat(rows[1].tags, ' ')
  check('busy, downed countdown (17 s after 3 s) with reviver, and the story marker',
    t1 == '(busy) DOWN 17 s, being revived <> story' and rows[1].down == true, t1)
  check('a member far from the anchor is "apart"', rows[2].tags[1] == 'apart' and #rows[2].tags == 1)
  check('an offline member says so and has no bars', rows[3].cell == 'offline' and rows[3].hp == nil and #rows[3].tags == 0)
  check('bars come from the {cur, base} pairs', rows[1].hp == 0.5 and rows[1].mp == 0.25 and rows[1].ft == 1)
  local paused = pu.rows(members, { [7] = { bleedMs = 20000, paused = true, at = 100 } }, nil, nil, 150)
  check('a paused bleed does not count down; no party world -> no story tags',
    table.concat(paused[1].tags, ' ') == '(busy) DOWN 20 s' and #paused[2].tags == 0)
  local mine = pu.rows(members, {}, { inParty = true, youAnchor = true, anchorId = 'me' }, '9,8', 0)
  check('we lead the story: distance is measured from our own cell', #mine[1].tags == 2 and mine[1].tags[2] == 'apart' and #mine[2].tags == 0)
  local long = pu.rows({ { name = string.rep('x', 40) } }, {}, nil, nil, 0)
  check('a long name is cut to NAME_MAX', #long[1].name == pu.NAME_MAX)
  check('layout: no rows -> nothing', pu.layout({}, 'x') == nil and pu.layout(nil) == nil)
  local lay = pu.layout(rows, "In Bob's story")
  local kinds, bars = {}, 0
  for _, q in ipairs(lay.prims) do kinds[#kinds + 1] = q.kind; if q.kind == 'bar' then bars = bars + 1 end end
  check('layout: headline, then name + cell per row, three bars for the online member only',
    lay.prims[1].style == 'head' and lay.prims[2].style == 'down' and bars == 3 and #lay.prims == 1 + 2 + 3 + 2 + 2, table.concat(kinds, ','))
  local inside, lastY = true, -1
  for _, q in ipairs(lay.prims) do
    if q.y < lastY or q.x < 0 or q.y < 0 or q.y > lay.h or (q.w and q.x + q.w > lay.w) then inside = false end
    lastY = q.y
  end
  check('layout: everything inside the frame, top to bottom', inside and lay.w == pu.W)
  check('sig: changes with a bar, not with nothing', pu.sig(lay) == pu.sig(pu.layout(rows, "In Bob's story"))
    and pu.sig(lay) ~= pu.sig(pu.layout(pu.rows({ members[1] }, {}, nil, nil, 0), nil)) and pu.sig(nil) == '')
  -- The controller: off by default, draws only on change, hides on leave and when switched off.
  local t, renders, hides = 0, 0, 0
  local ui = pu.new({ now = function() return t end, cellKey = function() return '3,4' end,
    render = function() renders = renders + 1 end, hide = function() hides = hides + 1 end })
  ui.setMembers(members)
  check('off by default: no draw (the page frame stays the one players see)', ui.update(1) == nil and renders == 0)
  ui.setEnabled(true)
  check('on: the first update draws', ui.update(0) ~= nil and renders == 1)
  check('rate limited, and no redraw when nothing changed', ui.update(0.1) == nil and ui.update(0.5) ~= nil and renders == 1)
  ui.setDowned({ { id = 7, bleedMs = 10000, paused = false }, { name = 'noid' } })
  ui.update(0)
  check('a member going down redraws', renders == 2)
  t = t + 1.2
  ui.update(0.5)
  check('the countdown ticks the frame (10 s -> 9 s)', renders == 3)
  ui.setMembers({})
  ui.update(0)
  check('left the party: hidden', hides == 1 and renders == 3)
  ui.setMembers(members)
  ui.update(0)
  ui.setEnabled(false)
  check('switched off: hidden, no more work', hides == 2 and ui.update(5) == nil and renders == 4)
  ui.setEnabled(false)
  check('switching off twice hides once', hides == 2)
  -- Wiring: the same state the page reads feeds it; a page command switches it; CMake ships it.
  local pls = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local cm = io.open('./openmw/files/data/CMakeLists.txt'):read('*a')
  local html = io.open('./play/index.html'):read('*a')
  check('hud is a page command (survives release)', (pls:match('local PAGE_COMMANDS = (%b{})') or ''):find('hud = true', 1, true) ~= nil)
  check('player.lua feeds members, downed and party world, and steps the frame',
    pls:find('partyUi.setMembers(type(data) == \'table\' and data.members or {})', 1, true) ~= nil
      and pls:find('partyUi.setDowned(downedUi.others)', 1, true) ~= nil
      and pls:find('partyUi.setWorld(pwState)', 1, true) ~= nil
      and pls:find("step('partyUi'", 1, true) ~= nil
      and pls:find("cmd:match('^hud:(%a+):(%a+)$')", 1, true) ~= nil
      and pls:find('partyUi.setEnabled(hudWhat, hudOn == \'on\')', 1, true) ~= nil)
  check('no engine UI on the sim peer', pls:find('if not penv and not mp.isSystem() then', 1, true) ~= nil)
  check('partyui.lua is installed by CMake', cm:find('scripts/mp/partyui.lua', 1, true) ~= nil)
  check('the page sends its saved choice and keeps its frame for screen readers',
    html:find("cmd('hud:' + what + ':' + (on ? 'on' : 'off'))", 1, true) ~= nil
      and html:find("applyHud('party', true); applyHud('compass', true);", 1, true) ~= nil
      and html:find('body.omw-hud-party #omw-party.on, body.omw-hud-compass #omw-compass.on{', 1, true) ~= nil)
  package.loaded['scripts.mp.partyui'] = nil
end
print('partyui.lua -- the compass strip: bearing, edge pins, downed pings, redraw on move (OT3-296)')
do
  package.loaded['scripts.mp.partyui'] = nil
  local pu = require('scripts.mp.partyui')
  local function near(a, b) return math.abs(a - b) < 1e-6 end
  local me = { x = 0, y = 0, yaw = 0 }
  local r, d = pu.bearing(me, { x = 0, y = 700 }, 0)
  check('bearing: dead ahead is 0, 700 units is 10 m', near(r, 0) and d == 10)
  r = pu.bearing(me, { x = 700, y = 0 }, 0)
  check('bearing: +X is to the right (+pi/2)', near(r, math.pi / 2))
  r = pu.bearing(me, { x = 700, y = 0 }, math.pi / 2)
  check('bearing: turning to face it brings it ahead', near(r, 0))
  r = pu.bearing(me, { x = 0, y = -700 }, 0.1)
  check('bearing: wraps into -pi..pi', r >= -math.pi and r <= math.pi)
  local f, e = pu.slot(0)
  check('slot: ahead is the centre, no arrow', near(f, 0.5) and e == '')
  f, e = pu.slot(math.pi / 2)
  check('slot: 90 degrees right is the right end', near(f, 0.96) and e == '')
  f, e = pu.slot(-3)
  check('slot: behind-left pins left with an arrow', near(f, 0.04) and e == '<')
  f, e = pu.slot(3)
  check('slot: behind-right pins right with an arrow', near(f, 0.96) and e == '>')
  local members = {
    { name = 'Bobbington', playerId = 7, cell = '3,4', x = 0, y = 700 },
    { name = 'Cat', playerId = 8, cell = 'Balmora', x = 0, y = 700 },
    { name = 'Dee', playerId = 9, cell = '3,4', x = 700, y = 0 },
    { name = 'Eve' }, -- offline
  }
  local m = pu.marks(members, {}, me, '3,4', 0)
  check('marks: members in our cell only, name cut to six letters',
    #m == 2 and m[1].text == 'Bobbin 10m' and m[2].text == 'Dee 10m' and not m[1].down, tostring(#m))
  check('marks: nothing without our position', #pu.marks(members, {}, {}, '3,4', 0) == 0 and #pu.marks(nil, {}, me, '3,4', 0) == 0)
  local dn = { [8] = { x = 1400, y = 0, cellKey = '5,5', helpAt = 98 }, [9] = { x = 0, y = 0, cellKey = 'Vivec' } }
  m = pu.marks(members, dn, me, '3,4', 100)
  local byText = {}
  for _, k in ipairs(m) do byText[k.text] = k end
  check('a downed member is marked from where they fell, across exteriors, with the help flag',
    byText['+ Cat 20m'] and byText['+ Cat 20m'].down and byText['+ Cat 20m'].help, table.concat((function() local t = {} for k in pairs(byText) do t[#t + 1] = k end return t end)(), ';'))
  check('a downed member in an interior we are not in: no mark, and no standing mark either',
    #m == 2 and byText['Bobbin 10m'] ~= nil)
  m = pu.marks(members, { [8] = { x = 0, y = 70, cellKey = '5,5', helpAt = 90 } }, me, '3,4', 100)
  check('the help flag lasts HELP_S', m[2].help == false)
  -- The controller: off by default, redraws only when a mark moves or changes, hides when alone.
  local t, pose, draws, hides = 0, { x = 0, y = 0, yaw = 0 }, 0, 0
  local c = pu.newCompass({ now = function() return t end, cellKey = function() return '3,4' end, pose = function() return pose end,
    renderCompass = function() draws = draws + 1 end, hideCompass = function() hides = hides + 1 end })
  c.setMembers(members)
  check('compass off by default', c.update(1) == nil and draws == 0)
  c.setEnabled(true)
  check('on: draws', c.update(0) ~= nil and draws == 1)
  c.update(0.2)
  check('no move, no redraw', draws == 1)
  pose.yaw = 0.3
  c.update(0.2)
  check('turning moves the marks: redraw', draws == 2)
  pose = nil
  c.update(0.2)
  check('no pose: the strip stays (empty), drawn once more', draws == 3)
  c.setMembers({})
  c.update(0)
  check('alone: hidden', hides == 1)
  c.setMembers(members); c.update(0); c.setEnabled(false)
  check('switched off: hidden, no work', hides == 2 and c.update(1) == nil)
  -- The pair player.lua holds: one feed, a switch apiece.
  local renders, cdraws = 0, 0
  local hud = pu.newHud({ now = function() return 0 end, cellKey = function() return '3,4' end, pose = function() return me end,
    render = function() renders = renders + 1 end, hide = function() end,
    renderCompass = function() cdraws = cdraws + 1 end, hideCompass = function() end })
  hud.setMembers(members)
  check('hud: both off by default', hud.active() == false)
  check('hud: an unknown piece is refused', hud.setEnabled('revive', true) == false and hud.active() == false)
  check('hud: compass alone', hud.setEnabled('compass', true) and hud.active())
  hud.update(1)
  check('hud: only the switched piece draws', cdraws == 1 and renders == 0)
  hud.setEnabled('party', true); hud.update(1)
  check('hud: then the frame too', renders == 1)
  package.loaded['scripts.mp.partyui'] = nil
end
-- OT3-278 (presence F1-F4): stealth, per-frame position, occlusion and party cues on plates.
print('nameplates.lua -- stealth, per-frame position, occlusion, party (OT3-278)')
do
  package.loaded['scripts.mp.nameplates'] = nil
  local np = dofile('./openmw/files/data/scripts/mp/nameplates.lua')
  check('stealth: invisibility hides a stranger, dims a party member', np.stealthAlpha({ invis = 1 }, false, 10) == 0 and np.stealthAlpha({ invis = 1 }, true, 10) == np.PARTY_STEALTH_ALPHA)
  check('stealth: chameleon >= CHAM_HIDE hides; below it fades with the body',
    np.stealthAlpha({ cham = 80 }, false, 10) == 0 and math.abs(np.stealthAlpha({ cham = 40 }, false, 10) - 0.6) < 1e-6 and np.stealthAlpha({ cham = 70 }, false, 10) >= 0.25)
  check('stealth: sneaking hides beyond SNEAK_DIST for strangers only',
    np.stealthAlpha({ sneak = true }, false, 400) == 1 and np.stealthAlpha({ sneak = true }, false, 900) == 0 and np.stealthAlpha({ sneak = true }, true, 900) == 1)
  check('stealth: nothing known = a plain plate', np.stealthAlpha(nil, false, 3000) == 1)

  local t, rays, projects = 0, 0, 0
  local blocked, fx = {}, {}
  local els = {}
  local function env()
    return { now = function() return t end, cameraPos = function() return { x = 0, y = 0, z = 0 } end,
      posOf = function(o) return o.pos end,
      project = function(x, y, z) projects = projects + 1; return x, y end,
      stealthOf = function(o) return fx[o.id] end,
      occluded = function(cam, pos) rays = rays + 1; return blocked[math.floor(pos.x)] == true end,
      create = function()
        local e = { shows = 0 }
        e.show = function(txt, x, y, style, alpha) e.shows = e.shows + 1; e.txt, e.x, e.style, e.alpha, e.vis = txt, x, style, alpha, true end
        e.hide = function() e.vis = false end
        e.destroy = function() end
        els[#els + 1] = e
        return e
      end }
  end
  local function vis() local o = {} for _, e in ipairs(els) do if e.vis then o[#o + 1] = e end end return o end
  local pl = np.new(env())
  local ann = { id = 1, pos = { x = 100, y = 0, z = 0 } }
  local bob = { id = 2, pos = { x = 200, y = 0, z = 0 } }
  pl.setPlates({ { id = 1, name = 'Ann', obj = ann }, { id = 2, name = 'Bob', obj = bob } })
  pl.update(0.2)
  check('two plain plates', #vis() == 2)
  fx[1] = { invis = 1, cham = 0 }
  t = t + 0.2; pl.update(0.2); t = t + 0.2; pl.update(0.2)
  check('an invisible stranger loses the plate (read from the mirrored effect)', #vis() == 1 and vis()[1].txt == 'Bob')
  pl.setParty({ [1] = { hp = { 30, 60 }, busy = true } })
  t = t + 0.2; pl.update(0.2); t = t + 0.2; pl.update(0.2)
  local a; for _, e in ipairs(vis()) do if e.txt:find('^Ann') then a = e end end
  check('a party member who is invisible keeps a dimmed, party-coloured plate with bar and busy mark',
    a and a.style == 'party' and math.abs(a.alpha - np.PARTY_STEALTH_ALPHA) < 1e-6 and a.txt == 'Ann\n[||||....] (busy)', a and (a.txt .. ' ' .. tostring(a.alpha)))
  fx[1] = nil; pl.setParty({})
  pl.setPlates({ { id = 1, name = 'Ann', obj = ann, sneak = true }, { id = 2, name = 'Bob', obj = bob } })
  t = t + 0.2; pl.update(0.2)
  check('sneaking within SNEAK_DIST keeps the plate', #vis() == 2)
  ann.pos = { x = 900, y = 0, z = 0 }
  t = t + 0.2; pl.update(0.2); t = t + 0.2; pl.update(0.2)
  check('sneaking beyond it hides the plate', #vis() == 1 and vis()[1].txt == 'Bob')
  pl.setPlates({ { id = 1, name = 'Ann', obj = ann }, { id = 2, name = 'Bob', obj = bob } })
  t = t + 0.2; pl.update(0.2); t = t + 0.5; pl.update(0.5)

  -- F3: per-frame position between the 10 Hz refreshes
  local b; for _, e in ipairs(vis()) do if e.txt == 'Bob' then b = e end end
  bob.pos = { x = 230, y = 0, z = 0 }
  t = t + 0.016; pl.update(0.016)
  check('a plate follows its body every frame, not at 10 Hz', b and b.x == 230, b and tostring(b.x))
  local before = b.shows
  t = t + 0.016; pl.update(0.016)
  check('a plate that did not move is not touched', b.shows == before)

  -- F2: occlusion, faded, throttled
  blocked[230] = true
  for _ = 1, 30 do t = t + 0.016; pl.update(0.016) end
  check('a plate behind a wall fades out', b.vis == false, tostring(b.alpha))
  blocked[230] = nil
  t = t + 0.3; pl.update(0.016)
  check('...and fades back in, not popping (partial alpha first)', b.vis and b.alpha < 1, tostring(b.alpha))

  -- cost with 30 plates: <= MAX_PLATES projections and <= OCC_PER_FRAME rays a frame
  local list = {}
  for i = 1, 30 do list[i] = { id = 100 + i, name = 'p' .. i, obj = { id = 100 + i, pos = { x = 50 + i * 10, y = 0, z = 0 } } } end
  local pl2 = np.new(env())
  pl2.setPlates(list)
  pl2.update(0.2)
  projects, rays = 0, 0
  local frames = 60
  for _ = 1, frames do t = t + 0.016; pl2.update(0.016) end
  check('30 bodies: 20 plates, <= 20 projections and <= 2 rays a frame',
    projects <= 20 * frames and rays <= 2 * frames and pl2.update(0) == 20, projects .. ' projections, ' .. rays .. ' rays')

  check('hpBar draws the party member health', np.hpBar({ 60, 60 }) == '[||||||||]' and np.hpBar({ 0, 60 }) == '[........]' and np.hpBar(nil) == nil)
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('global.lua hands the sneak posture bit to the plates', gl:find('sneak = sneak or nil, level = tr.level, friend = tr.friend }', 1, true) ~= nil)
  local pls = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  check('player.lua feeds the party frame to the plates', pls:find('if plates then plates.setParty(m) end', 1, true) ~= nil)
  package.loaded['scripts.mp.nameplates'] = nil
end
-- OT3-504 (presence #4): level and friend cue on the plate, as the server sent them for this viewer.
print('nameplates.lua -- level and friend cue (OT3-504)')
do
  package.loaded['scripts.mp.nameplates'] = nil
  local np = dofile('./openmw/files/data/scripts/mp/nameplates.lua')
  check('nameLine: plain, with level, with friend cue, junk level ignored',
    np.nameLine('Ann') == 'Ann' and np.nameLine('Ann', 12) == 'Ann - Lv 12' and np.nameLine('Ann', 12, true) == 'Ann - Lv 12 (friend)'
    and np.nameLine('Ann', nil, true) == 'Ann (friend)' and np.nameLine('Ann', 0) == 'Ann' and np.nameLine('Ann', 'x') == 'Ann')
  local els = {}
  local pl = np.new({ now = function() return 0 end, cameraPos = function() return { x = 0, y = 0, z = 0 } end,
    posOf = function(o) return o.pos end, project = function(x, y) return x, y end,
    create = function()
      local e = {}
      e.show = function(txt, x, y, style) e.txt, e.style, e.vis = txt, style, true end
      e.hide = function() e.vis = false end
      e.destroy = function() end
      els[#els + 1] = e
      return e
    end })
  pl.setPlates({ { id = 1, name = 'Ann', title = 'Apprentice', level = 7, friend = true, obj = { pos = { x = 100, y = 0, z = 0 } } },
    { id = 2, name = 'Bob', level = 3, obj = { pos = { x = 200, y = 0, z = 0 } } },
    { id = 3, name = 'Cid', obj = { pos = { x = 300, y = 0, z = 0 } } } })
  pl.setParty({ [2] = { hp = { 10, 10 } } })
  pl.update(0.2)
  local by = {}
  for _, e in ipairs(els) do if e.vis then by[e.txt:match('^(%a+)')] = e end end
  check('a friend: level, "(friend)", title kept, friend colour', by.Ann and by.Ann.txt == 'Ann - Lv 7 (friend)\nApprentice' and by.Ann.style == 'friend', by.Ann and by.Ann.txt)
  check('a party member: level, bar, party colour wins', by.Bob and by.Bob.txt == 'Bob - Lv 3\n[||||||||]' and by.Bob.style == 'party', by.Bob and by.Bob.txt)
  check('a stranger the server sent nothing for: name only', by.Cid and by.Cid.txt == 'Cid' and by.Cid.style == 'plate')
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('global.lua keeps a level/friend-only PlayerTitles row (no faction needed)',
    gl:find("if type(row) == 'table' and type(row.id) == 'number' then", 1, true) ~= nil and gl:find("friend = row.friend == true or nil", 1, true) ~= nil)
  check('global.lua re-sends the plates when a level or friend cue changes', gl:find("tostring(tr.level) .. (tr.friend and ':f' or '')", 1, true) ~= nil)
  package.loaded['scripts.mp.nameplates'] = nil
end
-- OT3-450: chat bubbles over the speaker's plate.
print('nameplates.lua -- chat bubbles (OT3-450)')
do
  package.loaded['scripts.mp.nameplates'] = nil
  local np = dofile('./openmw/files/data/scripts/mp/nameplates.lua')
  check('bubble: quoted, whitespace collapsed', np.bubbleText('  hello   there ') == '"hello there"')
  check('bubble: an emote reads as an action', np.bubbleText('waves', true) == '*waves*')
  check('bubble: blank is nothing', np.bubbleText('   ') == nil)
  local long = np.bubbleText(string.rep('word ', 40))
  local maxLine = 0
  for l in long:gmatch('[^\n]+') do maxLine = math.max(maxLine, #l) end
  check('bubble: long text is cut at a word with ... and wrapped', #long <= np.BUBBLE_MAX + 2 + 4 and long:find('...', 1, true) ~= nil and maxLine <= np.BUBBLE_WRAP + 1, long)
  local tok = np.bubbleText(string.rep('x', 70))
  check('bubble: one long token is split into wrap-wide lines', tok == '"' .. string.rep('x', 32) .. '\n' .. string.rep('x', 32) .. '\n' .. 'xxxxxx"', tok)
  local acc = string.rep('\195\169', 20) -- 20 x e-acute (2 bytes each)
  check('cut never splits a UTF-8 character', np.cut(acc, 5) == string.rep('\195\169', 2) and np.cut('abc', 5) == 'abc')
  check('bubbleFor: no whisper, no server notice, needs a speaker id',
    np.bubbleFor({ channel = 'whisper', fromId = 1, text = 'x' }) == nil and np.bubbleFor({ channel = 'server', fromId = 1, text = 'x' }) == nil
    and np.bubbleFor({ channel = 'world', text = 'x' }) == nil and np.bubbleFor({ channel = 'world', fromId = 1, text = 'x' }) == '"x"'
    and np.bubbleFor({ channel = 'party', fromId = 1, text = 'x' }) == '"x"')

  local t = 0
  local els = {}
  local pl = np.new({ now = function() return t end, cameraPos = function() return { x = 0, y = 0, z = 0 } end,
    posOf = function(o) return o.pos end, project = function(x, y) return x, y end,
    create = function()
      local e = {}
      e.show = function(txt) e.txt, e.vis = txt, true end
      e.hide = function() e.vis = false end
      e.destroy = function() end
      els[#els + 1] = e
      return e
    end })
  pl.setPlates({ { id = 7, name = 'Ann', title = 'Knight', obj = { pos = { x = 100, y = 0, z = 0 } } } })
  pl.update(0.2)
  check('plain plate first', els[1] and els[1].txt == 'Ann\nKnight')
  pl.say({ channel = 'world', fromId = 7, text = 'hi all' })
  t = t + 0.016; pl.update(0.016)
  check('a line shows over the plate at once', els[1].txt == '"hi all"\nAnn\nKnight', els[1].txt)
  pl.say({ channel = 'world', fromId = 99, text = 'not here' })
  t = t + 0.2; pl.update(0.2)
  check('a speaker with no plate in view changes nothing', els[1].txt == '"hi all"\nAnn\nKnight')
  t = t + np.BUBBLE_S; pl.update(0.2)
  check('the bubble is gone after BUBBLE_S', els[1].txt == 'Ann\nKnight', els[1].txt)
  check('expired bubbles are dropped', next(pl.bubbles) == nil)
  local pls = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  check('player.lua hands every received chat line to the plates', pls:find('if plates and type(data) == \'table\' then pcall(plates.say, data) end', 1, true) ~= nil)
  package.loaded['scripts.mp.nameplates'] = nil
end
print('global.lua -- a viewer holds a body until its look is known (OT3-278)')
do
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  local body = gl:match('local function spawnPuppet%(id, pose%)(.-)\nend\n') or ''
  local wait = body:find('remoteIdentity[id].waitSince < 2.5 then return end', 1, true)
  local create = body:find('world.createObject(recordId)', 1, true)
  check('spawnPuppet waits (viewer only, bounded) for PlayerAppearance before creating the body',
    wait ~= nil and create ~= nil and wait < create and body:find('if not mp.isSystem() and not (remoteIdentity[id] and remoteIdentity[id].appearance) then', 1, true) ~= nil)
end
print('drift.lua -- puppet drift telemetry (OT3-278)')
do
  package.loaded['scripts.mp.drift'] = nil
  local D = dofile('./openmw/files/data/scripts/mp/drift.lua')
  local s = D.new(0)
  for i = 1, 300 do D.sample(s, i * 0.033, i % 100, 0.1) end -- ~10 s of frames at 30 fps
  check('sampled at SAMPLE_HZ, not per frame', #s.samples <= D.SAMPLE_HZ * D.WINDOW_S + 1, tostring(#s.samples))
  D.noteLate(s); D.noteLate(s); D.noteReset(s)
  check('no summary before the window ends', D.flush(s, 5) == nil)
  local sum = D.flush(s, 10.5)
  check('a window summary: quantiles, delay, late, resets', sum and sum.n > 0 and sum.p50 <= sum.p95 and sum.p95 <= sum.max and sum.delayMs == 100 and sum.late == 2 and sum.resets == 1)
  check('the window restarts', #s.samples == 0 and s.late == 0)
  local line = D.merge({ { samples = { 1, 2, 3, 100 }, delayMs = 100, late = 1, resets = 0 }, { samples = { 4 }, delayMs = 200, late = 2, resets = 1 } })
  check('merged line for the page', line == 'p50=3 p95=100 max=100 n=5 delayMs=150 late=3 resets=1 puppets=2', line)
  local pu = io.open('./openmw/files/data/scripts/mp/puppet.lua'):read('*a')
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  local cm = io.open('./openmw/files/data/CMakeLists.txt'):read('*a')
  check('puppet.lua samples player puppets and sends the summary; global merges it into puppetDrift',
    pu:find("core.sendGlobalEvent('mpPuppetDrift'", 1, true) ~= nil and gl:find("pcall(mp.set, 'puppetDrift', D.merge(list))", 1, true) ~= nil
    and cm:find('scripts/mp/drift.lua', 1, true) ~= nil)
end
print('actors.lua -- combat voice gate (OT3-278)')
do
  package.loaded['scripts.mp.actors'] = nil
  stubs.install({})
  local ok, A = pcall(require, 'scripts.mp.actors')
  if ok and A.mayRollVoice then
    local a, b = { id = 'a' }, { id = 'b' }
    check('no relayed voice yet: every viewer rolls (today\'s behaviour)', A.mayRollVoice(a, 0) and A.mayRollVoice(b, 0))
    A.noteRelayedVoice(a, 100)
    check('a relayed combat voice switches this client to the relay: no own roll, no double', not A.mayRollVoice(a, 101) and not A.mayRollVoice(b, 101) and not A.mayRollVoice(a, 200))
  else
    check('actors.lua loads under the stubs', false, tostring(A))
  end
  package.loaded['scripts.mp.actors'] = nil
end

-- OT3-278: present but not looking -- the busy claim and the marks others see.
print('nameplates.lua / player.lua / global.lua -- busy marks, renewed busy claim, loading claim (OT3-278)')
do
  package.loaded['scripts.mp.nameplates'] = nil
  local np = dofile('./openmw/files/data/scripts/mp/nameplates.lua')
  local st = np.mergeStatus({ [3] = 'Downed' }, { { id = 1, mark = 'busy' }, { id = 2, mark = 'away' }, { id = 3, mark = 'afk' }, { id = 4, mark = 'bogus' } })
  check('a window shows ..., a hidden tab (away), a downed status wins over a mark', st[1] == '...' and st[2] == '(away)' and st[3] == 'Downed' and st[4] == nil)
  check('an empty mark set clears the marks', next(np.mergeStatus({}, {})) == nil and next(np.mergeStatus(nil, nil)) == nil)
  check('label draws the mark under the name', np.label('Ann', 'Knight', st[1]) == 'Ann\n...')
  local pls = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('every UI mode (incl. inventory, map, journal, books, button boxes) is busy: no mode list', pls:find('BUSY_MODES', 1, true) == nil
    and pls:find("local busyNow = mode ~= 'none'", 1, true) ~= nil)
  check('the claim is renewed while it lasts', pls:find('busyNow and t - uiBusySentAt >= BUSY_RENEW_S', 1, true) ~= nil)
  check('the door announces the load before the main loop blocks', (gl:match('local function signalCellLoad%(%).-\nend') or ''):find("kind = 'loading'", 1, true) ~= nil)
  local umc = pls:match('UiModeChanged = function%(data%)(.-)\n        end,') or ''
  local holdAt, lockAt = umc:find('if pageHold and', 1, true), umc:find("mpDialogueClosed", 1, true)
  check('a page overlay over a dialogue/barter does not release the lock or the session', holdAt ~= nil and lockAt ~= nil and holdAt < lockAt
    and pls:find("if ui_mode == 'on' then pageHold = true", 1, true) ~= nil)
  local rst = pls:match('MP_SessionReset = function%(%)(.-)\n        end,') or ''
  check('session reset: windows closed, hold/busy/controls released, trade card and party frame cleared',
    rst:find('I.UI.setMode()', 1, true) and rst:find('pageHold, uiBusy', 1, true) and rst:find('self.controls.movement', 1, true)
    and rst:find("mp.set('trade'", 1, true) and rst:find("mp.set('partyFrame', '[]')", 1, true) and rst:find("mp.set('sessionReset'", 1, true))
  local leave = gl:match("if state ~= 'Joined' then(.-)\n        end\n    end") or ''
  check('leaving Joined sends the reset after the module resets', leave:find("toPlayer('MP_SessionReset'", 1, true) ~= nil
    and leave:find('quests.reset()', 1, true) ~= nil)
  -- OT3-546: ghost gids are per server process; the old session's ghosts go with it.
  check('leaving Joined drops the ghosts before the reset is sent', (leave:find("pcall(require('scripts.mp.ghosts').reset)", 1, true) or math.huge)
    < (leave:find("toPlayer('MP_SessionReset'", 1, true) or 0))
  check('item windows close while dead/downed/paralysed; a page overlay hold is spared',
    pls:find('if cannotHandleItems() then pcall(function() I.UI.removeMode(mode) end) end', 1, true) ~= nil
    and pls:find("if mode == 'Interface' and pageHold then return end", 1, true) ~= nil
    and pls:find("guard.step('movementTick.deadGuardTick', deadGuardTick) -- OT3-278", 1, true) ~= nil and (pls:match('local ITEM_MODES = (%b{})') or ''):find('Barter = true', 1, true) ~= nil)
  check('marks reach the player script; the peer ignores them', gl:find("toPlayer('MP_PlayerBusyMarks'", 1, true) ~= nil and pls:find('MP_PlayerBusyMarks = function', 1, true) ~= nil)
end
-- OT3-72 / OT3-138: script AddItem/RemoveItem on NPCs and containers reaches the server ledger.
print('objects.lua / global.lua -- script item ops on non-player refs (OT3-72, OT3-138)')
do
  local ob = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  local cx = io.open('./openmw/apps/openmw/mwscript/containerextensions.cpp'):read('*a')
  local cs = io.open('./openmw/apps/openmw/mwworld/containerstore.cpp'):read('*a')
  check('AddItem and RemoveItem set the script-op scope the transaction hook reads',
    select(2, cx:gsub('ScriptItemOpScope scriptOp', '')) == 2 and cs:find('count, true, gScriptItemOp)', 1, true) ~= nil
    and cs:find('count - toRemove, false, gScriptItemOp)', 1, true) ~= nil)
  check('global.lua routes _onItemTransferred (script=true only) to objects',
    gl:find('_onItemTransferred = function(container, recordId, count, added, script, scriptId)', 1, true) ~= nil
    and gl:find('objects.onItemTransferred', 1, true) ~= nil)
  check('the handler only queues; the flush runs from objects.tick a delay later (OT3-138)',
    ob:find('SCRIPT_OP_DELAY', 1, true) ~= nil and ob:find('objects.flushScriptItemOps(now)', 1, true) ~= nil)
  check('known state -> put/take with the netted delta; unknown -> one once-only first read',
    ob:find("delta > 0 and 'put' or 'take'", 1, true) ~= nil and ob:find('once = true', 1, true) ~= nil)
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  env = stubs.install({})
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return '0,0' end,
    noticeFn = function() end })
  local npc = { id = 'npc1', recordId = 'fargoth', isValid = function() return true end }
  local before = #env.calls.events
  objects.onItemTransferred(npc, 'ring_keening', 1, true, false) -- engine's own move: ignored
  objects.onItemTransferred(npc, 'ring_keening', 1, true, true)
  objects.onItemTransferred(npc, 'ring_keening', 1, false, true) -- same frame: nets to zero
  objects.flushScriptItemOps(math.huge)
  check('an add then a remove in one frame, and engine-made moves, report nothing', #env.calls.events == before)
end
-- OT3-75: script placements are placements, not player drops.
print('objects.lua -- PlaceItem is reported as a placement (OT3-75)')
do
  local ob = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  local fn = ob:match('function objects%.onItemActive%(item%)(.-)\nend') or ''
  local at = fn:find('mp.takeScriptPlaced', 1, true)
  local drop = fn:find('requestSpawn(item, nil, nil, true)', 1, true)
  check('onItemActive asks the engine whether a script placed it, before the player-drop path',
    at ~= nil and drop ~= nil and at < drop)
  check('a script-placed item is requested with fromInventory=false',
    (fn:match('takeScriptPlaced(.-)return') or ''):find('requestSpawn(item, nil, nil, false)', 1, true) ~= nil)
  local lb = io.open('./openmw/apps/openmw/mwmp/luabindings.cpp'):read('*a')
  local tx = io.open('./openmw/apps/openmw/mwscript/transformationextensions.cpp'):read('*a')
  check('PlaceItem, PlaceItemCell and PlaceAt mark their object; the binding exists',
    select(2, tx:gsub('markScriptPlaced', '')) == 3 and lb:find('api["takeScriptPlaced"]', 1, true) ~= nil)
end
-- OT3-105 C++ half, narrowed by OT3-535 decision 4: the engine's avatar-busy switch is a revive's
-- protection only; a player's menu (the server's busy) never reaches the peer's AI.
print('global.lua / actors.cpp -- a protected avatar is not picked as a fresh combat target; busy is social only (OT3-105, OT3-535 d4)')
do
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  local ac = io.open('./openmw/apps/openmw/mwmechanics/actors.cpp'):read('*a')
  local pp = io.open('./openmw/apps/openmw/mwmp/puppets.cpp'):read('*a')
  local lb = io.open('./openmw/apps/openmw/mwmp/luabindings.cpp'):read('*a')
  check('MP_PlayerBusy never reaches the engine (busy is social only)', gl:find('MP_PlayerBusy = function() end,', 1, true) ~= nil
    and gl:find('setAvatarBusy', 1, true) == nil and gl:find('busyPlayers', 1, true) == nil
    and lb:find('api["setAvatarBusy"]', 1, true) ~= nil)
  local i = ac:find('MWMP::isAvatarBusy(other', 1, true)
  local j = ac:find('engageCombat(actor.getPtr(), other, cachedAllies', 1, true)
  check('engageCombat is skipped for a busy avatar', i ~= nil and j ~= nil and i < j)
  check('the busy mark goes with the avatar', (pp:match('void setAvatar%\(.-\n    }') or ''):find('busyAvatars().erase(ref)', 1, true) ~= nil)
end
-- OT3-88: the server's difficulty wins over the local slider, client and peer alike.
print('net.lua / difficultyscaling.cpp -- the server difficulty is enforced (OT3-88)')
do
  local nl = io.open('./openmw/files/data/scripts/mp/net.lua'):read('*a')
  local lb = io.open('./openmw/apps/openmw/mwmp/luabindings.cpp'):read('*a')
  local ds = io.open('./openmw/apps/openmw/mwmechanics/difficultyscaling.cpp'):read('*a')
  local fn = nl:match('dispatch%.SessionWelcome = function%(msg%)(.-)\nend') or ''
  check('SessionWelcome hands flags.difficulty to the engine',
    fn:find('pcall(mp.setDifficulty, net.flags.difficulty)', 1, true) ~= nil and lb:find('api["setDifficulty"]', 1, true) ~= nil)
  check('scaleDamage reads the server value before the slider',
    ds:find('MWMP::effectiveDifficulty(Settings::game().mDifficulty)', 1, true) ~= nil)
end
-- OT3-212: dynamic view distance. The controller is pure; feed it frames.
print('viewdistctl.lua -- view distance follows frame time, capped by the tier (OT3-212)')
do
  package.loaded['scripts.mp.viewdistctl'] = nil
  local ctl = require('scripts.mp.viewdistctl')
  -- run `secs` of frames of length dt; returns the distances applied, in order
  local function run(s, dt, secs, ceiling)
    local out = {}
    for _ = 1, math.floor(secs / dt + 0.5) do
      local v = ctl.update(s, dt, ceiling)
      if v then out[#out + 1] = v end
    end
    return out
  end
  local C = 16384
  check('floor is half the ceiling, at least 4096, never above it',
    ctl.floorOf(16384) == 8192 and ctl.floorOf(8192) == 4096 and ctl.floorOf(3000) == 3000)

  -- Smooth 60 fps at the ceiling: nothing changes, ever.
  local s = ctl.new(C)
  check('steady fast frames at the ceiling change nothing', #run(s, 1 / 60, 60, C) == 0 and s.vd == C)

  -- Long frames whose cost scales with distance: it steps down and settles, not to the floor.
  s = ctl.new(C)
  local applied = {}
  for _ = 1, 60 * 60 do
    local dt = 1 / 60 + (s.vd - 8192) / 8192 * 0.012 -- 16384 -> ~28.7 ms, 12288 -> ~22.7, 10240 -> ~19.7
    local v = ctl.update(s, dt, C)
    if v then applied[#applied + 1] = v end
  end
  check('slow frames lower the distance', s.vd < C, 'vd=' .. s.vd)
  check('...and stop once frames are inside the band, above the floor', s.vd > 8192, 'vd=' .. s.vd)
  local reversals = 0
  for i = 3, #applied do
    if (applied[i] - applied[i - 1]) * (applied[i - 1] - applied[i - 2]) < 0 then reversals = reversals + 1 end
  end
  check('no pumping: at most one change of direction in a minute', reversals <= 1, 'reversals=' .. reversals .. ' steps=' .. #applied)
  local gap = math.huge
  for i = 2, #applied do gap = math.min(gap, math.abs(applied[i] - applied[i - 1])) end
  check('steps are bounded', #applied < 2 or gap <= ctl.STEP_DOWN)

  -- Headroom brings it back up, in small steps, to the ceiling and no further.
  local ups = run(s, 1 / 60, 120, C)
  check('headroom raises it back to the ceiling', s.vd == C, 'vd=' .. s.vd)
  local okUp = true
  for i = 2, #ups do if ups[i] - ups[i - 1] > ctl.STEP_UP then okUp = false end end
  check('...in steps of at most STEP_UP', okUp)

  -- Never below the floor, however slow.
  s = ctl.new(C)
  run(s, 1 / 15, 120, C)
  check('never under the floor', s.vd >= ctl.floorOf(C), 'vd=' .. s.vd)

  -- DFPSO's failure mode: frames slow for some other reason. Lowering buys nothing, so it goes back.
  s = ctl.new(C)
  local seen = run(s, 1 / 30, 8, C)
  check('a futile lowering is undone', #seen >= 3 and seen[#seen] == C, table.concat(seen, ','))
  local more = run(s, 1 / 30, ctl.FUTILE_REST_S - 5, C)
  check('...and lowering rests after it', #more == 0, table.concat(more, ','))

  -- Hitches (cell loads) are not frame time.
  s = ctl.new(C)
  local h = {}
  for _ = 1, 40 do
    run(s, 1 / 60, 1, C)
    local v = ctl.update(s, 2.0, C); if v then h[#h + 1] = v end
  end
  check('load hitches alone never lower it', #h == 0 and s.vd == C)

  -- The tier/settings ceiling caps it at once; paused frames are ignored.
  s = ctl.new(C)
  check('a lower ceiling applies at once', ctl.update(s, 1 / 60, 8192) == 8192)
  check('paused frames are ignored', ctl.update(s, 0, 8192) == nil)

  local src = io.open('./openmw/files/data/scripts/mp/viewdist.lua'):read('*a')
  local om = io.open('./openmw/files/data/mp.omwscripts'):read('*a')
  check('viewdist.lua is a PLAYER script, capped by the base setting',
    om:find('PLAYER: scripts/mp/viewdist.lua', 1, true) ~= nil and src:find('camera.getBaseViewDistance()', 1, true) ~= nil)
  local others = 0
  for _, f in ipairs({ 'player.lua', 'social.lua', 'nameplates.lua', 'global.lua', 'menu.lua', 'avatar.lua', 'puppet.lua' }) do
    local t = io.open('./openmw/files/data/scripts/mp/' .. f):read('*a')
    if t:find('setViewDistance', 1, true) then others = others + 1 end
  end
  check('nothing else sets the view distance', others == 0)
end

-- OT3-83: ModRegion and a non-holder's script ChangeWeather reach the server.
print('skyextensions.cpp / world.lua -- ModRegion relayed and saved, script ChangeWeather forwarded (OT3-83)')
do
  local sk = io.open('./openmw/apps/openmw/mwscript/skyextensions.cpp'):read('*a')
  local lb = io.open('./openmw/apps/openmw/mwmp/luabindings.cpp'):read('*a')
  local w = io.open('./openmw/files/data/scripts/mp/world.lua'):read('*a')
  local av = io.open('./openmw/files/data/scripts/mp/avatars.lua'):read('*a')
  local mr = sk:match('class OpModRegion(.-)\n        };') or ''
  local cw = sk:match('class OpChangeWeather(.-)\n        };') or ''
  check('OpModRegion notes the region chances', mr:find('note.mKind = "modregion"', 1, true) ~= nil
    and mr:find('note.mChances', 1, true) ~= nil)
  check('OpChangeWeather notes the change only after applying it',
    (cw:find('changeWeather(region, id)', 1, true) or math.huge) < (cw:find('note.mKind = "weather"', 1, true) or 0))
  check('takeScriptNotes hands region, chances and weather to Lua', lb:find('e["chances"] = chances', 1, true) ~= nil
    and lb:find('e["region"] = n.mRegion', 1, true) ~= nil and lb:find('e["weather"] = n.mWeather', 1, true) ~= nil)
  local apply = lb:match('api%["modRegion"%] = (.-)\n        };') or ''
  check('mp.modRegion applies without noting (no echo)', apply:find('modRegion(', 1, true) ~= nil
    and apply:find('recordScriptNote', 1, true) == nil)
  check('the note poller routes weather and modregion notes', av:find("n.kind == 'weather' then\n            worldmp.noteChangeWeather(n)", 1, true) ~= nil
    and av:find("n.kind == 'modregion' then\n            worldmp.noteModRegion(n)", 1, true) ~= nil)
  local ncw = w:match('function worldmp%.noteChangeWeather%(n%)(.-)\nend') or ''
  check('a non-holder forwards a script ChangeWeather; the holder only re-says',
    ncw:find("mp.sendEvent('WorldWeatherScript'", 1, true) ~= nil and ncw:find('isHolderOf(region)', 1, true) ~= nil)
  check('noteModRegion sends WorldModRegion', (w:match('function worldmp%.noteModRegion%(n%)(.-)\nend') or ''):find("outbox.send('WorldModRegion'", 1, true) ~= nil) -- OT3-278: through the outbox
  local hs = w:match('handlers%.MP_WorldWeatherScript = function%(data%)(.-)\nend') or ''
  check('MP_WorldWeatherScript applies only while still the holder', hs:find('if not isHolderOf(data.region) then return end', 1, true) ~= nil
    and hs:find('core.weather.changeWeather', 1, true) ~= nil)
  local hm = w:match('handlers%.MP_WorldModRegion = function%(data%)(.-)\nend') or ''
  check('MP_WorldModRegion applies through mp.modRegion', hm:find('pcall(mp.modRegion, data.region, data.chances)', 1, true) ~= nil)
end
-- OT3-278: a quest script's weather is the character's own sky, kept over the shared one.
print('world.lua -- personal sky overrides (ModRegion / ChangeWeather) over the shared weather (OT3-278)')
do
  local function load(system)
    package.loaded['scripts.mp.world'] = nil
    local env = stubs.install({ system = system })
    local core = package.loaded['openmw.core']
    local changed = {}
    local recs = { { recordId = 'clear' }, { recordId = 'cloudy' }, { recordId = 'foggy' }, { recordId = 'overcast' },
      { recordId = 'rain' }, { recordId = 'thunder' }, { recordId = 'ash' }, { recordId = 'blight' } }
    core.weather = { records = recs, changeWeather = function(region, rec) changed[#changed + 1] = region .. '=' .. rec.recordId end }
    local mp = package.loaded['openmw.mp']
    local mods = {}
    mp.modRegion = function(region, chances) mods[#mods + 1] = region end
    local ok, w = pcall(require, 'scripts.mp.world')
    return ok, w, env, changed, mods
  end
  local ok, w, env, changed, mods = load(false)
  check('world.lua loads (OT3-278)', ok, tostring(w))
  if ok then
    local function sent(name)
      local out = {}
      for _, c in ipairs(env.calls.events) do if c.name == name then out[#out + 1] = c.body end end
      return out
    end
    -- Before the server says the rule: the OT3-83 path (forward to the holder).
    w.noteChangeWeather({ region = 'Mournhold Region', weather = 6 })
    check('without the rule a script ChangeWeather is forwarded as before', #sent('WorldWeatherScript') == 1)
    w.handlers.MP_WeatherOverrides({ modRegions = { ['Red Mountain Region'] = { 100, 0 } }, weather = {} })
    check('the character\'s ModRegion is applied at join', mods[1] == 'Red Mountain Region')
    local n0 = #changed
    w.handlers.MP_WorldWeather({ region = 'Red Mountain Region', current = 7 })
    check('the shared blight roll does not overwrite our cleared Red Mountain', #changed == n0)
    -- A ChangeWeather holds until the shared sky moves on.
    w.handlers.MP_WorldWeather({ region = 'Mournhold Region', current = 0 })
    w.noteChangeWeather({ region = 'Mournhold Region', weather = 6 })
    check('the change is reported for the character', #sent('WorldWeatherScript') == 2)
    local n1 = #changed
    w.handlers.MP_WorldWeather({ region = 'Mournhold Region', current = 0 })
    check('the same shared sky does not undo our weather', #changed == n1)
    w.handlers.MP_WorldWeather({ region = 'Mournhold Region', current = 1 })
    check('a new shared roll ends a ChangeWeather override', changed[#changed] == 'Mournhold Region=cloudy')
    w.handlers.MP_WeatherOverrides({ modRegions = {}, weather = { ['Mournhold Region'] = 6 } })
    check('an override set from the server is applied', changed[#changed] == 'Mournhold Region=ash')
  end
  -- The peer: its copy of a client script's ChangeWeather goes back to the shared weather.
  local okp, wp, envp, changedp = load(true)
  if okp then
    wp.handlers.MP_WeatherOverrides({ modRegions = {}, weather = {} })
    wp.handlers.MP_WorldWeather({ region = 'Red Mountain Region', current = 7 })
    wp.noteChangeWeather({ region = 'Red Mountain Region', weather = 0 })
    check('the peer reverts a script ChangeWeather to the shared sky', changedp[#changedp] == 'Red Mountain Region=blight')
    local reported = 0
    for _, c in ipairs(envp.calls.events) do if c.name == 'WorldWeatherScript' then reported = reported + 1 end end
    check('the peer still reports it (the server counts and drops it)', reported == 1)
  end
  package.loaded['scripts.mp.world'] = nil
end
-- OT3-278: private script spawns. The peer names a QuestSpawn it made `private` with the owner's
-- forId, tags it with their phase, and drops its own copy of a PlaceAtPC (it stands at the dummy).
print('global.lua / objects.lua / actors.lua -- private script spawns (OT3-278)')
do
  local g = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  local o = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  local a = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  local qs = g:match('mpQuestSpawn = function%(data%)(.-)\n    end,') or ''
  check('a private QuestSpawn remembers its owner and tags the owner phase',
    qs:find('objects.privateSpawnFor[obj.id] = data.forId', 1, true) ~= nil and qs:find('mp.setRefPhases, obj, { data.phase }', 1, true) ~= nil)
  local rs = o:match('function objects%.requestSpawn(.-)\nend') or ''
  check('the naming request carries forId once', rs:find('forId = forId', 1, true) ~= nil and rs:find('objects.privateSpawnFor[obj.id] = nil', 1, true) ~= nil)
  check('the peer removes its own script-placed actor before naming it',
    (a:find('mp.takeScriptPlaced, obj', 1, true) or math.huge) < (a:find('deps.requestNetActor(obj, cellKey)', 1, true) or 0)
    and a:find('obj:remove()', 1, true) ~= nil)
end
-- OT3-542: the peer's QuestSpawn relay (quests.lua -> mpQuestSpawn) keeps `private` and `phase`.
-- Dropped, the peer named the sleeper's assassin with no forId and the server shared it (s458).
print('quests.lua -- a private QuestSpawn reaches mpQuestSpawn still private (OT3-542)')
do
  fresh()
  package.loaded['scripts.mp.quests'] = nil
  local env = stubs.install({ system = true })
  local q = require('scripts.mp.quests')
  local function relayed()
    local out = {}
    for _, c in ipairs(env.calls.events) do if c.name == 'mpQuestSpawn' then out[#out + 1] = c.body end end
    return out
  end
  q.handlers.MP_QuestSpawn({ recordId = 'db_assassin2', cellKey = '-2,-7', x = 1, y = 2, z = 3, count = 1,
    forId = 7, private = true, phase = 'k9' })
  local r = relayed()
  check('a private ask keeps private, its owner and the owner phase',
    #r == 1 and r[1].private == true and r[1].forId == 7 and r[1].phase == 'k9' and r[1].x == 1)
  q.handlers.MP_QuestSpawn({ recordId = 'staada', questId = 'q', forId = 3 })
  r = relayed()
  check('...a replay or shared ask is not made private', #r == 2 and r[2].private == nil and r[2].phase == nil)
end
-- OT3-552: a blow on a non-canonical avatar keeps WHO struck across both hops (avatar.lua ->
-- avatars.lua mpAvatarBorderHit -> AvatarBorderHit), or the canonical body took it unattributed.
print('avatar.lua / avatars.lua -- a border blow names the striking player (OT3-552)')
do
  local av1 = io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  local send = av1:match("core%.sendGlobalEvent%('mpAvatarBorderHit', (.-)%)\n") or ''
  check('avatar.lua sends the striker', send:find('by = tonumber(pvp.ownerOf(attack.attacker))', 1, true) ~= nil)
  fresh()
  package.loaded['scripts.mp.avatars'] = nil
  local env = stubs.install({ system = true })
  local ok, avs = pcall(require, 'scripts.mp.avatars')
  local h = ok and type(avs) == 'table' and (avs.eventHandlers or avs.handlers or {}).mpAvatarBorderHit
  if h then
    h({ id = 3, damage = { health = 7 }, strength = 1, sourceType = 'Melee', by = 9 })
    local got
    for _, c in ipairs(env.calls.events) do if c.name == 'AvatarBorderHit' then got = c.body end end
    check('avatars.lua forwards `by` on AvatarBorderHit', got ~= nil and got.by == 9 and got.id == 3)
  else
    local av2 = io.open('./openmw/files/data/scripts/mp/avatars.lua'):read('*a')
    local fwd = av2:match('mpAvatarBorderHit = function%(d%)(.-)\n    end,') or ''
    check('avatars.lua forwards `by` on AvatarBorderHit', fwd:find("if type(d.by) == 'number' then body.by = d.by end", 1, true) ~= nil)
  end
end
-- OT3-278: the client's clock applies only the `sky` part of a personal rest offset.
print('world.lua -- a rest offset reaches the sky only as the server says (OT3-278)')
do
  local w = io.open('./openmw/files/data/scripts/mp/world.lua'):read('*a')
  local h = w:match('handlers%.MP_TimeOffset = function%(data%)(.-)\nend') or ''
  check('MP_TimeOffset prefers sky over hours', h:find('tonumber(data.sky) or tonumber(data.hours)', 1, true) ~= nil)
end
-- OT3-95: script classes. The engine consults the table; world scripts run on the holder only.
print('scriptclasses.lua / engine -- each script class runs only where it should (OT3-95)')
do
  local gs = io.open('./openmw/apps/openmw/mwscript/globalscripts.cpp'):read('*a')
  local en = io.open('./openmw/apps/openmw/engine.cpp'):read('*a')
  local wb = io.open('./openmw/apps/openmw/mwlua/worldbindings.cpp'):read('*a')
  local me = io.open('./openmw/apps/openmw/mwscript/miscextensions.cpp'):read('*a')
  local pp = io.open('./openmw/apps/openmw/mwmp/puppets.cpp'):read('*a')
  local lb = io.open('./openmw/apps/openmw/mwmp/luabindings.cpp'):read('*a')
  local q = io.open('./openmw/files/data/scripts/mp/quests.lua'):read('*a')
  local av = io.open('./openmw/files/data/scripts/mp/avatars.lua'):read('*a')
  local cm = io.open('./openmw/files/data/CMakeLists.txt'):read('*a')
  check('global scripts run only where their class says', (gs:match('void GlobalScripts::run%(%)(.-)\n    }') or ''):find('MWMP::scriptRunsHere(script.first.getRefIdString())', 1, true) ~= nil)
  check('local scripts run only where their class says', (en:match('executeLocalScripts%(%)(.-)\n}') or ''):find('if (!MWMP::scriptRunsHere(script.first.getRefIdString()))', 1, true) ~= nil)
  local runs = pp:match('bool scriptRunsHere%(std::string_view scriptId%)(.-)\n    }\n') or ''
  check('an empty table runs everything; world skips clients, client skips the peer',
    runs:find('scriptClasses().empty()', 1, true) ~= nil and runs:find('return !isClient();', 1, true) ~= nil
    and runs:find('case ScriptClass::Client:\n                return isClient();', 1, true) ~= nil)
  local act = wb:match('api%["_runStandardActivationAction"%](.-)\n        };') or ''
  local fwd, std = act:find('note.mKind = "scriptactivate"', 1, true), act:find('getRefData().activate()', 1, true)
  check('a client forwards a world-script activation instead of acting', fwd ~= nil and std ~= nil and fwd < std)
  check('a client StartScript of a world script is noted', me:find('note.mKind = "startscript"', 1, true) ~= nil)
  check('the bindings exist', lb:find('api["setScriptClasses"]', 1, true) ~= nil and lb:find('api["takeUnclassifiedScripts"]', 1, true) ~= nil
    and lb:find('api["activateForScript"]', 1, true) ~= nil)
  check('quests.lua hands the table to the engine at load', q:find("applyScriptClasses(scriptClasses)", 1, true) ~= nil
    and q:find("pcall(mp.setScriptClasses, classes)", 1, true) ~= nil
    and q:find("require('scripts.mp.scriptclasses')", 1, true) ~= nil)
  check('the note poller routes scriptactivate / startscript and reports unclassified scripts',
    av:find('quests.noteScriptActivate(n)', 1, true) ~= nil and av:find('quests.noteStartScript(n)', 1, true) ~= nil
    and av:find('quests.reportUnclassifiedScripts()', 1, true) ~= nil)
  local ha = q:match('handlers%.MP_ScriptActivate = function%(data%)(.-)\nend') or ''
  check('only the peer applies a forwarded activation', ha:find('if not mp.isSystem()', 1, true) ~= nil and ha:find('pcall(mp.activateForScript, obj, causerArg(data.by))', 1, true) ~= nil)
  local hs = q:match('handlers%.MP_ScriptStart = function%(data%)(.-)\nend') or ''
  check('only the peer starts a forwarded script', hs:find('if not mp.isSystem()', 1, true) ~= nil and hs:find('pcall(mp.startGlobalScript, data.script, causerArg(data.by))', 1, true) ~= nil)
  check('scriptclasses.lua is in the install list', cm:find('scripts/mp/scriptclasses.lua', 1, true) ~= nil)
  local t = dofile('./openmw/files/data/scripts/mp/scriptclasses.lua')
  check('the table has the three classes as arrays', type(t) == 'table' and type(t.world) == 'table' and type(t.client) == 'table' and type(t.both) == 'table')
end

-- OT3-206: the peer tags the refs that differ between active phases; an unphased cell tags nothing.
print('objects.lua -- the peer tags phased refs and untags what a later state drops (OT3-206)')
do
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  env = stubs.install({ system = true })
  local tags = {}
  local objs = {}
  local function objFor(index)
    objs[index] = objs[index] or { id = 'o' .. index, isValid = function() return true end }
    return objs[index]
  end
  env.core.getFormId = function(_, index) return index end
  package.loaded['openmw.world'].getObjectByFormId = function(index) return objFor(index) end
  env.mp.setRefPhases = function(obj, keys) tags[obj.id] = (#keys > 0) and table.concat(keys, '+') or nil end
  env.mp.refPhases = function(obj) local t = {}; for k in (tags[obj.id] or ''):gmatch('[^+]+') do t[#t + 1] = k end; return t end
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return 'Raven Rock' end,
    noticeFn = function() end })
  local state = objects.handlers.MP_WorldCellState
  state({ cellKey = 'Raven Rock', enabled = { 'c:10:1', 'c:20:1' },
    phaseRefs = { ['c:10:1'] = { 'stageA' }, ['c:20:1'] = { 'base', 'stageB' } } })
  check('each phased ref carries its keys', tags.o10 == 'stageA' and tags.o20 == 'base+stageB')
  check('the dump lists the key per ref',
    objects.phaseDump('Raven Rock') == 'Raven Rock: c:10:1=stageA c:20:1=base+stageB', objects.phaseDump('Raven Rock'))
  state({ cellKey = 'Raven Rock', phaseRefs = { ['c:20:1'] = { 'stageB' } } })
  check('a ref the next state no longer lists goes back to base', tags.o10 == nil and tags.o20 == 'stageB')
  state({ cellKey = 'Raven Rock' })
  check('a state with no phaseRefs leaves nothing tagged', next(tags) == nil)
  env = stubs.install({ system = false })
  local called = false
  env.mp.setRefPhases = function() called = true end
  ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  package.loaded['scripts.mp.objects'] = nil
  local o2 = require('scripts.mp.objects')
  o2.init({ playerFn = function() return nil end, ownCellKeyFn = function() return 'x' end, noticeFn = function() end })
  env.core.getFormId = function(_, index) return index end
  package.loaded['openmw.world'].getObjectByFormId = function(index) return objFor(index) end
  o2.handlers.MP_WorldCellState({ cellKey = 'x', phaseRefs = { ['c:10:1'] = { 'a' } } })
  check('a player client never tags', not called)
  local lb = io.open('./openmw/apps/openmw/mwmp/luabindings.cpp'):read('*a')
  check('the engine has setRefPhases/refPhases', lb:find('api["setRefPhases"]', 1, true) ~= nil
    and lb:find('api["refPhases"]', 1, true) ~= nil)
end
-- OT3-207: per-viewer collision -- the avatar carries its player's phase, physics masks by it.
print('global.lua / mwphysics -- avatars stand in their player\'s phase; collision is masked by phase (OT3-207)')
do
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  local cc = gl:match('MP_PlayerCellChange = function%(data%)(.-)\n    end,') or ''
  check('PlayerCellChange records the mover\'s phase (absent = untagged)', cc:find('noteAvatarPhase(data.id, data.phase)', 1, true) ~= nil)
  check('AvatarPhase retags the body', (gl:match('MP_AvatarPhase = function%(data%)(.-)\n    end,') or ''):find('noteAvatarPhase(data.id, data.phase)', 1, true) ~= nil)
  local sp = gl:match('local function spawnPuppet%(id, pose%)(.-)\nend') or ''
  check('a new avatar body gets its player\'s phase', sp:find('applyAvatarPhase(id)', 1, true) ~= nil)
  local ap = gl:match('local function applyAvatarPhase%(id%)(.-)\nend') or ''
  check('only the peer tags avatars, and no key clears the tag',
    ap:find('mp.isSystem()', 1, true) ~= nil and ap:find('key and { key } or {}', 1, true) ~= nil)
  local cb = io.open('./openmw/apps/openmw/mwphysics/actorconvexcallback.hpp'):read('*a')
  local ms = io.open('./openmw/apps/openmw/mwphysics/movementsolver.cpp'):read('*a')
  local pf = io.open('./openmw/apps/openmw/mwphysics/phasefilter.hpp'):read('*a')
  local ps = io.open('./openmw/apps/openmw/mwphysics/physicssystem.cpp'):read('*a')
  local lb = io.open('./openmw/apps/openmw/mwmp/luabindings.cpp'):read('*a')
  check('the actor sweep and the unstuck contact test both skip other phases',
    -- OT3-505: both go through bodiesCollide, which is phasesCollide plus the avatar-body rule.
    cb:find('&& bodiesCollide(mMe, proxy)', 1, true) ~= nil and ms:find('&& bodiesCollide(mMe, proxy)', 1, true) ~= nil
    and pf:find('return phasesCollide(me, other) && !avatarBodiesPass(me, other);', 1, true) ~= nil)
  check('OT3-505: two avatar bodies pass only when the rule says so; projectiles keep the phase test alone',
    pf:find('return theirs != nullptr && theirs->isAvatarBody() && !MWMP::playerCollision();', 1, true) ~= nil
    and io.open('./openmw/apps/openmw/mwphysics/projectileconvexcallback.hpp'):read('*a'):find('phasesCollide(mCaster, proxy)', 1, true) ~= nil
    and ps:find('actor->setAvatarBody(MWMP::isAvatar(ptr.getCellRef().getRefNum())); // OT3-505', 1, true) ~= nil
    and ps:find('foundActor->second->setAvatarBody(MWMP::isAvatar(ptr.getCellRef().getRefNum()));', 1, true) ~= nil)
  check('an untagged mover collides with everything', pf:find('if (mine == 0)\n            return true;', 1, true) ~= nil)
  check('objects and actors read their tag when added',
    select(2, ps:gsub('setPhaseMask%(MWMP::phaseMaskOf%(ptr%.getCellRef%(%)%.getRefNum%(%)%)%)', '')) == 2)
  check('a live retag reaches physics', lb:find('getWorld()->phaseTagChanged(ptr, mask)', 1, true) ~= nil)
end
-- OT3-208: actors path, target and collide within their own phase.
print('actors.cpp / aicombat.cpp / scene.cpp -- actors stay in their own phase (OT3-208)')
do
  local ac = io.open('./openmw/apps/openmw/mwmechanics/actors.cpp'):read('*a')
  local ai = io.open('./openmw/apps/openmw/mwmechanics/aicombat.cpp'):read('*a')
  local sc = io.open('./openmw/apps/openmw/mwworld/scene.cpp'):read('*a')
  local wi = io.open('./openmw/apps/openmw/mwworld/worldimp.cpp'):read('*a')
  local pc = io.open('./openmw/apps/openmw/mwphysics/projectileconvexcallback.hpp'):read('*a')
  local i = ac:find('if (!MWMP::phasesMeet(\n                                        actor.getPtr().getCellRef().getRefNum(), other.getCellRef().getRefNum()))', 1, true)
  local j = ac:find('engageCombat(actor.getPtr(), other, cachedAllies', 1, true)
  check('no fresh fight with an actor in another phase', i ~= nil and j ~= nil and i < j)
  check('a guard does not pursue an avatar in another phase', ac:find('if (!MWMP::phasesMeet(ptr.getCellRef().getRefNum(), ref))', 1, true) ~= nil)
  local x = ai:find('if (!MWMP::phasesMeet(actor.getCellRef().getRefNum(), target.getCellRef().getRefNum()))', 1, true)
  check('a running fight ends when the target leaves the phase', x ~= nil and x < (ai:find('No actions for totally static creatures', 1, true) or 0))
  check('phase-only objects stay out of the shared navmesh on load',
    sc:find('&& MWMP::phaseMaskOf(ptr.getCellRef().getRefNum()) == 0', 1, true) ~= nil)
  local fn = wi:match('void World::phaseTagChanged%(.-\n    }') or ''
  check('a retag moves the object out of / back into the navmesh',
    fn:find('mNavigator->removeObject(id, nullptr)', 1, true) ~= nil and fn:find('mNavigator->addObject(id,', 1, true) ~= nil
    and fn:find('wasTagged == (mask != 0)', 1, true) ~= nil)
  check('shots fly in their caster\'s phase', pc:find('phasesCollide(mCaster, proxy)', 1, true) ~= nil)
end

-- ============================================================ identity.lua: level progress
-- The skill increases counted toward the next level-up live in NpcStats only, so a relog reset
-- them to 0 while the raised skills stayed: a player in short sessions never reached the 10
-- that open the level-up dialog (prod 2026-11, "couldn't level up").
print('identity.lua — level progress is declared and restored')
local function levelEvents(calls)
  local out = {}
  for _, c in ipairs(calls.events) do if c.name == 'PlayerLevel' then out[#out + 1] = c.body end end
  return out
end
do
  fresh()
  local e = stubs.install({})
  local id = require('scripts.mp.identity')
  e.level.progress = 7
  e.level.skillIncreasesForAttribute.strength = 3
  e.level.skillIncreasesForSpecialization.combat = 4
  id.markBaselineReady()
  id.tick(0)
  local lv = levelEvents(e.calls)
  check('PlayerLevel carries the progress counter', #lv >= 1 and lv[#lv].progress == 7,
    'progress=' .. tostring(lv[#lv] and lv[#lv].progress))
  check('...the per-attribute counts', lv[#lv] and lv[#lv].attributeIncreases and lv[#lv].attributeIncreases.strength == 3)
  check('...and the per-specialization counts', lv[#lv] and lv[#lv].specializationIncreases and lv[#lv].specializationIncreases.combat == 4)
  local n = #lv
  id.tick(1.5)
  check('an unchanged counter is not re-sent', #levelEvents(e.calls) == n, (#levelEvents(e.calls) - n) .. ' extra')
  e.level.progress = 8
  id.tick(3.0)
  lv = levelEvents(e.calls)
  check('a counted skill increase is re-sent', #lv == n + 1 and lv[#lv].progress == 8, '#lv=' .. #lv)
end

do
  -- THE FIX: a returning character's counters come back with the record.
  fresh()
  local e = stubs.install({})
  local id = require('scripts.mp.identity')
  id.applyRecord({ stats = { level = 1, levelProgress = {
    progress = 6, attributes = { strength = 2, luck = 1 }, specializations = { magic = 5 } } } })
  e.advance(1.0)
  id.equipRetryTick(e.now())
  check('the restore puts the progress counter back', e.level.progress == 6, 'progress=' .. tostring(e.level.progress))
  check('...the per-attribute counts', e.level.skillIncreasesForAttribute.strength == 2 and e.level.skillIncreasesForAttribute.luck == 1)
  check('...and the per-specialization counts', e.level.skillIncreasesForSpecialization.magic == 5)
  local before = #levelEvents(e.calls)
  id.tick(2.0)
  check('the restored state is the baseline: nothing is echoed back to the server',
    #levelEvents(e.calls) == before, (#levelEvents(e.calls) - before) .. ' PlayerLevel sent')
end

do
  -- OT3-278 (state F2): each skill's progress toward its next point rides PlayerLevel and comes back.
  fresh()
  local e = stubs.install({})
  local sk = { longblade = { base = 80, progress = 0.6254 }, destruction = { base = 20, progress = 0 } }
  e.types.NPC.stats.skills = setmetatable({}, { __index = function(_, k)
    return function() return sk[k] or { base = 15 } end end })
  local id = require('scripts.mp.identity')
  id.markBaselineReady()
  id.tick(0)
  local lv = levelEvents(e.calls)
  local sp = lv[#lv] and lv[#lv].skillProgress
  check('PlayerLevel carries non-zero skill progress, rounded', sp and sp.longblade == 0.625 and sp.destruction == nil,
    sp and tostring(sp.longblade) or 'nil')
  local n = #lv
  sk.longblade.progress = 0.7
  id.tick(1.5)
  check('a skill use that moved the progress is re-sent', #levelEvents(e.calls) == n + 1)
  fresh()
  e = stubs.install({})
  sk = { longblade = { base = 15, progress = 0 } }
  e.types.NPC.stats.skills = setmetatable({}, { __index = function(_, k)
    return function() return sk[k] or { base = 15 } end end })
  id = require('scripts.mp.identity')
  id.applyRecord({ stats = { level = 1, skills = { longblade = 80 }, skillProgress = { longblade = 0.625, bogus = 2 } } })
  e.advance(1.0)
  id.equipRetryTick(e.now())
  check('the restore puts the base and then the progress back', sk.longblade.base == 80 and sk.longblade.progress == 0.625,
    'base=' .. tostring(sk.longblade.base) .. ' p=' .. tostring(sk.longblade.progress))
end

do
  -- OT3-278 (state F6): the selected spell and stance are declared, and come back after the restore.
  fresh()
  local e = stubs.install({})
  local selected, stance = { id = 'fire_bite' }, 2
  e.types.Actor.getSelectedSpell = function() return selected end
  e.types.Actor.getStance = function() return stance end
  local id = require('scripts.mp.identity')
  id.markBaselineReady()
  id.tick(0)
  local function sels() local o = {} for _, ev in ipairs(e.calls.events) do if ev.name == 'mpSelectionOut' then o[#o + 1] = ev.body end end return o end
  local s1 = sels()
  check('the selection is declared', #s1 == 1 and s1[1].spell == 'fire_bite' and s1[1].stance == 2)
  id.tick(1.5)
  check('...once, while unchanged', #sels() == 1)
  fresh()
  e = stubs.install({})
  local setSpell, setStance
  e.types.Actor.setSelectedSpell = function(_, sp) setSpell = sp end
  e.types.Actor.setStance = function(_, st) setStance = st end
  id = require('scripts.mp.identity')
  id.applyRecord({ stats = { level = 1 }, selection = { spell = 'fire_bite', stance = 1 } })
  e.advance(1.0); id.equipRetryTick(e.now())
  check('the selection waits for the inventory and equipment', setSpell == nil)
  e.advance(3.5); id.equipRetryTick(e.now())
  check('...then the spell is selected and the stance restored', setSpell == 'fire_bite' and setStance == 1)
end

do
  -- OT3-278 (state F1): every timed effect, own AND peer-applied, is saved for the next login
  -- with the game seconds it has run, at a low rate; constant and equipment effects are not.
  fresh()
  local e = stubs.install({})
  local id = require('scripts.mp.identity')
  e.setActive({
    { id = 'fire_bite', activeSpellId = '1', temporary = true, effects = {
      { index = 0, duration = 30, durationLeft = 18, magnitudeThisFrame = 7 } } },
    { id = 'ring_of_x', activeSpellId = '2', temporary = true, fromEquipment = true, effects = {
      { index = 0, duration = 30, durationLeft = 10, magnitudeThisFrame = 5 } } },
    { id = 'ability_y', activeSpellId = '3', temporary = false, effects = { { index = 0 } } },
    { id = 'npc_curse', activeSpellId = '4', temporary = true, effects = {
      { index = 0, duration = 60, durationLeft = 59, magnitudeThisFrame = 3 },
      { index = 1 } } }, -- an instant effect in the same spell is not re-added
  })
  id.notePeerEffect('npc_curse', true) -- the peer put it on us: the avatar diff skips it, the save must not
  id.markBaselineReady()
  local function saves() local out = {} for _, ev in ipairs(e.calls.events) do if ev.name == 'mpActivesSaveOut' then out[#out + 1] = ev.body end end return out end
  id.tick(0)
  check('the effects save waits one interval after the baseline', #saves() == 0, #saves() .. ' sent')
  id.tick(10.5)
  local sv = saves()
  local list = sv[#sv] and sv[#sv].list or {}
  local byId = {}
  for _, a in ipairs(list) do byId[a.id] = a end
  check('a timed effect is saved with its elapsed game seconds and rolled magnitude',
    byId.fire_bite and byId.fire_bite.elapsed == 12 and byId.fire_bite.mags[1] == 7 and byId.fire_bite.effects[1] == 0,
    byId.fire_bite and ('elapsed=' .. tostring(byId.fire_bite.elapsed)) or 'missing')
  check('...a peer-applied curse is saved too (a relog must not cure it)', byId.npc_curse ~= nil and #byId.npc_curse.effects == 1)
  check('...equipment and non-temporary effects are not', byId.ring_of_x == nil and byId.ability_y == nil)
  e.setActive({})
  id.tick(21)
  sv = saves()
  check('the last effect ending sends one empty list (clears the record)', #sv == 2 and #sv[2].list == 0, #sv .. ' saves')
  id.tick(32)
  check('...and nothing after that', #saves() == 2)
end

do
  -- ...and the restore re-adds each one, after the spellbook purge, with its elapsed time.
  fresh()
  local e = stubs.install({})
  local id = require('scripts.mp.identity')
  local added = {}
  e.setActive(setmetatable({}, { __index = { add = function(_, o)
    e.calls.seq[#e.calls.seq + 1] = 'activeAdd:' .. o.id
    added[#added + 1] = o
  end } }))
  id.applyRecord({ stats = { level = 1 }, spells = { 'fire_bite' }, actives = {
    { id = 'fire_bite', effects = { 0 }, mags = { 7 }, elapsed = 12 },
    { id = 'npc_curse', effects = { 0, 2 }, mags = { 3, -1 }, elapsed = 1 },
    { id = 'bad' }, -- malformed: skipped
  } })
  e.advance(1.0)
  id.equipRetryTick(e.now())
  -- OT3-613: mp.clearActiveSpells is a DEFERRED engine action that also empties the add queue
  -- (ActiveSpells::clear): an add in the same update as the purge was wiped by it (s428).
  check('the saved effects are not re-added in the update that purges the active list', #added == 0, #added .. ' added')
  local seqAtPurge = #e.calls.seq
  e.advance(0.016)
  id.equipRetryTick(e.now())
  check('the restore re-adds every saved effect', #added == 2, #added .. ' added')
  local firstAdd
  for i, s in ipairs(e.calls.seq) do if s:find('^activeAdd:') then firstAdd = firstAdd or i end end
  check('...on the NEXT update, after the purge has landed', firstAdd ~= nil and firstAdd > seqAtPurge,
    'first add at ' .. tostring(firstAdd) .. ', purge update ended at ' .. seqAtPurge)
  id.equipRetryTick(e.now())
  check('...once', #added == 2, #added .. ' added')
  check('...with the time it had already run', added[1] and added[1].elapsed == 12 and added[2].elapsed == 1)
  check('...and its rolled magnitudes keyed by effect index (-1 = engine rolls)',
    added[1] and added[1].magnitudes[0] == 7 and added[2].magnitudes[0] == 3 and added[2].magnitudes[2] == nil)
  local clearAt, addAt
  for i, s in ipairs(e.calls.seq) do
    if s == 'clearActive' then clearAt = i end
    if s == 'activeAdd:fire_bite' and not addAt then addAt = i end
  end
  check('...after the spellbook restore purged the active list', clearAt and addAt and addAt > clearAt,
    'clear=' .. tostring(clearAt) .. ' add=' .. tostring(addAt))
end

do
  -- A character that predates the field: the restore must not zero or invent anything.
  fresh()
  local e = stubs.install({})
  local id = require('scripts.mp.identity')
  e.level.progress = 4
  id.applyRecord({ stats = { level = 1 } })
  e.advance(1.0)
  id.equipRetryTick(e.now())
  check('a record with no levelProgress leaves the live counter alone', e.level.progress == 4,
    'progress=' .. tostring(e.level.progress))
end

do
  -- An engine without the binding degrades to the old behaviour; nothing throws or is sent half-made.
  fresh()
  local e = stubs.install({ noLevelProgress = true })
  local id = require('scripts.mp.identity')
  id.applyRecord({ stats = { level = 1, levelProgress = { progress = 6 } } })
  e.advance(1.0)
  id.equipRetryTick(e.now())
  id.markBaselineReady()
  e.level.current = 2 -- a level-up must still be declared, just without the missing counters
  id.tick(0)
  local lv = levelEvents(e.calls)
  check('without the binding PlayerLevel still goes out, without a progress field',
    #lv >= 1 and lv[#lv].progress == nil and lv[#lv].level == 2, 'progress=' .. tostring(lv[#lv] and lv[#lv].progress))
  check('...and the restore did not report a failure',
    not (function() for _, l in ipairs(e.calls.prints) do if l:find('restore failed', 1, true) then return true end end end)())
end

do
  -- #314: a werewolf's kills come back with the record.
  fresh()
  local e = stubs.install({})
  local id = require('scripts.mp.identity')
  id.applyRecord({ stats = { level = 1, werewolfKills = 7 } })
  e.advance(1.0)
  id.equipRetryTick(e.now())
  check('the restore puts the werewolf kill count back', e.wk.n == 7, 'n=' .. tostring(e.wk.n))
end

do
  fresh()
  local e = stubs.install({})
  local id = require('scripts.mp.identity')
  e.wk.n = 2
  id.applyRecord({ stats = { level = 1 } })
  e.advance(1.0)
  id.equipRetryTick(e.now())
  check('a record with no werewolfKills leaves the live count alone', e.wk.n == 2, 'n=' .. tostring(e.wk.n))
end

print('#351 an actor fighting another actor is mirrored on the puppet so the battle music plays')
do
  fresh()
  package.loaded['scripts.mp.actors'] = nil
  local env = stubs.install({})
  local actors = require('scripts.mp.actors')
  actors.init({ ownIdFn = function() return 7 end, netIdOf = function() return nil end,
    playerIdOf = function() return nil end, playerObjOf = function() return nil end })
  local sent = {}
  local function actor(id)
    return { id = id, isValid = function() return true end,
      sendEvent = function(self, name, data) sent[#sent + 1] = { who = id, name = name, target = data and data.target, type = data and data.type } end }
  end
  local guard, rat = actor('guard'), actor('rat')
  actors.handlers.MP_ActorAI({ ref = guard, cellKey = '-2,-7', combat = false, foeRef = rat })
  check('a non-player foe on the wire stacks a Combat package on the puppet targeting that actor',
    #sent == 1 and sent[1].who == 'guard' and sent[1].name == 'StartAIPackage' and sent[1].type == 'Combat' and sent[1].target == rat,
    #sent .. ' events')
  sent = {}
  actors.handlers.MP_ActorAI({ ref = guard, cellKey = '-2,-7', combat = false })
  check('combat=false with no foe still clears the Combat package',
    #sent == 1 and sent[1].name == 'RemoveAIPackages', #sent .. ' events')
  sent = {}
  actors.handlers.MP_ActorAI({ ref = guard, cellKey = '-2,-7', combat = false, foeRef = guard })
  check('an actor never fights itself', #sent == 1 and sent[1].name == 'RemoveAIPackages', #sent .. ' events')
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check('the holder puts a non-player foe\'s address beside combat=false',
    ac:find('body.foeRef = foeAddr.ref', 1, true) ~= nil and ac:find('body.foeNet = foeAddr.net', 1, true) ~= nil
    and ac:find('not types.Player.objectIsInstance(target)', 1, true) ~= nil)
end

print('combat fix: mind spells on a SHARED actor never take another player\'s fight')
do
  stubs.install({ system = true })
  package.loaded['scripts.mp.world'] = nil
  local T = package.loaded['openmw.types']
  T.NPC.objectIsInstance = function(o) return o.npc == true end
  T.NPC.record = function(o) return { class = o.class or 'commoner' } end
  local V = {}
  V.__index = V
  V.__sub = function(a, b) return setmetatable({ x = a.x - b.x, y = a.y - b.y, z = a.z - b.z }, V) end
  function V:length() return math.sqrt(self.x * self.x + self.y * self.y + self.z * self.z) end
  local function at(x) return setmetatable({ x = x, y = 0, z = 0 }, V) end
  package.loaded['scripts.mp.variants'] = { isVariant = function(o) return o.variant == true end }
  package.loaded['scripts.mp.actors'] = { combatFoeOf = function(o) return o.foe end }
  local bodies = { [3] = { id = 'b3', position = at(0) }, [4] = { id = 'b4', position = at(5000) } }
  local combat = dofile('./openmw/files/data/scripts/mp/combat.lua')
  combat.init({ puppetObjOf = function(id) return bodies[id] end, ownIdFn = function() return nil end })
  combat.noteAvatarBody(bodies[3], true, 3)
  combat.noteAvatarBody(bodies[4], true, 4)
  package.loaded['openmw.world'].activeActors = { bodies[3], bodies[4] }
  local rat = { recordId = 'rat', position = at(100) }
  local fought = { recordId = 'rat', position = at(100), foe = 4 }
  local mine = { recordId = 'rat', position = at(100), foe = 3 }
  local copy = { recordId = 'rat', position = at(4900), foe = 4, variant = true }
  local guard = { recordId = 'imperial guard', npc = true, class = 'Guard', position = at(100) }
  check('calm on an idle shared creature lands', combat.mindRefusal(rat, 3, 'CalmCreature') == nil)
  check('calm on a creature fighting ANOTHER player is refused', combat.mindRefusal(fought, 3, 'calmcreature') == 'fights another player')
  check('demoralize/rally on it too', combat.mindRefusal(fought, 3, 'demoralizecreature') ~= nil and combat.mindRefusal(fought, 3, 'rallyhumanoid') ~= nil)
  check('calm on a creature fighting the CASTER lands', combat.mindRefusal(mine, 3, 'calmcreature') == nil)
  check('on a private copy everything lands', combat.mindRefusal(copy, 3, 'frenzycreature') == nil and combat.mindRefusal(copy, 3, 'calmcreature') == nil)
  check('frenzy/command never on a shared guard', combat.mindRefusal(guard, 3, 'frenzycreature') == 'a guard' and combat.mindRefusal(guard, 3, 'commandcreature') == 'a guard')
  check('frenzy with nobody else near lands', combat.mindRefusal(rat, 3, 'frenzycreature') == nil)
  bodies[4].position = at(600)
  check('frenzy next to another player is refused', combat.mindRefusal(rat, 3, 'frenzycreature') == 'another player is near')
  check('a damage effect is never judged here', combat.mindRefusal(fought, 3, 'firedamage') == nil)
  check('a non-player source is never judged', combat.mindRefusal(fought, nil, 'calmcreature') == nil)
  package.loaded['scripts.mp.variants'] = nil
  package.loaded['scripts.mp.actors'] = nil
end

print('combat fix: Charm lands on the CASTER\'s own puppet for its duration (its dialogue reads it)')
do
  local function run(system)
    stubs.install({ system = system })
    package.loaded['scripts.mp.world'] = nil
    local T = package.loaded['openmw.types']
    local mods = {}
    T.NPC.objectIsInstance = function(o) return o.npc == true end
    T.Actor.activeEffects = function(o) return { modify = function(_, v, id) mods[#mods + 1] = { o = o, v = v, id = id } end } end
    local timers = {}
    package.loaded['openmw.async'] = { newUnsavableSimulationTimer = function(_, d, fn) timers[#timers + 1] = { d = d, fn = fn } end }
    package.loaded['openmw.core'].magic.spells.records['charm spell'] = { effects = { { id = 'charm', duration = 30 } } }
    local combat = dofile('./openmw/files/data/scripts/mp/combat.lua')
    combat.init({ puppetObjOf = function() return nil end, ownIdFn = function() return 3 end,
      cellKeyOfObj = function() return '-2,-9' end, netIdOf = function() return nil end, epochOf = function() return 1 end,
      isPvpEnabled = function() return false end })
    local npc = { npc = true, recordId = 'arrille', isValid = function() return true end }
    combat.onPuppetSpellHit({ victim = npc, spellId = 'charm spell', beneficial = false,
      effects = { { id = 'charm', magnitude = 20, duration = 0, index = 0 } } })
    package.loaded['openmw.async'] = nil
    return mods, timers
  end
  local mods, timers = run(false)
  check('the caster\'s puppet gets the charm magnitude', #mods == 1 and mods[1].v == 20 and mods[1].id == 'charm', tostring(#mods))
  check('for the record\'s duration', #timers == 1 and timers[1].d == 30)
  if timers[1] then timers[1].fn(); timers[1].fn() end
  check('and loses it, once, when that runs out', #mods == 2 and mods[2].v == -20)
  local pm = run(true)
  check('the peer adds nothing to its own NPC this way (it applies the effect natively)', #pm == 0)
end

print('combat fix: a scripted fight on the peer dummy fights an avatar instead')
do
  package.loaded['scripts.mp.shared'] = nil
  local sh = require('scripts.mp.shared')
  local dummy, av1, av2, rat = { d = true }, { id = 'a1' }, { id = 'a2' }, { id = 'rat' }
  local isD = function(t) return t.d == true end
  check('no dummy among the targets: nothing changes', sh.dummyCombatRetarget({ av1, rat }, isD, function() return av2 end) == nil)
  local k = sh.dummyCombatRetarget({ dummy, av1 }, isD, function() return av2 end)
  check('dummy + the claimer\'s avatar (the client claim): only the avatar stays', k and #k == 1 and k[1] == av1)
  k = sh.dummyCombatRetarget({ dummy }, isD, function() return av2 end)
  check('dummy alone: the nearest avatar', k and #k == 1 and k[1] == av2)
  k = sh.dummyCombatRetarget({ dummy }, isD, function() return nil end)
  check('dummy alone, nobody near: the fight is dropped', k and #k == 0)
  local cs = io.open('./openmw/files/data/scripts/mp/companion.lua'):read('*a')
  check('companion.lua applies it on the peer', cs:find("shared.dummyCombatRetarget(targets,", 1, true) ~= nil
    and cs:find("I.AI.removePackages('Combat')", 1, true) ~= nil)
  -- OT3-541: and only an avatar the actor can see (phases meet).
  check('untagged meets everything', sh.phasesMeet({}, { 'fork1' }) and sh.phasesMeet({ 'base' }, {}) and sh.phasesMeet(nil, { 'x' }))
  check('a shared key meets', sh.phasesMeet({ 'base', 'fork1' }, { 'fork1' }))
  check('a fork\'s actor does not see an avatar of another phase', not sh.phasesMeet({ 'fork1' }, { 'base' }))
  check('companion.lua picks the nearest avatar only among those whose phases meet',
    cs:find('shared.phasesMeet(okMine and mine or nil, okTheirs and theirs or nil)', 1, true) ~= nil)
end

print('OT3-164 story licence: an unmapped PLAYER is refused, a non-player source is not')
do
  stubs.install({ system = true })
  package.loaded['scripts.mp.world'] = nil
  local combat = dofile('./openmw/files/data/scripts/mp/combat.lua')
  combat.init({ puppetObjOf = function() return nil end, ownIdFn = function() return nil end })
  combat.handlers.MP_StoryLicense({ actors = { 'Fargoth', 'crassius curio' }, players = { ['3'] = { 'crassius curio' }, ['4'] = {} } })
  local fargoth, crassius, rat = { recordId = 'fargoth' }, { recordId = 'Crassius Curio' }, { recordId = 'rat' }
  check('a licensed player may hurt the actor their quest needs dead', combat.storyMayHurt(crassius, 3) == true)
  check('a mapped player without the licence may not', combat.storyMayHurt(crassius, 4) == false)
  check('nor may the licensed player hurt a different story actor', combat.storyMayHurt(fargoth, 3) == false)
  check('a player not mapped yet (joined since the last push) is refused', combat.storyMayHurt(fargoth, 99) == false)
  check('a non-player source (no attackerId) is not vetoed', combat.storyMayHurt(fargoth, nil) == true)
  check('an ordinary actor is not protected', combat.storyMayHurt(rat, 99) == true)
  local cp = io.open('./openmw/files/data/scripts/mp/companion.lua'):read('*a')
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('the melee veto refuses an avatar body the licence does not map yet',
    cp:find("if aid and (lic or avatars[aid]) then", 1, true) ~= nil and cp:find("licensed = lic ~= nil and lic[rid] == true", 1, true) ~= nil)
  check('every avatar body is noted on spawn (with its player) and dropped on despawn',
    gl:find('combat.noteAvatarBody(obj, true, id)', 1, true) ~= nil and gl:find('pcall(combat.noteAvatarBody, p.obj, false)', 1, true) ~= nil)
end

print('OT3-269 a licensed blow on a story original is withheld and forks; a variant takes it')
do
  package.loaded['scripts.mp.forkrule'] = nil
  local fr = require('scripts.mp.forkrule')
  check('unlicensed story actor: spared (OT3-164)', fr.decide({ story = true, licensed = false, content = true }) == 'spare')
  check('...a variant too (an unlicensed party member in the fork)', fr.decide({ story = true, licensed = false, content = false }) == 'spare')
  check('licensed blow on the original: fork', fr.decide({ story = true, licensed = true, content = true }) == 'fork')
  check('licensed blow on the variant (no content file): an ordinary hit', fr.decide({ story = true, licensed = true, content = false }) == nil)
  check('a corpse never forks', fr.decide({ story = true, licensed = true, content = true, dead = true }) == nil)
  check('OT3-270: a unique actor not hostile by default forks on any player\'s blow', fr.decide({ story = false, content = true, fight = 30 }) == 'fork')
  check('OT3-270: hostile by default (Fight >= 80) fights in the shared world', fr.decide({ story = false, content = true, fight = 80 }) == nil)
  check('OT3-270: a Respawn-flagged actor stays shared', fr.decide({ story = false, content = true, fight = 0, respawning = true }) == nil)
  check('OT3-270: a levelled spawn / summon (no content file) stays shared', fr.decide({ story = false, content = false, fight = 0 }) == nil)
  check('a story actor forks on a licensed blow whatever its Fight', fr.decide({ story = true, licensed = true, content = true, fight = 100 }) == 'fork')
  local fakeTypes = { Actor = { isDead = function() return false end, stats = { ai = { fight = function(o) return { modified = o.fight } end } } } }
  local function obj(t) t.type = { record = function(o) return { isRespawning = o.resp } end }; return t end
  local inf = fr.actorInfo(obj({ contentFile = 'morrowind.esm', fight = 90, resp = true }), fakeTypes)
  check('actorInfo reads content file, Respawn flag and Fight', inf.content and inf.respawning and inf.fight == 90 and not inf.dead)
  local inf2 = fr.actorInfo({}, {})
  check('actorInfo on a bare object: a runtime, peaceful, non-respawning actor (never throws)',
    inf2.content == false and inf2.respawning == false and inf2.fight == 0)
  check('garbage in: nil', fr.decide(nil) == nil)
  -- OT3-551: the attacker's own follower forgives the first hits (the engine's friendlyHit), then forks.
  check('OT3-551: a follower struck by its leader is a friendly hit, not a fork (hits 1-3)',
    fr.decide({ content = true, fight = 30, follower = true, friendlyHits = 1 }) == nil
    and fr.decide({ content = true, fight = 30, follower = true, friendlyHits = 3 }) == nil)
  check('OT3-551: the 4th hit turns it, and the fight forks as any assault', fr.decide({ content = true, fight = 30, follower = true, friendlyHits = 4 }) == 'fork')
  check('OT3-551: an unlicensed blow on a story follower is still spared', fr.decide({ story = true, licensed = false, content = true, follower = true, friendlyHits = 1 }) == 'spare')
  local cpf = io.open('./openmw/files/data/scripts/mp/companion.lua'):read('*a')
  check('OT3-551: companion.lua counts its leader\'s blows into the verdict',
    cpf:find('if followsActor(attack.attacker) then', 1, true) ~= nil and cpf:find('info.follower, info.friendlyHits = true, friendlyHits[aid]', 1, true) ~= nil
    and cpf:find('local function followsActor(actor)', 1, true) < cpf:find('I.Combat.addOnHitHandler(guardedHit(', 1, true))

  local env = stubs.install({ system = true })
  package.loaded['scripts.mp.world'] = nil
  package.loaded['scripts.mp.variants'] = nil
  local combat = dofile('./openmw/files/data/scripts/mp/combat.lua')
  local holder = true
  combat.init({ puppetObjOf = function() return nil end, ownIdFn = function() return nil end,
    cellKeyOfObj = function() return '0,0' end, isHolderOf = function() return holder end, epochOf = function() return 7 end })
  combat.handlers.MP_StoryLicense({ actors = { 'crassius curio' }, players = { ['3'] = { 'crassius curio' }, ['4'] = {} } })
  local avatar = { id = 'av3', recordId = 'player' }
  combat.noteAvatarBody(avatar, true, 3)
  local crassius = { id = 'cc', recordId = 'Crassius Curio', contentFile = 'morrowind.esm', isValid = function() return true end }
  local rat = { id = 'rt', recordId = 'rat', contentFile = 'morrowind.esm', isValid = function() return true end }
  local function forks() local n = {} for _, e in ipairs(env.calls.events) do if e.name == 'ActorForkRequest' then n[#n + 1] = e.body end end return n end
  combat.onForkHit({ actor = crassius, attacker = avatar, damage = 30, successful = true })
  local f = forks()
  check('the withheld blow asks for the fork, with the hit replayed into the variant\'s health',
    #f == 1 and f[1].playerId == 3 and f[1].cellKey == '0,0' and f[1].epoch == 7 and f[1].ref == crassius
    and f[1].recordId == 'Crassius Curio' and f[1].hp.c == 70 and f[1].hp.b == 100, f[1] and tostring(f[1].hp and f[1].hp.c))
  combat.onForkHit({ actor = crassius, attacker = avatar, damage = 30, successful = true })
  check('a second swing within the resend window does not ask again', #forks() == 1)
  combat.onForkHit({ actor = crassius, attacker = { id = 'stranger' }, damage = 5, successful = true })
  check('a body that is not a player\'s avatar never asks', #forks() == 1)
  check('a licensed spell on the original is withheld and asks (no hp: the cast is re-rolled on the variant)',
    combat.forkGate(crassius, 3) == true)
  check('...an NPC source never forks', combat.forkGate(crassius, nil) == false)
  check('...an unlicensed player is the veto\'s, not a fork', combat.forkGate(crassius, 4) == false)
  check('OT3-270: an unlicensed player\'s spell on a peaceful unique actor forks too', combat.forkGate(rat, 4) == true)
  local copy = { id = 'cc2', recordId = 'Crassius Curio', isValid = function() return true end }
  check('...and a runtime copy (the variant itself) takes the spell', combat.forkGate(copy, 3) == false)
  local cp = io.open('./openmw/files/data/scripts/mp/companion.lua'):read('*a')
  check('companion.lua: a fork verdict withholds the blow and tells the global script',
    cp:find("elseif verdict == 'fork' then", 1, true) ~= nil and cp:find("core.sendGlobalEvent('mpForkHit'", 1, true) ~= nil
    and cp:find('fr.actorInfo(self.object, types)', 1, true) ~= nil)
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('global.lua routes mpForkHit to combat.onForkHit', gl:find('combat.onForkHit(data)', 1, true) ~= nil)
  local cb = io.open('./openmw/files/data/scripts/mp/combat.lua'):read('*a')
  check('MP_CombatSpellHit asks forkGate after the licence check, for a harmful cast only (OT3-550)',
    cb:find('if combat.castHarms(data) and combat.forkGate(victim, data.attackerId) then', 1, true) ~= nil)
  -- OT3-550: a heal or a cure on a peaceful NPC is no attack: it never forks into a fight.
  env.core.magic = env.core.magic or {}
  env.core.magic.effects = { records = { restorehealth = { harmful = false }, curecommondisease = { harmful = false },
    firedamage = { harmful = true } } }
  local heal = { { id = 'restorehealth' } }
  local mixed = { { id = 'firedamage' }, { id = 'restorehealth' } }
  check('OT3-550: a heal harms nobody', combat.castHarms({ spellId = 'x' }, heal) == false)
  check('OT3-550: a cure harms nobody', combat.castHarms({ spellId = 'x' }, { { id = 'curecommondisease' } }) == false)
  check('OT3-550: a fire bite harms', combat.castHarms({ spellId = 'x' }, { { id = 'firedamage' } }) == true)
  check('OT3-550: a mixed cast harms; only its heal index does not', combat.castHarms({ spellId = 'x' }, mixed) == true
    and combat.castHarms({ spellId = 'x', indexes = { 1 } }, mixed) == false and combat.castHarms({ spellId = 'x', indexes = { 0 } }, mixed) == true)
  check('OT3-550: a cast its sender calls beneficial lands no harm', combat.castHarms({ spellId = 'x', beneficial = true }, mixed) == false)
  check('OT3-550: an unreadable effect counts as harmful', combat.castHarms({ spellId = 'x' }, { { id = 'nosuch' } }) == true)
  -- OT3-553: a forked victim's friends come to its aid: every live non-avatar actor near it is asked
  -- whether it sides with the victim; a yes that would fork on this player's blow joins the fork.
  check('OT3-553 siderJoins: a peaceful content sider joins', fr.siderJoins({ content = true, fight = 30 }) == true)
  check('OT3-553 siderJoins: a hostile-by-default sider already fights in the shared world', fr.siderJoins({ content = true, fight = 90 }) == false)
  check('OT3-553 siderJoins: an unlicensed story sider stays out; a licensed one joins',
    fr.siderJoins({ story = true, licensed = false, content = true }) == false and fr.siderJoins({ story = true, licensed = true, content = true }) == true)
  check('OT3-553 siderJoins: no friendly-hit grace (nobody struck it), and a corpse, a levelled spawn or garbage never joins',
    fr.siderJoins({ content = true, follower = true, friendlyHits = 1 }) == true and fr.siderJoins({ content = true, dead = true }) == false
    and fr.siderJoins({ content = false }) == false and fr.siderJoins(nil) == false)
  local vmt = {}
  vmt.__sub = function(p, q) return setmetatable({ x = p.x - q.x, y = p.y - q.y, z = p.z - q.z }, vmt) end
  vmt.__index = { length = function(v) return math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z) end }
  local function at(x) return setmetatable({ x = x, y = 0, z = 0 }, vmt) end
  local room, other = { isExterior = false, name = 'room' }, { isExterior = false, name = 'other' }
  local asked = {}
  local function actorAt(id, cell, x, extra)
    local o = { id = id, recordId = id, contentFile = 'morrowind.esm', cell = cell, position = at(x), isValid = function() return true end,
      sendEvent = function(self, name, body) asked[#asked + 1] = { who = self.id, name = name, body = body } end }
    for k, v in pairs(extra or {}) do o[k] = v end
    return o
  end
  local victim = actorAt('vic', room, 0)
  local guar = actorAt('guar', room, 300)
  local far = actorAt('far', room, 9000)
  local elsewhere = actorAt('else', other, 10)
  local avBody = actorAt('av9', room, 50)
  combat.noteAvatarBody(avBody, true, 9)
  env.world.activeActors = { victim, guar, far, elsewhere, avBody }
  holder = true
  env.calls.events = {}
  local leader = actorAt('lead', room, 100)
  combat.onForkHit({ actor = victim, attacker = avBody, damage = 10, successful = true, leaders = { leader } })
  local whoAsked = {}
  for _, e in ipairs(asked) do whoAsked[#whoAsked + 1] = e.who .. ':' .. e.name end
  check('OT3-553: the fork asks the actors near the victim (not it, not an avatar, not another room, not out of range) whether they side with it',
    table.concat(whoAsked, ',') == 'guar:mpForkSider' and asked[1].body.victim == victim and asked[1].body.playerId == 9, table.concat(whoAsked, ','))
  local fs = forks()
  check('OT3-553: the victim forks first, then the NPC it follows joins as its ally (allyOf, no blow, its own health)',
    #fs == 2 and fs[1].ref == victim and fs[1].allyOf == nil and fs[2].ref == leader and fs[2].allyOf == victim and fs[2].playerId == 9
    and fs[2].hp ~= nil and fs[2].hp.c == fs[2].hp.b, tostring(#fs))
  combat.onForkSider({ actor = guar, victim = victim, playerId = 9 })
  fs = forks()
  check('OT3-553: a follower that answers yes joins the fork as the victim\'s ally', #fs == 3 and fs[3].ref == guar and fs[3].allyOf == victim)
  check('OT3-553: an avatar never joins as a sider', combat.onForkSider({ actor = avBody, victim = victim, playerId = 9 }) == false)
  check('OT3-553: a story sider the player is not licensed for stays out',
    combat.onForkSider({ actor = actorAt('cc9', room, 10, { recordId = 'Crassius Curio' }), victim = victim, playerId = 9 }) == false)
  asked = {}
  combat.onForkHit({ actor = victim, attacker = avBody, damage = 10, successful = true })
  check('OT3-553: no fork asked (the resend window) -> nobody is asked to side', #asked == 0)
  local cps = io.open('./openmw/files/data/scripts/mp/companion.lua'):read('*a')
  local gls = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('OT3-553: companion.lua answers mpForkSider only when it follows or escorts the victim, and sends its NPC leaders with the hit',
    cps:find("if followsActor(data.victim) then", 1, true) ~= nil and cps:find("core.sendGlobalEvent('mpForkSiderYes'", 1, true) ~= nil
    and cps:find('leaders = npcLeaders(avatars)', 1, true) ~= nil)
  check('OT3-553: global.lua routes mpForkSiderYes to combat.onForkSider', gls:find('combat.onForkSider(data)', 1, true) ~= nil)
  check('OT3-553: a spell fork asks the siders too', cb:find('then combat.askSiders(victim, tonumber(attackerId)) end', 1, true) ~= nil)
  holder = false
  check('a peer that does not hold the cell never asks', combat.requestFork({ id = 'z', recordId = 'x', isValid = function() return true end }, 3) == false)
end

print('OT3-289 the attacker\'s own landed hit on an NPC puppet plays its feel at swing time, once')
do
  local names = { 'openmw.core', 'openmw.self', 'openmw.types', 'openmw.interfaces', 'openmw.mp', 'openmw.animation',
    'openmw.storage', 'scripts.mp.interp' }
  local saved = {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  local now = 100
  local sounds, bloods, flinches, mirrors = {}, {}, {}, {}
  local flag = nil -- the server's hitPrediction as global.lua stored it (nil = never said)
  local tags = {} -- object -> phase keys (mp.refPhases)
  local hp, ft = { current = 100, base = 100 }, { current = 100, base = 100 }
  local onHit
  local me = { controls = {}, position = { x = 0, y = 0, z = 0 }, object = { recordId = 'rat' }, enableAI = function() end }
  local player = { recordId = 'player', isPlayer = true }
  local npc = { recordId = 'guard' }
  package.loaded['openmw.core'] = { getRealTime = function() return now end,
    sound = { playSound3d = function(s) sounds[#sounds + 1] = s end }, sendGlobalEvent = function() end }
  package.loaded['openmw.self'] = me
  package.loaded['openmw.types'] = { Actor = { stats = { dynamic = {
      health = function() return hp end, fatigue = function() return ft end, magicka = function() return nil end },
      attributes = { speed = function() return { base = 1 } end } } },
    Player = { objectIsInstance = function(o) return o == player end } }
  package.loaded['openmw.interfaces'] = { Combat = { addOnHitHandler = function(f) onHit = f end,
    spawnBloodEffect = function(p) bloods[#bloods + 1] = p end } }
  package.loaded['openmw.mp'] = mpStub({ set = function(k, v) mirrors[k] = v end,
    refPhases = function(o) return tags[o] or {} end })
  package.loaded['openmw.animation'] = { PRIORITY = { Hit = 3 }, hasGroup = function() return true end,
    playBlended = function(_, g) flinches[#flinches + 1] = g end }
  package.loaded['openmw.storage'] = { globalSection = function()
    return { get = function(_, k) if k == 'hitPrediction' then return flag end end } end }
  package.loaded['scripts.mp.interp'] = nil
  local function load(init)
    onHit = nil
    local s = dofile('./openmw/files/data/scripts/mp/puppet.lua')
    s.engineHandlers.onInit(init)
    return s
  end
  local function reset() sounds, bloods, flinches = {}, {}, {} end
  local function swing(attacker, dmg)
    return onHit({ attacker = attacker, successful = true, damage = dmg or { health = 10 },
      sourceType = 'melee', hitPos = { x = 1, y = 2, z = 3 }, weapon = { recordId = 'iron dagger' } })
  end
  local function count(list, v) local n = 0; for _, x in ipairs(list) do if x == v then n = n + 1 end end return n end

  local pup = load({ actorKey = 'o:rat' })
  reset()
  local ret = swing(player)
  check('a landed local hit on an NPC puppet still cancels local damage', ret == false)
  check('...and plays the hit sound, blood and a flinch at once, exactly once',
    count(sounds, 'Health Damage') == 1 and #bloods == 1 and #flinches == 1 and mirrors.hitPredicted == '1',
    string.format('sounds=%d blood=%d flinch=%d', #sounds, #bloods, #flinches))
  check('no health, fatigue or death is predicted', hp.current == 100 and ft.current == 100)
  -- The peer's bar drop confirms it 250 ms later: no second sound/blood/flinch.
  now = now + 0.25
  pup.eventHandlers.MP_Stats({ hp = { c = 90, b = 100 }, ft = { c = 100, b = 100 } })
  check('the confirming drop plays nothing a second time',
    count(sounds, 'Health Damage') == 1 and #bloods == 1 and #flinches == 1,
    string.format('sounds=%d blood=%d flinch=%d', #sounds, #bloods, #flinches))
  check('the health comes from the peer\'s drop', hp.current == 90)
  -- One prediction answers ONE drop: a later drop (another source) plays as before.
  now = now + 0.2
  pup.eventHandlers.MP_Stats({ hp = { c = 80, b = 100 }, ft = { c = 100, b = 100 } })
  check('a second, unpredicted drop plays its feel as before', count(sounds, 'Health Damage') == 2 and #flinches == 2)
  -- A predicted hit the peer never confirms: nothing more, and a much later drop plays normally.
  reset(); now = now + 5
  swing(player)
  now = now + 3
  pup.eventHandlers.MP_Stats({ hp = { c = 70, b = 100 }, ft = { c = 100, b = 100 } })
  check('an unconfirmed prediction expires: a drop seconds later plays its own feel',
    count(sounds, 'Health Damage') == 2 and #flinches == 2)
  -- A miss, an NPC's blow, a likely killing blow.
  reset(); now = now + 5
  onHit({ attacker = player, successful = false, damage = { health = 10 }, sourceType = 'melee' })
  check('a local miss predicts nothing', #sounds == 0 and #flinches == 0)
  swing(npc)
  check('another actor\'s blow on the puppet predicts nothing', #sounds == 0 and #flinches == 0)
  hp.current = 8
  swing(player)
  check('a blow that looks fatal plays the sound but no flinch (death is the peer\'s)',
    count(sounds, 'Health Damage') == 1 and #flinches == 0)
  hp.current = 100
  -- Phases: a tagged target outside the attacker's phase gets nothing.
  reset(); now = now + 5
  tags[me.object] = { 'q1:a' }; tags[player] = { 'q1:b' }
  swing(player)
  check('no predicted hit on a ref outside the attacker\'s phase', #sounds == 0 and #flinches == 0)
  tags[player] = { 'q1:a' }
  swing(player)
  check('...and the same ref in a shared phase is predicted', count(sounds, 'Health Damage') == 1)
  tags = {}
  -- Flag off: today's behaviour (nothing at swing time, the drop plays the feel).
  reset(); now = now + 5; flag = false
  swing(player)
  check('hitPrediction=false predicts nothing at swing time', #sounds == 0 and #flinches == 0 and #bloods == 0)
  now = now + 0.25
  pup.eventHandlers.MP_Stats({ hp = { c = 90, b = 100 }, ft = { c = 100, b = 100 } })
  check('...and the bar drop plays the feel as before', count(sounds, 'Health Damage') == 1 and #flinches == 1 and #bloods == 1)
  flag = nil
  -- A remote PLAYER's puppet (PvP) is out of scope: untouched.
  local fr = load({ playerId = 7 })
  reset(); now = now + 5
  swing(player)
  check('nothing is predicted on another player\'s puppet', #sounds == 0 and #flinches == 0)
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
  local nl = io.open('./openmw/files/data/scripts/mp/net.lua'):read('*a')
  check('net.lua stores the server\'s hitPrediction flag for puppet.lua (absent = on)',
    nl:find("globalSection('mpCombat'):set('hitPrediction', net.flags.hitPrediction ~= false)", 1, true) ~= nil)
end

-- OT3-286: every quest-script effect on a ref is noted at its opcode, client and peer alike, and
-- goes out as one ScriptEffect (not applied by the server yet).
print('OT3-286 the engine reports every quest ref effect as a ScriptEffect')
do
  local S = './openmw/apps/openmw/'
  local function src(f) return io.open(S .. f):read('*a') end
  local hp, pp, lb = src('mwmp/puppets.hpp'), src('mwmp/puppets.cpp'), src('mwmp/luabindings.cpp')
  local ce, me, se = src('mwscript/containerextensions.cpp'), src('mwscript/miscextensions.cpp'), src('mwscript/statsextensions.cpp')
  local te, ae = src('mwscript/transformationextensions.cpp'), src('mwscript/aiextensions.cpp')
  local sm, dm = src('mwscript/scriptmanagerimp.cpp'), src('mwdialogue/dialoguemanagerimp.cpp')
  check('AddItem / RemoveItem on a ref note the item and count',
    ce:find('MWMP::effectNote("additem", ptr)', 1, true) ~= nil and ce:find('MWMP::effectNote("removeitem", ptr)', 1, true) ~= nil
    and select(2, ce:gsub('note.mRecordId = item.getRefIdString%(%);', '')) == 2)
  check('SetDelete, Lock and Unlock are noted at their opcodes',
    me:find('MWMP::effectNote("setdelete", ptr)', 1, true) ~= nil and me:find('MWMP::effectNote("lock", ptr)', 1, true) ~= nil
    and me:find('MWMP::effectNote("unlock", ptr)', 1, true) ~= nil and me:find('note.mLevel = lockLevel;', 1, true) ~= nil)
  check('a script taking health to zero is a script kill (SetHealth, ModHealth, ModCurrentHealth)',
    se:find('MWMP::effectNote("kill", ptr)', 1, true) ~= nil and select(2, se:gsub('noteScriptKill%(ptr, mIndex, ', '')) == 3)
  check('every script move of a world ref is noted with where it went (Position, PositionCell, SetPos, Move, MoveWorld, SetAtStart)',
    te:find('MWMP::effectNote("move", moved)', 1, true) ~= nil and te:find('note.mDestCellKey = MWMP::cellKeyOf(*moved.getCell());', 1, true) ~= nil
    and select(2, te:gsub('noteMoveEffect%(', '')) >= 7)
  check('AI packages that send an actor somewhere are noted (travel, follow, escort, wander)',
    ae:find('noteAiEffect(ptr, "travel"', 1, true) ~= nil and select(2, ae:gsub('noteAiEffect%(ptr, "follow"', '')) == 2
    and select(2, ae:gsub('noteAiEffect%(ptr, "escort"', '')) == 2 and ae:find('noteAiEffect(ptr, "wander"', 1, true) ~= nil)
  check('StartCombat and StopCombat note the fight with its target, beside the scriptcombat claim',
    select(2, ae:gsub('MWMP::effectNote%("combat", actor%)', '')) >= 2 and ae:find('note.mTarget = targetID.getRefIdString();', 1, true) ~= nil
    and ae:find('MWMP::recordScriptNote({ "scriptcombat"', 1, true) ~= nil)
  check('effects skip the player, avatars and player puppets, and need multiplayer',
    (pp:match('bool notesEffectOn%(const MWWorld::Ptr& target%)(.-)\n    }') or ''):find('return !isAvatar(ref) && !isPlayerPuppet(ref);', 1, true) ~= nil)
  check('every note names the script that was running (ScriptManager::run, dialogue results)',
    pp:find('note.mScript = runningScript();', 1, true) ~= nil
    and sm:find('MWMP::ScriptRunScope runScope(name.getRefIdString());', 1, true) ~= nil
    and dm:find('MWMP::ScriptRunScope runScope("@dialogue:"', 1, true) ~= nil
    and hp:find('std::string mScript;', 1, true) ~= nil)
  check('a looping effect is one pending note per (kind, ref, item), under its own cap',
    pp:find('if (isEffectKind(note.mKind))', 1, true) ~= nil and pp:find('if (effects >= sMaxEffectNotes)', 1, true) ~= nil
    and pp:find('? pending.mCount + note.mCount', 1, true) ~= nil)
  check('takeScriptNotes hands Lua the effect args and the script',
    lb:find('e["destCellKey"] = n.mDestCellKey;', 1, true) ~= nil and lb:find('e["target"] = n.mTarget;', 1, true) ~= nil
    and lb:find('e["level"] = n.mLevel;', 1, true) ~= nil and lb:find('e["script"] = n.mScript;', 1, true) ~= nil)
  local av = io.open('./openmw/files/data/scripts/mp/avatars.lua'):read('*a')
  check('the note poller routes effect kinds to objects.onScriptEffect and coalesces them while metered',
    av:find('objects.onScriptEffect(n) -- OT3-286', 1, true) ~= nil and av:find('local function queueNote(n)', 1, true) ~= nil
    and av:find('if n._effectKey then pendingEffects[n._effectKey] = nil end', 1, true) ~= nil)

  -- Behaviour: objects.onScriptEffect builds the wire event.
  fresh()
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  local env = stubs.install({ system = false })
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return '0,0' end, noticeFn = function() end })
  local npc = { id = 'fargoth', contentFile = 'morrowind.esm', recordId = 'fargoth' }
  local function last() return env.calls.events[#env.calls.events] end
  objects.onScriptEffect({ kind = 'additem', ref = npc, cellKey = 'seyda neen', recordId = 'misc_ring', count = 2, script = '@dialogue:fargoth' })
  local e = last()
  check('an AddItem note becomes ScriptEffect {kind, ref, cellKey, args, script}',
    e and e.name == 'ScriptEffect' and e.body.kind == 'additem' and e.body.ref == npc and e.body.cellKey == 'seyda neen'
    and e.body.args.item == 'misc_ring' and e.body.args.count == 2 and e.body.script == '@dialogue:fargoth')
  objects.onScriptEffect({ kind = 'move', ref = npc, cellKey = '-2,-9', x = 1, y = 2, z = 3, rotZ = 0.5, destCellKey = 'balmora', cellName = 'Balmora' })
  e = last()
  check('a move carries the cell it left and where it went', e.body.kind == 'move' and e.body.cellKey == '-2,-9'
    and e.body.args.destCellKey == 'balmora' and e.body.args.x == 1 and e.body.args.rotZ == 0.5)
  objects.onScriptEffect({ kind = 'lock', ref = npc, cellKey = '-2,-9', level = 50 })
  check('a lock carries its level', last().body.args.level == 50)
  local n0 = #env.calls.events
  objects.onScriptEffect({ kind = 'kill', ref = npc, cellKey = 'Imperial Prison Ship' })
  objects.onScriptEffect({ kind = 'enable', ref = npc, cellKey = '-2,-9' })
  objects.onScriptEffect({ kind = 'kill', ref = npc })
  check('chargen cells, non-effect kinds and keyless notes send nothing', #env.calls.events == n0, tostring(#env.calls.events - n0))
end

-- OT3-283: the peer keeps the causing player through a script run and stamps it on what goes out.
print('OT3-283 peer events carry the causing character')
do
  local S = './openmw/apps/openmw/'
  local function src(f) return io.open(S .. f):read('*a') end
  local hp, pp, lb = src('mwmp/puppets.hpp'), src('mwmp/puppets.cpp'), src('mwmp/luabindings.cpp')
  local me, se, en, gs = src('mwscript/miscextensions.cpp'), src('mwscript/statsextensions.cpp'), src('engine.cpp'), src('mwscript/globalscripts.cpp')
  local mm, npc, cr = src('mwmechanics/mechanicsmanagerimp.cpp'), src('mwclass/npc.cpp'), src('mwclass/creature.cpp')
  local act = lb:match('api%["activateForScript"%](.-)\n        };') or ''
  check('a forwarded activation notes its player on the ref when OnActivate is buffered, and runs the default action as theirs',
    act:find('noteRefCause(ptr.getCellRef().getRefNum(), CauseTrigger::Activate, causer);', 1, true) ~= nil
    and act:find('ScriptRunScope scope("@activate", causer);', 1, true) ~= nil and act:find('sol::optional<int> by', 1, true) ~= nil)
  local oa = me:match('class OpOnActivate(.-)\n        };') or ''
  check('the activation cause is consumed when the script reads OnActivate as 1 (current for the rest of that run)',
    oa:find('if (activated)\n                    MWMP::consumeRefCause(ptr.getCellRef().getRefNum(), MWMP::CauseTrigger::Activate);', 1, true) ~= nil)
  local ctor = pp:match('ScriptRunScope::ScriptRunScope%(std::string scriptId, int causer%)(.-)\n    }') or ''
  local dtor = pp:match('ScriptRunScope::~ScriptRunScope%(%)(.-)\n    }') or ''
  check('a run scope restores the outer causer when it ends, so a cause never outlives its run',
    ctor:find('if (causer >= 0)', 1, true) ~= nil and dtor:find('sCauser = mPrevCauser;', 1, true) ~= nil)
  check('each local script run starts with no causer; an avatar hit is consumed by the next run',
    (en:match('executeLocalScripts%(%)(.-)\n}') or ''):find('MWMP::ScriptRunScope runScope(script.first.getRefIdString(), 0);', 1, true) ~= nil
    and en:find('MWMP::consumeRefCause(script.second.getCellRef().getRefNum(), MWMP::CauseTrigger::Hit);', 1, true) ~= nil)
  check('a global started for a player runs as theirs until it stops',
    gs:find('MWMP::globalScriptCauser(script.first.getRefIdString())', 1, true) ~= nil
    and gs:find('MWMP::forgetGlobalScriptCauser(script.first.getRefIdString());', 1, true) ~= nil
    and lb:find('setGlobalScriptCauser(script.getRefIdString(), causer);', 1, true) ~= nil
    and me:find('MWMP::setGlobalScriptCauser(name.getRefIdString(), MWMP::currentCauser());', 1, true) ~= nil)
  check('an avatar kill / hit notes its player for OnDeath / OnMurder / OnPCHitMe',
    mm:find('MWMP::noteRefCause(victim.getCellRef().getRefNum(), MWMP::CauseTrigger::Death, killer);', 1, true) ~= nil
    and select(2, se:gsub('MWMP::CauseTrigger::Death%)', '')) == 2
    and npc:find('MWMP::CauseTrigger::Hit, hitter);', 1, true) ~= nil and cr:find('MWMP::CauseTrigger::Hit, hitter);', 1, true) ~= nil)
  check('pending causes expire and are bounded', pp:find('constexpr int sCauseTtlSeconds = 30;', 1, true) ~= nil
    and pp:find('if (v.size() >= sMaxCauses)', 1, true) ~= nil)
  check('every note carries the causer current when it was recorded', pp:find('note.mBy = currentCauser();', 1, true) ~= nil
    and hp:find('int mBy = 0;', 1, true) ~= nil and lb:find('e["by"] = n.mBy;', 1, true) ~= nil
    and lb:find('api["currentCauser"]', 1, true) ~= nil and lb:find('api["setAvatarPlayer"]', 1, true) ~= nil)
  local MP = './openmw/files/data/scripts/mp/'
  local gl = io.open(MP .. 'global.lua'):read('*a')
  local pl = io.open(MP .. 'player.lua'):read('*a')
  local q = io.open(MP .. 'quests.lua'):read('*a')
  check('the peer maps each avatar body to its player id (and forgets it on despawn)',
    gl:find('pcall(mp.setAvatarPlayer, obj, id)', 1, true) ~= nil and gl:find('pcall(mp.setAvatarPlayer, p.obj, 0)', 1, true) ~= nil)
  check('the journal hook reads the causer inside the run and the global hook too',
    pl:find('mp.currentCauser and mp.currentCauser() or 0', 1, true) ~= nil
    and gl:find('quests.onQuestUpdate(data.questId, data.stage, data.by)', 1, true) ~= nil
    and q:find("outbox.send('JournalEntry', { questId = questId, index = stage, by = causerArg(by) })", 1, true) ~= nil
    and q:find('by = globalCauser[name] })', 1, true) ~= nil)

  -- Behaviour: the peer stamps `by`; a human never does.
  for _, system in ipairs({ true, false }) do
    fresh()
    package.loaded['scripts.mp.objects'] = nil
    package.loaded['scripts.mp.world'] = nil
    local env = stubs.install({ system = system })
    local ty = package.loaded['openmw.types']
    ty.Weapon = ty.Weapon or {}
    ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
    local objects = require('scripts.mp.objects')
    objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return '0,0' end, noticeFn = function() end })
    local npc = { id = 'fargoth', contentFile = 'morrowind.esm', recordId = 'fargoth' }
    local function last() return env.calls.events[#env.calls.events] end
    objects.onScriptEffect({ kind = 'kill', ref = npc, cellKey = 'seyda neen', script = 'fargothscript', by = 3 })
    local e1 = last()
    objects.onScriptNote({ kind = 'enable', ref = npc, cellKey = 'seyda neen', on = false, script = 'fargothscript', by = 3 })
    local e2 = last()
    if system then
      check('the peer puts the causer on ScriptEffect and ObjectEnabled', e1.body.by == 3 and e2.name == 'ObjectEnabled' and e2.body.by == 3)
    else
      check('a human never sends a by (it IS the causer)', e1.body.by == nil and e2.name == 'ObjectEnabled' and e2.body.by == nil)
    end
  end
end

-- OT3-267: the holder sends phase-tagged actors in their own batches, tag-set id in the epoch's
-- high byte; an unphased cell sends exactly one untagged batch and never reads a tag.
print('OT3-267 actors.lua splits a phased cell\'s batch by tag set; an unphased cell is unchanged')
do
  fresh()
  package.loaded['scripts.mp.actors'] = nil
  package.loaded['scripts.mp.retry'] = nil
  local env = stubs.install({ system = true })
  env.types.Player.objectIsInstance = function() return false end
  env.types.NPC = env.types.NPC or {}
  env.types.NPC.objectIsInstance = function() return true end
  local hadUnpack = table.unpack
  table.unpack = table.unpack or unpack -- the engine's LuaJIT has it (5.2 compat); this runner may not
  package.loaded['scripts.mp.quests'] = { isTalkingTo = function() return false end }
  local sent, reads, tags = {}, 0, {}
  env.mp.sendActorMoveBatch = function(epoch, list)
    local ids = {}
    for _, e in ipairs(list) do ids[#ids + 1] = e.obj.id end
    table.sort(ids)
    sent[#sent + 1] = { epoch = epoch, ids = table.concat(ids, ',') }
  end
  env.mp.refPhases = function(obj) reads = reads + 1; return tags[obj.id] or {} end
  local function npc(id)
    local o = { id = id, recordId = 'guard', contentFile = 'morrowind.esm', count = 1,
      cell = { isExterior = true, gridX = 3, gridY = 4 }, position = { x = 1, y = 2, z = 3 },
      rotation = { getYaw = function() return 0 end, getPitch = function() return 0 end } }
    function o:isValid() return true end
    function o:addScript() end
    function o:sendEvent() end
    return o
  end
  package.loaded['openmw.world'].activeActors = { npc('a'), npc('b'), npc('c'), npc('d') }
  local actors = require('scripts.mp.actors')
  actors.init({ ownIdFn = function() return 7 end, netIdOf = function() return nil end,
    playerIdOf = function() return nil end, isMpPuppetFn = function() return false end,
    ownCellKeyFn = function() return '3,4' end })
  actors.handlers.MP_ActorAuthorityGrant({ cellKey = '3,4', epoch = 5 })
  local function frame(t)
    sent = {}
    local ok, err = pcall(actors.tick, t)
    if not ok then print('  tick error: ' .. tostring(err)) end
    table.sort(sent, function(x, y) return x.epoch < y.epoch end)
    local out = {}
    for _, b in ipairs(sent) do out[#out + 1] = b.epoch .. ':' .. b.ids end
    return table.concat(out, ' ')
  end
  check('unphased: one untagged batch with every actor', frame(10) == '5:a,b,c,d', frame(10.05))
  check('unphased: no tag is read', reads == 0, tostring(reads))
  -- c is only in phase K1; d is in base and K2 (dead for K1's viewers); a, b untagged.
  tags.c = { 'K1' }
  tags.d = { 'K2', 'base' }
  actors.handlers.MP_ActorPhaseSets({ cellKey = '3,4', sets = { K1 = 1, ['K2+base'] = 2, ['base'] = 3 } })
  local U = 16777216
  check('phased: untagged batch, then one batch per tag set with the id in the high byte',
    frame(11) == ('5:a,b ' .. (5 + U) .. ':c ' .. (5 + 2 * U) .. ':d'), frame(11.05))
  tags.d = { 'base', 'Kx' } -- a set the server has not named
  check('a tagged actor whose set has no id is held back, never sent untagged',
    frame(13) == ('5:a,b ' .. (5 + U) .. ':c'), frame(13.05))
  actors.handlers.MP_ActorPhaseSets({ cellKey = '3,4', sets = {} })
  local before = reads
  check('cleared: back to one batch and no tag reads', frame(14) == '5:a,b,c,d' and reads == before, frame(14.05))
  local src = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check('an epoch past 2^24 holds tagged actors back', src:find('elseif tagId and epoch < TAG_EPOCH_UNIT then', 1, true) ~= nil)
  table.unpack = hadUnpack
  package.loaded['scripts.mp.quests'] = nil
  package.loaded['scripts.mp.actors'] = nil
end

print('OT3-288 SimAnchors: the idle flag reaches the engine binding')
do
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('MP_SimAnchors passes idle = true through per anchor',
    gl:find('idle = a.idle == true', 1, true) ~= nil)
  local lb = io.open('./openmw/apps/openmw/mwmp/luabindings.cpp'):read('*a')
  check('mp.setSimAnchors splits idle anchors into their own list',
    lb:find('(*a)["idle"]', 1, true) ~= nil and lb:find('setSimAnchors(out, rooms, idle)', 1, true) ~= nil)
end

-- OT3-290: activating a world-script object. Forwarded only when its script reads OnActivate;
-- the peer never runs a default action as its own player; the activating client runs it.
print('OT3-290 activating a world-script object')
do
  local S = './openmw/apps/openmw/'
  local function src(f) return io.open(S .. f):read('*a') end
  local wb, me, lb, pp = src('mwlua/worldbindings.cpp'), src('mwscript/miscextensions.cpp'), src('mwmp/luabindings.cpp'), src('mwmp/puppets.cpp')
  local std = wb:match('api%["_runStandardActivationAction"%](.-)\n        };') or ''
  check('a client forwards only a world script that reads OnActivate',
    std:find('MWMP::ScriptClass::World\n                    && MWMP::scriptUsesOnActivate(script.getRefIdString()))', 1, true) ~= nil)
  check('every other world-script object falls through to the single-player activation',
    (std:find('return;\n                }\n            }', 1, true) or math.huge) < (std:find('getRefData().activate()', 1, true) or 0))
  check('an empty on-activate list (older server) forwards every world script; the class table clears it',
    pp:find('return set.empty() || set.count(', 1, true) ~= nil and pp:find('onActivateScripts().clear();', 1, true) ~= nil)
  local op = me:match('class OpActivate(.-)\n        };') or ''
  check('MWScript Activate on the peer notes defaultactivate and never executes for its own player',
    (op:find('if (MWMP::isSimPeer())', 1, true) or math.huge) < (op:find('context.executeActivation', 1, true) or 0)
    and op:find('MWMP::effectNote("defaultactivate", ptr)', 1, true) ~= nil and op:match('defaultactivate", ptr%)%);%s*return;') ~= nil)
  local act = lb:match('api%["activateForScript"%](.-)\n        };') or ''
  check('a forwarded activation the script does not take is reported, not run on the peer',
    act:find('recordScriptNote(effectNote("defaultactivate", ptr));', 1, true) ~= nil and act:find('->execute(', 1, true) == nil)
  local rd = lb:match('api%["runDefaultActivation"%](.-)\n        };') or ''
  check('runDefaultActivation runs the standard action directly: no forward, no OnActivate buffering',
    rd:find('->execute(player)', 1, true) ~= nil and rd:find('recordScriptNote', 1, true) == nil
    and rd:find('getRefData().activate()', 1, true) == nil)

  local function boot(system)
    fresh()
    package.loaded['scripts.mp.quests'] = nil
    local env = stubs.install({ system = system })
    local q = require('scripts.mp.quests')
    q.init({ playerFn = function() return nil end })
    return env, q
  end
  local function evs(env, name)
    local out = {}
    for _, e in ipairs(env.calls.events) do if e.name == name then out[#out + 1] = e.body end end
    return out
  end
  local valid = { isValid = function() return true end, contentFile = 'morrowind.esm' }
  local gone = { isValid = function() return false end }

  -- OT3-552: an activation note's object is sent by its WIRE address. A runtime object's RefNum
  -- is a dynamic index only this engine gave out; sent raw, the receiver resolved its own object
  -- of that number. Net id first, a content ref as before, a fork's body as its original.
  do
    local env1, q1 = boot(false)
    local runtime = { id = 'rt1', isValid = function() return true end }
    q1.init({ playerFn = function() return nil end, netIdOf = function(o) return o == runtime and 4242 or nil end })
    q1.noteScriptActivate({ kind = 'scriptactivate', ref = runtime, cellKey = '3,4' })
    local sa = evs(env1, 'ScriptActivate')
    check('a runtime object is activated by its net id, not its local RefNum (OT3-552)',
      #sa == 1 and sa[1].net == 4242 and sa[1].ref == nil)
    q1.noteScriptActivate({ kind = 'scriptactivate', ref = valid, cellKey = '3,4' })
    sa = evs(env1, 'ScriptActivate')
    check('...a content ref still goes as its ref', #sa == 2 and sa[2].ref == valid and sa[2].net == nil)
    local unnamed = { id = 'rt2', isValid = function() return true end }
    q1.noteScriptActivate({ kind = 'scriptactivate', ref = unnamed, cellKey = '3,4' })
    check('...an object nobody else can resolve is not sent at all', #evs(env1, 'ScriptActivate') == 2)
    local env2, q2 = boot(true)
    q2.init({ playerFn = function() return nil end, netIdOf = function(o) return o == runtime and 4242 or nil end })
    q2.noteDefaultActivate({ kind = 'defaultactivate', ref = runtime, cellKey = '3,4', by = 5 })
    local da = evs(env2, 'ScriptDefaultActivate')
    check('the peer hands a runtime object back by net id with its causer (OT3-552)',
      #da == 1 and da[1].net == 4242 and da[1].ref == nil and da[1].by == 5)
    q2.noteDefaultActivate({ kind = 'defaultactivate', ref = unnamed, cellKey = '3,4', by = 5 })
    check('...and never an unaddressable one', #evs(env2, 'ScriptDefaultActivate') == 1)
    local qs = io.open('./openmw/files/data/scripts/mp/quests.lua'):read('*a')
    local na = qs:match('local function noteAddr%(obj%)(.-)\nend') or ''
    check('a fork body is addressed as its original', na:find('variants.originalOf(obj)', 1, true) ~= nil)
  end

  -- The class table carries the list into the engine, after setScriptClasses.
  local env, q = boot(false)
  local order = {}
  env.mp.setScriptClasses = function() order[#order + 1] = 'classes' end
  env.mp.setScriptsUsingOnActivate = function(ids) order[#order + 1] = 'onactivate:' .. table.concat(ids, ',') end
  q.handlers.MP_ScriptClasses({ world = { 'crank', 'lookout' }, worldOnActivate = { 'crank' }, part = 1, parts = 2 })
  q.handlers.MP_ScriptClasses({ world = {}, worldOnActivate = { 'door' }, part = 2, parts = 2 })
  check('worldOnActivate is collected over the parts and set after the classes', #order == 2
    and order[1] == 'classes' and order[2] == 'onactivate:crank,door', table.concat(order, ' '))

  -- Peer: a defaultactivate note goes out with the causer; a human never sends one.
  env, q = boot(true)
  q.noteDefaultActivate({ kind = 'defaultactivate', ref = valid, cellKey = 'vivec, arena', by = 4 })
  local d = evs(env, 'ScriptDefaultActivate')
  check('the peer reports the default action for the causing player', #d == 1 and d[1].by == 4 and d[1].cellKey == 'vivec, arena')
  env, q = boot(false)
  q.noteDefaultActivate({ kind = 'defaultactivate', ref = valid, cellKey = 'vivec, arena', by = 4 })
  check('a client never reports a default action', #evs(env, 'ScriptDefaultActivate') == 0)

  -- Peer: a forwarded activation of an object it does not have bounces back as a local activation.
  env, q = boot(true)
  local fwd = 0
  env.mp.activateForScript = function() fwd = fwd + 1 end
  q.handlers.MP_ScriptActivate({ ref = gone, cellKey = '3,4', by = 7 })
  d = evs(env, 'ScriptDefaultActivate')
  check('the peer without the object hands it back to the player', fwd == 0 and #d == 1 and d[1].by == 7)
  q.handlers.MP_ScriptActivate({ ref = valid, cellKey = '3,4', by = 7 })
  check('the peer with the object feeds its OnActivate', fwd == 1 and #evs(env, 'ScriptDefaultActivate') == 1)

  -- Client: the result event runs the standard activation locally and sends nothing (no loop).
  env, q = boot(false)
  local ran, fwdC = {}, 0
  env.mp.runDefaultActivation = function(o) ran[#ran + 1] = o end
  env.mp.activateForScript = function() fwdC = fwdC + 1 end
  local n0 = #env.calls.events
  q.handlers.MP_ScriptDefaultActivate({ ref = valid, cellKey = 'vivec, arena' })
  check('the client runs the default action on the result event', #ran == 1 and ran[1] == valid)
  check('and forwards nothing back (no ScriptActivate, no loop)', #env.calls.events == n0 and fwdC == 0)
  q.handlers.MP_ScriptDefaultActivate({ ref = gone, cellKey = 'vivec, arena' })
  check('an object that is not here is ignored', #ran == 1)
  env, q = boot(true)
  ran = {}
  env.mp.runDefaultActivation = function(o) ran[#ran + 1] = o end
  q.handlers.MP_ScriptDefaultActivate({ ref = valid, cellKey = 'vivec, arena' })
  check('the peer never runs a default action from the server', #ran == 0)
end

-- OT3-292: OnDeath and peer-started client scripts reach the right character's client.
print('OT3-292 OnDeath to the credited clients; peer-started client scripts to the causer')
do
  local S = './openmw/apps/openmw/'
  local function src(f) return io.open(S .. f):read('*a') end
  local se, me, lb, pp = src('mwscript/statsextensions.cpp'), src('mwscript/miscextensions.cpp'), src('mwmp/luabindings.cpp'), src('mwmp/puppets.cpp')
  local od = se:match('class OpOnDeath(.-)\n        };') or ''
  check('a client-class script on a client reads OnDeath only with the server grant, once the actor is dead',
    od:find('if (MWMP::isClient())', 1, true) ~= nil and od:find('MWMP::ScriptClass::Client', 1, true) ~= nil
    and od:find('value = dead && MWMP::takeOnDeathGrant(ptr.getCellRef().getRefNum());', 1, true) ~= nil)
  check('a grant is consumed once, expires and is bounded', pp:find('constexpr int sDeathGrantTtlSeconds = 60;', 1, true) ~= nil
    and pp:find('if (v.size() >= sMaxDeathGrants)', 1, true) ~= nil and (pp:match('bool takeOnDeathGrant%(ESM::RefNum ref%)(.-)\n    }') or ''):find('v.erase(it);', 1, true) ~= nil)
  check('mp.grantOnDeath exists', lb:find('api["grantOnDeath"]', 1, true) ~= nil)
  local ss = me:match('class OpStartScript(.-)\n        };') or ''
  check('the peer notes a StartScript of a client-class script (causer stamped by recordScriptNote)',
    ss:find('MWMP::isSimPeer()', 1, true) ~= nil and ss:find('note.mKind = "clientstartscript";', 1, true) ~= nil)
  check('x->StartScript on the peer notes its content-ref target (never the dummy player)',
    ss:find('MWMP::effectNote("clientstartscript", target)', 1, true) ~= nil and ss:find('getRefNum().hasContentFile()', 1, true) ~= nil)
  local av = io.open('./openmw/files/data/scripts/mp/avatars.lua'):read('*a')
  check('the note poller routes clientstartscript and defaultactivate', av:find("n.kind == 'clientstartscript' then\n            quests.notePeerStartScript(n)", 1, true) ~= nil
    and av:find("n.kind == 'defaultactivate' then\n            quests.noteDefaultActivate(n)", 1, true) ~= nil)

  local function boot(system)
    fresh()
    package.loaded['scripts.mp.quests'] = nil
    local env = stubs.install({ system = system })
    local q = require('scripts.mp.quests')
    q.init({ playerFn = function() return nil end })
    return env, q
  end
  local function evs(env, name)
    local out = {}
    for _, e in ipairs(env.calls.events) do if e.name == name then out[#out + 1] = e.body end end
    return out
  end
  local env, q = boot(true)
  q.notePeerStartScript({ kind = 'clientstartscript', recordId = 'councilortopicshlaalu', by = 3 })
  local e = evs(env, 'PeerScriptStart')
  check('the peer forwards the client script with its causer', #e == 1 and e[1].script == 'councilortopicshlaalu' and e[1].by == 3)
  q.notePeerStartScript({ kind = 'clientstartscript', recordId = 'dbattackscript' })
  e = evs(env, 'PeerScriptStart')
  check('with no causer it still goes out, unattributed (the server counts and drops it)', #e == 2 and e[2].by == nil)
  local xref = { id = 'x7', recordId = 'dbattacker' }
  q.notePeerStartScript({ kind = 'clientstartscript', recordId = 'dbattackscript', by = 3, ref = xref, cellKey = '0,0' })
  e = evs(env, 'PeerScriptStart')
  check('x->StartScript: the target and its cell travel with it', #e == 3 and e[3].ref == xref and e[3].cellKey == '0,0' and e[3].by == 3)
  q.notePeerStartScript({ kind = 'clientstartscript', recordId = 'dbattackscript', by = 3, ref = xref, cellKey = '' })
  e = evs(env, 'PeerScriptStart')
  check('a target with no cell is not sent (untargeted)', #e == 4 and e[4].ref == nil)
  env, q = boot(false)
  q.notePeerStartScript({ kind = 'clientstartscript', recordId = 'x', by = 3 })
  check('a client never forwards one', #evs(env, 'PeerScriptStart') == 0)
  local started = {}
  env.mp.startGlobalScript = function(id) started[#started + 1] = id end
  q.handlers.MP_ClientScriptStart({ script = 'councilortopicshlaalu' })
  check('the causer\'s client starts it', #started == 1 and started[1] == 'councilortopicshlaalu')
  local targets = {}
  env.mp.startGlobalScript = function(id, by, target) started[#started + 1] = id; targets[#started] = target or false end
  local here = { isValid = function() return true end }
  local gone = { isValid = function() return false end }
  q.handlers.MP_ClientScriptStart({ script = 'dbattackscript', ref = here, cellKey = '0,0' })
  q.handlers.MP_ClientScriptStart({ script = 'dbattackscript', ref = gone, cellKey = '0,0' })
  check('x->StartScript runs on this client\'s x; an x not here starts it untargeted',
    #started == 3 and targets[2] == here and targets[3] == false)
  env, q = boot(true)
  started = {}
  env.mp.startGlobalScript = function(id) started[#started + 1] = id end
  q.handlers.MP_ClientScriptStart({ script = 'councilortopicshlaalu' })
  check('the peer never starts one from ClientScriptStart', #started == 0)

  -- actors.lua: the grant goes to the engine only on a client, only for an object that is here.
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  local h = ac:match('actors%.handlers%.MP_ActorOnDeath = function%(data%)(.-)\nend') or ''
  check('MP_ActorOnDeath grants OnDeath on a client for a loaded actor only', h:find('if mp.isSystem() or not mp.grantOnDeath then return end', 1, true) ~= nil
    and h:find('local obj = actorOf(data)', 1, true) ~= nil and h:find('pcall(mp.grantOnDeath, obj)', 1, true) ~= nil)
  local dh = ac:match('actors%.handlers%.MP_ActorDeath = function%(data%)(.-)\nend') or ''
  check('the plain death relay grants nothing (bystanders never see OnDeath)', dh:find('grantOnDeath', 1, true) == nil)
end

-- OT3-268: a phase-only variant of a content actor on the peer: stood up from the cell state,
-- tagged [K] only, the original's state copied, streamed under the ORIGINAL's ref in K's batch,
-- incoming events with vphase land on it (never the original), torn down when the state drops it.
print('OT3-268 variants.lua -- spawn, copy, tag, stream, route and teardown of a phase-only variant')
do
  package.loaded['scripts.mp.variants'] = nil
  package.loaded['scripts.mp.retry'] = nil
  local env = stubs.install({ system = true })
  local W = package.loaded['openmw.world']
  local tags, removed, teleports, sentTo = {}, {}, {}, {}
  env.mp.setRefPhases = function(obj, keys) tags[obj.id] = (#keys > 0) and table.concat(keys, '+') or nil end
  env.mp.refPhases = function(obj) local t = {}; for k in (tags[obj.id] or ''):gmatch('[^+]+') do t[#t + 1] = k end; return t end
  local invs = {}
  local function mkInv(owner)
    local inv = { items = {} }
    function inv:getAll() return self.items end
    invs[owner] = inv
    return inv
  end
  local nextId = 0
  local function mkObj(id, recordId, extra)
    local o = { id = id, recordId = recordId, count = 1, position = { x = 10, y = 20, z = 30 }, rotation = 'R' }
    for k, v in pairs(extra or {}) do o[k] = v end
    function o:isValid() return not removed[self.id] end
    function o:sendEvent(name, data) sentTo[#sentTo + 1] = { id = self.id, name = name, data = data } end
    function o:teleport(cellArg, pos, opts) teleports[#teleports + 1] = { id = self.id, cellArg = cellArg, pos = pos, opts = opts } end
    function o:remove() removed[self.id] = true end
    return o
  end
  local cell = { isExterior = true, gridX = 3, gridY = 4 }
  local orig = mkObj('orig', 'smuggler', { contentFile = 'morrowind.esm', cell = cell })
  mkInv(orig).items = { { recordId = 'iron_dagger', count = 1 }, { recordId = 'gold_001', count = 25 } }
  env.core.getFormId = function(_, index) return index end
  W.getObjectByFormId = function(index) return index == 42 and orig or nil end
  W.createObject = function(rid, n)
    nextId = nextId + 1
    local o = mkObj('v' .. nextId, rid, { count = n or 1 })
    if rid == 'smuggler' then
      mkInv(o).items = { { recordId = 'gold_001', count = 3, remove = function(self, k) self.removedN = k end } }
    else
      function o:moveInto(inv) inv.items[#inv.items + 1] = { recordId = rid, count = n } end
    end
    return o
  end
  env.types.Actor.objectIsInstance = function() return true end
  env.types.Actor.inventory = function(obj) return invs[obj] or mkInv(obj) end
  env.types.Actor.getEquipment = function(obj) return obj == orig and { [16] = { recordId = 'iron_dagger' } } or {} end
  local deadSet = {}
  env.types.Actor.isDead = function(obj) return deadSet[obj.id] == true end
  env.types.NPC.objectIsInstance = function() return false end
  local variants = require('scripts.mp.variants')
  local held = true
  -- OT3-562: the engine's registry of fork bodies (whose fight each is) and the copy's mind.
  local readers = {}
  env.mp.setVariantOf = function(body, original, players)
    if original == nil then readers[body.id] = nil; return end
    readers[body.id] = { orig = original.id, players = table.concat(players or {}, ',') }
  end
  local mind = { cm = { fh = 0, att = true, al = false }, ap = { t = 1, tp = 5 } }
  variants.init({ ownIdFn = function() return 9 end, isHolderOf = function() return held end,
    playerObjOf = function(id) return id == 5 and { id = 'avatar5', isValid = function() return true end } or nil end,
    aiSettings = function() return { fight = 90, flee = 0, alarm = 0 } end,
    combatMemory = function(o) return o.id ~= 'orig' and mind.cm or nil end,
    aiPackageState = function(o) return o.id ~= 'orig' and mind.ap or nil end })

  -- OT3-451: the fork's first blow is noted before the fight starts (the variant's death a murder).
  local assaults = {}
  env.mp.noteForkAssault = function(victim, attacker)
    assaults[#assaults + 1] = { victim = victim.id, attacker = attacker.id, fightsBefore = #sentTo }
    return true
  end
  -- struck = 5 without `blow`: a fork by A's blow, stood up again (a restarted peer): no replay.
  variants.applyCellState('3,4', { { ref = 'c:42:1', phase = 'K', combat = 5, struck = 5, seed = { hp = { c = 40, b = 60 } } } })
  check('a row starts pending', variants.dump('3,4') == '3,4: c:42:1|K=pending', variants.dump('3,4'))
  variants.tick(1)
  local v = nil
  for _, t in ipairs(teleports) do if t.id ~= 'orig' then v = t end end
  check('stood up as the same record, tagged [K] only, at the original\'s pose',
    v ~= nil and tags[v.id] == 'K' and v.pos == orig.position and v.opts.rotation == 'R' and v.cellArg == '', v and v.id)
  -- the variant object, through resolve (the only public way in)
  local vobj = variants.resolve({ ref = orig, vphase = 'K' })
  check('the original + K resolves to the copy once it is placed', vobj ~= nil and vobj.id == v.id)
  check('OT3-562: the body is registered with its original and the players whose fight it is (combat, struck)',
    readers[vobj.id] ~= nil and readers[vobj.id].orig == 'orig' and readers[vobj.id].players == '5,5',
    readers[vobj.id] and readers[vobj.id].players)
  check('the original is never returned for another phase', variants.resolve({ ref = orig, vphase = 'J' }) == nil)
  check('no vphase: not ours to resolve', variants.resolve({ ref = orig }) == nil)
  check('the variant is a variant, the original is not', variants.isVariant(vobj) and not variants.isVariant(orig)
    and variants.phaseOf(vobj) == 'K')
  vobj.cell = cell -- the teleport landed
  variants.tick(2)
  local inv = invs[vobj].items
  local daggers, gold = 0, 0
  for _, it in ipairs(inv) do
    if it.recordId == 'iron_dagger' then daggers = daggers + it.count end
    if it.recordId == 'gold_001' then gold = gold + it.count end
  end
  check('inventory copied by record id: missing items created, a short stack topped up',
    daggers == 1 and gold == 25 and inv[1].removedN == nil, daggers .. '/' .. gold)
  variants.tick(2.1)
  check('state copy waits a beat for the items to land', variants.dump('3,4') == '3,4: c:42:1|K=stocked', variants.dump('3,4'))
  variants.tick(2.5)
  local got = {}
  for _, e in ipairs(sentTo) do if e.id == vobj.id then got[e.name] = e.data end end
  check('equipment copied via companion.lua', got.mpSetEquipment and got.mpSetEquipment[16] == 'iron_dagger')
  check('bars seeded from the server (a restarted peer) over the original\'s, AI settings too',
    got.mpSetStats and got.mpSetStats.hp.c == 40 and got.mpSetStats.mp ~= nil and got.mpSetStats.ai.fight == 90)
  check('starts the fight it was forked for', got.StartAIPackage and got.StartAIPackage.type == 'Combat'
    and got.StartAIPackage.target.id == 'avatar5')
  local fightAt = nil
  for i, e in ipairs(sentTo) do if e.id == vobj.id and e.name == 'StartAIPackage' then fightAt = i end end
  check('OT3-451: the attacker\'s first blow is noted on the variant, once, before its fight starts',
    #assaults == 1 and assaults[1].victim == vobj.id and assaults[1].attacker == 'avatar5'
    and fightAt ~= nil and assaults[1].fightsBefore < fightAt, #assaults)
  check('ready', variants.dump('3,4') == '3,4: c:42:1|K=ready', variants.dump('3,4'))

  -- Streaming: the pose goes into K's batch under the ORIGINAL's object; bars name the original + vphase.
  env.calls.events = {}
  local poseFn = function(o) return { obj = o, x = 1 } end
  local tagIdFn = function(ps, tracked, o) local k = env.mp.refPhases(o); return ps.sets[table.concat(k, '+')] or false end
  local tagged = variants.broadcast('3,4', 5, 3, { sets = { K = 7 } }, true, poseFn, tagIdFn, nil)
  check('the pose rides tag set 7 under the original\'s ref', tagged and tagged[7] and tagged[7][1].obj == orig
    and tagged[7][1].net == nil)
  check('no tag-set id: held back, never untagged', variants.broadcast('3,4', 5, 3.5, nil, true, poseFn, tagIdFn, nil) == nil)
  local st = nil
  for _, e in ipairs(env.calls.events) do if e.name == 'ActorStatsDynamic' then st = e.body end end
  check('bars name the original plus vphase', st and st.ref == orig and st.vphase == 'K' and st.net == nil)
  -- OT3-562: the copy's GetAttacked / GetTarget reach the phase's clients (the original's beat never does).
  local function mindsSent()
    local out = {}
    for _, e in ipairs(env.calls.events) do if e.name == 'ActorDisposition' then out[#out + 1] = e.body end end
    return out
  end
  local minds = mindsSent()
  check('OT3-562: the copy\'s combat memory and target go out under the original + vphase, nothing shared',
    #minds == 1 and minds[1].ref == orig and minds[1].vphase == 'K' and minds[1].cm.att == true and minds[1].ap.tp == 5
    and minds[1].disposition == nil and minds[1].ai == nil, #minds)
  env.calls.events = {}
  variants.broadcast('3,4', 5, 4.0, { sets = { K = 7 } }, true, poseFn, tagIdFn, nil)
  check('OT3-562: change-only (unchanged: not sent again)', #mindsSent() == 0, #mindsSent())
  mind.ap = { t = 1, tp = 7 }
  env.calls.events = {}
  variants.broadcast('3,4', 5, 4.6, { sets = { K = 7 } }, true, poseFn, tagIdFn, nil)
  minds = mindsSent()
  check('OT3-562: a new target goes out', #minds == 1 and minds[1].ap.tp == 7, #minds)
  deadSet[vobj.id] = true
  env.calls.events = {}
  variants.broadcast('3,4', 5, 4, { sets = { K = 7 } }, true, poseFn, tagIdFn, nil)
  local death = nil
  for _, e in ipairs(env.calls.events) do if e.name == 'ActorDeath' then death = e.body end end
  check('death reported under the original + vphase, with the record', death and death.ref == orig and death.vphase == 'K'
    and death.deathNo == 1 and death.killedRecordId == 'smuggler')
  env.calls.events = {}
  variants.broadcast('3,4', 5, 5, { sets = { K = 7 } }, true, poseFn, tagIdFn, nil)
  local again = false
  for _, e in ipairs(env.calls.events) do if e.name == 'ActorDeath' then again = true end end
  check('one death per death', not again)
  check('the original was never touched', tags.orig == nil and not removed.orig and not deadSet.orig)

  -- Teardown: the next cell state drops the row.
  variants.applyCellState('3,4', nil)
  check('torn down: body removed, tag cleared, nothing left', removed[vobj.id] and tags[vobj.id] == nil
    and variants.count() == 0 and variants.resolve({ ref = orig, vphase = 'K' }) == nil)
  check('OT3-562: a torn-down body is no longer registered with the engine', readers[vobj.id] == nil)
  -- Not the holder: stays pending.
  held = false
  variants.applyCellState('3,4', { { ref = 'c:42:1', phase = 'K' } })
  variants.tick(10)
  check('a peer that does not hold the cell does not stand it up', variants.dump('3,4') == '3,4: c:42:1|K=pending')
  check('malformed rows are ignored', (function()
    variants.applyCellState('9,9', { { ref = 'n:5', phase = 'K' }, { ref = 'c:1:1', phase = '' }, 'x' })
    return variants.dump('9,9') == '9,9: ' end)())
  -- OT3-278: the original goes stale between 'stocked' and 'ready' (its cell unloaded): the
  -- tick must not read it (it threw every frame and cut actors.tick short); the body is retired.
  do
    held = true
    variants.applyCellState('5,5', { { ref = 'c:42:1', phase = 'S' } })
    variants.tick(20)
    local vs = variants.resolve({ ref = orig, vphase = 'S' })
    if vs then vs.cell = cell end
    variants.tick(21)
    local wasStocked = variants.dump('5,5') == '5,5: c:42:1|S=stocked'
    local realValid = orig.isValid
    orig.isValid = function() return false end
    local savedNPC = env.types.NPC.objectIsInstance
    env.types.NPC.objectIsInstance = function(o) if o == orig then error('Object is not available: orig') end; return false end
    local okT, errT = pcall(variants.tick, 22)
    orig.isValid, env.types.NPC.objectIsInstance = realValid, savedNPC
    check('a stale original at the stocked step is retired, not read (no throw every frame)',
      wasStocked and okT and variants.dump('5,5') == '5,5: c:42:1|S=pending', tostring(errT) .. ' ' .. variants.dump('5,5'))
  end
  -- OT3-504 (Lua S4, pending variant rows): an original that never loads backs off after 10
  -- tries (it was retried, cell-store load and all, every second for good) and says so once per
  -- 10 tries; a ref that is not an actor is refused once and never tried again.
  do
    local function captureLog(fn)
      local out, real = {}, print
      print = function(...) local t = {} for i = 1, select('#', ...) do t[#t + 1] = tostring((select(i, ...))) end out[#out + 1] = table.concat(t, ' ') end
      pcall(fn)
      print = real
      return table.concat(out, '\n')
    end
    held = true
    variants.reset()
    local loads = 0
    local realCell = W.getExteriorCell
    W.getExteriorCell = function() loads = loads + 1; return { getAll = function() end } end
    variants.applyCellState('6,6', { { ref = 'c:77:1', phase = 'P', from = '1,1' } })
    local logged = captureLog(function()
      for t = 100, 400 do variants.tick(t) end
    end)
    local lines = 0
    for _ in logged:gmatch('still pending') do lines = lines + 1 end
    check('a pending row whose original never loads backs off (<= 30 s between tries after 10 tries)',
      loads >= 10 and loads <= 30 and variants.dump('6,6') == '6,6: c:77:1|P=pending', 'loads=' .. loads)
    check('...and says so at most once per 10 tries', lines >= 1 and lines <= 3, logged)
    W.getExteriorCell = realCell
    variants.reset()
    local realActor = env.types.Actor.objectIsInstance
    env.types.Actor.objectIsInstance = function() return false end
    variants.applyCellState('3,4', { { ref = 'c:42:1', phase = 'N' } })
    local l2 = captureLog(function() for t = 500, 520 do variants.tick(t) end end)
    local refused = 0
    for _ in l2:gmatch('is not an actor') do refused = refused + 1 end
    env.types.Actor.objectIsInstance = realActor
    check('a ref that is not an actor is refused once, not every second', refused == 1, l2)
    -- A loaded original still stands up on the first try (no backoff on the happy path).
    variants.reset()
    variants.applyCellState('3,4', { { ref = 'c:42:1', phase = 'Q' } })
    variants.tick(600)
    check('the happy path is unchanged', variants.dump('3,4') == '3,4: c:42:1|Q=placed', variants.dump('3,4'))
  end
  variants.reset()
  -- A player client never acts on rows.
  env = stubs.install({ system = false })
  package.loaded['scripts.mp.variants'] = nil
  local v2 = require('scripts.mp.variants')
  v2.applyCellState('3,4', { { ref = 'c:42:1', phase = 'K' } })
  check('a player client keeps no variants', v2.count() == 0)
  package.loaded['scripts.mp.variants'] = nil
  package.loaded['scripts.mp.retry'] = nil
end

-- OT3-540 / OT3-547 / OT3-548: the fork's first blow. A row forked by a player's blow (`struck`)
-- replays it once on its first stand-up (`blow`, with `crime`): mp.forkFirstBlow does the assault,
-- OnPCHitMe and vanilla's fight-back choice, so no StartAIPackage follows it. A script-ordered
-- fight (no `struck`) is the NPC attacking: never a fork assault, it just starts the fight.
print('OT3-540/547/548 variants.lua -- the first blow replayed once; a script fight is no assault')
do
  package.loaded['scripts.mp.variants'] = nil
  package.loaded['scripts.mp.retry'] = nil
  local env = stubs.install({ system = true })
  local W = package.loaded['openmw.world']
  local sentTo, removed = {}, {}
  env.mp.setRefPhases = function() end
  local n = 0
  local function mkObj(id, recordId, extra)
    local o = { id = id, recordId = recordId, count = 1, position = { x = 1, y = 2, z = 3 }, rotation = 'R' }
    for k, v in pairs(extra or {}) do o[k] = v end
    function o:isValid() return not removed[self.id] end
    function o:sendEvent(name, data) sentTo[#sentTo + 1] = { id = self.id, name = name, data = data } end
    function o:teleport() end
    function o:remove() removed[self.id] = true end
    return o
  end
  local cell = { isExterior = true, gridX = 3, gridY = 4 }
  local origs = { [42] = mkObj('o42', 'athyn', { contentFile = 'm', cell = cell }), [43] = mkObj('o43', 'guard', { contentFile = 'm', cell = cell }) }
  env.core.getFormId = function(_, index) return index end
  W.getObjectByFormId = function(index) return origs[index] end
  local made = {}
  W.createObject = function(rid)
    n = n + 1
    local o = mkObj('v' .. n, rid)
    made[rid] = o
    return o
  end
  env.types.Actor.objectIsInstance = function() return true end
  env.types.Actor.inventory = function() return { getAll = function() return {} end } end
  env.types.Actor.getEquipment = function() return {} end
  env.types.Actor.isDead = function() return false end
  env.types.NPC.objectIsInstance = function() return false end
  local variants = require('scripts.mp.variants')
  local avatar = { id = 'avatar5', isValid = function() return true end }
  variants.init({ ownIdFn = function() return 9 end, isHolderOf = function() return true end,
    playerObjOf = function(id) return id == 5 and avatar or nil end, aiSettings = function() return {} end })
  local notes, blows, fights = {}, {}, true
  env.mp.noteForkAssault = function(v) notes[#notes + 1] = v.id; return true end
  env.mp.forkFirstBlow = function(v, a, crime) blows[#blows + 1] = { id = v.id, a = a.id, crime = crime }; return fights end
  local function standUp(rows)
    variants.applyCellState('3,4', rows)
    variants.tick(1)
    for _, o in pairs(made) do o.cell = cell end
    variants.tick(2); variants.tick(2.5)
  end
  local function aiOf(id) for _, e in ipairs(sentTo) do if e.id == id and e.name == 'StartAIPackage' then return e.data end end end
  -- A's blow forked Athyn (Fight 0 + OnPCHitMe: the replay says it does not fight back).
  fights = false
  standUp({ { ref = 'c:42:1', phase = 'K', combat = 5, struck = 5, blow = true, crime = true } })
  local va = made['athyn']
  check('OT3-540: the blow is replayed once on the copy, with the crime', #blows == 1 and blows[1].id == va.id
    and blows[1].a == 'avatar5' and blows[1].crime == true, #blows)
  check('OT3-548: the replay decided the copy does not fight back: no forced StartAIPackage', aiOf(va.id) == nil)
  check('the replay notes the assault itself (no second note)', #notes == 0, #notes)
  -- The server re-sends the row (still flagged until it hears from the holder): no second replay.
  variants.applyCellState('3,4', { { ref = 'c:42:1', phase = 'K', combat = 5, struck = 5, blow = true, crime = true } })
  variants.tick(3)
  check('a repeated row never replays the blow twice', #blows == 1, #blows)
  -- The body goes and comes back in this process (a cell reset): the fight resumes, no second report.
  removed[va.id] = true
  made = {}
  variants.tick(4)
  for _, o in pairs(made) do o.cell = cell end
  variants.tick(5); variants.tick(5.5)
  local vb = made['athyn']
  check('a body stood up again keeps the fight without a second assault', vb ~= nil and #blows == 1
    and #notes == 1 and notes[1] == vb.id and aiOf(vb.id) ~= nil and aiOf(vb.id).target == avatar, #blows .. '/' .. #notes)
  -- crime off: the replay still runs, without the report.
  variants.applyCellState('3,4', nil)
  blows, notes, made, fights = {}, {}, {}, true
  standUp({ { ref = 'c:42:1', phase = 'K', combat = 5, struck = 5, blow = true } })
  check('[phases] forkAssaultCrime off: the replay runs without the crime', #blows == 1 and blows[1].crime == false)
  -- OT3-547: a script's StartCombat forked the guard (no struck): the NPC attacked, nobody struck first.
  variants.applyCellState('3,4', nil)
  blows, notes, made = {}, {}, {}
  standUp({ { ref = 'c:43:1', phase = 'K', combat = 5 } })
  local vg = made['guard']
  check('OT3-547: a script-ordered fork is never noted as the player\'s assault', #notes == 0 and #blows == 0, #notes)
  check('...and it still starts the fight it was ordered', aiOf(vg.id) ~= nil and aiOf(vg.id).target == avatar)
  -- Another player's fight on a variant A's blow forked (combat 7, struck 5): no replay, no note for 7.
  variants.applyCellState('3,4', nil)
  blows, notes, made = {}, {}, {}
  variants.init({ ownIdFn = function() return 9 end, isHolderOf = function() return true end,
    playerObjOf = function(id) return (id == 5 or id == 7) and avatar or nil end, aiSettings = function() return {} end })
  standUp({ { ref = 'c:42:1', phase = 'K', combat = 7, struck = 5, blow = true, crime = true } })
  check('a fight with someone other than the striker replays nothing and notes nothing', #blows == 0 and #notes == 0)
end
print('OT3-268 wiring -- actors/combat/objects route variants; the engine filters melee by phase')
do
  local MP = './openmw/files/data/scripts/mp/'
  local ac = io.open(MP .. 'actors.lua'):read('*a')
  local cb = io.open(MP .. 'combat.lua'):read('*a')
  local ob = io.open(MP .. 'objects.lua'):read('*a')
  check('actorOf: vphase resolves to the variant, never the original',
    ac:find("if data.vphase ~= nil then return variants.resolve(data) end", 1, true) ~= nil)
  check('the holder never asks the server to name a variant (no net id, no client copies)',
    ac:find("elseif variants.isVariant(obj) then", 1, true) ~= nil
    and ac:find("elseif variants.isVariant(obj) then", 1, true) < ac:find("elseif obj.contentFile or (deps.netIdOf", 1, true))
  check('variant poses join their tag set\'s batch', ac:find('tagged = variants.broadcast(cellKey, epoch, now', 1, true) ~= nil)
  check('the snapshot leaves variants out', ac:find('if addr and not variants.isVariant(obj) then', 1, true) ~= nil)
  check('combat.lua: a routed hit lands on the variant',
    cb:find("if data.vphase ~= nil then obj = variants.resolve({ ref = obj, vphase = data.vphase }) end", 1, true) ~= nil)
  check('objects.lua: the cell state brings the variants', ob:find("guard.entry('WorldCellState.variants', variants.applyCellState, data.cellKey, data.variants)", 1, true) ~= nil)
  local cpp = io.open('./openmw/apps/openmw/mwmechanics/combat.cpp'):read('*a')
  local hc = cpp:match('std::pair<MWWorld::Ptr, osg::Vec3f> getHitContact%(.-\n    }\n') or ''
  check('getHitContact skips a target in another phase (melee and touch targeting)',
    hc:find('if (!MWMP::phasesMeet(actor.getCellRef().getRefNum(), target.getCellRef().getRefNum()))', 1, true) ~= nil
    and cpp:find('#include "../mwmp/phases.hpp"', 1, true) ~= nil)
  local cm = io.open('./openmw/files/data/CMakeLists.txt'):read('*a')
  check('variants.lua ships to the peer', cm:find('scripts/mp/variants.lua', 1, true) ~= nil)
end

-- OT3-678: a relocated NPC's copy is asked about by its own name (vphase). The answer is read
-- from the copy and sent in the handler itself, addressed as the original + vphase + the copy's
-- cell; the original (alive, in its home cell) is never read for it.
print('OT3-678 objects.lua -- a seed ask naming a copy is answered from the copy, at once, as the original + vphase')
do
  local savedObjects, savedVariants, savedWorld = package.loaded['scripts.mp.objects'], package.loaded['scripts.mp.variants'], package.loaded['scripts.mp.world']
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  local env = stubs.install({ system = true })
  local FARA = "sadrith mora, fara's hole in the wall"
  local orig = { id = 'orig', recordId = 'brallion', contentFile = 'morrowind.esm', isValid = function() return true end }
  local copy = { id = 'copy', recordId = 'brallion', isValid = function() return true end }
  local dead, readOrig = false, 0
  env.types.Weapon = env.types.Weapon or {}
  env.types.Weapon.TYPE = env.types.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  env.types.Container = env.types.Container or {}
  env.types.Container.objectIsInstance = function() return false end
  env.types.Actor.objectIsInstance = function(o) return o == orig or o == copy end
  env.types.Actor.isDead = function(o) return o == copy and dead end
  env.types.Actor.inventory = function(o)
    if o ~= copy then readOrig = readOrig + 1 end
    return { getAll = function() return { { recordId = 'exquisite_ring_brallion', count = 1 }, { recordId = 'expensive_shirt_02', count = 1 } } end }
  end
  env.types.Actor.getBarterGold = function() return 250 end
  package.loaded['scripts.mp.variants'] = {
    resolve = function(d) return (d.vphase == 'K' and d.ref == orig) and copy or nil end,
    originalOf = function(o) if o == copy then return orig, FARA end end,
    applyCellState = function() end, rehome = function() end, isVariant = function(o) return o == copy end,
  }
  local objects = require('scripts.mp.objects')
  local events = env.mp._calls.events
  local function opens()
    local out = {}
    for _, e in ipairs(events) do if e.name == 'ContainerOpen' then out[#out + 1] = e.body end end
    return out
  end
  local function has(body, id)
    for _, it in ipairs(body.contents or {}) do if it.id == id and it.n == 1 then return true end end
    return false
  end
  -- The corpse of the copy (the server asks at its death, just before the body goes).
  dead = true
  objects.handlers.MP_ContainerSeedAsk({ ref = orig, cellKey = FARA, vphase = 'K' })
  local o = opens()
  check('a dead copy is answered in the handler itself (not on the next update)', #o == 1, #o)
  check('the answer names the original, the copy\'s cell and its phase',
    o[1] ~= nil and o[1].ref == orig and o[1].cellKey == FARA and o[1].vphase == 'K')
  check('the contents are the copy\'s', o[1] ~= nil and has(o[1], 'exquisite_ring_brallion') and has(o[1], 'expensive_shirt_02')
    and #o[1].contents == 2 and readOrig == 0, readOrig)
  check('a corpse carries no purse', o[1] ~= nil and o[1].gold == nil)
  -- A live copy (a relocated merchant): its barter stock and purse.
  dead = false
  objects.handlers.MP_ContainerSeedAsk({ ref = orig, cellKey = FARA, vphase = 'K' })
  o = opens()
  check('a live copy answers with its stock and purse', #o == 2 and o[2].gold == 250 and has(o[2], 'exquisite_ring_brallion') and o[2].vphase == 'K')
  -- No copy in that phase here: nothing is said, and the original is never read in its place.
  objects.handlers.MP_ContainerSeedAsk({ ref = orig, cellKey = FARA, vphase = 'J' })
  check('an ask for a phase with no copy here is not answered from the original', #opens() == 2 and readOrig == 0, readOrig)
  local said = false
  for _, line in ipairs(env.mp._calls.prints) do if line:find('no copy of that ref in phase J', 1, true) then said = true end end
  check('...and says so once in the log', said)
  local src = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  local h = src:sub((src:find('handlers.MP_ContainerSeedAsk = function(data)', 1, true)))
  check('the copy branch runs on the peer only and before the original is resolved',
    h:find('if data.vphase ~= nil then', 1, true) ~= nil
    and h:find('if not mp.isSystem() then return end', 1, true) < h:find('if data.vphase ~= nil then', 1, true)
    and h:find('if data.vphase ~= nil then', 1, true) < h:find('local obj = resolveBody(data)', 1, true))
  package.loaded['scripts.mp.objects'], package.loaded['scripts.mp.variants'], package.loaded['scripts.mp.world'] = savedObjects, savedVariants, savedWorld
end

-- OT3-562: an explicit "X"-> read on the sim peer resolves to the copy of X whose fight the
-- running script's causer is in, and to the original for everyone else (never a stranger's copy).
print('OT3-562 explicit references read the reader\'s fork')
do
  local S = './openmw/apps/openmw/'
  local function src(f) return io.open(S .. f):read('*a') end
  local ref, ph, phh, lb = src('mwscript/ref.cpp'), src('mwmp/phases.cpp'), src('mwmp/phases.hpp'), src('mwmp/luabindings.cpp')
  local pv = ref:match('MWWorld::Ptr phaseView%(const MWWorld::Ptr& found%)(.-)\n    }\n') or ''
  check('phaseView: peer only, a no-op with no registered copy',
    pv:find('if (found.isEmpty() || !MWMP::hasVariants() || !MWMP::isSimPeer())', 1, true) ~= nil)
  check('phaseView: a found copy counts as its original; the causer\'s copy, else the original',
    pv:find('MWMP::variantOriginal(foundRef)', 1, true) ~= nil
    and pv:find('MWMP::variantForPlayer(original, MWMP::currentCauser())', 1, true) ~= nil
    and pv:find('want = original;', 1, true) ~= nil
    and pv:find('getWorldModel()->getPtr(want)', 1, true) ~= nil
    and pv:find('return view.isEmpty() ? found : view;', 1, true) ~= nil)
  check('both explicit lookups go through it',
    ref:find('return phaseView(MWBase::Environment::get().getWorld()->getPtr(id, activeOnly));', 1, true) ~= nil
    and ref:find('return phaseView(MWBase::Environment::get().getWorld()->searchPtr(id, activeOnly));', 1, true) ~= nil)
  check('the registry is declared, filled per player and cleared with the tags',
    phh:find('void setVariantOf(ESM::RefNum variant, ESM::RefNum original, const std::vector<int>& players);', 1, true) ~= nil
    and ph:find('if (playerId <= 0)', 1, true) ~= nil and ph:find('variantRegistry().clear();', 1, true) ~= nil)
  local b = lb:match('api%["setVariantOf"%](.-)\n        };') or ''
  check('mp.setVariantOf: a non-object original forgets the body', b:find('forgetVariant(body);', 1, true) ~= nil
    and b:find('setVariantOf(body, original.as<MWLua::Object>().id(), list);', 1, true) ~= nil)
  check('no dynamic_cast on an Environment getter in the new code (NotNullPtr)', not (pv .. b):find('dynamic_cast', 1, true))
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check('actors.lua hands variants.lua the beat readers', ac:find('combatMemory = actors.combatMemory, -- OT3-562', 1, true) ~= nil
    and ac:find('aiPackageState = actors.aiPackageState,', 1, true) ~= nil)
end

-- OT3-291: a client-class script's order on a peer-owned actor is reported, not applied to the
-- puppet, sent once, and carried out by the holder with "player" = the reporter's avatar.
print('OT3-291 client-class script orders reach the holder')
do
  local S = './openmw/apps/openmw/'
  local function src(f) return io.open(S .. f):read('*a') end
  local hp, pp, lb = src('mwmp/puppets.hpp'), src('mwmp/puppets.cpp'), src('mwmp/luabindings.cpp')
  local ae, me, se = src('mwscript/aiextensions.cpp'), src('mwscript/miscextensions.cpp'), src('mwscript/statsextensions.cpp')
  local op = pp:match('bool ordersPuppet%(const MWWorld::Ptr& target%)(.-)\n    }') or ''
  check('an order needs a client, an NPC puppet and a running CLIENT-class script (not a dialogue result)',
    op:find('if (!isClient()', 1, true) ~= nil and op:find('if (!isPuppet(ref) || isPlayerPuppet(ref))', 1, true) ~= nil
    and op:find("script[0] == '@'", 1, true) ~= nil and op:find('return scriptClassOf(script) == ScriptClass::Client;', 1, true) ~= nil)
  check('the note carries the order flag and a value', hp:find('bool mOrder = false;', 1, true) ~= nil and hp:find('float mValue = 0.f;', 1, true) ~= nil)
  check('order kinds share the effect queue cap and coalescing (relative ones summed)',
    pp:find('|| kind == "aisetting" || kind == "cast" || kind == "spell" || kind == "stat" || kind == "resurrect"', 1, true) ~= nil
    and pp:find('const float value = relative ? pending.mValue + note.mValue : note.mValue;', 1, true) ~= nil)
  check('AI packages: an order returns BEFORE the package is stacked on the puppet',
    -- OT3-341: the follow/escort ones stack through stackFollowLike<MWMechanics::Ai...>.
    select(2, ae:gsub('if %(noteAiEffect%(ptr, "[a-z]+",[^\n]*%)%)\n%s+return; // OT3%-291[^\n]*\n%s+MWMechanics::Ai', ''))
      + select(2, ae:gsub('if %(noteAiEffect%(ptr, "[a-z]+",[^\n]*%)%)\n%s+return; // OT3%-291[^\n]*\n%s+stackFollowLike<MWMechanics::Ai', '')) == 5
    and ae:find('static_cast<float>(duration), range))\n                        return; // OT3-291\n                }\n                MWMechanics::AiWander', 1, true) ~= nil
    and ae:find('noteAiEffect(ptr, "travel", ESM::RefId(), {}, x, y, z);', 1, true) == nil)
  local sc = ae:match('class OpStartCombat(.-)\n        };') or ''
  local i1, i2 = sc:find('note.mOrder = true;', 1, true), sc:find('"scriptcombat"', 1, true)
  check('StartCombat: an order neither starts the local fight nor sends the scriptcombat claim',
    i1 ~= nil and i2 ~= nil and i1 < i2 and sc:find('MWMP::recordScriptNote(std::move(note));\n                        return;', 1, true) ~= nil)
  local st = ae:match('class OpStopCombat(.-)\n        };') or ''
  check('StopCombat: an order does not stop the local fight', st:find('if (!order)\n                    MWBase::Environment::get().getMechanicsManager()->stopCombat(actor);', 1, true) ~= nil)
  check('SetFight / ModHello ...: ordered and still applied locally',
    select(2, ae:gsub('noteAiSettingOrder%(ptr, mIndex, "[a-z]+:", value%); // OT3%-291 %(still applied here%)', '')) == 2)
  check('Cast / ExplodeSpell by a puppet: ordered, not stacked', select(2, me:gsub('if %(noteCastOrder%(ptr, spell%->mId, ', '')) == 2)
  check('dynamic stats: ordered unless lethal (a lethal one stays the kill path)',
    se:find('if (lethal || index < 0 || index > 2', 1, true) ~= nil
    and se:find('orderDynamic(ptr, mIndex, "set", value, mIndex == 0 && value <= 0.f)', 1, true) ~= nil
    and se:find('orderDynamic(ptr, mIndex, "mod", diff, mIndex == 0 && current + diff <= 0.f)', 1, true) ~= nil
    and se:find('orderDynamic(ptr, mIndex, "modcurrent", diff, mIndex == 0 && current + diff <= 0.f)', 1, true) ~= nil)
  check('AddSpell / RemoveSpell ordered; Resurrect ordered and not applied',
    se:find('noteSpellOrder(ptr, id, true);', 1, true) ~= nil and se:find('noteSpellOrder(ptr, id, false);', 1, true) ~= nil
    and se:find('MWMP::effectNote("resurrect", ptr)', 1, true) ~= nil)
  check('Lua gets the order flag, the value and a wander range; mp.castSpell exists',
    lb:find('e["order"] = true;', 1, true) ~= nil and lb:find('e["value"] = n.mValue;', 1, true) ~= nil
    and lb:find('n.mKind == "ai") // ai: a wander', 1, true) ~= nil and lb:find('api["castSpell"]', 1, true) ~= nil)
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('global.lua merges the scriptorders handlers', gl:find("require('scripts.mp.scriptorders'), require('scripts.mp.ghosts'), require('scripts.mp.pickpocket') })", 1, true) ~= nil)
  check('scriptorders.lua is packaged', io.open('./openmw/files/data/CMakeLists.txt'):read('*a'):find('scripts/mp/scriptorders.lua', 1, true) ~= nil)
  local av = io.open('./openmw/files/data/scripts/mp/avatars.lua'):read('*a')
  check('the note poller sums a relative order while it waits', av:find("local relative = (n.kind == 'aisetting' or n.kind == 'stat')", 1, true) ~= nil)

  -- Client: reported with order=true, and a per-frame order goes out once.
  fresh()
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  local env = stubs.install({ system = false })
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return '0,0' end, noticeFn = function() end })
  local npc = { id = 'ambusher', contentFile = 'morrowind.esm', recordId = 'ambusher' }
  local function effects()
    local out = {}
    for _, e in ipairs(env.calls.events) do if e.name == 'ScriptEffect' then out[#out + 1] = e.body end end
    return out
  end
  for _ = 1, 60 do
    objects.onScriptEffect({ kind = 'combat', ref = npc, cellKey = '0,0', on = true, target = 'player', order = true, script = 'ambushscript' })
    env.advance(1 / 60)
  end
  local e = effects()
  check('sixty frames of StartCombat player = one ScriptEffect, flagged as an order',
    #e == 1 and e[1].kind == 'combat' and e[1].args.order == true and e[1].args.target == 'player' and e[1].script == 'ambushscript', tostring(#e))
  env.advance(11)
  objects.onScriptEffect({ kind = 'combat', ref = npc, cellKey = '0,0', on = true, target = 'player', order = true })
  check('after ORDER_REPEAT_S the same order goes out again', #effects() == 2)
  objects.onScriptEffect({ kind = 'ai', ref = npc, cellKey = '0,0', recordId = 'wander', x = 1, y = 2, z = 3, level = 512, value = 5, order = true })
  e = effects()
  check('an AiWander order carries its range and duration', e[3] and e[3].args.package == 'wander' and e[3].args.range == 512 and e[3].args.duration == 5)
  objects.onScriptEffect({ kind = 'stat', ref = npc, cellKey = '0,0', recordId = 'mod:health', value = -5, order = true })
  objects.onScriptEffect({ kind = 'stat', ref = npc, cellKey = '0,0', recordId = 'mod:health', value = -5, order = true })
  e = effects()
  check('relative orders are never dropped as repeats; args parsed', #e == 5 and e[5].args.op == 'mod' and e[5].args.stat == 'health' and e[5].args.value == -5)
  objects.onScriptEffect({ kind = 'aisetting', ref = npc, cellKey = '0,0', recordId = 'set:fight', count = 90, order = true })
  objects.onScriptEffect({ kind = 'cast', ref = npc, cellKey = '0,0', recordId = 'fireball', target = 'player', order = true })
  e = effects()
  check('SetFight and Cast orders', e[6].args.setting == 'fight' and e[6].args.value == 90 and e[7].args.spell == 'fireball' and e[7].args.target == 'player')
  local n0 = #effects()
  objects.onScriptEffect({ kind = 'combat', ref = npc, cellKey = '0,0', on = false })
  check('an effect that is not an order carries no flag (today\'s behaviour)', #effects() == n0 + 1 and effects()[n0 + 1].args.order == nil)
  env = stubs.install({ system = true })
  ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  package.loaded['scripts.mp.objects'] = nil
  objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return '0,0' end, noticeFn = function() end })
  objects.onScriptEffect({ kind = 'cast', ref = npc, cellKey = '0,0', recordId = 'fireball', target = 'player', order = true })
  check('the peer never issues an order', #effects() == 0)

  -- Peer: applied with player = the reporter's avatar, through the claims' receiving half.
  fresh()
  env = stubs.install({ system = true })
  local applied, selfEv, cast, revived = {}, {}, {}, {}
  local actorObj = { id = 'a1', recordId = 'ambusher', position = { x = 0, y = 0, z = 0 },
    sendEvent = function(_, name, data) selfEv[#selfEv + 1] = { name = name, data = data } end }
  local avatars = { [7] = { id = 'av7', recordId = 'generated:0x7' }, [8] = { id = 'av8', recordId = 'generated:0x8' } }
  package.loaded['scripts.mp.actors'] = {
    actorOf = function(d) return d.ref == 'R' and actorObj or nil end,
    playerObjOf = function(id) return avatars[id] end,
    handlers = { MP_ActorAI = function(d) applied[#applied + 1] = d end },
  }
  local story = { guard = true }
  package.loaded['scripts.mp.combat'] = { storyMayHurt = function(v, by) return not story[v.recordId] or by == 99 end }
  env.mp.castSpell = function(o, spell, t) cast[#cast + 1] = { o, spell, t } end
  env.mp.resurrect = function(o) revived[#revived + 1] = o end
  package.loaded['scripts.mp.scriptorders'] = nil
  local so = require('scripts.mp.scriptorders')
  local H = so.handlers.MP_ScriptOrder
  H({ ref = 'R', cellKey = '0,0', kind = 'combat', args = { on = true, target = 'player' }, by = 7 })
  H({ ref = 'R', cellKey = '0,0', kind = 'combat', args = { on = true, target = 'player' }, by = 8 })
  check('StartCombat player from two players: the actor fights each reporter (combat = their id)',
    #applied == 2 and applied[1].combat == 7 and applied[2].combat == 8 and applied[1].ref == 'R' and applied[1].cellKey == '0,0')
  H({ ref = 'R', cellKey = '0,0', kind = 'ai', args = { package = 'escort', target = 'player', x = 1, y = 2, z = 3, duration = 0 }, by = 7 })
  check('AiEscort player: the recruit path follows the reporter\'s avatar to the destination',
    applied[3].follow == 7 and applied[3].escort and applied[3].escort.x == 1 and applied[3].escort.z == 3)
  H({ ref = 'R', cellKey = '0,0', kind = 'ai', args = { package = 'travel', x = 10, y = 20, z = 30 }, by = 7 })
  check('AiTravel: the travel claim\'s receiving half walks it there', applied[4].travel and applied[4].travel.x == 10 and applied[4].travel.z == 30)
  H({ ref = 'R', cellKey = '0,0', kind = 'cast', args = { spell = 'fireball', target = 'Player' }, by = 8 })
  H({ ref = 'R', cellKey = '0,0', kind = 'cast', args = { spell = 'shield' }, by = 8 })
  check('Cast player hits the reporter\'s avatar; ExplodeSpell the caster',
    #cast == 2 and cast[1][1] == actorObj and cast[1][2] == 'fireball' and cast[1][3] == avatars[8] and cast[2][3] == actorObj)
  H({ ref = 'R', cellKey = '0,0', kind = 'combat', args = { on = false }, by = 7 })
  local last = selfEv[#selfEv]
  check('StopCombat ends the fight with THAT player only (companion.lua filters by target)',
    last.name == 'MP_ScriptOrderSelf' and last.data.kind == 'stopcombat' and last.data.target == avatars[7])
  H({ ref = 'R', cellKey = '0,0', kind = 'aisetting', args = { op = 'set', setting = 'fight', value = 90 }, by = 7 })
  H({ ref = 'R', cellKey = '0,0', kind = 'stat', args = { op = 'mod', stat = 'health', value = -10 }, by = 7 })
  H({ ref = 'R', cellKey = '0,0', kind = 'ai', args = { package = 'wander', range = 256, duration = 5, x = 0, y = 0, z = 0 }, by = 7 })
  check('settings, stats and wander go to the actor\'s own script',
    selfEv[#selfEv - 2].data.kind == 'aisetting' and selfEv[#selfEv - 1].data.kind == 'stat' and selfEv[#selfEv].data.kind == 'wander'
    and selfEv[#selfEv].data.range == 256)
  H({ ref = 'R', cellKey = '0,0', kind = 'resurrect', args = {}, by = 7 })
  check('Resurrect stands the holder\'s actor up', #revived == 1 and revived[1] == actorObj)
  local vmt = { __sub = function(p, q) local d = { x = p.x - q.x, y = p.y - q.y, z = p.z - q.z }
    return { length = function() return math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z) end } end }
  setmetatable(actorObj.position, vmt)
  local guard = { id = 'g1', recordId = 'guard', position = setmetatable({ x = 5, y = 0, z = 0 }, vmt) }
  env.world.activeActors = { guard }
  local nApplied, nSelf = #applied, #selfEv
  H({ ref = 'R', cellKey = '0,0', kind = 'combat', args = { on = true, target = 'guard' }, by = 7 })
  check('StartCombat on a story actor the reporter may not hurt: refused on the peer', #selfEv == nSelf and env.calls.testSet.scriptOrder == 'combat:story')
  H({ ref = 'R', cellKey = '0,0', kind = 'combat', args = { on = true, target = 'guard' }, by = 99 })
  check('...and allowed with the licence', #selfEv == nSelf + 1 and selfEv[#selfEv].data.type == 'Combat' and selfEv[#selfEv].data.target == guard)
  H({ ref = 'R', cellKey = '0,0', kind = 'combat', args = { on = true, target = 'player' }, by = 42 })
  check('no avatar for the reporter: nothing applied', #applied == nApplied and env.calls.testSet.scriptOrder == 'combat:no-avatar')
  env = stubs.install({ system = false })
  package.loaded['scripts.mp.scriptorders'] = nil
  applied = {}
  so = require('scripts.mp.scriptorders')
  so.handlers.MP_ScriptOrder({ ref = 'R', cellKey = '0,0', kind = 'combat', args = { on = true, target = 'player' }, by = 7 })
  check('a client never carries out an order', #applied == 0)
  so.handlers.MP_ScriptOrderRefused({ kind = 'ai', why = 'follower_owned' })
  check('a refusal is said on the client', env.calls.testSet.scriptOrderRefused == 'ai:follower_owned')
  package.loaded['scripts.mp.actors'] = nil
  package.loaded['scripts.mp.combat'] = nil
  package.loaded['scripts.mp.scriptorders'] = nil

  -- OT3-386: the holder rolls a pickpocket with the engine's formula (pickpocket.cpp) on the
  -- authoritative actor and the thief's avatar, and answers PickpocketVerdict.
  env = stubs.install({ system = true })
  do
    local thief = { id = 'av7' }
    local victim = { id = 'npc1' }
    local per = {
      av7 = { agility = 50, luck = 40, sneak = 60, fat = { base = 100, modifier = 0, current = 100 } },
      npc1 = { agility = 30, luck = 30, sneak = 10, fat = { base = 100, modifier = 0, current = 100 } },
    }
    local function attr(name) return function(a) return { modified = per[a.id][name] } end end
    env.types.Actor.stats.attributes = { agility = attr('agility'), luck = attr('luck') }
    env.types.NPC.stats.skills = { sneak = attr('sneak') }
    env.types.Actor.stats.dynamic.fatigue = function(a) return per[a.id].fat end
    env.types.Actor.inventory = function() return { find = function(_, id)
      if id == 'ring_x' then return { type = { record = function() return { value = 100 } end } } end
    end } end
    local gm = { fFatigueBase = 1.25, fFatigueMult = 0.5, iPickMinChance = 5, iPickMaxChance = 75, fPickPocketMod = 0.3 }
    env.core.getGMST = function(n) return gm[n] end
    package.loaded['scripts.mp.actors'] = {
      actorOf = function(d) return d.ref == 'R' and victim or nil end,
      playerObjOf = function(id) return id == 7 and thief or nil end,
    }
    package.loaded['scripts.mp.pickpocket'] = nil
    local pp = require('scripts.mp.pickpocket')
    -- x = (0 + 10 + 4 + 60) * 1.25 = 92.5; y(0) = (6 + 3 + 10) * 1.25 = 23.75; t = 161.25 -> 75.
    local det, chance = pp.roll(thief, victim, 0, function() return 75 end)
    check('pickpocket roll: a cheap take by a good thief caps at iPickMaxChance (roll 75 passes)', det == false and chance == 76)
    det = pp.roll(thief, victim, 0, function() return 76 end)
    check('...and a roll over the cap is detected', det == true)
    -- valueTerm 10 * 0.3 * 100 = 300: y = 323 * 1.25 = 403.75; t < 60/5 -> limit 12.
    det, chance = pp.roll(thief, victim, 300, function() return 12 end)
    check('a costly item drops to the iPickMinChance floor (sneak / 5)', det == false and chance == 13)
    per.av7.fat.current = 0 -- exhausted thief: fatigue term 0.75
    det, chance = pp.roll(thief, victim, 0, function() return 0 end)
    check('fatigue lowers the thief\'s term (55.5*2 - 23.75 = 87.25 -> still capped at 75)', chance == 76)
    per.av7.fat.current = 100
    local n0 = #env.calls.events
    pp.handlers.MP_PickpocketRoll({ ref = 'R', cellKey = '0,0', by = 7, itemId = 'ring_x', n = 1, rollId = 5 })
    local ev = env.calls.events[#env.calls.events]
    check('the holder answers PickpocketVerdict with its roll and the chance',
      #env.calls.events == n0 + 1 and ev.name == 'PickpocketVerdict' and ev.body.rollId == 5
      and type(ev.body.detected) == 'boolean' and ev.body.chance == 13)
    pp.handlers.MP_PickpocketRoll({ ref = 'R', cellKey = '0,0', by = 8, itemId = 'ring_x', n = 1, rollId = 6 })
    ev = env.calls.events[#env.calls.events]
    check('no avatar for the thief: unrolled, said why', ev.body.rollId == 6 and ev.body.unrolled == true and ev.body.why == 'no-avatar')
    env = stubs.install({ system = false })
    package.loaded['scripts.mp.pickpocket'] = nil
    pp = require('scripts.mp.pickpocket')
    pp.handlers.MP_PickpocketRoll({ ref = 'R', cellKey = '0,0', by = 7, itemId = 'ring_x', n = 1, rollId = 7 })
    check('a client never rolls for the server', #env.calls.events == 0)
    package.loaded['scripts.mp.actors'] = nil
    package.loaded['scripts.mp.pickpocket'] = nil
  end
  local objSrc = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  check('objects.lua marks a pickpocket window\'s takes (pick = true)',
    objSrc:find("pick = mode == 'Container' or nil", 1, true) ~= nil
    and objSrc:find("if bw and bw.pick and op == 'take' then body.pick = true end", 1, true) ~= nil)
  check('pickpocket.lua is packaged', io.open('./openmw/files/data/CMakeLists.txt'):read('*a'):find('scripts/mp/pickpocket.lua', 1, true) ~= nil)

  -- companion.lua applies the self-gated parts.
  local cp = io.open('./openmw/files/data/scripts/mp/companion.lua'):read('*a')
  local h = cp:match('MP_ScriptOrderSelf = function%(data%)(.-)\n        end,') or ''
  check('companion.lua: stopcombat removes only the Combat packages aimed at that avatar',
    h:find("return not (p.type == 'Combat' and p.target == t)", 1, true) ~= nil)
  check('companion.lua: an ordered health change never goes below 1', h:find("local floor = a.stat == 'health' and 1", 1, true) ~= nil)
end


print('OT3-272 variants.lua -- a variant carries its phase\'s quest inventory delta, the original none')
do
  package.loaded['scripts.mp.variants'] = nil
  package.loaded['scripts.mp.retry'] = nil
  local env = stubs.install({ system = true })
  local W = package.loaded['openmw.world']
  local tags, removed, teleports, sentTo = {}, {}, {}, {}
  env.mp.setRefPhases = function(obj, keys) tags[obj.id] = (#keys > 0) and table.concat(keys, '+') or nil end
  env.mp.refPhases = function(obj) local t = {}; for k in (tags[obj.id] or ''):gmatch('[^+]+') do t[#t + 1] = k end; return t end
  local invs = {}
  local function mkInv(owner)
    local inv = { items = {} }
    function inv:getAll() return self.items end
    invs[owner] = inv
    return inv
  end
  local nextId = 0
  local function mkObj(id, recordId, extra)
    local o = { id = id, recordId = recordId, count = 1, position = { x = 10, y = 20, z = 30 }, rotation = 'R' }
    for k, v in pairs(extra or {}) do o[k] = v end
    function o:isValid() return not removed[self.id] end
    function o:sendEvent(name, data) sentTo[#sentTo + 1] = { id = self.id, name = name, data = data } end
    function o:teleport(cellArg, pos, opts) teleports[#teleports + 1] = { id = self.id, cellArg = cellArg, pos = pos, opts = opts } end
    function o:remove() removed[self.id] = true end
    return o
  end
  local cell = { isExterior = true, gridX = 3, gridY = 4 }
  local orig = mkObj('orig', 'smuggler', { contentFile = 'morrowind.esm', cell = cell })
  mkInv(orig).items = { { recordId = 'iron_dagger', count = 1 }, { recordId = 'gold_001', count = 25 } }
  env.core.getFormId = function(_, index) return index end
  W.getObjectByFormId = function(index) return index == 42 and orig or nil end
  W.createObject = function(rid, n)
    nextId = nextId + 1
    local o = mkObj('v' .. nextId, rid, { count = n or 1 })
    if rid == 'smuggler' then
      mkInv(o).items = { { recordId = 'gold_001', count = 3, remove = function(self, k) self.removedN = k end } }
    else
      function o:moveInto(inv) inv.items[#inv.items + 1] = { recordId = rid, count = n } end
    end
    return o
  end
  env.types.Actor.objectIsInstance = function() return true end
  env.types.Actor.inventory = function(obj) return invs[obj] or mkInv(obj) end
  env.types.Actor.getEquipment = function(obj) return obj == orig and { [16] = { recordId = 'iron_dagger' } } or {} end
  local deadSet = {}
  env.types.Actor.isDead = function(obj) return deadSet[obj.id] == true end
  env.types.NPC.objectIsInstance = function() return false end
  local variants = require('scripts.mp.variants')
  local held = true
  variants.init({ ownIdFn = function() return 9 end, isHolderOf = function() return held end,
    playerObjOf = function(id) return id == 5 and { id = 'avatar5', isValid = function() return true end } or nil end,
    aiSettings = function() return { fight = 90, flee = 0, alarm = 0 } end })

  variants.applyCellState('3,4', { { ref = 'c:42:1', phase = 'K', inv = { gift_key = 1, Gold_001 = -5, iron_dagger = -3 } } })
  variants.tick(1)
  local vobj = variants.resolve({ ref = orig, vphase = 'K' })
  vobj.cell = cell
  variants.tick(2)
  local counts = {}
  for _, it in ipairs(invs[vobj].items) do counts[it.recordId] = (counts[it.recordId] or 0) + it.count end
  check('the quest gift is on the copy', counts.gift_key == 1, tostring(counts.gift_key))
  check('a removal comes off the copy (ids case-folded), never below zero',
    counts.gold_001 == 20 and (counts.iron_dagger or 0) == 0, tostring(counts.gold_001) .. '/' .. tostring(counts.iron_dagger))
  local oc = {}
  for _, it in ipairs(invs[orig].items) do oc[it.recordId] = (oc[it.recordId] or 0) + it.count end
  check('the original keeps exactly its own inventory', oc.gift_key == nil and oc.gold_001 == 25 and oc.iron_dagger == 1)
  package.loaded['scripts.mp.variants'] = nil
end

-- ====================================== OT3-294 part 4: downed / revive protection on the peer
print('avatar.lua / avatars.lua -- OT3-294 part 4: a downed avatar is an untouchable corpse; a revived one is protected')
do
  -- avatar.lua, run with a hand-made body.
  local now = 100
  local hp = { current = 50, base = 80, modifier = 0 }
  local ft = { current = 90, base = 100, modifier = 0 }
  local mpp = { current = 30, base = 30, modifier = 0 }
  local dead = false
  local onHit, removed, prints = nil, {}, {}
  local actives = { { temporary = true, activeSpellId = 'fire1', effects = { { id = 'firedamage' } } },
    { temporary = true, activeSpellId = 'fort1', effects = { { id = 'fortifyhealth' } } },
    { temporary = false, activeSpellId = 'curse', effects = { { id = 'poison' } } } }
  local me = { controls = {}, position = { x = 0, y = 0, z = 0 }, object = { id = 'av1' }, enableAI = function() end,
    rotation = { getYaw = function() return 0 end, getPitch = function() return 0 end } }
  local vmt = {}
  local function V(x, y, z) return setmetatable({ x = x, y = y, z = z }, vmt) end
  vmt.__sub = function(a, b) return V(a.x - b.x, a.y - b.y, a.z - b.z) end
  vmt.__add = function(a, b) return V(a.x + b.x, a.y + b.y, a.z + b.z) end
  vmt.__mul = function(a, k) return V(a.x * k, a.y * k, a.z * k) end
  vmt.__index = { length = function(p) return math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z) end }
  setmetatable(me.position, vmt)
  local savedPrint = print
  print = function(...) local t = {}; for i = 1, select('#', ...) do t[#t + 1] = tostring((select(i, ...))) end; prints[#prints + 1] = table.concat(t, ' '); savedPrint(...) end
  package.loaded['openmw.self'] = me
  package.loaded['openmw.core'] = { getRealTime = function() return now end, sendGlobalEvent = function() end,
    getGMST = function() return 0 end,
    magic = { effects = { records = { firedamage = { harmful = true }, fortifyhealth = { harmful = false }, poison = { harmful = true } } } } }
  package.loaded['openmw.types'] = { Actor = { STANCE = { Nothing = 0, Weapon = 1 }, getStance = function() return 0 end,
    setStance = function() end, isDead = function() return dead end, isOnGround = function() return true end,
    isSwimming = function() return false end, getEquipment = function() return {} end,
    inventory = function() return { getAll = function() return {} end } end,
    activeSpells = function() return setmetatable({}, { __index = { remove = function(_, id) removed[#removed + 1] = id end },
      __pairs = function() return next, actives, nil end }) end,
    stats = { dynamic = { health = function() return hp end, fatigue = function() return ft end, magicka = function() return mpp end },
      attributes = {}, level = function() return {} end } }, NPC = { objectIsInstance = function() return false end } }
  package.loaded['openmw.interfaces'] = { Combat = { addOnHitHandler = function(h) onHit = h end } }
  package.loaded['openmw.mp'] = mpStub({ upperBody = function() return 'ready' end, isKnockedDown = function() return false end,
    isAttacking = function() return false end })
  package.loaded['openmw.util'] = { vector3 = V }
  package.loaded['scripts.mp.shared'] = nil
  local okL, av = pcall(dofile, './openmw/files/data/scripts/mp/avatar.lua')
  check('avatar.lua loads', okL, tostring(av))
  if okL then
    -- pairs over activeSpells: Lua 5.1 has no __pairs, so the test hands a plain table instead
    package.loaded['openmw.types'].Actor.activeSpells = function()
      local t = {}
      for i, v in ipairs(actives) do t[i] = v end
      return setmetatable(t, { __index = { remove = function(_, id) removed[#removed + 1] = id end } })
    end
    av.engineHandlers.onActive()
    local npcHit = { attacker = { id = 'npc' }, damage = { health = 10 }, successful = true }
    check('control: an NPC blow on a living avatar goes through', onHit(npcHit) == nil)
    av.eventHandlers.mpAvatarDowned({ kind = 'on', safetyS = 60 })
    check('downed: a body that was alive is laid down (health 0)', hp.current == 0)
    dead = true
    check('downed: every hit is vetoed', onHit(npcHit) == false)
    av.eventHandlers.mpAvatarInput({ seq = 1, id = 1, move = 1, side = 0, yaw = 0, pitch = 0, flags = 8 + 16 })
    av.engineHandlers.onUpdate(0.05)
    check('downed: no input reaches the body (no swing, no move)', me.controls.use == 0 and me.controls.movement == 0)
    av.eventHandlers.mpAvatarStats({ dynamic = { hp = { c = 40 }, ft = { c = 10 } } })
    check('downed: its bars are not written (a heal on a corpse)', hp.current == 0 and ft.current == 90)
    now = now + 61
    av.engineHandlers.onUpdate(0.05)
    local said = false
    for _, l in ipairs(prints) do if l:find('SAFETY NET fired on the avatar body', 1, true) then said = true end end
    check('the body\'s own safety net ends a down no end reached, and says so', said and onHit(npcHit) == nil)
    -- Revive: stood up by the resurrect a frame earlier.
    av.eventHandlers.mpAvatarDowned({ kind = 'on', safetyS = 60 })
    dead = false; hp.current = 80
    av.eventHandlers.mpAvatarDowned({ kind = 'revive', hp = 20, fatigueFraction = 0.25, protectMs = 3000 })
    check('revive: the server\'s health and fatigue', hp.current == 20 and ft.current == 25, hp.current .. '/' .. ft.current)
    check('protected: every hit is vetoed', onHit(npcHit) == false)
    hp.current = 5
    av.eventHandlers.mpAvatarInput({ seq = 2, id = 1, move = 0, side = 0, yaw = 0, pitch = 0, flags = 8 + 16 })
    av.engineHandlers.onUpdate(0.05)
    check('protected: health held at the revive\'s (a DoT / area effect that got through)', hp.current == 20)
    check('protected: harmful temporary effects are taken off, the rest kept',
      #removed == 1 and removed[1] == 'fire1', table.concat(removed, ','))
    check('protected: the body does not swing', me.controls.use == 0)
    now = now + 3.1
    av.eventHandlers.mpAvatarInput({ seq = 3, id = 1, move = 0, side = 0, yaw = 0, pitch = 0, flags = 8 + 16 })
    av.engineHandlers.onUpdate(0.05)
    check('after the window: hits land and the swing flows again', onHit(npcHit) == nil and me.controls.use == 1)
    av.eventHandlers.mpAvatarDowned({ kind = 'revive', hp = 20, protectMs = 600000 })
    now = now + 10.5
    check('a protectMs beyond 10 s is capped (no permanent invulnerability)', onHit(npcHit) == nil)
    dead = true; hp.current = 0
    av.eventHandlers.mpAvatarDowned({ kind = 'revive', hp = 20, protectMs = 3000 })
    check('a revive that reaches a body still dead does not write bars onto the corpse', hp.current == 0)
  end
  print = savedPrint

  -- avatars.lua: the peer's bookkeeping.
  fresh()
  local env = stubs.install({ system = true })
  local bodyEv, busy, followerEv, npcEv = {}, {}, {}, {}
  local function mkBody(id) return { id = id, isValid = function() return true end,
    sendEvent = function(_, name, d) bodyEv[#bodyEv + 1] = { body = id, name = name, d = d } end } end
  local body = mkBody('av1')
  local follower = { obj = { id = 'f1', isValid = function() return true end,
    sendEvent = function(_, name, d) followerEv[#followerEv + 1] = { name = name, d = d } end } }
  local npc = { id = 'n1', sendEvent = function(_, name, d) npcEv[#npcEv + 1] = { name = name, d = d } end }
  env.world.activeActors = { body, npc }
  env.types.Player = env.types.Player or {}
  env.types.Player.objectIsInstance = function() return false end
  env.mp.setAvatarBusy = function(o, b) busy[#busy + 1] = { o = o, b = b } end
  for _, m in ipairs({ 'scripts.mp.avatars', 'scripts.mp.objects', 'scripts.mp.actors', 'scripts.mp.world', 'scripts.mp.quests', 'scripts.mp.reconcile' }) do package.loaded[m] = nil end
  package.loaded['scripts.mp.net'] = { flags = { downed = { holdMs = 5000, bleedMaxMs = 45000, protectMs = 3000 } } }
  package.loaded['scripts.mp.objects'] = {}
  package.loaded['scripts.mp.actors'] = { followersOf = function(id) return id == 1 and { follower } or {} end }
  package.loaded['scripts.mp.world'] = {}
  package.loaded['scripts.mp.quests'] = {}
  package.loaded['scripts.mp.reconcile'] = {}
  local okA, avs = pcall(require, 'scripts.mp.avatars')
  check('avatars.lua loads', okA, tostring(avs))
  if okA then
    local puppets = { [1] = { obj = body } }
    avs.init({ puppets = puppets, remoteIdentity = {}, kit = {} })
    local function last(name) for i = #bodyEv, 1, -1 do if bodyEv[i].name == name then return bodyEv[i] end end end
    avs.handlers.MP_PlayerDowned({ id = 1, bleedMs = 30000 })
    local on = last('mpAvatarDowned')
    check('PlayerDowned: the body is told, with a safety net of bleedMaxMs + holdMs + 10 s',
      on and on.d.kind == 'on' and math.abs(on.d.safetyS - 60) < 0.01, on and tostring(on.d.safetyS))
    check('...and the owner\'s followers stand down', followerEv[1] and followerEv[1].name == 'RemoveAIPackages' and followerEv[1].d == 'Combat')
    check('isDowned', avs.isDowned(1))
    -- A new body for the same downed player (restart, handoff, rebuild) is told too.
    local body2 = mkBody('av2')
    puppets[1] = { obj = body2 }
    env.advance(1)
    avs.downedTick(env.now())
    check('a body spawned after the down is laid down as well', last('mpAvatarDowned').body == 'av2' and last('mpAvatarDowned').d.kind == 'on')
    avs.handlers.MP_PlayerDownedEnd({ id = 1, reason = 'giveup' })
    check('PlayerDownedEnd clears it', not avs.isDowned(1) and last('mpAvatarDowned').d.kind == 'off')
    -- The safety net.
    avs.handlers.MP_PlayerDowned({ id = 1, bleedMs = 45000 })
    env.advance(61)
    avs.downedTick(env.now())
    local fired = false
    for _, l in ipairs(env.calls.prints) do if l:find('SAFETY NET fired for #1', 1, true) then fired = true end end
    check('the safety net fires past bleed + hold + slack, logs, and clears', fired and not avs.isDowned(1))
    -- Revive with protection.
    avs.handlers.MP_PlayerDowned({ id = 1, bleedMs = 45000 })
    avs.downedRevive(1, { hp = 20, fatigueFraction = 0.25, protectMs = 3000 })
    local rv = last('mpAvatarDowned')
    check('AvatarResurrect: the body gets the server\'s bars and the window',
      rv.d.kind == 'revive' and rv.d.hp == 20 and rv.d.fatigueFraction == 0.25 and rv.d.protectMs == 3000 and not avs.isDowned(1))
    check('protected: no new fight picks it (busy) and running fights on it are stopped',
      busy[#busy].b == true and busy[#busy].o == body2 and npcEv[1] and npcEv[1].name == 'MP_ScriptOrderSelf'
      and npcEv[1].d.kind == 'stopcombat' and npcEv[1].d.target == body2 and avs.isProtected(1))
    check('the stat report skips the frames between the resurrect and the revive\'s hp', (avs.statsHoldUntil[1] or 0) > env.now())
    env.advance(3.2)
    avs.downedTick(env.now())
    check('the window ends on its own clock; the switch goes off', not avs.isProtected(1) and busy[#busy].b == false)
    -- OT3-535 decision 4: busy is social only, so the switch goes off even for a player in a menu.
    avs.busyOf = function() return true end
    avs.downedRevive(1, { hp = 20, protectMs = 3000 })
    env.advance(3.2)
    avs.downedTick(env.now())
    check('...and stays off for a player in a menu (busy never shields from NPCs)', busy[#busy].b == false)
    avs.busyOf = nil
    avs.handlers.MP_PlayerDowned({ id = 1, bleedMs = 45000 })
    avs.downedRevive(1, { protectMs = 3000 })
    avs.downedForget(1)
    check('the body\'s removal clears downed and protected', not avs.isDowned(1) and not avs.isProtected(1))
    avs.handlers.MP_PlayerDowned({ id = 1, bleedMs = 45000 })
    avs.handlers.MP_PlayerRevived({ id = 1, byId = 2, method = 'hold', protectMs = 3000 })
    check('PlayerRevived lets go of the down on a peer that gets no resurrect', not avs.isDowned(1))
    -- A respawn's resurrect (no protectMs) clears without protecting.
    avs.handlers.MP_PlayerDowned({ id = 1, bleedMs = 45000 })
    avs.downedRevive(1, { cellKey = 'x', x = 1, y = 2, z = 3, restoreHp = true })
    check('a respawn resurrect clears the down and protects nothing', not avs.isDowned(1) and not avs.isProtected(1))
    -- A client ignores all of it.
    env.mp.isSystem = function() return false end
    avs.handlers.MP_PlayerDowned({ id = 1, bleedMs = 45000 })
    check('a client (not the peer) ignores PlayerDowned here', not avs.isDowned(1))
  end
  for _, m in ipairs({ 'scripts.mp.avatars', 'scripts.mp.net', 'scripts.mp.objects', 'scripts.mp.actors', 'scripts.mp.world', 'scripts.mp.quests', 'scripts.mp.reconcile' }) do package.loaded[m] = nil end

  -- The wiring in global.lua (no new top-level local: the chunk is at the limit).
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('global.lua chains the peer\'s downed handlers onto any client ones', gl:find('end)(av.handlers)', 1, true) ~= nil
    and gl:find('eventHandlers[name] = base and function(data) base(data); fn(data) end or fn', 1, true) ~= nil)
  check('global.lua: AvatarResurrect hands the bars and the window on', gl:find('av.downedRevive(data.id, data)', 1, true) ~= nil)
  check('global.lua: a removed body forgets its flags', gl:find('av.downedForget(id)', 1, true) ~= nil)
  check('global.lua: the tick runs; no busy flag reaches the avatars (OT3-535 decision 4)', gl:find('av.downedTick(now)', 1, true) ~= nil
    and gl:find('av.busyOf', 1, true) == nil)
  local avsrc = io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  check('avatar.lua: the hit veto checks downed/protected before the pvp policy',
    avsrc:find('if dn.on or dn.protectedNow() then return false end\n        if not pvp.allows(attack.attacker) then return false end', 1, true) ~= nil)
end

-- OT3-294: downed, not dead -- the downed player's own client (scripts/mp/downed.lua, wired in
-- player.lua, drawn by play/index.html). The server owns the timers; this is what we keep.
print('OT3-294 downed player\'s client')
do
  package.loaded['scripts.mp.downed'] = nil
  local D = require('scripts.mp.downed')
  local t, sent, sounds, pub = 100, {}, {}, nil
  local function mk()
    sent, sounds, pub = {}, {}, nil
    return D.new({ now = function() return t end, send = function(n, b) sent[#sent + 1] = { n = n, b = b } end,
      sound = function(k) sounds[#sounds + 1] = k end, publish = function(s) pub = s end })
  end
  local FLAG = { holdMs = 5000, range = 150, protectMs = 3000, reviveBy = 'anyone' }
  local function ev(tbl) tbl.me = 1; tbl.flag = FLAG; return tbl end
  local function lastSent() return sent[#sent] and sent[#sent].n end

  -- flag absent: nothing, ever (global.lua does not even forward; the module refuses too)
  local s = mk()
  s.onDowned({ id = 1, bleedMs = 45000, downs = 1, cellKey = '0,0', x = 0, y = 0, z = 0, me = 1 })
  check('no flag: a PlayerDowned changes nothing', not s.isOn() and not s.isDowned())
  check('no flag: give up and help send nothing', not s.giveUp() and not s.callHelp() and #sent == 0)
  s.flush()
  check('no flag: nothing is even mirrored to the page', pub == nil)
  s.reset()
  s.flush()
  check('a session reset tells the page "off" (the overlay goes)', pub and pub.on == false and pub.self == nil)

  s = mk()
  s.onDowned(ev({ id = 1, bleedMs = 45000, downs = 1, cellKey = '0,0', x = 10, y = 20, z = 0 }))
  check('PlayerDowned with our id: we are down', s.isDowned() and sounds[1] == 'down')
  t = t + 10
  local snap = s.snapshot()
  check('the bleed runs down locally from the server\'s number', snap.self.bleedMs == 35000 and snap.self.paused == false)
  s.names[2] = 'Bob'
  s.onReviveState(ev({ id = 1, byId = 2, holdMs = 5000, bleedMs = 34000 }))
  t = t + 3
  snap = s.snapshot()
  check('ReviveState with byId: bleed frozen at the server\'s bleedMs, hold ring running',
    snap.self.bleedMs == 34000 and snap.self.paused and snap.self.held.by == 'Bob' and snap.self.held.holdMs == 5000 and snap.self.held.elapsedMs == 3000)
  check('"<Name> is reviving you" said', s.msg and s.msg.text == 'Bob is reviving you.')
  s.onReviveState(ev({ id = 1, bleedMs = 34000, reason = 'released' }))
  t = t + 4
  snap = s.snapshot()
  check('cancel: the hold ring goes, the bleed resumes from the server\'s bleedMs',
    snap.self.held == nil and not snap.self.paused and snap.self.bleedMs == 30000)
  check('the reason is said in plain words', s.msg and s.msg.text == 'Bob let go.')
  s.onReviveState(ev({ id = 1, byId = 2, holdMs = 5000, bleedMs = 30000 }))
  s.onReviveState(ev({ id = 1, bleedMs = 30000, reason = 'too_far' }))
  check('too_far reads as moved away', s.msg.text == 'Bob moved too far away.')
  s.onRevived(ev({ id = 1, byId = 2, method = 'hold', protectMs = 3000 }))
  snap = s.snapshot()
  check('PlayerRevived: the overlay goes, protection for protectMs', snap.self == nil and snap.protectMs == 3000 and sounds[#sounds] == 'complete')
  t = t + 3.1
  s.tick({ pos = { x = 0, y = 0, z = 0 } })
  check('protection ends on time', s.snapshot().protectMs == nil)

  -- server says not downed: any resurrect, a DownedEnd; and a ReviveState for us implies downed
  s = mk()
  s.onDowned(ev({ id = 1, bleedMs = 15000, downs = 3, cellKey = '0,0', x = 0, y = 0, z = 0 }))
  s.onResurrect({ restoreHp = true })
  check('a respawn PlayerResurrect clears the overlay whatever we thought', not s.isDowned())
  s.onReviveState(ev({ id = 1, byId = 2, holdMs = 5000, bleedMs = 9000 }))
  check('a ReviveState about us means we ARE down (missed PlayerDowned)', s.isDowned() and s.snapshot().self.bleedMs == 9000)
  s.onDownedEnd(ev({ id = 1, reason = 'bleedout' }))
  check('PlayerDownedEnd bleedout: overlay gone, said, bleed-out sound', not s.isDowned() and s.msg.text == 'You bled out.' and sounds[#sounds] == 'bleedout')
  s.onDowned(ev({ id = 1, bleedMs = 15000, downs = 1, cellKey = '0,0', x = 0, y = 0, z = 0 }))
  s.reset()
  check('a new session forgets the down (the server re-syncs on join)', not s.isDowned() and not s.isOn())
  s.onResurrect({ standUp = true, protectMs = 3000, hp = 10 })
  check('a stand-up PlayerResurrect alone starts the protection indicator', s.protectUntil > t)

  -- OT3-294 resume: the connection drops while down (the session reset clears it), the new
  -- session has a NEW id, and the server's PlayerDowned {resumed} brings the same down back.
  s = mk()
  s.onDowned(ev({ id = 1, bleedMs = 45000, bleedTotalMs = 45000, downs = 1, cellKey = '0,0', x = 0, y = 0, z = 0 }))
  s.onReviveState(ev({ id = 1, byId = 2, holdMs = 5000, bleedMs = 40000 }))
  s.reset()
  s.flush()
  check('resume: the drop clears the overlay and the hold ring', pub and pub.on == false and not s.isDowned())
  local nsounds = #sounds
  local r = { id = 7, bleedMs = 28000, bleedTotalMs = 45000, downs = 1, cellKey = '0,0', x = 0, y = 0, z = 0, resumed = true }
  r.me = 7; r.flag = FLAG
  s.onDowned(r)
  s.flush()
  check('resume: our new id is down again, with what the server says is left of the same ring',
    s.isDowned() and pub.on and pub.self and pub.self.bleedMs == 28000 and pub.self.bleedTotalMs == 45000 and not pub.self.paused and pub.self.held == nil)
  check('resume: no second "down" sting, a plain notice instead', #sounds == nsounds and s.msg and s.msg.text == 'You are still down.')
  t = t + 2
  check('resume: the bleed runs from the server\'s number', s.snapshot().self.bleedMs == 26000)
  -- The REVIVER drops mid-hold: their session reset leaves no hold, prompt or ring.
  s = mk()
  s.onDowned(ev({ id = 2, bleedMs = 30000, downs = 1, cellKey = '0,0', x = 0, y = 50, z = 0 }))
  s.activate(2, t)
  s.onReviveState(ev({ id = 2, byId = 1, holdMs = 5000, bleedMs = 30000 }))
  check('reviver: holding before the drop', s.reviving())
  s.reset()
  check('reviver: the drop leaves no hold, no prompt, no bodies', not s.reviving() and s.prompt == nil and next(s.others) == nil)
  local r2 = { id = 2, bleedMs = 29000, downs = 1, cellKey = '0,0', x = 0, y = 50, z = 0 }
  r2.me = 9; r2.flag = FLAG
  s.onDowned(r2)
  s.flush()
  check('reviver: the late-joiner sync shows the body, unheld (no ghost ring)', #pub.others == 1 and pub.others[1].held == nil and pub.revive == nil)

  -- give up (the 2 s hold is timed on the page; the command fires once) and help's bucket
  s = mk()
  check('give up while not down sends nothing', not s.giveUp())
  s.onDowned(ev({ id = 1, bleedMs = 45000, downs = 1, cellKey = '0,0', x = 0, y = 0, z = 0 }))
  check('give up while down sends DownedGiveUp', s.giveUp() and lastSent() == 'DownedGiveUp')
  sent = {}
  check('help: two at once (the server\'s burst)', s.callHelp() and s.callHelp() and #sent == 2 and sent[1].n == 'DownedHelp')
  check('help: the third is held back, with the cooldown shown', not s.callHelp() and #sent == 2 and s.snapshot().self.helpReadyMs > 0)
  t = t + 5
  check('help: one back after 5 s', s.helpReadyIn() == 0 and s.callHelp() and #sent == 3)

  -- wiring: player.lua / global.lua / page
  local MP = './openmw/files/data/scripts/mp/'
  local pl, gl = io.open(MP .. 'player.lua'):read('*a'), io.open(MP .. 'global.lua'):read('*a')
  for _, n in ipairs({ 'PlayerDowned', 'ReviveState', 'PlayerRevived', 'PlayerDownedEnd', 'DownedHelp', 'ReviveResult' }) do
    check('global.lua routes MP_' .. n .. ' to the player only with the flag',
      gl:find('    MP_' .. n .. " = function(data)\n        local f = not mp.isSystem() and (net.flags or {}).downed\n        if f then data.me, data.flag = net.playerId, f; toPlayer('MP_" .. n .. "', data) end", 1, true) ~= nil)
    check('player.lua handles MP_' .. n, pl:find('        MP_' .. n .. ' = function(data) downedState.', 1, true) ~= nil)
  end
  check('PlayerResurrect forwards fatigueFraction and protectMs',
    gl:find('fatigueFraction = data.fatigueFraction, protectMs = data.protectMs }', 1, true) ~= nil)
  check('the stand-up sets fatigue to fatigueFraction x base, then clears the overlay',
    pl:find('f.current = math.max(0, math.floor(f.base * tonumber(data.fatigueFraction)))', 1, true) ~= nil
    and pl:find('downedState.onResurrect(data)', 1, true) ~= nil)
  check('the page commands are allowed in a release build', pl:find('downed = true, revive = true, -- OT3-294', 1, true) ~= nil
    and pl:find("if cmd == 'downed:giveup' then downedState.giveUp(); return end", 1, true) ~= nil
    and pl:find("if cmd == 'downed:help' then downedState.callHelp(); return end", 1, true) ~= nil)
  check('the PlayerDeath resend is untouched', io.open(MP .. 'identity.lua'):read('*a'):find("if dead and wasDead and now - (deathSentAt or 0) >= 5 then", 1, true) ~= nil)
  check('downed.lua is packaged', io.open('./openmw/files/data/CMakeLists.txt'):read('*a'):find('scripts/mp/downed.lua', 1, true) ~= nil)
  package.loaded['scripts.mp.downed'] = nil
end

-- OT3-294 part 3: everyone else's client -- the reviver's intent, the prompt, the marker.
print('OT3-294 revivers\' client')
do
  package.loaded['scripts.mp.downed'] = nil
  local D = require('scripts.mp.downed')
  local t, sent, sounds = 100, {}, {}
  local function mk()
    sent, sounds = {}, {}
    return D.new({ now = function() return t end, send = function(n, b) sent[#sent + 1] = { n = n, b = b } end,
      sound = function(k) sounds[#sounds + 1] = k end })
  end
  local FLAG = { holdMs = 5000, range = 150, protectMs = 3000, reviveBy = 'anyone' }
  local function ev(tbl) tbl.me = 1; tbl.flag = FLAG; return tbl end
  local function names() local o = {}; for _, x in ipairs(sent) do o[#o + 1] = x.n end; return table.concat(o, ',') end
  local HERE = { pos = { x = 0, y = 0, z = 0 }, yaw = 0, cellKey = '0,0', activateHeld = true }
  local function ctx(over) local c = {}; for k, v in pairs(HERE) do c[k] = v end; for k, v in pairs(over or {}) do c[k] = v end; return c end

  local s = mk()
  check('no flag: Activate on any body is not ours (today\'s behaviour)', s.activate(2) == nil and #sent == 0)
  s.onDowned(ev({ id = 2, bleedMs = 30000, downs = 1, cellKey = '0,0', x = 0, y = 100, z = 0 }))
  s.names[2] = 'Ann'
  check('a downed player is tracked, with a sound', s.others[2] ~= nil and sounds[1] == 'other_down')
  check('Activate on a body that is NOT downed: nothing (as today)', s.activate(3) == nil and #sent == 0)
  check('Activate on our own id: nothing', s.activate(1) == nil)
  -- prompt: in range and in front; not behind, not far, not someone else's hold
  s.tick(ctx({ activateHeld = false }))
  check('in range and looking at the body: the prompt names them', s.prompt and s.prompt.id == 2 and s.prompt.name == 'Ann')
  s.tick(ctx({ activateHeld = false, yaw = math.pi }))
  check('looking away: no prompt', s.prompt == nil)
  s.tick(ctx({ activateHeld = false, pos = { x = 0, y = -200, z = 0 } }))
  check('out of range: no prompt', s.prompt == nil)

  -- hold: key down -> ReviveStart; the ring waits for the server
  check('Activate on a downed body: ReviveStart {id}', s.activate(2) == 'start' and sent[1].n == 'ReviveStart' and sent[1].b.id == 2)
  check('pending until the server says so (no ring yet)', s.snapshot().revive.state == 'pending' and s.snapshot().prompt == nil)
  t = t + 0.3
  s.onReviveState(ev({ id = 2, byId = 1, holdMs = 5000, bleedMs = 29000 }))
  t = t + 2
  local r = s.snapshot().revive
  check('ReviveState byId = us: the ring runs from ITS arrival', r.state == 'holding' and r.elapsedMs == 2000 and sounds[#sounds] == 'loop_start')
  check('looking away is NOT a cancel', s.tick(ctx({ yaw = math.pi })) == nil and s.reviving())
  check('a repeat press while holding sends nothing', s.activate(2) == nil and #sent == 1)
  for _, case in ipairs({
    { 'releasing the key', { activateHeld = false }, 'released' },
    { 'walking out of range', { pos = { x = 0, y = 300, z = 0 } }, 'too_far' },
    { 'a different cell', { cellKey = '1,0' }, 'too_far' },
    { 'opening a menu', { uiMode = 'Interface' }, 'menu' },
    { 'drawing / attacking', { combat = true }, 'combat' },
    { 'being knocked down', { knocked = true }, 'knocked' },
  }) do
    sent = {}
    s.revive = { id = 2, state = 'holding', holdMs = 5000, at = t, pressedAt = t }
    local cause = s.tick(ctx(case[2]))
    check(case[1] .. ' cancels: ReviveCancel', cause == case[3] and names() == 'ReviveCancel' and not s.reviving(), tostring(cause) .. ' ' .. names())
    check(case[1] .. ': the cancel carries its cause (OT3-278, logged by the server)', sent[1] and sent[1].b.cause == case[3], tostring(sent[1] and sent[1].b.cause))
  end
  sounds = {}
  s.revive = { id = 2, state = 'holding', holdMs = 5000, at = t, pressedAt = t }
  sent = {}
  s.onReviveState(ev({ id = 2, bleedMs = 25000, reason = 'too_far' }))
  check('the server cancelling our hold: stop, say why, no second cancel', not s.reviving() and #sent == 0 and s.msg.text == 'You moved too far away.' and sounds[1] == 'loop_stop')

  -- someone else's hold: marker shows it, prompt hidden, our press refused locally
  s.onReviveState(ev({ id = 2, byId = 5, holdMs = 5000, bleedMs = 25000 }))
  s.names[5] = 'Cy'
  s.tick(ctx({ activateHeld = false }))
  local o = s.snapshot().others[1]
  check('another reviver: the marker says being revived, the prompt is hidden', o.held and o.held.by == 'Cy' and o.paused and s.prompt == nil)
  sent = {}
  check('...and our press is answered locally', s.activate(2) == nil and #sent == 0 and s.msg.text == 'Ann is already being revived.')
  s.onReviveState(ev({ id = 2, bleedMs = 25000, reason = 'released' }))

  -- ReviveResult reasons, in plain words
  for reason, text in pairs({ too_far = 'Too far away.', busy = 'Close the menu first.', already = 'Ann is already being revived.',
      not_downed = 'Ann is not down any more.', not_allowed = 'You cannot revive Ann.', self = 'You cannot revive yourself.' }) do
    s.revive = { id = 2, state = 'pending', holdMs = 5000, pressedAt = t }
    s.onResult({ ok = false, id = 2, reason = reason, me = 1, flag = FLAG })
    check('ReviveResult ' .. reason .. ': "' .. text .. '"', s.msg.text == text and not s.reviving())
  end

  -- toggle mode
  s.setMode('toggle')
  sent = {}
  check('toggle: a press starts', s.activate(2) == 'start' and names() == 'ReviveStart')
  t = t + 0.1
  check('toggle: the same press seen as a key edge does not stop it', s.activatePressed() == nil and s.reviving())
  s.onReviveState(ev({ id = 2, byId = 1, holdMs = 5000, bleedMs = 25000 }))
  check('toggle: letting go of the key is not a cancel', s.tick(ctx({ activateHeld = false })) == nil and s.reviving())
  t = t + 1
  check('toggle: a second press stops it', s.activatePressed() == 'cancel' and names() == 'ReviveStart,ReviveCancel')
  check('toggle: ...and the activation event of that same press does not restart it', s.activate(2) == 'cancel' and names() == 'ReviveStart,ReviveCancel')
  t = t + 1
  check('toggle: pressing on the body again starts again', s.activate(2) == 'start')
  check('toggle: the activation event of the starting press does not stop it', s.activate(2) == nil and s.reviving())
  t = t + 0.5
  check('toggle: pressing on the body while holding stops', s.activate(2) == 'cancel' and not s.reviving())
  s.setMode('hold')
  -- s204 2026-11-12: the key edge starts a hold on the PROMPTED body (the engine focus ray may miss it)
  t = t + 1
  s.onReviveState(ev({ id = 2, bleedMs = 25000, reason = 'released' }))
  s.tick(ctx({ activateHeld = false }))
  sent = {}
  check('the prompt is up', s.prompt and s.prompt.id == 2)
  check('Activate pressed with the prompt up: ReviveStart on the prompted body', s.activatePressed() == 'start' and names() == 'ReviveStart' and sent[1].b.id == 2)
  check('...and the engine activation of the same press sends nothing more', s.activate(2) == nil and names() == 'ReviveStart')
  s.onReviveState(ev({ id = 2, bleedMs = 25000, reason = 'released' }))
  s.revive = nil
  s.tick(ctx({ activateHeld = false, yaw = math.pi }))
  sent = {}
  check('no prompt: a key press starts nothing', s.activatePressed() == nil and #sent == 0)
  -- OT3-278: in a menu the hold would be cancelled ('menu') on the frame it started (s204's
  -- ReviveStart + ReviveCancel 1 ms apart): no prompt there, so the key edge starts nothing.
  s.tick(ctx({ activateHeld = false }))
  check('(the prompt is back out of the menu)', s.prompt and s.prompt.id == 2)
  s.tick(ctx({ activateHeld = false, uiMode = 'Interface' }))
  sent = {}
  check('in a menu: no prompt', s.prompt == nil)
  check('in a menu: the Activate key edge starts nothing', s.activatePressed() == nil and #sent == 0)
  s.tick(ctx({ activateHeld = false }))
  check('menu closed: the prompt is back', s.prompt and s.prompt.id == 2)

  -- OT3-294 touch: the page's Hold-to-revive button (revive:press / revive:release:<cause>)
  sent = {}
  check('touch: a button press starts on the prompted body', s.pagePress() == 'start' and names() == 'ReviveStart' and sent[1].b.id == 2)
  check('touch: the Activate key edge on top sends nothing more (no double start)', s.activatePressed() == nil and names() == 'ReviveStart')
  s.onReviveState(ev({ id = 2, byId = 1, holdMs = 5000, bleedMs = 25000 }))
  check('touch: the held button counts as Activate held (hold mode)', s.tick(ctx({ activateHeld = false })) == nil and s.reviving())
  check('touch: a release is not a cancel by itself in Lua', s.pageRelease('left') == nil and s.reviving())
  check('touch: the next frame lets go with the page cause', s.tick(ctx({ activateHeld = false })) == 'left' and sent[#sent].n == 'ReviveCancel' and sent[#sent].b.cause == 'left', tostring(sent[#sent].b.cause))
  s.onReviveState(ev({ id = 2, bleedMs = 25000, reason = 'released' }))
  s.tick(ctx({ activateHeld = false }))
  sent = {}
  s.pagePress()
  s.onReviveState(ev({ id = 2, byId = 1, holdMs = 5000, bleedMs = 25000 }))
  s.pageRelease('bogus')
  check('touch: an unknown cause reads released', s.tick(ctx({ activateHeld = false })) == 'released' and sent[#sent].b.cause == 'released')
  s.onReviveState(ev({ id = 2, bleedMs = 25000, reason = 'released' }))
  s.tick(ctx({ activateHeld = false }))
  sent = {}
  s.pagePress()
  s.onReviveState(ev({ id = 2, byId = 1, holdMs = 5000, bleedMs = 25000 }))
  s.pageRelease('released')
  check('touch: the key still held keeps the hold after the button lets go', s.tick(ctx({ activateHeld = true })) == nil and s.reviving())
  check('touch: then the key let go ends it as released, not the old button cause', s.tick(ctx({ activateHeld = false })) == 'released')
  s.onReviveState(ev({ id = 2, bleedMs = 25000, reason = 'released' }))
  s.tick(ctx({ activateHeld = false }))
  -- toggle: tap starts, the release is nothing, the next tap stops; losing the page stops too
  s.setMode('toggle')
  sent = {}
  check('touch toggle: a tap starts', s.pagePress() == 'start' and s.pageRelease('released') == nil)
  s.onReviveState(ev({ id = 2, byId = 1, holdMs = 5000, bleedMs = 25000 }))
  check('touch toggle: nothing held is not a cancel', s.tick(ctx({ activateHeld = false })) == nil and s.reviving())
  t = t + 1
  check('touch toggle: the next tap stops', s.pagePress() == 'cancel' and names() == 'ReviveStart,ReviveCancel' and sent[2].b.cause == 'toggle')
  s.pageRelease('released')
  s.onReviveState(ev({ id = 2, bleedMs = 25000, reason = 'released' }))
  t = t + 1
  s.tick(ctx({ activateHeld = false }))
  sent = {}
  s.pagePress(); s.pageRelease('released')
  check('touch toggle: the page hidden stops the hold', s.pageRelease('hidden') == 'cancel' and names() == 'ReviveStart,ReviveCancel' and sent[2].b.cause == 'hidden')
  s.setMode('hold')
  t = t + 1
  s.tick(ctx({ activateHeld = false }))

  -- completion, DownedEnd, help ping, late joiner
  sounds = {}
  s.activate(2)
  s.onReviveState(ev({ id = 2, byId = 1, holdMs = 5000, bleedMs = 25000 }))
  s.onRevived(ev({ id = 2, byId = 1, method = 'hold', protectMs = 3000 }))
  check('PlayerRevived by us: marker gone, completion sound, said', s.others[2] == nil and not s.reviving()
    and sounds[#sounds] == 'complete' and s.msg.text == 'You revived Ann.')
  s.onDowned(ev({ id = 4, bleedMs = 20000, downs = 2, cellKey = '0,0', x = 50, y = 50, z = 0 }))
  s.onHelp(ev({ id = 4, cellKey = '0,0', x = 50, y = 50, z = 0 }))
  check('DownedHelp: a ping for the page and a sound', s.ping and s.ping.id == 4 and sounds[#sounds] == 'help' and s.snapshot().others[1].helpAgoMs == 0)
  s.onDownedEnd(ev({ id = 4, reason = 'giveup' }))
  check('PlayerDownedEnd: the marker clears', s.others[4] == nil)
  -- a late joiner: PlayerDowned then ReviveState with the FULL holdMs
  s = mk()
  s.onDowned(ev({ id = 6, bleedMs = 12000, downs = 1, cellKey = '0,0', x = 0, y = 0, z = 0 }))
  s.onReviveState(ev({ id = 6, byId = 7, holdMs = 5000, bleedMs = 12000 }))
  t = t + 1
  o = s.snapshot().others[1]
  check('late joiner: marker with the frozen bleed and the hold ring from arrival', o.bleedMs == 12000 and o.paused and o.held.elapsedMs == 1000)
  s = mk()
  s.onReviveState(ev({ id = 8, byId = 7, holdMs = 5000, bleedMs = 9000 }))
  check('a ReviveState before any PlayerDowned still tracks them (no marker until placed)', s.others[8] and s.others[8].unplaced
    and (function() for _, x in ipairs(s.snapshot().others) do if x.id == 8 then return x.cellKey == nil end end end)())
  -- a reviver who goes down stops holding (and the server cancels with reviver_down)
  s = mk()
  s.onDowned(ev({ id = 2, bleedMs = 30000, downs = 1, cellKey = '0,0', x = 0, y = 50, z = 0 }))
  s.activate(2)
  s.onDowned(ev({ id = 1, bleedMs = 30000, downs = 1, cellKey = '0,0', x = 0, y = 0, z = 0 }))
  check('going down ourselves ends our hold', not s.reviving() and s.isDowned())
  check('while down we cannot start one', s.activate(2) == nil)

  -- nameplates
  package.loaded['scripts.mp.nameplates'] = nil
  local NP = require('scripts.mp.nameplates')
  check('nameplate: "Downed" replaces the title line', NP.label('Ann', 'Journeyman', 'Downed') == 'Ann\nDowned' and NP.label('Ann', 'Journeyman') == 'Ann\nJourneyman')
  local shown = {}
  local pl = NP.new({ cameraPos = function() return { x = 0, y = 0, z = 0 } end, posOf = function(o) return o end,
    project = function() return 1, 1 end, create = function() return { show = function(txt) shown[#shown + 1] = txt end, hide = function() end } end })
  pl.setPlates({ { id = 2, name = 'Ann', title = 'Hireling', obj = { x = 10, y = 0, z = 0 } } })
  pl.setStatus({ [2] = 'Downed' })
  pl.update(1)
  check('nameplate of a downed puppet reads Downed', shown[1] == 'Ann\nDowned')

  -- wiring: the Activate intercept, flag-gated, only on puppets; NPCs untouched
  local MP = './openmw/files/data/scripts/mp/'
  local q, gl, pls = io.open(MP .. 'quests.lua'):read('*a'), io.open(MP .. 'global.lua'):read('*a'), io.open(MP .. 'player.lua'):read('*a')
  check('quests.lua: a puppet activation is still refused, and reported first',
    q:find("    if deps.isMpPuppetFn and deps.isMpPuppetFn(obj) then\n        if deps.puppetActivatedFn then pcall(deps.puppetActivatedFn, obj) end\n        return false\n    end", 1, true) ~= nil)
  check('global.lua reports it only with the flag, never on the peer, by player id',
    gl:find("if not (net.flags or {}).downed or mp.isSystem() then return end\n            local id = puppetBodies[obj.id]\n            if id then toPlayer('MP_PuppetActivated', { id = id }) end", 1, true) ~= nil)
  check('player.lua hands it to the state machine', pls:find('MP_PuppetActivated = function(data)\n            downedState.activate(data.id)', 1, true) ~= nil)
  check('the reviver cannot attack or cast, and walks', pls:find('pcall(I.Controls.overrideCombatControls, reviving)', 1, true) ~= nil
    and pls:find('if reviving then self.controls.run = false end', 1, true) ~= nil)
  check('release key state comes from the engine Activate action (a trigger has no boolean value)',
    pls:find("pcall(function() return input.isActionPressed(input.ACTION.Activate) end)", 1, true) ~= nil
    and pls:find("getBooleanActionValue, 'Activate'", 1, true) == nil)
  local ab = io.open('./openmw/files/data/scripts/omw/input/actionbindings.lua')
  if ab then
    local abt = ab:read('*a'); ab:close()
    check('engine: Activate is registered as a trigger (so it has no action value to read)',
      abt:find('Activate = input.ACTION.Activate,', 1, true) ~= nil and abt:find('input.registerTrigger {', 1, true) ~= nil)
  end
  check('the downed camera: free orbit (Preview) while down, mode control held, the alive view back on stand-up',
    pls:find('if mode ~= camera.MODE.Preview then pcall(camera.setMode, camera.MODE.Preview) end', 1, true) ~= nil
    and pls:find("pcall(I.Camera.disableModeControl, 'mpdowned')", 1, true) ~= nil
    and pls:find("pcall(I.Camera.enableModeControl, 'mpdowned')", 1, true) ~= nil
    and pls:find('    downedCamera(okD and dead == true)\n', 1, true) ~= nil)
  check('Settings > Revive reaches the engine', pls:find("local reviveMode = cmd:match('^revive:(%a+)$')", 1, true) ~= nil)
  -- OT3-294 polish: no death music while merely downed; the engine never pushes the main menu in MP.
  check('Died is swallowed while we are downed (no death music), passed on otherwise',
    pls:find('Died = function()\n            if downedState.isDowned() then return false end\n        end,', 1, true) ~= nil)
  local mus = io.open('./openmw/files/data-mw/scripts/omw/music/music.lua')
  if mus then
    local mt = mus:read('*a'); mus:close()
    check('the builtin music script is what plays the death music on Died', mt:find('Died = playerDied', 1, true) ~= nil)
  end
  local smf = io.open('./openmw/apps/openmw/mwstate/statemanagerimp.cpp')
  if smf then
    local sm = smf:read('*a'); smf:close()
    local a = sm:find('void MWState::StateManager::askLoadRecent()', 1, true)
    local g = a and sm:find('MWMP::NetManager::State::Joined)\n        return;', a, true)
    local m = a and sm:find('pushGuiMode(MWGui::GM_MainMenu)', a, true)
    check('askLoadRecent returns early when joined (no main menu over a downed body)', g ~= nil and m ~= nil and g < m)
  end

  -- the real quests handler: puppet -> reported + refused; NPC path unchanged
  fresh()
  local env = stubs.install({})
  package.loaded['scripts.mp.quests'] = nil
  local okQ, quests = pcall(require, 'scripts.mp.quests')
  if okQ then
    local reported = {}
    local player = { id = 'P' }
    pcall(quests.init, { playerFn = function() return player end, isMpPuppetFn = function(o) return o.puppet == true end,
      puppetActivatedFn = function(o) reported[#reported + 1] = o.id end, ownCellKeyFn = function() return '0,0' end })
    local r1 = quests.onNpcActivate({ id = 'body', puppet = true }, player)
    check('Activate on a player puppet: refused (false) and reported', r1 == false and reported[1] == 'body')
    local okN = pcall(quests.onNpcActivate, { id = 'npc', puppet = false, isValid = function() return true end }, player)
    check('Activate on an NPC: not reported', #reported == 1, tostring(okN))
  else
    check('quests.lua loads under the stubs', false, tostring(quests))
  end
  package.loaded['scripts.mp.quests'] = nil
  package.loaded['scripts.mp.downed'] = nil
  package.loaded['scripts.mp.nameplates'] = nil
end

-- OT3-532: the peer's living bar stands a dead-latched client up (s221: ~6 s a corpse after a
-- real revive with the peer at hp 9). The engine's dead flag is cleared only by a resurrect.
print('OT3-532: the stand-up on the peer\'s word')
do
  package.loaded['scripts.mp.downed'] = nil
  local D = require('scripts.mp.downed')
  local L = D.newStandUp()
  check('alive, a report changes nothing', L.report(false, 30, false, 10) == false and not L.isPending())
  check('dead and the peer at 0: still dead (no stand-up)', L.report(true, 0, false, 10) == false and not L.isPending())
  check('dead and the peer at 0.5: below a living bar', L.report(true, 0.5, false, 10) == false)
  check('dead while the server says DOWN: no stand-up (the peer has not laid the body yet)', L.report(true, 9, true, 10) == false and not L.isPending())
  -- A living report while dead stands us up only once it is confirmed (the server's rule).
  local function upAt(Lx, hp, t0) Lx.report(true, hp, false, t0); return Lx.report(true, hp, false, t0 + D.STANDUP_CONFIRM_S) end
  check('dead, not down, the peer at 9: the first living report only opens the wait (the peer\'s 0 may be late)',
    L.report(true, 9, false, 10) == false and not L.isPending())
  check('...a second one sooner than STANDUP_CONFIRM_S still waits', L.report(true, 9, false, 10.25) == false and not L.isPending())
  check('...one at STANDUP_CONFIRM_S after the first: stand up', L.report(true, 9, false, 10 + D.STANDUP_CONFIRM_S) == true and L.isPending())
  check('...and every further one while still dead (a resurrect of a living body is a no-op)', L.report(true, 9, false, 11.25) == true)
  check('a junk bar: no stand-up', D.newStandUp().report(true, 'x', false, 10) == false)
  check('tick: still dead this frame (the resurrect not run yet): nothing yet', L.tick(true, 0, 11.3) == nil and L.isPending())
  check('tick: up, but the refill landed last (hp 35): the peer\'s 9 again', L.tick(false, 35, 11.4) == 9 and not L.isPending())
  L.report(false, 9, false, 11.5) -- up: the wait is closed
  local L2 = D.newStandUp()
  L2.report(true, 9, false, 5)
  check('the peer\'s late 0 inside the wait closes it: a local death it confirms is not resurrected',
    L2.report(true, 0, false, 5.5) == false and L2.report(true, 9, false, 6.2) == false and not L2.isPending())
  check('...a living report confirmed after that one stands up', L2.report(true, 9, false, 6.2 + D.STANDUP_CONFIRM_S) == true)
  local L3 = D.newStandUp()
  L3.report(true, 9, false, 5)
  check('a second living report past STANDUP_WINDOW_S restarts the wait (the server\'s 15 s)',
    L3.report(true, 9, false, 5 + D.STANDUP_WINDOW_S + 1) == false and not L3.isPending()
    and L3.report(true, 9, false, 5 + D.STANDUP_WINDOW_S + 1 + D.STANDUP_CONFIRM_S) == true)
  local L4 = D.newStandUp()
  L4.report(true, 9, false, 5)
  check('a down inside the wait closes it', L4.report(true, 9, true, 5.5) == false and L4.report(true, 9, false, 6.5) == false)
  upAt(L, 12, 20)
  check('tick: up at the peer\'s value already: nothing to write', L.tick(false, 12, 21.1) == nil and not L.isPending())
  L.report(false, 1, false, 21.2)
  upAt(L, 12, 30)
  check('a newer living report while still dead updates the value', L.report(true, 14, false, 31.1) == true and L.tick(false, 35, 31.2) == 14)
  upAt(L, 12, 40)
  check('an alive report clears a pending stand-up (its own write rules)', L.report(false, 20, false, 41.1) == false and not L.isPending())
  upAt(L, 12, 50)
  check('the peer at 0 again before we got up: nothing pending', L.report(true, 0, false, 51.1) == false and L.tick(false, 35, 51.2) == nil)
  upAt(L, 12, 60)
  check('never got up within the window: given up', L.tick(true, 0, 61 + D.STANDUP_REASSERT_S + 0.1) == nil and not L.isPending())
  local pl = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local h = pl:match('MP_SelfStats = function%(data%)(.-)\n        end,\n')
  check('wired: MP_SelfStats resurrects on standUp.report (with the downed flag), before the bar write',
    h ~= nil and h:find('standUp.report(okd and isDead == true, data.hp.c, downedState.isDowned(), core.getRealTime())', 1, true) ~= nil
    and h:find('mp.resurrect()', 1, true) ~= nil
    and h:find('mp.resurrect()', 1, true) < h:find('d.health(self).current = data.hp.c', 1, true), tostring(h ~= nil))
  check('wired: standUpTick runs every frame and rebases the bar tracker',
    pl:find("step('standUpTick', standUpTick)", 1, true) ~= nil and pl:find('identity.rebaseBars()', 1, true) ~= nil)
  local id = io.open('./openmw/files/data/scripts/mp/identity.lua'):read('*a')
  check('identity.rebaseBars forgets prev and banks nothing', id:find('function identity.rebaseBars()\n    for _, t in pairs(tracked) do t.prev = nil end\nend', 1, true) ~= nil)
  package.loaded['scripts.mp.downed'] = nil
end

-- OT3-294 follow-ups: names on the events, the late joiner's hold ring, the bleed ring's fixed
-- size, the reviver's reward, not_facing; then both halves of the chained global handlers.
print('OT3-294 follow-ups (client)')
do
  package.loaded['scripts.mp.downed'] = nil
  local D = require('scripts.mp.downed')
  local t, sent = 100, {}
  local s = D.new({ now = function() return t end, send = function(n, b) sent[#sent + 1] = { n = n, b = b } end })
  local FLAG = { holdMs = 5000, range = 150, protectMs = 3000, reviveBy = 'anyone' }
  local function ev(tbl) tbl.me = 1; tbl.flag = FLAG; return tbl end
  -- names: the event's name wins over the body's; neither -> "Someone"
  s.onDowned(ev({ id = 2, name = 'Ann', bleedMs = 20000, bleedTotalMs = 30000, downs = 2, cellKey = '0,0', x = 0, y = 50, z = 0 }))
  local o = s.snapshot().others[1]
  check('PlayerDowned name names a body we have never seen', o.name == 'Ann')
  check('bleedTotalMs is the ring\'s full size, bleedMs what is left', o.bleedTotalMs == 30000 and o.bleedMs == 20000)
  s.names[2] = 'ann (body)'
  check('the server\'s name beats the body\'s', s.snapshot().others[1].name == 'Ann')
  s.onDowned(ev({ id = 3, bleedMs = 20000, downs = 1, cellKey = '0,0', x = 0, y = 50, z = 0 }))
  s.names[3] = 'Body Name'
  local byId = {}
  for _, x in ipairs(s.snapshot().others) do byId[x.id] = x end
  check('no name on the event: the body\'s name, no total (older server)', byId[3].name == 'Body Name' and byId[3].bleedTotalMs == nil)
  s.onDowned(ev({ id = 4, bleedMs = 20000, downs = 1, cellKey = '0,0', x = 0, y = 50, z = 0 }))
  byId = {}
  for _, x in ipairs(s.snapshot().others) do byId[x.id] = x end
  check('neither: "Someone"', byId[4].name == 'Someone')
  -- late joiner: holdLeftMs puts the ring in step
  s.onReviveState(ev({ id = 2, byId = 7, byName = 'Cy', holdMs = 5000, holdLeftMs = 1800, bleedMs = 20000 }))
  o = s.snapshot().others[1]
  check('late joiner: the ring starts at holdMs - holdLeftMs (3.2 s in), the reviver named by byName',
    o.held.elapsedMs == 3200 and o.held.by == 'Cy', tostring(o.held.elapsedMs) .. ' ' .. tostring(o.held.by))
  s.onReviveState(ev({ id = 2, bleedMs = 20000, reason = 'released' }))
  -- us downed: the reviver out of view is named; our ring's full size
  s.onDowned(ev({ id = 1, name = 'Me', bleedMs = 40000, bleedTotalMs = 45000, downs = 1, cellKey = '0,0', x = 0, y = 0, z = 0 }))
  check('our own ring: bleedTotalMs', s.snapshot().self.bleedTotalMs == 45000)
  s.onReviveState(ev({ id = 1, byId = 9, byName = 'Far Friend', holdMs = 5000, holdLeftMs = 5000, bleedMs = 40000 }))
  check('"<byName> is reviving you" for a reviver we cannot see', s.msg.text == 'Far Friend is reviving you.' and s.snapshot().self.held.elapsedMs == 0)
  s.onRevived(ev({ id = 1, name = 'Me', byId = 9, byName = 'Far Friend', method = 'hold', protectMs = 3000 }))
  check('...and "<byName> revived you."', s.msg.text == 'Far Friend revived you.')
  -- the reviver's reward in the revive-complete toast
  s.onDowned(ev({ id = 5, name = 'Dee', bleedMs = 20000, bleedTotalMs = 45000, downs = 1, cellKey = '0,0', x = 0, y = 50, z = 0 }))
  s.activate(5)
  s.onReviveState(ev({ id = 5, byId = 1, holdMs = 5000, holdLeftMs = 5000, bleedMs = 20000 }))
  s.onRevived(ev({ id = 5, name = 'Dee', byId = 1, method = 'hold', protectMs = 3000, reward = 20 }))
  check('PlayerRevived reward: shown in the toast', s.msg.text == 'You revived Dee. +20 gold', s.msg.text)
  s.onDowned(ev({ id = 6, name = 'Eve', bleedMs = 20000, downs = 1, cellKey = '0,0', x = 0, y = 50, z = 0 }))
  s.onRevived(ev({ id = 6, name = 'Eve', byId = 1, method = 'hold', protectMs = 3000 }))
  check('no reward field: no gold said', s.msg.text == 'You revived Eve.')
  s.onDowned(ev({ id = 8, name = 'Fay', bleedMs = 20000, downs = 1, cellKey = '0,0', x = 0, y = 50, z = 0 }))
  s.activate(8)
  s.onResult({ ok = false, id = 8, reason = 'not_facing', me = 1, flag = FLAG })
  check('ReviveResult not_facing in plain words', s.msg.text == 'Face Fay to revive them.' and not s.reviving())
  s.onDowned(ev({ id = 10, bleedMs = 20000, downs = 1, cellKey = '0,0', x = 0, y = 50, z = 0 }))
  s.onHelp(ev({ id = 10, name = 'Gil', cellKey = '0,0', x = 0, y = 50, z = 0 }))
  check('DownedHelp name', s.msg.text == 'Gil calls for help!')
  package.loaded['scripts.mp.downed'] = nil

  -- the page uses the fixed sizes
  local html = io.open('./play/index.html')
  if html then
    local h = html:read('*a'); html:close()
    check('page: our bleed ring is sized by bleedTotalMs', h:find('var total = s.bleedTotalMs || dn.bleedMax || 1;', 1, true) ~= nil)
  end

  -- Looting / pickpocketing a body (item 6): a player body is never addressable (no net id, no
  -- content file), so no ContainerOpen / take names it; the engine opens a corpse for its own
  -- player only (the peer's idle dummy), never for an avatar or an NPC.
  local ob = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  check('objects.lua addresses only net ids and content refs (a spawned puppet has neither)',
    ob:find('local function addrOf(obj)\n    local netId = objIdToNet[obj.id]\n    if netId then return { net = netId } end\n    if obj.contentFile then return { ref = obj } end\n    return nil\nend', 1, true) ~= nil)
  local ao = io.open('./openmw/apps/openmw/mwworld/actionopen.cpp')
  if ao then
    local a = ao:read('*a'); ao:close()
    check('engine: ActionOpen opens a container/corpse for the player only', a:find('if (actor != MWMechanics::getPlayer())', 1, true) ~= nil)
  end
  local qq = io.open('./openmw/files/data/scripts/mp/quests.lua'):read('*a')
  check('every NPC activation (pickpocket included) of a player body goes through the refusing handler',
    qq:find('I.Activation.addHandlerForType(types.NPC, function(obj, actor)', 1, true) ~= nil)
end

print('OT3-294 item 11: the downed body marker in the engine UI (nameplates.lua)')
do
  package.loaded['scripts.mp.nameplates'] = nil
  package.loaded['scripts.mp.downed'] = nil
  local NP = require('scripts.mp.nameplates')
  local D = require('scripts.mp.downed')
  local t = 100
  local shown = {}
  local function env()
    return { now = function() return t end, cameraPos = function() return { x = 0, y = 0, z = 0 } end,
      posOf = function(o) return o end, project = function() return 10, 20 end,
      create = function()
        local e = {}
        e.show = function(txt, x, y, style) e.txt, e.style, e.vis = txt, style, true end
        e.hide = function() e.vis = false end
        e.destroy = function() end
        shown[#shown + 1] = e
        return e
      end }
  end
  local function visible()
    local o = {}
    for _, e in ipairs(shown) do if e.vis then o[#o + 1] = e end end
    return o
  end
  local pl = NP.new(env())
  local ds = D.new({ now = function() return t end, send = function() end, publish = function(snap) pl.setMarkers(snap.others) end })
  local FLAG = { holdMs = 5000, range = 150, protectMs = 3000, reviveBy = 'anyone' }
  local function ev(tb) tb.me = 1; tb.flag = FLAG; return tb end
  pl.setPlates({ { id = 2, name = 'Ann', title = 'Hireling', obj = { x = 100, y = 0, z = 0 } } })
  -- no flag: the module refuses the event, nothing published, a plain plate
  ds.onDowned({ id = 2, bleedMs = 30000, cellKey = '0,0', x = 100, y = 0, z = 0, me = 1 })
  ds.flush(); pl.update(1)
  check('no flags.downed: a plain plate, no marker', #visible() == 1 and visible()[1].txt == 'Ann\nHireling' and visible()[1].style == 'plate')
  -- shown on PlayerDowned for a visible body
  ds.onDowned(ev({ id = 2, name = 'Ann', bleedMs = 30000, bleedTotalMs = 30000, downs = 1, cellKey = '0,0', x = 100, y = 0, z = 0 }))
  ds.flush(); pl.update(1)
  local v = visible()
  check('PlayerDowned: the plate becomes the marker (glyph, seconds, full bar)', #v == 1 and v[1].txt == 'Ann\n+ DOWN 30 s\n[##########]' and v[1].style == 'down', v[1] and v[1].txt)
  t = t + 15
  pl.update(1)
  check('the countdown and bar run down on the engine clock', visible()[1].txt == 'Ann\n+ DOWN 15 s\n[#####-----]', visible()[1].txt)
  -- updated on ReviveState
  ds.onReviveState(ev({ id = 2, byId = 7, byName = 'Cy', holdMs = 5000, holdLeftMs = 5000, bleedMs = 15000 }))
  ds.flush(); t = t + 3; pl.update(1)
  check('ReviveState: "being revived by", the bleed frozen, gold', visible()[1].txt == 'Ann\n+ BEING REVIVED by Cy\n[#####-----] paused' and visible()[1].style == 'held', visible()[1].txt)
  ds.onReviveState(ev({ id = 2, bleedMs = 15000, reason = 'released' }))
  ds.flush(); pl.update(1)
  check('...and a cancel puts the countdown back', visible()[1].txt == 'Ann\n+ DOWN 15 s\n[#####-----]')
  -- the help ping pulse
  ds.onHelp(ev({ id = 2, name = 'Ann', cellKey = '0,0', x = 100, y = 0, z = 0 }))
  ds.flush(); pl.update(1)
  local p1 = visible()[1].txt
  t = t + 0.5; pl.update(1)
  local p2 = visible()[1].txt
  check('DownedHelp: a pulsing first line (text swaps, not only colour)', p1:find('!! HELP !!', 1, true) and p2:find('\nHELP\n', 1, true) and visible()[1].style == 'help', p1 .. ' / ' .. p2)
  t = t + 7; pl.update(1)
  check('the ping ends after HELP_S', not visible()[1].txt:find('HELP', 1, true))
  -- removed on PlayerRevived / PlayerDownedEnd
  ds.onRevived(ev({ id = 2, name = 'Ann', byId = 7, method = 'hold', protectMs = 3000 }))
  ds.flush(); pl.update(1)
  check('PlayerRevived: back to the plain plate', visible()[1].txt == 'Ann\nHireling')
  ds.onDowned(ev({ id = 2, name = 'Ann', bleedMs = 30000, bleedTotalMs = 30000, downs = 1, cellKey = '0,0', x = 100, y = 0, z = 0 }))
  ds.flush(); pl.update(1)
  ds.onDownedEnd(ev({ id = 2, reason = 'giveup' }))
  ds.flush(); pl.update(1)
  check('PlayerDownedEnd: the marker goes', visible()[1].txt == 'Ann\nHireling')
  -- late joiner: a body we do not puppet, mid-hold, placed where the server says
  ds.onDowned(ev({ id = 9, name = 'Far', bleedMs = 12000, bleedTotalMs = 45000, downs = 1, cellKey = '0,0', x = 500, y = 0, z = 0 }))
  ds.onReviveState(ev({ id = 9, byId = 2, byName = 'Ann', holdMs = 5000, holdLeftMs = 1800, bleedMs = 12000 }))
  ds.flush(); pl.update(1)
  local far
  for _, e in ipairs(visible()) do if e.txt:find('^Far') then far = e end end
  check('late joiner: an unpuppeted downed player gets a marker at the server position, held state included',
    far and far.txt == 'Far\n+ BEING REVIVED by Ann\n[###-------] paused', far and far.txt)
  -- plates toggled off: markers stay, plain plates go
  pl.setEnabled(false); pl.update(1)
  v = visible()
  check('plates off: only the downed markers are drawn', #v == 1 and v[1].txt:find('^Far'))
  -- a ReviveState for someone never placed: no marker
  ds.onReviveState(ev({ id = 11, byId = 2, holdMs = 5000, holdLeftMs = 5000, bleedMs = 9000 }))
  ds.flush(); pl.update(1)
  check('an unplaced downed player (no position yet) has no marker', #visible() == 1)
  local pls = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  check('player.lua feeds the markers from the downed snapshot and no longer writes downedMarks',
    pls:find('plates.setMarkers(downedUi.others)', 1, true) ~= nil and pls:find('downedMarks', 1, true) == nil)
  local npf = io.open('./openmw/files/data/scripts/mp/nameplates.lua'):read('*a')
  check('engine positions are converted to UI units (the GUI scale)', npf:find('return v.x / kx, v.y / ky', 1, true) ~= nil)
  package.loaded['scripts.mp.nameplates'] = nil
  package.loaded['scripts.mp.downed'] = nil
end

print('OT3-294 follow-ups: the peer\'s no-harm switch and guards')
do
  local avs = io.open('./openmw/files/data/scripts/mp/avatars.lua'):read('*a')
  check('avatars.lua: unharmed on down, on revive (with protection), re-set on a rebuilt body',
    avs:find("        if o then toBody(id, { kind = 'on', safetyS = d.deadline - now }) end\n        setUnharmed(id, true)", 1, true) ~= nil
    and avs:find("        sweepFoes(o)\n    end\n    setUnharmed(id, true)", 1, true) ~= nil
    and avs:find("setUnharmed(id, true) -- a rebuilt body is a new ref", 1, true) ~= nil)
  check('avatars.lua: the switch drops only when neither down nor protection holds',
    avs:find("    setUnharmed(id, downedSet[id] ~= nil)", 1, true) ~= nil and avs:find("        setUnharmed(id, protectSet[id] ~= nil)", 1, true) ~= nil)
  local function rd(f) local h = io.open(f); if not h then return nil end; local x = h:read('*a'); h:close(); return x end
  local se, ac, lb = rd('./openmw/apps/openmw/mwmechanics/spelleffects.cpp'), rd('./openmw/apps/openmw/mwmechanics/actors.cpp'), rd('./openmw/apps/openmw/mwmp/luabindings.cpp')
  if se and ac and lb then
    check('engine: harmful magic treats an unharmed avatar as god mode', se:find('|| MWMP::isAvatarUnharmed(target.getCellRef().getRefNum());', 1, true) ~= nil)
    check('engine: no guard starts a pursuit of an unharmed avatar', ac:find('if (MWMP::isAvatarUnharmed(ref))\n                        continue;', 1, true) ~= nil)
    check('engine: mp.setAvatarUnharmed is bound', lb:find('api["setAvatarUnharmed"]', 1, true) ~= nil)
  end
end

print('OT3-294 follow-ups: the chained downed handlers run the right half in each role')
do
  local function load(system)
    for _, m in ipairs({ 'scripts.mp.net', 'scripts.mp.identity', 'scripts.mp.json', 'scripts.mp.objects', 'scripts.mp.actors',
        'scripts.mp.combat', 'scripts.mp.quests', 'scripts.mp.world', 'scripts.mp.admin', 'scripts.mp.reconcile', 'scripts.mp.avatars' }) do
      package.loaded[m] = nil
    end
    local env = stubs.install({ system = system })
    local anything
    local mt = {}
    mt.__index = function() return anything end
    mt.__call = function() return anything end
    mt.__add = function() return 0 end; mt.__sub = mt.__add; mt.__mul = mt.__add; mt.__div = mt.__add
    mt.__unm = function() return 0 end
    mt.__concat = function(a, b) return tostring(type(a) == 'table' and '' or a) .. tostring(type(b) == 'table' and '' or b) end
    mt.__len = function() return 0 end
    mt.__lt = function() return false end; mt.__le = function() return false end
    anything = setmetatable({}, mt)
    local function permissive(tb)
      local old = getmetatable(tb)
      local oldIndex = old and old.__index
      return setmetatable(tb, { __index = function(tbl, k)
        if oldIndex then
          local v = type(oldIndex) == 'function' and oldIndex(tbl, k) or oldIndex[k]
          if v ~= nil then return v end
        end
        return anything
      end })
    end
    setmetatable(package.loaded['openmw.mp'], nil)
    for _, name in ipairs({ 'openmw.world', 'openmw.core', 'openmw.types', 'openmw.util', 'openmw.interfaces', 'openmw.mp' }) do
      permissive(package.loaded[name])
    end
    for _, sub in ipairs({ 'Actor', 'NPC', 'Item', 'Player' }) do permissive(env.types[sub]) end
    permissive(env.core.magic); permissive(env.world.mwscript)
    package.loaded['openmw.mp'].isSystem = function() return system end
    local ok, script = pcall(function() return assert(loadfile('./openmw/files/data/scripts/mp/global.lua'))() end)
    if not ok then return nil, tostring(script) end
    pcall(script.engineHandlers.onInit)
    local got = {}
    env.world.players[1] = { sendEvent = function(_, n, d) got[#got + 1] = n end }
    local net = package.loaded['scripts.mp.net']
    net.flags = { downed = { holdMs = 5000, range = 150, protectMs = 3000, reviveBy = 'anyone', bleedMaxMs = 45000 } }
    net.playerId = 1
    return script, nil, got, package.loaded['scripts.mp.avatars'], env
  end
  for _, role in ipairs({ 'client', 'peer' }) do
    local script, err, got, av, env = load(role == 'peer')
    check(role .. ': global.lua loads whole', script ~= nil, err)
    if script then
      local okD, errD = pcall(script.eventHandlers.MP_PlayerDowned, { id = 5, name = 'Ann', bleedMs = 30000, bleedTotalMs = 45000, downs = 1, cellKey = '0,0', x = 0, y = 0, z = 0 })
      local fwd = 0
      for _, n in ipairs(got) do if n == 'MP_PlayerDowned' then fwd = fwd + 1 end end
      local peerHalf = av and av.isDowned and av.isDowned(5)
      if role == 'client' then
        check('client: the client half forwards PlayerDowned to the player script, the peer half does nothing',
          okD and fwd == 1 and not peerHalf, tostring(errD) .. ' fwd=' .. fwd .. ' peer=' .. tostring(peerHalf))
      else
        check('peer: the peer half marks the avatar downed, the client half forwards nothing',
          okD and fwd == 0 and peerHalf == true, tostring(errD) .. ' fwd=' .. fwd .. ' peer=' .. tostring(peerHalf))
      end
      for _, n in ipairs({ 'MP_PlayerRevived', 'MP_PlayerDownedEnd' }) do
        got[#got] = nil
        local okE, errE = pcall(script.eventHandlers[n], { id = 5, name = 'Ann', byId = 2, reason = 'giveup', method = 'hold', protectMs = 3000 })
        local f2 = 0
        for _, x in ipairs(got) do if x == n then f2 = f2 + 1 end end
        check(role .. ': ' .. n .. ' runs its half only', okE and ((role == 'client' and f2 == 1) or (role == 'peer' and f2 == 0)), tostring(errE) .. ' fwd=' .. f2)
        if role == 'peer' then check('peer: ' .. n .. ' clears the down', av.isDowned(5) == false) end
        got = {}
        env.world.players[1] = { sendEvent = function(_, nn) got[#got + 1] = nn end }
        if role == 'peer' then pcall(script.eventHandlers.MP_PlayerDowned, { id = 5, bleedMs = 30000 }) end
      end
      env.world.players[1] = nil
    end
  end
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  local client = gl:find("    MP_PlayerDowned = function(data)\n        local f = not mp.isSystem()", 1, true)
  local chain = gl:find('eventHandlers[name] = base and function(data) base(data); fn(data) end or fn\n    end\nend)(av.handlers)', 1, true)
  check('the chain onto av.handlers comes AFTER the client handlers are defined (and after the module merge)',
    client ~= nil and chain ~= nil and chain > client
    and chain > gl:find("require('scripts.mp.scriptorders')", 1, true))
end


-- OT3-271: an NPC a quest moved to another cell, for this character (client), and the peer's
-- copy of it there, and an escort's copy crossing cells (peer).
print('OT3-271 objects.lua -- a relocated content ref is moved (its home cell loaded first), not copied')
do
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.retry'] = nil
  local env = stubs.install({ system = false })
  local U = package.loaded['openmw.util']
  U.transform = U.transform or { rotateZ = function(z) return { rotZ = z } end }
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local W = package.loaded['openmw.world']
  local loaded, teleports = {}, {}
  local mehra = { id = 'mehra', enabled = false, isValid = function() return true end, count = 1 }
  function mehra:teleport(cellArg, pos, opts) teleports[#teleports + 1] = { cellArg = cellArg, pos = pos, opts = opts } end
  env.core.getFormId = function(_, index) return index end
  W.getObjectByFormId = function(index) return (index == 812 and loaded['Vivec, Arena']) and mehra or nil end
  W.getCellByName = function(name) return { getAll = function() loaded[name] = true; return {} end } end
  W.getExteriorCell = function(x, y) return { getAll = function() loaded[x .. ',' .. y] = true; return {} end } end
  local objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return '2,-9' end, noticeFn = function() end })
  objects.handlers.MP_WorldCellState({ cellKey = '2,-9',
    foreign = { ['c:812:1'] = { from = 'Vivec, Arena', x = 100, y = 200, z = 300, rotZ = 1.5 } } })
  check('the home cell store is loaded to find the ref', loaded['Vivec, Arena'] == true)
  check('the client\'s own object is teleported into the destination (exterior: empty cell arg) and shown',
    #teleports == 1 and teleports[1].cellArg == '' and teleports[1].pos.x == 100 and mehra.enabled == true)
  -- The home cell's state still hides it there: not applied to it where it stands now.
  objects.handlers.MP_WorldCellState({ cellKey = 'Vivec, Arena', disabled = { 'c:812:1' } })
  check('a home-cell hide does not switch off the relocated object', mehra.enabled == true)
  -- Live: another device's quest moved it (ObjectRelocate).
  objects.handlers.MP_ObjectRelocate({ refKey = 'c:812:1', from = 'Vivec, Arena', cellKey = 'Ebonheart', x = 1, y = 2, z = 3, rotZ = 0 })
  check('ObjectRelocate moves it to the named interior', #teleports == 2 and teleports[2].cellArg == 'Ebonheart')
  objects.handlers.MP_ObjectRelocate({ refKey = 'c:812:1', cellKey = 'x' })
  check('a malformed relocation is ignored', #teleports == 2)
  objects.handlers.MP_WorldCellState({ cellKey = 'Vivec, Arena', disabled = { 'c:812:1' } })
  check('still not hidden from the home cell after a second relocation', mehra.enabled == true)
  objects.reset()
  objects.handlers.MP_WorldCellState({ cellKey = 'Vivec, Arena', disabled = { 'c:812:1' } })
  check('a fresh session (no relocation yet) hides it at home', mehra.enabled == false)
  local gl = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  check('VariantRehome reaches variants.lua', gl:find('handlers.MP_VariantRehome = function(data) variants.rehome(data) end', 1, true) ~= nil)
  package.loaded['scripts.mp.objects'] = nil
end

print('OT3-271 variants.lua -- a copy in another cell (from/pose), an escort that follows and crosses cells')
do
  package.loaded['scripts.mp.variants'] = nil
  package.loaded['scripts.mp.retry'] = nil
  local env = stubs.install({ system = true })
  local U = package.loaded['openmw.util']
  U.transform = U.transform or { rotateZ = function(z) return { rotZ = z } end }
  local W = package.loaded['openmw.world']
  local tags, teleports, sent, follows, loaded = {}, {}, {}, {}, {}
  env.mp.setRefPhases = function(obj, keys) tags[obj.id] = (#keys > 0) and table.concat(keys, '+') or nil end
  env.mp.sendEvent = function(name, data) sent[#sent + 1] = { name = name, data = data } end
  local function mkObj(id, recordId, extra)
    local o = { id = id, recordId = recordId, count = 1, position = { x = 10, y = 20, z = 30 }, rotation = 'R' }
    for k, v in pairs(extra or {}) do o[k] = v end
    function o:isValid() return true end
    function o:sendEvent() end
    function o:teleport(cellArg, pos, opts) teleports[#teleports + 1] = { id = self.id, cellArg = cellArg, pos = pos, opts = opts } end
    function o:remove() end
    return o
  end
  local homeCell = { isExterior = false, name = 'Vivec, Arena' }
  local orig = mkObj('orig', 'mehra milo', { cell = homeCell })
  env.core.getFormId = function(_, index) return index end
  W.getObjectByFormId = function(index) return (index == 812 and loaded['Vivec, Arena']) and orig or nil end
  W.getCellByName = function(name) return { getAll = function() loaded[name] = true; return {} end } end
  W.getExteriorCell = function(x, y) return { getAll = function() return {} end } end
  local n = 0
  W.createObject = function(rid) n = n + 1; return mkObj('v' .. n, rid) end
  env.types.Actor.objectIsInstance = function() return true end
  env.types.Actor.isDead = function() return false end
  env.types.Actor.inventory = function() return { getAll = function() return {} end } end
  env.types.Actor.getEquipment = function() return {} end
  env.types.NPC.objectIsInstance = function() return false end
  local variants = require('scripts.mp.variants')
  variants.init({ ownIdFn = function() return 9 end, isHolderOf = function() return true end,
    playerObjOf = function() return nil end, aiSettings = function() return {} end,
    follow = function(obj, playerId, escort) follows[#follows + 1] = { id = obj.id, player = playerId, escort = escort } end })
  variants.applyCellState('2,-9', { { ref = 'c:812:1', phase = 'K', from = 'Vivec, Arena', pose = { x = 100, y = 200, z = 300, rotZ = 1.5 } } })
  variants.tick(1)
  local t = teleports[#teleports]
  check('the home cell is loaded to find the original; the copy stands at the pose in the destination, tagged [K]',
    loaded['Vivec, Arena'] == true and t and t.id == 'v1' and t.cellArg == '' and t.pos.x == 100 and tags.v1 == 'K')
  variants.reset()
  -- An escort: stood up in the home cell, follows player 5 as an AiEscort.
  teleports, sent, follows = {}, {}, {}
  variants.applyCellState('Vivec, Arena', { { ref = 'c:812:1', phase = 'E', follow = 5, escort = { x = 1, y = 2, z = 3, duration = 0 } } })
  variants.tick(1)
  local vobj = nil
  for _, tt in ipairs(teleports) do if tt.id ~= 'orig' then vobj = tt.id end end
  check('the escort copy stands up at the original\'s pose', vobj ~= nil and teleports[#teleports].pos == orig.position)
  local v = variants.resolve({ ref = orig, vphase = 'E' })
  v.cell = homeCell
  variants.tick(2); variants.tick(2.5)
  check('ready: it follows its player (escort destination kept)', #follows == 1 and follows[1].player == 5 and follows[1].escort.x == 1)
  -- The avatar went through a door: the copy is in another cell now.
  v.cell = { isExterior = true, gridX = 2, gridY = -9 }
  v.rotation = { getYaw = function() return 0.5 end }
  variants.broadcast('Vivec, Arena', 3, 3, nil, true, function() return {} end, function() return 1 end, nil)
  local cc = nil
  for _, s in ipairs(sent) do if s.name == 'ActorCellChange' then cc = s.data end end
  check('it is reported as ActorCellChange naming the original + vphase, with the crossing pose',
    cc ~= nil and cc.ref == orig and cc.vphase == 'E' and cc.toCellKey == '2,-9' and cc.cellKey == 'Vivec, Arena' and cc.rotZ == 0.5)
  check('and re-filed under the new cell, not dropped', variants.dump('2,-9') == '2,-9: c:812:1|E=ready'
    and variants.dump('Vivec, Arena') == 'Vivec, Arena: ')
  local nsent = #sent
  variants.broadcast('2,-9', 3, 3.1, nil, true, function() return {} end, function() return 1 end, nil)
  local again = 0
  for i = nsent + 1, #sent do if sent[i].name == 'ActorCellChange' then again = again + 1 end end
  check('said once per crossing', again == 0)
  variants.rehome({ ref = 'c:812:1', phase = 'E', toCellKey = '2,-9', toPhase = 'E2' })
  check('VariantRehome: new slot, retagged body', variants.dump('2,-9') == '2,-9: c:812:1|E2=ready' and tags[v.id] == 'E2')
  variants.applyCellState('2,-9', { { ref = 'c:812:1', phase = 'E2', from = 'Vivec, Arena', follow = 5 } })
  check('the new cell\'s row matches the body it already has (kept, not respawned)',
    variants.dump('2,-9') == '2,-9: c:812:1|E2=ready' and variants.resolve({ ref = orig, vphase = 'E2' }) == v)
  variants.reset()
  local sl = io.open('./openmw/files/data/scripts/mp/scriptorders.lua'):read('*a')
  check('scriptorders.lua: an order routed to a copy keeps its vphase', sl:find('vphase = data.vphase }', 1, true) ~= nil)
  local al = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check('actors.lua: an escort copy joins its player\'s followers (carried through doors)',
    al:find('follow = followVariant, -- OT3-271', 1, true) ~= nil and al:find("followersOf[playerId][key] = { obj = obj, escort = escort }", 1, true) ~= nil)
  package.loaded['scripts.mp.variants'] = nil
end

-- OT3-274: ghosts on a viewer's client (scripts/mp/ghosts.lua): a player puppet fades to a local
-- Chameleon while engaged across phases; a ghost target is a local copy, tagged out of our
-- physics/melee, driven by ghost-addressed poses, inert, faded out and removed at the end.
print('OT3-274 ghosts.lua -- ghost players, ghost targets, inertness')
do
  package.loaded['scripts.mp.ghosts'] = nil
  local env = stubs.install({})
  local W = package.loaded['openmw.world']
  local tags, removed, created, scripts, sent, cham = {}, {}, {}, {}, {}, {}
  env.mp.setRefPhases = function(obj, keys) tags[obj.id] = (#keys > 0) and table.concat(keys, '+') or nil end
  local function mkObj(id, rid, extra)
    local o = { id = id, recordId = rid, count = 1, cell = { isExterior = true }, position = { x = 1, y = 2, z = 3 } }
    for k, v in pairs(extra or {}) do o[k] = v end
    function o:isValid() return not removed[self.id] end
    function o:remove() removed[self.id] = true end
    function o:teleport() end
    function o:addScript(path, init) scripts[self.id] = init end
    function o:sendEvent(name, data) sent[#sent + 1] = { id = self.id, name = name, data = data } end
    return o
  end
  local me = mkObj('me', 'player')
  W.players = { me }
  local puppetA = mkObj('puppetA', 'generated:a')
  local orig = mkObj('origX', 'smuggler')
  local n = 0
  W.createObject = function(rid) n = n + 1; local o = mkObj('ghost' .. n, rid); created[#created + 1] = o; return o end
  env.types.Actor.activeEffects = function(obj)
    return { modify = function(_, v, eff) if eff == 'chameleon' then cham[obj.id] = (cham[obj.id] or 0) + v end end }
  end
  local handlers = {}
  package.loaded['openmw.interfaces'].Activation = { addHandlerForType = function(t, fn) handlers[#handlers + 1] = fn end }
  local ghosts = require('scripts.mp.ghosts')
  local clock = 0
  local function run(sec) local stop = clock + sec; while clock < stop do clock = clock + 0.1; ghosts.tick(clock) end end
  ghosts.init({ playerObjOf = function(id) return id == 7 and puppetA or nil end })
  check('two activation refusals registered (NPC, creature)', #handlers == 2)

  -- ghost player
  ghosts.handlers.MP_PlayerGhost({ id = 7, on = true })
  run(1)
  check('a ghost player fades in to Chameleon 60 on its puppet (local only)', cham.puppetA == 60, tostring(cham.puppetA))
  check('nothing travelled on the wire', #env.calls.events == 0)
  ghosts.handlers.MP_PlayerGhost({ id = 7, on = false })
  run(1)
  check('off: faded back to solid, state forgotten', cham.puppetA == 0 and ghosts.dump() == '', ghosts.dump())
  ghosts.handlers.MP_PlayerGhost({ id = 7 }) -- off for a player never on
  ghosts.handlers.MP_PlayerGhost(nil)
  check('malformed / unknown: nothing', ghosts.dump() == '')

  -- ghost target
  local gid = ghosts.GHOST_ID_BASE + 3
  ghosts.handlers.MP_GhostActor({ gid = gid, of = 7, cellKey = '3,4', ref = orig })
  check('subscribed: no body before the first pose; our player tagged out of its phase',
    ghosts.dump() == 'g3=none/0' and tags.me == ghosts.VIEWER_PHASE, ghosts.dump())
  check('a ghost id is a ghost net id, a real one is not', ghosts.isGhostNet(gid) and not ghosts.isGhostNet(12) and not ghosts.isGhostNet(nil))
  ghosts.pose({ net = gid, x = 10, y = 20, z = 30 }, 2)
  local g = created[1]
  check('first pose: a local copy of the same record, tagged the ghost phase, puppet-driven under g:<gid>',
    g ~= nil and g.recordId == 'smuggler' and tags[g.id] == ghosts.GHOST_PHASE and scripts[g.id].actorKey == 'g:' .. gid)
  local pose = sent[#sent]
  check('the pose goes to the ghost, never to our solid copy', pose.id == g.id and pose.name == 'MP_Pose' and pose.data.actorKey == 'g:' .. gid)
  check('the original was not touched', tags.origX == nil and not removed.origX and cham.origX == nil)
  check('isGhost: the copy yes, the original no', ghosts.isGhost(g) and not ghosts.isGhost(orig))
  check('activation of the ghost is refused; of anything else passes', handlers[1](g) == false and handlers[1](orig) == nil)
  check('a snap request for g:<gid> finds the ghost', ghosts.objOfKey('g:' .. gid) == g and ghosts.objOfKey('c:1:1') == nil)
  ghosts.pose({ net = ghosts.GHOST_ID_BASE + 99, x = 0, y = 0, z = 0 }, 2) -- not subscribed
  check('an unsubscribed ghost id builds nothing', #created == 1)
  run(1)
  check('the ghost fades in', cham[g.id] == 60, tostring(cham[g.id]))
  ghosts.handlers.MP_GhostActor({ gid = gid, of = 7, cellKey = '3,4', ref = orig, dead = true })
  check('dead: the copy is killed locally', sent[#sent].name == 'MP_Kill' and sent[#sent].id == g.id)
  ghosts.handlers.MP_GhostActorEnd({ gid = gid })
  check('end: still there while it fades', not removed[g.id])
  run(1)
  check('faded out, removed, untagged; our player untagged when no ghost is left',
    removed[g.id] and tags[g.id] == nil and tags.me == nil and ghosts.dump() == '', ghosts.dump())
  -- a corpse ghost with no pose stream: stood up beside the looter, killed
  ghosts.handlers.MP_GhostActor({ gid = gid + 1, of = 7, cellKey = '3,4', ref = orig, dead = true })
  local c = created[2]
  check('a corpse ghost appears beside the looter and is killed', c ~= nil and sent[#sent].name == 'MP_Kill' and sent[#sent].id == c.id)
  ghosts.handlers.MP_GhostActorEnd({ gid = gid + 1 })
  ghosts.handlers.MP_GhostActorEnd({ gid = gid + 50 }) -- unknown
  ghosts.reset()
  check('reset clears everything', ghosts.dump() == '' and tags.me == nil)

  -- OT3-531 (s207/s208): the end lands while a teleport is in flight (count 0 for that frame, and
  -- remove() refused). The body must not be orphaned: it is disabled at once, stays a ghost (never
  -- adopted as an NPC of our own), and is removed once the engine lets it.
  do
    local retry = require('scripts.mp.retry')
    local gid2 = gid + 7
    ghosts.handlers.MP_GhostActor({ gid = gid2, of = 7, cellKey = '3,4', ref = orig })
    ghosts.pose({ net = gid2, x = 1, y = 1, z = 1 }, clock)
    local o = created[#created]
    run(1)
    check('OT3-531: a ghost body stands, faded in', o ~= nil and ghosts.isGhost(o) and cham[o.id] == 60)
    -- mid-teleport: count 0, remove() throws as the engine does
    o.count = 0
    o.remove = function() error("Can't remove 0 of 0") end
    ghosts.handlers.MP_GhostActorEnd({ gid = gid2 })
    run(0.2)
    check('OT3-531: ended mid-teleport: not left standing (disabled), still a ghost, remove pending',
      o.enabled == false and not removed[o.id] and ghosts.isGhost(o) and retry.pendingRemove(o) and ghosts.dump() == '',
      tostring(o.enabled) .. '/' .. tostring(ghosts.isGhost(o)) .. '/' .. ghosts.dump())
    -- the teleport lands: the retry removes it, and only then is it forgotten
    o.count = 1
    o.remove = function(self) removed[self.id] = true end
    retry.tick(clock + 1)
    run(0.2)
    check('OT3-531: removed on a later frame, then forgotten', removed[o.id] and not retry.pendingRemove(o) and not ghosts.isGhost(o))
    -- the same with count 0 but remove() allowed (the old code skipped the remove on count 0)
    ghosts.handlers.MP_GhostActor({ gid = gid2 + 1, of = 7, cellKey = '3,4', ref = orig })
    ghosts.pose({ net = gid2 + 1, x = 1, y = 1, z = 1 }, clock)
    local o2 = created[#created]
    run(1)
    o2.count = 0
    ghosts.handlers.MP_GhostActorEnd({ gid = gid2 + 1 })
    run(0.2)
    check('OT3-531: a zero count is not a reason to skip the remove', removed[o2.id] and not ghosts.isGhost(o2))
  end

  -- OT3-278: a ghost PLAYER is intangible too, and strangers do not block (flags.playerCollision false)
  package.loaded['scripts.mp.net'] = { flags = {} }
  ghosts.init({ playerObjOf = function(id) return id == 7 and puppetA or nil end })
  ghosts.handlers.MP_PlayerGhost({ id = 7, on = true })
  run(0.2)
  check('a ghost player body is tagged the ghost phase at once, and our player out of it',
    tags.puppetA == ghosts.GHOST_PHASE and tags.me == ghosts.VIEWER_PHASE, tostring(tags.puppetA) .. '/' .. tostring(tags.me))
  check('a ghost player body is not activatable', ghosts.isGhost(puppetA) and handlers[#handlers](puppetA) == false)
  ghosts.handlers.MP_PlayerGhost({ id = 7, on = false })
  run(1)
  check('ghost over: solid again, our player untagged', tags.puppetA == nil and tags.me == nil and not ghosts.isGhost(puppetA))
  local puppetB = mkObj('puppetB', 'generated:b')
  ghosts.syncBodies({ [7] = { obj = puppetA }, [8] = { obj = puppetB } })
  check('flag absent (an older server): every body solid, as before', tags.puppetA == nil and tags.puppetB == nil and tags.me == nil)
  package.loaded['scripts.mp.net'].flags = { playerCollision = false, pvp = false }
  ghosts.setParty({ id = 3, members = { { acct = 'x', playerId = 8 } } })
  ghosts.syncBodies({ [7] = { obj = puppetA }, [8] = { obj = puppetB } })
  check('playerCollision off: a stranger is intangible, a party member stays solid',
    tags.puppetA == ghosts.PLAYER_PHASE and tags.puppetB == nil and tags.me == ghosts.VIEWER_PHASE)
  check('...and the stranger is still activatable (revive, not a ghost)', not ghosts.isGhost(puppetA))
  package.loaded['scripts.mp.net'].flags = { playerCollision = false, pvp = true }
  ghosts.syncBodies({ [7] = { obj = puppetA }, [8] = { obj = puppetB } })
  check('world pvp on: every body solid (a duel needs bolts that land)', tags.puppetA == nil and tags.me == nil)
  package.loaded['scripts.mp.net'].flags = { playerCollision = false }
  ghosts.syncBodies({ [8] = { obj = puppetB } })
  check('a body that left is forgotten; our tag follows', tags.me == nil)
  ghosts.reset()
  package.loaded['scripts.mp.net'] = nil
  local glsrc = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('global.lua syncs the bodies and the party into ghosts.lua',
    glsrc:find("pcall(require('scripts.mp.ghosts').syncBodies, puppets)", 1, true) ~= nil and glsrc:find("pcall(require('scripts.mp.ghosts').setParty, data)", 1, true) ~= nil)

  -- wiring
  local MP = './openmw/files/data/scripts/mp/'
  local ac = io.open(MP .. 'actors.lua'):read('*a')
  local pu = io.open(MP .. 'puppet.lua'):read('*a')
  local qu = io.open(MP .. 'quests.lua'):read('*a')
  check('actors.lua routes ghost-addressed entries to ghosts.pose', ac:find('if ghosts.isGhostNet(e.net) then ghosts.pose(e, now) else obj = actorOf(e) end', 1, true) ~= nil)
  check('actors.lua never streams, names or re-puppets a ghost', ac:find('and not ghosts.isGhost(obj) then', 1, true) ~= nil)
  check('OT3-531: mpTestHit never picks a ghost target', io.open(MP .. 'global.lua'):read('*a'):find("and not require('scripts.mp.ghosts').isGhost(obj) then", 1, true) ~= nil)
  check('actors.tick drives the fades', ac:find("guard.step('actors.ghosts.tick', ghosts.tick, now)", 1, true) ~= nil)
  check('puppet.lua cancels a hit on a ghost and never forwards its magic',
    pu:find("if type(actorKey) == 'string' and actorKey:sub(1, 2) == 'g:' then return false end", 1, true) ~= nil
    and pu:find("if type(actorKey) == 'string' and actorKey:sub(1, 2) == 'g:' then return end", 1, true) ~= nil)
  check('quests.lua: no dialogue lock asked for a ghost', qu:find("require('scripts.mp.ghosts').isGhost(obj) then return false end", 1, true) ~= nil)
  package.loaded['scripts.mp.ghosts'] = nil
end

-- ============================================ OT3-273 client pass: partyWorld for the page
print('partyworld.lua -- whose story we are in, from PhaseShift and PartyState')
do
  package.loaded['scripts.mp.partyworld'] = nil
  local pw = require('scripts.mp.partyworld')
  local names = { a1_1_findspymaster = 'Report to Caius Cosades' }
  local lookup = function(id) return names[id] end
  local mine = function(id) return id == 'ms_fargothring' and 7 or 0 end
  check('known quest: its journal name', pw.questName('a1_1_findspymaster', lookup) == 'Report to Caius Cosades')
  check('unknown quest: a cleaned id', pw.questName('ms_fargothring', lookup) == 'Ms fargothring')
  check('a throwing lookup falls back too', pw.questName('x_y', function() error('no') end) == 'X y')
  check('empty id', pw.cleanId('') == 'Unknown quest')

  local st = pw.new()
  check('fresh: not in a party, own story, seq 0', not st.inParty and st.viewing == 'own' and st.seq == 0)
  pw.fromPartyState(st, { id = 3, leader = 'ann', phase = { anchor = 'ann', anchorName = 'Ann', youAnchor = false,
    offBy = 7, quests = { 'a1_1_findspymaster', 'ms_fargothring' }, stages = { a1_1_findspymaster = { 1, 10 } } } }, lookup, mine)
  local q1, q2 = st.differingQuests[1], st.differingQuests[2]
  check('PartyState: in party, anchor named, still own world until a shift', st.inParty and st.anchorName == 'Ann'
    and st.anchorId == 'ann' and st.viewing == 'own' and st.seq == 0 and st.offBy == 7)
  check('PartyState: stages from the server, names mapped', q1.name == 'Report to Caius Cosades' and q1.mine == 1 and q1.theirs == 10)
  check('no server stage: ours from the journal, theirs unknown', q2.name == 'Ms fargothring' and q2.mine == 7 and q2.theirs == nil)

  pw.fromShift(st, { reason = 'joined', viewing = 'party', anchor = 'ann', anchorName = 'Ann', youAnchor = false }, 12, lookup, mine)
  check('joined: viewing party, seq 1, at', st.viewing == 'party' and st.seq == 1 and st.at == 12 and st.reason == 'joined')
  check('shiftView carries the four harness fields', (function() local v = pw.shiftView(st)
    return v.viewing == 'party' and v.anchorName == 'Ann' and v.reason == 'joined' and v.at == 12 end)())
  check('refusal while in the party story: recorded', pw.refused(st, 'Fargoth') and st.refused.target == 'Fargoth' and st.refused.n == 1)
  pw.refused(st, 'Fargoth')
  check('each refusal bumps n (the page shows one hint per target)', st.refused.n == 2)
  pw.fromShift(st, { reason = 'anchor_changed', viewing = 'party', anchor = 'bo', anchorName = 'Bo', youAnchor = false }, 13, lookup, mine)
  check('anchor_changed: the new anchor', st.anchorName == 'Bo' and st.seq == 2 and st.viewing == 'party')
  pw.fromShift(st, { reason = 'apart', viewing = 'own', anchor = 'bo', anchorName = 'Bo', youAnchor = false }, 14, lookup, mine)
  check('apart: own world, still in the party, refusal cleared', st.viewing == 'own' and st.inParty and st.refused == nil)
  check('refusal in our own story: not a party-story hint', not pw.refused(st, 'Fargoth'))
  pw.fromShift(st, { reason = 'you_anchor', viewing = 'own', anchor = 'me', anchorName = 'Me', youAnchor = true }, 15, lookup, mine)
  check('you_anchor: we are the story', st.youAnchor and st.viewing == 'own' and st.reason == 'you_anchor')
  pw.fromShift(st, { reason = 'left_party', viewing = 'own' }, 16, lookup, mine)
  check('left_party: out, anchor forgotten, seq still bumps', not st.inParty and st.anchorName == nil and st.seq == 5)
  pw.fromShift(st, { reason = 'anchor_offline', viewing = 'own', anchor = 'ann', anchorName = 'Ann' }, 17)
  check('anchor_offline: own world, in party', st.viewing == 'own' and st.inParty)
  pw.fromPartyState(st, { id = 0, leader = '', members = {} })
  check('PartyState id 0: out of the party', not st.inParty and st.viewing == 'own' and #st.differingQuests == 0)
  local old = pw.new()
  pw.fromPartyState(old, { id = 4, leader = 'ann', members = {} }) -- an older server: no phase
  pw.fromShift(old, nil); pw.fromPartyState(old, nil)
  check('older server / malformed: in party, no anchor, nothing thrown', old.inParty and old.anchorName == nil and old.seq == 0)
  pw.fromShift(old, { reason = 'weird', viewing = 'party' })
  check('unknown reason reads as joined', old.reason == 'joined')

  local MP = './openmw/files/data/scripts/mp/'
  local pl = io.open(MP .. 'player.lua'):read('*a')
  local ob = io.open(MP .. 'objects.lua'):read('*a')
  local qu = io.open(MP .. 'quests.lua'):read('*a')
  local gl = io.open(MP .. 'global.lua'):read('*a')
  check('player.lua handles MP_PhaseShift, MP_PartyState and MP_PhaseRefused',
    pl:find('MP_PhaseShift = pwOnShift,', 1, true) and pl:find('MP_PartyState = pwOnPartyState,', 1, true)
    and pl:find('MP_PhaseRefused = pwOnRefused,', 1, true) ~= nil)
  check('player.lua mirrors partyWorld and phaseShift', pl:find("mp.set('partyWorld', json.encode(pwState))", 1, true)
    and pl:find("mp.set('phaseShift', json.encode(partyworld.shiftView(pwState)))", 1, true) ~= nil)
  check('absent_in_phase refusals trigger the hint (take, container, dialogue)',
    select(2, ob:gsub("if data.reason == 'absent_in_phase' then phaseRefused%(op.obj%) end", '')) == 2
    and qu:find("if deps.phaseRefusedFn then deps.phaseRefusedFn(refName(obj)) end", 1, true) ~= nil)
  check('global.lua wires phaseRefusedFn to the player script twice',
    select(2, gl:gsub("phaseRefusedFn = function%(target%) toPlayer%('MP_PhaseRefused'", '')) == 2)
  package.loaded['scripts.mp.partyworld'] = nil
end

print('OT3-272 objects.lua -- a quest gift on a ref with no server row (invDeltas) is laid over the local copy once per session')
do
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.retry'] = nil
  local env = stubs.install({ system = false })
  local U = package.loaded['openmw.util']
  U.transform = U.transform or { rotateZ = function(z) return { rotZ = z } end }
  local W = package.loaded['openmw.world']
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local store = { items = {} }
  function store:getAll() return self.items end
  local function addItem(rid, n)
    local it = { recordId = rid, count = n }
    function it:remove(k)
      self.count = self.count - (k or self.count)
      if self.count <= 0 then
        for i, x in ipairs(store.items) do if x == self then table.remove(store.items, i); break end end
      end
    end
    store.items[#store.items + 1] = it
  end
  addItem('gold_001', 5)
  addItem('iron_dagger', 1)
  local chest = { id = 'chest1', recordId = 'chest_small', contentFile = 'morrowind.esm', count = 1 }
  function chest:isValid() return true end
  env.core.getFormId = function(_, index) return index end
  W.getObjectByFormId = function(index) return index == 101 and chest or nil end
  W.createObject = function(rid, n)
    return { moveInto = function(_, inv) assert(inv == store); addItem(rid, n) end }
  end
  ty.Container = ty.Container or {}
  ty.Container.objectIsInstance = function(o) return o == chest end
  ty.Container.content = function(o) return o == chest and store or nil end
  local objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return '0,0' end, noticeFn = function() end })
  local function counts()
    local c = {}
    for _, it in ipairs(store.items) do c[it.recordId] = (c[it.recordId] or 0) + it.count end
    return c
  end
  local cs = { cellKey = '0,0', invDeltas = { ['c:101:1'] = { quest_key = 1, Gold_001 = -2 } } }
  objects.handlers.MP_WorldCellState(cs)
  local c = counts()
  check('the gift is added and the removal taken off (ids case-folded)', c.quest_key == 1 and c.gold_001 == 3 and c.iron_dagger == 1,
    tostring(c.quest_key) .. '/' .. tostring(c.gold_001))
  objects.handlers.MP_WorldCellState(cs)
  objects.handlers.MP_WorldCellState(cs)
  c = counts()
  check('a repeated cell state (resync, re-entry) never adds it again', c.quest_key == 1 and c.gold_001 == 3)
  -- A fresh session (relog / world switch): the engine starts from the content files again.
  objects.reset()
  store.items = {}
  addItem('gold_001', 5)
  objects.handlers.MP_WorldCellState(cs)
  c = counts()
  check('a new session applies it once more, to the fresh copy', c.quest_key == 1 and c.gold_001 == 3)
  -- Our own engine changed the ref by script this session: its copy already holds that share.
  objects.reset()
  store.items = {}
  addItem('gold_001', 5)
  addItem('quest_key', 1) -- the AddItem our dialogue result just ran
  objects.onScriptEffect({ kind = 'additem', ref = chest, cellKey = '0,0', args = { item = 'quest_key', count = 1 } })
  objects.handlers.MP_WorldCellState({ cellKey = '0,0', invDeltas = { ['c:101:1'] = { quest_key = 1 } } })
  c = counts()
  check('a ref our engine changed itself is not laid over again', c.quest_key == 1, tostring(c.quest_key))
  -- The peer never applies one (it is never sent one).
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.retry'] = nil
  local penv = stubs.install({ system = true })
  local PW = package.loaded['openmw.world']
  local pty = package.loaded['openmw.types']
  pty.Weapon = pty.Weapon or {}
  pty.Weapon.TYPE = pty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local PU = package.loaded['openmw.util']
  PU.transform = PU.transform or { rotateZ = function(z) return { rotZ = z } end }
  penv.core.getFormId = function(_, index) return index end
  PW.getObjectByFormId = function(index) return index == 101 and chest or nil end
  local created = 0
  PW.createObject = function() created = created + 1; return { moveInto = function() end } end
  pty.Container = pty.Container or {}
  pty.Container.objectIsInstance = function(o) return o == chest end
  pty.Container.content = function(o) return o == chest and store or nil end
  local pobjects = require('scripts.mp.objects')
  pobjects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return '0,0' end, noticeFn = function() end })
  pobjects.handlers.MP_WorldCellState(cs)
  check('the peer ignores invDeltas', created == 0)
  package.loaded['scripts.mp.objects'] = nil
end

-- OT3-277 (s220): a staff `/facts clear` of a per-character death must stand the viewer's LOCAL
-- CORPSE back up (a fork's copy that died on their screen is left lying, not hidden), not only
-- re-enable it. A plain enable never resurrects.
print('objects.lua -- a cleared death revives the local corpse (OT3-277)')
do
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.retry'] = nil
  stubs.install({ system = false })
  local U = package.loaded['openmw.util']
  U.transform = U.transform or { rotateZ = function(z) return { rotZ = z } end }
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local M = package.loaded['openmw.mp']
  local resurrected, events = {}, {}
  M.resurrect = function(o) resurrected[#resurrected + 1] = o; o.dead = false end
  local function body(id, dead)
    local o = { id = id, recordId = 'darvame hleran', enabled = true, dead = dead }
    function o:isValid() return true end
    function o:sendEvent(name) events[#events + 1] = id .. ':' .. name end
    return o
  end
  local corpse, alive, plain = body('c1', true), body('a1', false), body('p1', true)
  ty.Actor.isDead = function(o) return o.dead == true end
  ty.Actor.objectIsInstance = function() return true end
  local objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return '0,0' end,
    noticeFn = function() end, ownIdFn = function() return 7 end })
  objects.handlers.MP_ObjectEnabled({ ref = corpse, cellKey = '0,0', byId = 0, enabled = true, revive = true })
  objects.handlers.MP_ObjectEnabled({ ref = alive, cellKey = '0,0', byId = 0, enabled = true, revive = true })
  objects.handlers.MP_ObjectEnabled({ ref = plain, cellKey = '0,0', byId = 0, enabled = true })
  check('a revive enable resurrects the dead body and clears the puppet dead latch',
    corpse.dead == false and corpse.enabled == true and events[1] == 'c1:MP_Revive', table.concat(events, ','))
  check('a living body and a plain enable are not resurrected',
    #resurrected == 1 and resurrected[1] == corpse and plain.dead == true and #events == 1, tostring(#resurrected))
  package.loaded['scripts.mp.objects'] = nil
end

-- OT3-323: a staff `/refstate ... clear` of a SHARED death reaches the sim peer (it holds the
-- cell) as the same ObjectEnabled { revive }. Its copy is the real actor, not a puppet: the same
-- handler must stand it up in place, and actors.lua's revive edge then tells everyone.
print('objects.lua -- the sim peer revives its own dead copy on a cleared shared death (OT3-323)')
do
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.retry'] = nil
  stubs.install({ system = true })
  local U = package.loaded['openmw.util']
  U.transform = U.transform or { rotateZ = function(z) return { rotZ = z } end }
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local M = package.loaded['openmw.mp']
  local resurrected = 0
  M.resurrect = function(o) resurrected = resurrected + 1; o.dead = false end
  local npc = { id = 'f1', recordId = 'fargoth', enabled = false, dead = true }
  function npc:isValid() return true end
  function npc:sendEvent() end
  ty.Actor.isDead = function(o) return o.dead == true end
  ty.Actor.objectIsInstance = function() return true end
  local objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return nil end,
    noticeFn = function() end, ownIdFn = function() return 50 end })
  local ok, err = pcall(objects.handlers.MP_ObjectEnabled, { ref = npc, cellKey = '-2,-9', byId = 0, enabled = true, revive = true })
  check('the peer applies the clear: its dead, disabled copy is enabled and resurrected in place',
    ok and npc.dead == false and npc.enabled == true and resurrected == 1, tostring(err))
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check('...and the holder\'s revive edge (not dead after tracked.dead) sends ActorRevive to the server',
    ac:find("if tracked.dead then\n                mp.sendEvent('ActorRevive'", 1, true) ~= nil)
  package.loaded['scripts.mp.objects'] = nil
end

-- OT3-612 (s428): `obj.enabled = x` is a DEFERRED action in the engine (it lands after the Lua
-- update). A relog's cell state hiding a per-character-disabled NPC, with the 1 Hz enable poll
-- due in the same frame, read the old value against the new watch and reported 'enable', then
-- the landing as 'disable': two phase.captures for a fact the server itself sent.
print('objects.lua -- a network enable/disable still in flight is not reported back (OT3-612)')
do
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.retry'] = nil
  local env = stubs.install({ system = false })
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  ty.Player.objectIsInstance = function() return false end
  ty.Actor.objectIsInstance = function() return true end
  local C = package.loaded['openmw.core']
  local W = package.loaded['openmw.world']
  local queued = {} -- the engine's delayed actions
  local function deferred(id)
    local o = { id = id, recordId = 'vodunius nuccius', contentFile = 'morrowind.esm', _en = true }
    setmetatable(o, {
      __index = function(t, k) if k == 'enabled' then return rawget(t, '_en') end end,
      __newindex = function(t, k, v)
        if k == 'enabled' then queued[#queued + 1] = function() rawset(t, '_en', v) end else rawset(t, k, v) end
      end,
    })
    function o:isValid() return true end
    function o:sendEvent() end
    return o
  end
  local function land() for _, f in ipairs(queued) do f() end; queued = {} end
  local vod, other = deferred('v1'), deferred('o1')
  local hadList, hadForm, hadGet = C.contentFiles, C.getFormId, W.getObjectByFormId
  C.contentFiles = { list = { 'morrowind.esm' } }
  C.getFormId = function(_, i) return i end
  W.getObjectByFormId = function(i) return i == 128962 and vod or nil end
  local cell = { isExterior = false, name = 'x', getAll = function() return { vod, other } end }
  W.getExteriorCell = function() return nil end
  local objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return { cell = cell, isValid = function() return true end } end,
    ownCellKeyFn = function() return '-2,-9' end, noticeFn = function() end, ownIdFn = function() return 7 end })
  local function enabledSent()
    local n = {}
    for _, e in ipairs(env.calls.events) do if e.name == 'ObjectEnabled' then n[#n + 1] = tostring(e.body.enabled) end end
    return n
  end
  objects.tick(1) -- first sighting: both enabled, baseline
  objects.handlers.MP_WorldCellState({ cellKey = '-2,-9', disabled = { 'c:128962:0' } })
  objects.tick(2.5) -- the poll is due in the SAME update, before the disable lands
  land()
  objects.onScriptNote({ kind = 'enable', ref = vod, cellKey = '-2,-9', on = false }) -- the engine's note of the landing
  objects.tick(4)
  objects.tick(5.5)
  local sent = enabledSent()
  check('a cell state disable the poll reads before it lands is not reported (neither enable nor disable)',
    vod._en == false and #sent == 0, table.concat(sent, ','))
  -- The same for a live ObjectEnabled.
  objects.handlers.MP_ObjectEnabled({ ref = vod, cellKey = '-2,-9', byId = 0, enabled = true })
  objects.tick(7)
  land()
  objects.tick(8.5)
  sent = enabledSent()
  check('a live ObjectEnabled the poll reads before it lands is not reported', vod._en == true and #sent == 0, table.concat(sent, ','))
  -- A real local change is still reported, once.
  other.enabled = false
  land()
  objects.tick(10)
  sent = enabledSent()
  check("this engine's own disable of a ref is still reported once", #sent == 1 and sent[1] == 'false', table.concat(sent, ','))
  C.contentFiles, C.getFormId, W.getObjectByFormId = hadList, hadForm, hadGet
  package.loaded['scripts.mp.objects'] = nil
end

-- OT3-278: the headless sim peer builds no UI (its LuaUi elements outlived the Lua state at exit).
print('nameplates.lua -- no engine UI on the sim peer (OT3-278)')
do
  package.loaded['scripts.mp.nameplates'] = nil
  stubs.install({ system = true })
  local uiTouched = false
  package.loaded['openmw.ui'] = setmetatable({}, { __index = function() uiTouched = true; return function() end end })
  local np = require('scripts.mp.nameplates')
  local ok = pcall(np.engineEnv)
  check('nameplates.engineEnv refuses on the peer before touching openmw.ui', not ok and not uiTouched)
  package.loaded['scripts.mp.nameplates'] = nil
  package.loaded['openmw.ui'] = nil
end

-- OT3-278: a doc marked dirty AFTER the first tick (a mid-session setskill) must still be applied.
print('avatars.lua -- avatarDocTick keeps the table global.lua marks (OT3-278)')
do
  stubs.install({ system = true })
  package.loaded['scripts.mp.avatars'] = nil
  local saved = {}
  for _, m in ipairs({ 'objects', 'actors', 'world', 'quests' }) do -- heavy deps, unused by the tick
    saved[m] = package.loaded['scripts.mp.' .. m]; package.loaded['scripts.mp.' .. m] = {}
  end
  local okA, av = pcall(require, 'scripts.mp.avatars')
  for m, v in pairs(saved) do package.loaded['scripts.mp.' .. m] = v end
  for _, m in ipairs({ 'objects', 'actors', 'world', 'quests' }) do if saved[m] == nil then package.loaded['scripts.mp.' .. m] = nil end end
  check('avatars.lua loads under the stubs', okA, tostring(av))
  if okA then
    local marked = av.avatarDocDirty
    av.avatarDocTick() -- first frame: nothing dirty yet (the body spawned before any doc change)
    marked[157] = true -- what global.lua MP_AvatarState does with av.avatarDocDirty
    av.avatarDocTick() -- applyAvatarDoc(157) returns early (no puppet); the mark is consumed
    check('the dirty table global.lua writes is the one the tick drains', av.avatarDocDirty == marked and marked[157] == nil)

    -- OT3-278: re-applying the doc mid-session must not strip a disease the body caught here.
    local book = { ['ancestor guardian'] = true } -- the template NPC's kit
    local stubs2 = package.loaded['openmw.types']
    stubs2.Actor.spells = function()
      local t = {}
      for sid in pairs(book) do t[#t + 1] = { id = sid } end
      return setmetatable(t, { __index = { add = function(_, sid) book[sid] = true end,
        remove = function(_, sid) book[sid] = nil end } })
    end
    local events = {}
    local body = { id = 'body1', isValid = function() return true end,
      sendEvent = function(_, name, data) events[#events + 1] = { name = name, data = data } end }
    av.init({ puppets = { [9] = { obj = body } }, remoteIdentity = {}, applyItemStates = function() end,
      pushEquipmentToPuppet = function() end, kit = { idKey = tostring } })
    av.avatarDocs[9] = { spells = { 'fireball' }, stats = { dynamic = { hp = { c = 50, b = 80 } } } }
    av.applyAvatarDoc(9)
    check('first doc: the template kit is shed and the doc granted',
      book.fireball == true and book['ancestor guardian'] == nil)
    check('...and its stats go to the body marked as a doc', events[1] and events[1].name == 'mpAvatarStats'
      and events[1].data.doc == true and events[1].data.dynamic.hp.c == 50)
    check('an ordinary doc is no reseed', events[1].data.reseed == nil)
    -- OT3-501: the server marks the doc it sends a peer that has just become canonical.
    local keptDoc = av.avatarDocs[9]
    av.avatarDocs[9] = { handover = true, spells = { 'fireball' }, stats = { dynamic = { hp = { c = 20, b = 80 } } } }
    local n0 = #events
    av.applyAvatarDoc(9)
    local function lastStats(from)
      local found
      for i = from + 1, #events do if events[i].name == 'mpAvatarStats' then found = events[i].data end end
      return found
    end
    local ho = lastStats(n0)
    check('a handover doc reaches the body as a reseed', ho ~= nil and ho.doc == true and ho.reseed == true and ho.dynamic.hp.c == 20)
    local n1 = #events
    av.applyAvatarDoc(9) -- the held doc applied again (an equipment change marks it dirty)
    local again = lastStats(n1)
    check('...once: the held doc re-applied later is an ordinary doc', again ~= nil and again.reseed == nil)
    av.avatarDocs[9] = keptDoc
    book['rust chancre'] = true -- a bite on the peer; the server has not heard of it yet
    av.applyAvatarDoc(9) -- an inventory change re-sends the same record
    check('a re-applied doc keeps the disease the peer gave the body', book['rust chancre'] == true and book.fireball == true)
    av.avatarDocs[9] = { spells = { 'fireball', 'rust chancre' } } -- the report reached the record
    av.applyAvatarDoc(9)
    av.avatarDocs[9] = { spells = { 'fireball' } } -- cured at a shrine
    av.applyAvatarDoc(9)
    check('...and sheds it once a doc that listed it drops it', book['rust chancre'] == nil and book.fireball == true)
    local body2 = { id = 'body2', isValid = function() return true end, sendEvent = function() end }
    av.init({ puppets = { [9] = { obj = body2 } }, remoteIdentity = {}, applyItemStates = function() end,
      pushEquipmentToPuppet = function() end, kit = { idKey = tostring } })
    book = { fireball = true, ['ancestor guardian'] = true }
    av.applyAvatarDoc(9)
    check('a NEW body for the same id gets the first-doc shed again', book['ancestor guardian'] == nil and book.fireball == true)
  end
  package.loaded['scripts.mp.avatars'] = nil
end

-- ====================================== OT3-278: a later doc never undoes the peer's newer state
-- Shared loader: avatars.lua under the stubs with an identity record map and a stub pack.
local function loadAvatarsForDocTests()
  stubs.install({ system = true })
  package.loaded['scripts.mp.avatars'] = nil
  local saved = {}
  local fake = { objects = {}, actors = {}, quests = {},
    world = { toLocal = function(x) return x end, toNet = function(x) return x end } }
  for m, v in pairs(fake) do saved[m] = package.loaded['scripts.mp.' .. m]; package.loaded['scripts.mp.' .. m] = v end
  local ok, av = pcall(require, 'scripts.mp.avatars')
  for m in pairs(fake) do package.loaded['scripts.mp.' .. m] = saved[m] end
  local T = package.loaded['openmw.types']
  T.Actor.spells = function() return setmetatable({}, { __index = { add = function() end, remove = function() end } }) end
  return ok, av, T
end

print('avatars.lua -- item states: seeded on a body\'s first doc, then only newer client stamps (OT3-278)')
do
  local R = require('scripts.mp.reconcile')
  local b = { { n = 1, condition = 100 }, { n = 2, condition = 40 } }
  check('first doc: the whole bucket seeds the body', R.itemStatesToApply(b, { 3, 0 }, nil) == b)
  check('later doc, nothing newer: nothing is written', R.itemStatesToApply(b, { 3, 0 }, 3) == nil)
  local only = R.itemStatesToApply(b, { 3, 7 }, 3)
  check('later doc, the second stack repaired: only it is written, the first walks as a bare {n}',
    only and only[1].condition == nil and only[1].n == 1 and only[2].condition == 40)
  check('no stamps at all after the seed: nothing is written', R.itemStatesToApply(b, nil, 0) == nil)
  check('maxStateV reads the newest stamp', R.maxStateV({ a = { 1, 9 }, b = { 4 } }) == 9 and R.maxStateV(nil) == 0)

  local ok, av, T = loadAvatarsForDocTests()
  check('avatars.lua loads under the stubs', ok, tostring(av))
  if ok then
    T.Actor.inventory = function() return { getAll = function() return {} end, countOf = function() return 0 end } end
    local written = {}
    local body = { id = 'b1', isValid = function() return true end, sendEvent = function() end }
    local function init(obj)
      av.init({ puppets = { [4] = { obj = obj } }, remoteIdentity = {}, pushEquipmentToPuppet = function() end,
        kit = { idKey = tostring },
        applyItemStates = function(_, rid, bucket) written[#written + 1] = { rid = rid, bucket = bucket } end })
    end
    init(body)
    local function cond() return written[#written] and written[#written].bucket[1].condition end
    av.avatarDocs[4] = { itemStates = { sword = { { n = 1, condition = 100 } } }, itemStatesV = { sword = { 5 } } }
    av.applyAvatarDoc(4)
    check('the first doc seeds the sword at 100', #written == 1 and cond() == 100)
    -- The body swings; the sword wears to 80 HERE. An inventory change re-sends the record,
    -- whose condition is the server's copy of an older report (still 100, same stamp).
    written = {}
    av.applyAvatarDoc(4)
    check('a re-sent doc with no newer stamp does not raise the worn sword back', #written == 0)
    check('...and the body reports which stamp it has applied', av.avatarStateGate[4].v == 5)
    av.avatarDocs[4] = { itemStates = { sword = { { n = 1, condition = 95 } } }, itemStatesV = { sword = { 9 } } }
    av.applyAvatarDoc(4)
    check('a repair on the client (newer stamp) is written', #written == 1 and cond() == 95 and av.avatarStateGate[4].v == 9)
    written = {}
    av.avatarDocs[4] = { itemStates = { sword = { { n = 1, condition = 95 } } }, itemStatesV = { sword = { 9 } } }
    av.applyAvatarDoc(4)
    check('...once: the same stamp again writes nothing', #written == 0)
    -- A rebuilt body (respawn) has none of this body's state: seeded again.
    init({ id = 'b2', isValid = function() return true end, sendEvent = function() end })
    av.applyAvatarDoc(4)
    check('a new body for the same id is seeded again', #written == 1 and cond() == 95)
  end
  package.loaded['scripts.mp.avatars'] = nil
end

print('avatar.lua -- attribute damage: the first doc seeds it, a later doc does not cure what the peer did (OT3-278)')
do
  local av = io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  local a = select(2, av:find('mpAvatarStats = function(stats)', 1, true))
  local b = a and av:find('\n        end,\n', a, true)
  check('mpAvatarStats is where this test expects it', a ~= nil and b ~= nil)
  if a and b then
    local attrs = {}
    local function attr(k) attrs[k] = attrs[k] or { base = 40, damage = 0, modifier = 0 }; return function() return attrs[k] end end
    local env = setmetatable({
      self = {}, print = function() end,
      types = { NPC = { objectIsInstance = function() return false end }, Actor = { stats = {
        level = function() return {} end,
        attributes = { strength = attr('strength'), speed = attr('speed') },
        dynamic = {},
      } } },
    }, { __index = SANDBOX_G })
    local chunk = loadstring('return function(stats)' .. av:sub(a + 1, b) .. ' end')
    setfenv(chunk, env)
    local apply = chunk()
    apply({ doc = true, attributes = { strength = 50, strength_damage = 5, speed = 40, speed_damage = 0 } })
    check('the first doc seeds base and damage', attrs.strength.base == 50 and attrs.strength.damage == 5)
    attrs.speed.damage = 12 -- a creature's Damage Speed on the peer; the owner has not mirrored it yet
    apply({ doc = true, attributes = { strength = 51, strength_damage = 5, speed = 40, speed_damage = 0 } })
    check('a later doc with the owner\'s older 0 leaves the peer\'s damage', attrs.speed.damage == 12, tostring(attrs.speed.damage))
    check('...while a base change (a level-up) lands', attrs.strength.base == 51)
    apply({ doc = true, attributes = { strength = 51 } }) -- what the server sends mid-session now
    check('a doc without damage keys moves no damage', attrs.speed.damage == 12 and attrs.strength.damage == 5)
    apply({ doc = true, reseed = true, attributes = { strength = 51, strength_damage = 0, speed = 40, speed_damage = 3 } })
    check('a handover doc (OT3-501) seeds attribute damage again', attrs.speed.damage == 3 and attrs.strength.damage == 0,
      tostring(attrs.speed.damage))
  end
end

print('avatar.lua -- skill damage: the first doc seeds it, later docs and a carry follow the attribute rule (OT3-448)')
do
  local av = io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  local a = select(2, av:find('mpAvatarStats = function(stats)', 1, true))
  local b = a and av:find('\n        end,\n', a, true)
  if a and b then
    local sk = {}
    local function skill(k) sk[k] = sk[k] or { base = 5, damage = 0, modifier = 0 }; return function() return sk[k] end end
    local attrs = {}
    local function attr(k) attrs[k] = attrs[k] or { base = 40, damage = 0, modifier = 0 }; return function() return attrs[k] end end
    local env = setmetatable({
      self = {}, print = function() end,
      types = { NPC = { objectIsInstance = function() return true end,
          stats = { skills = { longblade = skill('longblade'), alchemy = skill('alchemy') } } },
        Actor = { stats = {
          level = function() return {} end,
          attributes = { strength = attr('strength') },
          dynamic = {},
        } } },
    }, { __index = SANDBOX_G })
    local chunk = loadstring('return function(stats)' .. av:sub(a + 1, b) .. ' end')
    setfenv(chunk, env)
    local apply = chunk()
    apply({ doc = true, attributes = { strength = 50, strength_damage = 0 }, skills = { longblade = 40, longblade_damage = 7, alchemy = 20 } })
    check('the first doc seeds skill base and damage', sk.longblade.base == 40 and sk.longblade.damage == 7 and sk.alchemy.base == 20,
      tostring(sk.longblade.damage))
    sk.alchemy.damage = 4 -- a Damage Skill landed on this body; the owner has not mirrored it yet
    apply({ doc = true, attributes = { strength = 50 }, skills = { longblade = 41, alchemy = 20 } })
    check('a later doc moves bases, not the peer\'s skill damage', sk.longblade.base == 41 and sk.longblade.damage == 7 and sk.alchemy.damage == 4)
    apply({ skills = { longblade_damage = 0, alchemy_damage = 4 } }) -- a rebuilt body's carry (not a doc)
    check('a carry (not a doc) sets skill damage', sk.longblade.damage == 0 and sk.alchemy.damage == 4)
  end
  local id = io.open('./openmw/files/data/scripts/mp/identity.lua'):read('*a')
  check('identity.lua sends non-zero skill damage and restores it',
    id:find("skills[id .. '_damage'] = dmg", 1, true) ~= nil
    and id:find("if stat and base then pcall(function() stat(self).damage = v end)", 1, true) ~= nil)
end

print('identity.lua -- a running Drain/Absorb is not saved as damage; Damage is (OT3-448)')
do
  fresh()
  local e = stubs.install({})
  local idm = require('scripts.mp.identity')
  e.attrs.strength = { base = 50, damage = 15, modifier = 0 } -- 10 from a running drain, 5 a Damage Strength
  e.attrs.speed = { base = 40, damage = 8, modifier = 0 }     -- all of it a running absorb
  e.skills.longblade = { base = 40, damage = 9, modifier = 0 } -- 6 drained, 3 damaged
  e.skills.destruction = { base = 30, damage = 4, modifier = 0 } -- all drained
  e.setActive({
    { id = 'drain_spell', temporary = true, effects = {
      { id = 'drainattribute', affectedAttribute = 'strength', magnitudeThisFrame = 10 },
      { id = 'drainskill', affectedSkill = 'longblade', magnitudeThisFrame = 6 },
      { id = 'drainskill', affectedSkill = 'destruction', magnitudeThisFrame = 4 },
    } },
    { id = 'absorb_spell', temporary = true, effects = {
      { id = 'absorbattribute', affectedAttribute = 'speed', magnitudeThisFrame = 8 },
    } },
  })
  local okP, prog = pcall(idm._snapProgression)
  check('snapProgression runs under the stubs', okP, tostring(prog))
  if okP then
    local attrs, skills = prog.attributes, prog.skills
    check('the drained share of attribute damage is not saved', attrs.strength_damage == 5, tostring(attrs.strength_damage))
    check('...an absorb neither, and 0 is still sent', attrs.speed_damage == 0, tostring(attrs.speed_damage))
    check('skill damage keeps only the damaged share', skills.longblade_damage == 3, tostring(skills.longblade_damage))
    check('...a fully drained skill sends no damage key', skills.destruction_damage == nil, tostring(skills.destruction_damage))
    check('...and the bases are untouched', attrs.strength == 50 and skills.longblade == 40)
  end
end

print('avatars.lua -- the avatar bounty is the server\'s newest word, not a doc applied a frame late (OT3-278)')
do
  stubs.install({ system = true })
  package.loaded['scripts.mp.quests'] = nil
  local okQ, Q = pcall(require, 'scripts.mp.quests')
  check('quests.lua loads under the stubs', okQ, tostring(Q))
  if okQ then
    local body = { id = 'b9', isValid = function() return true end, sendEvent = function() end }
    Q.init({ avatarObjFn = function(id) return id == 9 and body or nil end, allAvatarsFn = function() return { body } end,
      ownIdFn = function() return nil end })
    -- avatars.lua against the REAL quests.lua, under the same stubs (one openmw.mp for both).
    package.loaded['openmw.types'].Actor.spells = function()
      return setmetatable({}, { __index = { add = function() end, remove = function() end } })
    end
    local ok, av
    package.loaded['scripts.mp.avatars'] = nil
    local fakeW = { toLocal = function(x) return x end, toNet = function(x) return x end }
    local sw = package.loaded['scripts.mp.world']; package.loaded['scripts.mp.world'] = fakeW
    local so, sa = package.loaded['scripts.mp.objects'], package.loaded['scripts.mp.actors']
    package.loaded['scripts.mp.objects'], package.loaded['scripts.mp.actors'] = {}, {}
    ok, av = pcall(require, 'scripts.mp.avatars')
    package.loaded['scripts.mp.world'], package.loaded['scripts.mp.objects'], package.loaded['scripts.mp.actors'] = sw, so, sa
    check('avatars.lua loads against the real quests.lua', ok, tostring(av))
    if ok then
      local M = package.loaded['openmw.mp']
      local set, paid = {}, 0
      M.setAvatarBounty = function(_, n) set[#set + 1] = n end
      M.recordCrimePaid = function() paid = paid + 1 end
      M.isSystem = function() return true end
      local T = package.loaded['openmw.types']
      T.Actor.inventory = function() return { getAll = function() return {} end, countOf = function() return 0 end } end
      av.init({ puppets = { [9] = { obj = body } }, remoteIdentity = {}, pushEquipmentToPuppet = function() end,
        kit = { idKey = tostring }, applyItemStates = function() end })
      Q.handlers.MP_CrimeUpdate({ bounty = 40, byId = 9 })
      -- An inventory change sends AvatarState (bounty 40, the server's figure then); the owner
      -- pays the fine and the server's CrimeUpdate 0 arrives in the SAME frame, before the tick.
      av.avatarDocs[9] = { bounty = 40 }
      Q.noteAvatarBounty(9, 40) -- what global.lua MP_AvatarState does on arrival
      Q.handlers.MP_CrimeUpdate({ bounty = 0, byId = 9 })
      check('the fine is recorded paid', paid == 1)
      av.applyAvatarDoc(9) -- avatarDocTick, a frame later
      check('the doc applied after the fine does not bring the bounty back', set[#set] == 0, tostring(set[#set]))
      -- The other order: a crime (CrimeUpdate 90) and THEN a doc built after it.
      Q.handlers.MP_CrimeUpdate({ bounty = 90, byId = 9 })
      av.avatarDocs[9] = { bounty = 90 }; Q.noteAvatarBounty(9, 90)
      av.applyAvatarDoc(9)
      check('a doc after the crime carries it', set[#set] == 90)
      -- A doc for a body that has none of these yet still seeds from its own copy.
      Q.forgetAvatarBounty(9)
      av.avatarDocs[9] = { bounty = 15 }
      av.applyAvatarDoc(9)
      check('with no statement noted, the doc\'s own figure seeds', set[#set] == 15)
    end
  end
  package.loaded['scripts.mp.avatars'] = nil
  package.loaded['scripts.mp.quests'] = nil
end

print('avatars.lua -- a stale doc does not re-grant arrows the body loosed itself (OT3-278)')
do
  local R = require('scripts.mp.reconcile')
  check('spendableWant: a shot the record has not caught up with is not re-granted', R.spendableWant(20, 20, 19) == 19)
  check('...the owner buying more still lands', R.spendableWant(30, 20, 19) == 29)
  check('...the owner firing/selling lowers it', R.spendableWant(15, 20, 19) == 15)
  check('...a record new to the doc is granted whole', R.spendableWant(12, nil, 0) == 12)

  local ok, av, T = loadAvatarsForDocTests()
  check('avatars.lua loads under the stubs', ok, tostring(av))
  if ok then
    local FW = require('frameworld')
    local W = FW.new()
    local inv = W.inventory()
    local function frame() R.nextFrame(); W.endFrame() end
    T.Actor.inventory = function() return inv end
    package.loaded['openmw.world'].createObject = W.createObject
    T.Weapon = T.Weapon or {}
    T.Weapon.TYPE = { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
    T.Weapon.record = function(rid) return { type = (rid == 'iron arrow' and 12) or (rid == 'iron throwing knife' and 11) or 1 } end
    local body = { id = 'ab1', isValid = function() return true end, sendEvent = function() end }
    av.init({ puppets = { [6] = { obj = body } }, remoteIdentity = {}, pushEquipmentToPuppet = function() end,
      kit = { idKey = tostring }, applyItemStates = function() end })
    local function doc(arrows, potions)
      av.avatarDocs[6] = { inventory = { { id = 'iron arrow', n = arrows }, { id = 'p_restore_health_s', n = potions } } }
      av.applyAvatarDoc(6); frame()
    end
    doc(20, 3)
    check('the first doc fills the quiver', inv:countOf('iron arrow') == 20 and inv:countOf('p_restore_health_s') == 3)
    for _, it in ipairs(inv:getAll()) do if it.recordId == 'iron arrow' then it:remove(1) end end -- the avatar looses one
    doc(20, 3) -- a skill-up AvatarState built before the owner's 2 s inventory diff
    check('the stale doc does not put the loosed arrow back', inv:countOf('iron arrow') == 19, tostring(inv:countOf('iron arrow')))
    doc(19, 3) -- the owner's own release reaches the record
    check('the record catching up changes nothing', inv:countOf('iron arrow') == 19)
    doc(29, 3) -- the owner buys ten
    check('ten bought land', inv:countOf('iron arrow') == 29)
    doc(25, 3) -- the owner fired four the body did not (or sold them)
    check('a lower doc sheds', inv:countOf('iron arrow') == 25)
    for _, it in ipairs(inv:getAll()) do if it.recordId == 'p_restore_health_s' then it:remove(1) end end
    doc(25, 3)
    check('a record the body never spends itself is still the doc\'s (re-granted)', inv:countOf('p_restore_health_s') == 3)
    -- A rebuilt body is seeded from the doc as it stands.
    local inv2 = W.inventory()
    T.Actor.inventory = function() return inv2 end
    av.init({ puppets = { [6] = { obj = { id = 'ab2', isValid = function() return true end, sendEvent = function() end } } },
      remoteIdentity = {}, pushEquipmentToPuppet = function() end, kit = { idKey = tostring }, applyItemStates = function() end })
    doc(25, 3)
    check('a new body takes the whole count', inv2:countOf('iron arrow') == 25)
  end
  package.loaded['scripts.mp.avatars'] = nil
end

print('avatars.lua -- a re-applied doc does not give back a spell the peer took off the body (OT3-278)')
do
  local ok, av, T = loadAvatarsForDocTests()
  check('avatars.lua loads under the stubs', ok, tostring(av))
  if ok then
    local book = {}
    T.Actor.spells = function()
      local t = {}
      for sid in pairs(book) do t[#t + 1] = { id = sid } end
      return setmetatable(t, { __index = { add = function(_, sid) book[sid] = true end, remove = function(_, sid) book[sid] = nil end } })
    end
    T.Actor.inventory = function() return { getAll = function() return {} end, countOf = function() return 0 end } end
    local body = { id = 'sb1', isValid = function() return true end, sendEvent = function() end }
    av.init({ puppets = { [3] = { obj = body } }, remoteIdentity = {}, pushEquipmentToPuppet = function() end,
      kit = { idKey = tostring }, applyItemStates = function() end })
    av.avatarDocs[3] = { spells = { 'fireball', 'rust chancre' } }
    av.applyAvatarDoc(3)
    check('the first doc grants every spell', book.fireball and book['rust chancre'])
    book['rust chancre'] = nil -- the owner's Cure Common Disease, relayed, cured the body here
    av.applyAvatarDoc(3) -- a doc built before the owner's spellbook report
    check('the stale doc does not give the disease back', book['rust chancre'] == nil and book.fireball == true)
    av.avatarDocs[3] = { spells = { 'fireball', 'rust chancre', 'frostbite' } }
    av.applyAvatarDoc(3)
    check('a spell new to the doc (learned) is granted', book.frostbite == true and book['rust chancre'] == nil)
    av.init({ puppets = { [3] = { obj = { id = 'sb2', isValid = function() return true end, sendEvent = function() end } } },
      remoteIdentity = {}, pushEquipmentToPuppet = function() end, kit = { idKey = tostring }, applyItemStates = function() end })
    book = {}
    av.applyAvatarDoc(3)
    check('a new body gets the whole list', book.fireball and book['rust chancre'] and book.frostbite)
    -- rebuild carry-over (global.lua rebuildPuppet): the old body's bars and damage, as a non-doc stats body
    local stats = { health = { current = 31 }, magicka = { current = 7 }, fatigue = { current = 55 } }
    T.Actor.stats = T.Actor.stats or {}
    T.Actor.stats.dynamic = { health = function() return stats.health end, magicka = function() return stats.magicka end,
      fatigue = function() return stats.fatigue end }
    T.Actor.stats.attributes = { speed = function() return { damage = 12 } end }
    local carry = av.carryBodyState({})
    check('a rebuilt body is handed the old body\'s bars and damage, not marked as a doc',
      carry and carry.doc == nil and carry.dynamic.hp.c == 31 and carry.dynamic.ft.c == 55 and carry.attributes.speed_damage == 12)
  end
  package.loaded['scripts.mp.avatars'] = nil
end

print('shared.damageAfterCure -- a cure without a relayed effect, never counted twice (OT3-300)')
do
  local R = require('scripts.mp.shared')
  check('a scripted restore with nothing relayed clears what the owner cleared', R.damageAfterCure(10, 0, 10) == 0)
  check('a relayed Restore that already healed the body is not counted again', R.damageAfterCure(5, 5, 5) == 5)
  check('damage the body took since (not mirrored yet) stays', R.damageAfterCure(8, 0, 5) == 3)
  check('a body below `to` is left alone', R.damageAfterCure(2, 4, 6) == 2)
  check('no `by`, no change', R.damageAfterCure(7, 0, 0) == 7)
end

print('avatar.lua -- damageCure lowers attribute damage on the body (OT3-300)')
do
  local av = io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  local a = select(2, av:find('mpAvatarStats = function(stats)', 1, true))
  local b = a and av:find('\n        end,\n', a, true)
  check('mpAvatarStats is where this test expects it', a ~= nil and b ~= nil)
  if a and b then
    local attrs = {}
    local function attr(k) attrs[k] = attrs[k] or { base = 40, damage = 0, modifier = 0 }; return function() return attrs[k] end end
    local env = setmetatable({
      self = {}, print = function() end, shared = require('scripts.mp.shared'),
      types = { NPC = { objectIsInstance = function() return false end }, Actor = { stats = {
        level = function() return {} end,
        attributes = { strength = attr('strength'), speed = attr('speed') },
        dynamic = {},
      } } },
    }, { __index = SANDBOX_G })
    local chunk = loadstring('return function(stats)' .. av:sub(a + 1, b) .. ' end')
    setfenv(chunk, env)
    local apply = chunk()
    apply({ doc = true, attributes = { strength = 50, strength_damage = 10, speed = 40, speed_damage = 6 } })
    apply({ damageCure = { strength = { to = 0, by = 10 } } }) -- a shrine's restore, no effect relayed
    check('the scripted restore reaches the body', attrs.strength.damage == 0, tostring(attrs.strength.damage))
    attrs.speed.damage = 3 -- the relayed Restore Speed healed 3 here already; the owner went 6 -> 3
    apply({ damageCure = { speed = { to = 3, by = 3 } } })
    check('...a relayed restore is not counted twice', attrs.speed.damage == 3, tostring(attrs.speed.damage))
    apply({ doc = true, attributes = { strength = 50, strength_damage = 10 } }) -- a stale doc after the cure
    check('...and a later doc does not re-drain it', attrs.strength.damage == 0)
  end
end

print('avatars.lua -- applyRestore: cures reach the body and the held doc, in either order (OT3-300)')
do
  local ok, av, T = loadAvatarsForDocTests()
  check('avatars.lua loads under the stubs', ok, tostring(av))
  if ok then
    local book = {}
    T.Actor.spells = function()
      local t = {}
      for sid in pairs(book) do t[#t + 1] = { id = sid } end
      return setmetatable(t, { __index = { add = function(_, sid) book[sid] = true end, remove = function(_, sid) book[sid] = nil end } })
    end
    T.Actor.inventory = function() return { getAll = function() return {} end, countOf = function() return 0 end } end
    local events = {}
    local body = { id = 'rb1', isValid = function() return true end,
      sendEvent = function(_, name, data) events[#events + 1] = { name = name, data = data } end }
    local function init(puppets)
      av.init({ puppets = puppets, remoteIdentity = {}, pushEquipmentToPuppet = function() end,
        kit = { idKey = tostring }, applyItemStates = function() end })
    end
    -- A HANDOVER: the seed is held, no body yet. A potion's gain and a shrine's cure land now.
    init({})
    av.avatarDocs[5] = { spells = { 'fireball', 'ataxia' },
      stats = { dynamic = { hp = { c = 30, b = 80 } }, attributes = { strength = 50, strength_damage = 8 } } }
    av.applyRestore(5, { hp = { c = 70, b = 80, g = 40 }, ad = { strength = { to = 0, by = 8 } }, cure = { 'ataxia' } })
    local d = av.avatarDocs[5]
    check('the held seed takes the gain', d.stats.dynamic.hp.c == 70, tostring(d.stats.dynamic.hp.c))
    check('...the attribute cure', d.stats.attributes.strength_damage == 0)
    check('...and the spell cure', #d.spells == 1 and d.spells[1] == 'fireball')
    init({ [5] = { obj = body } })
    av.applyAvatarDoc(5)
    check('the body built from it comes up restored and cured', events[1] and events[1].data.dynamic.hp.c == 70
      and book.ataxia == nil and book.fireball == true)
    -- A disease the PEER gave this body (no doc granted it), cured by the owner at a shrine.
    book['rust chancre'] = true
    events = {}
    av.applyRestore(5, { cure = { 'rust chancre' } })
    check('a cure takes a peer-caught spell off the body', book['rust chancre'] == nil and book.fireball == true)
    av.applyAvatarDoc(5)
    check('...and a re-applied doc does not bring it back', book['rust chancre'] == nil)
    -- The other order: the doc that drops a granted spell lands first, the cure after (a no-op).
    av.avatarDocs[5] = { spells = {} }
    av.applyAvatarDoc(5)
    av.applyRestore(5, { cure = { 'fireball' } })
    check('a cure after the doc already shed it is harmless', book.fireball == nil)
    events = {}
    av.applyRestore(5, { ad = { speed = { to = 1, by = 2 } } })
    check('an attribute cure goes to the body as damageCure', events[1] and events[1].name == 'mpAvatarStats'
      and events[1].data.damageCure.speed.by == 2 and events[1].data.doc == nil)
  end
  package.loaded['scripts.mp.avatars'] = nil
end

print('avatars.lua -- a spell add that did not take is retried, a bounded number of times (OT3-300)')
do
  local ok, av, T = loadAvatarsForDocTests()
  check('avatars.lua loads under the stubs', ok, tostring(av))
  if ok then
    local C = package.loaded['openmw.core']
    local now = 100
    C.getRealTime = function() return now end
    local book, refuse = {}, { ['fresh spell'] = 2, ['never'] = 99 } -- adds that fail this many times
    local adds = {}
    T.Actor.spells = function()
      local t = {}
      for sid in pairs(book) do t[#t + 1] = { id = sid } end
      return setmetatable(t, { __index = {
        add = function(_, sid)
          adds[sid] = (adds[sid] or 0) + 1
          if (refuse[sid] or 0) > 0 then refuse[sid] = refuse[sid] - 1 else book[sid] = true end
        end,
        remove = function(_, sid) book[sid] = nil end } })
    end
    T.Actor.inventory = function() return { getAll = function() return {} end, countOf = function() return 0 end } end
    local body = { id = 'sp1', isValid = function() return true end, sendEvent = function() end }
    av.init({ puppets = { [8] = { obj = body } }, remoteIdentity = {}, pushEquipmentToPuppet = function() end,
      kit = { idKey = tostring }, applyItemStates = function() end })
    av.avatarDocs[8] = { spells = { 'fireball', 'fresh spell', 'never' } }
    av.applyAvatarDoc(8)
    check('the first adds: one took, two did not', book.fireball and not book['fresh spell'] and not book.never)
    for _ = 1, 12 do now = now + 1; av.avatarDocTick() end
    check('the failed add is retried until it takes', book['fresh spell'] == true and adds['fresh spell'] == 3, tostring(adds['fresh spell']))
    check('...a spell that never takes is tried a bounded number of times', adds.never == 5, tostring(adds.never))
    check('...and nothing is left pending', next(av.spellAddPending) == nil)
    check('the spell that took the first time is added once', adds.fireball == 1)
    -- A cure in the window is not undone by the retry.
    refuse.ataxia = 1
    av.avatarDocs[8] = { spells = { 'fireball', 'fresh spell', 'ataxia' } }
    av.applyAvatarDoc(8)
    av.applyRestore(8, { cure = { 'ataxia' } })
    for _ = 1, 6 do now = now + 1; av.avatarDocTick() end
    check('a cured spell is not re-added by the retry', book.ataxia == nil and adds.ataxia == 1, tostring(adds.ataxia))
  end
  package.loaded['scripts.mp.avatars'] = nil
end


print('OT3-616 the server takes back a spell it did not keep (SelfSpells remove: a bystander\'s OnDeath Corprus, s445)')
do
  local g = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  local h = g:match('MP_SelfSpells = function%(data%)(.-)\n    end,') or ''
  check('MP_SelfSpells is found in global.lua', h ~= '')
  -- The handler's own body, run against stubs for the upvalues it reads.
  local build = (loadstring or load)('local mp, playerScript, worldmp, types, core, notice = ...\nreturn function(data)' .. h .. '\nend')
  local function run(system, data, book)
    local log = { added = {}, removed = {}, notices = 0 }
    local player = {}
    local spells = { add = function(_, id) log.added[#log.added + 1] = id end,
      remove = function(_, id) if book and book.throws then error('no such spell') end log.removed[#log.removed + 1] = id end }
    local fn = build({ isSystem = function() return system end }, function() return player end,
      { toLocal = function(id) if id == 'unknown' then return nil end return id end },
      { Actor = { spells = function(o) assert(o == player) return spells end } },
      { magic = { spells = { records = {} }, SPELL_TYPE = { Disease = 3, Blight = 2 } }, getGMST = function() return '%s' end },
      function() log.notices = log.notices + 1 end)
    local ok, err = pcall(fn, data)
    return log, ok, err
  end
  local l, ok, err = run(false, { remove = { 'corprus' }, quiet = true })
  check('a client takes a refused spell off its book', ok and #l.removed == 1 and l.removed[1] == 'corprus' and #l.added == 0 and l.notices == 0, tostring(err))
  l, ok = run(false, { add = { 'ataxia' }, quiet = true })
  check('an add-only SelfSpells (no remove list) still adds and removes nothing', ok and #l.added == 1 and #l.removed == 0)
  l, ok = run(false, { remove = { 'unknown', 'werewolf blood' } })
  check('an id this engine cannot resolve is skipped, the rest is removed', ok and #l.removed == 1 and l.removed[1] == 'werewolf blood')
  l, ok = run(false, { remove = { 'corprus' } }, { throws = true })
  check('a remove the engine refuses does not throw out of the handler', ok)
  l, ok = run(true, { remove = { 'corprus' } })
  check('the peer never applies SelfSpells', ok and #l.removed == 0)
end

print('OT3-278 a stale object cannot abort the mp onUpdate (Object is not available)')
do
  -- A ref the engine noted (a Startup script's Disable in an unloaded cell) that does not
  -- resolve here: id/contentFile read fine, anything needing the live object throws.
  local function staleRef(id)
    return setmetatable({ id = id, contentFile = 'tribunal.esm' }, { __index = function(_, k)
      if k == 'isValid' then return function() return false end end
      error('Object is not available: ' .. id) end })
  end
  for _, system in ipairs({ true, false }) do
    fresh()
    package.loaded['scripts.mp.objects'] = nil
    package.loaded['scripts.mp.world'] = nil
    local env = stubs.install({ system = system })
    local ty = package.loaded['openmw.types']
    ty.Weapon = ty.Weapon or {}
    ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
    local objects = require('scripts.mp.objects')
    objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return '0,0' end, noticeFn = function() end })
    local ref = staleRef('0x300656d')
    local ok, err = pcall(objects.onScriptNote, { kind = 'enable', ref = ref, cellKey = 'mournhold', on = false, script = 'x' })
    local sent = 0
    for _, c in ipairs(env.calls.events) do if c.name == 'ObjectEnabled' then sent = sent + 1 end end
    check('an enable note on an unloaded ref does not throw and is forwarded (' .. (system and 'peer' or 'client') .. ')', ok and sent == 1, tostring(err))
    pcall(objects.onScriptNote, { kind = 'enable', ref = ref, cellKey = 'mournhold', on = false, script = 'x' })
    sent = 0
    for _, c in ipairs(env.calls.events) do if c.name == 'ObjectEnabled' then sent = sent + 1 end end
    check('...and the repeat is muted, not resent every second', sent == 1, tostring(sent))
  end

  -- The OnDeath watch on a body that has since left the scene ends on its marks.
  fresh()
  package.loaded['scripts.mp.actors'] = nil
  local env = stubs.install({ system = false })
  env.mp.grantOnDeath = function() end
  local actors = require('scripts.mp.actors')
  actors.init({ ownIdFn = function() return 7 end, netIdOf = function() return 42 end, playerIdOf = function() return nil end,
    ownCellKeyFn = function() return '0,0' end })
  local alive = true
  local body = setmetatable({ id = '0x2006131' }, { __index = function(_, k)
    if k == 'isValid' then return function() return alive end end
    if alive and k == 'recordId' then return 'ra gruulia' end
    error('Object is not available: 0x2006131') end })
  actors.handlers.MP_ActorOnDeath({ ref = body })
  alive = false
  local okAll, err = true, nil
  for _ = 1, 12 do
    env.advance(1)
    local ok, e = pcall(actors.tick, env.now())
    if not ok then okAll, err = false, e end
  end
  check('the OnDeath watch on a body gone from the scene never throws from actors.tick', okAll, tostring(err))

  -- OT3-451: an OnMurder grant reaches the engine on a client for a loaded actor; never on the peer.
  for _, system in ipairs({ false, true }) do
    fresh()
    package.loaded['scripts.mp.actors'] = nil
    local envM = stubs.install({ system = system })
    local granted = {}
    envM.mp.grantOnMurder = function(o) granted[#granted + 1] = o end
    local actorsM = require('scripts.mp.actors')
    actorsM.init({ ownIdFn = function() return 7 end, netIdOf = function() return nil end, playerIdOf = function() return nil end,
      ownCellKeyFn = function() return '0,0' end })
    local victim = { id = '0x1001', recordId = 'athyn sarethi', isValid = function() return true end }
    local okM, errM = pcall(actorsM.handlers.MP_ActorOnMurder, { ref = victim, cellKey = '0,0' })
    pcall(actorsM.handlers.MP_ActorOnMurder, { ref = { isValid = function() return false end }, cellKey = '0,0' })
    if system then
      check('the peer never takes an OnMurder grant', okM and #granted == 0, tostring(errM))
    else
      check('a client grants OnMurder on the loaded victim only', okM and #granted == 1 and granted[1] == victim, tostring(errM))
    end
  end
  -- OT3-616 (s430): a death the cell's RECORD names (an arrival, a relog beside the corpse) is
  -- muted before the puppet is killed, so the corpse's script never reads OnDeath for it; a
  -- death shown live is never muted, even when the record repeats it before the body reads dead.
  do
    fresh()
    package.loaded['scripts.mp.actors'] = nil
    local envD = stubs.install({ system = false })
    local muted, kills = {}, {}
    envD.mp.muteOnDeath = function(o, on) muted[#muted + 1] = { o = o, on = on } end
    local deadHere = {}
    package.loaded['openmw.types'].Actor.isDead = function(o) return deadHere[o] == true end
    local actorsD = require('scripts.mp.actors')
    actorsD.init({ ownIdFn = function() return 7 end, netIdOf = function() return nil end, playerIdOf = function() return nil end,
      ownCellKeyFn = function() return '0,0' end })
    local function body(id)
      local b
      b = { id = id, recordId = 'odaishah yasalmibaal', isValid = function() return true end,
        sendEvent = function(_, name) kills[#kills + 1] = { o = b, name = name } end }
      return b
    end
    local function mutes(o, on)
      local n = 0
      for _, m in ipairs(muted) do if m.o == o and m.on == on then n = n + 1 end end
      return n
    end
    -- B arrives (or relogs) at the corpse: alive here, never shown dying.
    local corpse = body('0x1043121')
    actorsD._killRecorded1(corpse, 'o:0x1043121')
    check('a recorded death is muted before its puppet is killed (no OnDeath for an arrival)',
      mutes(corpse, true) == 1 and #kills == 1 and kills[1].name == 'MP_Kill' and muted[1].on == true, tostring(#muted) .. '/' .. tostring(#kills))
    -- The record repeated while the body already reads dead here: nothing new is muted.
    deadHere[corpse] = true
    actorsD._killRecorded1(corpse, 'o:0x1043121')
    check('a record that repeats a body already dead here mutes nothing', mutes(corpse, true) == 1)
    -- A witness: the death was shown live; the record names it before the body reads dead.
    local seen = body('0x1043122')
    local okL = pcall(actorsD.handlers.MP_ActorDeath, { ref = seen, cellKey = '0,0' })
    check('a live death lifts any mute on the body', okL and mutes(seen, false) == 1 and mutes(seen, true) == 0)
    -- The key refKeyOf gives the body (the puppet table's), as noteCellDeaths passes it.
    actorsD._killRecorded1(seen, 'o:0x1043122')
    check('a death shown live is never muted by the record that repeats it (the witness keeps OnDeath)', mutes(seen, true) == 0)
    -- Resurrected, then recorded dead again while we were away: a death we were not shown.
    envD.mp.resurrect = function() end
    pcall(actorsD.handlers.MP_ActorRevive, { ref = seen, cellKey = '0,0' })
    actorsD._killRecorded1(seen, 'o:0x1043122')
    check('after a resurrection the next recorded death is muted again', mutes(seen, true) == 1)
    -- An older engine without the binding: the kill still lands.
    envD.mp.muteOnDeath = nil
    local n0 = #kills
    local okO = pcall(actorsD._killRecorded1, body('0x1043123'), 'o:0x1043123')
    check('an engine without mp.muteOnDeath still kills the recorded body', okO and #kills == n0 + 1)
    local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
    local ncd = ac:match('function actors%.noteCellDeaths%(cellKey, keys%)(.-)\nend') or ''
    check('noteCellDeaths kills a puppet through the muted path', ncd:find('killRecorded1(obj, key)', 1, true) ~= nil
      and ncd:find("obj:sendEvent('MP_Kill'", 1, true) == nil)
    local att = ac:match('local function attachActorPuppets%(cellKey%)(.-)\nend') or ''
    check('a body puppeted after the record (pendingDeaths) dies through the muted path too',
      att:find('killRecorded1(obj, key)', 1, true) ~= nil and att:find("obj:sendEvent('MP_Kill'", 1, true) == nil)
    local lb = io.open('./openmw/apps/openmw/mwmp/luabindings.cpp'):read('*a')
    local se = io.open('./openmw/apps/openmw/mwscript/statsextensions.cpp'):read('*a')
    check('mp.muteOnDeath exists and OpOnDeath reads it on a client', lb:find('api["muteOnDeath"]', 1, true) ~= nil
      and se:find('MWMP::onDeathMuted(ptr.getCellRef().getRefNum())', 1, true) ~= nil)
    package.loaded['scripts.mp.actors'] = nil
  end
  -- OT3-451: OnKnockout. A client grants it on the loaded actor; the peer forwards each
  -- knockout with its hitters, never a client.
  for _, system in ipairs({ false, true }) do
    fresh()
    package.loaded['scripts.mp.actors'] = nil
    local envK = stubs.install({ system = system })
    local granted = {}
    envK.mp.grantOnKnockout = function(o) granted[#granted + 1] = o end
    local duelist = { id = '0x1002', recordId = 'ondres nerano', contentFile = 'morrowind.esm',
      cell = { isExterior = false, name = 'Balmora, Nerano Manor' }, isValid = function() return true end }
    local drained = 0
    envK.mp.takeKnockouts = function() drained = drained + 1; return { duelist } end
    local actorsK = require('scripts.mp.actors')
    actorsK.init({ ownIdFn = function() return 7 end, netIdOf = function() return nil end, playerIdOf = function() return nil end,
      ownCellKeyFn = function() return '0,0' end })
    local okG, errG = pcall(actorsK.handlers.MP_ActorOnKnockout, { ref = duelist, cellKey = 'balmora, nerano manor' })
    local okT, errT = pcall(actorsK.knockoutTick)
    local sent = {}
    for _, c in ipairs(envK.calls.events) do if c.name == 'PeerKnockout' then sent[#sent + 1] = c.body end end
    if system then
      check('the peer forwards a knockout (ref, cell, record) and takes no grant',
        okG and okT and #granted == 0 and #sent == 1 and sent[1].ref == duelist and sent[1].cellKey == 'balmora, nerano manor'
          and sent[1].recordId == 'ondres nerano' and sent[1].vphase == nil, tostring(errT))
    else
      check('a client grants OnKnockout on the loaded actor and never drains or forwards knockouts',
        okG and okT and #granted == 1 and granted[1] == duelist and drained == 0 and #sent == 0, tostring(errG))
    end
  end
  do
    local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
    check('the peer drains knockouts every frame (OT3-451)', gl:find("tickStep('actors.knockoutTick', actors.knockoutTick)", 1, true) ~= nil)
  end
  do
    local av = io.open('./openmw/files/data/scripts/mp/avatars.lua'):read('*a')
    check('the peer forwards an avatar\'s murders with the murderer as causer (OT3-451)',
      av:find("pcall(mp.takeMurders, p.obj)", 1, true) ~= nil
      and av:find("mp.sendEvent('PeerMurder', { ref = ref, cellKey = cellKey, by = id })", 1, true) ~= nil
      and av:find("variants.originalOf(v)", 1, true) ~= nil)
    local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
    local im, ia = gl:find("tickStep('av.avatarMurderTick'", 1, true), gl:find("tickStep('actors.tick'", 1, true)
    check('murders are drained before actors.tick, so PeerMurder leaves ahead of the ActorDeath (OT3-451)',
      im ~= nil and ia ~= nil and im < ia)
  end

  -- avatars.lua: one note that throws does not drop the rest of the batch.
  stubs.install({ system = true })
  package.loaded['scripts.mp.avatars'] = nil
  local seen = {}
  local fake = { actors = {}, quests = { reportUnclassifiedScripts = function() end },
    objects = { onScriptNote = function(n) if n.bad then error('Object is not available: 0x3007abf') end; seen[#seen + 1] = n.i end },
    world = { toLocal = function(x) return x end, toNet = function(x) return x end } }
  local saved = {}
  for m, v in pairs(fake) do saved[m] = package.loaded['scripts.mp.' .. m]; package.loaded['scripts.mp.' .. m] = v end
  local ok, av = pcall(require, 'scripts.mp.avatars')
  for m in pairs(fake) do package.loaded['scripts.mp.' .. m] = saved[m] end
  check('avatars.lua loads under the stubs', ok, tostring(av))
  if ok then
    av.queueNote({ kind = 'enable', bad = true, i = 1 })
    av.queueNote({ kind = 'enable', i = 2 })
    av.queueNote({ kind = 'enable', i = 3 })
    local tok, terr = pcall(av.scriptNotesTick)
    check('a throwing note does not abort scriptNotesTick or the notes after it', tok and #seen == 2 and seen[2] == 3, tostring(terr) .. ' seen=' .. #seen)
    -- OT3-451 (review): the census report runs after the taken notes are queued, and a throw
    -- there (sendEvent) does not lose them.
    local mpmod = package.loaded['openmw.mp']
    local savedTake = mpmod.takeScriptNotes
    mpmod.takeScriptNotes = function() return { { kind = 'enable', i = 4 }, { kind = 'enable', i = 5 } } end
    fake.quests.reportScriptRuns = function() error('sendEvent: not connected') end
    seen = {}
    local logged, savedPrint = {}, _G.print
    _G.print = function(...) logged[#logged + 1] = table.concat({ ... }, ' ') end
    tok, terr = pcall(av.scriptNotesTick)
    _G.print = savedPrint
    mpmod.takeScriptNotes = savedTake
    fake.quests.reportScriptRuns = nil
    check('a throwing reportScriptRuns does not lose the frame\'s taken notes', tok and #seen == 2 and seen[1] == 4 and seen[2] == 5
      and table.concat(logged, '|'):find('[mp] entry quests.reportScriptRuns failed', 1, true) ~= nil, tostring(terr) .. ' seen=' .. #seen)
  end
  package.loaded['scripts.mp.avatars'] = nil

  local g = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  local body2 = g:match('onUpdate = function%(%)(.-)reconcile%.nextFrame%(%)') or ''
  local bare = 0
  for line in body2:gmatch('[^\n]+') do
    if line:match('^%s+[%w_.]+%(.*%)%s*$') or line:match('^%s+[%w_.]+%(.*%)%s*%-%-') then
      if not line:find('tickStep', 1, true) and not line:find('net.start', 1, true) then bare = bare + 1 end
    end
  end
  check('global.lua onUpdate runs every sub-tick through tickStep (xpcall + traceback, rate-limited log)',
    g:find('local tickStep = guard.step', 1, true) ~= nil and bare == 0, 'bare=' .. bare)
  -- The engine sandbox exposes no `debug` library (components/lua/luastate.cpp safeFunctions):
  -- run 5 died on `debug.traceback` in every frame. No mp script may touch the global.
  do
    local bad = {}
    local p = io.popen('ls ./openmw/files/data/scripts/mp/*.lua')
    for f in p:lines() do
      local h = io.open(f); local src = h:read('*a'); h:close()
      for line in src:gmatch('[^\n]+') do
        local code = line:gsub('%-%-.*$', '')
        if code:find('debug%.[%a_]') and not code:find("require%('openmw%.debug'%)") and not code:find('local debug') then bad[#bad + 1] = f:match('[^/]+$') end
      end
    end
    p:close()
    check('no mp script uses the debug library (absent in the engine sandbox)', #bad == 0, table.concat(bad, ','))
  end
end

print('OT3-296 touch controls -- touch.lua (the page bridge into self.controls)')
do
  local TM = dofile('./openmw/files/data/scripts/mp/touch.lua')
  local now, fired = 100, {}
  local T = TM.new({ now = function() return now end, activateTrigger = function(k) fired[#fired + 1] = k end })
  local function ctx(o) o = o or {}; return { allowed = o.allowed ~= false, stance = o.stance or 'none', ATTACK_ANY = 1, ATTACK_NONE = 0 } end
  local c = { movement = 0, sideMovement = 0, run = false, sneak = false, use = 0, yawChange = 0, pitchChange = 0 }
  check('stick: m:<fwd>:<side>:<run> parsed', T.command('m:0.5:-0.25:1') == true)
  T.tick(ctx(), c)
  check('...written to the controls the keys write', c.movement == 0.5 and c.sideMovement == -0.25 and c.run == true)
  check('stick values are clamped to the key range', T.command('m:7:-9:0') and T.fwd == 1 and T.side == -1)
  c.movement, c.sideMovement = 0.3, 0 -- what playercontrols wrote from the keys this frame
  check('a centred stick leaves the keys alone', T.command('m:0:0:0') and (function() T.tick(ctx(), c); return c.movement == 0.3 end)())
  T.command('m:1:0:0'); now = now + TM.STICK_TTL + 0.1; c.movement = 0
  T.tick(ctx(), c)
  check('a stick that stops being refreshed lets go', c.movement == 0 and T.fwd == 0)
  check('junk is refused', not T.command('m:nan:0:0') and not T.command('m:1:0') and not T.command('l:x:1') and not T.command('bogus') and not T.command('use:2') and not T.command(nil))
  check('inf is refused', not T.command('m:inf:0:0'))
  T.command('l:100:-20'); T.command('l:20:0')
  T.tick(ctx(), c)
  check('look: drags accumulate into one rotation change', math.abs(c.yawChange - 120 * TM.LOOK_RAD_PER_PX) < 1e-9 and math.abs(c.pitchChange + 20 * TM.LOOK_RAD_PER_PX) < 1e-9)
  T.tick(ctx(), c)
  check('...and are zeroed the next frame (the engine keeps a stale delta)', c.yawChange == 0 and c.pitchChange == 0)
  T.command('l:99999:0'); T.tick(ctx(), c)
  check('a huge drag is one bounded step', c.yawChange == TM.LOOK_MAX_STEP)
  T.tick(ctx(), c)
  c.yawChange = 0.2; T.tick(ctx(), c)
  check('no drag: another writer\'s rotation (faceTick, move360) is left alone', c.yawChange == 0.2)
  fired = {}
  for _, op in ipairs({ 'jump', 'weapon', 'spell', 'inv', 'journal' }) do T.command(op) end
  check('triggers wait for the tick', #fired == 0)
  T.tick(ctx(), c)
  check('...then run the builtin handlers the keys run', table.concat(fired, ',') == 'Jump,ToggleWeapon,ToggleSpell,Inventory,Journal', table.concat(fired, ','))
  T.command('use:1'); c.use = 0
  T.tick(ctx({ stance = 'weapon' }), c)
  check('use held with a weapon out: swing', c.use == 1)
  T.tick(ctx({ stance = 'weapon' }), c)
  check('...held is held', c.use == 1)
  T.command('use:0'); T.tick(ctx({ stance = 'weapon' }), c)
  check('...release: no attack', c.use == 0)
  T.command('use:1'); T.tick(ctx({ stance = 'spell' }), c)
  local first = c.use
  T.tick(ctx({ stance = 'spell' }), c)
  check('use with a spell ready: one frame per press (playercontrols\' rule)', first == 1 and c.use == 0)
  T.command('use:1'); T.tick(ctx({ stance = 'spell' }), c)
  check('...holding is not a second press', c.use == 0)
  T.command('use:0')
  T.command('use:1'); T.tick(ctx({ stance = 'weapon' }), c)
  T.tick(ctx({ stance = 'weapon', allowed = false }), c)
  check('a menu opening mid-swing lets go (playercontrols leaves use set in menus)', c.use == 0 and T.useHeld == false)
  T.command('m:1:0:0'); T.command('l:50:0'); T.command('jump'); fired = {}; c.movement, c.yawChange = 0, 0
  T.tick(ctx({ allowed = false }), c)
  check('not allowed (menu, controls off, downed): nothing written, nothing fired', c.movement == 0 and c.yawChange == 0 and #fired == 0)
  T.tick(ctx(), c)
  check('...and a trigger pressed in the menu does not fire after it', #fired == 0)
  T.command('sneak'); c.sneak = false; T.tick(ctx(), c)
  check('sneak is a toggle', c.sneak == true)
  T.command('sneak'); T.tick(ctx(), c)
  check('...toggled off writes false once', c.sneak == false)
  c.sneak = true; T.tick(ctx(), c)
  check('...then leaves the keys\' sneak alone', c.sneak == true)
  T.command('m:1:1:1'); T.command('sneak'); T.command('use:1')
  check('off releases everything', T.command('off') and T.fwd == 0 and T.side == 0 and not T.useHeld and not T.sneak)
  -- OT3-505: Activate and the menu as engine actions (mp.executeAction), behind its existence.
  do
    check('activate/menu are refused on an engine without the binding', not T.command('activate') and not T.command('menu'))
    local ran = {}
    local T2 = TM.new({ now = function() return now end, activateTrigger = function() end,
      executeAction = function(op) ran[#ran + 1] = op; return op ~= 'refuse' end })
    check('touch:activate and touch:menu run the engine action at once (also inside a window)',
      T2.command('activate') == true and T2.command('menu') == true and table.concat(ran, ',') == 'activate,menu')
    check('nothing else reaches executeAction', not T2.command('console') and not T2.command('quickload') and #ran == 2)
    local T3 = TM.new({ now = function() return now end, activateTrigger = function() end, executeAction = function() error('boom') end })
    check('a throwing binding is contained', T3.command('menu') == false)
    local plSrc = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
    check('player.lua hands mp.executeAction over only when the engine has it, and tells the page',
      plSrc:find('executeAction = mp.executeAction and function(op) return mp.executeAction(op) end or nil', 1, true) ~= nil
      and plSrc:find("if mp.executeAction then pcall(mp.set, 'touchActions', '1') end", 1, true) ~= nil)
  end
  -- the release allow-list and the dispatcher route touch:, and the tick sits before the send
  local pl = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  check('player.lua: touch is a page command', (pl:match('local PAGE_COMMANDS = (%b{})') or ''):find('touch = true', 1, true) ~= nil)
  check('player.lua: touch:<arg> goes to touch.lua', pl:find("cmd:match('^touch:(.*)$')", 1, true) ~= nil)
  local iT, iM = pl:find("step('touchTick', touchTick) -- OT3-296", 1, true), pl:find("step('movementTick', movementTick)", 1, true)
  check('player.lua: the touch tick runs before movementTick sends the input', iT and iM and iT < iM)
  check('player.lua: no touch while downed or in a menu', pl:find('and not downedState.isDowned()', 1, true) ~= nil and pl:find('mode == nil and not core.isWorldPaused()', 1, true) ~= nil)
end

-- OT3-314: a pickup names what it picks up, so the server credits exactly that.
print('objects.lua -- ObjectTakeRequest carries the record id and count (OT3-314)')
do
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  stubs.install({})
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return '0,0' end, noticeFn = function() end })
  local ring = { id = 'o1', recordId = 'ring_keening', count = 1, contentFile = 'morrowind.esm' }
  local b = objects.takeBody(ring, 7, 'balmora', { ref = ring })
  check('the body keeps the address and opId', b.ref == ring and b.opId == 7 and b.cellKey == 'balmora')
  check('...and names the record and the count', b.itemId == 'ring_keening' and b.n == 1, tostring(b.itemId) .. ' ' .. tostring(b.n))
  local arrows = { id = 'o2', recordId = 'iron arrow', count = 12, contentFile = 'morrowind.esm' }
  check('a stack is named with its count', objects.takeBody(arrows, 8, 'x', { ref = arrows }).n == 12)
  local odd = { id = 'o3', recordId = '' }
  local ob = objects.takeBody(odd, 9, 'x', { net = 'n1' })
  check('no record id: the old body (the server falls back to a wildcard)', ob.itemId == nil and ob.n == nil and ob.net == 'n1')
  local src = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  check('onItemActivate sends the takeBody', (src:match('local function onItemActivate%(object, actor%)(.-)\nend') or '')
    :find("objects.takeBody(object, opCounter, ck, addr)", 1, true) ~= nil)
  package.loaded['scripts.mp.objects'] = nil
end

-- OT3-600: activating a book READS it (ActionRead opens the window); only the window's Take
-- moves it. Asking the server on the activation made reading a take: the book was gone for the
-- character on the next cell load (a dropped one for everybody) though it never reached the pack.
print('objects.lua -- reading a placed book is not a take; its window\'s Take is (OT3-600)')
do
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  local env = stubs.install({})
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  ty.Item.isCarriable = function() return true end
  ty.Book = { objectIsInstance = function(o) return o.book == true end }
  ty.Miscellaneous = { objectIsInstance = function(o) return o.book ~= true end }
  local pack = {}
  local removed = {}
  ty.Actor.inventory = function()
    return {
      getAll = function() return pack end,
      find = function(_, rec)
        for _, it in ipairs(pack) do
          if it.recordId == rec then
            return { count = it.count, remove = function(_, n) removed[#removed + 1] = rec .. 'x' .. n; it.count = it.count - n end }
          end
        end
      end,
    }
  end
  local handlers = {}
  package.loaded['openmw.interfaces'].Activation = { addHandlerForType = function(t, fn) handlers[#handlers + 1] = fn end }
  local objects = require('scripts.mp.objects')
  local me = { id = 'me' }
  objects.init({ playerFn = function() return me end, ownIdFn = function() return 1 end,
    ownCellKeyFn = function() return 'seyda neen, census and excise warehouse' end, noticeFn = function() end })
  check('the pickup veto is armed', #handlers > 0)
  local activate = handlers[1]
  local function takes()
    local out = {}
    for _, e in ipairs(env.calls.events) do if e.name == 'ObjectTakeRequest' then out[#out + 1] = e.body end end
    return out
  end
  local function mk(id, rec, book)
    local o = { id = id, recordId = rec, count = 1, contentFile = 'morrowind.esm', book = book }
    o.isValid = function() return true end
    return o
  end

  -- an ordinary item is still a request, held until the answer
  local bucket = mk('b1', 'misc_com_bucket_01', false)
  check('a misc item: the native take is held', activate(bucket, me) == false)
  check('...and asked for', #takes() == 1 and takes()[1].itemId == 'misc_com_bucket_01')

  -- a book: read natively, nothing asked
  local log = mk('k1', 'bk_warehouse_log', true)
  check('a book: the activation runs natively (the read window)', activate(log, me) == nil)
  check('...and reading asks the server for nothing', #takes() == 1)
  objects.pollBookReads(1)
  check('still open, still in the world: nothing asked', #takes() == 1)
  -- closed without taking, long after: the watch lets go and never asks
  objects.pollBookReads(1 + 601)
  log.count = 0
  pack = { { recordId = 'bk_warehouse_log', count = 1 } }
  objects.pollBookReads(700)
  check('a read put down and forgotten is never reported as a take', #takes() == 1)

  -- the window's Take: the book left the world and our pack holds one more
  pack = {}
  local log2 = mk('k2', 'bk_warehouse_log', true)
  activate(log2, me)
  log2.count = 0
  pack = { { recordId = 'bk_warehouse_log', count = 1 } }
  objects.pollBookReads(2)
  local t = takes()
  check('the Take is asked for once the book is in the pack', #t == 2 and t[2].ref == log2
    and t[2].itemId == 'bk_warehouse_log' and t[2].n == 1 and t[2].cellKey == 'seyda neen, census and excise warehouse')
  objects.pollBookReads(3)
  check('...once', #takes() == 2)
  -- the server agrees: the read window is NOT reopened (no second activation is run)
  objects.handlers.MP_ObjectTakeResult({ opId = t[2].opId, ok = true })
  check('granted: nothing removed', #removed == 0)

  -- the server refuses: the native copy leaves the pack again
  local log3 = mk('k3', 'bk_warehouse_log', true)
  activate(log3, me)
  log3.isValid = function() return false end
  pack = { { recordId = 'bk_warehouse_log', count = 2 } }
  objects.pollBookReads(4)
  local t3 = takes()[3]
  check('a second copy taken (one already held) is still seen', t3 ~= nil and t3.n == 1)
  objects.handlers.MP_ObjectTakeResult({ opId = t3 and t3.opId, ok = false, reason = 'gone' })
  check('refused: the copy is removed from the pack', removed[1] == 'bk_warehouse_logx1', tostring(removed[1]))

  -- gone from the world with no gain: someone else's take, nothing to report
  local log4 = mk('k4', 'bk_warehouse_log', true)
  activate(log4, me)
  log4.count = 0
  objects.pollBookReads(5)
  check('gone with no gain in the pack: not ours, nothing asked', #takes() == 3)

  local src = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  check('the tick polls the open books', src:find("guard.step('objects.bookReads', function() objects.pollBookReads(now) end)", 1, true) ~= nil)
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check("takeref '*' skips books", gl:find("arg == '*' and not isBook and", 1, true) ~= nil)
  package.loaded['scripts.mp.objects'] = nil
end

-- OT3-314: a completed barter is reported once, at the close, with the player's side whole.
print('objects.lua -- BarterDone at the close of a Barter window (OT3-314)')
do
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  local env = stubs.install({})
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local objects = require('scripts.mp.objects')
  local me = { id = 'me' }
  objects.init({ playerFn = function() return me end, ownCellKeyFn = function() return '0,0' end, noticeFn = function() end })
  local b = objects.barterBody({ gold_001 = 500, iron_dagger = 1 }, { gold_001 = 300, silver_longsword = 1 })
  check('barterBody: bought and sold items, the player gold delta',
    b and #b.got == 1 and b.got[1].id == 'silver_longsword' and b.got[1].n == 1 and #b.gave == 1
    and b.gave[1].id == 'iron_dagger' and b.gold == -200)
  check('barterBody: nothing moved -> no report', objects.barterBody({ gold_001 = 5 }, { gold_001 = 5 }) == nil)
  local big = {}
  for i = 1, 40 do big['i' .. i] = 1 end
  check('barterBody: each side is capped', #objects.barterBody({}, big).got == 32)
  local merchant = { id = 'm1', recordId = 'arrille', contentFile = 'morrowind.esm', isValid = function() return true end }
  local function sent(name)
    local out = {}
    for _, e in ipairs(env.calls.events) do if e.name == name then out[#out + 1] = e.body end end
    return out
  end
  env.setInventory({ { recordId = 'gold_001', count = 100 } })
  objects.onBarterOpen(merchant, 'Barter')
  objects.onBarterOpen(merchant, 'Training') -- a service window from the same dialogue
  env.setInventory({ { recordId = 'gold_001', count = 40 }, { recordId = 'p_restore_health_b', count = 2 } })
  objects.onBarterClose()
  local done = sent('BarterDone')
  check('one BarterDone, addressed to the merchant, from the pack the barter opened with',
    #done == 1 and done[1].ref == merchant and done[1].gold == -60 and done[1].got[1].id == 'p_restore_health_b'
    and done[1].got[1].n == 2 and done[1].cellKey == '0,0')
  objects.onBarterClose()
  check('...and only once', #sent('BarterDone') == 1)
  objects.onBarterOpen(merchant, 'Container') -- pickpocketing: the container path reports it
  env.setInventory({ { recordId = 'gold_001', count = 40 }, { recordId = 'ring', count = 1 } })
  objects.onBarterClose()
  check('a non-Barter window sends no BarterDone', #sent('BarterDone') == 1)
  local pls = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('player.lua tells the global which window opened; global passes it on',
    pls:find("core.sendGlobalEvent('mpBarterOpen', { merchant = data.arg, mode = data.newMode })", 1, true) ~= nil
    and gl:find('objects.onBarterOpen(data.merchant, data.mode)', 1, true) ~= nil)
  package.loaded['scripts.mp.objects'] = nil
end

-- OT3-314: a script's AddItem on the player says where the item came from (ItemGain).
print('objects.lua -- ItemGain for script grants to the player (OT3-314)')
do
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  local env = stubs.install({})
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local me = { id = 'me', isValid = function() return true end }
  ty.Player.objectIsInstance = function(o) return o == me end
  local objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return me end, ownCellKeyFn = function() return '0,0' end, noticeFn = function() end })
  local function gains()
    local out = {}
    for _, e in ipairs(env.calls.events) do if e.name == 'ItemGain' then out[#out + 1] = e.body end end
    return out
  end
  objects.setUiMode('Dialogue', { recordId = 'caius cosades' })
  objects.onItemTransferred(me, 'gold_001', 200, true, true)
  objects.onItemTransferred(me, 'bk_a1_1_caiuspackage', 1, true, true)
  objects.onItemTransferred(me, 'iron_dagger', 1, true, false) -- the engine's own move: not a grant
  objects.onItemTransferred(me, 'misc_key', 1, true, true)
  objects.onItemTransferred(me, 'misc_key', 1, false, true) -- undone in the same frame
  objects.flushScriptItemOps(0)
  check('nothing before the frame delay', #gains() == 0)
  objects.flushScriptItemOps(math.huge)
  local g = gains()
  local byId = {}
  for _, e in ipairs(g[1] and g[1].items or {}) do byId[e.id] = e end
  check('one ItemGain with the netted script grants', #g == 1 and byId.gold_001 and byId.gold_001.n == 200
    and byId.bk_a1_1_caiuspackage and byId.iron_dagger == nil and byId.misc_key == nil)
  check('...named as the dialogue result of the speaker', byId.gold_001 and byId.gold_001.why == 'script'
    and byId.gold_001.script == '@dialogue:caius cosades')
  objects.setUiMode(nil, nil)
  objects.onItemTransferred(me, 'ring', 1, true, true, 'GiveRingScript')
  objects.flushScriptItemOps(math.huge)
  g = gains()
  check('an engine-passed script id is used as is', #g == 2 and g[2].items[1].script == 'GiveRingScript')
  for i = 1, 20 do objects.onItemTransferred(me, 'it' .. i, 1, true, true) end
  objects.flushScriptItemOps(math.huge)
  check('an ItemGain is capped at 16 entries', #gains() == 3 and #gains()[3].items == 16)
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('PlayerInventory says this client reports item sources (isrc)', gl:find('isrc = 1 })', 1, true) ~= nil)
  check('the hook forwards an engine script id', gl:find('objects.onItemTransferred, container, recordId, count, added, script, scriptId)', 1, true) ~= nil)
  local pls = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  check('player.lua tells the global its window', pls:find("core.sendGlobalEvent('mpItemSourceMode', { mode = data.newMode, arg = data.arg })", 1, true) ~= nil
    and gl:find('objects.setUiMode(data and data.mode, data and data.arg)', 1, true) ~= nil)
  -- The peer never reports its dummy's pack.
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  env = stubs.install({ system = true })
  ty = package.loaded['openmw.types']
  ty.Weapon = { TYPE = { Arrow = 12, Bolt = 13, MarksmanThrown = 11 } }
  ty.Player.objectIsInstance = function(o) return o == me end
  objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return me end, ownCellKeyFn = function() return '0,0' end, noticeFn = function() end })
  objects.onItemTransferred(me, 'gold_001', 5, true, true)
  objects.flushScriptItemOps(math.huge)
  local any = false
  for _, e in ipairs(env.calls.events) do if e.name == 'ItemGain' then any = true end end
  check('the sim peer sends no ItemGain', not any)
  package.loaded['scripts.mp.objects'] = nil
end

-- OT3-314: a harvest and a brew say where the item came from (ItemGain why=harvest/alchemy).
print('objects.lua -- ItemGain for harvests and brews (OT3-314)')
do
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  local env = stubs.install({})
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local me = { id = 'me', isValid = function() return true end }
  ty.Player.objectIsInstance = function(o) return o == me end
  local plant = { id = 'p1', recordId = 'flora_marshmerrow_01', isValid = function() return true end, organic = true }
  local chest = { id = 'c1', recordId = 'chest_small', isValid = function() return true end, organic = false }
  ty.Container = { objectIsInstance = function(o) return o == plant or o == chest end,
    record = function(o) return { isOrganic = o.organic } end }
  local objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return me end, ownCellKeyFn = function() return '0,0' end, noticeFn = function() end })
  local function gains()
    local out = {}
    for _, e in ipairs(env.calls.events) do if e.name == 'ItemGain' then out[#out + 1] = e.body end end
    return out
  end
  -- ActionHarvest: pack add, then the plant's remove, same frame, no window.
  objects.onItemTransferred(me, 'ingred_marshmerrow_01', 2, true, false)
  objects.onItemTransferred(plant, 'ingred_marshmerrow_01', 2, false, false)
  -- A chest's engine move with no window is not a harvest.
  objects.onItemTransferred(me, 'iron_dagger', 1, true, false)
  objects.onItemTransferred(chest, 'iron_dagger', 1, false, false)
  objects.flushScriptItemOps(math.huge)
  local g = gains()
  check('a harvest is one ItemGain why=harvest; a chest move is not', #g == 1 and #g[1].items == 1
    and g[1].items[1].id == 'ingred_marshmerrow_01' and g[1].items[1].n == 2 and g[1].items[1].why == 'harvest')
  objects.onItemTransferred(me, 'ingred_marshmerrow_01', 1, true, false) -- a pickup: no plant half
  objects.flushScriptItemOps(math.huge)
  objects.onItemTransferred(plant, 'ingred_marshmerrow_01', 1, false, false) -- a later frame
  objects.flushScriptItemOps(math.huge)
  check('an unmatched pack add, or a plant half a frame late, says nothing', #gains() == 1)
  objects.setUiMode('Alchemy', nil)
  objects.onItemTransferred(me, 'ingred_marshmerrow_01', 1, false, false) -- the ingredient used
  objects.onItemTransferred(me, 'p_restore_health_c', 1, true, false)
  objects.flushScriptItemOps(math.huge)
  g = gains()
  check('a brew in the Alchemy window is why=alchemy', #g == 2 and #g[2].items == 1
    and g[2].items[1].id == 'p_restore_health_c' and g[2].items[1].why == 'alchemy')
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('the hook forwards every transaction while Joined (objects.lua filters)',
    gl:find("if net.state == 'Joined' then\n                local ok, err = pcall(objects.onItemTransferred", 1, true) ~= nil)
  package.loaded['scripts.mp.objects'] = nil
end

-- OT3-307: what a world script shows or plays on the sim peer reaches the players.
print('OT3-307 world-script poses, sounds and messages')
do
  local S = './openmw/apps/openmw/'
  local function src(f) return io.open(S .. f):read('*a') end
  local hp, pp, lb = src('mwmp/puppets.hpp'), src('mwmp/puppets.cpp'), src('mwmp/luabindings.cpp')
  local te, se, ic = src('mwscript/transformationextensions.cpp'), src('mwscript/soundextensions.cpp'), src('mwscript/interpretercontext.cpp')
  local wsr = pp:match('bool worldScriptRunning%(%)(.-)\n    }') or ''
  check('only the sim peer running a WORLD-class script notes (never a both-class one, a dialogue result or an empty table)',
    wsr:find('if (!isSimPeer())', 1, true) ~= nil and wsr:find("script[0] == '@'", 1, true) ~= nil
    and wsr:find('return scriptClassOf(script) == ScriptClass::World;', 1, true) ~= nil
    and hp:find('bool notesWorldEffect(const MWWorld::Ptr& target);', 1, true) ~= nil)
  check('a pose / loop sound is one pending note per ref (the latest), after the script and causer are stamped',
    pp:find('if (note.mKind == "pose" || note.mKind == "soundloop")', 1, true) ~= nil
    and pp:find('note.mBy = currentCauser();\n        // OT3-307', 1, true) ~= nil)
  check('ScriptNote carries the pose angles and the pitch, appended after every positional field',
    hp:find('float mRotX = 0.f; // pose\n        float mRotY = 0.f; // pose\n        float mPitch = 1.f; // sound*\n    };', 1, true) ~= nil)
  check('takeScriptNotes hands Lua the volume, pitch and the x / y angles',
    lb:find('e["pitch"] = n.mPitch;', 1, true) ~= nil and lb:find('e["rotX"] = n.mRotX;', 1, true) ~= nil)
  local rot = te:match('class OpRotate : public(.-)\n        };') or ''
  check('Rotate (bardoor) notes its pose; SetAngle, SetPos, SetAtStart, Move and MoveWorld too',
    rot:find('notePose(ptr, moveEffectCell(ptr));', 1, true) ~= nil
    and select(2, te:gsub('notePose%(moved, effectCell%); // OT3%-307', '')) == 4
    and select(2, te:gsub('notePose%(ptr, moveEffectCell%(ptr%)%)', '')) == 2)
  check('a pose skips actors and a move into another cell',
    te:find('|| ptr.getClass().isActor()', 1, true) ~= nil and te:find('MWMP::cellKeyOf(*ptr.getCell()) != cellKeyBefore', 1, true) ~= nil)
  check('PlaySound3D / loops / StopSound / 2D PlaySound are noted',
    select(2, se:gsub('noteSound3D%(TLoop %? "soundloop" : "sound3d"', '')) == 2 and se:find('noteSound3D("soundstop"', 1, true) ~= nil
    and select(2, se:gsub('noteSound2D%(sound, ', '')) == 2)
  check('a world script MessageBox without buttons is noted with its text',
    ic:find('if (MWMP::worldScriptRunning())', 1, true) ~= nil and ic:find('note.mCellName = std::string(message);', 1, true) ~= nil)
  check('scriptfx.lua is packaged', io.open('./openmw/files/data/CMakeLists.txt'):read('*a'):find('scripts/mp/scriptfx.lua', 1, true) ~= nil)
  local av = io.open('./openmw/files/data/scripts/mp/avatars.lua'):read('*a')
  check('the note poller settles poses before the meter and routes the fx kinds',
    av:find('if not (fx and fx.take(n, now)) then queueNote(n) end', 1, true) ~= nil
    and av:find('objects.scriptfx.onNote(n) -- OT3-307', 1, true) ~= nil and av:find('if fx then fx.flushPoses(now) end', 1, true) ~= nil)
  local pl = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  check('the player script shows a script message', pl:find('MP_ScriptMessage = function(data)', 1, true) ~= nil)

  -- Behaviour: the peer side.
  fresh()
  package.loaded['scripts.mp.scriptfx'] = nil
  local env = stubs.install({ system = true })
  local fx = require('scripts.mp.scriptfx')
  local sent = {}
  fx.init({
    send = function(name, body) sent[#sent + 1] = { name = name, body = body } end,
    sendAddressed = function(name, obj, body) body.ref = obj; sent[#sent + 1] = { name = name, body = body }; return true end,
  })
  local gate = { id = 'gate1', recordId = 'active_com_bar_door', isValid = function() return true end }
  local now = 100
  for i = 1, 30 do -- a one-second Rotate x, 110: a pose a frame
    fx.take({ kind = 'pose', ref = gate, cellKey = 'balmora, clagius clanler: outfitter', x = 1, y = 2, z = 3, rotX = i * 0.064, rotY = 0, rotZ = 1.5, script = 'bardoor' }, now)
    fx.flushPoses(now)
    now = now + 1 / 30
  end
  check('a pose a frame sends nothing while the gate is still turning', #sent == 0, tostring(#sent))
  fx.flushPoses(now + 0.31)
  check('...and ONE ObjectPose once it has stood still, with all three angles',
    #sent == 1 and sent[1].name == 'ObjectPose' and sent[1].body.ref == gate and math.abs(sent[1].body.rotX - 1.92) < 1e-6
    and sent[1].body.rotZ == 1.5 and sent[1].body.x == 1 and sent[1].body.cellKey == 'balmora, clagius clanler: outfitter')
  fx.flushPoses(now + 5)
  check('...once', #sent == 1)
  check('a pose is consumed before the meter', fx.take({ kind = 'pose', ref = gate, cellKey = 'x', x = 0 }, now) == true)
  sent = {}
  fx.flushPoses(now + 1); sent = {} -- the gate's pose above
  local wheel = { id = 'wheel1', isValid = function() return true end }
  local t0 = 500
  for i = 0, 89 do -- three seconds of a wheel that never stops
    fx.take({ kind = 'pose', ref = wheel, cellKey = 'x', x = 0, y = 0, z = 0, rotX = 0, rotY = 0, rotZ = i * 0.05 }, t0 + i / 30)
    fx.flushPoses(t0 + i / 30)
  end
  check('an object that never rests still goes out, once per POSE_MAX_WAIT_S (not a frame)',
    #sent == 1 and sent[1].name == 'ObjectPose' and sent[1].body.ref == wheel, tostring(#sent))
  fx.flushPoses(t0 + 10)
  sent = {}
  local lava = { id = 'lava1', isValid = function() return true end }
  local loop = { kind = 'soundloop', ref = lava, cellKey = 'x', recordId = 'lava layer', value = 1, pitch = 1 }
  check('a first loop note is queued', fx.take(loop, 200) == false)
  check('the same loop within the refresh window is dropped', fx.take(loop, 210) == true)
  check('...and goes out again after it', fx.take(loop, 231) == false)
  fx.onNote(loop)
  check('a loop becomes ScriptSound mode=loop on the object', sent[1].name == 'ScriptSound' and sent[1].body.mode == 'loop'
    and sent[1].body.sound == 'lava layer' and sent[1].body.ref == lava and sent[1].body.cellKey == 'x')
  fx.onNote({ kind = 'sound3d', ref = gate, cellKey = 'x', recordId = 'Door Creaky Open', value = 9, pitch = 0, by = 4, script = 'bardoor' })
  check('a one-shot carries the causer and clamps volume / pitch', sent[2].body.mode == 'once' and sent[2].body.by == 4
    and sent[2].body.volume == 4 and sent[2].body.pitch == 0.1)
  fx.onNote({ kind = 'sound2d', recordId = 'Dwemer Door Open', value = 1, pitch = 1, by = 4 })
  check('a 2D sound has no object and names the causer', sent[3].body.mode == '2d' and sent[3].body.ref == nil and sent[3].body.by == 4)
  fx.onNote({ kind = 'messagebox', cellName = 'This door is blocked.', by = 4, cellKey = 'x', script = 'blockeddoor' })
  check('a message becomes ScriptMessage for the causer', sent[4].name == 'ScriptMessage' and sent[4].body.text == 'This door is blocked.'
    and sent[4].body.by == 4)
  check('a note with nothing to say sends nothing', fx.onNote({ kind = 'messagebox', cellName = '' }) == false
    and fx.onNote({ kind = 'sound3d', ref = gate, recordId = 'x' }) == false and #sent == 4)

  -- Behaviour: the client side.
  fresh()
  package.loaded['scripts.mp.scriptfx'] = nil
  env = stubs.install({ system = false })
  local ops = {}
  local util = package.loaded['openmw.util']
  util.transform = {
    rotateX = function(a) return { 'X', a } end, rotateY = function(a) return { 'Y', a } end, rotateZ = function(a) return { 'Z', a } end,
  }
  local mt = { __mul = function(a, b) return setmetatable({ a, b }, getmetatable(a)) end }
  for _, k in ipairs({ 'rotateX', 'rotateY', 'rotateZ' }) do
    local f = util.transform[k]
    util.transform[k] = function(a) return setmetatable(f(a), mt) end
  end
  env.core.sound = {
    playSound3d = function(id, obj, o) ops[#ops + 1] = { 'play', id, obj, o } end,
    stopSound3d = function(id, obj) ops[#ops + 1] = { 'stop', id, obj } end,
    isSoundPlaying = function() return false end,
  }
  fx = require('scripts.mp.scriptfx')
  local me = { id = 'player', sendEvent = function(_, name, d) ops[#ops + 1] = { 'event', name, d } end }
  local teleports = {}
  fx.init({
    resolveBody = function(d) return d.ref end, cellArgFor = function(c) return c end, playerFn = function() return me end,
    teleport = function(obj, cell, pos, _, o) teleports[#teleports + 1] = { obj = obj, cell = cell, pos = pos, rot = o.rotation } end,
  })
  fx.handlers.MP_ObjectPose({ ref = gate, cellKey = 'balmora, x', x = 1, y = 2, z = 3, rotX = 1.92, rotY = 0, rotZ = 1.5 })
  local t = teleports[1]
  check('a client snaps its copy of the gate to the pose, angles composed X then Y then Z',
    t and t.obj == gate and t.cell == 'balmora, x' and t.pos.x == 1 and t.pos.z == 3
    and t.rot[1][1][1] == 'X' and t.rot[1][1][2] == 1.92 and t.rot[1][2][1] == 'Y' and t.rot[2][1] == 'Z' and t.rot[2][2] == 1.5)
  fx.handlers.MP_ObjectPose({ ref = gate, x = 'bad' })
  check('a malformed pose is ignored', #teleports == 1)
  fx.handlers.MP_ScriptSound({ ref = gate, mode = 'once', sound = 'Door Creaky Open', volume = 1, pitch = 1 })
  fx.handlers.MP_ScriptSound({ ref = lava, mode = 'loop', sound = 'lava layer' })
  fx.handlers.MP_ScriptSound({ ref = lava, mode = 'stop', sound = 'lava layer' })
  fx.handlers.MP_ScriptSound({ mode = '2d', sound = 'Dwemer Door Open' })
  check('sounds play on the object (once, loop), stop, and a 2D one on the player',
    ops[1][1] == 'play' and ops[1][3] == gate and not ops[1][4].loop and ops[2][4].loop == true and ops[3][1] == 'stop'
    and ops[4][1] == 'play' and ops[4][3] == me)
  fx.handlers.MP_ScriptMessage({ text = 'This door is blocked.' })
  check('a message is handed to the player script', ops[5][1] == 'event' and ops[5][2] == 'MP_ScriptMessage' and ops[5][3].text == 'This door is blocked.')
  -- The composition with real numbers: osg::Quat as the engine has it (Quat(angle, axis), its
  -- operator* and rotation of a vector), the Lua product as utilpackage.cpp defines it (a * b =
  -- TransformQ{ b.mQ * a.mQ }), against Misc::Convert::makeOsgQuat, and back through
  -- Misc::toEulerAnglesZYX (what teleport stores for a non-actor): the client keeps the peer's angles.
  do
    local function Q(a, x, y, z) local s = math.sin(a / 2); return { x * s, y * s, z * s, math.cos(a / 2) } end
    local function qmul(l, r)
      return { r[4]*l[1] + r[1]*l[4] + r[2]*l[3] - r[3]*l[2], r[4]*l[2] - r[1]*l[3] + r[2]*l[4] + r[3]*l[1],
               r[4]*l[3] + r[1]*l[2] - r[2]*l[1] + r[3]*l[4], r[4]*l[4] - r[1]*l[1] - r[2]*l[2] - r[3]*l[3] }
    end
    local function cross(a, b) return { a[2]*b[3] - a[3]*b[2], a[3]*b[1] - a[1]*b[3], a[1]*b[2] - a[2]*b[1] } end
    local function qv(q, v)
      local u = { q[1], q[2], q[3] }; local uv = cross(u, v); local uuv = cross(u, uv)
      return { v[1] + 2*q[4]*uv[1] + 2*uuv[1], v[2] + 2*q[4]*uv[2] + 2*uuv[2], v[3] + 2*q[4]*uv[3] + 2*uuv[3] }
    end
    local function unit(v) local l = math.sqrt(v[1]^2 + v[2]^2 + v[3]^2); return { v[1]/l, v[2]/l, v[3]/l } end
    local function eulerZYX(q)
      local f, u = unit(qv(q, { 0, 1, 0 })), unit(qv(q, { 0, 0, 1 }))
      local y = -math.asin(u[1]); local x = math.atan2(u[2], u[3])
      local fz = qv(qmul(Q(x, 1, 0, 0), Q(y, 0, 1, 0)), f)
      return x, y, math.atan2(fz[1], fz[2])
    end
    local qmt = {}
    qmt.__mul = function(a, b) return setmetatable({ q = qmul(b.q, a.q) }, qmt) end
    util.transform = {
      rotateX = function(a) return setmetatable({ q = Q(a, -1, 0, 0) }, qmt) end,
      rotateY = function(a) return setmetatable({ q = Q(a, 0, -1, 0) }, qmt) end,
      rotateZ = function(a) return setmetatable({ q = Q(a, 0, 0, -1) }, qmt) end,
    }
    local worst, back = 0, 0
    for _, t in ipairs({ { 0, 0, 1.5 }, { 1.92, 0, 1.5708 }, { 0.3, -0.7, 2.9 }, { -2.5, 1.2, -0.4 }, { 3.0, 0.1, -3.0 } }) do
      local lq = fx.rotationOf(t[1], t[2], t[3]).q
      local eq = qmul(qmul(Q(t[3], 0, 0, -1), Q(t[2], 0, -1, 0)), Q(t[1], -1, 0, 0))
      for i = 1, 4 do worst = math.max(worst, math.abs(lq[i] - eq[i])) end
      local x, y, z = eulerZYX(lq)
      back = math.max(back, math.abs(x - t[1]), math.abs(y - t[2]), math.abs(z - t[3]))
    end
    check('rotationOf is makeOsgQuat for known angle triples, and teleport keeps the same three angles',
      worst < 1e-9 and back < 1e-6, string.format('quat %.2g, angles %.2g', worst, back))
  end
  package.loaded['scripts.mp.scriptfx'] = nil
end

print('OT3-451 script disposition: a client-class script\'s Set/ModDisposition outside dialogue is our modifier')
do
  fresh()
  package.loaded['scripts.mp.actors'] = nil
  package.loaded['scripts.mp.quests'] = { isTalkingTo = function() return false end }
  local env = stubs.install({})
  local me = { id = 'player', isValid = function() return true end }
  env.world.players = { me }
  local engine = {}
  env.types.NPC.getBaseDisposition = function(o) return engine[o.id] end
  env.types.NPC.setBaseDisposition = function(o, _, v) engine[o.id] = v end
  local actors = require('scripts.mp.actors')
  actors.init({ ownIdFn = function() return 7 end, netIdOf = function() return nil end, playerIdOf = function() return nil end })
  local npc = { id = 'huleeya', contentFile = 'morrowind.esm', isValid = function() return true end,
    cell = { isExterior = false, name = 'Vivec, Black Shalk Cornerclub' } }
  local function sent()
    local out = {}
    for _, c in ipairs(env.calls.events) do if c.name == 'ScriptDisposition' then out[#out + 1] = c.body end end
    return out
  end
  actors.handlers.MP_ActorDisposition({ ref = npc, cellKey = 'vivec, black shalk cornerclub', disposition = 40 })
  -- HuleeyaFollow: ModDisposition 10 on our copy (the engine applied it: 50).
  engine[npc.id] = 50
  actors.noteScriptDisposition({ kind = 'disposition', ref = npc, cellKey = 'vivec, black shalk cornerclub',
    recordId = 'mod', value = 10, before = 40, script = 'HuleeyaFollow' })
  local s1 = sent()
  check('a script ModDisposition becomes our modifier and goes to the server',
    #s1 == 1 and s1[1].mod == 10 and s1[1].ref == npc and s1[1].script == 'HuleeyaFollow', #s1 == 1 and tostring(s1[1].mod) or 'nothing sent')
  actors.handlers.MP_ActorDisposition({ ref = npc, cellKey = 'vivec, black shalk cornerclub', disposition = 40 })
  check("the holder's next shared base no longer overwrites it", engine[npc.id] == 50, 'engine=' .. tostring(engine[npc.id]))
  -- A broadcast rewrote the engine value before the note was handled: the note's own numbers win.
  engine[npc.id] = 40
  actors.noteScriptDisposition({ kind = 'disposition', ref = npc, cellKey = 'vivec, black shalk cornerclub',
    recordId = 'set', value = 90, before = 50, script = 'vivecArenaScript' })
  check('a SetDisposition is our modifier against the shared base (90 - 40)', sent()[2] and sent()[2].mod == 50 and engine[npc.id] == 90,
    'engine=' .. tostring(engine[npc.id]))
  actors.noteScriptDisposition({ kind = 'disposition', ref = npc, recordId = 'nonsense', value = 1, before = 1 })
  actors.noteScriptDisposition({ kind = 'disposition', ref = npc, recordId = 'mod' })
  check('a malformed note sends nothing', #sent() == 2)
  local av = io.open('./openmw/files/data/scripts/mp/avatars.lua'):read('*a')
  check('avatars.lua routes the disposition note to actors.noteScriptDisposition',
    av:find("elseif n.kind == 'disposition' then\n            actors.noteScriptDisposition(n)", 1, true) ~= nil)
  stubs.install({ system = true })
  package.loaded['scripts.mp.actors'] = nil
  local peerActors = require('scripts.mp.actors')
  peerActors.init({ ownIdFn = function() return 7 end, netIdOf = function() return nil end, playerIdOf = function() return nil end })
  peerActors.noteScriptDisposition({ kind = 'disposition', ref = npc, recordId = 'mod', value = 5, before = 40 })
  check('the peer never sends one', #sent() == 2)
end

print('OT3-278 personal disposition: the holder broadcasts the shared base, each client keeps its own modifier')
do
  fresh()
  package.loaded['scripts.mp.actors'] = nil
  package.loaded['scripts.mp.quests'] = { isTalkingTo = function() return false end }
  local env = stubs.install({})
  local me = { id = 'player', isValid = function() return true end }
  env.world.players = { me }
  local engine = {} -- obj.id -> the one disposition value the engine keeps per NPC
  env.types.NPC.getBaseDisposition = function(o) return engine[o.id] end
  env.types.NPC.setBaseDisposition = function(o, _, v) engine[o.id] = v end
  local actors = require('scripts.mp.actors')
  actors.init({ ownIdFn = function() return 7 end, netIdOf = function() return nil end, playerIdOf = function() return nil end })
  local cell = { isExterior = true, gridX = 0, gridY = 0 }
  local npc = { id = 'merchant', contentFile = 'morrowind.esm', isValid = function() return true end, cell = cell }
  engine[npc.id] = 40
  local function sent()
    for i = #env.calls.events, 1, -1 do
      local c = env.calls.events[i]
      if c.name == 'ActorDisposition' then return c.body end
    end
  end
  -- A bribes: the conversation ends at 80 on A's engine.
  engine[npc.id] = 80
  actors.noteDisposition(npc, 80, nil, 40) -- no base heard yet: the conversation began at 40
  local b = sent()
  check('the talker sends its modifier over the shared base with the absolute value',
    b and b.mod == 40 and b.disposition == 80, b and ('mod=' .. tostring(b.mod)) or 'nothing sent')
  -- B enters the cell: the holder re-sends the shared base 40 to the whole room.
  actors.handlers.MP_ActorDisposition({ ref = npc, cellKey = '0,0', disposition = 40 })
  check("B's arrival (the holder's re-broadcast of the base) leaves A's bribe standing", engine[npc.id] == 80, 'engine=' .. tostring(engine[npc.id]))
  -- A world script raises the shared base by 5: A keeps the bribe on top of it.
  actors.handlers.MP_ActorDisposition({ ref = npc, cellKey = '0,0', disposition = 45 })
  check('a change to the shared base moves under the modifier', engine[npc.id] == 85, 'engine=' .. tostring(engine[npc.id]))
  -- Taunt relay from another talker (ai only): the disposition is untouched.
  actors.handlers.MP_ActorDisposition({ ref = npc, cellKey = '0,0', ai = { fight = 90 } })
  check("another player's taunt (ai only) does not touch our disposition", engine[npc.id] == 85)
  -- Relog: a fresh session; the server replays our modifier on entry.
  actors.reset()
  actors.handlers.MP_ActorDisposition({ ref = npc, cellKey = '0,0', disposition = 80, own = 80, personal = 40 })
  check('the replayed modifier lands on the shared base (relog)', engine[npc.id] == 85, 'engine=' .. tostring(engine[npc.id]))
  -- An older record (absolute only): turned into a modifier against the base we know.
  actors.handlers.MP_ActorDisposition({ ref = npc, cellKey = '0,0', disposition = 60, own = 60 })
  actors.handlers.MP_ActorDisposition({ ref = npc, cellKey = '0,0', disposition = 45 })
  check('an absolute-only replay becomes a modifier that survives the next base', engine[npc.id] == 60, 'engine=' .. tostring(engine[npc.id]))
  -- The holder's own broadcast is the base without its modifier (a degraded browser holder).
  check('sharedDispositionOf strips our own modifier', actors.sharedDispositionOf(npc) == 45)
  -- The holder side: modifiers per avatar are kept apart and never written into the NPC.
  actors.handlers.MP_ActorDisposition({ ref = npc, cellKey = '0,0', personalFor = 3, personal = 40 })
  actors.handlers.MP_ActorDisposition({ ref = npc, cellKey = '0,0', personalFor = 4, personal = -10 })
  check('the holder keeps one modifier per avatar and does not write them into the NPC',
    actors.dispositionToward(npc, 3) == 85 and actors.dispositionToward(npc, 4) == 35
    and actors.dispositionToward(npc, 5) == 45 and engine[npc.id] == 60)
  -- OT3-505: combat memory (FriendHit / Attacked / Alarmed) rides the holder's beat as `cm`.
  do
    local mpPkg = package.loaded['openmw.mp']
    local oldGet, oldSet = rawget(mpPkg, 'combatMemory'), rawget(mpPkg, 'setCombatMemory')
    local applied
    rawset(mpPkg, 'combatMemory', function() return { fh = 9, att = true, al = false } end)
    rawset(mpPkg, 'setCombatMemory', function(o, t) applied = { o = o, t = t } end)
    local cm = actors.combatMemory(npc)
    check('combatMemory reads the engine flags, friendly hits bounded to 4',
      cm and cm.fh == 4 and cm.att == true and cm.al == false)
    actors.handlers.MP_ActorDisposition({ ref = npc, cellKey = '0,0', disposition = 45, cm = { fh = 2.7, att = 1, al = true } })
    check("a holder's cm lands on our copy through mp.setCombatMemory (integers and booleans only)",
      applied and applied.o == npc and applied.t.fh == 2 and applied.t.att == false and applied.t.al == true)
    applied = nil
    actors.handlers.MP_ActorDisposition({ ref = npc, cellKey = '0,0', disposition = 45 })
    check('a beat without cm writes nothing', applied == nil)
    rawset(mpPkg, 'combatMemory', false)
    rawset(mpPkg, 'setCombatMemory', false)
    check('an engine without the bindings: nothing read, nothing applied, no error',
      actors.combatMemory(npc) == nil and actors.applyCombatMemory(npc, { fh = 1 }) == false)
    rawset(mpPkg, 'combatMemory', oldGet)
    rawset(mpPkg, 'setCombatMemory', oldSet)
    local acSrc = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
    check('the holder beat fingerprints cm with disposition and ai (change-only) and sends it',
      acSrc:find("local dispFp = tostring(disp) .. '|' .. aiFp(ai) .. (cm and ('|' .. cmFp(cm)) or '')", 1, true) ~= nil
      and acSrc:find('if body then body.cm = cm; body.ap = ap end', 1, true) ~= nil)
  end
  -- OT3-356: the holder's AI package and combat target ride the same beat as `ap`.
  do
    local mpPkg = package.loaded['openmw.mp']
    local oldGet, oldSet = rawget(mpPkg, 'aiState'), rawget(mpPkg, 'setPuppetAiState')
    local applied
    rawset(mpPkg, 'aiState', function() return { pkg = 3, targetPlayer = 7 } end)
    rawset(mpPkg, 'setPuppetAiState', function(o, t, tg) applied = { o = o, t = t, tg = tg } end)
    local ap = actors.aiPackageState(npc)
    check('aiState reads the package and an avatar target as a player id', ap and ap.t == 3 and ap.tp == 7 and ap.tr == nil)
    rawset(mpPkg, 'aiState', function() return { pkg = 99, target = 'mudcrab' } end)
    ap = actors.aiPackageState(npc)
    check('an unknown package is none; an NPC target is its record id', ap and ap.t == -1 and ap.tr == 'mudcrab')
    check('our own avatar as the target is "player" on our puppet',
      actors.applyAiPackage(npc, { t = 4, tp = 7 }, 7) == true and applied.t == 4 and applied.tg == 'player')
    check("another player's avatar as the target is no target here",
      actors.applyAiPackage(npc, { t = 4, tp = 8 }, 7) == true and applied.tg == '')
    check('an NPC target passes as its record id', actors.applyAiPackage(npc, { t = 3, tr = 'mudcrab' }, 7) == true and applied.tg == 'mudcrab')
    applied = nil
    actors.handlers.MP_ActorDisposition({ ref = npc, cellKey = '0,0', disposition = 45, ap = { t = 2 } })
    check("a holder's ap lands on our puppet through the disposition handler", applied and applied.o == npc and applied.t == 2 and applied.tg == '')
    rawset(mpPkg, 'aiState', false)
    rawset(mpPkg, 'setPuppetAiState', false)
    check('an engine without the bindings: nothing read, nothing applied',
      actors.aiPackageState(npc) == nil and actors.applyAiPackage(npc, { t = 1 }, 1) == false)
    rawset(mpPkg, 'aiState', oldGet)
    rawset(mpPkg, 'setPuppetAiState', oldSet)
  end
  -- F5: a refused follow claim takes the dialogue's package back off our puppet.
  local got = {}
  npc.sendEvent = function(_, name, arg) got[#got + 1] = name .. ':' .. tostring(arg) end
  check('a refused follow claim drops the local Follow/Escort package',
    actors.dropFollowClaim({ ref = npc }) == true and table.concat(got, ',') == 'RemoveAIPackages:Follow,RemoveAIPackages:Escort', table.concat(got, ','))
  local so = io.open('./openmw/files/data/scripts/mp/scriptorders.lua'):read('*a')
  check('ScriptOrderRefused follower_owned/escort_capped calls dropFollowClaim',
    so:find("pcall(actors.dropFollowClaim, data)", 1, true) ~= nil)
  package.loaded['scripts.mp.quests'] = nil
  package.loaded['scripts.mp.actors'] = nil
end

print('OT3-278 dialogue: an idle release closes the window and commits; a busy NPC says why')
do
  local q = io.open('./openmw/files/data/scripts/mp/quests.lua'):read('*a')
  local idle = q:find("if data.reason == 'idle' and not data.granted and lockHeld", 1, true)
  check('an unasked idle release is handled before the pending-request filter, and releases (sending the disposition)',
    idle ~= nil and idle < q:find('if not lockPending or lockPending.id ~= obj.id then', 1, true)
    and q:find("quests.releaseLock('idle')", 1, true) ~= nil)
  check('a busy_combat refusal tells the player why', q:find("if data.reason == 'busy_combat' then", 1, true) ~= nil)
end


-- ============================================================ OT3-278: the engine sandbox
-- Every mp/*.lua is scanned against what the engine's sandbox actually offers (sandbox.lua:
-- luastate.cpp safeFunctions/safePackages/os, luabindings.cpp packages per context, LuaJIT AND
-- Lua 5.4.7 library members). A miss names file:line. Code inside -- @testhook regions is
-- reported on its own line: release bakes strip it, harness bakes run it.
print('sandbox -- static conformance of mp/*.lua')
do
  local MP = './openmw/files/data/scripts/mp/'
  local names = {}
  local p = io.popen('ls ' .. MP)
  for f in p:lines() do local nm = f:match('^([%w_]+)%.lua$'); if nm then names[#names + 1] = nm end end
  p:close()
  local function rd(path) local h = assert(io.open(path)); local s = h:read('*a'); h:close(); return s end
  local all, ctxOf = sandbox.checkAll(MP, rd, names, rd('./openmw/files/data/mp.omwscripts'))
  local rel, hook = {}, {}
  for _, it in ipairs(all) do
    local s = it.file .. ':' .. it.line .. ' [' .. it.kind .. '] ' .. it.msg
    if it.testhook then hook[#hook + 1] = s else rel[#rel + 1] = s end
  end
  for _, s in ipairs(rel) do print('       ' .. s) end
  check('every mp/*.lua uses only what the engine sandbox offers (' .. #names .. ' files)', #rel == 0, #rel .. ' issue(s) above')
  for _, s in ipairs(hook) do print('       @testhook ' .. s) end
  check('...and so does every @testhook region (harness bakes run them)', #hook == 0, #hook .. ' issue(s) above')
  local unreached = {}
  for _, nm in ipairs(names) do if not ctxOf[nm] and nm ~= 'buildflags' then unreached[#unreached + 1] = nm end end
  check('every mp/*.lua is reachable from mp.omwscripts (so its context is known)', #unreached == 0, table.concat(unreached, ','))

  -- openmw.mp: every binding a script names is one the engine registers.
  do
    local all, testOnly = sandbox.mpBindings(rd('./openmw/apps/openmw/mwmp/luabindings.cpp'))
    local missing, hookOnly = {}, {}
    for _, nm in ipairs(names) do
      local src = rd(MP .. nm .. '.lua'); local th = sandbox.testhookLines(src)
      for _, u in ipairs(sandbox.mpMembers(src)) do
        if not all[u.name] and not u.guarded then missing[#missing + 1] = nm .. '.lua:' .. u.line .. ' mp.' .. u.name
        elseif testOnly[u.name] and not th[u.line] then hookOnly[#hookOnly + 1] = nm .. '.lua:' .. u.line .. ' mp.' .. u.name end
      end
    end
    check('every mp.<binding> an mp script names exists in mwmp/luabindings.cpp', #missing == 0, table.concat(missing, ', '))
    local u = sandbox.mpMembers("mp.sendTypo(1)\npcall(mp.maybe, 1)\nif mp.later then end\n-- mp.inComment()")
    check('static: an unbound mp.x is seen, a probed one (pcall / if mp.x then) is not',
      #u == 3 and u[1].name == 'sendTypo' and not u[1].guarded and u[2].guarded and u[3].guarded and not all.sendTypo)
    check('...and a test-engine-only binding (OMW_TEST_HOOKS) is named only inside @testhook', #hookOnly == 0, table.concat(hookOnly, ', '))
  end

  -- OT3-278: the ghost key from a wire gid is 'g:7.0' under Lua 5.4 with tostring; the
  -- snap lookup matches 'g:(%d+)', so on browsers no ghost snap ever resolved.
  do
    local gsrc = rd(MP .. 'ghosts.lua')
    check('ghosts.lua builds g:<gid> keys with %.0f, never tostring (5.4 prints a float gid as 7.0)',
      not gsrc:find("'g:' .. tostring", 1, true) and select(2, gsrc:gsub("string.format%('g:%%.0f', g.gid%)", '')) == 2)
  end
  -- OT3-278: the peer's combat log reads t.ref.recordId BEFORE the hit lands; the ref may be
  -- an original that is not loaded here (its variant stands elsewhere).
  do
    local csrc = rd(MP .. 'combat.lua')
    check('combat.lua never reads t.ref.recordId / victim.recordId unguarded in its peer log lines',
      not csrc:find('tostring(t.ref and t.ref.recordId)', 1, true) and not csrc:find("victim and tostring(victim.recordId) or 'NO'", 1, true))
  end
  -- The checker catches what bit us, and the neighbours of it.
  local function kinds(src)
    local issues = sandbox.scan(src); local out = {}
    for _, it in ipairs(issues) do out[#out + 1] = it.line .. ':' .. it.kind end
    return table.concat(out, ' ')
  end
  check('static: debug.traceback is caught (run 5)', kinds('local f\nlocal ok = xpcall(f, debug.traceback)') == '2:global')
  check('static: io / loadstring / setfenv / collectgarbage are caught',
    kinds('io.write(1)\nlocal f = loadstring("x")\nsetfenv(f, {})\ncollectgarbage()') == '1:global 2:global 3:global 4:global')
  check('static: os.getenv, math.pow, string.pack, table.getn are caught',
    kinds('os.getenv("A")\nlocal x = math.pow(2, 3)\nstring.pack("i", 1)\ntable.getn({})') == '1:library 2:library 3:library 4:library')
  check('static: two-argument math.atan (atan2 in 5.4, atan on LuaJIT) is caught',
    kinds('local a = math.atan(1, 2)\nlocal b = math.atan(math.max(1, 2))') == '1:library')
  check('static: 5.4-only syntax (//, &, goto) is caught', kinds('local a = 7 // 2\nlocal b = a & 1\ngoto x') == '1:syntax 2:syntax 3:syntax')
  check('static: an undefined name and a missing `local` are caught',
    kinds('local function f() return chatElement end\ncounter = 1') == '1:global 2:implicit-global')
  check('static: locals, params, fields, table keys, comments and strings are not',
    kinds('local debug = {}\nlocal t = { io = 1, [\'os\'] = 2 }\n-- debug.traceback\nlocal s = "io.write"\n'
      .. 'local function g(loadstring) return loadstring, t.io, debug.x end\nfor k, setfenv in pairs(t) do print(k, setfenv) end\n'
      .. 'local o = {}; function o:m() return self end\nprint(string.format("%d", 1), math.floor(1.5), os.time())') == '')
  check('static: `-- sandbox-ok` silences one line', kinds('local x = debug -- sandbox-ok: test') == '')
  do
    local all2 = sandbox.checkAll('', function(path) return ({
      ['a.lua'] = "local world = require('openmw.world')\nlocal m = require('scripts.mp.b')",
      ['b.lua'] = "local ui = require('openmw.ui')\nlocal ok, w = pcall(require, 'openmw.world')",
      ['c.lua'] = "local ui = require('openmw.ui')\nlocal m = require('scripts.mp.b')" })[path] end,
      { 'a', 'b', 'c' }, 'GLOBAL: scripts/mp/a.lua\nPLAYER: scripts/mp/c.lua\n')
    local got = {}
    for _, it in ipairs(all2) do got[#got + 1] = it.file .. ':' .. it.line end
    check('static: a module required from a global script may not require openmw.ui unguarded (pcall is fine)',
      table.concat(got, ' ') == 'b.lua:1', table.concat(got, ' '))
  end

  -- The other failure of the day: a stored object read after it stopped resolving.
  local stale = sandbox.staleObject('0x300656d')
  check('staleObject: .id and :isValid() work, .recordId throws as Object::ptr() does',
    stale.id == '0x300656d' and stale:isValid() == false
    and select(2, pcall(function() return stale.recordId end)):find('Object is not available', 1, true) ~= nil)

  -- The executing side: the code under test runs in the sandbox env, not in _G.
  local env = sandbox.env(_G)
  local f = assert(loadstring('return xpcall(function() error("x") end, debug.traceback)'))
  setfenv(f, env)
  local ok = pcall(f)
  check('runtime: debug.traceback throws in the runner as in the engine', not ok)
  check('runtime: io, loadstring, os.getenv are absent', env.io == nil and env.loadstring == nil
    and not pcall(function() return env.os.getenv end))
  check('runtime: string/table/math work, and are read-only', env.string.format('%d', 3) == '3'
    and env.math.floor(2.5) == 2 and not pcall(function() env.math.pow = 1 end))
  check('runtime: getmetatable is tables-only', not pcall(env.getmetatable, 'x') and env.getmetatable(setmetatable({}, {})) ~= nil)
  check('runtime: scripts.mp modules load in the sandbox env', (function()
    package.loaded['scripts.mp.retry'] = nil
    local ok2, r = pcall(require, 'scripts.mp.retry'); package.loaded['scripts.mp.retry'] = nil
    return ok2 and type(r) == 'table'
  end)())
end

-- integration (OT3-278 state x clientux): a session reset never leaves MWScript off or inverted.
print('restoregate.lua / player.lua -- session reset vs the restore gate (integration)')
do
  stubs.install({})
  local enabled, toggles = true, 0
  package.loaded['openmw.debug'] = { isMWScriptEnabled = function() return enabled end,
    toggleMWScript = function() enabled = not enabled; toggles = toggles + 1 end }
  package.loaded['scripts.mp.restoregate'] = nil
  local gate = require('scripts.mp.restoregate')
  gate.close(0, 'welcome with record')
  gate.note('server', 0.5) -- the old session's RestoreDone landed, its record pass did not
  gate.reset(5)
  check('a session reset with the gate shut switches MWScript back on', enabled == true and not gate.isClosed())
  gate.reset(6)
  check('...and a second reset toggles nothing (absolute, never inverted)', enabled == true and toggles == 2)
  gate.close(18, 'welcome with record') -- reconnect inside the old 20 s
  check('the reconnect closes a fresh gate', enabled == false and gate.isClosed())
  gate.tick(18.1, 3)
  gate.tick(20.5, 4) -- record pass ran; past the OLD timeout (0 + 20)
  check('...which neither the old timeout nor the old server note opens', enabled == false)
  gate.note('server', 21)
  check('...only the new RestoreDone plus the record pass', enabled == true and gate._state.log[#gate._state.log] == 'open(restored)')
  enabled = false -- something else (a console TSM) left scripts off with the gate open
  gate.reset(30)
  check('an open gate is left alone by a reset', enabled == false and toggles == 4)
  local pls = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  check('MP_SessionReset resets the gate', (pls:match('MP_SessionReset = function%(%).-\n        end,') or ''):find('restoregate.reset(core.getRealTime())', 1, true) ~= nil)
  package.loaded['openmw.debug'] = nil
  package.loaded['scripts.mp.restoregate'] = nil
end

-- ============================================================ OT3-278: isolation (guard.lua)
-- One stale object or one malformed wire entry used to throw out of a tick or handler and take
-- everything after it in the frame (or the batch) with it. These pin the isolation per finding.
print('OT3-278 -- isolation: guard.lua and the findings it closes')
local function captureLog(fn)
  local logged, savedPrint = {}, _G.print
  _G.print = function(...) logged[#logged + 1] = table.concat({ ... }, ' ') end
  local ok, err = pcall(fn)
  _G.print = savedPrint
  return logged, ok, err
end
local function saidLine(logged, needle)
  for _, l in ipairs(logged) do if l:find(needle, 1, true) then return true end end
  return false
end
do
  package.loaded['scripts.mp.guard'] = nil
  local guard = require('scripts.mp.guard')
  local seen = {}
  local t = guard.handlers({
    MP_Bad = function(d) return d.x.y end,
    MP_Good = function(d) seen[#seen + 1] = d; return 'r' end,
    local1 = function() error('boom') end,
  }, { mpBody = true })
  local logged, ok = captureLog(function()
    assert(t.MP_Bad({}) == nil); assert(t.MP_Good(nil) == 'r'); assert(t.local1() == nil); t.local1()
  end)
  check('guard.handlers: a throwing handler returns nil and logs "[mp] handler <name> failed" once per 5 s; MP_ gets {} for nil',
    ok and saidLine(logged, '[mp] handler MP_Bad failed: ') and #logged == 2 and type(seen[1]) == 'table'
      and guard.isGuarded(t.MP_Good), table.concat(logged, ' | '))
  local after = false
  logged, ok = captureLog(function()
    guard.step('a.tick', function() error('x') end); after = true
  end)
  check('guard.step: a throwing step logs "[mp] onUpdate tick a.tick failed" and returns', ok and after
    and saidLine(logged, '[mp] onUpdate tick a.tick failed: '))
  check('guard.live: a stale object is not live, a live one is, nil is not',
    not guard.live(sandbox.staleObject('0x1')) and guard.live({ isValid = function() return true end, recordId = 'r' })
      and not guard.live(nil))
  check('guard.int: integral text on both interpreters, ? for NaN/Inf/nil',
    guard.int(3) == '3' and guard.int(3.0) == '3' and guard.int(0 / 0) == '?' and guard.int(math.huge) == '?' and guard.int(nil) == '?')
  local h = io.open('./wasm-build/mp-harness.mjs'):read('*a')
  check('mp-harness counts the guard lines as Lua errors (client and peer)',
    h:find('(onUpdate tick|onFrame step|handler|entry) \\S+ failed: /.test(l)', 1, true) ~= nil
      and h:find('\\[mp\\] (onFrame step|handler|entry) \\S+ failed: /i', 1, true) ~= nil)
  package.loaded['scripts.mp.guard'] = nil
end

-- An excerpt of an mp file run with the names it reads answered from `names`, and anything else
-- by a permissive stand-in (calls, fields and arithmetic all answer), in the sandbox env.
local function anythingValue()
  local anything
  local mt = {}
  mt.__index = function() return anything end
  mt.__call = function() return anything end
  mt.__add = function() return 0 end; mt.__sub = mt.__add; mt.__mul = mt.__add; mt.__div = mt.__add
  mt.__concat = function(a, b) return tostring(type(a) == 'table' and '' or a) .. tostring(type(b) == 'table' and '' or b) end
  anything = setmetatable({}, mt)
  return anything
end
local function excerpt(path, fromNeedle, toNeedle, prelude, epilogue, names)
  local src = io.open(path):read('*a')
  local a = src:find(fromNeedle, 1, true)
  local b = a and src:find(toNeedle, a + 1, true)
  if not (a and b) then return nil, 'excerpt not found in ' .. path end
  local fn, err = loadstring((prelude or '') .. '\n' .. src:sub(a, b - 1) .. '\n' .. (epilogue or ''))
  if not fn then return nil, err end
  local anything = anythingValue()
  local env = setmetatable({}, { __index = function(_, k)
    if names[k] ~= nil then return names[k] end
    local v = SANDBOX_G[k]; if v ~= nil then return v end
    return anything
  end })
  setfenv(fn, env)
  return fn, env
end
local function freshGuard() package.loaded['scripts.mp.guard'] = nil; return require('scripts.mp.guard') end

-- Findings 10 + 11: spawnPuppet on an entry whose body went stale, and on a cell name off the wire
-- that the engine does not know (teleport throws before the row exists).
do
  local GL = './openmw/files/data/scripts/mp/global.lua'
  local puppets, removed, created = {}, {}, 0
  local function body(n)
    local o = { id = 'b' .. n, isValid = function() return true end }
    function o:teleport(cell) if cell == 'no such interior' then error('Cell not found: ' .. cell) end end
    function o:addScript() end
    return o
  end
  local names = {
    puppets = puppets, puppetBodies = {}, remoteCell = { [1] = 'no such interior', [2] = 'balmora, guild of mages', [3] = '0,0' },
    mp = { isSystem = function() return true end }, guard = freshGuard(),
    inviteCellArg = function(k) return k:match('^%-?%d+,%-?%d+$') and '' or k end,
    poseInView = function() return true end, rosterName = function(id) return 'p' .. id end,
    puppetRecordId = function() return 'rec' end, remoteIdentity = {},
    world = { createObject = function() created = created + 1; return body(created) end },
    util = { vector3 = function(x, y, z) return { x = x, y = y, z = z } end },
    retry = { remove = function(o) removed[#removed + 1] = o.id end },
    av = setmetatable({ downedForget = function() end, pushAvatarPolicy = function() end, applyAvatarDoc = function() end },
      { __index = function(t, k) local v = {}; rawset(t, k, v); return v end }),
    combat = { noteAvatarBody = function() end }, actors = { refollow = function() end },
    applyAvatarPhase = function() end, pushEquipmentToPuppet = function() end, pushStatsToPuppet = function() end,
    lastFlags = {}, jumpEdges = {},
  }
  local fn, err = excerpt(GL, 'local function despawnPuppet(id)\n', '-- Appearance changed for a live puppet', nil,
    'return spawnPuppet', names)
  check('spawnPuppet/despawnPuppet are where this test expects them', fn ~= nil, tostring(err))
  if fn then
    local spawnPuppet = fn()
    local pose = { x = 1, y = 2, z = 3 }
    local logged, ok, e = captureLog(function()
      for _, id in ipairs({ 1, 2 }) do spawnPuppet(id, pose) end -- one MP_MoveBatch: 1 refused, 2 later in the batch
      spawnPuppet(1, pose) -- the next batch: refused again, said once
    end)
    local said = 0
    for _, l in ipairs(logged) do if l:find('puppet spawn for #1 refused (cell no such interior)', 1, true) then said = said + 1 end end
    check('an unknown interior off the wire does not throw: the body is removed, no row, said once; the next entry spawns',
      ok and puppets[1] == nil and puppets[2] ~= nil and #removed == 2 and removed[1] == 'b1' and said == 1,
      tostring(e) .. ' removed=' .. #removed .. ' said=' .. said)
    puppets[3] = { obj = sandbox.staleObject('old3'), name = 'p3' }
    logged, ok, e = captureLog(function() spawnPuppet(3, pose) end)
    check('an entry whose body is invalid is dropped and the body rebuilt (no early return on a dead row)',
      ok and puppets[3] ~= nil and puppets[3].obj.id ~= 'old3' and removed[#removed] == 'old3', tostring(e))
    local before = puppets[2].obj
    spawnPuppet(2, pose)
    check('...a live entry is still left alone', puppets[2].obj == before)
  end
end

-- Finding 12: one bad entry (or section) of MP_WorldCellState aborted the whole apply.
do
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.retry'] = nil
  package.loaded['scripts.mp.guard'] = nil
  local env = stubs.install({ system = false })
  local U = package.loaded['openmw.util']
  U.transform = U.transform or { rotateZ = function(z) return { rotZ = z } end }
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  -- valid, but its cell is not loaded here: every accessor but id/isValid throws.
  local unloaded = sandbox.staleObject('far')
  local opened = {}
  local door = { id = 'door', type = 'Door', isValid = function() return true end }
  local shown = { id = 'shown', enabled = false, isValid = function() return true end }
  local savedDoor = ty.Door
  ty.Door = { objectIsInstance = function(o) return o.type == 'Door' end, isOpen = function() return false end,
    activateDoor = function(o, open) opened[#opened + 1] = o.id .. '=' .. tostring(open) end }
  rawset(unloaded, 'isValid', function() return true end)
  env.core.getFormId = function(_, index) return index end
  package.loaded['openmw.world'].getObjectByFormId = function(index)
    return ({ [901] = unloaded, [902] = door, [903] = shown })[index]
  end
  local objects = require('scripts.mp.objects')
  local vars = {}
  objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return '0,0' end, noticeFn = function() end,
    cellDeathsFn = function() error('deaths boom') end,
    memberVarFn = function(d) vars[#vars + 1] = d.name end })
  local logged, ok, e = captureLog(function()
    objects.handlers.MP_WorldCellState({ cellKey = '0,0', locks = 'not a table',
      doors = { ['c:901:1'] = true, ['c:902:1'] = true }, enabled = { 'c:903:1' },
      memberVars = { ['c:902:1'] = { state = 2 } } })
  end)
  ty.Door = savedDoor
  check('WorldCellState: a throwing deaths hand-off, a malformed section and an unloaded door are isolated; the rest applies',
    ok and #opened == 1 and opened[1] == 'door=true' and shown.enabled == true and vars[1] == 'state'
      and saidLine(logged, '[mp] entry WorldCellState.deaths failed') and saidLine(logged, '[mp] entry WorldCellState.doors failed'),
    tostring(e) .. ' opened=' .. #opened .. ' ' .. table.concat(logged, ' | '))
  package.loaded['scripts.mp.objects'] = nil
end

-- OT3-529 (s198): a put whose pack side lands on the rebase poll after a network apply. The rebase
-- retook the pack's baseline with the store's, so the store's +1 a frame later had no pack change
-- to match and was dropped as "not ours": A's item sat in A's corpse and never reached the server.
print('OT3-529 a put racing the rebase poll is still reported (the rebase is the store\'s, not the pack\'s)')
do
  local OB = './openmw/files/data/scripts/mp/objects.lua'
  local store, pack, sent, logged, t = {}, {}, {}, {}, 100
  local function items(counts)
    local out = {}
    for id, n in pairs(counts) do out[#out + 1] = { recordId = id, count = n } end
    return out
  end
  local names = {
    frameNo = 0, guard = freshGuard(), dropOut = function() end,
    print = function(...) logged[#logged + 1] = table.concat({ ... }, ' ') end,
    deps = { playerFn = function() return { id = 'me' } end },
    types = { Actor = { inventory = function() return { getAll = function() return items(pack) end } end } },
    core = { getRealTime = function() return t end },
    snapshotContainer = function() local c = {}; for id, n in pairs(store) do c[id] = n end; return c end,
    objects = { sendContainerOp = function(_, op, id, n) sent[#sent + 1] = op .. ':' .. id .. ':' .. n end },
  }
  local fn, err = excerpt(OB, 'local function sameCounts(a, b)', 'local function trackContainerData(',
    nil, 'return diffContainer', names)
  check('diffContainer is where this test expects it', fn ~= nil, tostring(err))
  if fn then
    local diff = fn()
    local obj = { id = 'scrib' }
    local function poll(dt) t = t + (dt or 0.25); names.frameNo = names.frameNo + 1; diff(obj, names.watch) end
    -- Opened with the pants in the pack; the server's view (empty) is applied: rebase + expect.
    pack = { common_pants_01 = 1, gold_001 = 5 }
    names.watch = { obj = obj, last = {}, pack = { common_pants_01 = 1, gold_001 = 5 } }
    local w = names.watch
    w.last, w.rebase, w.expect, w.expectFrame = nil, true, {}, names.frameNo + 3
    pack = { gold_001 = 5 } -- the put's source side, this frame; the store's lands at its end
    poll()
    check('the rebase poll takes the store\'s baseline and keeps the pack\'s', w.rebase == nil and w.pack.common_pants_01 == 1, tostring(w.pack.common_pants_01))
    store = { common_pants_01 = 1 }
    poll()
    check('the store\'s half a frame later is matched: the put is reported once', #sent == 1 and sent[1] == 'put:common_pants_01:1',
      table.concat(sent, ',') .. ' | ' .. table.concat(logged, ' | '))
    for _ = 1, 10 do poll() end
    check('...and nothing else is', #sent == 1, table.concat(sent, ','))
    -- A lone pack change across a rebase (a potion drunk) is still nobody's business: it expires.
    sent, logged = {}, {}
    w.last, w.rebase, w.expect, w.expectFrame = nil, true, { common_pants_01 = 1 }, names.frameNo + 3
    pack = { gold_001 = 4 }
    poll()
    for _ = 1, 10 do poll() end
    check('a lone pack change across a rebase is not reported as a container op', #sent == 0, table.concat(sent, ','))
    -- A canonical correction of the store with no pack change after the baseline: still not ours.
    store = { common_pants_01 = 1, crab_meat = 1 }
    for _ = 1, 10 do poll() end
    check('a store change with no pack change is still not ours', #sent == 0 and saidLine(logged, 'crab_meat changed with no matching change'),
      table.concat(sent, ',') .. ' | ' .. table.concat(logged, ' | '))
  end
end

-- OT3-529 (review): a REFUSED TAKE takes its +n back out of the pack's baseline. The rebase keeps the
-- pack's, so without it the undo booked p=-n, a retake inside MATCH_WINDOW_S netted against it, no
-- take was sent, and the item sat in our pack while the server's container still held it.
print('OT3-529 a refused take, the resync, then a retake inside the match window: the retake is sent')
do
  local OB = './openmw/files/data/scripts/mp/objects.lua'
  local store, pack, sent, logged, t = {}, {}, {}, {}, 100
  local function items(counts)
    local out = {}
    for id, n in pairs(counts) do
      out[#out + 1] = { recordId = id, count = n,
        remove = function(_, k) pack[id] = pack[id] - k; if pack[id] <= 0 then pack[id] = nil end end }
    end
    return out
  end
  local cw, pending = {}, {}
  local names = {
    frameNo = 0, guard = freshGuard(), dropOut = function() end, containerWatch = cw, pendingOps = pending,
    print = function(...) logged[#logged + 1] = table.concat({ ... }, ' ') end,
    deps = { playerFn = function() return { id = 'me' } end, ownCellKeyFn = function() return '0,0' end },
    worldmp = { toLocal = function(x) return x end },
    types = { Actor = { inventory = function() return { getAll = function() return items(pack) end } end } },
    core = { getRealTime = function() return t end },
    snapshotContainer = function() local c = {}; for id, n in pairs(store) do c[id] = n end; return c end,
    objects = { sendContainerOp = function(_, op, id, n) sent[#sent + 1] = op .. ':' .. id .. ':' .. n end },
  }
  local fn, err = excerpt(OB, 'local function sameCounts(a, b)', 'local function trackContainerData(',
    nil, 'return diffContainer', names)
  local hfn, herr = excerpt(OB, 'handlers.MP_ContainerOpResult = function(data)', '-- Phase 3.7: authoritative full-cell REPLACE',
    'local handlers = {}', 'return handlers.MP_ContainerOpResult', names)
  check('diffContainer and MP_ContainerOpResult are where this test expects them', fn ~= nil and hfn ~= nil,
    tostring(err) .. ' ' .. tostring(herr))
  if fn and hfn then
    local diff, refused = fn(), hfn()
    local obj = { id = 'chest' }
    cw.chest = { obj = obj, last = { pants = 1 }, pack = { gold = 5 } }
    local w = cw.chest
    local function poll(dt) t = t + (dt or 0.1); names.frameNo = names.frameNo + 1; diff(obj, w) end
    store, pack = { pants = 1 }, { gold = 5 }
    -- The take: both halves land, the take is reported.
    store, pack = {}, { pants = 1, gold = 5 }
    poll()
    check('the take is reported', #sent == 1 and sent[1] == 'take:pants:1', table.concat(sent, ','))
    -- Refused ('gone' / 'rolling'): the item leaves the pack again, the resync puts it back in the store.
    pending[7] = { op = 'take', obj = obj, itemId = 'pants', n = 1 }
    refused({ opId = 7, ok = false, reason = 'gone' })
    check('the refused take is undone in the pack and taken out of the pack\'s baseline',
      pack.pants == nil and (w.pack.pants or 0) == 0, tostring(pack.pants) .. ' ' .. tostring(w.pack.pants))
    poll() -- a poll before the resync lands: nothing
    w.last, w.rebase, w.expect, w.expectFrame = nil, true, { pants = 1 }, names.frameNo + 3
    store = { pants = 1 }
    poll() -- the rebase poll
    -- The retake, well inside MATCH_WINDOW_S of the undo.
    store, pack = {}, { pants = 1, gold = 5 }
    poll()
    check('the retake inside the match window IS sent', #sent == 2 and sent[2] == 'take:pants:1',
      table.concat(sent, ',') .. ' | ' .. table.concat(logged, ' | '))
    for _ = 1, 20 do poll() end
    check('...once, and nothing expires as "not ours"', #sent == 2 and not saidLine(logged, 'not ours'),
      table.concat(sent, ',') .. ' | ' .. table.concat(logged, ' | '))
  end
end

-- Finding 13: a container watch whose final diff throws was never let go (threw every frame).
do
  local OB = './openmw/files/data/scripts/mp/objects.lua'
  local cw, diffs = {}, 0
  local names = { containerWatch = cw, guard = freshGuard(), CONTAINER_POLL = 0.25, dropOut = function() end,
    diffContainer = function(obj) diffs = diffs + 1; if obj.bad then error("bad argument #3 to 'format' (number has no integer representation)") end end }
  local fn, err = excerpt(OB, '        for id, watch in pairs(containerWatch) do\n            local obj = watch.obj\n',
    '\n    end)\n\n    for id, t in pairs(recentPickups) do', 'local now = ...', nil, names)
  check('the container watch loop is where this test expects it', fn ~= nil, tostring(err))
  if fn then
    local function live(bad) return { bad = bad, isValid = function() return true end } end
    cw.expiring = { obj = live(true), until_ = 5, nextPoll = 0 }
    cw.polled = { obj = live(true), until_ = 1e9, nextPoll = 0 }
    cw.good = { obj = live(false), until_ = 1e9, nextPoll = 0 }
    local logged, ok, e = captureLog(function() for t = 10, 14 do fn(t) end end)
    check('a final diff that throws lets the watch go; a throwing poll is dropped after 3; the others keep polling',
      ok and cw.expiring == nil and cw.polled == nil and cw.good ~= nil and saidLine(logged, '[mp] entry containerWatch.final failed'),
      tostring(e))
  end
  local o = io.open(OB):read('*a')
  local bc = o:match('function objects%.onBarterClose%(%)(.-)\nend') or ''
  check('onBarterClose lets each live watch go before its (guarded) last diff',
    bc:find('containerWatch[id] = nil -- OT3-278', 1, true) ~= nil and bc:find("guard.entry('barterClose.diffContainer'", 1, true) ~= nil
      and bc:find('containerWatch[id] = nil', 1, true) < bc:find("guard.entry('barterClose.diffContainer'", 1, true))
end

-- Finding 14: identity.tick was one chain (a throw skipped every later diff), and diffSend
-- remembered a change before sending it (a send that threw was never sent again).
do
  fresh()
  package.loaded['scripts.mp.guard'] = nil
  local env = stubs.install({})
  local identity = require('scripts.mp.identity')
  identity.markBaselineReady()
  local mpm = package.loaded['openmw.mp']
  local rawSend = mpm.sendEvent
  local failAppearance = true
  mpm.sendEvent = function(name, body)
    if name == 'PlayerAppearance' and failAppearance then error('serialize: json.null in appearance') end
    return rawSend(name, body)
  end
  local function count(name)
    local n = 0
    for _, c in ipairs(env.calls.events) do if c.name == name then n = n + 1 end end
    return n
  end
  local logged, ok, e = captureLog(function() identity.tick(10) end)
  check('identity.tick: a throwing appearance send is isolated, the bars still go out the same tick',
    ok and count('PlayerStatsDynamic') >= 1 and saidLine(logged, '[mp] onUpdate tick identity.appearance failed'), tostring(e))
  failAppearance = false
  identity.tick(11.5) -- past the appearance interval
  check('...and the appearance whose send threw is sent on the next interval (remembered after the send)',
    count('PlayerAppearance') == 1, 'sent ' .. count('PlayerAppearance'))
  mpm.sendEvent = rawSend
  fresh()
  local pl = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local mt = pl:match('local function movementTick%(%)(.-)\n    local key = cellKey%(%)') or ''
  local bare = 0
  for _, n in ipairs({ 'selfReconcileTick', 'inputTick', 'identity.tick', 'identity.equipRetryTick', 'uiModeMirrorTick' }) do
    if not mt:find("guard.step('movementTick." .. n .. "'", 1, true) then bare = bare + 1 end
  end
  check('movementTick runs each sub-tick through guard.step before PlayerCellChange and the pose', mt ~= '' and bare == 0, 'bare=' .. bare)
end

-- Finding 15: restoreTick cleared pendingRestore before applying it; one throwing step lost
-- the whole rejoin restore (MP_ApplyRecord) for the session.
do
  local sent, standing = {}, 0
  local player = { sendEvent = function(_, n, d) sent[#sent + 1] = { n = n, d = d } end }
  local names = {
    playerScript = function() return player end, guard = freshGuard(),
    core = { getRealTime = function() return 100 end },
    mp = { set = function() end }, json = { encode = function() return '{}' end },
    worldmp = { isNetRecord = function() return true end, toLocal = function(x) return x end,
      handlers = { MP_WorldMapExplored = function() error('explored boom') end } },
    types = { Actor = { inventory = function() return {} end } },
    reconcile = { reconcileInventory = function() return { added = 2 } end, generation = function() return 1 end },
    cellExists = function() return true end, teleportPlayerTo = function() end, RESTORE_HOLD_SECONDS = 5,
    quests = { restoreStanding = function() standing = standing + 1 end },
    net = {}, notice = function() end, restoreWaitUntil = false,
  }
  local fn, env = excerpt('./openmw/files/data/scripts/mp/global.lua', 'local function restoreTick()\n',
    '\n-- OT3-99: nameplates.', nil, 'return restoreTick', names)
  check('restoreTick is where this test expects it', fn ~= nil, tostring(env))
  if fn then
    local restoreTick = fn()
    env.pendingRestore = { inventory = { { id = 'gold_001', n = 5 } }, explored = { '0,0' }, spells = { 'fireball' } }
    local logged, ok, e = captureLog(function() restoreTick() end)
    check('a throwing restore step keeps the record pending (not lost) and runs the others once',
      ok and rawget(env, 'pendingRestore') ~= nil and #sent == 0 and standing == 1 and saidLine(logged, '[mp] onUpdate tick restore.explored failed'),
      tostring(e) .. ' sent=' .. #sent)
    names.worldmp.handlers.MP_WorldMapExplored = function() end -- the next frame it works
    local l2, ok2, e2 = captureLog(function() restoreTick() end)
    check('...the next frame runs only the step still owed, forwards MP_ApplyRecord, then clears',
      rawget(env, 'pendingRestore') == nil and #sent == 1 and sent[1].n == 'MP_ApplyRecord' and standing == 1
        and sent[1].d._mpRestore == nil and sent[1].d.spells[1] == 'fireball', tostring(e2) .. ' ' .. table.concat(l2, ' | ') .. ' sent=' .. #sent)
    names.worldmp.handlers.MP_WorldMapExplored = function() error('always') end
    env.pendingRestore = { explored = { '1,1' } }
    captureLog(function() for _ = 1, 3 do restoreTick() end end)
    check('...and a step that keeps throwing is given up after 3 frames: the record is still forwarded',
      rawget(env, 'pendingRestore') == nil and #sent == 2)
  end
end

-- Finding 16: avatarDocTick cleared every flag, then applied every doc in one chain.
do
  package.loaded['scripts.mp.guard'] = nil
  local ok, av, T = loadAvatarsForDocTests()
  check('avatars.lua loads under the stubs (finding 16)', ok, tostring(av))
  if ok then
    T.Actor.inventory = function() return { getAll = function() return {} end, countOf = function() return 0 end } end
    local pushed = {}
    local function body(n) return { id = 'b' .. n, isValid = function() return true end, sendEvent = function() end } end
    av.init({ puppets = { [1] = { obj = body(1) }, [2] = { obj = body(2) } }, remoteIdentity = {}, kit = { idKey = tostring },
      applyItemStates = function() end,
      pushEquipmentToPuppet = function(id) if id == 1 then error('Object is not available: b1') end; pushed[#pushed + 1] = id end })
    av.avatarDocs[1], av.avatarDocs[2] = {}, {}
    av.avatarDocDirty[1], av.avatarDocDirty[2] = true, true
    local logged, okT, e = captureLog(function() av.avatarDocTick() end)
    check('avatarDocTick: a throwing doc does not skip the others; it stays dirty for a retry',
      okT and pushed[1] == 2 and av.avatarDocDirty[1] == true and av.avatarDocDirty[2] == nil
        and saidLine(logged, '[mp] entry avatarDocTick failed'), tostring(e))
    captureLog(function() av.avatarDocTick(); av.avatarDocTick() end)
    check('...and is given up after 3 tries (until its next state)', av.avatarDocDirty[1] == nil and #pushed == 1)
  end
  package.loaded['scripts.mp.avatars'] = nil
end

-- Finding 17: quests.tickMemberVars -> flushMemberVars unguarded (userdata variables throw).
do
  local mw, flushed = {}, {}
  local names = { memberWatch = mw, guard = freshGuard(), armHeldWatches = function() error('heldCellsFn boom') end,
    MEMBER_POLL = 0.5,
    flushMemberVars = function(w) if w.bad then error('variables: attempt to index userdata') end; flushed[#flushed + 1] = w.name end }
  local fn, err = excerpt('./openmw/files/data/scripts/mp/quests.lua', 'local function tickMemberVars(now)\n',
    '\n-- A CONVERSATION IS NOT A 6 s WINDOW.', nil, 'return tickMemberVars', names)
  check('tickMemberVars is where this test expects it', fn ~= nil, tostring(err))
  if fn then
    local tick = fn()
    local function live() return { isValid = function() return true end } end
    mw.a = { obj = live(), bad = true, until_ = math.huge, nextPoll = 0, name = 'a' }
    mw.b = { obj = live(), until_ = math.huge, nextPoll = 0, name = 'b' }
    mw.c = { obj = sandbox.staleObject('c'), until_ = math.huge, nextPoll = 0, name = 'c' }
    local logged, ok, e = captureLog(function() tick(1) end)
    check('a flush that throws drops its watch; the arming scan failing and a stale watch do not stop the others',
      ok and mw.a == nil and mw.b ~= nil and mw.c == nil and flushed[1] == 'b'
        and saidLine(logged, '[mp] entry quests.flushMemberVars failed'), tostring(e))
  end
  local q = io.open('./openmw/files/data/scripts/mp/quests.lua'):read('*a')
  check('quests.tick runs tickMemberVars and mirror() isolated, and arms no watch on an unreadable baseline',
    q:find("guard.step('quests.tickMemberVars', tickMemberVars, now)", 1, true) ~= nil
      and q:find("guard.step('quests.mirror', mirror)", 1, true) ~= nil
      and not q:find('last = scriptVarSnapshot(script)', 1, true))
end

-- Findings 18 + 19: container items without `n`; a purse-only ContainerUpdate during a barter.
do
  local OB = './openmw/files/data/scripts/mp/objects.lua'
  local fn, err = excerpt(OB, 'local function itemsToCounts(items)\n', '\n-- Force a real local container', nil,
    'return itemsToCounts', {})
  check('itemsToCounts is where this test expects it', fn ~= nil, tostring(err))
  if fn then
    local itemsToCounts = fn()
    local ok, c = pcall(itemsToCounts, { { id = 'a', n = 2 }, { id = 'b' }, { n = 3 }, 'x', { id = 'a', n = 1 } })
    check('a container item with no n counts as 1; malformed entries are skipped, the rest still count',
      ok and c.a == 3 and c.b == 1, tostring(c))
  end
  local applied = {}
  local h, err2 = excerpt(OB, 'handlers.MP_ContainerUpdate = function(data)\n', '\nhandlers.MP_ContainerOpResult', 'local handlers = {}',
    'return handlers.MP_ContainerUpdate', { resolveBody = function() return { id = 'merchant' } end, netKey = tostring,
      refKeyOfObj = function() return 'c:1:1' end, applyMerchantGold = function() end, containerData = {}, pendingOps = {},
      applyContainerDelta = function(_, itemId, dn) applied[#applied + 1] = tostring(itemId) .. ':' .. tostring(dn) end })
  check('MP_ContainerUpdate is where this test expects it', h ~= nil, tostring(err2))
  if h then
    local upd = h()
    local ok = pcall(function()
      upd({ net = 7, gold = 500 }) -- purse only
      upd({ net = 7, gold = 500, delta = { dn = 2 } }) -- no item
      upd({ net = 7, delta = { itemId = 'iron dagger', dn = -1 } })
    end)
    check('a purse-only ContainerUpdate applies no item delta (it threw "table index is nil" in a barter); an item one still does',
      ok and #applied == 1 and applied[1] == 'iron dagger:-1', table.concat(applied, ','))
  end
end

-- Finding 20: the holder tick had no per-cell isolation.
do
  local cells, done = { a = { epoch = 1 }, b = { epoch = 1 }, c = { epoch = 1 } }, {}
  local names = { guard = freshGuard(), held = cells, frameNo = 0, actors = { flushSettlingMoves = function() end },
    onDeathWatch = {}, variants = { tick = function() error('variants boom') end }, ghosts = { tick = function() end },
    lastAttachSweep = 1e9, ATTACH_SWEEP_SECONDS = 1, actorsByCell = function() return {} end,
    broadcastCell = function(k) if k == 'b' then error('Object is not available') end; done[#done + 1] = k end,
    lastSnapshot = 0, SNAPSHOT_SECONDS = 1, snapshotCell = function(k) done[#done + 1] = 'snap:' .. k end,
    lastMirror = 1e9 }
  local fn, err = excerpt('./openmw/files/data/scripts/mp/actors.lua', 'function actors.tick(now)\n', '\n    if now - lastMirror >= 0.5 then',
    nil, 'end\nreturn actors.tick', names)
  check('actors.tick is where this test expects it', fn ~= nil, tostring(err))
  if fn then
    local logged, ok, e = captureLog(function() fn()(5) end)
    table.sort(done)
    check('a throwing cell does not stop the others or the snapshot; a throwing variants.tick does not stop the broadcast',
      ok and table.concat(done, ',') == 'a,c,snap:a,snap:b,snap:c' and saidLine(logged, '[mp] entry actors.broadcastCell failed')
        and saidLine(logged, '[mp] onUpdate tick actors.variants.tick failed'), tostring(e) .. ' ' .. table.concat(done, ','))
  end
end

-- Finding 21: a throw inside SessionWelcome stranded the client in Authing.
do
  fresh()
  package.loaded['scripts.mp.guard'] = nil
  local env = stubs.install({})
  local net = require('scripts.mp.net')
  local json = require('scripts.mp.json')
  local mpm = package.loaded['openmw.mp']
  local function welcome() return json.encode({ t = 'SessionWelcome', playerId = 3, sessionToken = 'tok', characters = {} }) end
  net.onCharacters = function() error('json.null in a slot') end
  local logged, ok = captureLog(function() net.onJson(welcome()) end)
  check('SessionWelcome: a throwing onCharacters callback is logged and the join still completes',
    ok and net.state == 'Joined' and saidLine(logged, '[mp] handler session.onCharacters failed'), net.state)
  fresh()
  package.loaded['scripts.mp.guard'] = nil
  env = stubs.install({})
  net = require('scripts.mp.net')
  json = require('scripts.mp.json')
  mpm = package.loaded['openmw.mp']
  mpm.setResumeToken = function() error('storage refused') end
  local disconnects = 0
  mpm.disconnect = function() disconnects = disconnects + 1 end
  local states = {}
  logged, ok = captureLog(function()
    for _ = 1, 3 do
      net.onJson(welcome())
      states[#states + 1] = net.state
      net.onClose()
      states[#states + 1] = net.state
    end
  end)
  check('a Welcome that throws fails closed: shown (CLIENT_ERROR), hung up and redialled, then Failed after 3 (never stuck in Authing)',
    ok and disconnects == 3 and states[2] == 'Reconnecting' and states[4] == 'Reconnecting' and states[6] == 'Failed'
      and net.lastError == 'CLIENT_ERROR' and saidLine(logged, '[mp] handler session.SessionWelcome failed')
      and (env.calls.testSet['lastError'] or ''):find('CLIENT_ERROR', 1, true) ~= nil,
    table.concat(states, ','))
  fresh()
end

-- Finding 23: companion.lua kept no hold across a reload (heldSince lost, the NPC parked).
do
  stubs.install({ system = true })
  local okL, cs = pcall(dofile, './openmw/files/data/scripts/mp/companion.lua')
  check('companion.lua loads under the stubs', okL and type(cs) == 'table', tostring(cs))
  if okL then
    local e = cs.engineHandlers
    local before = e.onSave and e.onSave()
    if e.onLoad then e.onLoad({ held = true }) end
    local after = e.onSave and e.onSave()
    check('a held NPC saves its hold and a reload restores it (the 300 s cap then lets go); an unheld one saves nothing',
      before == nil and type(after) == 'table' and after.held == true)
  end
end

-- Finding 24: the peer's escort diagnostic read the leader's recordId unguarded.
do
  local cp = io.open('./openmw/files/data/scripts/mp/companion.lua'):read('*a')
  check("companion.lua's escort diagnostic reads the leader's recordId only inside pcall",
    cp:find("local okr, leader = pcall(function() return t and tostring(t.recordId) or 'none' end)", 1, true) ~= nil
      and not cp:find("t and tostring(t.recordId) or 'none',", 1, true))
end

-- Finding 25: companion.lua's I.Combat hit handler body ran unguarded.
do
  local env = stubs.install({ system = true })
  local handlers = {}
  local I = package.loaded['openmw.interfaces']
  local savedCombat = I.Combat
  I.Combat = { addOnHitHandler = function(f) handlers[#handlers + 1] = f end }
  local mpm = package.loaded['openmw.mp']
  local savedSys = rawget(mpm, 'isSystem')
  mpm.isSystem = function() return true end
  package.loaded['openmw.storage'] = { globalSection = function() error('storage section unreadable') end }
  package.loaded['scripts.mp.guard'] = nil
  local okL, cs = pcall(dofile, './openmw/files/data/scripts/mp/companion.lua')
  if okL then pcall(cs.engineHandlers.onUpdate) end
  local logged, ok, r = captureLog(function()
    return handlers[1] and handlers[1]({ attacker = { id = 'av1', recordId = 'player' }, damage = { health = 5 }, successful = true })
  end)
  I.Combat = savedCombat; mpm.isSystem = savedSys; package.loaded['openmw.storage'] = nil
  check('a throw in the companion hit handler vetoes nothing (nil, the later handlers run) and is logged',
    okL and #handlers == 1 and ok and r == nil and saidLine(logged, '[mp] handler companion.onHit failed'),
    tostring(cs) .. ' handlers=' .. #handlers .. ' ' .. tostring(r))
end

-- Finding 29 / sweep (f): string.format('%d', x) THROWS under Lua 5.4 (the browser) for a
-- non-integer, an Inf or a NaN, and truncates under LuaJIT (the peer). Every %d left in mp/*.lua
-- was reviewed as an integer by construction (a count, #t, math.floor of a finite engine value,
-- a peer-only line); a wire or bar value goes through guard.int. A NEW %d fails here until it is
-- reviewed and the count below raised.
do
  local REVIEWED = { ['actors.lua'] = 1, ['avatar.lua'] = 1, ['avatars.lua'] = 4, ['downed.lua'] = 1, ['drift.lua'] = 1, ['global.lua'] = 4, ['outbox.lua'] = 2,
    ['json.lua'] = 1, ['net.lua'] = 7, ['objects.lua'] = 2, ['puppet.lua'] = 1, ['quests.lua'] = 4, ['reconcile.lua'] = 3,
    ['world.lua'] = 1 }
  local over = {}
  local p = io.popen('ls ./openmw/files/data/scripts/mp/*.lua')
  for f in p:lines() do
    local nm = f:match('[^/]+$')
    local n = 0
    for line in io.open(f):read('*a'):gmatch('[^\n]+') do
      local code = line:match('^%s*%-%-') and '' or line
      local fmt = code:match("string%.format%(%s*'([^']*)'") or code:match('string%.format%(%s*"([^"]*)"')
      if fmt and (fmt:gsub('%%%%', ''):find('%%[-0-9]*d')) then n = n + 1 end
    end
    if n > (REVIEWED[nm] or 0) then over[#over + 1] = nm .. ' has ' .. n .. ' (reviewed ' .. (REVIEWED[nm] or 0) .. ')' end
  end
  p:close()
  check("every string.format '%d' in mp/*.lua is a reviewed integer site (5.4 throws on a float, LuaJIT truncates)",
    #over == 0, table.concat(over, '; '))
  local id = io.open('./openmw/files/data/scripts/mp/identity.lua'):read('*a')
  check('identity.lua mirrors the hp claim with guard.int (a fractional bar threw in the browser and cut identity.tick short)',
    not id:find("string.format('%d+%s', claim.hp.c", 1, true) and id:find("guard.int(claim.hp.c) .. '+'", 1, true) ~= nil)
end

-- Finding 30: log lines read obj.recordId on a ref that may be valid but not loaded here.
do
  local g = freshGuard()
  check('guard.rid reads a recordId for a log line and never throws',
    g.rid(sandbox.staleObject('x')) == '?' and g.rid({ recordId = 'r' }) == 'r' and g.rid(nil) == 'nil')
  local o = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  check('objects.lua log lines and dropOut read recordIds through guard.rid; the 0.5 s mirrors skip an unreadable one',
    not o:find('tostring(obj.recordId)', 1, true) and not o:find('tostring(object.recordId)', 1, true)
      and not o:find('tostring(obj and obj.recordId)', 1, true)
      and o:find("if obj:isValid() then pcall(function() netObjs[string.format('%.0f', netId)] = obj.recordId end) end", 1, true) ~= nil)
end

-- Finding 31: ObjectLock / DoorState asked types.* about an unchecked netToObj handle.
do
  local OB = './openmw/files/data/scripts/mp/objects.lua'
  local unloaded = sandbox.staleObject('far')
  rawset(unloaded, 'isValid', function() return true end)
  local T = { Lockable = { objectIsInstance = function(o) return o.type == 'L' end, lock = function() end, unlock = function() end },
    Door = { objectIsInstance = function(o) return o.type == 'D' end, isOpen = function(o) return o.recordId == nil end } }
  local names = { isOwnEcho = function() return false end, resolveBody = function() return unloaded end, types = T,
    lockWatch = {}, scriptLockWatch = {}, doorPending = {}, doorStateWatch = {} }
  local lk = excerpt(OB, 'handlers.MP_ObjectLock = function(data)\n', '\n-- Phase 4: a script enabled', 'local handlers = {}',
    'return handlers.MP_ObjectLock', names)
  local dr = excerpt(OB, 'handlers.MP_DoorState = function(data)\n', '\n-- The merchant', 'local handlers = {}',
    'return handlers.MP_DoorState', names)
  check('ObjectLock and DoorState are where this test expects them', lk ~= nil and dr ~= nil)
  if lk and dr then
    local ok1 = pcall(lk(), { net = 1, lockLevel = 50 })
    local ok2 = pcall(dr(), { net = 1, open = true })
    check('ObjectLock and DoorState on a handle valid but not loaded here do nothing instead of throwing', ok1 and ok2)
  end
end

-- Findings 32 + 33: a stale puppet row was never re-attached; the grant applied half an entry.
do
  local AC = './openmw/files/data/scripts/mp/actors.lua'
  local attached, posed = {}, {}
  local function actor(id)
    local o = { id = id, isValid = function() return true end }
    function o:addScript() attached[#attached + 1] = id end
    function o:sendEvent(n) posed[#posed + 1] = id end
    return o
  end
  local A, B = actor('a'), actor('b')
  local unloaded = sandbox.staleObject('u'); rawset(unloaded, 'isValid', function() return true end)
  local pa = { ['k:a'] = { obj = sandbox.staleObject('a-old') } }
  local names = { core = { getRealTime = function() return 1 end }, batchesIn = 0, ghosts = { isGhostNet = function() return false end },
    actorOf = function(e) return e.o end, types = { Player = { objectIsInstance = function(o) return o.recordId == 'player' end } },
    refKeyOf = function(o) return 'k:' .. o.id end, puppetActors = pa, guard = freshGuard(),
    actors = { handlers = {}, cellKeyFor = function() return '0,0' end } }
  local mb = excerpt(AC, 'actors.handlers.MP_ActorMoveBatch = function(batch)\n', '\n-- The holder says an actor has LEFT', nil,
    'return actors.handlers.MP_ActorMoveBatch', names)
  check('MP_ActorMoveBatch is where this test expects it', mb ~= nil)
  if mb then
    local logged, ok = captureLog(function() mb()({ { o = unloaded }, { o = A }, 'junk', { o = B } }) end)
    check('ActorMoveBatch: an unloaded handle is isolated, a stale puppet row is re-attached, the later entries still pose',
      ok and pa['k:a'].obj == A and #attached == 2 and posed[1] == 'a' and posed[2] == 'b'
        and saidLine(logged, '[mp] entry ActorMoveBatch failed'), table.concat(attached, ','))
  end
  local ac = io.open(AC):read('*a')
  check('ActorAuthorityGrant applies each snapshot entry isolated and skips one missing a coordinate',
    ac:find("for _, a in ipairs(snap) do guard.entry('ActorAuthorityGrant.snapshot', function()", 1, true) ~= nil
      and ac:find("if type(a) ~= 'table' or type(a.x) ~= 'number' or type(a.y) ~= 'number' or type(a.z) ~= 'number' then return end", 1, true) ~= nil)
end

-- Finding 34: TradeApply's moveInto, mpRemoveSelfKill and PlayerStatsDynamic ran unguarded.
do
  local sent, built = {}, 0
  local inv = { getAll = function() return {} end }
  local names = { playerScript = function() return {} end, types = { Actor = { inventory = function() return inv end } },
    worldmp = { toLocal = function(x) return x end },
    world = { createObject = function(id) built = built + 1
      return { moveInto = function() if id == 'bad' then error('moveInto refused') end end } end },
    mp = { sendEvent = function(n, b) sent[#sent + 1] = n end } }
  local fn = excerpt('./openmw/files/data/scripts/mp/global.lua', '    MP_TradeApply = function(data)\n', '\n    end,\n',
    'local t = {', 'end }\nreturn t.MP_TradeApply', names)
  check('MP_TradeApply is where this test expects it', fn ~= nil)
  if fn then
    local logged, ok = captureLog(function() fn()({ id = 1, add = { { id = 'bad' }, { id = 'good' } } }) end)
    check('a refused moveInto in a trade still builds the rest and sends TradeApplied', ok and built == 2 and sent[1] == 'TradeApplied')
  end
  local g = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('mpRemoveSelfKill and PlayerStatsDynamic tolerate a gone script and a bar without c',
    g:find("pcall(function() data.obj:removeScript('scripts/mp/selfkill.lua') end)", 1, true) ~= nil
      and g:find('local revived = hpWas and hpWas <= 0 and hpNow and hpNow > 0', 1, true) ~= nil)
end

-- Finding 35: retry.teleport ran onLanded unguarded on the immediate path.
do
  package.loaded['scripts.mp.retry'] = nil
  local retry = require('scripts.mp.retry')
  local o = { id = 'r1', isValid = function() return true end, teleport = function() end }
  local ok, r = pcall(retry.teleport, o, '', { x = 0, y = 0, z = 0 }, function() error('follower gone') end)
  check('retry.teleport: a throwing onLanded on the immediate path does not throw out of the move', ok and r == true, tostring(r))
  package.loaded['scripts.mp.retry'] = nil
end

-- Finding 36: avatar.lua set hitHandlerRegistered before addOnHitHandler.
do
  local av = io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  local fn = av:match('local function registerHitVeto%(%)(.-)\nend\n') or ''
  check('avatar.lua marks the PvP veto registered only after addOnHitHandler succeeded',
    fn:find('local okAdd = pcall(I.Combat.addOnHitHandler', 1, true) ~= nil
      and fn:find('if okAdd then hitHandlerRegistered = true end', 1, true) ~= nil
      and not fn:find('    hitHandlerRegistered = true\n    I.Combat', 1, true))
end

-- Finding 37: the story licence was looked up by tostring(attackerId) ("5.0" under 5.4).
do
  local cb = io.open('./openmw/files/data/scripts/mp/combat.lua'):read('*a')
  local key = excerpt('./openmw/files/data/scripts/mp/combat.lua', 'local function pidKey(x)\n', '\ncombat.handlers.MP_StoryLicense', nil, 'return pidKey', {})
  check('combat.lua keys the story licence by pidKey (%.0f), never tostring of a wire id',
    key ~= nil and key()(5) == '5' and key()(5.0) == '5' and key()('5') == '5'
      and not cb:find('byPlayer[tostring(', 1, true) and select(2, cb:gsub('story%.byPlayer%[pidKey%(attackerId%)%]', '')) == 2)
end

-- Finding 38: per-player and per-object tables that nothing cleared.
do
  local ok, av = loadAvatarsForDocTests()
  if ok then
    av.avatarDocDirty[7] = true
    av.spellAddPending[7] = { obj = 'b', spells = {} }
    av.forgetPlayer(7)
    check('avatars.forgetPlayer clears the per-player rows a leave left behind', av.avatarDocDirty[7] == nil and av.spellAddPending[7] == nil)
  end
  package.loaded['scripts.mp.avatars'] = nil
  package.loaded['scripts.mp.retry'] = nil
  local retry = require('scripts.mp.retry')
  local refuse = true
  local o = { id = 'w1', isValid = function() return true end, recordId = 'r',
    teleport = function() if refuse then error('already teleporting') end end }
  local logged = captureLog(function()
    retry.teleport(o, '', 1)        -- refused: said
    refuse = false; retry.tick(1)   -- lands
    refuse = true; retry.teleport(o, '', 2) -- refused again, a new move: said again
  end)
  local n = 0
  for _, l in ipairs(logged) do if l:find('teleport refused for w1', 1, true) then n = n + 1 end end
  check('retry.lua forgets a warned object once its move resolved (the set no longer grows for the life of the world)', n == 2, 'said ' .. n)
  package.loaded['scripts.mp.retry'] = nil
  local g = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  local lw = g:match('MP_PlayerLeaveWorld = function%(data%)(.-)\n    end,') or ''
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check('PlayerLeaveWorld clears avatarPhase and the avatars rows; actors.lua prunes dead puppet rows',
    lw:find('avatarPhase[data.id] = nil', 1, true) ~= nil
      and lw:find('av.forgetPlayer(data.id)', 1, true) ~= nil
      and ac:find('if not (okV and v) then puppetActors[key] = nil end', 1, true) ~= nil)
end

-- Finding 42 (small items): downed.lua cleared dirty before publishing; onSelfState read only x;
-- the actor probes json.encode'd a NaN unguarded.
do
  package.loaded['scripts.mp.downed'] = nil
  local D = require('scripts.mp.downed')
  local fail, pub = true, nil
  local S = D.new({ now = function() return 1 end, send = function() end, sound = function() end,
    publish = function(snap) if fail then error('page bridge gone') end; pub = snap end })
  S.reset()
  local first = S.flush()
  fail = false
  local second = S.flush()
  check('downed.flush keeps a change whose publish threw and publishes it on the next flush', first == false and second == true and pub ~= nil)
  local pl = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local ac = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check("onSelfState requires x, y and z; the actor probes' json.encode is guarded",
    pl:find("if not e or type(e.x) ~= 'number' or type(e.y) ~= 'number' or type(e.z) ~= 'number' then return end", 1, true) ~= nil
      and not ac:find("\n%s+mp%.set%('actorProbe', json%.encode"))
  package.loaded['scripts.mp.downed'] = nil
end

-- Sweep (a)/(b): every entry script dispatches through guard.script, and the wire batches that
-- apply state isolate each entry.
do
  local MP = './openmw/files/data/scripts/mp/'
  local bare = {}
  for line in io.open('./openmw/files/data/mp.omwscripts'):read('*a'):gmatch('[^\n]+') do
    local f = line:match('^[%u,]+:%s*scripts/mp/([%w_]+%.lua)')
    if f then
      local src = io.open(MP .. f):read('*a')
      if not (src:find('\nreturn guard%.script%(') or src:find('return guard.script(script', 1, true)) then bare[#bare + 1] = f end
    end
  end
  check('every mp entry script returns its handlers through guard.script (one guarded dispatcher per script)', #bare == 0,
    table.concat(bare, ', '))
  local w = io.open(MP .. 'world.lua'):read('*a')
  local q = io.open(MP .. 'quests.lua'):read('*a')
  local g = io.open(MP .. 'global.lua'):read('*a')
  check('RecordsSync, JournalSync and MoveBatch apply each entry isolated',
    w:find("guard.entry('RecordsSync', applyRecord, entry)", 1, true) ~= nil
      and q:find("guard.entry('JournalSync.log', applyJournalEntry", 1, true) ~= nil
      and g:find("guard.entry('MoveBatch', function()", 1, true) ~= nil)
  -- RecordsSync, executed: the record after a refused one still lands.
  local applied = {}
  local rs = excerpt(MP .. 'world.lua', 'handlers.MP_RecordsSync = function(data)\n', '\nhandlers.MP_WorldCellReset', 'local handlers = {}',
    'return handlers.MP_RecordsSync', { guard = freshGuard(),
      applyRecord = function(e) if e.bad then error('createRecord refused') end; applied[#applied + 1] = e.id end })
  if rs then
    local logged, ok = captureLog(function() rs()({ records = { { id = 1 }, { bad = true }, { id = 3 } } }) end)
    check('RecordsSync: a refused record does not lose the ones after it', ok and #applied == 2 and applied[2] == 3
      and saidLine(logged, '[mp] entry RecordsSync failed'))
  end
end

-- Sweep (c): queues are taken, applied, and what failed is kept (with a bound).
do
  -- identity: the phase-2 record was taken off the queue and applied unguarded: a throw lost it
  -- and left `restoring` set for the session.
  fresh()
  local e = stubs.install({})
  local id = require('scripts.mp.identity')
  local boom = 0
  local record = setmetatable({ stats = { level = 4 } }, { __index = function(_, k)
    if k == 'appearance' and boom > 0 then boom = boom - 1; error('record unreadable') end
  end })
  id.applyRecord(record)
  boom = 1
  e.advance(1.0)
  local logged, ok, err = captureLog(function() id.equipRetryTick(e.now()) end)
  check('a phase-2 pass that throws does not throw out of equipRetryTick; it is said and not yet applied',
    ok and saidLine(logged, '[mp] onUpdate tick identity.applyPhase2 failed') and e.calls.testSet['restored'] ~= '1', tostring(err))
  id.equipRetryTick(e.now())
  check('...it is not retried in the same second', e.calls.testSet['restored'] ~= '1')
  e.advance(1.1)
  id.equipRetryTick(e.now())
  check('...and is applied on the retry a second later', e.calls.testSet['restored'] == '1' and e.calls.testSet['baselineReady'] == '1')
  -- A record that never applies: three tries, then it stops (fail closed, said).
  fresh()
  e = stubs.install({})
  id = require('scripts.mp.identity')
  record = setmetatable({}, { __index = function(_, k) if k == 'appearance' and boom > 0 then error('record unreadable') end end })
  boom = 0
  id.applyRecord(record)
  boom = 1
  local tries = 0
  logged, ok = captureLog(function()
    for _ = 1, 8 do e.advance(1.1); id.equipRetryTick(e.now()) end
  end)
  for _, l in ipairs(logged) do if l:find('rejoin restore FAILED three times', 1, true) then tries = tries + 1 end end
  check('a record that keeps throwing is given up after three tries, said once, broadcasts stay closed',
    ok and tries == 1 and rawget(record, '_mpTries') == 3 and e.calls.testSet['restored'] ~= '1')
  fresh()
end
do
  -- objects: a throw while building BarterDone skipped every live watch's last diff.
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  package.loaded['scripts.mp.guard'] = nil
  local env = stubs.install({})
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local objects = require('scripts.mp.objects')
  local me = { id = 'me' }
  objects.init({ playerFn = function() return me end, ownCellKeyFn = function() return '0,0' end, noticeFn = function() end })
  local merchant = { id = 'm1', recordId = 'arrille', contentFile = 'morrowind.esm', isValid = function() return true end }
  env.setInventory({ { recordId = 'gold_001', count = 100 } })
  objects.onBarterOpen(merchant, 'Barter')
  local realBody = objects.barterBody
  objects.barterBody = function() error('pack unreadable') end
  local logged, ok, err = captureLog(function() objects.onBarterClose() end)
  objects.barterBody = realBody
  local n = 0
  objects.onBarterClose()
  for _, ev in ipairs(env.calls.events) do if ev.name == 'BarterDone' then n = n + 1 end end
  check('onBarterClose: a throwing BarterDone is said, not thrown, and the session is still closed',
    ok and saidLine(logged, '[mp] entry barterClose.BarterDone failed') and n == 0, tostring(err))
  local o = io.open('./openmw/files/data/scripts/mp/objects.lua'):read('*a')
  local bc = o:match('function objects%.onBarterClose%(%)(.-)\nend') or ''
  check('...and the watches are ended after it, whatever it did',
    (bc:find("guard.entry('barterClose.BarterDone'", 1, true) or 1e9) < (bc:find('for id, watch in pairs(containerWatch)', 1, true) or 0))
  package.loaded['scripts.mp.objects'] = nil
  local q = io.open('./openmw/files/data/scripts/mp/quests.lua'):read('*a')
  check('MP_ScriptClasses applies its collected table guarded (the queue is cleared, the apply cannot throw out)',
    q:find("guard.entry('ScriptClasses', applyScriptClasses, t)", 1, true) ~= nil)
end

-- Sweep (c)/(d): module ticks run their sections isolated; queues are let go before (or only
-- after) what they feed, never between.
do
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  package.loaded['scripts.mp.guard'] = nil
  local env = stubs.install({})
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local objects = require('scripts.mp.objects')
  local OB = './openmw/files/data/scripts/mp/objects.lua'
  local o = io.open(OB):read('*a')
  local tick = o:match('\nfunction objects%.tick%(now%)\n(.-)\nend\n') or ''
  local missing = {}
  for _, n in ipairs({ 'containerRedo', 'enablePoll', 'containerOpenPending', 'flushScriptItemOps', 'equipPending', 'doorPending',
    'lockWatch', 'containerWatch', 'mirror' }) do
    if not tick:find("guard.step('objects." .. n .. "'", 1, true) then missing[#missing + 1] = n end
  end
  check('objects.tick runs each of its sections as an isolated step', #missing == 0, table.concat(missing, ', '))
  -- The lock watch, executed: an object valid but unreadable here is let go, the next one is read.
  local lw, sent = {}, {}
  local stale = { id = 'gone', isValid = function() return true end, unloaded = true }
  local good = { id = 'ok', isValid = function() return true end }
  local fn, err = excerpt(OB, '        for id, watch in pairs(lockWatch) do\n', '\n    end)\n\n    guard.step(\'objects.containerWatch\'',
    'local now = ...', nil, { lockWatch = lw, scriptLockWatch = {}, pairs = pairs, pcall = pcall,
      types = { Lockable = { isLocked = function(obj) if obj.unloaded then error('Object is not available') end; return true end,
        getLockLevel = function() return 40 end } },
      sendAddressed = function(name, obj, body) sent[#sent + 1] = name .. ':' .. obj.id .. ':' .. tostring(body.lockLevel) end })
  check('the lock watch loop is where this test expects it', fn ~= nil, tostring(err))
  if fn then
    lw.gone = { obj = stale, until_ = 1e9, locked = false }
    lw.ok = { obj = good, until_ = 1e9, locked = false }
    local ok, e = pcall(fn, 10)
    check('a lock watch on an object that cannot be read here is let go; the other watch still reports',
      ok and lw.gone == nil and lw.ok ~= nil and #sent == 1 and sent[1] == 'ObjectLock:ok:40', tostring(e) .. ' ' .. table.concat(sent, ','))
  end
  -- flushPackGains: a gain that cannot be reported does not poison every later flush.
  local fp = o:match('\nfunction objects%.flushPackGains%(now%)\n(.-)\nend\n') or ''
  check('flushPackGains takes its batch before building the report',
    (fp:find('local gains = packGains\n    packGains = {}', 1, true) or 1e9) < (fp:find('for _, id in ipairs(ids) do', 1, true) or 0))
  package.loaded['scripts.mp.objects'] = nil

  -- world.lua: the tick's parts are steps; explored cells are remembered once sent.
  local w = io.open('./openmw/files/data/scripts/mp/world.lua'):read('*a')
  local wt = w:match('\nfunction worldmp%.tick%(now%)\n(.-)\nend\n') or ''
  local wmissing = {}
  for _, n in ipairs({ 'tickRecordDeps', 'tickClock', 'tickRegion', 'tickWeather', 'tickMap', 'mirror' }) do
    if not wt:find("guard.step('worldmp." .. n .. "'", 1, true) then wmissing[#wmissing + 1] = n end
  end
  check('worldmp.tick runs each of its parts as an isolated step', #wmissing == 0, table.concat(wmissing, ', '))
  local pend, sentKeys, throwSend, flushes = { ['1,2'] = true }, {}, true, 0
  local names = { MAP_FLUSH = 1, lastMapFlush = -10, exploredPending = pend, exploredSent = sentKeys, pairs = pairs, ipairs = ipairs,
    mp = { sendEvent = function(_, body) flushes = flushes + 1; if throwSend then error('send refused') end end } }
  names.outbox = { send = names.mp.sendEvent } -- integration: the one-shot outbox carries it
  local tm, terr = excerpt('./openmw/files/data/scripts/mp/world.lua', 'local function tickMap(now)\n', '\n-- ====', nil, 'return tickMap', names)
  check('tickMap is where this test expects it', tm ~= nil, tostring(terr))
  if tm then
    local tickMap = tm()
    local ok1 = pcall(tickMap, 0)
    throwSend = false
    local ok2 = pcall(tickMap, 5)
    check('tickMap: a send that threw leaves the cells pending and unsent; the next flush sends them',
      not ok1 and ok2 and flushes == 2 and sentKeys['1,2'] == true, 'flushes=' .. flushes)
  end

  -- global.lua: notices are taken then sent one by one; the cell-change fan-out is isolated.
  local g = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  local got = {}
  local player = { sendEvent = function(_, name, n) if n.text == 'bad' then error('cannot serialize') end; got[#got + 1] = n.text end }
  local queue = { { text = 'a' }, { text = 'bad' }, { text = 'c' } }
  local fnN, errN = excerpt('./openmw/files/data/scripts/mp/global.lua', 'local function flushNotices()\n', '\n-- Human-readable reasons',
    'local pendingNotices = ...', 'flushNotices(); return pendingNotices',
    { guard = freshGuard(), playerScript = function() return player end, ipairs = ipairs })
  check('flushNotices is where this test expects it', fnN ~= nil, tostring(errN))
  if fnN then
    local left
    local logged, ok = captureLog(function() left = fnN(queue) end)
    check('flushNotices: a notice that cannot be sent is dropped and said; the others are sent; the queue is empty',
      ok and #got == 2 and got[1] == 'a' and got[2] == 'c' and type(left) == 'table' and #left == 0
        and saidLine(logged, '[mp] entry notice failed'), table.concat(got, ','))
  end
  local pt = g:match('\nlocal function puppetTick%(%)\n(.-)\nend\n') or ''
  check('puppetTick fans a cell change out as isolated steps (the cell is remembered before them)',
    pt:find("guard.step('puppetTick.refreshVisibility', refreshVisibility)", 1, true) ~= nil
      and pt:find("guard.step('puppetTick.quests.onCellChanged', quests.onCellChanged)", 1, true) ~= nil
      and pt:find("guard.step('puppetTick.worldmp.onCellEntered', worldmp.onCellEntered, key)", 1, true) ~= nil
      and pt:find("guard.step('puppetTick.mirrorPuppets', mirrorPuppets)", 1, true) ~= nil)
  local st = g:match('\nlocal function selfStatesTick%(%)\n(.-)\nend\n') or ''
  check('selfStatesTick reads the inventory before it lets the queued states go',
    (st:find('types.Actor.inventory(player)', 1, true) or 1e9) < (st:find('pendingSelfStates = nil', 1, true) or 0))
end

-- Sweep (e): rows keyed by an object id are let go when the object is.
do
  local AC = './openmw/files/data/scripts/mp/actors.lua'
  local a = io.open(AC):read('*a')
  local np = {}
  local fn, err = excerpt(AC, '        for oid, o in pairs(netPending) do\n', '        -- Re-assert server truth', nil, nil,
    { netPending = np, pairs = pairs, pcall = pcall })
  check('the netPending prune is where this test expects it', fn ~= nil, tostring(err))
  if fn then
    np.live = { count = 1, isValid = function() return true end }
    np.expired = { count = 0, isValid = function() return true end }
    np.removed = sandbox.staleObject('removed')
    np.unreadable = setmetatable({ isValid = function() return true end }, { __index = function() error('Object is not available') end })
    local ok, e = pcall(fn)
    check('netPending lets go of a removed body and an expired summon; a live or unreadable one keeps its row (never asked twice)',
      ok and np.live ~= nil and np.unreadable ~= nil and np.expired == nil and np.removed == nil, tostring(e))
  end
  local reset = a:match('\nfunction actors%.reset%(%)\n(.-)\nend\n') or ''
  check('actors.reset forgets netPending, movedTo and pendingDeaths with the session (objects.reset forgot the net ids)',
    reset:find('netPending = {}', 1, true) ~= nil and reset:find('movedTo = {}', 1, true) ~= nil and reset:find('pendingDeaths = {}', 1, true) ~= nil
      and a:find('netPending[obj.id] = obj', 1, true) ~= nil)
  local OB = './openmw/files/data/scripts/mp/objects.lua'
  local ps = { [1] = { isValid = function() return true end }, [2] = sandbox.staleObject('gone'), [7] = { isValid = function() error('x') end } }
  local fnP, errP = excerpt(OB, '    for tempId, obj in pairs(pendingSpawns) do\n        local okV', "\n    guard.step('objects.mirror'", nil, nil,
    { pendingSpawns = ps, pairs = pairs, pcall = pcall })
  check('the pendingSpawns prune is where this test expects it', fnP ~= nil, tostring(errP))
  if fnP then
    local ok, e = pcall(fnP)
    check('pendingSpawns lets go of a spawn whose object is gone; one still waiting keeps its row',
      ok and ps[1] ~= nil and ps[2] == nil and ps[7] == nil, tostring(e))
  end
end

-- OT3-590 (s117): a follower carried through a door is teleported from an event handler, so the
-- held cell's tick that frame sees it at count 0 in the old cell. Its row must survive that frame
-- so the next one reports ActorCellChange; a body still at count 0 after the grace is gone.
do
  local AC = './openmw/files/data/scripts/mp/actors.lua'
  local sent = {}
  local cell = { actors = {} }
  local names = {
    cell = cell, cellKey = '-2,-9', epoch = 4, pairs = pairs, pcall = pcall,
    cellKeyOf = function(c) return c end,
    withAddr = function(b, o) b.ref = o.ref; return b end,
    mp = { sendEvent = function(n, d) sent[#sent + 1] = { name = n, data = d } end },
  }
  local fn, err = excerpt(AC, '    local TELEPORT_GRACE_S = 2\n', "    -- OT3-268: each variant's pose joins", nil, nil, names)
  check('the left-cell loop is where this test expects it', fn ~= nil, tostring(err))
  if fn then
    local fol = { ref = 'fargoth', count = 0, cell = '-2,-9', position = { x = 1, y = 2, z = 3 }, isValid = function() return true end }
    local summon = { ref = 'skel', count = 0, cell = '-2,-9', position = { x = 0, y = 0, z = 0 }, isValid = function() return true end }
    cell.actors.f = { obj = fol, seen = 9.95 }
    cell.actors.s = { obj = summon, seen = 9.95, netId = 77 }
    names.now = 10
    local ok, e = pcall(fn)
    check('a count-0 body (mid-teleport) keeps its row the frame it is moved; nothing is said yet',
      ok and cell.actors.f ~= nil and cell.actors.s ~= nil and #sent == 0, tostring(e))
    fol.count, fol.cell = 1, "seyda neen, census and excise warehouse"
    names.now = 10.05
    ok, e = pcall(fn)
    local cc
    for _, m in ipairs(sent) do if m.name == 'ActorCellChange' then cc = m.data end end
    check('the next frame it stands in the interior and ActorCellChange names it (the door-carried follower, s117)',
      ok and cc ~= nil and cc.ref == 'fargoth' and cc.toCellKey == "seyda neen, census and excise warehouse"
        and cc.cellKey == '-2,-9' and cc.x == 1, tostring(e))
    names.now = 12.5
    ok, e = pcall(fn)
    local del
    for _, m in ipairs(sent) do if m.name == 'ObjectDelete' then del = m.data end end
    check('a body still at count 0 past the grace (an expired summon) is gone: row dropped, a named one deleted',
      ok and cell.actors.s == nil and del ~= nil and del.net == 77, tostring(e))
  end
end

-- Sweep (f): a table key built with tostring() or '..' from a number reads '5' under LuaJIT (the
-- peer) and '5.0' under Lua 5.4 (the browser) when the number arrived over the wire as a double
-- (finding 9, finding 37). Every `[tostring(...)]` index left in mp/*.lua was reviewed as a
-- string by construction (an object id, an active-spell id, a reason word, an account key); a
-- wire id is keyed with '%.0f'. A NEW one fails here until it is reviewed and the count raised.
do
  -- avatars.lua 5 (integration): the PvpPairs policy and the OT3-500 border set (AvatarCanonical
  -- off list), peer-only (LuaJIT: tostring(7.0) == '7'), keyed and read back the same way.
  local REVIEWED = { ['scriptfx.lua'] = 2, ['identity.lua'] = 2, ['objects.lua'] = 3, ['social.lua'] = 1, ['global.lua'] = 1,
    ['avatars.lua'] = 5 }
  local over = {}
  local p = io.popen('ls ./openmw/files/data/scripts/mp/*.lua')
  for f in p:lines() do
    local nm = f:match('[^/]+$')
    local n = 0
    for line in io.open(f):read('*a'):gmatch('[^\n]+') do
      if not line:match('^%s*%-%-') and line:find('[tostring(', 1, true) then n = n + 1 end
    end
    if n > (REVIEWED[nm] or 0) then over[#over + 1] = nm .. ' has ' .. n .. ' (reviewed ' .. (REVIEWED[nm] or 0) .. ')' end
  end
  p:close()
  check("every '[tostring(...)]' table key in mp/*.lua is a reviewed string site (a wire id is keyed with %.0f)", #over == 0, table.concat(over, '; '))
  -- unpack / table.unpack: both names exist in the sandbox on both builds (luastate.cpp aliases them).
  local ls = io.open('./openmw/components/lua/luastate.cpp')
  if ls then
    local src = ls:read('*a'); ls:close()
    check('luastate.cpp aliases unpack and table.unpack both ways (LuaJIT has one, 5.4 the other)',
      src:find('sol["unpack"] = sol["table"]["unpack"]', 1, true) ~= nil and src:find('sol["table"]["unpack"] = sol["unpack"]', 1, true) ~= nil)
  end
end

local hookLine = ''
-- Interface hooks are outside the script's dispatcher: guard.hook for one whose failure must not
-- veto (the party skill bonus); the vetoing ones (pickup, PvP hit, ghost) stay bare on purpose.
do
  local guard = freshGuard()
  local h = guard.hook('t.hook', function(a, b) if a == 'boom' then error('x') end; return b end)
  local r1, r2
  local logged, ok = captureLog(function() r1 = h('fine', 7); r2 = h('boom', 7) end)
  check('guard.hook passes arguments and the result through; a throw is said and answers nil (no veto)',
    ok and r1 == 7 and r2 == nil and saidLine(logged, '[mp] handler t.hook failed'))
  local so = io.open('./openmw/files/data/scripts/mp/social.lua'):read('*a')
  check('the party skill-gain hook runs through guard.hook (a throw there cost the player the skill use)',
    so:find("I.SkillProgression.addSkillUsedHandler(guard.hook('social.skillUsed', function(_, params)", 1, true) ~= nil)
  -- The count of hooks handed to builtin interfaces, so a new one is looked at.
  local n, sites = 0, {}
  local p = io.popen('ls ./openmw/files/data/scripts/mp/*.lua')
  for f in p:lines() do
    local ln = 0
    for line in io.open(f):read('*a'):gmatch('([^\n]*)\n') do
      ln = ln + 1
      if not line:match('^%s*%-%-') and line:find('I%.%w+%.add%w*Handler%w*[%(,]') then
        n = n + 1; sites[#sites + 1] = f:match('[^/]+$') .. ':' .. ln
      end
    end
  end
  p:close()
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('the teleport-door overlay hook runs through guard.hook (a throw there kept the door shut)',
    gl:find("I.Activation.addHandlerForType(types.Door, guard.hook('global.doorCellLoad', function(door, actor)", 1, true) ~= nil)
  check('interface hooks in mp/*.lua: 10 reviewed sites (4 guarded: skillUsed, weapon-use gate (OT3-447), companion onHit, door overlay; 6 veto by design: pickup, NPC dialogue lock, ghost x2, PvP veto, puppet hit)',
    n == 10, n .. ': ' .. table.concat(sites, ' '))
  hookLine = string.format('\nhooks:    %d handed to builtin interfaces: 4 guarded (guard.hook / pcall body), %d bare on purpose (a throw vetoes: fail closed)', n, n - 4)
  package.loaded['scripts.mp.guard'] = nil
end

-- THE COUNT (OT3-278): every entry script of mp.omwscripts is LOADED here under permissive
-- stubs and each function of its engineHandlers / eventHandlers is asked guard.isGuarded (a
-- handler outside the dispatcher is a FAIL). The tick steps are counted from the source: a step
-- is isolated when it runs through guard.step / tickStep / the onFrame step(); a frame handler
-- with no isolated step inside is one chain (a throw skips the rest of that body, that frame).
local guardSummary
do
  local MP = './openmw/files/data/scripts/mp/'
  local OPENMW = { 'core', 'types', 'util', 'interfaces', 'mp', 'self', 'ui', 'async', 'input', 'nearby', 'world', 'storage',
    'camera', 'ambient', 'debug', 'postprocessing', 'animation', 'vfs', 'markup', 'menu' }
  local function loadEntry(file, system)
    for k in pairs(package.loaded) do if type(k) == 'string' and k:find('^scripts%.mp%.') then package.loaded[k] = nil end end
    stubs.install({ system = system })
    local anything = anythingValue()
    local seen = {}
    local function permissive(t)
      if type(t) ~= 'table' or seen[t] then return end
      seen[t] = true
      for _, v in pairs(t) do permissive(v) end
      local old = getmetatable(t)
      local oldIndex = old and old.__index
      setmetatable(t, { __index = function(tbl, k)
        if oldIndex then
          local v
          if type(oldIndex) == 'function' then v = oldIndex(tbl, k) else v = oldIndex[k] end
          if v ~= nil then return v end
        end
        return anything
      end })
    end
    for _, n in ipairs(OPENMW) do
      local name = 'openmw.' .. n
      if type(package.loaded[name]) == 'table' then permissive(package.loaded[name]) else package.loaded[name] = anything end
    end
    local guard = require('scripts.mp.guard')
    local script
    local _, ok, err = captureLog(function() script = dofile(MP .. file) end)
    return ok and script or nil, guard, err
  end
  local entries = {}
  for line in io.open('./openmw/files/data/mp.omwscripts'):read('*a'):gmatch('[^\n]+') do
    local kind, f = line:match('^([%u,]+):%s*scripts/mp/([%w_]+%.lua)')
    if f then entries[#entries + 1] = { file = f, kind = kind } end
  end
  local hG, hU, bare, notLoaded, perScript = 0, 0, {}, {}, {}
  for _, e in ipairs(entries) do
    local script, guard, err = loadEntry(e.file, e.kind == 'GLOBAL')
    if type(script) ~= 'table' then notLoaded[#notLoaded + 1] = e.file .. ': ' .. tostring(err)
    else
      local g, u = 0, 0
      for _, tname in ipairs({ 'engineHandlers', 'eventHandlers' }) do
        for name, fn in pairs(script[tname] or {}) do
          if type(fn) == 'function' then
            if guard.isGuarded(fn) then g = g + 1 else u = u + 1; bare[#bare + 1] = e.file .. ' ' .. tname .. '.' .. tostring(name) end
          end
        end
      end
      hG, hU = hG + g, hU + u
      perScript[#perScript + 1] = string.format('%s %d', e.file:gsub('%.lua$', ''), g)
    end
  end
  for k in pairs(package.loaded) do if type(k) == 'string' and k:find('^scripts%.mp%.') then package.loaded[k] = nil end end
  check('every entry script of mp.omwscripts loads whole under the stubs (the handler count is of the real tables)',
    #notLoaded == 0, table.concat(notLoaded, ' | '))
  check('every engine and event handler of every entry script runs through the guarded dispatcher', hU == 0, table.concat(bare, ', '))

  -- Tick steps, from the source.
  local stepSites, perFrame, bareTotal = 0, {}, 0
  local files = {}
  local p = io.popen('ls ' .. MP .. '*.lua')
  for f in p:lines() do files[#files + 1] = f end
  p:close()
  local function isStep(l)
    return l:find('^%s*tickStep%(') or l:find('^%s*step%(') or l:find('guard%.step%(') or l:find("guard%.log%('onUpdate tick'")
  end
  for _, path in ipairs(files) do
    for l in io.open(path):read('*a'):gmatch('[^\n]+') do
      if not l:find('^%s*%-%-') and not l:find('^function guard%.step') and not l:find('^local tickStep') and isStep(l) then
        stepSites = stepSites + 1
      end
    end
  end
  -- The frame handlers of the entry scripts (onUpdate / onFrame bodies): the steps each runs
  -- isolated, and the call statements it runs bare (neither a step nor a pcall; a throw in one
  -- skips the rest of that body for that frame -- the handler itself is still guarded).
  local unparsed = {}
  for _, e in ipairs(entries) do
    local src = io.open(MP .. e.file):read('*a')
    for _, h in ipairs({ 'onUpdate', 'onFrame' }) do
      local body
      local fnName = src:match('\n%s+' .. h .. ' = ([%w_]+),')
      if fnName then body = src:match('\nlocal function ' .. fnName .. '%(.-\n(.-)\nend\n')
      else
        local indent, rest = src:match('\n(%s+)' .. h .. ' = [^\n]*\n(.*)')
        if indent then body = rest:match('^(.-)\n' .. indent .. 'end') end
      end
      local name = e.file:gsub('%.lua$', '') .. '.' .. h
      if body then
        local steps, calls = 0, 0
        for l in body:gmatch('[^\n]+') do
          if l:find('^%s*%-%-') then -- a comment
          elseif isStep(l) then steps = steps + 1
          elseif (l:find('^%s*[%w_.:]+%(.*%)%s*$') or l:find('^%s*[%w_.:]+%(.*%)%s*%-%-'))
            and not l:find('^%s*pcall%(') and not l:find('^%s*print%(') then calls = calls + 1 end
        end
        bareTotal = bareTotal + calls
        perFrame[#perFrame + 1] = string.format('%s %d/%d', name, steps, calls)
      elseif src:find('\n%s+' .. h .. ' = ') then unparsed[#unparsed + 1] = name end
    end
  end
  check('the tick count found the body of every onUpdate / onFrame of the entry scripts', #unparsed == 0, table.concat(unparsed, ', '))
  local gsrc, psrc = io.open(MP .. 'global.lua'):read('*a'), io.open(MP .. 'player.lua'):read('*a')
  check('global.onUpdate and player.onFrame run no tick bare: every one is a step',
    (table.concat(perFrame, ' '):find('global.onUpdate %d+/0 ')) ~= nil and (table.concat(perFrame, ' ') .. ' '):find('player.onFrame %d+/0 ') ~= nil
      and gsrc:find("tickStep('reconcile.nextFrame', reconcile.nextFrame)", 1, true) ~= nil and psrc:find("step('movementTick', movementTick)", 1, true) ~= nil,
    table.concat(perFrame, ', '))
  guardSummary = string.format(
    'handlers: %d guarded, %d unguarded  (%s)\nticks:    %d guarded step sites (guard.step / tickStep / onFrame step), %d unguarded call statements in frame-handler bodies\n          per frame handler, steps/bare calls: %s',
    hG, hU, table.concat(perScript, ', '), stepSites, bareTotal, table.concat(perFrame, ', '))
end

-- The helpers beside a puppet's / an avatar's motion run isolated: a helper that throws every
-- frame no longer freezes the body (the rest of onUpdate was skipped, frame after frame).
do
  local names = { 'openmw.core', 'openmw.self', 'openmw.types', 'openmw.interfaces', 'openmw.mp', 'openmw.animation', 'scripts.mp.interp', 'scripts.mp.guard' }
  local saved = {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  local played, now = {}, 10
  local vec = function(x, y, z) return { x = x, y = y, z = z } end
  package.loaded['openmw.core'] = { getRealTime = function() return now end, sendGlobalEvent = function() end,
    sound = { playSound3d = function() end } }
  package.loaded['openmw.self'] = { object = {}, controls = {}, position = vec(0, 0, 0),
    rotation = { getYaw = function() return 0 end, getPitch = function() return 0 end }, enableAI = function() end }
  package.loaded['openmw.types'] = {
    Actor = { STANCE = { Nothing = 0, Weapon = 1, Spell = 2 }, getStance = function() return 1 end, setStance = function() end,
      stats = { dynamic = { health = function() return { base = 20, current = 20 } end, magicka = function() return nil end, fatigue = function() return nil end } } },
    Creature = { objectIsInstance = function() return true end },
  }
  package.loaded['openmw.interfaces'] = {}
  package.loaded['openmw.mp'] = mpStub({ set = function() end, takeMagicHits = function() return 5 end }) -- '#hits' of a number throws
  package.loaded['openmw.animation'] = { PRIORITY = { Weapon = 5, Hit = 4, WeaponLowerBody = 1 }, BONE_GROUP = { LowerBody = 0, Torso = 1, LeftArm = 2, RightArm = 3 }, hasGroup = function(_, g) return g == 'attack1' end,
    playBlended = function(_, group) played[#played + 1] = group end }
  package.loaded['scripts.mp.interp'] = nil
  package.loaded['scripts.mp.guard'] = nil
  local pup = dofile('./openmw/files/data/scripts/mp/puppet.lua')
  pup.engineHandlers.onInit({ actorKey = 'o:rat' })
  local pose = function(fl) return { x = 0, y = 0, z = 0, yaw = 0, pitch = 0, flags = fl, t = now } end
  local logged, ok, err = captureLog(function()
    pup.eventHandlers.MP_Pose(pose(16)); pup.engineHandlers.onUpdate(0.5)
    now = now + 0.05; pup.eventHandlers.MP_Pose(pose(24))
    now = now + 0.05; pup.eventHandlers.MP_Pose(pose(16))
    now = now + 0.5; pup.engineHandlers.onUpdate(0.5)
  end)
  check('puppet.onUpdate: a helper that throws every frame (forwardMagicHits) is said as a tick, and the body still plays its poses',
    ok and saidLine(logged, '[mp] onUpdate tick puppet.forwardMagicHits failed') and not saidLine(logged, '[mp] handler onUpdate failed')
      and #played == 1 and played[1] == 'attack1', tostring(err) .. ' played=' .. table.concat(played, ' ') .. ' | ' .. table.concat(logged, ' | '))
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
  local a = io.open('./openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  check('avatar.onUpdate runs equipTick, fallProbe and the hit-veto registration as isolated steps',
    a:find("guard.step('avatar.equipTick', equipTick, core.getRealTime())", 1, true) ~= nil
      and a:find("guard.step('avatar.fallProbe', fallProbe)", 1, true) ~= nil
      and a:find("guard.step('avatar.registerHitVeto', registerHitVeto)", 1, true) ~= nil)
end


-- ============================================================ OT3-278: the one-shot outbox
print('OT3-278 outbox.lua / net.lua -- one-shots held until acked, replayed in order before the sync, liveness on silence')
do
  -- A session driven through net.lua's real handlers, with ONE recorder for the JSON and the
  -- events so their relative order can be asserted.
  local function session(oseq, opts)
    fresh()
    package.loaded['scripts.mp.quests'] = nil
    local e = stubs.install(opts or {})
    local json = require('scripts.mp.json')
    local wire = {}
    e.mp.sendJson = function(str) wire[#wire + 1] = { json = json.decode(str) } end
    e.mp.sendEvent = function(name, body) wire[#wire + 1] = { name = name, body = body }; return true end
    local net = require('scripts.mp.net')
    local ob = require('scripts.mp.outbox')
    local notices = {}
    net.noticeFn = function(t) notices[#notices + 1] = t end
    local function welcome(seq, char)
      net.onOpen()
      net.onJson(json.encode({ t = 'SessionHelloOk', serverName = 'test' }))
      net.onJson(json.encode({ t = 'SessionWelcome', playerId = 7, sessionToken = 'tok', motd = '',
        characters = {}, characterId = char or 'c1', flags = { oseq = seq } }))
    end
    welcome(oseq)
    local function events(name)
      local out = {}
      for _, w in ipairs(wire) do if w.name == name then out[#out + 1] = w.body end end
      return out
    end
    local function ping(t) net.onJson(json.encode({ t = t or 'SessionPong', clientTime = 0, seq = 0 })) end
    return { e = e, net = net, ob = ob, wire = wire, events = events, welcome = welcome, notices = notices, ping = ping }
  end

  -- The hello says so; an older server (no oseq in the Welcome) leaves it off: direct, unstamped.
  local s = session(nil)
  local hello
  for _, w in ipairs(s.wire) do if w.json and w.json.t == 'SessionHello' then hello = w.json end end
  check('the hello offers the outbox (outbox = 1)', hello ~= nil and hello.outbox == 1)
  s.ob.send('JournalEntry', { questId = 'q', index = 10 })
  local je = s.events('JournalEntry')
  check('an older server: the event goes out directly, without a stamp, and nothing is held',
    #je == 1 and je[1].oseq == nil and s.ob.depth() == 0 and not s.ob.enabled())
  s = session(nil, { system = true })
  hello = nil
  for _, w in ipairs(s.wire) do if w.json and w.json.t == 'SessionHello' then hello = w.json end end
  check('a sim peer does not offer it', hello ~= nil and hello.outbox == nil)

  s = session(5)
  s.ob.send('JournalEntry', { questId = 'q', index = 10 })
  s.ob.send('GlobalVarUpdate', { name = 'g', value = 1, seq = 1 })
  je = s.events('JournalEntry')
  check("stamps continue above the Welcome's applied seq, and the event goes out at once",
    #je == 1 and je[1].oseq == 6 and s.events('GlobalVarUpdate')[1].oseq == 7 and s.ob.depth() == 2)
  s.net.onJson(require('scripts.mp.json').encode({ t = 'Ack', seq = 6 }))
  check('a cumulative Ack drops what it covers', s.ob.depth() == 1)

  -- Bounded: count (and bytes), oldest first, said once.
  s.ob.MAX_COUNT = 5
  for i = 1, 8 do s.ob.send('TopicsLearned', { topics = { 't' .. i } }) end
  check('a full outbox drops the OLDEST and says so', s.ob.depth() == 5 and s.e.calls.testSet['outboxDropped'] == '4'
    and #s.notices == 1, tostring(s.ob.depth()) .. ' ' .. tostring(s.e.calls.testSet['outboxDropped']))
  s.ob.MAX_COUNT = 400
  local big = string.rep('x', 4096)
  for _ = 1, 60 do s.ob.send('ScriptEffect', { cellKey = 'c', kind = 'x', note = big }) end
  check('...and by bytes: 60 x 4 KB do not all stay', s.ob.depth() < 65 and s.ob.depth() >= 1, tostring(s.ob.depth()))

  -- REPLAY: the connection dies silently; one-shots keep coming (held, not into the dead socket);
  -- the redial replays every un-acked one in order, after SessionReady, before anything newer.
  s = session(0)
  s.ob.send('JournalEntry', { questId = 'a', index = 10 })   -- 1, sent into the dead socket
  s.net.onClose()                                             -- noticed: Reconnecting
  s.ob.send('JournalEntry', { questId = 'a', index = 20 })   -- 2, held
  s.ob.send('FactionUpdate', { factionId = 'f', rank = 2 })  -- 3, held
  check('while not Joined nothing goes on the wire', #s.events('JournalEntry') == 1 and s.ob.depth() == 3)
  local mark = #s.wire
  s.welcome(1) -- the server applied #1 (its ack was lost)
  local order = {}
  for i = mark + 1, #s.wire do
    local w = s.wire[i]
    order[#order + 1] = w.json and w.json.t or (w.name .. '#' .. tostring(w.body.oseq))
  end
  local got = table.concat(order, ',')
  check('the replay follows SessionReady, in seq order, without what the Welcome covers',
    got:find('SessionReady,JournalEntry#2,FactionUpdate#3', 1, true) ~= nil and got:find('#1', 1, true) == nil, got)
  s.ob.send('JournalEntry', { questId = 'a', index = 30 })
  je = s.events('JournalEntry')
  check('a new one-shot goes behind the replay (#4)', je[#je].oseq == 4)

  -- No replay storm: pacing within the server's msg budget, and nothing sent twice per connection.
  s = session(0)
  s.net.onClose()
  for i = 1, 70 do s.ob.send('ItemGain', { items = { { id = 'x', n = i } } }) end
  s.welcome(0)
  local n1 = #s.events('ItemGain')
  for _ = 1, 10 do s.net.tick() end -- frames in the same instant: no new budget
  local n2 = #s.events('ItemGain')
  s.e.advance(1); s.net.tick()
  local n3 = #s.events('ItemGain')
  s.e.advance(5); s.net.tick()
  local n4 = #s.events('ItemGain')
  check('the replay is paced (a burst, then ~20/s) and never resends what this connection carried',
    n1 == s.ob.REPLAY_BURST and n2 == n1 and n3 == n1 + 20 and n4 == 70, string.format('%d %d %d %d', n1, n2, n3, n4))

  -- Another character's held events never reach this one.
  s = session(0)
  s.net.onClose()
  s.ob.send('JournalEntry', { questId = 'a', index = 10 })
  s.welcome(0, 'c2')
  check('a Welcome for another character empties the outbox', s.ob.depth() == 0 and #s.events('JournalEntry') == 0)

  -- An older server after a drop: what was held goes once, unstamped.
  s = session(0)
  s.net.onClose()
  s.ob.send('JournalEntry', { questId = 'a', index = 10 })
  s.welcome(nil)
  je = s.events('JournalEntry')
  check('rolled back to an older server: held events go once without a stamp', #je == 1 and je[1].oseq == nil and s.ob.depth() == 0)

  -- After the ack, a replayed cell edit asks for the cell again (the resume sent the older one).
  s = session(0)
  s.net.onClose()
  s.ob.send('ObjectLock', { cellKey = 'Balmora', lockLevel = 50 })
  s.welcome(0)
  check('no resync before the ack', #s.events('ResyncRequest') == 0)
  s.net.onJson(require('scripts.mp.json').encode({ t = 'Ack', seq = 1 }))
  local rs = s.events('ResyncRequest')
  check('the ack covering a replayed cell edit asks for that cell again', #rs == 1 and rs[1].cellKey == 'Balmora')

  -- LIVENESS. Silence, measured in capped real-time steps: a long frame or a throttled tab adds
  -- at most 1 s per tick; only continuous silence reaches 12 s.
  s = session(0)
  local d0 = s.e.calls.disconnects
  s.net.tick()
  s.e.advance(9); s.net.tick()                    -- one 9 s frame (a cell load)
  s.ping()                                        -- its pong lands
  for _ = 1, 6 do s.e.advance(8); s.net.tick() end -- six more 8 s frames, nothing read in between
  check('a 9 s frame and six 8 s frames (57 s, nothing received) are not 12 s of silence', s.e.calls.disconnects == d0)
  s.ping()
  for _ = 1, 30 do s.e.advance(60); s.net.tick(); s.ping() end -- its pong between ticks
  check('a hidden tab answered between its ticks stays connected', s.e.calls.disconnects == d0)
  local pings = 0
  for _, w in ipairs(s.wire) do if w.json and w.json.t == 'SessionPing' then pings = pings + 1 end end
  check('Joined: a SessionPing goes out every few seconds (the heartbeat any server answers)', pings >= 30, tostring(pings))
  s.ob.send('JournalEntry', { questId = 'z', index = 5 })
  for _ = 1, 26 do s.e.advance(0.5); s.net.tick() end -- 13 s of real silence at 2 fps
  check('13 s of continuous silence hangs up (and the redial follows from onClose)', s.e.calls.disconnects == d0 + 1)
  s.net.onClose()
  check('...the one-shot sent into the dead socket is still held', s.ob.depth() == 1 and s.net.state == 'Reconnecting',
    tostring(s.ob.depth()) .. ' ' .. tostring(s.net.state))
end

print('OT3-278 quests.lua -- the sync does not regress what the client still holds un-acked')
do
  local e, q, stages = questEnv()
  local ob = require('scripts.mp.outbox')
  ob.onWelcome(10, 'c1'); ob.onReady()
  q.handlers.MP_JournalSync({ quests = {}, journalLog = {} }) -- this session's first sync
  stages.mq = 40
  q.onQuestUpdate('mq', 40) -- the player finishes a step; #11 goes into a socket that is already dead
  ob.onLost()
  q.reset()
  ob.onWelcome(10, 'c1'); ob.onReady() -- the server never saw #11
  q.handlers.MP_JournalSync({ quests = { mq = 20, other = 5 }, journalLog = {}, oseq = 10 })
  check("a stage still in the outbox above the sync's seq is kept, not regressed", stages.mq == 40, tostring(stages.mq))
  check("...while a quest with nothing pending takes the server's stage (staff edit, party credit)", stages.other == 5)
  ob.ack(11)
  q.handlers.MP_JournalSync({ quests = { mq = 20 }, journalLog = {}, oseq = 11 })
  check("once the sync includes it (oseq >= the stamp) the server's word holds again", stages.mq == 20, tostring(stages.mq))
  -- Story globals, the same rule.
  ob.send('GlobalVarUpdate', { name = 'questglob', value = 3, seq = 9 })
  q.handlers.MP_GlobalVarSync({ globals = { questglob = 1, otherglob = 7 }, oseq = 11 })
  check('a story global with an un-acked write keeps its value; the others restore',
    e.globals.questglob == nil and e.globals.otherglob == 7, tostring(e.globals.questglob) .. ' ' .. tostring(e.globals.otherglob))
  -- Factions and the bounty from the Welcome's record, the same rule.
  local ranks = {}
  q.handlers.MP_FactionUpdate = function(d) ranks[d.factionId] = d.rank end
  ob.send('FactionUpdate', { factionId = 'fg', rank = 3 })
  q.restoreStanding({ factions = { fg = { rank = 1 }, mg = { rank = 2 } } }, 11)
  check('restoreStanding skips a faction with an un-acked change and applies the others', ranks.fg == nil and ranks.mg == 2)
end

print('OT3-278 reconcile.lua -- a warm resume touches only the ids the server changed, both ways')
do
  fresh()
  stubs.install({})
  package.loaded['scripts.mp.reconcile'] = nil
  local R = require('scripts.mp.reconcile')
  local held = { potion = 2, sword = 1, arrow = 10 }
  local inv = {
    countOf = function(_, id) return held[id] or 0 end,
    getAll = function()
      local out = {}
      for id, n in pairs(held) do
        out[#out + 1] = { recordId = id, count = n, remove = function(_, k) held[id] = held[id] - k end }
      end
      return out
    end,
  }
  local r = R.reconcileInventory({ inventory = inv, key = nil, shed = true, onlyListed = true,
    items = { { id = 'arrow', n = 4 }, { id = 'sword', n = 0 } },
    createObject = function() return nil end })
  check('the listed ids take the doc count (down to 0); an unlisted spent potion is not granted back',
    held.arrow == 4 and held.sword == 0 and held.potion == 2 and r.added == 0,
    string.format('arrow %s sword %s potion %s', tostring(held.arrow), tostring(held.sword), tostring(held.potion)))
  package.loaded['scripts.mp.reconcile'] = nil
end

print('OT3-278 objects.lua / actors.lua / world.lua -- a drop, a conversation result and a ModRegion ride the outbox')
do
  fresh()
  for _, m in ipairs({ 'scripts.mp.objects', 'scripts.mp.world', 'scripts.mp.actors' }) do package.loaded[m] = nil end
  local env = stubs.install({})
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  local sent = {}
  env.mp.sendEvent = function(name, body) sent[#sent + 1] = { name = name, body = body }; return true end
  local ob = require('scripts.mp.outbox')
  local objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return '0,0' end, noticeFn = function() end })
  ob.onWelcome(0, 'c1'); ob.onReady()
  local function item(id) return { id = id, recordId = 'misc_spoon_01', count = 1, isValid = function() return true end } end
  local spoon, fork = item('drop1'), item('drop2')
  objects.requestSpawn(spoon, { x = 1, y = 2, z = 3 }, '0,0', true)
  local req = sent[#sent]
  check('a drop is stamped and held (ObjectSpawnRequest, fromInventory)',
    req and req.name == 'ObjectSpawnRequest' and req.body.oseq == 1 and req.body.fromInventory == true and ob.depth() == 1)
  ob.ack(1)
  objects.requestSpawn(fork, { x = 1, y = 2, z = 3 }, '0,0', true) -- #2, into the dead socket
  local forkTemp = sent[#sent].body.tempId
  ob.onLost()
  objects.reset() -- what leaving Joined does
  ob.onWelcome(1, 'c1'); ob.onReady() -- the server never saw #2: it goes again
  check('the un-acked drop is replayed with its tempId', sent[#sent].name == 'ObjectSpawnRequest' and sent[#sent].body.tempId == forkTemp
    and sent[#sent].body.oseq == 2)
  objects.handlers.MP_ObjectSpawnAck({ tempId = forkTemp, netId = 501 })
  check("...and its ack adopts the object already lying there (no second copy from the Place)", objects.objOfNet(501) == fork)
  objects.handlers.MP_ObjectSpawnAck({ tempId = req.body.tempId, netId = 502 })
  check('a drop that was acknowledged before the reset is not kept across it', objects.objOfNet(502) == nil)
  ob.ack(2)
  check('the ack covering the replayed drop asks for its cell again', sent[#sent].name == 'ResyncRequest' and sent[#sent].body.cellKey == '0,0')

  local src = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check("a conversation's disposition result goes through the outbox",
    (src:match('function actors%.noteDisposition%(obj, disposition, ai, before%)(.-)\nend') or ''):find("outbox.send('ActorDisposition', body)", 1, true) ~= nil)

  -- ModRegion: ours, un-acked, is not overwritten by the join's replay of the saved chances.
  local w = require('scripts.mp.world')
  local applied = {}
  env.mp.modRegion = function(region, chances) applied[#applied + 1] = { region = region, chances = chances } end
  w.noteModRegion({ region = 'Red Mountain Region', chances = { 100, 0, 0, 0, 0, 0, 0, 0 } })
  check('a ModRegion is stamped', sent[#sent].name == 'WorldModRegion' and sent[#sent].body.oseq == 3)
  w.handlers.MP_WorldModRegion({ region = 'red mountain region', chances = { 0, 0, 0, 0, 0, 0, 100, 0 } })
  w.handlers.MP_WorldModRegion({ region = 'Sheogorad', chances = { 0, 0, 100, 0, 0, 0, 0, 0 } })
  check("the server's older chances for that region are skipped while ours is un-acked; other regions apply",
    #applied == 1 and applied[1].region == 'Sheogorad', tostring(#applied))
  ob.ack(3)
  w.handlers.MP_WorldModRegion({ region = 'red mountain region', chances = { 0, 0, 0, 0, 0, 0, 100, 0 } })
  check('...and once acknowledged the server speaks for it again', #applied == 2)
  for _, m in ipairs({ 'scripts.mp.objects', 'scripts.mp.world', 'scripts.mp.actors', 'scripts.mp.outbox' }) do package.loaded[m] = nil end
end

-- ============================================================ questbot.lua (OT3-404)
-- The quest bot's command parsing, its step machine and what it mirrors to the page, against a
-- small model of the engine side (mp.testDialogue runs on the main thread AFTER the Lua frame
-- that asked, and publishes one state per step; the answering INFO arrives as an event).
print('questbot.lua -- a scenario talks through the dialogue window (OT3-404)')
do
  package.loaded['scripts.mp.questbot'] = nil
  package.loaded['scripts.mp.json'] = nil
  local questbot = require('scripts.mp.questbot')
  local json = require('scripts.mp.json')

  -- ---- parsing
  local function kind(text) local c, why = questbot.parse(text); return c and c.kind or why end
  check('talk:<npc> lowercases the record id', questbot.parse('talk:Fargoth').npc == 'fargoth' and kind('talk:x') == 'talk')
  check('topic:<id> keeps spaces and lowercases', questbot.parse('topic:Little Secret').id == 'little secret')
  check('choice:<n> is a number', questbot.parse('choice:2').n == 2 and kind('choice:x') == 'bad-command')
  check('topics, bye and close take no argument', kind('topics') == 'topics' and kind('bye') == 'bye' and kind('close') == 'close')
  check('service:<Mode> knows the seven service windows', kind('service:Barter') == 'service' and kind('service:Travel') == 'service'
    and kind('service:Training') == 'service' and kind('service:Nonsense') == 'bad-service')
  do
    local b = questbot.parse('barter:buy:Iron Dagger:3')
    local s1 = questbot.parse('barter:sell:ring_keley')
    local g = questbot.parse('barter:buy:Generated:0x1f:2')
    check('barter:buy:<item>:<n> takes the count from the last field', b.kind == 'trade' and b.sell == false and b.item == 'iron dagger' and b.n == 3)
    check('barter:sell:<item> defaults to one', s1.kind == 'trade' and s1.sell == true and s1.item == 'ring_keley' and s1.n == 1)
    check('...and an item id with a colon in it survives', g.item == 'generated:0x1f' and g.n == 2)
    check('a count of zero is refused', kind('barter:buy:x:0') == 'bad-count')
  end
  check('barter:offer and barter:accept are the Offer button', kind('barter:offer') == 'offer' and kind('barter:accept') == 'offer')
  check('train:<skill> and travel:<n|name>', questbot.parse('train:LongBlade').skill == 'longblade'
    and questbot.parse('travel:2').n == 2 and questbot.parse('travel:Balmora').name == 'Balmora')
  check('anything else is a bad command, not an error', kind('dance') == 'bad-command' and kind(nil) == 'bad-command')
  check('msgbox reads the script message box, msgbox:<n> presses button n (OT3-626)',
    kind('msgbox') == 'msgbox' and questbot.parse('msgbox').n == nil and questbot.parse('msgbox:1').n == 1
    and kind('msgbox:x') == 'bad-command' and kind('msgbox:-1') == 'bad-command')

  -- ---- a model of the engine
  local function vec(x, y, z)
    return setmetatable({ x = x, y = y, z = z }, {
      __sub = function(a, b) return vec(a.x - b.x, a.y - b.y, a.z - b.z) end,
      __index = { length = function(v) return math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z) end } })
  end
  local function world(opts)
    opts = opts or {}
    local w = { now = 0, mode = nil, gold = 100, events = {}, set = {}, sets = 0, queue = {}, seq = 0,
      topics = { 'Ring', 'Little Secret' }, choices = {}, inChoice = false, goodbye = false, balance = 0,
      skill = 10, cell = 'Seyda Neen', stock = { ['iron dagger'] = 2 }, pack = { ring_keley = 1 }, state = nil }
    local npc = { recordId = 'fargoth', position = vec(opts.npcAt or 100, 0, 0), isValid = function() return true end,
      type = { record = function() return { servicesOffered = { Weapon = true, Training = true, Travel = false } } end } }
    w.npc = npc
    w.self = { position = vec(0, 0, 0), cell = setmetatable({}, { __index = function(_, k) if k == 'name' then return w.cell end end }) }
    w.respond = function(type_, topic, info) w.pendingEvents[#w.pendingEvents + 1] = { type = type_, recordId = topic, infoId = info, actor = npc } end
    w.pendingEvents = {}
    -- What mwmp/luabindings.cpp testDialogueRun does, for the cases the tests walk through.
    local function run(op, arg, n)
      local result = 'ok'
      local talking = w.mode == 'Dialogue'
      if op == 'select' then
        local found
        for _, t in ipairs(w.topics) do if t:lower() == arg:lower() then found = t end end
        if not talking then result = 'no-dialogue'
        elseif w.inChoice then result = 'in-choice'
        elseif not found then result = 'not-offered'
        elseif found == 'Ring' then
          w.respond('topic', 'Ring', 'INFO-ASK'); w.choices = { 1, 2 }; w.inChoice = true
        else w.respond('topic', found, 'INFO-OTHER') end
      elseif op == 'choice' then
        local offered = false
        for _, c in ipairs(w.choices) do offered = offered or c == n end
        if not talking then result = 'no-dialogue'
        elseif not offered then result = 'no-such-choice'
        else
          w.choices = {}; w.inChoice = false
          if n == 2 then w.respond('topic', 'Ring', 'INFO-GIVEN'); w.gold = w.gold + 0; w.pack.ring_keley = 0
          else w.respond('topic', 'Ring', 'INFO-KEPT') end
        end
      elseif op == 'bye' then
        if not talking then result = 'no-dialogue' elseif w.inChoice then result = 'in-choice' else w.mode = nil end
      elseif op == 'service' then
        if not talking then result = 'no-dialogue'
        elseif arg == 'Barter' then w.mode = 'Barter'
        elseif arg == 'Training' then if opts.refuseService then w.respond('topic', 'Service Refusal', 'INFO-NO') else w.mode = 'Training' end
        elseif arg == 'Travel' then w.mode = 'Travel' end
      elseif op == 'buy' then
        if w.mode ~= 'Barter' then result = 'no-barter'
        elseif not w.stock[arg] then result = 'no-item'
        elseif n > w.stock[arg] then result = 'not-enough:' .. w.stock[arg]
        else w.balance = w.balance - 12 * n end
      elseif op == 'sell' then
        if w.mode ~= 'Barter' then result = 'no-barter'
        elseif not w.pack[arg] then result = 'no-item'
        elseif arg ~= 'worthless' then w.balance = w.balance + 30 * n end
      elseif op == 'offer' then
        if w.mode ~= 'Barter' then result = 'no-barter'
        elseif w.balance == 0 then result = 'refused'
        else w.gold = w.gold + w.balance; w.balance = 0; w.mode = 'Dialogue' end
      elseif op == 'train' then
        if w.mode ~= 'Training' then result = 'no-training' elseif arg ~= 'Long Blade' then result = 'not-offered'
        else w.skill = w.skill + 1; w.gold = w.gold - 20; w.mode = 'Dialogue' end
      elseif op == 'travel' then
        if w.mode ~= 'Travel' then result = 'no-travel'
        elseif (arg == '' and n ~= 1) or (arg ~= '' and arg ~= 'Balmora') then result = 'no-destination'
        else w.gold = w.gold - 15; w.cell = 'Balmora'; w.mode = nil end
      elseif op == 'msgbox' then
        -- InteractiveMessageBox: the press closes the box; the script asks its next question
        -- (opts.onPress) on a later frame, as GetButtonPressed reads the press on its next run.
        if not w.box then result = 'no-msgbox'
        elseif n < 0 or n >= #w.box.buttons then result = 'no-such-button'
        else w.pressed = n; w.box = nil; w.boxNext = 3 end
      elseif op ~= 'sync' then result = 'bad-op' end
      w.seq = w.seq + 1
      local talkingNow = w.mode == 'Dialogue' or w.mode == 'Barter' or w.mode == 'Training' or w.mode == 'Travel'
      w.state = { seq = w.seq, op = op, result = result, dialogue = talkingNow, barter = w.mode == 'Barter',
        inChoice = w.inChoice, goodbye = w.goodbye, balance = w.mode == 'Barter' and w.balance or 0,
        topics = talkingNow and w.topics or {}, choices = talkingNow and w.choices or {},
        destinations = w.mode == 'Travel' and { '15:Balmora' } or {}, trainings = w.mode == 'Training' and { 'Long Blade' } or {},
        msgbox = w.box ~= nil, msgboxText = w.box and w.box.text or '', msgboxButtons = w.box and w.box.buttons or {} }
    end
    w.mp = {
      set = function(k, v) w.set[k] = v; w.sets = w.sets + 1 end,
      testDialogue = (not opts.noBinding) and function(op, arg, n) w.queue[#w.queue + 1] = { op, arg, n } end or nil,
      testDialogueState = (not opts.noBinding) and function() return w.state or { seq = 0, op = '', result = '', topics = {}, choices = {}, destinations = {}, trainings = {} } end or nil,
    }
    local core = {
      getRealTime = function() return w.now end,
      sendGlobalEvent = function(name, data)
        w.events[#w.events + 1] = { name = name, data = data }
        if name == 'mpTestDialogue' and not opts.neverOpens then w.opening = true end
      end,
      getGMST = function(id) return ({ sBarter = 'Barter', sTravel = 'Travel', sServiceTrainingTitle = 'Training' })[id] end,
      stats = { Skill = { records = { longblade = { name = 'Long Blade' } } } },
    }
    local types = {
      Actor = { inventory = function() return { countOf = function() return w.gold end } end, isDead = function() return false end,
        getBarterGold = function() return 800.0 end },
      NPC = { getDisposition = function() return 55 end,
        stats = { skills = { longblade = function() return setmetatable({}, { __index = function(_, k) if k == 'base' then return w.skill end end }) end } } },
    }
    local I = { UI = { getMode = function() return w.mode end, setMode = function() w.mode = nil end } }
    w.bot = questbot.new({ mp = w.mp, core = core, types = types, nearby = { actors = { w.self, npc } }, self = w.self, I = I, json = json })
    -- One engine frame: the Lua tick, then the main thread (queued actions, the window that an
    -- activation opens), then the events for the next Lua frame.
    w.frame = function(dt)
      w.now = w.now + (dt or 0.05)
      w.bot.tick()
      local q = w.queue; w.queue = {}
      for _, a in ipairs(q) do run(a[1], a[2], a[3]) end
      if w.opening then w.opening = false; w.mode = 'Dialogue'; w.respond('greeting', 'Greeting 1', 'INFO-HELLO') end
      if w.boxNext then w.boxNext = w.boxNext - 1; if w.boxNext == 0 then w.boxNext = nil; if opts.onPress then w.box = opts.onPress(w.pressed) end end end
      local ev = w.pendingEvents; w.pendingEvents = {}
      for _, e in ipairs(ev) do w.bot.onResponse(e) end
    end
    w.report = function() return w.set.bot and json.decode(w.set.bot) or nil end
    -- Send a command and run frames until it reports (or `frames` pass).
    w.cmd = function(text, frames)
      local seq0 = (w.report() or { seq = 0 }).seq
      w.bot.command(text)
      for _ = 1, frames or 400 do
        local r = w.report()
        if r and r.seq > seq0 and r.cmd == 'bot:' .. text then return r end
        w.frame()
      end
      return w.report()
    end
    return w
  end

  -- ---- talk
  do
    local w = world({ npcAt = 900 })
    local r = w.cmd('talk:fargoth')
    check('talk: refuses an NPC out of the hand\'s reach and says how far', r.ok == false and r.result == 'too-far:900' and r.distance == 900 and #w.events == 0,
      r.result)
    local r2 = w.cmd('talk:nobody')
    check('talk: an NPC that is not here is no-npc', r2.ok == false and r2.result == 'no-npc' and r2.seq == 2)
  end
  do
    local w = world()
    local r = w.cmd('talk:Fargoth')
    check('talk: activates the NPC through the global activation hook, nothing else',
      #w.events == 1 and w.events[1].name == 'mpTestDialogue' and w.events[1].data.id == 'fargoth')
    check('talk: reports once the Dialogue window is up, with the greeting INFO and the topics offered',
      r.ok == true and r.seq == 1 and r.cmd == 'bot:talk:Fargoth' and r.mode == 'Dialogue' and r.info == 'INFO-HELLO'
      and r.responses[1].type == 'greeting' and r.responses[1].actor == 'fargoth'
      and r.topics[1] == 'ring' and r.topics[2] == 'little secret', w.set.bot)
    local d = json.decode(w.set.botDialogue)
    check('talk: the report carries the NPC\'s purse and disposition as this client sees them', r.purse == 800 and r.disposition == 55)
    check('the page mirror says who we talk to and what is offered', d.open == true and d.npc == 'fargoth' and d.mode == 'Dialogue' and d.topics[1] == 'ring')
    local r2 = w.cmd('talk:fargoth')
    check('talk: refused while a window is already open', r2.ok == false and r2.result == 'window-open:Dialogue')

    -- ---- topic / choice
    local t0 = w.cmd('topic:no such topic')
    check('topic: a topic the NPC does not offer cannot be picked', t0.ok == false and t0.result == 'not-offered')
    local t = w.cmd('topic:RING')
    check('topic: reports the INFO that answered and the choice menu it opened',
      t.ok == true and t.info == 'INFO-ASK' and #t.responses == 1 and t.responses[1].topic == 'ring'
      and t.inChoice == true and #t.choices == 2 and t.choices[1] == 1 and t.choices[2] == 2, w.set.bot)
    local t2 = w.cmd('topic:little secret')
    check('topic: refused while a choice is open', t2.ok == false and t2.result == 'in-choice')
    local b0 = w.cmd('bye')
    check('bye: refused while a choice is open', b0.ok == false and b0.result == 'in-choice')
    local c0 = w.cmd('choice:7')
    check('choice: a value that is not on the menu is refused', c0.ok == false and c0.result == 'no-such-choice')
    local c = w.cmd('choice:2')
    check('choice: reports the INFO that answered and that the menu closed',
      c.ok == true and c.info == 'INFO-GIVEN' and c.inChoice == false and #c.choices == 0 and c.goldDelta == 0, w.set.bot)
    check('each finished command is one more seq', c.seq == t.seq + 4, tostring(c.seq) .. ' vs ' .. tostring(t.seq))

    -- ---- busy
    w.bot.command('topic:little secret')
    w.bot.command('topics')
    local busy = w.report()
    check('a second command while one runs is refused as busy and named', busy.ok == false and busy.cmd == 'bot:topics'
      and busy.result == 'busy:bot:topic:little secret')
    local done
    for _ = 1, 100 do w.frame(); local r3 = w.report(); if r3.cmd == 'bot:topic:little secret' then done = r3; break end end
    check('...and the running command still reports its own answer', done ~= nil and done.ok == true and done.info == 'INFO-OTHER')

    -- ---- services
    local sv0 = w.cmd('service:Travel')
    check('service: a service the NPC record does not offer is not clicked', sv0.ok == false and sv0.result == 'not-offered')
    local sv = w.cmd('service:Barter')
    check('service: the Barter row opens the Barter window', sv.ok == true and sv.mode == 'Barter', w.set.bot)
    local buy0 = w.cmd('barter:buy:iron dagger:5')
    check('barter:buy: more than the merchant has is refused with the stock', buy0.ok == false and buy0.result == 'not-enough:2')
    local buy = w.cmd('barter:buy:Iron Dagger:2')
    check('barter:buy: reports the price the window put on it and the balance', buy.ok == true and buy.price == -24 and buy.balance == -24, w.set.bot)
    local sell = w.cmd('barter:sell:ring_keley')
    check('barter:sell: adds to the same offer', sell.ok == true and sell.price == 30 and sell.balance == 6)
    local off = w.cmd('barter:offer')
    check('barter:offer: settles at the shown price and reports the gold that moved',
      off.ok == true and off.offered == 6 and off.goldDelta == 6 and off.gold == 106 and off.mode == 'Dialogue', w.set.bot)
    local off2 = w.cmd('barter:offer')
    check('barter:offer: needs the Barter window', off2.ok == false and off2.result == 'no-barter')
    local tr0 = w.cmd('train:longblade')
    check('train: needs the Training window', tr0.ok == false and tr0.result == 'no-training')
    local tsv = w.cmd('service:Training')
    local tr = w.cmd('train:longblade')
    check('train: clicks the skill by its name and reports the rise and the fee',
      tsv.ok == true and tr.ok == true and tr.from == 10 and tr.to == 11 and tr.goldDelta == -20, w.set.bot)
    local dsp = w.cmd('disp:fargoth')
    check('disp: the NPC\'s disposition toward us', dsp.ok == true and dsp.disposition == 55)
    local bye = w.cmd('bye')
    check('bye: closes the conversation', bye.ok == true and bye.mode == 'none' and json.decode(w.set.botDialogue).open == false)
    local sets = w.sets
    for _ = 1, 20 do w.frame() end
    check('nothing is mirrored while nothing changes', w.sets == sets)
  end
  do
    local w = world({ refuseService = true })
    w.cmd('talk:fargoth')
    local r = w.cmd('service:Training')
    check('service: a refusal answered in the dialogue is reported with its INFO', r.ok == false and r.result == 'refused' and r.info == 'INFO-NO', w.set.bot)
  end
  do
    local w = world({ neverOpens = true })
    local r = w.cmd('talk:fargoth', 600)
    check('talk: a window that never opens times out and says what it waited for',
      r.ok == false and r.result:find('^timeout:the Dialogue window') ~= nil, r.result)
    local r2 = w.cmd('topics')
    check('topics: needs a conversation', r2.ok == false and r2.result == 'no-dialogue')
  end
  do
    local w = world({ noBinding = true })
    local r = w.cmd('talk:fargoth')
    check('an engine without mp.testDialogue answers no-binding instead of throwing', r.ok == false and r.result == 'no-binding' and #w.events == 0)
    local r2 = w.cmd('nonsense')
    check('a bad command is reported, not thrown', r2.ok == false and r2.result == 'bad-command')
  end

  -- ---- a script's message box (OT3-626): no UI mode, read and answered by its buttons
  do
    local w = world({ onPress = function(n)
      if n == 0 then return { text = 'What blessing do you ask for?', buttons = { 'Cure Disease', 'Cure Blight' } } end
    end })
    local r0 = w.cmd('msgbox:0')
    check('msgbox:<n>: no box on screen is no-msgbox', r0.ok == false and r0.result == 'no-msgbox' and r0.msgbox == false, w.set.bot)
    w.box = { text = 'Would you like to make a donation of 25 and receive a blessing?', buttons = { 'Yes', 'No' } }
    local r = w.cmd('msgbox')
    check('msgbox: reports the box text and its buttons, with no UI mode open',
      r.ok == true and r.mode == 'none' and r.msgbox == true and r.msgboxText:find('donation of 25', 1, true) ~= nil
      and #r.msgboxButtons == 2 and r.msgboxButtons[1] == 'Yes' and r.msgboxButtons[2] == 'No', w.set.bot)
    local r2 = w.cmd('msgbox:2')
    check('msgbox:<n>: a button the box does not have is refused, the box stays', r2.ok == false and r2.result == 'no-such-button' and w.box ~= nil)
    local r3 = w.cmd('msgbox:0')
    check('msgbox:<n>: presses button n and reports the script\'s next question',
      r3.ok == true and r3.button == 0 and w.pressed == 0 and r3.msgbox == true
      and r3.msgboxText == 'What blessing do you ask for?' and r3.msgboxButtons[1] == 'Cure Disease', w.set.bot)
    local r4 = w.cmd('msgbox:1')
    check('msgbox:<n>: the last answer leaves no box', r4.ok == true and w.pressed == 1 and r4.msgbox == false and r4.msgboxText == '', w.set.bot)
  end

  -- ---- release bakes carry none of it
  local function strip(src)
    local out, skip = {}, false
    for line in (src .. '\n'):gmatch('(.-)\n') do
      if line:match('^[ \t]*%-%- @testhook begin') then skip = true; out[#out + 1] = ''
      elseif line:match('^[ \t]*%-%- @testhook end') then skip = false; out[#out + 1] = ''
      else out[#out + 1] = skip and '' or line end
    end
    return table.concat(out, '\n')
  end
  local MP = './openmw/files/data/scripts/mp/'
  local qb = io.open(MP .. 'questbot.lua'):read('*a')
  local pl = io.open(MP .. 'player.lua'):read('*a')
  check('questbot.lua is one test-hook region: a release bake ships it empty', strip(qb):match('^%s*$') ~= nil)
  check('player.lua routes bot: commands, the tick and DialogueResponse to the bot',
    pl:find("local botCmd = cmd:match('^bot:(.+)$')", 1, true) ~= nil and pl:find("step('questbotTick', questbot.tick)", 1, true) ~= nil
    and pl:find('pcall(questbot.onResponse, data)', 1, true) ~= nil)
  check('...and only inside test-hook regions (nothing of it in a release bake)',
    strip(pl):find('questbot', 1, true) == nil and strip(pl):find('bot:', 1, true) == nil)
  package.loaded['scripts.mp.questbot'] = nil
end


print("global.lua -- chesttake:<net>:<id>* moves the whole stack natively (OT3-158, s431)")
do
  local g = globalSrc()
  local body = g:match('\n    mpChestTake = (function%(data%).-\n    end),')
  check('global.lua mpChestTake is extractable', body ~= nil)
  local a, b = g:find('\n    mpChestTake = function', 1, true), nil
  local lastBegin, lastEnd = 0, 0
  if a then
    local pos = 1
    while true do
      local s1 = g:find('-- @testhook begin', pos, true)
      if not s1 or s1 > a then break end
      lastBegin = s1; pos = s1 + 1
    end
    lastEnd = g:find('-- @testhook end', lastBegin, true) or 0
  end
  check('mpChestTake sits inside a @testhook region (stripped from release bakes)', a ~= nil and lastBegin > 0 and lastEnd > a)
  if body then
    local function stack(id, n, store)
      local it = { recordId = id, count = n }
      function it:moveInto(to) for i, x in ipairs(store.items) do if x == self then table.remove(store.items, i) break end end; to.items[#to.items + 1] = self end
      return it
    end
    local function newStore() local s = { items = {} }; function s:getAll() local c = {}; for i, x in ipairs(self.items) do c[i] = x end; return c end; return s end
    local chestStore, pack = newStore(), newStore()
    chestStore.items = { stack('gold_001', 25000, chestStore), stack('iron dagger', 1, chestStore) }
    local chest = { isValid = function() return true end, store = chestStore }
    local player = { pack = pack }
    local env = {
      chestObj = chest, ownCellKeyCache = '0,0', mirrors = {}, ops = {},
      playerScript = function() return player end,
      types = { Actor = { objectIsInstance = function() return false end, inventory = function(o) return o.pack end },
                Container = { content = function(o) return o.store end } },
    }
    env.mp = { set = function(k, v) env.mirrors[k] = v end }
    env.objects = { objOfNet = function() return nil end, netIdOf = function() return 7 end,
      sendContainerOpByNet = function(net, op, id, n) env.ops[#env.ops + 1] = { net = net, op = op, id = id, n = n }; return 1 end }
    setmetatable(env, { __index = SANDBOX_G })
    local chunk = assert((loadstring or load)('return ' .. body, 'chesttake'))
    if setfenv then setfenv(chunk, env) end
    local f = chunk()
    f({ id = 'gold_001*' })
    check("a trailing '*' moves the whole stack into the pack and sends no server op",
      #pack.items == 1 and pack.items[1].count == 25000 and #chestStore.items == 1 and #env.ops == 0)
    check('the result is mirrored as chestTakeAll = <id>=<count>', env.mirrors.chestTakeAll == 'gold_001=25000')
    f({ id = 'gold_001*' })
    check('nothing left to take reports 0', env.mirrors.chestTakeAll == 'gold_001=0')
    f({ id = 'iron dagger' })
    check('the plain form still asks the server for one unit and moves nothing',
      #env.ops == 1 and env.ops[1].op == 'take' and env.ops[1].id == 'iron dagger' and env.ops[1].n == 1 and #chestStore.items == 1)
    env.chestObj = nil
    f({ id = 'gold_001*' })
    check('no chest says so instead of throwing', env.mirrors.chestTakeAll == 'no-chest')
  end
end


print("global.lua -- loot: reports the count it moved, read before moveInto zeroes it (OT3-615, s429/s433)")
do
  local g = globalSrc()
  local body = g:match('\n    mpTestLoot = (function%(data%).-\n    end),')
  check('global.lua mpTestLoot is extractable', body ~= nil)
  if body then
    local function newStore() local s = { items = {} }; function s:getAll() local c = {}; for i, x in ipairs(self.items) do c[i] = x end; return c end; return s end
    local barrelStore, pack = newStore(), newStore()
    -- As the engine: moveInto drops the object's own count to 0 at once (objectbindings removeFn).
    local function stack(id, n, store)
      local it = { recordId = id, count = n }
      function it:moveInto(to)
        for i, x in ipairs(store.items) do if x == self then table.remove(store.items, i) break end end
        to.items[#to.items + 1] = { recordId = self.recordId, count = self.count }
        self.count = 0
      end
      return it
    end
    barrelStore.items = { stack('misc_com_bottle_10', 1, barrelStore), stack('ring_keley', 1, barrelStore) }
    local origin = { length = function() return 1 end }
    local pos = setmetatable({}, { __sub = function() return origin end })
    local barrel = { recordId = 'chargen barrel fatigue', position = pos, store = barrelStore }
    function barrel:isValid() return true end
    local me = { position = pos, pack = pack, cell = {} }
    function me.cell:getAll() return { barrel } end
    local timers = {}
    local env = { mirrors = {},
      world = { players = { me }, activeActors = {} },
      types = { Actor = { isDead = function() return false end, inventory = function(o) return o.pack end,
                          objectIsInstance = function() return false end },
                Container = { content = function(o) return o.store end, objectIsInstance = function() return true end } },
      objects = { onActivate = function() end },
      require = function() return { newUnsavableSimulationTimer = function(_, _, fn) timers[#timers + 1] = fn end } end,
      print = function() end,
    }
    env.mp = { set = function(k, v) env.mirrors[k] = v end }
    setmetatable(env, { __index = SANDBOX_G })
    local chunk = assert((loadstring or load)('return ' .. body, 'testloot'))
    if setfenv then setfenv(chunk, env) end
    local f = chunk()
    f({ record = 'chargen barrel fatigue', item = 'ring_keley' })
    timers[1]()
    check('a real move of the ring reports moved:1, not the zeroed count after the move',
      env.mirrors.lootTest == 'moved:1' and env.mirrors.lootItem == 'ring_keley' and #pack.items == 1, tostring(env.mirrors.lootTest))
    env.mirrors = {}
    f({ record = 'chargen barrel fatigue', item = 'ring_keley' })
    timers[2]()
    check('nothing left to take reports moved:0 and names no item',
      env.mirrors.lootTest == 'moved:0' and env.mirrors.lootItem == nil, tostring(env.mirrors.lootTest))
  end
end


-- OT3-501 (peer cluster Stage 2): a cluster handover asks the new peer to report its cells loaded
-- (SimPrepare -> CellsLoaded) and the old one for a fresh snapshot of what it holds (SimFreeze).
print('OT3-501 actors.lua: SimPrepare reports loaded cells once, SimFreeze snapshots held cells now')
do
  fresh()
  package.loaded['scripts.mp.actors'] = nil
  package.loaded['scripts.mp.retry'] = nil
  local env = stubs.install({ system = true })
  env.types.Player.objectIsInstance = function() return false end
  env.types.NPC = env.types.NPC or {}
  env.types.NPC.objectIsInstance = function() return false end
  package.loaded['scripts.mp.quests'] = { isTalkingTo = function() return false end }
  local function npc(id, gx, gy)
    local o = { id = id, recordId = 'guard', contentFile = 'morrowind.esm', count = 1,
      cell = { isExterior = true, gridX = gx, gridY = gy }, position = { x = 1, y = 2, z = 3 },
      rotation = { getYaw = function() return 0 end, getPitch = function() return 0 end } }
    function o:isValid() return true end
    function o:addScript() end
    function o:sendEvent() end
    return o
  end
  package.loaded['openmw.world'].activeActors = { npc('a', 3, 4), npc('b', 5, 5) }
  local actors = require('scripts.mp.actors')
  actors.init({ ownIdFn = function() return 7 end, netIdOf = function() return nil end,
    playerIdOf = function() return nil end, isMpPuppetFn = function() return false end,
    ownCellKeyFn = function() return '3,4' end })
  actors.handlers.MP_ActorAuthorityGrant({ cellKey = '3,4', epoch = 5 })
  local function named(n)
    local out = {}
    for _, e in ipairs(env.calls.events) do if e.name == n then out[#out + 1] = e.body end end
    return out
  end
  env.calls.events = {}
  actors.handlers.MP_SimFreeze({ cells = { '3,4', '9,9' } })
  local snaps = named('ActorSnapshot')
  check('SimFreeze: one snapshot, of the held cell only, at its epoch',
    #snaps == 1 and snaps[1].cellKey == '3,4' and snaps[1].epoch == 5, tostring(#snaps))
  env.calls.events = {}
  actors.handlers.MP_SimPrepare({ cells = { '5,5', '7,7' } })
  actors.reportLoaded()
  local loaded = named('CellsLoaded')
  check('SimPrepare: the cell whose actors are active is reported, the empty one is not',
    #loaded == 1 and #loaded[1].cells == 1 and loaded[1].cells[1] == '5,5', tostring(#loaded))
  env.calls.events = {}
  actors.reportLoaded()
  check('a reported cell is reported once', #named('CellsLoaded') == 0)
  actors.handlers.MP_SimPrepare({ cells = {} })
  local src = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  check('the tick checks pending loads at most every 0.5 s',
    src:find("if next(pendingLoad) ~= nil and now - lastLoadCheck >= 0.5 then", 1, true) ~= nil)
  package.loaded['scripts.mp.quests'] = nil
  package.loaded['scripts.mp.actors'] = nil
end

-- OT3-510: "Thief!" for the bystanders. The thief's client tags the raise its witness shouted
-- at (either order), the peer's nearest NPC says 'thief', the line is relayed with `about`, and
-- the thief's own client skips it (its engine already played its witness's line).
print('OT3-510 quests.lua / actors.lua: a theft shout is tagged, picked by the peer, relayed to bystanders')
do
  local e, q = questEnv()
  local level = 0
  e.types.Player.getCrimeLevel = function() return level end
  local function crimes()
    local out = {}
    for _, c in ipairs(e.calls.events) do if c.name == 'CrimeUpdate' then out[#out + 1] = c.body end end
    return out
  end
  local t = 0
  local function tick() t = t + 1.1; e.advance(1.1); q.tick(t) end
  tick() -- seeds the level
  e.calls.events = {}
  -- shout first, raise second
  q.noteThiefShout(e.now())
  level = 25; tick()
  local c = crimes()
  check('a raise right after our witness shouted is tagged theft', #c == 1 and c[1].bounty == 25 and c[1].kind == 'theft', tostring(#c))
  -- raise first (untagged), shout second: re-sent tagged at the same figure, base = that figure
  e.calls.events = {}
  e.advance(5); t = t + 5
  level = 60; tick()
  c = crimes()
  check('a raise with no shout yet goes untagged', #c == 1 and c[1].bounty == 60 and c[1].kind == nil)
  q.noteThiefShout(e.now())
  c = crimes()
  check('the late shout re-sends the same figure, tagged, read as no change',
    #c == 2 and c[2].bounty == 60 and c[2].base == 60 and c[2].kind == 'theft')
  q.noteThiefShout(e.now())
  check('...once per raise', #crimes() == 2)
  -- a drop (a paid fine) is never tagged; a stale shout does not tag a later raise
  e.advance(10); t = t + 10
  level = 0; tick()
  e.advance(10); t = t + 10
  level = 5; tick()
  c = crimes()
  check('a stale shout tags nothing', c[#c].bounty == 5 and c[#c].kind == nil)
  -- a pickpocket keeps its kind (the server shouts for either)
  e.advance(10); t = t + 10
  q.noteThiefShout(e.now(), 'pickpocket')
  level = 30; tick()
  c = crimes()
  check('a witnessed pickpocket tags its raise pickpocket', c[#c].bounty == 30 and c[#c].kind == 'pickpocket')
  package.loaded['scripts.mp.quests'] = nil

  -- the peer: MP_CrimeShout -> the nearest live NPC near the avatar says 'thief'
  fresh()
  package.loaded['scripts.mp.actors'] = nil
  package.loaded['scripts.mp.retry'] = nil
  local env = stubs.install({ system = true })
  env.types.Player.objectIsInstance = function() return false end
  env.types.NPC = env.types.NPC or {}
  env.core.getGMST = function(k) if k == 'fAlarmRadius' then return 2000 end return 0 end
  package.loaded['scripts.mp.quests'] = { isTalkingTo = function() return false end }
  local function vec(x, y, z)
    local v = { x = x, y = y, z = z }
    return setmetatable(v, { __sub = function(a, b)
      local d = { x = a.x - b.x, y = a.y - b.y, z = a.z - b.z }
      d.length = function(self) return math.sqrt(self.x * self.x + self.y * self.y + self.z * self.z) end
      return d
    end })
  end
  local function actor(id, x, isNpc)
    local o = { id = id, recordId = id, contentFile = 'morrowind.esm', count = 1, isNpc = isNpc,
      cell = { isExterior = true, gridX = 3, gridY = 4 }, position = vec(x, 0, 0),
      rotation = { getYaw = function() return 0 end, getPitch = function() return 0 end } }
    function o:isValid() return true end
    function o:addScript() end
    function o:sendEvent() end
    return o
  end
  env.types.NPC.objectIsInstance = function(o) return o.isNpc == true end
  local avatar = actor('avatar', 0, true)
  local far, near, rat = actor('far', 1500, true), actor('near', 300, true), actor('rat', 50, false)
  package.loaded['openmw.world'].activeActors = { far, near, rat }
  local said = {}
  env.mp.say = function(obj, topic) said[#said + 1] = { obj, topic } end
  local actors = require('scripts.mp.actors')
  actors.init({ ownIdFn = function() return nil end, netIdOf = function() return nil end,
    playerIdOf = function(o) return o == avatar and 9 or nil end, playerObjOf = function(id) return id == 9 and avatar or nil end,
    isMpPuppetFn = function() return false end, ownCellKeyFn = function() return '3,4' end })
  actors.handlers.MP_ActorAuthorityGrant({ cellKey = '3,4', epoch = 5 })
  actors.handlers.MP_CrimeShout({ byId = 9, cellKey = '3,4', kind = 'theft' })
  check('the peer has the nearest NPC (not a creature) say thief', #said == 1 and said[1][1] == near and said[1][2] == 'thief',
    tostring(#said) .. ' ' .. tostring(said[1] and said[1][1].id))
  local function says()
    local out = {}
    for _, c in ipairs(env.calls.events) do if c.name == 'ActorSay' then out[#out + 1] = c.body end end
    return out
  end
  env.calls.events = {}
  actors.noteVoice({ actor = near, file = 'vo/thief.mp3', text = 'Thief!', rec = 'thief' })
  local s1 = says()
  check('the line the engine picked is relayed, about the thief', #s1 == 1 and s1[1].about == 9 and s1[1].voice == true and s1[1].file == 'vo/thief.mp3')
  env.advance(5)
  actors.noteVoice({ actor = near, file = 'vo/thief.mp3', text = 'Thief!', rec = 'thief' })
  check('a thief line nobody asked for is not relayed', #says() == 1)
  -- the witness picking its fight has just rolled an 'attack': the asked-for shout still goes
  env.advance(5)
  actors.noteVoice({ actor = near, file = 'vo/attack.mp3', text = 'Die!', rec = 'attack' })
  actors.handlers.MP_CrimeShout({ byId = 9, cellKey = '3,4', kind = 'theft' })
  actors.noteVoice({ actor = near, file = 'vo/thief.mp3', text = 'Thief!', rec = 'thief' })
  local s2 = says()
  check('an asked-for shout is not held back by the combat voice gap', #s2 == 3 and s2[3].about == 9, tostring(#s2))
  local nSaid = #said
  actors.handlers.MP_CrimeShout({ byId = 4, cellKey = '3,4', kind = 'theft' })
  check('no avatar here for that player: nobody shouts', #said == nSaid)
  package.loaded['scripts.mp.quests'] = nil
  package.loaded['scripts.mp.actors'] = nil

  local src = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  local plsrc = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('the thief\'s own client skips a relayed shout about itself',
    src:find('local own = deps and deps.ownIdFn and data.about == deps.ownIdFn()', 1, true) ~= nil
    and src:find('if own then return end', 1, true) ~= nil)
  -- The tag comes from the engine's witnessed-theft note, not the witness's voice line: say()
  -- skips an NPC already speaking (in the harness browser, whose audio never starts, any NPC
  -- that ever greeted), and s525's raise went untagged.
  local avsrc = io.open('./openmw/files/data/scripts/mp/avatars.lua'):read('*a')
  local cpp = io.open('./openmw/apps/openmw/mwmechanics/mechanicsmanagerimp.cpp'):read('*a')
  check('the engine notes a witnessed theft and avatars.lua hands it to quests.lua at once',
    cpp:find('note.mKind = "theftseen";', 1, true) ~= nil
    and avsrc:find("if n.kind == 'theftseen' then", 1, true) ~= nil
    and avsrc:find('pcall(quests.noteThiefShout, now, n.recordId)', 1, true) ~= nil
    and plsrc:find("rec == 'thief' and not mp.isSystem()", 1, true) == nil
    and gl:find('mpThiefShout', 1, true) == nil)
end

print('OT3-451 #13: the sim peer reports its causer-less script runs per id (the OT3-440 census)')
do
  fresh()
  package.loaded['scripts.mp.quests'] = nil
  local env = stubs.install({ system = true })
  local pending = { lonely = 3, gate = 600 }
  env.mp.takeScriptRuns = function() local r = pending; pending = {}; return r end
  local q = require('scripts.mp.quests')
  local function sent()
    local out = {}
    for _, c in ipairs(env.calls.events) do if c.name == 'PeerScriptRuns' then out[#out + 1] = c.body end end
    return out
  end
  q.reportScriptRuns(100)
  local s = sent()
  check('the counts leave as one PeerScriptRuns { runs = { [id] = n } }', #s == 1 and s[1].runs.lonely == 3 and s[1].runs.gate == 600)
  pending = { lonely = 1 }
  q.reportScriptRuns(105)
  check('...at most every 10 s', #sent() == 1)
  q.reportScriptRuns(110)
  check('...then the next counts', #sent() == 2 and sent()[2].runs.lonely == 1)
  q.reportScriptRuns(125)
  check('nothing counted, nothing sent', #sent() == 2)
  pending = {}
  for i = 1, 501 do pending['s' .. i] = 1 end
  q.reportScriptRuns(140)
  local n1, n2 = 0, 0
  for _ in pairs(sent()[3].runs) do n1 = n1 + 1 end
  for _ in pairs(sent()[4].runs) do n2 = n2 + 1 end
  check('...in batches of at most 500 ids', #sent() == 4 and n1 == 500 and n2 == 1)
  package.loaded['scripts.mp.quests'] = nil
  local env2 = stubs.install({})
  env2.mp.takeScriptRuns = function() error('a client never takes the census') end
  local q2 = require('scripts.mp.quests')
  q2.reportScriptRuns(100)
  check('a client reports nothing', #env2.calls.events == 0)
  package.loaded['scripts.mp.quests'] = nil
  local av = io.open('./openmw/files/data/scripts/mp/avatars.lua'):read('*a')
  local lb = io.open('./openmw/apps/openmw/mwmp/luabindings.cpp'):read('*a')
  local sm = io.open('./openmw/apps/openmw/mwscript/scriptmanagerimp.cpp'):read('*a')
  local pp = io.open('./openmw/apps/openmw/mwmp/puppets.cpp'):read('*a')
  check('the note poller reports the census (guarded, after the notes are queued)', av:find('pcall(quests.reportScriptRuns, now)', 1, true) ~= nil)
  check('the binding exists', lb:find('api["takeScriptRuns"]', 1, true) ~= nil)
  local scope, note = sm:find('MWMP::ScriptRunScope runScope(name.getRefIdString());', 1, true), sm:find('MWMP::noteScriptRun();', 1, true)
  check('every script run is counted inside its run scope (the causer is set by then)', scope ~= nil and note ~= nil and note > scope)
  local body = pp:match('void noteScriptRun%(%)(.-)\n    }\n') or ''
  check('...on the sim peer only, and only runs with no causer', body:find('if (!isSimPeer() || sCauser != 0 || sRunningScript.empty())', 1, true) ~= nil
    and body:find('runs.size() < sMaxScriptRunIds', 1, true) ~= nil)
end

-- OT3-450: inspect -- the global script names the worn gear, the player script mirrors it;
-- the page routes InspectName by name and InspectPlayer is whitelisted to the server.
print('OT3-450 -- inspect answer and the uplink')
do
  local forwarded
  local names = {
    worldmp = { toLocal = function(x) return x end,
      recordNameOf = function(id) if id == 'iron_cuirass' then return 'Iron Cuirass' end return nil end },
    toPlayer = function(n, b) forwarded = { n = n, b = b } end,
  }
  local fn = excerpt('./openmw/files/data/scripts/mp/global.lua', '    MP_InspectResult = function(data)\n', '\n    end,\n',
    'local t = {', 'end }\nreturn t.MP_InspectResult', names)
  check('MP_InspectResult is where this test expects it', fn ~= nil)
  if fn then
    fn()({ acct = 'p1', name = 'Alda', level = 4, race = 'Dark Elf', class = 'Warrior', equipped = { 'iron_cuirass', 'mystery_ring' } })
    check('the gear is named, an unknown record stays its id, and the rest rides along',
      forwarded and forwarded.n == 'MP_InspectResult' and forwarded.b.gear[1] == 'Iron Cuirass'
        and forwarded.b.gear[2] == 'mystery_ring' and forwarded.b.level == 4 and forwarded.b.class == 'Warrior')
  end
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  local pl = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local so = io.open('./openmw/files/data/scripts/mp/social.lua'):read('*a')
  check('InspectPlayer is on the mpSocial whitelist', gl:find('InspectPlayer = true,', 1, true) ~= nil)
  check('InspectName goes to the server as InspectPlayer by name',
    pl:find("if inspectByName then sop = 'InspectPlayer' end", 1, true) ~= nil and pl:find("or sop == 'DuelRequest' or inspectByName)", 1, true) ~= nil)
  check('social.lua mirrors the answer for the page', so:find("mp.set('inspect', json.encode(", 1, true) ~= nil)
  local nt = io.open('./openmw/files/data/scripts/mp/net.lua'):read('*a')
  check('SummonRequest is on the mpSocial whitelist; a summon prompt reads as one',
    gl:find('InspectPlayer = true, SummonRequest = true,', 1, true) ~= nil
      and so:find("summon = data.summon == true", 1, true) ~= nil and so:find(' asks you to join them. Go? (O)', 1, true) ~= nil)
  check('the Welcome flags tell the page which social buttons the server allows',
    nt:find("mp.set('inspectMode',", 1, true) ~= nil and nt:find("mp.set('summonFriend', tostring(net.flags.summon == true))", 1, true) ~= nil)
  local chunk = so:gsub('\r\n', '\n'):match('(local SOCIAL_FAIL = .-\nend\n)')
  local socialText = chunk and assert((loadstring or load)(chunk .. '\nreturn socialText'))()
  if socialText then
    for _, code in ipairs({ 'disabled', 'not_allowed', 'cannot_afford' }) do
      local t = socialText('InspectPlayer', false, code)
      check('"' .. code .. '" reads as a sentence', not t:find(code, 1, true), t)
    end
  end
end

-- ===================================================== OT3-607: no hit on a body out of the scene
-- s223: the peer's own eb_pestScript disabled the Underworks rats the phase view had stood up, and
-- every relayed hit killed a disabled body (hp=0 dead=true) that actors.lua never streams: no
-- ActorDeath, no world.kill, and the clients struck the "standing" rat for 150 s.
print('combat.lua -- OT3-607: the peer drops a hit on a disabled body; the engine skips a peer self toggle of a phased ref')
do
  local env = stubs.install({ system = true })
  package.loaded['scripts.mp.world'] = nil
  local combat = dofile('./openmw/files/data/scripts/mp/combat.lua')
  combat.init({
    playerFn = function() return nil end, ownIdFn = function() return 1 end,
    puppetObjOf = function() return nil end, epochOf = function() return 7 end,
    isHolderOf = function() return true end, cellKeyOfObj = function() return 'vivec, telvanni underworks' end,
    isPvpEnabled = function() return true end,
  })
  local hits = {}
  local function rat(enabled)
    return { recordId = 'rat_telvanni_unique', id = enabled and 'r1' or 'r2', enabled = enabled, cell = {},
      isValid = function() return true end,
      sendEvent = function(self, name, info) hits[#hits + 1] = { obj = self, name = name, info = info } end }
  end
  local off, on = rat(false), rat(true)
  combat.handlers.MP_CombatHit({ target = { ref = off, cellKey = 'vivec, telvanni underworks', epoch = 7 },
    damage = { health = 80 }, successful = true, attackerId = 2 })
  check('a hit on a disabled body is not applied on the peer', #hits == 0, tostring(#hits))
  local said = false
  for _, l in ipairs(env.calls.prints) do if l:find('dropped: body disabled', 1, true) then said = true end end
  check('and the CombatHit line says why', said)
  combat.handlers.MP_CombatHit({ target = { ref = on, cellKey = 'vivec, telvanni underworks', epoch = 7 },
    damage = { health = 80 }, successful = true, attackerId = 2 })
  check('a hit on an enabled body lands as before', #hits == 1 and hits[1].obj == on and hits[1].name == 'Hit')
  local cpp = io.open('./openmw/apps/openmw/mwscript/miscextensions.cpp'):read('*a')
  local gate = cpp:match('static bool peerPhaseGated%(const MWWorld::Ptr& ptr%)(.-)\n        }\n') or ''
  check('OpEnable/OpDisable skip an implicit (self) toggle on the peer only, never an explicit x->Disable',
    cpp:find('if (R::implicit && peerPhaseGated(ptr))', 1, true) ~= nil
      and cpp:find('ptr = R()(runtime);\n                    if (peerPhaseGated(ptr))', 1, true) ~= nil
      and gate:find('if (ptr.isEmpty() || !MWMP::isSimPeer() || !ptr.isInCell())\n                return false;', 1, true) ~= nil)
  check('...of a phase-tagged ref', gate:find('if (MWMP::phaseMaskOf(ref) != 0)\n                return true;', 1, true) ~= nil)
  -- Release sweep 5 (bake fa334381, the tag rule alone): the peer still answered 21 hits with
  -- "dropped: body disabled". A and B both reached EB_Pest 20, their `disabled` facts cleared, no
  -- overlay named the rats any more, the tags went and the peer's eb_pestScript ran again.
  check('...and of a content ref whose running script the server lists as gating its own object (untagged too)',
    gate:find('return ref.hasContentFile() && MWMP::scriptGatesSelf(MWMP::runningScript());', 1, true) ~= nil)
  local pp = io.open('./openmw/apps/openmw/mwmp/puppets.cpp'):read('*a')
  local lb = io.open('./openmw/apps/openmw/mwmp/luabindings.cpp'):read('*a')
  check('an empty self-gate list gates nothing; the class table clears the list',
    pp:find('return !set.empty() && !scriptId.empty() && set.count(Misc::StringUtils::lowerCase(scriptId)) > 0;', 1, true) ~= nil
      and pp:find('onActivateScripts().clear();\n        selfGateScripts().clear();', 1, true) ~= nil)
  check('mp.setScriptsGatingSelf fills it', lb:find('api["setScriptsGatingSelf"]', 1, true) ~= nil
    and lb:find('setScriptGatesSelf(*id);', 1, true) ~= nil)

  -- quests.lua: ScriptClasses `selfGates` reaches the engine on the peer, after the classes.
  local function boot(system)
    package.loaded['scripts.mp.quests'] = nil
    local e = stubs.install({ system = system })
    local q = require('scripts.mp.quests')
    q.init({ playerFn = function() return nil end })
    return e, q
  end
  local e, q = boot(true)
  local order = {}
  e.mp.setScriptClasses = function() order[#order + 1] = 'classes' end
  e.mp.setScriptsGatingSelf = function(ids) order[#order + 1] = 'gates:' .. table.concat(ids, ',') end
  q.handlers.MP_ScriptClasses({ world = {}, client = { 'strong1' }, both = { 'eb_pestscript', 'lookout' }, selfGates = { 'eb_pestscript' }, part = 1, parts = 2 })
  q.handlers.MP_ScriptClasses({ world = {}, client = {}, both = { 'plaguerat1' }, selfGates = { 'plaguerat1' }, part = 2, parts = 2 })
  check('the peer hands selfGates to the engine, collected over the parts, after setScriptClasses',
    #order == 2 and order[1] == 'classes' and order[2] == 'gates:eb_pestscript,plaguerat1', table.concat(order, ' '))
  local saidGates = false
  for _, l in ipairs(e.calls.prints) do if l:find('2 self-gating', 1, true) then saidGates = true end end
  check('and logs how many', saidGates)
  order = {}
  q.handlers.MP_ScriptClasses({ world = {}, client = { 'strong1' }, both = { 'lookout' }, part = 1, parts = 1 })
  check('a table without the list sets none', #order == 1 and order[1] == 'classes', table.concat(order, ' '))
  e, q = boot(false)
  order = {}
  e.mp.setScriptClasses = function() order[#order + 1] = 'classes' end
  e.mp.setScriptsGatingSelf = function() order[#order + 1] = 'gates' end
  q.handlers.MP_ScriptClasses({ world = { 'w' }, client = {}, both = { 'eb_pestscript' }, selfGates = { 'eb_pestscript' }, part = 1, parts = 1 })
  check('a player client never sets it (its own script copy is the one that toggles)', #order == 1 and order[1] == 'classes', table.concat(order, ' '))
end

-- OT3-611 (s426): a reconnect keeps the net objects it had. objects.reset() used to forget them while
-- they stayed in the world, so the rejoin's cell state placed a second copy of each. An author's own
-- chest of a dynamic record came back as a placeholder item, with the real chest orphaned beside it,
-- and the chest:open after the deploy never answered.
print('objects.lua -- OT3-611 a reconnect re-adopts its net objects, and drops what the server no longer has')
do
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
  env = stubs.install({})
  local ty = package.loaded['openmw.types']
  ty.Weapon = ty.Weapon or {}
  ty.Weapon.TYPE = ty.Weapon.TYPE or { Arrow = 12, Bolt = 13, MarksmanThrown = 11 }
  ty.Item.objectIsInstance = function(o) return o.isItem == true end
  ty.Actor.objectIsInstance = function(o) return o.isActor == true end
  local ut = package.loaded['openmw.util']
  ut.transform = ut.transform or { rotateZ = function() return {} end }
  local made, removed, moved = {}, {}, {}
  local function body(id, rec, isItem, x)
    local o = { id = id, recordId = rec, isItem = isItem, count = 1, position = { x = x or 10, y = 20, z = 0 } }
    o.isValid = function() return removed[id] == nil end
    o.remove = function() removed[id] = true end
    o.teleport = function(self, cellArg, pos) moved[id] = pos; self.position = pos end
    return o
  end
  env.world.createObject = function(rid)
    local o = body('new' .. (#made + 1), rid, rid ~= 'Generated:0x12', 10)
    made[#made + 1] = o
    return o
  end
  local objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return nil end, ownCellKeyFn = function() return '0,0' end,
    placeholderItemFn = function() return 'mp_placeholder' end, noticeFn = function() end })
  local h = objects.handlers
  -- Before the deploy: our chest (net 1, acked) and a friend's drop (net 2) and a drop that will be taken
  -- while we are away (net 3).
  local chest = body('chest', 'Generated:0x12', false)
  objects.markNetSpawned(chest)
  objects.requestSpawn(chest, chest.position, '0,0')
  h.MP_ObjectSpawnAck({ tempId = 1, netId = 1 })
  h.MP_ObjectPlace({ netId = 2, recordId = 'iron dagger', cellKey = '0,0', x = 50, y = 20, z = 0, count = 1 })
  h.MP_ObjectPlace({ netId = 3, recordId = 'iron longsword', cellKey = '0,0', x = 90, y = 20, z = 0, count = 1 })
  local dagger, sword = objects.objOfNet(2), objects.objOfNet(3)
  check('before the reconnect: the chest and both drops are net objects', objects.objOfNet(1) == chest and dagger ~= nil and sword ~= nil)
  -- The connection drops; reset runs on every state short of Joined (twice here).
  objects.reset()
  objects.reset()
  check('reset forgets the net ids', objects.objOfNet(1) == nil and objects.objOfNet(2) == nil)
  local before = #made
  -- The rejoin's cell state: the chest and the dagger are still there (the dagger moved), the sword is gone.
  h.MP_WorldCellState({ cellKey = '0,0', actorsComplete = true, placed = {
    { netId = 1, recordId = 'Generated:0x12', cellKey = '0,0', x = 10, y = 20, z = 0, count = 1, byId = 1 },
    { netId = 2, recordId = 'iron dagger', cellKey = '0,0', x = 70, y = 20, z = 0, count = 1 },
  } })
  check('our own chest is net 1 again, the same object (not a placeholder beside an orphan)',
    objects.objOfNet(1) == chest and objects.netIdOf(chest) == 1 and removed.chest == nil)
  check('the dagger is the same object, moved to where the server has it',
    objects.objOfNet(2) == dagger and moved[dagger.id] ~= nil and moved[dagger.id].x == 70)
  check('nothing new was built for them', #made == before, string.format('%d new object(s)', #made - before))
  check('the drop taken while we were away is removed, not left lying unaddressable',
    removed[sword.id] == true and objects.objOfNet(3) == nil)
  -- A net id the server now gives to another record: our old copy goes, the new one is built.
  objects.reset()
  h.MP_WorldCellState({ cellKey = '0,0', actorsComplete = true, placed = {
    { netId = 2, recordId = 'iron mace', cellKey = '0,0', x = 70, y = 20, z = 0, count = 1 },
  } })
  check('another record under the same net id: the old copy removed, the new one built',
    removed[dagger.id] == true and objects.objOfNet(2) ~= nil and objects.objOfNet(2).recordId == 'iron mace')
  check('and the chest the list no longer names is removed with the rest', removed.chest == true)
  local ws = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('global.lua resets objects before worldmp (reset reads the record net ids before they are cleared)',
    ws:find('objects.reset()\n            actors.reset()\n            quests.reset()\n            worldmp.reset()', 1, true) ~= nil)
  package.loaded['scripts.mp.objects'] = nil
  package.loaded['scripts.mp.world'] = nil
end

-- ============================== OT3-614: gscript: reads a global script's state in the handler (s427)
print('OT3-614 -- gscript:<id>:<nonce> publishes a global script\'s running flag and locals, test builds only')
do
  for _, m in ipairs({ 'scripts.mp.net', 'scripts.mp.identity', 'scripts.mp.json', 'scripts.mp.objects', 'scripts.mp.actors',
      'scripts.mp.combat', 'scripts.mp.quests', 'scripts.mp.world', 'scripts.mp.admin', 'scripts.mp.reconcile', 'scripts.mp.avatars' }) do
    package.loaded[m] = nil
  end
  local env = stubs.install({})
  local anything
  local mt = {}
  mt.__index = function() return anything end
  mt.__call = function() return anything end
  mt.__add = function() return 0 end; mt.__sub = mt.__add; mt.__mul = mt.__add; mt.__div = mt.__add
  mt.__unm = function() return 0 end
  mt.__concat = function(a, b) return tostring(type(a) == 'table' and '' or a) .. tostring(type(b) == 'table' and '' or b) end
  mt.__len = function() return 0 end
  mt.__lt = function() return false end; mt.__le = function() return false end
  anything = setmetatable({}, mt)
  local function permissive(tb)
    local old = getmetatable(tb)
    local oldIndex = old and old.__index
    return setmetatable(tb, { __index = function(tbl, k)
      if oldIndex then
        local v = type(oldIndex) == 'function' and oldIndex(tbl, k) or oldIndex[k]
        if v ~= nil then return v end
      end
      return anything
    end })
  end
  setmetatable(package.loaded['openmw.mp'], nil)
  for _, name in ipairs({ 'openmw.world', 'openmw.core', 'openmw.types', 'openmw.util', 'openmw.interfaces', 'openmw.mp' }) do
    permissive(package.loaded[name])
  end
  for _, sub in ipairs({ 'Actor', 'NPC', 'Item', 'Player' }) do permissive(env.types[sub]) end
  permissive(env.core.magic); permissive(env.world.mwscript)
  local scripts = { strong_build1_h = { running = true, vars = { daysPassed = 3, myDay = 12 } }, idle = { running = false, vars = { n = 0 } } }
  rawset(env.world.mwscript, 'getGlobalScript', function(id)
    local sc = scripts[string.lower(id)]
    if not sc then return nil end
    return { isRunning = sc.running, variables = sc.vars }
  end)
  local published = {}
  package.loaded['openmw.mp'].set = function(k, v) published[k] = v end
  local json = require('scripts.mp.json')
  local ok, script = pcall(function() return assert(loadfile('./openmw/files/data/scripts/mp/global.lua'))() end)
  check('global.lua loads for the gscript: hook', ok and type(script) == 'table', tostring(script))
  if ok and type(script) == 'table' then
    pcall(script.engineHandlers.onInit)
    local h = script.eventHandlers.mpTestGlobalScript
    check('global.lua has the mpTestGlobalScript handler', type(h) == 'function')
    local function read(id, nonce)
      published.globalScript = nil
      local okH, errH = pcall(h, { id = id, nonce = nonce })
      if not okH then return nil, tostring(errH) end
      return published.globalScript and json.decode(published.globalScript), nil
    end
    local r, e = read('Strong_Build1_H', '42')
    check('a running script: present, running, its locals by lowercased name, the nonce echoed',
      r ~= nil and r.present == true and r.running == true and r.vars.dayspassed == 3 and r.vars.myday == 12 and r.nonce == '42',
      tostring(e) .. ' ' .. tostring(published.globalScript))
    r = read('idle', '7')
    check('a script the engine holds but does not run: present, not running', r ~= nil and r.present == true and r.running == false)
    r = read('nosuch', '8')
    check('a script the engine does not hold: not present (not an error)', r ~= nil and r.present == false and r.running == false and r.nonce == '8')
  end
  local pl = io.open('./openmw/files/data/scripts/mp/player.lua'):read('*a')
  local gl = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('player.lua dispatches gscript:<id>[:<nonce>] to mpTestGlobalScript',
    pl:find("cmd:match('^gscript:([^:]+):?(.*)$')", 1, true) ~= nil and pl:find("core.sendGlobalEvent('mpTestGlobalScript'", 1, true) ~= nil)
  local function strip(src)
    local out, skip = {}, false
    for line in (src .. '\n'):gmatch('([^\n]*)\n') do
      if line:match('^%s*%-%- @testhook begin') then skip = true; out[#out + 1] = ''
      elseif line:match('^%s*%-%- @testhook end') then skip = false; out[#out + 1] = ''
      else out[#out + 1] = skip and '' or line end
    end
    return table.concat(out, '\n')
  end
  check('mpTestGlobalScript is blanked out of the release bake', gl:find('mpTestGlobalScript', 1, true) ~= nil and not strip(gl):find('mpTestGlobalScript', 1, true))
  local sc = io.open('./wasm-build/mp-scenarios/s427-next-day.mjs'):read('*a')
  check('s427 reads the stronghold counter through gscript:, not a scratch global set by a dialogue result',
    sc:find('gscript:${SCRIPT}:${nonce}', 1, true) ~= nil and not sc:find('Set ${SCRATCH} to', 1, true))
end

-- OT3-617 (s442): TWO PLAYERS BUY THE SHOP'S ONLY ITEM; THE LOSER'S TAKE IS SENT AND REFUSED, NEVER
-- ABSORBED. Sweep 4 ended with the only Dwemer coin in both packs: the loser's engine had already
-- taken it when the winner's ContainerUpdate arrived, the -1 removed nothing, the expected store
-- matched, and the take became the rebase's baseline (never sent). And a barter closed inside a
-- rebase's expect frames (a purchase right after a reopen's ContainerState) returned from its last
-- diff with nothing said; the watch was then dropped.
print('OT3-617 a shop item taken just before a network apply, or closed inside the expect frames, is still sent')
do
  local OB = './openmw/files/data/scripts/mp/objects.lua'
  local store, pack, sent, logged, t = {}, {}, {}, {}, 100
  local function packItems(counts)
    local out = {}
    for id, n in pairs(counts) do out[#out + 1] = { recordId = id, count = n } end
    return out
  end
  local storeObj = { getAll = function()
    local out = {}
    for id, n in pairs(store) do
      out[#out + 1] = { recordId = id, count = n,
        remove = function(_, k) store[id] = store[id] - k; if store[id] <= 0 then store[id] = nil end end }
    end
    return out
  end }
  local cw, theObj = {}, { id = 'arrille' }
  local names = {
    frameNo = 0, guard = freshGuard(), dropOut = function() end, containerWatch = cw, pendingOps = {}, containerData = {},
    CONTAINER_POLL = 0.25, EXPECT_FRAMES = 3,
    print = function(...) logged[#logged + 1] = table.concat({ ... }, ' ') end,
    deps = { playerFn = function() return { id = 'me' } end },
    worldmp = { toLocal = function(x) return x end },
    world = { createObject = function(id, n) return { moveInto = function() store[id] = (store[id] or 0) + n end } end },
    lootStore = function() return storeObj end,
    types = { Actor = { inventory = function() return { getAll = function() return packItems(pack) end } end } },
    core = { getRealTime = function() return t end },
    snapshotContainer = function() local c = {}; for id, n in pairs(store) do c[id] = n end; return c end,
    objects = { sendContainerOp = function(_, op, id, n, w) sent[#sent + 1] = { s = op .. ':' .. id .. ':' .. n, w = w } end },
    resolveBody = function() return theObj end, netKey = tostring, refKeyOfObj = function() return 'c:1:1' end,
    applyMerchantGold = function() end,
  }
  local dfn, err = excerpt(OB, 'local function sameCounts(a, b)', 'local function trackContainerData(', nil, 'return diffContainer', names)
  local afn, aerr = excerpt(OB, 'local function applyContainerDelta(obj, itemId, dn)', 'local function sameCounts(a, b)', nil, 'return applyContainerDelta', names)
  check('diffContainer and applyContainerDelta are where this test expects them', dfn ~= nil and afn ~= nil, tostring(err) .. ' ' .. tostring(aerr))
  if dfn and afn then
    names.diffContainer, names.applyContainerDelta = dfn(), afn()
  end
  local ufn, uerr = excerpt(OB, 'handlers.MP_ContainerUpdate = function(data)\n', '\nhandlers.MP_ContainerOpResult', 'local handlers = {}',
    'return handlers.MP_ContainerUpdate', names)
  check('MP_ContainerUpdate is where this test expects it', ufn ~= nil, tostring(uerr))
  if dfn and afn and ufn then
    local diff, upd = names.diffContainer, ufn()
    local obj = theObj
    local function poll() t = t + 0.25; names.frameNo = names.frameNo + 1; diff(obj, cw.arrille) end
    local function sentList() local o = {}; for _, s in ipairs(sent) do o[#o + 1] = s.s end; return table.concat(o, ',') end
    -- The race: B's window lists the coin (the store and the baseline hold it).
    store, pack = { misc_dwrv_coin00 = 1, ingred_scrib_jerky_01 = 4 }, { gold_001 = 195 }
    cw.arrille = { obj = obj, live = true, gold = 800, last = { misc_dwrv_coin00 = 1, ingred_scrib_jerky_01 = 4 }, pack = { gold_001 = 195 } }
    -- B presses Offer: the coin leaves the merchant and lands in B's pack, before any poll...
    store.misc_dwrv_coin00 = nil
    pack = { misc_dwrv_coin00 = 1, gold_001 = 136 }
    -- ...and the winner's Update arrives.
    upd({ net = 7, delta = { itemId = 'misc_dwrv_coin00', dn = -1 } })
    for _ = 1, 12 do poll() end
    check('the loser\'s take, made before the winner\'s Update landed, is sent (once) for the server to refuse',
      #sent == 1 and sent[1].s == 'take:misc_dwrv_coin00:1' and sent[1].w == cw.arrille, sentList() .. ' | ' .. table.concat(logged, ' | '))
    -- A purchase inside a rebase's expect frames, then the window closes (the final diff).
    sent, logged = {}, {}
    local w = cw.arrille
    w.last, w.rebase, w.expect, w.expectFrame = nil, true, { ingred_scrib_jerky_01 = 4 }, names.frameNo + 3
    w.pack = { gold_001 = 136, misc_dwrv_coin00 = 1 }
    store.ingred_scrib_jerky_01 = 3
    pack = { misc_dwrv_coin00 = 1, ingred_scrib_jerky_01 = 1, gold_001 = 131 }
    diff(obj, w) -- a plain poll inside the expect frames waits
    check('a poll inside the expect frames still waits', #sent == 0, sentList())
    diff(obj, w, true) -- the window closed: the last diff
    check('the barter\'s last diff inside the expect frames sends the take, linked to that barter\'s watch',
      #sent == 1 and sent[1].s == 'take:ingred_scrib_jerky_01:1' and sent[1].w == w, sentList())
    -- An apply still landing (its create not in the store yet) is not reported at the close: no pack half.
    sent = {}
    w.last, w.rebase, w.expect, w.expectFrame = nil, true, { ingred_scrib_jerky_01 = 3, misc_dwrv_coin00 = 1 }, names.frameNo + 3
    w.pack = { misc_dwrv_coin00 = 1, ingred_scrib_jerky_01 = 1, gold_001 = 131 }
    diff(obj, w, true)
    check('a create still landing at the close is not a take', #sent == 0, sentList())
  end
  local o = io.open(OB):read('*a')
  local sc = o:match('function objects%.sendContainerOp%((.-)\nend') or ''
  check('sendContainerOp links a take to the watch that diffed it (onBarterClose lets the watch go first)',
    sc:find('obj, op, itemId, n, watch)', 1, true) == 1 and sc:find('local bw = watch or containerWatch[obj.id]', 1, true) ~= nil)
  local bc = o:match('function objects%.onBarterClose%(%)(.-)\nend') or ''
  check('onBarterClose and the expiry run the FINAL diff',
    bc:find("diffContainer, watch.obj, watch, true)", 1, true) ~= nil and o:find("'containerWatch.final', diffContainer, obj, watch, true)", 1, true) ~= nil)
  local cs = o:match('handlers%.MP_ContainerState = function%(data%)(.-)\nend') or ''
  check('a ContainerState says our unreported moves before it rewrites the store',
    cs:find("'containerState.flush', diffContainer", 1, true) ~= nil
      and cs:find('containerState.flush', 1, true) < cs:find('setContainerContents(obj', 1, true))
end

-- OT3-611 (s426, sweep 5 on fa334381): "A's chest never held the ingred_moon_sugar_01 of the second
-- put". The scenario reopens the chest (still watched from the open before) and puts at once. The
-- reopen's watch, armed CONTAINER_OPEN_DELAY later, started from the store as it was by then -- the
-- put already in it -- so the put was nobody's: not sent, and the ContainerState answering the open
-- took it out of the chest again. The server never saw a put (no refusal in its log).
print('objects.lua -- OT3-611 a put just before a reopen arms is still reported (the reopen keeps the chest\'s watch)')
do
  local OB = './openmw/files/data/scripts/mp/objects.lua'
  local store, pack, sent, opens, logged, t = {}, {}, {}, 0, {}, 100
  local function copy(c) local o = {}; for id, n in pairs(c) do o[id] = n end; return o end
  local function items(counts)
    local out = {}
    for id, n in pairs(counts) do out[#out + 1] = { recordId = id, count = n } end
    return out
  end
  local cw = {}
  local chest = { id = 'chest', isValid = function() return true end }
  local names = {
    frameNo = 0, guard = freshGuard(), dropOut = function() end, containerWatch = cw, openRetries = {}, harvestTaken = {},
    containerOpenPending = {}, CONTAINER_WATCH_SECONDS = 15, CONTAINER_OPEN_DELAY = 0.2, CONTAINER_OPEN_RETRIES = 5,
    print = function(...) logged[#logged + 1] = table.concat({ ... }, ' ') end,
    deps = { playerFn = function() return { id = 'me' } end },
    types = { Actor = { inventory = function() return { getAll = function() return items(pack) end } end, objectIsInstance = function() return false end },
      Container = { objectIsInstance = function() return true end, record = function() return {} end } },
    core = { getRealTime = function() return t end },
    snapshotContainer = function() return copy(store) end,
    packSnapshot = function() return copy(pack) end,
    countsToItems = function(c) return items(c or {}) end,
    sendAddressed = function(name) if name == 'ContainerOpen' then opens = opens + 1 end; return true end,
    objects = { sendContainerOp = function(_, op, id, n) sent[#sent + 1] = op .. ':' .. id .. ':' .. n end },
  }
  local dfn, derr = excerpt(OB, 'local function sameCounts(a, b)', 'local function trackContainerData(', nil, 'return diffContainer', names)
  local ofn, oerr = excerpt(OB, 'local function openContainerNow(object, now, live, packAtOpen, pick)', '\n-- BARTER. A merchant', nil,
    'return openContainerNow', names)
  check('diffContainer and openContainerNow are where this test expects them', dfn ~= nil and ofn ~= nil, tostring(derr) .. ' ' .. tostring(oerr))
  if dfn and ofn then
    local diff, openNow = dfn(), ofn()
    local function poll(dt) t = t + (dt or 0.25); names.frameNo = names.frameNo + 1; if cw.chest then diff(chest, cw.chest) end end
    -- The open after the deploy: the cuirass is in the chest, the sugar in the pack.
    store, pack = { iron_cuirass = 1 }, { ingred_moon_sugar_01 = 1, ['iron dagger'] = 1 }
    openNow(chest, t, nil, copy(pack))
    local w1 = cw.chest
    check('the first open arms a watch and tells the server', w1 ~= nil and opens == 1 and w1.until_ == t + 15)
    poll()
    -- Six seconds on (a trade in between), the reopen: its pack is read now, its watch arms 0.2 s later.
    t = t + 6
    local packAtReopen = copy(pack)
    -- The put lands before that, with no poll of the old watch in between.
    pack = { ['iron dagger'] = 1 }
    store = { iron_cuirass = 1, ingred_moon_sugar_01 = 1 }
    t = t + 0.2
    openNow(chest, t, nil, packAtReopen)
    check('the reopen is still announced to the server', opens == 2, tostring(opens))
    check('the chest keeps the watch it had, with the window extended from the reopen', cw.chest == w1 and w1.until_ == t + 15 and w1.nextPoll == 0,
      tostring(cw.chest == w1) .. ' until ' .. tostring(cw.chest and cw.chest.until_))
    poll(0.016)
    check('the put made just before the reopen armed is reported, once', #sent == 1 and sent[1] == 'put:ingred_moon_sugar_01:1',
      table.concat(sent, ',') .. ' | ' .. table.concat(logged, ' | '))
    for _ = 1, 10 do poll() end
    check('...and nothing else is', #sent == 1, table.concat(sent, ','))
    -- A barter window is not a chest: its reopen starts a new watch, as before (it has a close and a purse).
    local wLive = { obj = chest, live = true, last = {}, pack = {}, until_ = math.huge }
    cw.chest = wLive
    openNow(chest, t, true, copy(pack))
    check('a live (barter) watch is replaced by its reopen, as before', cw.chest ~= wLive and cw.chest.live == true)
    -- An expired chest watch is gone from the table (the tick lets it go): the next open starts one.
    cw.chest = nil
    openNow(chest, t, nil, copy(pack))
    check('with no watch left, an open starts a new one', cw.chest ~= nil and cw.chest ~= w1 and cw.chest.last.ingred_moon_sugar_01 == 1)
  end
  -- The chest:put test hook: a script's put is not made before the open's watch has armed.
  local GL = './openmw/files/data/scripts/mp/global.lua'
  local now, pending, moved, requeued, mirror = 50, true, {}, {}, {}
  local chestObj = { recordId = 'Generated:0x12', isValid = function() return true end }
  local hnames = {
    playerScript = function() return { id = 'me' } end, chestObj = chestObj,
    print = function() end,
    mp = { set = function(k, v) mirror[k] = v end },
    core = { getRealTime = function() return now end, sendGlobalEvent = function(name, d) requeued[#requeued + 1] = { name = name, d = d } end },
    objects = { openPending = function(o) return o == chestObj and pending end, netIdOf = function() return 1 end },
    types = { Actor = { objectIsInstance = function() return false end,
        inventory = function() return { getAll = function() return { { recordId = 'ingred_moon_sugar_01', moveInto = function(_, s) moved[#moved + 1] = s end } } end } end },
      Container = { content = function() return 'the chest store' end } },
  }
  local hfn, herr = excerpt(GL, '    mpChestPut = function(data)', '    -- Open the chest formally', 'local h = {', '}\nreturn h.mpChestPut', hnames)
  check('the chest:put hook is where this test expects it', hfn ~= nil, tostring(herr))
  if hfn then
    local put = hfn()
    put({ id = 'ingred_moon_sugar_01' })
    check('while the open is still arming, the put is asked again next frame and nothing moves',
      #moved == 0 and #requeued == 1 and requeued[1].name == 'mpChestPut' and requeued[1].d.id == 'ingred_moon_sugar_01' and requeued[1].d.waitUntil == 53)
    pending = false
    put(requeued[1].d)
    check('once it has armed, the item moves into the chest and the mirror says so',
      #moved == 1 and moved[1] == 'the chest store' and #requeued == 1 and mirror.chestPut == 'ingred_moon_sugar_01=moved:1', tostring(mirror.chestPut))
    pending, now, moved = true, 54, {}
    put({ id = 'ingred_moon_sugar_01', waitUntil = 53 })
    check('an open that never arms does not hold the put for ever (3 s)', #moved == 1 and #requeued == 1)
    put({ id = 'iron_cuirass', waitUntil = 53 })
    check('an item the pack does not hold is said, not silent', mirror.chestPut == 'iron_cuirass=no-item', tostring(mirror.chestPut))
    chestObj.isValid = function() return false end -- removed (the rejoin's list no longer named it)
    put({ id = 'ingred_moon_sugar_01' })
    check('no chest is said, not silent', mirror.chestPut == 'ingred_moon_sugar_01=no-chest', tostring(mirror.chestPut))
  end
end

check(string.format('no handler, tick or batch entry failed unexpectedly anywhere in this run (%d guard lines)', #guardLines),
  #guardLines == 0, table.concat(guardLines, '\n        '))
print('\n' .. guardSummary .. hookLine)

print(string.format('\n%d passed, %d failed', pass, fail))
os.exit(fail == 0 and 0 or 1)
