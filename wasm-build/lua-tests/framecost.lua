-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- WHAT A COPY COSTS THE BROWSER PER FRAME (OT3-2038). puppet.lua runs on every NPC and creature of the
-- cells in view, inline in the frame. What it costs is mostly how often it crosses from Lua into the
-- engine: every property read off `self`, every control written, every types/core/mp call. This
-- counts them on a small model of the engine (the body moves by its controls the way
-- mwmechanics/actors.cpp updateLuaControls and the movement solver move it), and checks that the
-- cheap path changes nothing: two runs over one script of poses, blows, spells, pushes, glows
-- and gear, one with the rest (rest.park) and one where the engine never lets a copy rest, must
-- leave the same body in the same place with the same events in every frame.
-- run.lua calls this with its own check(); M.run is also what an old puppet.lua can be compared with.
local M = {}
M.PUPPET = './openmw/files/data/scripts/mp/puppet.lua'

local MODULES = { 'openmw.core', 'openmw.self', 'openmw.types', 'openmw.interfaces', 'openmw.mp', 'openmw.animation',
  'openmw.nearby', 'openmw.util', 'scripts.mp.interp', 'scripts.mp.drift', 'scripts.mp.shared', 'scripts.mp.guard',
  'scripts.mp.effectfx' }

-- opts: puppet (path), init (onInit data), creature, noRest, frames, dt(frame) -> s,
-- script(frame, now, api) before each frame; placeOnly: a snap gives the place alone, as a player's does (global.lua). Returns { log, count(from, to) }.
function M.run(opts)
  local saved, savedPrint, savedRandom = {}, print, math.random
  for _, m in ipairs(MODULES) do saved[m] = package.loaded[m]; package.loaded[m] = nil end
  local now, frame, reads = 100, 0, {}
  local names = {}
  local function hit(name)
    reads[frame] = (reads[frame] or 0) + 1
    names[name] = (names[name] or 0) + 1
  end
  local out = {} -- this frame's events and cosmetic calls
  local function say(...) out[#out + 1] = table.concat({ ... }, ' ') end
  local function num(v) return type(v) == 'number' and string.format('%.4f', v) or tostring(v) end

  -- THE BODY
  local B = { x = 0, y = 0, z = 0, yaw = 0, pitch = 0, run = false, sneak = false, stance = 0, swim = false, levitate = 0,
    speed = 40, hits = {}, active = true, dead = false }
  local C = { movement = 0, sideMovement = 0, yawChange = 0, pitchChange = 0, run = false, sneak = false, jump = false, changed = false }
  local controls = setmetatable({}, {
    __index = function(_, k) hit('controls.' .. k); return C[k] end,
    __newindex = function(_, k, v) hit('controls.' .. k .. '='); C[k] = v; C.changed = true end,
  })
  local vec = {}
  vec.__index = function(v, k)
    if k == 'length' then return function(p) return math.sqrt(p[1] ^ 2 + p[2] ^ 2 + p[3] ^ 2) end end
    hit('vec.' .. k)
    return rawget(v, k == 'x' and 1 or k == 'y' and 2 or 3)
  end
  vec.__sub = function(a, b) return setmetatable({ a[1] - b[1], a[2] - b[2], a[3] - b[3] }, vec) end
  local object = { id = 'body', recordId = 'someone', isValid = function() return true end,
    getBoundingBox = function() return { center = 0, halfSize = { z = 64 } } end }
  local body = setmetatable({}, { __index = function(_, k)
    hit('self.' .. k)
    if k == 'controls' then return controls end
    if k == 'object' then return object end
    if k == 'position' then return setmetatable({ B.x, B.y, B.z }, vec) end
    if k == 'rotation' then
      return { getYaw = function() hit('getYaw'); return B.yaw end, getPitch = function() hit('getPitch'); return B.pitch end }
    end
    if k == 'enableAI' then return function(_, on) say('enableAI', tostring(on)) end end
    if k == 'isActive' then return function() return B.active end end
    return object[k]
  end })

  -- THE ENGINE'S MODULES
  local function counted(prefix, t)
    return setmetatable({}, { __index = function(_, k)
      local v = t[k]
      if type(v) ~= 'function' then return v end
      return function(...) hit(prefix .. k); return v(...) end
    end })
  end
  local stat = { base = 50, current = 50, modified = 50 }
  package.loaded['openmw.self'] = body
  package.loaded['openmw.core'] = counted('core.', { getRealTime = function() return now end,
    sendGlobalEvent = function(name, d)
      say('event', name, tostring(d.why), num(d.x), num(d.y), num(d.z), d.effects and #d.effects or '')
      if d.sum then -- a friend's drift summary, every number of it
        local v = {}
        for _, k in ipairs({ 'n', 'p50', 'p95', 'max', 'delayMs', 'late', 'resets' }) do v[#v + 1] = string.format('%.17g', d.sum[k]) end
        for _, x in ipairs(d.sum.samples) do v[#v + 1] = string.format('%.17g', x) end
        say('drift', table.concat(v, ','))
      end
      -- the global script's answer: the body is put there
      if name == 'mpSnapRequest' then B.snap = { d.x, d.y, d.z, not opts.placeOnly and d.yaw or nil } end
    end,
    getGMST = function() return nil end,
    sound = { playSound3d = function(id) say('sound', id) end },
    magic = { SPELL_TYPE = { Spell = 0, Ability = 1 }, spells = { records = {} },
      effects = { records = { shield = { hitStatic = 'x', hitSound = 's' } } } },
    stats = { Skill = { records = {} } } })
  local A = { STANCE = { Nothing = 0, Weapon = 1, Spell = 2 },
    getStance = function() return B.stance end, setStance = function(_, s) say('stance', s); B.stance = s end,
    getRunSpeed = function() return B.speed * 4 end, getWalkSpeed = function() return B.speed * 2 end,
    getMaxSpeed = function() return B.speed * 3 end, isSwimming = function() return B.swim end,
    activeEffects = function() return { getEffect = function() hit('getEffect'); return { magnitude = B.levitate } end } end,
    getSelectedSpell = function() return nil end, isDead = function() return B.dead end,
    getEquipment = function() return {} end, setEquipment = function() say('setEquipment') end,
    inventory = function() return { find = function() return nil end, getAll = function() return {} end } end,
    spells = function() return { add = function() end } end, setSelectedSpell = function() end,
    EQUIPMENT_SLOT = { CarriedRight = 16 },
    stats = { dynamic = { health = function() return stat end, magicka = function() return stat end, fatigue = function() return stat end },
      attributes = { speed = function() return stat end } } }
  package.loaded['openmw.types'] = { Actor = counted('Actor.', A),
    Creature = counted('Creature.', { objectIsInstance = function() return opts.creature == true end }),
    Weapon = { objectIsInstance = function() return false end, TYPE = {}, record = function() end },
    Static = { record = function() return { model = 'm' } end }, NPC = counted('NPC.', { objectIsInstance = function() return not opts.creature end }) }
  package.loaded['openmw.interfaces'] = { Combat = { addOnHitHandler = function() end, spawnBloodEffect = function() end } }
  package.loaded['openmw.nearby'] = { players = {} }
  package.loaded['openmw.util'] = { vector3 = function() return 0 end }
  package.loaded['openmw.animation'] = { PRIORITY = { Weapon = 5, Block = 6, WeaponLowerBody = 1, Hit = 3 },
    BONE_GROUP = { LowerBody = 0, Torso = 1, LeftArm = 2, RightArm = 3 }, BLEND_MASK = {},
    hasGroup = function() return true end, playBlended = function(_, g) say('play', g) end, cancel = function() end,
    addVfx = function(_, m, o) say('addVfx', tostring(o.vfxId)) end, removeVfx = function(_, id) say('removeVfx', id) end,
    getActiveGroup = function() return nil end, getTextKeyTime = function() return nil end }
  local function flying() return B.swim or B.levitate > 0 end
  local mpT = {
    set = function() end, setPuppet = function() end, setPlayerPuppet = function() end,
    gaitSpeedScale = function() return opts.gait or 2 end,
    takeMagicHits = function() local h = B.hits; B.hits = {}; return h end,
    puppetState = function() return B.x, B.y, B.z, B.yaw, B.pitch, flying(), B.stance, #B.hits > 0 end,
    puppetControls = function(_, m, s, y, j, p, r, sn, look, stride, strides)
      C.movement, C.sideMovement, C.yawChange, C.jump, C.changed = m, s, y, j, true
      if p ~= nil then C.pitchChange = p end
      if r ~= nil then C.run = r end
      if sn ~= nil then C.sneak = sn end
      B.look, B.stride, B.strides = look, stride, strides -- said with every order (mwmp/puppets.hpp setPuppetLook)
    end,
    puppetAtRest = function(_, x, y, z) return not opts.noRest and B.x == x and B.y == y and B.z == z and #B.hits == 0 end,
  }
  package.loaded['openmw.mp'] = counted('mp.', mpT)

  print = function(...) say('print', ...) end
  math.random = function() return 1 end -- which flinch, which swing: not what is compared
  local log, api = {}, nil
  local ok, err = pcall(function()
    local pup = dofile(opts.puppet or M.PUPPET)
    api = { body = B, tell = function(name, d) return pup.eventHandlers[name](d) end, engine = pup.engineHandlers }
    -- a pose, stamped as global.lua stamps it
    api.pose = function(x, y, z, yaw, flags, more)
      local e = { x = x, y = y, z = z, yaw = yaw or 0, pitch = 0, flags = flags or 16, t = now }
      for k, v in pairs(more or {}) do e[k] = v end
      api.tell('MP_Pose', e)
    end
    pup.engineHandlers.onInit(opts.init or { actorKey = 'o:one' })
    for f = 1, opts.frames do
      frame = -f -- what the script of this run and the event handlers cost is not the frame's
      local dt = opts.dt and opts.dt(f) or 1 / 30
      now = now + dt
      opts.script(f, now, api)
      frame = f
      pup.engineHandlers.onUpdate(dt)
      frame = -f
      -- actors.cpp updateLuaControls: applied when written, then the flags are handed back a frame late
      local mv, sd, ry, rp, oldRun, oldSneak = 0, 0, 0, 0, B.run, B.sneak
      if C.changed then
        mv, sd, ry, rp = C.movement, C.sideMovement, C.yawChange, C.pitchChange
        B.run, B.sneak, C.changed = C.run, C.sneak, false
        if C.jump then say('jump') end
      end
      C.movement, C.sideMovement, C.yawChange, C.pitchChange, C.jump = 0, 0, 0, 0, false
      C.run, C.sneak = oldRun, oldSneak
      local v = (flying() or opts.creature) and B.speed * 3 or (B.run and B.speed * 4 or B.speed * 2)
      if not B.wall then
        local s, c = math.sin(B.yaw), math.cos(B.yaw)
        B.x = B.x + (s * mv + c * sd) * v * dt
        B.y = B.y + (c * mv - s * sd) * v * dt
      end
      B.yaw, B.pitch = B.yaw + ry, B.pitch + rp
      if B.snap then
        B.x, B.y, B.z, B.yaw, B.snap = B.snap[1], B.snap[2], B.snap[3], B.snap[4] or B.yaw, nil
      end
      log[f] = table.concat({ num(B.x), num(B.y), num(B.z), num(B.yaw), num(B.pitch), tostring(B.run), tostring(B.sneak),
        B.stance, table.concat(out, '|') }, ' ')
      out = {}
    end
  end)
  print, math.random = savedPrint, savedRandom
  for _, m in ipairs(MODULES) do package.loaded[m] = saved[m] end
  return { ok = ok, err = err, log = log, names = names,
    count = function(from, to)
      local n = 0
      for f = from, to do n = n + (reads[f] or 0) end
      return n / (to - from + 1)
    end }
end

-- The first frame two runs part, or nil.
function M.firstDiff(a, b)
  for f = 1, math.max(#a.log, #b.log) do
    if a.log[f] ~= b.log[f] then return string.format('frame %d:\n        %s\n        %s', f, tostring(a.log[f]), tostring(b.log[f])) end
  end
end

-- A day in the life: walks, stands, and has everything done to it while it stands. `seed` varies it.
-- `tiers`: a friend in a crowd, whose poses come at all three distances.
function M.life(seed, tiers)
  local r = seed
  local function rnd(n) r = (r * 16807) % 2147483647; return r % n end
  local plan = {}
  for f = 1, 3000 do plan[f] = { rnd(1000), rnd(1000), rnd(1000) } end
  local x, y, yaw, flags, walkUntil, standUntil = 0, 0, 0, 16, 60, 0
  local tier = nil
  return function(f, now, api)
    local p, B = plan[f] or { 999, 999, 999 }, api.body
    if tiers and not tier then
      local pose = api.pose
      api.pose = function(px, py, pz, pyaw, pflags, more)
        more = more or {}
        more.tier = tier
        pose(px, py, pz, pyaw, pflags, more)
      end
    end
    if tiers and (not tier or p[2] < 8) then tier = p[3] % 3 end
    if f < walkUntil then
      -- a pose every other frame, as the relay sends a mover
      x, y = x + math.sin(yaw) * 5, y + math.cos(yaw) * 5
      if f % 2 == 0 then api.pose(x, y, 0, yaw, flags + (p[3] == 7 and 4 or 0)) end
    elseif f == walkUntil then
      standUntil = f + 40 + p[1] % 160
    elseif f >= standUntil then
      yaw = (p[1] % 628) / 100
      flags = 16 + (p[2] % 2) + (p[2] % 5 == 0 and 2 or 0) + (p[3] % 4 == 0 and 16 or 0) + (p[3] % 7 == 0 and 8 or 0)
      if flags >= 64 then flags = 16 end
      walkUntil = f + 10 + p[2] % 80
    end
    if p[1] == 1 or p[1] == 2 then B.hits = { { effectId = 'firedamage', spellId = 'fireball', magnitude = 3, index = 0 } } end
    if p[1] == 3 then B.x = B.x + 30 end -- pushed
    if p[1] == 4 then B.z = B.z - 200 end -- through the floor
    if p[1] == 5 then B.x = B.x + 2 end -- nudged, under STEER_STOP
    if p[1] == 6 then B.swim = not B.swim end
    if p[1] == 7 then B.levitate = B.levitate > 0 and 0 or 5 end
    if p[1] == 8 then api.tell('MP_EffectFx', { glow = { key = 'k', ids = { 'shield' }, ttl = 2 } }) end
    if p[1] == 9 then api.tell('MP_Equip', { slots = { [1] = 'helm' } }) end
    if p[1] == 10 then api.tell('MP_Kill', {}) end
    if p[1] == 11 or p[1] == 12 then api.tell('MP_Revive', {}) end
    if p[1] == 13 then api.tell('MP_Stats', { hp = { b = 50, c = 20 + p[2] % 30 } }) end
    if p[1] == 14 then x, y = x + 5000, y; api.pose(x, y, 0, yaw, flags) end -- a teleport
    if p[1] == 15 and f < walkUntil then B.stance = 1 end -- something else drew its weapon
    if p[1] == 16 then api.engine.onInactive(); api.engine.onActive() end
    if p[1] == 17 then api.tell('MP_Detach', { degraded = true }) end
    if p[1] == 18 or p[1] == 19 then api.pose(x, y, 0, yaw, flags, { actorKey = 'o:one' }) end
    if p[1] == 20 then B.wall = not B.wall end
  end
end

function M.checks(check)
  local function uneven(f) return f % 97 == 0 and 1.3 or (f % 11 == 0 and 0.09 or 1 / 30) end
  -- One that walks for two seconds and then stands.
  local function stroll(f, _, api)
    if f <= 60 and f % 2 == 0 then api.pose(0, f * 3, 0, 0, 16) end
  end
  for _, who in ipairs({ { 'an NPC', false }, { 'a creature', true } }) do
    local s = M.run({ creature = who[2], frames = 400, script = stroll })
    check('framecost: ' .. who[1] .. '\'s copy runs through the model', s.ok, tostring(s.err))
    local walking, standing = s.count(20, 60), s.count(200, 400)
    check('framecost: ' .. who[1] .. '\'s copy that walks crosses into the engine at most 5 times a frame', walking <= 5,
      string.format('%.1f', walking))
    check('framecost: ...and one that stands, once', standing <= 1, string.format('%.1f', standing))
  end
  -- A friend who stands: the same question, and the clock for the drift samples.
  for _, tier in ipairs({ 0, 1, 2 }) do
    local s = M.run({ init = { playerId = 7 }, frames = 400, script = function(f, _, api)
      if f <= 60 and f % 2 == 0 then api.pose(0, f * 3, 0, 0, 16, { tier = tier }) end
    end })
    local standing = s.count(200, 400)
    check('framecost: a friend\'s copy that stands (tier ' .. tier .. ') crosses at most twice a frame', s.ok and standing <= 2.1,
      tostring(s.err or string.format('%.2f', standing)))
  end
  for _, kind in ipairs({ { 'a copy', 24 }, { 'a friend\'s copy (at every distance)', 48, { playerId = 7 } } }) do
    local rested, differ, threw, summaries = 0, nil, nil, 0
    for seed = 1, kind[2] do
      local o = { creature = not kind[3] and seed % 3 == 0, frames = 3000, dt = uneven, init = kind[3] }
      o.script = M.life(seed * 7919, kind[3] ~= nil)
      local a = M.run(o)
      o.script, o.noRest = M.life(seed * 7919, kind[3] ~= nil), true
      local b = M.run(o)
      if not (a.ok and b.ok) then threw = tostring(a.err or b.err) end
      if a.count(1, 3000) < b.count(1, 3000) then rested = rested + 1 end
      for _, l in ipairs(b.log) do if l:find('drift ', 1, true) then summaries = summaries + 1 end end
      local d = M.firstDiff(a, b)
      if d and not differ then differ = 'seed ' .. seed .. ' ' .. d end
    end
    check('framecost: ' .. kind[1] .. ' that rests ends every frame as one that never does (' .. kind[2]
      .. ' lives: pushes, spells, glows, gear, deaths)', not differ and not threw, tostring(threw or differ))
    check('framecost: ...and those copies did rest', rested >= kind[2] / 2, rested .. ' of ' .. kind[2])
    if kind[3] then check('framecost: ...with their drift summaries, number for number', summaries > 100, summaries .. ' summaries') end
  end
  M.interpChecks(check)
end

-- The stream's sums without a table for every answer (interp.lua sample, sampleXYZ) against the same sums
-- written out with one. Every number must be the same to the last bit, and a frame must make no garbage.
function M.interpChecks(check)
  local Interp = dofile('./openmw/files/data/scripts/mp/interp.lua')
  local EXTRAP_S, WINDOW = 0.09, 0.1
  local function sample(buf, rt, mean)
    if rt <= buf[1].t then return buf[1] end
    for i = #buf, 1, -1 do
      if buf[i].t <= rt then
        local a, b = buf[i], buf[i + 1]
        local from, k, last = a, nil, b
        if b then k = (rt - a.t) / math.max(b.t - a.t, 1e-6)
        else
          local p, h = buf[i - 1], math.min(rt - a.t, EXTRAP_S)
          if not p or h <= 0 or a.t - p.t < 1e-3 then return a end
          k, from, b, last = h / math.max(a.t - p.t, mean or 0), p, a, a
        end
        local heading = last.yaw
        if from == a then -- between two poses it turns the short way round (finding 1754)
          local arc = b.yaw - a.yaw
          if arc > math.pi then arc = arc - 2 * math.pi elseif arc < -math.pi then arc = arc + 2 * math.pi end
          heading = b.yaw - arc * (1 - k)
        end
        return { t = rt, x = a.x + (b.x - from.x) * k, y = a.y + (b.y - from.y) * k, z = a.z + (b.z - from.z) * k,
          yaw = heading, pitch = last.pitch, flags = last.flags, animVel = last.animVel }
      end
    end
    return buf[#buf]
  end
  local r = 4711
  local function rnd(n) r = (r * 16807) % 2147483647; return r % n end
  local frames, wrong = 0, nil
  for life = 1, 60 do
    local it, now, st = Interp.new(), 100 + rnd(1000) / 7, rnd(65536)
    local stamped = life % 2 == 0
    for _ = 1, 300 do
      now = now + (rnd(40) == 0 and rnd(2000) / 1000 or rnd(60) / 1000)
      st = (st + rnd(120)) % 65536
      for _ = 1, rnd(3) do
        it:push({ t = now, x = rnd(1e5) / 7, y = rnd(1e5) / 9, z = rnd(1e4) / 3, yaw = rnd(628) / 100, pitch = rnd(9),
          flags = rnd(256), animVel = rnd(3) == 0 and rnd(50) or nil, st = stamped and rnd(9) > 0 and st or nil })
      end
      if rnd(150) == 0 then it:clear() end
      local got = it:target(now)
      if got then
        frames = frames + 1
        local want = sample(it.buf, now - it:delay(), it.mean)
        for _, k in ipairs({ 't', 'x', 'y', 'z', 'yaw', 'pitch', 'flags', 'animVel' }) do
          if got[k] ~= want[k] then wrong = wrong or 'target ' .. k end
        end
        local vx, vy, vz = it:velocity(now)
        if #it.buf >= 2 then
          local a, b = sample(it.buf, now - it:delay() - WINDOW / 2, it.mean), sample(it.buf, now - it:delay() + WINDOW / 2, it.mean)
          if vx ~= (b.x - a.x) / WINDOW or vy ~= (b.y - a.y) / WINDOW or vz ~= (b.z - a.z) / WINDOW then wrong = wrong or 'velocity' end
        elseif vx ~= 0 or vy ~= 0 or vz ~= 0 then wrong = wrong or 'velocity of one sample' end
      end
    end
  end
  check('interp: the same target and velocity to the last bit as with a table for each', wrong == nil and frames > 10000,
    tostring(wrong or frames))
  local it = Interp.new()
  for i = 1, 16 do it:push({ t = i / 20, x = i, y = i, z = i, yaw = 0, pitch = 0, flags = 0 }) end
  for i = 1, 10 do it:target(0.7 + i / 1000); it:velocity(0.7 + i / 1000) end
  collectgarbage(); collectgarbage('stop')
  local before = collectgarbage('count')
  for i = 1, 1000 do it:target(0.71 + i / 1e5); it:velocity(0.71 + i / 1e5) end
  local made = (collectgarbage('count') - before) * 1024 / 1000
  collectgarbage('restart')
  check('interp: ...and a frame makes no garbage', made < 1, string.format('%.1f bytes a frame', made))
  M.pooledChecks(check, Interp)
end

-- OT3-2651: a full stream writes a new pose into its oldest sample. The buffer must read as if each pose had kept its
-- own table (a copy of every sample is kept here beside it), and no event's table may live on in it.
function M.pooledChecks(check, Interp)
  local FIELDS = { 't', 'at', 'st', 'su', 'x', 'y', 'z', 'yaw', 'pitch', 'flags', 'animVel', 'jumpSeen' }
  local r = 99
  local function rnd(n) r = (r * 16807) % 2147483647; return r % n end
  local compared, wrong = 0, nil
  for life = 1, 40 do
    local it, now, copies = Interp.new(), 100, {}
    for _ = 1, 200 do
      now = now + rnd(60) / 1000
      if rnd(100) == 0 then it:clear(); copies = {} end
      it:push({ t = now, x = rnd(1e5) / 7, y = rnd(1e5) / 9, z = rnd(1e4) / 3, yaw = rnd(628) / 100, pitch = rnd(9), flags = rnd(256),
        animVel = rnd(3) == 0 and rnd(50) or nil, st = life % 2 == 0 and rnd(9) > 0 and rnd(65536) or nil })
      local copy = {}
      for _, k in ipairs(FIELDS) do copy[k] = it.buf[#it.buf][k] end
      if copy.jumpSeen ~= nil then wrong = wrong or 'a new pose came with the mark of an old jump' end
      copies[#copies + 1] = copy
      if #copies > 16 then table.remove(copies, 1) end
      if #copies ~= #it.buf then wrong = wrong or 'length' end
      for i = 1, #it.buf do
        for _, k in ipairs(FIELDS) do if it.buf[i][k] ~= copies[i][k] then wrong = wrong or 'sample ' .. i .. ' ' .. k end end
        if rnd(4) == 0 then it.buf[i].jumpSeen, copies[i].jumpSeen = true, true end -- as puppet.lua marks them
        compared = compared + 1
      end
    end
  end
  check('interp: a stream that uses its samples again reads as if it did not', wrong == nil and compared > 50000, tostring(wrong or compared))
  local it, seen = Interp.new(), setmetatable({}, { __mode = 'k' })
  for i = 1, 200 do
    local e = { t = i / 20, x = i, y = i, z = i, yaw = 0, pitch = 0, flags = 0 }
    if i > 16 then seen[e] = true end
    it:push(e)
  end
  collectgarbage(); collectgarbage()
  local kept = 0
  for _ in pairs(seen) do kept = kept + 1 end
  check('interp: ...and keeps no table of a pose that came once it was full', kept == 0 and it.buf[16].x == 200 and #it.buf == 16, kept .. ' kept')
  -- A field nobody here knows of: it comes with its pose, and goes with it.
  local extra, strays, missing = Interp.new(), 0, 0
  local function feed(from, to, stride)
    for i = from, to do
      extra:push({ t = i / 20, x = i, y = i, z = i, yaw = 0, pitch = 0, flags = 0, stride = stride })
      if extra.buf[#extra.buf].stride ~= stride then missing = missing + 1 end
    end
  end
  feed(1, 40, 7); feed(41, 57, nil)
  for _, s in ipairs(extra.buf) do if s.stride ~= nil then strays = strays + 1 end end
  check('interp: ...and a field added to the poses later is taken over, and gone when a pose has none', strays == 0 and missing == 0,
    strays .. ' left behind, ' .. missing .. ' not taken over')
end

-- Finding 713: the combat-music script on every NPC and creature (omw/music/actor.lua), against the one OpenMW
-- ships. Same inputs, same events; `count` is how often it asks the engine.
function M.music(source, frames, seed)
  local names, saved = { 'openmw.interfaces', 'openmw.self', 'openmw.types', 'openmw.nearby' }, {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  local A = { dead = false, near = true, stance = 0, flee = false, targets = {} }
  local asked, log, foes = 0, {}, { { id = 'a' }, { id = 'b' } }
  local function ask(v) asked = asked + 1; return v end
  package.loaded['openmw.self'] = { id = 'me' }
  package.loaded['openmw.types'] = { Actor = { STANCE = { Nothing = 0, Weapon = 1 },
    isDeathFinished = function() return ask(A.dead) end, isInActorsProcessingRange = function() return ask(A.near) end,
    getStance = function() return ask(A.stance) end } }
  package.loaded['openmw.interfaces'] = { AI = { isFleeing = function() return ask(A.flee) end,
    getTargets = function() asked = asked + 1; return { A.targets[1], A.targets[2] } end } }
  package.loaded['openmw.nearby'] = { players = { { sendEvent = function(_, name, d)
    local ids = {}
    for i, t in ipairs(d.targets) do ids[i] = t.id end
    log[#log + 1] = name .. '=' .. table.concat(ids, ',')
  end } } }
  local h = (loadstring or load)(source)().engineHandlers
  local perFrame = {}
  for f = 1, frames do
    if seed then
      seed = (seed * 16807) % 2147483647
      local what = seed % 40
      if what == 0 then A.dead = not A.dead elseif what == 1 then A.near = not A.near elseif what <= 3 then A.stance = 1 - A.stance
      elseif what == 4 then A.flee = not A.flee elseif what <= 7 then A.targets = { foes[seed % 3], foes[seed % 2 + 1] } 
      elseif what == 8 then A.targets = {} elseif what == 9 then h.onInactive() end
    end
    asked = 0
    h.onUpdate(seed and seed % 11 == 0 and 0 or 0.03)
    perFrame[f] = asked
    log[#log + 1] = '|'
  end
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
  return table.concat(log, ' '), perFrame
end

function M.musicChecks(check)
  print('OT3-1063 finding 713: the combat-music script asks half as often about an NPC in no fight')
  local path = 'omw/music/actor.lua'
  local new = io.open('./openmw/files/data/scripts/' .. path):read('*a')
  check('the copy the page boots with is the same file', new == io.open('./fsroot/resources/vfs/scripts/' .. path):read('*a'))
  local _, asked = M.music(new, 10)
  check('an NPC in no fight is asked two things a frame', asked[5] == 2, asked[5] .. ' things')
  -- OpenMW's own order: dead or far first, then the stance.
  local from, to = new:find('    %-%- Early%-out.-\n    end\n\n')
  local early = new:sub(from, to)
  local old = new:sub(1, from - 1) .. new:sub(to + 1):gsub('        return\n    end\n\n', function(s) return s .. early end, 1)
  local _, before = M.music(old, 10)
  check('...where OpenMW\'s order asks four', old ~= new and before[5] == 4, before[5] .. ' things')
  local wrong
  for seed = 1, 300 do
    local a, b = M.music(old, 400, seed * 7919), M.music(new, 400, seed * 7919)
    if a ~= b then wrong = wrong or seed end
  end
  check('...and the music hears of the same fights at the same moments (300 lives)', wrong == nil, 'seed ' .. tostring(wrong))
end

return M
