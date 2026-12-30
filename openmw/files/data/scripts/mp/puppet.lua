-- Puppet (M1 players + M4 shared NPCs): controls-driven remote actor.
-- Attached by global.lua via obj:addScript('scripts/mp/puppet.lua', {playerId=<u16>}) for
-- remote PLAYERS, or {actorKey=<refKey>} for cell NPCs when this client is NOT the cell's
-- authority holder. Consumes MP_Pose events (routed per-puppet from MP_MoveBatch /
-- ActorMoveBatch) into an interpolation buffer and STEERS toward the 100 ms-delayed target
-- through self.controls — the engine's own movement solver drives animation/collision, so
-- puppets walk/run/jump like real actors instead of gliding between set positions. On
-- divergence it asks global.lua for a teleport via mpSnapRequest.
local core = require('openmw.core')
local rxMirrorAt = 0 -- the puppetRx debug mirror, rate-limited
local self = require('openmw.self')
local types = require('openmw.types')
local I = require('openmw.interfaces')
-- openmw.mp is available in LOCAL scripts too (luabindings.cpp registers it for every context);
-- puppet.lua needs it only for setPuppet, which is why it was not imported before.
local mp = require('openmw.mp')

local Interp = require('scripts.mp.interp')
local Drift = require('scripts.mp.drift') -- OT3-278: player puppets' drift telemetry
local drift = nil -- created on the first player pose
local shared = require('scripts.mp.shared')
local guard = require('scripts.mp.guard') -- OT3-278
local EffectFx = require('scripts.mp.effectfx') -- OT3-1063 finding 012: what relayed magic shows here

