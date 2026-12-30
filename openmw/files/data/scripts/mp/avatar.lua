-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
-- Phase 3: PEER-side avatar driver. Attached (on the sim peer only) to the body that
-- embodies a connected player, in place of puppet.lua: where a puppet STEERS toward poses
-- the owner's client reported, an avatar is driven by the player's raw INPUT — the peer's
-- physics and animation produce the authoritative pose, which global.lua streams back
-- (mp.sendAvatarMoveBatch) for the server to fan out.
--
-- Input arrives as mpAvatarInput events routed by global.lua from MP_PlayerInput. Between
-- frames the LAST input holds (a 30 Hz stream against a 20 fps sim means roughly one or two
-- per frame); if the stream stops (owner lagging or gone) the avatar coasts to a stop
-- rather than running into a wall forever.
--
-- Like puppet.lua: AI off while attached. The body is never detached, only despawned with
-- its player (global.lua), so there is no detach hop to keep mDisableAI from latching.

local self = require('openmw.self')
local types = require('openmw.types')
local core = require('openmw.core')
local I = require('openmw.interfaces')
local mp = require('openmw.mp')
local util = require('openmw.util')
local shared = require('scripts.mp.shared')
local guard = require('scripts.mp.guard') -- OT3-278
local nearby = require('openmw.nearby')
local fallheal = require('scripts.mp.fallheal') -- OT3-916: the floor search's candidates and choice (pure)

-- PvP POLICY, pushed by avatars.lua (mpAvatarPolicy) on spawn, on every server PvpPairs and on
-- a cadence. The peer resolves avatar-vs-avatar melee NATIVELY, so the server's pvp plugin
-- never sees it: the server asks the plugin per pair and this body learns who may hurt it.
-- hands = {[object id] = player id} (avatar bodies and their followers), the same for every body and so kept
-- once, in the mpPvp storage section (finding 1027; pvp.handOf); mayHitMe = {[player
-- id] = true}; me = this body's player id. A blow from a hand not in mayHitMe is refused;
-- an NPC's blow (not a hand) is untouched. Default deny: nothing pushed = no PvP.
local pvp = { hands = nil, mayHitMe = {}, me = nil } -- hands: only when an event brought them
local placed = false -- the WoW model: global.lua stands this body on its owner's poses (mpAvatarPolicy)
-- OT3-500: this peer drives this body but another region's peer owns the player's cell (mpAvatarPolicy
-- `border`). A blow landing here is cancelled and sent on to that peer (avatars.lua mpAvatarBorderHit);
-- one it sends back (attack.mpBorder) lands normally.
local border = false
-- A PLACED BODY PAYS FOR ITS OWNER'S MOVEMENT. The engine charges fatigue for running, swimming,
-- sneaking (mwmechanics/character.cpp) and jumping (mwphysics/physicssystem.cpp) only to a body
-- that moves itself, and a placed one never does -- so the avatar's bar stayed full, and the 4 Hz
-- report (player.lua MP_SelfStats) refilled the owner's every time a jump or a sprint spent it
-- (prod 2026-10-23, 1.6.6). The same formulas, on the owner's input; fatigue stays the peer's,
-- where combat reads it. One table, not more locals.
local placedFatigue = {}
-- THE OWNER'S SWING, NOT JUST ITS BUTTON. A blow's strength is how long the body was wound up
-- when the use control let go (character.cpp), and a press that arrives while this body is still
-- in the last swing's follow-through starts the wind-up late: the owner's release then landed a
-- frame or two into it. Prod 2026-10-15..23: most avatar blows went out at strength 0 (16:00 on
-- the 23rd, 84 of 155) whatever the owner held. So a press is kept until this body actually winds
-- up, and the wind-up runs as long as the owner held the button (a tap stays a tap), capped.
local strike = { down = false, pressAt = 0, holdS = 0, pending = false, windupAt = nil, deadline = 0, spent = false, kind = 0 }
strike.MAX_HOLD_S, strike.START_WAIT_S = 1.5, 2.0
-- OT3-1063 finding 425: A DEATH ENDS THE SWING. The killing blow's stagger never ends on a corpse, so
-- the use latch (kept while staggered) and the pending press lived through the whole death wait and the
-- body swung by itself the moment it respawned, at whoever stood there. Whatever was held is spent: the
-- next swing needs a new press.
function strike.die(useBit)
    strike.pending, strike.windupAt, strike.down, strike.spent = false, nil, useBit == true, useBit == true
    strike.nxt, strike.gap, strike.aim, strike.shot = nil, false, nil, nil
end
-- OT3-1063 finding 429: THE ATTACK IS THE ONE THE PLAYER CHOSE. Input bits 6-7: 1 chop, 2 slash, 3 thrust.
-- controls.use is the engine's AttackType (Any 1, Chop 2, Slash 3, Thrust 4), and Any on a body without AI
-- is a random one (character.cpp getRandomAttackType). Kept past the release for a tap not yet started.
function strike.use(on) return on and 1 + strike.kind or 0 end
-- OT3-1063 finding 431: A PRESS IS A SWING ONLY WITH A WEAPON DRAWN (bit 4). The use bit is also the cast of
-- a spell. The avatar never casts, so that press waited START_WAIT_S for a body that was not going to start,
-- and a weapon drawn in the meantime swung by itself, at whoever stood there.
function strike.pressed(d) return shared.bit(d.flags, 3) and shared.bit(d.flags, 4) end
-- Finding 433: ...NOR IS A LOCKPICK'S OR A PROBE'S CLICK. Their use has no wind-up (character.cpp
-- PickProbe), so it is never seen to start; queued, it went to the weapon taken in hand next.
function strike.toolInHand()
    local ok, tool = pcall(function()
        local w = types.Actor.getEquipment(self, types.Actor.EQUIPMENT_SLOT.CarriedRight)
        return w ~= nil and (types.Lockpick.objectIsInstance(w) or types.Probe.objectIsInstance(w))
    end)
    return ok and tool == true
end
-- Finding 1927: HOW LONG IS THE OWNER'S TIME, NOT THE LINE'S. A press and its release that a stalled line lets
-- through together were a full blow of no strength (an arrow that fell short), and of two blows let through
-- together the first was lost. `sim` = the seconds the owner's game ran since their last input (nil: an
-- untimed one, then the clock here). A press that finds the last blow still under way waits for its turn in
-- `nxt`, one at most, and only when the owner began it NEXT_S after the one before: clicks faster than any
-- weapon strikes are one blow, as in their own game.
-- `aim` = the input's { yaw, pitch }: a blow the line SQUEEZED (its release came LATE_S or more too soon after its
-- press) is struck that much later than its release, and goes where the owner aimed then, not where they look by
-- now (strike.aimFor). Never judged by when the body lets go: that has this simulator's own frames in it (20 a
-- second, 10 to 15 in a full world), and most blows on a good line went where the owner had looked before.
strike.NEXT_S, strike.AIM_S, strike.LATE_S = 0.5, 0.25, 0.2
function strike.input(useBit, now, sim, kind, aim)
    strike.clock = (strike.clock or 0) + (sim or 0)
    if not useBit then strike.spent = false end
    if useBit and not strike.down then
        local tool = strike.toolInHand()
        local apart = sim and strike.pressSim and strike.clock - strike.pressSim >= strike.NEXT_S
        strike.down = true
        if strike.pending and not tool and (apart or strike.nxt) then
            strike.nxt = { pressAt = now, pressSim = strike.clock, deadline = now + strike.START_WAIT_S, kind = kind }
        else
            strike.pressAt, strike.pressSim, strike.pending, strike.windupAt = now, strike.clock, not tool, nil
            strike.deadline, strike.nxt, strike.gap, strike.aim = now + strike.START_WAIT_S, nil, false, nil
        end
    elseif not useBit and strike.down then
        strike.down = false
        local n = strike.nxt or strike
        n.holdS = math.min(strike.MAX_HOLD_S, sim and strike.clock - (n.pressSim or strike.clock) or now - n.pressAt)
        n.aim = n.holdS - (now - n.pressAt) > strike.LATE_S and aim or nil
    end
    if useBit and kind then (strike.nxt or strike).kind = kind end -- the attack the button is held for
end
-- Where the body aims while it strikes a blow whose release is past; nil = where the owner looks now.
function strike.aimFor(now)
    if strike.shot and now < strike.shot.till then return strike.shot.aim end
    if strike.pending and not strike.gap and (strike.nxt or not strike.down) then return strike.aim end
