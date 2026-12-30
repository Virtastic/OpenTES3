-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-1063 finding 1405: AN NPC SEEN FROM A SLOW COMPUTER. The real interp.lua and puppet.lua, fed the sim
-- peer's 20 Hz stream, on a client whose frames are long, uneven, or stop for up to a second. The body is
-- moved as the browser's engine moves one, in the engine's order of work (engine.cpp frame()):
--   a frame starts: the messages that came while the last one was busy are in the queue; its time is the last
--     frame's length, capped at 0.2 s (maxSimulationInterval);
--   mechanics: the controls the script set at the END of the last frame become a speed, on the new heading;
--   physics, on its own thread (settings-default.cfg async num threads = 1): this frame shows what the step
--     started in the LAST frame came to (mtphysics.cpp prepareWork, syncWithMainThread), then starts its own;
--   the picture; then Lua: the socket's queue, the events, onUpdate.
-- So a command is on the screen two pictures after the one it was worked out from.
-- run.lua calls checks(check); `lua5.1 wasm-build/lua-tests/slowview.lua [dir of scripts]` prints the table.
local M = {}

local function v3(x, y, z) return { x = x, y = y, z = z } end

-- A random stream of its own: the same run every time.
local function rng(seed)
  return function() seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 end
end

-- What the NPC does on the peer: path(t) -> x, y, yaw, running.
M.WALK, M.RUN = 140, 300
M.SWIM, M.SWIMFLAG = 162, true
M.paths = {
  -- a townsperson: 4 s straight, 1.5 s standing, on again
  walk = function(t) local k = math.floor(t / 5.5); return 0, M.WALK * (4 * k + math.min(t - 5.5 * k, 4)), 0, false end,
  run = function(t) local k = math.floor(t / 5.5); return 0, M.RUN * (4 * k + math.min(t - 5.5 * k, 4)), 0, true end,
  steady = function(t) return 0, M.WALK * t, 0, false end,
  -- round the corners of a 420 u square, turning on the spot of each corner as the engine's AI does
  corners = function(t)
    local s, L = M.WALK * t, 420
    local k = math.floor(s / L) % 4
    local r = s % L
    if k == 0 then return 0, r, 0, false elseif k == 1 then return r, L, math.pi / 2, false
    elseif k == 2 then return L, L - r, math.pi, false else return L - r, 0, -math.pi / 2, false end
  end,
  -- a fight with a player at 0, 0: circling at 90 u, a lunge in and out every 2 s, always facing the middle
  fight = function(t)
    local k = t % 2
    local r = 90 - (k < 0.4 and 40 * math.sin(k / 0.4 * math.pi) or 0)
    local a = 0.5 * math.sin(t * 0.8)
    local x, y = r * math.sin(a), r * math.cos(a)
    return x, y, math.atan2(-x, -y), false
  end,
  -- up a stair: the engine carries every body slower there (o.slope)
  stairs = function(t) local k = math.floor(t / 5.5); return 0, 0.7 * M.WALK * (4 * k + math.min(t - 5.5 * k, 4)), 0, false end,
  -- a companion behind a player who walks, runs and stands: a run to catch up, a walk, a stop
  companion = function(t)
    local k, y = math.floor(t / 7), 0
    local u = t - 7 * k
    y = k * (M.RUN * 1.5 + M.WALK * 3) + M.RUN * math.min(u, 1.5) + M.WALK * math.max(0, math.min(u - 1.5, 3))
    return 0, y, 0, u < 1.5
  end,
  -- finding 1971: 4 s sideways at a run past somebody they look at, 1.5 s standing, back again (the engine's sidestep: 3/4 of the run)
  strafe = function(t)
    local k = math.floor(t / 5.5)
    local d = 0.75 * M.RUN * math.min(t - 5.5 * k, 4)
    return k % 2 == 0 and d or 0.75 * M.RUN * 4 - d, 0, 0, true
  end,
  -- after somebody through the water, with a rest: o.swims says how much slower than on land, `flag` what the peer's pose calls it
  swim = function(t) local k = math.floor(t / 5.5); return 0, M.SWIM * (4 * k + math.min(t - 5.5 * k, 4)), 0, M.SWIMFLAG end,
  wolf = function(t) local k = math.floor(t / 5.5); return 0, 1.3 * M.RUN * (4 * k + math.min(t - 5.5 * k, 4)), 0, true end,
  -- walks to a door, and is posed at the other side of it from then on (a step of 900 u)
  door = function(t) local k = math.floor(t / 6); local u = t - 6 * k; return 0, k * (M.WALK * 4 + 900) + M.WALK * math.min(u, 4) + (u > 5 and 900 or 0), 0, false end,
}

-- o: path, fps, jitter (0..1: each frame is fps' length x 1 +- jitter), long (seconds) every `longEvery` s, secs,
-- dir (the scripts), lag, netJitter, friend (another player's body: unstamped poses, their pace), slope,
-- physLag: frames between an order and the picture that shows it (1 in the browser), told: what the engine says it is,
-- stage: how much of finding 1405 the ENGINE has: 0 none, 1 it says physLag, 2 a pose reaches the script in the frame
-- it came, 3 the real length of a frame. nil: all.
function M.sim(o)
  local dir = o.dir or './openmw/files/data/scripts/mp/'
  local names = { 'openmw.core', 'openmw.self', 'openmw.types', 'openmw.interfaces', 'openmw.mp', 'openmw.animation',
    'openmw.nearby', 'scripts.mp.interp' }
  local saved = {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  local a1 = math.atan
  if math.atan2 then math.atan = function(y, x) if x then return math.atan2(y, x) end return a1(y) end end
  local rnd = rng(o.seed or 11)
  local stage, physLag = o.stage or 3, o.physLag or 1
  local path = M.paths[o.path] or o.path
  local clock, snaps, snapN = 0, {}, 0
  M.told = {} -- what the script itself reported of its steps back (drift.lua step)
  local x0, y0, yaw0 = path(0)
  local shown, yaw = v3(x0, y0, 0), yaw0
  local pos, prev, accum, step = v3(x0, y0, 0), v3(x0, y0, 0), 0, 1 / 60 -- the physics' own
  local results = {} -- physics results not on the screen yet
  local pending -- a snap waits for the next frame's synchronizedUpdate
  local c = {}
  local me = { controls = c, object = { recordId = 'npc' }, enableAI = function() end, isActive = function() return true end }
  local frameReal, frameGame = 1 / 60, 1 / 60
  package.loaded['openmw.core'] = { getRealTime = function() return clock end, sound = { playSound3d = function() end },
    getGMST = function() return nil end,
    sendGlobalEvent = function(name, d) if name == 'mpSnapRequest' then snaps[d.why] = (snaps[d.why] or 0) + 1; pending = d end
      if name == 'mpPuppetDrift' and d.steps then for k, v in pairs(d.steps) do M.told[k] = (M.told[k] or 0) + v end end end }
  package.loaded['openmw.self'] = me
  package.loaded['openmw.types'] = { Actor = { STANCE = { Nothing = 0, Weapon = 1, Spell = 2 }, setStance = function() end,
    getRunSpeed = function() return (o.athletic or 1) * M.RUN * (o.wolfTold and 1.3 or 1) end,
    getMaxSpeed = function() return (c.run and (o.athletic or 1) * M.RUN * (o.wolf and 1.3 or 1) or M.WALK) * (o.swims or 1) end, getWalkSpeed = function() return M.WALK end,
    EQUIPMENT_SLOT = { CarriedRight = 16 }, getEquipment = function() return nil end },
    Creature = { objectIsInstance = function() return false end }, Weapon = { objectIsInstance = function() return false end, TYPE = {} } }
  package.loaded['openmw.interfaces'] = {}
  package.loaded['openmw.animation'] = { PRIORITY = { Weapon = 5, WeaponLowerBody = 1 }, BONE_GROUP = {}, hasGroup = function() return false end }
  package.loaded['openmw.nearby'] = { actors = {}, players = {} }
  package.loaded['openmw.mp'] = setmetatable({
    puppetState = function() return shown.x, shown.y, 0, yaw, 0, o.swims ~= nil, 0, false,
      stage >= 1 and (o.told or physLag) or nil, stage >= 3 and frameReal or nil end,
    puppetAtRest = function(_, x, y) return shown.x == x and shown.y == y end,
    puppetControls = function(_, f, s, dyaw, _, _, run, _, _, _, _, gf, gs)
      c.f, c.s, c.yaw, c.gf, c.gs = f, s, dyaw, gf or 0, gs or 0
      if run ~= nil then c.run = run end
      c.changed = true
    end }, { __index = function() return function() end end })
  package.loaded['scripts.mp.interp'] = nil
  local pup = dofile(dir .. 'puppet.lua')
  pup.engineHandlers.onInit(o.friend and { playerId = 7 } or { actorKey = 'o:npc' })

  -- the stream: made every ~50 ms on the peer, stamped with its clock; a socket delivers in order
  local inbox, routed, madeAt, lastArr, newest = {}, {}, 0, 0, nil
  local function stream(untilT)
    if o.feed then return o.feed(untilT, function(e) inbox[#inbox + 1] = e end) end -- a stream of the caller's own (slowfriends.lua)
    while madeAt <= untilT do
      local x, y, h, run = path(madeAt)
      local arr = math.max(lastArr, madeAt + (o.lag or 0.04) + (o.netJitter or 0.02) * rnd())
      lastArr = arr
      inbox[#inbox + 1] = { arr = arr, x = x, y = y, z = 0, yaw = h, pitch = 0, flags = run and 1 or 0, animVel = 1,
        st = not o.friend and math.floor(madeAt * 1000 + 0.5) % 65536 or nil }
      madeAt = madeAt + (o.friend and 0.066 or 0.05) + 0.006 * (rnd() - 0.5)
    end
  end

  local r = { back = 0, backs = 0, jumps = 0, worstJump = 0, gaps = {}, rough = 0, roughN = 0, moved = 0, extra = 0, true_ = 0, snaps = snaps, frames = 0, still = 0,
    away = 0, awayNow = 0, awayMax = 0 }
  local start, nextLong, last = 0, o.longEvery and 3 or math.huge, nil
  local goingBack = false
  while start < (o.secs or 40) do
    local len = (1 / o.fps) * (1 + (o.jitter or 0) * (2 * rnd() - 1)) -- how long THIS frame takes
    if start >= nextLong then len = o.long; nextLong = start + o.longEvery end
    frameGame = math.min(frameReal, 0.2)
    -- synchronizedUpdate: last frame's teleport lands
    if pending then
      shown, pos, prev = v3(pending.x, pending.y, 0), v3(pending.x, pending.y, 0), v3(pending.x, pending.y, 0)
      yaw = pending.yaw or yaw; pending = nil; results = {}; snapN = snapN + 1; r.snapped = true
    else
      -- the picture this frame draws: what the step started physLag frames ago came to
      if physLag > 0 and results[1] then shown = #results >= physLag and table.remove(results, 1) or shown end
    end
    -- mechanics
    if c.changed then
      c.changed = false
      yaw = yaw + (c.yaw or 0)
      c.vf, c.vs = c.f, c.s
      local stretch = 1
      if stage >= 3 then -- actors.cpp updateLuaControls, character.cpp
        local g = math.min(1, 0.15 / frameReal)
        c.vf, c.vs = c.f + c.gf * g, c.s + c.gs * g
        stretch = math.max(1, frameReal / frameGame)
      end
      local len2 = math.sqrt(c.vf * c.vf + c.vs * c.vs)
      local cap = math.min(len2, 1.25) * (c.run and (o.athletic or 1) * M.RUN * (o.wolf and 1.3 or 1) or M.WALK) * (o.swims or 1) * stretch
        * (math.abs(c.vs) > 2 * math.abs(c.vf) and 0.75 or 1) -- character.cpp mIsStrafing, actor.cpp getCurrentSpeed * (o.slope or 1)
      if len2 > 0 then c.vf, c.vs = c.vf / len2 * cap, c.vs / len2 * cap end
    else c.vf, c.vs = 0, 0 end
    local vx = math.sin(yaw) * c.vf + math.cos(yaw) * c.vs
    local vy = math.cos(yaw) * c.vf - math.sin(yaw) * c.vs
    -- physics: calculateStepConfig, with `steps` allowed
    accum = accum + frameGame
    local n, dts, max = math.floor(accum * 60 + 1e-9), 1 / 60, o.steps or 10
    if n > max then n = max; dts = math.max(accum / (n + 1), 1 / 60) end
    accum = accum - n * dts
    step = dts
    for _ = 1, n do prev = pos; pos = v3(pos.x + vx * dts, pos.y + vy * dts, 0) end
    local k = math.max(0, math.min(1, accum / step))
    local res = v3(pos.x * k + prev.x * (1 - k), pos.y * k + prev.y * (1 - k), 0)
    if physLag == 0 then shown = res else results[#results + 1] = res end

    -- what the player sees, from when this picture is up
    local at = start + len
    if start > 2 then
      local tx, ty = path(at)
      if o.each then o.each(at, shown.x, shown.y, newest) end -- newest: the last place the server sent
      r.frames = r.frames + 1
      r.gaps[#r.gaps + 1] = math.sqrt((tx - shown.x) ^ 2 + (ty - shown.y) ^ 2)
      if last and r.gaps[#r.gaps] > 400 then -- the wrong side of a door: how long in all, and the longest
        r.away = r.away + at - last.at; r.awayNow = r.awayNow + at - last.at; r.awayMax = math.max(r.awayMax, r.awayNow)
      else r.awayNow = 0 end
      if last then
        local dx, dy = shown.x - last.x, shown.y - last.y
        local dt = at - last.at
        -- which way the NPC goes: its own way over the drawn stretch, ~0.25 s back
        local ax, ay = path(at - 0.6); local bx, by = path(at)
        local L = math.sqrt((bx - ax) ^ 2 + (by - ay) ^ 2)
        local d = math.sqrt(dx * dx + dy * dy)
        r.moved = r.moved + d
        local qx, qy = path(last.at); r.true_ = r.true_ + math.sqrt((tx - qx) ^ 2 + (ty - qy) ^ 2)
        if o.path == 'fight' then -- to and fro is what it does: only `extra` counts
        elseif o.path ~= 'corners' then
          local along = L > 1 and (dx * (bx - ax) + dy * (by - ay)) / L or dy
          if along < -0.5 then r.back = r.back - along; if not goingBack then r.backs = r.backs + 1 end; goingBack = true else goingBack = false end
        elseif last.dx then -- round corners: against its own last step
          local pd = math.sqrt(last.dx ^ 2 + last.dy ^ 2)
          local cosv = (pd > 0.5 and d > 0.5) and (dx * last.dx + dy * last.dy) / pd / d or 1
          if cosv < -0.5 then r.backs = r.backs + 1; r.back = r.back + d end
        end
        -- a jump: a step more than 24 u (a body's half width) past what the NPC could have run in that time
        local top = (o.path == 'wolf' and 1.3 * M.RUN or (o.path == 'run' or o.path == 'companion' or o.path == 'strafe' or o.path == 'swim') and M.RUN or M.WALK) * dt
        if d > top * 1.25 + 24 then r.jumps = r.jumps + 1; r.worstJump = math.max(r.worstJump, d - top) end
        -- how uneven: this step's pace against the NPC's own, while it walks
        local wx, wy = path(at - 1.2); local w2x, w2y = path(at)
        local v = math.sqrt((w2x - wx) ^ 2 + (w2y - wy) ^ 2) / 1.2
        local full = (o.path == 'run' and M.RUN or M.WALK)
        if v > full * 0.99 then r.rough = r.rough + (d / dt / full - 1) ^ 2; r.roughN = r.roughN + 1 end
        last.dx, last.dy = dx, dy
      end
      last = { x = shown.x, y = shown.y, at = at, dx = last and last.dx, dy = last and last.dy }
    end

    -- Lua, at the end of the frame's work: what came before the frame started is in the queue
    clock = start + len * 0.9
    stream(start)
    local now = clock
    local due = routed; routed = {}
    local sameFrame = stage >= 2
    if sameFrame then due = routed end
    while inbox[1] and inbox[1].arr <= start do
      local e = table.remove(inbox, 1)
      e.t = now
      newest = e
      routed[#routed + 1] = e
    end
    for _, e in ipairs(due) do pup.eventHandlers.MP_Pose(e) end
    if sameFrame then routed = {} end
    pup.engineHandlers.onUpdate(frameGame)
    if o.trace then yaw = o.trace(at, shown, path, yaw) or yaw end -- (what it returns: the page turned the body itself)
    start = start + len
    frameReal = len
  end
  math.atan = a1
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
  table.sort(r.gaps)
  r.p50, r.p95 = r.gaps[math.ceil(#r.gaps * 0.5)], r.gaps[math.ceil(#r.gaps * 0.95)]
  r.uneven = math.sqrt(r.rough / math.max(1, r.roughN))
  r.snapN = snapN - 1 -- the first is the placement
  r.min = (o.secs or 40) / 60
  r.extra = math.max(0, r.moved - r.true_) -- way walked that the NPC did not walk: to and fro
  return r
end

M.cases = {}
for _, fps in ipairs({ 5, 8, 12, 15, 20, 30, 60 }) do M.cases[#M.cases + 1] = { fps = fps, jitter = 0.3 } end
for _, long in ipairs({ 0.2, 0.5, 1.0 }) do M.cases[#M.cases + 1] = { fps = 15, jitter = 0.3, long = long, longEvery = 3 } end
M.cases[#M.cases + 1] = { fps = 60, jitter = 0.05, long = 0.3, longEvery = 3 }
M.cases[#M.cases + 1] = { fps = 12, jitter = 0.3, steps = 1 }

function M.name(c)
  return string.format('%2d fps%s%s', c.fps, c.long and string.format(', a %.1f s frame every %d s', c.long, c.longEvery) or '',
    c.steps and ', one physics step a frame' or '')
end
function M.with(c, more)
  local o = {}
  for k, v in pairs(c) do o[k] = v end
  for k, v in pairs(more or {}) do o[k] = v end
  return o
end
function M.line(r)
  return string.format('back %5.1f u %5.1f times, to and fro %4.0f u, jumps %4.1f (worst %3.0f u), snaps %4.1f /min; uneven %.2f, off by p50 %3.0f p95 %3.0f u',
    r.back / r.min, r.backs / r.min, r.extra / r.min, r.jumps / r.min, r.worstJump, r.snapN / r.min, r.uneven, r.p50, r.p95)
end

-- Finding 1754: the turn of a body that turns on the spot, a quarter to and fro, as the AI turns (4 rad/s). The longest turn
-- in one picture, and how many pictures in the middle of a turn showed none.
function M.turning(fps, dir)
  local path = function(t)
    local u = t % 2
    return 0, 0, u < 1 and math.min(4 * u, 1.5) or 1.5 - math.min(4 * (u - 1), 1.5), false
  end
  local r, last = { step = 0, still = 0, n = 0, off = 0 }, nil
  M.sim({ path = path, fps = fps, jitter = 0.1, dir = dir, secs = 20, trace = function(at, _, _, yaw)
    if at > 2 and last then
      local d = math.abs(yaw - last)
      r.step = math.max(r.step, d)
      if yaw > 0.2 and yaw < 1.3 then r.n = r.n + 1; if d == 0 then r.still = r.still + 1 end end
      if at % 1 > 0.85 then r.off = math.max(r.off, math.abs(yaw - (at % 2 < 1 and 1.5 or 0))) end
    end
    last = yaw
  end })
  return r
end

function M.checks(check)
  print('OT3-1063 finding 1405: an NPC seen from a slow computer walks on, and stops where it stops')
  local function backOf(path, c, more)
    local r = M.sim(M.with(c, M.with({ path = path }, more)))
    return r.back / r.min, r
  end
  -- What is ordered is not seen for `lag` frames. The script believes the engine about it (0 with physics on the
  -- main thread, 1 in the browser) and must hold with either, with more, and when it is told one too many.
  -- Before: 357, 573 and 159 u a minute walking, 800, 1529 and 357 running, with a lag of 1.
  for _, c in ipairs({ { 12, 150, 340 }, { 8, 170, 420 }, { 20, 70, 190 } }) do
    for _, p in ipairs({ { 'walk', c[2] }, { 'run', c[3] } }) do
      for _, lag in ipairs({ 0, 1, 2 }) do
        local b, r = backOf(p[1], { fps = c[1], jitter = 0.3 }, { stage = 1, physLag = lag })
        check(string.format('1405: %d fps, %s, an order seen %d frames later: it does not walk to and fro', c[1], p[1], lag), b < p[2] * (lag == 2 and 1.6 or 1), M.line(r))
      end
    end
    local b, r = backOf('corners', { fps = c[1], jitter = 0.3 }, { stage = 1 })
    check(string.format('1405: ...and round a corner at %d fps it does not turn back', c[1]), b < 5, M.line(r))
  end
  local b, r = backOf('walk', { fps = 12, jitter = 0.3 }, { stage = 1, physLag = 0, told = 1 })
  check('1405: told of a lag that is not there it walks a little behind, and still not to and fro', b < 150 and r.p50 < 55, M.line(r))
  -- The steps back it reports (the page's puppetDrift line) are the ones this model sees, at any rate.
  for _, c in ipairs({ { 'walk', 12 }, { 'run', 12 }, { 'run', 30 }, { 'walk', 60 }, { 'corners', 12 } }) do
    b, r = backOf(c[1], { fps = c[2], jitter = 0.3 }, { stage = 1, secs = 60 })
    check(string.format('1405: %s at %d fps: it reports its own steps back', c[1], c[2]),
      math.abs((M.told.units or -99) - r.back) <= 15 + 0.25 * r.back and M.told.walk > 25 and M.told.jumps == 0,
      string.format('told %.0f u in %d steps, %.0f s walked, %d jumps; seen %.0f u in %d', M.told.units or -1, M.told.back or -1, M.told.walk or -1, M.told.jumps or -1, r.back, r.backs))
  end
  -- Finding 1406: with a pose in the frame it came (mp.sendPose) it hears of a stop a frame earlier.
  for _, c in ipairs({ { 8, 90, 50 }, { 12, 70, 38 }, { 30, 5, 25 }, { 60, 2, 21 } }) do
    b, r = backOf('walk', { fps = c[1], jitter = 0.3 }, { stage = 2 })
    check(string.format('1406: %d fps: poses in the frame they come: closer behind, less way back', c[1]), b < c[2] and r.p50 < c[3], M.line(r))
  end
  -- Finding 1407: long frames among short ones. Before: 14, 9 and 14 jumps a minute running with 0.2 s and 0.3 s frames.
  for _, c in ipairs({ { 'run', 15, 0.2 }, { 'run', 15, 0.2, true }, { 'run', 60, 0.3 }, { 'walk', 15, 0.5 }, { 'corners', 60, 0.3 } }) do
    local r7 = M.sim({ path = c[1], fps = c[2], jitter = 0.3, long = c[3], longEvery = 3, friend = c[4], stage = 2, secs = 60 })
    check(string.format('1407: %s%s at %d fps with a %.1f s frame every 3 s: no jump, no teleport', c[4] and 'a friend, ' or '', c[1], c[2], c[3]),
      r7.jumps == 0 and r7.snapN == 0, M.line(r7))
  end
  -- ...and after a second's pause a body is where it belongs in the next picture or two, once, also a friend's.
  -- Before: off by 262 and 342 u at p95 running (an NPC, a friend).
  for _, c in ipairs({ { 'run', false, 160 }, { 'run', true, 160 }, { 'walk', false, 80 }, { 'corners', true, 190 } }) do
    local r7 = M.sim({ path = c[1], fps = 15, jitter = 0.3, long = 1, longEvery = 3, friend = c[2], stage = 2, secs = 60 })
    check(string.format('1407: %s%s after a pause of 1 s: placed at once, once', c[2] and 'a friend, ' or '', c[1]),
      r7.p95 < c[3] and r7.snapN <= 20 and r7.back / r7.min < 90, M.line(r7))
  end
  -- Finding 1971: a werewolf runs 1.3 times faster than its run speed said, and its copy than it was told. Before: 153, 235
  -- and 364 u back a minute; a runner's copy 11, 59 and 87, and this is 1.3 times the pace.
  for _, c in ipairs({ { 60, 40 }, { 30, 105 }, { 12, 160 } }) do
    b, r = backOf('wolf', { fps = c[1], jitter = 0.2 }, { friend = true, wolf = true, wolfTold = true, secs = 60 })
    check(string.format('1971: a friend runs as a werewolf, %d fps: the copy stops where they stop', c[1]), b < c[2] and r.jumps == 0, M.line(r))
  end
  -- Finding 1972: somebody swims after you. Before: 45, 52 and 73 u behind (a friend's copy: 25, 29, 46). Sent as walking, as the
  -- simulator did below Athletics 25 or so (puppetpace.test.ts): 60, 66 and 78 u, and a change of stroke twice a second.
  for _, c in ipairs({ { 60, 34 }, { 30, 45 }, { 12, 66 } }) do
    for _, w in ipairs({ { 162, 0.54, 1 }, { 132, 0.51, 0.863 } }) do
      M.SWIM = w[1]
      local strokes, run = 0, nil
      b, r = backOf('swim', { fps = c[1], jitter = 0.2 }, { swims = w[2], athletic = w[3], secs = 60, trace = function(at)
        local now = package.loaded['openmw.self'].controls.run == true
        if at % 5.5 > 1 and at % 5.5 < 3.8 then if run ~= nil and now ~= run then strokes = strokes + 1 end; run = now else run = nil end
      end })
      check(string.format('1972: a swimmer of %d u a second, %d fps: close behind, one stroke', w[1], c[1]), r.p50 < c[2] and strokes == 0 and b < 60,
        M.line(r) .. string.format(', %d changes of stroke', strokes))
    end
  end
  M.SWIM = 162
  -- Finding 1754: a body turns in every picture, not once per pose. Before: 0.24 rad at once, then none in two pictures of three.
  for _, c in ipairs({ { 60, 0.13 }, { 30, 0.2 }, { 12, 0.55 } }) do
    local t = M.turning(c[1])
    check(string.format('1754: %d fps: a body turns evenly, and ends where its NPC looks', c[1]),
      t.step < c[2] and t.still <= 0.05 * t.n and t.off < 0.03,
      string.format('longest turn in one picture %.2f rad, %d of %d pictures in a turn without one, off at the end %.3f', t.step, t.still, t.n, t.off))
  end
  local last, most, off = nil, 0, 0
  M.sim({ path = 'walk', fps = 60, secs = 12, trace = function(at, _, _, yaw)
    if last then most = math.max(most, math.abs(yaw - last)) end
    if at > 6.2 and at < 9 then off = math.max(off, math.abs(yaw)) end
    last = yaw
    if at > 5.3 and at < 5.45 then last = 3; return 3 end -- it stands, and has turned to greet the player
  end })
  check('1754: who had turned to greet you turns back at the pace of a body, not in one picture', most < 0.35 and off < 0.03,
    string.format('longest turn in one picture %.2f rad, off afterwards %.3f', most, off))
  local rd = M.sim({ path = 'door', fps = 15, jitter = 0.3, long = 1, longEvery = 3.7, stage = 2, secs = 180 })
  check('1407: a door taken right after a pause does not wait for that placement (4.95 s a minute before, 5.66 if it did)',
    rd.away / rd.min < 5.3 and rd.awayMax < 1.3, string.format('%.2f s a minute on the wrong side, longest %.2f s', rd.away / rd.min, rd.awayMax))
end

if arg and arg[0] and arg[0]:find('slowview.lua', 1, true) then
  package.path = './openmw/files/data/?.lua;' .. package.path
  if arg[1] and arg[1] ~= '-' then package.path = arg[1] .. '/?.lua;' .. package.path end
  local dir = arg[1] and arg[1] ~= '-' and (arg[1] .. '/scripts/mp/') or nil
  for p in (arg[3] or 'walk run corners fight stairs companion door'):gmatch('%S+') do
    print(p)
    for _, c in ipairs(M.cases) do
      print(string.format('  %-46s %s', M.name(c), M.line(M.sim(M.with(c, { path = p, dir = dir, stage = tonumber(arg[2]),
        slope = p == 'stairs' and 0.7 or nil, friend = arg[4] == 'friend', physLag = tonumber(arg[5]) })))))
    end
  end
end
return M
