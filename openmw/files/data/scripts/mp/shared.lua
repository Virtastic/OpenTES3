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

-- OT3-1063 (finding 104): can a thing in cell key `a` be seen (and measured against) from `b`?
-- The same cell, or two neighbouring exterior cells (Vvardenfell's exterior is one coordinate
-- space; Seyda Neen, Balmora and Vivec straddle borders). The Lua twin of the server's
-- cellsVisible (server/src/core/movement.ts). nil on either side: false.
function shared.cellsVisible(a, b)
    if a == nil or b == nil then return false end
    if a == b then return true end
    local ax, ay = string.match(tostring(a), '^(-?%d+),(-?%d+)$')
    local bx, by = string.match(tostring(b), '^(-?%d+),(-?%d+)$')
    if not ax or not bx then return false end
    return math.abs(tonumber(ax) - tonumber(bx)) <= 1 and math.abs(tonumber(ay) - tonumber(by)) <= 1
end

-- OT3-1063 finding 1883: CAN THE DISTANCE BETWEEN THESE TWO BE MEASURED? The sim peer holds every occupied room
-- at once and each interior has its own coordinates round 0. The Lua twin of the engine's MWMP::roomsMeet: the same
-- interior, or both in the open. A cell that cannot be read is no contradiction.
function shared.oneSpace(a, b)
    local function key(o)
        local ok, k = pcall(function() return o.cell.isExterior and '' or shared.cellKeyOf(o.cell) end)
        return ok and k or nil
    end
    local ka, kb = key(a), key(b)
    return ka == nil or kb == nil or ka == kb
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

-- OT3-1063 finding 429: WHICH ATTACK A PLAYER'S PRESS IS (1 chop, 2 slash, 3 thrust, 0 = the engine picks
-- at random): mwmechanics/character.cpp getMovementBasedAttackType, or getBestAttack when "Always Use
-- Best Attack" is on. The engine asks this of the player's own body only; the avatar has to be told.
-- `rec` is the held weapon's record (nil = bare hands, which have no best attack).
function shared.attackKind(move, side, best, rec)
    if best then
        if not rec then return 0 end
        local chop = (rec.chopMinDamage or 0) + (rec.chopMaxDamage or 0)
        local slash = (rec.slashMinDamage or 0) + (rec.slashMaxDamage or 0)
        local thrust = (rec.thrustMinDamage or 0) + (rec.thrustMaxDamage or 0)
        if slash == chop and slash == thrust then return 2 end
        if thrust >= chop and thrust >= slash then return 3 end
        return slash >= chop and 2 or 1
    end
    move, side = math.abs(move or 0), math.abs(side or 0)
    if move > side + 0.2 then return 3 end
    if side > move + 0.2 then return 2 end
    return 1
end

-- The kind of the press our own body makes now. The engine modules are passed in (this file stays pure).
function shared.pressKind(self, types, mp)
    local okb, best = pcall(mp.bestAttack)
    best = okb and best == true
    local rec
    if best then
        local w = types.Actor.getEquipment(self, types.Actor.EQUIPMENT_SLOT.CarriedRight)
        rec = w and types.Weapon.objectIsInstance(w) and types.Weapon.record(w) or nil
    end
    return shared.attackKind(self.controls.movement, self.controls.sideMovement, best, rec)
end

-- OT3-1063 finding 577: THE POSE OF A JUMP (bit 2) carries the take-off speed, u/s, in the byte that is the walk
-- ratio in every other pose (0 to 2 in 256 steps, so 16 u/s a step up to 4096). Nothing reads the ratio of a jump.
local HOP_UNIT = 2048
function shared.hopCode(speed) return math.max(0, math.min(2, (tonumber(speed) or 0) / HOP_UNIT)) end
function shared.hopSpeed(code) return (tonumber(code) or 0) * HOP_UNIT end

-- Is there anything to say of how we stand (`p`, against `was`, the last pose sent)? A step, a turn, a swing or a drawn
-- weapon while standing still, and (OT3-1063 finding 1913) the look up or down: a bow is drawn along it, and an archer
-- who stood and raised it aimed at the ground on every other screen while the arrow flew upward. Only then (`aims`,
-- asked when the look did change): a copy shows it for nothing else, and everybody who looks around in a town would send
-- a pose for each look. Two steps of the wire (a byte for half a turn: 0.0123).
function shared.poseChanged(p, was, aims)
    return was == nil or (p.x - was.x) ^ 2 + (p.y - was.y) ^ 2 + (p.z - was.z) ^ 2 > 0.25
        or math.abs(p.yaw - was.yaw) > 0.005 or p.flags ~= was.flags
        or math.abs((p.pitch or 0) - (was.pitch or 0)) > 0.025 and aims ~= nil and aims() == true
end
-- A drawn bow, crossbow or throwing weapon: what the engine draws along the look (character.cpp setPitchFactor).
function shared.aimsAlongLook(types, body)
    local ok, yes = pcall(function()
        if types.Actor.getStance(body) ~= types.Actor.STANCE.Weapon then return false end
        local held = types.Actor.getEquipment(body, types.Actor.EQUIPMENT_SLOT.CarriedRight)
        if not held or not types.Weapon.objectIsInstance(held) then return false end
        local kind, T = types.Weapon.record(held).type, types.Weapon.TYPE
        return kind == T.MarksmanBow or kind == T.MarksmanCrossbow or kind == T.MarksmanThrown
    end)
    return ok and yes == true
end
-- Finding 1913: does the jump key lift this body? Not in the air, and not with more than it can carry (its jump speed is
-- 0 then): said as a jump all the same, the player's copy hopped on every other screen.
function shared.leavesGround(types, body, mp)
    local okG, ground = pcall(types.Actor.isOnGround, body)
    local okW, swims = pcall(types.Actor.isSwimming, body)
    if okG and ground == false and not (okW and swims) then return false end
    local okJ, v = pcall(mp.jumpSpeed)
    return not (okJ and v == 0)
end

