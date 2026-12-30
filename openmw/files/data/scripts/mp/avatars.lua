-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- THE PEER DRIVING THE AVATARS (GLOBAL context, required by global.lua). Split out of
-- global.lua (OT3-238): input routing state, the authoritative pose / stats / item-state /
-- effects streams back to the owners, the avatar inventory docs, local summons, script notes,
-- arrest and the pvp policy push. global.lua calls M.init once with the state it owns.
local core = require('openmw.core')
local mp = require('openmw.mp')
local types = require('openmw.types')
local world = require('openmw.world')
local json = require('scripts.mp.json')
local net = require('scripts.mp.net')
local objects = require('scripts.mp.objects')
local actors = require('scripts.mp.actors')
local variants = require('scripts.mp.variants') -- OT3-451: a murdered fork reports its original
local worldmp = require('scripts.mp.world')
local quests = require('scripts.mp.quests')
local reconcile = require('scripts.mp.reconcile')
local shared = require('scripts.mp.shared')
local guard = require('scripts.mp.guard') -- OT3-278
local EffectFx = require('scripts.mp.effectfx') -- OT3-1063 finding 012

local M = {}
-- From global.lua: puppets / remoteIdentity (shared tables), applyItemStates,
-- pushEquipmentToPuppet, kit, and ownCellKey() (its cell key changes under us).
local deps, puppets, remoteIdentity, applyItemStates, pushEquipmentToPuppet, kit
function M.init(d)
    deps, puppets, remoteIdentity = d, d.puppets, d.remoteIdentity
    applyItemStates, pushEquipmentToPuppet, kit = d.applyItemStates, d.pushEquipmentToPuppet, d.kit
end


