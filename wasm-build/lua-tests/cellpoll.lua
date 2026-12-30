-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- THE CLIENT'S OBJECT POLL READS A CELL ONLY WHEN IT CHANGED (OT3-1063 finding 712). Once a second
-- objects.lua read the enabled flag of every object of the player's cell and the lock and trap of
-- every door and container of nine cells, all in one frame. The engine now stamps a cell
-- (mp.cellWatch) and Lua reads the ones whose stamp moved. This counts the reads, and checks that
-- nothing else changed: random lives (script toggles with and without a note, the server's applies,
-- locks, traps, doors used, things carried to another cell, the player walking about) with the
-- stamp and without it must send the same messages in the same updates.
-- run.lua calls this with its own check().
local M = { LIVES = 60 }

local function show(v)
  if type(v) ~= 'table' then return tostring(v) end
  local ks = {}
  for k in pairs(v) do ks[#ks + 1] = tostring(k) end
  table.sort(ks)
  for i, k in ipairs(ks) do ks[i] = k .. '=' .. (type(v[k]) == 'table' and (v[k].id or '{}') or tostring(v[k])) end
  return table.concat(ks, ' ')
end

-- opts: stamps, seed, ticks, quiet (nothing happens). Returns log (a string per update), reads (per update), handlers' errors.
function M.run(stubs, opts)
  for _, m in ipairs({ 'objects', 'retry', 'outbox' }) do package.loaded['scripts.mp.' .. m] = nil end
  local env = stubs.install({ system = false })
  local ty, C, W = package.loaded['openmw.types'], package.loaded['openmw.core'], package.loaded['openmw.world']
  local saved = { C.contentFiles, C.getFormId, W.getExteriorCell, print, ty.Player.objectIsInstance }
  local complaints = {}
  print = function(...) local s = table.concat({ ... }, ' '); if s:find('failed', 1, true) then complaints[#complaints + 1] = s end end
  local seed = opts.seed or 1
  local function rnd(n) seed = (seed * 16807) % 2147483647; return seed % n + 1 end

  local reads = 0
  local objs, cells, landing, notes = {}, {}, {}, {}
  local function cellOf(name, x, y)
    local c = { isExterior = x ~= nil, gridX = x, gridY = y, name = name, loaded = true }
    function c:getAll(kind)
      self.loaded = true
      local list = {}
      for _, o in ipairs(objs) do
        if rawget(o, 'cell') == self and not rawget(o, 'gone') and (not kind or rawget(o, 'kind') == kind) then list[#list + 1] = o end
      end
      reads = reads + #list
      return list
    end
    cells[#cells + 1] = c
    return c
  end
  local grid = {}
  for x = -1, 2 do for y = -1, 1 do grid[x .. ',' .. y] = cellOf('', x, y) end end
  local inn = cellOf('the inn')
  W.getExteriorCell = function(x, y) return grid[x .. ',' .. y] end

  ty.Weapon = { TYPE = { Arrow = 12, Bolt = 13, MarksmanThrown = 11 } }
  ty.Player.objectIsInstance = function() return false end
  ty.Actor.objectIsInstance = function() return false end
  ty.Item.objectIsInstance = function() return false end
  ty.Door = { objectIsInstance = function(o) return rawget(o, 'kind') == ty.Door end, isTeleport = function() return false end,
    getDoorState = function() return 0 end, isClosed = function() return true end, isOpen = function() return false end, STATE = { Idle = 0, Opening = 1, Closing = 2 } }
  ty.Container = { objectIsInstance = function(o) return rawget(o, 'kind') == ty.Container end }
  local L = {}
  ty.Lockable = L
  L.objectIsInstance = function(o) return rawget(o, 'kind') ~= 'static' end
  L.isLocked = function(o) reads = reads + 1; return rawget(o, 'lock') ~= false end
  L.getLockLevel = function(o) return rawget(o, 'lock') or 0 end
  local function refused() if rnd(4) == 1 then error('refused') end end -- the server's word is known here, and the engine has not followed
  L.lock = function(o, level) refused(); rawset(o, 'lock', level) end
  L.unlock = function(o) refused(); rawset(o, 'lock', false) end
  L.getTrapSpell = function(o) return rawget(o, 'trap') and { id = rawget(o, 'trap') } or nil end
  L.setTrapSpell = function(o, s) refused(); rawset(o, 'trap', s or false) end

  local meta = {
    __index = function(t, k) if k == 'enabled' then reads = reads + 1; return rawget(t, '_en') end end,
    __newindex = function(t, k, v)
      if k ~= 'enabled' then return rawset(t, k, v) end
      if rnd(5) == 1 then return end -- never lands (a ref that left its cell)
      landing[#landing + 1] = function() -- a deferred action, as in the engine; World::enable notes a change
        if rawget(t, '_en') == v then return end
        rawset(t, '_en', v)
        notes[#notes + 1] = { kind = 'enable', ref = t, cellKey = 'x', on = v }
      end
    end }
  local function add(kind, cell)
    local o = setmetatable({ id = 'o' .. (#objs + 1), recordId = 'thing', contentFile = 'morrowind.esm', kind = kind, cell = cell, home = cell,
      _en = rnd(4) ~= 1, lock = kind ~= 'static' and rnd(3) == 1 and rnd(50) or false, trap = kind ~= 'static' and rnd(5) == 1 and 'spark' or false,
      count = 1 }, meta)
    function o:isValid() return true end
    function o:sendEvent() end
    objs[#objs + 1] = o
    return o
  end
  for _, c in ipairs(cells) do
    for _ = 1, opts.each or 3 do add('static', c); add(ty.Door, c); add(ty.Container, c) end
  end

  env.mp.cellWatch = opts.stamps and function(cell, own)
    if not cell.loaded then return nil end
    local s = {}
    for _, o in ipairs(objs) do
      if rawget(o, 'cell') == cell and not rawget(o, 'gone') and (own or rawget(o, 'kind') ~= 'static') then
        s[#s + 1] = o.id .. (own and tostring(rawget(o, '_en')) or '') .. tostring(rawget(o, 'lock')) .. tostring(rawget(o, 'trap'))
      end
    end
    return table.concat(s, ';')
  end or nil

  local player = { id = 'player', isValid = function() return true end, cell = cells[1] }
  local objects = require('scripts.mp.objects')
  objects.init({ playerFn = function() return player end, ownCellKeyFn = function() return '0,0' end, noticeFn = function() end,
    ownIdFn = function() return 7 end })
  local H = objects.handlers
  local held, log, perTick, now, at = {}, {}, {}, 0, 0
  for tick = 1, opts.ticks do
    now = now + ({ 0.016, 0.033, 0.1, 0.4 })[rnd(4)]
    env.advance(now - at); at = now
    -- busy lives, and ones in which most polls find nothing
    for _ = 1, (opts.quiet or rnd(opts.calm or 1) ~= 1) and 0 or rnd(3) - 1 do
      -- mostly the same few, so that one change meets another
      local o, what = objs[rnd(3) == 1 and rnd(#objs) or rnd(4)], rnd(14)
      local lockable = rawget(o, 'kind') ~= 'static'
      if what == 1 or what == 2 then -- a script toggles it, and the engine leaves a note (1) or not (2)
        rawset(o, '_en', not rawget(o, '_en'))
        if what == 1 then notes[#notes + 1] = { kind = 'enable', ref = o, cellKey = 'x', on = rawget(o, '_en'), script = 'q' } end
      elseif what <= 4 then H.MP_ObjectEnabled({ ref = o, cellKey = 'x', byId = 0, enabled = rnd(2) == 1 })
      elseif what == 5 and lockable then H.MP_ObjectLock({ ref = o, byId = 0, lockLevel = rnd(2) == 1 and rnd(50) or nil })
      elseif what == 6 and lockable then H.MP_ObjectTrap({ ref = o, byId = 0 })
      elseif what == 7 and lockable then rawset(o, 'lock', not rawget(o, 'lock') and rnd(50))
      elseif what == 8 and lockable then rawset(o, 'trap', not rawget(o, 'trap') and 'spark')
      elseif what == 9 and lockable then rawset(o, 'lock', rnd(50)) -- another level, still locked: no window reports that
      elseif what == 10 then rawset(o, 'cell', rnd(2) == 1 and rawget(o, 'home') or cells[rnd(#cells)])
      elseif what == 14 then -- a note, and the ref put back before the poll without one
        notes[#notes + 1] = { kind = 'enable', ref = o, cellKey = 'x', on = not rawget(o, '_en'), script = 'q' }
      elseif what == 11 then rawset(o, 'gone', not rawget(o, 'gone'))
      elseif what == 12 then player.cell = cells[rnd(2) == 1 and 1 or rnd(#cells)]
      elseif rawget(o, 'kind') == ty.Door then
        objects.notePreActivateLock(o, player)
        if rnd(2) == 1 then rawset(o, 'lock', false) end -- a key
        objects.onActivate(o, player)
      end
    end
    if not opts.quiet and rnd(20 * (opts.calm or 1)) == 1 then cells[rnd(#cells)].loaded = false end
    local before = #env.calls.events
    local ns, taken = notes, {}
    notes = {}
    for _, n in ipairs(ns) do if objects.claimEnableNote(n) then taken[#taken + 1] = n end end
    reads = 0
    objects.tick(now)
    perTick[tick] = reads
    for _, n in ipairs(held) do objects.onScriptNote(n) end
    held = taken
    for _, f in ipairs(landing) do f() end
    landing = {}
    local said = {}
    for i = before + 1, #env.calls.events do said[#said + 1] = env.calls.events[i].name .. '(' .. show(env.calls.events[i].body) .. ')' end
    log[tick] = table.concat(said, ' ')
  end
  C.contentFiles, C.getFormId, W.getExteriorCell, print, ty.Player.objectIsInstance = saved[1], saved[2], saved[3], saved[4], saved[5]
  package.loaded['scripts.mp.objects'] = nil
  return log, perTick, complaints
end

function M.checks(check, stubs)
  print('OT3-1063 finding 712: the client reads a cell\'s objects when they changed, not once a second')
  local _, quiet, said = M.run(stubs, { stamps = true, quiet = true, ticks = 200, each = 30 })
  local total, worst = 0, 0
  for t = 20, #quiet do total = total + quiet[t]; worst = math.max(worst, quiet[t]) end
  check('a town in which nothing changes is read once', quiet[1] > 500 and total == 0, quiet[1] .. ' reads at first, then ' .. total .. ', at most ' .. worst .. ' in a frame')
  local differ, events, kinds, failed, saved, spent = nil, 0, {}, #said, 0, 0
  for seed = 1, M.LIVES do
    local calm = ({ 1, 6, 25 })[seed % 3 + 1]
    local a, ra, ca = M.run(stubs, { stamps = false, seed = seed * 7919, ticks = 600, calm = calm })
    local b, rb, cb = M.run(stubs, { stamps = true, seed = seed * 7919, ticks = 600, calm = calm })
    failed = failed + #ca + #cb
    for t = 1, #a do
      spent, saved = spent + ra[t], saved + ra[t] - rb[t]
      for name in a[t]:gmatch('(%u%a+)%(') do events = events + 1; kinds[name] = (kinds[name] or 0) + 1 end
      if a[t] ~= b[t] and not differ then differ = string.format('seed %d update %d: "%s" / "%s"', seed, t, a[t], b[t]) end
    end
  end
  check('...and what it tells the server is the same, message for message (' .. M.LIVES .. ' lives)', differ == nil and failed == 0, differ or (failed .. ' failures'))
  check('...in lives in which it had something to say', (kinds.ObjectEnabled or 0) > 100 and (kinds.ObjectLock or 0) > 100 and (kinds.ObjectTrap or 0) > 50,
    string.format('%d enabled, %d locks, %d traps', kinds.ObjectEnabled or 0, kinds.ObjectLock or 0, kinds.ObjectTrap or 0))
  check('...for fewer reads', saved > spent / 4, saved .. ' of ' .. spent .. ' saved')
end

-- A town's 35 NPCs, their companion.lua driven at 20 to 30 frames a second with a hitch now and then,
-- as a street is entered: all in one frame. Returns the polls per frame, the longest and the
-- shortest gap between two polls of one NPC, and how often each was polled.
local function town(frames)
  local names = { 'openmw.self', 'openmw.core', 'openmw.types', 'openmw.interfaces', 'openmw.mp' }
  local saved = {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  local now, polled = 50, 0
  package.loaded['openmw.self'] = { object = { id = 'n', recordId = 'n' } }
  package.loaded['openmw.core'] = { getRealTime = function() return now end, sendGlobalEvent = function() end }
  package.loaded['openmw.types'] = { Actor = {}, Player = { objectIsInstance = function() return false end } }
  package.loaded['openmw.mp'] = { isEnabled = function() return true end, isSystem = function() return false end }
  package.loaded['openmw.interfaces'] = { AI = { getActivePackage = function() return nil end,
    getTargets = function(kind) if kind == 'Follow' then polled = polled + 1 end; return {} end } }
  local npcs, last, perFrame, longest, shortest, seed = {}, {}, {}, 0, 99, 7
  for i = 1, 35 do npcs[i] = dofile('./openmw/files/data/scripts/mp/companion.lua').engineHandlers._onDue end
  local frame, due, calls = 0, {}, 0 -- as the engine does it (scriptscontainer.cpp callDueHandlers)
  for f = 1, frames do
    seed = (seed * 16807) % 2147483647
    frame = seed % 97 == 0 and 0.7 or 1 / 30 + (seed % 17) / 1000
    now = now + frame
    perFrame[f] = { n = 0, late = frame > 0.1 }
    for i, update in ipairs(npcs) do
      polled = 0
      if now >= (due[i] or 0) then
        local wait = update(frame)
        due[i], calls = type(wait) == 'number' and now + wait or 0, calls + 1
      end
      if polled > 0 then
        perFrame[f].n = perFrame[f].n + 1
        if last[i] then longest, shortest = math.max(longest, now - last[i] - frame), math.min(shortest, now - last[i]) end
        last[i] = now
      end
    end
  end
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
  return perFrame, longest, calls / 35 / (now - 50)
end

-- OT3-3485: the two scripts that tell the engine when to come again (`_onDue`).
function M.dueChecks(check)
  local saved = {}
  for _, m in ipairs({ 'openmw.self', 'openmw.animation', 'openmw_aux.util', 'openmw.core', 'openmw.types', 'openmw.interfaces', 'openmw.mp' }) do
    saved[m] = package.loaded[m] or false
  end
  local enabled = 0
  package.loaded['openmw.self'] = { object = { id = 'n', recordId = 'n' }, _enableLuaAnimations = function() enabled = enabled + 1 end }
  package.loaded['openmw.animation'] = { isPlaying = function() return false end }
  package.loaded['openmw_aux.util'] = {}
  local E = dofile('./openmw/files/data/scripts/omw/mechanics/animationcontroller.lua').engineHandlers
  local paused, first
  if E._onDue then paused, first = E._onDue(0), E._onDue(0.02) end
  check('animationcontroller.lua: asked again while the game is paused, set up once in the first frame, then never called again',
    E.onUpdate == nil and paused == nil and first == math.huge and enabled == 1, tostring(first) .. ' ' .. enabled)
  package.loaded['openmw.core'] = { getRealTime = function() return 50 end, sendGlobalEvent = function() end }
  package.loaded['openmw.types'] = { Actor = {}, Player = { objectIsInstance = function() return false end } }
  package.loaded['openmw.interfaces'] = { AI = { getActivePackage = function() end, getTargets = function() return {} end } }
  package.loaded['openmw.mp'] = { isEnabled = function() return true end, isSystem = function() return true end }
  local C = dofile('./openmw/files/data/scripts/mp/companion.lua').engineHandlers
  check('companion.lua: the simulator still calls it in every frame (a cast lasts a second)', C._onDue and C._onDue(0.02) == nil and C._onDue(0.02) == nil)
  for m, v in pairs(saved) do package.loaded[m] = v or nil end
end

function M.beats(check)
  M.dueChecks(check)
  print('OT3-1063 finding 712: what the client does once a second is spread over the second')
  local perFrame, longest, calls = town(3000)
  local worst, first = 0, perFrame[1].n
  for f = 2, #perFrame do if not perFrame[f].late then worst = math.max(worst, perFrame[f].n) end end
  check('every NPC reads itself in its first frame, as before', first == 35, first .. ' of 35')
  check('...and after that never more than a few in one frame, hitches or not', worst <= 8, worst .. ' of 35 in one frame')
  check('...each still once a second at the latest', longest <= 1.0001, string.format('%.3f s', longest))
  check('OT3-3485: ...and the engine comes to it for that alone, not in every frame', calls <= 1.5, string.format('%.1f calls a second', calls))

  package.loaded['scripts.mp.shared'] = nil
  local shared = require('scripts.mp.shared')
  local ok = type(shared.nextBeat) == 'function' and type(shared.BEATS) == 'table'
  check('the global scripts\' beats have a moment each', ok)
  if not ok then return end
  local due, together, gap, seed, now = {}, 0, 0, 11, 0
  local lastAt = {}
  for _ = 1, 20000 do
    seed = (seed * 16807) % 2147483647
    local frame = seed % 97 == 0 and 0.7 or 1 / 30 + (seed % 17) / 1000
    now = now + frame
    local n = 0
    for name, b in pairs(shared.BEATS) do
      if now >= (due[name] or 0) then
        if lastAt[name] then gap = math.max(gap, (now - lastAt[name] - frame) / b[1]) end
        due[name], lastAt[name], n = shared.nextBeat(now, name), now, n + 1
      end
    end
    if frame < 0.1 and now > 5 and n > 1 then together = together + 1 end
  end
  check('...no two of them ever in one frame', together == 0, together .. ' frames of 20000')
  check('...and none later than its period', gap <= 1.0001, tostring(gap))
  local n = 0
  for name, file in pairs({ poll = 'objects', mirror = 'actors', attach = 'actors', diffs = 'quests', scripts = 'quests', plates = 'global',
    pack = 'identity', numbers = 'identity', look = 'identity', gear = 'identity', itemVars = 'quests', reactions = 'quests' }) do
    local src = io.open('./openmw/files/data/scripts/mp/' .. file .. '.lua'):read('*a')
    if shared.BEATS[name] and (src:find("= shared.nextBeat(now, '" .. name .. "')", 1, true)
      or src:find('shared.nextBeat(now, BEAT[kind])', 1, true) and src:find("= '" .. name .. "'", 1, true)) then n = n + 1 end
  end
  for _ in pairs(shared.BEATS) do n = n - 1 end
  check('...and each is used where it says', n == 0, tostring(n))
end

return M
