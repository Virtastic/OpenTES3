-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- ONE COPY of the small helpers several mp scripts used to carry their own copy of (OT3-237).
-- Pure: no engine requires, so it loads in global and local contexts and in the Lua runner.
local shared = {}

-- Chargen sanctuary: the opening is driven by Morrowind's own scripts on the actors in these
-- cells, so nothing of ours belongs in them. Kept in step with server/src/core/movement.ts.
-- Exact names (backlog 385): a substring on 'census' made every Tamriel Rebuilt Census and
-- Excise office a sanctuary.
function shared.isChargenCell(cellKey)
    local k = string.lower(tostring(cellKey or ''))
    return k == 'seyda neen, census and excise office' or k == 'imperial prison ship'
end

-- The server's cell key: "x,y" for an exterior, the lowercased name otherwise; nil for no cell.
function shared.cellKeyOf(cell)
    if not cell then return nil end
    if cell.isExterior then return cell.gridX .. ',' .. cell.gridY end
    return string.lower(cell.name)
end

-- OT3-566: IS THIS OBJECT IN THE CELL A FORWARDED CLAIM NAMES? The wire resolves a RefNum to
-- the object wherever this engine has it loaded, and the server reach-checks only the cell the
-- client named, so a client naming its own cell and a far object's ref reached that object
-- (a world script's OnActivate, an NPC's locals, a dialogue park). True for the same cell, or
-- outdoors a neighbouring one (an object on a border, an actor that just crossed); true too when
-- either side is unknown: a missing fact is not a contradiction.
function shared.inClaimedCell(obj, cellKey)
    if type(cellKey) ~= 'string' or cellKey == '' then return true end
    local ok, key = pcall(function() return obj.cell and shared.cellKeyOf(obj.cell) or nil end)
    if not ok or type(key) ~= 'string' then return true end
    cellKey = string.lower(cellKey)
    if key == cellKey then return true end
    local ax, ay = key:match('^(-?%d+),(-?%d+)$')
    local bx, by = cellKey:match('^(-?%d+),(-?%d+)$')
    if ax and bx then
        return math.abs(tonumber(ax) - tonumber(bx)) <= 1 and math.abs(tonumber(ay) - tonumber(by)) <= 1
    end
    return false
end

