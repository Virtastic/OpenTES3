-- OT3-278 (presence F8): PUPPET DRIFT TELEMETRY. How far each other player's body on THIS screen
-- stands from the newest pose we received for them, the interpolation delay in use, and how many
-- poses arrived already behind the render time (late) or restarted the buffer (resets). Each
-- player puppet keeps one Drift (puppet.lua) sampled at SAMPLE_HZ and hands a summary to the
-- global script every WINDOW_S; global.lua merges them into the `puppetDrift` key the page ships
-- with its 5 s telemetry line to /clientlog (one line, bounded), where the server files it into
-- histograms. This is what tells "jerky" (late/resets, delay high) from "laggy" (drift high).
-- Pure: no engine access, run by wasm-build/lua-tests/run.lua.
local M = {}
M.SAMPLE_HZ = 5
M.WINDOW_S = 10
M.MAX_SAMPLES = 64 -- per window per puppet (5 Hz x 10 s = 50)

local function q(sorted, p)
    local n = #sorted
    if n == 0 then return 0 end
    local i = math.max(1, math.min(n, math.ceil(p * n)))
    return sorted[i]
end
M.quantile = q

function M.new(now)
    return { samples = {}, delays = 0, delayN = 0, late = 0, resets = 0, nextAt = 0, windowAt = now or 0 }
end

-- A frame: maybe one sample (rate-limited). d = units off the newest pose, delay = seconds.
function M.sample(s, now, d, delay)
    if now < s.nextAt then return end
    s.nextAt = now + 1 / M.SAMPLE_HZ
    if type(d) == 'number' and #s.samples < M.MAX_SAMPLES then s.samples[#s.samples + 1] = d end
    if type(delay) == 'number' then s.delays = s.delays + delay; s.delayN = s.delayN + 1 end
end
function M.noteLate(s) s.late = s.late + 1 end
function M.noteReset(s) s.resets = s.resets + 1 end

-- The window's summary once WINDOW_S has passed (and the window restarts), else nil.
function M.flush(s, now)
    if now - s.windowAt < M.WINDOW_S then return nil end
    s.windowAt = now
    local sorted = {}
    for i, v in ipairs(s.samples) do sorted[i] = v end
    table.sort(sorted)
    local out = { n = #sorted, p50 = q(sorted, 0.5), p95 = q(sorted, 0.95), max = sorted[#sorted] or 0,
        delayMs = s.delayN > 0 and math.floor(s.delays / s.delayN * 1000 + 0.5) or 0, late = s.late, resets = s.resets,
        samples = sorted }
    s.samples, s.delays, s.delayN, s.late, s.resets = {}, 0, 0, 0, 0
    return out
end

-- OT3-1063 finding 1405: STEPS BACK, the rubber band itself, for friends' bodies and NPCs' alike. Once a frame:
-- (dx, dy) how the drawn body moved since the frame before, (vx, vy) how fast its owner goes. Along the owner's
-- way, and for BACK_S after a stop along the last one, a move of more than a unit against it is a step back; not
-- before the body has gone that way once, so a turn is not one. A move no legs make is a jump instead.
-- Returns { back, units, walk (seconds walked), jumps } once WINDOW_S has passed, and only while its owner walks: a
-- copy that rests (puppet.lua rest) is not asked, and must report what one that never rests does.
M.BACK_S = 1.5
function M.step(s, dx, dy, vx, vy, now, dt)
    if s.wayAt and now - s.wayAt > M.BACK_S then s.ux, s.wayAt, s.went, s.goingBack = nil, nil, false, false end
    local v = math.sqrt(vx * vx + vy * vy)
    if v >= 20 then
        local ux, uy = vx / v, vy / v
        if s.ux == nil or ux * s.ux + uy * s.uy < 0.5 then s.went = false end -- it turned: from here on, that way
        s.ux, s.uy, s.wayAt = ux, uy, now
        s.walk = (s.walk or 0) + dt
    end
    if dx * dx + dy * dy > (40 + 500 * dt) ^ 2 then
        s.jumps = (s.jumps or 0) + 1
        s.went = false
    elseif s.ux then
        local along = dx * s.ux + dy * s.uy
        if along > 1 then s.went, s.goingBack = true, false
        elseif along < -1 and s.went then
            s.units = (s.units or 0) - along
            if not s.goingBack then s.back = (s.back or 0) + 1 end
            s.goingBack = true
        end
    end
    s.windowAt = s.windowAt or now
    if v < 20 or now - s.windowAt < M.WINDOW_S then return nil end
    local out = { back = s.back or 0, units = s.units or 0, walk = s.walk, jumps = s.jumps or 0 }
    s.windowAt, s.back, s.units, s.walk, s.jumps = now, 0, 0, 0, 0
    return out
end

-- Those windows added up for the page's line: ` back=<steps>:<units>:<seconds walked>:<jumps>` for friends, `npcBack=`
-- for NPCs, and `lag=`, the frames between an order and the body showing it, as the engine measured it last.
function M.addSteps(sums, npc, one)
    local t = sums[npc] or { back = 0, units = 0, walk = 0, jumps = 0 }
    for k, v in pairs(t) do t[k] = v + (tonumber(one[k]) or 0) end
    sums[npc] = t
    sums.lag = tonumber(one.lag) or sums.lag
end
function M.stepLine(sums)
    local out = ''
    for _, k in ipairs({ { false, 'back' }, { true, 'npcBack' } }) do
        local t = sums[k[1]]
        if t then out = out .. string.format(' %s=%.0f:%.0f:%.0f:%.0f', k[2], t.back, t.units, t.walk, t.jumps) end
    end
    return out .. (sums.lag and string.format(' lag=%.0f', sums.lag) or '')
end

-- Merge the puppets' summaries (their samples pooled) into one line for the page.
function M.merge(list)
    local all, late, resets, dsum, dn, puppets = {}, 0, 0, 0, 0, 0
    for _, r in ipairs(list or {}) do
        puppets = puppets + 1
        for _, v in ipairs(r.samples or {}) do all[#all + 1] = v end
        late, resets = late + (r.late or 0), resets + (r.resets or 0)
        if (r.delayMs or 0) > 0 then dsum, dn = dsum + r.delayMs, dn + 1 end
    end
    table.sort(all)
    return string.format('p50=%d p95=%d max=%d n=%d delayMs=%d late=%d resets=%d puppets=%d',
        math.floor(q(all, 0.5) + 0.5), math.floor(q(all, 0.95) + 0.5), math.floor((all[#all] or 0) + 0.5), #all,
        dn > 0 and math.floor(dsum / dn + 0.5) or 0, late, resets, puppets)
end

return M
