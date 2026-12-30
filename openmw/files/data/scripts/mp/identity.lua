-- M2 identity sync (PLAYER context; required by scripts/mp/player.lua).
-- Broadcasts the local player's identity to the server on timed diffs (PROTOCOL.md M2):
--   PlayerAppearance   1 s poll of the own NPC record (also detects chargen completion —
--                      there is no engine handler for it, the record simply changes)
--   PlayerEquipment    0.5 s diff, full slot->recordId snapshot
--   PlayerStatsDynamic 0.25 s diff of hp/mp/ft current+base, instant on the death edge
--   PlayerAttributes/PlayerSkills/PlayerLevel  1 s diff (server-side persistence only)
--   PlayerSpellbook    add/remove diff (1 s)
--   PlayerInventory    2 s diff, {items={{id,n},...}} capped at 512 entries
--   PlayerItemAcquired 0.25 s, {id,n} per count INCREASE — closes the drop-conservation race
--   PlayerDeath        once when isDead(self) edges true
-- Also applies the rejoin-restore record (MP_ApplyRecord from global.lua) and seeds the
-- diff caches from the applied state so restoring can never loop back into a broadcast.
local core = require('openmw.core')
local self = require('openmw.self')
local types = require('openmw.types')
local mp = require('openmw.mp')
local I = require('openmw.interfaces')

local json = require('scripts.mp.json')
local guard = require('scripts.mp.guard') -- OT3-278
local shared = require('scripts.mp.shared') -- OT3-447: isBoundRecord

local Actor = types.Actor
local NPC = types.NPC

-- active 0.1, not 0.5: movement effects (Levitate, Slowfall, Water Walking, Fortify
-- Acrobatics) must reach and leave the avatar within a tick, or the owner hangs after the
-- expiry and dips on the cast while the peer catches up (#201).
local INTERVALS = { dynamic = 0.25, active = 0.1, activesSave = 10.0 } -- the others: BEAT below
local INVENTORY_CAP = 4096 -- the server's MAX_INVENTORY; 512 silently dropped a collector's later record ids from every declaration and restore
-- ACQUISITION REPORTING, and why it is a separate faster pass rather than a smaller INTERVAL.
--
-- The full PlayerInventory snapshot is a 2 s diff, and the server used to judge "can this player
-- drop that?" against it. A player who picks something up and drops it immediately outruns their
-- own declaration, so the server has not yet been told they hold it — ordinary play that looked
-- exactly like dropping something you never had. Conservation enforcement was written on that
-- stale picture once and had to be backed out.
--
-- So increases are reported the moment they are seen, while the full snapshot stays on its slow
-- cadence: the expensive part is the snapshot's SIZE (up to 512 entries every time), not noticing
-- that one count went up. Derived from the inventory itself rather than from hooks on each
-- acquisition path, which is what makes it complete by construction — pickup, container, barter,
-- alchemy, quest reward and anything a mod invents all land here identically.
local ACQUIRE_INTERVAL = 0.25

local identity = {}

local last = { appearance = nil, equipment = nil, dynamic = nil, progression = nil, spells = nil, inventory = nil, active = nil }
local lastLook = nil -- the avatar-rebuilding part of the last appearance sent (identity.tick)
-- Finding 2025: these four came due in the first frame together and stayed together, every 1 or 2 s: the look, the gear, the
-- numbers with the books and the spells, and the pack. Each has its own moment now (shared.BEATS).
local BEAT = { appearance = 'look', equipment = 'gear', progression = 'numbers', inventory = 'pack' }
local nextAt = { appearance = 0, equipment = 0, dynamic = 0, progression = 0, inventory = 0, acquire = 0, active = 0, activesSave = 0 }
-- recordId -> count, as of the last acquisition pass. Separate from `last.inventory` because
-- that one only advances on the slow cadence, and comparing against it would re-report the same
-- gain every 0.25 s until the snapshot caught up.
-- Acquisition baseline (count per record id) lives in `last.acquired` so a StateRefused can forget it (#400).
-- OT3-666: EVERY CREDIT IS FOLLOWED BY A DECLARATION. The server keeps each PlayerItemAcquired in
-- a ledger that only the next PlayerInventory clears, and folds what is left into the record at
-- logout. The declaration goes out only when its fingerprint changed, so an item acquired AND
-- used up between two declarations (a potion looted and drunk at once) left the pack as it was
-- declared: nothing was sent, the credit stayed, and the bottle was back after the relog with
-- its effect still running (s428). recordId -> true for each credit not yet followed by a
-- declaration; while any stands the next declaration is sent whatever its fingerprint, and at
-- once (not at the 2 s beat) when a credited count has already gone down again.
local creditedUndeclared = {}
local declareNow = false
-- OT3-669: A USE IS DECLARED AT ONCE. A drink, a read scroll or an eaten ingredient reached the
-- server only through the next 2 s declaration, and nothing is sent when the tab closes or the
-- socket dies, so an item used inside that beat and followed by a disconnect was back at the
-- next login. A count that falls on a used-up kind (the types below) now sends the declaration
-- from the next acquisition pass (0.25 s). Not ammunition or thrown weapons: a volley would send
-- the whole pack at 4 Hz. At most one such early declaration per USED_MIN_GAP: a potion spree
-- costs 2 snapshots a second, not 4.
local USED_KINDS = { 'Potion', 'Ingredient', 'Book', 'Lockpick', 'Probe', 'Repair' }
local USED_MIN_GAP = 0.5
local usedKind = {} -- recordId -> true for a used-up kind seen in the pack (kept: a used-up stack is gone)
local usedNow, usedAt = false, nil
local function isUsedKind(item)
    -- OT3-1063 (finding 040): gold paid out too. A trainer, a strider, a spell merchant take the fee
    -- in the frame the service lands, and the skill or the cell change goes out within a second
    -- while the fall waited for the 2 s beat: a tab closed in between kept the service and the gold.
    if item.recordId == 'gold_001' then return true end
    for _, k in ipairs(USED_KINDS) do
        local T = types[k]
        if T and T.objectIsInstance then
            local ok, yes = pcall(T.objectIsInstance, item)
            if ok and yes then return true end
        end
    end
    return false
end
-- OT3-834: A USE NO PASS EVER SAW. The acquisition pass runs every 0.25 s; an item that arrives
-- and is used up between two passes (a potion handed over and drunk at once) leaves the pack as
-- the last pass saw it: no credit, no declaration, nothing. Its effect then reached the server
-- with no source (#359 active_spell_unknown: consumed, never forwarded, never saved), so the
-- relog dropped it (s428 on 0eac52f8). A NEW effect instance from a used-up item record that the
-- acquisition baseline does not hold is credited (one, like the pass would have) just before the
-- add goes out, and declared at once (OT3-666), so the server sees it come and go.
-- activeSeen: instance keys the active pass has seen (survives resyncActive, so a body rebuild's
-- re-adds are not new); activeSeeded: the first pass after the gate only seeds it (what was on
-- the body before the gate, a restore included, is not a use now); restoredIds: record ids the
-- join restore put back (the OT3-820 re-add makes a new instance of one).
local activeSeen, activeSeeded, restoredIds = {}, false, {}
local USED_RECORD_TYPES = { 'Potion', 'Ingredient', 'Book' }
local function isUsedUpRecord(id)
    for _, k in ipairs(USED_RECORD_TYPES) do
        local T = types[k]
        if T and T.record then
            local ok, rec = pcall(T.record, id)
            if ok and rec ~= nil then return true end
        end
    end
    return false
end
local wasDead = false
local deathSentAt = nil -- the last PlayerDeath sent (resent while still dead)
-- OT3-707: this client's death count, sent with every PlayerDeath (the edge and its 5 s resends
-- carry the same n). The server takes a PlayerDeath with a NEW n inside its 10 s resend guard
-- after a respawn for the new death it is, not for a resend of the old one.
local deathN = 0
local restoring = false -- suppress broadcasts while the rejoin record is being applied
-- BASELINE GATE. Until this is true we do not know what this character IS yet, so the
-- persistent halves of the sync stay silent.
--
-- Between the engine booting and the rejoin record landing, the player object exists and is
-- the raw TEMPLATE: every attribute 30, every skill 5, hand-to-hand 100. The diff loop had no
-- idea that was not the character, so it broadcast it, and the server -- which validates shape
-- and not plausibility -- stored it over the real one. The damage is permanent and
-- self-perpetuating: the next restore faithfully re-applies the template doc, the client
-- reports the template back, and no state anywhere still remembers the character. Seen in the
-- wild as a level-1 Nord Barbarian whose stats reset to a flat 30 across the board on relog,
-- with hand-to-hand pinned at 100.
--
-- Set when EITHER the restore finished (returning character) or chargen completed (new one) --
-- the two ways a character stops being a template. Appearance, equipment and the dynamic bars
-- are deliberately NOT gated: appearance is how the server detects chargen finishing at all,
-- and the bars re-derive themselves every tick.
local baselineReady = false
-- OT3-987: A RETURNING CHARACTER'S FIRST LOOK IS ITS RECORD'S, NOT THE BOOT TEMPLATE'S. The
-- appearance is not gated (above), so a relog sent the look of the engine it booted -- the
-- template, named "player" -- the moment the session was Joined, a frame or seconds before the
-- welcome's record had been applied (global.lua restoreTick waits for the player object and the
-- record registry). The server compared it with the stored look and logged it as a tamper
-- (state.appearance_frozen fields "name", on every relog in s995). global.lua writes, in the
-- same call that makes the session Joined, whether this welcome carried a record (storage
-- section mpSession, recordPending); the appearance waits for that record to be applied here,
-- APPEARANCE_HOLD_S at most (a restore that never arrives must not silence the look forever).
local recordTaken = false -- this connection's record reached applyRecord
local lookHeldSince = nil
local lookHoldSaid = false
local APPEARANCE_HOLD_S = 30
local function recordPending()
    local ok, v = pcall(function()
        return require('openmw.storage').globalSection('mpSession'):get('recordPending')
    end)
    return ok and v == true
end
local pendingPhase2 = nil -- rejoin record awaiting the post-chargen stats pass
-- OT3-613: the saved active effects, re-added on the tick AFTER the stats pass (see applyPhase2).
local pendingActives = nil
local phase2At = 0
-- Finding 063 (OT3-1063): A DEATH TAKES THE ABILITIES OFF, AND THEIR SHARE OF THE BASE WITH THEM.
-- An ability's Fortify Attribute / Fortify Skill is applied to the BASE (spelleffects.cpp,
-- Flag_AffectsBaseValues): The Lover's +25 Agility, Lady's Grace, The Steed. When the death
-- animation ends, Actors::killDeadActors clears every active spell, which takes those points back
-- off the base, and the engine puts the abilities on again only once the body is alive
-- (ActiveSpells::update, !isDead). So from the corpse's last frame until a few frames after the
-- resurrect, the base read 25 lower: snapProgression declared it, the server stored the drop
-- (a decrease is never budgeted), and the respawn's real base came back as a +25 raise
-- (live 2026-12-01: Player W agility 40 -> 65 one second after each respawn,
-- `state.implausible_gain stat_raise`, deferred, then `attr_no_level`). A tab closed during the
-- 60 s death wait kept the lowered base for good. The attributes and skills are therefore not
-- declared while dead, nor for ABILITY_SETTLE_TICKS frames after: the last declaration stands.
local ABILITY_SETTLE_TICKS = 10
local progressionHold = 0
-- finding 556: the broadcasts were open when the link dropped, so this engine's sheet is the character's.
local sheetOwn = false
local extrasOwn = false -- finding 598: and its gear, selection, keys, notes, effects, powers, books
-- OT3-899: a restored werewolf's health bar, put back on the update AFTER its transformation.
-- NPC.setWerewolf is a deferred action queued behind the restore's own stat writes, and the
-- transformation refills the bar (setHealth(float): current = the new base), so a bar written
-- with the restore was lost and every relog was a free heal. identity.tick writes it before the
-- dynamic diff reads the bars, so the full one is never declared.
local pendingWolfBar = nil

local ATTRIBUTES = { 'strength', 'intelligence', 'willpower', 'agility', 'speed', 'endurance', 'personality', 'luck' }

