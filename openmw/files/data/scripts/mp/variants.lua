-- OT3-268: PHASE-ONLY VARIANTS OF A CONTENT ACTOR, on the sim peer (GLOBAL context).
-- See server/src/phase/variants.ts for the design. In short: the server's WorldCellState for the
-- peer lists `variants` = { { ref = 'c:<index>:<file>', phase = K, combat = playerId?, seed =
-- {hp,mp,ft}? }, ... } and retags the original "every active phase but K" in phaseRefs. For each
-- row this module stands up a runtime copy of the original (same record, its own RefNum) tagged
-- ONLY [K], at the original's position and rotation, with the original's inventory, equipment,
-- bars, Fight/Flee/Alarm and disposition copied over. It is never named with a net id (every
-- client would build one); it is addressed as (original ref, K) on the wire:
--   - its poses go out UNDER THE ORIGINAL'S REF in the K-tagged batch (broadcast below, called
--     from actors.lua broadcastCell), so a K viewer puppets its own copy of the original;
--   - its bars, equipment and death go out naming the original plus `vphase = K`;
--   - an incoming event naming the original with `vphase = K` (a routed hit, an AI claim)
--     resolves here to the variant (resolve), never to the original.
-- A row the next cell state no longer lists is torn down. Runtime only: a restarted peer gets the
-- rows again from the server. Player clients never act on any of this (mp.isSystem()).
--
-- OT3-271 (P9): A VARIANT IN ANOTHER CELL. A row with `from` stands in this cell although its
-- original belongs to `from` (a relocated NPC at rest, an escort that crossed a door): the
-- original is resolved by loading its home cell's store (cell:getAll registers its refs) and the
-- copy is stood up at the row's `pose` here. A row with `follow` (an escort in progress) follows
-- that player's avatar (deps.follow: actors.lua's follower list, which carries it through doors
-- with the avatar), as an AiEscort to `escort` when given. When the copy walks into another cell
-- it is NOT dropped: it is re-filed under the new cell (same body) and reported as
-- ActorCellChange naming the original + vphase; the server answers with VariantRehome (its phase
-- there) and the new cell's state lists it. If another peer holds the new cell, this body goes
-- (not held here) and that peer stands it up from the row, at the crossing point, still escorting.
local core = require('openmw.core')
local types = require('openmw.types')
local world = require('openmw.world')
local mp = require('openmw.mp')
local util = require('openmw.util')

local retry = require('scripts.mp.retry')
local shared = require('scripts.mp.shared')

local variants = {}

local deps = nil -- { ownIdFn, isHolderOf, playerObjOf, aiSettings } (actors.lua init)
local byCell = {} -- cellKey -> { [refKey .. '|' .. phase] = v }
local byObj = {} -- variant obj.id -> v
-- v = { cellKey, refKey, phase, combat, struck, blow, crime, blowDone, seed, state, obj, orig, nextTry, tracked = {} }
-- state: 'pending' (not stood up: original not loaded, cell not held) -> 'placed' (created,
-- teleport queued) -> 'stocked' (in the world, inventory copied) -> 'ready' (equipment, bars,
-- AI copied; streamed) ; 'dead' once the peer saw it die.

local STATS_MIN_INTERVAL = 0.25
local EQUIP_MIN_INTERVAL = 0.5
local RETRY_SECONDS = 1.0
-- OT3-504 (Lua S4, pending variant rows): a row whose original cannot be stood up kept trying
-- every second for the life of the row -- a cell-store load (`from`) and, for a ref that is not
-- an actor or a create that fails, a log line every second, for good. The first BACKOFF_AFTER
-- failed tries stay at 1 s (an original whose cell is still loading), then the wait doubles up
-- to BACKOFF_MAX; a ref that is not an actor is refused once and not tried again (the record's
-- type does not change). A failure is said once, then every 10th time.
local BACKOFF_AFTER = 10
local BACKOFF_MAX = 30
local MAX_KEY = 128

local function slotOf(refKey, phase) return refKey .. '|' .. phase end

-- 'c:<index>:<file>' -> the content object (same resolution as objects.lua resolveRefKey).
local function resolveContentRef(refKey)
    local index, cf = tostring(refKey):match('^c:(%d+):(%d+)$')
    if not index then return nil end
    local contentName = core.contentFiles.list[tonumber(cf) + 1]
    if not contentName then return nil end
    local ok, obj = pcall(function() return world.getObjectByFormId(core.getFormId(contentName, tonumber(index))) end)
    if ok and obj then
        local okv, valid = pcall(function() return obj:isValid() end)
        if okv and valid then return obj end
    end
    return nil
end

variants.contentRef = resolveContentRef

-- OT3-271: load a cell's store so its content refs resolve (global scripts only). -> how many things are in it, nil when it cannot be.
local function loadCellStore(cellKey)
    if type(cellKey) ~= 'string' then return end
    local n
    pcall(function()
        local x, y = cellKey:match('^(%-?%d+),(%-?%d+)$')
        local cell
        if x then cell = world.getExteriorCell(tonumber(x), tonumber(y)) else cell = world.getCellByName(cellKey) end
        if cell then n = #cell:getAll() end
    end)
    return n
end

variants.loadCellStore = loadCellStore -- OT3-1063 (finding 048): an away actor's home store (actors.lua)

local function cellArgForKey(cellKey)
    return tostring(cellKey):match('^%-?%d+,%-?%d+$') and '' or cellKey
end

local function valid(obj)
    if not obj then return false end
    local ok, v = pcall(function() return obj:isValid() and obj.count > 0 end)
    return ok and v == true
end

-- OT3-751: GONE, OR ONLY MID-TELEPORT. The engine's Lua teleport of a non-player object sets its
-- count to 0 at once and gives it back when the frame's delayed TeleportAction lands
-- (mwlua/objectbindings.cpp). A copy carried through a door with its leader (global.lua
-- follow-teleport) read count 0 for one tick: valid() said gone, the tick stood up a second
-- body, and the first one (left in place, as it read invalid) kept escorting untracked: two
-- guides for one escort. A live object at count 0 is gone only once that outlasts GONE_GRACE;
-- a real removal stays at 0, a teleport is back the next frame.
local GONE_GRACE = 1.0
local function bodyGone(v, now)
    if valid(v.obj) then v.zeroSince = nil; return false end
    local ok, live = pcall(function() return v.obj:isValid() end)
    if not (ok and live == true) then return true end
    v.zeroSince = v.zeroSince or now
    return now - v.zeroSince >= GONE_GRACE
end

local function cellArgOf(cell)
    return (cell and not cell.isExterior) and cell.name or ''
end

local function forget(v)
    if v.obj then byObj[v.obj.id] = nil end
    local cell = byCell[v.cellKey]
    if cell then
        cell[slotOf(v.refKey, v.phase)] = nil
        if next(cell) == nil then byCell[v.cellKey] = nil end
    end
end

