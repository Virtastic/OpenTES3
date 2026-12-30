-- Snapshot interpolation buffer for remote-player puppets (M1) and shared NPCs.
-- Poses arrive at ~15 Hz near, 5 Hz mid (server rebroadcast tick 66 ms); the puppet renders
-- the stream a little behind real time so there is almost always a pair of snapshots to
-- interpolate between -- network jitter turns into smooth motion instead of stutter.
local shortestArc = require('scripts.mp.shared').shortestArc

local Interp = {}
Interp.__index = Interp

-- HOW FAR BEHIND, ADAPTIVE. It used to be a constant, cut to 40 ms (BELOW one 66 ms batch
-- interval) to win s172's time-lag bar on the LAN builder (#175). On a real connection that
-- left no buffer at all: every late or bunched pose stalled the puppet, then it lurched to
-- catch up -- players called NPCs "jerky" and movement "rubber-bandy". The delay is now what
-- THIS stream needs: the mean gap between arrivals plus two mean deviations of it, so a steady
-- LAN link settles near one interval (~85 ms) and a jittery one buys itself more buffer. A
-- 5 Hz mid-tier NPC gets ~250 ms and moves smoothly instead of hopping every 200 ms.
local MIN_DELAY = 0.04
local MAX_DELAY = 0.30
local START_DELAY = 0.10 -- before two arrivals have been seen
local GAP_MAX = 0.5 -- a longer silence is a stop, a cell load or a tier change: not jitter
local GAP_GAIN = 1 / 8 -- the TCP-RTO smoothing for the mean and the deviation
local MARGIN = 0.01 -- always a hair more than the arrival statistics say
local PULL = 0.1 -- how fast a sample's playout time follows its arrival time
local SLEW = 0.1 -- seconds of delay change per second: render time runs at 90-110%, never jumps
local MAX_SNAPSHOTS = 16 -- ~1s of history at 15 Hz
-- A LATE POSE IS NOT A STOP. Even with the adaptive buffer a pose can arrive later than it
-- allows, and the target would freeze on the newest sample: the speed feed-forward read 0 and
-- the puppet slowed toward a point that had stopped. Carry on along the last step for at most
-- this long; a real stop then overshoots by <= ~22 u at a run, comfortably under puppet.lua's
-- STEER_START (24 u).
local EXTRAP_S = 0.09
-- How fast the stamp-to-clock offset may RISE per stamped sample (falling is immediate): ~5 s
-- to follow a lasting change in lag at 20 Hz, slow enough that one late pose does not move it.
local OFF_CREEP = 0.01

function Interp.new()
    return setmetatable({ buf = {}, mean = nil, dev = 0.01, cur = START_DELAY, lastNow = nil, off = 0, out = {}, flight = {} }, Interp)
end