end
-- `want` is what the raw input says this frame; returns whether use stays held.
function strike.hold(want, body, now)
    if strike.spent then return false end
    if not strike.pending then return want end
    if strike.gap then -- finding 1927: the blow before this one has to leave the wind-up first
        if body == 'windup' and now < strike.deadline then return false end
        strike.gap = false
        return false
    end
    if body == 'windup' and not strike.windupAt then strike.windupAt = now end
    if strike.down and not strike.nxt then return true end
    if not strike.windupAt then
        if now < strike.deadline then return true end -- not started yet: keep pressing
    elseif now - strike.windupAt < strike.holdS then
        return true -- wind up as long as the owner did
    end
    -- the arrow leaves, and the blade meets its mark, a moment after the hand lets go
    strike.shot = strike.aim and { aim = strike.aim, till = now + strike.AIM_S } or nil
    local n = strike.nxt
    if n then
        strike.nxt, strike.gap, strike.aim = nil, true, n.aim
        strike.pressAt, strike.pressSim, strike.windupAt = n.pressAt, n.pressSim, nil
        strike.deadline, strike.holdS, strike.kind = n.deadline, n.holdS or 0, n.kind or strike.kind
        strike.pending = strike.down or now < n.deadline
        return false
    end
    strike.pending = false
    return want
end
function placedFatigue.spend(loss)
    if not (loss and loss > 0) then return end
    pcall(function()
        local f = types.Actor.stats.dynamic.fatigue(self)
        -- the engine's setCurrent(cur - loss, cur < 0): a bar at or above zero stops at zero
        if f.current >= 0 then f.current = math.max(0, f.current - loss) end
    end)
end
function placedFatigue.encumbrance()
    local ok, e, c = pcall(function() return types.Actor.getEncumbrance(self), types.Actor.getCapacity(self) end)
    if not ok or not e or not c then return 0, false end
    return (c > 0 and e / c or 1), e > c -- getNormalizedEncumbrance; over capacity spends nothing
end
function placedFatigue.flying()
    local ok, e = pcall(function() return types.Actor.activeEffects(self):getEffect('levitate') end)
    return ok and e ~= nil and (e.magnitude or 0) > 0
end
-- The engine's own order (character.cpp): sneak only on land and not flying, swimming next, a run
-- not while flying. Levitating costs nothing.
function placedFatigue.move(dt, move, side, run, sneak)
    local speed = math.min(1, math.sqrt((move or 0) ^ 2 + (side or 0) ^ 2))
    if speed <= 0 or not (dt and dt > 0) then return end
    local enc, over = placedFatigue.encumbrance()
    if over then return end
    local G = core.getGMST
    local okw, swim = pcall(types.Actor.isSwimming, self)
    swim = okw and swim
    local fly = placedFatigue.flying()
    local loss = 0
    if sneak and not swim and not fly then loss = G('fFatigueSneakBase') + enc * G('fFatigueSneakMult')
    elseif swim then
        loss = run and (G('fFatigueSwimRunBase') + enc * G('fFatigueSwimRunMult'))
            or (G('fFatigueSwimWalkBase') + enc * G('fFatigueSwimWalkMult'))
    elseif run and not fly then loss = G('fFatigueRunBase') + enc * G('fFatigueRunMult') end
    placedFatigue.spend(loss * dt * speed)
end
-- Only a jump the engine would make (character.cpp / physicssystem.cpp): not sneaking, swimming,
-- flying, over-encumbered or on the floor -- the key alone is not a jump.
function placedFatigue.jump(sneak)
    local okw, swim = pcall(types.Actor.isSwimming, self)
    local okk, down = pcall(function() return mp.isFloored(self.object) end)
    local enc, over = placedFatigue.encumbrance()
    if sneak or (okw and swim) or placedFatigue.flying() or over or (okk and down) then return end
    placedFatigue.spend(core.getGMST('fFatigueJumpBase') + enc * core.getGMST('fFatigueJumpMult'))