-- OT3-562: WHOSE FIGHT THIS BODY IS, for the engine (phases.hpp setVariantOf). A script naming
-- the NPC by id ("X"->GetHealth / GetAttacked / GetTarget) found whichever body with that record
-- the cell search met first; registered, a read made for one of these players (the running
-- script's causer) gets this copy and every other read the original (mwscript/ref.cpp).
local function registerReaders(v)
    if not (mp.setVariantOf and v.obj and v.orig) then return end
    local players = {}
    for _, k in ipairs({ 'combat', 'struck', 'follow' }) do
        if type(v[k]) == 'number' then players[#players + 1] = v[k] end
    end
    pcall(mp.setVariantOf, v.obj, v.orig, players)
end

local function unregisterReaders(obj)
    if mp.setVariantOf and obj then pcall(mp.setVariantOf, obj, nil) end
end

-- Finding 2104: A COPY ON ITS WAY THROUGH A DOOR. A companion crosses with its leader's body, a frame or more after the leader; alone in
-- the place, the leader's step has the server let it go at once, and the copies of a place not held here are torn down (tick below).
-- His body, in the air at count 0, got away from its row: nobody's companion, a public body in the next room, given up by the server
-- two minutes later. So for the grace of finding 068 (actors.lua departing) who follows somebody, or is in the air, is waited for.
local leaving = {} -- cellKey -> { epoch, untilT }: places let go a moment ago
local clock = 0 -- variants.tick's now
variants.leftCopy, variants.LEFT_COPY_S = {}, 5 -- finding 2762: object id of an original -> until when its copy counts as just gone
local FILE_GRACE = 3 -- s: a cell state asked for before he came does not name him; the server's word on him (VariantRehome) is on its way
function variants.cellLeft(cellKey, epoch, untilT)
    for k, d in pairs(leaving) do if clock > d.untilT then leaving[k] = nil end end
    leaving[cellKey] = { epoch = epoch, untilT = untilT }
end

local function inTheAir(obj) -- alive at count 0: the engine's teleport has not landed (bodyGone above)
    local ok, air = pcall(function() return obj:isValid() and obj.count == 0 end)
    return ok and air == true
end

-- Finding 2533: A FIGHT GOES ON OVER THE BORDER. A private fight is filed under the cell it began in, and only there does anybody have
-- its phase. The copy that stepped after its player into the next exterior was filed anew there, under a phase nobody has in that
-- cell: the server refused its bars and its death. It stays its own cell's, as a shared tagged actor does (actors.tagHomeFor,
-- OT3-1165). Not a copy that follows or rests: the server files those where they go. Two cells away: left, as before.
local function besideFight(v, here)
    if v.roams or v.from or v.follow ~= nil then return false end
    local hx, hy = tostring(v.cellKey):match('^(%-?%d+),(%-?%d+)$')
    local kx, ky = tostring(here):match('^(%-?%d+),(%-?%d+)$')
    return hx ~= nil and kx ~= nil and math.abs(tonumber(hx) - tonumber(kx)) <= 1 and math.abs(tonumber(hy) - tonumber(ky)) <= 1
end

-- OT3-271: it walked out (an escort through a door or over a border). Said once per crossing, for the place it left; re-filed under the
-- new cell at once (same slot until VariantRehome).
local function crossOver(v, here, epoch)
    local from = v.cellKey
    v.leftTo = here
    local pos = v.obj.position
    local okR, rz = pcall(function() return v.obj.rotation:getYaw() end)
    mp.sendEvent('ActorCellChange', { cellKey = from, epoch = epoch, ref = v.orig, vphase = v.phase,
        toCellKey = here, x = pos.x, y = pos.y, z = pos.z, rotZ = okR and rz or 0 })
    print(string.format('[mp] variant %s|%s left %s for %s', v.refKey, v.phase, from, tostring(here)))
    local slot, cell = slotOf(v.refKey, v.phase), byCell[from]
    if cell then
        cell[slot] = nil
        if next(cell) == nil then byCell[from] = nil end
    end
    v.cellKey = here
    v.from = v.from or from
    v.fileT = clock + FILE_GRACE
    byCell[here] = byCell[here] or {}
    byCell[here][slot] = v
end

-- Its place is not held here. -> true: leave the body alone; and where it is, when that is another place.
local function travels(v, now)
    local d = leaving[v.cellKey]
    if not d or now > d.untilT then return v.landT ~= nil and now <= v.landT end -- there, and the place is not given yet
    if not valid(v.obj) then return inTheAir(v.obj) end
    local here = shared.cellKeyOf(v.obj.cell)
    if here and here ~= v.cellKey and valid(v.orig) and not besideFight(v, here) then return true, here, d end
    return v.follow ~= nil
end

-- Finding 3866: its place is held still, and its leader has gone out of it (or is in the air). With the last player gone the server's list for
-- the place names nobody of theirs, and that list may be here before the companion's own crossing is said.
local function leaderLeft(v)
    if v.follow == nil or v.state ~= 'ready' then return false end
    local leader = deps and deps.playerObjOf and deps.playerObjOf(v.follow) or nil
    if not leader then return false end
    if inTheAir(leader) then return true end
    return valid(leader) and shared.cellKeyOf(leader.cell) ~= v.cellKey
end

-- The body goes; the row may stay (pending) when the server still wants it.
local function removeBody(v, why)
    if v.obj then
        byObj[v.obj.id] = nil
        unregisterReaders(v.obj)
        if valid(v.obj) then
            pcall(mp.setRefPhases, v.obj, {})
            retry.remove(v.obj)
        elseif inTheAir(v.obj) then
            -- Finding 2104: refused now, done when it has landed (one the engine took away stays at 0: retry.lua gives that up).
            -- OT3-3442: whatever the reason. It landed without its row, one more of him whom nobody moves. It keeps its phase
            -- until then: without one the whole room would see it for that frame.
            retry.remove(v.obj)
        end
        print(string.format('[mp] variant %s|%s torn down (%s)', v.refKey, v.phase, tostring(why)))
    end
    v.obj, v.orig, v.state, v.tracked, v.fails, v.zeroSince = nil, nil, 'pending', {}, nil, nil
end

local function retire(v, why)
    if v.orig then variants.leftCopy[v.orig.id] = clock + variants.LEFT_COPY_S end -- finding 2762
    removeBody(v, why)
    forget(v)
end

-- ------------------------------------------------------------------ standing one up

-- A try that did not stand the row up: the next one waits longer past BACKOFF_AFTER. -> true
-- when this failure should be said (the first, then every 10th).
local function failed(v, now)
    v.fails = (v.fails or 0) + 1
    local over = v.fails - BACKOFF_AFTER
    v.nextTry = now + (over > 0 and math.min(BACKOFF_MAX, RETRY_SECONDS * 2 ^ math.min(over, 6)) or RETRY_SECONDS)
    return v.fails % 10 == 1
end

local function trySpawn(v, now)
    v.nextTry = now + RETRY_SECONDS
    if v.refused then return end
    if deps and deps.isHolderOf and not deps.isHolderOf(v.cellKey) then return end -- another peer holds it
    local orig = resolveContentRef(v.refKey)
    if not (orig and valid(orig)) and v.from then -- OT3-271: its home is another cell
        loadCellStore(v.from)
        orig = resolveContentRef(v.refKey)
    end
    if not (orig and valid(orig) and orig.cell) then -- not loaded here yet: a later tick
        if failed(v, now) and v.fails > 1 then
            print(string.format('[mp] variant %s|%s still pending: original not loaded (%s tries)', v.refKey, v.phase, tostring(v.fails)))
        end
        return
    end
    if not types.Actor.objectIsInstance(orig) then
        print('[mp] variant refused: ' .. v.refKey .. ' is not an actor')
        v.refused = true
        return
    end
    if types.Actor.isDead(orig) then failed(v, now); return end -- dead in the shared world: nothing to fork
    local ok, obj = pcall(function() return world.createObject(orig.recordId, 1) end)
    if not (ok and obj) then
        if failed(v, now) then
            print(string.format('[mp] variant create failed for %s (%s tries): %s', v.refKey, tostring(v.fails), tostring(obj)))
        end
        return
    end
    -- TAG FIRST: the physics actor is built when the body enters the cell and reads its mask
    -- then (PhysicsSystem::addActor); tagging after would leave one frame of collision with
    -- every phase.
    pcall(mp.setRefPhases, obj, { v.phase })
    -- Finding 2762: whoever is to see it may come from another copy of him (they left the friends' world, whose copy fights on), and are
    -- told of their new world before it stands: its first word says the mood too, and an old wound is one. Not the blow that made it.
    local another = variants.hadCopy(v.cellKey, orig.id)
    v.obj, v.orig, v.state, v.tracked, v.fails = obj, orig, 'placed', { feelSent = another or nil, barsAgain = another and not v.struck or nil }, nil
    v.seen, v.packMoved, v.soughtIn = nil, nil, nil -- finding 751: a new body is read anew
    byObj[obj.id] = v
    registerReaders(v) -- OT3-562
    if type(v.pose) == 'table' and type(v.pose.x) == 'number' then -- OT3-271, finding 864: where the server says
        local p = { x = v.pose.x, y = v.pose.y or 0, z = v.pose.z or 0, rotZ = tonumber(v.pose.rotZ) or 0 }
        local to, opts = p, { rotation = util.transform.rotateZ(p.rotZ) }
        if not v.from and deps and deps.standPose then to, opts = deps.standPose(orig, p, v.cellKey) end -- never under its spot
        retry.teleport(obj, cellArgForKey(v.cellKey), util.vector3(to.x, to.y, to.z), nil, opts)
    else
        retry.teleport(obj, cellArgOf(orig.cell), orig.position, nil, { rotation = orig.rotation })
    end
    print(string.format('[mp] variant %s|%s of %s standing up', v.refKey, v.phase, tostring(orig.recordId)))
end

-- Inventory by record id: what the original carries, the copy carries (a fresh instance rolled
-- its own levelled items). Item state (condition, charge, soul) is not copied.
-- OT3-272: plus the row's `inv` (recordId -> +given / -taken by the phase's quests); the shared
-- original never carries anyone's.
local function copyInventory(v)
    pcall(function()
        local want, have = {}, {}
        if v.pack then
            -- Finding 740: it walks with a character who opened its pack: it has what that pack holds.
            for rid, n in pairs(v.pack) do
                if type(rid) == 'string' and type(n) == 'number' and n > 0 then
                    rid = (variants.toLocal and variants.toLocal(rid) or rid):lower()
                    want[rid] = (want[rid] or 0) + math.floor(n)
                end
            end
        else
            for _, item in ipairs(types.Actor.inventory(v.orig):getAll()) do
                want[item.recordId] = (want[item.recordId] or 0) + item.count
            end
        end
        for rid, n in pairs(not v.pack and type(v.inv) == 'table' and v.inv or {}) do
            if type(rid) == 'string' and type(n) == 'number' and n == math.floor(n) then
                rid = rid:lower()
                want[rid] = math.max(0, (want[rid] or 0) + n)
            end
        end
        local inv = types.Actor.inventory(v.obj)
        for _, item in ipairs(inv:getAll()) do
            local rid = item.recordId
            have[rid] = (have[rid] or 0) + item.count
            local extra = have[rid] - (want[rid] or 0)
            if extra > 0 then
                local n = math.min(extra, item.count)
                pcall(function() item:remove(n) end)
                have[rid] = have[rid] - n
            end
        end
        for rid, n in pairs(want) do
            local missing = n - (have[rid] or 0)
            if missing > 0 then
                pcall(function() world.createObject(rid, missing):moveInto(inv) end)
            end
        end
    end)
end

-- Finding 751: WHAT A COMPANION USES UP. The pack of the character it walks with is the server's (740), and
-- the arrows this body shoots, the potions it drinks and the scrolls it reads were never said: they were in
-- the pack again at the next stand-up, and could be taken back out of it. Read every USED_INTERVAL; only
-- what this body was seen to hold and holds no more, and never below what the pack still counts (an
-- enemy's arrow stuck in it is not the pack's). A blade or a book that is gone is not used up.
local USED_INTERVAL = 2
local consumables = {}
local function isConsumable(rid)
    local c = consumables[rid]
    if c == nil then
        local function rec(t) local ok, r = pcall(function() return t.record(rid) end); return ok and r or nil end
        local okT, T = pcall(function() return types.Weapon.TYPE end)
        local w, b = rec(types.Weapon), rec(types.Book)
        c = (w ~= nil and okT and (w.type == T.Arrow or w.type == T.Bolt or w.type == T.MarksmanThrown))
            or rec(types.Potion) ~= nil or (b ~= nil and b.isScroll == true)
        consumables[rid] = c
    end
    return c
end

local function usedUp(v, now)
    if not v.pack or now < (v.usedAt or 0) then return end
    v.usedAt = now + USED_INTERVAL
    if v.packMoved then v.packMoved, v.seen = nil, nil; return end -- its player's move lands a frame later: read it anew
    local ok, holds = pcall(function()
        local t = {}
        for _, item in ipairs(types.Actor.inventory(v.obj):getAll()) do
            if isConsumable(item.recordId) then t[item.recordId] = (t[item.recordId] or 0) + item.count end
        end
        return t
    end)
    if not ok then return end
    local seen, used = v.seen, nil
    v.seen = holds
    if not seen then return end
    for id, n in pairs(v.pack) do
        if type(id) == 'string' and type(n) == 'number' then
            local rid = (variants.toLocal and variants.toLocal(id) or id):lower()
            local left = holds[rid] or 0
            local gone = math.min((seen[rid] or 0) - left, n - left)
            if gone > 0 then used = used or {}; used[id] = gone end
        end
    end
    if not used then return end
    for id, n in pairs(used) do v.pack[id] = v.pack[id] > n and v.pack[id] - n or nil end
    mp.sendEvent('FollowerUsed', { cellKey = v.cellKey, ref = v.orig, vphase = v.phase, used = used })
end

local function barsOf(obj)
    local d = types.Actor.stats.dynamic
    local function stat(s) return { c = math.floor(s.current + 0.5), b = math.floor(s.base + 0.5) } end
    return { hp = stat(d.health(obj)), mp = stat(d.magicka(obj)), ft = stat(d.fatigue(obj)) }
end

-- OT3-720: an actor's disposition (NPCs; toward the peer's own player, as actors.lua reads the
-- original's) and Fight/Flee/Alarm, with a fingerprint. nil when neither can be read.
local function feelOf(obj)
    local ownPlayer = world.players[1]
    local okD, disp = pcall(function()
        if not (ownPlayer and ownPlayer:isValid() and types.NPC.objectIsInstance(obj)) then return nil end
        return types.NPC.getBaseDisposition(obj, ownPlayer)
    end)
    if not okD or type(disp) ~= 'number' then disp = nil end
    local ai = deps and deps.aiSettings and deps.aiSettings(obj) or nil
    if disp == nil and ai == nil then return nil end
    local fp = tostring(disp) .. '/' .. (ai and (tostring(ai.fight) .. '/' .. tostring(ai.flee) .. '/' .. tostring(ai.alarm)) or '')
    return { disp = disp, ai = ai, fp = fp }
end
variants._feelOf = feelOf

-- Finding 864: whom the copy fights when it stands up: whom it was last reported fighting (`fight`; false: it
-- had been calmed), else the one it was forked against. That player's body may not be here yet (a new
-- peer builds both at once): then it is asked again each second, for a minute.
local FIGHT_WAIT_SECONDS = 60
local function startFight(v, now)
    local target = v.combat
    if v.fight ~= nil then target = v.fight or nil end
    if target == nil or not (deps and deps.playerObjOf) or (v.fightTill and now > v.fightTill) then
        v.fightTill = nil
        return
    end
    local foe = deps.playerObjOf(target)
    if not (foe and foe:isValid()) then
        v.fightTill, v.fightNext = v.fightTill or now + FIGHT_WAIT_SECONDS, now + 1
        return
    end
    v.fightTill = nil
    local struck = v.struck ~= nil and v.struck == target
    if struck and v.blow and not v.blowDone and mp.forkFirstBlow then
        -- OT3-540 / OT3-548: the first stand-up after the blow replays it on the copy, once:
        -- the assault (with v.crime), OnPCHitMe, and vanilla's choice to fight back -- a
        -- Fight 0 actor with an OnPCHitMe local does not, its script decides.
        v.blowDone = true
        -- Finding 1615: struck in a fight it was in already: no assault, and a murder only if the original saw a
        -- crime of theirs. Finding 1616: by a creature of theirs: nor is OnPCHitMe set.
        local okB, fights = pcall(mp.forkFirstBlow, v.obj, foe, v.crime == true, v.fought and v.orig or nil, v.fought == 'creature')
        if okB then return end
        print('[mp] variant first blow failed: ' .. tostring(fights))
    end
    -- OT3-451: the fork's first blow (withheld on the original, replayed here as the
    -- variant's starting health) is the player striking first. Noted BEFORE the fight
    -- starts: once the variant is engaged no later blow is an assault, so its death was
    -- never a murder (mechanicsmanagerimp.cpp actorKilled) and OnMurder never fired.
    -- OT3-547: only when a blow of THIS player forked it; a script's StartCombat (OT3-358)
    -- is the NPC attacking, and killing it is no murder.
    if struck and not v.fought then pcall(mp.noteForkAssault, v.obj, foe) end -- (nor of somebody who was fighting, finding 1615)
    pcall(function() v.obj:sendEvent('StartAIPackage', { type = 'Combat', target = foe }) end)