-- s = {t=arrival realTime, x=, y=, z=, yaw=, pitch=, flags=, animVel=, st=sender ms mod 65536 (optional), stride= (optional)}
--
-- THE SAMPLE'S TIME IS WHEN IT WAS MADE, NOT WHEN IT ARRIVED. The server generates poses evenly
-- (one per batch interval) but they reach us bunched and late; stamping each with its arrival
-- time wrote that jitter into the rendered SPEED (equal steps over 33 ms then 99 ms read as
-- 280 then 93 u/s). A sample's time is therefore the previous one's plus the mean gap, pulled a
-- little toward its arrival and never later than it (it cannot have been made after it arrived).
-- The buffer delay below covers whatever lateness is left.
function Interp:push(s)
    local buf = self.buf
    local last = buf[#buf]
    s.at = s.t
    if last then
        local gap = s.at - last.at
        if gap > 0.005 and gap < GAP_MAX then
            if self.mean == nil then
                self.mean = gap
            else
                self.dev = self.dev + (math.abs(gap - self.mean) - self.dev) * GAP_GAIN
                self.mean = self.mean + (gap - self.mean) * GAP_GAIN
            end
            local st = last.t + self.mean
            st = st + (s.at - st) * PULL
            s.t = math.min(s.at, math.max(st, last.t + 0.005))
        end
    end
    -- STAMPED BY THE SENDER (s.st, ms mod 65536: the peer's NPC poses, netmanager.cpp): the spacing
    -- between samples is then KNOWN, not estimated, and replaces the estimate above. Sample time =
    -- the stamp on our clock (s.su) plus an offset that follows the least-delayed arrival -- it
    -- drops to a smaller lag at once and creeps up after a route or clock change -- so it is never
    -- later than the arrival itself. An unstamped sample (a player's pose), a backwards or repeated
    -- stamp, or a gap past GAP_MAX keeps the estimate and re-bases the stamp clock on it.
    if s.st then
        local d = (last and last.su and last.st) and ((s.st - last.st) % 65536) / 1000 or 0
        if d > 0 and d < GAP_MAX then
            s.su = last.su + d
            local off = s.at - s.su
            if off < self.off then self.off = off else self.off = self.off + (off - self.off) * OFF_CREEP end
            s.t = math.max(s.su + self.off, last.t + 0.001)
        else
            s.su, self.off = s.t, 0
        end
    end
    -- OT3-2651: A FULL BUFFER USES ITS OLDEST SAMPLE AGAIN. Kept, the event's own table lived for about a second: long
    -- enough for the collector to take it for a lasting one, so in a crowd they piled up for a full collection, which is
    -- one stop of the page. No list of fields: whatever the old pose had and the new one has not is wiped (puppet.lua's
    -- mark jumpSeen among it), so a field added to the poses later cannot stay behind from 16 poses ago.
    if #buf >= MAX_SNAPSHOTS then
        local o = table.remove(buf, 1)
        for k in pairs(o) do if s[k] == nil then o[k] = nil end end
        for k, v in pairs(s) do o[k] = v end
        s = o
    end
    buf[#buf + 1] = s
end

function Interp:newestTime()
    local buf = self.buf
    return #buf > 0 and buf[#buf].t or nil
end

-- The delay this stream wants right now, and the (slewed) one actually in use.
function Interp:wantedDelay()
    if self.mean == nil then return START_DELAY end
    return math.min(MAX_DELAY, math.max(MIN_DELAY, self.mean + 2 * self.dev + MARGIN))
end

function Interp:delay()
    return self.cur
end

-- Move the delay in use toward the wanted one by at most SLEW x the time that has passed.
local function advance(self, now)
    local last = self.lastNow
    self.lastNow = now
    local want = self:wantedDelay()
    if not last then
        self.cur = want
        return
    end
    local step = SLEW * math.min(math.max(now - last, 0), 0.25)
    self.cur = self.cur + math.max(-step, math.min(step, want - self.cur))
end

-- Pose at render time rt: linear position interpolation between the bracketing snapshots,
-- extrapolated for at most EXTRAP_S past the newest. The heading turns between the two the short way round, as the
-- place moves (finding 1754: at the newer sample's at once, a turning body jerked once per pose, 13 degrees at a time,
-- and stood in between, its turning step stopping with it). Pitch and flags are the newer sample's. nil when the buffer is empty. A pose between two
-- samples is written into `out`, the stream's own table: a new one a frame for every copy in a crowd
-- was the largest garbage the scripts made.
-- Finding 1917: the pace past the newest sample is the last step over the time it took, and never over less than the mean
-- gap of the stream. After a silence the sender's times are laid 1 ms apart on our clock (push: never before the last
-- one), and 7 u in 1 ms, carried on for EXTRAP_S, threw an NPC hundreds of units ahead, to be fetched back.
local function sample(self, rt, out)
    local buf = self.buf
    local n = #buf
    if n == 0 then return nil end
    if rt <= buf[1].t then return buf[1] end
    for i = n, 1, -1 do
        if buf[i].t <= rt then
            local a, b = buf[i], buf[i + 1]
            if not b then
                local p, h = buf[i - 1], math.min(rt - a.t, EXTRAP_S)
                if not p or h <= 0 or a.t - p.t < 1e-3 then return a end
                local k = h / math.max(a.t - p.t, self.mean or 0) -- finding 1917
                out.t = rt
                out.x, out.y, out.z = a.x + (a.x - p.x) * k, a.y + (a.y - p.y) * k, a.z + (a.z - p.z) * k
                out.yaw, out.pitch, out.flags, out.animVel = a.yaw, a.pitch, a.flags, a.animVel
                return out
            end
            local k = (rt - a.t) / math.max(b.t - a.t, 1e-6)
            out.t = rt
            out.x, out.y, out.z = a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k
            out.yaw, out.pitch, out.flags, out.animVel = b.yaw, b.pitch, b.flags, b.animVel
            if a.yaw and b.yaw then out.yaw = b.yaw - shortestArc(b.yaw - a.yaw) * (1 - k) end
            return out
        end
    end
    return buf[n]
end

-- The place alone, with the same sums: x, y, z.
local function sampleXYZ(self, rt)
    local buf = self.buf
    local n = #buf
    local first = buf[1]
    if rt <= first.t then return first.x, first.y, first.z or 0 end
    for i = n, 1, -1 do
        local a = buf[i]
        if a.t <= rt then
            local b = buf[i + 1]
            if not b then
                local p, h = buf[i - 1], math.min(rt - a.t, EXTRAP_S)
                if not p or h <= 0 or a.t - p.t < 1e-3 then return a.x, a.y, a.z or 0 end
                local k = h / math.max(a.t - p.t, self.mean or 0) -- finding 1917
                return a.x + (a.x - p.x) * k, a.y + (a.y - p.y) * k, a.z + (a.z - p.z) * k
            end
            local k = (rt - a.t) / math.max(b.t - a.t, 1e-6)
            return a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k
        end
    end
    return buf[n].x, buf[n].y, buf[n].z or 0
end

-- Target pose at (now - delay). Called once a frame by the puppet: it also moves the delay.
-- THE TABLE IS THE STREAM'S OWN and is written again by the next call: copy what must outlive the frame.
-- `ahead` (seconds, may be nil): how long until what is ordered now is on the screen (see moved). The pose
-- of THAT moment, as far as the stream already knows it and never past its newest sample.
function Interp:target(now, ahead)
    local n = #self.buf
    if n == 0 then return nil end
    advance(self, now)
    local rt = now - self.cur
    if ahead and ahead > 0 then rt = rt + math.max(0, math.min(ahead, self.buf[n].t - rt)) end
    self.rt, self.rtNow = rt, now
    return sample(self, rt, self.out)
end

-- OT3-1063 finding 1405: WHAT IS ORDERED IS NOT YET WHAT IS SEEN. In the browser physics has a thread of its
-- own (async num threads = 1), so a body stands, one frame longer, where it stood before its last order. A
-- puppet that measured its gap from there ordered the same correction twice. The part of the gap closed per
-- frame is frame length / CATCHUP_S: a sixth at 60 fps, two thirds at 10, all of it at 6, and there every NPC
-- ran past its place, walked back and ran past it again. So each order is kept until the body shows it.
--   ordered(vx, vy): the ground speed (u/s) asked for this frame; 0, 0 when none.
--   moved(x, y, dt, lag): at the start of the next frame. `dt`: the time that order was carried out for;
--     `lag`: the frames between an order and the body showing it (the engine's word: 0 or 1). Returns the way
--     (x, y) the body still has to go by itself. A body that did not do what it was told (a wall, a crowd)
--     is not credited with what it is told now either.
local FLIGHT_MAX = 3
function Interp:ordered(vx, vy)
    local f = self.flight
    f.vx, f.vy = vx, vy
end
function Interp:moved(x, y, dt, lag)
    local f = self.flight
    for i = FLIGHT_MAX, 2, -1 do f[i], f[-i] = f[i - 1] or 0, f[1 - i] or 0 end
    f[1], f[-1] = (f.vx or 0) * dt, (f.vy or 0) * dt
    f.vx, f.vy = 0, 0
    local mx, my = x - (f.x or x), y - (f.y or y)
    f.x, f.y, f.mx, f.my = x, y, mx, my
    self.frame = (self.frame or dt) + (math.min(dt, 0.25) - (self.frame or dt)) * GAP_GAIN
    lag = math.min(lag or 0, FLIGHT_MAX - 1)
    if lag <= 0 then return 0, 0 end
    local ix, iy = 0, 0
    for i = 1, lag do ix, iy = ix + f[i], iy + f[-i] end
    local ex, ey = f[lag + 1], f[-lag - 1]
    local e2 = ex * ex + ey * ey
    if e2 > 1 then
        local did = (mx * ex + my * ey) / e2
        if did < 0.3 then did = math.max(0, did); ix, iy = ix * did, iy * did end
    end
    return ix, iy
end

-- OT3-1063 finding 1407: A FRAME THAT TOOK LONG. The engine's next step runs for as long as this frame took, 0.2 s at
-- most, while the NPC went on for all of it. `beat`, once a frame before the order: how long that step will be (self.next)
-- and which part of the full speed to ask for (the result, 1 or less). After one long frame among short ones a body
-- would go the whole of it in one picture, a jump; it goes a little faster than its pace instead for a few.
-- After a pause of FROZEN_S or more there is nothing to walk: `thawed`, asked once a frame, is true in the frame the
-- places it missed have come in, and a body left behind is then put where it belongs.
local STEP_MAX = 0.2 -- engine.cpp maxSimulationInterval
local STEP_MIN = 0.07 -- a step this long is never cut: it is 10 u at a walk, 21 at a run
local FROZEN_S = 0.8
function Interp:beat(now, dt)
    local real = self.beatAt and now - self.beatAt or dt -- (a copy that rested has not been asked meanwhile)
    self.beatAt = now
    self.next = math.min(real, STEP_MAX)
    if real >= FROZEN_S then self.frozenAt = now end
    local pace = self.pace or self.next
    self.pace = pace + (math.min(self.next, 2 * pace + 0.01) - pace) * GAP_GAIN
    return math.min(1, math.max(1.5 * pace, STEP_MIN) / math.max(self.next, 0.001))
end
function Interp:thawed(now)
    local b, at = self.buf, self.frozenAt
    if at == nil or #b == 0 then return false end
    if now - at > 0.5 then -- nothing came: it stands still
        self.frozenAt = nil
        return false
    end
    if b[#b].at <= at then return false end
    self.frozenAt = nil
    -- Places without the sender's time all came at once: only the last of them says where the body is.
    if b[#b].st == nil then self.buf = { b[#b] } end
    return true
end

-- Has the target stopped changing until the next push? Render time is past the newest sample and its
-- extrapolation, and the delay in use has reached the wanted one.
function Interp:settled(now)
    local s = self.buf[#self.buf]
    return s ~= nil and now - self.cur - s.t >= EXTRAP_S and math.abs(self:wantedDelay() - self.cur) < 1e-9
end

-- OT3-3165: WHERE IN ITS STRIDE THE CREATURE IS at the drawn moment (mwmp/stride.hpp: the gait, 0 to 7, plus the part of
-- the loop that is over), and how many turns a second it makes. nil when the poses do not say, when the gait changes
-- between two of them, and when they lie so far apart that a quick walker may have made a whole turn in between.
local STRIDE_GAP = 0.12
function Interp:stride(now)
    local buf, rt = self.buf, now - self.cur
    for i = #buf, 1, -1 do
        local a, b = buf[i], buf[i + 1]
        if a.t <= rt then
            if not b then a, b = buf[i - 1], a end -- past the newest: on as between the last two
            if not (a and a.stride and b.stride) then return nil end
            local gait, d = math.floor(a.stride), b.t - a.t
            if math.floor(b.stride) ~= gait or d < 0.01 or d > STRIDE_GAP then return nil end
            local part = (b.stride - a.stride) % 1
            if part > 0.5 then return nil end -- it began its stride anew
            return gait + (a.stride - gait + part / d * (math.min(rt, b.t + EXTRAP_S) - a.t)) % 1, part / d
        end
    end
    return nil
end

-- Ground speed (u/s) of the rendered path at `now`: the same delayed target the puppet steers to,
-- over SPEED_WINDOW so one jittery arrival time cannot spike it. 0 with fewer than two samples.
local SPEED_WINDOW = 0.1
function Interp:speed(now)
    if #self.buf < 2 then return 0 end
    local ax, ay = sampleXYZ(self, now - self.cur - SPEED_WINDOW)
    local bx, by = sampleXYZ(self, now - self.cur)
    return math.sqrt((bx - ax) ^ 2 + (by - ay) ^ 2) / SPEED_WINDOW
end

-- Ground velocity (u/s, x and y) of the rendered path at `now`. 0,0 with fewer than two samples.
-- puppet.lua uses its direction to tell "ahead of a walking target" from "behind it".
-- OT3-1063 finding 579: CENTRED ON THE DRAWN MOMENT, half of SPEED_WINDOW each side. Over the window BEFORE it
-- the speed was 50 ms old: a friend who stopped was still running for 100 ms, so their copy ran on past them and
-- walked back, at every stop. The later half is already here: that is what the playout delay is for (and
-- sample() carries the last step on when it is not).
function Interp:velocity(now)
    if #self.buf < 2 then return 0, 0, 0 end
    local rt = self.rtNow == now and self.rt or now - self.cur
    local ax, ay, az = sampleXYZ(self, rt - SPEED_WINDOW / 2)
    local bx, by, bz = sampleXYZ(self, rt + SPEED_WINDOW / 2)
    -- third value: the vertical rate, for a flying or swimming copy (flyControls, finding 380)
    return (bx - ax) / SPEED_WINDOW, (by - ay) / SPEED_WINDOW, (bz - az) / SPEED_WINDOW
end

-- The forward/side controls that move a body facing `yaw` along the world vector (cx, cy) u/s,
-- as fractions of `top` (its walk/run speed), capped at `cap`. MW yaw: 0 = +Y, clockwise, so
-- forward = (sin, cos) and right = (cos, -sin). Lets a puppet keep the server's facing while it
-- moves any direction -- a creature backing off or side-stepping in a fight, still facing you.
function Interp.bodyControls(cx, cy, yaw, top, cap)
    local want = math.sqrt(cx * cx + cy * cy)
    if want < 1e-3 or not top or top <= 0 then return 0, 0 end
    local frac = math.min(cap or 1.25, want / top)
    local fx, fy = math.sin(yaw), math.cos(yaw)
    return frac * (cx * fx + cy * fy) / want, frac * (cx * fy - cy * fx) / want
end

-- OT3-3165: A STRIDE HAS MOMENTS WITHOUT MOVEMENT. While its creature's body stands between two surges (a kwama forager's for
-- most of a second) a copy that is where it belongs has nothing to do; ordered to stand, or a hair back, it went over to
-- standing or to walking backwards and began its stride anew at the next surge. It gets the least movement the way its gait goes.
function Interp.holdGait(fwd, side, stride)
    local way = math.floor(stride) % 4 -- mwmp/stride.hpp strideKind: forward, back, left, right
    local along, across = way < 2 and fwd or side, way < 2 and side or fwd
    if way == 1 or way == 2 then along = -along end
    along = math.max(0.01, along)
    -- (No more across than leaves it in this gait: character.cpp steps sideways past twice as much.)
    local most = way < 2 and along or 0.4 * along
    across = math.max(-most, math.min(most, across))
    if way == 1 or way == 2 then along = -along end
    if way < 2 then return along, across end
    return across, along
end

-- The ground speed those controls give a body whose top speed is `top`: what `moved` counts.
function Interp:orderedControls(fwd, side, yaw, top, pitch)
    local fx, fy = math.sin(yaw), math.cos(yaw)
    local f = fwd * (pitch and math.cos(pitch) or 1)
    self:ordered((fx * f + fy * side) * top, (fy * f - fx * side) * top)
end

-- OT3-1063 finding 380: A FLYING OR SWIMMING BODY MOVES ALONG ITS PITCHED HEADING. The engine
-- turns a levitating or swimming actor's movement by its pitch as well as its yaw
-- (mwphysics/movementsolver.cpp): forward = (sin y cos p, cos y cos p, -sin p), positive pitch
-- looking down; sideways stays level. Flat controls (bodyControls) therefore could not lift or
-- sink a copy: a friend levitating straight up left it on the floor until the distance snap.
-- Returns forward and side controls plus the PITCH to hold, chosen so the forward axis carries
-- the vertical part of (cx, cy, cz) u/s and the forward part of the flat velocity; capped at `cap`.
function Interp.flyControls(cx, cy, cz, yaw, top, cap)
    if not top or top <= 0 then return 0, 0, 0 end
    local fx, fy = math.sin(yaw), math.cos(yaw)
    local hf = cx * fx + cy * fy -- flat velocity along the heading
    local hs = cx * fy - cy * fx -- and across it
    cz = cz or 0
    local pitch = 0
    local along = hf
    if math.abs(cz) > 1e-3 then
        local mag = math.sqrt(hf * hf + cz * cz)
        local sign = hf < 0 and -1 or 1
        along = sign * mag
        -- forward * cos p = hf, -forward * sin p = cz
        local h = math.abs(hf) -- >= 0, so atan(y / h) is the angle; level when h is 0 is +-90 degrees
        pitch = h > 1e-6 and math.atan(-cz * sign / h) or (cz * sign > 0 and -math.pi / 2 or math.pi / 2)
        local lim = math.rad(89)
        pitch = math.max(-lim, math.min(lim, pitch))
    end
    local want = math.sqrt(along * along + hs * hs)
    if want < 1e-3 then return 0, 0, pitch end
    local frac = math.min(cap or 1.25, want / top)
    return frac * along / want, frac * hs / want, pitch
end

-- OT3-903: THE GAP AN NPC PUPPET'S FAR-GAP SNAP MEASURES, IN 3D. It was the flat distance, and
-- the 3D distance snap is 256 u: a copy that dropped through a floor or a deck straight under
-- where its holder stands (a flat gap of a few units, 150-255 u down) was never put back. The
-- quest matrix drew Blatta Hateria in Ebonheart's harbour at z -154, 240 u under the longboat
-- deck she stands on (86), on every approach of two runs (fb598a53, f8a771dc). Returns the gap
-- and whether it is a FLOOR gap (the flat part alone would not have counted), for the line.
function Interp.farGap(dx, dy, dz, farGap)
    local flat = math.sqrt(dx * dx + dy * dy)
    local gap = math.sqrt(dx * dx + dy * dy + (dz or 0) * (dz or 0))
    return gap, flat <= farGap and gap > farGap
end

function Interp:clear()
    self.buf = {}
    self.mean = nil
    self.dev = 0.01
    self.cur = START_DELAY
    self.lastNow = nil
    self.off = 0
    self.rtNow = nil
    self.flight = {}
    self.frozenAt = nil
end

return Interp