-- Phase 3: the input->avatar routing table. lastInputSeq[id] is the newest input routed to
-- that avatar — stamped onto the authoritative pose stream so the owner's client knows how
-- much of its input the pose already contains (reconciliation hangs off it).
local lastInputSeq = {}
-- The newest seq each avatar has APPLIED (avatar.lua mpAvatarApplied), which is what the pose
-- stream is stamped with. lastInputSeq above is what has been ROUTED, a frame or two ahead of
-- the body; stamping that made every pose claim input it did not yet contain.
local appliedSeq = {}
local appliedPose = {} -- id -> {x,y,z,at}: the pose as of appliedSeq[id]
local APPLIED_POSE_FRESH_S = 0.25
local avatarUsing = {} -- id -> the use bit of the newest routed input (mirrors "attacking")
-- The owner's whole posture, not just the use bit. The avatar stream used to forward only
-- "attacking" and "weapon drawn", so under the peer a friend sneaking walked upright on every
-- other screen, never jumped, and never showed a spell stance (s145). run / sneak come from
-- the newest input; a jump is an EDGE in a 30 Hz input stream and the avatar stream is
-- slower, so it is latched until the next stream entry carries it.
local lastInputFlags = {} -- id -> flags of the newest routed input
local jumpPending = {} -- id -> true until the next avatar stream entry has carried the edge
-- THE SAME FOR A CLICK. Two inputs often land in one peer frame (30 Hz against 20 fps), and a
-- quick click -- use on one input, off on the next -- left avatarUsing false at the stream: the
-- avatar swung (avatar.lua latches it, #198) and the friend saw the damage with no swing.
local usePending = {} -- id -> true until the next avatar stream entry has carried a use press
local avatarStreamAt = 0
-- THE FRIEND'S POSE IS THE BODY, NOT THE OWNER'S RECONCILE POINT. appliedPose is where the body
-- stood when the owner's last fully played input ended (avatar.lua), a frame old by the time its
-- event lands here: the right pair for the owner's reconciliation, but ~50 ms + the unfinished
-- segment behind the body for everyone else. Each such entry is preceded by one carrying the body
-- itself with this bit set; the server fans that one out and keeps the seq-matched one for the
-- owner (connection.ts). A server that predates the bit lets the second entry win: today's pose.
local POSE_OBSERVER_BIT = 128
-- Under the peer's 50 ms frame, not equal to it: at 0.05 a 49.9 ms frame missed the gate and
-- every other frame went unsent (s172 #158: 83 ms median between poses, not 50).
local AVATAR_STREAM_EVERY = 0.04

-- Phase 2b: full character docs for PEER-side avatars, keyed by connection id. A cosmetic
-- puppet only needs a look; the peer's copy must FIGHT and TRADE correctly, so the server
-- sends the whole PlayerDoc (AvatarState) and it is applied to the body here. Client
-- processes never receive AvatarState and never enter this path.
local avatarDocs = {}
-- Avatars whose doc must be (re)applied this frame: MP_AvatarState marks, the per-frame tick
-- applies ONCE with the latest doc, and a pass that left anything in flight marks again.
local avatarDocDirty = {}
local avatarDocFails, AVATAR_DOC_TRIES = {}, 3 -- OT3-278: id -> applies that threw in a row
-- The frame each avatar's doc was last applied in (reconcile.worldGivenSpells reads it).
local avatarDocAppliedGen = {}
-- id -> { obj = body id, spells = { spellId -> true } }: what the last doc applied to THAT body
-- listed, so a later doc sheds only what a doc granted (OT3-278, reconcile.spellsToShed).
local avatarDocGranted = {}
-- id -> { obj = body id, v = newest client item-state stamp applied to THAT body, nil before its
-- first doc } (OT3-278, reconcile.itemStatesToApply). Reported back as vSeen.
local avatarStateGate = {}
-- id -> { obj = body id, counts = { recordId -> n } }: the counts the last doc applied to THAT
-- body listed (OT3-278, reconcile.spendableWant).
local avatarDocCounts = {}
-- Records an avatar spends by itself: ammunition and thrown weapons (cached per record id).
local SPENDABLE_TYPES = nil
local spendableCache = {}
local function isSpendable(rid)
    local c = spendableCache[rid]
    if c ~= nil then return c end
    if SPENDABLE_TYPES == nil then
        SPENDABLE_TYPES = {}
        pcall(function()
            local W = types.Weapon.TYPE
            SPENDABLE_TYPES[W.Arrow], SPENDABLE_TYPES[W.Bolt], SPENDABLE_TYPES[W.MarksmanThrown] = true, true, true
        end)
    end
    local ok, t = pcall(function() return types.Weapon.record(rid).type end)
    c = ok and t ~= nil and SPENDABLE_TYPES[t] == true
    spendableCache[rid] = c
    return c
end

-- Backlog 507: ids whose avatar shed something, and when to read what the shed left them
-- able to do (a frame later: the engine applies a Lua inventory change at the end of the
-- frame). Drained by shedProbeTick on the peer.
local shedProbeAt = {}
-- id -> { obj = body id, at = { recordId -> when } }: lower counts of ammunition and thrown weapons
-- waiting for the shot they may be (finding 535, reconcile.spendableCut). When one is due the doc held
-- is applied again (shedProbeTick marks it).
M.spendWait = {}

-- WHO OWNS WHAT A DOC CARRIES (OT3-278; the same table is in server/PROTOCOL.md at AvatarState).
-- A doc is re-applied on every inventory / attribute / skill / level / spellbook change, and
-- every figure in it is the server's copy of a report that is already old. A field whose truth
-- is THIS body's is therefore taken from a body's first doc only ("seeded once") and afterwards
-- moves only by an explicit, newer change; client-owned fields are applied as they stand.
--   level, attribute/skill bases, bar bases      client  every doc
--   bars current (hp/mp/ft)                       peer    first doc only (avatar.lua barsSeeded); restores
--                                                         add a gain `g`; a rebuild carries the old body's;
--                                                         a `handover` doc (OT3-501: this peer has just
--                                                         become the canonical one) seeds bars and
--                                                         attribute / skill damage again
--   attribute damage (<attr>_damage)              peer    first doc only (avatar.lua damageSeeded); cures
--                                                         arrive as the relayed effect, or (no effect: a
--                                                         shrine, a service, a script) as AvatarRestore `ad`
--                                                         {to, by} (OT3-300, M.applyRestore); a rebuild carries it
--   skill damage (<skill>_damage, OT3-448)         peer    the same, except a cure with no relayed effect is
--                                                         not pushed (no AvatarRestore for skills)
--   spells                                        both    first doc: grant all, shed the template kit; then
--                                                         add only what is new to the doc, shed only what a
--                                                         doc granted (a disease caught here stands); a spell
--                                                         the owner's book drops comes off as AvatarRestore
--                                                         `cure` (OT3-300) whoever granted it
--   (a gain/cure that lands with no body yet -- a handover -- is folded into the held doc's seed)
--   inventory counts                              client  as listed, except ammunition / thrown weapons
--                                                         (the body looses them): fall to the doc once it has
--                                                         settled (reconcile.spendableCut), rise only
--                                                         by what the doc gained (reconcile.spendableWant)
--   item condition / charge / soul                both    first doc seeds; then only stacks whose client
--                                                         stamp (itemStatesV) is newer than applied
--   factions (rank, reputation, expelled)         client  every doc
--   bounty                                        server  the newest server statement in arrival order
--                                                         (this doc's or a later CrimeUpdate's)
-- Not in the doc: equipment (MP_Equip), active effects (AvatarActiveSpells ops), pose/stance/
-- flags (input), death/downed/respawn (AvatarResurrect, mpAvatarDowned), werewolf/vampire look
-- (the appearance relay rebuilds the body), level progress / reputation / werewolf kills (stored
-- for the owner, never applied here), encumbrance (derived).
-- OT3-789 (s728 on d28601ee): THE ENGINE HANDS OUT RECORDS, NOT TABLES. pairs() over
-- types.Actor.spells(o) yields ESM::Spell USERDATA (magicbindings.cpp ipairsForArray); the
-- `type(sp) == 'table' and sp.id or sp` read kept the userdata itself as the key, so no listed
-- spell ever read as present: every add was "retried" five times and logged "did not take after 5
-- adds" for every spell of every avatar (racial abilities on every join, all the vampire
-- spells after a respawn) though the add had landed, and the first doc's shed compared userdata
-- with id strings. The id is the record's `id`, whatever the value is.
function M.spellIdOf(sp)
    if type(sp) == 'string' then return sp end
    local ok, id = pcall(function() return sp.id end)
    return (ok and type(id) == 'string') and id or nil
end
-- Finding 620: player id (string) -> { [actor record id] = fight }: the actors each character calmed
-- from afar (the server's AvatarCalms, the whole table each time). Laid on the body by applyAvatarDoc,
-- and at once when the table changes.
local avatarCalms = {}
local function applyCalms(id, obj)
    if mp.setAvatarCalms then pcall(mp.setAvatarCalms, obj, avatarCalms[string.format('%.0f', id)]) end
end
-- Finding 2556: player id (string) -> { objects }: whom a quest has set on each player, or on a friend beside them (the server's
-- QuestFoes, the whole table each time). He may stand calm until his fight goes on; a blow at him is no assault.
local questFoes = {}
local function applyFoes(id, obj)
    if mp.setAvatarFoes then pcall(mp.setAvatarFoes, obj, questFoes[string.format('%.0f', id)]) end
end
-- THE MARKS THE ENGINE KEEPS FOR A REGISTERED BODY ONLY (mwmp/puppets.cpp looks each one up in the
-- avatar registry). Laid by applyAvatarDoc, and again when the body registers (mpAvatarActive, finding 676).
local function layMarks(id, obj, doc)
    -- The bounty rides the doc, and the avatar is who the world should hold responsible for it.
    -- Seeded here as well as on live CrimeUpdate, so a player who arrives ALREADY wanted is
    -- pursued on sight instead of only after their next offence.
    -- The NEWEST server statement, not this doc's copy (OT3-278, quests.avatarBountyFor): the
    -- doc is applied a frame after it arrived, and a CrimeUpdate in between is newer.
    pcall(function() mp.setAvatarBounty(obj, quests.avatarBountyFor(id, doc.bounty or 0)) end)
    applyCalms(id, obj) -- finding 620
    applyFoes(id, obj) -- finding 2556
    -- OT3-348: a known werewolf is one to the NPCs here too (their PCKnownWerewolf, never ours).
    if mp.setAvatarKnownWerewolf then pcall(mp.setAvatarKnownWerewolf, obj, doc.kw == 1) end
    -- Finding 596: the claws of its werewolf form (nil = the game's own).
    if mp.setAvatarClawMult then pcall(mp.setAvatarClawMult, obj, tonumber(doc.claw)) end
end
local function applyAvatarDoc(id)
    local doc = avatarDocs[id]
    local p = puppets and puppets[id]
    if not doc or not p or not p.obj or not p.obj:isValid() then return end
    local obj = p.obj
    layMarks(id, obj, doc)
    -- crime-law F2: this body's crime marks are its CHARACTER's (`ck`), so a relog's new body
    -- inherits them and a fine paid now calms the witnesses of the old one.
    if type(doc.ck) == 'string' and doc.ck ~= '' and mp.setAvatarKey then pcall(mp.setAvatarKey, obj, doc.ck) end
    if actors.pushPersonals then actors.pushPersonals(id, obj) end -- finding 564: how the NPCs feel about this character
    -- Faction ranks too (#145): an NPC's aggression toward the avatar reads ITS memberships,
    -- and an avatar in no faction was a stranger to every guild hall its owner belongs to.
    if type(doc.factions) == 'table' then
        local list = {}
        for fid, f in pairs(doc.factions) do
            if type(f) == 'table' and (f.rank or 1) >= 1 then -- finding 1160: rank 0 = a name with them, no membership
                list[#list + 1] = { id = fid, rank = f.rank or 1, reputation = f.reputation or 0, expelled = f.expelled == true }
            end
        end
        if #list > 0 then pcall(function() mp.setAvatarFactions(obj, list) end) end
    end
    -- Stats first: a fight against a default-statted mannequin is the bug this fixes.
    -- IN THE AVATAR'S OWN SCRIPT. Every stat setter in mwlua/stats.cpp is Self-gated
    -- ("Allowed only in local scripts for 'openmw.self'"); writing them from here threw on
    -- the first line, and the pcall that used to wrap this block swallowed it -- so the
    -- avatar stayed the level-1 template it was built from: attributes, skills, level and
    -- the HEALTH POOL. A level-20 player's avatar had a level-1 body's bars.
    -- Marked `doc` (OT3-278): avatar.lua takes current bars from the first doc a body gets only.
    local st = { doc = true }
    for k, v in pairs(doc.stats or {}) do st[k] = v end
    -- OT3-501 A HANDOVER DOC SEEDS AGAIN. With several sim peers (regions, cluster slots) every
    -- one of them keeps a body of the player, and only the peer that holds the player's cell
    -- owns its bars; the others' bodies stand at whatever their first doc said (damage on them
    -- is cancelled and routed away, avatar.lua `border`). When THIS peer becomes the canonical
    -- one (the player crossed onto its cells, a cluster was handed or failed over to it), the
    -- server sends the doc marked `handover`, carrying the previous peer's last bar report and
    -- the owner's damage mirror: the body takes them as a first doc would, instead of reporting
    -- its own stale bars as the truth (a player at 20 health crossed a border and was at full).
    -- Once: the held doc is re-applied on every later mark.
    if doc.handover then st.reseed = true; doc.handover = nil end
    pcall(function() obj:sendEvent('mpAvatarStats', st) end)
    -- ADDED ONCE (OT3-278): a spell an earlier doc already granted THIS body and the body no
    -- longer has was taken off here -- a disease cured by the owner's relayed Cure effect --
    -- and the record lists it until the owner's own spellbook report lands; re-adding it gave
    -- the disease back for that window. So: everything on a body's first doc, afterwards only
    -- what is new to the doc (reconcile.spellsToShed is the other half).
    local prevG = avatarDocGranted[id]
    local prevGrant = (prevG and prevG.obj == obj.id) and prevG.spells or nil
    -- OT3-1063 finding 050: by the engine's id for the record (worldmp.toLocal). A spell the
    -- player made at a spellmaker is a server record (`mp_spell_N`) this engine registered under
    -- its own generated id; adding the wire id added nothing, five times, and the body never
    -- carried a made spell ("did not take after 5 adds" for every crafted spell, every join).
    for _, sid in ipairs(doc.spells or {}) do
        if prevGrant == nil or not prevGrant[sid] then
            pcall(function() types.Actor.spells(obj):add(worldmp.toLocal(sid)) end)
            M.noteSpellAdd(id, obj, sid)
        end
    end
    -- INVENTORY: the doc is the avatar's truth. reconcile.lua grants the shortfall and sheds the
    -- surplus and every record the doc does not list -- the template NPC's own kit included (the
    -- body is built from an NPC record that brings its sword and spells) -- counting what is
    -- still in flight this frame, so two docs in one slow peer frame converge instead of
    -- stacking (backlog 507). What the owner has EQUIPPED is kept: pushEquipmentToPuppet
    -- fabricates an item for a slot the doc's list may not mention, and stripping it left an
    -- unarmed avatar. `nil` means "not synced yet" and sheds nothing; an EMPTY list is a real
    -- statement ("this player carries nothing") and does. THE PLACEHOLDER BAN (Phase 2b): an
    -- item that cannot be built is loud and simply absent -- a stand-in weapon computes the
    -- wrong damage.
    pcall(function()
        local inventory = types.Actor.inventory(obj)
        local key = 'p:' .. kit.idKey(id)
        local items = {}
        for _, entry in ipairs(doc.inventory or {}) do
            local rid = worldmp.toLocal(entry.id)
            -- OT3-629: a bound record is never granted from a doc (an old doc or a folded credit
            -- may still list one): that would be a permanent copy beside the effect's own.
            if not shared.isBoundRecord(core, rid) then items[#items + 1] = { id = rid, n = entry.n or 1 } end
        end
        -- What the body spends by itself is not re-granted from a doc that predates the shot
        -- (OT3-278, reconcile.spendableWant); a new body takes the doc as it is.
        local counts = {}
        for _, e in ipairs(items) do counts[e.id] = (counts[e.id] or 0) + e.n end
        local prevC = avatarDocCounts[id]
        local prevCounts = (prevC and prevC.obj == obj.id) and prevC.counts or nil
        if prevCounts then
            -- Finding 535: a lower count waits until the shot it may be has left (spendableCut).
            local w = M.spendWait[id]
            if not w or w.obj ~= obj.id then w = { obj = obj.id, at = {} }; M.spendWait[id] = w end
            local nowS = core.getRealTime()
            for _, e in ipairs(items) do
                if isSpendable(e.id) then
                    local held = reconcile.held(inventory, key, e.id)
                    e.n = reconcile.spendableCut(w.at, e.id, reconcile.spendableWant(e.n, prevCounts[e.id], held),
                        e.n < (prevCounts[e.id] or 0), held, nowS)
                end
            end
            -- ...and the last one: the doc no longer lists the record at all.
            if doc.inventory ~= nil then
                local gone = {}
                for rid in pairs(prevCounts) do if not counts[rid] and isSpendable(rid) then gone[rid] = true end end
                for rid in pairs(w.at) do if not counts[rid] then gone[rid] = true end end
                for rid in pairs(gone) do
                    local n = reconcile.spendableCut(w.at, rid, 0, prevCounts[rid] ~= nil, reconcile.held(inventory, key, rid), nowS)
                    if n > 0 then items[#items + 1] = { id = rid, n = n } end
                end
            end
        end
        local prevSouls = prevCounts and prevC.souls or nil -- finding 2423
        if doc.inventory ~= nil then avatarDocCounts[id] = { obj = obj.id, counts = counts, souls = prevSouls } end
        local keep = {}
        local eq = remoteIdentity[id] and remoteIdentity[id].equipment
        for _, recordId in pairs((eq and eq.slots) or {}) do keep[worldmp.toLocal(recordId)] = true end
        -- OT3-629 (s454): what the body's own running Bound effect conjured is kept for as long
        -- as the effect runs, whatever the relayed equipment says; the engine takes it back at
        -- expiry, and with the effect gone the next pass sheds any copy left.
        for rid in pairs(shared.conjuredBoundRecords(core, types.Actor.activeSpells(obj))) do keep[rid] = true end
        -- OT3-1475: the doc's states, so a surplus sheds the stack the owner gave up, not a filled gem.
        local docStates = {}
        for recId, bucket in pairs(doc.itemStates or {}) do
            local lb = {}
            for i, st in ipairs(bucket) do
                lb[i] = { n = st.n, condition = st.condition, charge = st.charge, soul = st.soul }
            end
            docStates[worldmp.toLocal(recId)] = lb
        end
        local gone, souls = reconcile.soulsGone(prevSouls, docStates)
        local r = reconcile.reconcileInventory({
            inventory = inventory, items = items, key = key, keep = keep, shed = doc.inventory ~= nil, gone = gone,
            states = docStates, itemData = types.Item.itemData,
            createObject = function(rid, n) return world.createObject(rid, n) end,
            log = function(msg) print('[mp] avatar #' .. tostring(id) .. ' ' .. msg) end,
        })
        if doc.inventory ~= nil and not r.pending then avatarDocCounts[id].souls = souls end -- a surplus still to go asks again
        for _, rid in ipairs(r.unresolved) do
            print('[mp] AVATAR ITEM UNRESOLVABLE for #' .. tostring(id) .. ': ' .. tostring(rid))
            mp.set('avatarUnresolvable', tostring(rid))
        end
        -- Per-item state onto what has LANDED; a record still in flight gets its state on the
        -- pass that finds it there. Idempotent: a layout already applied splits nothing.
        -- SEEDED ONCE, THEN ONLY NEWER CLIENT CHANGES (OT3-278, reconcile.itemStatesToApply):
        -- the doc's wear/charge is the server's copy of this body's last report, so after the
        -- first doc only a stack the client changed since (repair, recharge, a new stack) is
        -- written. The gate belongs to THIS body: a rebuilt one is seeded again.
        local sg = avatarStateGate[id]
        if not sg or sg.obj ~= obj.id then sg = { obj = obj.id, v = nil }; avatarStateGate[id] = sg end
        local statesV = doc.itemStatesV or {}
        for recId, bucket in pairs(doc.itemStates or {}) do
            local b = reconcile.itemStatesToApply(bucket, statesV[recId], sg.v)
            if b then
                pcall(reconcile.emptyStars, inventory, worldmp.toLocal(recId), bucket, types.Item.itemData)
                pcall(applyItemStates, inventory, worldmp.toLocal(recId), b, key)
            end
        end
        -- What the shed left the body able to do, read a frame later (backlog 507).
        if r.removed > 0 then shedProbeAt[id] = core.getRealTime() + 1.0 end
        -- Not finished while anything is in flight: again next frame, and it converges. The
        -- state gate advances only on a pass with nothing in flight: the pass that finds the
        -- last stack landed is the one that writes its seed or its repair.
        if r.pending or reconcile.anyInFlight(key) then avatarDocDirty[id] = true
        else sg.v = math.max(sg.v or 0, reconcile.maxStateV(statesV)) end
    end)
    if doc.spells ~= nil then
    pcall(function()
        -- The doc names records by wire id, the body by this engine's (finding 050): a made
        -- spell is kept under both, or the next doc took it off as one no doc listed.
        local keep = {}
        for _, sid in ipairs(doc.spells) do keep[sid] = true; keep[worldmp.toLocal(sid)] = true end
        local spells = types.Actor.spells(obj)
        local present = {}
        for _, sp in pairs(spells) do
            local sid = M.spellIdOf(sp)
            if sid then present[sid] = true end
        end
        -- Racial/birthsign abilities ride the doc's spell list (identity.lua snapshots them as
        -- spells), so on a body's first doc anything absent is the template's. After that only
        -- what an earlier doc granted is shed: a disease this body caught on the peer is not
        -- the record's to drop before the server has even heard of it (reconcile.spellsToShed).
        local prev = avatarDocGranted[id]
        local prevSet = (prev and prev.obj == obj.id) and prev.spells or nil
        for _, sid in ipairs(reconcile.spellsToShed(present, keep, prevSet)) do
            pcall(function() spells:remove(sid) end)
        end
        avatarDocGranted[id] = { obj = obj.id, spells = keep }
    end)
    end
    if doc.spells ~= nil then avatarDocAppliedGen[id] = reconcile.generation() end
    mp.set('avatarApplied', tostring(id))
    -- RE-BIND THE HANDS TO THE RECONCILED STACKS. The equipment push can arrive before the
    -- inventory doc and fabricates a single item for an empty slot; the doc then grants the
    -- real stack beside it. An avatar whose quiver slot still pointed at that lone arrow
    -- loosed exactly one shot and then stood there with 19 in the pack (s138).
    pushEquipmentToPuppet(id)
end

-- A RESTORE OR CURE THE OWNER'S ENGINE DID (OT3-300; playerstate.ts AvatarRestore). Two halves:
--  * the HELD DOC: its current bars and attribute damage only ever seed a body's first doc, so a
--    gain or cure that lands while no body is built from it yet (a cell handover: the seed came,
--    the body spawns next frame) went nowhere and the new body came up at the pre-restore bars.
--    Folded into the doc, it is in the seed; a body already seeded ignores the doc's `c` anyway.
--  * the BODY: `ad` = { attr = { to, by } } lowers that attribute's damage by at most `by` and
--    not below `to` (avatar.lua damageCure: a relayed Restore that already healed it is not
--    counted twice); `cure` = { spellId, ... } takes those spells off the body whether or not a
--    doc granted them (a disease caught here and cured by a shrine or a dialogue service).
function M.applyRestore(id, data)
    if type(data) ~= 'table' then return end
    local doc = avatarDocs[id]
    if doc then
        local dyn = doc.stats and doc.stats.dynamic
        for _, k in ipairs({ 'hp', 'mp', 'ft' }) do
            local r, d = data[k], dyn and dyn[k]
            -- OT3-620 (s446 on ee5bc661): A RAISED MAXIMUM IS THE DOC'S TOO. The base rode to the
            -- body and nowhere else, and the held doc is applied again whenever the body is rebuilt
            -- or an inventory reconcile is in flight (applyAvatarDoc: "bases always land"): each
            -- time the body went back to the join-time maximum, its next report wrote that into
            -- the server's record, and every later +60 step was refused from it (hp 35 -> 460 ..
            -- 640 while toughened): the ladder never stuck, and A fought at 35.
            if type(r) == 'table' and type(r.b) == 'number' and type(d) == 'table' then d.b = r.b end
            if type(r) == 'table' and type(r.g) == 'number' and type(d) == 'table' and type(d.c) == 'number' then
                local cap = (type(r.b) == 'number' and r.b) or d.b or math.huge
                d.c = math.max(0, math.min(cap, d.c + r.g))
            end
        end
        local attrs = doc.stats and doc.stats.attributes
        if type(data.ad) == 'table' and type(attrs) == 'table' then
            for a, c in pairs(data.ad) do
                local cur = attrs[a .. '_damage']
                if type(cur) == 'number' and type(c) == 'table' then
                    attrs[a .. '_damage'] = shared.damageAfterCure(cur, c.to, c.by)
                end
            end
        end
        if type(data.cure) == 'table' and type(doc.spells) == 'table' then
            local gone = {}
            for _, sid in ipairs(data.cure) do gone[sid] = true end
            local keep = {}
            for _, sid in ipairs(doc.spells) do if not gone[sid] then keep[#keep + 1] = sid end end
            doc.spells = keep
        end
    end
    local p = puppets and puppets[id]
    if not (p and p.obj and p.obj:isValid()) then return end
    if type(data.ad) == 'table' then
        pcall(function() p.obj:sendEvent('mpAvatarStats', { damageCure = data.ad }) end)
    end
    if type(data.cure) == 'table' then
        local obj = p.obj
        local granted = avatarDocGranted[id]
        for _, net in ipairs(data.cure) do
            local sid = worldmp.toLocal(net)
            pcall(function() types.Actor.spells(obj):remove(sid) end)
            if granted and granted.obj == obj.id and granted.spells then granted.spells[net] = nil; granted.spells[sid] = nil end
            M.forgetSpellAdd(id, net)
            -- Reportable again if the world gives it back later (avatarEffectsTick).
            local rep = M.avatarSpellsReported and M.avatarSpellsReported[id]
            if rep then rep[sid] = nil end
        end
    end
end

-- What a body that is about to be rebuilt holds that only the peer knows (OT3-278): its current
-- bars and its attribute damage, as an mpAvatarStats body (not marked `doc`, so it lands on the
-- new body after the doc's seed). global.lua rebuildPuppet hands it to the replacement.
local CARRY_ATTRS = { 'strength', 'intelligence', 'willpower', 'agility', 'speed', 'endurance', 'personality', 'luck' }
function M.carryBodyState(obj)
    local out = { dynamic = {}, attributes = {} }
    local ok = pcall(function()
        local d = types.Actor.stats.dynamic
        -- Without its effects' points: they are put on the new body again (finding 1126).
        local hp = d.health(obj)
        out.dynamic.hp = { c = hp.current > 0 and math.max(1, shared.barWithout(types.Actor, obj, 'health', hp)) or hp.current }
        out.dynamic.mp = { c = shared.barWithout(types.Actor, obj, 'magicka', d.magicka(obj)) }
        out.dynamic.ft = { c = shared.barWithout(types.Actor, obj, 'fatigue', d.fatigue(obj)) }
        for _, a in ipairs(CARRY_ATTRS) do
            local st = types.Actor.stats.attributes[a]
            if st then out.attributes[a .. '_damage'] = st(obj).damage or 0 end
        end
    end)
    -- OT3-448: skill damage too (avatar.lua applies `<skill>_damage` keys), 0 included so the
    -- doc's older figure is not what the new body keeps. Its own pcall: a creature body has no
    -- skills, and a failure here must not cost the bars and attributes above.
    if ok then
        pcall(function()
            if not types.NPC.objectIsInstance(obj) then return end
            local sk = {}
            for _, rec in ipairs(core.stats.Skill.records) do
                local st = types.NPC.stats.skills[rec.id]
                if st then sk[rec.id .. '_damage'] = st(obj).damage or 0 end
            end
            out.skills = sk
        end)
    end
    return ok and out or nil
end

-- A SPELL ADD THAT DID NOT TAKE IS TRIED AGAIN, A FEW TIMES (OT3-300). Since OT3-278 a doc adds
-- a spell only when it is new to the doc, so an add that failed (a record not registered on this
-- engine yet, a body not ready) stayed missing until the body was rebuilt. Each add is checked
-- once it can have landed (adds apply at the end of the frame, magicbindings.cpp); still absent,
-- it is added again, up to SPELL_ADD_TRIES, then said once and dropped. Cleared when the body has
-- it, when the doc stops listing it, on a cure (applyRestore) and on a new body.
local SPELL_ADD_CHECK_S, SPELL_ADD_TRIES = 0.5, 5
local spellAddPending = {} -- id -> { obj = body id, spells = { sid -> { tries, at } } }
function M.noteSpellAdd(id, obj, sid)
    local e = spellAddPending[id]
    if not e or e.obj ~= obj.id then e = { obj = obj.id, spells = {} }; spellAddPending[id] = e end
    if not e.spells[sid] then e.spells[sid] = { tries = 1, at = core.getRealTime() + SPELL_ADD_CHECK_S } end
end
function M.forgetSpellAdd(id, sid)
    local e = spellAddPending[id]
    if e then e.spells[sid] = nil end
end
local function spellAddRetryTick(now)
    for id, e in pairs(spellAddPending) do
        local p = puppets and puppets[id]
        local obj = p and p.obj
        if not (obj and obj:isValid() and obj.id == e.obj) then spellAddPending[id] = nil
        else
            local listed = {}
            for _, sid in ipairs((avatarDocs[id] and avatarDocs[id].spells) or {}) do listed[sid] = true end
            local present = {}
            pcall(function()
                for _, sp in pairs(types.Actor.spells(obj)) do
                    local sid = M.spellIdOf(sp)
                    if sid then present[sid] = true end
                end
            end)
            local left = false
            for sid, st in pairs(e.spells) do
                if present[worldmp.toLocal(sid)] or present[sid] or not listed[sid] then e.spells[sid] = nil
                elseif now >= st.at then
                    if st.tries >= SPELL_ADD_TRIES then
                        print(string.format('[mp] avatar #%s: spell %s did not take after %d adds; left off this body', tostring(id), tostring(sid), st.tries))
                        e.spells[sid] = nil
                    else
                        pcall(function() types.Actor.spells(obj):add(worldmp.toLocal(sid)) end)
                        st.tries, st.at = st.tries + 1, now + SPELL_ADD_CHECK_S * st.tries
                        left = true
                    end
                else left = true end
            end
            if not left then spellAddPending[id] = nil end
        end
    end
end
M.spellAddPending = spellAddPending

-- One apply per avatar per frame, with the latest doc (MP_AvatarState only marks). Keys are
-- collected first: a pass may mark its own avatar dirty again for the next frame.
local function avatarDocTick()
    local ids = {}
    for id in pairs(avatarDocDirty) do ids[#ids + 1] = id end
    -- CLEARED IN PLACE (OT3-278): global.lua marks M.avatarDocDirty, this same table.
    -- Rebinding the local to a fresh table orphaned it after the first tick: every later
    -- MP_AvatarState went into a table nobody read, so only the doc already held when the
    -- body spawned ever landed (a mid-session setskill never reached the avatar's hit roll).
    -- OT3-278: EACH DOC ISOLATED. All flags were cleared, then every doc applied in one chain:
    -- one throwing doc skipped the rest of the frame's docs until their next state arrived.
    -- The flag is cleared before its own apply (the apply may mark it again: still in flight);
    -- a doc that throws is marked again and tried on later frames, AVATAR_DOC_TRIES at most.
    for _, id in ipairs(ids) do
        avatarDocDirty[id] = nil
        if guard.entry('avatarDocTick', applyAvatarDoc, id) then avatarDocFails[id] = nil
        else
            local n = (avatarDocFails[id] or 0) + 1
            if n < AVATAR_DOC_TRIES then avatarDocFails[id] = n; avatarDocDirty[id] = true
            else avatarDocFails[id] = nil end -- given up until the next state for this avatar
        end
    end
    if next(spellAddPending) ~= nil then guard.step('av.spellAddRetryTick', spellAddRetryTick, core.getRealTime()) end
end

-- Phase 3 (peer only): stream the authoritative avatar poses back. mp.sendAvatarMoveBatch
-- -> 0x0105 -> the server fans out 0x0101 to everyone and 0x0103 (with lastInputSeq) to
-- each owner. Sent fresh every pass — a stale pose is a rubber-band on the wrong side.
-- HARNESS DIAGNOSTIC (peer): say what the engine thinks of a submerged avatar's drowning
-- inputs. The only window into the peer's side of s149 — but this ships in production Lua
-- and every line is a sync append to the peer's log, so once per 10 s, not once a second.
local DROWN_PROBE_EVERY = 10
local drownSaidAt = 0
local function avatarDrownProbe(now)
    if now - drownSaidAt < DROWN_PROBE_EVERY then return end
    drownSaidAt = now
    for id, p in pairs(puppets) do
        if p.obj and p.obj:isValid() then
            local ok, d = pcall(mp.drownState, p.obj)
            if ok and d and d.submerged then
                local okh, hp = pcall(function() return types.Actor.stats.dynamic.health(p.obj).current end)
                -- OT3-892: WHERE. s712 on 2771453d: dbh-a's avatar drowned in Old Mournhold: Manor
                -- District (water at z -800) 11 s after a follow-teleport to z 803, with no landing
                -- said: it fell through the floor, and nothing told where it lay.
                local okp, where = pcall(function()
                    local pos = p.obj.position
                    return string.format('(%.0f,%.0f,%.0f) in %s', pos.x, pos.y, pos.z, tostring(p.obj.cell and p.obj.cell.name or '?'))
                end)
                print(string.format('[mp] avatar #%s submerged: breath=%s hp=%s god=%s wb=%s inRange=%s ai=%s dead=%s at %s', guard.int(id),
                    tostring(d.breath), tostring(okh and hp or '?'), tostring(d.godmode), tostring(d.waterBreathing), tostring(d.inRange), tostring(d.aiActive), tostring(d.dead),
                    okp and where or '?'))
            end
        end
    end
end

-- HARNESS DIAGNOSTIC (peer): the fall the avatar took, and what it cost. Three sweeps of
-- s147 showed the peer's bar unmoved after a 1300-unit fall and reading could not say
-- whether the avatar ever left the ground on the peer, or landed and was not charged.
-- The ground read lives in avatar.lua (backlog 341: types.Actor.isOnGround takes an LObject;
-- this script's GObject was rejected, so the probe never fired); it reports mpAvatarLanded.
local function avatarLanded(data)
    if not (data and data.obj) then return end
    for id, p in pairs(puppets) do
        if p.obj and p.obj:isValid() and p.obj.id == data.obj.id then
            local okh, hp = pcall(function() return types.Actor.stats.dynamic.health(p.obj).current end)
            print(string.format('[mp] avatar #%s landed from z=%s at z=%s (fell %s) hp=%s', guard.int(id),
                guard.int(data.top), guard.int(data.z), guard.int((tonumber(data.top) or 0) - (tonumber(data.z) or 0)), tostring(okh and hp or '?')))
            return
        end
    end
end

-- WHAT A SHED LEFT THE BODY ABLE TO DO (backlog 507), read a frame after the shed so the
-- engine has applied it. One line per shed: encumbrance against capacity says whether the
-- weight is still the reason the avatar will not walk, and the item line says what is left.
function M.tickSpendWait(now)
    for id, w in pairs(M.spendWait) do
        for _, at in pairs(w.at) do if now >= at then avatarDocDirty[id] = true end end
    end
end
local function shedProbeTick(now)
    M.tickSpendWait(now)
    for id, at in pairs(shedProbeAt) do
        if now >= at then
            shedProbeAt[id] = nil
            local pp = puppets[id]
            if pp and pp.obj and pp.obj:isValid() then
                pcall(function()
                    local held, inv = {}, types.Actor.inventory(pp.obj)
                    for _, item in ipairs(inv:getAll()) do
                        if #held < 8 then held[#held + 1] = string.format("%sx%d", tostring(item.recordId), item.count or 1) end
                    end
                    print(string.format("[mp] avatar #%s a frame after the shed: encumbrance %.0f/%.0f walk %.0f speed %.0f; carrying %s",
                        tostring(id), types.Actor.getEncumbrance(pp.obj), types.Actor.getCapacity(pp.obj),
                        types.Actor.getWalkSpeed(pp.obj), types.Actor.getCurrentSpeed(pp.obj),
                        #held > 0 and table.concat(held, " ") or "nothing"))
                end)
            end
        end
    end
end

-- OT3-895: A PLACED AVATAR THAT FELL THROUGH THE WORLD GOES BACK ON ITS OWNER (fallheal.lua).
-- s712 on 2771453d: dbh-a's avatar fell through Old Mournhold: Manor District after a
-- follow-teleport and drowned in its water at z -800 under an owner who stood still on the floor
-- (no pose, so no placement put it back), and the peer's hp is the player's. Only under the WoW
-- model: there the owner's pose is where the body belongs; otherwise the body is the authority.
local fallheal = require('scripts.mp.fallheal')
local fallHealAt = 0
-- OT3-916: a put-back first asks the body's own script for a floor (avatar.lua mpFindFloor casts
-- the rays: a global script has no physics); the answer (avatarFloor) moves it. No answer within
-- FLOOR_ASK_S (an old script, a body unloaded) puts it on the owner's pose as before.
local FLOOR_ASK_S = 2
local floorAsk = {} -- id -> { at, pose = {x,y,z}, key, line }
local avatarDry = {} -- id -> the last mp.setAvatarDry sent: true/false
local avatarDryObj = {} -- id -> the body it was sent to (a rebuilt body starts unmarked)
local function setDry(id, obj, on)
    if avatarDry[id] == on and avatarDryObj[id] == obj.id then return end
    avatarDry[id], avatarDryObj[id] = on, obj.id
    if mp.setAvatarDry then pcall(mp.setAvatarDry, obj, on) end
end
local function putBackOnSpot(obj, id, ask, spot, how)
    local moved
    if how == 'its owner' then moved = kit.putBackOnOwner(obj, id) else moved = kit.putBackAt(obj, id, spot) end
    print(string.format('[mp] %s -> put back on %s at (%.0f,%.0f,%.0f) (%s in %ss, landed now=%s)', ask.line, how,
        spot.x, spot.y, spot.z, fallheal.heals(id), fallheal.HEAL_WINDOW, tostring(moved)))
end
local function samePose(a, b)
    return a and b and a.x == b.x and a.y == b.y and a.z == b.z
end
-- The floor search answered: { obj, found, x, y, z, tried }.
local function avatarFloor(data)
    if not (data and data.obj) then return end
    for id, p in pairs(puppets) do
        if p.obj and p.obj:isValid() and p.obj.id == data.obj.id then
            local ask = floorAsk[id]
            if not ask then return end
            floorAsk[id] = nil
            local owner = kit.ownerSpot(id, p.obj)
            if not samePose(owner, ask.pose) then return end -- the owner moved: its pose places the body
            if data.found and type(data.z) == 'number' then
                putBackOnSpot(p.obj, id, ask, { x = data.x, y = data.y, z = data.z },
                    string.format('a floor %.0f from its owner (of %s rays)', math.sqrt((data.x - ask.pose.x) ^ 2 + (data.y - ask.pose.y) ^ 2), tostring(data.tried)))
                return
            end
            local safe = fallheal.safeSpot(id, ask.key, ask.pose)
            if safe then putBackOnSpot(p.obj, id, ask, safe, 'the last spot it stood on (no floor near its owner)')
            else putBackOnSpot(p.obj, id, ask, ask.pose, 'its owner') end
            return
        end
    end
end
-- OT3-943: THE OWNER'S OWN WATER (fallheal.ownerWaterLevel). A lever its owner pulled moved the
-- owner's water only (DECISIONS-V2 OT3-943); the owner's client says the level (AvatarWater) and
-- the engine reads it for this body's drowning, swimming and swim level (mp.setAvatarWater,
-- mwworld/waterplane.hpp actorWaterLevel). Said on a change, as one "own water" line.
local ownerWater = {} -- id -> { key, level }: the owner's declared water (MP_AvatarWater)
local avatarWaterSent = {} -- id -> { obj, key, level }: the last mp.setAvatarWater
local ownerWaterAt = 0
local function ownerWaterTick(now)
    if now - ownerWaterAt < 0.5 then return end
    ownerWaterAt = now
    for id, p in pairs(puppets) do
        local obj = p.obj
        if obj and obj:isValid() then
            local _, key, inCell = kit.ownerSpot(id, obj)
            local level = fallheal.ownerWaterLevel(ownerWater[id], key, inCell)
            local sent = avatarWaterSent[id]
            if not sent or sent.obj ~= obj.id or sent.level ~= level or (level ~= nil and sent.key ~= key) then
                if mp.setAvatarWater then pcall(mp.setAvatarWater, obj, level) end
                avatarWaterSent[id] = { obj = obj.id, key = key, level = level }
                if level ~= nil or (sent and sent.level ~= nil) then
                    local okc, cellLevel = pcall(function() return obj.cell.waterLevel end)
                    print(string.format('[mp] avatar #%s own water: %s (the cell\'s own %s) in %s', guard.int(id),
                        level ~= nil and string.format('%.0f', level) or 'cleared',
                        okc and type(cellLevel) == 'number' and string.format('%.0f', cellLevel) or '?', tostring(key)))
                end
            end
        end
    end
end
M.avatarWater = function(data)
    if not (mp.isSystem() and type(data) == 'table' and type(data.id) == 'number') then return end
    if type(data.cellKey) == 'string' and type(data.level) == 'number' and data.level == data.level then
        ownerWater[data.id] = { key = string.lower(data.cellKey), level = data.level }
    else
        ownerWater[data.id] = nil
    end
end
local function fallHealTick(now)
    if not (net.flags and net.flags.clientAuthority == true) then
        for id, p in pairs(puppets) do if avatarDry[id] and p.obj and p.obj:isValid() then setDry(id, p.obj, false) end end
        return
    end
    if now - fallHealAt < fallheal.EVERY then return end
    fallHealAt = now
    for id, p in pairs(puppets) do
        local obj = p.obj
        if obj and obj:isValid() then
            local owner, key, inCell = kit.ownerSpot(id, obj)
            local okb, body = pcall(function() return obj.cell and obj.position or nil end)
            local okd, dead = pcall(types.Actor.isDead, obj)
            -- OT3-916: an owner out of the water by its own game's word: the body does not drown.
            if owner and inCell == true then
                local okw, water = pcall(function()
                    local c = obj.cell
                    if c.hasWater == false then return nil end
                    return c.waterLevel
                end)
                -- OT3-943: against the owner's own water when it declared one for this cell.
                local level = okw and water or nil
                if level ~= nil then level = fallheal.ownerWaterLevel(ownerWater[id], key, inCell) or level end
                setDry(id, obj, fallheal.ownerDry(owner, level))
            elseif owner then
                setDry(id, obj, false)
            end -- mid-teleport (no owner spot): the last word stands
            local verdict = fallheal.judge(id, now, okb and body or nil, owner,
                inCell == true and okd and dead == false, key)
            local ask = floorAsk[id]
            if ask and now - ask.at >= FLOOR_ASK_S then -- no answer: the owner's pose, as before
                floorAsk[id] = nil
                if samePose(owner, ask.pose) then putBackOnSpot(obj, id, ask, ask.pose, 'its owner') end
            end
            if verdict then
                local okw, where = pcall(function() return tostring(obj.cell.name) end)
                local line = string.format('avatar #%s fell through %s: body at (%.0f,%.0f,%.0f), owner at (%.0f,%.0f,%.0f), %.0f below',
                    guard.int(id), okw and where or tostring(key), body.x, body.y, body.z, owner.x, owner.y, owner.z, owner.z - body.z)
                if verdict == 'heal' then
                    floorAsk[id] = { at = now, pose = { x = owner.x, y = owner.y, z = owner.z }, key = key, line = line }
                    local oks = pcall(function() obj:sendEvent('mpFindFloor', { x = owner.x, y = owner.y, z = owner.z }) end)
                    if not oks then floorAsk[id].at = now - FLOOR_ASK_S end -- no script to ask: the next check falls back
                else
                    print(string.format('[mp] %s -> put back %s times in %ss already: held where it is (dry=%s) until the window lets it go back',
                        line, fallheal.MAX_HEALS, fallheal.HEAL_WINDOW, tostring(avatarDry[id] == true)))
                end
            end
        else
            fallheal.forget(id)
            floorAsk[id], avatarDry[id], avatarDryObj[id] = nil, nil, nil
        end
    end
end

local function avatarStreamTick(now)
    if not (mp.isSystem()) then return end
    avatarDrownProbe(now)
    guard.step('av.fallHealTick', fallHealTick, now)
    guard.step('av.ownerWaterTick', ownerWaterTick, now) -- OT3-943
    shedProbeTick(now)
    -- Finding 2033: UNDER THE WOW MODEL NOBODY READS IT. The bodies stand where their owners' poses put them, and
    -- the server drops this stream whole (connection.ts handleAvatarMoveBatch); it was made for every player in every frame.
    if net.flags and net.flags.clientAuthority == true then return end
    if now - avatarStreamAt < AVATAR_STREAM_EVERY then return end
    avatarStreamAt = now
    local entries = {}
    for id, p in pairs(puppets) do
        -- NOT BEFORE THE BODY IS PLACED. createObject + teleport lands at the end of the frame;
        -- in between the object has no cell and its position reads (0,0,0), and a peer that
        -- spawns its avatars the frame it joins (a restart into a full world) streamed that as
        -- each player's first authoritative pose -- a 70,000-unit self snap to the world
        -- origin for everyone with fresh input (s69, #132 / backlog 503).
        if p.obj and p.obj:isValid() and p.obj.cell then
            local ok = pcall(function()
                -- The seq-matched pose while inputs are flowing; the body's own position once they
                -- stop (the avatar coasts, falls, is shoved, and nothing re-stamps it then).
                local ap = appliedPose[id]
                local body = p.obj.position
                local matched = ap and now - ap.at < APPLIED_POSE_FRESH_S
                local pos = matched and ap or body
                local walkSpeed = types.Actor.getWalkSpeed(p.obj)
                -- 0 in the pose of a jump: there it is a take-off speed (finding 577), which this stream does not know.
                local animVel = walkSpeed > 0 and not jumpPending[id] and (types.Actor.getCurrentSpeed(p.obj) / walkSpeed) or 0
                local e = {
                    id = id,
                    lastInputSeq = appliedSeq[id] or 0,
                    x = pos.x, y = pos.y, z = pos.z,
                    yaw = p.obj.rotation:getYaw(),
                    pitch = p.obj.rotation:getPitch(),
                    -- bit 3: the avatar is attacking (its owner's use bit reached it). Rides
                    -- the pose flags so the owner's state batch -- and every observer's move
                    -- batch -- carries it; player.lua mirrors it as selfFlags for s67.
                    -- bit 4: weapon drawn, so every observer's puppet shows the same posture.
                    flags = (lastInputFlags[id] or 0) % 4 -- bits 0-1: run, sneak (owner's input)
                        + (jumpPending[id] and 4 or 0) -- bit 2: a latched jump edge
                        + ((avatarUsing[id] or usePending[id]) and 8 or 0)
                        + (types.Actor.getStance(p.obj) == types.Actor.STANCE.Weapon and 16 or 0)
                        -- bit 5 from the OWNER's input: the avatar deliberately never enters
                        -- the spell stance (avatar.lua -- it must never cast), so its own
                        -- stance can never say "spell ready"; the friend's screen still should.
                        + (math.floor((lastInputFlags[id] or 0) / 32) % 2 == 1 and 32 or 0),
                    animVel = animVel,
                }
                if matched and #entries < 254 then
                    entries[#entries + 1] = { id = id, lastInputSeq = e.lastInputSeq, x = body.x, y = body.y, z = body.z,
                        yaw = e.yaw, pitch = e.pitch, flags = e.flags + POSE_OBSERVER_BIT, animVel = animVel }
                end
                entries[#entries + 1] = e
            end)
            -- On a throw the entry was never appended (the constructor is what threw), so
            -- `entries[#entries] = nil` used to delete the PREVIOUS player's pose instead.
            if ok then jumpPending[id] = nil; usePending[id] = nil end
        end
    end
    if #entries > 0 then mp.sendAvatarMoveBatch(entries) end
end

-- Phase 4A: the peer reports each avatar's dynamic stats back to the server, which owns the
-- character doc and forwards the owner their own bars (MP_SelfStats). This replaces the
-- client asserting its own hp/mp/ft while the input tier is driving: damage the avatar takes
-- on the peer (NPC swings, falls, spells) is what everyone -- including the owner -- sees.
local avatarStatsAt = 0
local AVATAR_STATS_EVERY = 0.25
local deadMismatchAt = {} -- id -> last time the isDead/hp mismatch was said
local avatarStatsLast = {} -- id -> serialized last report (diff suppression)
local avatarStatsSentAt = {} -- id -> last SEND time: dropped is not the same as unchanged
local avatarStatsAnnounced = false
M.statsHoldUntil = {} -- OT3-294: id -> realtime; downedRevive sets it
local AVATAR_STATS_REFRESH_S = 3.0

-- Finding 2675: THE CRY OF A STRUCK PLAYER. The blow lands on the body here, and its engine rolls the odds and picks the line as for
-- anybody (npc.cpp onHit), to a headless engine. The file goes out with the bars that fell, to the player and to who stands near.
M.cries = {} -- id -> the file, until the next report
function M.noteCry(d)
    if not (mp.isSystem() and type(d) == 'table' and d.rec == 'hit' and d.actor and type(d.file) == 'string') then return false end
    for id, p in pairs(puppets) do
        if p.obj and p.obj.id == d.actor.id then M.cries[id] = d.file return true end
    end
    return false
end
-- Finding 2781: and the armour the blow met, by the engine's own roll here (omw/combat/local.lua applyArmor), as finding 2100 has it for
-- everybody else.
M.rings = {} -- id -> the sound, until the next report
function M.noteArmour(obj, sound)
    for id, p in pairs(puppets) do
        if p.obj and p.obj.id == obj.id then M.rings[id] = sound return true end
    end
    return false
end

local function avatarStatsTick(now)
    if not (mp.isSystem()) then return end
    if now - avatarStatsAt < AVATAR_STATS_EVERY then return end
    avatarStatsAt = now
    local entries = {}
    for id, p in pairs(puppets) do
        -- OT3-294: not the frame or two between a revive's resurrect (full bar) and its hp landing
        if p.obj and p.obj:isValid() and not ((M.statsHoldUntil[id] or 0) > now) then
            local ok, entry = pcall(function()
                local d = types.Actor.stats.dynamic
                local hp, m, ft = d.health(p.obj), d.magicka(p.obj), d.fatigue(p.obj)
                -- HARNESS DIAGNOSTIC (s22 #178): a body the engine holds DEAD while its bar reads
                -- above zero floats to the surface and never drowns on; the server then refuses
                -- its PlayerDeath (hp > 0). Say so once a second, with what wrote the bar.
                local okd, isDead = pcall(types.Actor.isDead, p.obj)
                if okd and (isDead == true) ~= (hp.current < 1) and now - (deadMismatchAt[id] or 0) >= 1 then
                    deadMismatchAt[id] = now
                    print(string.format('[mp] avatar #%s dead-latch mismatch: isDead=%s hp=%.1f/%.1f', tostring(id), tostring(isDead), hp.current, hp.base))
                end
                M.clearDeadLatch(id, p.obj, okd and isDead == true, hp.current, now)
                -- `m`, `e` (findings 245, 1126): the maximum with a Fortify on this body, the owner's or a
                -- friend's (the server caps the owner's claims there, not at the base: a cast from a
                -- fortified pool was free), and the points of `c` that are the effects' own.
                local function bar(s, stat)
                    local fort, drain = shared.barEffects(types.Actor, p.obj, stat)
                    return { c = s.current, b = s.base, m = s.base + fort, e = fort ~= drain and fort - drain or nil }
                end
                return { id = id,
                    hp = bar(hp, 'health'), mp = bar(m, 'magicka'), ft = bar(ft, 'fatigue'),
                    -- Backlog 73: knocked down here = the owner must stop walking (player.lua).
                    -- ...or PARALYZED: a placed avatar no longer freezes its owner by refusing to
                    -- move, so the owner walked on (and dragged it) until the 1 Hz effect relay.
                    -- Finding 427: isFloored, not isKnockedDown, which counts the stagger of every blow:
                    -- the owner's feet stopped for most of a fight, as they never do in the game.
                    kd = ((mp.isFloored(p.obj)) == true or (function()
                        local ok, e = pcall(function() return types.Actor.activeEffects(p.obj):getEffect('paralyze') end)
                        return ok and e ~= nil and (e.magnitude or 0) > 0
                    end)()) or nil,
                    -- OT3-1063 finding 382: the body's own knockdown, without the paralysis above:
                    -- the server hands it to the friends watching, whose copy lies down too.
                    kdb = mp.isFloored(p.obj) == true or nil,
                    -- #314: a werewolf's kills land on the avatar's NpcStats here, on the peer;
                    -- report the count so the doc keeps it and the owner's dialogue sees it.
                    wk = (function()
                        local okw, n = pcall(function() return types.NPC.getWerewolfKills(p.obj) end)
                        return okw and type(n) == 'number' and n > 0 and n or nil
                    end)(),
                    -- Backlog 312: a block since the last report; the owner plays its sound.
                    blk = (function() local s = mp.takeBlock(p.obj); return s ~= '' and s or nil end)(),
                    cry = hp.current >= 1 and M.cries[id] or nil, -- finding 2675
                    arm = M.rings[id], -- finding 2781: with the killing blow too
                    -- Finding 1373: a spell fully resisted since the last report; the owner is told.
                    rs = (function() local s = mp.takeResisted and mp.takeResisted(p.obj) or ''; return s ~= '' and s or nil end)() }
            end)
            M.cries[id], M.rings[id] = nil, nil
            if ok and entry then
                local key = string.format('%d:%.1f/%.1f %.1f/%.1f %.1f/%.1f %s', entry.id,
                    entry.hp.c, entry.hp.b, entry.mp.c, entry.mp.b, entry.ft.c, entry.ft.b, tostring(entry.kd)) .. ':' .. tostring(entry.wk) .. ':' .. tostring(entry.kdb)
                -- Diff for cadence, REFRESH for correctness: the server may drop a report
                -- (the owner's input tier not warmed up yet, a teleport race), and a dropped
                -- report the diff never retries is a player whose bars freeze forever.
                -- A block is an event, not a state: it always goes out. So is a resisted spell.
                -- Finding 1925: so is "held down": the owner takes silence for "up again" after half a second.
                if entry.blk or entry.rs or entry.kd or avatarStatsLast[id] ~= key or entry.cry or entry.arm
                    or now - (avatarStatsSentAt[id] or 0) >= AVATAR_STATS_REFRESH_S then
                    avatarStatsLast[id] = key
                    avatarStatsSentAt[id] = now
                    entries[#entries + 1] = entry
                end
            end
        end
    end
    if #entries > 0 then
        if not avatarStatsAnnounced then
            avatarStatsAnnounced = true
            print(string.format('[mp] avatar stats reporting began (%d entr%s)', #entries,
                #entries == 1 and 'y' or 'ies'))
        end
        mp.sendEvent('AvatarStatsBatch', { entries = entries })
    end
end

-- Phase 4D: the peer reports each avatar's item STATES (wear / enchantment charge / soul).
-- It swings the weapon now (4C), so the peer is where wear happens; the owner's client only
-- learns of it through this. Same doc shape the server persists (record id -> positional
-- bucket), diffed, with the same refresh-for-correctness rule as the bars.
-- Finding 614: EACH BODY ON ITS OWN BEAT, not every body in the frame a shared timer runs out: 100
-- packs of 60 stacks took 39 ms in that one frame, and every NPC waited for it. True when `id`'s own
-- turn has come; the first is within `every` of the body, and a peer that builds all its avatars at
-- once (a restart) spreads them by their id.
function M.beatDue(book, id, now, every)
    local at = book[id]
    if at == nil then
        book[id] = now + every * ((id * 0.618034) % 1)
        return false
    end
    if now < at then return false end
    book[id] = math.max(at + every, now + every * 0.5) -- keeps its phase; after a hitch, no burst
    return true
end
M.itemStatesBeat, M.effectsBeat = {}, {} -- id -> its next turn (dropped with the body: global.lua)

local AVATAR_ITEMSTATES_EVERY = 2.0
local avatarItemStatesLast = {} -- id -> serialized last report
local avatarItemStatesSentAt = {}
local AVATAR_ITEMSTATES_REFRESH_S = 10.0

-- One entry PER STACK with its size, stateless stacks included (#234): the owner's applier
-- walks the record's stacks positionally, and a skipped empty stack would shift every state
-- after it onto the wrong item.
local function snapAvatarItemStates(obj)
    local states, bound = {}, {}
    local inv = types.Actor.inventory(obj)
    for _, item in ipairs(inv:getAll()) do
        if shared.isBoundRecord(core, item.recordId) then
            local b = string.lower(item.recordId)
            bound[b] = (bound[b] or 0) + (item.count or 1)
        end
        local d = types.Item.itemData(item)
        local one = { n = item.count or 1 }
        local okC, cond = pcall(function() return d.condition end)
        if okC and cond ~= nil then one.condition = cond end
        local okE, charge = pcall(function() return d.enchantmentCharge end)
        if okE and charge ~= nil and charge >= 0 then one.charge = charge end
        local okS, soul = pcall(function() return d.soul end)
        if okS and soul ~= nil and soul ~= '' then one.soul = soul end
        local rid = worldmp.toNet and worldmp.toNet(item.recordId) or item.recordId
        states[rid] = states[rid] or {}
        local bucket = states[rid]
        bucket[#bucket + 1] = one
    end
    return states, bound
end

-- OT3-447 (combat #15): HOW MANY COPIES OF A BOUND ITEM THE AVATAR HOLDS, said on the peer's
-- stdout whenever it changes (the scenario s454 reads it as simpeer.output: a doubled blade was
-- the engine's conjured one plus a fabricated one, and only this body knows the count). Rides
-- the item-state walk above, so it costs a table compare every 2 s, and a line per change.
local avatarBoundLast = {} -- id -> { boundRecordLower -> count }
local function noteBoundCounts(id, bound)
    local last = avatarBoundLast[id] or {}
    for rid, n in pairs(bound) do
        if last[rid] ~= n then print(string.format('[mp] avatar #%s bound item %s count=%s', tostring(id), rid, guard.int(n))) end
    end
    for rid, _ in pairs(last) do
        if bound[rid] == nil then print(string.format('[mp] avatar #%s bound item %s count=0', tostring(id), rid)) end
    end
    avatarBoundLast[id] = bound
end

-- Finding 1875: after a hitch many packs are due in one frame, and 48 players with 100 stacks are more than the 256 KB
-- the server took in one message: it closed the connection of the simulator. So no report grows past this many stacks
-- (about 55 bytes each) unless one pack alone does.
local ITEMSTATES_STACKS_PER_REPORT = 1500
local function avatarItemStatesTick(now)
    if not (mp.isSystem()) then return end
    local entries, stacks = {}, 0
    for id, p in pairs(puppets) do
        if M.beatDue(M.itemStatesBeat, id, now, AVATAR_ITEMSTATES_EVERY) and p.obj and p.obj:isValid() then
            local ok, states, bound = pcall(snapAvatarItemStates, p.obj)
            if ok and bound then noteBoundCounts(id, bound) end
            if ok and states then
                local key = json.encode(states)
                if avatarItemStatesLast[id] ~= key
                    or now - (avatarItemStatesSentAt[id] or 0) >= AVATAR_ITEMSTATES_REFRESH_S then
                    avatarItemStatesLast[id] = key
                    avatarItemStatesSentAt[id] = now
                    -- vSeen (OT3-278): the newest client stamp this body has applied, so the
                    -- server knows which stacks this report is too old to speak for.
                    local sg = avatarStateGate[id]
                    local vSeen = (sg and sg.obj == p.obj.id and sg.v) or 0
                    local n = 0
                    for _, bucket in pairs(states) do n = n + #bucket end
                    if #entries > 0 and stacks + n > ITEMSTATES_STACKS_PER_REPORT then
                        mp.sendEvent('AvatarItemStatesBatch', { entries = entries })
                        entries, stacks = {}, 0
                    end
                    stacks = stacks + n
                    entries[#entries + 1] = { id = id, itemStates = states, vSeen = vSeen }
                end
            end
        end
    end
    if #entries > 0 then mp.sendEvent('AvatarItemStatesBatch', { entries = entries }) end
end

-- WHAT THE WORLD DID TO THE AVATAR, back to its owner. The owner->avatar direction carries
-- what the player cast or drank (MP_AvatarActiveSpells); this is the other half. A diseased
-- rat's bite lands on the avatar (the peer resolves the hit) and puts a disease in the
-- avatar's SPELL LIST; a hostile caster's Paralyze, Burden or Silence lands on the avatar as
-- an ACTIVE EFFECT. Neither reached the player's own engine: the player kept walking while
-- their body stood paralysed on the peer, and never caught a disease in their life.
--   * spells: anything in the avatar's list that the doc did not put there, reported once;
--   * effects: temporary, not from equipment, and not a record the owner sent us -- diffed by
--     instance so a second Burden is a second report and an expiry is a removal.
local ownerActive = {} -- id -> { localRecordId -> count } effects the OWNER applied here

-- The effects of a record that SHOW on another player's body: an invisible friend fades, a
-- chameleoned one shimmers, a lit one lights the corridor. Everything else in the record is
-- dropped on an observer's puppet (its bars are a mirror; a local Damage Health would fight it).
-- Levitate, slowfall and water walking shape the MOVEMENT the puppet is steered through: without
-- them the observer's copy of a flying friend fell under the streamed pose and snapped up every
-- second (backlog 132). Keys are core.magic.EFFECT_TYPE values (lowercase effect ids).
local VISIBLE_EFFECT = { invisibility = true, chameleon = true, light = true,
    levitate = true, slowfall = true, waterwalking = true }
local function magicRecordOf(localId)
    return EffectFx.recordOf(core, types, localId)
end
local function visibleEffectIndexes(localId, indexes)
    local rec = magicRecordOf(localId)
    if not rec then return {} end
    local out = {}
    for _, i in ipairs(indexes) do
        local e = rec.effects[i + 1]
        if e and e.id and VISIBLE_EFFECT[e.id] then out[#out + 1] = i end
    end
    return out
end
-- OT3-1063 (finding 012): WHAT AN OWNER'S RECORD SHOWS on an observer's puppet (scripts/mp/
-- effectfx.lua): `burst`, the VISIBLE effects the add applies (vanilla's playEffects, which the
-- engine skips for a Lua-added spell); `glow`, the shields' and other ContinuousVfx effects that are
-- never applied to a copy but sheathe the body on the owner's screen; `ttl`, how long that glow may
-- last if its remove never comes. nil for a record this client does not know.
local function effectFxOf(localId, indexes)
    local rec = magicRecordOf(localId)
    if not rec then return nil end
    local applied, glow = EffectFx.split(rec, indexes, VISIBLE_EFFECT)
    return { burst = applied, glow = glow, landed = EffectFx.landed(rec, indexes, VISIBLE_EFFECT), ttl = EffectFx.ttlOf(rec, EffectFx.glowIndexes(rec, indexes)) }
end
function M.landedOnSelf(localId, indexes) -- finding 1893
    return EffectFx.onSelf(magicRecordOf(localId), indexes, core.magic.RANGE and core.magic.RANGE.Target)
end
-- The effects whose RESULT already travels on the bar channel: the engine that cast them
-- applied them to its body once, and the bars carry the outcome (a raise claim to the avatar,
-- the peer's bar report to the owner; magicka in both directions -- playerstate.ts spend).
-- Mirroring the effect as well lands it a second time on the other body: a Cheap Potion of
-- Healing healed ~40, a helper's durational heal 2x (backlog 248). Damage Health stays: the
-- server takes no LOWER health claim from the client, so the mirror is its only road.
-- Fatigue stays: nothing on the bar channel restores it.
-- Finding 1372: a Dispel's result travels too, as the removals of what it took off. Mirrored as
-- well (it stays a second on the body) it was rolled again there, and took more than it should.
local BAR_CARRIED_EFFECT = { restorehealth = true, restoremagicka = true, damagemagicka = true, dispel = true }
local function withoutBarCarried(localId, indexes)
    local rec = magicRecordOf(localId)
    if not rec then return indexes end
    local out = {}
    for _, i in ipairs(indexes) do
        local e = rec.effects[i + 1]
        if not (e and e.id and BAR_CARRIED_EFFECT[e.id]) then out[#out + 1] = i end
    end
    return out
end
-- The sender's ROLLED magnitudes, as activeSpells:add's `magnitudes` (effect index -> value).
-- On the wire they are `mags`, parallel to `effects` with -1 for "none"; keyed by index here
-- so the filters above can drop effects without the two lists falling out of step. Without
-- them each body re-rolled a ranged effect and the two moved at different speeds (Fortify
-- Speed, Burden, Levitate) -- the owner was corrected toward the avatar every step.
local function rolledMagnitudes(sp)
    local out = {}
    for k, i in ipairs(sp.effects or {}) do
        local m = type(sp.mags) == 'table' and sp.mags[k]
        if type(i) == 'number' and type(m) == 'number' and m >= 0 then out[i] = m end
    end
    return out
end
M.rolledMagnitudes = rolledMagnitudes
function M.mirrorCaster(localId, indexes, body) return reconcile.mirrorCaster(magicRecordOf(localId), indexes, body) end -- finding 1895
local AVATAR_EFFECTS_EVERY = 1.0
local avatarSpellsReported = {} -- id -> { localSpellId -> true }
local avatarSpellsPrev = {} -- id -> { obj = body id, set = { localSpellId -> true } } (finding 260)
local avatarSpellsCured = {} -- id -> { localSpellId -> true } cures reported, until the doc drops it
local function curableSpell(sid)
    local ok, yes = pcall(function()
        local rec = core.magic.spells.records[sid]
        local T = core.magic.SPELL_TYPE
        return rec ~= nil and (rec.type == T.Disease or rec.type == T.Blight)
    end)
    return ok and yes == true
end
local avatarEffectsReported = {} -- id -> { activeSpellId -> localRecordId }
local avatarOwnerEffectsSeen = {} -- id -> { activeSpellId -> localRecordId } owner records seen on the avatar
-- OT3-820: the body the owner-seen set was read from. A rebuilt or respawned avatar (new look,
-- rejoin) is a fresh body: the old body's instances are not on it, and reading them as gone
-- told the owner to remove its own restored effect (s428: the relog's brandy vanished).
local avatarOwnerEffectsBody = {} -- id -> object id the owner-seen set belongs to

-- Finding 1897: WHAT IS BEING TAKEN OFF IS NOT NEW. The engine takes a spell off after the frame; until it is gone it was
-- nobody's here (its owner's word was forgotten at once) and went to the owner as something the world had put on them.
M.leaving = {} -- id -> { activeSpellId -> true }, for as long as the body still lists it

-- Findings 2040, 2041: WHAT A LOOK ONCE A SECOND DOES NOT SHOW, from the engine (mwmp/puppets.hpp MagicNews).
--   off:  the instances a Dispel or a cure took off this body. One of the owner's own that is merely missing here says
--         nothing (OT3-820: a fresh body, or its clock ran ahead), so the owner's page keeps it; one that was taken off goes.
--   wear: attributes and skills worn down by effects without a duration (Dagoth Ur's), over in the frame they came.
M.takenOff = {} -- id -> { activeSpellId -> record id } until the body no longer lists it
function M.avatarMagic(id, obj)
    local off, wear = M.takenOff[id] or {}, {}
    M.takenOff[id] = off
    if mp.takeAvatarMagic then
        local ok, list = pcall(mp.takeAvatarMagic, obj)
        for _, n in ipairs(ok and type(list) == 'table' and list or {}) do
            if n.index == nil then off[n.instance] = n.spell else
                local w = wear[n.instance] or { id = n.spell, effects = {}, mags = {} }
                wear[n.instance] = w
                w.effects[#w.effects + 1] = n.index
                w.mags[#w.effects] = n.magnitude
            end
        end
    end
    return off, wear
end

local function avatarEffectsTick(now)
    if not (mp.isSystem()) then return end
    local entries = {}
    for id, p in pairs(puppets) do
        if M.beatDue(M.effectsBeat, id, now, AVATAR_EFFECTS_EVERY) and p.obj and p.obj:isValid() then -- finding 614
            local entry = { id = id }
            local any = false
            -- Spells the world gave the avatar (disease, blight, a curse).
            local docSpells = {}
            for _, sid in ipairs((avatarDocs[id] and avatarDocs[id].spells) or {}) do
                docSpells[worldmp.toLocal(sid)] = true
            end
            avatarSpellsReported[id] = avatarSpellsReported[id] or {}
            local okS = pcall(function()
                local present = {}
                for _, spell in pairs(types.Actor.spells(p.obj)) do present[spell.id] = true end
                -- Only against a doc applied in an earlier frame (reconcile.worldGivenSpells).
                local applied = (not avatarDocDirty[id]) and avatarDocAppliedGen[id] or nil
                for _, sid in ipairs(reconcile.worldGivenSpells(present, docSpells, avatarSpellsReported[id], applied)) do
                    avatarSpellsReported[id][sid] = true
                    entry.spellsAdd = entry.spellsAdd or {}
                    entry.spellsAdd[#entry.spellsAdd + 1] = worldmp.toNet(sid)
                    any = true
                end
                -- FORGET WHAT IS GONE. "Reported" was never cleared, so a disease the owner
                -- cured (the doc dropped it, applyAvatarDoc shed it) could not be reported
                -- a second time: one bite per session, then immunity. A spell no longer on
                -- the body is reportable again when it comes back.
                for sid in pairs(avatarSpellsReported[id]) do
                    if not present[sid] then avatarSpellsReported[id][sid] = nil end
                end
                -- OT3-1063 (finding 260): a disease the world CURED here (a friend's Cure Common
                -- Disease Other) is the owner's news too, or their book keeps it for good.
                local cured = avatarSpellsCured[id] or {}
                for sid in pairs(cured) do if not docSpells[sid] or present[sid] then cured[sid] = nil end end
                local prev = avatarSpellsPrev[id]
                local prevSet = (prev and prev.obj == p.obj.id) and prev.set or nil
                for _, sid in ipairs(reconcile.worldCuredSpells(prevSet, present, docSpells, cured, applied, curableSpell)) do
                    cured[sid] = true
                    entry.spellsRemove = entry.spellsRemove or {}
                    entry.spellsRemove[#entry.spellsRemove + 1] = worldmp.toNet(sid)
                    any = true
                end
                avatarSpellsCured[id] = cured
                avatarSpellsPrev[id] = { obj = p.obj.id, set = present }
            end)
            -- Effects the world put on the avatar.
            local known = ownerActive[id] or {}
            local seen = {}
            local reported = avatarEffectsReported[id] or {}
            local leaving, still = M.leaving[id] or {}, {}
            -- Owner-applied records are tracked too, by instance, so a Dispel that strips
            -- the owner's Levitate from the avatar reaches the owner as a removal (else they
            -- keep flying while their body falls). They are never reported as ADDS: the
            -- owner put them there.
            local ownerSeen = {}
            local ownerReported = avatarOwnerEffectsSeen[id] or {}
            local off, wear = M.avatarMagic(id, p.obj)
            if avatarOwnerEffectsBody[id] ~= p.obj.id then ownerReported = {} end -- OT3-820
            avatarOwnerEffectsBody[id] = p.obj.id
            local okE = pcall(function()
                for _, sp in pairs(types.Actor.activeSpells(p.obj)) do
                    -- OT3-1063 (finding 261): the owner's copy by its caster, not its record id.
                    local cid; pcall(function() cid = sp.caster and sp.caster.id end)
                    local own = reconcile.ownerInstance(known[sp.id], cid, p.obj.id)
                    local goes = sp.activeSpellId ~= nil and leaving[sp.activeSpellId]
                    if goes then still[sp.activeSpellId] = true end
                    if sp.temporary and not sp.fromEquipment and sp.activeSpellId ~= nil and own then
                        ownerSeen[sp.activeSpellId] = sp.id
                        if M.effectsSay[id] then
                            local e = (sp.effects or {})[1]
                            M.effectsSay[id][#M.effectsSay[id] + 1] = tostring(sp.id) .. ' ' .. guard.int(e and e.durationLeft) .. 's'
                        end
                    end
                    if sp.temporary and not sp.fromEquipment and sp.activeSpellId ~= nil
                        and not own and not goes then
                        -- Same rolled-magnitude rule as identity.lua snapActive: the owner
                        -- gets this Burden's roll, and an instance not rolled yet waits a tick
                        -- (unseen, so the next tick reports it).
                        local idx, mags, rolled = {}, {}, true
                        -- Finding 2041: an effect over in this very frame is still listed; `wear` tells it, once.
                        local worn = {}
                        for _, i in ipairs(wear[sp.activeSpellId] and wear[sp.activeSpellId].effects or {}) do worn[i] = true end
                        for _, e in ipairs(sp.effects or {}) do
                            if e.index ~= nil and not worn[e.index] then
                                local m = e.magnitudeThisFrame
                                if m == 0 and (e.minMagnitude or 0) > 0 then rolled = false end
                                idx[#idx + 1] = e.index
                                mags[#idx] = type(m) == 'number' and m or -1
                            end
                        end
                        if rolled and (#idx > 0 or next(worn) == nil) or reported[sp.activeSpellId] then seen[sp.activeSpellId] = sp.id end
                        if rolled and not reported[sp.activeSpellId] and #idx > 0 then
                            entry.effectsAdd = entry.effectsAdd or {}
                            entry.effectsAdd[#entry.effectsAdd + 1] = { id = worldmp.toNet(sp.id), effects = idx, mags = mags }
                            any = true
                        end
                    end
                end
            end)
            if okE then
                for aid, rid in pairs(reported) do
                    if not seen[aid] then
                        entry.effectsRemove = entry.effectsRemove or {}
                        entry.effectsRemove[#entry.effectsRemove + 1] = { id = worldmp.toNet(rid) }
                        any = true
                    end
                end
                avatarEffectsReported[id] = seen
                M.leaving[id] = next(still) and still or nil
                -- An owner record that was on the avatar and is gone before the owner said
                -- so: dispelled (or absorbed) here. The owner's own expiry also lands here a
                -- tick before its removal arrives; the client-side remove is idempotent.
                -- OT3-2347: a replay (global.lua activesReplayTick) puts a new instance in the old one's place. That
                -- read as gone, and a friend's Shield, given back after a restart, ended on the owner at the next door.
                local still = {}
                for _, rid in pairs(ownerSeen) do still[rid] = true end
                for aid, rid in pairs(off) do -- finding 2040
                    if not ownerSeen[aid] then
                        off[aid], ownerReported[aid] = nil, nil
                        -- Not a friend's of the same name; and not while another of theirs runs here: they cast it again.
                        if known[rid] and not reported[aid] and not still[rid] then
                            entry.effectsRemove = entry.effectsRemove or {}
                            entry.effectsRemove[#entry.effectsRemove + 1] = { id = worldmp.toNet(rid), own = true }
                            any = true
                        end
                    end
                end
                for _, w in pairs(wear) do -- finding 2041: over already, so never in `seen` and never told as ended
                    entry.effectsAdd = entry.effectsAdd or {}
                    entry.effectsAdd[#entry.effectsAdd + 1] = { id = worldmp.toNet(w.id), effects = w.effects, mags = w.mags, once = true }
                    any = true
                end
                for aid, rid in pairs(ownerReported) do
                    if not ownerSeen[aid] and known[rid] and not still[rid] then
                        entry.effectsRemove = entry.effectsRemove or {}
                        entry.effectsRemove[#entry.effectsRemove + 1] = { id = worldmp.toNet(rid) }
                        any = true
                    end
                end
                avatarOwnerEffectsSeen[id] = ownerSeen
                -- One line per new body (finding 865): what the ENGINE has running on it, and for how long yet.
                local say = M.effectsSay[id]
                if say and #say > 0 then
                    table.sort(say)
                    print('[mp] avatar #' .. guard.int(id) .. ' carries on under: ' .. table.concat(say, ', '))
                    M.effectsSay[id] = nil
                end
            end
            -- OT3-1063 (finding 264): the caster's half of this player's Absorb hits (combat.lua).
            if M.absorbReport then
                local okA, ab = pcall(M.absorbReport, id, now)
                if okA and ab then entry.absorb = ab; any = true end
            end
            if (okS or okE or entry.absorb) and any then entries[#entries + 1] = entry end
        end
    end
    if #entries > 0 then mp.sendEvent('AvatarEffectsBatch', { entries = entries }) end
end

-- WHO RULES THE PLAYER'S OWN BODY: the simulator (falls, breath, bars; mwmp/puppets.hpp peerRulesBody), or this page
-- while the simulator is away. Mirrors the engine's own default (mwmp/puppets.cpp): a page starts under the simulator's rule,
-- before the first cell loads; only a confirmed outage (joined, nobody simulating) hands the body to us.
-- Finding 2138: THE BODY ONLY. The same switch used to let the page make creatures of its own in an outage (levelled lists, a
-- script's PlaceAt, a summon). When the simulator was back each stood there as a statue nobody else saw, beside the real one, and a
-- hunter a quest counts could no longer be killed. A page makes none now, ever: a script's ask waits at the server (finding 889), a
-- summon comes with the magic said again (MP_ResyncActive), and the lists are the simulator's to roll.
local peerRules = mp.isEnabled() and not (mp.isSystem())
-- The LAST SimReady the server sent (nil until one arrives), not the join-time flag
-- (backlog 325): the join flag was true for the whole session, so a peer outage never
-- turned the peer rules off -- no fall damage, no drowning, for as long as it lasted.
M.lastSimReady = nil
local localSpawnsDbgAt = 0
local localSpawnsGuardSaid = false
local function peerRulesTick()
    if not localSpawnsGuardSaid then
        localSpawnsGuardSaid = true
        pcall(function() mp.set('localSpawns', mp.isEnabled() and not mp.isSystem() and 'off' or 'on') end) -- scenario mirror
    end
    if mp.isSystem() then return end
    -- STICKY on "this world is simulated": a new cell's ActorAuthorityInfo comes after we stand in it. Once any
    -- holder has been seen the peer rules; only a peer outage (every holder gone) hands our body back to us.
    local simulated = net.state == 'Joined' and net.flags and net.flags.simulated == true
    if M.lastSimReady ~= nil then simulated = M.lastSimReady end
    -- Not joined is not an outage: nobody judges a fight on a dead line (finding 1904).
    local want = not (net.state == 'Joined'
        and not (simulated or actors.hasHolder(deps.ownCellKey()) or actors.anyHolder()))
    -- Diagnostic mirror (s107): who rules our body and why, once a second.
    local nowD = core.getRealTime()
    if nowD - (localSpawnsDbgAt or 0) >= 1 then
        localSpawnsDbgAt = nowD
        pcall(function() mp.set('localSpawnsDbg', string.format('peerRules=%s sim=%s holder=%s any=%s',
            tostring(want), tostring(simulated), tostring(actors.hasHolder(deps.ownCellKey())), tostring(actors.anyHolder()))) end)
    end
    if want ~= peerRules then
        peerRules = want
        pcall(mp.setPeerRulesBody, want)
    end
end

-- WHAT A SCRIPT DID THAT ONLY THIS ENGINE SAW (mwmp/puppets.hpp ScriptNote): a far-cell
-- Enable/Disable, a PlaceAtPC actor the client declined to build, a PositionCell on a puppet.
-- Drained only once joined, so a Startup that ran before the socket opened still travels.
-- Nil-guarded: an engine baked before the hook has no takeScriptNotes and keeps the polls.
-- METERED (backlog 413): the drain is one burst -- 30 s of a town's AI package completions
-- (aidone, #221) arrive on the first joined frame, and every note is one message to a
-- server whose session budget is 60/s with burst 60. s109 in Jenkins #102 was kicked with RATE
-- 70 ms after joining. Notes queue here and go out at NOTE_SENDS_PER_SEC; nothing is dropped,
-- a Startup that ran before the socket opened still travels, just not all in one frame.
local NOTE_SENDS_PER_SEC = 20
local pendingNotes, noteSendSec, noteSendCount = {}, 0, 0
-- OT3-286: a script EFFECT (objects.EFFECT_KINDS) is a level per (kind, ref, item), like the
-- engine queue: a script looping AddItem or MoveWorld every frame produces a note a frame,
-- faster than the meter sends, so a pending one is updated in place (item counts summed, the
-- latest args otherwise) instead of queueing another. The backlog stays one note per effect.
local pendingEffects = {}
local function effectKey(n)
    local id = n.ref and n.ref.id
    if not id then return nil end
    -- OT3-283: and per causer -- two players' effects on one ref are two facts.
    return n.kind .. '|' .. tostring(id) .. '|' .. tostring(n.recordId or '') .. '|' .. tostring(n.by or '')
end
M.effectKey = effectKey
-- FINDING 435: AND SO ARE THESE. Each says what a ref, a region or a script IS now, and a script
-- (or an AI) that says it every frame queued a note a frame: at 30 fps the queue grew by ten a
-- second for as long as that ran, first in first out, and a one-shot story note behind it (the
-- Dark Brotherhood's PlaceAtPC, a dialogue result's Enable) went out minutes later, from a cell
-- its player had left, where the server refuses it. One pending note per key, the latest value;
-- events (spawn, say, confiscate, scriptactivate, defaultactivate) are never merged.
local LEVEL_KINDS = {
    aidone = true, position = true, enable = true, disposition = true, weather = true, modregion = true,
    scriptcombat = true, crimecombat = true, crimepursue = true, startscript = true, clientstartscript = true,
}
local pendingLevels = {} -- key -> the pending note
local lastEnable = {} -- ref id -> the newest pending enable note of that ref
local function levelKey(n)
    if not LEVEL_KINDS[n.kind] then return nil end
    local id = n.ref and n.ref.id
    local what
    if n.kind == 'weather' or n.kind == 'modregion' then what = n.region
    elseif n.kind == 'startscript' or n.kind == 'clientstartscript' then what = n.recordId
    else what = id end
    if what == nil then return nil end
    return n.kind .. '|' .. tostring(what) .. '|' .. tostring(id or '') .. '|' .. tostring(n.by or '')
        .. '|' .. (n.kind == 'enable' and tostring(n.script or '') or '')
end
local function forgetLevel(n)
    if not n._levelKey then return end
    if pendingLevels[n._levelKey] == n then pendingLevels[n._levelKey] = nil end
    local id = n.kind == 'enable' and n.ref and n.ref.id
    if id and lastEnable[id] == n then lastEnable[id] = nil end
end
-- True when `n` was folded into the pending note that already says it.
function M.mergeLevelNote(n)
    local key = levelKey(n)
    if not key then return false end
    local prev = pendingLevels[key]
    local id = n.kind == 'enable' and n.ref.id
    if prev and id and lastEnable[id] ~= prev then
        -- Another script (or causer) toggled the ref since: this one's value is the newest, so it
        -- goes behind that one. The old note goes, or two scripts at odds would still pile up.
        for i, p in ipairs(pendingNotes) do if p == prev then table.remove(pendingNotes, i) break end end
        forgetLevel(prev)
        prev = nil
    end
    if prev then
        local keep = {}
        if n.kind == 'position' then
            keep.cellKey, keep.count = prev.cellKey, prev.count -- the cell somebody holds it in
        elseif n.kind == 'disposition' then
            -- A set and a mod in a row are one set, from what the first started from.
            local value, before = tonumber(n.value), tonumber(n.before)
            if value and before then
                keep.before, keep.recordId = prev.before, 'set'
                keep.value = n.recordId == 'set' and value or before + value
            end
        end
        for k, v in pairs(n) do prev[k] = v end
        for k, v in pairs(keep) do prev[k] = v end
        return true
    end
    pendingLevels[key], n._levelKey = n, key
    if id then lastEnable[id] = n end
    return false
end
-- A move still under way (count 0: SetPos, Move, MoveWorld every frame) sends nothing by itself:
-- actors.notePosition holds it until the actor comes to rest. It needs no slot, unless a jump of
-- the same actor is still waiting for one: then it moves that jump's end.
local function takeSettlingMove(n)
    if n.kind ~= 'position' or n.count ~= 0 then return false end
    local key = levelKey(n)
    if key and pendingLevels[key] then return M.mergeLevelNote(n) end
    local ok, err = xpcall(function() M.dispatchNote(n) end, tostring)
    if not ok then print('[mp] script note position failed: ' .. tostring(err)) end
    return true
end
-- Only a cell's holder relays a finished AI package (actors.noteAiDone); a client that holds
-- nothing would spend a slot on a note its handler drops.
local function uselessAiDone(n)
    return n.kind == 'aidone' and not mp.isSystem()
        and not (actors.isHolderOf and actors.isHolderOf(n.cellKey))
end
local function queueNote(n)
    if objects.EFFECT_KINDS and objects.EFFECT_KINDS[n.kind] then
        local key = effectKey(n)
        local prev = key and pendingEffects[key]
        if prev then
            -- OT3-291: a relative order (ModFight, ModHealth) accumulates like an item count.
            local relative = (n.kind == 'aisetting' or n.kind == 'stat') and tostring(n.recordId or ''):sub(1, 3) == 'mod'
            local count = (n.kind == 'additem' or n.kind == 'removeitem' or relative)
                and (tonumber(prev.count) or 0) + (tonumber(n.count) or 0) or n.count
            local value = relative and (tonumber(prev.value) or 0) + (tonumber(n.value) or 0) or n.value
            for k, v in pairs(n) do prev[k] = v end
            prev.count, prev.value = count, value
            return
        end
        if key then pendingEffects[key] = n; n._effectKey = key end
    elseif M.mergeLevelNote(n) then
        return
    end
    pendingNotes[#pendingNotes + 1] = n
end
M.queueNote = queueNote
M.pendingNotes = function() return pendingNotes end
-- OT3-1430 (s1220): A SCRIPT THAT TOGGLES A REF BACK AND FORTH IN ONE FRAME CHANGED NOTHING.
-- HroldarScript, with CO_2 at 90 and neither hroldarbeaten nor hroldardead set, Enables Hroldar
-- (GetDisabled == 1, CO_2 >= 10) and then Disables him (CO_2 >= 90) on every frame. The engine
-- notes both, and each went out as an ObjectEnabled: ~20 toggles a second per character, each a
-- fact flip and a new phase key on the server (8000 captures in 4 minutes, peer ack timeouts),
-- and the meter's queue held A's ColonyServSmith Enable behind them until the colony's layout
-- facts were stale. One frame's enable notes from ONE script on one ref are its net change: the
-- last value when it differs from the value before the first note, nothing when it does not. A
-- group with a note of no script (a network apply's echo) or of another script is left alone.
function M.coalesceEnableNotes(notes)
    if type(notes) ~= 'table' or #notes < 2 then return notes end
    local groups, n = {}, 0
    for i, note in ipairs(notes) do
        -- OT3-1451: only enable notes with a ref. `kind == 'enable' and ...` is FALSE (not nil)
        -- for every other note, and `~= nil` grouped them all under the key false: one script's
        -- ModRegion, ChangeWeather and kills (EndGame), or a dialogue result's AddItem and combat
        -- order, were dropped as "toggles" of one ref.
        local id = note.kind == 'enable' and note.ref and note.ref.id
        if id then
            local g = groups[id]
            if not g then g = { idx = {}, script = note.script, same = note.script ~= nil }; groups[id] = g end
            if note.script == nil or note.script ~= g.script then g.same = false end
            g.idx[#g.idx + 1] = i
        end
    end
    local drop = {}
    for _, g in pairs(groups) do
        if g.same and #g.idx > 1 then
            local first, last = notes[g.idx[1]], notes[g.idx[#g.idx]]
            local before = not (first.on == true)
            for k = 1, #g.idx - 1 do drop[g.idx[k]] = true end
            if (last.on == true) == before then drop[g.idx[#g.idx]] = true end
            n = n + 1
        end
    end
    if n == 0 then return notes end
    local out = {}
    for i, note in ipairs(notes) do if not drop[i] then out[#out + 1] = note end end
    return out
end
-- OT3-1580 (finding 117; proof f694ab05, s1555 both tries): A RETURNING CHARACTER'S ENGINE RAN ITS
-- ARRIVAL CELL'S LOCAL SCRIPTS BEFORE ITS STATE WAS BACK. A fresh browser boots straight into the
-- logged-out cell and runs its scripts there with default locals and an empty journal until the
-- Welcome; the restore gate (restoregate.lua) only shuts MWScript a frame after it. Therdon2Script
-- (Craftsmen's Hall) read therdon.change 0 and doonceB 0 and Disabled Therdon2, the note went out
-- on the first joined frame (drained only once joined), and the server filed it as A's own
-- `disabled` fact 49 ms after the login view: the cell state then hid Therdon2, and the restored
-- doonce 1 kept the script from ever enabling him again. Such a toggle was decided on state this
-- character does not have. From a Welcome WITH a record until the server's RestoreDone (or the
-- gate's own 20 s timeout), a script's Enable/Disable note is not reported; the cell state that
-- follows sets the ref as the character's world has it. A new character (no record) and the sim
-- peer are never held: their scripts ARE the state.
local RESTORE_HOLD_S = 20
local restoreHeldAt = nil
function M.holdPreRestoreToggles(on, now)
    if on and not mp.isSystem() then restoreHeldAt = now or core.getRealTime() else restoreHeldAt = nil end
end
function M.preRestoreHeld() return restoreHeldAt ~= nil end
function M.dropPreRestoreToggles(notes, now)
    if restoreHeldAt == nil or type(notes) ~= 'table' then return notes end
    if (now or core.getRealTime()) - restoreHeldAt >= RESTORE_HOLD_S then restoreHeldAt = nil; return notes end
    local out, dropped, undone, seen = {}, 0, 0, {}
    for _, note in ipairs(notes) do
        if type(note) == 'table' and note.kind == 'enable' and note.script ~= nil then
            dropped = dropped + 1
            -- OT3-1580 (s1555 on 4af9ae17): and undone on this engine, back to the value before
            -- its first toggle (objects.undoPreRestoreToggle); the cell state decides from there.
            local id = note.ref and note.ref.id
            if id ~= nil and not seen[id] then
                seen[id] = true
                if objects.undoPreRestoreToggle(note.ref, not (note.on == true)) then undone = undone + 1 end
            end
        else out[#out + 1] = note end
    end
    if dropped > 0 then print('[mp] script toggles before the restore: ' .. tostring(dropped) .. ' not reported, ' .. tostring(undone) .. ' undone') end
    return out
end
-- FINDING 416: WHICH SCRIPT FLOODS A CLIENT. The live case behind finding 435 could be timed from
-- the server log but not named. One line a minute at most, and only when a client's engine wrote
-- more notes than the meter could send ("warning": the page ships such a line to the server log).
local FLOOD_WINDOW_S = 60
local floodAt, floodTotal, floodBy = nil, 0, {}
local function countNotes(notes, now)
    if mp.isSystem() then return end
    floodAt = floodAt or now
    for _, n in ipairs(notes) do
        local key = tostring(n.kind) .. ' from ' .. tostring(n.script or 'no script')
        floodBy[key] = (floodBy[key] or 0) + 1
        floodTotal = floodTotal + 1
    end
    if now - floodAt < FLOOD_WINDOW_S then return end
    if floodTotal > NOTE_SENDS_PER_SEC * (now - floodAt) then
        local top, most = '?', 0
        for k, c in pairs(floodBy) do if c > most then top, most = k, c end end
        print('[mp] warning: ' .. tostring(floodTotal) .. ' script notes in a minute, ' .. tostring(most)
            .. ' of them ' .. top .. '; waiting: ' .. tostring(#pendingNotes))
    end
    floodAt, floodTotal, floodBy = now, 0, {}
end
local function sendNote(n)
    -- OT3-278: one note that throws (a stale ref) must not drop the rest of the batch.
    local ok, err = xpcall(function() M.dispatchNote(n) end, tostring) -- no `debug` library in the engine sandbox
    if not ok then print(string.format('[mp] script note %s failed: %s', tostring(n.kind), tostring(err))) end
end
local function scriptNotesTick()
    quests.reportUnclassifiedScripts() -- OT3-95
    local ok, notes = pcall(mp.takeScriptNotes)
    if ok and notes then notes = M.dropPreRestoreToggles(M.coalesceEnableNotes(notes)) end
    -- OT3-307: a world script's pose settles before the meter, and a loop sound already sent is
    -- dropped there (scriptfx.take); settled poses go out once (flushPoses).
    local fx, now = objects.scriptfx, core.getRealTime()
    if ok and notes then
        countNotes(notes, now) -- finding 416
        local seized = {}
        for _, n in ipairs(notes) do
            if n.kind == 'confiscate' then seized[#seized + 1] = n -- finding 1536: one message, now, before the pack is declared
            elseif n.kind == 'theftseen' then
                -- OT3-510: our theft had a witness (mechanicsmanagerimp commitCrime). Never
                -- queued behind the meter: it tags the bounty raise within quests.lua's window.
                if not mp.isSystem() then pcall(quests.noteThiefShout, now, n.recordId) end
            elseif fx and fx.take(n, now) then -- taken by scriptfx
            elseif uselessAiDone(n) or takeSettlingMove(n) then -- finding 435: no slot of the meter
            elseif n.kind == 'enable' and objects.claimEnableNote then
                -- OT3-869: muted or not is decided now, against the watch as it stands when the
                -- engine wrote the note; the meter may hold it past the next enable poll.
                local cok, keep = pcall(objects.claimEnableNote, n)
                if not cok then print('[mp] script note enable claim failed: ' .. tostring(keep)); queueNote(n)
                elseif keep then queueNote(n) end
            elseif n.kind == 'weather' then
                -- OT3-1021: our sky from this frame on; the report waits its turn in the meter.
                local cok, cerr = pcall(worldmp.claimChangeWeather, n)
                if not cok then print('[mp] script note weather claim failed: ' .. tostring(cerr)) end
                queueNote(n)
            else queueNote(n) end
        end
        if #seized > 0 then
            local sok, serr = pcall(objects.noteConfiscated, seized)
            if not sok then print('[mp] script note confiscate failed: ' .. tostring(serr)) end
        end
    end
    -- OT3-451 (#13): after the notes are queued, and guarded: the frame's notes are already taken
    -- from the engine, so a throw here (sendEvent) before the loop lost them for good.
    if quests.reportScriptRuns then
        local rok, rerr = pcall(quests.reportScriptRuns, now)
        if not rok then print('[mp] entry quests.reportScriptRuns failed: ' .. tostring(rerr)) end
    end
    if fx then fx.flushPoses(now); fx.easePoses(now) end
    if #pendingNotes == 0 then return end
    local sec = math.floor(core.getRealTime())
    if sec ~= noteSendSec then noteSendSec, noteSendCount = sec, 0 end
    local batch = {}
    while #pendingNotes > 0 and noteSendCount < NOTE_SENDS_PER_SEC do
        local n = table.remove(pendingNotes, 1)
        if n._effectKey then pendingEffects[n._effectKey] = nil end
        forgetLevel(n)
        batch[#batch + 1] = n
        noteSendCount = noteSendCount + 1
    end
    for _, n in ipairs(batch) do sendNote(n) end
end
-- FINDING 416: A DELIBERATE EXIT SENDS WHAT THE METER STILL HOLDS. net.leaving drains the outbox
-- (finding 404), but a note waiting here has not reached the outbox: PlayerLeaving ended the
-- session, and the last effects of a busy dialogue or cell went with the tab. net.lua is required
-- from here and cannot require this module, so it calls the hook.
function net.beforeLeaving()
    scriptNotesTick() -- this frame's notes, and what the second still allows
    local rest = pendingNotes
    pendingNotes = {}
    for _, n in ipairs(rest) do
        if n._effectKey then pendingEffects[n._effectKey] = nil end
        forgetLevel(n)
        sendNote(n)
    end
end
function M.dispatchNote(n)
    do
        if n.kind == 'position' then
            actors.notePosition(n.ref, n.cellName, n)
        elseif n.kind == 'say' then
            actors.noteSay(n)
        elseif n.kind == 'aidone' then
            actors.noteAiDone(n)
        elseif n.kind == 'crimecombat' or n.kind == 'scriptcombat' then
            -- scriptcombat: a world script's or a dialogue line's StartCombat Player on a puppet (same claim, no crime: 1868)
            actors.noteCrimeCombat(n, nil, n.kind == 'crimecombat')
        elseif n.kind == 'scriptactivate' then
            quests.noteScriptActivate(n) -- OT3-95
        elseif n.kind == 'startscript' then
            quests.noteStartScript(n) -- OT3-95
        elseif n.kind == 'defaultactivate' then
            quests.noteDefaultActivate(n) -- OT3-290
        elseif n.kind == 'clientstartscript' then
            quests.notePeerStartScript(n) -- OT3-292
        elseif n.kind == 'weather' then
            worldmp.noteChangeWeather(n) -- OT3-83
        elseif n.kind == 'modregion' then
            worldmp.noteModRegion(n) -- OT3-83
        elseif n.kind == 'disposition' then
            actors.noteScriptDisposition(n) -- OT3-451
        elseif n.kind == 'crimepursue' then
            actors.noteCrimeCombat(n, true, true) -- a guard's arrest chase, same claim
        elseif objects.scriptfx and objects.scriptfx.KINDS[n.kind] then
            objects.scriptfx.onNote(n) -- OT3-307
        elseif objects.EFFECT_KINDS and objects.EFFECT_KINDS[n.kind] then
            objects.onScriptEffect(n) -- OT3-286
        else
            objects.onScriptNote(n)
        end
    end
end

-- OT3-451: MURDERS. reportCrime(OT_Murder) sets the murdered flag on the peer's copy of the
-- victim only; the server grants OnMurder to the murderer's client (ActorOnMurder). Run every
-- frame BEFORE actors.tick (global.lua): the kill records the murder in the same engine call
-- that kills, so PeerMurder leaves ahead of that death's ActorDeath and the murderer's grant
-- is stored before its OnDeath grant ("if OnDeath == 1 / if OnMurder == 1", the Redoran
-- councillors). Content refs only (a fork's variant as its original): every vanilla OnMurder
-- reader is placed in the ESMs.
local function avatarMurderTick()
    if not mp.isSystem() or not mp.takeMurders then return end
    for id, p in pairs(puppets) do
        if p.obj and p.obj:isValid() then
            local okm, victims = pcall(mp.takeMurders, p.obj)
            if okm and victims then
                for _, v in ipairs(victims) do
                    -- A peaceful story NPC's fight is a fork (OT3-270): the victim is the
                    -- phase's variant, reported as the original the clients' copies share.
                    local okv, ref, cellKey = pcall(function()
                        local orig, ck = variants.originalOf(v)
                        if orig then return orig, ck end
                        if v:isValid() and v.contentFile then return v, actors.cellKeyOfObj(v) end
                    end)
                    if okv and ref and cellKey then
                        mp.sendEvent('PeerMurder', { ref = ref, cellKey = cellKey, by = id })
                    end
                end
            end
        end
    end
end

-- Finding 2660: whoever an avatar struck thinks less of it from then on, fine paid or not. A private copy is told
-- as its original, as a murder is.
function M.resentTick(id, body)
    if not mp.takeResentments then return end
    local ok, list = pcall(mp.takeResentments, body)
    for _, r in ipairs(ok and list or {}) do
        pcall(function()
            local v, cellKey = variants.originalOf(r.victim)
            if not v and r.victim:isValid() and r.victim.contentFile then v, cellKey = r.victim, actors.cellKeyOfObj(r.victim) end
            if v and cellKey then mp.sendEvent('PeerResentment', { ref = v, cellKey = cellKey, by = id, change = r.change }) end
        end)
    end
end

-- ARREST. A guard that reaches a wanted avatar on the peer cannot open a dialogue nobody is
-- there to see; the engine records the reach (mwmp/puppets.hpp recordArrest) and this hands
-- it to the server for the owner's client, which opens the dialogue with ITS copy of the
-- guard -- and vanilla's own greeting does the rest: pay the fine, go to jail, or resist.
-- Crimes the avatar committed on this engine (assault, murder: the peer's swing is the one that
-- lands). The bounty is the owner's; they get the increment. OT3-1063 finding 398: drained
-- BEFORE actors.tick (global.lua), so a murder's PlayerCrime leaves ahead of the victim's
-- ActorDeath and the killer's client holds the bounty when the OnDeath it grants reads
-- GetPCCrimeLevel (the Morag Tong writs' 80/90 text).
local function avatarCrimeTick()
    if not mp.isSystem() then return end
    for id, p in pairs(puppets) do
        if p.obj and p.obj:isValid() then
            local okc, crimes = pcall(mp.takeCrimes, p.obj)
            if okc and crimes then
                for _, c in ipairs(crimes) do
                    mp.sendEvent('PlayerCrime', { id = id, bounty = c.bounty, kind = c.kind, faction = c.faction })
                end
            end
            M.resentTick(id, p.obj)
        end
    end
end

local function avatarArrestTick()
    if not mp.isSystem() then return end
    for id, p in pairs(puppets) do
        if p.obj and p.obj:isValid() then
            local ok, guards = pcall(mp.takeArrests, p.obj)
            if ok and guards then
                for _, guard in ipairs(guards) do
                    local okv, valid = pcall(function() return guard:isValid() end)
                    if okv and valid then
                        print(string.format('[mp] arrest: %s reached avatar #%s (%s)', tostring(guard.recordId), tostring(id), tostring(guard.id)))
                        mp.sendEvent('PlayerArrest', { id = id, guard = guard })
                    end
                end
            end
        end
    end
end

-- Phase 4C safety: the peer resolves avatar-vs-avatar melee natively, so the server's
-- allowPlayerHit veto never sees it. ONE RULE (server pvp-pairs.ts): the server pushes, per
-- victim, the players who may hurt them right now (duel, flags, Arena, zone, sprout and party
-- rules: the same plugin that judges spells), and every avatar gets the hands that count as a
-- player's (their avatar body, their followers) plus its own "who may hurt me". Default deny:
-- until the first PvpPairs nobody may hurt another player here. PvE is untouched -- an NPC is
-- not a hand.
M.pushAvatarPolicyQueued = false
M.pushAvatarPolicyAt = 0
M.pvpMay = {} -- [victim playerId string] = {[attacker playerId string] = true}, from PvpPairs
M.pvpAble = {} -- [playerId, '%.0f'] = true: in at least one of those pairs (finding 970)
M.retagAvatar = function() end -- global.lua applyAvatarPhase
-- OT3-500: [playerId string] = true for each avatar this peer drives WITHOUT being canonical (a
-- region border: the player's cell belongs to another peer). Server AvatarCanonical {off = ids}.
M.borderOf = {}
local AVATAR_POLICY_EVERY = 5.0 -- re-push cadence; a dropped event must not disable the veto
local function pushAvatarPolicy()
    if not (mp.isSystem()) then return end
    local hands = {} -- [object id] = owning player id (string)
    for pid, p in pairs(puppets) do
        if p.obj and p.obj:isValid() then
            local ok, oid = pcall(function() return p.obj.id end)
            if ok and oid then hands[oid] = tostring(pid) end
            -- A follower fights for its leader: its blow is the leader's.
            pcall(function()
                for _, f in pairs(actors.followersOf(pid)) do
                    local okf, fid = pcall(function() return f.obj and f.obj:isValid() and f.obj.id end)
                    if okf and fid and hands[fid] == nil then hands[fid] = tostring(pid) end
                end
            end)
        end
    end
    local placed = (net.flags and net.flags.clientAuthority) == true
    -- ...and the engine's fall damage: a placed avatar's falls are its owner's to claim.
    if mp.setAvatarsPlaced then pcall(mp.setAvatarsPlaced, placed) end
    -- Finding 1027: the hands are ONE list for every body, so they are written once, where each body looks
    -- (avatar.lua pvp.handOf). In each body's own event they were packed and unpacked players times players:
    -- half a frame with 200 in the world, at every cell change of anybody. Only where the store refuses do
    -- they travel with the event: a body without them would judge nobody.
    local kept = pcall(function() require('openmw.storage').globalSection('mpPvp'):set('hands', hands) end)
    for pid, p in pairs(puppets) do
        if p.obj and p.obj:isValid() then
            local may = M.pvpMay[tostring(pid)] or {}
            pcall(function() p.obj:sendEvent('mpAvatarPolicy', { me = tostring(pid), hands = not kept and hands or nil, mayHitMe = may, placed = placed,
                border = M.borderOf[tostring(pid)] == true }) end)
        end
    end
end
-- Server truth (PvpPairs {v = {[victim] = {attackerIds}}}), a full table each time.
function M.applyPvpPairs(data)
    local may = {}
    for victim, list in pairs(type(data) == 'table' and type(data.v) == 'table' and data.v or {}) do
        local set = {}
        for _, a in pairs(type(list) == 'table' and list or {}) do set[tostring(a)] = true end
        may[tostring(victim)] = set
    end
    M.pvpMay = may
    -- Finding 970: whoever somebody may fight, or may fight somebody, carries one more phase key.
    local able, was = {}, M.pvpAble
    local function note(id) id = tonumber(id); if id then able[string.format('%.0f', id)] = true end end
    for victim, set in pairs(may) do
        for attacker in pairs(set) do note(victim); note(attacker) end
    end
    M.pvpAble = able
    for id in pairs(able) do if not was[id] then M.retagAvatar(tonumber(id)) end end
    for id in pairs(was) do if not able[id] then M.retagAvatar(tonumber(id)) end end
    -- OT3-1063 (finding 525): the engine's copy: whom a player's summons, followers and commanded
    -- creatures may fight (mwmp/playersides.hpp).
    if mp.setPvpPairs then pcall(mp.setPvpPairs, may) end
    pushAvatarPolicy()
    -- OT3-1063 (finding 018): the party of each player in a party (pt = {[player id] = party id};
    -- absent from an older server: nobody is in a party). A blow of a member of a follower's
    -- leader's party is a friendly hit (forkrule.friendlyBy, companion.lua; the engine's
    -- MWMechanics::friendlyHit through mp.setPlayerParties).
    local parties = {}
    for pid, party in pairs(type(data) == 'table' and type(data.pt) == 'table' and data.pt or {}) do
        local n, id = tonumber(party), tonumber(pid)
        if id and n then parties[string.format('%.0f', id)] = n end -- a wire id: '%.0f' (Lua 5.4 says '5.0')
    end
    M.parties = parties
    pcall(function() require('openmw.storage').globalSection('mpStory'):set('parties', parties) end)
    if mp.setPlayerParties then pcall(mp.setPlayerParties, parties) end
end

-- Finding 1919: {l = {[player id] = seconds there and back}}, as the server measured it (server/src/core/lines.ts), only
-- for slow lines and only while [rules] forgivenLineMs is set: the engine then also lets a blow land where the enemy stood
-- when that player saw it (mwmp/lagrewind.hpp).
function M.applyLines(data)
    local lines = {}
    for id, s in pairs(type(data) == 'table' and type(data.l) == 'table' and data.l or {}) do
        if tonumber(id) and type(s) == 'number' then lines[string.format('%.0f', tonumber(id))] = s end
    end
    if mp.setPlayerLines then pcall(mp.setPlayerLines, lines) end
end

-- Finding 977: on a player's own client the server names only whom that player may hurt now (mostly nobody). Their
-- shots fly past everybody else (mwworld/projectilemanager.cpp passedByOwnShot).
M.ownMay = {}
function M.applyOwnPairs(data)
    local may = {}
    for victim, list in pairs(type(data) == 'table' and type(data.v) == 'table' and data.v or {}) do
        local set = {}
        for _, a in pairs(type(list) == 'table' and list or {}) do set[string.format('%.0f', tonumber(a) or 0)] = true end
        may[string.format('%.0f', tonumber(victim) or 0)] = set
    end
    M.ownMay = may -- finding 978 (combat.lua mayHurt)
    pcall(mp.setLocalPlayer, net.playerId or 0)
    pcall(mp.setPvpPairs, may)
end

-- OT3-294 part 4: DOWNED, ON THE PEER. The peer resolves most damage to an avatar itself (an
-- NPC's swing or spell, a fall, water), so the server's refusals cannot keep a downed or
-- just-revived player safe on their own. Downed = the avatar is a CORPSE here, exactly what a
-- death on the peer already leaves: the engine then drops it as a combat/pursuit target
-- (aicombat.cpp, aipursue.cpp), never engages it (actors.cpp engageCombat skips the dead), stops
-- its restoration (calculateRestoration) and, at the end of the death animation, clears its
-- active spells -- summons with them. A down the peer did not cause (the owner's client died in
-- a cell this peer does not hold, a body rebuilt at 10% after a restart or a handoff) is made a
-- corpse by avatar.lua on 'on'. After a revive the body is alive and PROTECTED for protectMs:
-- no new fight picks it (mp.setAvatarBusy), running fights on it are stopped, avatar.lua vetoes
-- every hit, holds its health and drops harmful effects, and it does not swing.
-- Every flag ends: PlayerDownedEnd, PlayerRevived / AvatarResurrect, the body's removal, and a
-- safety net (bleedMaxMs + holdMs from the session flags, plus slack) that logs when it fires.
local downedSet = {} -- id -> { deadline = realtime, body = id of the body last told 'on' }
local protectSet = {} -- id -> { untilT = realtime, sweptAt = realtime }
local DOWNED_SLACK_S = 10
-- OT3-906: the server's protectMs IS the window (core/downed.ts protectUntil, [rules].reviveProtectSec,
-- s204 runs 20 s); this cap only refuses a malformed message, so it is config.ts REVIVE_PROTECT_MAX_SEC
-- (the most reviveProtectSec may be). At 10 the peer said "protection over" 10 s into a 20 s window.
local PROTECT_MAX_S = 60
local RESPAWN_GRACE_S = 5 -- OT3-788: a respawned body is out of new fights this long
local respawnGrace = {} -- id -> realtime the respawn grace ends
-- Finding 2430: [rules] respawnGraceSeconds, said to the simulator when it is not the 5 above. Longer than that it is also over at the player's
-- own first blow or hostile spell (the engine, mwmp/avatarbusy.hpp), at one of what they summoned, and when they take something (the server).
M.graceBlow = {} -- id -> true: it ends like that
function M.graceS()
    local n = tonumber(net.flags and net.flags.respawnGrace)
    return n and math.max(0, math.min(PROTECT_MAX_S, n)) or RESPAWN_GRACE_S
end
local downedTickAt = 0
local function downedSafetyS(bleedMs)
    local f = (net.flags and net.flags.downed) or {}
    local bleed = math.max(tonumber(f.bleedMaxMs) or 45000, tonumber(bleedMs) or 0)
    return (bleed + (tonumber(f.holdMs) or 5000)) / 1000 + DOWNED_SLACK_S
end
local function bodyOf(id)
    local p = puppets[id]
    if p and p.obj and p.obj:isValid() then return p.obj end
    return nil
end
local function toBody(id, ev)
    local o = bodyOf(id)
    if o then pcall(function() o:sendEvent('mpAvatarDowned', ev) end) end
    return o
end
-- The engine switch (mwmp/puppets.hpp setAvatarUnharmed): harmful MAGIC does not touch a downed
-- or protected body -- the one path the Lua hit veto cannot see (a spell that zeroes a
-- just-revived body in one frame). pcall: an engine without the binding just lacks the switch.
local function setUnharmed(id, on)
    local o = bodyOf(id)
    if o and mp.setAvatarUnharmed then pcall(mp.setAvatarUnharmed, o, on == true) end
end
M.setUnharmed = setUnharmed
-- Running fights on this body end (companion.lua MP_ScriptOrderSelf stopcombat, on every NPC
-- and creature); the busy flag keeps a new one from starting.
local function sweepFoes(obj)
    for _, a in ipairs(world.activeActors) do
        if a ~= obj and not types.Player.objectIsInstance(a) then
            pcall(function() a:sendEvent('MP_ScriptOrderSelf', { kind = 'stopcombat', target = obj }) end)
        end
    end
end
-- A downed owner's followers stand down (summons are already gone with the corpse's spells).
local function followersPassive(id)
    for _, f in pairs(actors.followersOf(id)) do
        if f.obj and f.obj:isValid() then pcall(function() f.obj:sendEvent('RemoveAIPackages', 'Combat') end) end
    end
end
function M.graceOver(id, why)
    if not respawnGrace[id] then return end
    respawnGrace[id], M.graceBlow[id] = nil, nil
    local o = bodyOf(id)
    if o and not protectSet[id] then pcall(mp.setAvatarBusy, o, false) end
    if why then print(string.format('[mp] respawn: #%s is no longer left alone (%s)', tostring(id), why)) end
end
-- Finding 2430: what a player summons strikes for them (a companion does not: whoever is attacked beside them may defend themselves).
function M.graceSummonStruck(attacker)
    if next(M.graceBlow) == nil or not attacker then return end
    local ok, master = pcall(mp.summonerOf, attacker)
    if not (ok and master) then return end
    for id in pairs(M.graceBlow) do
        local o = bodyOf(id)
        if o and o.id == master.id then M.graceOver(id, 'their summons') return end
    end
end
local function endProtect(id, why)
    if not protectSet[id] then return end
    protectSet[id] = nil
    local o = bodyOf(id)
    if o then pcall(mp.setAvatarBusy, o, respawnGrace[id] ~= nil, M.graceBlow[id]) end -- OT3-535 decision 4: a menu never spares a player from NPCs
    setUnharmed(id, downedSet[id] ~= nil)
    print(string.format('[mp] downed: #%s protection over (%s)', tostring(id), why))
end
function M.downedClear(id, why)
    if downedSet[id] then
        downedSet[id] = nil
        toBody(id, { kind = 'off' })
        setUnharmed(id, protectSet[id] ~= nil)
        print(string.format('[mp] downed: #%s cleared (%s)', tostring(id), why))
    end
end
-- AvatarResurrect (global.lua MP_AvatarResurrect, after the body is stood up): the server's
-- bars, and the protection window when the revive carries one.
-- OT3-771 (s724 on 468af73c): A RESURRECT THAT DID NOT TAKE. After a respawn the server said
-- the player lives (AvatarResurrect: revivePuppet's mp.resurrect, then this revive), the body's
-- bar came back (17.5/35, a weakened respawn's half) -- yet the engine still held it dead for
-- 20+ s ("dead-latch mismatch"): the resurrect met a body in flight (the respawn's teleport) and
-- did nothing, and a body the engine holds dead is no target, no foe, nothing. So: a body dead
-- with a living bar for 1.5 s, the player not downed, a resurrect asked for in the last minute
-- -> resurrect it again, and put the bar back (the engine's resurrect refills to base) through
-- the body's own revive (avatar.lua: stat setters are Self-gated). At most once per 3 s.
M.resurrectAt = {} -- id -> realtime of the server's last AvatarResurrect for that player
local latchSince, latchFixAt = {}, {}
function M.clearDeadLatch(id, obj, dead, hpNow, now)
    if not (dead and hpNow >= 1) then latchSince[id] = nil; return false end
    latchSince[id] = latchSince[id] or now
    if now - latchSince[id] < 1.5 or downedSet[id] then return false end
    local asked = M.resurrectAt[id]
    if not asked or now - asked > 60 or now - (latchFixAt[id] or -10) < 3 then return false end
    latchFixAt[id] = now
    pcall(mp.resurrect, obj)
    M.statsHoldUntil[id] = now + 0.3 -- not the resurrect's full bar before the revive lands
    pcall(function() obj:sendEvent('mpAvatarDowned', { kind = 'revive', hp = hpNow }) end)
    print(string.format('[mp] avatar #%s dead-latch cleared: resurrected again at hp=%.1f', tostring(id), hpNow))
    return true
end
function M.downedRevive(id, data)
    M.resurrectAt[id] = core.getRealTime()
    M.downedClear(id, 'resurrect')
    -- Finding 2430: whoever still fights them is done with them, with no time limit ([rules] deathEndsAggro, mwmp/donewith.hpp). Before
    -- the sweeps below, which end those fights: a knocked out one never saw them lie there. After a friend's revive as well.
    local fell = mp.avatarFell and bodyOf(id)
    if fell then pcall(mp.avatarFell, fell) end
    local ms = tonumber(data.protectMs) or 0
    -- OT3-175: a repeat death's respawn comes back at half. The resurrect above refilled the
    -- body to base, and this peer rules the player's bars, so its next report would have
    -- handed the owner full health back (undoing the client's halving).
    local weak = data.weakened == true or nil
    -- OT3-1063 finding 426: an ordinary respawn refills EVERY bar (restoreHp, as the client does). The
    -- engine's resurrect refills health alone, so the next report took fatigue and magicka back to what
    -- they were at the death (live: 7/160 fatigue after a minute's wait).
    local full = data.restoreHp == true and not weak or nil
    if data.hp or weak or full then M.statsHoldUntil[id] = core.getRealTime() + 0.3 end
    if data.hp or data.fatigueFraction or ms > 0 or weak or full then
        toBody(id, { kind = 'revive', hp = tonumber(data.hp), fatigueFraction = tonumber(data.fatigueFraction), weakened = weak, full = full,
            protectMs = math.min(ms, PROTECT_MAX_S * 1000) })
    end
    if ms <= 0 then
        -- OT3-788 (s728 on d28601ee): A RESPAWN IS NOT A RETURN TO THE FIGHT. A Dark Brotherhood
        -- assassin killed A in Arrille's tradehouse; A respawned at -2,-9 and died there three more
        -- times, 6-11 s apart, the assassin still landing blows on the same body. The engine drops
        -- a dead target, but the resurrect stands the SAME object up with its foes' combat
        -- packages still pointing at it, and the body follows its owner out only once the
        -- teleport lands: every foe went straight back at it. So every respawn sweeps the body's
        -- foes (their fights on it end, the killer's included) and keeps it out of new fights for
        -- RESPAWN_GRACE_S -- no hit veto (a respawn is no revive protection), just the busy flag
        -- the protection uses, ended by the same tick.
        local o = bodyOf(id)
        if o then
            local s = M.graceS()
            respawnGrace[id] = core.getRealTime() + s -- not protectSet: hits still land
            M.graceBlow[id] = s > RESPAWN_GRACE_S or nil
            pcall(mp.setAvatarBusy, o, true, M.graceBlow[id])
            sweepFoes(o)
            print(string.format('[mp] respawn: #%s foes stood down, %.0f s out of new fights', tostring(id), s))
        end
        return
    end
    local now = core.getRealTime()
    protectSet[id] = { untilT = now + math.min(ms / 1000, PROTECT_MAX_S), sweptAt = now }
    local o = bodyOf(id)
    if o then
        pcall(mp.setAvatarBusy, o, true)
        sweepFoes(o)
    end
    setUnharmed(id, true)
    print(string.format('[mp] downed: #%s revived, protected %.1f s', tostring(id), ms / 1000))
end
-- Finding 1306 (server core/storymovie.ts): a story movie plays for this player and their game stands
-- still, as the original's world does; ours goes on. The revive's protection, without the revive: no
-- blow, no spell, no new fight, a running one on them ends. Said again while the movie plays; ms 0 =
-- it is over. A peer that holds no body of theirs keeps nothing.
function M.movieProtect(id, ms)
    if ms <= 0 then
        if protectSet[id] then toBody(id, { kind = 'protect', protectMs = 0 }) end
        endProtect(id, 'the movie')
        return
    end
    local o = bodyOf(id)
    if not o then return end
    local now = core.getRealTime()
    protectSet[id] = { untilT = now + math.min(ms / 1000, PROTECT_MAX_S), sweptAt = now, movie = true }
    toBody(id, { kind = 'protect', protectMs = ms })
    pcall(mp.setAvatarBusy, o, true)
    setUnharmed(id, true)
    sweepFoes(o)
end
-- OT3-278: a player who LEFT the world (global.lua MP_PlayerLeaveWorld): every per-player row
-- here that nothing else clears. An id is not given again before 65,535 joins (server players.ts
-- allocId), so what is left behind is kept until the simulator restarts.
function M.forgetPlayer(id)
    avatarDocDirty[id] = nil
    avatarDocFails[id] = nil
    spellAddPending[id] = nil
    shedProbeAt[id] = nil
    M.spendWait[id] = nil
    deadMismatchAt[id] = nil
    avatarBoundLast[id] = nil
    fallheal.forget(id) -- OT3-895
    floorAsk[id], avatarDry[id], avatarDryObj[id] = nil, nil, nil -- OT3-916
    ownerWater[id], avatarWaterSent[id] = nil, nil -- OT3-943
    -- Finding 2021: and these, the first of them a character's whole spell list.
    avatarSpellsPrev[id], avatarSpellsCured[id], avatarOwnerEffectsBody[id] = nil, nil, nil
    M.takenOff[id] = nil
    M.resurrectAt[id], latchSince[id], latchFixAt[id] = nil, nil, nil
end
-- The body is gone (left, rebuilt): nothing of it may outlive it.
function M.downedForget(id)
    M.statsHoldUntil[id] = nil
    respawnGrace[id], M.graceBlow[id] = nil, nil
    downedSet[id] = nil
    protectSet[id] = nil
end
function M.isDowned(id) return downedSet[id] ~= nil end
function M.isProtected(id) return protectSet[id] ~= nil end
local function downedTick(now)
    if not mp.isSystem() or now - downedTickAt < 0.5 then return end
    downedTickAt = now
    for id, d in pairs(downedSet) do
        if now >= d.deadline then
            -- THE SAFETY NET. The server always ends a down (revive, bleed-out, give-up, wipe,
            -- disconnect); reaching this means an end never arrived here.
            print(string.format('[mp] downed: SAFETY NET fired for #%s (no end from the server)', tostring(id)))
            M.downedClear(id, 'safety net')
        else
            local o = bodyOf(id)
            -- A new body (spawned after the down: restart, handoff, rebuild) is told too.
            if o and o.id ~= d.body then
                d.body = o.id
                toBody(id, { kind = 'on', safetyS = d.deadline - now })
                setUnharmed(id, true)
            end
            followersPassive(id)
        end
    end
    for id, untilT in pairs(respawnGrace) do -- OT3-788
        if now >= untilT then
            M.graceOver(id)
        elseif M.graceBlow[id] and mp.avatarStruck then
            local o = bodyOf(id)
            local ok, struck = pcall(mp.avatarStruck, o)
            if o and ok and struck == true then M.graceOver(id, 'their own blow') end
        end
    end
    for id, pr in pairs(protectSet) do
        local o = bodyOf(id)
        if now >= pr.untilT or not o then
            endProtect(id, o and 'window' or 'no body')
        elseif now - pr.sweptAt >= 1 then
            pr.sweptAt = now
            pcall(mp.setAvatarBusy, o, true)
            setUnharmed(id, true) -- a rebuilt body is a new ref
            sweepFoes(o)
        end
    end
end
M.downedTick = downedTick
M.handlers = {
    MP_PvpPairs = function(data) if mp.isSystem() then M.applyPvpPairs(data) else M.applyOwnPairs(data) end end,
    MP_PlayerLines = function(data) if mp.isSystem() then M.applyLines(data) end end, -- finding 1919
    MP_AvatarProtect = function(data) -- finding 1306
        if not mp.isSystem() or type(data) ~= 'table' or type(data.id) ~= 'number' then return end
        M.movieProtect(data.id, tonumber(data.ms) or 0)
    end,
    MP_AvatarGraceOver = function(data) -- finding 2430: they took something
        if mp.isSystem() and type(data) == 'table' and M.graceBlow[data.id] then M.graceOver(data.id, 'they took something') end
    end,
    MP_AvatarCalms = function(data) -- finding 620
        if type(data) ~= 'table' then return end
        if not mp.isSystem() then -- finding 1434: our own row, or none
            local me = world.players[1]
            local _, row = next(type(data.calms) == 'table' and data.calms or {})
            local list = type(row) == 'table' and type(row.fight) == 'table' and row.fight or nil
            if me and mp.setAvatarCalms then pcall(mp.setAvatarCalms, me, list) end
            return
        end
        avatarCalms = {}
        for _, row in pairs(type(data.calms) == 'table' and data.calms or {}) do
            if type(row) == 'table' and type(row.id) == 'number' and type(row.fight) == 'table' then
                avatarCalms[string.format('%.0f', row.id)] = row.fight
            end
        end
        for id, p in pairs(puppets) do
            if p.obj and p.obj:isValid() then applyCalms(id, p.obj) end
        end
    end,
    MP_QuestFoes = function(data) -- finding 2556
        if type(data) ~= 'table' or not mp.isSystem() then return end
        questFoes = {}
        for _, row in pairs(type(data.foes) == 'table' and data.foes or {}) do
            if type(row) == 'table' and type(row.id) == 'number' and type(row.refs) == 'table' then
                questFoes[string.format('%.0f', row.id)] = row.refs
            end
        end
        for id, p in pairs(puppets) do
            if p.obj and p.obj:isValid() then applyFoes(id, p.obj) end
        end
    end,
    -- Finding 676: avatar.lua, right after it registered its body (its cell is loaded now). Everything said
    -- about the body before that was dropped by the engine; the "last sent" rows would never say it again.
    mpAvatarActive = function(d)
        if not mp.isSystem() or type(d) ~= 'table' or not d.obj then return end
        for id, p in pairs(puppets) do
            if p.obj and p.obj:isValid() and p.obj.id == d.obj.id then
                layMarks(id, p.obj, avatarDocs[id] or {})
                avatarDryObj[id], avatarWaterSent[id] = nil, nil -- said again by their next tick
                if downedSet[id] or protectSet[id] then setUnharmed(id, true) end
                if protectSet[id] or respawnGrace[id] then pcall(mp.setAvatarBusy, p.obj, true, not protectSet[id] and M.graceBlow[id] or nil) end
                if protectSet[id] and protectSet[id].movie then -- finding 1306: a new body knows nothing of the movie
                    toBody(id, { kind = 'protect', protectMs = (protectSet[id].untilT - core.getRealTime()) * 1000 })
                end
                return
            end
        end
    end,
    MP_AvatarWater = function(data) M.avatarWater(data) end, -- OT3-943: the owner's own water for its cell
    -- OT3-500: the full list each time; pushed to every body at once (and on the policy cadence).
    MP_AvatarCanonical = function(data)
        if not mp.isSystem() or type(data) ~= 'table' then return end
        local set = {}
        for _, id in pairs(type(data.off) == 'table' and data.off or {}) do set[tostring(id)] = true end
        M.borderOf = set
        pushAvatarPolicy()
    end,
    -- OT3-500: a blow on a NON-canonical avatar (avatar.lua cancelled it here); the server hands it
    -- to the peer that owns the player's cell (combat.ts borderHit).
    mpAvatarBorderHit = function(d)
        if not mp.isSystem() or type(d) ~= 'table' then return end
        local id = tonumber(d.id)
        if not id or type(d.damage) ~= 'table' then return end
        local dmg = {}
        for _, k in ipairs({ 'health', 'fatigue', 'magicka' }) do
            if type(d.damage[k]) == 'number' then dmg[k] = d.damage[k] end
        end
        if next(dmg) == nil then return end
        local body = { id = id, damage = dmg, strength = tonumber(d.strength) or 0,
            sourceType = type(d.sourceType) == 'string' and d.sourceType or 'Unspecified' }
        if type(d.hitPos) == 'table' then body.hitPos = d.hitPos end
        if type(d.ammo) == 'string' then body.ammoId = d.ammo end
        if type(d.by) == 'number' then body.by = d.by end -- OT3-552: the striking player
        mp.sendEvent('AvatarBorderHit', body)
    end,
    MP_PlayerDowned = function(data)
        if not mp.isSystem() or type(data) ~= 'table' or type(data.id) ~= 'number' then return end
        local id = data.id
        endProtect(id, 'down')
        local now = core.getRealTime()
        local d = downedSet[id] or {}
        d.deadline = now + downedSafetyS(data.bleedMs) -- a replay refreshes it
        downedSet[id] = d
        local o = bodyOf(id)
        d.body = o and o.id or nil
        if o then toBody(id, { kind = 'on', safetyS = d.deadline - now }) end
        setUnharmed(id, true)
        followersPassive(id)
        print(string.format('[mp] downed: #%s down (bleed %.0f s, safety %.0f s, body=%s)', tostring(id),
            (tonumber(data.bleedMs) or 0) / 1000, d.deadline - now, tostring(o ~= nil)))
    end,
    -- The stand-up itself is AvatarResurrect, sent to every peer (OT3-501: each of them laid its
    -- body of the player down above, and only the resurrect stands one up); this lets go of the
    -- down on every peer.
    MP_PlayerRevived = function(data)
        if not mp.isSystem() or type(data) ~= 'table' or type(data.id) ~= 'number' then return end
        M.downedClear(data.id, 'revived')
    end,
    MP_PlayerDownedEnd = function(data)
        if not mp.isSystem() or type(data) ~= 'table' or type(data.id) ~= 'number' then return end
        M.downedClear(data.id, 'end:' .. tostring(data.reason))
        endProtect(data.id, 'end')
    end,
}

M.lastInputSeq = lastInputSeq
M.appliedSeq = appliedSeq
M.appliedPose = appliedPose
M.avatarUsing = avatarUsing
M.lastInputFlags = lastInputFlags
M.jumpPending = jumpPending
M.usePending = usePending
M.avatarDocs = avatarDocs
M.avatarDocDirty = avatarDocDirty
M.avatarDocAppliedGen = avatarDocAppliedGen
M.avatarDocGranted = avatarDocGranted
M.avatarStateGate = avatarStateGate
M.avatarDocCounts = avatarDocCounts
M.applyAvatarDoc = applyAvatarDoc
M.avatarDocTick = avatarDocTick
M.avatarLanded = avatarLanded
M.avatarFloor = avatarFloor -- OT3-916
M.avatarStreamTick = avatarStreamTick
M.avatarStatsLast = avatarStatsLast
M.avatarStatsSentAt = avatarStatsSentAt
M.avatarStatsTick = avatarStatsTick
M.avatarItemStatesLast = avatarItemStatesLast
M.avatarItemStatesSentAt = avatarItemStatesSentAt
M.avatarItemStatesTick = avatarItemStatesTick
M.ownerActive = ownerActive
M.visibleEffectIndexes = visibleEffectIndexes
-- Finding 1860: of the remembered spell `key`, only the effects `left` still run (a new entry: the old
-- one is the message's own table).
function M.unveil(seen, key, left)
    local op, still = seen[key], {}
    if not op then return end
    for _, i in ipairs(left or {}) do still[i] = true end
    local new = { effects = {}, mags = op.mags and {} or nil }
    for k, v in pairs(op) do if new[k] == nil then new[k] = v end end
    for n, i in ipairs(op.effects or {}) do
        if still[i] then
            new.effects[#new.effects + 1] = i
            if op.mags then new.mags[#new.effects] = op.mags[n] end
        end
    end
    seen[key] = new
end
M.effectFxOf = effectFxOf
-- OT3-1063 (finding 013): what each player is under as the server last said (id -> { op key -> op }),
-- and the bodies that must be given it again (spawned, rebuilt; on the peer: not simulated yet, finding 865).
M.observedActives = {}
M.activesReplay = {}
M.effectsSay = {} -- id -> list: say what runs on this body at the next effects beat
--- True while this engine runs the body's effects: it stands in a loaded cell.
function M.simulated(obj)
    for _, a in ipairs(world.activeActors) do if a.id == obj.id then return true end end
    return false
end
M.withoutBarCarried = withoutBarCarried
M.rolledMagnitudes = rolledMagnitudes
M.avatarSpellsReported = avatarSpellsReported
M.avatarEffectsReported = avatarEffectsReported
M.avatarOwnerEffectsSeen = avatarOwnerEffectsSeen
M.avatarEffectsTick = avatarEffectsTick
M.peerRulesTick = peerRulesTick
M.scriptNotesTick = scriptNotesTick
M.avatarCrimeTick = avatarCrimeTick
M.avatarArrestTick = avatarArrestTick
M.avatarMurderTick = avatarMurderTick

-- OT3-1063 finding 294: AN AVATAR'S ARROW STUCK IN AN ACTOR IS ITS PLAYER'S. combat.cpp no longer
-- stores it in the shared actor (each character's copy of the corpse held it, OT3-82); the server
-- keeps it for the shooter's own copy (worldstate.ts arrowStuck). A fork's variant has its own
-- corpse rows, so its arrow goes back into the variant as before. Drained every frame.
function M.stuckArrowTick()
    if not mp.isSystem() or not mp.takeStuckArrows then return end
    for id, p in pairs(puppets) do
        if p.obj and p.obj:isValid() then
            local ok, list = pcall(mp.takeStuckArrows, p.obj)
            if ok and type(list) == 'table' then
                for _, e in ipairs(list) do
                    pcall(function()
                        local v = e.victim
                        if not (v and v:isValid() and type(e.item) == 'string') then return end
                        local addr = (not variants.originalOf(v)) and actors.actorAddrOf(v)
                        if addr then
                            mp.sendEvent('PeerArrowStuck', { ref = addr.ref, net = addr.net,
                                cellKey = actors.cellKeyOfObj(v), by = id, item = e.item })
                        else
                            world.createObject(e.item, 1):moveInto(types.Actor.inventory(v))
                        end
                    end)
                end
            end
        end
    end
end
-- OT3-1063 finding 532: the on-strike enchantments the engine kept back for their blow's verdict
-- (mwmp/strikehold.hpp) go to combat.lua onHeldStrike(playerId, victim, item, indexes, splash, indirect).
function M.heldStrikeTick(land)
    if not mp.isSystem() or not mp.takeHeldStrikes then return end
    for id, p in pairs(puppets) do
        if p.obj and p.obj:isValid() then
            local ok, list = pcall(mp.takeHeldStrikes, p.obj)
            if ok and type(list) == 'table' then
                for _, s in ipairs(list) do
                    local okL, err = pcall(land, id, s.victim, s.item, s.indexes, s.splash, s.indirect)
                    if not okL then print('[mp] held strike failed: ' .. tostring(err)) end
                end
            end
        end
    end
end
M.AVATAR_POLICY_EVERY = AVATAR_POLICY_EVERY
M.pushAvatarPolicy = pushAvatarPolicy

return M