-- OT3-566: is this player's body within `reach` units of the object? Told only when both stand
-- in the same cell or both outdoors; nil otherwise (no body here, no position, or a body that
-- has not arrived in the object's cell yet: the cell itself is the claim inClaimedCell checks).
function shared.bodyWithin(body, obj, reach)
    local ok, near = pcall(function()
        if not body or not body:isValid() or not body.position or not obj.position then return nil end
        local bc, oc = body.cell, obj.cell
        if not bc or not oc then return nil end
        if not (bc.isExterior and oc.isExterior) and shared.cellKeyOf(bc) ~= shared.cellKeyOf(oc) then return nil end
        local d = body.position - obj.position
        return d.x * d.x + d.y * d.y + d.z * d.z <= reach * reach
    end)
    if not ok then return nil end
    return near
end

-- flags arrive as LSER doubles; pure-arithmetic bit test
function shared.bit(flags, n)
    return math.floor((flags or 0) / 2 ^ n) % 2 == 1
end

function shared.shortestArc(a)
    while a > math.pi do a = a - 2 * math.pi end
    while a < -math.pi do a = a + 2 * math.pi end
    return a
end

-- A BOUND ITEM (Bound Dagger, Bound Cuirass...): the engine names each record in a GMST. `core`
-- is passed in (this file stays pure); the set is read once. identity.lua keeps them out of the
-- doc; global.lua (OT3-447) does not fabricate one on an avatar, whose own effect conjures it.
local boundIds = nil
local BOUND_GMSTS = { 'sMagicBoundBattleAxeID', 'sMagicBoundCuirassID', 'sMagicBoundDaggerID',
    'sMagicBoundGlovesID', 'sMagicBoundHelmID', 'sMagicBoundLongbowID', 'sMagicBoundLongswordID',
    'sMagicBoundMaceID', 'sMagicBoundShieldID', 'sMagicBoundSpearID', 'sMagicBoundBootsID',
    'sMagicBoundLeftGauntletID', 'sMagicBoundRightGauntletID' }
function shared.isBoundRecord(core, id)
    if boundIds == nil then
        boundIds = {}
        pcall(function()
            for _, name in ipairs(BOUND_GMSTS) do
                local v = core.getGMST(name)
                if type(v) == 'string' and v ~= '' then boundIds[string.lower(v)] = true end
            end
        end)
    end
    return boundIds[string.lower(tostring(id))] == true
end

-- OT3-629: THE BOUND RECORDS AN ACTOR'S RUNNING EFFECTS CONJURE (lowercase record id -> true),
-- read from its active spells. The doc never lists a bound item (identity.lua keeps them out),
-- so the avatar's inventory reconcile shed the conjured blade the moment the relayed equipment
-- stopped naming it: the peer fought on with no weapon while the owner still held one. A record
-- here is kept while its effect runs; the engine takes it back when the effect ends.
local BOUND_EFFECT_GMSTS = {
    bounddagger = { 'sMagicBoundDaggerID' }, boundlongsword = { 'sMagicBoundLongswordID' },
    boundmace = { 'sMagicBoundMaceID' }, boundbattleaxe = { 'sMagicBoundBattleAxeID' },
    boundspear = { 'sMagicBoundSpearID' }, boundlongbow = { 'sMagicBoundLongbowID' },
    boundcuirass = { 'sMagicBoundCuirassID' }, boundhelm = { 'sMagicBoundHelmID' },
    boundboots = { 'sMagicBoundBootsID' }, boundshield = { 'sMagicBoundShieldID' },
    boundgloves = { 'sMagicBoundLeftGauntletID', 'sMagicBoundRightGauntletID' },
}
function shared.conjuredBoundRecords(core, activeSpells)
    local out = {}
    pcall(function()
        for _, sp in pairs(activeSpells) do
            for _, e in ipairs(sp.effects or {}) do
                local names = BOUND_EFFECT_GMSTS[string.lower(tostring(e.id))]
                for _, name in ipairs(names or {}) do
                    local v = core.getGMST(name)
                    if type(v) == 'string' and v ~= '' then out[string.lower(v)] = true end
                end
            end
        end
    end)
    return out
end

-- setEquipment only works once the granted items exist in the inventory (createObject+moveInto
-- lands a frame or more later): wait until every pending record is there or the deadline
-- passes, then equip. Returns true once it has tried, and the caller drops `pending`.
-- BY OBJECT, THE LARGEST STACK. A record id equips the first matching stack, and the pack can
-- hold two of the same record: the single item an equipment push fabricated before the
-- inventory doc arrived, and the real stack the doc granted beside it. A quiver bound to the
-- lone arrow loosed one shot with the other twenty-three still in the pack.
function shared.equipWhenReady(types, actor, pending, deadline, now, tag)
    local best = {}
    for _, item in ipairs(types.Actor.inventory(actor):getAll()) do
        local b = best[item.recordId]
        if not b or (item.count or 1) > (b.count or 1) then best[item.recordId] = item end
    end
    if now <= deadline then
        for _, id in pairs(pending) do
            if not best[id] then return false end
        end
    end
    local slots = {}
    for slot, id in pairs(pending) do slots[slot] = best[id] or id end
    local ok, err = pcall(types.Actor.setEquipment, actor, slots)
    if not ok then print('[mp] ' .. tag .. ' equip failed: ' .. tostring(err)) end
    return true
end

-- What an attribute's damage becomes when the owner's engine lowered theirs from `cur`-ish to `to`
-- by `by` without an effect the relay carries (OT3-300, playerstate.ts AvatarRestore `ad`): lowered
-- by at most `by` (damage this body took since, not mirrored by the owner yet, stays) and never
-- below `to` (a relayed Restore Attribute that already healed this body is not counted twice).
function shared.damageAfterCure(cur, to, by)
    cur, to, by = tonumber(cur) or 0, tonumber(to) or 0, tonumber(by) or 0
    if by <= 0 or cur <= to then return cur end
    return math.max(0, cur - math.min(by, cur - to))
end

-- "StartCombat Player" ON THE SIM PEER aims at its idle dummy (the engine's Player there), which
-- nobody sees and no blow can land on (combat.cpp skips it): the NPC walks up to where the dummy
-- stands beside a real player and swings at air -- or, with the arc skipping the dummy, at
-- whoever stands next to it -- while the client's own 'scriptcombat' claim stacks the REAL fight
-- (the claimer's avatar) on top. Given the actor's Combat targets, returns the list to keep (nil:
-- nothing to change): every non-dummy target; if that leaves none, the nearest avatar
-- (`nearest()`, may be nil = the fight is dropped). companion.lua applies it on the peer.
function shared.dummyCombatRetarget(targets, isDummy, nearest)
    local dummy, keep = false, {}
    for _, t in ipairs(targets or {}) do
        if isDummy(t) then dummy = true else keep[#keep + 1] = t end
    end
    if not dummy then return nil end
    if #keep == 0 then
        local a = nearest()
        if a then keep[1] = a end
    end
    return keep
end

-- OT3-541: do two refs see each other (mwmp/phases.hpp phasesMeet)? `a`/`b` are mp.refPhases
-- lists: empty (or nil, an engine without the binding) is untagged and meets everything; two
-- tagged refs meet when they share a key.
function shared.phasesMeet(a, b)
    if type(a) ~= 'table' or type(b) ~= 'table' or #a == 0 or #b == 0 then return true end
    for _, ka in ipairs(a) do
        for _, kb in ipairs(b) do
            if ka == kb then return true end
        end
    end
    return false
end

-- OT3-349: the script that explains a same-cell jump the player is declaring, or nil. `move` is
-- the last mp.takeSelfScriptMove (with `at` = when it was taken): it explains the jump when it is
-- recent (SCRIPT_MOVE_S), in the same cell and put the player within SNAP of where they now are.
-- A move that explains nothing explains nothing: the script name is what the server checks.
shared.SCRIPT_MOVE_S = 1.0
function shared.scriptJumpCause(move, cellKey, x, y, z, now)
    if type(move) ~= 'table' or type(move.at) ~= 'number' or now - move.at > shared.SCRIPT_MOVE_S then return nil end
    if move.cellKey ~= cellKey or type(move.x) ~= 'number' or type(move.y) ~= 'number' or type(move.z) ~= 'number' then return nil end
    local dx, dy, dz = x - move.x, y - move.y, z - move.z
    if dx * dx + dy * dy + dz * dz > 256 * 256 then return nil end
    local script = type(move.script) == 'string' and move.script ~= '' and string.sub(move.script, 1, 64) or '?'
    return script
end

-- OT3-1002: DOES A LEADER'S MOVE LEAVE ITS FOLLOWERS TO WALK? On the peer a relayed
-- PlayerCellChange that is not walked (more than SNAP_DIST in one frame) teleports the avatar,
-- and global.lua carries the avatar's followers along -- "companions come through the door too",
-- because the engine only carries the followers of a PLAYER. Vanilla carries them through a door
-- and on travel, and never on Recall, an Intervention or a script's Position (ActionTeleport's
-- teleportFollowers is false for all of those). A jump that stays in the open world and lands
-- within FOLLOW_RANGE of where the leader stood is none of the first two: it is a snap, the
-- avatar's catch-up (player.lua, up to 400 u), a Recall a few steps off. Carried there, an escort
-- guide walking AHEAD of its charge was put back onto the charge's exact spot, overlapping it
-- (s340 on 0ed264dd: eldafire, waiting 527 u ahead, was carried 116 u back onto A's landing and
-- stood 45 s with A 36 u off in its way; OT3-894's "walked 130 u away from DEST" was the same
-- carry). Within that range the follower's own package walks to the leader, as in vanilla.
-- `from`/`to` are the leader's positions (tables or vectors with x, y, z). Interiors and
-- interior<->exterior moves are doors: carried as before.
shared.FOLLOW_RANGE = 800 -- mwworld/actionteleport.cpp getFollowers: further is not following
local function exteriorKey(key)
    return type(key) == 'string' and string.match(key, '^%-?%d+,%-?%d+$') ~= nil
end
function shared.followersWalkTo(prevCell, cellKey, from, to)
    if not (exteriorKey(prevCell) and exteriorKey(cellKey)) then return false end
    if type(from) ~= 'table' and type(from) ~= 'userdata' then return false end
    if type(to) ~= 'table' and type(to) ~= 'userdata' then return false end
    local fx, fy, fz, tx, ty, tz = tonumber(from.x), tonumber(from.y), tonumber(from.z), tonumber(to.x), tonumber(to.y), tonumber(to.z)
    if not (fx and fy and fz and tx and ty and tz) then return false end
    local dx, dy, dz = tx - fx, ty - fy, tz - fz
    return dx * dx + dy * dy + dz * dz <= shared.FOLLOW_RANGE * shared.FOLLOW_RANGE
end

-- OT3-899: THE HEALTH MAXIMUM TO WRITE BEFORE A RESTORED WEREWOLF TRANSFORMS. The doc's hp.b is
-- the maximum of the form the character was in (a wolf's is the man's x fWereWolfHealth: the
-- client reports it, playerstate.ts takes the exact doubling, the avatar stands on it). The
-- engine's transformation multiplies the CURRENT base again (actorutil.cpp applyWerewolfStats:
-- setHealth(base * fWereWolfHealth)), so writing the wolf's maximum and then transforming gave a
-- wolf with four times the man's health, and dawn (restoreWerewolfStats, base / 2) a man with
-- twice his for good. A body that is still a man gets the man's maximum; one already a wolf (the
-- transformation will not run again) gets the doc's as it is. `mult` is fWereWolfHealth.
function shared.wolfRestoreBase(b, wolfRecord, alreadyWolf, mult)
    if type(b) ~= 'number' then return b end
    if wolfRecord ~= true or alreadyWolf == true then return b end
    mult = tonumber(mult)
    if not mult or mult <= 0 then mult = 2 end
    return b / mult
end

return shared