-- OT3-1063 finding 578: A CLICK GOES PAST A FRIEND. Activate on a player's body does nothing (there is nobody to
-- talk to in it), so one who stood in front of a door, a chest or a merchant took the click for good. Look
-- again along the crosshair without the players' `bodies`, as far as the engine does (World::getFocusObject),
-- and hand what is there to global.lua. `e`: the engine modules (this file stays pure).
function shared.pressBehind(e, bodies)
    local ignore = { e.self.object }
    for _, b in ipairs(bodies or {}) do ignore[#ignore + 1] = b end
    local from = e.camera.getPosition()
    local dir = e.camera.viewportToWorldVector(e.util.vector2(0.5, 0.5)):normalize()
    local reach = (tonumber(e.core.getGMST('iMaxActivateDist')) or 192) + (e.camera.getThirdPersonDistance() or 0)
    e.nearby.asyncCastRenderingRay(e.async:callback(function(res)
        if res and res.hit and res.hitObject then e.core.sendGlobalEvent('mpActivateBehind', { obj = res.hitObject }) end
    end), from, from + dir * reach, { ignore = ignore })
end

-- THE STAGGER OF A BLOW: one of the five hit animations, as the engine plays it. OT3-1063 finding 573: it runs a
-- second and stands over the walk on the legs, and a body moves by its legs' animation, so a body whose feet
-- the blow does not hold (a player's: finding 427) plays it from the waist up while it moves, and gives the
-- legs back when it sets off. `holds`: an NPC or a creature, whose real body stops for it on its holder.
function shared.newFlinch(self)
    local legs = nil -- the group that has our legs
    local function moving() return math.abs(self.controls.movement or 0) > 0.01 or math.abs(self.controls.sideMovement or 0) > 0.01 end
    local M = {}
    function M.play(holds)
        local okA, anim = pcall(require, 'openmw.animation')
        if not okA then return end
        local hits = {}
        for i = 1, 5 do if anim.hasGroup(self, 'hit' .. i) then hits[#hits + 1] = 'hit' .. i end end
        if #hits == 0 then return end
        local group = hits[math.random(#hits)]
        local upper = not holds and moving()
        anim.playBlended(self, group, { priority = anim.PRIORITY.Hit, blendMask = upper and anim.BLEND_MASK.UpperBody or nil })
        legs = not holds and not upper and group or nil
    end
    -- Finding 575: a shield block, as character.cpp refreshHitRecoilAnims plays it: the shield arm over all,
    -- the legs under the walk.
    function M.block()
        local okA, anim = pcall(require, 'openmw.animation')
        if not okA or not anim.hasGroup(self, 'shield') then return end
        local P, G = anim.PRIORITY, anim.BONE_GROUP
        anim.playBlended(self, 'shield', { startKey = 'block start', stopKey = 'block stop',
            priority = { [G.LowerBody] = P.WeaponLowerBody, [G.Torso] = P.Hit, [G.LeftArm] = P.Block, [G.RightArm] = P.Hit } })
    end
    function M.tick() -- every frame, after the controls are set
        if legs and moving() then
            local group = legs
            legs = nil
            local okA, anim = pcall(require, 'openmw.animation')
            if okA then pcall(anim.cancel, self, group) end
        end
    end
    return M
end

-- Finding 712: WHAT RUNS ONCE A SECOND HAS ITS OWN MOMENT IN THE SECOND. Armed as "now + 1", whatever was
-- once due in the same frame (the first frame, and any long one) stayed in one frame for the rest of
-- the session, and that frame was the hitch a slow machine showed every second. On a grid each finds
-- its own place again. The wait is never longer than the period.
shared.BEATS = { -- name -> { period, moment } in seconds, two frames apart at 20 fps
    poll = { 1, 0 }, mirror = { 0.5, 0.1 }, attach = { 1, 0.22 }, plates = { 0.5, 0.35 }, diffs = { 1, 0.47 },
    scripts = { 5, 0.72 },
    -- Finding 2025: the character's own looks, and the two long ones beside them, between those.
    pack = { 2, 1.66 }, numbers = { 1, 0.92 }, look = { 1, 0.53 }, gear = { 0.5, 0.28 },
    itemVars = { 5, 1.16 }, reactions = { 10, 3.41 },
}
function shared.nextBeat(now, name)
    local period, moment = shared.BEATS[name][1], shared.BEATS[name][2]
    return now + period - (now - moment) % period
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

-- Finding 1523: WHICH OF TWO OF ONE KIND. A slot names a record, and a pack may hold a good sword and a worn or broken
-- one of it. The better one first: by condition, then by charge.
local function fill(types, item)
    local ok, d = pcall(function() return types.Item.itemData(item) end)
    if not ok or not d then return math.huge, math.huge end
    return tonumber(d.condition) or math.huge, tonumber(d.enchantmentCharge) or math.huge
end
local function better(c1, e1, c2, e2) return c1 > c2 or (c1 == c2 and e1 > e2) end
function shared.isBroken(types, item) return (fill(types, item)) == 0 end
-- For each worn slot whose record the pack holds in different states: { s = slot, k = the worn one is the k-th best }.
-- A place, not a condition: it changes when the other one is taken in hand and not with every blow. nil when none.
function shared.wornNth(types, actor, worn)
    local out = {}
    pcall(function()
        local inv = types.Actor.inventory(actor)
        for slot, item in pairs(worn) do
            if inv:countOf(item.recordId) > (item.count or 1) then
                local c, e = fill(types, item)
                local k, differ = 1, false
                for _, o in ipairs(inv:findAll(item.recordId)) do
                    local c2, e2 = fill(types, o)
                    if c2 ~= c or e2 ~= e then differ = true end
                    if better(c2, e2, c, e) then k = k + (o.count or 1) end
                end
                if differ then out[#out + 1] = { s = slot, k = k } end
            end
        end
    end)
    table.sort(out, function(x, y) return x.s < y.s end)
    return #out > 0 and out or nil
end
function shared.nthMap(list)
    local out = {}
    for _, x in pairs(type(list) == 'table' and list or {}) do
        if type(x) == 'table' and tonumber(x.s) and tonumber(x.k) then out[tonumber(x.s)] = tonumber(x.k) end
    end
    return next(out) and out or nil
end
-- The k-th best unit of `list` that `used` has not taken; `cur` wins between equals. nil when all are taken.
local function kthBest(types, list, k, cur, used)
    local by = {}
    for i, it in ipairs(list) do
        if (it.count or 1) > 0 and not used[it] then local c, e = fill(types, it); by[#by + 1] = { it = it, c = c, e = e, i = it == cur and 0 or i, n = it.count or 1 } end
        if used[it] then local c, e = fill(types, it); by[#by + 1] = { c = c, e = e, i = i, n = it.count or 1 } end -- taken: it has its place, not the pick
    end
    if #by == 0 then return nil end -- none of the kind here: the slot keeps the record's name
    table.sort(by, function(x, y)
        if x.c ~= y.c or x.e ~= y.e then return better(x.c, x.e, y.c, y.e) end
        return x.i < y.i
    end)
    local units, at = 0, #by
    for i, x in ipairs(by) do units = units + x.n; if units >= k then at = i; break end end
    for i = at, #by do if by[i].it then return by[i].it end end
    for i = at - 1, 1, -1 do if by[i].it then return by[i].it end end
    return nil
end

-- The login's half: `slots` with the item itself where `nth` names one of several, or nil while the pack does not show
-- that many of them, or not yet their states (both land after the record does).
function shared.nthSlots(types, actor, slots, nth)
    local out, used = {}, {}
    for slot, id in pairs(slots) do out[slot] = id end
    for slot, k in pairs(nth) do
        if slots[slot] then
            local list, units, c0, e0, differ = types.Actor.inventory(actor):findAll(slots[slot]), 0, nil, nil, false
            for _, it in ipairs(list) do
                local c, e = fill(types, it)
                if c0 and (c ~= c0 or e ~= e0) then differ = true end
                c0, e0, units = c, e, units + (it.count or 1)
            end
            if units < k or not differ then return nil end
            local pick = kthBest(types, list, k, nil, used)
            if pick then used[pick] = true; out[slot] = pick end
        end
    end
    return out
end

-- Finding 2787: THE PIECE BROKE, SO THE SLOT IS EMPTY, as on its owner's page, who hears of it up to two seconds later. Its
-- twin from the pack is not put on meanwhile: Disintegrate ate that one too. `keep.put`: what was put on. The owner's word
-- about the slot ends it (shared.wordOf). So does time: whoever took the twin in hand at once says the same word as before.
shared.BROKE_WAIT_S = 5
function shared.brokeOff(types, keep, slot, now)
    local was = keep.put and keep.put[slot]
    if not was then return false end
    local ok, broken = pcall(shared.isBroken, types, was)
    if not (ok and broken) then return false end
    keep.off = keep.off or {}
    keep.off[slot] = keep.off[slot] or now
    return now - keep.off[slot] < shared.BROKE_WAIT_S
end
function shared.wore(keep, slot, item)
    keep.put = keep.put or {}
    keep.put[slot] = item
    if keep.off then keep.off[slot] = nil end
end
-- A new push: whatever it says anew about a slot is the owner's word.
function shared.wordOf(keep, slots, nth)
    local was, wasNth = keep.said or {}, keep.saidNth or {}
    for slot in pairs(keep.put or {}) do
        if was[slot] ~= slots[slot] or wasNth[slot] ~= (nth or {})[slot] then shared.wore(keep, slot, nil) end
    end
    keep.said, keep.saidNth = slots, nth
end

-- setEquipment only works once the granted items exist in the inventory (createObject+moveInto
-- lands a frame or more later): wait until every pending record is there or the deadline
-- passes, then equip. Returns true once it has tried, and the caller drops `pending`.
-- BY OBJECT, THE LARGEST STACK. A record id equips the first matching stack, and the pack can
-- hold two of the same record: the single item an equipment push fabricated before the
-- inventory doc arrived, and the real stack the doc granted beside it. A quiver bound to the
-- lone arrow loosed one shot with the other twenty-three still in the pack.
-- Finding 1523: never a broken one while there is another. `nth` (slot -> k, shared.wornNth) says which one the owner
-- wears; `keep` (the caller's table) remembers what was put on for it: while the k and the other ones are the same, what
-- is worn stays, for this body's own blows wear it down before the owner has heard of them.
function shared.equipWhenReady(types, actor, pending, deadline, now, tag, nth, keep)
    nth, keep = nth or {}, keep or {}
    local stacks, units = {}, {}
    for _, item in ipairs(types.Actor.inventory(actor):getAll()) do
        local l = stacks[item.recordId]
        if not l then l = {}; stacks[item.recordId] = l end
        l[#l + 1] = item
        units[item.recordId] = (units[item.recordId] or 0) + (item.count or 1)
    end
    if now <= deadline then
        for _, id in pairs(pending) do
            if not stacks[id] then return false end
        end
        for slot, k in pairs(nth) do
            local id = pending[slot]
            if id and units[id] < k then -- the other one is on its way; a fresh push does not start the wait again
                keep.since = keep.since or now
                if now - keep.since < 3 then return false end
            end
        end
    end
    keep.since = nil
    local okW, worn = pcall(function() return types.Actor.getEquipment(actor) end)
    if not okW or type(worn) ~= 'table' then worn = {} end
    local order, slots, used = {}, {}, {}
    for slot in pairs(pending) do order[#order + 1] = slot end
    table.sort(order, function(a, b) return (tonumber(a) or 0) < (tonumber(b) or 0) end)
    for _, slot in ipairs(order) do
        local id, k = pending[slot], nth[slot]
        local list, cur, pick = stacks[id] or {}, nil, nil
        for _, it in ipairs(list) do
            if worn[slot] and (it == worn[slot] or (it.id ~= nil and it.id == worn[slot].id)) and not used[it] then cur = it end
        end
        local function others(but)
            local t = {}
            for i, it in ipairs(list) do if it ~= but then local c, e = fill(types, it); t[#t + 1] = tostring(it.id or i) .. ':' .. c .. ':' .. e end end
            return table.concat(t, ' ')
        end
        local off = cur == nil and worn[slot] == nil and shared.brokeOff(types, keep, slot, now)
        if off then
            pick = nil -- finding 2787
        elseif k then
            local was = keep[slot]
            if cur and was and was.id == id and was.k == k and was.others == others(cur) then pick = cur
            else pick = kthBest(types, list, k, cur, used) end
            keep[slot] = pick and { id = id, k = k, others = others(pick) } or nil
        else
            keep[slot] = nil
            local pickBroken
            for _, it in ipairs(list) do
                if not used[it] then
                    local broken = #list > 1 and shared.isBroken(types, it)
                    local n, m = it.count or 1, pick and (pick.count or 1) or 0
                    if not pick or (pickBroken and not broken) or (pickBroken == broken and (n > m or (n == m and it == cur))) then
                        pick, pickBroken = it, broken
                    end
                end
            end
        end
        if pick then used[pick] = true end
        if not off then
            slots[slot] = pick or id -- a second one of the same stack: the engine splits it off by the record's name
            shared.wore(keep, slot, pick)
        end
    end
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

-- Finding 025: RECALL AND THE INTERVENTIONS LEAVE THE FOLLOWERS BEHIND, as vanilla does
-- (ActionTeleport's teleportFollowers is false for them, true for a door and for travel). The
-- client's engine notes such a move of the player (mp.takeSelfTeleport, with `at` = when it
-- was taken); it explains the jump it is declaring when it is recent (SCRIPT_MOVE_S), in the same
-- cell and put the player within SNAP of where they now are. The jump's PlayerCellChange then
-- says `alone`, and the peer does not carry the avatar's followers (shared.carriesFollowers).
function shared.loneJump(lone, cellKey, x, y, z, now)
    if type(lone) ~= 'table' or lone.carries == true or type(lone.at) ~= 'number' or now - lone.at > shared.SCRIPT_MOVE_S then return false end
    if lone.cellKey ~= cellKey or type(lone.x) ~= 'number' or type(lone.y) ~= 'number' or type(lone.z) ~= 'number' then return false end
    local dx, dy, dz = x - lone.x, y - lone.y, z - lone.z
    return dx * dx + dy * dy + dz * dz <= 256 * 256
end

-- Finding 2810: A LEAP WITH A SCROLL OF ICARIAN FLIGHT CARRIES NOBODY. More than SNAP_DIST in a frame is announced like a
-- teleport, and a slow page or a line that gives several at once put the landing past FOLLOW_RANGE: the companion beside the
-- leader was carried up into the sky and fell from there. In the air, with a leap no ordinary body has (Acrobatics 100: 740).
shared.FLUNG_SPEED = 2000
function shared.flungUp(types, body, mp)
    local okG, ground = pcall(types.Actor.isOnGround, body)
    if not okG or ground ~= false then return false end
    local okJ, v = pcall(mp.jumpSpeed)
    return okJ and type(v) == 'number' and v >= shared.FLUNG_SPEED
end

-- Finding 1881: A HATCH OR A LADDER INSIDE ONE ROOM IS A DOOR, HOWEVER SHORT. 36 load doors lead 130 to 500 u on in their
-- own cell (the Balmora fighters' hall, houses in Pelagiad). A move under SNAP_DIST is announced to nobody, and the body on
-- the peer follows our poses, so the followers were never carried: they stood a floor below with no way up. `move` is
-- the engine's note of a teleport that brings followers; it is this frame's move when we stand where it put us.
function shared.doorHop(move, cellKey, x, y, z, now)
    if type(move) ~= 'table' or move.carries ~= true or type(move.at) ~= 'number' or now - move.at > shared.SCRIPT_MOVE_S then return false end
    if move.cellKey ~= cellKey or type(move.x) ~= 'number' or type(move.y) ~= 'number' or type(move.z) ~= 'number' then return false end
    local dx, dy, dz = x - move.x, y - move.y, z - move.z
    return dx * dx + dy * dy + dz * dz <= 64 * 64
end

-- Does the peer carry a leader's followers along on this move? Not on a lone teleport (finding
-- 025), not on a short open-world hop (OT3-1002); otherwise yes (a door, travel, a script's
-- PositionCell of the leader).
-- OT3-1063 finding 211: WHICH FOLLOWERS GO THROUGH THE DOOR. Vanilla's rule for the player
-- (actionteleport.cpp executeImp: getFollowers(actor, followers, toExterior, includeHostiles=true)):
-- every follower within 800 u comes, FIGHTING OR NOT, except one with `stayoutside == 1` standing
-- in an exterior when the destination is an interior. The peer skipped any follower in combat, so
-- a companion still fighting the mudcrab a friend was fighting stayed in the street when its
-- leader went indoors (or boarded a strider/boat), and stood at the door after the fight, its
-- leader a cell away. `dist` is from where the leader stood; `stayOutside` the local's value.
function shared.followsThroughDoor(dist, stayOutside, fromExterior, toInterior)
    if type(dist) ~= 'number' or dist > 800 then return false end
    if toInterior and fromExterior and stayOutside == 1 then return false end
    return true
end

function shared.carriesFollowers(prevCell, cellKey, from, to)
    if type(to) == 'table' and to.alone == true then return false end
    return not shared.followersWalkTo(prevCell, cellKey, from, to)
end

-- OT3-1004: A CARRIED FOLLOWER LANDS A BODY'S WIDTH BEHIND ITS LEADER, NOT ON ITS SPOT. The
-- follow-teleport (global.lua MP_PlayerCellChange) carries the followers through a door or on
-- travel onto the leader's exact landing point, as vanilla's ActionTeleport does. Physics then
-- pushes the two bodies apart in whatever direction it finds, and an escort pushed so that its
-- charge stands between it and its path cannot walk: ActorConvexCallback blocks every step that
-- has a component toward an actor it overlaps (hitFraction 0), so it stands until the charge
-- moves (s340: eldafire stood 45 s at 36 u from A, AI driving forward). So after the carry the
-- leader's body (avatar.lua, which has the rays a global script lacks) looks for free spots
-- behind it and the peer steps each follower onto one; any it cannot place stays on the
-- leader's spot, as before. These say where to look and what counts; pure, for the Lua runner.
shared.CARRY_RINGS = { 72, 112 } -- flat distance from the leader: past a body's width (2 x ~29 u)
shared.CARRY_ANGLES = { 0, 45, -45, 90, -90 } -- degrees off straight behind: the back half, never ahead
shared.CARRY_SPACING = 64 -- flat distance between two followers' spots: they must not overlap either
shared.CARRY_EYE = 64 -- the line of sight from the leader runs this far above the feet (over a step)
shared.CARRY_RAY_TOP = 96 -- the floor ray starts this far above the leader's feet...
shared.CARRY_RAY_BOTTOM = 128 -- ...and ends this far below them
shared.CARRY_STEP = 48 -- a floor more than this above or below the leader's feet is a ledge or a table
shared.CARRY_HEADROOM = 120 -- units clear above a floor for a body to stand there (fallheal.HEADROOM)
shared.CARRY_NAV_NEAR = 32 -- flat distance to the navmesh, when the leader's own spot has one
shared.CARRY_NEAR = 96 -- flat: a follower this close to the landing point (pushed off the overlap, not walked off) is moved
shared.CARRY_ASK_S = 2 -- an answer later than this is stale: the followers stay where they are
local CELL_SIZE = 8192

-- OT3-1063 finding 803: the height a friend carried to another player's spot ends at. `asked` is that
-- spot's z, `landed` where the engine's ground trace put us, `level` the cell's water level (nil = no
-- water). Beside a swimmer or a diver at their depth, on the surface under one in the air over water;
-- on the ground everywhere else. nil = the trace's answer stands.
function shared.landingZ(asked, landed, level)
    if type(level) ~= 'number' then return nil end
    local float = math.min(asked, level)
    return landed < float - 16 and float or nil
end

-- Where to look: { x, y, ring, angle, top, bottom } in order of preference (the nearer ring
-- first, straight behind first in a ring). `yaw` is the leader's facing (MW: 0 = +Y, clockwise;
-- forward = (sin, cos)). In an exterior a spot over the border of `cellKey` is not offered.
function shared.carryCandidates(leader, yaw, cellKey)
    local out = {}
    if type(leader) ~= 'table' and type(leader) ~= 'userdata' then return out end
    local lx, ly, lz = tonumber(leader.x), tonumber(leader.y), tonumber(leader.z)
    if not (lx and ly and lz) then return out end
    yaw = tonumber(yaw) or 0
    local bx, by = -math.sin(yaw), -math.cos(yaw)
    local gx, gy
    if exteriorKey(cellKey) then
        gx, gy = string.match(cellKey, '^(%-?%d+),(%-?%d+)$')
        gx, gy = tonumber(gx), tonumber(gy)
    end
    for _, r in ipairs(shared.CARRY_RINGS) do
        for _, deg in ipairs(shared.CARRY_ANGLES) do
            local a = math.rad(deg)
            local ca, sa = math.cos(a), math.sin(a)
            local x = lx + r * (bx * ca - by * sa)
            local y = ly + r * (bx * sa + by * ca)
            if not gx or (math.floor(x / CELL_SIZE) == gx and math.floor(y / CELL_SIZE) == gy) then
                out[#out + 1] = { x = x, y = y, ring = r, angle = deg,
                    top = lz + shared.CARRY_RAY_TOP, bottom = lz - shared.CARRY_RAY_BOTTOM }
            end
        end
    end
    return out
end

-- The spots, from the casts: casts[i] answers cands[i] with { sight = nothing solid between the
-- leader and the spot, floor = z of the first surface the down-ray met (nil: none), clear =
-- headroom above it, nav = flat distance to the nearest navmesh point (nil: none found) }.
-- `navChecked`: the leader's own spot is on a navmesh, so a spot off it is not taken (a cell
-- whose navmesh is not built yet is judged by its floor alone). Up to `n` spots, at least
-- CARRY_SPACING apart, each { x, y, z }; fewer (or none) when no more are free.
function shared.pickCarrySpots(leader, cands, casts, n, navChecked)
    local out = {}
    n = tonumber(n) or 0
    if n < 1 or type(cands) ~= 'table' or type(casts) ~= 'table' then return out end
    local lz = leader and tonumber(leader.z)
    if not lz then return out end
    local gap2 = shared.CARRY_SPACING * shared.CARRY_SPACING
    for i, c in ipairs(cands) do
        local h = casts[i]
        local ok = type(h) == 'table' and h.sight == true and type(h.floor) == 'number' and h.clear == true
            and math.abs(h.floor - lz) <= shared.CARRY_STEP
            and (not navChecked or (type(h.nav) == 'number' and h.nav <= shared.CARRY_NAV_NEAR))
        if ok then
            for _, s in ipairs(out) do
                local dx, dy = s.x - c.x, s.y - c.y
                if dx * dx + dy * dy < gap2 then ok = false; break end
            end
        end
        if ok then
            out[#out + 1] = { x = c.x, y = c.y, z = h.floor }
            if #out >= n then break end
        end
    end
    return out
end

-- Is a carried follower still where the carry put it, so stepping it aside moves nothing else?
-- `pos` is where it stands, `key` its cell key (shared.cellKeyOf), `ask` the carry's { pose,
-- key }. False for one that walked off, was moved elsewhere, or is in another cell.
function shared.carryStillOnSpot(pos, key, ask)
    if not (pos and type(ask) == 'table' and type(ask.pose) == 'table') then return false end
    if key == nil or key ~= ask.key then return false end
    local px, py, pz = tonumber(pos.x), tonumber(pos.y), tonumber(pos.z)
    if not (px and py and pz) then return false end
    local dx, dy, dz = px - ask.pose.x, py - ask.pose.y, pz - ask.pose.z
    return dx * dx + dy * dy <= shared.CARRY_NEAR * shared.CARRY_NEAR and math.abs(dz) <= shared.CARRY_HEADROOM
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

-- OT3-1063 (sp-with-friends 004): WHAT A USE PRESS IN THE SPELL STANCE CASTS. The selected spell,
-- else the selected enchanted item (a ring, a scroll: cast with the same press). Only spells were
-- said, so an item's cast left the server no trace (connection.ts lastCastAt): a Recall ring or a
-- scroll of Intervention landing in the same cell was refused as an unexplained teleport, the
-- player put back and flagged (cell_jump). An item is named by its record id, as its hits are
-- (combat.ts knowsSource 'item'). Nil: nothing selected. The getters may throw (an old engine).
function shared.pressedCast(getSpell, getItem)
    local okS, spell = pcall(getSpell)
    if okS and spell and spell.id then return { spellId = spell.id, kind = 'spell' } end
    local okI, item = pcall(getItem)
    local okR, rid = pcall(function() return item and item.recordId end)
    if okI and okR and type(rid) == 'string' and rid ~= '' then return { spellId = rid, kind = 'enchant' } end
    return nil
end

-- OT3-1063 (finding 038): THE PARTY'S TRAVEL FARE IS PER HEAD. The engine's Travel window prices
-- a trip for the traveller AND their followers (travelwindow.cpp: price *= 1 + followers), so the
-- leader's gold drop is the fare of the leader's whole group. The server charges each party member
-- who follows the fare it is sent (social.ts offerFollow / partyFollow): a leader with two
-- companions charged every member three fares. `followers` is mp.travelFollowers() read as the
-- window opened (when it priced the trip). Rounded to the nearest gold; never below 0.
function shared.perHeadFare(drop, followers)
    drop = tonumber(drop) or 0
    if drop <= 0 then return 0 end
    local n = tonumber(followers) or 0
    if n ~= n or n < 0 then n = 0 end
    n = math.min(math.floor(n), 50)
    return math.floor(drop / (1 + n) + 0.5)
end

-- Finding 152: A CELL CHANGE IS A BOUGHT TRIP only when gold left the pack (the Travel window never
-- sells one for less than 1 gold: travelwindow.cpp max(1, price), getBarterOffer max(1, offer)) and
-- the jump is not a script's PositionCell (a Propylon index, a quest) or a lone teleport (Recall,
-- Intervention). The watch outlives the window by 3 s, so a leader who closed the Travel window
-- without buying and then cast Recall, used a door or a Propylon, offered the party a FREE follow
-- (fare 0) to wherever they went, a Mark or a chamber the member holds no index for.
function shared.tripBought(drop, scriptCause, alone)
    drop = tonumber(drop) or 0
    if drop ~= drop or drop < 1 then return false end
    return not scriptCause and not alone
end

-- Finding 082: THE GAME HOURS A TRIP TAKES, as the Travel window spends them
-- (mwgui/travelwindow.cpp): from an exterior NPC (a strider, a boat) floor(flat distance /
-- fTravelTimeMult) hours rested and advanced; a guild guide (an interior NPC) none. The leader's
-- client sends it with PartyTravel, so a member who follows the trip spends the same hours: their
-- clock reaches the leader's and the journey's rest heals them, instead of arriving hours "early".
-- `from`/`to`: positions (x, y); `exterior`: the NPC's cell was an exterior; `mult`: the GMST.
function shared.travelHours(from, to, exterior, mult)
    if not exterior or type(from) ~= 'table' and type(from) ~= 'userdata' then return 0 end
    if type(to) ~= 'table' and type(to) ~= 'userdata' then return 0 end
    local fx, fy, tx, ty = tonumber(from.x), tonumber(from.y), tonumber(to.x), tonumber(to.y)
    mult = tonumber(mult)
    if not (fx and fy and tx and ty and mult) or mult <= 0 then return 0 end
    local h = math.floor(math.sqrt((tx - fx) ^ 2 + (ty - fy) ^ 2) / mult)
    if h ~= h or h < 0 then return 0 end
    return math.min(h, 24)
end

-- Finding 064: does an ordered StopCombat KEEP this AI package? It ends the Combat package aimed
-- at the reporter's body (`target`) and, with `npcs`, every Combat package aimed at an NPC or a
-- creature (isPlayerFn(target) false): "Falco Galenus"->StopCombat after the Baslod fight the
-- same script started. A fight with another player's body goes on.
-- Finding 3845: a package is the engine's own object (userdata), never a Lua table. This asked for a
-- table, so it kept every one, and no ordered StopCombat ended any fight on the simulator.
function shared.stopCombatKeeps(pkg, target, npcs, isPlayerFn)
    if pkg == nil or pkg.type ~= 'Combat' then return true end
    if target ~= nil and pkg.target == target then return false end
    if npcs and pkg.target ~= nil and not isPlayerFn(pkg.target) then return false end
    return true
end

-- Finding 065: A CLIENT-CLASS SCRIPT'S Set/Mod<Attribute> OR Set/Mod<Skill> ON A SHARED NPC, carried
-- out by the holder (companion.lua MP_ScriptOrderSelf, kind 'stat'): karrodScript's Ra'tesh bribe
-- (Strength -40, Speed -30, Short Blade, Block, Medium Armor -20), ColonyAssassin's Falco (Agility 5,
-- Willpower 40), mastriusScript's curse. Returns the stats table ('attributes' | 'skills') and the
-- new base, or nil for anything else (a dynamic stat, an unknown id, a bad value). A base never
-- goes below 0, as the opcodes' modStat.
shared.BASE_ATTRIBUTES = { strength = true, intelligence = true, willpower = true, agility = true, speed = true,
    endurance = true, personality = true, luck = true }
shared.BASE_SKILLS = { block = true, armorer = true, mediumarmor = true, heavyarmor = true, bluntweapon = true,
    longblade = true, axe = true, spear = true, athletics = true, enchant = true, destruction = true, alteration = true,
    illusion = true, conjuration = true, mysticism = true, restoration = true, alchemy = true, unarmored = true,
    security = true, sneak = true, acrobatics = true, lightarmor = true, shortblade = true, marksman = true,
    mercantile = true, speechcraft = true, handtohand = true }
-- Finding 1572: a client-class script's ModResist<effect> (the spriggans, at each rising), carried out by the holder,
-- where a spell lands. Returns the effect id and the change, nil for anything else.
shared.RESISTS = { resistfire = true, resistfrost = true, resistshock = true, resistmagicka = true, resistpoison = true,
    resistparalysis = true, resistnormalweapons = true, resistcommondisease = true, resistblightdisease = true,
    resistcorprusdisease = true }
function shared.resistOrder(stat, op, value)
    local s, v = string.lower(tostring(stat or '')), tonumber(value)
    if not shared.RESISTS[s] or op ~= 'mod' or not v or v ~= v or v == 0 or math.abs(v) > 100 then return nil end
    return s, math.floor(v)
end
function shared.baseStatOrder(stat, op, value, base)
    local s = string.lower(tostring(stat or ''))
    local group = shared.BASE_ATTRIBUTES[s] and 'attributes' or (shared.BASE_SKILLS[s] and 'skills') or nil
    if not group then return nil end
    local v = tonumber(value)
    if not v or v ~= v or math.abs(v) > 1000 then return nil end
    local nb
    if op == 'set' then nb = v
    elseif op == 'mod' then nb = (tonumber(base) or 0) + v
    else return nil end
    return group, math.max(0, nb)
end

-- Finding 063 follow-up (s1342, release 8 proof): THE RESTORE COUNTED A LEARNED ABILITY TWICE.
-- An ability's Fortify Attribute / Fortify Skill is applied to the BASE (Flag_AffectsBaseValues),
-- and the stored base includes it. identity.lua applyPhase2 writes the stored base, then empties
-- the spellbook and the active spells (mp.clearActiveSpells: each ACTIVE ability takes its points
-- back off the base) and adds the record's spells (each ability puts its points on the base on the
-- next update). That nets to the stored value only for an ability that was active when the base
-- was written -- one buildPlayer granted (race, birthsign). An ability the character LEARNED (a
-- vampire's attributes, skills and clan specials; mooncalf ability in s1342) was not active yet:
-- its points were added on top of a base that already held them, on every relog (live: 55 -> 80
-- -> 105 Agility over two relogs, s9901 probe on the release 8 images). And an active ability the
-- record does not hold took its points off a base that never had them.
-- Returns stat id -> the shift to add to the stored base before writing it: + the points of each
-- active base-affecting spell the record does not keep, - the points of each record ability that
-- is not active yet. `active` = { { id = spellId, effects = { { stat =, mag = } } } } (only spells
-- that affect base values); `recordIds` = the record's spell ids; `abilityOf(id)` = the same
-- effects list for an ABILITY record, nil for anything else. Ids are compared without case.
function shared.abilityRestoreShift(active, recordIds, abilityOf)
    local shift, activeIds, keep = {}, {}, {}
    local function add(effects, sign)
        for _, e in ipairs(effects or {}) do
            local m = tonumber(e.mag)
            if type(e.stat) == 'string' and m and m == m and m > 0 then
                shift[e.stat] = (shift[e.stat] or 0) + sign * m
            end
        end
    end
    for _, id in ipairs(recordIds or {}) do keep[string.lower(tostring(id))] = true end
    for _, sp in ipairs(active or {}) do
        local id = string.lower(tostring(sp.id))
        activeIds[id] = true
        if not keep[id] then add(sp.effects, 1) end
    end
    local seen = {}
    for _, id in ipairs(recordIds or {}) do
        local k = string.lower(tostring(id))
        if not activeIds[k] and not seen[k] then
            seen[k] = true
            local effects = abilityOf and abilityOf(id) or nil
            if effects then add(effects, -1) end
        end
    end
    return shift
end

-- OT3-1613 (finding 142): the first Escort package (with a destination) aimed at `targetId` in an
-- actor's package stack, walked by `forEach(cb)` (I.AI.forEachPackage). Not the active package: a
-- fight puts AiCombat on top and keeps the escort under it. Nil when there is none.
function shared.escortPackageFor(forEach, targetId)
    local found = nil
    pcall(forEach, function(p)
        if found then return end
        local ok, hit = pcall(function()
            return p.type == 'Escort' and p.destPosition ~= nil and p.target ~= nil and p.target.id == targetId
        end)
        if ok and hit then found = p end
    end)
    return found
end

-- Finding 1064: A FOLLOW CAN HAVE AN END TOO ("AiFollow player 0 x y z", AiFollowCell: the hermit who is brought to a shrine).
-- It travels as an escort's destination does, marked `follow` (they walk behind, nobody is led), with the room's name if it is
-- indoors. The package that `escort` asks for, aimed at `target`; `started`: see actors.lua startsNow (a Follow only).
function shared.walkPackage(target, escort, started)
    if type(escort) ~= 'table' or type(escort.x) ~= 'number' then return { type = 'Follow', target = target, started = started } end
    local dest = require('openmw.util').vector3(escort.x, escort.y or 0, escort.z or 0)
    if escort.follow ~= true then return { type = 'Escort', target = target, destPosition = dest, duration = escort.duration or 0 } end
    return { type = 'Follow', target = target, destPosition = dest, duration = escort.duration or 0,
        cellName = type(escort.cell) == 'string' and escort.cell ~= '' and escort.cell or nil, started = started }
end
-- Two destinations are one (nil: none).
function shared.sameWalk(a, b)
    if a == nil or b == nil then return a == b end
    return a.x == b.x and a.y == b.y and a.z == b.z and a.follow == b.follow and a.cell == b.cell
end
-- The destination of the Follow package aimed at `targetId`, as an `escort` table; nil: it goes on for good.
function shared.followEndFor(forEach, targetId)
    local found, out = false, nil
    pcall(forEach, function(p)
        if found then return end
        pcall(function()
            if p.type ~= 'Follow' or p.target == nil or p.target.id ~= targetId then return end
            found = true
            local e = p.followEnd
            if e then out = { x = e.x, y = e.y, z = e.z, duration = e.duration or 0, cell = e.cell, follow = true } end
        end)
    end)
    return out
end

-- OT3-1063 (finding 243, OT3-1709): END A CONVERSATION WITH EVERY SERVICE WINDOW ON IT. A
-- removeMode('Dialogue') under an open Barter (Training, Travel, Companion...) left the stack
-- {Barter}: the engine (uibindings _setUiModeStack) popped both and re-pushed Barter with no
-- target, TradeWindow::setPtr threw ("Invalid argument") and the window closed through an engine
-- error. Removed from the top down to the Dialogue, every stack the engine is handed is a pop.
-- `UI` is I.UI (its `modes` is the live stack mirror).
function shared.closeConversation(UI)
    local snap = {}
    for i = 1, #UI.modes do snap[i] = UI.modes[i] end
    local bottom = nil
    for i = 1, #snap do if snap[i] == 'Dialogue' then bottom = i; break end end
    if not bottom then return end
    for i = #snap, bottom, -1 do pcall(UI.removeMode, snap[i]) end
end

-- Finding 563: every window that belongs to an NPC or a container, closed from the top down to the
-- lowest of them, before a guard's arrest opens over them. Vanilla's guard never arrives while a
-- window is open (the game is paused); here the trade under the arrest came back with no target, so
-- what was bought or sold in it then was reported to nobody.
local OWNED_WINDOWS = { Dialogue = true, Container = true, Barter = true, Training = true, Travel = true,
    SpellBuying = true, SpellCreation = true, Enchanting = true, MerchantRepair = true, Companion = true }
-- Finding 804: `moved` = the server is taking us somewhere else. A book or scroll closes too then: it
-- may lie on a table there, and its window has a Take button.
function shared.closeOwnedWindows(UI, moved)
    local snap, bottom = {}, nil
    for i = 1, #UI.modes do snap[i] = UI.modes[i] end
    for i = 1, #snap do
        if OWNED_WINDOWS[snap[i]] or (moved and (snap[i] == 'Book' or snap[i] == 'Scroll')) then bottom = i; break end
    end
    if not bottom then return end
    for i = #snap, bottom, -1 do pcall(UI.removeMode, snap[i]) end
end

-- OT3-1063 (finding 555): THE SESSION ENDED: CLOSE ITS WINDOWS, NOT THE ONES THE ENGINE MUST FINISH.
-- The creation windows are drawn without their mode and only their own buttons remove them: with
-- the mode popped they stayed up with no cursor, and the ship's scripts walked on without an answer.
-- A jail term or a rest fades the screen back in only when its bar has run out: popped, black.
-- `UI` is I.UI (its `modes` is the live stack mirror). What lies over such a window closes.
local FINISHES = { Jail = true, Rest = true }
function shared.closeSessionWindows(UI)
    local snap = {}
    for i = 1, #UI.modes do snap[i] = UI.modes[i] end
    local keep = 0
    for i = 1, #snap do if FINISHES[snap[i]] or string.sub(snap[i], 1, 7) == 'Chargen' then keep = i end end
    if keep == 0 then
        if #snap > 0 then UI.setMode() end
        return
    end
    for i = #snap, keep + 1, -1 do UI.removeMode(snap[i]) end
end

-- Finding 2584: WHILE THE PAGE HAS A BOX UP, THE GAME STAYS HELD. The page asks once (player.lua uimode:on) and the
-- hold can go behind its back: the reset of a session closes every window, and does so at each step of the first dial
-- too; in creation the engine opens no Interface mode at all, and the next real window or loading screen shows I.UI that.
-- `pageUp`: what the page asked last. Not over a script's question (`asking`): a new mode withdraws those.
shared.pageUp = false
function shared.holdForPage(UI, asking)
    if not shared.pageUp or asking or UI.getMode() ~= nil then return false end
    UI.addMode('Interface', { windows = {} })
    return true
end

-- OT3-1063 finding 381: THE USE BIT A FRIEND SEES. playercontrols leaves controls.use set when a menu
-- opens with the key down (backlog 263), so a menu holds no swing; the harness's forced press is
-- not a key and is kept. Both senders (the input tier and the fallback poses) use this one rule.
function shared.useBit(use, inMenu, forced)
    if forced then return true end
    return use ~= nil and use ~= 0 and use ~= false and not inMenu
end

-- Finding 1140: WHERE AN ACTOR FELL rides its death report (`body`, returned): its killers find it there when
-- they come back, as the server's record of a private fight has no other word on it.
function shared.fell(obj, body)
    pcall(function()
        local p = obj.position
        body.x, body.y, body.z = p.x, p.y, p.z
        body.rotZ = obj.rotation:getYaw()
    end)
    -- Finding 1145: and its own place, where the world brings it back (actors.riseAtHome), when that is in this room or outdoors.
    pcall(function()
        local home, to = obj.startingCell, obj.startingPosition
        if not obj.contentFile or not (home == obj.cell or (home.isExterior and obj.cell.isExterior)) then return end
        body.home = { x = to.x, y = to.y, z = to.z }
    end)
    -- Finding 1975: and which of its falls it plays here, so that it falls the same way on every page.
    pcall(function() body.fall = require('openmw.mp').deathFall(obj) end)
    return body
end

-- Finding 1371: does a second use of `id` run BESIDE the first? A potion's and an ingredient's does
-- (spellcasting.cpp Flag_Stackable); a spell, a power or an enchanted item cast again replaces itself.
function shared.stacksOnBody(types, id)
    for _, name in ipairs({ 'Potion', 'Ingredient' }) do
        local T = types[name]
        local ok, rec = pcall(function() return T and T.record(id) end)
        if ok and type(rec) ~= 'nil' and rec ~= false then return true end
    end
    return false
end

-- OT3-2252 (finding 1125): WHAT A RUNNING FORTIFY OR DRAIN HOLDS OF A BAR ('health' | 'magicka' |
-- 'fatigue'): the points of the Fortify, the points of the Drain. The engine moves only the bar's
-- current for them (spelleffects.cpp adjustDynamicStat); the bar's `modifier` stays 0 for ever, so
-- asking it saw no effect at all. An ability's Fortify moves the base instead and is not counted.
function shared.barEffects(Actor, obj, stat)
    local fort, drain = 0, 0
    pcall(function()
        local fx = Actor.activeEffects(obj)
        local f, d = fx:getEffect('fortify' .. stat), fx:getEffect('drain' .. stat)
        fort, drain = f and tonumber(f.magnitude) or 0, d and tonumber(d.magnitude) or 0
        if fort > 0 then
            for _, sp in pairs(Actor.activeSpells(obj)) do
                if sp.affectsBaseValues then
                    for _, e in ipairs(sp.effects or {}) do
                        if e.id == 'fortify' .. stat then fort = fort - (tonumber(e.magnitudeThisFrame) or 0) end
                    end
                end
            end
        end
    end)
    return math.max(0, fort), math.max(0, drain)
end
-- Where a bar at `cur` stands once its effects went from (fort0, drain0) to (fort1, drain1), by the
-- engine's rules (stat.cpp setCurrent): a Fortify goes over the base, its end and a Drain may go
-- below zero, and a Drain's end gives back no more than the base has room for.
function shared.barAfterEffects(cur, base, fort0, drain0, fort1, drain1)
    cur = cur + (fort1 - fort0)
    if drain1 > drain0 then return cur - (drain1 - drain0) end
    if drain1 < drain0 and cur < base then return math.min(base, cur + (drain0 - drain1)) end
    return cur
end
-- Magicka or fatigue at `cur` of `was` once the maximum is `base`: the same share of it (creaturestats.cpp
-- setAttribute, recalculateMagicka; finding 1129).
function shared.barScaled(cur, was, base)
    if was == base then return cur end
    return was > 0 and cur * base / was or 0
end
-- Finding 1126: a bar handed to a body has no effect's points in it (the server takes them out,
-- playerstore.ts settledBar): this is where it stands on a body with what is running there now.
function shared.barOnBody(Actor, obj, stat, c, base)
    local fort, drain = shared.barEffects(Actor, obj, stat)
    return shared.barAfterEffects(c, base, 0, 0, fort, drain)
end
-- ...and the other way round: this body's bar without them. `s`: the engine's dynamic stat.
function shared.barWithout(Actor, obj, stat, s)
    local fort, drain = shared.barEffects(Actor, obj, stat)
    return shared.barAfterEffects(s.current, s.base, fort, drain, 0, 0)
end
-- Finding 2764: saved bars and the saved effects that hold points of them (`dyn.fx`, actors.effectsToPutBack), for a body that
-- takes both up again: the bars to write FIRST, without those points, and the effects to add after. One that still runs on this
-- body (the same simulator took the place up again) is left as it is, and its points stay in the bar.
function shared.putBack(Actor, obj, dyn)
    local bars, add, running, held, forts = { hp = dyn.hp, mp = dyn.mp, ft = dyn.ft }, {}, {}, {}, 0
    pcall(function() for _, sp in pairs(Actor.activeSpells(obj)) do if sp.temporary and not sp.fromEquipment then running[sp.id] = true end end end)
    for _, f in ipairs(type(dyn.fx) == 'table' and dyn.fx or {}) do
        if not running[f.id] then
            local fort = false
            for _, h in ipairs(f.holds or {}) do
                fort = fort or not h.drain
                local t = held[h.bar] or { fort = 0, drain = 0 }
                held[h.bar], t[h.drain and 'drain' or 'fort'] = t, t[h.drain and 'drain' or 'fort'] + h.n
            end
            -- Those with a Fortify first, else in the order they came: a Drain that acts before it can take health below zero.
            if fort then forts = forts + 1; table.insert(add, forts, f) else add[#add + 1] = f end
        end
    end
    for bar, t in pairs(held) do
        local b = bars[bar]
        if type(b) == 'table' and b.c and b.b and (bar ~= 'hp' or b.c > 0) then
            local c = shared.barAfterEffects(b.c, b.b, t.fort, t.drain, 0, 0)
            -- Health under 1 is death to the engine, and the Fortify that comes a moment later does not take it back.
            bars[bar] = { c = bar == 'hp' and math.max(1, c) or c, b = b.b }
        end
    end
    return bars, add
end
-- A gain or a spend put on a bar, by the same rules: a gain fills up to the base and does nothing to
-- a bar a Fortify holds above it; a spend stops at zero and does not lift a bar a Drain holds below.
function shared.barChanged(cur, base, change)
    if change > 0 then return cur >= base and cur or math.min(base, cur + change) end
    return cur <= 0 and cur or math.max(0, cur + change)
end

-- Finding 2675: a struck player's cry, as the simulator picked it: said by this body, unless it is saying something. The words
-- (for who has subtitles on) are in the game's own files.
function shared.cryOut(core, body, file)
    if core.sound.isSayActive(body) then return end
    local words
    pcall(function()
        for _, info in ipairs(core.dialogue.voice.records.hit.infos) do
            if info.sound == file then words = info.text break end
        end
    end)
    core.sound.say(file, body, words ~= '' and words or nil)
end

return shared
