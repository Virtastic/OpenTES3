-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- DYNAMIC VIEW DISTANCE (OT3-212): view distance follows the frame time, capped by the quality
-- tier's value (the engine's "viewing distance" setting, which play/index.html writes per tier).
-- The decisions are in scripts/mp/viewdistctl.lua; this only feeds it frames and applies them.
-- The ONLY thing that calls camera.setViewDistance: nothing else in the tree may.
-- OT3-1887: runs in single player too (builtin.omwscripts), where most low-end machines play. There it
-- tells the page nothing (window.omw.state is the online client's), and a distance the player picked in
-- Options stays as picked. Online the setting is the ceiling, picked or not, as it always was.
local camera = require('openmw.camera')
local core = require('openmw.core')
local mp = require('openmw.mp')
local self = require('openmw.self')
local ctl = require('scripts.mp.viewdistctl')
local guard = require('scripts.mp.guard') -- OT3-278

-- The sim peer renders nothing; its frame time is the simulation's, not a player's.
if mp.isSystem() then return {} end

local online = mp.isEnabled()
local tell = online and mp.set or function() end
-- OT3-3660: global.lua walks a friend no farther than this page draws.
local function tellWalk(vd) if online then core.sendGlobalEvent('mpViewDistance', { vd = vd }) end end
-- Single player: the ceiling the last look at the settings was for, and whether the player picked it.
local lookedAt, picked = nil, false

local state = nil
local mirrorT, lastWhy = 0, nil
-- OT3-1008: a pin asked for before the first frame made the state (false = none asked)
local pendingPin = false
-- OT3-1127: whether the graphics card is the limit, asked four times a second (the page says it once a second)
local cardT = 0

-- OT3-978: what the controller did and why, for the harness and a support answer (window.omw.state):
-- viewDistanceWhy = "<last decision> <frame estimate ms> c<ceiling> d<steps down> u<steps up>
-- [l<frame estimate ms it was last lowered on>] [f<futile runs in a row> r<rest they set, s>]", refreshed at most once a second and only when it
-- changed. viewDistance is the live distance. The l field (OT3-978) is what s994 tells a capacity
-- verdict (lowered on frames over target) by: a step down long before it samples is not missed.
-- The f/r fields (OT3-986) are the futility verdict's backoff: "futile ... f3 r120s" = three futile
-- runs in a row, the distance back at the top, and no lowering for 120 s (doubling to 300 s).
-- OT3-3220: under the open sky, or in a room? nil: not standing anywhere yet.
local function outdoors()
    local ok, out = pcall(function()
        local cell = self.cell
        if not cell then return nil end
        return cell.isExterior or cell:hasTag('QuasiExterior')
    end)
    if ok then return out end
end

local function mirror(ceiling)
    local s = state
    local why = string.format('%s %.1fms', s.why, (s.frame or 0) * 1000) .. ' c' .. tostring(math.floor(ceiling))
        .. ' d' .. tostring(s.downs) .. ' u' .. tostring(s.ups)
    if s.downFrame then why = why .. string.format(' l%.1fms', s.downFrame * 1000) end
    if (s.futileRuns or 0) > 0 then why = why .. ' f' .. tostring(s.futileRuns) .. ' r' .. tostring(math.floor(s.restS)) .. 's' end
    if why ~= lastWhy then
        lastWhy = why
        tell('viewDistanceWhy', why)
    end
end

-- OT3-278: every engine and event handler runs guarded (guard.lua): a malformed body is logged
-- as "[mp] handler <name> failed" (rate-limited) and the call returns nil, never a throw.
return guard.script({
    engineHandlers = {
        onFrame = function(dt) -- 0 while paused: the controller skips it
            local ceiling = camera.getBaseViewDistance()
            if not online and ceiling ~= lookedAt then
                lookedAt, picked = ceiling, camera.isBaseViewDistancePicked()
                if picked then
                    state = nil
                    if camera.getViewDistance() ~= ceiling then camera.setViewDistance(ceiling, true) end
                end
            end
            if picked then return end
            if not state then
                state = ctl.new(math.min(camera.getViewDistance(), ceiling))
                tell('viewDistance', tostring(math.floor(state.vd)))
                tellWalk(state.vd)
                if pendingPin ~= false then ctl.pin(state, pendingPin); pendingPin = false end
            end
            local vd = ctl.place(state, outdoors())
            cardT = cardT + (dt or 0)
            if cardT >= 0.25 then
                vd = ctl.card(state, camera.isCardTheLimit and camera.isCardTheLimit(), cardT) or vd
                cardT = 0
            end
            vd = vd or ctl.update(state, dt, ceiling)
            if vd then
                -- OT3-1047: the culling distance steps; the land fog glides to it over ~1.5 s (webfog.hpp
                -- ViewGlide). A pin (the A/B shots), a moved ceiling (the settings menu) and a door (OT3-3220) snap.
                camera.setViewDistance(vd, state.pinned ~= nil or state.why == 'ceiling' or state.why == 'street')
                tell('viewDistance', tostring(math.floor(vd))) -- the page mirror (window.omw.state)
                tellWalk(vd)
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
    -- OT3-1008: the harness's 'vdpin:<units>|max|off' (player.lua, a test hook): a renderer A/B
    -- (s989) shoots both renderers at one distance, not each at the one its own frame time earned.
    -- { vd = <units> } or { max = true } holds it (max: the tier's ceiling), { off = true } frees it.
    -- The mirror says so at once: viewDistanceWhy "pinned ..." while it holds.
    eventHandlers = {
        mpViewDistPin = function(d)
            local vd = nil
            if d.max then vd = math.huge elseif not d.off then vd = tonumber(d.vd) end
            if not d.off and not vd then return end
            if not state then pendingPin = vd; return end
            ctl.pin(state, vd)
            mirror(camera.getBaseViewDistance())
        end,
    },
})
