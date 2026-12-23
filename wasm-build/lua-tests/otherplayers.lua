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
      .. note .. '\n' .. choose .. '\n' .. piece(src, 'function kit.isNear(') .. '\nreturn kit')(puppets, last, { titles = friends }, party,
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
  end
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
end

return M
