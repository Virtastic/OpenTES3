-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-997: WHAT A HARNESS WALK DID, from the walking client's own engine (client, PLAYER context;
-- player.lua). The harness's `walk:<dx>,<dy>,<ms>` holds the movement controls for <ms>, and the
-- harness then reads the pose mirror. When that mirror does not move, "movement is blocked, or the
-- pose mirror is dead" was all it could say: gate g40b on 4a2a73a7 (s198, step 3) failed exactly
-- so, six attempts, with the peer receiving the walker's move inputs at ~27 Hz and its body never
-- moving -- and nothing on record could tell a paused or held client from a blocked one, or from
-- one that walked while its pose mirror and pose stream had stopped.
--
-- Each walk is followed here frame by frame and judged by the engine's own position (not the
-- mirror) when it ends; player.lua mirrors the result as walkReport (JSON, one per walk, numbered
-- n) and handle.walk prints it with its failure. The verdict names the first thing that explains
-- a walk that went nowhere:
--   moved          the body moved (if the harness saw nothing, the pose mirror is stale: mirrorAge)
--   never-ticked   no frame ran the walk at all
--   paused         the world was not simulated (a menu, the page's Interface hold, a pause)
--   dead / downed / paralyzed / knocked / encumbered / controls-off
--                  the engine holds the body still, and says why
--   blocked-by-body  simulated, nothing held, and another actor within BODY_U: two bodies stacked
--   blocked        simulated, nothing held, no body near: geometry
--
-- Pure: no engine requires, so the Lua runner drives it with plain tables.
local M = {}

M.MOVED_U = 1      -- units: less than this in a whole walk is no movement at all
M.SIM_MIN_S = 0.05 -- seconds of simulated time below which the walk was never simulated
M.BODY_U = 64      -- units: another actor this close (two capsules' width) can block the walker

M.cur = nil -- the walk being followed
M.n = 0     -- walks begun this session (the report's n)
M.poses = 0 -- poses this client sent (player.lua sendPose), for the report's poses delta

local function r1(v) return type(v) == 'number' and math.floor(v * 10 + 0.5) / 10 or nil end
local function r2(v) return type(v) == 'number' and math.floor(v * 100 + 0.5) / 100 or nil end

-- A walk command arrived: `pos` is the engine's position now, `cmd` {dx, dy, ms}.
function M.begin(now, pos, cmd)
    M.n = M.n + 1
    M.cur = { n = M.n, t0 = now, x0 = pos and pos.x, y0 = pos and pos.y, z0 = pos and pos.z,
        dx = cmd and cmd.dx, dy = cmd and cmd.dy, ms = cmd and cmd.ms,
        frames = 0, sim = 0, paused = 0, modes = {}, poses0 = M.poses }
    return M.cur
end

-- One frame of the walk: `dt` the simulated seconds of the frame (0 while paused), `mode` the UI
-- mode (nil = none), `paused` the world's own word.
function M.frame(dt, mode, paused)
    local r = M.cur
    if not r or r.ended then return end
    r.frames = r.frames + 1
    r.sim = r.sim + (type(dt) == 'number' and dt > 0 and dt or 0)
    if paused or not (type(dt) == 'number' and dt > 0) then r.paused = r.paused + 1 end
    if mode ~= nil then
        local name = tostring(mode) -- a UI mode's name, not a wire id
        r.modes[name] = true
    end
end

-- The walk's controls were released (or replaced): the report is due on this frame's sample.
function M.stop(now)
    local r = M.cur
    if r and not r.ended then r.ended = true; r.t1 = now end
end
function M.due() return M.cur ~= nil and M.cur.ended == true end

-- The verdict for a finished report (see the header).
function M.verdict(rep)
    if (rep.frames or 0) == 0 then return 'never-ticked' end
    if (rep.moved or 0) >= M.MOVED_U then return 'moved' end
    local h = rep.holds or {}
    if (rep.sim or 0) < M.SIM_MIN_S then return 'paused' end
    if h.dead then return 'dead' end
    if h.downed then return 'downed' end
    if h.paralyzed then return 'paralyzed' end
    if h.knocked then return 'knocked' end
    if h.enc and h.cap and h.cap > 0 and h.enc > h.cap then return 'encumbered' end
    if h.controls == false then return 'controls-off' end
    if rep.near and (rep.near.d or math.huge) < M.BODY_U then return 'blocked-by-body' end
    return 'blocked'
end

-- Close the report: `pos` the engine's position now; `s` the state sampled this frame:
-- { ui, worldPaused, pageHold, yaw, holds = {dead, downed, paralyzed, knocked, enc, cap, controls,
--   ground, stance, fatigue}, near = {d, dx, dy, id} (the nearest other actor), mirrorAge }.
-- Returns the report table (player.lua JSON-encodes it) and forgets the walk.
function M.finish(now, pos, s)
    local r = M.cur
    if not r then return nil end
    M.cur = nil
    s = s or {}
    local moved = (pos and r.x0) and math.sqrt((pos.x - r.x0) ^ 2 + (pos.y - r.y0) ^ 2) or 0
    local modes = {}
    for m in pairs(r.modes) do modes[#modes + 1] = m end
    table.sort(modes)
    local rep = {
        n = r.n, dx = r.dx, dy = r.dy, ms = r.ms,
        frames = r.frames, sim = r1(r.sim), paused = r.paused,
        wall = r1((r.t1 or now) - r.t0),
        moved = r1(moved),
        from = r.x0 and { x = r1(r.x0), y = r1(r.y0), z = r1(r.z0) } or nil,
        to = pos and { x = r1(pos.x), y = r1(pos.y), z = r1(pos.z) } or nil,
        modes = #modes > 0 and modes or nil,
        ui = s.ui, worldPaused = s.worldPaused or nil, pageHold = s.pageHold or nil, yaw = r2(s.yaw),
        holds = s.holds, near = s.near,
        poses = M.poses - (r.poses0 or 0),
        mirrorAge = r1(s.mirrorAge),
    }
    rep.verdict = M.verdict(rep)
    return rep
end

function M.reset()
    M.cur, M.n, M.poses = nil, 0, 0
end

return M
