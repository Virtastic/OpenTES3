-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-3487: omw/input/smoothmovement.lua asks the stick before it asks the engine about the player. Every action must
-- answer what OpenMW's own sums give (written out below), and with the stick at rest nothing may be asked of the player.
local M = {}

local function vector2(x, y)
  local v = { x = x, y = y }
  function v:length2() return self.x * self.x + self.y * self.y end
  function v:normalize()
    local len = math.sqrt(self:length2())
    if len == 0 then return vector2(0, 0), 0 end
    return vector2(self.x / len, self.y / len), len
  end
  return setmetatable(v, { __mul = function(a, k) return vector2(a.x * k, a.y * k) end })
end

function M.checks(check)
  print('OT3-3487 smoothmovement.lua -- a stick at rest costs no questions about the player')
  local names, saved = { 'openmw.input', 'openmw.util', 'openmw.async', 'openmw.storage', 'openmw.types', 'openmw.self' }, {}
  for _, m in ipairs(names) do saved[m] = package.loaded[m] end
  local axis, body, settings, asked, bound = { f = 0, s = 0 }, {}, {}, 0, {}
  local function ask(k) return function() asked = asked + 1; return body[k] end end
  package.loaded['openmw.input'] = { CONTROLLER_AXIS = { MoveForwardBackward = 'f', MoveLeftRight = 's' }, ACTION_TYPE = { Range = 1 },
    getAxisValue = function(a) return axis[a] end, registerAction = function() end,
    bindAction = function(key, fn) bound[key] = fn end }
  package.loaded['openmw.util'] = { vector2 = vector2 }
  package.loaded['openmw.async'] = { callback = function(_, fn) return fn end }
  package.loaded['openmw.storage'] = { playerSection = function() return { get = function(_, k) return settings[k] end } end }
  package.loaded['openmw.types'] = { NPC = { isOnGround = ask('ground'), isSwimming = ask('swims'), getWalkSpeed = ask('walk'), getRunSpeed = ask('run') } }
  package.loaded['openmw.self'] = { controls = setmetatable({}, { __index = function(_, k) if k == 'sneak' then return ask('sneak')() end end }) }
  local ok, err = pcall(dofile, './openmw/files/data/scripts/omw/input/smoothmovement.lua')
  for _, m in ipairs(names) do package.loaded[m] = saved[m] end
  if not ok then check('smoothmovement.lua loads', false, tostring(err)) return end

  -- OpenMW's own: which way and how fast, and whether at a run.
  local function original()
    local x, y = axis.f, axis.s
    if body.sneak or not body.ground or body.swims then return true, x, y end
    local len = math.sqrt(x * x + y * y)
    if len < 0.5 then return false, x * 2, y * 2 end
    local match = body.walk / body.run
    local k = math.min(1, 2 * (len - 0.5) * (1 - match) + match)
    return true, x / len * k, y / len * k
  end
  local r, wrong, atRest = 77, nil, 0
  local function rnd(n) r = (r * 16807) % 2147483647; return r % n end
  for _ = 1, 4000 do
    local still = rnd(4) == 0
    axis.f, axis.s = still and 0 or (rnd(201) - 100) / 100, (still or rnd(5) == 0) and 0 or (rnd(201) - 100) / 100
    body = { sneak = rnd(4) == 0, ground = rnd(4) > 0, swims = rnd(5) == 0, walk = 100 + rnd(80), run = 200 + rnd(200) }
    settings = { smoothControllerMovement = rnd(8) > 0, alwaysRun = rnd(2) == 0 }
    local running, x, y = original()
    local want = { MoveForward = math.max(-x, 0), MoveBackward = math.max(x, 0), MoveRight = math.max(y, 0), MoveLeft = math.max(-y, 0) }
    asked = 0
    for key, value in pairs(want) do
      local smooth = bound['Smooth' .. key]()
      if math.abs(smooth - value) > 1e-9 then wrong = wrong or 'Smooth' .. key end
      local standard = rnd(2)
      local answer = bound[key](0, standard, smooth)
      if answer ~= (settings.smoothControllerMovement and smooth > 0 and smooth or standard) then wrong = wrong or key end
    end
    for _, run in ipairs({ true, false }) do
      local wantRun = run
      if settings.smoothControllerMovement and (x ~= 0 or y ~= 0) then wantRun = running ~= settings.alwaysRun end
      if bound.Run(0, run) ~= wantRun then wrong = wrong or 'Run' end
    end
    if axis.f == 0 and axis.s == 0 then atRest = atRest + asked end
  end
  check('every action answers as OpenMW\'s own', wrong == nil, tostring(wrong))
  check('...and a stick at rest asks nothing about the player', atRest == 0, atRest .. ' questions')
end

return M
