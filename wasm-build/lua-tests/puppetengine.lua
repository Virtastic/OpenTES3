-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- The engine's three per-frame puppet bindings (mwmp/luabindings.cpp puppetState, puppetControls,
-- puppetAtRest) over a mocked body: they read and write the same properties the script used to one
-- at a time, so a mock needs no more than position, rotation and controls. `t`: the mock's own mp
-- table, for its takeMagicHits.
return function(t)
  local E = {}
  function E.puppetState(body)
    local A = package.loaded['openmw.types'].Actor
    local okS, sw = pcall(A.isSwimming, body)
    local okL, lev = pcall(function() return A.activeEffects(body):getEffect('levitate').magnitude end)
    local okD, stance = pcall(A.getStance, body)
    local p, r = body.position or {}, body.rotation or {}
    return p.x, p.y, p.z, r.getYaw and r:getYaw() or 0, r.getPitch and r:getPitch() or 0,
      (okS and sw == true) or (okL and (lev or 0) > 0), okD and stance or nil, rawget(t, 'takeMagicHits') ~= nil
  end
  function E.puppetControls(body, movement, side, yaw, jump, pitch, run, sneak, look, stride, strides)
    local c = body.controls
    c.movement, c.sideMovement, c.yawChange, c.jump = movement, side, yaw, jump
    if pitch ~= nil then c.pitchChange = pitch end
    if run ~= nil then c.run = run end
    if sneak ~= nil then c.sneak = sneak end
    c.look, c.stride, c.strides = look, stride, strides -- (said with every order: none of the last one is left)
  end
  function E.puppetAtRest(body, x, y, z)
    local p = body.position
    return p.x == x and p.y == y and p.z == z and rawget(t, 'takeMagicHits') == nil
  end
  return E
end
