-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- Finding 618: WHAT AN ACTOR OF A HELD CELL COSTS THE SIM PEER EVERY FRAME (actors.lua actorsByCell,
-- broadcastCell). The stream asked the engine for an actor's id, cell, position, rotation, speeds,
-- stance and so on one property at a time. One call (mp.streamBody) answers all of it. A small model
-- of the engine counts the crossings, and the same random lives are run both ways: the same events and
-- the same poses must go out in every frame.
-- run.lua calls this with its own check(), stubs and fresh().
return function(check, stubs, fresh)
  local hadUnpack = table.unpack
  table.unpack = table.unpack or unpack
  local rnd = 1
  local function rand(n) rnd = (rnd * 1103515245 + 12345) % 2147483648; return math.floor(rnd / 65536) % n + 1 end
  local function text(v)
    if type(v) ~= 'table' then return type(v) == 'number' and string.format('%.17g', v) or tostring(v) end
    if v.streamId then return '<' .. v.streamId .. '>' end
    local ks, out = {}, {}
    for k in pairs(v) do ks[#ks + 1] = k end
    table.sort(ks, function(a, b) return tostring(a) < tostring(b) end)
    for _, k in ipairs(ks) do out[#out + 1] = tostring(k) .. '=' .. text(v[k]) end
    return '{' .. table.concat(out, ',') .. '}'
  end

  -- `oneCall`: the engine has mp.streamBody. life(frame, bodies): what happens to them.
  local function run(oneCall, frames, n, life, countFrom)
    fresh()
    package.loaded['scripts.mp.actors'] = nil
    package.loaded['scripts.mp.quests'] = { isTalkingTo = function() return false end }
    local env = stubs.install({ system = true })
    local A, N = env.types.Actor, env.types.NPC
    local calls, counting = 0, false
    local function hit() if counting then calls = calls + 1 end end
    local bodies, objs = {}, {}
    local inside = { isExterior = false, name = 'Arrille\'s Tradehouse' }
    for i = 1, n do
      local b = { streamId = 'body' .. i, id = 'b' .. i, num = i, npc = i % 3 ~= 0, content = i % 7 ~= 0, count = 1,
        x = i * 10.25, y = i, z = 3, yaw = 0.5, pitch = 0, gx = i % 2, gy = 0, walk = 100, speed = 0, stance = 0,
        hp = 60, gear = 'iron dagger', disp = 50, valid = true }
      bodies[i] = b
      -- What a script holds is a new handle every frame, as from the engine's list; every property is a crossing.
      objs[i] = setmetatable({}, { __index = function(_, k)
        if k == 'streamId' then return b.streamId end
        if k == 'body' then return b end
        hit()
        if k == 'isValid' then return function() return b.valid end end
        if k == 'sendEvent' or k == 'remove' then return function() end end
        if k == 'contentFile' then return b.content and 'morrowind.esm' or nil end
        if k == 'recordId' then return (b.npc and 'npc_' or 'cre_') .. i end
        if k == 'position' then return { x = b.x, y = b.y, z = b.z } end
        if k == 'rotation' then return { getYaw = function() hit(); return b.yaw end, getPitch = function() hit(); return b.pitch end } end
        if k == 'cell' then
          if b.gx == nil then if b.nowhere then return nil end return inside end
          return setmetatable({}, { __index = function(_, c) hit(); return ({ isExterior = true, gridX = b.gx, gridY = b.gy })[c] end })
        end
        return b[k]
      end })
      env.world.activeActors[i] = objs[i]
    end
    local function on(f) return function(o) hit(); return f(o.body) end end
    env.types.Player.objectIsInstance = on(function(b) return b.isPlayer == true end)
    N.objectIsInstance = on(function(b) return b.npc end)
    env.types.Creature = { objectIsInstance = on(function(b) return not b.npc end) }
    A.objectIsInstance = on(function() return true end)
    A.STANCE = { Nothing = 0, Weapon = 1, Spell = 2 }
    A.getStance = on(function(b) return b.stance end)
    A.getWalkSpeed = on(function(b) return b.walk end)
    A.getCurrentSpeed = on(function(b) return b.speed end)
    A.isDead = on(function(b) return b.hp <= 0 end)
    A.activeSpells = on(function() return {} end)
    A.getEquipment = on(function(b) return { [16] = { recordId = b.gear } } end)
    N.isWerewolf = on(function() return false end)
    N.getBaseDisposition = on(function(b) return b.disp end)
    N.record = on(function() return {} end)
    local function dyn(f) return on(function(b) return { current = f(b), base = 100 } end) end
    A.stats.dynamic = { health = dyn(function(b) return b.hp end), magicka = dyn(function() return 10 end), fatigue = dyn(function() return 10 end) }
    A.stats.ai = {}
    for _, k in ipairs({ 'fight', 'flee', 'alarm', 'hello' }) do A.stats.ai[k] = on(function() return { base = 30 } end) end
    env.mp.isAttacking = on(function(b) return b.attack ~= nil end)
    env.mp.attackKind = on(function(b) return b.attack or 0 end)
    env.mp.combatMemory = on(function() return { fh = 0, att = false, al = false, alp = {} } end)
    env.mp.aiState = on(function() return { pkg = 0 } end)
    env.mp.refPhases = on(function() return {} end)
    env.mp.summonerOf = on(function() return nil end)
    env.mp.takeScriptPlaced = on(function() return false end)
    local ids, idN = {}, 0
    local function stamp(s) if not ids[s] then idN = idN + 1; ids[s] = idN end return ids[s] end
    local function stamps(b) return stamp('h' .. b.hp), stamp('g' .. b.gear), b.npc and stamp('d' .. b.disp) or -1 end
    env.mp.actorStamp = on(function(b) return stamps(b) end)
    if oneCall then
      env.mp.streamBody = on(function(b)
        if not b.valid then return nil end
        if b.throws then error('no stats') end
        local place = b.gx ~= nil and 2 or b.nowhere and 0 or 1
        return b.num, place, b.gx or 0, b.gy or 0, b.count, b.x, b.y, b.z, b.yaw, b.pitch, b.walk, b.speed, b.hp <= 0, b.stance,
          b.attack ~= nil, b.attack or 0, stamps(b)
      end)
    else
      local mt = getmetatable(env.mp)
      local any = mt.__index
      mt.__index = function(t, k) if k == 'streamBody' then return nil end return any(t, k) end
    end
    env.world.players = { { id = 'player', isValid = function() return true end } }
    local actors = require('scripts.mp.actors')
    actors.init({ ownIdFn = function() return 7 end, playerIdOf = function() return nil end, requestNetActor = function() end,
      netIdOf = function(o, id) id = id or o.id; local i = tonumber(id:match('%d+')); return i % 14 == 0 and 900 + i or nil end,
      isMpPuppetFn = function(o, id) return (id or o.id) == 'b2' end, ownCellKeyFn = function() return '9,9' end })
    local log = {}
    env.frame = 0
    env.mp.sendEvent = function(name, body) log[#log + 1] = env.frame .. ' ' .. name .. ' ' .. text(body) end
    env.mp.sendActorMoveBatch = function(epoch, list) log[#log + 1] = env.frame .. ' poses ' .. epoch .. ' ' .. text(list) end
    for _, ck in ipairs({ '0,0', '1,0', 'arrille\'s tradehouse' }) do actors.handlers.MP_ActorAuthorityGrant({ cellKey = ck, epoch = 1 }) end
    for f = 1, frames do
      env.frame = f
      counting = countFrom ~= nil and f >= countFrom
      if f == 3 then for _, ck in ipairs({ '0,0', '1,0' }) do actors.noteCellDeaths(ck, {}) end end
      if life then life(f, bodies, actors, objs) end
      env.advance(0.05)
      actors.tick(f * 0.05)
    end
    return log, calls, actors
  end

  print('OT3-1063 finding 618: an actor of a held cell costs the sim peer one question a frame')
  local _, one = run(true, 190, 60, nil, 105) -- frames 105 to 190: clear of the 5 s snapshot
  local each = one / 60 / 86
  check('an actor nothing happens to is asked for once a frame', each <= 2, string.format('%.1f calls per actor per frame', each))

  local function lives(seed)
    rnd = seed
    return function(f, bodies, actors, objs)
      for _, b in ipairs(bodies) do
        if b.speed > 0 then b.x = b.x + b.speed * 0.05; b.y = b.y - b.speed * 0.02 end
      end
      for _ = 1, 3 do
        local i = rand(#bodies)
        local b = bodies[i]
        local what = rand(17)
        if what == 1 then b.speed = ({ 0, 60, 100, 104, 118, 250 })[rand(6)]
        elseif what == 2 then b.yaw = rand(628) / 100 elseif what == 3 then b.pitch = rand(100) / 100 - 0.5
        elseif what == 4 then b.stance = rand(3) - 1 elseif what == 5 then b.attack = ({ false, 0, 1, 2, 3 })[rand(5)] or nil
        elseif what == 6 then b.hp = math.max(0, b.hp - rand(30)) elseif what == 7 then b.hp = 60
        elseif what == 8 then b.gx = rand(3) - 1 elseif what == 9 then b.gx = nil; b.nowhere = rand(4) == 1
        elseif what == 10 then b.count = rand(4) == 1 and 0 or 1 elseif what == 11 then b.valid = rand(5) ~= 1
        elseif what == 12 then b.gear = ({ 'iron dagger', 'steel axe' })[rand(2)] elseif what == 13 then b.disp = rand(100)
        elseif what == 14 then b.walk = ({ 0, 80, 100 })[rand(3)] elseif what == 15 then b.x = b.x + rand(5000)
        elseif what == 16 then actors.noteCasting(objs[i], rand(2) == 1) -- a spell in flight, as its own script says
        else b.throws = rand(3) == 1 end
      end
    end
  end
  local frames, differ, said = 0, nil, 0
  for seed = 1, 12 do
    local a = run(true, 400, 21, lives(seed))
    local b = run(false, 400, 21, lives(seed))
    for i = 1, math.max(#a, #b) do
      if a[i] ~= b[i] and not differ then differ = 'life ' .. seed .. '\n    one call: ' .. tostring(a[i]) .. '\n    each:     ' .. tostring(b[i]) end
    end
    frames, said = frames + 400, said + #b
  end
  check('the same events and the same poses go out in every frame as with one property at a time', differ == nil and said > 10000,
    differ or (said .. ' messages in ' .. frames .. ' frames'))

  -- What is remembered about an actor goes when the actor does.
  local _, _, actors = run(true, 3000, 21, function(f, bodies) if f > 100 then for i = 4, #bodies do bodies[i].valid = false end end end)
  local kept = 0
  for _ in pairs(actors.rows or {}) do kept = kept + 1 end
  check('an actor that is gone is forgotten', kept == 3, kept .. ' remembered of 3 left')
  table.unpack = hadUnpack
end