end
-- OT3-294 part 4: DOWNED / PROTECTED, pushed by avatars.lua (mpAvatarDowned). Downed: this body
-- is a corpse (made one if it is not), takes no input, its bars are not written. Protected (a
-- revive's protectMs): every hit vetoed, health held, harmful effects dropped, no swing. Both
-- end on their own clock too, so no lost event leaves a body untouchable for good.
local docSkillsSaid = nil -- OT3-278: the last doc's skills line (mpAvatarStats)
-- OT3-278: this body has taken its bars from a doc once. The peer owns them from then on: a
-- later doc's `c` is the server's copy of an old bar report (mpAvatarStats).
local barsSeeded = false
-- OT3-278: the same for attribute damage (`<attr>_damage` in a doc's attributes).
local damageSeeded = false
local dn = { on = false, deadline = 0, protectUntil = 0, floorHp = nil, killSaid = false }
dn.PROTECT_MAX_S, dn.SAFETY_DEFAULT_S = 60, 70 -- OT3-906: = avatars.lua PROTECT_MAX_S (config.ts REVIVE_PROTECT_MAX_SEC)
function dn.protectedNow() return core.getRealTime() < dn.protectUntil end
-- A down this engine did not cause (the owner's client died where this peer does not hold the
-- cell; a body rebuilt alive at 10% after a restart or handoff): make it the corpse it is.
function dn.holdDowned()
    pcall(function()
        if types.Actor.isDead(self) then return end
        local hp = types.Actor.stats.dynamic.health(self)
        if hp.current > 0 then
            hp.current = 0
            if not dn.killSaid then
                dn.killSaid = true
                print('[mp] downed: avatar body was alive, laid down (health 0)')
            end
        end
    end)
end
-- Inside the window: health never drops below the revive's (a damage-over-time, an area effect
-- or a projectile already in flight), and a harmful temporary effect is taken off.
function dn.holdProtected()
    pcall(function()
        local hp = types.Actor.stats.dynamic.health(self)
        -- never raised: the resurrect's full bar can still read here the frame the revive's hp lands
        if dn.floorHp and hp.current < dn.floorHp then hp.current = dn.floorHp end
    end)
    if dn.movie then return end -- finding 1306: the world only stands still: a poison is there after it
    pcall(function()
        local actives = types.Actor.activeSpells(self)
        local drop = {}
        for _, sp in pairs(actives) do
            if sp.temporary then
                for _, e in pairs(sp.effects or {}) do
                    local rec = core.magic.effects.records[e.id]
                    if rec and rec.harmful then drop[#drop + 1] = sp.activeSpellId; break end
                end
            end
        end
        for _, aid in ipairs(drop) do pcall(function() actives:remove(aid) end) end
    end)
end

local input = nil -- latest {seq, move, side, yaw, pitch, flags}
local inputAt = 0
local appliedSeqSent = nil -- the newest input seq this body has put into its controls
-- WHERE THIS BODY STOOD WHEN THE SEQ ARRIVED, not where it stands a frame or two later. The
-- peer steps at 20 fps and the owner sends at 30 Hz, so a pose stamped "seq N" already held
-- up to 1.5 frames (up to 75 ms) of N's movement that the owner's ring entry for N does not:
-- 0-12 units of phantom divergence on every running sample, corrected as if it were real.
-- Backed off by the frames N has run plus half a frame for when inside a frame it arrived.
local frameNo, appliedFrame, lastPos, stepVel = 0, 0, nil, nil
local FRAME_STEP_MAX = 200 -- a per-frame move beyond this is a teleport, not a velocity
-- The owner's simulated time not yet spent (see the timed branch in onUpdate). Capped so a burst
-- after a stall cannot owe the avatar seconds of running; the correction absorbs the rest.
local timed = false
local segs = {} -- {t = seconds left, d = the controls for them}, played in order
local SEGS_MAX_S = 0.5 -- a 200 ms hitch plus a burst behind it; beyond that the correction absorbs it
local SEGS_LAG_S = 0.1 -- queued beyond this, a standing segment is skipped rather than waited out
local lastDone = nil -- seq of the newest input whose time has been played in full
local prevTimed = nil -- the controls the NEXT input's time was spent under (see mpAvatarInput)
local sinceDone = util.vector3(0, 0, 0)
local frameDt, spendPrev, tailPrev, doneInPrev = 0, 0, 0, false
-- OWED: time this body kept moving under the newest input while the queue was dry, paid back
-- out of the next segments. A dry queue used to LOSE the rest of the frame, the time came in
-- later anyway, and during a continuous run the queue only grew until the cap dropped real
-- movement (s172 #159: the pose ~0.6 s behind, the owner corrected up to 100 u). Bounded: a
-- stop that arrives late overshoots by at most OWED_MAX_S of movement (0.25 overshot a stop by
-- 20 u in the replay; 0.15 keeps every pose within 8 u of the owner's ring and still cuts the
-- bursty-link lag from 0.44 s to 0.29 s).
local owed, OWED_MAX_S, owedDonePrev = 0, 0.15, 0
local motionSaidAt = nil -- the once-a-second motion line
-- 1.0, not 0.35: a TCP retransmit stall (300 ms RTO, seconds on a Wi-Fi roam) must not stop
-- the avatar while the owner keeps running -- the burst collapses to the newest input and the
-- owner is snapped back by v x stall (#205).
local INPUT_HOLD_S = 1.0 -- coast to a stop when the stream stops
local USE_HOLD_S = 2.0 -- ...but keep a held attack/draw this long (see the hold branch)

local prevJump = false
-- EDGES ARE LATCHED UNTIL CONSUMED. The owner sends ~30 Hz, this engine ticks at 20 Hz: the
-- second input of a tick overwrote the first and one jump in three (or a short use click)
-- never reached the avatar while observers, who latch, saw it (#198).
local jumpLatch, useLatch = false, false
-- A TIMED JUMP GOES WITH ITS SEGMENT, NOT WITH ITS ARRIVAL. It used to fire the frame the input
-- landed, i.e. ahead of the queued movement, from wherever the body was then -- and if that body
-- was still in the air from the previous hop (it lands when ITS physics says, not the owner's),
-- the engine ignored the jump outright. Hopping rock to rock the owner made each jump, the avatar
-- walked off the rock and fell (prod 2026-10-16: "fell 60" while the owner stood on the rocks),
-- and the owner was dragged back down: rubber-banding. Now the jump is due when its segment
-- starts playing and waits up to JUMP_HOLD_S for the body to be on the ground (or swimming);
-- past that it fires anyway.
-- 1.5 s, not 0.6: a chained hop keeps the body airborne longer than 0.6 s (the arc plus the
-- drop onto a lower rock), so the hold ran out mid-air, the engine ignored the jump, and the
-- avatar missed a hop the owner made (s191, Jenkins #232: 13 take-offs, 12 landings, a 263 u
-- self snap). Matches player.lua's HOP_S, the longest the owner treats as a hop.
local jumpDue, segJumpPrev = nil, false
local JUMP_HOLD_S = 1.5
local useWasOn, useProbeAt = false, nil
local useOnSince, useHeldSaidAt = nil, nil
local ownerSlots = {} -- slot -> record the owner holds there (MP_Equip); see rebindAmmo
local lastPushSaid = 'none' -- the last MP_Equip's slots, for the press probe
local function pressProbe(when)
    pcall(function()
        local ft = types.Actor.stats.dynamic.fatigue(self)
        local w = types.Actor.getEquipment(self, types.Actor.EQUIPMENT_SLOT.CarriedRight)
        -- attacking (the engine's copy of controls.use) must read FALSE at a press on a live body:
        -- the press is logged after a frame whose use was 0. TRUE at every press means the engine
        -- stopped applying this body's controls (#161 s118). body=none with a weapon drawn means
        -- the actor is not in the engine's actor list at all.
        local hp = types.Actor.stats.dynamic.health(self)
        -- THE QUIVER (s138: one arrow ever lands, then 40 releases loose nothing): what is
        -- equipped in the ammo slot, and how many of that record the pack holds in all.
        local am = types.Actor.getEquipment(self, types.Actor.EQUIPMENT_SLOT.Ammunition)
        local want = ownerSlots[types.Actor.EQUIPMENT_SLOT.Ammunition]
        local amTotal = (am or want) and types.Actor.inventory(self):countOf(am and am.recordId or want) or 0
        print(string.format('[mp] avatar use %s: attacking=%s body=%s dead=%s hp=%.0f staggered=%s stance=%s fatigue=%.0f/%.0f weapon=%s ammo=%s x%s of %s',
            when, tostring(mp.isAttacking(self.object)), tostring(mp.upperBody(self.object)),
            tostring(types.Actor.isDead(self)), hp.current, tostring(mp.isKnockedDown(self.object)),
            tostring(types.Actor.getStance(self)), ft.current, ft.base, w and w.recordId or 'none',
            am and am.recordId or 'none', am and tostring(am.count) or '0', tostring(amTotal))
            .. ' anim=' .. tostring(mp.animState(self.object)) .. ' owner=' .. tostring(want) .. ' push=' .. lastPushSaid .. ' pack=' .. (function()
                local out = {}
                for _, it in ipairs(types.Actor.inventory(self):getAll()) do
                    if types.Weapon.objectIsInstance(it) then
                        local t = types.Weapon.record(it).type
                        if t == types.Weapon.TYPE.Arrow or t == types.Weapon.TYPE.Bolt then out[#out + 1] = it.recordId .. 'x' .. tostring(it.count) end
                    end
                end
                return #out > 0 and table.concat(out, ',') or 'no-ammo'
            end)())
    end)
end
local hitHandlerRegistered = false

-- Veto player-on-player damage the server's one rule does not allow (pvp-pairs.ts). An NPC's
-- blow is untouched -- only a player's hand (their avatar, follower or summon) is judged.
-- Whose hand is this object? A player id (string) or nil for the world's own actors.
function pvp.handOf(id)
    if pvp.me == nil then return nil end -- told nothing yet: not judged
    if pvp.hands then return pvp.hands[id] end
    local ok, hand = pcall(function() return require('openmw.storage').globalSection('mpPvp'):get('hands')[id] end)
    return ok and hand or nil
end
function pvp.ownerOf(a)
    local ok, aid = pcall(function() return a and a.id end)
    if not (ok and aid) then return nil end
    local hand = pvp.handOf(aid)
    if hand then return hand end
    -- A SUMMON IS ITS SUMMONER'S HAND. The peer summons for every player, and a summon attacks
    -- what its master engages; the engine records who summoned what.
    local okm, master = pcall(mp.summonerOf, a)
    local okid, mid = pcall(function() return master and master.id end)
    if okm and okid and mid then return pvp.handOf(mid) end
    return nil
end
-- May this object hurt this body? true for the world's actors and for the body's own hands.
function pvp.allows(a)
    local owner = pvp.ownerOf(a)
    if owner == nil or owner == pvp.me then return true end
    return pvp.mayHitMe[owner] == true
end
-- ON-STRIKE ENCHANTMENTS land before the Lua hit handler runs (npc.cpp/combat.cpp apply them
-- first), so a refused blow could still burn with its weapon's enchantment. Each frame, an
-- effect a refused player put on this body is taken off (at most one frame of it applies).
-- Finding 960: ONLY HARM. A friend's heal or buff lands here with the friend's body as its caster
-- (combat.lua landSpell), and friends are never in each other's list: a Restore Health over 5 s
-- healed for one frame, and a Water Breathing or a Fortify was gone before anyone saw it.
-- A spell whose effects cannot be read counts as harm.
function pvp.harms(sp)
    local any = false
    for _, e in pairs(sp.effects or {}) do
        local ok, rec = pcall(function() return core.magic.effects.records[e.id] end)
        if not ok or not rec or rec.harmful then return true end
        any = true
    end
    return not any
end
function pvp.sweep()
    pcall(function()
        local actives = types.Actor.activeSpells(self)
        local drop = {}
        for _, sp in pairs(actives) do
            if sp.caster and not pvp.allows(sp.caster) and pvp.harms(sp) then drop[#drop + 1] = sp.activeSpellId end
        end
        for _, aid in ipairs(drop) do pcall(function() actives:remove(aid) end) end
    end)
end
-- OT3-604 (s204 on 1d545cd5): a second kill blow on a revived body reached the peer ("hit on
-- peer ... ok=true health=500") and nothing followed: no death, no word of why. A blow this body
-- refuses is said, at most once a second per reason, with what the refusal read.
local vetoSaidAt = {}
local function sayVeto(why, attack) pcall(function()
    local now = core.getRealTime()
    if now - (vetoSaidAt[why] or -10) < 1 then return end
    vetoSaidAt[why] = now
    local okr, rec = pcall(function() return attack.attacker and attack.attacker.recordId end)
    local owner = pvp.ownerOf(attack.attacker)
    local may = {}
    for k in pairs(pvp.mayHitMe or {}) do may[#may + 1] = tostring(k) end
    print(string.format('[mp] avatar #%s hit vetoed (%s): by %s owner=%s mayHitMe=[%s] downed=%s protectLeft=%.1f',
        tostring(pvp.me), why, okr and tostring(rec) or '?', tostring(owner), table.concat(may, ','),
        tostring(dn.on), math.max(0, dn.protectUntil - now)))
end) end -- never a throw inside the veto: the refusal must stand whatever the log line does
local function registerHitVeto()
    if hitHandlerRegistered or not I.Combat then return end
    -- OT3-278: marked registered only once the add went through (as puppet.lua does): a failed
    -- add left the flag set and the PvP veto lost for good. Tried again on the next call.
    local okAdd = pcall(I.Combat.addOnHitHandler, function(attack)
        -- OT3-294: downed or inside a revive's protection: nothing lands, from anyone.
        if dn.on or dn.protectedNow() then sayVeto(dn.on and 'downed' or 'protected', attack); return false end
        if not pvp.allows(attack.attacker) then sayVeto('pvp pair not listed', attack); return false end
        if border and not attack.mpBorder then
            if attack.successful ~= false and type(attack.damage) == 'table' then
                local hp = attack.hitPos
                core.sendGlobalEvent('mpAvatarBorderHit', { id = pvp.me, damage = attack.damage,
                    strength = attack.strength, sourceType = attack.sourceType, ammo = attack.ammo,
                    hitPos = hp and { x = hp.x, y = hp.y, z = hp.z } or nil,
                    -- OT3-552: WHO struck, or the canonical body takes an unattributed blow (the
                    -- server stamped the forwarding peer as the attacker): a player's avatar or
                    -- summon names that player; the world's actors name nobody.
                    by = tonumber(pvp.ownerOf(attack.attacker)) })
            end
            return false
        end
    end)
    if okAdd then hitHandlerRegistered = true end
end

local bit, shortestArc = shared.bit, shared.shortestArc

local function stop(crouched)
    self.controls.movement = 0
    self.controls.sideMovement = 0
    self.controls.yawChange = 0
    self.controls.pitchChange = 0
    self.controls.jump = false
    self.controls.use = 0
    -- Drop the modifiers too: a stale jump edge swallows the first jump on resume.
    self.controls.run = false
    -- Finding 2060: BUT WHO CROUCHED STAYS CROUCHED. A line or a page that stood still for a second stood the
    -- body up in front of the guard its owner was hiding from: with no Sneak in the sum everybody notices.
    self.controls.sneak = crouched == true
    prevJump = false
end

-- THE AVATAR'S HANDS. global.lua pushes equipment as an MP_Equip event on the body, and the
-- handler lived only in puppet.lua -- which the peer never attaches (an avatar carries this
-- script INSTEAD, so the two cannot fight over controls). So no avatar ever equipped anything:
-- the inventory reconciled, the weapon sat in the pack, and every melee the peer computed for
-- a player was a bare-handed one; a bow could not be drawn at all (s138). setEquipment is
-- Self-gated, so this is the only place it can land. Same retry as puppet.lua: the granted
-- items land a frame or more after the event.
local pendingEquip = nil
local pendingNth, wornKeep = nil, {} -- finding 1523: which one of a kind
local equipRetryUntil = 0
-- THE QUIVER REFILLS ITSELF ON A PLAYER, NOT ON THIS BODY. This body spends its equipped stack,
-- the slot empties, and the engine re-equips ammo for the player character only, so an archer
-- loosed one stack and then dry-fired for good (s138: 41 releases, one arrow ever flew; probe:
-- ammo=none at every press). Thrown weapons are the same story in the right hand: the dart stack
-- IS the weapon.
-- WHO SPENDS WHAT (OT3-300, read from the code): BOTH bodies loose every shot and each removes
-- its own arrow. The owner's engine plays its own draw/release (character.cpp "shoot release" ->
-- weaponanimation.cpp releaseArrow, not MWMP-gated: inv.remove(ammo, 1)); its projectile is
-- cosmetic -- a hit on a puppet is never forwarded (combat.lua) and a missed one leaves nothing
-- lying, on any engine (projectilemanager.cpp). This body looses the REAL one. The record follows
-- the owner's PlayerInventory diff, so after N shots the owner, the record and this body all
-- hold N fewer; a doc built between this body's shot and that diff does not re-grant it
-- (reconcile.spendableWant: rise only by what the doc gained), and when one body looses a shot
-- the other did not, both settle on the lower count. (The old note here said the owner's arrows
-- never ran down; that predates input authority and is not what the engine does.)
local ammoCheckAt = 0
local function rebindAmmo(now)
    if now < ammoCheckAt or next(ownerSlots) == nil then return end
    ammoCheckAt = now + 0.5
    pcall(function()
        local eq, changed = nil, false
        for slot, rid in pairs(ownerSlots) do
            local cur = types.Actor.getEquipment(self, slot)
            if not (cur and (cur.count or 0) > 0) and not shared.brokeOff(types, wornKeep, slot, now) then -- finding 2787
                local best = nil
                for _, item in ipairs(types.Actor.inventory(self):getAll()) do
                    if item.recordId == rid and (not best or (item.count or 1) > (best.count or 1))
                        and not shared.isBroken(types, item) then best = item end -- finding 1523: not the one that just broke
                end
                if best then
                    if not eq then eq = {}; for s, it in pairs(types.Actor.getEquipment(self)) do eq[s] = it end end
                    eq[slot] = best; changed = true
                    shared.wore(wornKeep, slot, best)
                end
            end
        end
        if changed then types.Actor.setEquipment(self, eq) end
    end)
end
local function equipTick(now)
    rebindAmmo(now)
    local pending = pendingEquip
    if not pending then return end
    pendingEquip = nil -- first: a push that throws is said once (guard.step) and not tried again in every frame
    if not shared.equipWhenReady(types, self, pending, equipRetryUntil, now, 'avatar', pendingNth, wornKeep) then
        pendingEquip = pending
    end
end

-- THE TANK'S PROGRESSION (backlog 307). I.SkillProgression is a PLAYER script, so a hit on
-- this NPC body's armour (omw/combat/local.lua applyArmor) or a block (combat.cpp) counted
-- for nobody. Only the armour/block family is forwarded -- the owner's own client already
-- claims weapon, spell and movement uses -- to the owner's I.SkillProgression via the server
-- (AvatarSkillUse -> SelfSkillUse, player.lua). Block arrives through the engine's
-- _onSkillUse; armour through the I.MPAvatar interface local.lua calls when it finds no
-- SkillProgression on the body.
local SKILL_USE_FORWARDED = { block = true, lightarmor = true, mediumarmor = true, heavyarmor = true, unarmored = true }
-- OT3-447: the weapon skills too, a successful hit only (useType 0). This body's blow is the
-- real one (npc.cpp / combat.cpp count it for an avatar); the owner's own swing hit a puppet and
-- was cancelled, so player.lua counts only these for the weapon skills.
local WEAPON_SKILL_HIT = { shortblade = true, longblade = true, bluntweapon = true, axe = true, spear = true,
    marksman = true, handtohand = true }
-- Fall probe (backlog 341, s147 diagnostic): isOnGround takes an LObject, so the read has to
-- happen here. The airborne top is tracked; the landing goes to global.lua, which prints.
local fallTop = nil
local function fallProbe()
    local okg, onGround = pcall(types.Actor.isOnGround, self)
    if not okg then return end
    local z = self.position.z
    if not onGround then
        if fallTop == nil or z > fallTop then fallTop = z end
    elseif fallTop ~= nil then
        core.sendGlobalEvent('mpAvatarLanded', { obj = self.object, top = fallTop, z = z })
        fallTop = nil
    end
end

local function forwardSkillUse(skillid, useType)
    -- OT3-1063 finding 412: a Cast-on-Strike weapon's Enchant use too (useType 3): this body's blow
    -- cast the enchantment (spellcasting.cpp); the owner's strike on a puppet counted nothing.
    if not (SKILL_USE_FORWARDED[skillid] or (WEAPON_SKILL_HIT[skillid] and (useType or 0) == 0)
        or (skillid == 'enchant' and useType == 3)) then return end
    core.sendGlobalEvent('mpAvatarSkillUse', { obj = self.object, skill = skillid, useType = useType or 0 })
end

-- OT3-278: every engine and event handler runs guarded (guard.lua): a malformed body is logged
-- as "[mp] handler <name> failed" (rate-limited) and the call returns nil, never a throw.
return guard.script({
    interfaceName = 'MPAvatar',
    interface = { version = 1, skillUsed = forwardSkillUse },
    engineHandlers = {
        _onSkillUse = forwardSkillUse,
        onActive = function()
            self:enableAI(false)
            registerHitVeto()
            -- TELL THE ENGINE THIS BODY IS A PLAYER. Engine code that reacts to "the player"
            -- calls getPlayer(), which on the sim peer is its own idle dummy -- so nothing in
            -- the world reacted to a real person. Crime pursuit was the visible case: rob a
            -- shop in front of a guard and be ignored, because the guard checked a bounty
            -- belonging to nobody. See mwmp/puppets.hpp.
            mp.setAvatar(self.object, true)
            -- Finding 676: what avatars.lua told the engine about this body before now was dropped (the
            -- body is active once its cell is loaded, seconds after the spawn at worst): it says it again.
            core.sendGlobalEvent('mpAvatarActive', { obj = self.object })
        end,
        -- The policy outlives a script reload (puppet.lua onLoad): the engine unloads an
        -- inactive object's scripts and brings them back through onSave/onLoad, and the policy
        -- is only re-pushed on a cadence -- until then a reloaded avatar walked by its own
        -- physics (placed false) and let every player's blow through (an empty veto set).
        onSave = function()
            return { placed = placed, pvp = { hands = pvp.hands, mayHitMe = pvp.mayHitMe, me = pvp.me },
                downed = dn.on and dn.deadline or nil } -- OT3-294: real time, so the safety net still ends it
        end,
        onLoad = function(data)
            if type(data) ~= 'table' then return end
            placed = data.placed == true
            if type(data.pvp) == 'table' then
                pvp.hands = type(data.pvp.hands) == 'table' and data.pvp.hands or nil
                pvp.mayHitMe = type(data.pvp.mayHitMe) == 'table' and data.pvp.mayHitMe or {}
                pvp.me = data.pvp.me
            end
            if type(data.downed) == 'number' then dn.on, dn.deadline = true, data.downed end
        end,
        onUpdate = function(dt)
            pvp.sweep() -- first: nothing below may skip it
            frameNo = frameNo + 1
            frameDt = dt or 0
            do
                local pos = self.position
                local step = lastPos and (pos - lastPos) or nil
                stepVel = (step and step:length() <= FRAME_STEP_MAX) and step or nil
                lastPos = pos
                -- How far the body has moved since the owner's last fully played input ended:
                -- last frame's step, split at the moment that input finished if it finished then.
                if not stepVel then
                    sinceDone = util.vector3(0, 0, 0) -- a teleport: the ring restarts there too
                elseif doneInPrev and spendPrev > 0 then
                    sinceDone = stepVel * ((tailPrev + owedDonePrev) / spendPrev)
                else
                    sinceDone = sinceDone + stepVel
                end
            end
            -- OT3-278: the helpers beside the motion run isolated (said, rate-limited): the
            -- body still plays its owner's input when one of them throws.
            guard.step('avatar.equipTick', equipTick, core.getRealTime())
            guard.step('avatar.fallProbe', fallProbe)
            -- I.Combat comes from the builtin combat script on this body; if it was not up
            -- at onActive, register on a later tick rather than losing the veto (puppet.lua
            -- learned the same lesson).
            if not hitHandlerRegistered then guard.step('avatar.registerHitVeto', registerHitVeto) end
            local now = core.getRealTime()
            if dn.on then
                if now >= dn.deadline then
                    dn.on = false
                    print('[mp] downed: SAFETY NET fired on the avatar body (no end arrived)')
                else
                    dn.holdDowned()
                    segs, owed, jumpDue = {}, 0, nil
                    useLatch, strike.pending, strike.nxt = false, false, nil -- finding 425: a tap while down is no swing at the revive
                    stop()
                    return
                end
            end
            if dn.protectedNow() then dn.holdProtected() end
            if not input or now - inputAt > INPUT_HOLD_S then
                -- THE DRAW SURVIVES A SLOW STREAM. Motion coasts to a stop when frames lapse,
                -- but the use bit used to drop with it -- and a client at a few fps (a big
                -- scene, a loading hitch, a headless test) sends frames further apart than
                -- the hold, so every bow the avatar drew was released the instant the stream
                -- stuttered: a minimum-strength shot for 2 damage no matter how long the
                -- owner held the button (measured 1.6 per arrow from a long bow). A bow held
                -- a moment longer harms nothing; keep it for a bounded while.
                local keepUse = input and strike.pressed(input) and not strike.spent and now - inputAt <= USE_HOLD_S
                segs, spendPrev, doneInPrev, owed, jumpDue = {}, 0, false, 0, nil
                stop(input ~= nil and bit(input.flags, 1))
                if keepUse and not dn.protectedNow() then self.controls.use = strike.use(true) end
                return
            end
            -- MOVE FOR AS LONG AS THE OWNER DID, WITH WHAT THE OWNER DID THEN. A timed input
            -- (simMs > 0) is a SEGMENT: the seconds its owner actually simulated, and the controls
            -- for them. Each frame plays up to its own dt of the queue in order, the axes weighted
            -- by time. A hitch on the owner's side (their engine caps a frame at 200 ms of
            -- simulated time) therefore costs the avatar exactly the movement it cost the owner --
            -- it used to walk the whole wall-clock hitch and yank the owner forward after it.
            local ctl = input
            local moveAxis, sideAxis = input.move or 0, input.side or 0
            -- The pose read this frame is LAST frame's physics: pair it with the input that had
            -- finished by then, not with whatever this frame's spend finishes.
            local doneAtRead = lastDone
            if timed then
                local left, mSum, sSum, tail, done, owedDone = frameDt, 0, 0, 0, false, 0
                -- THE QUEUE ONLY EVER GREW. Each frame spends its own dt, so one peer hitch or a
                -- late burst of input was lag for every observer for good (s172 #158: the pose
                -- 1.15 s behind, the owner corrected 117 u). Time the owner spent STANDING moves
                -- nothing, so it is the lag that can be dropped: skipped, the body catches up.
                local backlog = 0
                for _, sg in ipairs(segs) do backlog = backlog + sg.t end
                while #segs > 1 and backlog > SEGS_LAG_S and (segs[1].d.move or 0) == 0 and (segs[1].d.side or 0) == 0 do
                    local s = table.remove(segs, 1)
                    backlog, ctl, lastDone, done = backlog - s.t, s.d, s.d.seq, true
                    if bit(s.d.flags, 2) then jumpDue = jumpDue or now end
                end
                while left > 0 and #segs > 0 do
                    local s = segs[1]
                    if not s.started then
                        s.started = true
                        -- the rising edge only: a key held over several inputs is one jump
                        local j = bit(s.d.flags, 2)
                        if j and not segJumpPrev then jumpDue = jumpDue or now end
                        segJumpPrev = j
                    end
                    local use = math.min(s.t, left)
                    mSum, sSum = mSum + (s.d.move or 0) * use, sSum + (s.d.side or 0) * use
                    left, s.t, ctl = left - use, s.t - use, s.d
                    if s.t <= 1e-6 then
                        table.remove(segs, 1)
                        lastDone, done, tail, owedDone = s.d.seq, true, 0, owed
                    else
                        tail = tail + use
                    end
                end
                -- Dry before the frame is spent: keep going under the newest input's controls (they
                -- are the next segment's) and owe the time.
                if left > 0 and owed < OWED_MAX_S and ((input.move or 0) ~= 0 or (input.side or 0) ~= 0) then
                    local e = math.min(left, OWED_MAX_S - owed)
                    mSum, sSum = mSum + (input.move or 0) * e, sSum + (input.side or 0) * e
                    left, owed, tail = left - e, owed + e, tail + e
                end
                moveAxis = frameDt > 0 and mSum / frameDt or 0
                sideAxis = frameDt > 0 and sSum / frameDt or 0
                spendPrev, tailPrev, doneInPrev, owedDonePrev = frameDt - left, tail, done, owedDone
            end
            -- ONCE A SECOND while the owner moves: what this body did with it (#167 s172: one leg
            -- with the avatar nearly a run speed short of its owner). Speed, run flag, backlog,
            -- owed: blocked, walking, or queued. Finding 1028: not of a PLACED body, which does not walk: it said
            -- speed=0 for every moving player every second, 200 lines a second in a full world.
            if not placed and ((input.move or 0) ~= 0 or (input.side or 0) ~= 0) then
                local nowS = core.getRealTime()
                if nowS - (motionSaidAt or 0) >= 1 then
                    motionSaidAt = nowS
                    local q = 0
                    for _, sg in ipairs(segs) do q = q + sg.t end
                    pcall(function()
                        print(string.format('[mp] avatar motion: speed=%.0f axis=%.2f run=%s backlog=%.2f owed=%.2f seq=%s',
                            stepVel and frameDt > 0 and stepVel:length() / frameDt or -1, moveAxis, tostring(bit(ctl.flags, 0)), q, owed, tostring(input.seq)))
                    end)
                end
            end
            -- PLACED, NOT WALKED (the WoW model): global.lua stands this body on every pose its
            -- owner's game sent, so the inputs only aim, swing and ready. Walking it as well would
            -- fight the placement and re-open the disagreement the placement removes.
            if placed then
                placedFatigue.move(frameDt, moveAxis, sideAxis, bit(ctl.flags, 0), bit(ctl.flags, 1))
                moveAxis, sideAxis = 0, 0
            end
            self.controls.movement = moveAxis
            self.controls.sideMovement = sideAxis
            local curYaw = self.rotation:getYaw()
            local aim = strike.aimFor(core.getRealTime()) or ctl -- finding 1927
            self.controls.yawChange = shortestArc((aim.yaw or curYaw) - curYaw)
            -- PITCH TOO. The input has always carried it (radians, same scale as the pose) and
            -- the avatar never applied it, so it aimed level: an arrow at a cliff-top archer, or
            -- a swing at a rat underfoot, went out flat no matter where the owner was looking.
            local curPitch = self.rotation:getPitch()
            self.controls.pitchChange = (aim.pitch or curPitch) - curPitch
            self.controls.run = bit(ctl.flags, 0)
            self.controls.sneak = bit(ctl.flags, 1)
            if placed then
                if jumpDue or jumpLatch then placedFatigue.jump(bit(ctl.flags, 1)) end -- a jump the owner's engine made
                self.controls.jump = false -- the owner's jump arrives as poses
                jumpDue, jumpLatch = nil, false
            elseif timed then
                local okg, onGround = pcall(types.Actor.isOnGround, self)
                local okw, swimming = pcall(types.Actor.isSwimming, self)
                local fire = jumpDue ~= nil and ((okg and onGround) or (okw and swimming) or now - jumpDue >= JUMP_HOLD_S)
                self.controls.jump = fire
                if fire then jumpDue = nil end
                jumpLatch, prevJump = false, false
            else
                local jump = jumpLatch or bit(input.flags, 2)
                jumpLatch = false
                self.controls.jump = jump and not prevJump
                prevJump = jump
            end
            -- THE SEQ THIS BODY HAS ACTUALLY APPLIED. The pose stream used to be stamped with the
            -- newest input the global script had RECEIVED, but that input only reaches these
            -- controls a frame later (a local event) and moves the body a frame after that, so
            -- every pose claimed ~100-150 ms of input it did not contain. The owner's client
            -- compares a pose with where it stood when that seq left (player.lua posAt), so the
            -- false claim was a correction on every start, stop and turn: constant micro
            -- rubber-banding. Reported once per new seq; global.lua stamps the stream with it.
            -- Finding 2033: a PLACED body is nobody's correction, and an event per player and frame said this for a
            -- stream that is not sent then (avatars.lua avatarStreamTick).
            if input.seq and input.id and not placed then
                if input.seq ~= appliedSeqSent then
                    appliedSeqSent = input.seq
                    appliedFrame = frameNo
                end
                -- Every frame, the (seq, pose) PAIR: the position read here is last frame's
                -- physics, which holds (frameNo - appliedFrame) frames of this seq.
                local pos = self.position
                local seq, at = input.seq, nil
                if timed then
                    -- EXACT: where this body stood when the owner's last fully played input ended
                    -- -- which is where the owner stood when that input's successor left
                    -- (player.lua ring[seq]).
                    seq = doneAtRead
                    at = pos - sinceDone
                else
                    local v = stepVel or util.vector3(0, 0, 0)
                    at = pos - v * ((frameNo - appliedFrame) + 0.5)
                end
                if seq then
                    core.sendGlobalEvent('mpAvatarApplied', { obj = self.object, id = input.id, seq = seq,
                        x = at.x, y = at.y, z = at.z })
                end
            end
            -- Phase 4C: THE AVATAR SWINGS. The owner's use bit drives the attack control, and
            -- this engine computes the hit natively against the actors it simulates. Safe
            -- now because combat.lua no longer forwards a real swing while the peer holds
            -- the cell -- so a blow lands exactly once, here.
            local body = mp.upperBody(self.object)
            local okDead, isDead = pcall(types.Actor.isDead, self)
            isDead = okDead and isDead == true
            if isDead then useLatch = false; strike.die(strike.pressed(input)) end -- finding 425
            self.controls.use = strike.use(strike.hold(useLatch or strike.pressed(input), body, core.getRealTime()))
            if dn.protectedNow() then self.controls.use = 0 end -- OT3-294: a protected body deals no blow
            -- WHAT THE BODY WAS DOING WHEN THE PRESS CAME, and a moment later (#159 s157: every
            -- press reached the controls, 1 of 113 swings reached the hit test). On each rising
            -- edge of use, and once ~0.3 s after it: attacking, staggered, stance, fatigue, weapon.
            local useNow = (self.controls.use or 0) ~= 0
            if useNow and not useWasOn then useProbeAt = core.getRealTime() + 0.3; useOnSince = core.getRealTime(); pressProbe('press') end
            if useProbeAt and core.getRealTime() >= useProbeAt then useProbeAt = nil; pressProbe('+0.3s') end
            -- THE FALLING EDGE, and a use held past 3 s (#178: NPC hp froze after ~10 landed blows;
            -- was the swing released, or held for good behind a latch while hit recovery kept the
            -- body 'knocked down'?). The release is what lands the blow.
            if useWasOn and not useNow then pressProbe('release') end
            if useNow and useOnSince and core.getRealTime() - useOnSince > 3 and core.getRealTime() - (useHeldSaidAt or 0) >= 1 then
                useHeldSaidAt = core.getRealTime()
                pressProbe('held ' .. string.format('%.0fs latch=%s bit=%s', core.getRealTime() - useOnSince, tostring(useLatch), tostring(bit(input.flags, 3))))
            end
            useWasOn = useNow
            -- ...BUT NOT WHILE STAGGERED (backlog 309). A body in hit recovery or on the floor
            -- cannot start a swing, so a latch consumed there was a tap lost for good. Hold it
            -- until the body can act; mp.isKnockedDown covers hit recovery too.
            if not (mp.isKnockedDown(self.object)) then useLatch = false end
            -- THE OWNER'S STANCE, OR THE USE BIT IS INERT: an attack only starts from a drawn
            -- weapon (character.cpp, UpperBodyState::WeaponEquipped). Spell stance maps to
            -- Nothing on purpose -- the avatar must never cast; the owner's client casts and
            -- forwards the hit (combat.lua onPuppetSpellHit), and a casting avatar would land it
            -- twice. So while the owner readies magic the avatar simply stands down.
            local want = bit(input.flags, 4) and types.Actor.STANCE.Weapon or types.Actor.STANCE.Nothing
            if types.Actor.getStance(self) ~= want then
                pcall(function() types.Actor.setStance(self, want) end)
            end
        end,
    },
    eventHandlers = {
        -- OT3-916: WHERE CAN THIS BODY STAND near its owner's pose? avatars.lua asks before a
        -- put-back (fallheal.lua), since a global script has no rays. A ray down from above the
        -- owner's feet at each candidate (fallheal.candidates: the pose, then rings outward), and
        -- one up from the floor it met for headroom; only this body's room (ignore = self:
        -- physicssystem.cpp castRay, OT3-874). The answer goes back as mpAvatarFloor.
        mpFindFloor = function(d)
            if type(d) ~= 'table' or type(d.x) ~= 'number' or type(d.y) ~= 'number' or type(d.z) ~= 'number' then return end
            local owner = { x = d.x, y = d.y, z = d.z }
            local cands = fallheal.candidates(owner)
            local casts = {}
            local ok = pcall(function()
                local mask = nearby.COLLISION_TYPE.World + nearby.COLLISION_TYPE.HeightMap + nearby.COLLISION_TYPE.Door
                for i, c in ipairs(cands) do
                    local down = nearby.castRay(util.vector3(c.x, c.y, c.top), util.vector3(c.x, c.y, c.bottom),
                        { collisionType = mask, ignore = self })
                    if down and down.hit and down.hitPos then
                        local f = down.hitPos.z
                        local up = nearby.castRay(util.vector3(c.x, c.y, f + 8), util.vector3(c.x, c.y, f + fallheal.HEADROOM),
                            { collisionType = mask, ignore = self })
                        casts[i] = { floor = f, clear = not (up and up.hit) }
                    end
                end
            end)
            local spot = ok and fallheal.pickFloor(owner, cands, casts) or nil
            core.sendGlobalEvent('mpAvatarFloor', { obj = self.object, found = spot ~= nil, tried = #cands,
                x = spot and spot.x, y = spot and spot.y, z = spot and spot.z })
        end,
        -- OT3-1004: WHERE CAN THE FOLLOWERS CARRIED WITH THIS BODY STAND, beside it rather than
        -- on its spot? global.lua asks after a follow-teleport carried them (d: the landing point,
        -- n followers, the cell key, a token). Behind this body's facing first
        -- (shared.carryCandidates); a spot counts when nothing solid stands between this body and
        -- it (same room: no wall, no door), a floor within a step of the landing point is under it
        -- with headroom, and it is on the navmesh when the landing point is
        -- (shared.pickCarrySpots). The answer goes back as mpCarrySpots; no spot leaves a follower
        -- on the landing point, as before.
        mpFindCarrySpots = function(d)
            if type(d) ~= 'table' or type(d.x) ~= 'number' or type(d.y) ~= 'number' or type(d.z) ~= 'number' then return end
            local leader = { x = d.x, y = d.y, z = d.z }
            local okY, yaw = pcall(function() return self.rotation:getYaw() end)
            local cands = shared.carryCandidates(leader, okY and yaw or 0, d.key)
            local casts, navChecked = {}, false
            pcall(function()
                local mask = nearby.COLLISION_TYPE.World + nearby.COLLISION_TYPE.HeightMap + nearby.COLLISION_TYPE.Door
                local navArea = { searchAreaHalfExtents = util.vector3(64, 64, 128) }
                local okN, onNav = pcall(nearby.findNearestNavMeshPosition, util.vector3(leader.x, leader.y, leader.z), navArea)
                navChecked = okN and onNav ~= nil
                local eyeZ = leader.z + shared.CARRY_EYE
                local eye = util.vector3(leader.x, leader.y, eyeZ)
                for i, c in ipairs(cands) do
                    local cast = {}
                    casts[i] = cast
                    local sight = nearby.castRay(eye, util.vector3(c.x, c.y, eyeZ), { collisionType = mask, ignore = self })
                    cast.sight = not (sight and sight.hit)
                    if cast.sight then
                        local down = nearby.castRay(util.vector3(c.x, c.y, c.top), util.vector3(c.x, c.y, c.bottom),
                            { collisionType = mask, ignore = self })
                        if down and down.hit and down.hitPos then
                            local f = down.hitPos.z
                            cast.floor = f
                            local up = nearby.castRay(util.vector3(c.x, c.y, f + 8), util.vector3(c.x, c.y, f + shared.CARRY_HEADROOM),
                                { collisionType = mask, ignore = self })
                            cast.clear = not (up and up.hit)
                            if navChecked and cast.clear then
                                local okP, p = pcall(nearby.findNearestNavMeshPosition, util.vector3(c.x, c.y, f), navArea)
                                if okP and p then cast.nav = math.sqrt((p.x - c.x) ^ 2 + (p.y - c.y) ^ 2) end
                            end
                        end
                    end
                end
            end)
            local spots = shared.pickCarrySpots(leader, cands, casts, d.n, navChecked)
            core.sendGlobalEvent('mpCarrySpots', { obj = self.object, token = d.token, spots = spots,
                tried = #cands, nav = navChecked })
        end,
        -- The owner's character, applied to this body: the doc on spawn (global.lua
        -- applyAvatarDoc), a client heal or spend later (MP_AvatarRestore). Stat setters
        -- are Self-gated in mwlua/stats.cpp, so this is the only place they can land.
        mpAvatarStats = function(stats)
            if type(stats) ~= 'table' then return end
            -- OT3-501: a handover doc (avatars.lua applyAvatarDoc: this peer has just become the
            -- player's canonical peer). The bars and the damage this body held were never the
            -- truth while another peer owned them: the doc's are, once more.
            if stats.doc and stats.reseed then barsSeeded = false; damageSeeded = false end
            local okL, errL = pcall(function()
                if stats.level then types.Actor.stats.level(self).current = stats.level end
                -- ATTRIBUTE DAMAGE IS THIS BODY'S TOO (OT3-278), like the bars below: a Damage
                -- Strength a creature landed HERE reaches the owner only through the effect
                -- relay and comes back in their next PlayerAttributes, so every doc before that
                -- (an inventory change, a skill-up) carried the old `_damage` and cured it; and
                -- a cure the owner drinks is relayed to this body as the effect itself. So the
                -- first doc seeds it and later docs leave it to the effects. Bases always land.
                local seedDamage = not (stats.doc and damageSeeded)
                for name, v in pairs(stats.attributes or {}) do
                    local base = name:match('^(.-)_damage$') -- identity.lua snapProgression
                    local a = types.Actor.stats.attributes[base or name]
                    if a and base then
                        if seedDamage then a(self).damage = v end
                        if stats.doc then damageSeeded = true end
                    elseif a then a(self).base = v end
                end
                -- A cure the owner's engine did without a relayed effect (OT3-300, avatars.lua
                -- applyRestore): lower the damage by at most `by`, never below `to`.
                for name, c in pairs(type(stats.damageCure) == 'table' and stats.damageCure or {}) do
                    local a = types.Actor.stats.attributes[name]
                    if a and type(c) == 'table' then
                        local st = a(self)
                        st.damage = shared.damageAfterCure(st.damage or 0, c.to, c.by)
                    end
                end
                if types.NPC.objectIsInstance(self) then
                    for name, v in pairs(stats.skills or {}) do
                        -- OT3-448: skill damage (`<skill>_damage`, identity.lua snapProgression)
                        -- is this body's like attribute damage: seeded by the first doc only.
                        local base = name:match('^(.-)_damage$')
                        local s = types.NPC.stats.skills[base or name]
                        if s and base then
                            if seedDamage then s(self).damage = v end
                        elseif s then s(self).base = v end
                    end
                end
                -- OT3-278 DIAGNOSTIC (s118/s128): the peer rolled an avatar's hits at Long Blade 5
                -- after the owner's setskill:longblade:100. Say what each DOC (not a bar restore)
                -- carried, once per change: no line at all = no doc reached this body.
                if stats.skills or stats.attributes then
                    local n = 0
                    for k in pairs(stats.skills or {}) do if not k:find('_damage$') then n = n + 1 end end
                    local said = string.format('skills=%d longblade=%s level=%s', n,
                        tostring((stats.skills or {}).longblade), tostring(stats.level))
                    if said ~= docSkillsSaid then
                        docSkillsSaid = said
                        print('[mp] avatar doc stats: ' .. said)
                    end
                end
                local map = { hp = 'health', mp = 'magicka', ft = 'fatigue' }
                -- OT3-294: a downed body's bars do not move (a heal on a corpse is a corpse with bars).
                if dn and dn.on then map = {} end -- (dn: nil where a test lifts this handler alone)
                -- THE BARS ARE THIS BODY'S (OT3-278). A doc (applyAvatarDoc marks it `doc`) seeds
                -- current values ONCE, for a body that has none yet; every later doc is a refresh
                -- (inventory, skills, a level) whose `c` is the server's copy of a report older than
                -- the last hit or spend, and writing it undid that damage or doubled a potion. The
                -- server stops sending it mid-session; this is the defence against an older server
                -- or a reordered message. Bases (`b`) still land: a level-up moves the max.
                -- Restores (no `doc`) carry their change as `g` and are not gated here.
                local docSeeds = not (stats.doc and barsSeeded)
                if stats.doc and stats.dynamic then barsSeeded = true end
                for k, statName in pairs(map) do
                    local d = stats.dynamic and stats.dynamic[k]
                    if d then
                        local stat = types.Actor.stats.dynamic[statName](self)
                        -- OT3-620: THE FATIGUE MAXIMUM IS THIS BODY'S OWN SUM. The engine derives it
                        -- from this body's MODIFIED strength + willpower + agility + endurance, and
                        -- only when one of them moves (creaturestats.cpp setAttribute), so a `b`
                        -- written here sticks until the next attribute change. A restore's ft.b is
                        -- the OWNER's engine's sum (OT3-733 forwards it from 0 up to the stored
                        -- attributes): an owner lagging the drains this body took, or one already
                        -- restored, left the body at a maximum its attributes do not give -- in
                        -- s446 (ee5bc661) a fatigue maximum that fell to 0/0 and a body that never
                        -- swung again. The same for a MID-SESSION doc (an attribute, skill or
                        -- inventory refresh): its ft.b is the server's copy of an older report, and
                        -- it landed right after the doc's own attributes had re-derived the right
                        -- one (s446: the endgame attributes never became fatigue). Only a SEEDING
                        -- doc (a new body, a handover) writes it; everything else, never.
                        if d.b and not (k == 'ft' and not (stats.doc and docSeeds)) then
                            -- Finding 1129: a new magicka maximum keeps the share of the bar, as this engine's
                            -- own change of it does (recalculateMagicka), whichever of the two comes first.
                            local was = stat.base
                            stat.base = d.b
                            if k == 'mp' and was ~= d.b then stat.current = shared.barScaled(stat.current, was, d.b) end
                        end
                        -- A restore carries its change (`g`, playerstate.ts): added to what the
                        -- body holds NOW, so a bite or a report in between is not undone (s165).
                        -- By the engine's rules (finding 1125): a Fortify's points stay on top.
                        if d.g then stat.current = shared.barChanged(stat.current, stat.base, d.g)
                        elseif d.c and docSeeds then stat.current = shared.barOnBody(types.Actor, self, statName, d.c, stat.base) end
                        -- A base that DROPS (chargen, a record edit) leaves current where it was;
                        -- the next bar report then hands the owner 50/30 magicka (prod 1.7.13).
                        if stat.current > stat.base then
                            stat.current = math.min(stat.current, stat.base + shared.barEffects(types.Actor, self, statName))
                        end
                    end
                end
            end)
            if not okL then print('[mp] avatar stats apply failed: ' .. tostring(errL)) end
        end,
        MP_Equip = function(data)
            local slots = {}
            for slot, id in pairs(data.slots or {}) do slots[tonumber(slot) or slot] = id end
            local nth = nil
            for slot, k in pairs(type(data.nth) == 'table' and data.nth or {}) do nth = nth or {}; nth[tonumber(slot) or slot] = tonumber(k) end
            pendingEquip, pendingNth = slots, nth
            shared.wordOf(wornKeep, slots, nth)
            local said = {}
            for s, id in pairs(slots) do said[#said + 1] = tostring(s) .. '=' .. tostring(id) end
            -- OT3-1063 (live log read, pass 11): SAID ON CHANGE ONLY. Every MP_AvatarState re-applies
            -- the doc and re-pushes the same slots (setEquipment keeps what is already on), once a
            -- second while the owner runs: 471 of the peer's 2798 output lines on release 3c
            -- (2026-12-01 10:09-12:10 UTC, two players), nearly all identical to the one before.
            table.sort(said)
            local pushed = table.concat(said, ';')
            if pushed ~= lastPushSaid then print('[mp] avatar equip push: ' .. pushed) end
            lastPushSaid = pushed
            -- What the owner holds in the slots this body can spend empty (rebindAmmo).
            ownerSlots = {}
            for _, s in ipairs({ types.Actor.EQUIPMENT_SLOT.Ammunition, types.Actor.EQUIPMENT_SLOT.CarriedRight }) do
                if type(slots[s]) == 'string' then ownerSlots[s] = slots[s] end
            end
            equipRetryUntil = core.getRealTime() + 3
        end,
        -- OT3-294 part 4 (avatars.lua): 'on' = downed, 'off' = no longer, 'revive' = stood up by
        -- the resurrect a frame ago: the server's health and fatigue, then protectMs of no harm.
        mpAvatarDowned = function(ev)
            if type(ev) ~= 'table' then return end
            local now = core.getRealTime()
            if ev.kind == 'on' then
                dn.on, dn.killSaid, dn.protectUntil = true, false, 0
                dn.deadline = now + (tonumber(ev.safetyS) or dn.SAFETY_DEFAULT_S)
                dn.holdDowned()
            elseif ev.kind == 'off' then
                dn.on = false
            elseif ev.kind == 'protect' then -- finding 1306: a story movie plays for them (said again while it does; 0 = over)
                local left = (tonumber(ev.protectMs) or 0) / 1000
                if left > 0 and not dn.protectedNow() then
                    dn.movie, dn.floorHp = true, types.Actor.stats.dynamic.health(self).current
                end
                dn.protectUntil = left > 0 and now + math.min(left, dn.PROTECT_MAX_S) or 0
            elseif ev.kind == 'revive' then
                dn.on, dn.movie = false, nil
                local okd, dead = pcall(types.Actor.isDead, self)
                if okd and dead then
                    print('[mp] downed: revive reached a body still dead; bars left to the resurrect')
                else
                    pcall(function()
                        local d = types.Actor.stats.dynamic
                        local hp, ft = d.health(self), d.fatigue(self)
                        -- Finding 426: every bar full. OT3-175: a repeat death within minutes: half of each
                        -- base, as on the client. Finding 1128: under the effects back on this body by now.
                        if ev.full or ev.weakened then
                            for _, name in ipairs({ 'health', 'magicka', 'fatigue' }) do
                                local s = d[name](self)
                                local to = ev.weakened and math.max(1, math.floor(s.base / 2)) or s.base
                                s.current = shared.barOnBody(types.Actor, self, name, to, s.base)
                            end
                        end
                        if ev.hp then hp.current = math.max(1, math.min(ev.hp, hp.base + shared.barEffects(types.Actor, self, 'health'))) end
                        if ev.fatigueFraction then ft.current = ft.base * math.max(0, math.min(1, ev.fatigueFraction)) end
                    end)
                end
                local ms = tonumber(ev.protectMs) or 0
                if ms > 0 then
                    dn.protectUntil = now + math.min(ms / 1000, dn.PROTECT_MAX_S)
                    dn.floorHp = ev.hp and tonumber(ev.hp) or nil
                end
            end
        end,
        mpAvatarPolicy = function(data)
            if data.placed ~= nil then placed = data.placed == true end
            if type(data.hands) == 'table' then pvp.hands = data.hands elseif data.me ~= nil then pvp.hands = nil end
            if type(data.mayHitMe) == 'table' then pvp.mayHitMe = data.mayHitMe end
            if data.me ~= nil then pvp.me = tostring(data.me) end
            if data.border ~= nil then border = data.border == true end
        end,
        mpAvatarInput = function(data)
            -- Stale-drop on the input's own seq: UDP-like reordering cannot happen on one
            -- socket, but the server may resend and the hold logic wants monotonicity.
            if input and data.seq and input.seq and data.seq <= input.seq then return end
            input = data
            inputAt = core.getRealTime()
            timed = (tonumber(data.simMs) or 0) > 0
            if timed then
                -- Input N carries the time the owner simulated since input N-1 left, and that time
                -- ran under N-1's controls (the owner records ring[N] before N's controls act). So
                -- the segment is N's time with N-1's controls; played out, the body is at ring[N].
                local ctl = prevTimed or { move = 0, side = 0, yaw = data.yaw, pitch = data.pitch, flags = 0 }
                segs[#segs + 1] = { t = data.simMs / 1000, d = { seq = data.seq, move = ctl.move, side = ctl.side,
                    yaw = ctl.yaw, pitch = ctl.pitch, flags = ctl.flags } }
                prevTimed = data
                -- Time already moved ahead of the queue pays this segment down first.
                local sg = segs[#segs]
                local pay = math.min(owed, sg.t)
                sg.t, owed = sg.t - pay, owed - pay
                local total = 0
                for _, sg in ipairs(segs) do total = total + sg.t end
                while total > SEGS_MAX_S and #segs > 1 do
                    total = total - segs[1].t
                    lastDone = segs[1].d.seq
                    if not segs[1].started and bit(segs[1].d.flags, 2) then jumpDue = jumpDue or core.getRealTime() end
                    table.remove(segs, 1)
                end
            end
            if bit(data.flags, 2) and not timed then jumpLatch = true end
            local pressed = strike.pressed(data)
            if pressed and not strike.spent then useLatch = true end
            if strike.nxt and not bit(data.flags, 4) then strike.nxt, strike.down = nil, false end -- the weapon is away: no blow waits (finding 431)
            strike.input(pressed, core.getRealTime(), timed and data.simMs / 1000 or nil, math.floor(data.flags / 64) % 4,
                { yaw = data.yaw, pitch = data.pitch })
        end,
    },
})
