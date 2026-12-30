-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- DYNAMIC VIEW DISTANCE, the controller (OT3-212). Pure: no engine requires, so the Lua runner
-- drives it with made-up frame times. scripts/mp/viewdist.lua feeds it and applies its answer.
--
-- The quality tier's viewing distance (play/index.html TIER.vd, or ?vd= / ?tier=) is the CEILING;
-- it is read fresh every step, so the settings menu still moves it. The FLOOR keeps the world from
-- shrinking to nothing: half the ceiling, never under 4096 (a cell and a half), never over it.
--
-- OT3-978: THE FAR SHORE LIVES IN THE LAST FEW THOUSAND UNITS of the ceiling (the Bitter Coast
-- across the Seyda Neen bay is ~13-16k out on high), so every step below the ceiling hides it, and
-- the land fog (webfog.hpp) follows the lowered distance too. The first controller lost it for
-- minutes after arrival and usually for good:
--  * its frame time was a 20-frame EMA, so ONE 31 ms frame added ~0.8 ms. The run's clients had a
--    31 ms frame every ~10-20 (p95 31, p50 13-19 on every tier), so the EMA never stayed under
--    the headroom line (1/58 s) for the 6 s a 512 step up needed: once down, it stayed down;
--  * the load-in after arrival (streamed-file misses of 30-240 ms, under the 250 ms hitch line)
--    counted as frame cost after a 30-frame warm-up, so it stepped down within the first seconds;
--  * and a dead band (hold between 1/58 and 1/50) kept it down even with frames under target.
-- Now:
--  * the frame time is a TRIMMED MEAN of the last WINDOW_S of frames (the slowest 20% and the
--    fastest 10% left out), re-evaluated every EVAL_S: sparse spikes do not move it, a frame rate
--    that really is low (half its frames long) does;
--  * nothing steps DOWN until SETTLE_S of hitch-free play has passed (arrival, a cell load) and the
--    frames have been over target (OT3-978: by more than DOWN_OVER) for DOWN_HOLD_S;
--  * it climbs back in STEP_UP steps after UP_HOLD_S of clear headroom (under 1/58), or after
--    UP_PROBE_S under target (1/50: room the dead band used to waste); a climb that takes the
--    frames over target is undone at once and the level is not climbed past again for UP_REST_S.
--    What one step costs is learned from the last judged step (a step down's gain, an undone
--    climb's loss; forgotten after COST_TTL_S), and no climb is taken that the learned cost says
--    would end over target. That is what stops pumping, not the dead band;
--  * a step down that did not make frames at least GAIN faster is futile (DFPSO's failure mode:
--    a lower view distance and no FPS back, the frame is bound by something else); after
--    FUTILE_MAX of them the distance goes back to where they started and lowering rests for
--    FUTILE_REST_S.
--  * OT3-978 (s994 on 01d9ab99, "futile 26.5ms c16384 d4 u1" at 14336): "where they started" was
--    the first futile step's, so a DESCENT whose first steps were judged gains went back only to
--    the level those reached, one or two steps under the ceiling, for good: the frames ended at
--    26.5 ms whatever the distance, and the "gains" were the frames easing on their own (the
--    load-in settling, another client's load going away) inside the 2 s a step is judged over. A
--    step's real cost is roughly its ring of land, about the same 1024 units further up, so steps
--    lower down that bought nothing say the ones above bought little too. Now the DESCENT (the
--    steps down since the frames were last under target or it last climbed) is remembered, and a
--    futile run goes back to where the descent began. When the descent had judged gains, that
--    return is itself judged like a step: if it costs at least GAIN a step for the steps that
--    claimed a gain, those were real and it goes back down to the level they reached
--    ('futile-paid'); otherwise it stays at the top and the cost those steps taught is forgotten.
--  * OT3-986: on a box that cannot reach the target at ANY distance (frames bound by something
--    else), every futile return was followed by FUTILE_REST_S (30 s) of rest and then the same
--    futile descent: the ceiling, two steps down, the ceiling, every ~36 s, and the far shore
--    popped in and out with it. A futile run is the verdict that the distance is not the cost, so
--    each one in a row now DOUBLES the rest (FUTILE_REST_S, 60, 120, 240, capped at
--    FUTILE_REST_MAX_S): a capacity-bound box settles at the ceiling and probes again only every
--    few minutes. The backoff (s.futileRuns) resets when the frames have been under target for
--    UP_PROBE_S (the scene changed: any rest left is dropped too), on a climb, and when a futile
--    run's return finds the descent's gains real ('futile-paid', rest back to FUTILE_REST_S). A
--    single step judged a gain does not reset it: the "gains" of the 01d9ab99 trace were the
--    frames easing on their own, and only the judged return tells a real one.
--  * OT3-978 (s994 on 644b6c49, "down 18.4ms c16384 d1 u0 l20.6ms"): high stepped down at +16 s on
--    a 20.6 ms estimate, the frames eased to ~18.4 ms at 15360 and the learned cost of that step
--    (~2 ms) kept the climb back over target, so the far shore was gone for good -- for a frame
--    rate of 48 instead of 50. A step DOWN now needs the estimate over the target by more than
--    DOWN_OVER (10%: over DOWN_LINE, 22 ms) for DOWN_HOLD_S (delegated decision, DECISIONS-V2
--    OT3-978): frames between 20 and 22 ms hold the distance where it is. Climbing (under TARGET,
--    or HEADROOM), an undone climb (over TARGET), the futility verdict and its backoff are
--    unchanged; a box well over 22 ms still steps down.
--  * OT3-1008 (s989 on webgpu-b7c6786, Balmora east-bank/rooftops 16.7%/12.1% of pixels apart):
--    a renderer A/B compares two clients whose frame times differ (WebGPU 40-53 ms, WebGL2 22-27
--    ms there), and the controller answered each with its own distance: WebGPU's frames are CPU-
--    bound on per-draw recording (drawMs follows draws), so every step down was a real gain and it
--    went to the floor (8192 on high, land fog 6144-8192), while WebGL2's steps were futile and it
--    stayed at the ceiling. The two shots were of two different view distances. M.pin holds the
--    distance (a test hook, 'vdpin:' in player.lua): while pinned the controller only applies the
--    pin (capped by the ceiling, not by the floor) and learns nothing; released, it starts afresh
--    (window forgotten, SETTLE_S again). why = 'pinned' while it holds.
-- s.why / s.frame / s.downs / s.ups / s.futileRuns / s.restS say what it did last (mirrored by viewdist.lua for the harness).
local M = {}

M.TARGET = 1 / 50      -- long frames: the frame estimate above this
M.DOWN_OVER = 0.10     -- OT3-978: a step down needs the estimate over TARGET by more than this...
M.DOWN_LINE = M.TARGET * (1 + M.DOWN_OVER) -- ...i.e. over this (22 ms)
-- OT3-2295: the low tier is made for 30 fps. Aimed at 50 like the others, a laptop at 28 ms a frame gave up half its land for 4 ms.
-- Known by its ceiling (play/index.html TIER.low vd), so a player's own 8192 on another tier counts too.
-- Its step-down line lies over a steady 30 fps (33.3 ms: what a 60 Hz screen makes of 28), or it would step down there for nothing.
M.LOW_CEILING = 8192
M.LOW_TARGET = 1 / 36
M.LOW_DOWN_OVER = 0.26 -- 35.0 ms; 0.25 is five steps of a 144 Hz screen to the hair, and noise would decide
M.HEADROOM = 1 / 58    -- clear headroom: below this
M.WINDOW_S = 1.0       -- the frame estimate covers this much play
M.EVAL_S = 0.25        -- and is re-evaluated this often
M.TRIM_FAST = 0.1      -- left out of the estimate: the fastest tenth of the window...
M.TRIM_SLOW = 0.2      -- ...and the slowest fifth (spikes: a GC, a streamed read, a mirror poll)
M.MAX_FRAMES = 512
M.HITCH_S = 0.25
M.SETTLE_S = 3.0       -- hitch-free play before any step down (arrival, cell loads)
M.STEP_S = 2.0
M.DOWN_HOLD_S = 1.0
M.UP_HOLD_S = 3.0
M.UP_PROBE_S = 4.0
M.UP_REST_S = 30.0
M.COST_TTL_S = 120.0
M.STEP_DOWN = 1024
M.STEP_UP = 1024
M.GAIN = 0.03
M.FUTILE_MAX = 2
M.FUTILE_REST_S = 30.0
M.FUTILE_REST_MAX_S = 300.0 -- OT3-986: the backoff's cap (the rest doubles per futile run in a row)
M.MIN_FLOOR = 4096

-- OT3-3177: one step down is about a twelfth of the ceiling, in whole 1024s. High went from 16384 to 24576, and there a step of
-- 1024 is so small a share of the land that it gains under GAIN: two of them, "futile", and a slow box kept the whole distance.
function M.stepDown(ceiling)
    return math.max(M.STEP_DOWN, math.floor(ceiling / 12 / 1024 + 0.5) * 1024)
end

function M.targetOf(ceiling)
    return ceiling <= M.LOW_CEILING and M.LOW_TARGET or M.TARGET
end

function M.floorOf(ceiling)
    return math.min(ceiling, math.max(M.MIN_FLOOR, ceiling * 0.5))
end

function M.new(current)
    return {
        vd = current, clock = 0, lastStep = -math.huge, settleFrom = 0,
        -- the window: a ring of frame times, `n` of them from `head`, `sum` seconds in all
        buf = {}, head = 1, n = 0, sum = 0, scratch = {}, lastEval = -math.huge, frame = nil,
        slowSince = nil, headroomSince = nil, underSince = nil,
        -- the step down being judged: {at, frame, from}; futile counts in a row, and where they began
        judging = nil, futile = 0, futileFrom = nil, restUntil = -math.huge,
        -- OT3-986: futile runs in a row (the backoff level) and the rest the last one set
        futileRuns = 0, restS = 0,
        -- the descent: {from = where its first step down began}; a futile run's return being
        -- judged: {at, frame, to = the level the descent's gains reached, steps = how many claimed one}
        descent = nil, returning = nil,
        -- the step up being judged: {at, from}; a level not to climb past until upCapUntil
        probing = nil, upCap = nil, upCapUntil = -math.huge,
        -- what one STEP_UP was last measured to cost in frame time, and when
        stepCost = nil, stepCostAt = -math.huge,
        why = 'start', downs = 0, ups = 0,
        -- the frame estimate the distance was last lowered on (a step down: over DOWN_LINE; an
        -- undone climb: over TARGET; a futile run's paid return); mirrored for s994's verdict
        downFrame = nil,
    }
end

local function clamp(v, lo, hi) return math.max(lo, math.min(hi, v)) end

local function forget(s)
    s.head, s.n, s.sum, s.frame = 1, 0, 0, nil
    s.slowSince, s.headroomSince, s.underSince = nil, nil, nil
end

local function push(s, dt)
    local cap = M.MAX_FRAMES
    if s.n == cap then
        s.sum = s.sum - s.buf[s.head]
        s.head = s.head % cap + 1
        s.n = s.n - 1
    end
    s.buf[(s.head + s.n - 1) % cap + 1] = dt
    s.n = s.n + 1
    s.sum = s.sum + dt
    -- keep just the last WINDOW_S of play
    while s.n > 1 and s.sum - s.buf[s.head] >= M.WINDOW_S do
        s.sum = s.sum - s.buf[s.head]
        s.head = s.head % cap + 1
        s.n = s.n - 1
    end
end

-- The trimmed mean of the window.
function M.estimate(s)
    local t, n, cap = s.scratch, s.n, M.MAX_FRAMES
    for i = 1, n do t[i] = s.buf[(s.head + i - 2) % cap + 1] end
    for i = n + 1, #t do t[i] = nil end
    table.sort(t)
    local lo = math.floor(n * M.TRIM_FAST) + 1
    local hi = n - math.floor(n * M.TRIM_SLOW)
    if hi < lo then lo, hi = 1, n end
    local acc = 0
    for i = lo, hi do acc = acc + t[i] end
    return acc / (hi - lo + 1)
end

-- OT3-986: the rest after the `runs`-th futile run in a row.
function M.futileRest(runs)
    return math.min(M.FUTILE_REST_MAX_S, M.FUTILE_REST_S * 2 ^ math.max(0, (runs or 1) - 1))
end

-- OT3-1008: hold the distance at `vd` (a number; math.huge = the ceiling), or release it (nil).
-- Applied by the next update. A release forgets the window and settles again, so frames taken at
-- the pinned distance are not judged as the controller's own.
function M.pin(s, vd)
    if vd ~= nil then
        vd = tonumber(vd)
        if not vd or vd <= 0 then return end
        s.pinned = vd
        s.judging, s.probing, s.returning, s.descent = nil, nil, nil, nil
        s.futile, s.futileFrom = 0, nil
        s.why = 'pinned'
        return
    end
    if s.pinned == nil then return end
    s.pinned = nil
    forget(s)
    s.settleFrom, s.lastStep = s.clock, s.clock
    s.why = 'unpinned'
end

-- OT3-3220: A ROOM SAYS NOTHING ABOUT THE STREET. Its frames are quick, so the distance climbed to the ceiling in there, and
-- outside it went down step by step once more, 5 to 14 s of land drawing in before the player's eyes after every shop. The
-- distance the street had is kept while they are inside, and taken up again at the door if the room let it climb. From there
-- it goes on as always, up too. `outdoors`: true, false, or nil (no cell yet). Returns the distance to apply, else nil.
function M.place(s, outdoors)
    if outdoors == nil or outdoors == s.outdoors then return nil end
    local came, street = s.outdoors ~= nil, s.street
    s.outdoors, s.street = outdoors, nil
    if not came or s.pinned then return nil end
    -- What was being tried on the one side is not judged by the frames of the other.
    s.judging, s.probing, s.returning, s.descent = nil, nil, nil, nil
    s.futile, s.futileFrom = 0, nil
    forget(s)
    s.settleFrom, s.lastStep = s.clock, s.clock
    if not outdoors then s.street = s.vd; return nil end
    if not street or street >= s.vd then return nil end
    s.vd = street
    s.why = 'street'
    return s.vd
end

-- OT3-1127: THE GRAPHICS CARD IS THE LIMIT and the page answers with a coarser picture (play/index.html omwDynRes*). Less
-- land spares the processor, hardly the card, so the distance stays out of it: what this descent took comes back, nothing
-- is judged by frames whose size another hand changes, and afterwards it starts on fresh frames. When the picture has no
-- step left to give, the page says false and the distance may try its own way. Returns the distance to apply, else nil.
-- `dt`: seconds since the last call. One good second makes the page say false, the next bad ones true again: only when it
-- has said false for CARD_HOLD_S is that believed, or the land would come back and go with every turn of the head.
M.CARD_HOLD_S = 5
function M.card(s, limit, dt)
    limit = limit or nil
    if limit or not s.card then s.cardFree = 0 end
    if limit == s.card then return nil end
    if not limit then
        s.cardFree = s.cardFree + (dt or 0)
        if s.cardFree < M.CARD_HOLD_S then return nil end
    end
    s.card = limit
    if s.pinned then return nil end
    local back = limit and s.descent and s.descent.from or nil
    s.judging, s.probing, s.returning, s.descent = nil, nil, nil, nil
    s.futile, s.futileFrom = 0, nil
    forget(s)
    s.settleFrom, s.lastStep = s.clock, s.clock
    s.why = limit and 'card' or 'card-done'
    if not back or back <= s.vd then return nil end
    s.vd = back
    s.ups = s.ups + 1
    return s.vd
end

-- One frame. `dt` real seconds (0 while paused), `ceiling` the tier's distance. Returns the
-- distance to apply when it changes, else nil.
function M.update(s, dt, ceiling)
    if not ceiling or ceiling <= 0 then return nil end
    if s.pinned then
        local want = math.min(s.pinned, ceiling)
        if s.vd ~= want then
            s.vd = want
            return want
        end
        return nil
    end
    local floor, target = M.floorOf(ceiling), M.targetOf(ceiling)
    local downLine = target * (1 + (ceiling <= M.LOW_CEILING and M.LOW_DOWN_OVER or M.DOWN_OVER))
    -- The ceiling moved (settings menu): never above it, at once.
    if s.vd > ceiling or s.vd < floor then
        s.vd = clamp(s.vd, floor, ceiling)
        s.lastStep = s.clock
        s.why = 'ceiling'
        return s.vd
    end
    if not dt or dt <= 0 or s.card then return nil end
    if dt > M.HITCH_S then
        -- Not frame time (a cell load, a long streamed read, a tab in the background): forget the
        -- window, settle again, and judge any pending step on fresh frames.
        forget(s)
        s.settleFrom = s.clock
        s.judging, s.probing, s.returning = nil, nil, nil
        return nil
    end
    s.clock = s.clock + dt
    push(s, dt)
    if s.sum < M.WINDOW_S or s.clock - s.lastEval < M.EVAL_S then return nil end
    s.lastEval = s.clock
    local f = M.estimate(s)
    s.frame = f

    -- Judge the last step up: over target = it cost more than the frame had; undo it at once.
    if s.probing and s.clock - s.probing.at >= M.STEP_S then
        local from, before = s.probing.from, s.probing.frame
        s.probing = nil
        if f > (ceiling <= M.LOW_CEILING and downLine or target) then -- low: a climb it can hold stays
            s.stepCost, s.stepCostAt = math.max(0, f - before), s.clock
            s.upCap, s.upCapUntil = from, s.clock + M.UP_REST_S
            s.lastStep = s.clock
            s.slowSince, s.headroomSince, s.underSince = nil, nil, nil
            s.why = 'up-undone'
            s.downs = s.downs + 1
            s.downFrame = f
            if from ~= s.vd then s.vd = from; return s.vd end
            return nil
        end
    end

    -- Judge a futile run's return to the top of its descent: did the descent's gains come back?
    if s.returning and s.clock - s.returning.at >= M.STEP_S then
        local r = s.returning
        s.returning = nil
        if f > r.frame * (1 + M.GAIN) ^ r.steps then
            -- they were real: back down to the level they reached (lowering still rests)
            s.lastStep = s.clock
            s.slowSince, s.headroomSince, s.underSince = nil, nil, nil
            s.why = 'futile-paid'
            s.downs = s.downs + 1
            -- the distance was the cost after all: no backoff, the base rest from the futile call
            s.futileRuns, s.restS = 0, M.FUTILE_REST_S
            s.restUntil = math.min(s.restUntil, r.at + M.FUTILE_REST_S)
            s.downFrame = f
            if r.to ~= s.vd then s.vd = r.to; return s.vd end
            return nil
        end
        -- they were not the distance: stay at the top, and do not price a climb with them
        s.stepCost, s.stepCostAt = nil, -math.huge
    end

    -- Judge the last step down once its frames have come through.
    if s.judging and s.clock - s.judging.at >= M.STEP_S then
        if f <= s.judging.frame * (1 - M.GAIN) then
            s.futile, s.futileFrom = 0, nil
            -- the gain of that step, scaled to one STEP_UP
            s.stepCost = (s.judging.frame - f) * M.STEP_UP / math.max(1, s.judging.from - s.vd)
            s.stepCostAt = s.clock
        else
            s.futile = s.futile + 1
            s.futileFrom = s.futileFrom or s.judging.from
        end
        s.judging = nil
        if s.futile >= M.FUTILE_MAX then
            -- back to where the DESCENT began, not just to where the futile steps did
            local paid = math.min(ceiling, s.futileFrom)
            local back = math.min(ceiling, math.max(paid, s.descent and s.descent.from or paid))
            if back > paid then
                s.returning = { at = s.clock, frame = f, to = paid, steps = math.ceil((back - paid) / M.stepDown(ceiling)) }
            end
            s.descent = nil
            s.futile, s.futileFrom = 0, nil
            s.futileRuns = s.futileRuns + 1
            s.restS = M.futileRest(s.futileRuns)
            s.restUntil = s.clock + s.restS
            s.lastStep = s.clock
            s.why = 'futile'
            if back ~= s.vd then s.vd = back; s.ups = s.ups + 1; return s.vd end
            return nil
        end
    end

    -- OT3-978: slow enough to step down = over DOWN_LINE, not just over TARGET (20-22 ms holds)
    if f > downLine then s.slowSince = s.slowSince or s.clock else s.slowSince = nil end
    if f < M.HEADROOM then s.headroomSince = s.headroomSince or s.clock else s.headroomSince = nil end
    if f <= target then s.underSince = s.underSince or s.clock else s.underSince = nil end
    -- frames under target: the descent did its job; a later one (and its futile count) starts
    -- from where it is then
    if f <= target and not s.judging then s.descent, s.futile, s.futileFrom = nil, 0, nil end
    -- OT3-986: under target for a while: whatever bound the frames is gone, and so is the backoff
    if s.futileRuns > 0 and s.underSince and s.clock - s.underSince >= M.UP_PROBE_S then
        s.futileRuns, s.restS = 0, 0
        s.restUntil = math.min(s.restUntil, s.clock)
    end
    if s.clock - s.lastStep < M.STEP_S or s.judging or s.probing or s.returning then return nil end

    if s.slowSince and s.clock - s.slowSince >= M.DOWN_HOLD_S and s.clock - s.settleFrom >= M.SETTLE_S
        and s.vd > floor and s.clock >= s.restUntil then
        local from = s.vd
        s.vd = math.max(floor, s.vd - M.stepDown(ceiling))
        s.lastStep = s.clock
        s.judging = { at = s.clock, frame = f, from = from }
        s.descent = s.descent or { from = from }
        s.headroomSince, s.underSince = nil, nil
        s.why = 'down'
        s.downs = s.downs + 1
        s.downFrame = f
        return s.vd
    end

    local cap = ceiling
    if s.upCap and s.clock < s.upCapUntil then cap = math.min(cap, s.upCap) end
    local clear = s.headroomSince and s.clock - s.headroomSince >= M.UP_HOLD_S
    local roomy = s.underSince and s.clock - s.underSince >= M.UP_PROBE_S
    local cost = (s.stepCost and s.clock - s.stepCostAt < M.COST_TTL_S) and s.stepCost or 0
    if (clear or roomy) and s.vd < cap and f + cost <= target then
        local from = s.vd
        s.vd = math.min(cap, s.vd + M.STEP_UP)
        s.lastStep = s.clock
        s.probing = { at = s.clock, from = from, frame = f }
        s.headroomSince, s.underSince = nil, nil -- another full hold before the next step up
        s.futile, s.futileFrom, s.judging, s.descent = 0, nil, nil, nil
        s.futileRuns, s.restS = 0, 0
        s.why = clear and 'up' or 'up-probe'
        s.ups = s.ups + 1
        return s.vd
    end
    return nil
end

return M