end

-- Equipment (setEquipment is Self-gated: companion.lua mpSetEquipment), bars and Fight/Flee/
-- Alarm (mpSetStats, same), disposition (global-context call), and the fight it was forked for.
-- Finding 2148: WHAT A SCRIPT GAVE HIM. The copy is made from his record, and a clan vampire's record knows nothing of
-- it: his script adds the strength, the immunities and the blood disease to the one who stands there (Irarak,
-- Raxle Berne to one of his own clan). The copy was an ordinary man whose blows infected nobody.
local function copySpells(v)
    pcall(function()
        local has = {}
        for _, sp in pairs(types.Actor.spells(v.obj)) do has[sp.id] = true end
        for _, sp in pairs(types.Actor.spells(v.orig)) do
            if sp.id and not has[sp.id] then types.Actor.spells(v.obj):add(sp.id) end
        end
    end)
end

local function copyState(v, now)
    copySpells(v)
    local okEq, eq = pcall(function() return types.Actor.getEquipment(v.orig) end)
    if v.pack and mp.dressActor then
        pcall(mp.dressActor, v.obj) -- finding 905: his own pack (740), the armour he was given in it
    elseif okEq and eq then
        local slots = {}
        for slot, item in pairs(eq) do
            local okr, rid = pcall(function() return item.recordId end)
            if okr and rid then slots[slot] = rid end
        end
        pcall(function() v.obj:sendEvent('mpSetEquipment', slots) end)
    end
    local okB, bars = pcall(barsOf, v.orig)
    local stats = okB and bars or {}
    -- OT3-3554: somebody a script holds down without end (WolfenderInnocent takes 250 fatigue a frame from a woman who has none) has a
    -- maximum below 0. Her copy has none, as in the files, and lies there too. With the -250 the 250 that RitualTransform gives her as
    -- she rises came to 0: the werewolf of the rite lay unconscious.
    if stats.ft and stats.ft.b < 0 then stats.ft = { c = math.max(0, stats.ft.c - stats.ft.b), b = 0 } end
    if type(v.seed) == 'table' then -- the variant's own last bars (a restarted peer)
        for _, k in ipairs({ 'hp', 'mp', 'ft' }) do
            if type(v.seed[k]) == 'table' then stats[k] = v.seed[k] end
        end
    end
    if v.fx and deps and deps.effectsToPutBack then stats.fx = deps.effectsToPutBack(v.fx) end -- findings 864, 2764: after the bars
    stats.ai = v.ai or deps and deps.aiSettings and deps.aiSettings(v.orig) or nil -- v.ai: its own (finding 864)
    pcall(function() v.obj:sendEvent('mpSetStats', stats) end)
    if type(v.weaken) == 'table' then -- OT3-900: the fork's ash vampire kills (attributes; companion.lua)
        pcall(function() v.obj:sendEvent('MP_ScriptOrderSelf', { kind = 'weaken', args = v.weaken }) end)
    end
    local ownPlayer = world.players[1]
    if ownPlayer and ownPlayer:isValid() and types.NPC.objectIsInstance(v.orig) then
        pcall(function()
            types.NPC.setBaseDisposition(v.obj, ownPlayer, v.disp or types.NPC.getBaseDisposition(v.orig, ownPlayer))
        end)
    end
    if v.follow ~= nil and deps and deps.follow then -- OT3-271: an escort in progress
        pcall(deps.follow, v.obj, v.follow, v.escort)
    end
    v.fightTill = nil
    startFight(v, now)
