-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-1063 findings 1910 and up: HOW ANOTHER PLAYER LOOKS ON THIS SCREEN. The real puppet.lua on framecost.lua's body,
-- and the real pieces of global.lua that hand it its poses. run.lua calls checks(check).
local M = {}
local G = './openmw/files/data/scripts/mp/global.lua'

local function read(path) local f = io.open(path); local s = f:read('*a'); f:close(); return s end
-- The function that starts with `head`, up to its closing `end` in the first column.
local function piece(src, head)
  local a = src:find(head, 1, true)
  return a and src:sub(a, select(2, src:find('\nend\n', a, true))) or nil
end
M.read, M.piece = read, piece
local run = loadstring or load

local FC = dofile('./wasm-build/lua-tests/framecost.lua')
local function near(a, b) return math.abs((a - b + math.pi) % (2 * math.pi) - math.pi) < 0.05 end

function M.checks(check)
  print('OT3-1063 1910: another player who stands still when they come into view stands as they stand')
  -- A body put up after the last pose of its player: the player stands still, so no further pose comes. `long`: the
  -- frames that follow are this long (a place that is still loading).
  local function arrive(flags, long)
    local seen
    local r = FC.run({ init = { playerId = 7 }, placeOnly = true, frames = 60, dt = function() return long or 1 / 30 end,
      script = function(f, now, api)
        seen = api.body
        if f == 2 then api.engine.onActive() end
        if f == 3 then api.pose(0, 0, 0, 2.0, flags, { pitch = 0.3 }) end
      end })
    return r, seen
  end
  for _, c in ipairs({ { 1 / 30, 'in ordinary frames' }, { 1.4, 'while the place still loads (1.4 s a frame)' } }) do
    local r, b = arrive(16 + 2, c[1])
    check('1910: they face where they face, ' .. c[2], r.ok and near(b.yaw, 2.0), tostring(r.err or b.yaw))
    check('1910: ...with the weapon in their hand, ' .. c[2], b.stance == 1, tostring(b.stance))
    check('1910: ...sneaking, ' .. c[2], b.sneak == true)
    check('1910: ...looking where they look, ' .. c[2], math.abs(b.pitch - 0.3) < 0.05, tostring(b.pitch))
  end
  do
    local b
    local r = FC.run({ frames = 60, dt = function() return 1.4 end, script = function(f, _, api)
      b = api.body
      if f == 3 then api.pose(0, 0, 0, 0, 16) end
    end })
    check('1910: ...and a guard who drew meanwhile has the weapon out too', r.ok and b.stance == 1, tostring(r.err or b.stance))
  end
  do -- the body asks once it is in the scene, and the pose it missed is handed to it
    local asked
    local r = FC.run({ init = { playerId = 7 }, frames = 6, script = function(f, _, api) if f == 2 then api.engine.onActive() end end })
    for _, l in ipairs(r.log) do asked = asked or l:find('event mpPoseAsk', 1, true) ~= nil end
    check('1910: a player\'s body that comes into the scene asks for the pose it missed', asked == true)
    r = FC.run({ frames = 6, script = function(f, _, api) if f == 2 then api.engine.onActive() end end })
    asked = nil
    for _, l in ipairs(r.log) do asked = asked or l:find('event mpPoseAsk', 1, true) ~= nil end
    check('1910: ...a townsperson\'s does not (the simulator streams them)', not asked)
  end
  local src = read(G)
  local spawn = src:match('local function spawnPuppet%(id, pose%)(.-)\nend\n') or ''
  check('1910: a body is put up facing where its player faces, on a page only',
    spawn:find('not mp.isSystem() and (pose.yaw or lastPose[id] and lastPose[id].yaw)', 1, true) ~= nil
      and spawn:find('{ rotation = util.transform.rotateZ(yaw) }', 1, true) ~= nil)
  local note, answer = piece(src, 'function kit.notePose('), piece(src, 'function kit.answerPose(')
  check('1910: global.lua keeps the whole pose and answers', note ~= nil and answer ~= nil)
  if note and answer then
    local last, flags, sent, body = {}, {}, {}, { isValid = function() return true end }
    local kit = run('local lastPose, lastFlags, puppets, core, sent = ...\nlocal kit = { sendPose = function(o, e, known) sent[#sent + 1] = { o = o, e = e, known = known } end }\n'
      .. note .. '\n' .. answer .. '\nreturn kit')(last, flags, { [7] = { obj = body, tier = 1 } }, { getRealTime = function() return 50 end }, sent)
    kit.notePose(7, { x = 1, y = 2, z = 3, yaw = 2.0, pitch = 0.3, flags = 2 + 4 + 8 + 16 + 64 })
    kit.notePose(7, { x = 5, y = 6, z = 7 }) -- the relay of a cell change names the place alone
    kit.answerPose({ id = 7, obj = body })
    local e = sent[1] and sent[1].e or {}
    check('1910: ...with the place, the heading, the look and the posture they had last, and no blow or jump of then',
      #sent == 1 and sent[1].known == true and e.x == 5 and e.z == 7 and e.yaw == 2.0 and e.pitch == 0.3 and e.flags == 18 and e.t == 50 and e.tier == 1
        and flags[7] == 18, #sent .. ' ' .. tostring(e.flags))
    kit.answerPose({ id = 7, obj = {} })
    kit.answerPose({ id = 8, obj = body })
    check('1910: ...to the body that stands for them, and to no other', #sent == 1)
    last[7] = nil
    kit.notePose(7, { x = 5, y = 6, z = 7 })
    kit.answerPose({ id = 7, obj = body })
    check('1910: ...nothing while only their place is known', #sent == 1)
  end

  print('OT3-1063 1911: in a crowd, who is not walked still turns, sneaks and draws, and your own people are walked first')
  for _, c in ipairs({ { 1, 'past the twelfth in a square' }, { 2, 'far off' } }) do
    local b
    local r = FC.run({ init = { playerId = 7 }, placeOnly = true, frames = 150, script = function(f, _, api)
      b = api.body
      if f == 2 or f == 4 then api.pose(0, 0, 0, 0, 0, { tier = c[1] }) end
      if f == 60 then api.pose(0, 0, 0, 2.0, 16 + 2, { tier = c[1], pitch = 0.3 }) end
    end })
    check('1911: somebody ' .. c[2] .. ' who turns round is seen to', r.ok and near(b.yaw, 2.0), tostring(r.err or b.yaw))
    check('1911: ...draws their sword and sneaks', b.stance == 1 and b.sneak == true, tostring(b.stance) .. ' ' .. tostring(b.sneak))
  end
  local choose = src:find('function kit.chooseNear(', 1, true) and piece(src, 'function kit.chooseNear(')
  check('1911: global.lua chooses who is walked from everybody there', choose ~= nil)
  if choose then
    local puppets, last, party, friends = {}, {}, {}, {}
    local clock = 0
    local kit = run('local puppets, lastPose, plateState, partyOf, core = ...\nlocal kit = { near = { at = -1, set = {}, list = {}, key = {}, n = 0, cap = 0 } }\n'
      .. "local require = function() return { inParty = function(id) return partyOf[id] == true end } end\n"
      .. note .. '\n' .. choose .. '\n' .. piece(src, 'function kit.isNear(') .. '\n' .. (piece(src, 'function kit.walkR2(') or '') .. '\nreturn kit')(puppets, last, { titles = friends }, party,
      { getRealTime = function() return clock end })
    -- Everybody in `ids` takes a step, the others stand (the server says nothing of who stands).
    local function step(at, ids, dy) clock = at; for _, id in ipairs(ids) do kit.notePose(id, { x = last[id].x, y = (last[id].y or 0) + (dy or 0.01), z = 0, yaw = 0, flags = 0 }) end end
    local all = {}
    for id = 1, 20 do all[id] = id end
    local me = { x = 0, y = 0, z = 0 }
    for id = 1, 20 do puppets[id] = {}; last[id] = { x = id * 50, y = 0, z = 0 } end
    local function who() local o = {}; for id = 1, 30 do if kit.near.set[id] then o[#o + 1] = id end end return table.concat(o, ' ') end
    step(0, all)
    kit.chooseNear(0, me, 12, 8192 ^ 2)
    check('1911: with strangers only, the twelve nearest', who() == '1 2 3 4 5 6 7 8 9 10 11 12', who())
    party[19], friends[20] = true, { friend = true }
    step(1, all)
    kit.chooseNear(1, me, 12, 8192 ^ 2)
    check('1911: a party member and a friend behind them are among the twelve', who() == '1 2 3 4 5 6 7 8 9 10 19 20', who())
    step(2, all)
    kit.chooseNear(2, me, 1, 8192 ^ 2)
    check('1911: ...the party before the friend', who() == '19', who())
    party[19], friends[20] = nil, nil
    step(3, all)
    kit.chooseNear(3, me, 12, 8192 ^ 2)
    last[13].x = 595 -- a step nearer than the twelfth
    step(4, all)
    kit.chooseNear(4, me, 12, 8192 ^ 2)
    check('1911: two at the same distance do not take the place from each other in turns', who() == '1 2 3 4 5 6 7 8 9 10 11 12', who())
    last[13].x = 400
    step(5, all)
    kit.chooseNear(5, me, 12, 8192 ^ 2)
    check('1911: ...one who comes clearly nearer does', kit.near.set[13] == true and not kit.near.set[12], who())
    last[1].x = 9000
    step(6, all)
    kit.chooseNear(6, me, 30, 8192 ^ 2)
    check('1911: nobody past the mid radius', not kit.near.set[1] and kit.near.set[20] == true, who())
    last[1].x = 50
    kit.chooseNear(6.1, me, 30, 8192 ^ 2)
    check('1911: chosen four times a second at most', not kit.near.set[1])
    -- Finding 1911, review: a place is for walking, and who stands needs none. In a square nearly everybody stands.
    kit.near.set, kit.near.at = {}, -1
    for t = 10, 20, 0.2 do step(t, { 18 }, 5); kit.chooseNear(t, me, 12, 8192 ^ 2) end
    check('1911: the only one who walks through a crowd that stands is walked, not moved in steps', kit.isNear(18, 900 ^ 2, 8192 ^ 2) == true, who())
    step(20.1, { 3 }, 5)
    check('1911: ...and who sets off then takes a free place at once', kit.isNear(3, 150 ^ 2, 8192 ^ 2) == true, who())
    -- OT3-3660: past the mid radius the party is walked too, as far as the page draws, on a place nobody nearer needs.
    local t = 100
    local function far(x, view, cap)
      t = t + 1
      party[19], last[19].x, last[18].x = true, x, x
      kit.partyR2, kit.near.set, kit.near.at = view and view ^ 2, {}, -1
      step(t, all, 5)
      kit.chooseNear(t, me, cap or 30, 8192 ^ 2)
      return kit.near.set[19] == true, kit.near.set[18] == true
    end
    local mate, other = far(9000, 12288)
    check('3660: a party member at 9,000 units is walked, a stranger there is not', mate and not other, who())
    check('3660: ...not past what this page draws', not far(12400, 12288))
    check('3660: ...nor where it draws no farther than the mid radius (low)', not far(9000, 8192))
    check('3660: ...nor while the server does not say that the poses come', not far(9000, nil))
    check('3660: ...and takes no place from anybody nearer', not far(9000, 12288, 18) and kit.near.set[17] == true and kit.near.set[20] == true, who())
    kit.near.set, kit.near.at = { [19] = true }, -1
    kit.chooseNear(t, me, 18, 8192 ^ 2)
    check('3660: ...not even once they had it', not kit.near.set[19], who())
    last[19].moved = -10
    kit.near.set, kit.near.at = {}, -1
    kit.chooseNear(t, me, 30, 8192 ^ 2)
    check('3660: one who sets off out there takes a free place at once', kit.isNear(19, 9000 ^ 2, 8192 ^ 2) == true and not kit.isNear(18, 9000 ^ 2, 8192 ^ 2), who())
  end
  check('3660: the page asks for it only when the server says so',
    src:find("kit.partyR2 = tiered and f.lodPartyMid == true and kit.viewR2 or nil", 1, true) ~= nil)
  print('OT3-1063 1913: what is sent of how a player stands')
  local psrc = read('./openmw/files/data/scripts/mp/player.lua')
  local turned = piece(read('./openmw/files/data/scripts/mp/shared.lua'), 'function shared.poseChanged(')
  check('1913: there is one question for "has my pose changed"', turned ~= nil)
  if turned then
    local changed = run('local shared = {}\n' .. turned .. '\nreturn shared.poseChanged')()
    local was = { x = 0, y = 0, z = 0, yaw = 1, pitch = 0, flags = 16 }
    local function with(k, v) local p = {}; for a, b in pairs(was) do p[a] = b end; p[k] = v; return p end
    check('1913: standing as before: nothing to send', changed(with('x', 0.3), was) == false)
    check('1913: a step, a turn, a drawn weapon: sent', changed(with('y', 1), was) and changed(with('yaw', 1.1), was) and changed(with('flags', 0), was))
    local function yes() return true end
    check('1913: the bow raised without a step or a turn: sent', changed(with('pitch', -0.4), was, yes) == true)
    check('1913: ...not by less than two steps of the wire', changed(with('pitch', -0.02), was, yes) == false)
    check('1913: ...looking up and down without a bow: not sent, as before', changed(with('pitch', -0.4), was, function() return false end) == false)
    check('1913: the first pose is always sent', changed(was, nil) == true)
  end
  check('1913: player.lua asks it', psrc:find('shared.poseChanged(', 1, true) ~= nil)
  local aims = piece(read('./openmw/files/data/scripts/mp/shared.lua'), 'function shared.aimsAlongLook(')
  check('1913: player.lua asks whether a bow is up', aims ~= nil and psrc:find('shared.aimsAlongLook(types, self)', 1, true) ~= nil)
  if aims then
    local f = run('local shared = {}\n' .. aims .. '\nreturn shared.aimsAlongLook')()
    local function ask(stance, kind)
      return f({ Actor = { STANCE = { Weapon = 1 }, EQUIPMENT_SLOT = { CarriedRight = 16 }, getStance = function() return stance end,
          getEquipment = function(_, slot) return slot == 16 and kind and { kind = kind } or nil end },
        Weapon = { TYPE = { MarksmanBow = 9, MarksmanCrossbow = 10, MarksmanThrown = 11 },
          objectIsInstance = function(o) return o.kind ~= 'torch' end, record = function(o) return { type = o.kind } end } }, {})
    end
    check('1913: ...a bow, a crossbow, a throwing star, drawn', ask(1, 9) and ask(1, 10) and ask(1, 11))
    check('1913: ...not put away, not a sword, not empty hands, not another thing', not ask(0, 9) and not ask(1, 2) and not ask(1, nil) and not ask(1, 'torch'))
  end
  local leaves = piece(read('./openmw/files/data/scripts/mp/shared.lua'), 'function shared.leavesGround(')
  check('1913: a jump is said when it is one', leaves ~= nil and psrc:find('shared.leavesGround(types, self, mp)', 1, true) ~= nil)
  if leaves then
    local f = run('local shared = {}\n' .. leaves .. '\nreturn shared.leavesGround')()
    local function ask(ground, swims, speed)
      return f({ Actor = { isOnGround = function() return ground end, isSwimming = function() return swims end } }, {}, { jumpSpeed = function() return speed end })
    end
    check('1913: ...on the ground, and in the water as before', ask(true, false, 400) and ask(false, true, 400))
    check('1913: ...not in the air, nor with more than one can carry', not ask(false, false, 400) and not ask(true, false, 0))
    check('1913: ...an engine that does not say how high: as before', ask(true, false, nil) == true)
  end

  print('OT3-1063 1912: a page with time to spare walks more people than the twelve')
  local room = piece(src, 'function kit.nearRoom(')
  check('1912: global.lua asks how much room there is', room ~= nil)
  if room then
    local kit = run('local kit = { near = {} }\n' .. room .. '\nreturn kit')()
    local now, downs, last = 0, 0, 12
    local function fresh() kit.near, now, downs, last = {}, 0, 0, 12 end
    -- `secs` of frames of `ms` (a number, or a function of how many are walked), `wanted` people in reach; every `each`
    -- frames one of `long` ms. Counts how often somebody is stopped again.
    local function play(secs, ms, wanted, long, each)
      local till, i = now + secs, 0
      kit.near.wanted = wanted
      while now < till do
        i = i + 1
        now = now + ((long and i % each == 0) and long or type(ms) == 'function' and ms(last) or ms) / 1000
        if not kit.quiet then kit.near.at = now end -- a batch came, and who is walked was chosen
        local cap = kit.nearRoom(now, 12, 40)
        if cap < last then downs = downs + 1 end
        last = cap
      end
      return last
    end
    check('1912: nobody more than there are', play(10, 16.7, 12) == 12)
    local five, more = play(5, 16.7, 20), play(10, 16.7, 20)
    check('1912: twenty people on a page that holds 60 frames a second: all of them within seconds', five > 14 and more == 20, five .. ' ' .. more)
    check('1912: ...a long frame now and then takes nobody away', play(10, 16.7, 20, 250, 60) == 20)
    check('1912: ...frames that take longer do, within two seconds', play(2.2, 24, 50) < more)
    check('1912: ...down to the twelve, never below', play(20, 40, 50) == 12)
    check('1912: ...and it is not tried again for a while', play(3, 16.7, 50) == 12)
    fresh()
    check('1912: a page with room for all goes up to the server\'s number', play(60, 16.7, 60) == 40)
    check('1912: when half of them have gone, their places are kept a few seconds, they may only have stopped', play(6, 16.7, 20) == 40)
    check('1912: ...and then no longer', play(7, 16.7, 20) == 20)
    play(30, 16.7, 60)
    kit.quiet = true
    check('1912: ...and none when nobody moves any more', play(6, 16.7, 60) == 12)
    kit.quiet = nil
    check('1912: ...the next crowd starts at the twelve', play(0.9, 16.7, 60) <= 14)
    -- Pages with room for some: `at` walked and no more, and what the frames take with more. How often does somebody stop?
    for _, c in ipairs({ { 20, 24 }, { 20, 19 }, { 14, 30 }, { 30, 21.5 } }) do
      fresh()
      local over = 0
      local final = play(600, function(n) if n > c[1] then over = over + 1; return c[2] end return 16.7 end, 50)
      check(string.format('1912: a page with room for %d and frames of %s ms beyond: ten minutes, somebody stops at most eight times', c[1], c[2]), downs <= 8 and downs >= 1, tostring(downs))
      check('1912: ...it walks those it has room for, or two fewer', final >= c[1] - 2 and final <= c[1] + 2, tostring(final))
      check('1912: ...and runs slower for them less than 25 s in all', over * c[2] / 1000 < 25, string.format('%.0f s', over * c[2] / 1000))
    end
    fresh() -- the frames get long and short again by themselves, whoever is walked: the view turns to the crowd and away
    for _ = 1, 30 do play(12, 16.7, 50); play(8, 26, 50) end
    check('1912: a page whose frames come and go by themselves does not start and stop people with them', downs <= 40, tostring(downs))
    fresh()
    check('1912: a slow page keeps the twelve', play(30, 100, 50) == 12 and downs == 0)
    check('1912: ...one whose frames take a second', play(30, 1000, 50) == 12 and downs == 0)
    fresh()
    check('1912: ...and one that holds 50 frames, not 55', play(60, 20, 50) == 12 and downs == 0)
    fresh()
    kit.near.wanted, kit.near.at = 50, 1e9
    check('1912: a server that does not say, or says 0: the twelve, as before', (function()
      for i = 1, 900 do now = now + 1 / 60; if kit.nearRoom(now, 12, i > 400 and 0 or nil) ~= 12 then return false end end return true end)())
    check('1912: it is asked every frame, on a page only, and its answer is who is walked',
      src:find("tickStep('nearTick', kit.nearTick)", 1, true) ~= nil and src:find('base > 0 and not mp.isSystem() and kit.nearRoom(', 1, true) ~= nil
        and src:find('tiered and (kit.near.room or f.lodNearMaxAvatars or 0) or 0', 1, true) ~= nil)
  end

  print('OT3-1063 1914: another player is dressed in the first picture')
  do
    local tail = spawn:sub(spawn:find('    local worn = pushEquipmentToPuppet(id)', 1, true) or #spawn + 1)
    local put = spawn:find('obj:teleport(cellArg,', 1, true)
    check('1914: a new body is dressed after it was put into the scene, in the same step', #tail > 0 and put ~= nil and put < #spawn - #tail)
    local function go(system, worn, bound)
      local did = {}
      if #tail > 0 then
        run('local id, obj, mp, types, pushEquipmentToPuppet, pushStatsToPuppet = ...\n' .. tail)(7, 'body',
          { isSystem = function() return system end },
          { Actor = bound and { _dress = function(o, s) did.o, did.s = o, s end } or {} },
          function() return worn end, function() did.stats = true end)
      end
      return did
    end
    local d = go(false, { ['0'] = 'helm', [1] = 'cuirass' }, true)
    check('1914: ...in what they wear, each in its place', d.o == 'body' and d.s and d.s[0] == 'helm' and d.s[1] == 'cuirass' and d.s['0'] == nil)
    check('1914: ...not on the simulator, not before their gear is known, not on an engine without it',
      go(true, { [1] = 'x' }, true).o == nil and go(false, nil, true).o == nil and go(false, { [1] = 'x' }, false).stats == true)
    local a = read('./openmw/apps/openmw/mwlua/types/actor.cpp')
    check('1914: the engine has it, and does it as setEquipment does', a:find('actor["_dress"] = [queueEquipment](const GObject& obj', 1, true) ~= nil
      and a:find('actor["setEquipment"] = [queueEquipment](const SelfObject& obj', 1, true) ~= nil)
  end

  print('OT3-3331: an archer who rises or sinks in the air leans the way they aim, not the way they move')
  -- They hold a drawn bow and look a little up (pitch -0.3) while they go `vz` up and `vy` on, 3 s long; then they stand
  -- on the ground. `b.pitch`: what the engine moves the copy along; `b.look`: what it leans the archer by, if not that.
  for _, c in ipairs({ { 'straight up', 0, 150 }, { 'straight down', 0, -150 }, { 'up and on', 100, 100 }, { 'level', 150, 0 } }) do
    local held, look, landed, b
    local r = FC.run({ init = { playerId = 7 }, frames = 300, script = function(f, _, api)
      b = api.body
      local t = math.min(f, 200) / 30
      if f == 90 then held, look = b.pitch, b.look end
      b.levitate = f <= 200 and 5 or 0
      local shown = math.max(0, t - 0.1) -- (this body does not climb: it is put where a copy is, a tenth of a second behind)
      b.y, b.z = c[2] * shown, c[3] * shown
      if f % 2 == 0 then api.pose(0, c[2] * t, c[3] * t, 0, 16, { pitch = -0.3 }) end
    end })
    landed = b.look
    local way = -math.max(-math.rad(89), math.min(math.rad(89), math.atan2(c[3], c[2])))
    check('OT3-3331: ' .. c[1] .. ': the copy is moved along its way as before', r.ok and held ~= nil and math.abs(held - way) < 0.15,
      tostring(r.err or held) .. ' for ' .. way)
    check('OT3-3331: ' .. c[1] .. ': ...and leans by the look of its player', look ~= nil and math.abs(look + 0.3) < 0.01, tostring(look))
    check('OT3-3331: ' .. c[1] .. ': ...on the ground the two are one again', landed == nil and math.abs(b.pitch + 0.3) < 0.05,
      tostring(landed) .. ' ' .. tostring(b.pitch))
  end

  print('OT3-3330: a friend who looks round slowly turns in one movement, and stands once they have stopped')
  -- They stand and turn from frame 60 to 300 of a page at 60 pictures a second, their poses as player.lua sends them (every
  -- 66 ms, a heading that changed by more than 0.005) and the wire carries them (16 bits). `turns` is the engine's turning
  -- step (character.cpp): in it with any turn, out of it 0.05 s after the last one.
  for _, deg in ipairs({ 6, 11, 20, 46 }) do
    local W = 2 * math.pi / 65536
    local drops, jerk, turns, left, last, sent, off, after, hair, b = 0, 0, false, 0
    local r = FC.run({ init = { playerId = 7 }, frames = 460, dt = function() return 1 / 60 end, script = function(f, _, api)
      b = api.body
      local d = last and b.yaw - last or 0 -- what the last picture turned
      last = b.yaw
      left = left - 1 / 60
      if d ~= 0 then turns, left = true, 0.05
      elseif turns and left <= 0 then
        turns = false
        if f > 90 and f < 300 then drops = drops + 1 end
      end
      if f > 90 then jerk = math.max(jerk, math.abs(d)) end
      local yaw = 1 + math.rad(deg) * math.max(0, math.min(f, 300) - 60) / 60
      if f % 4 == 0 and (not sent or math.abs(yaw - sent) > 0.005) then
        sent = yaw
        api.pose(0, 0, 0, math.floor(yaw / W + 0.5) * W, 16)
      end
      if f == 340 then off, after = math.abs(b.yaw - sent), turns; hair = b.yaw + 0.01; b.yaw = hair; last = hair end
    end })
    check(string.format('OT3-3330: %d degrees a second: the copy never drops out of the turning step', deg), r.ok and drops == 0,
      tostring(r.err or drops) .. ' times in 3.5 s')
    check(string.format('OT3-3330: %d degrees a second: ...and turns evenly', deg), jerk < math.max(0.0175, math.rad(deg) / 60 * 2.5),
      string.format('%.2f degrees in one picture', math.deg(jerk)))
    check(string.format('OT3-3330: %d degrees a second: ...to where they look, and stands there', deg), after == false and off ~= nil and off < 0.02,
      tostring(after) .. ' ' .. tostring(off))
    check(string.format('OT3-3330: %d degrees a second: ...and a hair beside it is no turn (s194)', deg), b ~= nil and b.yaw == hair, tostring(b and b.yaw))
  end

  print('OT3-3165: a creature\'s copy sets its feet down when the creature does')
  -- A creature runs straight on at 120 units a second, 0.7 s a stride, with its body in surges; the simulator says 20 times
  -- a second where it is and how much of its stride is over. The copy's legs are played by the engine's rule (character.cpp,
  -- mwmp/stride.hpp strideSpeed): by the stride when the page is told of one, else at the pace the body was ordered. `slide`:
  -- how far the foot on the ground goes to and fro under the body in two strides, the worst of four beginnings.
  local TURN, LONG = 0.7, 120 * 0.7
  local gaits = {
    { 'in waves', function(p) return p + 0.8 * (1 - math.cos(2 * math.pi * p)) / (2 * math.pi) end },
    { 'in leaps', function(p) return math.max(0, p - 0.4) / 0.6 end }, -- it stands for the first 0.4 of each stride
  }
  local function byte(p) return (math.floor((p % 1) * 256) + 0.5) / 256 end
  -- `flag`: the run flag (1 unless said). `quiet(f)`: no pose at this picture; `mute(f)`: one without a word of the stride.
  local function follow(gait, begin, told, flag, quiet, mute)
    local out = { slide = 0, back = 0, walks = 0 }
    local legs, last, lo, hi, from = begin, 0, nil, nil, nil
    out.r = FC.run({ init = { actorKey = 'o:one' }, creature = true, gait = 1, frames = 420, dt = function() return 1 / 60 end, script = function(f, _, api)
      local b, t = api.body, f / 60
      out.b = b
      local went = b.y - last
      last = b.y
      if b.stride and told then -- strideSpeed
        local turn, off = b.strides / 60, b.stride % 1 - legs % 1
        off = off - math.floor(off + 0.5)
        legs = legs + math.max(0.5 * turn, math.min(2 * turn, turn + off))
      else legs = legs + went / LONG end
      if f > 150 and f < 330 then
        if went <= 0 then out.back = out.back + 1 end
        if not b.run then out.walks = out.walks + 1 end
        local slip = b.y - LONG * (math.floor(legs) + gait(legs % 1))
        if not from or f - from >= 84 then lo, hi, from = slip, slip, f end
        lo, hi = math.min(lo, slip), math.max(hi, slip)
        out.slide = math.max(out.slide, hi - lo)
      end
      if f == 320 then out.told, out.ran = b.stride, b.run end
      if f % 3 == 0 and not (quiet and quiet(f)) then
        local s = math.min(t, 5.6) / TURN -- it stops after 8 strides
        api.pose(0, LONG * (math.floor(s) + gait(s % 1)), 0, 0, flag or 1, { st = math.floor(t * 1000 + 0.5) % 65536,
          stride = told and t < 5.6 and not (mute and mute(f)) and 4 + byte(s) or nil })
      end
    end })
    return out
  end
  for _, g in ipairs(gaits) do
    local worst, back, walks, stands, err = 0, 0, 0, true, nil
    for _, begin in ipairs({ 0, 0.25, 0.5, 0.75 }) do
      local o = follow(g[2], begin, true)
      err = err or o.r.err
      worst, back, walks = math.max(worst, o.slide), back + o.back, walks + o.walks
      stands = stands and o.told ~= nil and math.floor(o.told) == 4 and o.b.stride == nil and math.abs(o.b.y - LONG * 8) < 8
    end
    check('OT3-3165: ' .. g[1] .. ': the foot on the ground stays there', err == nil and worst < 12, tostring(err or string.format('%.1f units to and fro', worst)))
    check('OT3-3165: ' .. g[1] .. ': ...the copy never stops or steps back within a stride', back == 0, back .. ' pictures')
    check('OT3-3165: ' .. g[1] .. ': ...it runs all the way, as the creature does', walks == 0, walks .. ' pictures')
    check('OT3-3165: ' .. g[1] .. ': ...and stands where the creature stopped, with nothing left of the stride', stands)
  end
  do -- a run whose flag says walk (it is guessed from the pace), over a line with holes of 0.2 s
    local o = follow(gaits[1][2], 0, true, 0, function(f) return f % 60 > 0 and f % 60 < 12 end)
    check('OT3-3165: a hole in the poses does not change the gait of the copy', o.r.ok and o.walks == 0, tostring(o.r.err or o.walks .. ' pictures at a walk'))
    o = follow(gaits[1][2], 0, true, 0, nil, function(f) return f > 200 end)
    check('OT3-3165: ...and without a word of it for longer the flag says it again', o.r.ok and o.walks > 80 and o.ran == false, tostring(o.r.err or o.walks))
  end
  do
    local o = follow(gaits[1][2], 0, false)
    check('OT3-3165: control: a simulator that says nothing of it: the copy goes along as before', o.r.ok and o.told == nil and math.abs(o.b.y - LONG * 8) < 8,
      tostring(o.r.err or o.b.y))
  end
  do -- what the pose says of it, and when it says nothing
    local I = dofile('./openmw/files/data/scripts/mp/interp.lua')
    local function at(poses, now)
      local i = I.new()
      for _, p in ipairs(poses) do i:push({ t = p[1], x = 0, y = 0, z = 0, yaw = 0, pitch = 0, flags = 0, stride = p[2] }) end
      i.cur = 0
      if not i.stride then return nil end
      return i:stride(now)
    end
    local s, rate = at({ { 1, 4.9 }, { 1.05, 4.0 } }, 1.025)
    check('OT3-3165: between two poses the stride is between the two, over its end as well', s ~= nil and math.abs(s - 4.95) < 1e-6 and math.abs(rate - 2) < 1e-6,
      tostring(s) .. ' ' .. tostring(rate))
    s = at({ { 1, 4.9 }, { 1.05, 4.0 } }, 1.1)
    check('OT3-3165: ...a little past the newest it goes on', s ~= nil and math.abs(s - 4.1) < 1e-6, tostring(s))
    check('OT3-3165: ...none from a walk to a run, over a hole, from a stride begun anew, or when one of the two has none',
      at({ { 1, 0.5 }, { 1.05, 4.6 } }, 1.02) == nil and at({ { 1, 4.1 }, { 1.3, 4.3 } }, 1.1) == nil
      and at({ { 1, 4.6 }, { 1.05, 4.5 } }, 1.02) == nil and at({ { 1, 4.1 }, { 1.05 } }, 1.02) == nil)
    local function held(f, sd, k) if not I.holdGait then return '' end return string.format('%.2f %.2f', I.holdGait(f, sd, k)) end
    check('OT3-3165: a copy that is where it belongs goes on by a hair the way its gait goes', held(0, 0, 4.2) == '0.01 0.00' and held(-0.3, 0, 0.2) == '0.01 0.00'
      and held(0.2, 0, 1.2) == '-0.01 0.00' and held(0, 0.1, 6.2) == '0.00 -0.01' and held(0, 0, 3.2) == '0.00 0.01',
      held(0, 0, 4.2) .. ' / ' .. held(-0.3, 0, 0.2) .. ' / ' .. held(0.2, 0, 1.2) .. ' / ' .. held(0, 0.1, 6.2) .. ' / ' .. held(0, 0, 3.2))
    check('OT3-3165: ...and is left alone on its way', held(1.5, 0.2, 4.2) == '1.50 0.20' and held(-0.8, 0, 1.2) == '-0.80 0.00')
  end
  do -- the simulator: from the body's row into its pose
    local src = read('./openmw/files/data/scripts/mp/actors.lua')
    local pose, body = piece(src, '\nlocal function actorPose(obj, r, into)'), piece(src, '\nfunction actors.readBody(obj)')
    check('OT3-3165: actorPose and readBody are where this test expects them', pose ~= nil and body ~= nil)
    if pose then
      local chunk = run(pose .. '\nreturn actorPose')
      setfenv(chunk, setmetatable({ actors = { creeping = {} }, actualSpeed = function() return 0 end, movedFrom = {}, casting = {},
        types = { Actor = { STANCE = { Weapon = 1, Spell = 2 } } } }, { __index = _G }))
      local row, into = { id = 'x', x = 0, y = 0, z = 0, yaw = 0, pitch = 0, walk = 100, speed = 100, stance = 0, using = false, stride = 4.25 }, {}
      local first = chunk()(nil, row, into).stride
      row.stride = nil
      check('OT3-3165: a pose says where its creature is in its stride, and nothing once it stands', first == 4.25 and chunk()(nil, row, into).stride == nil, tostring(first))
    end
  end
end

return M