local function skillIds()
    local ids = {}
    for _, rec in ipairs(core.stats.Skill.records) do
        ids[#ids + 1] = rec.id
    end
    table.sort(ids)
    return ids
end

-- --- snapshot builders -------------------------------------------------------------------

local function snapAppearance()
    local rec = NPC.record(self)
    -- The server refuses appearance with empty fields (playerstate.ts handleAppearance),
    -- and a template-based player record can have empty head/hair pre-chargen — borrow the
    -- demo villager's parts so the broadcast is always valid (puppets fall back anyway).
    local fallback = NPC.records['villager_00']
    local function orFallback(v, key)
        if v and v ~= '' then return v end
        return fallback and fallback[key] or 'none'
    end
    return {
        race = orFallback(rec.race, 'race'),
        head = orFallback(rec.head, 'head'),
        hair = orFallback(rec.hair, 'hair'),
        isMale = rec.isMale == true,
        class = orFallback(rec.class, 'class'),
        -- A CUSTOM CLASS is a record this engine minted at character creation (Generated:0x<n>);
        -- the next engine has no such record, so the class name, favoured attributes and
        -- major/minor skills -- everything level-ups are counted against -- were lost on every
        -- relog and the character wore the boot template's class. Carry the spec; the restore
        -- rebuilds the record from it (mp.applyChargen).
        classSpec = (function()
            local id = rec.class
            if type(id) ~= 'string' or id:sub(1, 10) ~= 'Generated:' then return nil end
            local ok, spec = pcall(function()
                local c = types.NPC.classes.record(id)
                if not c then return nil end
                local function list(t) local out = {} for i, v in ipairs(t) do out[i] = v end return out end
                return { name = c.name, description = c.description or '', specialization = c.specialization,
                    attributes = list(c.attributes), majorSkills = list(c.majorSkills), minorSkills = list(c.minorSkills) }
            end)
            return ok and spec or nil
        end)(),
        -- BIRTHSIGN. The engine has always been able to apply one (mp.applyChargen ->
        -- setPlayerBirthsign) and nothing ever sent it, so every rejoin dropped it: the sheet
        -- came back blank and buildPlayer's birthsign block granted nothing. The ABILITIES
        -- survived by accident, because snapSpells captures them as spells -- which is also
        -- why they used to stack on every rejoin. No fallback: a character legitimately may
        -- have no birthsign, and inventing one is worse than carrying none.
        -- WEREWOLF FORM. Unlike a disease -- which is an ESM::Spell in the spell list and so
        -- already rides snapSpells -- lycanthropic FORM is a flag on NpcStats
        -- (NpcStats::isWerewolf), so nothing carried it and a werewolf who relogged came back
        -- human. It rides appearance because that is literally what it is, and because
        -- appearance is relayed to other players: they see the wolf rather than a man running
        -- around with a wolf's stats.
        isWerewolf = (function()
            local ok, v = pcall(function() return NPC.isWerewolf(self) end)
            return (ok and v == true) or nil
        end)(),
        -- VAMPIRE FACE. The head swap reads the Vampirism effect on the body, and a puppet never
        -- had it: the disease spell rides the spellbook, which reaches the AVATAR only, never the
        -- other players' puppets (backlog 154). Carry the id of the spell that grants it so
        -- spawnPuppet can add that one spell to the puppet. nil when human.
        vampireSpell = (function()
            local found
            pcall(function()
                for _, spell in pairs(Actor.spells(self)) do
                    for _, e in ipairs(spell.effects or {}) do
                        if e.id == 'vampirism' then found = spell.id return end
                    end
                end
            end)
            return found
        end)(),
        birthsign = (function()
            local ok, v = pcall(function() return types.Player.getBirthSign(self) end)
            if ok and type(v) == 'string' and v ~= '' then return v end
            return nil
        end)(),
        -- The name the player typed in Morrowind's own character creation, read from their
        -- NPC record — i.e. out of the character itself. mp.getName() is the SESSION name,
        -- which before chargen is the slot's placeholder label ("New character"), and sending
        -- that made the server store "New character" as the character's name and the tile
        -- screen show it forever. Fall back to the session name only while the record has no
        -- name yet (pre-chargen), so a slot always has something to display.
        name = (rec.name ~= nil and rec.name ~= '') and rec.name or mp.getName(),
    }
end

-- Finding 916: ONE ROLL PER WEARING. A constant effect of a range (Fortify Strength 1 to 25) is rolled by this engine
-- when the item is put on; the body on the sim peer rolled its own, so the sheet and the body that fights disagreed. The
-- sizes go out with the worn items: { s = slot, e = effect index, m = size }. Only what is applied once: a running
-- effect (Restore Health 1 to 5) is rolled anew every frame, and is as strong on both.
local function wornRolls(worn)
    local rolls = {}
    pcall(function()
        for _, sp in pairs(Actor.activeSpells(self)) do
            if sp.fromEquipment and sp.item then
                local slot
                for s, item in pairs(worn) do if item.id == sp.item.id then slot = s end end
                for _, e in ipairs(slot and sp.effects or {}) do
                    if (e.minMagnitude or 0) < (e.maxMagnitude or 0) and core.magic.effects.records[e.id].isAppliedOnce then
                        rolls[#rolls + 1] = { s = slot, e = e.index, m = e.magnitudeThisFrame }
                    end
                end
            end
        end
    end)
    table.sort(rolls, function(a, b) if a.s ~= b.s then return a.s < b.s end return a.e < b.e end)
    return #rolls > 0 and rolls or nil
end

local function snapEquipment()
    local slots = {}
    local worn = Actor.getEquipment(self)
    for slot, item in pairs(worn) do
        slots[slot] = item.recordId
    end
    return { slots = slots, rolls = wornRolls(worn), nth = shared.wornNth(types, self, worn) } -- nth: finding 1523
end

local function snapDynamic()
    local d = Actor.stats.dynamic
    -- Finding 1123: the health maximum in TENTHS. A level gives Endurance x 0.1 (npcstats.cpp levelUp),
    -- and the record's maximum is what the next login writes back: rounded to a whole point here, each
    -- level lost or gained up to half a point there, for good. The other two are derived again by the
    -- engine from the attributes.
    -- Finding 1126: `e`, the points of the current a running Fortify or Drain holds, so that the next
    -- login does not count them twice.
    local function stat(s, unit, name)
        local c, b = math.floor(s.current + 0.5), math.floor(s.base * unit + 0.5) / unit
        if s.current <= s.base then c = math.min(c, b) end
        local fort, drain = shared.barEffects(Actor, self, name)
        return { c = c, b = b, e = fort ~= drain and fort - drain or nil }
    end
    return { hp = stat(d.health(self), 10, 'health'), mp = stat(d.magicka(self), 1, 'magicka'), ft = stat(d.fatigue(self), 1, 'fatigue') }
end

-- WHAT THE CLIENT HEALED, MEASURED PER FRAME. While the peer's avatar rules our bars
-- (player.lua MP_SelfStats writes them ~4 Hz), a potion, resting or a self-cast restore
-- raises the LOCAL bar between two reports and the next report puts it straight back --
-- so the 4 Hz diff below rarely saw the raise at all, and the server never heard of it
-- (measured: sethp to full, peer-reported bars stayed down; a potion healed a fraction).
-- The heal is still real: it is the sum of the per-frame increases, which no report can
-- take away. Accumulated here, claimed on top of the peer's last word at the next diff.
-- Magicka is the same story in BOTH directions: the avatar never casts, so a cast's cost is
-- a local drop the next report refills (casting was free half the time), and a restore
-- potion is a local rise it takes away. Health claims gains only (damage is the peer's);
-- magicka claims the net local change. Fatigue is measured only WHILE RESTING: both engines
-- regenerate it, so claiming our regen on top of the avatar's would double the recovery rate,
-- but a rest is hours of game time the avatar never lives (restOnly; the sleep: hook banks it);
-- a lesson, a paid trip and a sentence are such hours as well (finding 1701).
-- NOT CLAIMED, because the avatar does it too (it wears the same items and runs a mirrored copy
-- of every Fortify/Drain): a move of the stat's MODIFIER (Fortify/Drain Health or Magicka, cast
-- or worn -- a Fortify Health potion healed its magnitude for free), and what a worn constant effect
-- or an ability (the werewolf's regeneration) restores (restoreId; it ran at twice the rate).
local tracked = {
    hp = { stat = 'health', gainsOnly = true, restoreId = 'restorehealth' },
    mp = { stat = 'magicka', gainsOnly = false, restoreId = 'restoremagicka' },
    ft = { stat = 'fatigue', gainsOnly = true, restOnly = true },
}
-- Per second, what Restore Health/Magicka worn as a constant effect or held as an ability gives us, by effect id. Re-read
-- every 0.5 s of game time: equipping is rare, and activeSpells is not free to walk per frame.
local equipRestore = { at = -1, rate = {} }
function identity._equipRestore() return equipRestore end -- test handle
local function equipRestoreRate(simNow)
    if simNow - equipRestore.at < 0.5 then return equipRestore.rate end
    equipRestore.at = simNow
    local rate = {}
    pcall(function()
        for _, sp in pairs(Actor.activeSpells(self)) do
            if sp.fromEquipment or sp.temporary == false then -- (finding 2930: only what is temporary is claimed)
                for _, e in ipairs(sp.effects or {}) do
                    if (e.id == 'restorehealth' or e.id == 'restoremagicka') and type(e.magnitudeThisFrame) == 'number' then
                        rate[e.id] = (rate[e.id] or 0) + e.magnitudeThisFrame
                    end
                end
            end
        end
    end)
    equipRestore.rate = rate
    return rate
end
for _, t in pairs(tracked) do t.peer = nil; t.prev = nil; t.delta = 0; t.baseSaid = nil; t.peerB = nil; t.baseClaimAt = nil; t.baseRetries = nil end
local peerBarsAt = nil -- when the peer last reported; past PEER_RULES_S our own bars rule again
-- A FALL THIS ENGINE MEASURED. Under the WoW model the avatar is placed on our poses and never
-- falls by itself (prod 2026-10-23: the longest avatar fall since 1.6.6 was 248 u, against 300-550
-- before), so it took no fall damage -- and this engine does not apply its own either while the
-- peer rules the body (character.cpp, peerRulesBody). So the engine hands the amount over
-- (mp.takeFallDamage) and it rides the next claim as hp.fall; the server takes it off the avatar
-- ([limits] clientAuthority only, so the replay model, where the avatar falls itself, is not
-- charged twice).
local fall = { owed = 0, kd = false }
identity._fall = fall -- test handle
function identity.fallWatch()
    local ok, f = pcall(function() return mp.takeFallDamage() or 0 end)
    if ok and type(f) == 'number' and f > 0 then fall.owed = fall.owed + f end
    local okK, kd = pcall(function() return mp.takeFallKnockdown() end)
    if okK and kd == true then fall.kd = true end
end
-- OT3-622: WHAT A CLIENT SCRIPT TOOK OFF OUR OWN BARS. Player->ModCurrentHealth -X (Keening or
-- Sunder wielded without Wraithguard, a scripted trap, a curse; SetHealth 0 / a lethal ModHealth)
-- ran on this engine only: applied here it was erased by the peer's next report, and a lethal
-- one died here, was refused (death_unconfirmed) and stood back up. The engine now withholds the
-- loss while the peer rules the body, as it does a fall (statsextensions.cpp), and hands it over
-- (mp.takeSelfScriptLoss: 0 = health, 2 = fatigue); it rides the next claim as hp.script /
-- ft.script and the server takes it off the avatar -- a LOSS only, so a modified client can hurt
-- nobody but itself with it. A lethal one kills the avatar and comes back as any other death.
-- Magicka needs none of this: a scripted drain is a local spend and rides `d`.
local scriptLoss = { hp = 0, ft = 0 }
identity._scriptLoss = scriptLoss -- test handle
local SCRIPT_LOSS_INDEX = { hp = 0, ft = 2 }
local SCRIPT_LOSS_STAT = { hp = 'health', ft = 'fatigue' }
-- OT3-1031: THE PART THE ENGINE ALSO SHOWED. A non-lethal health loss is applied to the local bar
-- as well (statsextensions.cpp), so the script's next GetHealth reads it: werehungerScript drains
-- 23% of the bar each game hour, and in the Wait dialog (an hour a frame) every drain read the bar
-- from before the last one, ten of them killing a wolf vanilla leaves at 7%. `shown` is that part
-- of `scriptLoss`; `inflight` the shown amounts already claimed, each held HOLD_S: a peer report
-- taken before the avatar got the claim must not put them back (heldBar).
local scriptShown = { hp = 0, ft = 0 }
local scriptInflight = { hp = {}, ft = {} }
identity._scriptShown, identity._scriptInflight = scriptShown, scriptInflight -- test handles
local SCRIPT_LOSS_HOLD_S = 2 -- a claim's round trip (0.25 s claim step + server + the peer's 4 Hz report) with room
-- Finding 984: what the rest window healed, held on the bar the same way. vampDreamScript takes a
-- vampire's sleep healing back from GetHealth asleep and awake; a report in between (it cannot know the
-- rest yet) put the bar back, the script saw no gain, and the heal claimed a moment later stayed.
local restHeal = { n = 0, at = 0 }
local function keepRest(k, v, localNow, now)
    if k ~= 'hp' or restHeal.n <= 0 then return v end
    if now - restHeal.at > SCRIPT_LOSS_HOLD_S or type(localNow) ~= 'number' then restHeal.n = 0 return v end
    v = math.max(v, math.min(localNow, v + restHeal.n))
    if tracked.hp.prev then tracked.hp.prev = v end -- measured already: not a new gain
    return v
end
function identity.scriptLossWatch()
    for k, i in pairs(SCRIPT_LOSS_INDEX) do
        local ok, v = pcall(function() return mp.takeSelfScriptLoss(i) or 0 end)
        if ok and type(v) == 'number' and v > 0 and v < math.huge then scriptLoss[k] = scriptLoss[k] + v end
        local okS, sv = pcall(function() return mp.takeSelfScriptLossShown(i) or 0 end)
        if okS and type(sv) == 'number' and sv > 0 and sv < math.huge then scriptShown[k] = math.min(scriptLoss[k], scriptShown[k] + sv) end
    end
end
-- Findings 1784, 1785 (mirror `blows`, "<n>/<health>|<n>/<health>"): the blows the simulator dealt us (its bar fell between two
-- reports) and what this page took off by itself since it last wrote the bar (a fall, a script's loss, or a copy that struck).
local blows = { sim = 0, simHp = 0, own = 0, ownHp = 0 }
function identity.noteBlows(report, localNow)
    if blows.report and report < blows.report - 0.5 then blows.sim, blows.simHp = blows.sim + 1, blows.simHp + blows.report - report end
    if blows.wrote and type(localNow) == 'number' and localNow < blows.wrote - 0.5 then
        blows.own, blows.ownHp = blows.own + 1, blows.ownHp + blows.wrote - localNow
    end
    blows.report = report
    return string.format('%.0f/%.1f|%.0f/%.1f', blows.sim, blows.simHp, blows.own, blows.ownHp)
end
function identity.wroteBar(v) blows.wrote = v end
-- What to write for bar `k` from a peer report: the report, less what of the shown losses it may
-- not carry yet (shown and not claimed yet, or claimed within HOLD_S). A report that already
-- carries them is taken as is; one that does not (taken before the avatar got the claim) cannot
-- lift the bar back over them, and never lower than the report less them, so a real raise on the
-- peer (a revive) still shows. `localNow` is the bar now. The engine's newest shown loss is taken
-- first: a report handled before this frame's identity.tick must count it too.
function identity.heldBar(k, report, localNow, now)
    local list = scriptInflight[k]
    if type(report) ~= 'number' or not list then return report end
    identity.scriptLossWatch()
    local held = scriptShown[k]
    for i = #list, 1, -1 do
        if now - list[i].at > SCRIPT_LOSS_HOLD_S then table.remove(list, i) else held = held + list[i].n end
    end
    if held <= 0 or type(localNow) ~= 'number' then return keepRest(k, report, localNow, now) end
    return keepRest(k, math.min(report, math.max(localNow, report - held)), localNow, now)
end
-- The peer rules our bars: put what is owed on `claim` (a bar not claimed yet gets the peer's
-- last word as `c` and `d = 0`, so the server reads no gain from it). Tenths are sent; the rest
-- stays owed for the next claim (a per-frame drain is small). True = something was added.
function identity.claimScriptLoss(claim, peerOf, dyn, now)
    local any = false
    for k in pairs(SCRIPT_LOSS_INDEX) do
        local send = math.floor(scriptLoss[k] * 10) / 10
        if send > 0 then
            claim[k] = claim[k] or { c = math.floor((peerOf(k) or dyn[k].c) + 0.5), b = dyn[k].b, d = 0 }
            claim[k].script = send
            scriptLoss[k] = scriptLoss[k] - send
            local shownPart = math.min(send, scriptShown[k]) -- OT3-1031: now in flight, held a while
            if shownPart > 0 then
                scriptShown[k] = scriptShown[k] - shownPart
                if type(now) == 'number' then table.insert(scriptInflight[k], { n = shownPart, at = now }) end
            end
            any = true
        end
    end
    return any
end
-- No fresh peer word (our own bars rule again): the loss is ours to apply, here.
function identity.applyScriptLossLocally()
    for k, statName in pairs(SCRIPT_LOSS_STAT) do
        local owed = scriptLoss[k] - scriptShown[k] -- OT3-1031: the shown part is on the bar already
        scriptLoss[k] = 0
        scriptShown[k] = 0
        if owed > 0 then
            pcall(function()
                local st = Actor.stats.dynamic[statName](self)
                st.current = (k == 'hp') and math.max(0, st.current - owed) or (st.current - owed)
            end)
        end
    end
end
function identity.dropScriptLoss()
    scriptLoss.hp, scriptLoss.ft = 0, 0
    scriptShown.hp, scriptShown.ft = 0, 0
    scriptInflight.hp, scriptInflight.ft = {}, {}
end
-- Finding 2601: WHAT WE DID TO OUR BARS ON A LINE THAT WAS ALREADY DEAD. A claim has no answer, so each one that changes a bar gets a
-- number, and its changes are kept for SAID_KEEP_S (longer than the line takes to be found dead and the server to save). The next
-- welcome's record says which number was the last one heard: what stands above it goes out once more, added up, through the outbox.
-- `life`: how often the server had stood us up. A death or a stand-up ends what the body before it still had to say.
identity.said = { n = 0, life = 0, list = {} }
local SAID_KEEP_S = 90 -- the server's sweep is 45 s, a dead line is noticed after 12
function identity.noteClaim(deltas)
    local said, e, any, now = identity.said, {}, false, core.getRealTime()
    for k in pairs(tracked) do
        local d = deltas[k]
        if type(d) == 'number' and math.abs(d) > 0.05 then e[k], any = d, true end
    end
    if not any then return nil end
    said.n = said.n + 1
    e.n, e.at = said.n, now
    said.list[#said.list + 1] = e
    while now - said.list[1].at > SAID_KEEP_S do table.remove(said.list, 1) end
    return said.n
end
function identity.newLife(life)
    identity.said.list = {}
    if type(life) == 'number' then identity.said.life = life end
end
-- What the server never heard, once: the body of PlayerBarsOwed, or nil. Not from a page that is not this character's own engine, not
-- from another life, and not when the body changed its form on the way (finding 2531: those bars are of another size).
function identity.barsOwed(record)
    local said, told = identity.said, record.barClaims
    local list, life = said.list, said.life
    said.list = {}
    if type(told) ~= 'table' or type(told.heard) ~= 'number' then return nil end -- an older server
    said.n, said.life = told.heard, tonumber(told.life) or 0
    if not record.sameEngine or record._form or life ~= said.life then return nil end
    local out, any = { life = life }, false
    for _, e in ipairs(list) do
        if e.n > told.heard then for k in pairs(tracked) do if e[k] then out[k] = (out[k] or 0) + e[k] end end end
    end
    for k in pairs(tracked) do if out[k] and math.abs(out[k]) > 0.5 then any = true end end
    return any and out or nil
end
local PEER_RULES_S = 5 -- server/src/core/players.ts INPUT_DRIVING_MS, the same predicate
local BASE_RECLAIM_S, BASE_RECLAIM_MAX = 11, 3 -- past playerstate.ts BASE_STEP_WINDOW_MS (10 s)
local trackLocalChange -- defined below; the report handler needs it first
-- `bases` (optional): the peer's maximums ({hp=, mp=, ft=}, MP_SelfStats' `b`). What the AVATAR
-- holds is the yardstick for a base claim (OT3-685 follow-up, s138): see the dynamic step.
function identity.notePeerBars(hp, mpv, ft, bases)
    peerBarsAt = core.getRealTime()
    if type(bases) == 'table' then
        for k, t in pairs(tracked) do
            if type(bases[k]) == 'number' then t.peerB = bases[k] end
        end
    end
    -- BANK THE LOCAL CHANGE BEFORE THE REPORT OVERWRITES IT. The per-frame measurement runs
    -- in onUpdate; a heal and a report landing in the same frame BEFORE that -- a rest, a
    -- potion, then the 4 Hz report -- had the report's write (and its prev) erase the raise
    -- before it was ever measured. Deterministically so for a rest (s150: 8 hours healed
    -- nothing that stuck). Measure now, then let the report set the baseline.
    if trackLocalChange then trackLocalChange() end
    -- OT3-1063 finding 430: a blow is the PEER's bar falling between two of its own reports. Our bar
    -- being above a report is no sign of one: a potion heals here first and the peer a moment later.
    identity.hpFell = tracked.hp.peer ~= nil and type(hp) == 'number' and hp < tracked.hp.peer
    local v = { hp = hp, mp = mpv, ft = ft }
    for k, t in pairs(tracked) do
        if v[k] ~= nil then
            t.before = t.peer -- finding 1924
            t.peer = v[k]
            t.prev = v[k] -- a report's own write is neither a local gain nor a loss
        end
    end
end
-- Finding 1924: WHAT WE SPENT OR DRANK STAYS ON THE BAR UNTIL THE SIMULATOR HAS HEARD OF IT. A report made before our claim
-- arrived put the bar back: a cast's magicka was there again for the claim's step and the way there and back (a second at 500 ms),
-- and paid for one more spell; a potion's health went and came again. `t.own` = our changes already claimed, `t.delta` the one
-- not claimed yet. A move of the peer's bar the same way is a claim that landed and is taken off, oldest first; what is left
-- after OWN_HOLD_S was refused, and the report rules. Written between the report and the bar as it stands, never past either.
-- HEALTH NEVER SHOWS MORE THAN THERE MAY BE: a fallen report may have our healing in it already (5 left, not 45), so a blow is
-- shown as it is told; and a rise takes the whole claim off, because a blow may have eaten the rest of it.
local OWN_HOLD_S = 2 -- as SCRIPT_LOSS_HOLD_S
function identity.shownBar(k, report, localNow, now)
    local t = tracked[k]
    if not t or type(report) ~= 'number' or type(localNow) ~= 'number' or (k == 'hp' and report <= 0) then return report end
    local own = t.own or {}
    local moved = (t.peer or report) - (t.before or t.peer or report)
    local held, fell = t.delta, k == 'hp' and moved < 0
    while own[1] and now - own[1].at > OWN_HOLD_S do table.remove(own, 1) end
    while own[1] and math.abs(moved) >= 0.05 and moved * own[1].n > 0 do -- (finding 2930: what a sum of tenths leaves is no move)
        local take = math.min(math.abs(moved), math.abs(own[1].n)) * (moved > 0 and 1 or -1)
        own[1].n, moved = own[1].n - take, moved - take
        if math.abs(own[1].n) >= 0.6 and not (k == 'hp' and moved >= 0 and take > 0) then break end -- the server's rounding is no rest
        table.remove(own, 1)
    end
    t.before = t.peer -- one report's move is counted once
    for _, e in ipairs(own) do held = held + e.n end
    local v = report
    if held > 0 and not fell then v = math.max(report, math.min(localNow, report + held))
    elseif held < 0 then v = math.min(report, math.max(localNow, report + held)) end
    t.prev = v -- measured already: neither a gain nor a spend
    return v
end
-- OT3-532: a stand-up this engine did on the peer's word (resurrect, then the peer's bar): the
-- resurrect's refill to the base is not a heal of ours. The measurement restarts from whatever
-- the bar reads next (prev forgotten, nothing banked) instead of counting the refill.
-- OT3-175 follow-up (s631): `skip` = measurements to pass before a new baseline. A resurrect and
-- the stat writes after it are delayed actions applied at the end of the frame
-- (luabindings.cpp mp.resurrect, localscripts cacheStat), so a measurement in the same frame
-- re-read the corpse's 0 as the baseline and the next one banked the respawn's refill (0 -> 17)
-- as a +17 heal (d), which the server added to the body's half (34 of 35). A respawn also
-- forgets any gain banked before the death: it belonged to a body that is gone.
function identity.rebaseBars(skip)
    for _, t in pairs(tracked) do
        t.prev, t.own = nil, nil
        restHeal.n = 0 -- finding 984: that healing was the last body's
        if skip then t.skip = skip; t.skipUntil = core.getRealTime() + 0.3; t.delta = 0 end -- two reads AND past this frame
    end
end
-- A gain this engine PRODUCED and reported itself (mp.restHours returns what the rest
-- healed): banked into the next claim without a read, because the read is what the peer
-- report races (notePeerBars above, backlog 460). prev moves with it so the per-frame
-- tracker does not count the same raise twice when it does get to see it.
function identity.bankGain(gains)
    for k, t in pairs(tracked) do
        local d = tonumber(gains[k])
        if d and (d > 0 or not t.gainsOnly) then
            t.delta = t.delta + d
            if t.prev then t.prev = t.prev + d end
        end
    end
end
-- Finding 2930: WHAT IS TOO LITTLE TO SAY YET STAYS OWED. A claim is half a point or more, looked at four times a second, and
-- less was thrown away: a Bargain Restore Health gives one point a second, a quarter at each look, so none of it was ever said
-- and the next report took it back off the bar. Now it adds up, and a rest of it (the end of a potion) is said a second later.
local OWED_MOST_S = 1
local function sayNow(t, now)
    if math.abs(t.delta) < 0.06 then t.owedAt = nil return false end -- what rounding to tenths leaves is not said for ever
    t.owedAt = t.owedAt or now
    return math.abs(t.delta) > 0.5 or now - t.owedAt >= OWED_MOST_S
end
-- The change to say, in tenths; what the tenth leaves over stays owed.
local function takeOwed(t)
    local d = math.floor(t.delta * 10 + 0.5) / 10
    t.delta, t.owedAt = t.delta - d, nil
    return d
end
trackLocalChange = function()
    local simNow = (core.getSimulationTime or core.getRealTime)()
    local resting = false
    -- Finding 1701: a lesson, a paid trip and a sentence rest the player too, in the very call that closes their window
    -- (trainingwindow.cpp, travelwindow.cpp, jailscreen.cpp): the measurement after it holds the hours' fatigue. While such
    -- a window stands open nothing has passed yet, and what comes back by itself comes back to the avatar as well.
    if tracked.ft.restOnly then pcall(function()
        local mode, was = I.UI.getMode(), tracked.ft.window
        tracked.ft.window = mode
        resting = mode == 'Rest' or (was ~= mode and (was == 'Rest' or was == 'Training' or was == 'Travel' or was == 'Jail'))
    end) end
    for _, t in pairs(tracked) do
        local ok, cur, base = pcall(function()
            local s = Actor.stats.dynamic[t.stat](self)
            return s.current, s.base
        end)
        if t.skip and (t.skip > 0 or core.getRealTime() < (t.skipUntil or 0)) then -- OT3-175: the resurrect's frame(s)
            t.skip = math.max(0, t.skip - 1); ok = false; t.prev = nil
            if t.skip == 0 and core.getRealTime() >= (t.skipUntil or 0) then t.skip = nil end
        end
        -- Finding 1125: what a Fortify or a Drain did to the bar is no heal and no spend: the avatar
        -- runs its own copy of the effect.
        local fort, drain
        if ok and cur and (resting or not t.restOnly) then fort, drain = shared.barEffects(Actor, self, t.stat) end
        if fort and t.prev then
            -- Finding 1129: nor is the scaling of magicka (or fatigue) to a new maximum, which the avatar's
            -- engine does as well.
            local was = t.stat == 'health' and t.prev or shared.barScaled(t.prev, t.base or base, base)
            local due = shared.barAfterEffects(was, base, t.fort or fort, t.drain or drain, fort, drain)
            -- Finding 1786: magic leaves the last point of health here (mwmp/ownbar.hpp), and that is no heal.
            if t == tracked.hp then due = math.max(due, math.min(was, 1)) end
            local d = cur - due
            if t.restoreId and t.at then
                local r = equipRestoreRate(simNow)[t.restoreId]
                if r and r > 0 then
                    local raw = d
                    d = d - r * math.max(0, simNow - t.at)
                    -- Finding 2930: a bar that did not fall has lost nothing: it is full, or this frame was longer than the
                    -- one the engine healed for. That is taken off what is owed, or the frames' unevenness alone adds up.
                    if raw >= 0 and d < 0 then
                        if t.delta > 0 then t.delta = math.max(0, t.delta + d) end
                        d = 0
                    end
                end
            end
            if d > 0 or not t.gainsOnly then t.delta = t.delta + d end
            if resting and d > 0 and t == tracked.hp then restHeal.n, restHeal.at = restHeal.n + d, core.getRealTime() end
        end
        if ok and cur then t.prev = cur; t.base = base; t.fort = fort; t.drain = drain; t.at = simNow end
    end
end

-- OT3-448: A DRAIN IS NOT DAMAGE TO SAVE. The engine applies a running Drain Attribute / Drain
-- Skill (and Absorb, the same on the target) as stat damage and gives it back when the effect
-- ends (spelleffects.cpp), so `st.damage` holds the drain too. Saved as damage, the next login applied it twice -- once from the record,
-- once from the effect itself, which the restore resumes (restoreActives), or the equipment or
-- ability that carries it -- and the effect's end gave back only its own share: every relog
-- under a drain left that much as permanent damage. The record keeps what the drains do not
-- explain (a Damage Attribute / Damage Skill, which no expiry gives back).
local function activeDrains()
    local attrs, skills = {}, {}
    pcall(function()
        for _, sp in pairs(Actor.activeSpells(self)) do
            for _, e in ipairs(sp.effects or {}) do
                local m = e.magnitudeThisFrame
                if type(m) == 'number' and m > 0 then
                    if (e.id == 'drainattribute' or e.id == 'absorbattribute') and type(e.affectedAttribute) == 'string' then
                        attrs[e.affectedAttribute] = (attrs[e.affectedAttribute] or 0) + m
                    elseif (e.id == 'drainskill' or e.id == 'absorbskill') and type(e.affectedSkill) == 'string' then
                        skills[e.affectedSkill] = (skills[e.affectedSkill] or 0) + m
                    end
                end
            end
        end
    end)
    return attrs, skills
end

local function snapProgression()
    local attributes, skills = {}, {}
    local drainedAttr, drainedSkill = activeDrains()
    for _, id in ipairs(ATTRIBUTES) do
        local st = Actor.stats.attributes[id](self)
        attributes[id] = st.base
        -- DAMAGE RIDES ALONG, as "<id>_damage" in the same map (no new wire shape): a Damage
        -- Attribute that outlives its spell, and the Restore that heals it, are facts about
        -- the character the avatar and the next login must carry, and .base alone lost them.
        -- ALWAYS SENT, 0 included. It used to ride only while non-zero, and a cure removed the
        -- key -- which the avatar (avatar.lua applies only keys it is given) read as "no news",
        -- so a Damage Speed or Strength the owner had cured stayed on the avatar: it ran slower
        -- or carried less than the owner, and every step was corrected back.
        attributes[id .. '_damage'] = math.max(0, (st.damage or 0) - (drainedAttr[id] or 0))
    end
    -- OT3-278 (state F2): each skill's PROGRESS toward its next point (0..1), NpcStats-only like
    -- the level counters below, so a relog reset it to 0 -- at skill 80+ a point is dozens of uses,
    -- and a player in short sessions lost them every time. Rides PlayerLevel with those counters;
    -- only non-zero values, rounded so a fingerprint is not a new float each tick.
    local skillProgress = {}
    for _, id in ipairs(skillIds()) do
        local st = NPC.stats.skills[id](self)
        skills[id] = st.base
        -- OT3-448 (progression #10): SKILL DAMAGE rides like attribute damage, as "<id>_damage"
        -- in the same map, so a Damage Skill outlives a relog and seeds the avatar. Only while
        -- non-zero (27 skills doubled would crowd the server's 64-entry map with zeros): a key
        -- that goes missing IS the cure, as the server stores the map whole, the restore starts
        -- from a fresh body (no damage), and the avatar takes skill damage from its first doc only.
        local okd, dmg = pcall(function() return st.damage end)
        if okd and type(dmg) == 'number' then dmg = dmg - (drainedSkill[id] or 0) end
        if okd and type(dmg) == 'number' and dmg > 0 then skills[id .. '_damage'] = dmg end
        local okp, p = pcall(function() return st.progress end)
        if okp and type(p) == 'number' and p > 0 then skillProgress[id] = math.floor(math.min(p, 0.999) * 1000) / 1000 end
    end
    -- The Mark spell's spot (backlog 155): NpcStats only, so nothing carried it and Recall did
    -- nothing after a relog.
    local mark
    do
        local ok, m = pcall(mp.getMark)
        if ok and type(m) == 'table' and m.cell ~= '' then mark = m end
    end
    -- Reputation (backlog 223): NpcStats only, like the mark, so it reset to 0 on every relog
    -- and every PcReputation-gated topic vanished. Rides on PlayerLevel.
    local okRep, rep = pcall(function() return NPC.stats.reputation(self).current end)
    -- LEVEL PROGRESS: the skill increases counted toward the next level-up. NpcStats-only like the
    -- mark and the reputation, so it reset to 0 on every relog while the raised skills stayed --
    -- a player in short sessions never reached the 10 increases that open the level-up dialog.
    -- The per-attribute counts set that dialog's x1..x5 multipliers, so they travel with it.
    local progress, attrInc, specInc
    local okLvl = pcall(function()
        local lv = Actor.stats.level(self)
        local p = lv.progress
        if type(p) ~= 'number' then return end
        local a, sp = {}, {}
        for _, id in ipairs(ATTRIBUTES) do
            local n = lv.skillIncreasesForAttribute[id]
            if type(n) == 'number' then a[id] = n end
        end
        for _, id in ipairs({ 'combat', 'magic', 'stealth' }) do
            local n = lv.skillIncreasesForSpecialization[id]
            if type(n) == 'number' then sp[id] = n end
        end
        progress, attrInc, specInc = p, a, sp
    end)
    if not okLvl then progress, attrInc, specInc = nil, nil, nil end
    return { attributes = attributes, skills = skills, level = Actor.stats.level(self).current, mark = mark,
        reputation = okRep and type(rep) == 'number' and rep or nil,
        progress = progress, attributeIncreases = attrInc, specializationIncreases = specInc,
        skillProgress = skillProgress }
end


local heldSpells = {} -- finding 556: every spell this engine's book has held for this character (lower case)
local function snapSpells()
    local set = {}
    for _, spell in pairs(Actor.spells(self)) do
        set[spell.id] = true
        heldSpells[string.lower(tostring(spell.id))] = true
    end
    return set
end

-- Finding 987: A STAGE'S SPELLS GO WITH IT. A quest line or a transformation that gives or takes spells wrote its
-- stage at once and its spells at the next look, up to a second later: a page closed or reloaded in between was
-- cured by the journal and a vampire for good, or had PCVampire 1 and none of the powers. Asked for by quests.lua
-- in the frame of the stage; looked at again for a second, since the script a line starts runs a frame later.
local bodyUntil = nil
function identity.bodyNow()
    bodyUntil = 0 -- from the next tick's clock
    nextAt.progression = 0
end

-- Finding 736: a quest line that this page did not run raised the character's own numbers (a friend's step, or a
-- closed page's stage the outbox brought here). The record has it; put on this body in the next tick, once the record
-- itself is on it. A connection lost before that drops it: the next record holds it.
local raises = {}
local raisesHad = {} -- finding 1381: by the server's name for each, over every connection of this page
function identity.selfRaise(data)
    if type(data) == 'table' and type(data.add) == 'table' then raises[#raises + 1] = data end
end
-- Finding 1381: the raises the server told into a line that was dead. The record names them; a page that keeps its own
-- numbers over the record's (556) adds the ones it has not had, and lost a skill point otherwise.
local function lateRaises(list)
    local out = {}
    for _, r in ipairs(type(list) == 'table' and list or {}) do
        if type(r.k) == 'string' and type(r.add) == 'table' and not raisesHad[r.k] then
            raisesHad[r.k] = true
            out[#out + 1] = r.add
        end
    end
    return out
end
local function takeRaises()
    if #raises == 0 or restoring or Actor.isDead(self) then return end
    local list = raises
    raises = {}
    for _, r in ipairs(list) do
        if r.k then raisesHad[r.k] = true end
        for key, n in pairs(r.add) do
            if type(n) == 'number' and n > 0 then
                pcall(function()
                    if key == 'reputation' then
                        local st = NPC.stats.reputation(self)
                        st.current = math.min(255, st.current + n)
                        return
                    end
                    local field, id = string.match(tostring(key), '^(%a+):(%a+)$')
                    local stat = field == 'skills' and NPC.stats.skills[id] or field == 'attributes' and Actor.stats.attributes[id]
                    if stat then stat(self).base = math.max(stat(self).base, math.min(100, stat(self).base + n)) end
                end)
            end
        end
    end
    nextAt.progression = 0
end

-- Spellbook add/remove diff (the 1 s progression cadence; also from the acquisition pass when a
-- fee is paid, finding 092). Routed through global for the same reason equipment is
-- (mpEquipmentOut): toNet lives in the global-only record registry, and a raw local dynamic id
-- on the wire is the bug M7 exists to close.
function identity.spellbookTick()
    local spells = snapSpells()
    if last.spells then
        local add, remove = {}, {}
        for id in pairs(spells) do
            if not last.spells[id] then add[#add + 1] = id end
        end
        for id in pairs(last.spells) do
            if not spells[id] then remove[#remove + 1] = id end
        end
        if #add > 0 or #remove > 0 then
            core.sendGlobalEvent('mpSpellbookOut', { add = add, remove = remove })
        end
    else
        local add = {}
        for id in pairs(spells) do add[#add + 1] = id end
        table.sort(add)
        if #add > 0 then core.sendGlobalEvent('mpSpellbookOut', { add = add, remove = {} }) end
    end
    last.spells = spells
end

-- ACTIVE EFFECTS, for the avatar. Levitate, Water Walking, Fortify Speed, Chameleon, a potion,
-- a scroll -- cast or drunk on this client and applied to THIS body only, while the peer's
-- avatar is what physics and NPC awareness actually run against. An avatar that does not
-- levitate drags its owner out of the sky through reconciliation; one that is not chameleoned
-- is seen. Temporary effects only: abilities, diseases and curses ride the spellbook, and
-- constant-effect enchantments ride equipment, so both are already on the avatar. Keyed by
-- the engine's own instance id so two potions of the same kind are two entries.
-- Effects the PEER put on us (global.lua MP_SelfActiveSpells): they came from the avatar, so
-- they must not go back to it. Counted per record id; MP_PeerEffect on/off maintains it.
local peerEffects = {}
function identity.notePeerEffect(id, on)
    if type(id) ~= 'string' then return end
    if on then peerEffects[id] = (peerEffects[id] or 0) + 1
    elseif peerEffects[id] then
        peerEffects[id] = peerEffects[id] - 1
        if peerEffects[id] <= 0 then peerEffects[id] = nil end
    end
end

-- Instances of PEER-APPLIED records on this body (a paralysis, a poison the world put on the
-- avatar and the peer relayed here). They are not ours to ADD -- but when one of them
-- disappears from this body while the peer still counts it, the owner CURED it (Cure
-- Paralyzation, Cure Poison, Dispel), and the peer must hear that or the avatar stays frozen
-- and poisoned until the timer runs out, pinning the owner in place through reconciliation.
local peerLocal = {} -- activeSpellId -> record id

-- OT3-820: WHO PUT EACH INSTANCE ON THIS BODY. A peer `remove` names only a record id, and it
-- used to take off the first instance of that record, whoever applied it: the peer's echo of
-- an effect gone from a fresh avatar stripped the player's own restored brandy after a relog
-- (s428). Each instance is claimed once, the first time a scan sees it: by the peer while an
-- add of that record from applyPeerEffect is still unseen (peerPending), else by the player
-- (a cast, a potion, restoreActives). A peer remove only ever takes a peer-claimed instance.
local peerInst = {}    -- activeSpellId -> record id, put on by applyPeerEffect's add
local ownInst = {}     -- activeSpellId -> record id, the player's own (cast, drunk, restored)
local peerPending = {} -- record id -> peer adds not yet seen as an instance
local peerCancel = {}  -- record id -> peer removes that arrived before their add landed
identity.askedOff = {} -- finding 2040: own instances whose removal the engine has not carried out yet
identity.onceAt = {}   -- finding 2041: record id -> when the peer's harm of one frame was put on
function identity.overAtOnce(sp)
    local at = identity.onceAt[sp.id]
    if not at or core.getRealTime() - at >= 2 then return false end
    for _, e in ipairs(sp.effects or {}) do if e.duration ~= 0 then return false end end
    return true
end
local function claimInstances(spells)
    local present = {}
    pcall(function()
        for _, active in pairs(spells) do
            local aid = active.activeSpellId
            if active.temporary and aid ~= nil and type(active.id) == 'string' and not identity.overAtOnce(active) then
                aid = tostring(aid)
                present[aid] = true
                if not peerInst[aid] and not ownInst[aid] then
                    local rid = active.id
                    if (peerPending[rid] or 0) > 0 then
                        peerPending[rid] = peerPending[rid] - 1
                        if peerPending[rid] <= 0 then peerPending[rid] = nil end
                        if (peerCancel[rid] or 0) > 0 then
                            peerCancel[rid] = peerCancel[rid] - 1
                            if peerCancel[rid] <= 0 then peerCancel[rid] = nil end
                            spells:remove(active.activeSpellId)
                            print('[mp] peer effect removed: ' .. rid .. ' (its remove came before it landed)')
                        else
                            peerInst[aid] = rid
                        end
                    else
                        ownInst[aid] = rid
                    end
                end
            end
        end
    end)
    for aid in pairs(peerInst) do if not present[aid] then peerInst[aid] = nil end end
    for aid in pairs(ownInst) do if not present[aid] then ownInst[aid], identity.askedOff[aid] = nil, nil end end
end
identity._claimInstances = function() claimInstances(Actor.activeSpells(self)) end -- test handle

-- OT3-712: MP_PeerEffect from global.lua (MP_SelfActiveSpells): mark the record AND put the
-- effect on (or take one instance off) our own body in this one handler. The mark has to be in
-- place before the instance can be seen, or the 0.5 s active diff below declares the peer's
-- effect as one we cast (s458: the assassin's Wild Vipersword strike -> active_spell_unknown).
-- data: { id, on, effects, magnitudes } to add; { id, on = false, remove = true } to remove.
-- Finding 2041: `once`: every effect of it is over in the frame it lands. No instance to count, to claim or to call cured;
-- identity.overAtOnce keeps the looks from taking it for a cast of ours should one fall on that very frame.
-- Finding 2040: `own` on a remove: a Dispel or a cure took OUR instance off the body that fights.
function identity.applyPeerEffect(data)
    if type(data) ~= 'table' or type(data.id) ~= 'string' then return end
    local spells = Actor.activeSpells(self)
    if data.once == true then
        identity.onceAt[data.id] = core.getRealTime()
        local ok, err = pcall(function()
            spells:add({ id = data.id, effects = data.effects, stackable = true, magnitudes = data.magnitudes,
                ignoreResistances = true, ignoreSpellAbsorption = true, ignoreReflect = true })
        end)
        if not ok then print('[mp] peer effect apply failed: ' .. tostring(err)) end
        return
    end
    if data.own == true then
        claimInstances(spells)
        pcall(function()
            for _, active in pairs(spells) do
                local aid = active.activeSpellId and tostring(active.activeSpellId)
                if active.temporary and active.id == data.id and aid and ownInst[aid] and not identity.askedOff[aid] then
                    identity.askedOff[aid] = true
                    spells:remove(active.activeSpellId)
                    print('[mp] own effect taken off by another\'s magic: ' .. data.id)
                    break
                end
            end
        end)
        return -- the diff below sees it gone and says so, as for our own Dispel
    end
    if data.on == true then
        identity.notePeerEffect(data.id, true)
        -- OT3-820: every instance already here is claimed BEFORE this add counts as pending,
        -- so the player's own instance of the record can never be taken for the peer's.
        claimInstances(spells)
        peerPending[data.id] = (peerPending[data.id] or 0) + 1
        if type(data.effects) == 'table' and #data.effects > 0 then
            local ok, err = pcall(function()
                spells:add({ id = data.id, effects = data.effects, caster = not data.taken and self.object or nil, stackable = true, -- taken: finding 1895
                    magnitudes = data.magnitudes,
                    ignoreResistances = true, ignoreSpellAbsorption = true, ignoreReflect = true })
            end)
            if not ok then print('[mp] peer effect apply failed: ' .. tostring(err)) end
        end
        return
    end
    if data.remove == true then
        -- The instance goes first (a deferred engine action, gone by the next update); the
        -- count after it, so no diff sees it here and uncounted, nor gone and still counted.
        -- OT3-820: only an instance the PEER put here. The player's own (a cast, a potion,
        -- the relog restore) is never the peer's to take, whatever record id it shares.
        claimInstances(spells)
        local gone
        pcall(function()
            for _, active in pairs(spells) do
                local aid = active.activeSpellId and tostring(active.activeSpellId)
                if active.temporary and active.id == data.id and aid and peerInst[aid] then
                    gone = aid
                    spells:remove(active.activeSpellId)
                    break
                end
            end
        end)
        if gone then
            peerInst[gone] = nil
            print('[mp] peer effect removed: ' .. data.id)
        elseif (peerPending[data.id] or 0) > (peerCancel[data.id] or 0) then
            -- Its add is still on its way to the body: take it off when it lands.
            peerCancel[data.id] = (peerCancel[data.id] or 0) + 1
        else
            print('[mp] peer effect remove refused: ' .. data.id .. ' (no peer-applied instance; the player\'s own stays)')
        end
        -- The removed instance is not one the player cured: forget it, or the next diff finds it
        -- missing while another instance of the record still counts, and reports a cure.
        if gone then peerLocal[gone] = nil end
    end
    identity.notePeerEffect(data.id, false)
end

-- Finding 1860: A DOOR, A CHEST OR A TAKEN CUP ENDS INVISIBILITY AND NOTHING ELSE OF THE SPELL
-- (World::breakInvisibility purges the effect). A spell with a second effect runs on, so the diff
-- below had nothing to tell: the peer's body and every friend's screen kept the player unseen to
-- the spell's end. `veils`: the instances that hide us now; `unveiled`: those that did, still run,
-- and were not told. Told once nothing hides us any more: the others take Invisibility off whole.
identity.veils, identity.unveiled = {}, {}
-- Finding 1787: harm without a duration (a proximity mine) is over in a frame, which the diff meets once in thirty times.
-- The engine claims it as a script's loss (hp.script, ft.script); told here as well it would hurt twice.
identity.CLAIMED_AT_ONCE = { firedamage = true, frostdamage = true, shockdamage = true, poison = true, damagehealth = true,
    damagefatigue = true }
local function snapActive()
    claimInstances(Actor.activeSpells(self)) -- OT3-820
    local set = {}
    local peerNow = {}
    local veils, runs = {}, {}
    local ok = pcall(function()
        for _, sp in pairs(Actor.activeSpells(self)) do
            if sp.temporary and not sp.fromEquipment and sp.activeSpellId ~= nil and not identity.overAtOnce(sp) then
                local aid, left = tostring(sp.activeSpellId), {}
                for _, e in ipairs(sp.effects or {}) do
                    if e.index ~= nil then left[#left + 1] = e.index end
                    if e.id == 'invisibility' then veils[aid] = true end
                end
                if #left > 0 then runs[aid] = left end
                if peerEffects[sp.id] then
                    peerNow[tostring(sp.activeSpellId)] = sp.id
                else
                    -- The ROLLED magnitude rides along (-1 = none), so the avatar gets this
                    -- Fortify Speed 12, not its own roll of 5-15: a different roll is a
                    -- different speed and reconciliation corrects us every step. An effect
                    -- still at 0 with a floor above 0 is not rolled yet (added this frame):
                    -- the instance waits for the next tick rather than go out unrolled.
                    local idx, mags, rolled = {}, {}, true
                    for _, e in ipairs(sp.effects or {}) do
                        if e.index ~= nil and not (e.duration == 0 and identity.CLAIMED_AT_ONCE[e.id]) then
                            local m = e.magnitudeThisFrame
                            if m == 0 and (e.minMagnitude or 0) > 0 then rolled = false end
                            idx[#idx + 1] = e.index
                            mags[#idx] = type(m) == 'number' and m or -1
                        end
                    end
                    if #idx > 0 and rolled then set[tostring(sp.activeSpellId)] = { id = sp.id, effects = idx, mags = mags } end
                end
            end
        end
    end)
    if not ok then return nil end
    -- A peer-applied instance that was here and is gone: cured locally. Say so once.
    local cured = {}
    for aid, rid in pairs(peerLocal) do
        if not peerNow[aid] and peerEffects[rid] then
            cured[#cured + 1] = { key = aid, id = rid }
            identity.notePeerEffect(rid, false)
        end
    end
    peerLocal = peerNow
    for aid in pairs(identity.veils) do if not veils[aid] then identity.unveiled[aid] = true end end
    identity.veils = veils
    local shown = {}
    if next(veils) == nil then
        for aid in pairs(identity.unveiled) do
            if runs[aid] then shown[#shown + 1] = { key = aid, effects = runs[aid] } end
        end
        identity.unveiled = {}
    end
    return set, cured, shown
end

-- OT3-278 (state F1): EVERY RUNNING TIMED EFFECT, FOR THE CHARACTER RECORD. The diff above feeds
-- the avatar and leaves out what the peer put on us; this copy is for the NEXT LOGIN and keeps
-- both -- a Drain, a Paralysis or a curse an NPC cast is exactly what a tab reload must not cure,
-- and a paid Fortify what it must not lose. `elapsed` is GAME seconds this session has run the
-- effect for, so offline time does not count (vanilla pauses with the save) and the restore
-- (activeSpells:add `elapsed`, magicbindings.cpp E7) can only shorten what remains.
local MAX_SAVED_ACTIVES = 64
local ACTIVES_PROBE_S = 1 -- finding 312: how soon a changed effect set reaches the record
-- The set a save carries, without its timings: sorted 'id:fx,fx' entries.
function identity.activesSetFp(list)
    local parts = {}
    for _, a in ipairs(list) do parts[#parts + 1] = tostring(a.id) .. ':' .. table.concat(a.effects or {}, ',') end
    table.sort(parts)
    return table.concat(parts, '|')
end
local function snapActivesForSave()
    local out = {}
    local ok = pcall(function()
        for _, sp in pairs(Actor.activeSpells(self)) do
            if #out >= MAX_SAVED_ACTIVES then break end
            if sp.temporary and not sp.fromEquipment and type(sp.id) == 'string' then
                local idx, mags, elapsed, live = {}, {}, 0, false
                for _, e in ipairs(sp.effects or {}) do
                    local d, left = e.duration, e.durationLeft
                    if e.index ~= nil and type(d) == 'number' and type(left) == 'number' and d > 0 then
                        if left > 0 then live = true end
                        elapsed = math.max(elapsed, d - left)
                        idx[#idx + 1] = e.index
                        local m = e.magnitudeThisFrame
                        mags[#idx] = type(m) == 'number' and m or -1
                    end
                end
                if live and #idx > 0 then
                    out[#out + 1] = { id = sp.id, effects = idx, mags = mags, elapsed = math.floor(elapsed * 10 + 0.5) / 10 }
                end
            end
        end
    end)
    if not ok then return nil end
    return out
end
identity._snapActivesForSave = snapActivesForSave -- test handle

-- ...and back at join, after the spellbook restore purged every active effect. Each entry is
-- re-added with its rolled magnitudes and the time it had already run.
local restoreCheck = nil -- OT3-820: { at, untilT, nextAt, entries = { {a=, magnitudes=, readded=} } }
local RESTORE_CHECK_FOR, RESTORE_CHECK_EVERY = 5, 0.5
local function restoreActives(list, now)
    if type(list) ~= 'table' then return 0 end
    local n = 0
    local entries = {}
    for i, a in ipairs(list) do
        if i > MAX_SAVED_ACTIVES then break end
        if type(a) == 'table' and type(a.id) == 'string' and type(a.effects) == 'table' and #a.effects > 0 then
            local magnitudes = {}
            for k, ix in ipairs(a.effects) do
                local m = type(a.mags) == 'table' and a.mags[k] or nil
                if type(m) == 'number' and m >= 0 then magnitudes[ix] = m end
            end
            local okAdd = pcall(function()
                Actor.activeSpells(self):add({ id = a.id, effects = a.effects, magnitudes = magnitudes,
                    elapsed = type(a.elapsed) == 'number' and math.max(0, a.elapsed) or 0, quiet = true,
                    stackable = shared.stacksOnBody(types, a.id) }) -- finding 1371: two identical potions stay two
            end)
            if okAdd then
                n = n + 1
                entries[#entries + 1] = { a = a, magnitudes = magnitudes }
                restoredIds[a.id] = true -- OT3-834
            end
        end
    end
    if type(now) == 'number' and #entries > 0 then
        restoreCheck = { at = now, untilT = now + RESTORE_CHECK_FOR, nextAt = now + RESTORE_CHECK_EVERY, entries = entries }
    end
    return n
end

-- OT3-820 safety net: for 5 s after the restore, a resumed effect that went missing from the
-- body is re-added once, with the time it had run plus the seconds since the restore (so a
-- re-add can never lengthen it). Whatever took it off, the relog must not cure the character.
local function recheckRestored(now)
    local rc = restoreCheck
    if not rc or now < rc.nextAt then return end
    if now > rc.untilT then restoreCheck = nil; return end
    rc.nextAt = now + RESTORE_CHECK_EVERY
    local have = {}
    local ok = pcall(function()
        for _, active in pairs(Actor.activeSpells(self)) do
            if active.temporary and type(active.id) == 'string' then have[active.id] = (have[active.id] or 0) + 1 end
        end
    end)
    if not ok then return end
    for _, en in ipairs(rc.entries) do
        local rid = en.a.id
        if (have[rid] or 0) > 0 then
            have[rid] = have[rid] - 1
        elseif not en.readded then
            en.readded = true
            local elapsed = (type(en.a.elapsed) == 'number' and math.max(0, en.a.elapsed) or 0) + math.max(0, now - rc.at)
            local okAdd = pcall(function()
                Actor.activeSpells(self):add({ id = rid, effects = en.a.effects, magnitudes = en.magnitudes,
                    elapsed = elapsed, quiet = true, stackable = shared.stacksOnBody(types, rid) })
            end)
            print('[mp] restore: ' .. rid .. ' missing after resume, re-added' .. (okAdd and '' or ' (add failed)'))
        end
    end
end
identity._restoreCheckActive = function() return restoreCheck ~= nil end -- test handle

-- Per-item state the record id cannot express: wear, remaining enchantment charge, and which
-- soul is in a gem. Read through types.Item.itemData(item) (mwlua/itemdata.cpp exposes condition,
-- enchantmentCharge and soul as read/write properties). A FUNCTION on types.Item, not a field of
-- the object: `item.itemData` is nil on every GameObject, and every reader here used that form,
-- so no condition, charge or soul ever left this client (s160 nil/nil/nil, s163). ONE ENTRY PER STACK (#234), always
-- carrying the stack size `n`: a stateless stack is a bare {n=k}, so the appliers can walk the
-- record's stacks in order and split a stack that is bigger than its entry -- an index alone
-- is not an identity (one Soultrap filled all three gems of a stack; two daggers swapped
-- conditions per relog).
--
-- `own` (#233): a lockpick, probe, repair tool or light wears only HERE -- the avatar never
-- picks a lock or burns a torch -- so the server copies its condition wholesale instead of
-- raise-only, and the peer's untouched copy must not refill it.
local OWN_WEAR_TYPES = {} -- type -> its name, sent as `t` so the server can check the kind (340)
for _, name in ipairs({ 'Lockpick', 'Probe', 'Repair', 'Light' }) do
    if types[name] then OWN_WEAR_TYPES[types[name]] = name end
end
local function itemState(item)
    local st = { n = item.count or 1 }
    local ok, d = pcall(function() return types.Item.itemData(item) end)
    if not ok or d == nil then return st end
    local okc, c = pcall(function() return d.condition end)
    if okc and type(c) == 'number' then st.condition = c end
    local oke, e = pcall(function() return d.enchantmentCharge end)
    if oke and type(e) == 'number' then st.charge = e end
    local oks, sl = pcall(function() return d.soul end)
    if oks and type(sl) == 'string' and sl ~= '' then st.soul = sl end
    local okt, t = pcall(function() return item.type end)
    if okt and t ~= nil and OWN_WEAR_TYPES[t] then
        st.own = true
        st.t = OWN_WEAR_TYPES[t]
    end
    return st
end

-- BOUND ITEMS ARE NOT POSSESSIONS. A Bound Dagger exists for the spell's duration and the
-- engine takes it back; the doc recorded it like any dagger, so a relog inside the window
-- granted a permanent one. The engine names every bound record in a GMST; skip those.
local function isBoundRecord(id) return shared.isBoundRecord(core, id) end

local function snapInventory()
    local counts, order = {}, {}
    -- ADDITIVE, and deliberately so. `items` keeps its exact existing shape and arithmetic,
    -- because the restore grants the SHORTFALL between what the doc records and what
    -- countOf() finds -- change how entries aggregate and that subtraction starts duplicating
    -- or destroying real items, which is the worst failure this project has. States travel
    -- ALONGSIDE, keyed by record and positional within it, and are applied best-effort after
    -- the grant. Getting the states wrong costs fidelity; it cannot cost items.
    local states = {}
    for _, item in ipairs(Actor.inventory(self):getAll()) do
        if not isBoundRecord(item.recordId) then
            if not counts[item.recordId] then
                order[#order + 1] = item.recordId
            end
            counts[item.recordId] = (counts[item.recordId] or 0) + item.count
            local bucket = states[item.recordId]
            if not bucket then bucket = {}; states[item.recordId] = bucket end
            bucket[#bucket + 1] = itemState(item)
        end
    end
    local items = {}
    for _, id in ipairs(order) do
        items[#items + 1] = { id = id, n = counts[id] }
        if #items >= INVENTORY_CAP then break end
    end
    return { items = items, itemStates = states }
end

-- Stable stringify for change detection (json.encode key order is pairs-order, so sort).
local function fingerprint(v)
    if type(v) ~= 'table' then return tostring(v) end
    local keys = {}
    for k in pairs(v) do keys[#keys + 1] = tostring(k) end
    table.sort(keys)
    local parts = {}
    for _, k in ipairs(keys) do
        local raw = v[k]
        if raw == nil then raw = v[tonumber(k)] end
        parts[#parts + 1] = k .. '=' .. fingerprint(raw)
    end
    return '{' .. table.concat(parts, ',') .. '}'
end

-- What PlayerLevel declares besides the level: changes whenever a skill increase is counted.
local function levelExtraFingerprint(prog)
    if prog.progress == nil and next(prog.skillProgress or {}) == nil then return nil end
    return fingerprint({ p = prog.progress, a = prog.attributeIncreases, s = prog.specializationIncreases,
        k = prog.skillProgress })
end

-- TALKED-TO (backlog 230). TalkedToPc is a flag on each NPC's CreatureStats, per engine, and
-- nothing in multiplayer saves it: every NPC greeted a returning character as a stranger.
-- Read off the actors around us (a conversation happens within reach), sent as it is learned,
-- persisted on the doc, and put back on every NPC we meet again after a relog.
-- OT3-278: a one-shot goes through the global script's outbox (held until the server
-- acknowledges it, replayed after a reconnect); this script's own copy could not be ordered.
local function oneShot(name, body)
    core.sendGlobalEvent('mpOutbox', { name = name, body = body })
end
local talkedTo = {} -- obj.id -> true (own doc's set; the record seeds it)
local usedBooks = {} -- book record id -> true, already on the server's doc
-- Finding 2272: obj.id -> true: the server refused their line as said too early, so it was no first talk. The engine's flag goes
-- when we stand near them (now, or when we meet them again); kept over a dropped line, as the engine keeps the flag.
identity.notCounted = {}
local function talkedToTick()
    local fresh = {}
    for _, obj in ipairs(require('openmw.nearby').actors) do
        if obj.contentFile and obj.id ~= self.id then
            local ok, said = pcall(mp.talkedTo, obj)
            if ok and identity.notCounted[obj.id] then
                -- The flag goes a moment after we ask: until it is seen gone, "talked to" is still the refused talk.
                if said then pcall(mp.setTalkedTo, obj, false) else identity.notCounted[obj.id] = nil end
            elseif ok and said and not talkedTo[obj.id] then
                talkedTo[obj.id] = true
                fresh[#fresh + 1] = { ref = obj }
            elseif ok and not said and talkedTo[obj.id] then
                pcall(mp.setTalkedTo, obj)
            end
        end
    end
    if #fresh > 0 then oneShot('PlayerTalkedTo', { list = fresh }) end
end
-- OT3-505: STOLEN STATUS. The engine's stolen-items registry (item id -> owner -> count) is
-- what makes an owner recognise their goods (barter, the guards' confiscation). Only a save
-- game carried it, so a relog cleaned every stolen item. Reported whole on change
-- (PlayerStolen, with the progression diff), handed back in the join record, replaced by a
-- trade (TradeApply.stolen). Nothing happens on an engine without the bindings.
local STOLEN_MAX = 256
local stolenTold = nil -- the list both sides last agreed on (sent, or written from the server)
-- Finding 1536: past STOLEN_MAX, what is still in the pack comes first. The engine keeps a mark for good, sold or not, and
-- lists them by name: a long career's old marks pushed out the goods in the bag, which a guard then took for nothing
-- (the server files in the evidence chest only what the list names).
function identity.stolenList(raw)
    local out = {}
    if type(raw) ~= 'table' then return out end
    local function take(want)
        for _, e in ipairs(raw) do
            if #out >= STOLEN_MAX then break end
            if type(e) == 'table' and type(e.item) == 'string' and e.item ~= '' and type(e.owner) == 'string'
                and e.owner ~= '' and type(e.count) == 'number' and e.count >= 1 and (want == nil or want(e.item)) then
                out[#out + 1] = { item = e.item, owner = e.owner, faction = e.faction == true, count = math.floor(e.count) }
            end
        end
    end
    if #raw <= STOLEN_MAX then take(nil); return out end
    local inPack = {}
    pcall(function()
        for _, item in ipairs(types.Actor.inventory(self):getAll()) do inPack[string.lower(tostring(item.recordId))] = true end
    end)
    take(function(id) return inPack[string.lower(id)] == true end)
    take(function(id) return inPack[string.lower(id)] ~= true end)
    return out
end
function identity.stolenFp(list)
    local parts = {}
    for i, e in ipairs(list) do
        parts[i] = e.item .. '|' .. e.owner .. '|' .. (e.faction and 'f' or 'n') .. '|' .. guard.int(e.count)
    end
    table.sort(parts)
    return table.concat(parts, ';')
end
-- The server's list onto the engine (the whole registry is replaced). True when written.
function identity.applyStolen(raw)
    if not mp.setStolenItems then return false end
    local list = identity.stolenList(raw)
    if not pcall(mp.setStolenItems, list) then return false end
    last.stolen = identity.stolenFp(list)
    stolenTold = list
    return true
end
local function stolenKey(e)
    return string.lower(e.item) .. '|' .. string.lower(e.owner) .. '|' .. (e.faction and 'f' or 'n')
end
-- `list` with the marks of `delta` (key -> { e = entry, n = change }) added or taken off.
local function stolenWith(list, delta)
    local out, seen = {}, {}
    for _, e in ipairs(list) do
        local d = delta[stolenKey(e)]
        seen[stolenKey(e)] = true
        local n = e.count + (d and d.n or 0)
        if n >= 1 then out[#out + 1] = { item = e.item, owner = e.owner, faction = e.faction, count = n } end
    end
    for k, d in pairs(delta) do
        if not seen[k] and d.n >= 1 and #out < STOLEN_MAX then
            out[#out + 1] = { item = d.e.item, owner = d.e.owner, faction = d.e.faction, count = d.n }
        end
    end
    return out
end
-- Finding 1302: the server moved some of our marks with the goods (a trade, a letter, a friend
-- picked up what we dropped) and sends the whole list. It does not know yet what we stole, or
-- what a guard took, since our last report (a 1 s poll): that change is kept on top of it and
-- reported with the next poll.
function identity.moveStolen(raw)
    if not (mp.getStolenItems and mp.setStolenItems) then return false end
    local ok, now = pcall(mp.getStolenItems)
    if not ok or type(now) ~= 'table' or not stolenTold then return identity.applyStolen(raw) end
    local delta, any = {}, false
    for _, e in ipairs(identity.stolenList(now)) do delta[stolenKey(e)] = { e = e, n = e.count } end
    for _, e in ipairs(stolenTold) do
        local d = delta[stolenKey(e)]
        if d then d.n = d.n - e.count else delta[stolenKey(e)] = { e = e, n = -e.count } end
    end
    for _, d in pairs(delta) do if d.n ~= 0 then any = true end end
    if not identity.applyStolen(raw) then return false end
    if any then pcall(mp.setStolenItems, stolenWith(stolenTold, delta)) end
    return true
end
-- Finding 1301: the server refused a take (somebody was first, a quest item once per character) and
-- the item left the pack again; the engine marked it stolen when we took it. The mark goes too, or
-- the next honest copy of it is seized at an arrest and refused by its merchant.
function identity.unmarkStolen(data)
    if not (mp.getStolenItems and mp.setStolenItems) then return false end
    if type(data) ~= 'table' or type(data.item) ~= 'string' or type(data.owner) ~= 'string'
        or type(data.n) ~= 'number' then return false end
    local ok, now = pcall(mp.getStolenItems)
    if not ok or type(now) ~= 'table' then return false end
    local e = { item = data.item, owner = data.owner, faction = data.faction == true }
    return (pcall(mp.setStolenItems, stolenWith(identity.stolenList(now), { [stolenKey(e)] = { e = e, n = -data.n } })))
end
-- The engine's list to the server, when it changed. True when sent.
function identity.reportStolen()
    if not mp.getStolenItems then return false end
    local ok, raw = pcall(mp.getStolenItems)
    if not ok or type(raw) ~= 'table' then return false end
    local list = identity.stolenList(raw)
    local fp = identity.stolenFp(list)
    if fp == last.stolen then return false end
    last.stolen = fp
    stolenTold = list
    mp.sendEvent('PlayerStolen', { list = list })
    return true
end

-- The doc's set at join (SelfTalkedTo): keyed by object id, re-applied as they come near.
function identity.applyTalkedTo(list)
    for _, e in ipairs(type(list) == 'table' and list or {}) do
        local okId, id = pcall(function() return e.ref and e.ref.id end)
        if okId and id then talkedTo[id], identity.notCounted[id] = true, nil end
    end
end
function identity.talkNotCounted(list)
    for _, e in ipairs(type(list) == 'table' and list or {}) do
        local okId, id = pcall(function() return e.ref and e.ref.id end)
        if okId and id then talkedTo[id], identity.notCounted[id] = nil, true end
    end
end

-- --- broadcast tick ----------------------------------------------------------------------

-- `sender` overrides the default direct send: M7 routes PlayerEquipment through the global
-- script so player-made record ids can be mapped to their server recordNetId first (the
-- registry is global-only — world.createRecord is).
local function diffSend(kind, eventName, snapFn, now, sender)
    if now < nextAt[kind] then return end
    nextAt[kind] = shared.nextBeat(now, BEAT[kind])
    local snap = snapFn()
    local fp = fingerprint(snap)
    if fp ~= last[kind] then
        (sender or mp.sendEvent)(eventName, snap)
        -- OT3-278: remembered AFTER the send: a send that threw is tried again next interval,
        -- where remembering it first meant that change was never sent at all.
        last[kind] = fp
        return snap
    end
end

-- OT3-278: each section runs isolated (guard.step, '[mp] onUpdate tick identity.<section> failed'):
-- a throw in the appearance or inventory diff used to skip everything after it in the tick.
function identity.tick(now)
    local step = guard.step
    if restoring then return end
    if pendingWolfBar then
        -- OT3-899: the transformation queued by applyPhase2 has run (a frame has passed): the
        -- saved bar goes back on the wolf's maximum, before the diff below can declare the
        -- refill.
        local bar = pendingWolfBar
        pendingWolfBar = nil
        pcall(function()
            local hp = Actor.stats.dynamic.health(self)
            hp.current = math.max(1, shared.barOnBody(Actor, self, 'health', math.min(bar.c, hp.base), hp.base))
        end)
    end

    step('identity.appearance', function()
        -- OT3-987: a welcome with a record: the look goes out once that record is applied.
        if not recordTaken and recordPending() then
            lookHeldSince = lookHeldSince or now
            if now - lookHeldSince < APPEARANCE_HOLD_S then return end
            if not lookHoldSaid then
                lookHoldSaid = true
                print(string.format('[mp] appearance: the welcome\'s record was not applied in %s s; sending the look as it is', tostring(APPEARANCE_HOLD_S)))
            end
        end
        -- Finding 2532: a change of form and its health maximum (identity.dynamic, below) go out in one frame. The look has a beat of
        -- a second: a page closed in between left one without the other, and the next login halved or doubled the health.
        if now >= nextAt.dynamic then
            local okW, wolf = pcall(NPC.isWerewolf, self)
            if okW then
                if identity.form ~= nil and identity.form ~= wolf then nextAt.appearance = 0 end
                identity.form = wolf
            end
        end
        local app = diffSend('appearance', 'PlayerAppearance', snapAppearance, now)
        if app then
            -- A NEW LOOK REBUILDS THE AVATAR (global.lua MP_PlayerAppearance: destroy-and-respawn
            -- on these same keys), and the new body carries none of our temporary effects -- a
            -- Levitate running at the time dropped us out of the sky. Same cure as a peer
            -- restart: re-send the active set, which goes out after this appearance.
            local look = {}
            for i, k in ipairs({ 'race', 'head', 'hair', 'isMale', 'class', 'birthsign', 'name' }) do look[i] = tostring(app[k]) end
            look = table.concat(look, '|')
            if look ~= lastLook then
                lastLook = look
                identity.resyncActive()
            end
        end
    end)
    step('identity.equipment', function()
        local eq = diffSend('equipment', 'PlayerEquipment', snapEquipment, now, function(_, snap)
            core.sendGlobalEvent('mpEquipmentOut', snap)
        end)
        if eq then
            local ids = {}
            for _, id in pairs(eq.slots) do ids[#ids + 1] = id end
            table.sort(ids)
            mp.set('equippedIds', table.concat(ids, ','))
        end
    end)

    step('identity.death', function()
        -- OT3-1063 (finding 403): THE BOOT TEMPLATE'S DEATH IS NOBODY'S, like its bars (identity.dynamic).
        -- Until the record lands this body is the template standing at the default start; a
        -- death there (the 0,0 world let loose) went out as the character's PlayerDeath, which the
        -- server refused as death_unconfirmed (an anomaly against an honest player) and answered
        -- with a stand-up. wasDead stays as it was, so a body still dead once the record is
        -- applied (a death lost across a reconnect) sends its edge then.
        if not baselineReady then return end
        local dead = Actor.isDead(self)
        if dead and not wasDead then
            -- Death edge: dynamic snapshot NOW (hp 0) + PlayerDeath, ahead of any timer.
            last.dynamic = fingerprint(snapDynamic())
            identity.newLife() -- finding 2601: what the living one had still to say
            mp.sendEvent('PlayerStatsDynamic', snapDynamic())
            deathN = deathN + 1
            oneShot('PlayerDeath', { n = deathN })
            -- The dead do not talk (backlog 33): close a conversation the killer interrupted,
            -- which also lets go of the DialogueLock this client holds; the server drops it on
            -- PlayerDeath too, so a corpse never keeps an NPC refused to everyone else.
            pcall(shared.closeConversation, I.UI) -- finding 243: and a service window over it
        end
        -- ...AND AGAIN EVERY 5 s WHILE DEAD. The edge fired once; a death the server refused or lost
        -- (a heal racing it, a reconnect) left the player a corpse for good (s22 #172: hp 0 for five
        -- minutes, never respawned). The respawn answers either message; alive, nothing is resent.
        if dead and wasDead and now - (deathSentAt or 0) >= 5 then
            mp.sendEvent('PlayerDeath', { n = deathN })
            deathSentAt = now
        end
        if dead and not wasDead then deathSentAt = now end
        wasDead = dead
        -- Finding 063: hold the base declarations while dead and for a few frames after.
        if dead then progressionHold = ABILITY_SETTLE_TICKS
        elseif progressionHold > 0 then progressionHold = progressionHold - 1 end
    end)

    step('identity.scriptLossWatch', function() identity.scriptLossWatch() end) -- OT3-622
    step('identity.fallWatch', function()
        identity.fallWatch()
    end)
    step('identity.trackLocalChange', function()
        trackLocalChange()
    end)
    step('identity.dynamic', function()
        if now >= nextAt.dynamic then
            nextAt.dynamic = now + INTERVALS.dynamic
            local dyn = snapDynamic()
            mp.set('hp', tostring(dyn.hp.c)) -- mirror unconditionally (diff may be seeded)
            -- Finding 2670: another health maximum is a level gained: the level and its attributes go in this frame too (below), not up to a
            -- second later. A page closed in between came back with the health of the level and without the level.
            if baselineReady and identity.maxSeen ~= dyn.hp.b then
                if identity.maxSeen then nextAt.progression = 0 end
                identity.maxSeen = dyn.hp.b
            end
            if not baselineReady then
                -- THE BOOT TEMPLATE'S BARS ARE NOBODY'S. Until the rejoin record lands (or chargen
                -- ends) this engine is the raw template, and its maximums went out as the
                -- character's: prod "Control", an Orc due 57 health, was saved at 35/35 and
                -- magicka 30/50 by the seconds between Joined and MP_ApplyRecord. Progression has
                -- waited behind this gate since backlog 404; the bars now do too.
                for _, t in pairs(tracked) do t.delta = 0 end
                fall.owed = 0
                fall.kd = false
                identity.dropScriptLoss() -- OT3-622: the template's bars are nobody's
            elseif peerBarsAt and now - peerBarsAt < PEER_RULES_S and not wasDead then -- OT3-278: = this tick's `dead` (the death step set it)
                -- THE PEER RULES OUR BARS: send only what we changed, on top of what the peer
                -- last said -- never a bar we merely echo from its report. An echoed report the
                -- peer has since overtaken (a bite landed, a spend applied) would be taken as a
                -- fresh claim: the bite undone, the cast refilled (s113).
                local claim, any = {}, false
                for k, t in pairs(tracked) do
                    -- A changed MAXIMUM is a claim too (a level-up, endurance, intelligence): the
                    -- base is ours to say, and the avatar must get it or the new maximum exists
                    -- on no body that fights.
                    -- A BASE CLAIM IS NEVER LOST (s138 on 1d545cd5: "A's max rose" timed out with no
                    -- refusal). Two ways it was: (1) the maximum moved before the first tick under the
                    -- peer's rule, when nothing had been said yet (baseSaid nil), so the change was
                    -- recorded as said and never sent -- a streamed bot at 1 fps takes its first
                    -- SelfStats and the sethpbase in frames before this 0.25 s step; (2) the claim went
                    -- out in the gap where our 5 s peer clock still ran and the server's had lapsed
                    -- (a peer stall), and a partial claim there is dropped quietly (playerstate.ts
                    -- OT3-685). The avatar's own maximum (the peer's report) is the yardstick: nothing
                    -- said yet compares against it, and while it still differs a few seconds after a
                    -- claim the claim is said again -- spaced past the server's 10 s base-step window,
                    -- a few times at most, so a refused step is not repeated forever.
                    local said = t.baseSaid or t.peerB
                    local baseMoved = said ~= nil and math.abs(dyn[k].b - said) > 0.5
                    if baseMoved then
                        t.baseClaimAt, t.baseRetries = now, 0
                    elseif t.peerB ~= nil and math.abs(dyn[k].b - t.peerB) > 0.5 and t.baseClaimAt ~= nil
                        and now - t.baseClaimAt >= BASE_RECLAIM_S and (t.baseRetries or 0) < BASE_RECLAIM_MAX then
                        baseMoved = true
                        t.baseClaimAt, t.baseRetries = now, (t.baseRetries or 0) + 1
                    end
                    local say = sayNow(t, now) -- finding 2930
                    if t.peer == nil then t.delta, t.owedAt = 0, nil
                    elseif say or baseMoved then
                        -- THE GAIN RIDES ALONG AS `d` (backlog 461). `c` is `last report + gain`,
                        -- and the last report is stale for a round trip after every raise the
                        -- server applies: each claim in that window was BELOW the doc, ignored
                        -- as an echo, and its gain was zeroed here -- a 10x5 restore reached the
                        -- avatar as +6..+10 of 50 (s165). The server adds `d` to what it holds.
                        local c = math.min(dyn[k].b, math.floor(math.max(0, t.peer + t.delta) + 0.5))
                        local d = takeOwed(t)
                        claim[k] = { c = c, b = dyn[k].b, d = d }
                        any = true
                        if d ~= 0 then -- finding 1924: on its way
                            t.own = t.own or {}
                            t.own[#t.own + 1] = { n = d, at = core.getRealTime() }
                        end
                    end
                    t.baseSaid = dyn[k].b
                end
                if fall.owed > 0.5 or fall.kd then
                    -- `fall` is a LOSS: the server only ever subtracts it (and only under the WoW
                    -- model), so a modified client can hurt nobody but itself with it. `kd`: the
                    -- fall knocked us down, so the avatar lies down too.
                    claim.hp = claim.hp or { c = math.floor((tracked.hp.peer or dyn.hp.c) + 0.5), b = dyn.hp.b }
                    if fall.owed > 0.5 then claim.hp.fall = math.floor(fall.owed * 10 + 0.5) / 10 end
                    if fall.kd then claim.hp.kd = true end
                    any = true
                end
                fall.owed = 0
                fall.kd = false
                if identity.claimScriptLoss(claim, function(k) return tracked[k].peer end, dyn, now) then any = true end -- OT3-622
                if any then
                    claim.n = identity.noteClaim({ hp = claim.hp and claim.hp.d, mp = claim.mp and claim.mp.d, ft = claim.ft and claim.ft.d })
                    mp.sendEvent('PlayerStatsDynamic', claim)
                    if claim.hp then mp.set('hpClaim', guard.int(claim.hp.c) .. '+' .. tostring(claim.hp.d)) end
                end
                last.dynamic = nil -- the next full snapshot (peer gone) must send unconditionally
            else
                -- OUR OWN BARS RULE (no fresh report) -- but the server may still be inside its
                -- own freshness window, in which case it reads this snapshot as a claim, and a
                -- gain zeroed here without being said was a heal that reached nobody (s150: the
                -- rest's +24 in a frame the peer's word had gone stale). Say it, then zero it.
                fall.owed = 0 -- our own bars rule: the drop is already in dyn.hp
                fall.kd = false
                -- OT3-622: a withheld script loss is ours to apply now (dead: nothing left to take).
                if wasDead then identity.dropScriptLoss() else identity.applyScriptLossLocally() end
                local fp = fingerprint(dyn) -- of the bars alone: a gain is not a change to re-send
                local anyGain = false
                for k, t in pairs(tracked) do
                    if math.abs(t.delta) > 0.5 then
                        dyn[k].d = math.floor(t.delta * 10 + 0.5) / 10
                        anyGain = true
                    end
                    t.delta, t.owedAt = 0, nil -- (less than that is in the bar this says)
                end
                if fp ~= last.dynamic or anyGain then
                    last.dynamic = fp
                    dyn.n = identity.noteClaim({ hp = dyn.hp.d, mp = dyn.mp.d, ft = dyn.ft.d })
                    mp.sendEvent('PlayerStatsDynamic', dyn)
                    if dyn.hp.d then mp.set('hpClaim', guard.int(dyn.hp.c) .. '+' .. tostring(dyn.hp.d)) end
                end
            end
        end
    end)

    step('identity.progression', function()
        if baselineReady then takeRaises() end
        if baselineReady and now >= nextAt.progression then
            nextAt.acquire = 0 -- finding 1899: the pack is looked at in this frame too (below): a trained skill and its price go together
            identity.progressionTick(now)
        end
    end)

    identity.packTick(now)
    identity.effectsTick(now)
end

-- The numbers, the level, the books and the spells: each only when it is another than last time.
function identity.progressionTick(now)
    nextAt.progression = shared.nextBeat(now, 'numbers')
    if bodyUntil == 0 then bodyUntil = now + 1 end
    if bodyUntil and now < bodyUntil then nextAt.progression = now + 0.1 else bodyUntil = nil end -- finding 987
    talkedToTick()
    local prog = snapProgression()
    -- Finding 063: a corpse's base is missing its abilities' share; never declared.
    local held = progressionHold > 0 or Actor.isDead(self)
    -- Server contract (playerstate.ts parseNumberMap): the body IS the flat map.
    local fp = fingerprint(prog.attributes)
    if fp ~= last.progression and not held then
        last.progression = fp
        mp.sendEvent('PlayerAttributes', prog.attributes)
    end
    local sfp = fingerprint(prog.skills)
    if sfp ~= last.skills and not held then
        last.skills = sfp
        mp.sendEvent('PlayerSkills', prog.skills)
    end
    -- OT3-278 (state F6): the selection, through global for the record registry.
    identity.selectionTick()
    identity.reportUi() -- OT3-469
    local lfp = levelExtraFingerprint(prog)
    if prog.level ~= last.level or prog.reputation ~= last.reputation or lfp ~= last.levelExtra then
        last.level = prog.level
        last.reputation = prog.reputation
        last.levelExtra = lfp
        mp.sendEvent('PlayerLevel', { level = prog.level, reputation = prog.reputation,
            progress = prog.progress, attributeIncreases = prog.attributeIncreases,
            specializationIncreases = prog.specializationIncreases, skillProgress = prog.skillProgress })
    end
    -- The mark, when the engine can read one; only a SET mark is sent (nothing clears one).
    if prog.mark then
        local mfp = fingerprint(prog.mark)
        if mfp ~= last.mark then
            last.mark = mfp
            mp.sendEvent('PlayerMark', prog.mark)
        end
    end
    identity.reportBooks() -- Skill books read (OT3-16)
    identity.reportPowers() -- OT3-1596 (finding 132)
    if not held then identity.corprusTick() end -- OT3-1598 (finding 134); finding 1782: with the harm above, or not at all
    identity.reportStolen() -- OT3-505
    -- Spellbook add/remove diff on the same 1 s cadence.
    identity.spellbookTick()
end

-- Finding 2023: THE PACK THAT WAS DECLARED IS NOT WRITTEN OUT TO SEE THAT IT IS THE SAME. Every 2 s the whole pack became
-- tables and one long sorted text (300 stacks: 6 ms on a fast machine, natively), nearly always the text of 2 s before. So the
-- things it is made of are compared first, stack by stack, without making anything. True: every stack reads as at the last
-- look. `whole`: this look got through; `fp`: the text those readings gave (last.inventory at that time).
identity.packSeen = { n = 0 }
-- OT3-3590: one number for the whole pack (mp.packWatch): which stacks and how many of each, with `states` their
-- condition, charge and soul too. nil: an engine without it, or no answer; then the pack itself is looked through.
function identity.packStamp(states)
    if not mp.packWatch then return nil end
    local ok, stamp = pcall(mp.packWatch, self.object, states)
    return ok and stamp or nil
end
function identity.packLook(seen)
    local stamp = identity.packStamp(true)
    if stamp and stamp == seen.stamp and seen.whole then return true end
    seen.stamp = stamp
    local at, same = 0, true
    seen.whole = pcall(function()
        local read = types.Item.itemData
        for _, item in ipairs(Actor.inventory(self):getAll()) do
            local d = read(item)
            local id, n = item.recordId, item.count
            local c, e, soul = d and d.condition or false, d and d.enchantmentCharge or false, d and d.soul or false
            if seen[at + 1] ~= id or seen[at + 2] ~= n or seen[at + 3] ~= c or seen[at + 4] ~= e or seen[at + 5] ~= soul then
                same = false
                seen[at + 1], seen[at + 2], seen[at + 3], seen[at + 4], seen[at + 5] = id, n, c, e, soul
            end
            at = at + 5
        end
    end)
    if seen.n ~= at then same = false; for i = at + 1, seen.n do seen[i] = nil end end
    seen.n = at
    return same and seen.whole
end

-- Finding 2671: THE WHOLE PACK GOES OUT AT EACH USE, twice a second at most, and it is about 100 bytes a stack. The server cuts the
-- line of whoever sends more than 64 KB a second for long: with 500 stacks that was ten seconds of mixing potions, or of emptying the
-- pack into a chest piece by piece. So what the declarations weigh is counted. Up to PACK_AT_ONCE they go as they come, past that
-- as fast as PACK_PER_S allows; what waits is said by the next one, which is always the whole pack. The rest of the line is left to everything else.
local PACK_AT_ONCE, PACK_PER_S = 160000, 40000
function identity.packSaid(now, snap)
    local weight = 0
    for _, e in ipairs(snap.items) do weight = weight + 45 + #e.id end
    for id, bucket in pairs(snap.itemStates) do
        weight = weight + 5 + #id
        for _, st in ipairs(bucket) do weight = weight + 11; for k in pairs(st) do weight = weight + 10 + #k end end
    end
    local s = identity.packLoad
    identity.packLoad = { at = now, weight = weight, left = weight + (s and math.max(0, s.left - PACK_PER_S * math.max(0, now - s.at)) or 0) }
end
--- When the next declaration has room; 0 = now. One that is heavier than all the room waits until it has the room to itself.
function identity.packRoomAt(now)
    local s = identity.packLoad
    if not s or now < s.at then return 0 end
    local over = s.left - math.max(0, PACK_AT_ONCE - s.weight)
    local at = s.at + over / PACK_PER_S
    return over > 0 and at > now and at or 0
end

-- The rest of identity.tick, in its order. Three functions, since a function may use 60 of this file's locals
-- (LuaJIT, the sim peer) and the one used 59: a step added to it with one local more and the file does not load.
function identity.packTick(now)
    local step = guard.step
    -- Report COUNT INCREASES as they happen. Only increases: a decrease is a drop, a sale or a
    -- use, and the server learns about those from the snapshot — this exists solely to stop the
    -- server's picture being stale in the direction that matters for conservation.
    -- BEFORE the declaration, and whenever it is due. The server clears its credit ledger on
    -- each declaration (playerstate.ts handleInventory) and folds what is left into the doc at
    -- logout. A credit sent AFTER a declaration that already counted the item survived that
    -- clear and was granted a second time on relog: under load both passes land in one frame
    -- and this one ran second (s153 #175: 2 of mp_armor_1); unloaded, the 2 s declaration
    -- could see a gain the 0.25 s pass had not reported yet.
    step('identity.inventory', function()
        if baselineReady and (now >= nextAt.acquire or now >= nextAt.inventory) then
            nextAt.acquire = now + ACQUIRE_INTERVAL
            -- OT3-3590: the pack of the last pass, stack for stack, and no fall held over from it (`dipped`): that pass
            -- left the baseline at these very counts, so this one could credit nothing and see no use.
            local stamp = identity.packStamp(false)
            if stamp and stamp == last.packStamp and last.acquired ~= nil and next(last.dipped or {}) == nil then return end
            local counts = {}
            for _, item in ipairs(Actor.inventory(self):getAll()) do
                -- OT3-629: a conjured bound item is not an acquisition either (snapInventory):
                -- the server folds unspent credits into the doc at logout.
                if not isBoundRecord(item.recordId) then
                    counts[item.recordId] = (counts[item.recordId] or 0) + item.count
                    if usedKind[item.recordId] == nil then usedKind[item.recordId] = isUsedKind(item) end
                end
            end
            -- The FIRST pass only seeds the baseline. Reporting everything a character already owns
            -- as freshly acquired would credit their whole inventory twice over — once here and
            -- again in the snapshot — and on a rejoin-restore that is the entire restored doc.
            if last.acquired ~= nil then
                -- OT3-666: a credited item already leaving again, before any declaration held it.
                -- (OT3-726: a fall the last pass saw is held in the baseline one more pass; it
                -- was acted on then, so here only a further fall counts.)
                local seen = last.dipped or {}
                for id in pairs(creditedUndeclared) do
                    if (counts[id] or 0) < (seen[id] or last.acquired[id] or 0) then declareNow = true end
                end
                -- OT3-669: a used-up kind went down (drunk, read, eaten, broken): declare it now.
                -- OT3-1063 (finding 090): and ANY record that went down with the dialogue window
                -- open. A player cannot drop or sell in dialogue, so a fall there is a topic's
                -- RemoveItem: a quest item handed in (Hasphat's Dwemer puzzle box, a delivery, a
                -- ring returned). Its reward (AddItem, gold) is an acquisition and goes out at once,
                -- the stage within the second, but the hand-in waited for the 2 s beat: a reload
                -- in between kept the item AND the reward, and the quest-giver no longer asks for it.
                local talking = false
                pcall(function() talking = I.UI.getMode() == 'Dialogue' end)
                for id, before in pairs(last.acquired) do
                    if (usedKind[id] or talking) and (counts[id] or 0) < (seen[id] or before) then
                        usedNow = true
                        if id == 'gold_001' then identity.bodyNow() end -- finding 738: the paid skill lands a frame later
                    end
                end
                for id, n in pairs(counts) do
                    local before = last.acquired[id] or 0
                    if n > before then
                        creditedUndeclared[id] = true -- OT3-666
                        -- Through global for the record registry, like the inventory itself: sent
                        -- raw, a just-made item's LOCAL id sat in the server's credit ledger beside the
                        -- declaration's net id, was folded into the doc at logout, and the relog
                        -- granted it twice (s153 #148/#154).
                        core.sendGlobalEvent('mpItemAcquiredOut', { id = id, n = n - before })
                    end
                end
                -- OT3-726: A FALL LOWERS THE BASELINE ONLY ONCE A SECOND PASS STILL SEES IT. This
                -- pass runs in onFrame, which the engine calls BEFORE it applies the frame's
                -- delayed actions (luamanagerimp.cpp synchronizedUpdate). An item-state restore
                -- (reconcile.applyItemStates: a trade's `states`, the rejoin restore,
                -- MP_SelfItemStates) splits a stack: split() lowers the stack at once, the
                -- piece's moveInto lands after this pass. Taken as the baseline, that one-frame
                -- dip made the next pass report the piece coming back as an ACQUISITION, which no
                -- server credit covered: the server folded it into the record at the next trade or
                -- logout and the relog granted it (s461: 10 iron longswords stored, 8 held). A
                -- fall that is still there on the next pass is real and lowers the baseline then.
                -- Cost: a real fall and a real gain of one record inside one pass (0.25 s) credit
                -- only the net gain; the 2 s declaration still carries the count.
                -- OT3-879: A FALL THAT DEEPENS IS REAL ONLY DOWN TO THE SHALLOWER PASS. Two
                -- transients can follow each other on consecutive passes (a loaded client runs a
                -- pass every frame): a trade that gives and receives one record removes at once
                -- (remove() is immediate, the adds land in the delayed actions), and the next
                -- frame its `states` split the grown stack (selfStatesTick). s461 at 8f7a1778:
                -- B holds 4 daggers, gives 1 and gets 2 -- passes see 3, then 2 (the split piece
                -- of 3 in flight), then 5. Taking the deeper 2 as the baseline credited 3 for a
                -- trade the server had credited 2: one phantom dagger, folded into the record at
                -- the next trade (9 stored, 8 held). Now the baseline drops to the shallower of
                -- the two passes (3) and the deeper count is held one more pass, so a real fall
                -- still reaches the baseline once it stops moving.
                local dipped = {} -- recordId -> the count this pass saw, under the held baseline
                for id, before in pairs(last.acquired) do
                    local n = counts[id] or 0
                    local s = seen[id]
                    if n < before and (s == nil or n < s) then
                        dipped[id] = n
                        counts[id] = s or before
                    end
                end
                last.dipped = dipped
            end
            last.acquired, last.packStamp = counts, stamp
        end
    end)

    -- Through global for the record registry, like equipment and the spellbook: a brewed
    -- potion or a self-enchanted ring is a `Generated:` id that means nothing to the next
    -- engine, so an inventory sent raw came back on relog as nothing -- or as whatever
    -- record the new engine had minted under that number.
    step('identity.records', function()
        if baselineReady then
            -- OT3-666: a credit is outstanding: this declaration goes out even if the pack reads
            -- as last declared (the server's ledger is cleared by a declaration, nothing else).
            if declareNow then nextAt.inventory = 0 end
            -- Finding 1118: after a trade, a letter or a fare the server throws declarations away for 2.5 s
            -- (trade.ts ACK_GRACE_MS). What was used up in that time was marked as sent and never said again,
            -- so it was back at the next login: the pack is declared once more when it listens again.
            -- A server that numbers them (TradeApply.seq) takes a pack that says it has the newest one in it at once: said as soon
            -- as the things have landed (three looks and a quarter of a second), and with every pack from then on.
            local a = identity.applied
            if a and not a.whole then
                a.at, a.looks = a.at or now, (a.looks or 0) + 1
                if a.looks >= 3 and now - a.at >= 0.25 then a.whole, last.inventory, nextAt.inventory = true, nil, 0 end
            end
            if identity.redeclare == true then identity.redeclare = now + 3.5 end
            if identity.redeclare and now >= identity.redeclare then
                identity.redeclare, last.inventory, nextAt.inventory = nil, nil, 0
            end
            -- OT3-669: a use goes out at once, spaced by USED_MIN_GAP.
            local roomAt = identity.packRoomAt(now) -- finding 2671
            if usedNow and roomAt == 0 and (usedAt == nil or now - usedAt >= USED_MIN_GAP or now < usedAt) then
                nextAt.inventory = 0
                usedAt, usedNow = now, false
                -- Finding 092: a spellmaker's fee went out here while the spell it bought waited for
                -- the 1 s spellbook diff (and then its record's ack and one more diff): a reload in
                -- between kept the payment and lost the spell. The book goes out with the fee.
                -- Finding 738: and so does the skill a trainer was paid for.
                if last.skills and last.spells and not restoring then identity.progressionTick(now) end
            end
            if next(creditedUndeclared) ~= nil and now >= nextAt.inventory then last.inventory = nil end
            if now < nextAt.inventory then return end
            if roomAt > 0 then nextAt.inventory = roomAt; return end
            local seen = identity.packSeen
            if identity.packLook(seen) and last.inventory ~= nil and last.inventory == seen.fp then -- finding 2023
                nextAt.inventory = shared.nextBeat(now, 'pack')
                return
            end
            local whole = seen.whole
            seen.fp = nil
            diffSend('inventory', 'PlayerInventory', snapInventory, now, function(_, snap)
                -- OT3-278: the newest peer item-state update applied before this snapshot (player.lua
                -- MP_SelfItemStatesApplied). Outside the fingerprint: it is not a change to send.
                snap.statesSeen = identity.statesSeen
                snap.applies = identity.applied and identity.applied.whole and identity.applied.seq or nil -- finding 1118
                core.sendGlobalEvent('mpInventoryOut', snap)
                identity.packSaid(now, snap)
                creditedUndeclared, declareNow = {}, false -- OT3-666: sent; the credits are answered
                usedNow = false -- OT3-669: this declaration carries the use
            end)
            if whole then seen.fp = last.inventory end
        end
    end)

end

function identity.effectsTick(now)
    local step = guard.step
    -- Behind the baseline like the book and the inventory it is judged against (#359: an add
    -- needs a spell or item the server knows). Ungated, a chargen cast or Fargoth's ring used
    -- in the census office went out before either had been declared: refused as
    -- active_spell_unknown, and the diff cache said it was sent, so the avatar never got it.
    -- The first pass after the gate opens sends every running effect, after the book and the
    -- inventory of the same tick.
    -- OT3-278 (state F1): the persisted copy, at a low rate. An empty list is sent once, so a
    -- cure or an expiry clears the record too.
    -- The first save waits one interval: a restore's re-adds must be on the body before a
    -- snapshot of it can replace the record's copy.
    -- OT3-1063 finding 312: ...and AT ONCE (within ACTIVES_PROBE_S) when the SET changes, once the
    -- first scheduled save has gone. A Levitate cast and a logout or drop within the 10 s left the
    -- record without it while the saved pose was the mid-air one: the restore put the character
    -- in the sky with nothing holding it up, and the fall killed it (Water Breathing underwater:
    -- the same, drowning). Only the set (record ids and effects) triggers; `elapsed` alone waits.
    step('identity.activesSave', function()
        if baselineReady and nextAt.activesSave == 0 then nextAt.activesSave = now + INTERVALS.activesSave end
        local due = baselineReady and now >= nextAt.activesSave
        local probe = baselineReady and not due and last.activesFp ~= nil and now >= (nextAt.activesProbe or 0)
        if due or probe then
            local list = snapActivesForSave()
            if probe then nextAt.activesProbe = now + ACTIVES_PROBE_S end
            local fp = list and identity.activesSetFp(list) or nil
            if probe and (fp == nil or fp == last.activesFp) then return end
            nextAt.activesSave = now + INTERVALS.activesSave
            nextAt.activesProbe = now + ACTIVES_PROBE_S
            if list and (#list > 0 or last.activesSaved ~= 0 or probe) then
                core.sendGlobalEvent('mpActivesSaveOut', { list = list })
                last.activesSaved = #list
            end
            if fp then last.activesFp = fp end
        end
    end)

    step('identity.active', function()
        if baselineReady and now >= nextAt.active then
            nextAt.active = now + INTERVALS.active
            local active, cured, shown = snapActive()
            if active then
                local add, remove = {}, {}
                for _, c in ipairs(cured or {}) do remove[#remove + 1] = c end
                for key, sp in pairs(active) do
                    if not (last.active and last.active[key]) then
                        add[#add + 1] = { key = key, id = sp.id, effects = sp.effects, mags = sp.mags }
                    end
                end
                for key, sp in pairs(last.active or {}) do
                    if not active[key] then remove[#remove + 1] = { key = key, id = sp.id } end
                end
                -- OT3-834: credit a use no acquisition pass saw, BEFORE the add (same tick, same
                -- order through global: the server's source check then finds the credit).
                if activeSeeded and last.acquired ~= nil then
                    for key, sp in pairs(active) do
                        local id = sp.id
                        if not activeSeen[key] and type(id) == 'string' and not restoredIds[id]
                            and (last.acquired[id] or 0) == 0 and not creditedUndeclared[id] and isUsedUpRecord(id) then
                            core.sendGlobalEvent('mpItemAcquiredOut', { id = id, n = 1 })
                            creditedUndeclared[id], declareNow = true, true
                            print('[mp] active: ' .. id .. ' used before any acquisition pass saw it; credited and declared')
                        end
                    end
                end
                local seen = {}
                for key in pairs(active) do seen[key] = true end
                activeSeen, activeSeeded = seen, true
                if #add > 0 or #remove > 0 or #shown > 0 then
                    -- Through global for the record registry (toNet), like the spellbook.
                    core.sendGlobalEvent('mpActiveSpellsOut', { add = add, remove = remove, shown = #shown > 0 and shown or nil })
                end
                last.active = active
            end
        end
    end)

end

-- Rejoin: session ended -> everything must be re-sent on the next join (unless restored).
-- Called when chargen completes: global.lua sees chargenstate hit -1 and forwards it. The
-- restore path sets the same flag from applyPhase2. Idempotent.
function identity.markBaselineReady()
    -- Finding 2601: a new character owes nothing of whom this page played before. (Said on every connection, a returning one's right
    -- after the record, whose count of lives stands.)
    if not recordTaken then identity.newLife(0) end
    baselineReady = true
    mp.set('baselineReady', '1')
end

-- THE AVATAR WAS (RE)BUILT -- a peer restart, a body rebuild -- and knows none of our
-- temporary effects; our diff cache says they were sent, so it would never say them again.
-- Forget the active set: the next tick re-adds every running effect (adds are idempotent
-- by instance on the peer's side, which has none after a rebuild). Levitating players were
-- dragged out of the sky by the new body; chameleoned ones were seen.
function identity.resyncActive()
    last.active = nil
end

-- The server refused a declaration of this event name: drop the cache for that kind so the
-- next tick re-sends (it may pass then -- the doc it was judged against has moved on).
local KIND_OF_EVENT = { PlayerAppearance = 'appearance', PlayerEquipment = 'equipment', PlayerInventory = 'inventory',
    PlayerSpellbook = 'spells', PlayerAttributes = 'progression', PlayerSkills = 'skills', PlayerLevel = 'level',
    PlayerStatsDynamic = 'dynamic', PlayerMark = 'mark', PlayerActiveSpells = 'active', PlayerItemAcquired = 'acquired' }
-- Capped (backlog 336): a declaration the server will NEVER accept (a level jump, a record
-- kind it cannot register) re-sent every tick is an anomaly + warn per tick, forever. Three
-- retries per kind while the declared value stands still; a changed fingerprint resets it.
local MAX_FORGETS = 3
local forgets = {} -- kind -> { fp = fingerprint last forgotten, n = forgets of that fingerprint }
function identity.forgetDeclared(eventName)
    local kind = KIND_OF_EVENT[eventName]
    if not kind then return end
    local cur = last[kind]
    local fp = type(cur) == 'table' and fingerprint(cur) or cur
    local f = forgets[kind]
    if f and f.fp == fp then
        f.n = f.n + 1
    else
        f = { fp = fp, n = 1 }
        forgets[kind] = f
    end
    if f.n > MAX_FORGETS then return end
    last[kind] = nil
end

-- Finding 1118: a trade, a letter or a fare changed the pack. `seq`: which one of this session's it is (an older server does not say;
-- 0: stolen marks alone). The late declaration stays, for a server that did not take the early one.
function identity.packChanged(seq)
    if type(seq) == 'number' and seq > 0 then identity.applied = { seq = seq } end
    identity.redeclare = true
end

-- Finding 913: the server's id for something just made is here: the pack goes out in the next frame.
function identity.declarePackNow(held)
    last.inventory, forgets.inventory = nil, nil
    local s = held and identity.packLoad -- finding 2671: the one before was held back (worldmp.holdPack) and weighed nothing
    if s and not s.back then s.left, s.back = math.max(0, s.left - s.weight), true end
    nextAt.inventory = 0
end

-- Finding 1382: a quest line wrote a stage. What the same line gives (the gold of a reward is in no table of the server's)
-- is looked at in this frame, not up to a quarter of a second later: a page closed in between kept the stage alone.
-- Finding 2667: `took`, a script took something out of it. That is told at once with a window open or without: it is no drop and no put, which
-- have to wait for their own message (090).
function identity.lookAtPackNow(took)
    nextAt.acquire = 0
    if took then usedNow = true end
end

-- Spells whose add went out under a local id (global.lua mpSpellbookOut): diffed again next
-- tick, by which time the registry answers with the net id.
function identity.forgetSpells(ids)
    if not last.spells then return end
    for _, id in ipairs(ids or {}) do last.spells[id] = nil end
end

function identity.reset()
    if baselineReady then
        sheetOwn = progressionHold == 0 -- finding 556 (the hold: finding 063)
        extrasOwn = not identity.restoreOwed() -- finding 598: before the pending parts are forgotten below
        identity.formOwn = true -- finding 2531
        if not wasDead then identity.noteClaim({ hp = tracked.hp.delta, mp = tracked.mp.delta, ft = tracked.ft.delta }) end -- finding 2601: not said yet
    end
    last = {}
    forgets = {}
    for _, t in pairs(tracked) do t.peer = nil; t.prev = nil; t.delta = 0; t.baseSaid = nil; t.peerB = nil; t.baseClaimAt = nil; t.baseRetries = nil end
    peerBarsAt = nil
    identity.redeclare, identity.applied = nil, nil -- finding 1118
    identity.packLoad = nil -- finding 2671: a new line has all its room
    raises = {} -- finding 736
    identity.statesSeen = nil -- OT3-278: a new session's server counts its stamps from 0
    -- nil, NOT {}: the next pass must re-seed the baseline rather than treat the whole restored
    -- inventory as newly acquired.
    last.acquired = nil
    creditedUndeclared, declareNow = {}, false -- OT3-666
    usedNow, usedAt = false, nil -- OT3-669 (usedKind is content, kept)
    activeSeen, activeSeeded, restoredIds = {}, false, {} -- OT3-834
    nextAt = { appearance = 0, equipment = 0, dynamic = 0, progression = 0, inventory = 0, acquire = 0, active = 0, activesSave = 0 }
    wasDead = false
    progressionHold = 0 -- finding 063
    restoring = false
    recordTaken, lookHeldSince, lookHoldSaid = false, nil, false -- OT3-987: a new connection's record
    pendingPhase2 = nil
    pendingActives = nil -- OT3-613
    pendingWolfBar = nil -- OT3-899
    restoreCheck = nil -- OT3-820
    peerPending, peerCancel = {}, {} -- OT3-820: a new session's peer adds start from none
    identity.applyAbsorb({ lv = true }) -- finding 674: the peer owes a new session (a new id) no word of them
    talkedTo = {}
    -- SHUT THE GATE AGAIN. reset() runs every tick while we are not Joined -- a disconnect, a
    -- reconnect, a world hop -- and leaving baselineReady true across that reopens the exact
    -- hole it exists to close: the engine is the raw template again until the new world's
    -- record lands, and an open gate broadcasts that template over the real character. It is
    -- reopened by the same two events as the first time: applyPhase2 for a returning character,
    -- MP_ChargenDone for a brand new one.
    baselineReady = false
    mp.set('baselineReady', '0') -- the mirror must not keep saying 1 across a reset (it did)
end

-- --- rejoin restore ----------------------------------------------------------------------

local pendingEquipment = nil
local equipRetryUntil = 0
-- OT3-278 (state F6): the selected spell or enchanted item and the drawn stance. Client memory
-- only before (the single-player save holds them), so every login came back with nothing
-- selected and the weapon sheathed. Read at the progression cadence, sent on change; restored a
-- few seconds after phase 2, once the inventory and the equipment have landed.
local pendingSelection, selectionAt = nil, 0
local function snapSelection()
    local sel = {}
    pcall(function() local sp = Actor.getSelectedSpell(self); if sp then sel.spell = sp.id end end)
    pcall(function() local it = Actor.getSelectedEnchantedItem(self); if it then sel.item = it.recordId end end)
    pcall(function() local st = Actor.getStance(self); if type(st) == 'number' then sel.stance = st end end)
    return sel
end
identity._snapSelection = snapSelection -- test handle
identity._snapProgression = function() return snapProgression() end -- test handle (OT3-448)
function identity.selectionTick() -- the progression tick calls it (defined after it)
    if pendingSelection then return end
    local sel = snapSelection()
    local selFp = fingerprint(sel)
    if selFp ~= last.selection then
        last.selection = selFp
        core.sendGlobalEvent('mpSelectionOut', sel)
    end
end
local function applySelection(sel)
    if type(sel.spell) == 'string' then pcall(function() Actor.setSelectedSpell(self, sel.spell) end)
    elseif type(sel.item) == 'string' then
        pcall(function()
            for _, it in ipairs(Actor.inventory(self):getAll()) do
                if it.recordId == sel.item then Actor.setSelectedEnchantedItem(self, it); break end
            end
        end)
    end
    if type(sel.stance) == 'number' and sel.stance ~= 0 then pcall(function() Actor.setStance(self, sel.stance) end) end
end

-- OT3-469: QUICK KEYS AND MAP NOTES. Only a save game carried them (QuickKeysMenu,
-- CustomMarkerCollection) and MP uses none, so every login came back with empty quick keys and
-- no notes on the map. Read through mp.getQuickKeys / mp.getMapNotes at the progression cadence,
-- sent on change (quick keys through global, which maps a made item's or spell's id to its net
-- id like the selection), restored with the selection (mp.setQuickKeys / mp.setMapNotes) once
-- the inventory has landed. Nothing is read before that restore, so an empty engine never
-- overwrites the stored set. Nothing happens on an engine without the bindings.
local QUICK_KEYS, MAP_NOTES_MAX, CELL_LEN = 9, 768, 128
-- Finding 628: the engine's note box takes any length, and 256 bytes of each were kept. A note keeps
-- 1024 now, while all notes together are at most LONG bytes over that old 256 each: the whole list goes
-- out in one message on every change, and one over [limits] maxMsgBytes (256 KB) drops the socket.
-- playerstate.ts refuses a list over the same limits.
-- Finding 1959: 256 notes were kept, the 257th was gone at the next login. FREE of them have the old 256 bytes each; the rest
-- share what is LONG, and MAP_NOTES_MAX of them with the longest cell names still fit into one message.
local NOTE = { MAX = 1024, SHORT = 256, LONG = 32768, FREE = 256 }
local pendingUi = nil -- { keys=, notes= } from the record, applied with the selection
function identity.quickKeyList(raw)
    local out = {}
    if type(raw) ~= 'table' then return out end
    for i = 1, QUICK_KEYS do
        local e = raw[i]
        local t = type(e) == 'table' and tonumber(e.type) or nil
        if t and (t == 0 or t == 1 or t == 2) and type(e.id) == 'string' and e.id ~= '' and #e.id <= 128 then
            out[i] = { type = t, id = e.id }
        else
            out[i] = { type = 3 }
        end
    end
    return out
end
-- Finding 244: a note is cut at a UTF-8 character boundary. string.sub cut a byte count, so a
-- note in Cyrillic, Greek or with accents could end in half a character: the server stored a
-- U+FFFD there and every relog showed the note with a broken last character.
function identity.utf8Cut(s, n)
    if #s <= n then return s end
    local cut = n
    while cut > 0 do
        local b = s:byte(cut + 1)
        if not b or b < 0x80 or b >= 0xC0 then break end -- the next byte starts a character
        cut = cut - 1
    end
    return string.sub(s, 1, cut)
end
function identity.mapNoteList(raw)
    local out, room = {}, NOTE.LONG
    if type(raw) ~= 'table' then return out end
    for _, e in ipairs(raw) do
        if #out >= MAP_NOTES_MAX then break end
        if type(e) == 'table' and type(e.cell) == 'string' and e.cell ~= '' and #e.cell <= CELL_LEN
            and type(e.x) == 'number' and type(e.y) == 'number' and e.x == e.x and e.y == e.y then
            local note = identity.utf8Cut(tostring(e.note or ''), NOTE.MAX)
            local free = #out < NOTE.FREE and NOTE.SHORT or 0
            if #note - free > room then note = identity.utf8Cut(note, free > 0 and free or room) end
            room = room - math.max(0, #note - free)
            out[#out + 1] = { cell = e.cell, x = e.x, y = e.y, note = note }
        end
    end
    return out
end
-- The record's keys and notes onto the engine. Each true when written.
function identity.applyUi(ui)
    if type(ui) ~= 'table' then return false, false end
    local okKeys, okNotes = false, false
    if type(ui.keys) == 'table' and mp.setQuickKeys then
        local list = identity.quickKeyList(ui.keys)
        okKeys = pcall(mp.setQuickKeys, list)
        if okKeys then last.quickKeys = fingerprint(list) end
    end
    if type(ui.notes) == 'table' and mp.setMapNotes then
        local list = identity.mapNoteList(ui.notes)
        okNotes = pcall(mp.setMapNotes, list)
        if okNotes then last.mapNotes = fingerprint(list) end
    end
    return okKeys, okNotes
end
-- The engine's keys and notes to the server, each when it changed. Returns what was sent.
-- OT3-1596 (finding 132): the used greater powers {id -> at (absolute game hours)}. A save game
-- kept them (SpellState::mUsedPowers); without a copy in the record every relog recharged every
-- once-a-day power. Snapshot on change (the 1 s progression tick); the record's copy put back
-- whole at the restore. Pure list helpers so the Lua runner can test them without an engine.
function identity.powerList(raw)
    local list = {}
    if type(raw) ~= 'table' then return list end
    for _, e in ipairs(raw) do
        if type(e) == 'table' and type(e.id) == 'string' and type(e.at) == 'number' and e.at >= 0 then
            list[#list + 1] = { id = e.id, at = e.at }
        end
    end
    table.sort(list, function(a, b) return a.id < b.id end)
    return list
end
function identity.powersFromRecord(map)
    local raw = {}
    if type(map) == 'table' then
        for id, at in pairs(map) do raw[#raw + 1] = { id = id, at = at } end
    end
    return identity.powerList(raw)
end
function identity.applyPowers(map)
    if not mp.setUsedPowers then return false end
    local list = identity.powersFromRecord(map)
    local ok = pcall(mp.setUsedPowers, list)
    if ok then last.powers = fingerprint(list) end
    return ok
end
-- OT3-16 / finding 411: the skill books this character has read. reportBooks sends the ids the
-- server's doc does not have yet (it keeps the union); applyUsedBooks puts the record's set back
-- WHOLE (none = none): a character switch in one tab (no reload) kept the last character's set,
-- so a book the other had read taught the new character nothing.
function identity.reportBooks()
    if not mp.usedIds then return false end
    local ok, ids = pcall(mp.usedIds)
    if not ok or type(ids) ~= 'table' then return false end
    local fresh = {}
    for _, id in ipairs(ids) do
        if not usedBooks[id] then usedBooks[id] = true; fresh[#fresh + 1] = id end
    end
    if #fresh == 0 then return false end
    oneShot('PlayerBooksRead', { list = fresh })
    return true
end
function identity.applyUsedBooks(list)
    local ids = {}
    for _, id in ipairs(type(list) == 'table' and list or {}) do
        if type(id) == 'string' then ids[#ids + 1] = id end
    end
    usedBooks = {}
    if mp.setUsedIds then
        if not pcall(mp.setUsedIds, ids) then return false end
        for _, id in ipairs(ids) do usedBooks[id] = true end
        return true
    end
    -- An engine without setUsedIds can only add (the old behaviour).
    if not mp.markUsed then return false end
    for _, id in ipairs(ids) do
        if pcall(mp.markUsed, id) then usedBooks[id] = true end
    end
    return true
end
-- Finding 411: the level progress and the per-attribute / per-specialization skill increases (the
-- level-up dialog's x1..x5) are replaced whole: an unlisted count is 0, and no record copy is a
-- fresh 0 (a character switch in one tab kept the last character's).
local LEVEL_SPECS = { 'combat', 'magic', 'stealth' }
function identity.applyLevelProgress(lv, lp)
    lp = type(lp) == 'table' and lp or {}
    local attrs = type(lp.attributes) == 'table' and lp.attributes or {}
    local specs = type(lp.specializations) == 'table' and lp.specializations or {}
    lv.progress = type(lp.progress) == 'number' and lp.progress or 0
    for _, id in ipairs(ATTRIBUTES) do
        local n = attrs[id]
        pcall(function() lv.skillIncreasesForAttribute[id] = type(n) == 'number' and n or 0 end)
    end
    for _, id in ipairs(LEVEL_SPECS) do
        local n = specs[id]
        pcall(function() lv.skillIncreasesForSpecialization[id] = type(n) == 'number' and n or 0 end)
    end
end
function identity.reportPowers()
    if not mp.usedPowers then return false end
    local ok, raw = pcall(mp.usedPowers)
    if not ok then return false end
    local list = identity.powerList(raw)
    local fp = fingerprint(list)
    if fp == last.powers then return false end
    last.powers = fp
    mp.sendEvent('PlayerPowers', { list = list })
    return true
end
-- OT3-1598 (finding 134): the Corprus worsenings {w = count, next = absolute game hours}. A save
-- game kept them on the disease (ActiveSpellParams mWorsenings/mNextWorsening); a relog rebuilt the
-- disease at 0, so the Fortify Strength/Endurance share of every worsening went and the next came a
-- day after the login. The record's copy waits (pendingCorprus) until the engine has applied the
-- disease again, then is put back once; until then nothing is reported, so the fresh 0 never
-- overwrites the record. No disease (cured, or never had it) reports none, which clears it.
-- Finding 1782: WHAT STAYS WHEN IT ENDS. The engine takes back the harm of every worsening and leaves their Fortify share
-- on the character for good (spelleffects.cpp, Corprus). `kept` counts this character's worsenings that ended so (the
-- record's k); `body` is this engine's body, which outlives a lost line: w = the running disease's, left = shares lying on it.
local pendingCorprus = nil
local corprus = { kept = 0, body = { w = 0, left = 0 } }
local function corprusShares(effect) -- attribute -> points of one share
    local out = {}
    pcall(function()
        for _, e in ipairs(core.magic.spells.records['corprus'].effects) do
            local a = string.lower(tostring(e.id)) == effect and e.affectedAttribute
            if type(a) == 'string' then out[string.lower(a)] = (out[string.lower(a)] or 0) + (e.magnitudeMin or 0) end
        end
    end)
    return out
end
-- What the engine has now, against the last look: gone, or begun anew with fewer worsenings (a death ends every effect and
-- the spellbook starts the disease again at once): the shares of the one that ended lie on the body.
function identity.corprusSeen(st)
    local body, w = corprus.body, type(st) == 'table' and tonumber(st.worsenings) or nil
    if body.w > (w or 0) then corprus.kept, body.left = corprus.kept + body.w, body.left + body.w end
    body.w = w or 0
end
-- The rebuild ends the disease (or has ended it already): bring the shares on this body to the character's own.
local function layCorprusKept(kept, st)
    local body = corprus.body
    local by = kept - body.left - (type(st) == 'table' and st.worsenings or body.w)
    if by ~= 0 then
        for a, points in pairs(corprusShares('fortifyattribute')) do
            pcall(function()
                local attr = Actor.stats.attributes[a](self)
                attr.modifier = attr.modifier + by * points
            end)
        end
    end
    corprus.kept, body.left, body.w = kept, kept, 0
end
-- The record's disease is out of its spellbook (a cure this page never ran): its harm goes, its share stays.
function identity.corprusEnded(record)
    local c = record.corprus
    if type(c) ~= 'table' or type(c.w) ~= 'number' or type(record.spells) ~= 'table' or next(record.spells) == nil then return end
    for _, id in pairs(record.spells) do if string.lower(tostring(id)) == 'corprus' then return end end
    local attrs = record.stats and record.stats.attributes or {}
    for a, points in pairs(corprusShares('drainattribute')) do
        local k = a .. '_damage'
        if type(attrs[k]) == 'number' then attrs[k] = math.max(0, attrs[k] - c.w * points) end
    end
    record.corprus = { k = (tonumber(c.k) or 0) + c.w }
end
-- This engine's own count, in the record's shape (keepLiveExtras).
function identity.corprusLive(st)
    local running = type(st) == 'table'
    local k = corprus.kept
    if not running and k == 0 then return nil end
    return { w = running and st.worsenings or nil, next = running and st.next or nil, k = k > 0 and k or nil }
end
function identity.corprusFromRecord(rec)
    if type(rec) ~= 'table' then return nil end
    local w, n = rec.w, rec.next
    if type(w) ~= 'number' or type(n) ~= 'number' or w < 0 or w ~= math.floor(w) or n < 0 then return nil end
    return { w = w, next = n }
end
function identity.applyCorprus(rec)
    pendingCorprus = identity.corprusFromRecord(rec)
    last.corprus = nil
    local ok, st = pcall(function() return mp.corprusState() end)
    local k = type(rec) == 'table' and tonumber(rec.k) or 0
    layCorprusKept(math.max(0, math.floor(k)), ok and st) -- finding 1782
    return identity.corprusTick()
end
function identity.corprusTick()
    if not mp.corprusState then return false end
    local ok, st = pcall(mp.corprusState)
    if not ok then return false end
    if pendingCorprus then
        if type(st) ~= 'table' then return false end -- not applied yet: wait, report nothing
        local p = pendingCorprus
        pendingCorprus = nil
        local okSet = mp.setCorprusState and pcall(mp.setCorprusState, p.w, p.next)
        if okSet then
            local ok2, st2 = pcall(mp.corprusState)
            if ok2 then st = st2 end
        end
    end
    local cur = nil
    if type(st) == 'table' and type(st.worsenings) == 'number' and type(st.next) == 'number' then
        cur = { w = st.worsenings, next = st.next }
    end
    identity.corprusSeen(cur and st) -- finding 1782
    local fp = (cur and (cur.w .. '@' .. cur.next) or 'none') .. '+' .. corprus.kept
    if corprus.kept > 0 then cur = cur or {}; cur.k = corprus.kept end
    if fp == last.corprus then return false end
    last.corprus = fp
    mp.sendEvent('PlayerCorprus', cur or {})
    return true
end
function identity.reportUi()
    if pendingUi or pendingSelection then return false, false end
    local sentKeys, sentNotes = false, false
    if mp.getQuickKeys then
        local ok, raw = pcall(mp.getQuickKeys)
        if ok and type(raw) == 'table' then
            local list = identity.quickKeyList(raw)
            local fp = fingerprint(list)
            if fp ~= last.quickKeys then
                last.quickKeys = fp
                core.sendGlobalEvent('mpQuickKeysOut', { list = list })
                sentKeys = true
            end
        end
    end
    if mp.getMapNotes then
        local ok, raw = pcall(mp.getMapNotes)
        if ok and type(raw) == 'table' then
            local list = identity.mapNoteList(raw)
            local fp = fingerprint(list)
            if fp ~= last.mapNotes then
                last.mapNotes = fp
                mp.sendEvent('PlayerMapNotes', { list = list })
                sentNotes = true
            end
        end
    end
    return sentKeys, sentNotes
end

-- Equipment can only be applied once the granted items exist in the inventory (the global
-- script's createObject+moveInto lands a frame or more later) — retry briefly.
local pendingRolls, rollsUntil, pendingNth = nil, nil, nil -- finding 916: a login is not another wearing; 1523: nor another sword
local ROLLS_HOLD_S = 5
local function tryApplyEquipment(now)
    if rollsUntil and now > rollsUntil then
        rollsUntil = nil
        pcall(mp.setWornRolls, self, {})
    end
    if not pendingEquipment then return end
    local have = {}
    for _, item in ipairs(Actor.inventory(self):getAll()) do
        have[item.recordId] = true
    end
    local ready = true
    for _, id in pairs(pendingEquipment) do
        if not have[id] then ready = false end
    end
    local slots = pendingEquipment
    if ready and pendingNth then
        local okN, named = pcall(shared.nthSlots, types, self, pendingEquipment, pendingNth)
        if okN then ready, slots = named ~= nil, named or pendingEquipment end -- else the record's names, as before
    end
    if ready or now > equipRetryUntil then
        if pendingRolls and mp.setWornRolls then
            local list = {}
            for _, r in ipairs(pendingRolls) do
                if pendingEquipment[r.s] then list[#list + 1] = { slot = r.s, id = pendingEquipment[r.s], effect = r.e, size = r.m } end
            end
            pcall(mp.setWornRolls, self, list)
            rollsUntil = now + ROLLS_HOLD_S
        end
        pendingRolls = nil
        local ok, err = pcall(Actor.setEquipment, self, slots)
        if not ok then print('[mp] restore equipment failed: ' .. tostring(err)) end
        -- SAY IT, DO NOT JUST REMEMBER IT. Equipment is not gated on the baseline, so before
        -- the record landed the boot TEMPLATE's outfit (shoes, shirt, pants, no weapon) already
        -- went out and the server stored it. Marking the restored set as sent left the server --
        -- and the avatar, the body that fights -- on the template: a player swinging a mace hit
        -- with bare hands, and the next relog restored the template (prod 2026-10-22, the
        -- Addamasartus session: pushes cuirass+mace, then shoes/shirt/pants, then nothing).
        -- Forgetting the fingerprint sends the real set on the next tick.
        last.equipment = nil
        pendingEquipment = nil
    end
end

-- OT3-988: THE NAME THE SERVER KEPT GOES ON THE ENGINE. The server swaps a name it will not
-- show (the chargen template's placeholder "player", OT3-809; a refused one, OT3-32) for the
-- session name, and puts a changed one back after creation (OT3-570); it stores and relays that,
-- and until now this engine's NPC record kept the old one for the rest of the session. So
-- snapAppearance read it back, and the next look the game changed (a werewolf's moonrise, the
-- vampire face) re-sent it: state.appearance_frozen fields "name" on the server, and the stats
-- window and the save screen showed the old name until a relog. The server's SelfName says which
-- name it kept and which one it replaced; it is applied only while the engine still holds the
-- replaced one (`was`), so a name the player typed in the meantime is never overwritten by a late
-- answer. mp.applyChargen with only a name runs setPlayerName alone (the record's name; no
-- buildPlayer, no stats rebuild), the same call every relog's restore makes.
local function engineName()
    local ok, rec = pcall(NPC.record, self)
    local n = ok and rec and rec.name or nil
    if n == nil or n == '' then n = mp.getName() end -- the fallback snapAppearance sends
    return n
end
function identity.applyServerName(data)
    if type(data) ~= 'table' or type(data.name) ~= 'string' or data.name == '' or type(data.was) ~= 'string' then return false end
    local cur = engineName()
    if cur == data.name then return false end
    if cur ~= data.was then
        print(string.format('[mp] name: the server kept "%s" for "%s", but this character is "%s" now; left as it is', data.name, data.was, tostring(cur)))
        return false
    end
    local ok = pcall(mp.applyChargen, { name = data.name })
    if ok then print(string.format('[mp] name: the server kept "%s" for "%s"; applied to this character', data.name, data.was)) end
    return ok
end

-- OT3-1063 (finding 556): WHAT WAS LEARNED WHILE THE SERVER HEARD NOTHING. A dead link is noticed after
-- 12 s and a restart takes longer; the player trains, levels up and buys spells meanwhile. A resume
-- into the same engine keeps the pack as it is here (global.lua: the gold is spent), but the sheet was
-- rebuilt from the server's older record: the skill point, the level and the spell were gone. The sheet
-- of an engine that already held this character is the newer one, as its pack is. It is kept, and
-- declared again through the server's normal checks.
local function liveSheet()
    if not sheetOwn then return nil end
    local ok, sheet = pcall(function()
        if Actor.isDead(self) then return nil end -- finding 063: a corpse's base lacks its abilities' share
        if NPC.isWerewolf and NPC.isWerewolf(self) then return nil end -- the wolf's numbers over the man's
        return { prog = snapProgression(), spells = snapSpells(), hpBase = snapDynamic().hp.b }
    end)
    return ok and sheet or nil
end
-- Writes `live` over the record's sheet. Returns the book the server knows of ({id -> true}, in this
-- engine's ids), for the diff that follows. A spell of the record this engine never held was given by
-- the server meanwhile, and is taken; one it held and no longer does was cured or deleted here.
local function keepLiveSheet(record, live, late)
    local prog, stats = live.prog, type(record.stats) == 'table' and record.stats or {}
    for _, add in ipairs(late) do -- finding 1381
        for key, n in pairs(add) do
            local field, id = string.match(tostring(key), '^(%a+):(%a+)$')
            local t = (field == 'skills' or field == 'attributes') and prog[field]
            if key == 'reputation' and type(prog.reputation) == 'number' then prog.reputation = math.min(255, prog.reputation + n)
            elseif t and type(t[id]) == 'number' then t[id] = math.max(t[id], math.min(100, t[id] + n)) end
        end
    end
    local hp = type(stats.dynamic) == 'table' and stats.dynamic.hp
    if type(hp) == 'table' and prog.level ~= stats.level then hp.b = live.hpBase end -- a level-up's health
    stats.attributes, stats.skills, stats.level, stats.skillProgress = prog.attributes, prog.skills, prog.level, prog.skillProgress
    if type(prog.reputation) == 'number' then stats.reputation = math.max(prog.reputation, tonumber(stats.reputation) or prog.reputation) end
    if prog.progress ~= nil then
        stats.levelProgress = { progress = prog.progress, attributes = prog.attributeIncreases,
            specializations = prog.specializationIncreases }
    end
    record.stats = stats
    if prog.mark then record.mark = nil end -- the engine still has its own
    local have, theirs, list, told = {}, {}, {}, {}
    for _, id in pairs(record.spells or {}) do theirs[string.lower(tostring(id))] = true end
    -- Finding 1383: what the server took out while the line was dead (a friend's cure) comes off here too. Named as told, so
    -- that the next look at the book says it is gone.
    local gone = {}
    for _, id in pairs(type(record.spellsGone) == 'table' and record.spellsGone or {}) do gone[string.lower(tostring(id))] = true end
    for id in pairs(live.spells) do
        local lid = string.lower(tostring(id))
        have[lid] = true
        local off = gone[lid] and not theirs[lid]
        if not off then list[#list + 1] = id end
        if theirs[lid] or off then told[id] = true end
    end
    for _, id in pairs(record.spells or {}) do
        local lid = string.lower(tostring(id))
        if not have[lid] then
            told[id] = true
            if not heldSpells[lid] then list[#list + 1] = id end
        end
    end
    record.spells = list
    return told
end

-- Finding 598: THE REST OF THAT ENGINE. The gear put on, the spell or item readied, the quick keys, the
-- effects running, the powers used today, the skill books read, the stolen marks and the corprus count
-- of the seconds nobody heard were written over by the record's older copy as well. Read before the
-- rebuild (buildPlayer takes the gear off and forgets spells, powers and effects), put in the record's
-- place, and declared again. Map notes are not touched by the rebuild: the engine's stay as they are.
local function keepLiveExtras(record)
    local function read(f)
        local ok, v = pcall(f)
        return ok and type(v) == 'table' and v or nil
    end
    local snap = read(snapEquipment)
    local worn = snap and snap.slots
    if worn then
        record.wornRolls = snap.rolls -- finding 916
        record.wornNth = snap.nth -- finding 1523
        for slot, id in pairs(worn) do if isBoundRecord(id) then worn[slot] = nil end end -- its spell makes it again
        record.equipment = worn
    end
    record.selection = snapSelection()
    record.quickKeys = mp.getQuickKeys and read(mp.getQuickKeys) or record.quickKeys
    record.actives = snapActivesForSave() or record.actives
    record.stolen = mp.getStolenItems and read(mp.getStolenItems) or record.stolen
    local powers = mp.usedPowers and read(mp.usedPowers)
    if powers then
        record.powers = {}
        for _, e in ipairs(identity.powerList(powers)) do record.powers[e.id] = e.at end
    end
    if mp.corprusState then
        local ok, st = pcall(mp.corprusState)
        if ok then record.corprus = identity.corprusLive(st) end
    end
    -- Books are a union, as on the server: one it learned of from elsewhere counts too.
    local books, have = {}, {}
    for _, id in ipairs(type(record.usedBooks) == 'table' and record.usedBooks or {}) do
        if type(id) == 'string' then books[#books + 1] = id; have[id] = true end
    end
    record._booksTold = have
    for _, id in ipairs(mp.usedIds and read(mp.usedIds) or {}) do
        if not have[id] then books[#books + 1] = id end
    end
    record.usedBooks = books
    record._ownExtras = true
end

-- Finding 2531: MAN OR WOLF IS WHAT THIS BODY IS. The hour changes the form on a dead line too. The record from before the change put
-- the man's health maximum on the wolf, and dawn halved it for good; or it made a man the wolf once more, before witnesses. So the
-- record is brought to the form of a body that is this character's already: the exact doubling or halving, and the body's own bars
-- (magicka and fatigue follow the form's attributes; an effect's points are left out, phase 2 counts what runs then). They are read
-- once, before the first rebuild, and kept in `formOwn` for a restore that is cut off and begun again. If the form has changed once
-- more since then (or this body was never whole) nobody has its bars: then none are written, and the engine's follow the attributes.
-- A page's template is no man again: believed only when this body was whole (`formOwn`). Nobody but its own character makes it a wolf.
function identity.keepLiveForm(record)
    local app, stats = record.appearance, record.stats
    local ok, wolf = pcall(NPC.isWerewolf, self)
    if not (ok and record.sameEngine and type(app) == 'table' and type(stats) == 'table') then return end
    wolf = wolf == true
    if identity.formOwn == true then
        local bars = { wolf = wolf }
        pcall(function()
            for k, name in pairs({ hp = 'health', mp = 'magicka', ft = 'fatigue' }) do
                local s = Actor.stats.dynamic[name](self)
                bars[k] = { c = shared.barWithout(Actor, self, name, s), b = s.base }
            end
        end)
        identity.formOwn = bars
    end
    if wolf == (app.isWerewolf == true) or not (wolf or identity.formOwn) then return end
    local own = identity.formOwn or {}
    if own.wolf ~= wolf then own = {} end
    app.isWerewolf = wolf or nil
    record._form = true
    if wolf then -- the man's clothes stay in the pack; the hide the change put on goes back on
        local robe = Actor.EQUIPMENT_SLOT and Actor.EQUIPMENT_SLOT.Robe
        record.equipment, record.wornRolls, record.wornNth = robe and { [robe] = 'werewolfrobe' } or nil, nil, nil
    end
    stats.werewolfKills = nil -- finding 590: last night's are not this night's; the body has its own count
    local dyn = type(stats.dynamic) == 'table' and stats.dynamic or {}
    for _, k in ipairs({ 'mp', 'ft' }) do
        dyn[k] = own[k] and { c = own[k].c, b = own[k].b } or nil
    end
    local hp = dyn.hp
    if type(hp) ~= 'table' or type(hp.b) ~= 'number' then return end
    local okM, mult = pcall(function() return tonumber(core.getGMST('fWereWolfHealth')) end)
    mult = okM and mult and mult > 0 and mult or 2
    hp.b = wolf and hp.b * mult or hp.b / mult
    if type(hp.c) == 'number' and hp.c > 0 then hp.c = own.hp and own.hp.c > 0 and math.min(own.hp.c, hp.b) or hp.b end
end

-- Phase 1 (chargen) must fully land before phase 2 (stats): applyChargen is deferred to
-- synchronizedUpdate and its buildPlayer() RECALCULATES dynamic stats — writing hp first
-- would be clobbered a frame later. So: chargen now, stats after a short settle delay.
function identity.applyRecord(record)
    restoring = true
    recordTaken = true -- OT3-987: the look goes out after this restore, with the record's name
    if mp.corprusState then -- finding 1782: it may have worsened while the line was cut; the rebuild below ends it
        local okC, st = pcall(mp.corprusState)
        if okC then identity.corprusSeen(st) end
    end
    identity.keepLiveForm(record) -- finding 2531: before the sheet, whose numbers are this form's
    if not record.sameEngine then identity.formOwn = false end -- else kept: this restore may be cut off as well
    local owed = identity.barsOwed(record) -- finding 2601
    if owed then oneShot('PlayerBarsOwed', owed) end
    local live = record.sameEngine and liveSheet() or nil -- finding 556: before the rebuild below
    local late = lateRaises(record.raises) -- finding 1381
    if live then
        record._told = keepLiveSheet(record, live, late)
        record.statSpells = {} -- finding 987: these numbers were read with the book of this engine
        for id in pairs(live.spells) do record.statSpells[#record.statSpells + 1] = id end
        if extrasOwn then keepLiveExtras(record) end -- finding 598
    elseif not record.sameEngine then heldSpells = {} end
    sheetOwn, extrasOwn = false, false -- until this restore is done the numbers here are nobody's
    if record.appearance then
        pcall(mp.applyChargen, {
            race = record.appearance.race,
            head = record.appearance.head,
            hair = record.appearance.hair,
            classSpec = record.appearance.classSpec, -- a custom class, rebuilt when the id is unknown
            isMale = record.appearance.isMale,
            class = record.appearance.class,
            -- Applied by the same call that applies race and class; the binding resolves it
            -- against the birthsign store and skips an id this content does not define.
            birthsign = record.appearance.birthsign,
            -- The name the player chose, restored with the rest of the look. Without it a
            -- restored character keeps the engine default ("player"), which is what the save
            -- screen shows. The doc's appearance name is authoritative; the boot fragment is
            -- the fallback for a session whose record has not arrived yet.
            name = record.appearance.name or (mp.getName()) or nil,
        })
    end
    -- Form (werewolf) is restored at the END of phase 2, not here: see applyPhase2.
    pendingPhase2 = record
    phase2At = core.getRealTime() + 0.5
end

-- Finding 063 follow-up (s1342): the stored base already holds every ability's points; the shift
-- that keeps the purge-and-re-add below from counting an ability twice (shared.abilityRestoreShift).
-- {} when the record carries no spells (then nothing is purged or re-added).
function identity.abilityRestoreShift(record)
    if type(record) ~= 'table' or type(record.spells) ~= 'table' or next(record.spells) == nil then return {} end
    local function effectsOf(list, magOf)
        local out = {}
        for _, e in ipairs(list or {}) do
            local id = string.lower(tostring(e.id))
            local stat = (id == 'fortifyattribute' and e.affectedAttribute) or (id == 'fortifyskill' and e.affectedSkill)
                or (id == 'fortifyhealth' and 'health') or nil -- finding 1127: Almalexia's blessing
            if type(stat) == 'string' and stat ~= '' then out[#out + 1] = { stat = string.lower(stat), mag = magOf(e) } end
        end
        return out
    end
    local active = {}
    pcall(function()
        for _, sp in pairs(Actor.activeSpells(self)) do
            if sp.affectsBaseValues then
                active[#active + 1] = { id = sp.id, effects = effectsOf(sp.effects, function(e) return e.magnitudeThisFrame end) }
            end
        end
    end)
    -- Finding 987: the points inside the numbers are those of the book they were taken with, which a stored
    -- tail may have moved on from; the spells put back below bring their own.
    local ids = {}
    for _, id in pairs(type(record.statSpells) == 'table' and record.statSpells or record.spells) do ids[#ids + 1] = id end
    local ability = core.magic.SPELL_TYPE and core.magic.SPELL_TYPE.Ability
    return shared.abilityRestoreShift(active, ids, function(id)
        local ok, effects = pcall(function()
            local r = core.magic.spells.records[id]
            if not r or ability == nil or r.type ~= ability then return nil end
            return effectsOf(r.effects, function(e) return e.magnitudeMin end)
        end)
        return ok and effects or nil
    end)
end

local function applyPhase2(record)
    -- OT3-899: is the record a werewolf's, and is this body one already (then setWerewolf(true)
    -- below changes nothing, health included)?
    local wolfRecord = record.appearance ~= nil and record.appearance.isWerewolf == true
    local alreadyWolf = false
    if wolfRecord then
        local okW, v = pcall(function() return NPC.isWerewolf(self) end)
        alreadyWolf = okW and v == true
    end
    local ok, err = pcall(function()
        identity.corprusEnded(record) -- finding 1782, before the damage is read; 1383: a count without its disease waits for good
        local stats = record.stats or {}
        if stats.level then Actor.stats.level(self).current = stats.level end
        if stats.reputation then pcall(function() NPC.stats.reputation(self).current = stats.reputation end) end
        -- Level progress (see snapProgression). Its own pcall: an engine without the binding, or a
        -- character that predates the field (nil here), must leave the rest of the restore alone.
        if type(stats.werewolfKills) == 'number' then -- #314
            pcall(function() NPC.setWerewolfKills(self, stats.werewolfKills) end)
        end
        -- Finding 411: replaced whole; none stored is a fresh 0, not the last character's count.
        pcall(function()
            local lv = Actor.stats.level(self)
            identity.applyLevelProgress(lv, stats.levelProgress)
        end)
        -- Finding 063 follow-up: each base less the points of a record ability not active yet
        -- (it adds them again on the next update) and plus those of an active one the purge takes off.
        local shift = identity.abilityRestoreShift(record)
        for id, v in pairs(stats.attributes or {}) do
            local base = id:match('^(.-)_damage$')
            local stat = Actor.stats.attributes[base or id]
            if stat and base then stat(self).damage = v
            elseif stat then stat(self).base = math.max(0, v + (shift[string.lower(id)] or 0)) end
        end
        for id, v in pairs(stats.skills or {}) do
            local base = id:match('^(.-)_damage$') -- OT3-448: snapProgression's skill damage
            local stat = NPC.stats.skills[base or id]
            if stat and base then pcall(function() stat(self).damage = v end)
            elseif stat then stat(self).base = math.max(0, v + (shift[string.lower(id)] or 0)) end
        end
        -- OT3-278 (state F2): progress toward each skill's next point, after its base.
        for id, v in pairs(type(stats.skillProgress) == 'table' and stats.skillProgress or {}) do
            local stat = NPC.stats.skills[id]
            if stat and type(v) == 'number' and v >= 0 and v < 1 then pcall(function() stat(self).progress = v end) end
        end
        local dyn = stats.dynamic
        if dyn then
            local d = Actor.stats.dynamic
            if dyn.hp and wolfRecord then
                -- OT3-899: the doc's hp.b is the WOLF's maximum, and the transformation at the end
                -- of this pass multiplies whatever base it finds: the man's goes on first
                -- (shared.wolfRestoreBase), the engine doubles it back to the doc's, and the bar
                -- itself lands on the next update (pendingWolfBar). A body already a wolf takes
                -- the doc as it is: nothing will transform it again.
                local mult = 2
                pcall(function() mult = tonumber(core.getGMST('fWereWolfHealth')) or 2 end)
                -- Finding 1130: less an ability's points (as 1127 below), after the halving: the engine
                -- puts the ability on first and then doubles (mechanicsmanagerimp.cpp setWerewolf).
                local up = shift.health or 0
                d.health(self).base = math.max(1, shared.wolfRestoreBase(dyn.hp.b, true, alreadyWolf, mult) + up)
                local cur = (dyn.hp.c > 0) and dyn.hp.c or math.max(1, math.floor(dyn.hp.b * 0.1))
                d.health(self).current = shared.barOnBody(Actor, self, 'health',
                    math.max(1, math.min(cur + up, d.health(self).base)), d.health(self).base)
                if not alreadyWolf then pendingWolfBar = { c = cur } end
            elseif dyn.hp then
                -- NEVER RESTORE A CORPSE. Death is a flush point, so a player who died and
                -- closed the tab has hp 0 on record. Writing 0 onto the live player kills
                -- them on arrival, the death edge fires again (wasDead was reset), the world
                -- hears "X has fallen" a second time and the respawn plugin runs again --
                -- at the spot they died, so a bad spot became a loop across rejoins. They
                -- already paid for that death. Back at a sliver of health, where they fell.
                -- Finding 1127: less an ability's points, which the engine puts on both again.
                local up = shift.health or 0
                d.health(self).base = math.max(1, dyn.hp.b + up)
                -- Finding 1126: what runs on this body already (a reconnect without a reload) is on top.
                d.health(self).current = shared.barOnBody(Actor, self, 'health',
                    math.max(1, ((dyn.hp.c > 0) and dyn.hp.c or math.max(1, math.floor(dyn.hp.b * 0.1))) + up), d.health(self).base)
            end
            if dyn.mp then d.magicka(self).base = dyn.mp.b; d.magicka(self).current = shared.barOnBody(Actor, self, 'magicka', dyn.mp.c, dyn.mp.b) end
            if dyn.ft then d.fatigue(self).base = dyn.ft.b; d.fatigue(self).current = shared.barOnBody(Actor, self, 'fatigue', dyn.ft.c, dyn.ft.b) end
        end
        if record.spells and next(record.spells) ~= nil then
            local spells = Actor.spells(self)
            -- CLEAR FIRST. applyChargen ran half a second ago and buildPlayer() granted this
            -- character its RACE powers, birthsign powers and autocalc spells. Adding the saved
            -- set on top UNIONS the two, so anything the character used to have -- a power from
            -- the race this slot was before it was rebuilt -- survives a race it no longer is.
            -- The diff cannot clean it up either: broadcasts are suppressed while `restoring`,
            -- and last.spells is re-seeded from the union below, so the stale power never shows
            -- up as a removal and is cemented into the server doc instead. The saved set already
            -- contains everything chargen grants (snapSpells captures the lot), so replacing
            -- rather than merging loses nothing. Guarded on a non-empty set: a record with no
            -- spells must not wipe the powers chargen just granted.
            -- pcall'd like every other call here: if the binding is ever absent this must
            -- degrade to the old union, not abort the rest of phase 2 (equipment included).
            pcall(function() spells:clear() end)
            -- ...and purge what those spells ALREADY APPLIED. Clearing the spell list does not
            -- remove its effects, and activeSpells:remove() refuses anything non-temporary, so a
            -- constant-effect ability could not be taken off from script at all. Every rebuild
            -- therefore layered another copy of the birthsign ability on the last: a Lady's Favor
            -- character (Fortify Endurance 25 + Fortify Personality 25) was reported at +175 on
            -- both attributes and +225 minutes later -- 7 copies, then 9. The engine re-applies
            -- each ability on the next update, guarded by isSpellActive, so after this the count
            -- is exactly one and cannot climb.
            pcall(mp.clearActiveSpells)
            for _, id in pairs(record.spells) do
                pcall(function() spells:add(id) end)
            end
        end
        -- The Mark spot (backlog 155). Its own pcall: an older engine has no setMark.
        if record.mark and type(record.mark.cell) == 'string' and record.mark.cell ~= '' then
            pcall(mp.setMark, record.mark.cell, record.mark.x or 0, record.mark.y or 0, record.mark.z or 0,
                tonumber(record.mark.rz) or 0) -- finding 091: the facing
        end
        -- OT3-505: this character's stolen marks (none = an empty registry: the last
        -- character's marks on this engine are not theirs).
        identity.applyStolen(record.stolen)
        -- OT3-1596 (finding 132): the greater powers already used today, as a save game kept
        -- them. Always replaced, so none (nil) clears the last character's on this engine.
        identity.applyPowers(record.powers)
        -- OT3-1598 (finding 134): the Corprus worsenings, put back once the disease is applied.
        identity.applyCorprus(record.corprus)
        -- Skill books already read (OT3-16): flagged again so a re-read teaches nothing. Finding
        -- 411: replaced whole, so none clears the last character's on this engine.
        identity.applyUsedBooks(record.usedBooks)
        if record.equipment then
            -- Server doc shape: flat slot->recordId map (persist/playerstore.ts). Items are
            -- granted by global.lua (createObject+moveInto); equip once they land.
            local slots = {}
            for slot, id in pairs(record.equipment) do
                slots[tonumber(slot) or slot] = id
            end
            pendingEquipment = slots
            pendingRolls = type(record.wornRolls) == 'table' and #record.wornRolls > 0 and record.wornRolls or nil -- finding 916
            pendingNth = shared.nthMap(record.wornNth) -- finding 1523
            equipRetryUntil = core.getRealTime() + 5
        end
    end)
    if not ok then print('[mp] restore failed: ' .. tostring(err)) end
    -- OT3-278 (state F1): the effects that were running at logout. AFTER the purge above, and
    -- OT3-613: on a LATER tick, not here. mp.clearActiveSpells is a deferred engine action (it runs
    -- after this Lua update) and activeSpells:add only queues (ActiveSpells::mQueue), which
    -- ActiveSpells::clear empties: every effect re-added here was wiped by the purge it was meant
    -- to follow, so a drunk potion was gone after every relog (s428, sweep 4). Not seeded into
    -- last.active, so the next diff tick mirrors them onto the new avatar.
    if type(record.actives) == 'table' and #record.actives > 0 then pendingActives = record.actives end
    -- Form LAST. setWerewolf(true) takes a snapshot of the human attributes/skills and lays
    -- the werewolf modifiers over them; it must run after applyChargen (which rebuilds the
    -- player record and would undo it) AND after the base writes above, or the snapshot is
    -- of the chargen defaults and the dawn revert leaves negative modifiers (backlog #153).
    if record.appearance and record.appearance.isWerewolf == true then
        pcall(function() NPC.setWerewolf(self, true, true) end) -- finding 1781: restored, not changed before witnesses
    end
    -- Seed every diff cache from the just-applied state: the first broadcast tick after a
    -- restore must see "no change" (server already holds this snapshot). Appearance is the
    -- exception — peers need the relay — so its cache stays empty.
    --
    -- PROTECTED, because everything below reaches into the engine and `restoring` gates the
    -- whole broadcast loop. These seven calls used to sit unguarded between the pcall above and
    -- the reset below, so ONE throw in any of them left `restoring` stuck true and
    -- `baselineReady` never set -- and identity.tick early-returns on `restoring`. The client
    -- would silently stop broadcasting EVERYTHING for the rest of the session: appearance,
    -- equipment, stats, inventory, the lot. No error surfaced, and the player looks frozen and
    -- empty to everyone else while their own screen is fine.
    local okSeed, seedErr = pcall(function()
        last.equipment = nil -- sent again, not assumed: see tryApplyEquipment
        last.dynamic = not record._form and fingerprint(snapDynamic()) or nil -- finding 2531: the server has the other form's
        local prog = snapProgression()
        last.progression = fingerprint(prog.attributes)
        last.skills = fingerprint(prog.skills)
        last.level = prog.level
        last.reputation = prog.reputation
        last.levelExtra = levelExtraFingerprint(prog)
        last.mark = prog.mark and fingerprint(prog.mark) or nil
        last.spells = snapSpells()
        last.inventory = not record.packAhead and fingerprint(snapInventory()) or nil -- finding 1159
        if record._told then -- finding 556: the server has not heard what this engine kept
            last.progression, last.skills, last.level, last.levelExtra, last.mark = nil, nil, nil, nil, nil
            last.spells = record._told
        elseif record.statSpells then -- finding 987: the replay says the book, nobody the numbers
            last.progression, last.skills = nil, nil
        end
        if record._ownExtras then -- finding 598: nor of these
            last.powers, last.stolen = nil, nil
            usedBooks = record._booksTold
        end
    end)
    if not okSeed then
        -- A half-seeded cache is survivable: the next diff tick re-reads and sends whatever
        -- disagrees. A stuck `restoring` is not, so the reset below happens either way.
        print('[mp] restore: diff cache seeding failed: ' .. tostring(seedErr))
    end
    -- Finding 1923: the bars above are the record's, no heal and no spend of ours. The tracker last looked at the
    -- body from before the restore (the boot template) and claimed the difference: 18 of 30 magicka came back as 6.
    identity.rebaseBars(2)
    restoring = false
    baselineReady = true -- the doc IS the character now; the diffs may speak again
    mp.set('baselineReady', '1')
    -- SELF-SILENCING DIAGNOSTIC. Everything the restore writes is `.base`; a freshly restored
    -- character should therefore carry no attribute MODIFIER at all. A live report showed a
    -- level-1 Redguard whose Endurance and Personality both held an IDENTICAL offset (+175, then
    -- +225 a few minutes later) while the other six attributes sat exactly on base+class bonus.
    -- An identical offset on two attributes, growing in lockstep, is the signature of a stacking
    -- Fortify effect, not a wrong base -- and nothing in the MP layer writes a modifier anywhere,
    -- so the source is engine- or data-side. This prints nothing for a healthy character and
    -- names the attributes and the amount when it is not, which is what the next live session
    -- needs to settle it. Do not delete until that report comes back clean.
    local drift = {}
    for _, id in ipairs(ATTRIBUTES) do
        local okA, st = pcall(function() return Actor.stats.attributes[id](self) end)
        if okA and st then
            local off = (st.modifier or 0) - (st.damage or 0)
            if off ~= 0 then
                drift[#drift + 1] = string.format('%s%+g(base %g)', id, off, st.base or 0)
            end
        end
    end
    if #drift > 0 then
        print('[mp] ATTRIBUTE MODIFIER PRESENT AFTER RESTORE: ' .. table.concat(drift, ' '))
    end
    -- Same self-silencing shape for the CLASS. The restore sets the class from
    -- record.appearance.class and then writes record.stats.attributes over the rebuilt
    -- character as `.base`. The class bonus baked into those saved bases is whatever class was
    -- current when they were CAPTURED, and it is never reconciled against the class now shown --
    -- so the two can disagree and nothing checks. A live report was exactly that: a sheet
    -- reading Acrobat (favoured Agility+Endurance) whose bases carried the +10 pair on
    -- Strength+Agility instead, which only Crusader and Archer produce. If the engine's class
    -- and the doc's class disagree, say so rather than let the sheet quietly lie.
    if record.appearance and record.appearance.class then
        local okC, live = pcall(function() return NPC.record(self).class end)
        if okC and live and live ~= '' and live ~= record.appearance.class then
            print(string.format('[mp] CLASS MISMATCH AFTER RESTORE: doc=%s engine=%s',
                tostring(record.appearance.class), tostring(live)))
        end
    end
    print('[mp] rejoin restore applied')
    mp.set('restored', '1')
end

-- OT3-278 (state F9): the record's stats pass has run (restoregate.lua waits for it).
-- A COUNT, not a flag: before any record arrives there is nothing pending either.
local phase2Runs = 0
function identity.phase2Runs() return phase2Runs end

function identity.equipRetryTick(now)
    -- OT3-613: first, so never in the same update as applyPhase2 below (its purge lands after it).
    if pendingActives then
        local list = pendingActives
        pendingActives = nil
        local okA, n = pcall(restoreActives, list, now)
        print('[mp] restore: ' .. tostring(okA and n or 0) .. '/' .. #list .. ' active effect(s) resumed')
    elseif restoreCheck then
        pcall(recheckRestored, now) -- OT3-820: never in the restore's own update (its adds are deferred)
    end
    if pendingPhase2 and now >= phase2At then
        local record = pendingPhase2
        pendingPhase2 = nil
        -- OT3-278: taken off the queue, then applied: a pass that threw before it reopened the
        -- broadcasts was lost and left `restoring` set for the session. Such a pass is tried
        -- again a second later, three times at most; after that `restoring` stays set (fail
        -- closed: the template is never broadcast over the real character) and the failure is
        -- said. A throw AFTER the reopen (the diagnostics at the end) is said and not retried:
        -- the record is applied, a second apply would write old stats over live ones.
        local ok, err = pcall(applyPhase2, record)
        if not ok then
            guard.log('onUpdate tick', 'identity.applyPhase2', err)
            if restoring then
                record._mpTries = (record._mpTries or 0) + 1
                if record._mpTries < 3 then pendingPhase2, phase2At = record, now + 1
                else print('[mp] rejoin restore FAILED three times; persistent broadcasts stay off: ' .. tostring(err)) end
            end
        end
        if ok or not restoring then -- applied (a throw after the reopen still applied the record)
            phase2Runs = phase2Runs + 1
            if type(record.selection) == 'table' then pendingSelection, selectionAt = record.selection, now + 3 end
            -- OT3-469: the quick keys and map notes land with it (the keys name inventory items).
            -- None stored = none (the last character's on this engine are not this one's).
            pendingUi = { keys = type(record.quickKeys) == 'table' and record.quickKeys or {},
                notes = type(record.mapNotes) == 'table' and record.mapNotes or {} }
            if not pendingSelection then selectionAt = now + 3 end
            if record._ownExtras then -- finding 598: the pack is here already, and the player plays on
                selectionAt = now
                pendingUi.notes, pendingUi.own = nil, true
            end
        end
    end
    tryApplyEquipment(now)
    if pendingSelection and now >= selectionAt then
        local sel = pendingSelection
        pendingSelection = nil
        applySelection(sel)
    end
    if pendingUi and now >= selectionAt then -- OT3-469
        local ui = pendingUi
        pendingUi = nil
        identity.applyUi(ui)
        if ui.own then last.quickKeys = nil end -- finding 598: said again
    end
end

-- Finding 598: parts of the last restore this engine has not been given yet?
function identity.restoreOwed()
    return (pendingActives or pendingCorprus or pendingSelection or pendingUi or pendingEquipment) ~= nil
end

-- OT3-1063 (finding 264): THE CASTER'S HALF OF OUR ABSORB HITS, from the peer (combat.absorbReport
-- via global.lua MP_SelfAbsorb). `lv`: the whole set of Absorb Attribute/Skill levels the peer's
-- instances hold now; applied as modifier deltas against what we applied before, so the gain ends
-- exactly when the peer's instance does (expiry, dispel, target gone), and a refused or reflected
-- hit never gave any. Modifiers are never saved (the restore writes .base), so a relog starts at
-- zero with `absorbApplied` empty, and identity.reset takes them off for a reconnect in this page. `dyn` (Absorb Health/Magicka/Fatigue moved since the last report)
-- is only mirrored: the avatar's own bars already carry it (finding 265, below).
local absorbApplied = {}
-- The owner's side: what to add to each stat modifier to go from what it applied (`applied`) to
-- what the peer now reports (`levels`), both ['attr:x'|'skill:x'] = n. A key the report drops
-- comes back off in full (the peer's instance ended). Sorted, so the order is stable.
function identity.absorbLevelDeltas(applied, levels)
    local out, keys = {}, {}
    for k in pairs(applied or {}) do keys[k] = true end
    for k in pairs(levels or {}) do keys[k] = true end
    for k in pairs(keys) do
        local d = (tonumber((levels or {})[k]) or 0) - (tonumber((applied or {})[k]) or 0)
        if d ~= 0 then out[#out + 1] = { key = k, delta = d } end
    end
    table.sort(out, function(a, b) return a.key < b.key end)
    return out
end

function identity.applyAbsorb(data)
    if type(data) ~= 'table' then return end
    if data.lv == true then
        local levels = {}
        for _, l in ipairs(data.levels or {}) do
            if type(l) == 'table' and type(l.stat) == 'string' and tonumber(l.mag) then
                levels[l.stat] = (levels[l.stat] or 0) + tonumber(l.mag)
            end
        end
        for _, d in ipairs(identity.absorbLevelDeltas(absorbApplied, levels)) do
            local kind, stat = d.key:match('^(%a+):(.+)$')
            local ok = pcall(function()
                local st
                if kind == 'attr' then st = Actor.stats.attributes[stat](self)
                elseif kind == 'skill' then st = NPC.stats.skills[stat](self) end
                if not st then error('no stat') end
                st.modifier = (st.modifier or 0) + d.delta
            end)
            if ok then
                local v = (absorbApplied[d.key] or 0) + d.delta
                absorbApplied[d.key] = v ~= 0 and v or nil
            end
        end
    end
    -- OT3-1063 (finding 265): `dyn` is NOT added here. The peer's engine already moved those points
    -- to the caster, our avatar (spelleffects.cpp adjustDynamicStat(caster, ...)), and the avatar's
    -- report (MP_SelfStats) sets our bars. Added again here, the raise was measured as a local gain,
    -- claimed as `d`, and the server added it to the avatar once more: every Absorb Health tick
    -- healed twice (and ate the restore budget). The report's `dyn` stays for diagnostics only.
    if type(data.dyn) == 'table' and #data.dyn > 0 then mp.set('absorbDyn', tostring(#data.dyn)) end
end

return identity