-- G2 render LOD. tier arrives stamped on each MP_Pose by global.lua (which knows where the
-- local player is); 0 = near, 1 = mid, 2 = far.
--
-- NEAR is the full-fidelity path: steer through self.controls so the engine's own movement
-- solver produces real walk/run animation, collision and footing.
--
-- MID and FAR stop driving controls entirely and reposition instead. This is the whole
-- saving: an actor that is never commanded to move stands in an idle animation and does no
-- per-frame movement solve, whereas a steered one runs the character controller, blends
-- locomotion animation and sweeps physics every single frame. What it costs is smooth
-- motion for that avatar — which is why the thresholds widen with distance, where a
-- reposition covers fewer pixels and reads as normal movement.
local TIER_NEAR, TIER_MID = 0, 1
-- Units of divergence tolerated before asking for a teleport, and the minimum gap between
-- teleports, per tier.
--
-- These are wide on purpose, and the reason is counter-intuitive enough to record: a
-- REPOSITION IS MORE EXPENSIVE THAN STEERING. A mid tier tuned to teleport about once a
-- second measured WORSE than doing nothing clever at all, because ~30 actors/second were
-- being re-placed in the world. The saving comes from repositioning RARELY, not from
-- skipping the character controller, so a tighter threshold does not buy accuracy: it buys
-- a slower client.
--
-- The absolute figures that observation was first made against were taken on a contended
-- box and were an order of magnitude too high; see server/README.md for the corrected
-- idle-box numbers (0.177 ms/avatar fully simulated vs 0.086 ms with the cap). The ORDERING
-- held up on re-measurement — frequent repositioning is still the expensive path — which is
-- why these thresholds stay wide.
-- Near tier 256, not 128: on a lossy link any stall >= 350 ms at run speed crossed 128 and
-- the puppet teleported at every 1 s cooldown (#211).
local SNAP_BY_TIER = { [0] = 256, [1] = 1024, [2] = 2048 }
local SNAP_COOLDOWN_BY_TIER = { [0] = 1.0, [1] = 2.0, [2] = 3.0 }
local RUN_HOLD_S = 0.3 -- keep the run flag this long after the target stops advancing (#211: anim popping per burst)
local runUntil = 0
local STUCK_SECONDS = 0.7 -- commanded to move but no progress this long -> snap
-- WEDGED, NOT FROZEN. "No progress" used to mean "moved under 1 unit", and a body that is
-- swimming (it bobs) or scraping along a ledge moves a few units every frame without ever
-- arriving: a friend's copy ran in place at a shoreline 130-250 u from where they really
-- stood, for 20 s, under the 256 u snap and exempt from the far-gap snap (players are), while
-- their own screen had them at the mudcrab (two-browser capture, 2026-10-19). Judged over a
-- window instead: steering more than WEDGE_GAP off and covering under WEDGE_MIN_MOVE in
-- WEDGE_S (a steered puppet that far off runs at well over 150 u/s), or -- the target standing
-- -- not closing the gap by WEDGE_MIN_CLOSE in that time. Either is a body that cannot get
-- there by walking; it is put there. (Player puppets: NPCs and creatures have the far-gap snap.)
local WEDGE_GAP = 48
local WEDGE_S = 1.0
local WEDGE_MIN_MOVE = 24
local WEDGE_MIN_CLOSE = 16
local wedgeAt, wedgePos, wedgeGap = nil, nil, nil
local wedgeSeen = nil -- last frame the check ran: a skipped frame (parked, far tier, snapped) restarts the window
-- OT3-1006: ...UNLESS IT IS OUR OWN BODY THAT STANDS ON THE SPOT. A party follow lands the
-- member on the leader's very spot (social.ts partyFollow), as a vanilla companion lands on the
-- player's, and two players can also simply walk onto each other. Two bodies cannot share a spot:
-- the friend's copy is held a body's width off (57 u on 0ed264dd's s992, at the Balmora port), so
-- the wedge check fired every 2 s for as long as both stood there, teleported the copy into our
-- body and saw it shoved straight back, and in between it ran in place against us. A friend who
-- stands still on our spot is held where it stands, beside us, facing the friend's way: no snap,
-- no steering. Stepping off the spot frees it and the copy walks onto it.
local MY_SPOT = 64     -- flat: a target this close to our own body is a spot a second body cannot take
local MY_SPOT_DZ = 128 -- ...on our level (a deck above or a cellar under us is another spot)
local BESIDE_ME = 112  -- and a copy this close to that target is already as close as it can get
local nearbyOk, nearby = pcall(require, 'openmw.nearby')
-- Is `target` the spot our own player stands on? (Only asked for a still friend's copy near it.)
local function onMySpot(target)
    if not nearbyOk or type(nearby) ~= 'table' then return false end
    local ok, me = pcall(function() return nearby.players and nearby.players[1] end)
    if not ok or not me then return false end
    local okP, p = pcall(function() return me.position end)
    if not okP or not p then return false end
    local dx, dy, dz = target.x - p.x, target.y - p.y, (target.z or p.z) - p.z
    return math.sqrt(dx * dx + dy * dy) < MY_SPOT and math.abs(dz) < MY_SPOT_DZ
end
-- A GAP THAT WILL NOT CLOSE IS A SNAP, moving or not (s120/s157 #175-#179: a fighting NPC's puppet sat
-- 260 u from the peer's real NPC, under the 256 u distance snap, swaying enough that the stuck detector
-- (which only sees a body that does not move) never fired; the player swung at where they saw her and
-- the peer's blows landed on air). Beyond FAR_GAP for FAR_SNAP_S straight -> ask for the position.
local FAR_GAP = 128
local FAR_SNAP_S = 2.0
local farSince = nil
-- OT3-1063 finding 456: AS FAST AS THE FRIEND, WHATEVER MAKES THEM FAST. The bars carry a friend's
-- BASE Speed (backlog 134) and nothing else that sets a pace: not their Athletics (a run is walk x
-- (1.75 + Athletics / 100)), not a potion, a spell or the Boots of Blinding Speed. A friend more than
-- PUPPET_MAX_SPEED faster than this body ran away from it and it was teleported after them at every
-- 256 u (live, nine days: in 8-21% of one player's ten-second windows). The stream already says how
-- fast they go: when it has outrun this body's own top speed for PACE_S straight, the body's Speed
-- is raised to it (this screen's copy only; nothing of it goes on the wire). Never lowered again: the
-- controls are a fraction of the top speed, so a slower friend is simply a smaller fraction.
-- (One table, `friend`, for findings 456-458: onUpdate is at Lua 5.1's limit of 60 upvalues.)
local friend = {
    PACE_S = 0.3,
    PACE_MAX = 1500, -- u/s: past anything a player runs or flies; a glitch in the stream is not a pace
    paceExtra = 0, -- Speed points this body needs on top of `statSpeed`, the base Speed the bars say
}
function friend.applySpeed()
    pcall(function()
        local sp = types.Actor.stats.attributes.speed(self)
        friend.statSpeed = friend.statSpeed or sp.base
        local want = friend.statSpeed + friend.paceExtra
        if sp.base ~= want then sp.base = want end
    end)
end
-- `v`: how fast the friend goes; `top`: how fast this body can. Returns the top speed to steer with.
function friend.keepPace(now, v, top)
    if v <= top or v > friend.PACE_MAX then friend.paceSince = nil; return top end
    if not friend.paceSince then friend.paceSince, friend.paceSum, friend.paceN = now, 0, 0 end
    friend.paceSum, friend.paceN = friend.paceSum + v, friend.paceN + 1
    if now - friend.paceSince < friend.PACE_S then return top end
    local mean = friend.paceSum / friend.paceN
    friend.paceSince = nil
    local okS, cur = pcall(function() local sp = types.Actor.stats.attributes.speed(self); return sp.modified or sp.base end)
    if not okS or type(cur) ~= 'number' then return top end
    local lo, hi = tonumber(core.getGMST('fMinWalkSpeed')) or 100, tonumber(core.getGMST('fMaxWalkSpeed')) or 200
    if hi <= lo then return top end
    -- walk = lo + Speed / 100 x (hi - lo), and a run or a swim is a multiple of it
    friend.paceExtra = friend.paceExtra + (mean / top - 1) * (lo * 100 / (hi - lo) + cur)
    friend.applySpeed()
    return mean
end
-- OT3-1063 finding 458: THE FLOOR UNDER A FRIEND. A friend's copy is exempt from the far-gap snap (a
-- slow link trails flat, s172 #180), and stuck and wedged read the flat gap too: a copy that slipped
-- off a bridge, or stood under the ledge its friend had jumped onto, walked along underneath them for
-- good, up to 256 u down. A friend on the level (not mid-jump, falling or climbing) FLOOR_GAP or more
-- above or below their copy for FLOOR_S is on another floor: ask for the spot. When that does not
-- hold (a lift that never came on this screen) the wait doubles, so the copy does not pop every second.
friend.FLOOR_GAP = 48
friend.FLOOR_S = 1.0
friend.FLOOR_S_MAX = 16.0
friend.floorWait = friend.FLOOR_S
-- `dz`: friend above (+) or below (-) the body; `vz`: how fast they climb. True: ask for the spot.
function friend.offFloor(now, dz, vz)
    if math.abs(dz) <= friend.FLOOR_GAP or math.abs(vz or 0) >= 20 then friend.floorSince = nil; return false end
    friend.floorSince = friend.floorSince or now
    if now - friend.floorSince <= friend.floorWait then return false end
    local again = friend.floorAt and now - friend.floorAt < friend.floorWait + 5
    friend.floorWait = again and math.min(friend.FLOOR_S_MAX, friend.floorWait * 2) or friend.FLOOR_S
    friend.floorSince, friend.floorAt = nil, now
    return true
end
-- OT3-1063 finding 457: A FRIEND WHO STOPPED IS DRAWN WHERE THEY STOPPED. Past the near tier the
-- body only moves by the tier's distance snap, so one who stood still was drawn up to 1024 u (mid) or
-- 2048 u (far) from where they stood, for as long as they stood there (live: 550-1372 u, 30 s). One
-- reposition when they come to rest; repositioning stays rare, as the tiers intend. At rest = the
-- newest pose has not moved (a pose is relayed when it changes, so a silent stream is a friend at rest
-- too). Three tries a stop: a spot that does not hold is not asked for again until they move.
friend.SETTLE_GAP = 48
friend.SETTLE_S = 1.0
-- `nw`: the newest pose; `gap`: how far the body is. The caller counts a try once its snap was sent.
function friend.settled(now, nw, gap)
    if not (nw and nw.x) then return false end
    local r = friend.rest
    if not r or (nw.x - r.x) ^ 2 + (nw.y - r.y) ^ 2 + (nw.z - r.z) ^ 2 > 16 * 16 then
        friend.rest = { x = nw.x, y = nw.y, z = nw.z, since = now, tries = 0 }
        return false
    end
    return now - r.since > friend.SETTLE_S and r.tries < 3 and gap > friend.SETTLE_GAP
end
-- A HAIR OF TURN IS A TURN. A biped is in its turn state for ANY non-zero rotation and plays the turn clip at a speed
-- proportional to it (character.cpp effectiveRotation, turnSpeed): facing the server's heading to the last rounding
-- error, every puppet that had turned stood frozen mid-turn afterwards -- a friend's arm on turnleft1h at a fixed time
-- 1.5 s after a blow (s194, Jenkins #256), the 2026-10-21 re-shoot's "half-turned" pose. Under DEADBAND the body is
-- facing: no turn, so the stance's idle plays.
-- OT3-3330: ...ONCE THE HEADING STANDS. Held back while they were still turning, a turn slower than some 18 degrees a second
-- was given a degree at a time, and in between the engine left the turn state (0.05 s after the last turn): somebody who
-- looked round slowly trembled, 5 to 9 times a second.
friend.DEADBAND = 0.02 -- rad, ~1.1 degrees
friend.STILL = 1e-4 -- rad in a frame: one step of the wire's heading is a little less
function friend.turn(target, curYaw)
    local yaw = target.yaw or curYaw
    local err = shared.shortestArc(yaw - curYaw)
    local turning = friend.lastYaw ~= nil and math.abs(shared.shortestArc(yaw - friend.lastYaw)) >= friend.STILL
    friend.lastYaw = yaw
    return (turning or math.abs(err) >= friend.DEADBAND) and err or 0
end
friend.GAIT_KEEP_S = 0.3 -- the gait a creature's copy was last told goes on so long without a word of it (OT3-3165)
friend.STRIDE_MAX = 3 -- times the pace of its gait, for a copy in step with its creature (OT3-3165; mwmp/stride.hpp has the same)
-- OT3-1063 finding 1910: HOW THEY STAND: heading, look, sneaking and what is in the hands, for a friend's copy that is not
-- walked in this frame. The heading and the weapon were only given on the way to a place, so a copy that had arrived
-- before it was told (a place still loading: frames of a second and more) kept the ones it was made with.
function friend.stand(target, curYaw, curPitch, stance)
    mp.puppetControls(self, 0, 0, friend.turn(target, curYaw), false, (target.pitch or 0) - curPitch, false, shared.bit(target.flags, 1))
    friend.arms(target.flags, stance)
end
-- Posture: a friend with a sword out looks like it. Purely visual here -- the puppet never
-- swings (its controls.use stays 0); the peer's avatar does the hitting.
function friend.arms(flags, stance)
    local want = shared.bit(flags, 4) and types.Actor.STANCE.Weapon
        or (shared.bit(flags, 5) and types.Actor.STANCE.Spell or types.Actor.STANCE.Nothing)
    -- Finding 1902: what the first pose has out was out before we came: in the hand at once, without the drawing and its sound.
    local first = friend.armsSeen ~= true
    friend.armsSeen = true
    if stance == want then return end
    if first and want ~= types.Actor.STANCE.Nothing and mp.standReady then pcall(mp.standReady, self.object) end
    -- The engine refuses the spell stance on a body with nothing selected to cast, and a
    -- puppet knows no spells: a friend readying magic stood at ease on every other screen
    -- (s145). Any spell will do -- the puppet never casts; the pose is the point.
    if want == types.Actor.STANCE.Spell and not types.Actor.getSelectedSpell(self) then
        pcall(function()
            for _, rec in ipairs(core.magic.spells.records) do
                if rec.type == core.magic.SPELL_TYPE.Spell then
                    types.Actor.spells(self):add(rec.id)
                    types.Actor.setSelectedSpell(self, rec.id)
                    break
                end
            end
        end)
    end
    pcall(types.Actor.setStance, self, want)
end
-- OT3-1063 finding 1915: A HELD LINE IS NOT A TELEPORT. A lost packet holds every pose behind it for half a second and
-- more, and then they all come at once: a friend at 450 u/s was then more than the 256 u of the distance snap ahead and
-- their copy was teleported after them, up to 25 times a minute, while it could simply run on. As far as they run in
-- LINE_S it runs (a quarter faster than they do); a step in the stream itself (a door, a respawn: MP_Pose) is a teleport.
friend.LINE_S = 0.9
function friend.catchesUp(gap, tier, flying)
    if tier ~= TIER_NEAR or friend.leapt then return false end
    local ok, top = pcall(flying and types.Actor.getMaxSpeed or types.Actor.getRunSpeed, self)
    return ok and type(top) == 'number' and gap <= top * friend.LINE_S
end
local IDLE_TIMEOUT = 1.0 -- no snapshots this long -> stand still
local SNAP_COOLDOWN = 1.0 -- let a requested teleport land before asking again

-- TELL THE ENGINE THIS ACTOR'S DAMAGE IS NOT OURS TO APPLY.
--
-- Melee already routes correctly because the engine hands damage application to Lua (the `Hit`
-- event) and onHitIntercept below cancels it. MAGIC does not: mwmechanics/spelleffects.cpp
-- applies harmful effects itself in C++, and its only Lua notification is queued and returns
-- void, so nothing could veto it. Spell damage therefore never travelled — the caster's client
-- damaged its own puppet copy and the owner never heard, so the health bar flickered and
-- reverted on the next stats push.
--
-- mp.setPuppet marks this actor in a registry the damage site queries synchronously
-- (mwmp/puppets.hpp). Marked, the engine skips its local application and records the effect for
-- global.lua to forward to whoever owns the actor.
local playerId = nil -- set for remote-player puppets (declared here: markPuppet reads it)
local function markPuppet(on)
    local ok, err = pcall(function() mp.setPuppet(self.object, on) end)
    -- A PLAYER's body, not an NPC's (backlog 342): the crime/witness/sneak exemptions ask the
    -- registry rather than guessing from "no content file". setPuppet(false) unmarks both.
    if ok and on and playerId ~= nil then
        -- OT3-1063 (finding 022): and whose (the party rules ask for the friend behind it).
        pcall(function() mp.setPlayerPuppet(self.object, true, playerId) end)
    end
    do
        mp.set('puppetMark', ok and (on and 'marked' or 'unmarked') or ('failed:' .. tostring(err)))
    end
end

local actorKey = nil -- set for M4 NPC puppets (refKey the holder addresses)
-- DEGRADED (backlog 328): the peer is gone, this actor's own AI is back on, and the script
-- stays attached with the hit intercept armed, so a swing during the outage cancels exactly
-- as it does with a holder. Degraded mode is cosmetic: without it an outage kill was a
-- permanent per-screen divergence (alive for B, a lootable corpse for A, counted nowhere).
-- degradedKey remembers the address so the first pose after the peer returns re-arms.
local degraded = false
local degradedKey = nil
-- Backlog 310: the last local swing at this puppet; the stats drop it caused plays the feel.
local lastSwingAt, lastSwingPos, lastPunchSoundAt = 0, nil, 0
-- OT3-1220: blood for a blow somebody ELSE landed (a friend, an NPC). The watcher never gets
-- that CombatHit (it goes to the victim's owner), only the bar drop; magic that hurts arrives
-- as MP_EffectFx first, and the first MP_Stats after a spawn is a resync, not a blow.
local statsSeen, magicFxAt = false, 0
local OTHERS_BLOOD_MAGIC_WINDOW_S = 1.0
local function othersBloodPos()
    local box = self.object:getBoundingBox()
    -- Finding 1511: a body that is not drawn (a friend past the actors' range, no model yet) has no box, and blood at
    -- "above its middle" lay 1.4e38 units down: the page froze for good. Nobody sees such a body bleed.
    if not (box.halfSize.z > 0) then return nil end
    local util = require('openmw.util')
    return box.center + util.vector3(0, 0, box.halfSize.z * 0.4)
end
local SWING_FEEL_WINDOW_S = 1.0
local interp = Interp.new()
-- OT3-840: POSES ARE FOR THE CELL THE BODY STANDS IN NOW. The engine hands a local event to an
-- INACTIVE object's script all the same (LuaEvents::callEventHandlers), but no onUpdate runs
-- there, so the poses piled up in the buffer and the first frame after the body came into view
-- snapped it to the newest of them, in whatever cell it stood. A quest that moved this content
-- NPC for our character (brallionScript's PositionCell at TG_SS_GreedySlaver 10, OT3-271) put
-- our object in Fara's, inactive, while the Great Market's stream still posed it: walking into
-- Fara's stood Brallion inside the tavern at his market x/y, 151002 u off (s810). A pose taken
-- while inactive is dropped, the buffer starts over at onActive and onInactive, and a pose sent
-- before the activation (e.t, the global script's receive time) is dropped too: the first fresh
-- pose places the body (placed = false).
local activeSince = -math.huge
local function inactiveNow()
    local ok, on = pcall(function() return self:isActive() end)
    return ok and on == false
end
local lastSnapReq = 0
-- Steering hysteresis. STEER_START must stay comfortably above the distance a puppet can
-- cover in one frame at run speed, or stopping and starting chatter across the boundary and
-- the actor jitters on the spot.
local STEER_STOP = 4    -- within this, hold position and just face the right way
local STEER_START = 24  -- must have drifted this far before steering resumes
local steering = false
local stuckSince = nil
-- Has this puppet been PUT on its authoritative position yet, as opposed to having walked
-- toward it? Until the peer took this cell the engine's own AI was driving this actor, so at
-- attach it stands wherever that left it — anywhere up to the tier's snap threshold (128
-- units near) away from where the server says it is. Steering that gap instead of closing it
-- is what players see as an NPC twitching on the spot for a second before it "starts
-- working": the steer/hold boundary is 4 units, and a target that keeps moving pushes the
-- actor back and forth across it. The first target after attach therefore TELEPORTS, at any
-- distance; every later correction keeps the existing distance and cooldown rules.
local placed = false
local lastProgressPos = nil
-- OT3-2038: where the copy stands and whether it rests there (rest.park, by onUpdate). One table, as
-- `friend` is: onUpdate is at Lua 5.1's limit of 60 upvalues.
local rest = { on = false, n = 0 }
-- A remembered place { x, y, z }, written in place: a copy that moves remembers one every frame.
function rest.at(p, x, y, z)
    p = p or {}
    p[1], p[2], p[3] = x, y, z
    return p
end
function rest.off(p, x, y, z) return math.sqrt((x - p[1]) ^ 2 + (y - p[2]) ^ 2 + (z - p[3]) ^ 2) end
-- EVERY JUMP THE RENDER TIME PASSED, not the one sample a frame lands on. A jump rides ONE pose
-- (bit 2, ~66 ms of render time); read off the target once a frame, a client under 15 fps (9%
-- of prod telemetry windows, 2026-10) stepped over it and the friend never left the ground.
-- Each sample is marked once render time has passed it, NOT compared with the last scanned time:
-- interp.lua stamps a sample after a pause at last.t + mean (pulled toward arrival), which can be
-- BEHIND what was already scanned -- a friend who stood still for 0.3 s and jumped never left
-- the ground.
local jumpPrimed = false -- the first scan only marks: history is not played late
-- The use bit's edges AS RECEIVED, latched until a frame plays them (s171). A creature's bite
-- holds the bit for ONE peer frame (50 ms); read off the render-delayed target once per client
-- frame, that pulse fell between frames on any client under 20 fps and the rat bit the player
-- to death standing idle. Every pose is seen here, so no edge is lost to the frame rate.
local rxUse, pressLatch, releaseLatch = false, false, false

-- A SWING YOU CAN SEE. The pose stream carries the owner's use bit, and nothing here drew a
-- swing: a friend fighting beside you stood with the weapon out and the enemy took damage
-- from a statue. Setting controls.use would run this engine's real hit chain -- and land a
-- blow on the LOCAL player, who the peer is already hitting on the owner's behalf -- so this
-- is animation only, the same way MP_CastFx mirrors a cast. The group follows the weapon
-- in the right hand; hand-to-hand when there is none.
local SWING_GROUP_OF_TYPE = {
    ShortBladeOneHand = 'weapononehand', LongBladeOneHand = 'weapononehand',
    BluntOneHand = 'weapononehand', AxeOneHand = 'weapononehand',
    LongBladeTwoHand = 'weapontwohand', BluntTwoClose = 'weapontwohand', AxeTwoHand = 'weapontwohand',
    BluntTwoWide = 'weapontwowide', SpearTwoWide = 'weapontwowide',
    MarksmanBow = 'bowandarrow', MarksmanCrossbow = 'crossbow', MarksmanThrown = 'throwweapon',
}
-- Two halves, on the two edges of the owner's use bit: the wind-up on the PRESS (held at
-- 'max attack' until released), the blow on the RELEASE. Played as one clip on release the
-- wind-up began after the enemy had already taken the damage. In the spell stance the hands
-- glow instead of a weapon swinging (MP_CastFx adds the sound and the casting vfx).
-- `full`: press and release landed in one frame (a creature's bite always does): the whole blow.
-- PLAYBLENDED, NOT PLAYBLENDEDANIMATION. openmw.animation binds `playBlended(self, group, opts)`
-- (mwlua/animationbindings.cpp); playBlendedAnimation is the I.AnimationController wrapper's
-- name, and on the package it is nil. Every call here threw inside its pcall: no swing, bite,
-- cast pose or flinch ever played on a puppet, and the swish/blood after them never ran.
-- WHAT A FRIEND'S SWING LOOKS LIKE ON THIS SCREEN, measured. The clients could not report their
-- animation, so every fight scenario checked the use bit and the damage and none checked the
-- picture: the launch video (2026-10-20) shows a friend's sword held overhead through a whole
-- fight, the wind-up never followed by the blow, with every scenario green. One console line a
-- fixed time after each half: the group played, what the right arm is running and how far in,
-- and where the wind-up stops -- a blow that played is past that point, then back to idle.
local swingGroup, swingKind = nil, 'chop'
-- OT3-1063 finding 570: WHICH BLOW. Bits 6-7 of the pose that starts a swing; 0 (an engine without them) is a chop.
local SWING_KINDS = { 'chop', 'slash', 'thrust' }
local pressKind = nil
local swingProbes = {}
-- THE BLOW IS TWO SECTIONS, NOT ONE RANGE. A weapon group keeps chop, slash and thrust one after
-- another, and each attack's three follow-throughs (large, medium, small) back to back: in
-- WeaponOneHand, Chop Max Attack 316.333, Chop Hit 316.733, then Large/Medium/Small Follow
-- 316.8-317.933 (xbase_anim.kf). Played as one range to Small Follow Stop, a friend's blow ran 1.6 s
-- through all three recoveries (s194, Jenkins #254). The engine strikes to the hit, then jumps to
-- one follow section (character.cpp); so does this: the follow is queued for when the strike ends.
local followAt, followGroup = nil, nil
local function probeSwing(label)
    pcall(function()
        local anim = require('openmw.animation')
        local active = anim.getActiveGroup(self, anim.BONE_GROUP.RightArm)
        local t = active and anim.getCurrentTime(self, active)
        local stop = swingGroup and anim.getTextKeyTime(self, swingGroup .. ': ' .. swingKind .. ' max attack')
        print(string.format('[mp] swing probe %s group=%s active=%s time=%s windupStop=%s', label,
            tostring(swingGroup), tostring(active), t and string.format('%.3f', t) or 'nil',
            stop and string.format('%.3f', stop) or 'nil'))
    end)
end
-- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
-- s2228 (findings 1977 to 1979, 2100 to 2102): what the simulator's report of a blow on an enemy told this page, and what the page
-- then plays and shows. A line per blow; a fall of the fatigue alone is counted (`quiet`), not said.
friend.quiet = 0
function friend.later(s, fn) pcall(function() require('openmw.async'):newUnsavableSimulationTimer(s, function() pcall(fn) end) end) end
function friend.whoIs() return string.format('"%s" %s', tostring(self.object.recordId), tostring(self.object.id)) end
function friend.playing(sound) local ok, on = pcall(core.sound.isSoundPlaying, sound, self); return ok and on == true and 1 or 0 end
function friend.shows(what, s)
    friend.later(s, function()
        local anim = require('openmw.animation')
        local G = anim.BONE_GROUP
        print(string.format('[mp] blow shown %s %s floored=%s legs=%s left=%s', friend.whoIs(), what, tostring(mp.isFloored(self.object)),
            tostring(anim.getActiveGroup(self, G.LowerBody)), tostring(anim.getActiveGroup(self, G.LeftArm))))
    end)
end
function friend.sawBlow(data, hpDrop, ftDrop)
    -- `gap`: milliseconds since this body's last report: before finding 2101 never under 250 where it is sent.
    local now = core.getRealTime()
    local gap = friend.toldAt and string.format('%.0f', (now - friend.toldAt) * 1000) or 'none'
    friend.toldAt = now
    local thud = math.max(friend.playing('Hand To Hand Hit'), friend.playing('Hand To Hand Hit 2'))
    if not (hpDrop or data.kd or data.pn or data.arm or thud == 1) then
        if ftDrop then friend.quiet = friend.quiet + 1 end
        return
    end
    print(string.format('[mp] blow told %s hp=%.1f ft=%.1f drop=%s kd=%s pn=%s arm=%s gap=%s | wound=%s ring=%s thud=%s quiet=%s', friend.whoIs(),
        data.hp and data.hp.c or -1, data.ft and data.ft.c or -1, tostring(hpDrop == true), tostring(data.kd == true), tostring(data.pn == true),
        tostring(data.arm):gsub(' ', '_'), gap, friend.playing('Health Damage'), type(data.arm) == 'string' and friend.playing(data.arm) or 0, thud, friend.quiet))
    if data.kd == true then friend.shows('fall', 0.4) end
end
function friend.sawGear(want)
    friend.later(0.5, function()
        local function list(t, id)
            local out = {}
            for slot, v in pairs(t) do out[#out + 1] = tostring(slot) .. '=' .. string.lower(tostring(id(v))):gsub(' ', '_') end
            table.sort(out)
            return table.concat(out, ',')
        end
        print(string.format('[mp] gear on %s want=%s has=%s', friend.whoIs(), list(want, function(v) return v end),
            list(types.Actor.getEquipment(self), function(v) return v.recordId end)))
    end)
end
-- @testhook end
-- A RUNNING GROUP IS NOT RESTARTED BY PLAYING IT AGAIN. Animation::play on a group already in its
-- state map only updates the priority and returns (mwrender/animation.cpp): the wind-up, held at
-- 'chop min attack' (autoDisable = false), kept the group alive, so the blow asked for the same
-- group, the engine kept the wind-up, and a friend's sword stayed raised through a whole fight
-- (launch video 2026-10-20). The engine's own attacks disable the group before each section
-- (character.cpp); so does every swing here.
-- ONE STEP ABOVE THE ENGINE'S OWN WEAPON STATE, NEVER EQUAL TO IT. A biped's weapon animations
-- (draw, idle1h & co, its own attacks) run at Weapon on the upper body and WeaponLowerBody on the
-- legs (character.cpp priorityWeapon), and Animation::play ERASES every other group of an equal
-- priority: at that pair the swing deleted the character's weapon idle until the engine next
-- refreshed it. At Block on the arms and torso the swing shows over the idle and leaves it in
-- place; the legs stay at WeaponLowerBody, under the walk (s120). (The frozen half-turn after a
-- blow was the yaw steering, friend.turn.)
local function swingPriority(anim)
    local P, G = anim.PRIORITY, anim.BONE_GROUP
    local up = P.Block or P.Weapon
    return { [G.LowerBody] = P.WeaponLowerBody, [G.Torso] = up, [G.LeftArm] = up, [G.RightArm] = up }
end
local function playFresh(anim, group, opts)
    pcall(anim.cancel, self, group)
    anim.playBlended(self, group, opts)
end
-- OT3-1063 finding 1916: THE ARM THAT STAYED RAISED. A wind-up is held until its blow is played, and three things came
-- between: magic readied with the sword up (the release then belongs to MP_CastFx), another weapon in the hand (the blow
-- is of its group, the bow stayed drawn), death (nothing is played on the dead). Every end of it goes through here.
-- `but`: the group about to play, which playFresh ends itself.
function friend.letGo(but)
    local g = friend.windup
    friend.windup = nil
    if g and g ~= but then pcall(function() require('openmw.animation').cancel(self, g) end) end
end
local function showSwing(release, full)
    pcall(function()
        local anim = require('openmw.animation')
        -- THE LEGS STAY THE WALK'S (s120). An all-groups Weapon clip owns the lower body, and an
        -- NPC's movement comes from its legs' animation: a puppet showing its owner's swings stood
        -- still ~90% of a fight while the real NPC strafed on, 150-250 u away. The engine plays
        -- a biped's attack at WeaponLowerBody on the legs (character.cpp); so do we.
        local pri = swingPriority(anim)
        if types.Actor.getStance(self) == types.Actor.STANCE.Spell then
            -- Findings 534, 538: a cast is played by MP_CastFx, which knows the spell. The use bit
            -- does not: every fireball and every healing touch looked like a spell cast on oneself.
            friend.letGo()
            return
        end
        -- A creature has no weapon group: it bites with attack1..3 (keys 'start' / 'max
        -- attack' / 'stop', no chop/slash prefix). Any of the three it has, at random, as the
        -- holder's engine picks (#288).
        if types.Creature.objectIsInstance(self) then
            local groups = {}
            for i = 1, 3 do if anim.hasGroup(self, 'attack' .. i) then groups[#groups + 1] = 'attack' .. i end end
            if #groups == 0 then return end
            -- THE WHOLE BITE ON THE PRESS (s171). A creature's use bit is up for ONE peer frame:
            -- its AI never holds an attack, so the release follows 50 ms later. Played as two
            -- halves, the lunge (start -> max attack) was cut after a frame by the recovery
            -- (max attack -> stop), and all a player saw of a rat's bite was it flinching back.
            -- The peer's creature starts its whole attack on the press too.
            if release and not full then return end
            local group = groups[math.random(#groups)]
            playFresh(anim, group, { priority = anim.PRIORITY.Weapon, startKey = 'start', stopKey = 'stop' })
            return
        end
        local group = 'handtohand'
        -- Finding 1973: at the weapon's own speed, as the engine plays it (weapSpeed): a dagger's 2 to 2.5, a staff's 1.75.
        local speed = 1
        local weapon = types.Actor.getEquipment(self, types.Actor.EQUIPMENT_SLOT.CarriedRight)
        if weapon and types.Weapon.objectIsInstance(weapon) then
            local rec = types.Weapon.record(weapon)
            if rec and (tonumber(rec.speed) or 0) > 0 then speed = rec.speed end
            for name, t in pairs(types.Weapon.TYPE) do
                if rec and rec.type == t and SWING_GROUP_OF_TYPE[name] then group = SWING_GROUP_OF_TYPE[name] end
            end
        end
        local ranged = group == 'bowandarrow' or group == 'crossbow' or group == 'throwweapon'
        local kind = ranged and 'shoot' or SWING_KINDS[pressKind] or 'chop'
        swingGroup, swingKind = group, kind
        friend.letGo(group)
        if release then
            local startKey = kind .. (full and ' start' or ' max attack')
            -- OT3-2705: a shot has a follow section too: the crossbow's reload with the next bolt, the arm that
            -- threw. Held at the release until then, or the body stood level for a frame between the two.
            local strike = ranged and 'shoot release' or kind .. ' hit'
            playFresh(anim, group, { priority = pri, startKey = startKey, stopKey = strike, autoDisable = not ranged, speed = speed })
            -- The follow section once the strike has run, timed off the group's own keys.
            local a = anim.getTextKeyTime and anim.getTextKeyTime(self, group .. ': ' .. startKey)
            local b = anim.getTextKeyTime and anim.getTextKeyTime(self, group .. ': ' .. strike)
            followAt = core.getRealTime() + ((a and b and b > a) and (b - a) or (full and 0.8 or 0.4)) / speed
            followGroup = { name = group, section = ranged and 'shoot follow' or kind .. ' small follow', from = a, to = b, speed = speed }
            core.sound.playSound3d('Weapon Swish', self)
        else
            followAt = nil -- a new wind-up: the last blow's recovery is not played over it
            friend.windup = group
            playFresh(anim, group, {
                priority = pri,
                startKey = kind .. ' start',
                stopKey = kind .. ' max attack', -- OT3-3323: all the way back, as the engine; 'min attack' stopped halfway and the arm jumped
                speed = speed,
                autoDisable = false, -- hold the wind-up until the release plays the blow
            })
        end
    end)
end
local tier = TIER_NEAR -- last tier stamped on a pose; near until told otherwise
local dead = false
-- OT3-781 (s595 on cd895b59): A BODY THAT SWINGS ON ITS HOLDER IS ALIVE. B's copy of Melar Baram
-- played death5 while the peer's live one struck B twice: the revive never reached B and the bar
-- repair was refused. A holder press on a body the engine holds dead here asks global.lua to
-- stand it up (actors.puppetAliveOnHolder: the same post-kill guard as the bars), at most every 2 s.
local aliveAskedAt = -1e9
local function aliveOnHolder()
    local now = core.getRealTime()
    if now - aliveAskedAt < 2 then return end
    local okd, isDead = pcall(types.Actor.isDead, self)
    if not (okd and isDead) then return end
    aliveAskedAt = now
    pcall(core.sendGlobalEvent, 'mpPuppetAliveOnHolder', { obj = self.object })
end
local pendingEquip = nil -- M2: slot map waiting for granted items to land in the inventory
local equipRetryUntil = 0

-- movement, sideMovement, yawChange, jump (pitch, run and sneak keep their value)
local function zeroControls() mp.puppetControls(self, 0, 0, 0, false) end

local bit = shared.bit

-- True when the request went out (false: the last one is still landing).
local function requestSnap(target, why, force)
    local now = core.getRealTime()
    -- `force` skips the cooldown for the first placement only (see placed, below): there is
    -- no previous teleport to let land, and losing this one to a cooldown left over from a
    -- past life of this script is exactly the case we cannot afford to miss.
    if not force and now - lastSnapReq < (SNAP_COOLDOWN_BY_TIER[tier] or SNAP_COOLDOWN) then return false end
    -- (After a pause: time to land and no more, or a door its owner took meanwhile would wait the whole cooldown.)
    lastSnapReq = why == 'pause' and now - SNAP_COOLDOWN / 2 or now
    interp.flight = {} -- a teleport ends what was under way
    -- obj: WHICH body is asking (480). The id alone named whichever body global.lua
    -- currently tracks for this player, and that is not always this one: a despawn while a
    -- teleport is in flight cannot remove the body (count 0), so this script lived on, its
    -- stale target 16k units away, and every snap it asked for was applied to the successor.
    core.sendGlobalEvent('mpSnapRequest',
        { id = playerId, actorKey = actorKey, obj = self.object, x = target.x, y = target.y, z = target.z, yaw = target.yaw, why = why })
    return true
end

-- M2: equip once the items granted by global.lua land (shared.equipWhenReady). The flinch's legs ride along
-- (finding 573): onUpdate itself is at Lua's limit of 60 upvalues.
local flinch = shared.newFlinch(self)
local function equipTick(now)
    flinch.tick()
    local pending = pendingEquip
    if not pending then return end
    pendingEquip = nil -- first: a push that throws is said once (guard.step) and not tried again in every frame
    if not shared.equipWhenReady(types, self, pending, equipRetryUntil, now, 'puppet') then pendingEquip = pending end
    -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
    if not pendingEquip and not playerId then friend.sawGear(pending) end
    -- @testhook end
end

-- M5: intercept every hit landed on this puppet. Handlers run last-registered-first
-- (openmw_aux.util.callEventHandlers iterates in reverse) and this script attaches at
-- RUNTIME, after the builtin combat script — so this runs FIRST, forwards the raw
-- PRE-mitigation damage to the victim's owner, and returns false to cancel the entire local
-- chain. Nothing is applied here: armor/difficulty/sounds belong to the owner's engine.
-- OT3-289: THE FEEL OF THE BLOW, AT SWING TIME. The peer resolves the hit (its avatar swings) and
-- the bar drop comes back a round trip later, so MP_Stats alone played the reaction 100-300 ms
-- after the swing. When THIS client's own swing (or arrow) lands on an NPC puppet we play the
-- cosmetic part now -- the hit sound, the blood at the contact point and the same brief hit
-- flinch MP_Stats plays -- and the confirming drop skips its own copy. Health, death and
-- knockdown are never predicted: they still arrive only from the peer. A blow the peer misses
-- or refuses just shows nothing more; the flinch is a short Hit-priority group the stream's
-- movement takes back from on its own. Magic is not predicted (C++ parks it, puppets.hpp).
local hitPredictedAt = 0 -- real time of the last predicted, not yet confirmed, hit
local hitPredictCount = 0 -- test mirror
local blowMissedCount = 0 -- OT3-1093 test mirror: misses the peer rolled for our blows on this body
local function playFlinch() flinch.play(playerId == nil) end
-- OT3-1093: OFF unless the server turns it on. The local roll that decides `attack.successful`
-- here is not the roll that lands: the peer's avatar rolls the blow again (npc.cpp evaluateHit),
-- so a predicted hit was a coin flip against the real one, and with a fresh character's chances
-- (5-30%) most predicted connects never landed ("my hits do nothing"). The peer's verdict is the
-- only one now: the bar drop plays a hit (MP_Stats below), its SelfBlow plays a miss (mpBlowMissed).
local function hitPredictionOn()
    local ok, v = pcall(function() return require('openmw.storage').globalSection('mpCombat'):get('hitPrediction') end)
    return ok and v == true -- server flag SessionWelcome.flags.hitPrediction; absent = off
end
-- mphases: untagged meets everything; two tagged refs meet when they share a key (phases.hpp
-- phaseMasksMeet). mp.phasesMeet when the engine binds it, else the same rule over mp.refPhases.
local function phasesMeet(a, b)
    local okM, met = pcall(mp.phasesMeet, a, b)
    if okM and type(met) == 'boolean' then return met end
    local okA, ka = pcall(mp.refPhases, a)
    local okB, kb = pcall(mp.refPhases, b)
    if not (okA and okB) then return false end
    if type(ka) ~= 'table' or #ka == 0 or type(kb) ~= 'table' or #kb == 0 then return true end
    for _, x in ipairs(ka) do for _, y in ipairs(kb) do if x == y then return true end end end
    return false
end
local function predictHit(attack)
    if playerId or not actorKey or dead or degraded then return end -- NPC puppets only, never PvP
    if not attack.successful or attack.mpTest then return end
    local d = attack.damage or {}
    local health, fatigue = tonumber(d.health) or 0, tonumber(d.fatigue) or 0
    if health <= 0 and fatigue <= 0 then return end
    if not hitPredictionOn() then return end
    -- Our own player's blow only (an NPC's arrow hitting a puppet is the peer's business).
    local a = attack.attacker
    local okP, isMe = pcall(function() return a ~= nil and types.Player.objectIsInstance(a) end)
    if not (okP and isMe) then return end
    if not phasesMeet(a, self.object) then return end
    hitPredictedAt = core.getRealTime()
    hitPredictCount = hitPredictCount + 1
    pcall(function() mp.set('hitPredicted', tostring(hitPredictCount)) end)
    pcall(function()
        if health > 0 then
            core.sound.playSound3d('Health Damage', self)
            if attack.hitPos and I.Combat and I.Combat.spawnBloodEffect then I.Combat.spawnBloodEffect(attack.hitPos) end
        else -- a punch: the engine no longer voices a puppet's from its own roll (OT3-1093, combat.cpp)
            core.sound.playSound3d(math.random(2) == 1 and 'Hand To Hand Hit' or 'Hand To Hand Hit 2', self)
        end
        -- No flinch on what looks like the killing blow or the knockout: death/knockdown are the peer's.
        local hp = types.Actor.stats.dynamic.health(self).current
        local ft = types.Actor.stats.dynamic.fatigue(self).current
        if hp - health > 0 and ft - fatigue > 0 then playFlinch() end
    end)
end

-- OT3-1167: what our own last swing at this body was made with (ammo, else weapon), kept until
-- the peer's verdict on that blow arrives (mpBlowLanded).
local swungObject, swungAt = nil, 0
local swungLeft = 0 -- finding 1918: swings that met this body and wait for their verdict (more than one on a slow line)
local BLOW_VERDICT_S = 3
local function onHitIntercept(attack)
    if attack.mpTest then
        print(string.format('[mp] puppet intercept: %s key=%s pid=%s', tostring(self.object.recordId),
            tostring(actorKey), tostring(playerId)))
    end
    if degraded then return false end -- nobody simulates: the swing cancels, lands nowhere
    if type(actorKey) == 'string' and actorKey:sub(1, 2) == 'g:' then return false end -- OT3-274: a ghost is untouchable
    if not playerId and not actorKey then return end -- not a live puppet: let the engine be
    local weapon = attack.weapon
    -- OT3-339: a client-class script on this puppet (the Heart of Lorkhan, the writ bodyguards)
    -- runs only here and must see the player's blow: OnPCHitMe, and HitOnMe <weapon> for a hit
    -- that landed (the engine skips any other class; the peer's avatar blow covers those).
    local okMe, byMe = pcall(function() return attack.attacker ~= nil and types.Player.objectIsInstance(attack.attacker) end)
    byMe = okMe and byMe == true
    if not playerId and byMe then
        -- OT3-1167: OnPCHitMe only. HitOnMe follows the PEER's roll (SelfBlow ok -> mpBlowLanded
        -- below), not this engine's: the two rolls are independent and only the peer's lands.
        swungObject = attack.ammo or (weapon and weapon.recordId) or nil
        local t = core.getRealTime()
        swungLeft = (t - swungAt > BLOW_VERDICT_S and 0 or swungLeft) + 1
        swungAt = t
        pcall(mp.notePcHit, self.object, swungObject, false)
    end
    core.sendGlobalEvent('mpCombatHit', {
        victim = self.object,
        playerId = playerId,
        damage = attack.damage,
        strength = attack.strength,
        sourceType = attack.sourceType,
        successful = attack.successful,
        weaponId = weapon and weapon.recordId or nil,
        ammoId = attack.ammo,
        hitPos = attack.hitPos and { x = attack.hitPos.x, y = attack.hitPos.y, z = attack.hitPos.z } or nil,
        mpTest = attack.mpTest == true, -- Phase 4C: test-hook hits always ride the relay
        -- OT3-1093: our own player's swing (or arrow) met this body here: combat.lua keeps it as
        -- the contact the peer's verdict on that blow (SelfBlow) answers.
        byMe = byMe or nil,
    })
    -- THE FEEL OF THE BLOW is NOT this roll's to give (backlog 310): the local swing and the
    -- avatar's on the peer are independent rolls, so a hit sound here was a coin flip against
    -- what actually landed, and a bare-handed hit (fatigue only) played 'miss'. Remember the
    -- swing; the MP_Stats drop that follows plays the sound (and the blood, at this position).
    lastSwingAt = core.getRealTime()
    lastSwingPos = attack.hitPos
    -- A PUNCH IS NOT VOICED HERE EITHER (OT3-1093). getHandToHandDamage (combat.cpp) used to play
    -- 'Hand To Hand Hit' from this engine's own roll before the hit reached this handler (and the
    -- drop below skipped its copy, lastPunchSoundAt); it skips a puppet victim now, so the
    -- fatigue drop the peer's landed punch causes is the one sound.
    predictHit(attack) -- OT3-289 (off by default, OT3-1093)
    return false -- cancel local damage; the owner applies it
end

-- I.Combat comes from the builtin combat script, which is already attached to any actor we
-- puppet (it attaches at object load, we attach later) — but never assume: if the interface
-- is not up yet, register on the next tick instead of erroring out at load.
local hitHandlerRegistered = false
local function ensureHitHandler()
    if hitHandlerRegistered or not I.Combat then return end
    I.Combat.addOnHitHandler(onHitIntercept)
    hitHandlerRegistered = true
end
ensureHitHandler()

-- SPELL DAMAGE THE ENGINE HANDED BACK TO US.
--
-- Marked as a puppet, the C++ damage site skips its local application and parks the effect
-- (mwmp/puppets.hpp). Drain ours each frame and forward on the same route melee takes — the
-- global script owns the socket, so it sends. Without this, spell damage simply vanished:
-- applied to our local copy, never told to the owner, reverted on the next stats push.
local PASSIVE = {}
local SPELL_TYPE = (core.magic and core.magic.SPELL_TYPE) or {}
for _, k in ipairs({ 'Ability', 'Disease', 'Blight', 'Curse' }) do
    local v = SPELL_TYPE[k]
    if v ~= nil then PASSIVE[v] = true end
end
local function passiveSpell(id)
    if type(id) ~= 'string' or id == '' then return false end
    local ok, rec = pcall(function() return core.magic.spells.records[id] end)
    return ok and rec ~= nil and PASSIVE[rec.type] == true
end

local function forwardMagicHits()
    if not (playerId or actorKey) then return end
    local ok, hits = pcall(mp.takeMagicHits, self.object) -- no closure a frame (#159 s177)
    if not ok then
        mp.set('magicFwd', 'take-failed:' .. tostring(hits))
        return
    end
    if not hits or #hits == 0 then return end
    if type(actorKey) == 'string' and actorKey:sub(1, 2) == 'g:' then return end -- OT3-274: drained, never forwarded
    mp.set('magicFwd', 'drained:' .. tostring(#hits))
    -- Per hit: the record's effect INDEX (the owner applies only the effects that hit, not
    -- the whole record -- backlog 250) and its own beneficial word. The cast as a whole is
    -- beneficial only when EVERY hit is: an OR let one Restore ride a Fire Damage past the
    -- PvP veto (backlog 249). combat.lua drops the harmful indexes under PvP off.
    local effects, spellId, beneficial, ignoreReflect = {}, nil, true, false
    for _, h in ipairs(hits) do
        -- THE ACTOR'S OWN SPELLS ARE NOT HITS. An ability, disease, blight or curse is applied
        -- to the puppet when it loads (a racial Resist Fire, a diseased kagouti's Yellow Tick)
        -- and parks here like a cast -- prod 2026-10-14: every one forwarded, every one refused
        -- "spell not known to the caster". Nobody casts those at anyone.
        if not passiveSpell(h.spellId) then
            local one = { id = tostring(h.effectId), magnitude = h.magnitude or 0, duration = 0,
                beneficial = h.beneficial == true }
            if type(h.index) == 'number' and h.index >= 0 then one.index = h.index end
            effects[#effects + 1] = one
            spellId = spellId or (h.spellId ~= '' and h.spellId or nil)
            -- A helper's heal on a friend: forwarded like damage, but it must cross the PvP veto
            -- (which stops harm, not help) and apply as a restore on the owner's avatar.
            if h.beneficial ~= true then beneficial = false end
            -- A reflection landing on the caster's puppet: the owner applies it without rolling
            -- Reflect again, or two Reflect-wearers volley one spell forever (backlog 254).
            if h.reflected == true then ignoreReflect = true end
        end
    end
    if #effects == 0 then return end
    core.sendGlobalEvent('mpCombatSpellHit', {
        victim = self.object,
        playerId = playerId,
        effects = effects,
        spellId = spellId,
        beneficial = beneficial,
        ignoreReflect = ignoreReflect,
    })
end

-- THE TARGET'S OWN SPEED, PLUS THE GAP (s171). Proportional-only (dist / 96) made a puppet trail
-- by 96 u x (its speed / its top speed) before it moved at full pace: a charging creature's
-- puppet sat 110-150 u behind the peer's and crept the last stretch at a quarter walk -- "they
-- move slowly towards me". Feed the target's velocity forward and close what is left in CATCHUP_S.
-- The catch-up never covers more than the gap in one frame (s117): divided by max(CATCHUP_S, dt),
-- or a 200 ms hitch stepped 1.3x the gap, overshot, and a companion circled its stopped target.
local CATCHUP_S = 0.15
-- A PUPPET MAY RUN A LITTLE FASTER THAN ITS OWNER, or a gap on a running target is never closed:
-- capped at 1 x run speed it kept every stall, start and turn it lost until the owner stopped
-- (s172 #161: 91 u behind at p50 while the wire was 14). The engine honours up to this factor
-- for puppets only (character.cpp).
local PUPPET_MAX_SPEED = 1.25
local gaitScale = {} -- OT3-1082: [run] -> mp.gaitSpeedScale, once the body's animations answer; .creature: is it one

-- OT3-1063 (finding 012): WHAT ANOTHER ENGINE'S MAGIC SHOWS ON THIS BODY (scripts/mp/effectfx.lua).
-- A burst is vanilla's playEffects for an effect the relay applied here: the hit sound and the hit
-- static, looping under the effect's own id for a ContinuousVfx one (the engine stops that loop when
-- the applied effect ends). A glow is the looping static of an effect that is never applied to a
-- copy (a shield, a burning body), kept in the glow book until the relay's remove or its expiry.
local glowBook = EffectFx.newBook()
-- THE WOUND OF A BLOW THAT TOOK HEALTH: the thud, the armour it met, the blood. Asked by MP_Stats for the bar that fell, and
-- by MP_Kill for the blow that killed a private copy (finding 2905).
function friend.wound(data, resync)
    core.sound.playSound3d('Health Damage', self)
    if type(data.arm) == 'string' then core.sound.playSound3d(data.arm, self) end -- finding 2100: it met armour
    local recent = core.getRealTime() - lastSwingAt <= SWING_FEEL_WINDOW_S
    local hit = type(data.hit) == 'table' and data.hit or {}
    -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
    print(string.format('[mp] wound on %s dying=%s ours=%s point=%s ring=%s', friend.whoIs(), tostring(dead or data.hp ~= nil and (data.hp.c or 1) <= 0),
        tostring(recent), tostring(recent and lastSwingPos ~= nil or type(hit.x) == 'number'), friend.playing('Health Damage'))) -- s2491
    -- @testhook end
    if not (I.Combat and I.Combat.spawnBloodEffect) then return end
    if recent and lastSwingPos then
        I.Combat.spawnBloodEffect(lastSwingPos)
    elseif type(hit.x) == 'number' and type(hit.y) == 'number' and type(hit.z) == 'number' then
        -- Finding 2905: also in the first report we hear of this body (it names this moment's blow): on a slow line our own
        -- first blow is answered when the swing is long over.
        I.Combat.spawnBloodEffect(require('openmw.util').vector3(hit.x, hit.y, hit.z)) -- OT3-1220b: the holder's contact point
        -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
        print(string.format('[mp] OT3-1220 spray %.0f,%.0f,%.0f', hit.x, hit.y, hit.z)) -- s1580's contact check
        -- @testhook end
    elseif not recent and not resync
        and core.getRealTime() - magicFxAt > OTHERS_BLOOD_MAGIC_WINDOW_S
        and next(EffectFx.bookWanted(glowBook, core.getRealTime())) == nil then
        local at = othersBloodPos()
        if at then
            I.Combat.spawnBloodEffect(at) -- OT3-1220
            -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
            print(string.format('[mp] OT3-1220 spray %.0f,%.0f,%.0f', at.x, at.y, at.z)) -- s1580
            -- @testhook end
        end
    end
end
local glowShown = {} -- effect id -> true: its glow is on this body
local glowCheckAt = 0
-- OT3-3667: the lights the simulator named (MP_BodyFlash) of effects that burn on: until the relay of the spell takes over
-- (0.3 s later). A book of its own: a burning body bleeds from no blow, but the blow of a burning blade does draw blood.
local flashBook = EffectFx.newBook()
local function effectRecord(id) return EffectFx.effectRecord(core, id) end
local function hitModel(eff) return EffectFx.hitModel(types, eff) end
local function playHitSound(eff) EffectFx.playHitSound(core, self, eff) end
-- The simulator's word may have shown the same light already (or shows it next): once.
local function flashDue(id, told) return not mp.flashDue or mp.flashDue(self, id, told) end
local function playBurst(id, before) EffectFx.playBurst(core, types, self, id, before or not flashDue(id, false)) end
local function refreshGlow(now)
    local wanted = EffectFx.bookWanted(glowBook, now)
    for id in pairs(EffectFx.bookWanted(flashBook, now)) do wanted[id] = true end
    local add, remove = EffectFx.diff(glowShown, wanted)
    if #add == 0 and #remove == 0 then return end
    local anim = require('openmw.animation')
    for _, id in ipairs(remove) do
        pcall(anim.removeVfx, self, EffectFx.GLOW_PREFIX .. id)
        glowShown[id] = nil
    end
    for _, id in ipairs(add) do
        local eff = effectRecord(id)
        pcall(function()
            local model = eff and hitModel(eff)
            if model then
                anim.addVfx(self, model, { loop = true, vfxId = EffectFx.GLOW_PREFIX .. id, particleTextureOverride = eff.particle })
            end
        end)
        glowShown[id] = true
    end
end
local function glowTick(now)
    if now < glowCheckAt or (glowBook.list[1] == nil and flashBook.list[1] == nil and next(glowShown) == nil) then return end
    glowCheckAt = now + 1
    refreshGlow(now)
end

-- OT3-278: how far the drawn body is from the newest pose we hold (player puppets only).
local function sampleDrift(now, px, py, pz)
    local nw = interp.buf[#interp.buf]
    if nw and nw.x then
        local ex, ey, ez = nw.x - px, nw.y - py, (nw.z or pz) - pz
        Drift.sample(drift, now, math.sqrt(ex * ex + ey * ey + ez * ez), interp:delay())
    end
    local sum = Drift.flush(drift, now)
    if sum and sum.n > 0 then core.sendGlobalEvent('mpPuppetDrift', { id = playerId, sum = sum }) end
end

-- OT3-1063 (finding 448): A CORPSE LIES WHERE IT FELL. A dead puppet took no poses at all, so a body
-- this engine killed by the cell's record (a friend who came after the fight, a relog) lay where the
-- content files or its spawn put it, however far the fight had gone. The holder still streams its
-- corpse: once that one lies still, ours is laid beside it. One seen to fall here, a step off, stays.
local CORPSE_OFF = 128
local function placeCorpse(px, py, pz)
    pressLatch, releaseLatch = false, false
    friend.letGo()
    if followAt then -- OT3-2705: killed in the middle of a blow: none of it is finished when they get up again
        followAt = nil
        pcall(function() require('openmw.animation').cancel(self, followGroup.name) end)
    end
    if not actorKey then return end
    local a, b = interp.buf[#interp.buf], interp.buf[#interp.buf - 1]
    if not a or not b or (a.x - b.x) ^ 2 + (a.y - b.y) ^ 2 + (a.z - b.z) ^ 2 > 1 then return end -- still falling
    if (a.x - px) ^ 2 + (a.y - py) ^ 2 + (a.z - pz) ^ 2 > CORPSE_OFF ^ 2 then requestSnap(a, 'corpse') end
end

-- OT3-1063 finding 577: AS HIGH AS THE FRIEND. A copy has the first NPC record's Acrobatics (5) and no Jump
-- spell, so a trained friend's leap onto a wall was a hop at its foot. The pose of the jump (`s`, or false)
-- says how fast they left the ground. True: there is a jump to play.
function friend.hop(s)
    if not s then return false end
    if actorKey == nil and (s.animVel or 0) > 0 and mp.setPuppetJump then
        pcall(mp.setPuppetJump, self.object, shared.hopSpeed(s.animVel))
    end
    return true
end

-- OT3-278: the helpers beside the motion run isolated: one that throws every frame is said
-- (rate-limited) and the body still follows its poses. Each only when it has something to do.
local function hitTick(magicHits)
    if not hitHandlerRegistered then guard.step('puppet.ensureHitHandler', ensureHitHandler) end
    if magicHits then guard.step('puppet.forwardMagicHits', forwardMagicHits) end
end
-- One function for the two: onUpdate is at Lua's limit of 60 upvalues.
local function glowAndEquipTick(now)
    if glowBook.list[1] ~= nil or next(glowShown) ~= nil then
        guard.step('puppet.glowTick', glowTick, now) -- OT3-1063 finding 012: a glow whose remove never came expires
    end
    if pendingEquip or playerId then guard.step('puppet.equipTick', equipTick, now) end -- a friend's flinch rides along (573)
end

-- OT3-2038: A COPY THAT STANDS COSTS ONE QUESTION A FRAME. This script runs on every NPC and creature
-- of the cells in view, and in a town nearly all of them stand: the pose stream is quiet, the body is
-- on its mark, and every frame came to the same answer (stand) the long way. Once a copy has parked
-- twice running on one spot, with nothing left that only time moves (an interpolation still
-- settling, a glow, an equip, a swing's follow-through), the frames after it only ask the engine
-- whether the body is still exactly there and no spell has met it. Anything told to this script
-- (every handler below, onUpdate apart) ends the rest, and so does the body moving by itself: pushed, a lift, a
-- fall. A FRIEND'S COPY RESTS TOO: in a crowd most friends stand, and each cost some seventy times what a
-- standing NPC's does. Its drift samples (OT3-278) go on at their own times (rest.friendly).
function rest.park(x, y, z)
    -- A body that stands has no pace, and no pause it could be behind for: it starts anew (interp.lua beat, thawed).
    interp.beatAt, interp.pace, interp.frozenAt = nil, nil, nil
    if not hitHandlerRegistered or pressLatch or releaseLatch or followAt
        or swingProbes[1] or pendingEquip or glowBook.list[1] ~= nil or next(glowShown) ~= nil then
        rest.n = 0
        return
    end
    if rest.n == 0 or rest.x ~= x or rest.y ~= y or rest.z ~= z then
        rest.n, rest.x, rest.y, rest.z = 1, x, y, z
        return
    end
    rest.on = true
end

-- What a resting friend's copy still does with a frame: the drift sample, when one is due. The body, the
-- newest pose and the delay in use stand still, so it is the sample the whole frame would have taken.
function rest.friendly(dt)
    if dt <= 0 then return end
    local now = core.getRealTime()
    interp.lastNow = now
    if now >= drift.nextAt or now - drift.windowAt >= Drift.WINDOW_S then sampleDrift(now, rest.x, rest.y, rest.z) end
end

-- Finding 1405: the steps back this copy is seen to take, for the page's telemetry line (drift.lua step).
rest.steps = {}
function rest.watch(now, dt, vx, vy, lag)
    local f = interp.flight
    local sum = Drift.step(rest.steps, f.mx or 0, f.my or 0, vx, vy, now, dt)
    if sum then sum.lag = lag; core.sendGlobalEvent('mpPuppetDrift', { npc = actorKey ~= nil, steps = sum }) end
end

-- A press or a release played, the blow's recovery after it, and the probes of both.
local function swingTick(now)
    if pressLatch or releaseLatch then
        showSwing(releaseLatch, pressLatch and releaseLatch)
        if releaseLatch then
            swingProbes = { { at = now + 0.25, label = 'blow+0.25' }, { at = now + 1.5, label = 'blow+1.5' } }
        else
            swingProbes = { { at = now + 0.4, label = 'windup+0.4' } }
        end
        pressLatch, releaseLatch = false, false
    end
    if followAt and now >= followAt then
        followAt = nil
        pcall(function()
            local anim = require('openmw.animation')
            -- OT3-2705: a weapon put away or changed since the strike: the engine plays that in the same group (or
            -- has another), and a follow section over it left the weapon in the hand. A shot still held is let go.
            local f, t = followGroup, anim.getCurrentTime and anim.getCurrentTime(self, followGroup.name)
            local taken = t and f.from and f.to and (t < f.from - 0.05 or t > f.to + 0.05)
            local down = types.Actor.isDead and types.Actor.isDead(self) -- a friend's copy falls by its bar alone
            if taken or down or types.Actor.getStance(self) ~= types.Actor.STANCE.Weapon then
                if t and not taken then anim.cancel(self, f.name) end
                return
            end
            -- SMALL follow: the sections exist as small/medium/large only (character.cpp picks one
            -- by attack strength); a size-less key is in no retail melee group (s172). A shot has just the one.
            playFresh(anim, followGroup.name, {
                priority = swingPriority(anim),
                startKey = followGroup.section .. ' start', stopKey = followGroup.section .. ' stop', speed = followGroup.speed })
        end)
    end
    while swingProbes[1] and now >= swingProbes[1].at do guard.step('puppet.probeSwing', probeSwing, table.remove(swingProbes, 1).label) end
end

local function onUpdate(dt)
    if rest.on then
        if mp.puppetAtRest(self, rest.x, rest.y, rest.z) then
            if drift then rest.friendly(dt) end
            return
        end
        rest.on, rest.n = false, 0
    end
    -- Everything this frame reads off the body, in one call (luabindings.cpp puppetState).
    -- lag: how many frames pass before an order is seen in the body's place (finding 1405, interp.lua moved).
    local px, py, pz, curYaw, curPitch, flying, stance, magicHits, lag = mp.puppetState(self)
    hitTick(magicHits)
    if dt <= 0 or (not playerId and not actorKey) then return end
    if dead then
        zeroControls()
        guard.step('puppet.placeCorpse', placeCorpse, px, py, pz)
        return
    end
    -- The swing first: nothing below (a snap, a far tier, a parked puppet) may swallow it.
    local now = core.getRealTime()
    swingTick(now)
    glowAndEquipTick(now)
    -- IDLE MEANS "NOTHING NEW TO CHASE", NOT "STOP WHERE YOU STAND".
    --
    -- The server only relays a pose when it CHANGES, so a player who stops walking stops
    -- generating updates. The puppet is always behind by RENDER_DELAY plus whatever of the
    -- approach it has not walked off yet -- so parking it the moment the stream goes quiet
    -- abandons it wherever it happened to be, permanently, until that player moves again.
    --
    -- Measured (s69, with the peer killed so the stream is purely the walker's own): the
    -- walker moved 102 units, the puppet received the final pose correctly, walked 17 of
    -- those units, and stopped 85 short. It reads as "the world froze" and it is really
    -- "the puppet gave up mid-stride". The same shortfall happens in ordinary play at the
    -- end of every walk; a live peer just hides it by streaming continuously.
    --
    -- So: an idle stream still lets the puppet FINISH closing on the newest pose it has,
    -- and parks it once it arrives. Walking off into nowhere is not a risk -- the target is
    -- fixed once the stream stops -- and a puppet wedged on geometry is still rescued by the
    -- stuck detector below.
    local newest = interp:newestTime()
    if not newest then
        zeroControls()
        stuckSince = nil
        return
    end
    local idle = now - newest > IDLE_TIMEOUT
    -- What this body was told and has not shown yet: it will stand at px + ix, py + iy by itself.
    local ix, iy = interp:moved(px, py, dt, lag)
    local share = interp:beat(now, dt) -- of the full speed, for the step this order is for (finding 1407)
    local thawed = interp:thawed(now)
    local target = interp:target(now, (lag or 0) * (interp.frame or dt))
    if not target then
        zeroControls()
        return
    end
    -- Scanned before any early return, so a jump passed while parked, snapped or far-tiered is
    -- dropped (as it always was), never played late.
    local rt, jumped = now - interp:delay(), false
    local buf = interp.buf
    for i = 1, #buf do
        local s = buf[i]
        if not s.jumpSeen and s.t <= rt then
            s.jumpSeen = true
            if jumpPrimed and bit(s.flags, 2) then jumped = s end
        end
    end
    jumpPrimed = true
    jumped = friend.hop(jumped)

    if drift then sampleDrift(now, px, py, pz) end
    local dx, dy = target.x - px, target.y - py
    local dz = target.z - pz
    local dist2d = math.sqrt(dx * dx + dy * dy)
    local gx, gy = dx - ix, dy - iy -- the gap nothing has been ordered for yet: this is the one to steer by
    local gap2d = math.sqrt(gx * gx + gy * gy)
    local dist3d = math.sqrt(dx * dx + dy * dy + dz * dz)

    -- First placement after attach: teleport onto the authoritative position rather than
    -- walking to it. Distance-independent on purpose — the common case is a SMALL gap, which
    -- is precisely the one the distance rule below would let through to the steering code.
    if not placed then
        placed = true
        requestSnap(target, 'attach', true)
        zeroControls()
        return
    end

    -- (After a pause of the page a body left behind is put where it belongs, not sent running after it: 1407.)
    if (dist3d > (SNAP_BY_TIER[tier] or SNAP_BY_TIER[0]) and not (actorKey == nil and friend.catchesUp(dist3d, tier, flying))) or (thawed and gap2d > STEER_START) then
        if requestSnap(target, thawed and 'pause' or 'distance') then friend.leapt = nil end
        zeroControls()
        return
    end

    -- Beyond the near tier: never touch controls again. Returning here is the entire point
    -- of the tier — the reposition above is the only movement a distant avatar gets, and
    -- skipping the steering below is what stops the engine simulating it every frame.
    if tier ~= TIER_NEAR then
        -- Finding 1911: they turn, sneak and draw where they stand (a turn costs nothing while there is none to make).
        -- They kept the heading, the posture and the empty hands they came with.
        friend.stand(target, curYaw, curPitch, stance)
        -- Finding 457: one reposition once the friend has come to rest (NPC poses carry no tier).
        if actorKey == nil and friend.settled(now, interp.buf[#interp.buf], dist3d) and requestSnap(target, 'settle') then
            friend.rest.tries = friend.rest.tries + 1
        elseif idle and interp:settled(now) and (actorKey ~= nil or friend.rest.tries >= 3 or dist3d <= friend.SETTLE_GAP) then
            rest.park(px, py, pz) -- no reposition is owed any more
        end
        -- The stuck detector only means something for an actor we are steering; leaving it
        -- armed across a tier change makes a promoted puppet fire a bogus snap immediately.
        stuckSince = nil
        lastProgressPos = nil
        farSince = nil
        return
    end

    -- `flying`: levitating or swimming, steered in 3D below (finding 380).

    -- OT3-903: an NPC/creature copy is judged in 3D (Interp.farGap): one under its holder's
    -- floor is as far off as one across the room, and must not park there.
    local farGapD, floorGap = Interp.farGap(dx, dy, dz, FAR_GAP)
    local farOff = actorKey ~= nil and farGapD > FAR_GAP

    -- ONE velocity read a frame: speed and velocity each re-sampled the same two points (5 buffer
    -- scans + 5 tables a frame per puppet, 3 now: the target above and the two ends of the window).
    local vx, vy, vz = interp:velocity(now)
    rest.watch(now, dt, vx, vy, lag)

    -- Finding 458 (friend.offFloor). Not for a body that flies or swims: it is steered in 3D (380).
    -- BEFORE THE PARKING (finding 572): a friend who stands still sends no poses, so a copy straight under
    -- or over them parked as "arrived" and nothing ever looked at the floor.
    if actorKey == nil and not flying and friend.offFloor(now, dz, vz) then
        print(string.format('[mp] puppet off its friend\'s floor: dz %.0f, flat %.0f (%s)', dz, dist2d, tostring(playerId)))
        requestSnap(target, 'floor')
    end

    -- Arrived, and nothing new is coming: park. (Still approaching on an idle stream falls
    -- through to the steering below -- see the IDLE note above.)
    if idle and dist2d <= STEER_STOP and gap2d <= STEER_STOP and not farOff then
        -- Its posture with it. The engine hands run and sneak back a frame late, so zeros alone, written
        -- every frame, flipped the two for as long as it stood when a hitch had left one behind the pose.
        if actorKey == nil then
            friend.stand(target, curYaw, curPitch, stance) -- finding 1910
        else
            mp.puppetControls(self, 0, 0, 0, false, nil, false, bit(target.flags, 1))
            friend.arms(target.flags, stance)
        end
        stuckSince = nil
        farSince = nil
        -- (A friend's copy off its floor is still being timed: friend.offFloor.)
        if interp:settled(now) and (actorKey ~= nil or math.abs(dz) <= friend.FLOOR_GAP) then rest.park(px, py, pz) end
        return
    end

    -- HYSTERESIS, not bang-bang at a 4-unit line. This used to be "further than 4 units? full
    -- speed toward it, otherwise stop". At run speed a single frame covers well over 4 units,
    -- so the puppet shot PAST its target, the bearing flipped ~180 degrees, and it sprinted
    -- back — then past again. That is the walk-forward-spin-around-walk-backward players see,
    -- and it never settles because the target keeps advancing into the same overshoot.
    -- ...BUT A MOVING TARGET IS KEPT PACE WITH, not caught and dropped: with a speed margin the
    -- copy reached STEER_STOP, stopped, and waited for the owner to open STEER_START again --
    -- a stop-start every ~170 ms at a walk, 14 u behind on average, and a visible stutter (s172
    -- #172: a friend 75 u behind at p50 while the wire was 27). Standing targets keep the
    -- hysteresis, so the overshoot-and-spin it cured stays cured.
    local tgtV = math.sqrt(vx * vx + vy * vy)
    if steering and gap2d <= STEER_STOP and tgtV < 20 then steering = false end
    if not steering and (gap2d >= STEER_START or (tgtV >= 20 and gap2d > STEER_STOP)) then steering = true end
    -- OT3-1006: a still friend on our own spot, the copy already beside us: held (see MY_SPOT).
    -- Not steering, so the stuck and wedge checks below stand down and the movement is zero.
    if actorKey == nil and tgtV < 20 and dist2d <= BESIDE_ME and dist2d > STEER_STOP and onMySpot(target) then
        steering = false
    end

    if farOff then -- NPC/creature puppets only: a friend on a slow link legitimately trails farther, and a pop there is worse than the lag (s172 #180: 5 snaps)
        farSince = farSince or now
        if now - farSince > FAR_SNAP_S then
            -- OT3-1063 finding 027: and WHAT and where. A runtime spawn's key (o:@0x331, live 2026-12-01
            -- 11:17, dz 199 three times) names nothing a later reader can find in the peer log.
            local okR, rec = pcall(function() return self.object.recordId end)
            print(string.format('[mp] puppet far-gap snap: %.0f u off (flat %.0f, dz %.0f%s) for %.1f s (%s) %s copy z %.0f holder z %.0f',
                farGapD, dist2d, dz, floorGap and ': off its holder\'s floor' or '', now - farSince, tostring(actorKey or playerId),
                okR and tostring(rec) or '?', pz, target.z))
            requestSnap(target, 'far')
            farSince = nil
        end
    else
        farSince = nil
    end

    -- Stuck: steering toward a moving target without progressing (wedged on geometry). Only
    -- meaningful while we are actually STEERING — with hysteresis a puppet legitimately holds
    -- still anywhere below STEER_START, and counting that as "wedged" fires a teleport at a
    -- puppet that is behaving exactly as intended.
    if steering and dist2d > 16 then
        if lastProgressPos and rest.off(lastProgressPos, px, py, pz) < 1 then
            stuckSince = stuckSince or now
            if now - stuckSince > STUCK_SECONDS then
                requestSnap(target, 'stuck')
                stuckSince = nil
            end
        else
            stuckSince = nil
            lastProgressPos = rest.at(lastProgressPos, px, py, pz)
        end
    else
        stuckSince = nil
        lastProgressPos = rest.at(lastProgressPos, px, py, pz)
    end

    -- Wedged (see WEDGE_GAP): the window restarts whenever the body is not steering a real gap.
    if wedgeSeen and now - wedgeSeen > 0.25 then wedgeAt = nil end
    wedgeSeen = now
    -- PLAYERS: NPC and creature puppets have the far-gap snap above (128 u for 2 s); a friend's
    -- copy is exempt from it, and that exemption is exactly where a wedged body was left alone.
    if actorKey == nil and steering and dist2d > WEDGE_GAP then
        if not wedgeAt then
            wedgeAt, wedgePos, wedgeGap = now, rest.at(wedgePos, px, py, pz), dist2d
            wedgePos.tx, wedgePos.ty = target.x, target.y
        elseif now - wedgeAt >= WEDGE_S then
            local moved = rest.off(wedgePos, px, py, pz)
            local closed = wedgeGap - dist2d
            -- (Finding 1915: standing for the whole of it. A line that held and then gave everything at once put the friend
            -- further off in the middle of the window, and the copy running after them was called wedged.)
            local stood = (target.x - wedgePos.tx) ^ 2 + (target.y - wedgePos.ty) ^ 2 < WEDGE_MIN_CLOSE ^ 2
            if moved < WEDGE_MIN_MOVE or (tgtV < 20 and stood and closed < WEDGE_MIN_CLOSE) then
                print(string.format('[mp] puppet wedged: %.0f u off, moved %.0f u, closed %.0f u in %.1f s (%s)',
                    dist2d, moved, closed, now - wedgeAt, tostring(actorKey or playerId)))
                requestSnap(target, 'wedged')
            end
            wedgeAt, wedgePos, wedgeGap = now, rest.at(wedgePos, px, py, pz), dist2d
            wedgePos.tx, wedgePos.ty = target.x, target.y
        end
    else
        wedgeAt, wedgePos, wedgeGap = nil, nil, nil
    end

    -- Mirror the remote actor's run flag while steering. The speed below is a fraction of the
    -- top speed this picks, so a run no longer overshoots a small correction (it used to be
    -- withheld inside STEER_START, which left a charging creature's puppet walking).
    -- ...and a puppet left well behind runs to catch up: a walk that cannot close the gap ends
    -- in the far-gap teleport (s190).
    local run = (bit(target.flags, 0) and (steering or tgtV >= 20)) or (steering and gap2d > 48)
    if run then runUntil = now + RUN_HOLD_S end
    run = run or now < runUntil
    -- OT3-3165: A CREATURE'S LEGS WHERE THE CREATURE'S ARE. It goes on in surges, in step with its legs: with the copy's
    -- legs at the same moment (mwmp/stride.hpp) the foot on the ground stays there, if the copy goes along with the surge.
    -- And the gait is the creature's own: the run flag is guessed from its pace, which a surge throws out.
    local most, stride, strides = PUPPET_MAX_SPEED, nil, nil
    if gaitScale.creature and not flying and gap2d <= 48 then
        stride, strides = interp:stride(now)
        -- Poses further apart than interp.lua's STRIDE_GAP say nothing of the stride. The last gait told goes on for a moment:
        -- by the flag's guess instead, each such hole changed the animation and began the stride at its first step.
        if stride then gaitScale.toldRun, gaitScale.toldAt = stride >= 4, now end
        if gaitScale.toldAt and now - gaitScale.toldAt < friend.GAIT_KEEP_S then run = gaitScale.toldRun end
    end
    -- AHEAD OF A WALKING TARGET: DO NOT TURN AROUND. Steering at the target point from in front
    -- of it means a bearing ~180 degrees off the way the NPC is walking: the puppet spun round,
    -- stood (movement is zero past 60 degrees), the target passed, it spun back -- NPCs "doing
    -- 180s as they walk" (prod 2026-10-14, positions 1-3 u off the whole time). Keep facing the
    -- direction of travel and drop to half pace until the target catches up. Within FAR_GAP
    -- only: further out the far-gap snap owns it.
    -- FACE WHAT THE SERVER FACES; MOVE WHERE IT MOVES. A body only goes forward along its own
    -- heading, so following a target used to mean TURNING toward where it was going: walking NPCs
    -- spun round or snapped their heads side to side (prod 2026-10-15), and a creature backing off
    -- or side-stepping in a fight turned its back on the player, then turned round to strike.
    -- Now the heading is always the server's, and the movement -- forward, back, sideways -- is
    -- split along that body to follow the target's own velocity plus closing the gap over
    -- CATCHUP_S. The split uses the heading the body HAS this frame: that is the one the engine
    -- moves it along (character.cpp). Out of steering (close and standing still) only the
    -- target's own velocity is followed, so a slow shuffle is still mirrored.
    local yawErr = friend.turn(target, curYaw)
    -- Finding 1754: who had turned to greet you (on this page alone) spun round in one picture when they walked on.
    -- 16 rad/s is the AI's own fastest turn for a body of speed 200 (steering.hpp getAngularVelocity).
    if actorKey ~= nil then yawErr = math.max(-16 * dt, math.min(16 * dt, yawErr)) end
    -- A CREATURE'S TOP SPEED IS ITS MAX SPEED. getRunSpeed is a creature's WALK speed, but a flier
    -- or a swimmer moves at its fly or swim speed (creature.cpp getMaxSpeed): the controls asked a
    -- slaughterfish for the wrong fraction, and it overshot and oscillated round its path.
    local speedOf = run and types.Actor.getRunSpeed or types.Actor.getWalkSpeed
    if gaitScale.creature == nil then gaitScale.creature = types.Creature ~= nil and types.Creature.objectIsInstance(self) end
    if types.Actor.getMaxSpeed and gaitScale.creature then speedOf = types.Actor.getMaxSpeed end
    -- Whoever swims or flies too (findings 456 and 1972): a run speed is about twice a swim speed.
    if types.Actor.getMaxSpeed and flying then speedOf = types.Actor.getMaxSpeed end
    local okT, top = pcall(speedOf, self)
    if not okT or type(top) ~= 'number' or top <= 0 then top = 150 end
    -- OT3-1082: ...AND ITS GAIT'S. A creature's run covers its formula speed x the run animation's
    -- velocity over the walk's (9.7 for the kwama forager, whose run is a leap), and the engine now
    -- moves a creature copy at exactly that average (mwmp/puppetgait.hpp). Steered against the
    -- formula alone, the copy was asked for 9.7 times what was meant, and capped at 1.25 x a crawl.
    -- Kept once known (a body's animations do not change; 1 is asked again: no animation yet).
    if gaitScale.creature and mp.gaitSpeedScale then
        local g = gaitScale[run]
        if not g then
            local okG, v = pcall(mp.gaitSpeedScale, self, run)
            g = (okG and type(v) == 'number' and v > 0) and v or 1
            if g ~= 1 then gaitScale[run] = g end
        end
        top = top * g
    end
    if actorKey == nil then top = friend.keepPace(now, flying and math.sqrt(tgtV * tgtV + (vz or 0) ^ 2) or tgtV, top) end
    -- A surge at its height is two to three times the pace of the gait (OT3-3165): so fast only where the creature goes so fast.
    if stride then most = math.max(most, math.min(friend.STRIDE_MAX, PUPPET_MAX_SPEED * tgtV / top)) end
    local cx, cy = vx, vy
    if steering then cx, cy = vx + gx / math.max(CATCHUP_S, interp.next), vy + gy / math.max(CATCHUP_S, interp.next) end
    -- OT3-1063 finding 380: A LEVITATING OR SWIMMING COPY MOVES IN 3D. The engine moves it along its
    -- pitched heading, so flat controls never lifted or sank it: a friend levitating up a tower
    -- left the copy on the floor until the 256 u distance snap, then it snapped up every second;
    -- a friend diving showed a body swimming level above them. Steer the vertical rate and gap
    -- too, and hold the pitch that carries it (the friend's own pitch when they fly where they look).
    local fwd, side, flyPitch
    if flying then
        local cz = vz or 0
        local vertGap = math.abs(dz) >= STEER_START
        if steering or vertGap then cz = cz + dz / math.max(CATCHUP_S, dt or 0) end
        if not steering and vertGap then cx, cy = vx, vy end
        fwd, side, flyPitch = Interp.flyControls(cx, cy, cz, curYaw, top, PUPPET_MAX_SPEED)
        if not steering and not vertGap and tgtV < 20 and math.abs(cz) < 20 then fwd, side, flyPitch = 0, 0, nil end
    else
        -- (The heading it moves along is the one it will have: the engine turns the body before it moves it.)
        fwd, side = Interp.bodyControls(cx, cy, curYaw + yawErr, top, most)
        -- A puppet that only needs to creep less than a step stands; the hysteresis above decides
        -- when it steers again.
        if not steering and tgtV < 20 then fwd, side = 0, 0 end
    end
    fwd, side = fwd * share, side * share
    if stride then fwd, side = Interp.holdGait(fwd, side, stride) end
    interp:orderedControls(fwd, side, curYaw + yawErr, top, flyPitch)
    -- Look up and down too (avatar.lua applies the input's pitch the same way); a flying copy
    -- that is moving holds the pitch that carries its vertical motion, and is told where the friend looks beside it:
    -- an archer leans into the aim, and one who rose with the bow drawn was bent straight up (OT3-3331).
    mp.puppetControls(self, fwd, side, yawErr, jumped, (flyPitch or target.pitch or 0) - curPitch, run, bit(target.flags, 1),
        flyPitch and (target.pitch or 0) or nil, stride, strides)
    friend.arms(target.flags, stance)
end

-- Whatever this script is told ends the rest (rest.park).
local function waking(s)
    for _, handlers in ipairs({ s.engineHandlers, s.eventHandlers }) do
        for name, fn in pairs(handlers) do
            if name ~= 'onUpdate' then
                handlers[name] = function(...)
                    rest.on, rest.n = false, 0
                    return fn(...)
                end
            end
        end
    end
    return s
end

-- OT3-278: every engine and event handler runs guarded (guard.lua): a malformed body is logged
-- as "[mp] handler <name> failed" (rate-limited) and the call returns nil, never a throw.
return guard.script(waking({
    engineHandlers = {
        onInit = function(initData)
            playerId = initData and initData.playerId
            actorKey = initData and initData.actorKey
            self:enableAI(false) -- the pose stream owns this actor, not the AI
            markPuppet(true)
        end,
        -- NOT ONLY A SAVE GAME. The engine unloads an INACTIVE object's scripts a few hundred
        -- frames after its cell goes out of view (ScriptTracker::unloadInactiveScripts) and
        -- reloads them through onSave/onLoad. A degraded puppet in the exterior a player had
        -- left came back with no key and its AI switched off: the next pose did not re-arm it,
        -- and it stood 200-500 u from the peer's NPC with no snap until the session ended
        -- (prod ar5tbvgs, Pelagiad, after a door hop between two interiors).
        onLoad = function(data)
            playerId = data and data.playerId
            actorKey = data and data.actorKey
            degradedKey = data and data.degradedKey
            degraded = degradedKey ~= nil
            if not (playerId or actorKey) then return end -- not a live puppet: its AI stays as MP_Detach left it
            self:enableAI(false)
            markPuppet(true)
        end,
        onSave = function()
            return { playerId = playerId, actorKey = actorKey, degradedKey = degraded and degradedKey or nil }
        end,
        onUpdate = onUpdate,
        -- OT3-840: see activeSince.
        onActive = function()
            activeSince = core.getRealTime()
            glowShown, glowCheckAt = {}, 0 -- OT3-1063: a body coming back into view shows its glows again
            friend.armsSeen = nil -- finding 1902: what they took out while we were away was out before we came
            interp:clear()
            placed = false
            -- Finding 1910: a player who stands still sends no pose (an NPC's holder streams on), and the last one came
            -- before this body did: without it they faced north, upright and with empty hands until they moved.
            if playerId and actorKey == nil then core.sendGlobalEvent('mpPoseAsk', { id = playerId, obj = self.object }) end
        end,
        onInactive = function()
            interp:clear()
            followAt = nil -- OT3-2705: the body left the scene, and the held shot with it
            friend.letGo() -- finding 1916: the raised arm too, and the key that held it: the next pose is no blow
            rxUse, pressLatch, releaseLatch = false, false, false
        end,
    },
    eventHandlers = {
        -- OT3-1093: THE PEER ROLLED OUR BLOW ON THIS BODY AS A MISS (SelfBlow ok=false, routed here by
        -- combat.lua to the body our swing met). Vanilla's miss cue, as omw/combat/local.lua plays it
        -- on the victim of a player's failed attack -- the cue onHitIntercept cancelled with the
        -- local chain. A landed blow needs nothing: its bar drop plays the hit (MP_Stats).
        -- OT3-1167: THE PEER ROLLED OUR BLOW ON THIS BODY AS A HIT (SelfBlow ok=true, routed here by
        -- combat.lua). A client-class script on this puppet now sees HitOnMe <weapon>, the peer's
        -- verdict instead of this engine's own roll (landedOnly: OnPCHitMe was set at the swing).
        mpBlowLanded = function(data)
            if data and data.critical then pcall(function() core.sound.playSound3d('critical damage', self) end) end -- finding 2061
            if not swungObject or core.getRealTime() - swungAt > BLOW_VERDICT_S then return end
            local id = swungObject
            swungLeft = swungLeft - 1
            if swungLeft <= 0 then swungObject = nil end
            pcall(mp.notePcHit, self.object, id, true, true)
        end,
        mpBlowMissed = function()
            swungLeft = math.max(0, swungLeft - 1) -- finding 2022
            if swungLeft <= 0 then swungObject = nil end
            pcall(function() core.sound.playSound3d('miss', self) end)
            blowMissedCount = blowMissedCount + 1
            pcall(function() mp.set('blowMissed', tostring(blowMissedCount)) end)
        end,
        -- OT3-103: an emote from the owner's chat line; playFresh over the idle, if the body
        -- has the group at all (pcall: an unknown group throws in the engine).
        MP_Emote = function(e)
            pcall(function()
                local anim = require('openmw.animation')
                if anim.hasGroup(self, e.group) then
                    playFresh(anim, e.group, { priority = anim.PRIORITY.Scripted or anim.PRIORITY.Weapon })
                end
            end)
        end,
        MP_Pose = function(e)
            -- OT3-278: a pose without a number t wedged the Interp buffer (its arithmetic threw on
            -- every later push), and one without y/z threw in onUpdate every frame. Dropped here.
            if type(e) ~= 'table' or type(e.t) ~= 'number' or type(e.x) ~= 'number'
                or type(e.y) ~= 'number' or type(e.z) ~= 'number' then return end
            -- OT3-840: not for a body out of view, nor one sent before it came into view.
            if e.t < activeSince or inactiveNow() then return end
            -- The peer is back and driving this actor again: re-arm. addScript on a script
            -- that is still attached is a silent no-op (no onInit), so this is the only
            -- place a degraded puppet learns the outage is over.
            -- ...or a cell-border detach whose new cell's first pose came before the script was
            -- removed (global.lua mpPuppetDetached then keeps it): drive it again.
            if degraded or (actorKey == nil and playerId == nil and e.actorKey ~= nil) then
                -- Finding 1903: the page fought here itself meanwhile. What the bars and the arms say next is what came of it.
                if degraded then friend.barsOwed = true; friend.armsSeen = nil end
                degraded = false
                actorKey = actorKey or degradedKey or e.actorKey
                placed = false
                self:enableAI(false)
                markPuppet(true)
            end
            -- Absent tier (a server predating G2, or renderLod = "full") means near: the
            -- fallback must be full fidelity, never a silent degrade.
            tier = e.tier or TIER_NEAR
            -- OT3-3714: not seen until now, and left standing meanwhile (actors.lua seenAgain): set down, however near it is.
            if e.afresh then
                interp:clear()
                placed = false
                rxUse = bit(e.flags, 3) -- a button it pressed or let go meanwhile is no blow now
            end
            -- A TELEPORT IS NOT A PATH. A friend who respawns or takes a door within the cell
            -- jumps thousands of units between two poses; interpolated, the render-delayed target
            -- swept the line between them, the distance snap put the body on a point of it, and
            -- the 1 s snap cooldown left it standing there. Start the buffer over at the new spot.
            local last = interp.buf[#interp.buf]
            local far = SNAP_BY_TIER[tier] or SNAP_BY_TIER[0]
            if last and e.x and ((e.x - last.x) ^ 2 + (e.y - last.y) ^ 2 + (e.z - last.z) ^ 2) > far * far then
                interp:clear()
                friend.leapt = true
                if drift then Drift.noteReset(drift) end
            end
            interp:push(e)
            if playerId ~= nil then
                local nowP = core.getRealTime()
                drift = drift or Drift.new(nowP)
                -- Late: by the time it arrived, render time had already passed it.
                local s = interp.buf[#interp.buf]
                if s and s.t < nowP - interp:delay() then Drift.noteLate(drift) end
            end
            local u = bit(e.flags, 3)
            if u and not rxUse then pressLatch = true; pressKind = math.floor(e.flags / 64) % 4; aliveOnHolder() end
            if rxUse and not u then releaseLatch = true end
            rxUse = u
            -- The LAST pose this puppet was handed, and the tier it came at. With global.lua's
            -- moveRx this pins a movement fault to ONE hop -- never routed, routed but not
            -- pushed, or pushed and not steered -- which is exactly the distinction that took
            -- an engine rebuild to make the first time.
            -- Twice a second, not per pose: a call out to the page on every pose of every
            -- puppet was ~18 a frame with a crowd of 20 (#159 s177), for one debug key.
            local nowRx = core.getRealTime()
            if nowRx - rxMirrorAt >= 0.5 then
                rxMirrorAt = nowRx
                mp.set('puppetRx', string.format('%.0f@t%d', e.y or 0, tier))
            end
        end,
        -- M2: full slot->recordId snapshot (items already granted by global.lua).
        MP_Equip = function(data)
            local slots = {}
            for slot, id in pairs(data.slots or {}) do
                slots[tonumber(slot) or slot] = id
            end
            pendingEquip = slots
            -- 30 s, not 3: the granted item lands in the inventory a frame after MP_Equip, and a
            -- client whose frames run 3-10 s apart under load (a full sweep) passed the deadline
            -- before it existed -- setEquipment then ran without it and the slot was dropped
            -- for good (s148: the friend's torch, #120/#127; never in isolation).
            equipRetryUntil = core.getRealTime() + 30
        end,
        -- M2/M4: mirror the remote actor's dynamic stats (health bar, death pose).
        MP_Stats = function(data)
            local d = types.Actor.stats.dynamic
            -- `stat` is nil when this object is no longer a live actor -- a puppet caught
            -- mid-despawn still receives events already in flight. Indexing it threw, and a
            -- throwing handler takes its WHOLE subsystem down: this puppet's health bar and
            -- death pose stop updating for the rest of the session, long after the despawn
            -- that caused it. Seen during a peer outage, where puppets churn.
            local function apply(stat, v)
                local before = stat and stat.current
                if stat and v then
                    stat.base = v.b
                    stat.current = v.c
                end
                return before ~= nil and v and v.c ~= nil and v.c < before
            end
            -- Finding 633: another actor's blow landed there. A client-class script here asks HitOnMe and
            -- compares the health in the same frame (ValbrandrDraugr), so it is noted before the bar falls.
            -- Finding 639: the first health this body hears of (a reload, or a friend who comes later) is a fall too.
            local by = type(data.hit) == 'table' and data.hit.by or (not statsSeen and data.was) or nil
            if type(by) == 'string' then pcall(mp.notePcHit, self.object, by, true, true) end
            -- OT3-2718: a friend whose first bars here say 0 fell before we came: laid down (as OT3-2679 does the
            -- dead of the cell's record), before the bar below would have them cry out and fall.
            if playerId and not statsSeen and data.hp and (data.hp.c or 1) <= 0 and mp.layDead then pcall(mp.layDead, self.object) end
            -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
            local wasStat = d.health(self)
            local wasHp = wasStat and wasStat.current or -1
            -- @testhook end
            local hpDrop = apply(d.health(self), data.hp)
            local resync = not statsSeen or friend.barsOwed == true or data.again == true -- finding 2762: said again, or another world's body
            statsSeen = true
            friend.barsOwed = nil
            -- Finding 2905: their death was told just before these bars (OT3-672) and has put the bar at 0 already: the blow
            -- that killed took nothing away any more, and was the one blow without a sound or blood. Only a blow: the holder
            -- names it (`hit`), or we struck just now ourselves. A fall, a drowning, a script that kills stay as they were.
            if data.hp and (data.hp.c or 1) <= 0 then
                if friend.fellAt and core.getRealTime() - friend.fellAt <= 2 and (type(data.hit) == 'table'
                    or core.getRealTime() - lastSwingAt <= SWING_FEEL_WINDOW_S) then hpDrop = true end
                friend.fellAt = nil
            end
            -- OT3-2718, finding 1900: the first bars after we came: an old wound is no blow, no thud and no flinch. For an
            -- NPC it is one when the holder names the contact (`hit`: this moment's), when we struck just now ourselves, or
            -- when it is their death (who was dead before we came is in the cell's record).
            if resync and (playerId or not (type(data.hit) == 'table' or data.hp and (data.hp.c or 1) <= 0
                or core.getRealTime() - lastSwingAt <= SWING_FEEL_WINDOW_S)) then hpDrop = false end
            -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
            if resync and data.hp then -- s2209
                print(string.format('[mp] first bars "%s" %.1f -> %.1f %s by %s', tostring(self.object.recordId), wasHp, data.hp.c or -1,
                    hpDrop and 'heard' or 'silent', type(data.hit) == 'table' and 'hit' or (data.hp.c or 1) <= 0 and 'death'
                    or core.getRealTime() - lastSwingAt <= SWING_FEEL_WINDOW_S and 'us' or 'nothing'))
            end
            -- @testhook end
            apply(d.magicka(self), data.mp)
            local ftDrop = apply(d.fatigue(self), data.ft)
            -- Finding 1977: the blow threw this enemy down where it is simulated: down it goes here (the engine
            -- stands it up again at the end of the animation, as there), and no flinch on top of the fall.
            local thrown = data.kd == true and not (data.hp and (data.hp.c or 0) <= 0)
            if thrown then pcall(mp.setKnockedDown, self.object) end
            -- THE FEEL OF THE BLOW (backlog 310): the bar drop is what actually landed on the
            -- holder, so this is where the sound belongs. Health down = a hit (blood at the
            -- last local swing's position if it was recent; a drop from elsewhere has no
            -- position, so no blood). Fatigue-only down with the simulator's word for it = a punch
            -- (combat.cpp getHandToHandDamage's sounds). Nothing plays 'miss': no engine
            -- knows a miss for certain, and running drains fatigue too, hence the window.
            pcall(function()
                local recent = core.getRealTime() - lastSwingAt <= SWING_FEEL_WINDOW_S
                -- ...and the FLINCH (s171). The holder's actor plays its hit reaction on a landed
                -- blow; the puppet only changed a number, so a landed hit looked like a miss to the
                -- player who landed it. A PUNCH TOO: hand-to-hand lands on fatigue, the engine
                -- flinches the victim for it all the same (Creature/Npc::onHit), and unarmed fights
                -- showed no hit at all (prod 2026-10-16). Not on the killing blow (death plays) nor
                -- the knockout (fatigue gone: the engine drops the body itself).
                local function flinch()
                    if thrown then return end
                    if (data.hp and (data.hp.c or 0) <= 0) or (data.ft and (data.ft.c or 0) <= 0) then return end
                    playFlinch()
                end
                -- OT3-289: this drop confirms a hit predictHit already played: no second copy.
                -- One prediction answers one drop, inside the same window as the swing feel.
                local predicted = (hpDrop or ftDrop) and core.getRealTime() - hitPredictedAt <= SWING_FEEL_WINDOW_S
                if predicted then
                    hitPredictedAt = 0
                elseif hpDrop then
                    flinch()
                    friend.wound(data, resync)
                -- Finding 1979: an enemy's fatigue also falls for a swing of their own, a block, a run: a miss of ours beside
                -- one of these was heard as a punch that landed, and a friend's punch not at all. The simulator says it (`pn`).
                -- A friend's body (a duel) has no such word: there our own swing decides, as before.
                elseif ftDrop and (data.pn == true or playerId and recent) then
                    if core.getRealTime() - lastPunchSoundAt > SWING_FEEL_WINDOW_S then
                        core.sound.playSound3d(math.random(2) == 1 and 'Hand To Hand Hit' or 'Hand To Hand Hit 2', self)
                    end
                    flinch()
                end
                if hpDrop or ftDrop then lastSwingAt = 0; lastPunchSoundAt = 0 end
            end)
            -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
            if not playerId then pcall(friend.sawBlow, data, hpDrop, ftDrop) end
            -- @testhook end
            -- Speed is the one attribute the body needs: on the template's Speed a fast
            -- friend's puppet fell 128 units behind and teleported (backlog 134).
            -- Finding 456: plus whatever the stream showed this body needs to keep up (keepPace).
            if type(data.speed) == 'number' then friend.statSpeed = data.speed; friend.applySpeed() end
        end,
        -- M4: authoritative death from the holder. Zero health so the engine plays the
        -- death animation locally; puppet steering stops.
        MP_Kill = function(data)
            dead = true
            zeroControls()
            -- OT3-2718: a body made dead (ghosts.lua: what a friend loots) lies there; it does not fall now.
            if type(data) == 'table' and data.lies == true and mp.layDead then pcall(mp.layDead, self.object) end
            -- A corpse does not glow (vanilla's updateContinuousVfx drops a dead body's loops).
            if next(EffectFx.bookWanted(glowBook, core.getRealTime())) ~= nil then magicFxAt = core.getRealTime() end -- of magic: no blood (OT3-1220)
            glowBook = EffectFx.newBook()
            flashBook = EffectFx.newBook()
            pcall(refreshGlow, core.getRealTime())
            pcall(function()
                local health = types.Actor.stats.dynamic.health(self)
                local lived = health.current > 0
                health.current = 0
                -- Finding 2905: the blow that killed. A private copy's death names it (`hit`), and no bars follow; anybody
                -- else's bars come right after this (MP_Stats).
                if not lived then return end
                if type(data) ~= 'table' or type(data.hit) ~= 'table' then friend.fellAt = core.getRealTime() return end
                if core.getRealTime() - hitPredictedAt > SWING_FEEL_WINDOW_S then friend.wound(data) end -- else OT3-289: played
                hitPredictedAt, lastSwingAt = 0, 0
            end)
        end,
        MP_Revive = function()
            dead = false
            friend.fellAt = nil
            friend.letGo() -- a friend falls by their bar alone: nothing above ran when they died with the weapon raised
            -- OT3-2718: global.lua stood this friend up in the frame before. When their death reached us in that same
            -- frame, there was no dead body to stand up yet. Nothing on one that lives.
            if playerId then pcall(mp.resurrect, self.object) end
        end,
        -- M5 cosmetic: mirror a remote caster's spell animation (best effort — a missing
        -- animation group must never break the puppet).
        -- Finding 575: this friend's shield stopped a blow on the peer: seen and heard here too.
        MP_CriesOut = function(data) -- finding 2675: a friend was struck
            if not dead and data then pcall(shared.cryOut, core, self, data.file) end
        end,
        MP_ArmourRang = function(data) -- finding 2781: the blow met a friend's armour, the killing one too
            if type(data) == 'table' and type(data.snd) == 'string' then pcall(core.sound.playSound3d, data.snd, self) end
        end,
        MP_Blocked = function(data)
            if dead or not data then return end
            pcall(flinch.block)
            if type(data.snd) == 'string' then pcall(core.sound.playSound3d, data.snd, self) end
            -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
            if not playerId then
                print(string.format('[mp] block told %s snd=%s | ring=%s', friend.whoIs(), tostring(data.snd):gsub(' ', '_'), friend.playing(tostring(data.snd))))
                friend.shows('block', 0.15)
            end
            -- @testhook end
        end,
        -- OT3-2680: a summoned creature came: the light around it, as summoning.cpp shows it. A body has no
        -- animation to hang it on until it is in the scene (addVfx would throw later, unseen): asked again.
        MP_Summoned = function(data)
            local anim, n = require('openmw.animation'), type(data) == 'table' and data.n or 0
            if anim.hasAnimation(self) then
                -- OT3-2696: a player who arrives by an Intervention has the other one around them (spelleffects.cpp).
                local static = types.Static.record(type(data) == 'table' and data.fx or 'VFX_Summon_Start')
                if static then anim.addVfx(self, static.model) end
            elseif n < 30 then
                self:sendEvent('MP_Summoned', { n = n + 1, fx = type(data) == 'table' and data.fx or nil })
            end
        end,
        MP_CastFx = function(data)
            local anim = require('openmw.animation')
            -- Finding 534: the gesture the caster makes: on self, touch or target, by the first effect
            -- (character.cpp). An enchanted item or a scroll moves no arm on the caster's own screen.
            if not (data and data.kind == 'enchant') then
                pcall(function()
                    local how = 'self'
                    pcall(function()
                        local R, spell = core.magic.RANGE, core.magic.spells.records[data.spellId]
                        local range = spell and spell.effects[1] and spell.effects[1].range
                        how = range == R.Touch and 'touch' or range == R.Target and 'target' or 'self'
                    end)
                    -- Finding 538: a creature with no casting gesture casts with one of its attacks,
                    -- as its own engine shows it (character.cpp chooseRandomAttackAnimation).
                    if types.Creature and types.Creature.objectIsInstance(self) and not anim.hasGroup(self, 'spellcast') then
                        local groups = {}
                        for i = 1, 3 do if anim.hasGroup(self, 'attack' .. i) then groups[#groups + 1] = 'attack' .. i end end
                        if #groups > 0 then
                            playFresh(anim, groups[math.random(#groups)], { priority = anim.PRIORITY.Weapon, startKey = 'start', stopKey = 'stop' })
                        end
                        return
                    end
                    playFresh(anim, 'spellcast', {
                        priority = swingPriority(anim), startKey = how .. ' start', stopKey = how .. ' stop' })
                end)
            end
            friend.cast = { id = data and data.spellId, at = core.getRealTime() } -- OT3-2684
            -- The school's cast sound and the effect's casting glow, as the caster's own
            -- engine played them. Best effort: a spell this client has no record for is silent.
            pcall(function()
                local spell = core.magic.spells.records[data and data.spellId]
                local eff = spell and spell.effects[1] and spell.effects[1].effect
                if not eff then return end
                local skill = core.stats.Skill.records[eff.school]
                local snd = skill and skill.school and skill.school.castSound
                core.sound.playSound3d((snd and snd ~= '' and snd) or (eff.school .. ' cast'), self)
                -- OT3-2681: all of its pictures and the glow on both hands (a rat has none). Only the first
                -- effect's picture was shown.
                for _, p in ipairs(EffectFx.castPictures(spell.effects, function(id)
                    local static = types.Static.record(id)
                    return static and static.model
                end)) do
                    if not p.bone or anim.hasBone(self, p.bone) then
                        anim.addVfx(self, p.model, { vfxId = p.id, boneName = p.bone, particleTextureOverride = p.particle })
                    end
                end
            end)
        end,
        -- OT3-1063 (finding 012): what the owner's or the holder's magic shows on this body.
        -- { burst = { effect ids applied by the relay just now }, glow = { key = record id,
        -- ids = { GLOW_ONLY effect ids }, ttl = seconds, sound = bool }, unglow = record id,
        -- reset = true: drop every glow first, before = true: the burst was cast before this player came }.
        MP_EffectFx = function(data)
            if type(data) ~= 'table' or dead then return end
            -- A resync hands the whole set over (OT3-1063 finding 013): the glows held go first.
            if data.reset == true then glowBook = EffectFx.newBook() end
            for _, id in ipairs(type(data.burst) == 'table' and data.burst or {}) do
                if type(id) == 'string' then playBurst(id, data.before == true); magicFxAt = core.getRealTime() end
            end
            local now = core.getRealTime()
            local l = data.landed
            if type(l) == 'table' and type(l.ids) == 'table' and EffectFx.landsHere(l, friend.cast or {}, now) then
                for _, id in ipairs(l.ids) do if type(id) == 'string' then EffectFx.playBurst(core, types, self, id) end end -- their own doing: no word comes
            end
            local g = data.glow
            if type(g) == 'table' and type(g.key) == 'string' and type(g.ids) == 'table' then
                local ids = {}
                for _, id in ipairs(g.ids) do
                    if type(id) == 'string' and EffectFx.GLOW_ONLY[id] then ids[#ids + 1] = id end
                end
                local ttl = math.min(EffectFx.TTL_MAX, math.max(0, tonumber(g.ttl) or EffectFx.TTL_MAX))
                EffectFx.bookAdd(glowBook, g.key, ids, now + ttl)
                if g.sound then
                    for _, id in ipairs(ids) do
                        local eff = effectRecord(id)
                        if eff and flashDue(id, false) then pcall(playHitSound, eff) end
                    end
                end
            end
            if type(data.unglow) == 'string' then EffectFx.bookRemove(glowBook, data.unglow) end
            refreshGlow(now)
        end,
        -- OT3-3667: a spell or a blade has landed on this body, by the simulator's word: { fx = { effect ids }, k = 'strike' or
        -- nil }. As playEffects would show it: on a dead body too, for the blow may be what killed it.
        MP_BodyFlash = function(data)
            if type(data) ~= 'table' then return end
            if EffectFx.showTurned(types, self, data.k) then -- OT3-3607
                -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
                print(string.format('[mp] OT3-3667 light %s on %s', data.k, tostring(self.object.recordId)))
                -- @testhook end
                return
            end
            if type(data.fx) ~= 'table' then return end
            local now = core.getRealTime()
            for _, id in ipairs(data.fx) do
                local eff = type(id) == 'string' and effectRecord(id)
                if eff and flashDue(id, true) then
                    if not EffectFx.GLOW_ONLY[id] then EffectFx.playBurst(core, types, self, id)
                    elseif dead then EffectFx.playBurst(core, types, self, id, false, true)
                    else
                        pcall(playHitSound, eff)
                        EffectFx.bookAdd(flashBook, 'flash', { id }, now + EffectFx.FLASH_GLOW_S)
                    end
                    -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
                    print(string.format('[mp] OT3-3667 light %s %s on %s', tostring(data.k or 'spell'), id, tostring(self.object.recordId)))
                    -- @testhook end
                end
            end
            if data.k ~= 'strike' then magicFxAt = now end -- the harm of a spell draws no blood (OT3-1220)
            refreshGlow(now)
        end,
        -- The holder stopped driving this actor: it left the cell, changed cell, or (with
        -- data.degraded) the peer is gone and nobody simulates it. Re-enable AI (the
        -- mDisableAI control persists after removeScript, so it must be cleared here) and
        -- stop driving. Only the sim peer ever holds a cell, so there is no handoff to a
        -- client here -- a detach is loss or departure. Degraded keeps the script (and the
        -- hit intercept) attached; the other cases have global.lua remove it right after.
        MP_Detach = function(data)
            degraded = data and data.degraded == true
            -- A second outage before any pose re-armed it must not forget the address.
            degradedKey = degraded and (actorKey or degradedKey) or nil
            actorKey = nil
            playerId = nil
            dead = false
            followAt = nil -- finding 1916: nobody ends this blow any more, and the pose that takes the body up again is none
            friend.letGo()
            rxUse, pressLatch, releaseLatch = false, false, false
            zeroControls()
            -- Finding 1904: our own line is lost. The fight the simulator put on this copy is not fought out on this page
            -- alone, against a player whose keys are held; it is said again after the rejoin (actors.lua catchUpCell).
            if data and data.lost then pcall(function() I.AI.removePackages('Combat') end) end
            self:enableAI(true)
            -- No longer somebody else's actor: the engine may apply magic damage to it again.
            markPuppet(false)
            if degraded then return end
            -- Ask the GLOBAL script to remove us, now that AI is back on. `removeScript` is
            -- bound on GObject only (objectbindings.cpp) — it does not exist on a local
            -- script's `self`, so the previous `self:removeScript(...)` here threw and the
            -- pcall around it swallowed the failure: the script was NEVER removed on
            -- handoff, despite the comment claiming it was.
            --
            -- The global script still must not remove it directly on MP_Detach: sendEvent
            -- lands next frame while removeScript takes effect at once, so doing it there
            -- destroyed this script before it re-enabled AI, freezing the cell's NPCs. The
            -- extra event hop preserves that ordering — AI is on before removal is handled.
            core.sendGlobalEvent('mpPuppetDetached', { obj = self.object })
        end,
    },
}))
