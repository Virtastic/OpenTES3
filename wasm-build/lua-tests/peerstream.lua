-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- THE SIM PEER'S ACTOR STREAM: WHAT IT READS, AND THAT IT SAYS THE SAME (actors.lua broadcastCell).
-- The stream compares every actor's bars, gear, AI settings, disposition, combat memory and AI
-- package with what it last sent, every frame, for every actor of every held cell. With the
-- engine's change stamps (mp.actorStamp) it builds those only when one moved. Two runs over one
-- script of changes, one with the stamps and one with stamps that move every frame (the full read every frame, as before),
-- must send the same events with the same bodies in the same frames; and an actor nothing
-- happens to must cost no such read at all.
-- run.lua calls this with its own check(), stubs and fresh().
return function(check, stubs, fresh)
  local hadUnpack = table.unpack
  table.unpack = table.unpack or unpack -- the engine's LuaJIT has it (5.2 compat); this runner may not
  local function key(v)
    if type(v) ~= 'table' then return tostring(v) end
    if v.streamId then return '<' .. v.streamId .. '>' end
    local ks = {}
    for k in pairs(v) do ks[#ks + 1] = k end
    table.sort(ks, function(a, b) return tostring(a) < tostring(b) end)
    local out = {}
    for _, k in ipairs(ks) do out[#out + 1] = tostring(k) .. '=' .. key(v[k]) end
    return '{' .. table.concat(out, ',') .. '}'
  end

  -- One peer holding '0,0' with `bodies`; script(frame, bodies, actors) changes them. Returns the
  -- event log and the reads per name after frame `countFrom`.
  local function run(withStamps, frames, countFrom, mk, script)
    fresh()
    package.loaded['scripts.mp.actors'] = nil
    package.loaded['scripts.mp.quests'] = { isTalkingTo = function() return false end }
    local env = stubs.install({ system = true })
    local T, A = env.types, env.types.Actor
    local reads, counting = {}, false
    local function r(name) if counting then reads[name] = (reads[name] or 0) + 1 end end
    local bodies = mk()
    local cell = { isExterior = true, gridX = 0, gridY = 0 }
    for i, b in ipairs(bodies) do
      b.streamId = 'body' .. i
      b.id, b.recordId, b.contentFile, b.count = 'b' .. i, (b.npc and 'npc_' or 'cre_') .. i, 'morrowind.esm', 1
      b.cell, b.position = cell, { x = i, y = 0, z = 0 }
      b.rotation = { getYaw = function() return 0 end, getPitch = function() return 0 end }
      b.isValid = function() return true end
      b.sendEvent = function() end
      b.hp, b.mp, b.ft, b.gear = b.hp or 60, b.mp or 30, b.ft or 80, b.gear or {}
      b.fight, b.flee, b.alarm, b.disp = b.fight or 30, b.flee or 20, b.alarm or 0, b.disp or 50
      b.fh, b.pkg, b.alp = 0, 0, {}
      env.world.activeActors[i] = b
    end
    T.Player.objectIsInstance = function() return false end
    T.NPC.objectIsInstance = function(o) return o.npc == true end
    T.Creature = { objectIsInstance = function(o) return not o.npc end }
    A.objectIsInstance = function() return true end
    A.STANCE = { Nothing = 0, Weapon = 1, Spell = 2 }
    A.getStance = function() return 0 end
    A.getWalkSpeed = function() return 100 end
    A.getCurrentSpeed = function() return 0 end
    A.isDead = function(o) return o.hp <= 0 end
    A.activeSpells = function() return {} end
    A.getEquipment = function(o)
      r('getEquipment')
      local t = {}
      for slot, rid in pairs(o.gear) do t[slot] = { recordId = rid } end
      return t
    end
    T.NPC.isWerewolf = function(o)
      r('isWerewolf')
      if not o.npc then error('NPC or Player expected') end
      return o.wolf == true
    end
    T.NPC.getBaseDisposition = function(o)
      r('getBaseDisposition')
      if not o.npc then error('The argument must be a NPC!') end
      return o.disp
    end
    T.NPC.record = function() return {} end
    local function dyn(f) return function(o) r('bars'); return { current = o[f], base = 100 } end end
    A.stats.dynamic = { health = dyn('hp'), magicka = dyn('mp'), fatigue = dyn('ft') }
    A.stats.ai = {}
    for _, k in ipairs({ 'fight', 'flee', 'alarm', 'hello' }) do
      A.stats.ai[k] = function(o) r('ai'); return { base = o[k] or 0 } end
    end
    env.mp.combatMemory = function(o) r('combatMemory'); return { fh = o.fh, att = o.att == true, al = o.al == true, alp = o.alp } end
    env.mp.aiState = function(o) r('aiState'); return { pkg = o.pkg, target = o.target } end
    env.mp.refPhases = function() return {} end
    local mt = getmetatable(env.mp)
    local anyBinding = mt.__index
    mt.__index = function(t, k) if k == 'actorStamp' then return nil end return anyBinding(t, k) end
    if withStamps then
      -- The engine's three stamps (mwmp/luabindings.cpp actorStamp): bars, gear, mind; a mind of
      -- -1 for a body that is no NPC. Here: any number that changes with the fields.
      local ids, n = {}, 0
      local function stamp(s) if not ids[s] then n = n + 1; ids[s] = n end return ids[s] end
      local function round(v) return math.floor(v + 0.5) end
      env.mp.actorStamp = function(o)
        r('actorStamp')
        if withStamps == 'always' then n = n + 1; return n, n, o.npc and n or -1 end -- moved every frame: everything is read every frame
        return stamp('b' .. round(o.hp) .. '/' .. round(o.mp) .. '/' .. round(o.ft)),
          stamp('g' .. key(o.gear) .. tostring(o.wolf == true)),
          o.npc and stamp('m' .. key({ o.disp, o.fight, o.flee, o.alarm, o.fh, o.att == true, o.al == true, o.alp, o.pkg, o.target or '' })) or -1
      end
    end
    local me = { id = 'player', isValid = function() return true end }
    env.world.players = { me }
    local actors = require('scripts.mp.actors')
    actors.init({ ownIdFn = function() return 7 end, netIdOf = function() return nil end, playerIdOf = function() return nil end,
      isMpPuppetFn = function() return false end, ownCellKeyFn = function() return '9,9' end })
    local log = {}
    env.mp.sendEvent = function(name, body) log[#log + 1] = env.frame .. ' ' .. name .. ' ' .. key(body) end
    env.frame = 0
    actors.handlers.MP_ActorAuthorityGrant({ cellKey = '0,0', epoch = 1 })
    for f = 1, frames do
      env.frame = f
      counting = f >= countFrom
      if f == 3 then actors.noteCellDeaths('0,0', {}) end
      if script then script(f, bodies, actors) end
      env.advance(0.05)
      actors.tick(f * 0.05)
    end
    return log, reads
  end

  local function town()
    return {
      { npc = true, gear = { [16] = 'iron dagger', [1] = 'common_shirt_01' } },
      { npc = true, gear = { [16] = 'iron longsword' } },
      { npc = false, hp = 25 },
      { npc = false, hp = 12, gear = { [16] = 'chitin club' } },
    }
  end

  print('OT3-1063 finding 610: the sim peer\'s actor stream reads an actor\'s bars, gear and mind when they change, not every frame')
  -- (Frames 105-190: the 5 s persistence snapshot, which reads each actor whole on purpose, runs
  -- at 5.0 s and 10.0 s, outside the count.)
  local _, reads = run(true, 190, 105, town, nil)
  local built, names = 0, {}
  for _, n in ipairs({ 'getEquipment', 'isWerewolf', 'getBaseDisposition', 'bars', 'ai', 'combatMemory', 'aiState' }) do
    built = built + (reads[n] or 0)
    if reads[n] then names[#names + 1] = n .. ' ' .. reads[n] end
  end
  check('an actor nothing happens to costs the stream no gear, bar, AI, disposition or combat memory read',
    built == 0,
    built .. ' reads in 86 frames of 4 idle actors: ' .. table.concat(names, ', '))
  check('... only its stamp, once a frame', reads.actorStamp == 4 * 86, tostring(reads.actorStamp))

  -- Every field the stream sends, changed one at a time, in bursts inside the send intervals, by a
  -- script claim held in Lua only (a witness's fight, a guard's chase), and re-sent on catch-up.
  local rnd = 12345
  local function rand(n) rnd = (rnd * 1103515245 + 12345) % 2147483648; return math.floor(rnd / 65536) % n + 1 end
  local function changes()
    rnd = 777
    return function(f, bodies, actors)
      if f < 10 then return end
      if rand(3) == 1 then
        local b = bodies[rand(#bodies)]
        local what = rand(14)
        if what == 1 then b.hp = math.max(1, b.hp - rand(9)) elseif what == 2 then b.mp = b.mp + 0.4
        elseif what == 3 then b.ft = b.ft - rand(3) elseif what == 4 then b.gear[16] = ({ 'iron dagger', 'steel axe', 'chitin club' })[rand(3)]
        elseif what == 5 then b.gear[16] = nil elseif what == 6 then b.wolf = b.npc and not b.wolf
        elseif what == 7 then b.disp = b.disp + rand(5) - 3 elseif what == 8 then b.fight = rand(100)
        elseif what == 9 then b.fh = rand(5) - 1; b.att = rand(2) == 1
        elseif what == 10 then b.al = not b.al; b.alp = b.al and { rand(4) } or {}
        elseif what == 11 then b.pkg = rand(8); b.target = rand(2) == 1 and 'rat' or nil
        elseif what == 12 then
          -- as MP_ActorAI files a crime a client claimed (the handler itself is driven below)
          actors.crimeWitnesses[rand(3)] = { ['o:' .. b.id] = b }
          if actors.mindGen then actors.mindGen = actors.mindGen + 1 end
        elseif what == 13 then
          actors.calmCrimeWitnesses(rand(3), nil)
        else actors.catchUpCell('0,0') end
      end
      if f == 250 then bodies[3].hp = 0 end -- a death
      if f == 300 then bodies[3].hp = 25 end -- and a script's resurrection
    end
  end
  local with, wr = run(true, 600, 10, town, changes())
  local without, fr = run('always', 600, 10, town, changes())
  local at = nil
  for i = 1, math.max(#with, #without) do if with[i] ~= without[i] then at = i; break end end
  check('the same events with the same bodies in the same frames as reading everything every frame',
    at == nil and #with > 100, at and ('event ' .. at .. '\n    with:    ' .. tostring(with[at]) .. '\n    without: ' .. tostring(without[at])) or #with .. ' events')
  check('... for a fraction of the reads', (wr.getEquipment or 0) * 5 < (fr.getEquipment or 0) and (wr.ai or 0) * 5 < (fr.ai or 0),
    tostring(wr.getEquipment) .. ' of ' .. tostring(fr.getEquipment) .. ' gear reads, ' .. tostring(wr.ai) .. ' of ' .. tostring(fr.ai) .. ' AI reads')

  -- The crimes clients claim to this holder live in Lua only (no engine stamp moves): each one
  -- filed or paid must reach the next beat.
  local alp = {}
  local claims = run(true, 60, 10, town, function(f, bodies, actors)
    if f == 20 then actors.crimeWitnesses[2] = { ['o:b1'] = bodies[1] }; actors.mindGen = actors.mindGen + 1 end
    if f == 40 then actors.calmCrimeWitnesses(2, nil) end
  end)
  for _, e in ipairs(claims) do
    local f, list = e:match('^(%d+) ActorDisposition .*alp={([^}]*)}.*ref=<body1>')
    if f then alp[#alp + 1] = f .. ':' .. list end
  end
  check('a claimed crime and its payment each reach the clients in the frame they land',
    table.concat(alp, ' ') == '1: 20:1=2 40:', table.concat(alp, ' '))
  local src = io.open('./openmw/files/data/scripts/mp/actors.lua'):read('*a')
  local _, writes = src:gsub('actors%.mindGen = actors%.mindGen %+ 1', '')
  check('every place that files or drops a claimed crime counts it', writes == 3 -- filed in noteCrimeFoe, dropped in calmCrimeWitnesses and when they leave (2021)
    and src:find('lists[data.combat][refKeyOf(obj)] = data.pursue == true or obj\n    actors.mindGen', 1, true) ~= nil
    and select(2, src:gsub('actors%.noteCrimeFoe%(obj, data%)', '')) == 3, tostring(writes)) -- its definition and two calls

  -- Finding 612: ONE SCAN OF THE ACTORS A FRAME, HOWEVER MANY CELLS ARE HELD. The snapshot scanned
  -- every actor of the peer once per held cell, all in one frame: with 162 cells and 500 actors
  -- the world stood still for about 0.4 s, every 5 s.
  print('OT3-1063 finding 612: the 5 s snapshot does not rescan every actor for every held cell')
  do
    fresh()
    package.loaded['scripts.mp.actors'] = nil
    package.loaded['scripts.mp.quests'] = { isTalkingTo = function() return false end }
    local env = stubs.install({ system = true })
    local CELLS, looked = 60, 0
    env.types.Player.objectIsInstance = function() looked = looked + 1; return false end -- actorsByCell asks it once per actor
    env.types.NPC.objectIsInstance = function() return false end
    env.types.Actor.isDead = function() return false end
    local function stat() return { current = 10, base = 10 } end
    env.types.Actor.stats.dynamic = { health = stat, magicka = stat, fatigue = stat }
    for i = 1, CELLS do
      env.world.activeActors[i] = { id = 'b' .. i, recordId = 'rat', contentFile = 'morrowind.esm', count = 1,
        cell = { isExterior = true, gridX = i, gridY = 0 }, position = { x = i, y = 0, z = 0 },
        rotation = { getYaw = function() return 0 end, getPitch = function() return 0 end },
        isValid = function() return true end, sendEvent = function() end }
    end
    env.world.players = { { id = 'player', isValid = function() return true end } }
    local actors = require('scripts.mp.actors')
    actors.init({ ownIdFn = function() return 7 end, netIdOf = function() return nil end, playerIdOf = function() return nil end,
      isMpPuppetFn = function() return false end, ownCellKeyFn = function() return '99,99' end })
    local at, frame, wrong, perFrame = {}, 0, 0, 0
    env.mp.sendEvent = function(name, body)
      if name ~= 'ActorSnapshot' then return end
      perFrame = perFrame + 1
      local list = at[body.cellKey] or {}
      at[body.cellKey] = list
      list[#list + 1] = frame
      if #body.actors ~= 1 or body.actors[1].x .. ',0' ~= body.cellKey then wrong = wrong + 1 end
    end
    for i = 1, CELLS do actors.handlers.MP_ActorAuthorityGrant({ cellKey = i .. ',0', epoch = 1 }) end
    local worst, most = 0, 0
    for f = 1, 420 do -- 21 s
      frame, looked, perFrame = f, 0, 0
      env.advance(0.05)
      actors.tick(f * 0.05)
      worst, most = math.max(worst, looked), math.max(most, perFrame)
    end
    check('no frame looks at an actor more than once to find its cell', worst <= CELLS, worst .. ' looks at ' .. CELLS .. ' actors in the worst frame')
    check('the snapshots are spread over frames, not all in one', most <= 8, most .. ' in one frame')
    local late, cellsSeen = 0, 0
    for _, list in pairs(at) do
      cellsSeen = cellsSeen + 1
      for i = 2, #list do late = math.max(late, list[i] - list[i - 1]) end
    end
    check('every held cell is still snapshotted, with its own actors, every 5 s', cellsSeen == CELLS and wrong == 0 and late <= 110,
      cellsSeen .. ' cells, ' .. wrong .. ' wrong, longest gap ' .. late .. ' frames')
    -- A clean stop or a cluster hand-over asks for all of them now.
    looked, at, frame = 0, {}, 0
    local all = {}
    for i = 1, CELLS do all[i] = i .. ',0' end
    actors.handlers.MP_SimFreeze({ cells = all })
    local n = 0
    for _ in pairs(at) do n = n + 1 end
    check('SimFreeze answers for every cell at once, from one scan', n == CELLS and wrong == 0 and looked <= CELLS, n .. ' cells, ' .. looked .. ' looks')
  end

  -- Finding 611: the page mirrors (window.omw.state, what scenarios and the page's telemetry read)
  -- have no page on the peer: mp.set does nothing in a native build.
  print('OT3-1063 finding 611: the sim peer builds no page mirrors')
  local function mirrors(system)
    fresh()
    for _, m in ipairs({ 'actors', 'objects', 'world' }) do package.loaded['scripts.mp.' .. m] = nil end
    local env = stubs.install({ system = system })
    env.types.Player.objectIsInstance = function() return false end
    env.types.Weapon = { TYPE = { Arrow = 12, Bolt = 13, MarksmanThrown = 11 } }
    local set = {}
    env.mp.set = function(k) set[#set + 1] = k end
    local player = { id = 'player', isValid = function() return true end, position = { x = 0, y = 0, z = 0 },
      cell = { isExterior = true, gridX = 9, gridY = 9, getAll = function() return {} end } }
    env.world.players = { player }
    local actors, objects = require('scripts.mp.actors'), require('scripts.mp.objects')
    actors.init({ ownIdFn = function() return 7 end, netIdOf = function() return nil end, playerIdOf = function() return nil end,
      isMpPuppetFn = function() return false end, ownCellKeyFn = function() return '9,9' end })
    objects.init({ ownIdFn = function() return 7 end, playerFn = function() return player end, ownCellKeyFn = function() return '9,9' end })
    for t = 1, 5 do env.advance(0.5); actors.tick(t * 0.5); objects.tick(t * 0.5) end
    table.sort(set)
    return ' ' .. table.concat(set, ' ') .. ' '
  end
  local page, peer = mirrors(false), mirrors(true)
  check('a browser still mirrors its actors and net objects for the page', page:find(' actorCensus ', 1, true) ~= nil
    and page:find(' actorProbe ', 1, true) ~= nil and page:find(' netObjects ', 1, true) ~= nil and page:find(' containerItems ', 1, true) ~= nil, page)
  check('the peer mirrors nothing', peer == '  ', peer)
  local g = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
  check('nor does it look for the door nearest its parked body', g:find('local function mirrorDoor(now)\n    if mp.isSystem() or now - lastDoorMirror < 0.5 then return end', 1, true) ~= nil)

  -- Finding 614: EACH PLAYER'S BODY IS READ ON ITS OWN BEAT. Every 2 s the peer read the whole pack of
  -- every avatar in one frame (0.4 ms for 60 stacks: 39 ms with 100 players, 77 ms with 200).
  print('OT3-1063 finding 614: the peer reads the players\' packs one after another, not all in one frame')
  do
    local src = io.open('./openmw/files/data/scripts/mp/avatars.lua'):read('*a')
    local a = src:find('\nfunction M.beatDue(', 1, true)
    local b = a and src:find('\nend\n', a, true)
    local due = a and loadstring('local M = {}\n' .. src:sub(a, b + 4) .. '\nreturn M.beatDue')
    due = due and due()
    check('avatars.lua has the per-body beat', type(due) == 'function')
    local t0 = src:find('\nlocal function avatarItemStatesTick(now)', 1, true)
    local t1 = src:find('\nend\n', t0, true)
    local chunk = loadstring(src:sub(t0, t1 + 4) .. '\nreturn avatarItemStatesTick')
    local PLAYERS, frame, reads, sent, readAt, gone = 100, 0, 0, {}, {}, {}
    local puppets = {}
    for id = 1, PLAYERS do puppets[id] = { obj = { id = 'av' .. id, n = id, isValid = function() return true end } } end
    local names = setmetatable({
      mp = { isSystem = function() return true end, sendEvent = function(_, body)
        for _, e in ipairs(body.entries) do sent[e.id] = sent[e.id] or {}; table.insert(sent[e.id], e.itemStates.n[1]) end
      end },
      M = { beatDue = due, itemStatesBeat = {} }, AVATAR_ITEMSTATES_EVERY = 2, AVATAR_ITEMSTATES_REFRESH_S = 10,
      avatarItemStatesAt = 0, avatarItemStatesLast = {}, avatarItemStatesSentAt = {}, avatarStateGate = {}, puppets = puppets,
      snapAvatarItemStates = function(obj)
        reads = reads + 1
        readAt[obj.n] = readAt[obj.n] or {}
        table.insert(readAt[obj.n], frame)
        return { n = { obj.n } }, {}
      end,
      noteBoundCounts = function() end, ITEMSTATES_STACKS_PER_REPORT = 1500, json = { encode = function(v) return tostring(v.n[1]) end },
    }, { __index = _G })
    setfenv(chunk, names)
    local tick, worst = chunk(), 0
    for f = 1, 400 do -- 20 s at 20 frames a second
      frame, reads = f, 0
      tick(f * 0.05)
      worst = math.max(worst, reads)
    end
    check('at most a few packs in one frame with 100 players', worst <= 6, worst .. ' in the worst frame')
    local late, early, unsent = 0, 1e9, 0
    for id = 1, PLAYERS do
      local list = readAt[id] or {}
      late = math.max(late, list[1] or 1e9)
      for i = 2, #list do late = math.max(late, list[i] - list[i - 1]); early = math.min(early, list[i] - list[i - 1]) end
      if not sent[id] or #sent[id] < 2 or sent[id][1] ~= id then unsent = unsent + 1 end
    end
    check('every pack is still read every 2 s, the first within 2 s of the body, and reported', late <= 41 and early >= 39 and unsent == 0,
      'gaps ' .. early .. ' to ' .. late .. ' frames, ' .. unsent .. ' unsent')
    -- Finding 1875: everybody due in one frame (the frame after a hitch), 300 stacks each.
    local most, heard, messages = 0, {}, 0
    for id = 1, PLAYERS do names.M.itemStatesBeat[id] = 0 end
    names.avatarItemStatesLast = {}
    names.ITEMSTATES_STACKS_PER_REPORT = tonumber(src:match('\nlocal ITEMSTATES_STACKS_PER_REPORT = (%d+)')) or 1500
    names.json = { encode = function() return 'new' end }
    names.snapAvatarItemStates = function()
      local pack = {}
      for i = 1, 300 do pack['thing_' .. i] = { { n = 1 } } end
      return pack, {}
    end
    names.mp.sendEvent = function(_, body)
      local stacks = 0
      for _, e in ipairs(body.entries) do heard[#heard + 1] = e.id; for _ in pairs(e.itemStates) do stacks = stacks + 1 end end
      messages, most = messages + 1, math.max(most, stacks)
    end
    tick(1000)
    check('finding 1875: 100 packs of 300 stacks due in one frame go out in reports of at most 1500 stacks', most > 0 and most <= 1500,
      messages .. ' messages, the largest ' .. most .. ' stacks')
    check('... and every pack is in one of them', #heard == PLAYERS, #heard .. ' of ' .. PLAYERS)
    local fx0 = src:find('\nlocal function avatarEffectsTick(now)', 1, true)
    check('the once-a-second effect report follows the same beat', (src:find('M.beatDue(M.effectsBeat, id, now, AVATAR_EFFECTS_EVERY)', fx0, true) or math.huge) < fx0 + 600)
    local g = io.open('./openmw/files/data/scripts/mp/global.lua'):read('*a')
    check('a body that leaves takes its beats with it', g:find('av.itemStatesBeat[id], av.effectsBeat[id] = nil, nil', 1, true) ~= nil)
  end
  table.unpack = hadUnpack
end
