-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- DYNAMIC VIEW DISTANCE (OT3-212): view distance follows the frame time, capped by the quality
-- tier's value (the engine's "viewing distance" setting, which play/index.html writes per tier).
-- The decisions are in scripts/mp/viewdistctl.lua; this only feeds it frames and applies them.
-- The ONLY thing that calls camera.setViewDistance: nothing else in the tree may.
local camera = require('openmw.camera')
local mp = require('openmw.mp')
local ctl = require('scripts.mp.viewdistctl')
local guard = require('scripts.mp.guard') -- OT3-278

-- The sim peer renders nothing; its frame time is the simulation's, not a player's.
if mp.isSystem() then return {} end

local state = nil
local mirrorT, lastWhy = 0, nil

-- OT3-978: what the controller did and why, for the harness and a support answer (window.omw.state):
-- viewDistanceWhy = "<last decision> <frame estimate ms> c<ceiling> d<steps down> u<steps up>
-- [l<frame estimate ms it was last lowered on>] [f<futile runs in a row> r<rest they set, s>]", refreshed at most once a second and only when it
-- changed. viewDistance is the live distance. The l field (OT3-978) is what s994 tells a capacity
-- verdict (lowered on frames over target) by: a step down long before it samples is not missed.
-- The f/r fields (OT3-986) are the futility verdict's backoff: "futile ... f3 r120s" = three futile
-- runs in a row, the distance back at the top, and no lowering for 120 s (doubling to 300 s).
local function mirror(ceiling)
    local s = state
    local why = string.format('%s %.1fms', s.why, (s.frame or 0) * 1000) .. ' c' .. tostring(math.floor(ceiling))
        .. ' d' .. tostring(s.downs) .. ' u' .. tostring(s.ups)
    if s.downFrame then why = why .. string.format(' l%.1fms', s.downFrame * 1000) end
    if (s.futileRuns or 0) > 0 then why = why .. ' f' .. tostring(s.futileRuns) .. ' r' .. tostring(math.floor(s.restS)) .. 's' end
    if why ~= lastWhy then
        lastWhy = why
        mp.set('viewDistanceWhy', why)
    end
end

-- OT3-278: every engine and event handler runs guarded (guard.lua): a malformed body is logged
-- as "[mp] handler <name> failed" (rate-limited) and the call returns nil, never a throw.
return guard.script({
    engineHandlers = {
        onFrame = function(dt) -- 0 while paused: the controller skips it
            local ceiling = camera.getBaseViewDistance()
            if not state then
                state = ctl.new(math.min(camera.getViewDistance(), ceiling))
                mp.set('viewDistance', tostring(math.floor(state.vd)))
            end
            local vd = ctl.update(state, dt, ceiling)
            if vd then
                camera.setViewDistance(vd)
                mp.set('viewDistance', tostring(math.floor(vd))) -- the page mirror (window.omw.state)
                mirror(ceiling)
                mirrorT = 0
            elseif dt and dt > 0 then
                mirrorT = mirrorT + dt
                if mirrorT >= 1 then
                    mirrorT = 0
                    mirror(ceiling)
                end
            end
        end,
    },
})
