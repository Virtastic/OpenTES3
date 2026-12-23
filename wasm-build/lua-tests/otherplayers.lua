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
end

return M
