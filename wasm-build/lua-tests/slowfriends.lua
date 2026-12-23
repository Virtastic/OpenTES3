-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-1063: ANOTHER PLAYER SEEN FROM A SLOW COMPUTER OR OVER A SLOW LINE. slowview.lua's body and page, fed as another
-- player's page feeds it: a pose 15 times a second at most and only when something changed (player.lua movementTick), one
-- more when they stop, a jump and a press at once; relayed as it lands, else by the server's next 66 ms step, which knows
-- only the newest (movement.ts); then a socket, which never loses a pose but, when a packet is lost, holds everything
-- behind it for the time it takes to send that packet again, and hands it all over at once.
-- run.lua calls checks(check); `lua5.1 wasm-build/lua-tests/slowfriends.lua [dir of scripts]` prints the table.
local M = {}
local Slow = dofile('./wasm-build/lua-tests/slowview.lua')
M.Slow = Slow

local function rng(seed)
  return function() seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 end
end

-- lag: one way, server to page. loss: of the packets that carry something (the line carries `other` more a second, the
-- NPCs' poses). A lost one comes again after three more have been answered, and the way there and back.
M.nets = {
  { name = 'a good line', lag = 0.03, jitter = 0.01, loss = 0 },
  { name = '250 ms there and back, 3 % lost', lag = 0.125, jitter = 0.02, loss = 0.03 },
  { name = '250 ms each way, 3 % lost', lag = 0.25, jitter = 0.03, loss = 0.03 },
}

-- net; path(t) -> x, y, yaw, run; flags(t) -> the bits above run (nil: 0); sfps: the friend's own page.
-- Returns the feed for slowview's sim, and the log of what was sent.
function M.feed(net, path, flags, sfps, seed)
  local rnd, t, last, lastSend, was, edge = rng(seed or 5), 0, nil, -1, false, 0
  local srvAt, srvPose, relayedAt, tickAt, held = 0, nil, -1, 0, 0
  local queue, log = {}, {}
  local function down(at, p, push)
    local stall = 0
    -- the 20 other packets a second are lost too, and hold ours behind them
    local n = 1 + math.floor((at - (M.lastDown or 0)) * 20)
    for _ = 1, math.min(n, 20) do if rnd() < net.loss then stall = 3 / 35 + 2 * net.lag end end
    M.lastDown = at
    if stall > 0 then held = math.max(held, at + net.lag + stall) end
    local arr = math.max(held, at + net.lag + net.jitter * rnd())
    held = arr
    local e = { arr = arr, x = p.x, y = p.y, z = p.z or 0, yaw = p.yaw, pitch = 0, flags = p.flags, animVel = 1, made = p.t }
    log[#log + 1] = e
    push(e)
  end
  M.lastDown = 0
  return function(untilT, push)
    while t <= untilT do
      local x, y, yaw, run, z = path(t)
      local f = (run and 1 or 0) + (flags and flags(t) or 0)
      local p = { t = t, x = x, y = y, z = z, yaw = yaw, flags = f }
      local e = math.floor(f / 4) % 4 -- jump, use
      local send = e > edge
      edge = e
      if not send and t - lastSend >= 1 / 15 then
        local moving = last == nil or (x - last.x) ^ 2 + (y - last.y) ^ 2 + ((z or 0) - (last.z or 0)) ^ 2 > 0.25
          or math.abs(yaw - last.yaw) > 0.005 or f ~= last.flags
        send = moving or was
        was = moving
      end
      if send then last, lastSend = p, t; queue[#queue + 1] = { at = t + 0.03 + 0.005 * rnd(), p = p } end
      while queue[1] and queue[1].at <= t do
        local q = table.remove(queue, 1)
        srvPose, srvAt = q.p, q.at
        if q.p.flags % 16 >= 4 or q.at - relayedAt >= 0.05 then relayedAt = q.at; down(q.at, q.p, push); srvPose = nil end
      end
      if t >= tickAt then tickAt = tickAt + 0.066; if srvPose then down(t, srvPose, push); srvPose = nil end end
      t = t + 1 / (sfps or 60)
    end
  end, log
end

-- The simulator's stream of an NPC over the same line: 20 a second, each with the time it was made.
function M.npc(net, path, seed)
  local rnd, t, held = rng(seed or 7), 0, 0
  return function(untilT, push)
    while t <= untilT do
      local x, y, yaw, run = path(t)
      if rnd() < net.loss then held = math.max(held, t + 3 / 35 + 3 * net.lag) end
      held = math.max(held, t + net.lag + net.jitter * rnd())
      push({ arr = held, x = x, y = y, z = 0, yaw = yaw, pitch = 0, flags = run and 1 or 0, animVel = 1, st = math.floor(t * 1000 + 0.5) % 65536 })
      t = t + 0.05 + 0.006 * (rnd() - 0.5)
    end
  end
end

-- THE LAST WORD: twenty seconds of a friend's life at random (walk, run, turn, sneak, draw, jump, strike, a door), then
-- ten of rest. Returns what is wrong with their copy at the end ('' when it stands as they do), and jumps and blows, shown
-- and made. FC: framecost.lua, the real puppet.lua on a body that turns, sneaks and draws.
function M.lastWord(FC, net, fps, seed)
  local function r(n) M.seed = (M.seed * 16807) % 2147483647; return M.seed % n end
  M.seed = seed * 7919 + 11
  local life, x, y, yaw, bits, mode, till, jumpAt, useTill, wasUse = {}, 0, 0, 0, 0, 'stand', 0, -10, -1, false
  local END, n = 60 * 24, { jumps = 0, blows = 0, jumped = 0, struck = 0 }
  for i = 0, END do
    local t = i / 60
    if t >= 20 then mode, useTill = 'stand', -1
    elseif t >= till then
      till = t + 0.15 + r(200) / 100
      mode = ({ 'stand', 'walk', 'run', 'turn', 'walk' })[1 + r(5)]
      if r(3) == 0 then yaw = r(628) / 100 end
      if r(4) == 0 then bits = ({ 0, 2, 16, 18, 32 })[1 + r(5)] end
      if r(6) == 0 and i - jumpAt > 6 then jumpAt = i; n.jumped = n.jumped + 1 end
      if r(4) == 0 and bits >= 16 and bits < 32 then useTill = t + 0.1 + r(80) / 100 end
      if r(25) == 0 then x = x + 3000 end
    end
    local v = (mode == 'run' and 300 or mode == 'walk' and 150 or 0) / 60
    if mode == 'turn' then yaw = yaw + 0.05 end
    x, y = x + math.sin(yaw) * v, y + math.cos(yaw) * v
    if t < useTill and not wasUse then n.struck = n.struck + 1 end
    wasUse = t < useTill
    life[i] = { x, y, yaw, mode == 'run', bits + (i - jumpAt < 3 and 4 or 0) + (wasUse and 8 or 0) }
  end
  local function at(t) return life[math.min(END, math.floor(t * 60 + 0.5))] end
  local feed = M.feed(net, function(t) local p = at(t); return p[1], p[2], p[3], p[4] end, function(t) return at(t)[5] end, nil, seed * 13)
  local inbox, t0, B = {}, nil, nil
  local run = FC.run({ init = { playerId = 7 }, frames = 30 * fps, dt = function(f) return (0.7 + 0.6 * ((f * 7919) % 100) / 100) / fps end,
    script = function(_, now, api)
      t0, B = t0 or now, api.body
      feed(now - t0, function(e) inbox[#inbox + 1] = e end)
      while inbox[1] and inbox[1].arr <= now - t0 do local e = table.remove(inbox, 1); e.t = now; api.tell('MP_Pose', e) end
    end })
  if not run.ok then return tostring(run.err), n end
  for _, l in ipairs(run.log) do
    if l:find('jump', 1, true) then n.jumps = n.jumps + 1 end
    if l:find('Weapon Swish', 1, true) then n.blows = n.blows + 1 end
  end
  local L, wrong = life[END], {}
  local off = math.sqrt((B.x - L[1]) ^ 2 + (B.y - L[2]) ^ 2)
  if off > 24 then wrong[#wrong + 1] = string.format('%.0f u off', off) end -- 24: from here on a copy walks (STEER_START)
  if math.abs((B.yaw - L[3] + math.pi) % (2 * math.pi) - math.pi) > 0.03 then wrong[#wrong + 1] = 'looks elsewhere' end
  if (B.sneak == true) ~= (L[5] % 4 >= 2) then wrong[#wrong + 1] = 'sneak ' .. tostring(B.sneak) end
  if B.stance ~= math.floor(L[5] / 16) then wrong[#wrong + 1] = 'hands ' .. B.stance end
  if B.run then wrong[#wrong + 1] = 'runs' end
  return table.concat(wrong, ', '), n
end

M.walks = { 'walk', 'run', 'corners', 'stairs', 'companion' }
function M.go(net, fps, path, more)
  local o = { path = path, friend = true, fps = fps, jitter = 0.3 }
  for k, v in pairs(more or {}) do o[k] = v end
  local p = Slow.paths[path] or path
  o.feed = o.feed or M.feed(net, p, o.flags, o.sfps, o.netSeed)
  return Slow.sim(o)
end

function M.checks(check)
  local FC = dofile('./wasm-build/lua-tests/framecost.lua')
  local quiet = print
  print('OT3-1063 finding 1915: a friend who runs fast, over a line that holds and then gives everything at once')
  -- n runs of two minutes: teleports and the way walked back, a minute; how far off half of the time.
  local function runs(speed, net, fps, n)
    local wasRun = Slow.RUN
    Slow.RUN = speed
    local r = { snaps = 0, back = 0, p50 = 0 }
    print = function() end
    for seed = 1, n do
      local o = Slow.sim({ path = 'run', friend = true, fps = fps, jitter = 0.3, secs = 120, seed = seed,
        feed = M.feed(net, Slow.paths.run, nil, nil, seed * 13) })
      r.snaps, r.back, r.p50 = r.snaps + o.snapN / n / 2, r.back + o.back / n / 2, r.p50 + o.p50 / n
    end
    print = quiet
    Slow.RUN = wasRun
    return r, string.format('%.1f teleports, %.0f u back a minute; off by %.0f u', r.snaps, r.back, r.p50)
  end
  -- Before: 19.3, 6.3, 23.1 and 22.8 teleports a minute (8 runs), and 542, 134, 795 and 341 u back.
  for _, c in ipairs({ { 450, 15, 330 }, { 450, 60, 100 }, { 600, 15, 430 }, { 600, 60, 160 } }) do
    local r, line = runs(c[1], M.nets[3], c[2], 3)
    check(string.format('1915: a friend at %d u/s over a bad line, seen at %d fps, runs on and is not teleported', c[1], c[2]), r.snaps <= 0.5 and r.back < c[3], line)
  end
  do
    local r, line = runs(300, M.nets[2], 15, 2)
    check('1915: control: at a common pace over a common line, as before', r.snaps == 0 and r.p50 < 160, line)
  end
  do -- an NPC's copy is not a friend's: it is fetched as before (the sandbox check in run.lua found this one, not the checks above)
    local wasRun = Slow.RUN
    Slow.RUN = 450
    print = function() end
    local r = Slow.sim({ path = 'run', fps = 15, jitter = 0.3, secs = 120, seed = 1, feed = M.feed(M.nets[3], Slow.paths.run, nil, nil, 13) })
    print = quiet
    Slow.RUN = wasRun
    check('1915: control: the copy of an NPC as fast, over the same line, is put in place as before', (r.snaps.distance or 0) > 10, tostring(r.snaps.distance))
  end
  -- What is a teleport stays one: a door inside the cell, a respawn. And who is left behind for good is fetched.
  local function step(way, more)
    local last, at0, at1 = nil, nil, nil
    local path = function(t) return 0, t < 5 and 0 or way, 0, false end
    local wasRun = Slow.RUN
    Slow.RUN = 450
    local r = Slow.sim({ path = path, friend = true, fps = 30, secs = 9, feed = M.feed(M.nets[1], path), each = function(at, _, y)
      if at > 5 and not at1 and math.abs(y - way) < 24 then at1 = at end
      last = y
    end })
    Slow.RUN = wasRun
    return (at1 or 99) - 5, r.snaps.distance or 0
  end
  for _, way in ipairs({ 300, 390, 2000 }) do
    local took, n = step(way)
    check(string.format('1915: control: a door %d u away is a teleport, for a fast friend too', way), n == 1 and took < 0.5, string.format('%.2f s, %d', took, n))
  end

  -- A door taken while the watcher's own page pauses for a second (3.0 to 4.0 s) or just after it, when the placement of the
  -- pause may hold the next one back: the body gets there by a teleport and never runs the way (finding 1407's case).
  -- Returns the longest time any of the doors took from when it could be seen, and how many bodies were on the way between.
  function M.doors(way, dir)
    local worst, between = 0, 0
    local wasRun = Slow.RUN
    Slow.RUN = 450
    for i = 0, 24 do
      local door = 2.6 + i * 0.1
      local path = function(t) return t < door and 0 or way, 450 * math.min(t, door), 0, t < door end
      local seen, there = math.max(door, door > 2.9 and door < 4 and 4 or 0), nil
      Slow.sim({ path = path, friend = true, fps = 30, secs = 9, long = 1, longEvery = 100, dir = dir, feed = M.feed(M.nets[1], path), each = function(at, x)
        if x > 40 and x < way - 40 then between = between + 1 end
        if at > door and not there and math.abs(x - way) < 24 then there = at end
      end })
      worst = math.max(worst, (there or 99) - seen)
    end
    Slow.RUN = wasRun
    return worst, between
  end
  for _, way in ipairs({ 300, 390 }) do
    local worst, between = M.doors(way)
    check(string.format('1915: control: a door %d u away, taken in or after a pause of the page, is a teleport', way), worst < 1.3 and between == 0,
      string.format('%.2f s at worst, %d pictures on the way', worst, between))
  end

  print('OT3-1063 finding 1917: an NPC that stops, or whose line held: carried past the last place it was told')
  -- Four runs of two minutes: way walked back and teleports a minute, how far off at worst (p95).
  local function npcs(path, net, fps)
    local r = { back = 0, snaps = 0, p95 = 0 }
    print = function() end
    for seed = 1, 4 do
      local o = Slow.sim({ path = path, fps = fps, jitter = 0.3, secs = 120, feed = M.npc(net, Slow.paths[path], seed * 7) })
      r.back, r.snaps, r.p95 = r.back + o.back / 8, r.snaps + o.snapN / 8, r.p95 + o.p95 / 4
    end
    print = quiet
    return r, string.format('%.0f u back, %.2f teleports a minute; p95 %.0f u off', r.back, r.snaps, r.p95)
  end
  -- Before: 42, 142 and 81 u back; what they may be off by is what they were, and a tenth.
  for _, c in ipairs({ { 'walk', 1, 26, 35 }, { 'run', 1, 105, 76 }, { 'walk', 2, 62, 86 } }) do
    local r, line = npcs(c[1], M.nets[c[2]], 15)
    check(string.format('1917: an NPC, %s, %s, at 15 fps: hardly past its place and back', c[1], M.nets[c[2]].name), r.back < c[3] and r.p95 <= c[4], line)
  end
  for _, path in ipairs({ 'walk', 'corners' }) do -- before: 0.12 and 0.38 teleports a minute, up to 313 u
    local r, line = npcs(path, M.nets[3], 60)
    check(string.format('1917: an NPC, %s, over a bad line at 60 fps is never thrown ahead and fetched back', path), r.snaps == 0 and r.back < 10, line)
  end

  print('OT3-1063: the last word of a movement: how a friend\'s copy stands once they stand')
  for _, c in ipairs({ { 1, 15 }, { 2, 15 }, { 3, 15 }, { 3, 3 } }) do
    local wrong, sum = {}, { jumps = 0, jumped = 0, blows = 0, struck = 0 }
    for seed = 1, 10 do
      local w, n = M.lastWord(FC, M.nets[c[1]], c[2], seed)
      if w ~= '' then wrong[#wrong + 1] = seed .. ': ' .. w end
      for k, v in pairs(n) do sum[k] = sum[k] + v end
    end
    check(string.format('last word: %s, seen at %d fps: ten copies stand where and as their friends do', M.nets[c[1]].name, c[2]), #wrong == 0, table.concat(wrong, '; '))
    check('last word: ...no jump or blow is shown twice, and nearly all are shown',
      sum.jumps <= sum.jumped and sum.blows <= sum.struck and sum.jumps >= sum.jumped * 0.85 and sum.blows >= sum.struck * 0.85,
      string.format('jumps %d of %d, blows %d of %d', sum.jumps, sum.jumped, sum.blows, sum.struck))
  end

  print('OT3-1063 finding 1916: an arm that stays raised')
  -- o: what happens to the friend, by frame; gear(f): the kind of weapon in the hand. Returns the groups still held at the end.
  local blows = 0 -- shown in the last of these lives
  local function held(script, gear)
    local hold, frame = {}, 0
    local r = FC.run({ init = { playerId = 7 }, placeOnly = true, frames = 240, script = function(f, now, api)
      frame = f
      if f == 1 then
        local anim, T = package.loaded['openmw.animation'], package.loaded['openmw.types']
        anim.playBlended = function(_, g, opts) hold[g] = opts.autoDisable == false or nil end
        anim.cancel = function(_, g) hold[g] = nil end
        rawset(T, 'Weapon', { TYPE = { MarksmanBow = 9, LongBladeOneHand = 1 }, objectIsInstance = function() return true end, record = function(w) return w end })
        rawset(T.Actor, 'getEquipment', function() return { type = gear and gear(frame) or 1 } end)
        api.pose(0, 0, 0, 0, 16)
      end
      script(f, api)
    end })
    local names = {}
    blows = 0
    for _, l in ipairs(r.log) do if l:find('Weapon Swish', 1, true) then blows = blows + 1 end end
    for g in pairs(hold) do names[#names + 1] = g end
    return r.ok and table.concat(names, ' ') or tostring(r.err)
  end
  local function press(f, api) if f == 60 then api.pose(0, 0, 0, 0, 24) end end
  local function release(at, flags) return function(f, api) if f == at then api.pose(0, 0, 0, 0, flags or 16) end end end
  local function all(...) local t = { ... }; return function(f, api) for _, g in ipairs(t) do g(f, api) end end end
  check('1916: control: held is held', held(press) == 'weapononehand', held(press))
  check('1916: control: a blow leaves nothing raised', held(all(press, release(90))) == '', held(all(press, release(90))))
  local magic = all(press, function(f, api) if f == 80 then api.pose(0, 0, 0, 0, 32 + 8) end end, release(120, 32))
  check('1916: magic readied while the sword is raised, then let go: the arm comes down', held(magic) == '', held(magic))
  local swap = function() return held(all(press, release(120)), function(f) return f < 90 and 9 or 1 end) end
  check('1916: a drawn bow changed for a sword, then let go: the bow arm comes down', swap() == '', swap())
  -- A friend falls by their bar (dead, and nothing is said to the script); an NPC's copy is told.
  local fell = all(press, function(f, api)
    if f == 80 then api.body.dead = true end
    if f == 150 then api.body.dead = false; api.tell('MP_Revive', {}) end
  end)
  check('1916: a friend killed with the sword raised, up again: the arm is down', held(fell) == '', held(fell))
  local told = all(press, function(f, api)
    if f == 80 then api.tell('MP_Kill', {}); api.body.dead = true end
    if f == 90 then api.pose(0, 0, 0, 0, 16) end -- the release comes while it lies
  end)
  check('1916: ...and a copy that was told so', held(told) == '', held(told))
  -- The simulator goes away, or hands the actor over, in the middle of a wind-up: from then on the body is its own.
  for _, degraded in ipairs({ true, false }) do
    local left = all(press, function(f, api) if f == 80 then api.tell('MP_Detach', { degraded = degraded }) end end)
    check('1916: let go of with the arm up (' .. (degraded and 'the simulator is away' or 'handed over') .. '): the arm comes down', held(left) == '', held(left))
  end
  -- Out of view with the arm up, and in view again when the blow is long over: nobody strikes now.
  local away = all(press, function(f, api)
    if f == 80 then api.engine.onInactive() end
    if f == 140 then api.engine.onActive(); api.pose(0, 0, 0, 0, 16) end
  end)
  local arm = held(away)
  check('1916: gone from view with the arm up and back: the arm is down and no blow is shown', arm == '' and blows == 0, arm .. ' ' .. blows)
  local back = held(all(press, function(f, api)
    if f == 80 then api.tell('MP_Detach', { degraded = true }) end
    if f == 140 then api.pose(0, 0, 0, 0, 16, { actorKey = 'o:one' }) end
  end))
  check('1916: ...and so for one the simulator takes up again', back == '' and blows == 0, back .. ' ' .. blows)
end

if arg and arg[0] and arg[0]:find('slowfriends') then
  package.path = './openmw/files/data/?.lua;' .. package.path
  for _, path in ipairs(M.walks) do
    print(path)
    for _, net in ipairs(M.nets) do
      for _, fps in ipairs({ 15, 60 }) do
        print(string.format('  %-34s %2d fps  %s', net.name, fps, Slow.line(M.go(net, fps, path, { dir = arg[1], secs = 120 }))))
      end
    end
  end
end

return M