end

-- ------------------------------------------------------------------ the cell state

-- The rows the server wants for this cell (nil/empty: none). Peer only.
function variants.applyCellState(cellKey, rows)
    if not mp.isSystem() or type(cellKey) ~= 'string' then return end
    local want = {}
    for _, r in ipairs(type(rows) == 'table' and rows or {}) do
        if type(r) == 'table' and type(r.ref) == 'string' and type(r.phase) == 'string'
            and #r.phase > 0 and #r.phase <= MAX_KEY and r.ref:match('^c:%d+:%d+$') then
            want[slotOf(r.ref, r.phase)] = r
        end
    end
    local cell = byCell[cellKey] or {}
    for slot, v in pairs(cell) do
        if not want[slot] then
            if v.fileT and clock <= v.fileT then v.unnamed = true -- finding 2104
            elseif not v.unnamed and leaderLeft(v) then v.fileT, v.unnamed = clock + FILE_GRACE, true -- finding 3866
            else retire(v, 'not in the cell state') end
        else
            v.unnamed = nil
        end
    end
    for slot, r in pairs(want) do
        local v = (byCell[cellKey] or {})[slot]
        if not v then
            v = { cellKey = cellKey, refKey = r.ref, phase = r.phase, state = 'pending', nextTry = 0, tracked = {} }
            byCell[cellKey] = byCell[cellKey] or {}
            byCell[cellKey][slot] = v
        end
        v.combat = tonumber(r.combat)
        -- OT3-547: whose blow forked it (nil: a script's fight); OT3-540: the one-shot replay of
        -- that blow, kept until this body (or the next one in this process) has replayed it.
        v.struck = tonumber(r.struck)
        v.fought = r.fought -- finding 1615
        if r.blow == true and not v.blowDone then v.blow, v.crime = true, r.crime == true end
        v.seed = type(r.seed) == 'table' and r.seed or nil
        v.inv = type(r.inv) == 'table' and r.inv or nil -- OT3-272
        v.pack = type(r.pack) == 'table' and r.pack or nil -- finding 740
        v.weaken = type(r.weaken) == 'table' and r.weaken or nil -- OT3-900
        v.roams = r.roams == true or nil -- finding 2533
        -- OT3-271: another cell's original (`from`, `pose`), an escort (`follow`, `escort`)
        v.from = type(r.from) == 'string' and r.from or nil
        v.pose = type(r.pose) == 'table' and r.pose or nil
        -- Finding 864: how it was when last seen: its own mood, what it is under, whom it fights
        v.ai = type(r.ai) == 'table' and r.ai or nil
        v.disp, v.fx = tonumber(r.disp), type(r.fx) == 'table' and r.fx or nil
        v.fight = nil
        if r.fight == false or type(r.fight) == 'number' then v.fight = r.fight end
        local follow = tonumber(r.follow)
        -- Finding 1463: a new destination under the same leader is an order too (his script sends him on from
        -- the first halt: Hroldar the Strange, CO_9a). Every cell state repeats the last one: that is none.
        local escort = type(r.escort) == 'table' and r.escort or nil
        -- Finding 1064: a Follow's end is one too, and so is none after it ("follow me", for good).
        local onward = not shared.sameWalk(escort, v.escort) and (escort ~= nil or v.escort.follow == true)
        if v.state == 'ready' and follow ~= nil and (follow ~= v.follow or onward) and deps and deps.follow then
            pcall(deps.follow, v.obj, follow, escort)
        end
        v.follow = follow
        v.escort = escort
        registerReaders(v) -- OT3-562: the fight may have changed hands
    end
end

-- OT3-271: the server re-filed a variant that crossed into `toCell` under its phase there.
-- The body stays; only its slot and its tag change. Unknown variant: nothing (the new cell's
-- state stands one up from the row).
function variants.rehome(data)
    if not mp.isSystem() or type(data) ~= 'table' or type(data.ref) ~= 'string' or type(data.phase) ~= 'string'
        or type(data.toCellKey) ~= 'string' or type(data.toPhase) ~= 'string' or #data.toPhase > MAX_KEY then return end
    local v = nil
    for _, cell in pairs(byCell) do
        local x = cell[slotOf(data.ref, data.phase)]
        if x then v = x; break end
    end
    if not v then return end
    forget(v)
    if v.obj then byObj[v.obj.id] = v end
    -- Finding 687: another copy of him in that place (two fights with him became one): this one takes it.
    local other = (byCell[data.toCellKey] or {})[slotOf(data.ref, data.toPhase)]
    if other then retire(other, 'replaced') end
    v.cellKey, v.phase = data.toCellKey, data.toPhase
    byCell[v.cellKey] = byCell[v.cellKey] or {}
    byCell[v.cellKey][slotOf(v.refKey, v.phase)] = v
    -- Finding 1062: also in the frame of a teleport (count 0): whoever came through a door steps off the landing point in the very frame
    -- this word may come in. With the old room's phase on it the body was streamed to nobody. One that is gone gets no tag.
    if valid(v.obj) or inTheAir(v.obj) then pcall(mp.setRefPhases, v.obj, { v.phase }) end
    v.tracked, v.fileT, v.unnamed = { feelSent = true }, nil, nil -- finding 2762: the mood again; the bars may hold a blow of this moment
    print(string.format('[mp] variant %s re-homed to %s as %s', v.refKey, v.cellKey, v.phase))
end

-- ------------------------------------------------------------------ lookups

function variants.isVariant(obj, id) -- `id`: obj.id, when the caller has it (finding 618)
    if id then return byObj[id] ~= nil end
    local ok
    ok, id = pcall(function() return obj.id end)
    return ok and byObj[id] ~= nil
end

function variants.phaseOf(obj)
    local ok, id = pcall(function() return obj.id end)
    local v = ok and byObj[id] or nil
    return v and v.phase or nil
end

-- OT3-451: the original a variant body stands for, and its cell key (nil for any other body).
-- A murder on a fork is reported on the original, the ref every client's copy shares.
function variants.originalOf(obj)
    local ok, id = pcall(function() return obj.id end)
    local v = ok and byObj[id] or nil
    if v and v.orig then return v.orig, v.cellKey end
    return nil
end

-- The variant an incoming body names: its original (`ref`, a GameObject) plus `vphase`. nil when
-- this peer has no such variant -- never the original: a hit meant for phase K must not land on
-- the copy every other phase sees.
function variants.resolve(data)
    if type(data) ~= 'table' or type(data.vphase) ~= 'string' or data.ref == nil then return nil end
    local okId, origId = pcall(function() return data.ref.id end)
    if not okId then return nil end
    for _, cell in pairs(byCell) do
        for _, v in pairs(cell) do
            if v.phase == data.vphase and v.orig and v.obj and v.orig.id == origId and valid(v.obj) then
                return v.obj
            end
        end
    end
    return nil
end

-- OT3-1063 (finding 530): the copy of `orig` standing for `playerId`'s fight, once it is ready and
-- its starting health is set (copyState's mpSetStats is an event: a spell landed in that frame would
-- be healed over). nil until then. `now` is the clock variants.tick runs on.
function variants.struckCopy(orig, playerId, now)
    local okId, origId = pcall(function() return orig.id end)
    local pid = tonumber(playerId)
    if not okId or pid == nil then return nil end
    for _, cell in pairs(byCell) do
        for _, v in pairs(cell) do
            if v.state == 'ready' and v.orig and v.orig.id == origId and valid(v.obj)
                and (tonumber(v.struck) == pid or tonumber(v.combat) == pid)
                and now - (v.readyAt or now) >= STATS_MIN_INTERVAL then
                return v.obj
            end
        end
    end
    return nil
end

-- Finding 740: something went into or out of the pack of the copy the body names (`ref` + `vphase`). Noted
-- for the next body stood up from this row. -> the body to change now; nil while it is not stocked yet
-- (copyInventory then reads the pack) or not here at all.
function variants.packDelta(data, itemId, dn)
    if type(data) ~= 'table' or type(data.vphase) ~= 'string' or data.ref == nil then return nil end
    local okId, origId = pcall(function() return data.ref.id end)
    if not okId then return nil end
    for _, cell in pairs(byCell) do
        for _, v in pairs(cell) do
            local orig = v.phase == data.vphase and (v.orig or resolveContentRef(v.refKey)) or nil
            if orig and orig.id == origId then
                if v.pack then
                    local n = (v.pack[itemId] or 0) + dn
                    v.pack[itemId] = n > 0 and n or nil
                    v.packMoved = true -- finding 751
                end
                if v.state == 'stocked' or v.state == 'ready' then return valid(v.obj) and v.obj or nil end
                return nil
            end
        end
    end
    return nil
end

-- Finding 630: the copy an order names is still being built (its original not loaded yet, its items
-- or its bars not copied): applied now, the order would name nobody or be overwritten by copyState.
-- False: ready, unknown here, or refused for good.
local READY_SETTLE = 0.25 -- copyState's own events (equipment, bars) land a frame later
function variants.building(data, now)
    if type(data) ~= 'table' or type(data.vphase) ~= 'string' or data.ref == nil then return false end
    local okId, origId = pcall(function() return data.ref.id end)
    if not okId then return false end
    for _, cell in pairs(byCell) do
        for _, v in pairs(cell) do
            if v.phase == data.vphase and not v.refused then
                local orig = v.orig or resolveContentRef(v.refKey)
                if orig and valid(orig) and orig.id == origId then
                    return v.state == 'pending' or v.state == 'placed' or v.state == 'stocked'
                        or (v.state == 'ready' and v.readyAt ~= nil and now - v.readyAt < READY_SETTLE)
                end
            end
        end
    end
    return false
end

-- Finding 1474: an order names a copy this simulator has no row for: the server says the order at once and the row a
-- moment later (its cell state waits its turn).
function variants.unknown(data)
    if type(data) ~= 'table' or type(data.vphase) ~= 'string' or data.ref == nil then return false end
    local okId, origId = pcall(function() return data.ref.id end)
    if not okId then return false end
    for _, cell in pairs(byCell) do
        for _, v in pairs(cell) do
            local orig = v.phase == data.vphase and (v.orig or resolveContentRef(v.refKey)) or nil
            if orig and orig.id == origId then return false end -- as resolve: the copy may outlive its original
        end
    end
    return true
end

-- Finding 2260: has the copy an order names a body here, however far it is built?
function variants.stands(data)
    if type(data) ~= 'table' or data.ref == nil then return false end
    local okId, origId = pcall(function() return data.ref.id end)
    for _, cell in pairs(okId and byCell or {}) do
        for _, v in pairs(cell) do
            if v.phase == data.vphase and v.obj and v.orig and v.orig.id == origId then return true end
        end
    end
    return false
end

function variants.count()
    local n = 0
    for _, cell in pairs(byCell) do for _ in pairs(cell) do n = n + 1 end end
    return n
end

-- "<cellKey>: <refKey>|<phase>=<state> ..." sorted (diagnostics, scenarios).
function variants.dump(cellKey)
    local rows = {}
    for slot, v in pairs(byCell[cellKey] or {}) do rows[#rows + 1] = slot .. '=' .. v.state end
    table.sort(rows)
    return tostring(cellKey) .. ': ' .. table.concat(rows, ' ')
end

-- ------------------------------------------------------------------ streaming (holder)

-- Finding 2905: where the withheld blow that opened a private fight struck (combat.lua onForkHit), for the copy's first
-- report. original's id | player -> { x, y, z, t }: the first blow's, for ten seconds.
local OPENED_S = 10
local opened = {}
function variants.openedAt(orig, playerId, at, now)
    for k, o in pairs(opened) do if now - o.t > OPENED_S then opened[k] = nil end end
    local k = tostring(orig.id) .. '|' .. string.format('%.0f', playerId)
    if opened[k] or type(at.x) ~= 'number' or type(at.y) ~= 'number' or type(at.z) ~= 'number' then return end
    opened[k] = { x = math.floor(at.x + 0.5), y = math.floor(at.y + 0.5), z = math.floor(at.z + 0.5), t = now }
end
local function openingHit(v)
    if v.struck == nil or next(opened) == nil then return nil end
    local k = tostring(v.orig.id) .. '|' .. string.format('%.0f', v.struck)
    local o = opened[k]
    opened[k] = nil
    return o and core.getRealTime() - o.t <= OPENED_S and { x = o.x, y = o.y, z = o.z } or nil
end

-- Called from actors.lua broadcastCell for each held cell. `ps` is the cell's tag-set mapping
-- (nil: the server named none yet, or the epoch cannot carry an id -> poses are held back, never
-- sent untagged); `poseFn`/`tagIdFn` are actors.lua's actorPose/actorTagId. Adds each variant's
-- pose, under the ORIGINAL's ref, to `tagged[id]` and returns `tagged`.
-- Finding 2762: WHAT IS SAID ON A CHANGE ONLY IS SAID AGAIN when somebody comes to see this copy (they walk in, join its world,
-- or go back to the original): bars, clothes, mood and magic. actors.lua catchUpCell did so for the shared bodies alone.
function variants.sayAgain(t)
    t.statsFp, t.nextStats, t.equipFp, t.nextEquip, t.mindFp, t.nextMind = nil, nil, nil, nil, nil, nil
    t.fxRefresh, t.nextFx, t.fxCatchUp = nil, nil, true
    t.barsAgain = true -- an old wound, no blow
    t.feelSent = true -- also when it feels as the original does: they may come from one that does not
end
function variants.catchUp(cellKey)
    for _, v in pairs(byCell[cellKey] or {}) do variants.sayAgain(v.tracked) end
end
-- Has this original a copy in the cell, or had one until a moment ago? (The copy may go before or after its people are told.)
function variants.hadCopy(cellKey, id)
    if clock <= (variants.leftCopy[id] or -1) then return true end
    for _, v in pairs(byCell[cellKey] or {}) do if v.orig and v.orig.id == id then return true end end
    return false
end

function variants.broadcast(cellKey, epoch, now, ps, recorded, poseFn, tagIdFn, tagged)
    local cell = byCell[cellKey]
    if not cell then return tagged end
    for _, v in pairs(cell) do
        if (v.state == 'ready' or v.state == 'dead') and valid(v.obj) and valid(v.orig) then
            local here = shared.cellKeyOf(v.obj.cell)
            if here ~= cellKey and not besideFight(v, here) then
                if here and v.leftTo ~= here then crossOver(v, here, epoch) end
            else
                v.leftTo = nil
                local t = v.tracked
                if ps then
                    local tagId = tagIdFn(ps, t, v.obj, now)
                    if tagId and tagId ~= 0 then
                        local okP, pose = pcall(poseFn, v.obj)
                        if okP and pose then
                            pose.obj, pose.net = v.orig, nil -- the K viewer's object for this NPC
                            tagged = tagged or {}
                            local b = tagged[tagId] or {}
                            tagged[tagId] = b
                            b[#b + 1] = pose
                        end
                    end
                end
                local dead = types.Actor.isDead(v.obj)
                -- Finding 2627: THE RISE GOES BEFORE THE BARS, as the original's does (actors.lua broadcastCell). A copy only ever
                -- rises by a script's order (finding 630: `script`), and a page that hears a living bar for a body it holds dead
                -- stands it up as one the world forgot, its script's variables at 0: Raven Rock's spriggans forgot how often they had died.
                if not dead and v.state == 'dead' then
                    v.state = 'ready'
                    mp.sendEvent('ActorRevive', { cellKey = cellKey, epoch = epoch, ref = v.orig, vphase = v.phase, script = true })
                end
                if t.floored and deps.stoodUp then deps.stoodUp(v.obj, t) end -- finding 1977
                if recorded and not dead and (not t.nextStats or now >= t.nextStats or deps.isStruck and deps.isStruck(v.obj)) then
                    local okB, bars = pcall(barsOf, v.obj)
                    if okB then
                        local fp = bars.hp.c .. '/' .. bars.mp.c .. '/' .. bars.ft.c
                        if fp ~= t.statsFp then
                            t.statsFp, t.nextStats = fp, now + STATS_MIN_INTERVAL
                            -- Finding 633: where and with what the copy was struck, as the original's report says.
                            local hit = deps.takeHitPos and deps.takeHitPos(v.obj, t.statsHp ~= nil and bars.hp.c < t.statsHp) or nil
                            if t.statsHp == nil and bars.hp.c < bars.hp.b then hit = hit or openingHit(v) end -- finding 2905
                            t.statsHp = bars.hp.c
                            local news = { cellKey = cellKey, epoch = epoch, ref = v.orig,
                                vphase = v.phase, hp = bars.hp, mp = bars.mp, ft = bars.ft, hit = hit,
                                was = bars.hp.c < bars.hp.b and deps.lastBlowBy and deps.lastBlowBy(v.obj) or nil, again = t.barsAgain }
                            t.barsAgain = nil
                            if deps.blowNews then deps.blowNews(v.obj, t, news) end -- finding 1977
                            mp.sendEvent('ActorStatsDynamic', news)
                        end
                    end
                end
                if not t.nextEquip or now >= t.nextEquip then
                    t.nextEquip = now + EQUIP_MIN_INTERVAL
                    local okEq, eq = pcall(function() return types.Actor.getEquipment(v.obj) end)
                    if okEq and eq then
                        local slots, parts = {}, {}
                        for slot, item in pairs(eq) do
                            local okr, rid = pcall(function() return item.recordId end)
                            if okr and rid then rid = variants.toNet and variants.toNet(rid) or rid; slots[slot] = rid; parts[#parts + 1] = tostring(slot) .. '=' .. rid end
                        end
                        table.sort(parts)
                        local serves, byCommand -- finding 1146
                        if variants.servesOf then serves, byCommand = variants.servesOf(v.obj) end
                        local fp = table.concat(parts, ',') .. (serves and '|serves' .. serves or '') .. (byCommand and '|cmd' or '')
                        if fp ~= t.equipFp then
                            t.equipFp = fp
                            mp.sendEvent('ActorEquip', { cellKey = cellKey, epoch = epoch, ref = v.orig, vphase = v.phase, slots = slots, serves = serves, byCommand = byCommand })
                        end
                    end
                end
                if not dead and variants.effectsBeat then variants.effectsBeat(t, v.obj, now, cellKey, epoch) end -- finding 1374
                -- OT3-562: THE FIGHT'S MEMORY AND TARGET, for the phase's client-class scripts. A
                -- K viewer's copy of the original shows the variant's bars and death, but a script
                -- there asking "X"->GetAttacked (uupse_bagrum) or "X"->GetTarget Player (the
                -- bill_mt_writ bodyguards) read the puppet's own flags, which nothing set: the
                -- original's beat (actors.lua, OT3-505 `cm` / OT3-356 `ap`) never reaches phase K
                -- and the variant sent none. Same beat, change-only, under the original + vphase
                -- (the server relays it to K only).
                -- OT3-720: AND HOW IT FEELS, once a script changed that on the copy. A world script's
                -- SetDisposition / SetFight on the copy (the causer's phaseView read, OT3-562) changed
                -- only the copy, and it rode no beat: K's screens kept the original's values. The
                -- copy's disposition and Fight/Flee/Alarm ride the beat while they differ from the
                -- original's (once more when they agree again); the server relays them to K only
                -- and never takes them as the original's shared base.
                if not t.nextMind or now >= t.nextMind then
                    t.nextMind = now + EQUIP_MIN_INTERVAL
                    local cm = deps and deps.combatMemory and deps.combatMemory(v.obj) or nil
                    local ap = deps and deps.aiPackageState and deps.aiPackageState(v.obj) or nil
                    local fc, fo = feelOf(v.obj), feelOf(v.orig)
                    local feelFp = (fc and fo and fc.fp ~= fo.fp) and fc.fp or ''
                    if cm or ap or feelFp ~= '' or t.feelSent then
                        local fp = (cm and (tostring(cm.fh) .. (cm.att and 'a' or '-') .. (cm.al and 'l' or '-')) or '')
                            .. '|' .. (ap and (tostring(ap.t) .. '>' .. tostring(ap.tr or '') .. '#' .. tostring(ap.tp or '') .. (ap.w and 'w' or '')) or '')
                            .. '|' .. feelFp
                        if fp ~= t.mindFp then
                            t.mindFp = fp
                            local body = { cellKey = cellKey, epoch = epoch, ref = v.orig, vphase = v.phase, cm = cm, ap = ap }
                            if fc and (feelFp ~= '' or t.feelSent) then body.disposition, body.ai = fc.disp, fc.ai end
                            t.feelSent = (feelFp ~= '') or nil
                            mp.sendEvent('ActorDisposition', body)
                        end
                    end
                end
                if dead and v.state ~= 'dead' then
                    v.state = 'dead'
                    t.deathNo = (t.deathNo or 0) + 1
                    -- Finding 2905: a copy's bars stop with its life, so the blow that killed it (`hit`, `arm`) goes with its death.
                    local news = { cellKey = cellKey, epoch = epoch, ref = v.orig, vphase = v.phase,
                        killerPlayerId = deps and deps.ownIdFn and deps.ownIdFn() or nil,
                        deathNo = t.deathNo, killedRecordId = v.obj.recordId, hit = deps and deps.takeHitPos and deps.takeHitPos(v.obj, true) or nil }
                    if deps and deps.blowNews then deps.blowNews(v.obj, t, news) end
                    mp.sendEvent('ActorDeath', shared.fell(v.obj, news))
                    print(string.format('[mp] variant %s|%s died', v.refKey, v.phase))
                end
            end
        end
    end
    return tagged
end

-- Finding 864: where each copy of the cell stands and how it is, for the peer that stands it up next (a
-- restarted one, or another). Rides the 5 s ActorSnapshot beside the shared actors. nil: none.
function variants.snapshot(cellKey)
    local out
    for _, v in pairs(byCell[cellKey] or {}) do
        local ok, row = pcall(function()
            if v.state ~= 'ready' or not (valid(v.obj) and valid(v.orig)) or types.Actor.isDead(v.obj) or retry.pendingTeleport(v.obj) then return nil end
            local here = shared.cellKeyOf(v.obj.cell)
            if here ~= cellKey and not besideFight(v, here) then return nil end
            local p, fc, fo = v.obj.position, feelOf(v.obj), feelOf(v.orig)
            local own = fc and fo and fc.fp ~= fo.fp -- as the feeling's beat: only what differs from the original
            return { ref = v.orig, vphase = v.phase, x = p.x, y = p.y, z = p.z, rotZ = v.obj.rotation:getYaw(),
                ai = own and fc.ai or nil, disp = own and fc.disp or nil, fx = deps.effectsOf and deps.effectsOf(v.obj) or nil }
        end)
        if ok and row then out = out or {}; out[#out + 1] = row end
    end
    return out
end

-- ------------------------------------------------------------------ tick

-- Finding 1449: WHO IS LOOKED FOR ONCE. Nchurdamz's centurions look for Larienna Macrina until they have found her, and note it on the one body all
-- players share: the next player's Larienna walked past those that still stood. She is a new copy, so for each that comes into the room they look again.
local SOUGHT = { ['larienna macrina'] = { script = 'bill_fg_nchurdamz_centurions', found = 'doonce' } }
local function lookedForAgain(v)
    if v.soughtIn == v.cellKey then return end
    v.soughtIn = v.cellKey
    local by = SOUGHT[string.lower(tostring(v.orig.recordId))]
    if not by then return end
    local n, all = 0, v.obj.cell:getAll(types.Creature)
    for _, o in ipairs(all) do
        pcall(function()
            local script = world.mwscript.getLocalScript(o)
            if script and string.lower(script.recordId) == by.script and script.variables[by.found] ~= 0 then
                script.variables[by.found] = 0
                n = n + 1
            end
        end)
    end
    if n > 0 then print(string.format('[mp] variant %s|%s in %s: %s look for it again', v.refKey, v.phase, tostring(v.cellKey), tostring(n))) end
end

function variants.tick(now)
    clock = now
    for id, untilT in pairs(variants.leftCopy) do if now > untilT then variants.leftCopy[id] = nil end end
    if not next(byCell) then return end
    local over -- finding 2104: re-filed after the walk over the tables
    for _, cell in pairs(byCell) do
        for _, v in pairs(cell) do
            if v.state ~= 'pending' and bodyGone(v, now) then
                removeBody(v, 'body gone') -- removed by the engine (cell reset): stand it up again
            end
            if v.state ~= 'pending' and deps and deps.isHolderOf and not deps.isHolderOf(v.cellKey) then
                local stays, here, d = travels(v, now)
                if here then over = over or {}; over[#over + 1] = { v = v, here = here, d = d } end
                if not stays then removeBody(v, 'cell no longer held here') end -- the holder of the cell stands it up
            else
                v.landT = nil
            end
            if v.state == 'pending' then
                if now >= (v.nextTry or 0) then trySpawn(v, now) end
            elseif v.state == 'placed' then
                if v.obj.cell ~= nil and not retry.pendingTeleport(v.obj) then
                    copyInventory(v)
                    v.state, v.stockedAt = 'stocked', now
                end
            elseif v.state == 'stocked' then
                -- a frame later: createObject+moveInto lands next frame, equipment needs the items
                if now - (v.stockedAt or now) >= STATS_MIN_INTERVAL
                    and not (v.orig and select(2, pcall(function() return v.orig:isValid() end)) == true) then
                    -- OT3-278: the original went stale (its cell unloaded): copyState reads it
                    -- through types.* and would throw here every frame, cutting actors.tick short.
                    removeBody(v, 'original gone')
                elseif now - (v.stockedAt or now) >= STATS_MIN_INTERVAL then
                    copyState(v, now)
                    v.state, v.readyAt = 'ready', now
                    print(string.format('[mp] variant %s|%s ready', v.refKey, v.phase))
                end
            elseif v.fightTill and now >= (v.fightNext or 0) then
                if valid(v.obj) then startFight(v, now) end
            end
            if v.state == 'ready' and valid(v.obj) and valid(v.orig) then
                usedUp(v, now) -- finding 751
                pcall(lookedForAgain, v)
            end
            if v.unnamed and now > v.fileT then retire(v, 'not in the cell state') end
        end
    end
    for _, o in ipairs(over or {}) do
        if o.v.leftTo ~= o.here or o.v.cellKey ~= o.here then
            crossOver(o.v, o.here, o.d.epoch)
            o.v.unnamed = true -- until VariantRehome: a crossing the server does not take is answered by nothing
        end
        o.v.landT = o.d.untilT
    end
end

function variants.init(d)
    deps = d
end

-- Session loss: every body this process made goes (a fresh world is about to load).
function variants.reset()
    for _, cell in pairs(byCell) do
        for _, v in pairs(cell) do
            if v.obj then pcall(mp.setRefPhases, v.obj, {}); unregisterReaders(v.obj) end
        end
    end
    byCell, byObj, leaving, variants.leftCopy = {}, {}, {}, {}
end

return variants
