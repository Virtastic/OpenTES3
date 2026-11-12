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
