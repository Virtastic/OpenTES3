-- M3 shared-world object sync hub (GLOBAL context; wired from scripts/mp/global.lua).
-- See server/PROTOCOL.md §M3. Addressing is a tagged union: {ref=<GameObject>} for
-- content-file objects (the GObject userdata serializes as the 8-byte RefNum via the
-- engine serializer and comes back as a resolvable GObject) or {net=<server netId>} for
-- runtime-spawned objects. Client-generated RefNums of spawned objects NEVER travel.
--
-- Own-echo rule: the server relays cell-scoped INCLUDING the sender, with `byId` — every
-- applier skips bodies whose byId is our own playerId. For our own ObjectPlace echo we
-- additionally KEEP the locally-dropped object and just map netId->it (no despawn/respawn
-- flicker); the mapping is set by ObjectSpawnAck before the Place echo can arrive (FIFO).
local core = require('openmw.core')
local types = require('openmw.types')
local util = require('openmw.util')
local world = require('openmw.world')
local mp = require('openmw.mp')
local I = require('openmw.interfaces')

local json = require('scripts.mp.json')
local l10n = require('scripts.mp.l10n') -- OT3-721
local worldmp = require('scripts.mp.world')
-- remove/teleport that survive an in-flight teleport (count 0 until the end of the frame)
local retry = require('scripts.mp.retry')
local shared = require('scripts.mp.shared')
local guard = require('scripts.mp.guard') -- OT3-278
local variants = require('scripts.mp.variants') -- OT3-268
variants.toLocal = worldmp.toLocal -- finding 740: a pack names items as the server does
variants.toNet = worldmp.toNet -- finding 905: so does what a copy wears
local scriptfx = require('scripts.mp.scriptfx') -- OT3-307

local objects = {}

-- injected by global.lua at init: { playerFn, ownCellKeyFn, ownIdFn, placeholderItemFn, noticeFn }
local deps = nil

local DROP_DETECT_RANGE = 600 -- only the dropper relays (someone must own the spawn)
local CONTAINER_WATCH_SECONDS = 15 -- native container UI has no close signal; poll window
local CONTAINER_POLL = 0.25
-- Frames counted by objects.tick. A network apply lands on the next delayed-actions pass, so
-- three frames on, whatever differs from what was applied is the player's own doing (s175).
local frameNo = 0
local EXPECT_FRAMES = 3
local LOCK_WATCH_SECONDS = 4
local DOOR_READ_DELAY = 0.4 -- door starts turning on activation; read the resulting state
-- Containers get the same treatment for a sharper reason. Morrowind resolves a container's
-- LEVELED LOOT the first time it is activated, so reading the contents inside onActivate can
-- catch it before the engine has populated it. That read is not just wrong once: the server
-- takes the FIRST opener's contents as canonical and never overwrites them
-- (worldstate.ts containerOpen), so an empty first read makes the container permanently empty
-- for everybody, and the client then forces that emptiness back onto the object on every open.
-- Reported as a plant that opens blank and stays blank. Read it a beat later instead.
local CONTAINER_OPEN_DELAY = 0.2
local ECHO_GUARD_SECONDS = 5
local netActorCount = 0 -- runtime actors built here from the holder's naming (mirror: netActors)
local recentTakes = {} -- netId -> realTime of our granted take (its delete echo is ours)
local netToObj = {} -- netId -> GameObject
local objIdToNet = {} -- obj.id (string) -> netId
local netSpawned = {} -- obj.id -> true (objects created FROM the network or net-acked)
-- OT3-987: obj.id -> true for the net objects THIS session placed (its drops, ObjectSpawnAck). A
-- net ref is toggled only by its placer or the peer (server worldstate.ts mayAlter); an actor the
-- peer spawned or another player's drop is not this client's to report (othersNet below).
local ownNet = {}
-- OT3-611: THE NET OBJECTS OF THE SESSION A RECONNECT ENDED. reset() forgets the net ids, but the
-- objects stay in the world: the rejoin's cell state then placed a SECOND copy of every drop, and
-- the old one could not be named on the wire (picked up natively, with no server take). An author's
-- own chest of a dynamic record came back as a placeholder item, with the real chest orphaned
-- beside it (s426). The rejoin's ObjectPlace adopts the object it had instead; whatever the server
-- no longer has goes once that cell's complete list says so. netId -> { obj=, rec=, recNet= }
local prevNet = {}
local prevKept, prevDropped = 0, 0 -- per cell state, for the one line that says it
local pendingSpawns = {} -- tempId -> GameObject (local drop awaiting ObjectSpawnAck)
-- Finding 059 (the gap): tempId -> true for a pendingSpawns entry that came OUT of the local player's
-- pack (fromInventory). Only such a refusal goes back into the pack; a script's or the peer's
-- refused placement never was the player's.
local pendingDrops = {}
local tempCounter = 0
local opCounter = 0
local pendingOps = {} -- opId -> {op=, itemId=, n=, key=, obj=}
local pendingTakes = {} -- opId -> {obj=, at=}: pickups awaiting the server's answer
local bookReads = {} -- obj.id -> {obj=, ck=, addr=, rec=, before=, at=}: a placed book open to read (OT3-600)
local BOOK_READ_WATCH_S = 600 -- how long a book read is watched for its window's Take once no book or scroll is open (finding 2665)
-- Finding 074: takes made natively of our own drop before the server named it (ObjectSpawnAck):
-- obj.id -> {obj=, ck=, rec=, n=, at=}; asked for by its net id once the ack maps one.
local unackedTakes = {}
local UNACKED_TAKE_S = 10
local recentPickups = {} -- obj.id -> time (belt+braces beside the byId echo skip)
local doorPending = {} -- obj.id -> {obj=, at=}
local containerOpenPending = {} -- obj.id -> {obj=, at=}: deferred first read, see above
-- How many times a deferred open may retry while the object is not yet addressable. A freshly
-- spawned object needs its net registration to land first; a handful of ticks covers that, and
-- a bound stops an object that will NEVER be addressable from retrying for the session.
local CONTAINER_OPEN_RETRIES = 5
local openRetries = {} -- obj.id -> attempts so far
-- obj.id -> {obj=, slots=, until_=}: equipment to put back on an actor whose inventory was
-- just rewritten by a canonical ContainerState. Retried rather than applied once, because the
-- recreated items do not exist until a later frame.
local equipPending = {}
-- Containers whose rewrite is not finished (adds in flight): rerun next frame (backlog R5).
local containerRedo = {}
-- Finding 671: a rewrite settles in two or three passes (the adds of one frame are read in the
-- next). One still not settled after this many has a list this engine can never hold, and ran every
-- frame until the page closed, wherever the player went: each pass makes an object and leaves a
-- zero-count item in the store, which every later pass walks (live: 8 -> 55 ms a frame).
local REWRITE_PASSES = 30
local reconcile = require('scripts.mp.reconcile') -- global context only (see run.lua)
-- OT3-278: one-shots that change saved state wait in the outbox until acknowledged.
local outbox = require('scripts.mp.outbox')
local ONE_SHOT = { ObjectLock = true, ObjectTrap = true, Confiscated = true, ObjectEnabled = true, ScriptEffect = true, ObjectPose = true, BarterDone = true }
local EQUIP_RESTORE_WINDOW = 3.0 -- give up after this; a permanent retry would leak the entry
local lockWatch = {} -- obj.id -> {obj=, locked=, level=, until_=}
-- Phase 4: obj.id -> last seen `enabled`. Unlike locks, an enable/disable is not tied to
-- an activation — a quest script flips it whenever it likes — so this is a low-rate poll
-- of the player's own cell rather than a watch window. Entries double as the echo mute:
-- a network apply writes the new value here before touching the object.
local enableWatch = {}
-- Finding 712: the poll reads a cell's objects only when the engine's stamp of the cell moved
-- (mp.cellWatch). That is right only while enableWatch, scriptLockWatch and trapWatch hold what the
-- last poll read, so whoever else writes one of them does it through poll.know: every cell is read again.
local poll = { at = 0, stamps = {} } -- stamps: cell key -> the stamp the last poll left settled
function poll.know(watch, id, value)
    if watch[id] ~= value then watch[id] = value; poll.stamps = {} end
end
-- OT3-612: obj.id -> { want, polls } for a network apply not yet landed. `obj.enabled = x` is a
-- DEFERRED action (mwlua/objectbindings.cpp addAction): it lands after this Lua update, so the
-- enable poll running in the same frame read the OLD value against the new enableWatch and
-- reported the server's own apply back as this player's change -- and flipped the watch, so the
-- landing then went out as a second report. A relog's cell state hiding Vodunius (his per-
-- character disable) came back as 'enable' then 'disable' phase.captures (s428, sweep 4).
local enablePending = {}
local ENABLE_PENDING_POLLS = 3 -- a pending apply that never lands is forgotten after this many polls
-- OT3-1027 (s492 on 88b3e8a1): EVERY NETWORK APPLY'S NOTE IS AN ECHO, NOT ONLY THE LAST ONE'S.
-- enableWatch holds one value per ref, so two applies of opposite values before the first one's
-- note was claimed broke the mute: takeref:'s hop resent the cavern's frame ("ghosts disabled",
-- built before MoonAndStar's Enable) and, 10 ms later, OT3-993's re-send of A's own six enable
-- facts. The frame's disable landed and left its notes; the re-send's applyEnabled(true) set the
-- watch to `on` before they were claimed; the six `off` notes read as A's own script-less
-- 'disable' (sent, captured over A's enable facts), keepScriptValue took them for a script's
-- value, and the re-send's enable landing was undone as "stale" (A never saw Peakstar). Each
-- apply that will change the ref is queued here in order (deferred actions land in order, and
-- World::enable leaves a note only on a change); a note matching a queued apply is its echo and
-- consumes it and every earlier one. An apply never landed (a ref out of any cell) is dropped
-- after ECHO_FRAMES frames, so it cannot mute a later script toggle.
local enableEchoes = {} -- obj.id -> { { want =, frame = }, ... } oldest first
local ECHO_FRAMES = 10
local ECHO_MAX = 8
local function noteEcho(obj, want)
    local q = enableEchoes[obj.id]
    local last = q and q[#q]
    local state
    if last then state = last.want else
        local ok, en = pcall(function() return obj.enabled end)
        if ok and type(en) == 'boolean' then state = en end
    end
    if state == want then return end -- lands as a no-op: World::enable leaves no note
    if not q then q = {}; enableEchoes[obj.id] = q end
    q[#q + 1] = { want = want, frame = frameNo }
    if #q > ECHO_MAX then table.remove(q, 1) end
end
-- true when `on` is a queued network apply's note: it and the applies before it are consumed.
local function takeEcho(obj, on)
    local q = enableEchoes[obj.id]
    if not q then return false end
    while q[1] and frameNo - q[1].frame > ECHO_FRAMES do table.remove(q, 1) end
    local hit = nil
    for i, e in ipairs(q) do if e.want == on then hit = i; break end end
    if hit then for _ = 1, hit do table.remove(q, 1) end end
    if #q == 0 then enableEchoes[obj.id] = nil end
    return hit ~= nil
end
-- Every network enable/disable goes through here: the mute first, then the (deferred) apply.
-- OT3-1580: obj.id -> true once a network apply set the ref this session (undoPreRestoreToggle).
local netApplied = {}
-- Finding 1531: never the copy in a pack. A thing taken from the world keeps that place's number (inWorld), so word about the
-- place found it: switched off in the pack, it was invisible once laid down.
local function applyEnabled(obj, want)
    local okP, parent = pcall(function() return obj.parentContainer end)
    if okP and parent ~= nil then return end
    netApplied[obj.id] = true
    noteEcho(obj, want) -- OT3-1027: before the watch moves (it reads the last queued value)
    enableWatch[obj.id] = want
    enablePending[obj.id] = { want = want, polls = 0 }
    poll.stamps = {} -- the poll counts it until it lands
    pcall(function() obj.enabled = want end)
end
-- OT3-1063 finding 812: A REF OF ANOTHER CHARACTER'S WORLD, HELD AGAINST OUR OWN SCRIPTS. A party
-- follower sees the leader's world, a guest the host's, and some 320 scripts show or hide their own
-- object from OUR journal and globals on every frame (Raven Rock's houses, the strongholds, the
-- Ghostfence): each undid what the server had shown and was corrected again, without end. The server
-- names such a ref with `own`, how it stands in our own world. While it is held the engine leaves it alone
-- (mwmp/viewhold.hpp): our scripts read and change `own`, and a change is reported as `held`.
-- obj.id -> { obj =, cellKey = }. Kept over a lost link, like the engine's own list: the next cell
-- state says what is still held.
local heldRefs = {}
local function holdView(obj, own, cellKey)
    heldRefs[obj.id] = { obj = obj, cellKey = cellKey }
    mp.holdView(obj, own == true)
end
-- Ends it. The value our own scripts left, nil when it was not held.
local function releaseView(obj)
    if not heldRefs[obj.id] then return nil end
    heldRefs[obj.id] = nil
    return mp.releaseView(obj)
end
-- OT3-1580 (s1555 on 4af9ae17, both tries): A PRE-RESTORE TOGGLE THAT IS NOT REPORTED MUST NOT
-- STAY ON THIS ENGINE EITHER. A relogged browser boots into its arrival cell and runs that cell's
-- scripts on default locals before the Welcome: Therdon2Script read therdon.change 0 and Disabled
-- Therdon2. avatars.lua no longer reports it (8113dcc5d), but the engine still held him disabled,
-- and nothing put him back: A's disable-then-enable had cancelled out on the server (no fact, the
-- content default), so the cell state lists him neither disabled nor enabled, and the restored
-- doonce 1 keeps the script from enabling him. The engine goes back to the value it had before
-- the toggle (a fresh engine's content default), muted like a network apply; the cell state then
-- sets the ref as the character's world has it. A ref a network apply already set is left alone.
function objects.undoPreRestoreToggle(obj, want)
    if not obj or type(want) ~= 'boolean' then return false end
    local okV, valid = pcall(function() return obj:isValid() end)
    if not (okV and valid) or netApplied[obj.id] then return false end
    local ok, en = pcall(function() return obj.enabled end)
    if not ok or en == want then return false end
    applyEnabled(obj, want)
    return true
end
-- OT3-855 (s492): A SCRIPT'S TOGGLE OVERTAKES A NETWORK APPLY STILL IN FLIGHT. A cell state
-- resent on a re-entry (takeref:'s hop to the ring) queued "ghosts disabled" -- the server's
-- view, older than what was about to happen -- and in the same frame MoonAndStar Enabled the six
-- ghosts. The Lua handler runs after the frame's scripts, so the engine order was: script
-- Enable (reported, captured as A's fact), then the queued disable landing a frame later. Its
-- note read as a NEW change (the watch already said "on") and went out as A's own 'disable', 20
-- ms after the enables, and the server overwrote A's ghosts with it: A never saw Peakstar.
-- A client script's note against a pending apply now marks the script's value as the one to
-- keep; the stale apply landing within KEEP_FRAMES is not reported, and the script's value is
-- put back (a network apply, muted). Clients only: the peer's copies are the server's to drop.
local KEEP_FRAMES = 3
local function keepScriptValue(obj, on)
    local pend = enablePending[obj.id]
    if pend and pend.want ~= on and not mp.isSystem() then
        pend.keep, pend.keptAt = on, frameNo
    end
end
-- The stale apply has landed (`on` is its value) over a kept script value: undo it. true = handled.
local function staleApplyLanded(obj, on)
    local pend = enablePending[obj.id]
    if not (pend and pend.keep ~= nil and on == pend.want and on ~= pend.keep) then return false end
    enablePending[obj.id] = nil
    if frameNo - (pend.keptAt or frameNo) > KEEP_FRAMES then return false end
    print(string.format('[mp] stale network %s of %s landed after its script set it %s: kept the script\'s',
        on and 'enable' or 'disable', tostring(obj.id), pend.keep and 'on' or 'off'))
    applyEnabled(obj, pend.keep)
    return true
end
-- OT3-723: THE CHARACTER'S VIEW OF THE REFS A SCRIPT CAN ENABLE (server/src/phase/viewmirror.ts).
-- refKey -> cellKey: refs this session's engine holds OFF because the server's PhaseView said so.
local viewOff = {}
local viewQueue = {} -- { cellKey=, refs={ refKey -> bool } }, applied a few cells per frame
local viewMuting = {} -- obj.id -> true: our own apply's script note, not worth a log line
local viewStats = { full = 0, deltas = 0, cells = 0, off = 0, on = 0, members = 0 }
local VIEW_CELLS_PER_TICK = 4
-- Same poll, for locks a SCRIPT sets (a quest unlocking a door, a trap re-locking a chest):
-- lockWatch only watches for 4 s after an activation, and a Lock with nobody touching the
-- object was never seen. obj.id -> lock level (false = unlocked); doubles as the echo mute.
local scriptLockWatch = {}
local lockCauser = {} -- obj.id -> by, from the last scripted Lock / Unlock note on it
-- OT3-1063 finding 148: the lock as it stood just BEFORE an activation (an I.Activation handler,
-- which runs ahead of the standard action that turns a key). obj.id -> level (false = unlocked).
local preActivateLock = {}
-- OT3-366: the same poll for TRAPS. A probe disarms one and an activation springs one (the engine
-- clears the trap either way); each engine kept its own, so a disarmed trap was armed again after
-- a relog and for everyone else. obj.id -> trap spell id (false = none); doubles as the echo mute.
local trapWatch = {}
-- Same poll, on the PEER only, for doors its NPCs open: a guard walking through a door
-- relays nothing (only the activating player does), so the puppet hit a shut door and
-- snapped through (#289). obj.id -> open (boolean); doubles as the echo mute.
local doorStateWatch = {}
local containerWatch = {} -- obj.id -> {obj=, last={id->n}, nextPoll=, until_=}
local containerData = {} -- refKey -> {items={id->n}, seq=number} (server truth mirror)
-- OT3-272: what of our world's quest deltas this page's own copy of a ref with no server row holds: obj.id -> { obj, cell, n = {record
-- id -> laid, by the server's word or by our own engine's AddItem}, mine = {of that, what the server has not said back yet} }; true once
-- anything else has moved something there (its contents are not ours to correct any more). It goes with the page and not
-- with the line (objects.reset): after a reconnect the things are still where they were laid, and were laid there twice (finding 2282).
local invLaid = {}
local lastMirror = 0

-- ---------------------------------------------------------------- addressing helpers

local function netKey(netId)
    return 'n:' .. string.format('%.0f', netId) -- LSER numbers are doubles; never "n:1.0"
end

local function refKeyOfObj(obj)
    local netId = objIdToNet[obj.id]
    if netId then return netKey(netId) end
    return 'o:' .. obj.id -- local-only key (content objects; stable per session)
end

-- Wire address for an object, or nil if it is a client-local dynamic object that has no
-- netId yet (must not travel).
-- A PLAYER ACTION THAT GOES NOWHERE SHOULD NOT DO IT QUIETLY.
--
-- The outbound paths below all have guards that return without sending: no address for the
-- object, a chargen cell, no cell key. Every one of them is a real case, but the player still
-- swung, opened or took something, and until now the game said nothing and the server logged
-- nothing because it was never told. That is precisely how "plants are empty" looked from both
-- ends: the container emptied locally and the server had no idea a container had been touched.
--
-- Throttled per (what, why) so a guard that trips every frame cannot flood the log, and mirrored
-- into testSet so a scenario can assert on it.
local dropOutAt = {}
local DROP_OUT_EVERY = 5
local function dropOut(what, why, detail)
    local key = what .. '/' .. why
    local now = core.getRealTime()
    if dropOutAt[key] and now - dropOutAt[key] < DROP_OUT_EVERY then return end
    dropOutAt[key] = now
    pcall(function() mp.set('lastDropOut', key) end)
    print(string.format('[mp] OUTBOUND DROPPED: %s why=%s%s', what, why,
        detail and (' ' .. tostring(detail)) or ''))
end

local function addrOf(obj)
    local netId = objIdToNet[obj.id]
    if netId then return { net = netId } end
    if obj.contentFile then return { ref = obj } end
    return nil
end

-- OT3-987: a net object this client did not place, on a client (the peer may toggle any). Its
-- enable state is the placer's or the peer's: an ObjectEnabled from here is refused by the server
-- (object.not_owner), so it is not sent at all.
local function othersNet(obj)
    if mp.isSystem() then return false end
    return objIdToNet[obj.id] ~= nil and not ownNet[obj.id]
end

-- The teleport cell for a placement the server names: ITS cell, not ours. The peer holds many
-- cells from one parked dummy, and a client that just took a door still gets the old cell's
-- late updates; with our own cell, those items landed in the wrong room at the right coords.
local function cellArgFor(cellKey)
    if type(cellKey) == 'string' and cellKey ~= '' then
        return cellKey:match('^%-?%d+,%-?%d+$') and '' or cellKey
    end
    local player = deps.playerFn()
    return (player and player.cell and not player.cell.isExterior) and player.cell.name or ''
end

local function resolveBody(data)
    if data.net then return netToObj[data.net] end
    if data.ref then
        -- LSER 'o' deserialized back into a GObject by the engine serializer.
        local ok, valid = pcall(function() return data.ref:isValid() end)
        if ok and valid then return data.ref end
    end
    return nil
end

-- WorldCellState maps are keyed by refKey strings: "c:<index>:<contentFile>" | "n:<netId>".
local function resolveRefKey(key)
    local netId = key:match('^n:(%d+)$')
    if netId then return netToObj[tonumber(netId)] end
    local index, cf = key:match('^c:(%d+):(%d+)$')
    if index then
        local contentName = core.contentFiles.list[tonumber(cf) + 1]
        if not contentName then return nil end
        local ok, obj = pcall(function()
            return world.getObjectByFormId(core.getFormId(contentName, tonumber(index)))
        end)
        if ok then return obj end
    end
    return nil
end

-- A CARRIED ITEM IS NOT THE WORLD OBJECT IT WAS. A single picked-up item keeps the form id of
-- the world reference it came from, so a cell state's refKey for that pickup resolves to the
-- copy in the player's pack. Deleting or moving it there took the item out of the inventory
-- on the next cell entry once the 5 s pickup guard had lapsed, and the next declaration saved
-- the loss -- an equipped weapon was simply gone (prod 2026-10-29/30, iron shardaxe, twice).
-- The cell state only ever describes objects lying in the world.
local function inWorld(obj)
    local ok, parent = pcall(function() return obj.parentContainer end)
    return not (ok and parent ~= nil)
end

-- OT3-271: A CONTENT REF THAT, FOR THIS CHARACTER, STANDS IN ANOTHER CELL (a quest moved it:
-- server/src/phase/relocate.ts). The engine resolves a content ref only while its HOME cell's
-- store is loaded; a global script's cell:getAll loads it (and registers its refs), so the ref
-- is found wherever the player is, then moved with the engine's own cross-cell teleport. The
-- client's ONE object for that NPC moves and keeps its identity (dialogue, quest scripts).
-- refKey -> the cell it was relocated to this session (a home-cell `disabled` for it is then
-- about a cell it is no longer in, and is not applied to it where it stands now).
local relocated = {}
objects.relocatedFrom = {} -- finding 773: refKey -> its home cell

local function loadCellStore(cellKey)
    if type(cellKey) ~= 'string' then return end
    pcall(function()
        local x, y = cellKey:match('^(%-?%d+),(%-?%d+)$')
        local cell
        if x then cell = world.getExteriorCell(tonumber(x), tonumber(y)) else cell = world.getCellByName(cellKey) end
        if cell then cell:getAll() end
    end)
end

local function resolveRelocated(refKey, fromCellKey)
    local obj = resolveRefKey(refKey)
    if obj and obj:isValid() then return obj end
    loadCellStore(fromCellKey)
    obj = resolveRefKey(refKey)
    if obj and obj:isValid() then return obj end
    return nil
end

-- Moves the client's own object for `refKey` (home cell `from`) to `cellKey` at the pose, and
-- shows it (a home-cell state may have hidden it before the relocation was known).
local function relocate(refKey, from, cellKey, m)
    if type(refKey) ~= 'string' or type(cellKey) ~= 'string' or type(m) ~= 'table'
        or type(m.x) ~= 'number' or type(m.y) ~= 'number' or type(m.z) ~= 'number' then return false end
    local obj = resolveRelocated(refKey, from)
    if not obj or not inWorld(obj) then return false end
    relocated[refKey], objects.relocatedFrom[refKey] = cellKey, from
    applyEnabled(obj, true)
    retry.teleport(obj, cellArgFor(cellKey), util.vector3(m.x, m.y, m.z), nil,
        { rotation = util.transform.rotateZ(m.rotZ or 0) })
    return true
end
objects.relocate = relocate
-- Finding 1460: a body a cell state held off at home is in our world after all: its copy walks in (actors.lua).
function objects.showBody(obj) applyEnabled(obj, true) end
-- Finding 2157: told to switch on, and not on yet: the engine does it after this frame's events (actors.standsHere).
function objects.comesOn(obj) return enablePending[obj.id] ~= nil and enablePending[obj.id].want == true end

-- Finding 773: IT STANDS AT HOME AGAIN. The world we see changed (we left the party whose leader's quest had
-- brought it here, or lost the leader) or a quest took the move back. The object went back to its place only at
-- the next session: until then it was missing at home. Not a companion's: that one walks with the stream.
function objects.takeHome(refKey, from)
    if type(refKey) ~= 'string' or not deps.homeFromQuestFn then return false end
    local obj = resolveRelocated(refKey, from or objects.relocatedFrom[refKey])
    if not obj or not inWorld(obj) or deps.homeFromQuestFn(obj) == false then return false end
    relocated[refKey], objects.relocatedFrom[refKey] = nil, nil
    applyEnabled(obj, true)
    return true
end
-- What a cell state says of the refs we have moved: its home cell does not hide it any more (it is there), or the
-- cell it was brought to does not name it (it is not here).
function objects.settleRelocated(data)
    local hidden, back = {}, {}
    for _, refKey in ipairs(type(data.disabled) == 'table' and data.disabled or {}) do hidden[refKey] = true end
    local foreign = type(data.foreign) == 'table' and data.foreign or {}
    for refKey, at in pairs(relocated) do
        local from = objects.relocatedFrom[refKey]
        if from ~= nil and from ~= at then
            if from == data.cellKey and not hidden[refKey] then back[#back + 1] = refKey
            elseif at == data.cellKey and not foreign[refKey] then
                local obj = resolveRefKey(refKey)
                if obj and obj:isValid() and obj.cell and shared.cellKeyOf(obj.cell) == at then applyEnabled(obj, false) end
            end
        end
    end
    for _, refKey in ipairs(back) do objects.takeHome(refKey) end
end

-- OT3-1063 (finding 048): A SHARED ACTOR AWAY FROM ITS HOME CELL (actors.lua atContentHome). The
-- cell state of the cell it stands in names it in `visitors` (refKey -> {from = home, x, y, z,
-- rotZ}), its home's in `away` (refKey -> {cell, x, y, z, rotZ}). A copy this engine still has at
-- home, unmoved, is carried there (its home store loaded first, as for a relocation); any other
-- copy is the holder's (its live crossings). A quest relocation of this character's own
-- (`relocated`, OT3-271) is theirs and wins. Peer and clients alike.
local function carryIfHome(refKey, from, toCellKey, m, why)
    if relocated[refKey] ~= nil or type(m) ~= 'table' or type(toCellKey) ~= 'string'
        or type(m.x) ~= 'number' or type(m.y) ~= 'number' or type(m.z) ~= 'number' then return false end
    local obj = resolveRelocated(refKey, from)
    if not (obj and inWorld(obj) and types.Actor.objectIsInstance(obj)) then return false end
    if not (deps.atContentHomeFn and deps.atContentHomeFn(obj)) then return false end
    if shared.cellKeyOf(obj.cell) == string.lower(toCellKey) then return false end
    return deps.carryAwayFn(obj, toCellKey, m, why) and true or false
end
function objects.applyVisitor(refKey, cellKey, m)
    return carryIfHome(refKey, type(m) == 'table' and m.from or nil, cellKey, m, 'visitor')
end
function objects.applyAway(refKey, homeCellKey, m)
    return carryIfHome(refKey, homeCellKey, type(m) == 'table' and m.cell or nil, m, 'away')
end
-- OT3-1063 (finding 049): a cell state names every shared actor away from home that touches this
-- cell (`visitors`, `away`); a copy this engine has away that it does not name, nor relocated for this
-- character, is home again (actors.homeUnlessFiled). Returns how many were sent home.
function objects.homeUnlessFiled(data)
    if type(data) ~= 'table' or type(data.cellKey) ~= 'string' or not deps.homeUnlessFiledFn then
        if not objects.homeSkipSaid then -- OT3-1378: said once
            objects.homeSkipSaid = true
            print('[mp] home check: not run (state ' .. tostring(type(data) == 'table' and data.cellKey or data)
                .. ', homeUnlessFiledFn ' .. tostring(deps.homeUnlessFiledFn ~= nil) .. ')')
        end
        return 0
    end
    local filed = {}
    local function note(refKey)
        local obj = type(refKey) == 'string' and resolveRefKey(refKey) or nil
        if obj then pcall(function() filed[obj.id] = true end) end
    end
    for refKey in pairs(type(data.visitors) == 'table' and data.visitors or {}) do note(refKey) end
    for refKey in pairs(type(data.away) == 'table' and data.away or {}) do note(refKey) end
    for refKey in pairs(relocated) do note(refKey) end
    -- Finding 1471: a body we made, in the cell where it fell: its home says where it is. Not taken home with those who stand again.
    for refKey in pairs(type(data.elsewhere) == 'table' and data.elsewhere or {}) do note(refKey) end
    return deps.homeUnlessFiledFn(data.cellKey, filed)
end

local function cellKeyOfObj(obj)
    local cell = obj.cell
    if not cell then return deps.ownCellKeyFn() end
    return shared.cellKeyOf(cell)
end

-- Chargen sanctuary: the tutorial cells are LOCAL-ONLY. The prison ship and census office
-- are driven by the chargen mwscripts (the release papers appearing on the desk, the doors,
-- the boat), and the account's persisted world state must never replay over them — the first
-- character taking the papers would otherwise delete them for every later character in the
-- same world ("the papers never appear"). Nothing in these cells is reported out either: a
-- tutorial prop has no business in shared world state.
local isChargenCell = shared.isChargenCell
-- OT3-779: what may leave a chargen cell anyway. Seyda Neen's evidence chest (stolen_goods,
-- c:414037:0) stands in the Census and Excise Office, so every arrest there filed its goods into a
-- chargen cell and the report was dropped: the goods vanished (s654). A confiscation is not
-- tutorial play, and the server takes it only into a content-file evidence chest (OT3-574).
local CHARGEN_OK = { Confiscated = true }
objects.CHARGEN_OK = CHARGEN_OK

-- OT3-1063 (finding 019): AND GETTING THE GOODS BACK. Filed (OT3-779), the goods sat in the thief's
-- own view of that chest on the server, but breaking in could never reach them: the hand unlock,
-- the open and the take were all dropped as chargen play, so the server never served the view and
-- never heard the take. Within the session the engine's own copy still held them (an unreported
-- take, the view kept them too); from the next session on the chest opened empty, forever. Seyda
-- Neen is where most first arrests happen. The evidence chest (record stolen_goods, the one the
-- engine files into, World::confiscateStolenItems) takes its open, its takes and puts and its hand
-- unlock; nothing else in a chargen cell is reported, and a script's lock change on it stays local.
local function isEvidenceChest(obj)
    local ok, rid = pcall(function() return obj.recordId end)
    return ok and type(rid) == 'string' and rid:lower() == 'stolen_goods'
end
objects.isEvidenceChest = isEvidenceChest

-- May this event about `obj` leave a chargen cell? (pure: event name, object, body)
function objects.chargenMayLeave(eventName, obj, extra)
    if CHARGEN_OK[eventName] then return true end
    if not isEvidenceChest(obj) then return false end
    if eventName == 'ContainerOpen' or eventName == 'ContainerOpRequest' then return true end
    return eventName == 'ObjectLock' and type(extra) == 'table' and extra.hand == true and extra.lockLevel == nil
end

-- OT3-1063 finding 2240: AFTER CREATION NOTHING STAYS IN A CHARGEN ROOM. The room is this page's own, so what a finished
-- character puts into a chest there would be in no record: gone from the pack, and from the chest at the next login. True
-- for such a container (the evidence chest is the server's): what is put in comes straight back (objects.giveBack).
function objects.keepsNothing(obj)
    return deps.creationOverFn ~= nil and deps.creationOverFn() == true and isChargenCell(cellKeyOfObj(obj)) and not isEvidenceChest(obj)
end

local function sendAddressed(eventName, obj, extra)
    local addr = addrOf(obj)
    if not addr then
        dropOut(eventName, 'unaddressable', guard.rid(obj))
        return false
    end
    extra = extra or {}
    for k, v in pairs(addr) do extra[k] = v end
    extra.cellKey = extra.cellKey or cellKeyOfObj(obj)
    if isChargenCell(extra.cellKey) and not objects.chargenMayLeave(eventName, obj, extra) then
        dropOut(eventName, 'chargen-cell', tostring(extra.cellKey))
        return false
    end
    if ONE_SHOT[eventName] then outbox.send(eventName, extra) else mp.sendEvent(eventName, extra) end
    return true
end

local function isOwnEcho(data)
    return data.byId ~= nil and data.byId == deps.ownIdFn()
end

-- ---------------------------------------------------------------- container helpers

-- WHERE A LOOTABLE OBJECT KEEPS ITS ITEMS. A chest keeps them in Container.content; a CORPSE
-- keeps them in Actor.inventory, and a corpse is not a Container instance -- which is why
-- looting a body was never reported to the server at all. Every client held its own copy of the
-- dead NPC's inventory, so two players looting the same corpse each received the full loot and
-- nothing anywhere noticed. On a server-authoritative design that is item duplication on every
-- fight a party wins.
--
-- LIVE actors are deliberately excluded: activating one opens dialogue, not a container, and
-- pickpocketing is its own mechanic with its own rules. Death is the line.
-- allowLive is an explicit opt-in used ONLY by the barter path. Activating a live actor opens
-- dialogue, not a container, so the activation path must never pass it -- but a merchant's
-- stock IS a shared container while the barter window is open, and it is the same refKey the
-- server already transacts on. Without this, two players could each buy the same unique item
-- from the same trader and each sell into a purse that never emptied.
local function lootStore(obj, allowLive)
    if not (obj and obj:isValid()) then return nil end
    if types.Container.objectIsInstance(obj) then return types.Container.content(obj) end
    if types.Actor.objectIsInstance(obj) then
        if allowLive then return types.Actor.inventory(obj) end
        local ok, dead = pcall(function() return types.Actor.isDead(obj) end)
        if ok and dead then return types.Actor.inventory(obj) end
    end
    return nil
end

local function isLootable(obj)
    return lootStore(obj) ~= nil
end
objects.isLootable = isLootable -- OT3-592: the chest:open test hook adopts only a lootable body
-- Finding 2102: is somebody reading this pack now (a theft, a trade)? What changes in it is then told as theirs.
function objects.packWatched(obj) return containerWatch[obj.id] ~= nil or containerOpenPending[obj.id] ~= nil end

-- OT3-972: `statesOut`, when given, gets each record's units by state (recordId -> stateKey ->
-- { n, st }: reconcile.countState), so a diff can say WHICH stack moved, not only how many.
local function snapshotContainer(obj, allowLive, statesOut)
    local store = lootStore(obj, allowLive)
    if not store then return nil end
    local counts = {}
    local ok = pcall(function()
        for _, item in ipairs(store:getAll()) do
            counts[item.recordId] = (counts[item.recordId] or 0) + item.count
            if statesOut then
                local byState = statesOut[item.recordId]
                if not byState then byState = {}; statesOut[item.recordId] = byState end
                reconcile.countState(byState, reconcile.readState(item, types.Item.itemData), item.count)
            end
        end
    end)
    if not ok then return nil end
    return counts
end

-- WIRE FORM. A player-made record (potion, enchanted item) travels as the server's recordNetId,
-- exactly as the drop path does (requestSpawn toNet / MP_ObjectPlace toLocal); content ids pass
-- through. Before this a friend saw your potion as THEIR own local `Generated:` id, and restock
-- re-added the bogus id forever.
local function countsToItems(counts)
    local items = {}
    local ids = {}
    for id in pairs(counts) do ids[#ids + 1] = id end
    table.sort(ids)
    for _, id in ipairs(ids) do
        if counts[id] > 0 then items[#items + 1] = { id = worldmp.toNet(id), n = counts[id] } end
    end
    return items
end

local function itemsToCounts(items)
    local counts = {}
    for _, entry in ipairs(items or {}) do
        -- OT3-278: `n` is optional on the wire (setContainerContents reads `entry.n or 1`): a
        -- missing one threw on the arithmetic and dropped the whole ContainerState.
        if type(entry) == 'table' and entry.id ~= nil then
            counts[entry.id] = (counts[entry.id] or 0) + (tonumber(entry.n) or 1)
        end
    end
    return counts
end

-- Force a real local container to the given contents (server truth). Global-context
-- inventory surgery: remove everything, recreate. Coarse but deterministic.
local function setContainerContents(obj, items)
    -- allowLive: reaching here means the SERVER holds canonical state for this refKey, which
    -- is itself the authorisation. Refusing a live actor here would leave a merchant's stock
    -- permanently out of step with the server that is arbitrating it.
    local content = lootStore(obj, true)
    if not content then return end
    if invLaid[obj.id] then invLaid[obj.id] = true end
    -- OT3-1063 (finding 159): RESOLVED BEFORE THE SERVER'S LIST IS WRITTEN. A container fresh from
    -- a cell load holds its fixed items unresolved (fillNonRandom); the first resolve() -- the
    -- Container window's, the Barter window's for a merchant's crate (objects.ownedSources), the
    -- seed read's -- sets every count to 0 and fills the record's list again
    -- (ContainerStore::resolve). The row a WorldCellState wrote on entry was wiped by it: Arrille's
    -- crate offered the iron tanto bought from it again after a relog (s1553 on 4af9ae17), and a
    -- chest looted in an earlier session showed its loot back until the open's own ContainerState
    -- corrected it. Resolved first, the reconcile below is the last word. A no-op on a resolved
    -- store; an actor's inventory is not touched.
    if types.Container.objectIsInstance(obj) then
        pcall(function() content:resolve() end)
    end
    -- On a LIVE actor this store is the whole inventory, EQUIPPED ITEMS INCLUDED, and the
    -- rewrite below destroys and recreates every object in it. Without this, applying a
    -- merchant's canonical stock stripped that merchant naked on every other client: the
    -- armour came back as a fresh unequipped copy. Slots are remembered by recordId rather
    -- than by object because the objects themselves do not survive the rewrite --
    -- setEquipment accepts a recordId and searches the store, which is exactly what is left.
    local equipped = nil
    if types.Actor.objectIsInstance(obj) then
        local oke, eq = pcall(function() return types.Actor.getEquipment(obj) end)
        if oke and eq then
            equipped = {}
            for slot, item in pairs(eq) do
                local okr, rid = pcall(function() return item.recordId end)
                if okr and rid then equipped[slot] = rid end
            end
        end
    end
    -- RECONCILE, NOT REWRITE. This used to remove everything and create the list afresh --
    -- and a second canonical state in the same frame (a ContainerState and a WorldCellState on
    -- cell entry, a resync) found the store empty, since the first rewrite's creates land at the
    -- end of the frame, removed nothing and created the whole list again: the container
    -- doubled. reconcile.lua brings the store to the list counting what is in flight, and a
    -- pass that is not finished runs again next frame (objects.tick).
    pcall(function()
        local list = {}
        for _, entry in ipairs(items or {}) do
            list[#list + 1] = { id = worldmp.toLocal(entry.id), n = entry.n or 1 }
        end
        local r = reconcile.reconcileInventory({
            inventory = content, items = list, key = 'c:' .. tostring(obj.id), shed = true,
            createObject = function(rid, n) return world.createObject(rid, n) end,
        })
        -- `again`: this call is the tick's next pass of the same list, not a new word from the server.
        local before = containerRedo[obj.id]
        local pass = (before and before.again) and before.pass + 1 or 1
        local settled = not r.pending
        if not settled and pass >= REWRITE_PASSES then
            settled = true
            print('[mp] container rewrite of ' .. guard.rid(obj) .. ' did not settle in ' .. guard.int(pass)
                .. ' passes; left as it is')
        end
        if not settled then containerRedo[obj.id] = { obj = obj, items = items, gen = reconcile.generation(), pass = pass }
        else
            containerRedo[obj.id] = nil
            -- OT3-972: THE ROW'S STATES, ONCE THE COUNTS HAVE LANDED. The objects the reconcile
            -- created are fresh; the server's row says which of them hold a soul, wear or charge
            -- (entry.st), so a stored filled gem shows filled in the window, not only once taken.
            -- Idempotent (a stack already holding a wanted state is that stack); a pass still
            -- landing is redone next frame, items and states together.
            for _, entry in ipairs(items or {}) do
                if type(entry) == 'table' and entry.id ~= nil and type(entry.st) == 'table' then
                    reconcile.applyContainerStates(content, worldmp.toLocal(entry.id), entry.st, types.Item.itemData, 'c:' .. tostring(obj.id))
                end
            end
        end
    end)
    -- DEFERRED, not inline. createObject+moveInto lands a frame or more later, so calling
    -- setEquipment here finds an empty store and fails silently -- identity.lua hit exactly
    -- this and says so. Retried from the tick until the replacements actually exist.
    if equipped and next(equipped) then
        local due = equipPending[obj.id] -- finding 2293: a second pass of the same list keeps what they are to be dressed in
        equipPending[obj.id] = { obj = obj, slots = equipped, until_ = core.getRealTime() + EQUIP_RESTORE_WINDOW, gifts = due and due.gifts }
    end
    -- Never re-diff a network apply as a local op -- and never against a HALF-APPLIED one.
    -- item:remove() empties the store now, but createObject+moveInto lands on the next
    -- delayed-actions pass, so a snapshot taken here is empty (chest) or the pre-canonical
    -- stock (a live actor, where the non-live read returned nil and the old baseline stood).
    -- Either way the next poll reported the difference as OUR put/take: loot doubled on every
    -- second opener, and a friend's purchase deleted a matching item from our own pack. The
    -- baseline is taken on the next poll instead, from the store as it really is.
    local watch = containerWatch[obj.id]
    if watch then
        watch.last = nil; watch.lastSt = nil; watch.rebase = true; watch.nextPoll = core.getRealTime() + CONTAINER_POLL
        -- ...and WHAT the store will hold once it has: a put made between this apply and the
        -- rebase poll used to be swallowed into the new baseline -- the item left the player's
        -- pack and never reached the server's chest (s175).
        local expect = {}
        for _, entry in ipairs(items or {}) do
            local id = type(entry) == 'table' and entry.id ~= nil and worldmp.toLocal(entry.id) or nil
            if id ~= nil then expect[id] = (expect[id] or 0) + (tonumber(entry.n) or 1) end -- OT3-278: as itemsToCounts
        end
        watch.expect, watch.expectFrame = expect, frameNo + EXPECT_FRAMES
    end
end

-- Finding 905: THE ENGINE DRESSES AN NPC who is given armour or clothes, or whose worn piece is taken
-- (InventoryStore::add / remove), but not for Lua's moveInto and remove. On the sim peer, whose body fights
-- and is the one everybody sees, a mercenary carried the cuirass he was given in his bag. Players' copies
-- follow the peer (ActorEquip). A merchant is left as they are: what is sold to them stays for sale.
-- Asked before the change; returns what to do after it.
function objects.dressAfter(obj, itemId, dn)
    if not mp.isSystem() or not mp.dressActor then return nil end
    local ok, due = pcall(function()
        if not types.NPC.objectIsInstance(obj) or types.Actor.isDead(obj) then return false end
        if not (types.Armor.records[itemId] or types.Clothing.records[itemId]) then return false end
        if types.NPC.record(obj).servicesOffered.Barter then return false end
        if dn > 0 then return true end
        for _, item in pairs(types.Actor.getEquipment(obj)) do
            if item.recordId == itemId then return true end
        end
        return false
    end)
    return ok and due and function() pcall(mp.dressActor, obj) end or nil
end

local function applyContainerDelta(obj, itemId, dn, st)
    local content = lootStore(obj, true)
    if not content then return end
    if invLaid[obj.id] then invLaid[obj.id] = true end
    -- OT3-1063 (finding 160): RESOLVED BEFORE THE DELTA, like setContainerContents (finding 159).
    -- A Lua remove or moveInto out of an UNRESOLVED store (a chest nobody here has opened, every
    -- chest on the peer) zeroes the item, then its delayed removal runs ContainerStore::remove
    -- with resolve = true: resolve() zeroes every ref and refills the record's list, so the item
    -- is back. A friend's take never left this copy of the chest. Resolved first, the delta sticks.
    if types.Container.objectIsInstance(obj) then
        pcall(function() content:resolve() end)
    end
    itemId = worldmp.toLocal(itemId)
    -- OT3-975: the delta's stateful stacks (st): a filled gem sold in by another player lands
    -- filled here, and a take removes the stack that was bought (reconcile.applyDelta).
    local dress = objects.dressAfter and objects.dressAfter(obj, itemId, dn)
    pcall(reconcile.applyDelta, content, itemId, dn, st, types.Item.itemData,
        function(rid, n) return world.createObject(rid, n) end)
    if dress then dress() end
    local watch = containerWatch[obj.id]
    if watch then
        -- The expected store is the old baseline plus this delta; with no baseline there is
        -- nothing to expect, and the plain rebase stands.
        local expect = nil
        if watch.last then
            expect = {}
            for id, n in pairs(watch.last) do expect[id] = n end
            expect[itemId] = math.max(0, (expect[itemId] or 0) + dn)
            if expect[itemId] == 0 then expect[itemId] = nil end
        elseif watch.expect then
            expect = watch.expect -- a delta on top of an apply still landing
            expect[itemId] = math.max(0, (expect[itemId] or 0) + dn)
            if expect[itemId] == 0 then expect[itemId] = nil end
        end
        watch.last = nil; watch.lastSt = nil; watch.rebase = true; watch.nextPoll = core.getRealTime() + CONTAINER_POLL
        watch.expect, watch.expectFrame = expect, expect and frameNo + EXPECT_FRAMES or nil
    end
end

local function sameCounts(a, b)
    for id, n in pairs(a) do if (b[id] or 0) ~= n then return false end end
    for id, n in pairs(b) do if (a[id] or 0) ~= n then return false end end
    return true
end

-- Diff a watched container against its last snapshot and report every change. Extracted so the
-- expiry path can run it too: the watch window closing does not mean nothing happened inside it.
-- What our own pack holds, by record. A take is the container going down AND the pack going up;
-- a put the other way round. A container that changed while the pack did not was changed by
-- someone else -- the server's canonical copy replacing this engine's own roll of a corpse --
-- and reporting that as our take credited loot nobody held (prod 2026-10-15: the crab meat the
-- holder's mudcrab never had, credited, then taken away again; s913).
local MATCH_WINDOW_S = 1.5 -- how long one side of a pack<->container move may wait for the other
local function packSnapshot()
    local counts = {}
    local player = deps.playerFn and deps.playerFn()
    if not player then return counts end
    pcall(function()
        for _, item in ipairs(types.Actor.inventory(player):getAll()) do
            counts[item.recordId] = (counts[item.recordId] or 0) + item.count
        end
    end)
    return counts
end
-- `final`: the watch ends with this diff (the barter window closed, a chest's window expired).
-- OT3-617: a rebase still inside its expect frames used to return here with nothing reported, and
-- the watch was then dropped: a purchase made right after the server's ContainerState (a reopen)
-- or a friend's ContainerUpdate, with the window closed inside EXPECT_FRAMES, was never sent. The
-- server's stock kept the item and the buyer kept its copy too (s442: the shop's only Dwemer coin
-- in both packs). A final diff takes the expected store as the baseline at once: a removal applies
-- at once, and a create still landing shows as a container drop with no pack change, which is
-- never reported (a take needs the pack's half).
local function diffContainer(obj, watch, final)
    local pack = packSnapshot()
    -- OT3-972: the store's units by state too, against watch.lastSt (the reading watch.last came
    -- from; nil when watch.last is an expectation, not a reading): a put or take names its stacks.
    local currentSt = {}
    local current = snapshotContainer(obj, watch.live, currentSt)
    if not current then
        -- OT3-784: AN UNREADABLE STORE DOES NOT SWALLOW A TAKE. The container can go unreadable
        -- under an open window (a corpse hidden or replaced, its store gone: s712, "OUTBOUND
        -- DROPPED: ContainerOpRequest why=contents-unreadable" on A's takes from Dandras). Our
        -- pack is still readable: a rise of a record the last reading of this store held is that
        -- take, so it is reported and the server judges it (a refusal undoes it here, as any
        -- refused take). Before, it was never sent: never refused, never undone, never recorded,
        -- and the item could sit in our pack while the server's container still held it. A put
        -- cannot be told from a drop or a drink without the store, so it is still only said.
        local base = watch.last or watch.expect
        if base then
            local prevPack = watch.pack or pack
            local acc = watch.acc or {}
            local nextBase = {}
            for id, n in pairs(base) do nextBase[id] = n end
            for recId, had in pairs(base) do
                local a = acc[recId]
                local rise = math.max(0, (pack[recId] or 0) - (prevPack[recId] or 0)) + (a and (a.pu - math.min(a.pu, a.cd)) or 0)
                local took = math.min(rise, had)
                if took > 0 then
                    objects.sendContainerOp(obj, 'take', recId, took, watch)
                    nextBase[recId] = had - took > 0 and had - took or nil
                end
                acc[recId] = nil
            end
            watch.acc = acc
            watch.last, watch.rebase, watch.expect, watch.expectFrame = nextBase, nil, nil, nil
            watch.lastSt = nil -- OT3-972: a base, not a reading
            watch.pack = pack
        end
        dropOut('ContainerOpRequest', 'contents-unreadable', guard.rid(obj))
        return
    end
    -- OT3-529: A REBASE IS THE CONTAINER'S, NEVER THE PACK'S. A network apply rewrites the store,
    -- not our pack, so only the store's baseline is retaken. Retaking the pack too swallowed a
    -- put whose source side had already left the pack when the rebase poll ran (a put lands
    -- in two frames: the pack at once, the store at the end of the frame): the store's +1 then
    -- came with no pack change and was dropped as "not ours" -- A's item vanished into A's
    -- copy of the corpse and never reached the server (s198, a put right after ContainerView).
    -- A pack change in the window that is not a put stays a lone pack change and expires.
    if watch.rebase or watch.last == nil then
        if watch.expect then
            if sameCounts(current, watch.expect) then
                -- The apply has landed and nothing else happened: this is the baseline. The
                -- CONTAINER's: the pack keeps its old baseline (OT3-529 above).
                watch.rebase, watch.expect, watch.expectFrame = nil, nil, nil
                watch.last, watch.lastSt = current, currentSt
                watch.pack = watch.pack or pack
                return
            elseif frameNo < watch.expectFrame and not final then
                return -- still landing; look again next poll
            end
            -- Landed frames ago and the store still differs: the difference is the player's.
            -- Diff against what was applied, below, instead of absorbing it.
            watch.last = watch.expect
            watch.lastSt = nil -- OT3-972: an expectation, not a reading
            watch.rebase, watch.expect, watch.expectFrame = nil, nil, nil
        else
            -- The first read after a network apply: the store as it really is, now that the
            -- deferred rewrite has landed. Nothing to report.
            watch.rebase = nil
            watch.last, watch.lastSt = current, currentSt
            watch.pack = watch.pack or pack
            return
        end
    end
    -- MATCHED ACROSS POLLS, NOT WITHIN ONE. A move between pack and container lands in two
    -- frames: the source side changes at once, the destination at the end of the frame
    -- (reconcile.lua's engine rule). A poll between the two saw the container change with no
    -- pack change and threw a real put away (s31, first failure in 30 builds), or a real take.
    -- So both sides accumulate per record and are matched as they land; what is still
    -- unmatched after MATCH_WINDOW_S was not ours (a canonical correction) and is only said.
    local prevPack = watch.pack or pack
    local now = core.getRealTime()
    local acc = watch.acc or {}
    watch.acc = acc
    -- OT3-767: RISES AND FALLS KEPT APART. One net count per side let a pack change that is not
    -- this container's cancel the half of a move that is: an item picked up (or given) and put in
    -- the chest within MATCH_WINDOW_S netted the pack to 0, the store's +1 found no pack fall,
    -- and a real put into a rented-room stash was dropped as "not ours" (s690, sweep of
    -- 58613fc9: the give 1.3 s before the put). A take is a store fall against a pack rise, a put
    -- a store rise against a pack fall; whatever is left over expires as before.
    local function add(recId, dc, dp)
        if dc == 0 and dp == 0 then return end
        local a = acc[recId] or { cu = 0, cd = 0, pu = 0, pd = 0, since = now }
        if dc > 0 then a.cu = a.cu + dc else a.cd = a.cd - dc end
        if dp > 0 then a.pu = a.pu + dp else a.pd = a.pd - dp end
        acc[recId] = a
    end
    local recs = {}
    for recId in pairs(current) do recs[recId] = true end
    for recId in pairs(watch.last) do recs[recId] = true end
    for recId in pairs(pack) do recs[recId] = true end
    for recId in pairs(prevPack) do recs[recId] = true end
    for recId in pairs(recs) do
        local dc = (current[recId] or 0) - (watch.last[recId] or 0)
        add(recId, dc, (pack[recId] or 0) - (prevPack[recId] or 0))
        -- OT3-972: which states the store's rise (or fall) of this record was, while both readings
        -- are real ones; a fall goes to sd (a take's stacks), a rise to su (a put's).
        local a = acc[recId]
        if dc ~= 0 and a and watch.lastSt then
            local pool = dc > 0 and 'su' or 'sd'
            a[pool] = a[pool] or {}
            reconcile.addStateMoves(a[pool], watch.lastSt[recId], currentSt[recId], dc > 0)
        end
    end
    for recId, a in pairs(acc) do
        local took = math.min(a.cd, a.pu)
        if took > 0 then
            -- OT3-972: the stacks it took, when the readings say what all of them were.
            objects.sendContainerOp(obj, 'take', recId, took, watch, nil, reconcile.drawStacks(a.sd, took)) -- OT3-617: its barter's, even once let go
            a.cd, a.pu = a.cd - took, a.pu - took
        end
        local put = math.min(a.cu, a.pd)
        if put > 0 then
            objects.sendContainerOp(obj, 'put', recId, put, watch, nil, reconcile.drawStacks(a.su, put))
            a.cu, a.pd = a.cu - put, a.pd - put
        end
        -- OT3-886: A CHEST IN USE STAYS WATCHED. The window was 15 s from the open, however busy:
        -- s782 put 20 kinds in one by one, and on a loaded machine the 18th went in at 16 s, after
        -- the watch had let go. Those puts were never sent; the server's chest never held them,
        -- the declaration took them off the record, and the Take All's take of them was refused
        -- ('gone') and undone: three honest stacks gone from pack, chest and record. Each move
        -- this watch reports now keeps it another CONTAINER_WATCH_SECONDS.
        if (took > 0 or put > 0) and watch.until_ and watch.until_ < now + CONTAINER_WATCH_SECONDS then
            watch.until_ = now + CONTAINER_WATCH_SECONDS
        end
        if a.cu == 0 and a.cd == 0 and a.pu == 0 and a.pd == 0 then acc[recId] = nil
        elseif now - a.since > MATCH_WINDOW_S then
            if a.cu ~= 0 or a.cd ~= 0 then
                print(string.format('[mp] loot: %s %s x %s changed with no matching change in our pack -- not ours, not reported',
                    guard.rid(obj), guard.int(a.cu - a.cd), tostring(recId))) -- OT3-278: %d threw on a non-integer under 5.4
            end
            acc[recId] = nil -- a lone pack change (a potion drunk, a pickup) is not this container's business
        end
    end
    watch.last, watch.lastSt = current, currentSt
    watch.pack = pack
    if watch.give then objects.giveBack(obj, watch) end -- finding 2240
end

-- Finding 2240: the puts of this diff go back into the pack, the very stacks that went in, as a refused put does.
function objects.giveBack(obj, watch)
    local gives, player, store = watch.give, deps.playerFn(), lootStore(obj, true)
    watch.give = nil
    if not (player and store) then return end
    local expect, back = {}, 0
    for id, n in pairs(watch.last or {}) do expect[id] = n end
    for _, g in ipairs(gives) do
        pcall(function()
            local mine = {}
            for _, item in ipairs(store:getAll()) do if item.recordId == g.id then mine[#mine + 1] = item end end
            for _, pick in ipairs(reconcile.pickNamed(mine, g.stacks or { { n = g.n } }, types.Item.itemData)) do
                local piece = pick.n < pick.item.count and pick.item:split(pick.n) or pick.item
                piece:moveInto(types.Actor.inventory(player))
                expect[g.id] = (expect[g.id] or 0) - pick.n
                if expect[g.id] <= 0 then expect[g.id] = nil end
                watch.pack[g.id] = (watch.pack[g.id] or 0) + pick.n -- its baseline too, or the return reads as a take
                back = back + pick.n
            end
        end)
    end
    if back == 0 then return end
    watch.last, watch.lastSt, watch.rebase, watch.nextPoll = nil, nil, true, core.getRealTime() + CONTAINER_POLL
    watch.expect, watch.expectFrame = expect, frameNo + EXPECT_FRAMES
    if deps.noticeFn then deps.noticeFn(l10n.msg('cl.container.put_failed')) end
end

local function trackContainerData(key, items, seq)
    containerData[key] = { items = itemsToCounts(items), seq = seq or 0 }
end

-- ---------------------------------------------------------------- local signals

-- PICKING UP A WORLD ITEM IS A REQUEST, NOT AN ANNOUNCEMENT.
--
-- This used to let the engine move the item into the inventory natively and relay an
-- ObjectDelete afterwards -- which the server accepts idempotently. Two players activating the
-- same item therefore BOTH kept it: the second delete was a silent no-op on a tombstone, but
-- both clients had already taken it locally. A duplication race in the most ordinary
-- interaction in the game. Containers never worked like that (ContainerOpRequest asks and the
-- losing racer is told 'gone'); this is the same shape for loose items.
--
-- Registered through I.Activation (objects.init): a handler that returns false cancels the
-- native activation (files/data/scripts/omw/activationhandlers.lua), exactly as quests.lua does
-- for NPC dialogue locks. On the server's ok the REAL ActionTake runs via
-- world._runStandardActivationAction, so theft detection (itemTaken) and everything else on that
-- path still happens; on 'gone' nothing does, and the relayed ObjectDelete removes the item.
-- OT3-314: the take names WHAT is picked up (record id, net form, and the stack's count) so the
-- server's item-source attributor can credit exactly that, instead of a wildcard that explains
-- one increase of any id. Advisory: the server arbitrates the take by the ref alone, as before.
function objects.takeBody(object, opId, ck, addr)
    local body = { opId = opId, cellKey = ck }
    for k, v in pairs(addr) do body[k] = v end
    if type(object.recordId) == 'string' and object.recordId ~= '' then
        body.itemId = worldmp.toNet(object.recordId)
        local okc, c = pcall(function() return object.count end)
        if okc and type(c) == 'number' and c >= 1 then body.n = math.floor(c) end
    end
    return body
end

local function onItemActivate(object, actor)
    if not deps.ownIdFn() then return nil end -- not Joined: native, as in singleplayer
    local player = deps.playerFn()
    if not player or actor.id ~= player.id then return nil end
    if not types.Item.isCarriable(object) then return nil end
    -- Finding 2413: a werewolf picks nothing up (Class::defaultItemActivate refuses, with its own line and growl). Asked for
    -- first, the thing was written down as taken, or gone for everybody if somebody had dropped it, and was in no pack.
    local okW, wolf = pcall(function() return types.NPC.isWerewolf(player) end)
    if okW and wolf == true then return nil end
    local ck = cellKeyOfObj(object)
    if isChargenCell(ck) then return nil end -- tutorial cells are local-only, by design
    local addr = addrOf(object)
    -- Finding 074: OUR OWN DROP, NOT NAMED YET. A drop is placed at once and named by the
    -- server's ObjectSpawnAck a round trip later; picked up again in between, nothing could name
    -- it, the take ran natively unreported, and the server's placement stood: the item was back
    -- in the world for everyone (and for us on the next load) while we held it too. The take
    -- waits for the name: held here, and a click a moment later asks for it by its net id.
    if not addr and objects.isUnackedDrop(object) then return false end
    if not addr then
        -- Nothing on the wire can name this object, so there is nothing to ask about. Native,
        -- and unreported -- the same outcome the old announce path had for it.
        return nil
    end
    -- OT3-600: ACTIVATING A BOOK READS IT; IT IS NOT A TAKE. Book::activate is ActionRead: the
    -- book or scroll window opens, and the item moves only if the player presses the window's
    -- Take (a native ActionTake that no Lua handler sees). Asking the server here made READING a
    -- take: a content book was recorded taken for the character and gone on the next cell load
    -- though it never reached the pack, and a dropped (net) book vanished for everyone. So the
    -- read runs natively, and objects.pollBookReads asks for the take once the book has left
    -- the world into our pack.
    local okB, isBook = pcall(function() return types.Book ~= nil and types.Book.objectIsInstance(object) end)
    if okB and isBook then
        bookReads[object.id] = { obj = object, ck = ck, addr = addr, rec = object.recordId,
            before = packSnapshot()[object.recordId] or 0, at = core.getRealTime(), owner = objects.ownerOf(object) }
        return nil
    end
    -- Finding 912: a second click while the answer is on its way. Asked again, the server says "gone"
    -- (this character took it a moment ago) and the player read "Someone got there first".
    for _, op in pairs(pendingTakes) do
        if op.obj and op.obj.id == object.id then return false end
    end
    opCounter = opCounter + 1
    pendingTakes[opCounter] = { obj = object, at = core.getRealTime() }
    local body = objects.takeBody(object, opCounter, ck, addr)
    mp.sendEvent('ObjectTakeRequest', body)
    return false -- hold the native take until the server answers
end

-- Finding 1301: whose goods the engine marks a take from `obj` as (MechanicsManager::itemTaken): a
-- living actor's own, else the owner or the faction of the container or loose item. Nil: nobody's.
function objects.ownerOf(obj)
    local ok, owner = pcall(function()
        if types.Actor.objectIsInstance(obj) then
            return not types.Actor.isDead(obj) and { id = obj.recordId } or nil
        end
        if obj.owner.recordId then return { id = obj.owner.recordId } end
        return obj.owner.factionId and { id = obj.owner.factionId, faction = true } or nil
    end)
    return ok and owner or nil
end

-- Finding 1301: `n` copies the server refused have left the pack again: their stolen marks go too.
function objects.unmarkStolen(player, rec, n, owner)
    if not (owner and player) or n < 1 then return end
    pcall(function()
        player:sendEvent('MP_StolenUndo', { item = rec, n = n, owner = owner.id, faction = owner.faction })
    end)
end

-- OT3-600: the half of a book read that ends in its window's Take. The book is gone from the
-- world (deleted: count 0, or no longer valid) and our pack holds more of it than when it was
-- opened: that was our take, already made natively, so the server is asked now. A refusal
-- removes the copy again (MP_ObjectTakeResult). Gone with no gain in the pack: someone else
-- took it, or a script removed it, and there is nothing of ours to report.
-- Finding 2002: what the game has moved into the pack before the server is asked (`native`) is said until it is heard, like a chest's take:
-- said once into a dead line, it was in the pack and still in the world. A click asks first and moves nothing: that one is asked once.
-- And the pack is looked at in this frame, not up to a quarter of a second later: a page closed in between had taken it out of the world and
-- into no pack (what 2002 had left).
local function askNativeTake(body)
    local op = body.net and pendingTakes[body.opId]
    if op then op.net = body.net objects.unnamedTakes[body.net] = true end -- finding 3850: taken on a dead line, the room's list still has it
    outbox.send('ObjectTakeRequest', body)
    local player = deps.playerFn and deps.playerFn()
    if player then pcall(function() player:sendEvent('MP_BodyNow', {}) end) end
end

function objects.pollBookReads(now)
    for id, r in pairs(bookReads) do
        -- Finding 140: a Take that does not stack (no copy of the book in the pack yet) is not a
        -- deletion. ActionTake -> ContainerStore::add copies the LiveCellRef WITH its RefNum and
        -- registerPtr points the Lua object at the copy in our pack: the watched object stays
        -- valid at count 1, now with a parentContainer. Only a Take onto a held copy (stacked)
        -- leaves the world ref behind at count 0. Either way the book has left the world.
        local box = false
        local okC, c = pcall(function()
            if not r.obj:isValid() then return 0 end
            if r.obj.parentContainer ~= nil then return 0 end
            -- Finding 2351: the treasury's sealed scrolls are picked up by a box of their own: the script puts a new one into
            -- the pack and hides this. Somebody's drop never left the world by that, and lay there for everybody again.
            if r.addr.net and r.obj.enabled == false and (packSnapshot()[r.rec] or 0) > r.before then box = true return 0 end
            return r.obj.count or 0
        end)
        if not okC or c == 0 then
            bookReads[id] = nil
            local gained = (packSnapshot()[r.rec] or 0) - r.before
            if gained > 0 then
                if box then objects.noScriptGift(r.rec, gained) end
                opCounter = opCounter + 1
                pendingTakes[opCounter] = { obj = r.obj, at = now, taken = { rec = r.rec, n = gained, owner = r.owner } }
                local body = { opId = opCounter, cellKey = r.ck, native = true } -- finding 915: in the pack already
                for k, v in pairs(r.addr) do body[k] = v end
                body.itemId = worldmp.toNet(r.rec)
                body.n = math.floor(gained)
                askNativeTake(body) -- finding 2002
            end
        elseif objects.reading == id or objects.reading == true then
            r.at = now -- finding 2665: its window is open, however long
        elseif now - r.at > BOOK_READ_WATCH_S then
            bookReads[id] = nil -- read and put down, long ago
        end
    end
end

-- Finding 060: A WORLD ITEM PICKED UP WITH A WINDOW OPEN. A click on a loose item in the world
-- with the inventory or a container window open is the engine's own pickup
-- (InventoryWindow::pickUpObject): no activation at all reaches onItemActivate, so nothing asked
-- the server, and the take was never recorded -- the item came back for this
-- character on the next load, a dropped one stayed for everybody, and the gain read unexplained
-- (live: Tarhiel's journal, picked up beside his corpse with its loot window open). The engine
-- notes each such take (mp.takeWindowPickups, puppets.hpp WindowPickup); it is asked for here,
-- after the fact, exactly as a book window's Take is (pollBookReads): a refusal takes the copy
-- back out of the pack (an item still on the cursor too: DragAndDrop::onFrame ends a drag whose
-- item count fell to 0). Nil-guarded: an engine baked before the hook has no takeWindowPickups.
function objects.pollWindowPickups(now)
    if not mp.takeWindowPickups or not deps.ownIdFn() then return end
    local okT, picks = pcall(mp.takeWindowPickups)
    if not okT or type(picks) ~= 'table' then return end
    for _, pk in ipairs(picks) do
        local obj = pk.ref
        if obj and type(pk.recordId) == 'string' and pk.recordId ~= '' and not isChargenCell(pk.cellKey) then
            bookReads[obj.id] = nil -- a book read earlier and picked up now: asked for once, here
            local netId = objIdToNet[obj.id]
            local addr = netId and { net = netId } or (pk.content and { ref = obj }) or nil
            if not addr and objects.isUnackedDrop(obj) then
                -- Finding 074: our own drop, not named yet: asked for once the ack names it.
                unackedTakes[obj.id] = { obj = obj, ck = pk.cellKey, rec = pk.recordId,
                    n = math.max(1, math.floor(tonumber(pk.count) or 1)), at = now }
                local said = objects.unheardDrop(obj)
                if said then said.back = unackedTakes[obj.id].n end -- finding 2512 (reconcile.withStoredPack)
            elseif addr then
                local n = math.max(1, math.floor(tonumber(pk.count) or 1))
                opCounter = opCounter + 1
                pendingTakes[opCounter] = { obj = obj, at = now, taken = { rec = pk.recordId, n = n,
                    owner = pk.owner and { id = pk.owner, faction = pk.ownerFaction or nil } } }
                local body = { opId = opCounter, cellKey = pk.cellKey, native = true } -- finding 915
                for k, v in pairs(addr) do body[k] = v end
                body.itemId = worldmp.toNet(pk.recordId)
                body.n = n
                askNativeTake(body) -- finding 2002
            end
        end
    end
end

-- Finding 074: is this object a drop of ours the server has not named yet (ObjectSpawnAck)?
function objects.isUnackedDrop(obj)
    if not obj then return false end
    for _, o in pairs(pendingSpawns) do
        if o == obj or o.id == obj.id then return true end
    end
    return false
end

-- Finding 2512: this drop's request, while it waits in the outbox.
function objects.unheardDrop(obj)
    for tempId, o in pairs(pendingSpawns) do
        if o == obj or o.id == obj.id then return outbox.pendingBy('ObjectSpawnRequest', 'tempId')[tempId] end
    end
end

-- Finding 074: a native take of an unnamed drop of ours, asked for once the ack names it. One
-- the server refused to place (ObjectSpawnRefused) or never answered is our pack's already: the
-- placement never stood, so there is nothing to ask.
-- Finding 3850: right behind the name comes the word that it lies there, for everybody in the room, and after a reconnect the room's
-- list may name it too. It is in the pack by then: a second one was put on the floor, which nobody else saw. That word is
-- kept until the take is answered, and acted on only when it is refused. netId -> true, or the word.
objects.unnamedTakes = {}
local function askUnackedTake(u, netId)
    opCounter = opCounter + 1
    pendingTakes[opCounter] = { obj = u.obj, at = core.getRealTime(), taken = { rec = u.rec, n = u.n }, net = netId }
    objects.unnamedTakes[netId] = true
    outbox.send('ObjectTakeRequest', { opId = opCounter, cellKey = u.ck, net = netId, native = true, -- findings 915, 2002
        itemId = worldmp.toNet(u.rec), n = u.n })
end

function objects.pollUnackedTakes(now)
    for id, u in pairs(unackedTakes) do
        local netId = objIdToNet[id]
        if netId then
            unackedTakes[id] = nil
            netToObj[netId] = nil
            objIdToNet[id] = nil
            recentTakes[netId] = now
            askUnackedTake(u, netId)
        elseif not objects.isUnackedDrop(u.obj) then
            unackedTakes[id] = nil
        elseif now - u.at > UNACKED_TAKE_S then
            -- Finding 2512: kept as long as its drop still waits in the outbox.
            if objects.unheardDrop(u.obj) then u.at = now else unackedTakes[id] = nil end
        end
    end
end

-- OT3-1063 finding 148: an I.Activation handler (it runs before the standard action, so before a
-- key turns): the lock as it stands now, for the player's own activations. Never vetoes.
function objects.notePreActivateLock(obj, actor)
    local player = deps and deps.playerFn and deps.playerFn()
    if not (player and actor and actor.id == player.id and obj and obj:isValid()) then return end
    local ok, level = pcall(function()
        return types.Lockable.isLocked(obj) and types.Lockable.getLockLevel(obj) or false
    end)
    if ok then preActivateLock[obj.id] = level end
end

-- GLOBAL onActivate: pickups, doors, locks, containers all start here.
function objects.onActivate(object, actor)
    local player = deps.playerFn()
    if not player or actor.id ~= player.id then return end
    local now = core.getRealTime()

    if types.Item.objectIsInstance(object) and types.Item.isCarriable(object) then
        -- Pickups are a REQUEST now (onItemActivate below, an I.Activation handler that
        -- suppresses the native take). Nothing to announce here: the server relays the
        -- ObjectDelete itself when it grants the take.
        return
    end

    -- OT3-272: a key unlocks inside the activation itself, before this handler, so the watch
    -- below starts from "unlocked" and reports nothing for seconds. The server judges the swing
    -- and the ContainerOpen that follow by the lock it knows, so tell it first. A scripted
    -- unlock (lockCauser) is the poll's to report, with its causer.
    -- OT3-1063 finding 148: and when the cell poll has not read this lock yet (it runs once a
    -- second; a chest opened with its key within a second of the cell loading), the lock as it
    -- stood before the activation says it. Before, that key unlock was never sent: lockWatch
    -- started from "unlocked", the poll's first read took "unlocked" as its baseline, and the
    -- server kept the chest locked for this character (its contents never served, every take
    -- refused as 'locked' and undone).
    local lockBefore = scriptLockWatch[object.id]
    if lockBefore == nil then lockBefore = preActivateLock[object.id] end
    preActivateLock[object.id] = nil
    if types.Lockable.objectIsInstance(object) and lockBefore
        and not lockCauser[object.id] and not types.Lockable.isLocked(object) then
        poll.know(scriptLockWatch, object.id, false)
        sendAddressed('ObjectLock', object, { lockLevel = nil, hand = true }) -- OT3-381: a key opened it: the character's own
    end

    -- OT3-278 (false-positives F1): a LOAD door sends no DoorState, so a trapdoor whose destination
    -- is in the same cell looked like a declared teleport and was snapped back. Say it was used;
    -- the server matches the landing against the retail same-cell door destinations.
    if types.Door.objectIsInstance(object) and types.Door.isTeleport(object) then
        sendAddressed('DoorUsed', object, {})
    end

    if types.Door.objectIsInstance(object) and not types.Door.isTeleport(object) then
        -- Rotating door: the builtin activation handler ran before us, so the swing has
        -- already STARTED -- send the intended state now (#199: waiting ~1-1.5 s for Idle
        -- let the owner walk through while the peer's avatar was stopped by the closed
        -- door and rubber-banded). The settle read below confirms the result once Idle.
        -- (Teleport doors need no sync — each client walks through locally.)
        local pending = { obj = object, at = now + DOOR_READ_DELAY, activatedAt = now }
        local okS, st = pcall(types.Door.getDoorState, object)
        if okS and (st == types.Door.STATE.Opening or st == types.Door.STATE.Closing) then
            pending.sent = st == types.Door.STATE.Opening
            sendAddressed('DoorState', object, { open = pending.sent })
        end
        doorPending[object.id] = pending
    end

    if types.Lockable.objectIsInstance(object) then
        -- Unlock has no event: watch the lock state around the activation window
        -- (lockpick/spell/key resolve within it) and relay the change.
        lockWatch[object.id] = {
            obj = object,
            locked = types.Lockable.isLocked(object),
            until_ = now + LOCK_WATCH_SECONDS,
        }
    end

    -- Chests AND corpses: both are lootable, both must be reported, or the items in them
    -- duplicate across everyone who opens them.
    if isLootable(object) then
        -- Deferred: the contents may not exist yet at this instant (see CONTAINER_OPEN_DELAY).
        -- The pack as it was WHEN the player opened it: a put made before the watch arms
        -- (CONTAINER_OPEN_DELAY later) has already left the pack by then (s31).
        -- OT3-736: and the contents as they were (nil when the engine has not populated them yet):
        -- a take or put made before the watch arms is reported against them (openContainerNow).
        local okc, contentsNow = pcall(snapshotContainer, object)
        containerOpenPending[object.id] = { obj = object, at = now + CONTAINER_OPEN_DELAY, pack = packSnapshot(),
            contents = okc and contentsNow or nil }
    end
end

-- The deferred half of a container open: snapshot the contents once the engine has actually
-- populated them, tell the server, and start watching for takes from that same snapshot.
-- declared before openContainerNow, which reads it (a later `local` left it an undefined global there)
local harvestTaken = {} -- obj.id -> {recordId -> n}: OT3-278, a harvest the deferred open reports as takes

-- OT3-736: WHAT MOVED BEFORE THE WATCH ARMED. The watch's baseline is read CONTAINER_OPEN_DELAY
-- after the open, so a take (or put) inside that gap was already in it: the container side never
-- changed, the pack's rise was "not this container's business", no ContainerOpRequest went out,
-- and the server's row kept the stack while the pack held it too (s431: 25,000 gold out of the
-- player's own chest the moment it opened; the declaration then carried 25,000 nothing explained,
-- and a reopen served the chest's 25,000 again). Matched like diffContainer (the container down by
-- what the pack rose, or up by what it fell), the contents BEFORE those moves are the seed and the
-- baseline, so the first poll reports them. Without a readable snapshot at the open (contents not
-- populated yet) nothing changes. Exposed for the Lua runner.
function objects.preArmContents(snapshot, contentsAtOpen, packAtOpen, packNow)
    if not (snapshot and contentsAtOpen and packAtOpen and packNow) then return snapshot end
    local out = {}
    for id, n in pairs(snapshot) do out[id] = n end
    local ids = {}
    for id in pairs(snapshot) do ids[id] = true end
    for id in pairs(contentsAtOpen) do ids[id] = true end
    local moved = false
    for id in pairs(ids) do
        local dc = (snapshot[id] or 0) - (contentsAtOpen[id] or 0)
        local dp = (packNow[id] or 0) - (packAtOpen[id] or 0)
        if dc < 0 and dp > 0 then out[id] = (out[id] or 0) + math.min(-dc, dp); moved = true
        elseif dc > 0 and dp < 0 then out[id] = (out[id] or 0) - math.min(dc, -dp); moved = true end
        if out[id] == 0 then out[id] = nil end
    end
    return out, moved -- moved: something went between the pack and the container before the arm
end

local function openContainerNow(object, now, live, packAtOpen, pick, contentsAtOpen, goldAtOpen, byScript)
    if not (object and object:isValid()) then return end
    local snapSt = {} -- OT3-972: the open's reading by state (the watch's first lastSt)
    local snapshot = snapshotContainer(object, live, snapSt)
    local movedBeforeArm = false
    if contentsAtOpen then snapshot, movedBeforeArm = objects.preArmContents(snapshot, contentsAtOpen, packAtOpen, packAtOpen and packSnapshot()) end
    -- A merchant's purse rides the open alongside its stock: same object, same refKey, and it
    -- becomes canonical on the same first-opener rule.
    local gold = nil
    if live and types.Actor.objectIsInstance(object) then
        local okg, g = pcall(function() return types.Actor.getBarterGold(object) end)
        if okg and type(g) == 'number' then gold = g end
        -- OT3-760: a trade made before the watch armed moved the purse too: its baseline is the
        -- purse at the open, or the close's purse op misses that sale (or purchase).
        if movedBeforeArm and type(goldAtOpen) == 'number' then gold = goldAtOpen end
    end
    -- OT3-126: which of the merchant's entries RESTOCK (negative count in the record). The server
    -- cannot read the ESM; without this list it can only restock the purse, never the stock.
    -- Nil on an engine without the binding: the server then keeps gold-only behaviour.
    local restocking = nil
    if live and gold ~= nil then
        local okr, ids = pcall(function() return object.type.record(object).restockingItems end)
        if okr and ids then
            restocking = {}
            for _, id in ipairs(ids) do restocking[#restocking + 1] = worldmp.toNet(id) end
        end
    end
    -- WAS THE WATCH ARMED, AND IF NOT WHY. s31 fails with the item provably moved out of the
    -- player's inventory and into the chest, no ContainerOpRequest on the wire, and no dropOut
    -- refusal either -- so the request is never PRODUCED. The watch armed here is what produces
    -- it, and both of its preconditions can fail without a word: an unreadable snapshot, or a
    -- ContainerOpen that could not be addressed. One line separates them.
    -- RETRY ONCE THE OBJECT IS ADDRESSABLE. This used to be one-shot: if ContainerOpen could not
    -- be addressed at this instant it returned, armed nothing, and never tried again -- so an
    -- object opened moments after being spawned had no watch, and every put into it moved the
    -- item with NO ContainerOpRequest and NO refusal. Silently invisible, which is how s31
    -- failed intermittently: the item always moved, and whether anyone noticed was a race
    -- against net registration.
    --
    -- Rescheduling rather than arming regardless: the watch's baseline snapshot is only
    -- meaningful once the server can be told about it, and an armed watch on an unaddressable
    -- object would diff into requests that go nowhere.
    -- OT3-278: a harvest in the activation itself is reported as the plant before it, then takes.
    local harvested = harvestTaken[object.id]
    harvestTaken[object.id] = nil
    local sent = snapshot
    if harvested and snapshot then
        sent = {}
        for id, n in pairs(snapshot) do sent[id] = n end
        for id, n in pairs(harvested) do sent[id] = (sent[id] or 0) + n end
    end
    -- OT3-380: a plant tells the server it is one, so a character's picked copy regrows after 30 game days.
    -- A Respawn-flagged container (record flag, types.Container record isRespawning) refills on the
    -- same per-character clock (DECISIONS-V2 OT3-420), so it is reported the same way.
    local isOrganic = false
    pcall(function()
        if not types.Container.objectIsInstance(object) then return end
        local rec = types.Container.record(object)
        isOrganic = rec.isOrganic == true or rec.isRespawning == true
    end)
    -- Finding 908: `script`: a script changed it, wherever the player stands, so the open is no reach.
    local armed = snapshot and sendAddressed('ContainerOpen', object, { script = byScript,
        contents = countsToItems(sent), gold = gold, restocking = restocking, organic = isOrganic or nil })
    local keepsNothing = snapshot and not armed and not pick and not (live and objects.tradingWith(object)) and objects.keepsNothing(object) or nil -- finding 2240: watched, never told
    armed = armed or keepsNothing
    if not armed then
        local tries = (openRetries[object.id] or 0) + 1
        if object:isValid() and tries <= CONTAINER_OPEN_RETRIES then
            openRetries[object.id] = tries
            containerOpenPending[object.id] = { obj = object, at = now + CONTAINER_OPEN_DELAY, live = live, pack = packAtOpen, pick = pick, contents = contentsAtOpen, gold = goldAtOpen, script = byScript }
            harvestTaken[object.id] = harvested
        else
            openRetries[object.id] = nil
            -- Give up LOUDLY. The whole failure mode here is silence.
            dropOut('ContainerOpen', 'never-addressable', guard.rid(object))
        end
        return
    end
    openRetries[object.id] = nil
    if armed then
        -- OT3-611: A REOPEN OF A CHEST STILL BEING WATCHED KEEPS THAT WATCH. A new one started from
        -- the store as it is now, so whatever went in or out since the old watch's last poll (up to
        -- CONTAINER_POLL ago) became the baseline: never reported, and the ContainerState answering
        -- this open then rewrote the store without it. A put just before a reopen left the pack,
        -- never reached the server, and was gone from the chest too (s426, the second put). The
        -- old baseline stands, the window is extended, and the next poll says what moved. A barter
        -- or pickpocket window keeps its own rule: it has a close, and a purse to rebase.
        local old = containerWatch[object.id]
        if old and old.obj == object and not live and not old.live and not harvested then
            old.until_ = now + CONTAINER_WATCH_SECONDS
            old.nextPoll = 0
            return
        end
        containerWatch[object.id] = {
            obj = object,
            last = snapshot,
            -- OT3-972: by state, when `last` is this reading (a move before the arm adjusted it).
            lastSt = (not movedBeforeArm) and snapSt or nil,
            -- What a take must show up in (diffContainer), from the open; after a harvest, now:
            -- the harvest is reported below, not by the diff.
            pack = (not harvested and packAtOpen) or packSnapshot(),
            live = live, -- a merchant stays alive while we watch it; a corpse does not
            pick = pick or nil, -- OT3-386: a pickpocket's Container window, not a Barter
            keepsNothing = keepsNothing, -- finding 2240
            gold = gold, -- baseline to diff the purse against when the window closes
            -- Poll on the NEXT tick, not a quarter second from now. A harvest can resolve and the
            -- object can go away inside that gap, and the take is then unreportable.
            nextPoll = 0,
            -- A chest has no close signal, so its watch expires. A service window HAS one
            -- (onBarterClose ends every live watch), so a live watch never expires: sharing the
            -- chest's 15 s meant a longer trade stopped syncing -- stock dupes, the gold delta
            -- never sent, training paid into a per-client purse. The tick's invalid-object
            -- branch still ends a live watch whose merchant went away.
            until_ = live and math.huge or (now + CONTAINER_WATCH_SECONDS),
        }
        for id, n in pairs(harvested or {}) do objects.sendContainerOp(object, 'take', id, n) end
        return
    end
    -- SELF-SILENCING DIAGNOSTIC. Reaching here means the container was activated but NO watch
    -- was registered, so nothing this player takes from it will ever be reported: the take is
    -- invisible to the server and the item's fate is decided by whatever trues the cell up next.
    --
    -- Three ways to get here, and this says WHICH, because they need different fixes: no
    -- snapshot (Container.content did not read), not addressable (no netId and no contentFile),
    -- or a chargen cell (deliberate, local-only).
    local why
    if not snapshot then
        why = 'no snapshot (Container.content unreadable)'
    elseif not addrOf(object) then
        why = 'not addressable (no netId, no contentFile)'
    elseif isChargenCell(cellKeyOfObj(object)) then
        why = 'chargen cell (local-only by design)'
    else
        why = 'sendAddressed refused'
    end
    print(string.format('[mp] CONTAINER NOT WATCHED: %s cell=%s why=%s',
        guard.rid(object), tostring(cellKeyOfObj(object)), why))
end

-- BARTER. A merchant's stock is shared state for exactly as long as the window is open, and it
-- is the same refKey the server already transacts containers on -- so this reuses the whole
-- container path rather than inventing a second one: deferred open, take/put watch, and
-- ContainerOpRequest arbitrated server-side. What it buys is that two players can no longer each
-- buy the SAME unique item from the same trader.
--
-- The deferred read matters here for the same reason it does for a chest: a merchant restocks
-- on open, so reading the instant the window appears can catch the stock before it is refilled
-- and make an empty shop canonical forever.
-- OT3-314: WHAT A BARTER MOVED, said once at the close. The stock watch above reports the
-- merchant's side as takes and puts, but only what it can match against the pack; the server's
-- item-source attributor wants the player's side whole: what came in, what went out, and the
-- player's gold delta, against the merchant ref. One session per conversation: a Training or
-- Travel window opened from the same dialogue keeps the pack the BARTER started from.
local barterSession = nil -- { obj=, barter=bool, pack={recordId->n} }
-- Finding 2240: a thing SOLD in the Census office stays sold: the purse has its price.
function objects.tradingWith(obj) return barterSession ~= nil and barterSession.obj == obj and barterSession.barter == true end
local BARTER_REPORT_MAX = 32 -- entries per side; a bigger trade is reported truncated
function objects.onBarterOpen(merchant, mode)
    if not (merchant and merchant:isValid()) then return end
    local now = core.getRealTime()
    local pack = packSnapshot()
    -- OT3-386: a Container window on a live actor is a PICKPOCKET: its takes are marked so the
    -- server has the peer (which owns the NPC) roll the detection.
    -- OT3-760: the stock and the purse as they were too: a sale or purchase made before the watch
    -- arms (CONTAINER_OPEN_DELAY) is reported against them, as for a chest (OT3-736).
    local okg, goldNow = pcall(function() return types.Actor.getBarterGold(merchant) end)
    local okc, stockNow = pcall(snapshotContainer, merchant, true)
    containerOpenPending[merchant.id] = { obj = merchant, at = now + CONTAINER_OPEN_DELAY, live = true, pack = pack,
        pick = mode == 'Container' or nil, contents = okc and stockNow or nil,
        gold = okg and type(goldNow) == 'number' and goldNow or nil }
    if barterSession and barterSession.obj == merchant then
        barterSession.barter = barterSession.barter or mode == 'Barter'
    else
        barterSession = { obj = merchant, barter = mode == 'Barter', pack = pack }
    end
    if mode == 'Barter' and containerWatch[merchant.id] then containerWatch[merchant.id].keepsNothing = nil end -- finding 2240
    -- OT3-1063 finding 113: what the Barter window also sells, as it stands before any trade.
    if mode == 'Barter' and not barterSession.owned then
        barterSession.owned = objects.ownedSources(merchant)
        barterSession.stock = okc and stockNow or nil
    end
end

-- OT3-1063 finding 113: A MERCHANT SELLS FROM ITS CRATES AND ITS SHELVES TOO. The engine's Barter
-- window offers the merchant's own pack AND every container and loose item the merchant owns in
-- the loaded cells (tradewindow.cpp setPtr: getContainersOwnedBy, getItemsOwnedBy), the
-- vanilla rule. Retail has 13,536 merchant-owned loose items in 222 cells and 2,599 merchant-owned
-- containers with fixed stock (Arrille's shelves, Elegal's barrels). A purchase from them moves
-- the item out of the crate's store or deletes the loose item (ContainerItemModel::removeItem):
-- no activation, no window pickup, no watch on the crate. Nothing reached the server, so the
-- bought item was back on the shelf or in the crate for the buyer at the next load of the cell:
-- buyable (or stealable) again, a duplicate every time. The sources are listed at the open, by
-- owner (the merchant's own cell, where the shop is), and what left them is reported at the close.
function objects.ownedSources(merchant)
    local out = { crates = {}, shelf = {} }
    local okC, cell = pcall(function() return merchant.cell end)
    if not okC or not cell then return out end
    local owner = string.lower(tostring(merchant.recordId or ''))
    if owner == '' then return out end
    pcall(function()
        for _, obj in ipairs(cell:getAll()) do
            local okO, o = pcall(function() return obj ~= merchant and obj.owner and obj.owner.recordId end)
            local okE, en = pcall(function() return obj.enabled end)
            if okO and type(o) == 'string' and string.lower(o) == owner and not (okE and en == false) then
                if types.Container.objectIsInstance(obj) then
                    -- The window resolves the crate's levelled lists; resolved first (OT3-655), the
                    -- reading here is the stock it shows.
                    pcall(function() types.Container.content(obj):resolve() end)
                    local counts = snapshotContainer(obj, false)
                    if counts then out.crates[#out.crates + 1] = { obj = obj, before = counts } end
                elseif types.Item.objectIsInstance(obj) and types.Item.isCarriable(obj)
                    and guard.rid(obj):sub(1, 5) ~= 'gold_' then -- coins are never sold
                    local okN, n = pcall(function() return obj.count end)
                    if okN and type(n) == 'number' and n >= 1 then
                        out.shelf[#out.shelf + 1] = { obj = obj, rec = obj.recordId, n = math.floor(n),
                            ck = cellKeyOfObj(obj), addr = addrOf(obj) }
                    end
                end
            end
        end
    end)
    return out
end

-- (pure) What the trade took from the merchant's crates and shelves. `avail` per record is what
-- the pack gained beyond what the merchant's own pack lost (the engine sells from the merchant's
-- pack first): a crate's fall, then a loose item gone from the world, is a purchase up to that.
-- crates: { {before=, now=} }, shelf: { {rec=, n=, left=} } (left: the count still in the world).
-- Returns { crates = { {i=, id=, n=} }, shelf = { {i=, n=} } }. A loose stack only partly bought
-- (left between 0 and n) cannot be asked for (a take is the whole ref) and is left out.
function objects.ownedTakes(packBefore, packNow, stockBefore, stockNow, crates, shelf)
    local avail = {}
    for id, n in pairs(packNow or {}) do
        local sold = math.max(0, ((stockBefore or {})[id] or 0) - ((stockNow or {})[id] or 0))
        local r = n - ((packBefore or {})[id] or 0) - sold
        if r > 0 then avail[id] = r end
    end
    local out = { crates = {}, shelf = {} }
    for i, c in ipairs(crates or {}) do
        local ids = {}
        for id in pairs(c.before or {}) do ids[#ids + 1] = id end
        table.sort(ids)
        for _, id in ipairs(ids) do
            local n = math.min((c.before[id] or 0) - ((c.now or {})[id] or 0), avail[id] or 0)
            if n > 0 then
                out.crates[#out.crates + 1] = { i = i, id = id, n = n }
                avail[id] = avail[id] - n
            end
        end
    end
    for i, s in ipairs(shelf or {}) do
        if (s.left or 0) <= 0 then
            local n = math.min(s.n or 0, avail[s.rec] or 0)
            if n > 0 then
                out.shelf[#out.shelf + 1] = { i = i, n = n }
                avail[s.rec] = avail[s.rec] - n
            end
        end
    end
    return out
end

-- OT3-1063 finding 139: HOW MANY OF A LOOSE STACK ARE STILL ON THE SHELF. A whole stack bought is
-- not a copy: ItemModel::moveItem hands the world ref itself to the buyer's pack (addNewStack
-- copies the LiveCellRef with its RefNum, and registerPtr points the Lua object at the pack copy).
-- The object listed at the open is then still valid, with its count (1), inside the player's
-- inventory; read as "still on the shelf", the purchase was never reported (proof f694ab05,
-- s1553: '1 crate and 0 shelf'). Only a ref still in the world, outside any container, counts.
function objects.shelfLeft(obj, n)
    local ok, left = pcall(function()
        if not (obj and obj:isValid()) then return 0 end
        if obj.parentContainer ~= nil or obj.cell == nil then return 0 end -- moved into a pack
        return obj.count or 0
    end)
    if ok and type(left) == 'number' then return left end
    return n
end

-- OT3-1063 finding 113: said at the close, before the merchant's watch is let go, so a crate's
-- take settles with this trade's purse (a refused one is refunded, settleBarter). A crate the
-- server has no row for yet is opened first with the stock it held before the trade (the
-- first-opener read, or the holder's seed: the take waits behind it). A loose item is asked for
-- after the fact, as a book window's Take is (OT3-600): a refusal takes the copy back out.
function objects.reportOwnedSources(session, packNow, linkWatch)
    local owned = session and session.owned
    if not owned or (#owned.crates == 0 and #owned.shelf == 0) then return end
    for _, c in ipairs(owned.crates) do c.now = snapshotContainer(c.obj, false) or c.before end
    for _, s in ipairs(owned.shelf) do s.left = objects.shelfLeft(s.obj, s.n) end
    local stockNow = session.obj and session.obj:isValid() and snapshotContainer(session.obj, true) or nil
    local t = objects.ownedTakes(session.pack, packNow, session.stock, stockNow or session.stock, owned.crates, owned.shelf)
    local opened = {}
    for _, tk in ipairs(t.crates) do
        local c = owned.crates[tk.i]
        if not opened[tk.i] then
            opened[tk.i] = true
            sendAddressed('ContainerOpen', c.obj, { contents = countsToItems(c.before) })
        end
        objects.sendContainerOp(c.obj, 'take', tk.id, tk.n, linkWatch)
    end
    for _, tk in ipairs(t.shelf) do
        local s = owned.shelf[tk.i]
        if s.addr and not isChargenCell(s.ck) then
            opCounter = opCounter + 1
            pendingTakes[opCounter] = { obj = s.obj, at = core.getRealTime(), taken = { rec = s.rec, n = tk.n } }
            -- OT3-1063 finding 114: linked to the trade's purse like a crate's take, so a refused
            -- shelf purchase is refunded (settleBarter) and not only taken back out of the pack.
            local linked = linkWatch and linkWatch.live and linkWatch.gold ~= nil
            if linked then
                linkWatch.takes = linkWatch.takes or {}
                linkWatch.takes[#linkWatch.takes + 1] = opCounter
            end
            local body = { opId = opCounter, cellKey = s.ck, itemId = worldmp.toNet(s.rec), n = tk.n, native = true } -- finding 915
            for k, v in pairs(s.addr) do body[k] = v end
            outbox.send('ObjectTakeRequest', body) -- finding 2002
            if linked then objects.barterMove(linkWatch, pendingTakes[opCounter], 'take', s.rec, tk.n, body) end
        end
    end
    if #t.crates + #t.shelf > 0 then
        print('[mp] barter: ' .. #t.crates .. ' crate and ' .. #t.shelf .. ' shelf purchases from ' .. guard.rid(session.obj) .. ' reported')
    end
end

-- The BarterDone body for a pack before/after (pure; objects.onBarterClose sends it).
function objects.barterBody(before, after)
    local got, gave, gold = {}, {}, (after.gold_001 or 0) - (before.gold_001 or 0)
    local ids = {}
    for id in pairs(before) do ids[#ids + 1] = id end
    for id in pairs(after) do if before[id] == nil then ids[#ids + 1] = id end end
    table.sort(ids)
    for _, id in ipairs(ids) do
        if id ~= 'gold_001' then
            local d = (after[id] or 0) - (before[id] or 0)
            if d > 0 and #got < BARTER_REPORT_MAX then got[#got + 1] = { id = worldmp.toNet(id), n = d }
            elseif d < 0 and #gave < BARTER_REPORT_MAX then gave[#gave + 1] = { id = worldmp.toNet(id), n = -d } end
        end
    end
    if #got == 0 and #gave == 0 and gold == 0 then return nil end
    return { got = got, gave = gave, gold = math.floor(gold) }
end

-- THE HOLDER'S CORPSE IS THE LOOT (#297). Corpse contents used to become canonical from
-- whichever client opened it first, i.e. that client's local copy: the potions the peer's
-- NPC drank and the arrows it fired were still in it, the levelled roll was that engine's,
-- and the weapon it fought with was not the one looted. The holder reports the corpse the
-- moment it dies, through the same first-opener path, so every later open is served the
-- holder's copy. No delay: an NPC's inventory is populated at cell load, not on activation.
function objects.onCorpse(obj)
    if not (obj and obj:isValid()) or not isLootable(obj) then return end
    containerOpenPending[obj.id] = { obj = obj, at = core.getRealTime() }
end

-- OT3-72 SCRIPT ITEM OPS ON NPCs / CONTAINERS. An MWScript AddItem / RemoveItem on a non-player
-- ref (a quest NPC handed a key, a chest stocked by a script) moved items with no one told:
-- the engine's containerstore hook (_onItemTransferred, script=true only for those two opcodes)
-- is the signal. Nothing else reports them -- a take/put watch only exists while a PLAYER has the
-- window open.
--
-- OT3-138: the engine lands inventory changes at the end of the frame, so the handler only
-- QUEUES; the flush runs on a later tick, nets add-then-remove in one frame to nothing (no
-- double, no miss), and only then reports. Known server state -> a put/take with the netted
-- delta. Unknown state -> one first-opener read (the snapshot already contains the change, so
-- sending the ops as well would count it twice).
local SCRIPT_OP_DELAY = 0.05
local scriptItemOps = {} -- obj.id -> {obj=, at=, d={recordId->delta}}

-- OT3-314: WHAT OUR OWN ENGINE PUT INTO THE PLAYER'S PACK that the server sees no event for:
-- a script's AddItem on the player (a dialogue result, a quest script). The inventory sync
-- reports the count; this says where it came from (ItemGain), for the server's item-source
-- attributor only. Queued and netted per frame like the NPC ops (an AddItem undone by a
-- RemoveItem in the same frame says nothing). `scriptId` is the running script, from an engine
-- that passes it (a 6th _onItemTransferred argument); nil today.
local packGains = {}  -- recordId -> { d=, why=, script= }
local packCandidates = {} -- recordId -> n: engine-made pack adds this frame, a harvest if a plant lost them
local packGainAt = nil
local scriptGot = {} -- finding 1159: recordId -> { n=, at= }, what scripts put in and no credit has named yet
local ITEM_GAIN_MAX = 16 -- entries per ItemGain (the server's cap)
local uiState = { mode = nil, arg = nil } -- the player's window (player.lua UiModeChanged)
function objects.setUiMode(mode, arg)
    uiState.mode = mode
    uiState.arg = arg
    -- finding 2665: the book whose window is open, by its id (true: a window that does not name it)
    objects.reading = (mode == 'Book' or mode == 'Scroll') and (arg ~= nil and arg.id or true) or nil
end
-- OT3-886: this container's own Container window is the one open now.
local function containerWindowOn(obj)
    if uiState.mode ~= 'Container' or uiState.arg == nil then return false end
    local ok, same = pcall(function() return uiState.arg.id == obj.id end)
    return ok and same == true
end
-- Which script, as OT3-286's causer notes name it: the engine's id when it passes one, else a
-- dialogue result's speaker ("@dialogue:<npc record>") while the Dialogue window is open.
local function gainScript(scriptId)
    if type(scriptId) == 'string' and scriptId ~= '' then return scriptId end
    if uiState.mode == 'Dialogue' and uiState.arg then
        local ok, rid = pcall(function() return uiState.arg.recordId end)
        if ok and type(rid) == 'string' and rid ~= '' then return '@dialogue:' .. rid end
    end
    return nil
end
local SCRIPT_GOT_S = 5
local function notePackChange(recordId, count, added, script, scriptId)
    if mp.isSystem() then return end -- the peer's pack is a dummy's
    local why = nil
    if script == true then why = 'script'
    elseif added and uiState.mode == 'Alchemy' then why = 'alchemy' -- a brew (an existing record id)
    elseif added then
        -- Maybe a harvest: ActionHarvest adds to the pack, then removes from the plant, in one
        -- frame and with no window. Held until the plant's half arrives (notePlantTaken).
        packCandidates[recordId] = (packCandidates[recordId] or 0) + count
        packGainAt = core.getRealTime() + SCRIPT_OP_DELAY
        return
    end
    if not why then return end
    local g = packGains[recordId]
    if not g then
        g = { d = 0 }
        packGains[recordId] = g
    end
    g.d = g.d + (added and count or -count)
    g.why = g.why or why
    if why == 'script' then
        local s, t = scriptGot[recordId], core.getRealTime()
        if not s or t - s.at > SCRIPT_GOT_S then s = { n = 0 } scriptGot[recordId] = s end
        -- (Below 0 only within the frame: a line that takes 100 and gives 200 gave 100, and the rest was still owed to the next gain.)
        s.n = (s.frame == frameNo and s.n or math.max(0, s.n)) + (added and count or -count)
        s.at, s.frame = t, frameNo
    end
    if why == 'script' then g.script = gainScript(scriptId) or g.script end
    packGainAt = core.getRealTime() + SCRIPT_OP_DELAY
end

-- The plant's half of a harvest: an organic container with no open window lost `recordId`
-- (engine-made, not a script) in the frame the pack gained it.
local function notePlantTaken(container, recordId, count)
    local have = packCandidates[recordId]
    if not have or containerWatch[container.id] then return end
    local okc, organic = pcall(function()
        return types.Container.objectIsInstance(container) and types.Container.record(container).isOrganic == true
    end)
    if not (okc and organic) then return end
    local n = math.min(have, count)
    packCandidates[recordId] = have - n > 0 and (have - n) or nil
    local g = packGains[recordId]
    if not g then
        g = { d = 0, why = 'harvest' }
        packGains[recordId] = g
    end
    g.d = g.d + n
    -- OT3-278: AND THE PLANT'S SERVER COPY LOSES IT. A harvest opens no window, so no watch saw
    -- it: the server never heard, the plant regrew on every relog, and since the holder seeds a
    -- first open the canonical (full) plant came straight back. The activation's deferred open
    -- (openContainerNow) reports the plant as it was and then these as takes.
    -- (Whichever runs first, this or the activation's own onActivate: the open is scheduled.)
    containerOpenPending[container.id] = containerOpenPending[container.id]
        or { obj = container, at = core.getRealTime() + CONTAINER_OPEN_DELAY }
    local h = harvestTaken[container.id] or {}
    h[recordId] = (h[recordId] or 0) + n
    harvestTaken[container.id] = h
end

-- Finding 2351: `n` of what a script put into the pack is the thing somebody laid down, picked up by its own box. Told as the
-- script's gift beside the take, the server counted both: gone again before the next look at the pack, one had two at the next login.
function objects.noScriptGift(recordId, n)
    local s = scriptGot[recordId]
    if s then s.n = math.max(0, s.n - n) end
end

-- Finding 1159: of `n` more `recordId` in the pack, how many a script gave (asked once per credit).
function objects.scriptGave(recordId, n)
    objects.pollBookReads(core.getRealTime()) -- finding 2351: that one's take first
    local s = scriptGot[recordId]
    if not s or type(n) ~= 'number' then return 0 end
    scriptGot[recordId] = nil
    if s.n <= 0 or core.getRealTime() - s.at > SCRIPT_GOT_S then return 0 end
    if s.n > n then scriptGot[recordId] = { n = s.n - n, at = s.at } end
    return math.min(s.n, n)
end

function objects.flushPackGains(now)
    if not packGainAt or now < packGainAt then return end
    packGainAt = nil
    packCandidates = {} -- a pack add no plant matched is some other path's (a pickup, a take)
    -- OT3-278: the batch is taken first: one unreadable gain threw before the table was cleared
    -- and every later flush threw on it again (no ItemGain for the rest of the session).
    local gains = packGains
    packGains = {}
    local items, took = {}, {}
    local ids = {}
    for id in pairs(gains) do ids[#ids + 1] = id end
    table.sort(ids)
    for _, id in ipairs(ids) do
        local g = gains[id]
        if g.d > 0 then
            if #items < ITEM_GAIN_MAX then
                items[#items + 1] = { id = worldmp.toNet(id), n = g.d, why = g.why, script = g.script }
            else
                print(string.format('[mp] item gain: %s x %s (%s) over the %d-entry report, not said', guard.int(g.d), id, tostring(g.why), ITEM_GAIN_MAX))
            end
        elseif g.d < 0 and g.why == 'script' and #took < ITEM_GAIN_MAX then
            took[#took + 1] = { id = worldmp.toNet(id), n = -g.d } -- finding 1159: for a page that has to play it back (reconcile.withStoredPack)
        end
    end
    if #items > 0 or #took > 0 then outbox.send('ItemGain', { items = items, took = #took > 0 and took or nil }) end
end

function objects.onItemTransferred(container, recordId, count, added, script, scriptId)
    if not (container and container:isValid()) then return end
    if type(recordId) ~= 'string' or type(count) ~= 'number' or count <= 0 then return end
    local okp, isPlayer = pcall(function() return types.Player.objectIsInstance(container) end)
    -- The player's own pack is reported by identity / inventory sync; OT3-314 says why it grew.
    if okp and isPlayer then return notePackChange(recordId, count, added, script, scriptId) end
    if script ~= true then
        if not added and not mp.isSystem() then notePlantTaken(container, recordId, count) end -- OT3-314
        return
    end
    -- OT3-778: A SCRIPT'S CHANGE TO A WATCHED CONTAINER IS NOT THE PLAYER'S. A chest watch lives
    -- 15 s after any open (a barter watch while its window is open), and its poll saw the store
    -- move with no pack change: "not ours, not reported", while the flush below skipped every
    -- watched container -- so a quest script that stocked or emptied a chest the player had just
    -- opened was never reported (s626: AddItem on the barrel 5.8 s after the loot). The script's
    -- delta goes into the watch's baseline now (or comes off what its poll already counted), and
    -- the flush reports it as the script's own op.
    local watch = containerWatch[container.id]
    if watch and watch.last then
        local a = watch.acc and watch.acc[recordId]
        if a and added and a.cu >= count then a.cu = a.cu - count
        elseif a and not added and a.cd >= count then a.cd = a.cd - count
        else
            local n = (watch.last[recordId] or 0) + (added and count or -count)
            watch.last[recordId] = n ~= 0 and n or nil
        end
    end
    local q = scriptItemOps[container.id]
    if not q then
        q = { obj = container, d = {} }
        scriptItemOps[container.id] = q
    end
    q.at = core.getRealTime() + SCRIPT_OP_DELAY
    q.d[recordId] = (q.d[recordId] or 0) + (added and count or -count)
end

function objects.flushScriptItemOps(now)
    objects.flushPackGains(now) -- OT3-314
    for id, q in pairs(scriptItemOps) do
        if now >= q.at then
            scriptItemOps[id] = nil
            local obj = q.obj
            local okl, store = pcall(lootStore, obj, true)
            if obj and obj:isValid() and okl and store ~= nil
                and not containerOpenPending[id] then -- OT3-778: a watched one too (its baseline took the delta)
                local avatar = false
                if deps.allAvatarsFn then
                    for _, av in ipairs(deps.allAvatarsFn()) do
                        if av.id == id then avatar = true break end
                    end
                end
                if not avatar then
                    if containerData[refKeyOfObj(obj)] then
                        for recId, delta in pairs(q.d) do
                            if delta ~= 0 then
                                -- OT3-585: marked as the script's report, so a refusal of it
                                -- (its claim was not a fact) is never undone on the pack.
                                objects.sendContainerOp(obj, delta > 0 and 'put' or 'take', recId, math.abs(delta), nil, true)
                            end
                        end
                    else
                        containerOpenPending[id] = { obj = obj, at = now, live = true, once = true, script = true }
                    end
                end
            end
        end
    end
end

-- OT3-278: A BARTER'S PURSE DELTA IS SETTLED AGAINST WHAT THE SERVER ACCEPTED. The engine moved
-- the gold and the items at once; the server answers each item op on its own, and a refused one
-- is undone (a bought item leaves the pack again, a sold one comes back). Its price is the
-- trade's own: the delta split over the record values of what moved (exact for a buy-only or
-- sell-only trade, up to rounding; a mixed one: barterSettle).
local BARTER_SETTLE_S = 10
local barterOpen = {} -- watch -> true: closed trades waiting for their ops
local function recordValue(id)
    for _, name in ipairs({ 'Weapon', 'Armor', 'Clothing', 'Potion', 'Ingredient', 'Book', 'Miscellaneous', 'Light', 'Lockpick', 'Probe', 'Apparatus', 'Repair' }) do
        local T = types[name]
        if T and T.record then
            local ok, r = pcall(T.record, id)
            if ok and r then return math.max(0, tonumber(r.value) or 0) end
        end
    end
    return 0
end
-- (pure) The purse delta to send and the player's gold change for a settled trade: `moved` lists
-- every op of the trade { op=, value=, refused= }; `delta` is the merchant's gain, `both` 2 for a creature.
function objects.barterSettle(delta, moved, both)
    local vb, vs = 0, 0
    for _, m in ipairs(moved) do
        if m.op == 'take' then vb = vb + m.value else vs = vs + m.value end
    end
    -- `fb`, `fs`: what the merchant asked and paid per gold of value.
    local fb, fs = 1, 1
    if vs == 0 and vb > 0 then fb = delta / vb
    elseif vb == 0 and vs > 0 then fs = -delta / vs
    elseif vb > 0 then
        -- Finding 1693: BOTH SIDES AT ONCE. What an NPC asks and what they pay for a thing worth 1 come to 1.5 together,
        -- however they like the player (getBarterOffer; the 75% caps of the trade window meet at the same point); a
        -- creature that trades asks and pays 1. So the total tells both. (A haggled total moves them a little.)
        both = both or 1.5
        fb = math.max(both / 2, math.min(both, (delta + both * vs) / (vb + vs)))
        fs = both - fb
    end
    if not (fb > 0) then fb = 1 end -- also NaN
    if not (fs >= 0) then fs = 1 end
    fb, fs = math.min(fb, 10), math.min(fs, 10)
    -- OT3-1063 finding 030: ROUNDED ONCE, for the refused value as a whole. Rounded per item, a
    -- sale refused whole came back a coin short or over: live on release 3c (2026-12-01 11:45:18,
    -- Ra'Virr) a new account's 14-item sale, every put refused (containment), left a purse op of
    -- -1 that the server refused as exceeds_sold and noted against the honest player as a
    -- merchant_gold_refused anomaly. Rounded once, a trade refused whole is undone exactly.
    local refused, kept = 0, false
    for _, m in ipairs(moved) do
        if not m.refused then kept = true
        elseif m.op == 'take' then refused = refused + m.value * fb
        else refused = refused - m.value * fs end
    end
    local player = math.floor(refused + 0.5)
    if #moved > 0 and not kept then player = delta end -- nothing of it stands
    -- One side only: never refund more than the trade paid in, nor claw back more than it paid out.
    if vs == 0 or vb == 0 then
        if delta >= 0 then player = math.min(player, delta) else player = math.max(player, delta) end
    end
    -- The purse moves no further than the trade said (BarterDone): the server refuses the whole op past that.
    return math.max(math.min(delta, 0), math.min(math.max(delta, 0), delta - player)), player
end
local function settleBarter(w)
    barterOpen[w] = nil
    if w.settled then return end
    w.settled = true
    local moved = {}
    for _, m in ipairs(w.moved or {}) do moved[#moved + 1] = { op = m.op, refused = m.refused, value = recordValue(m.rec) * m.n } end
    local okC, beast = pcall(function() return types.Creature.objectIsInstance(w.obj) end)
    local send, toPlayer = objects.barterSettle(w.goldDelta or 0, moved, okC and beast == true and 2 or nil)
    if toPlayer ~= 0 then
        local player = deps.playerFn()
        pcall(function()
            local inv = types.Actor.inventory(player)
            if toPlayer > 0 then
                world.createObject('gold_001', toPlayer):moveInto(inv)
            else
                local left = -toPlayer
                for _, item in ipairs(inv:getAll()) do
                    if item.recordId == 'gold_001' and left > 0 then
                        local take = math.min(left, item.count)
                        item:remove(take)
                        left = left - take
                    end
                end
            end
        end)
        if w.obj and w.obj:isValid() then
            pcall(function() types.Actor.setBarterGold(w.obj, math.max(0, math.floor(w.gold + send))) end)
        end
        print(string.format('[mp] barter settled: purse %+d, %+d gold back to the player for refused items', send, toPlayer))
        if deps.noticeFn and toPlayer > 0 then deps.noticeFn(l10n.msg('cl.barter.gold_returned', { gold = guard.int(toPlayer) })) end
    end
    if send ~= 0 and not w.heardLate and w.obj and w.obj:isValid() then objects.sendGoldOp(w.obj, send, w.fee) end
end
function objects.barterSettleCheck(w)
    if not w or not w.closed or w.settled then return end
    for _, id in ipairs(w.ops or {}) do
        local p = pendingOps[id]
        if p and not p.resolved then
            if p.kept then w.deadline = core.getRealTime() + BARTER_SETTLE_S end -- finding 1501: said again, the answers come one by one
            barterOpen[w] = true
            return
        end
    end
    -- OT3-1063 finding 114: a shelf purchase's take (ObjectTakeRequest) is waited for too.
    for _, id in ipairs(w.takes or {}) do
        if pendingTakes[id] then
            if pendingTakes[id].kept then w.deadline = core.getRealTime() + BARTER_SETTLE_S end -- finding 2002
            barterOpen[w] = true
            return
        end
    end
    settleBarter(w)
end
-- Finding 2515: every move of a trade is written down as it is said. One that nobody answers stands and counts: left out, the refused
-- ones were taken for the whole trade, and the price of what was taken came back as well.
function objects.barterMove(w, op, what, localId, n, body)
    op.barter, op.said = w, objects.saidKey(body)
    op.move = { op = what, id = string.lower(body.itemId), rec = localId, n = n or 1 }
    w.moved = w.moved or {}
    w.moved[#w.moved + 1] = op.move
end
local function noteBarterOp(op, refused)
    if not op.barter then return end
    if op.move then op.move.refused = refused end
    objects.barterSettleCheck(op.barter)
end

-- Finding 2515 (OT3-3523): THE SERVER HEARD A TRADE AND ITS ANSWER DIED WITH THE LINE. The record puts the things right (what was
-- refused is out of the pack, or back in it); the price of it is known here alone. `refused`: the moves the server names as refused
-- (server/src/core/saidno.ts); `only`: the ids the record has just set, nil after a whole restore. Called once, behind that.
-- WHAT MUST NOT HAPPEN IS A PRICE GIVEN BACK TWICE, OR FOR A THING THAT IS THEIRS. So each move is judged once (its entry goes); it was
-- refused only if it is named, by a name no other page can have used, AND the record has set its thing; every other one stands, and so
-- does one that nobody ever answered (settleBarter); and when the record has set the gold itself, no gold moves at all.
objects.unjudged = false -- set by reset(): until then the entries are not thrown away for their age
function objects.saidKey(body) -- saidno.ts saidKey
    if type(body) ~= 'table' or type(body.oseq) ~= 'number' or type(body.opId) ~= 'number' or type(body.itemId) ~= 'string' then return nil end
    return string.format('%.0f.%.0f.%s', body.oseq, body.opId, string.lower(body.itemId))
end
-- A move of a closed trade that nobody has answered: what becomes of it is still to be judged.
function objects.awaitsJudge(op) return op.barter ~= nil and op.barter.closed and not op.barter.settled and not op.resolved end
function objects.barterHeard(refused, only)
    objects.unjudged = false
    local no, trades, goldSet = {}, {}, only == nil or only.gold_001 ~= nil
    for _, k in ipairs(type(refused) == 'table' and refused or {}) do if type(k) == 'string' then no[k] = true end end
    for name, pending in pairs({ ContainerOpRequest = pendingOps, ObjectTakeRequest = pendingTakes }) do
        local held = outbox.pendingBy(name, 'opId')
        for id, op in pairs(pending) do
            if op.kept and op.move and not held[id] and objects.awaitsJudge(op) then
                pending[id] = nil
                op.move.refused = op.said ~= nil and no[op.said] == true and only ~= nil and only[op.move.id] ~= nil
                trades[op.barter] = true
            end
        end
    end
    for w in pairs(trades) do
        local waits, some = false, false
        for _, id in ipairs(w.ops or {}) do waits = waits or (pendingOps[id] ~= nil and not pendingOps[id].resolved) end
        for _, id in ipairs(w.takes or {}) do waits = waits or pendingTakes[id] ~= nil end
        for _, m in ipairs(w.moved) do some = some or m.refused end
        if goldSet or not (waits or some) then
            w.settled, barterOpen[w] = true, nil -- (all of it taken: the server has settled it with the session)
        else
            w.heardLate = true -- the merchant's purse is the server's: the session of this trade is over
            objects.barterSettleCheck(w)
        end
    end
end

-- Closing the window is the moment to reconcile: the engine has finished moving items both
-- ways, so one final diff reports the whole trade rather than a stream of intermediate states.
function objects.onBarterClose()
    local now = core.getRealTime()
    local session = barterSession
    barterSession = nil
    if session and session.barter and session.obj and session.obj:isValid() then
        -- OT3-278: guarded: a throw here skipped every watch's last diff below.
        guard.entry('barterClose.BarterDone', function()
            local body = objects.barterBody(session.pack or {}, packSnapshot())
            if body then sendAddressed('BarterDone', session.obj, body) end
        end)
        -- OT3-1063 finding 113: the merchant's crates and shelves, while its watch still links the purse.
        guard.entry('barterClose.ownedSources', objects.reportOwnedSources, session, packSnapshot(),
            containerWatch[session.obj.id])
    end
    for id, watch in pairs(containerWatch) do
        if watch.live and watch.obj and watch.obj:isValid() then
            containerWatch[id] = nil -- OT3-278: let go FIRST: a diff that throws must not leave it watched
            guard.entry('barterClose.diffContainer', diffContainer, watch.obj, watch, true) -- OT3-617: final
            -- The purse delta, reported once for the whole trade. A DELTA rather than the new
            -- total: two players trading with one merchant at the same time would each compute
            -- a different absolute from their own view and the later write would erase the
            -- earlier trade. Deltas commute, so both land.
            -- OT3-278: SENT ONCE EVERY ITEM OP OF THE TRADE IS ANSWERED (settleBarter), so a
            -- purchase the server refused ("Somebody else took that first") is refunded and a
            -- refused sale is paid back, instead of the purse keeping the whole delta.
            if watch.gold ~= nil then
                local okg, nowGold = pcall(function() return types.Actor.getBarterGold(watch.obj) end)
                if okg and type(nowGold) == 'number' then
                    watch.closed, watch.goldDelta = true, math.floor(nowGold - watch.gold)
                    watch.fee = not (session and session.barter)
                    watch.deadline = now + BARTER_SETTLE_S
                    objects.barterSettleCheck(watch)
                end
            end
        end
    end
    for id, pending in pairs(containerOpenPending) do
        if pending.live then containerOpenPending[id] = nil end
    end
end

-- OT3-1659 (finding 177 follow-up, proof 16cdd7c5 s1576): AN ITEM THE PEER'S ACTOR DROPPED ON A
-- SCRIPT ORDER IS THE WORLD'S, WHEREVER THE AVATARS STAND. The peer reports a runtime item only
-- within DROP_DETECT_RANGE of an avatar (below), and S'Vandra stands 648 u from the Hlormaren
-- Dome's entrance: her bracer fell on the peer and nobody ever saw it. scriptorders.lua names the
-- drop it is about to make (record, count, the actor's cell); the item that appears for it in that
-- cell within ORDER_DROP_S is reported as a placement whatever the distance.
local ORDER_DROP_S, ORDER_DROP_MAX = 10, 64
local orderDrops = {} -- { rid = lower record id, n = count left, cellKey, at }
function objects.expectOrderDrop(actor, recordId, n, now)
    if type(recordId) ~= 'string' or recordId == '' then return end
    local ok, ck = pcall(cellKeyOfObj, actor)
    if #orderDrops >= ORDER_DROP_MAX then table.remove(orderDrops, 1) end
    orderDrops[#orderDrops + 1] = { rid = string.lower(recordId), n = math.max(1, math.floor(tonumber(n) or 1)),
        cellKey = ok and ck or nil, at = now or core.getRealTime() }
end
function objects.takeOrderDrop(item, now)
    if #orderDrops == 0 then return false end
    now = now or core.getRealTime()
    local okr, rid = pcall(function() return string.lower(tostring(item.recordId)) end)
    local okc, ck = pcall(cellKeyOfObj, item)
    for i = #orderDrops, 1, -1 do
        local e = orderDrops[i]
        if now - e.at > ORDER_DROP_S then
            table.remove(orderDrops, i)
        elseif okr and e.rid == rid and (e.cellKey == nil or (okc and e.cellKey == ck)) then
            e.n = e.n - (tonumber(item.count) or 1)
            if e.n <= 0 then table.remove(orderDrops, i) end
            return true
        end
    end
    return false
end

local guardianCame -- below, with the items' own state

-- GLOBAL onItemActive: an item object appeared in the world. Content items fire this on
-- cell load (contentFile ~= nil -> ignore) and network spawns are pre-marked — what is
-- left is a runtime item near OUR player = the local player dropped it from inventory.
function objects.onItemActive(item)
    if item.contentFile ~= nil then return end
    if netSpawned[item.id] then return end
    -- Finding 1495: a net object of the session a reconnect ended, in a room we come into now: the server's list of the room
    -- is on its way and names it again (readopt) or not (dropStalePrev). Nobody dropped it.
    for _, p in pairs(prevNet) do
        if p.obj.id == item.id then return end
    end
    for _, obj in pairs(pendingSpawns) do
        if obj.id == item.id then return end
    end
    -- OT3-75: a script's PlaceItem / PlaceItemCell / PlaceAt* made this. It is a placement (no
    -- owner, no conservation debit), NOT something that left the player's pack -- reporting it
    -- as a drop mis-attributed it to the player and would have debited them. The engine marks
    -- the object at the opcode (mp.takeScriptPlaced answers once). Any distance: a script
    -- places things the player is nowhere near.
    if not mp.isSystem() and mp.takeScriptPlaced then
        local okp, placed = pcall(mp.takeScriptPlaced, item)
        if okp and placed then
            objects.requestSpawn(item, nil, nil, false)
            return
        end
    end
    -- ON THE PEER a runtime item is the WORLD's: an arrow the avatar shot and missed, ammo
    -- a creature dropped when it died, an item a script placed. Its own player is a dummy
    -- parked far from everyone, so the range test below never passed and every such item
    -- stayed on the peer's engine alone -- you could not pick your arrows back up. Named as
    -- a placement (no owner, no conservation debit) when it appears near any avatar.
    if mp.isSystem() then
        if objects.takeOrderDrop(item) then -- OT3-1659: a script order's drop, at any distance
            objects.requestSpawn(item, nil, nil, false)
            return
        end
        if not (deps.allAvatarsFn and item.cell) then return end
        for _, av in ipairs(deps.allAvatarsFn()) do
            local okd, d = pcall(function() return (item.position - av.position):length() end)
            if okd and d <= DROP_DETECT_RANGE then
                objects.requestSpawn(item, nil, nil, false)
                return
            end
        end
        return
    end
    local player = deps.playerFn()
    if not player then return end
    local ok, dist, below = pcall(function()
        local d = item.position - player.position
        -- Finding 1529: a drop falls straight down, however far: from a tower or in the air it lies under us.
        return d:length(), d.z ~= nil and d.z < 0 and d.x * d.x + d.y * d.y <= 100 * 100
    end)
    if not ok or (dist > DROP_DETECT_RANGE and not below) then return end
    -- Finding 1527: ammunition too. Backlog 109 deleted it here as our engine's copy of a missed shot, but no
    -- engine leaves a shot lying (projectilemanager.cpp): what lay here was laid down, and it was gone for good.
    -- SAID: this is the line that turned a corpse's crab meat into a 'drop' on prod (2026-10-15,
    -- the take credited, then a world.spawn by the player debited it). clientlog ships it.
    print(string.format('[mp] drop: %d x %s appeared %.0f u from us, reported as dropped from our pack', item.count or 1, tostring(item.recordId), dist))
    guardianCame(item)
    objects.requestSpawn(item, nil, nil, true) -- came OUT of our inventory: conservation applies
end

-- Register a locally-created runtime object with the server (drops, test chests). The
-- local object stays; ObjectSpawnAck maps the issued netId onto it. `posOverride` is for
-- objects whose teleport has not landed yet (deferred a frame -> position still NaN).
-- fromInventory: this object came out of the local player's inventory (a drop), as opposed
-- to being PLACED by a script or tool. The server can only apply "you cannot drop what you
-- do not have" to the former — ObjectSpawnRequest is the generic place-an-object op, and
-- refusing everything unowned wrongly blocked scripted containers nobody carries.
-- THE ITEM'S OWN STATE, for a drop: wear, charge, the soul in a gem. A placement carried the
-- record and the count only, so a friend picked up a pristine, fully charged copy of what
-- was dropped -- a half-charged ring dropped and picked up was a free recharge. Same shape
-- as identity.lua itemState; applied on every other client in MP_ObjectPlace.
local function itemStateOf(obj)
    local ok, d = pcall(function() return types.Item.itemData(obj) end)
    if not ok or d == nil then return nil end
    local st, any = {}, false
    local okc, c = pcall(function() return d.condition end)
    if okc and type(c) == 'number' then st.condition = c; any = true end
    local oke, e = pcall(function() return d.enchantmentCharge end)
    if oke and type(e) == 'number' then st.charge = e; any = true end
    local oks, sl = pcall(function() return d.soul end)
    if oks and type(sl) == 'string' and sl ~= '' then st.soul = sl; any = true end
    return any and st or nil
end
local function applyItemState(obj, st)
    if type(st) ~= 'table' then return end
    pcall(function()
        local d = types.Item.itemData(obj)
        if not d then return end
        if type(st.condition) == 'number' then d.condition = st.condition end
        if type(st.charge) == 'number' then d.enchantmentCharge = st.charge end
        if type(st.soul) == 'string' and st.soul ~= '' then d.soul = st.soul end
    end)
end

-- Finding 1447: picked up from its shrine or tomb, a cursed thing brings its guardian (PlaceAtPC), once: its script's `done`.
-- One that came out of a pack has been picked up before, but on the page of whoever finds it, and on its owner's after a new
-- login, a chest or a trade, it is a new object with done = 0: every hand-over brought another Dremora Lord. Only these three:
-- a quest book's own first time is each character's (finding 053).
local GUARDED = { bill_marksdaedrasummon = true, bill_marksdwvghostsummon = true, bill_marksspiritsummon = true }
guardianCame = function(obj)
    pcall(function()
        local script = world.mwscript.getLocalScript(obj)
        if script and GUARDED[string.lower(script.recordId)] then script.variables.done = 1 end
    end)
end

-- OT3-278: on the peer, obj.id -> the player a QuestSpawn made it for (a private actor of that
-- character's world). Read once, when the actor is named.
objects.privateSpawnFor = {}

function objects.requestSpawn(obj, posOverride, cellKeyOverride, fromInventory, actor, phases)
    tempCounter = tempCounter + 1
    local forId = actor == true and objects.privateSpawnFor[obj.id] or nil
    if forId ~= nil then objects.privateSpawnFor[obj.id] = nil end
    pendingSpawns[tempCounter] = obj
    pendingDrops[tempCounter] = fromInventory == true or nil
    local pos = posOverride or obj.position
    local okYaw, rotZ = pcall(function() return obj.rotation:getYaw() end)
    if not okYaw or rotZ ~= rotZ then rotZ = 0 end -- NaN pre-placement
    -- OT3-278: a drop already left the pack here; lost, the item is in nobody's save.
    outbox.send('ObjectSpawnRequest', {
        tempId = tempCounter,
        state = (not actor) and itemStateOf(obj) or nil,
        -- M7: a client-minted record id is meaningless (and dangerous) on a peer — send the
        -- server's recordNetId when this record has one. Content ids pass through.
        recordId = worldmp.toNet(obj.recordId),
        cellKey = cellKeyOverride or cellKeyOfObj(obj),
        x = pos.x,
        y = pos.y,
        z = pos.z,
        rotZ = rotZ,
        count = math.max(obj.count or 1, 1), -- unplaced objects report count 0; server needs >=1
        fromInventory = fromInventory == true,
        -- The holder naming a runtime-spawned NPC/creature (actors.lua): every client builds
        -- it from the record and puppets it; the actor stream then addresses it by net id.
        actor = actor == true or nil,
        forId = forId, -- OT3-278: whose private spawn this is (the server checks it named one)
        -- OT3-805: the phases a summon inherited from its phase-tagged summoner (actors.lua): the
        -- server shows it to the viewers of those phases only. Absent = every phase, as before.
        phases = (actor == true and type(phases) == 'table' and #phases > 0) and phases or nil,
    })
end

-- ---------------------------------------------------------------- network appliers

local handlers = {}

handlers.MP_ObjectSpawnAck = function(data)
    if data.tempId == nil then return end -- no key, nothing to clear: t[nil] = nil throws, and a throwing handler goes silent
    local obj = pendingSpawns[data.tempId]
    pendingSpawns[data.tempId] = nil
    pendingDrops[data.tempId] = nil
    -- Finding 074: picked up again before this ack named it: the take is asked for now.
    local u = obj and data.netId and unackedTakes[obj.id]
    if u then
        unackedTakes[obj.id] = nil
        recentTakes[data.netId] = core.getRealTime()
        askUnackedTake(u, data.netId)
        return
    end
    if not (obj and obj:isValid() and data.netId) then return end
    -- Own-Place-echo decision: keep OUR local object as the net object (no flicker);
    -- the Place broadcast that follows finds the netId mapped and skips.
    netToObj[data.netId] = obj
    objIdToNet[obj.id] = data.netId
    netSpawned[obj.id] = true
    ownNet[obj.id] = true -- OT3-987: ours to toggle
end

-- The server refused a drop. The local object was already placed optimistically, so put it
-- back where the server says it still is -- in the inventory -- and tell the player. Without
-- this the item sat in the world unnetted forever, invisible to everyone else.
handlers.MP_ObjectSpawnRefused = function(data)
    local obj = data and pendingSpawns[data.tempId]
    local drop = data and data.tempId ~= nil and pendingDrops[data.tempId] == true
    -- OT3-1063 finding 460: tempId 0 is a script's PlaceAtPC (onScriptNote). The player summoned and
    -- dropped nothing, so there is nothing to tell them.
    if data and data.tempId == 0 then
        print('[mp] a script\'s actor spawn was refused: ' .. tostring(data.reason))
        return
    end
    if data and data.tempId ~= nil then pendingSpawns[data.tempId] = nil; pendingDrops[data.tempId] = nil end
    if obj and obj:isValid() and types.Actor.objectIsInstance(obj) then
        -- The holder's naming of a runtime actor was refused (a full cell): it stays a local
        -- creature nobody else sees, which is the pre-2026-09-11 state, not an item to pocket.
        print('[mp] net actor naming refused: ' .. tostring(data and data.reason))
        return
    end
    if obj and not drop then
        -- Finding 059 (the gap): a script's PlaceItem (or the peer's placement) the server refused
        -- (reach, rate, a full cell) never came out of anybody's pack. Putting it there was an item
        -- from nowhere (and an unexplained increase); the server refused the placement, so it goes.
        -- The player dropped nothing: nothing is said.
        print(string.format('[mp] refused placement of %s removed (%s)', guard.rid(obj), tostring(data and data.reason)))
        pcall(function() if obj:isValid() then obj:remove() end end)
        return
    end
    local player = deps.playerFn()
    if obj and obj:isValid() and player then
        -- Finding 1501: taken on the same dead line, and that was refused: it lies where it was, this one goes.
        local gone = false
        pcall(function()
            local n = math.max(obj.count or 1, 1)
            local owed = objects.undoPaid(reconcile.packId(obj.recordId), n, data.tempId)
            if owed > 0 then obj:remove(owed) end
            gone = owed >= n
        end)
        if not gone then
            local okM, errM = pcall(function() obj:moveInto(types.Actor.inventory(player)) end)
            if not okM then
                print(string.format('[mp] refused drop of %s could not go back into the pack: %s',
                    guard.rid(obj), tostring(errM)))
            end
        end
    end
    if deps.noticeFn then
        local why = {
            unowned = 'cl.drop.unowned',
            contained = 'cl.drop.contained',
            cell_full = 'cl.drop.cell_full',
            bound = 'cl.drop.bound',
            trade_locked = 'cl.drop.trade_locked',
            hub_copy = 'cl.drop.hub_copy', -- OT3-503
            reach = 'cl.drop.reach', -- a cell out of sight
            rate = 'cl.drop.rate', -- WorldState.MAX_HUMAN_PLACES_PER_MIN
            refused = 'cl.drop.refused', -- finding 2240: the two rooms of the opening
        }
        local code = why[tostring(data and data.reason or '')] or 'cl.drop.refused' -- OT3-721: message codes
        deps.noticeFn(l10n.msg(code))
    end
end

-- OT3-611: the object we had under this net id before a reconnect, when it is still the same
-- record (local id, or the server's recordNetId it went out as). It is the net object again, moved
-- to where the server has it. An item, not a placed actor: the holder streams those.
local function readopt(data)
    local p = prevNet[data.netId]
    if not p then return false end
    prevNet[data.netId] = nil
    local okV, live = pcall(function() return p.obj:isValid() and inWorld(p.obj) end)
    if not (okV and live) then return false end
    local wire = type(data.recordId) == 'string' and string.lower(data.recordId) or nil
    local rec = string.lower(tostring(p.rec))
    local same = wire ~= nil and (wire == rec or (p.recNet ~= nil and wire == string.lower(p.recNet))
        or string.lower(tostring(worldmp.toLocal(data.recordId))) == rec)
    if not same then
        retry.remove(p.obj) -- another object holds this net id now: our old copy is nobody's
        return false
    end
    netToObj[data.netId] = p.obj
    objIdToNet[p.obj.id] = data.netId
    netSpawned[p.obj.id] = true
    prevKept = prevKept + 1
    if not data.actor and type(data.x) == 'number' and type(data.y) == 'number' and type(data.z) == 'number' then
        local to = util.vector3(data.x, data.y, data.z)
        local okD, d = pcall(function() return (p.obj.position - to):length() end)
        local okC, ck = pcall(cellKeyOfObj, p.obj)
        if not okD or d > 1 or (data.cellKey and not (okC and ck == data.cellKey)) then
            retry.teleport(p.obj, cellArgFor(data.cellKey), to, nil, { rotation = util.transform.rotateZ(data.rotZ or 0) })
        end
    end
    return true
end

-- OT3-611: a cell's COMPLETE placed list (actorsComplete) has been applied: what we had there before
-- the reconnect and it did not name is gone on the server (taken or deleted while we were away).
local function dropStalePrev(cellKey)
    local gone = {}
    for netId, p in pairs(prevNet) do
        local okV, v = pcall(function() return p.obj:isValid() end)
        if not (okV and v) then
            gone[#gone + 1] = netId
        else
            local okC, ck = pcall(cellKeyOfObj, p.obj)
            if okC and ck == cellKey then gone[#gone + 1] = netId end
        end
    end
    for _, netId in ipairs(gone) do
        local p = prevNet[netId]
        prevNet[netId] = nil
        local okV, v = pcall(function() return p.obj:isValid() end)
        if okV and v then
            if types.Actor.objectIsInstance(p.obj) then netActorCount = math.max(0, netActorCount - 1) end
            retry.remove(p.obj)
            prevDropped = prevDropped + 1
        end
    end
    -- SAID, once per cell and only when there was something: whether our own objects came back as
    -- themselves after a reconnect is otherwise invisible from both ends (clientlog ships it).
    if prevKept > 0 or prevDropped > 0 then
        print(string.format('[mp] rejoin: cell %s kept %s net object(s) we already had, removed %s the server no longer has',
            tostring(cellKey), guard.int(prevKept), guard.int(prevDropped)))
        pcall(function() mp.set('rejoinKept', guard.int(prevKept) .. '/' .. guard.int(prevDropped)) end)
    end
    prevKept, prevDropped = 0, 0
end

-- OT3-2680: is this body a summoned creature on a player's screen? (effectfx.lua summonSet)
function objects.isSummon(obj)
    if mp.isSystem() then return false end
    objects.summons = objects.summons or require('scripts.mp.effectfx').summonSet(core.getGMST)
    return objects.summons[guard.rid(obj):lower()] == true
end

handlers.MP_ObjectPlace = function(data)
    if not data.netId or netToObj[data.netId] then return end -- own echo: already mapped
    if objects.unnamedTakes[data.netId] then -- finding 3850
        prevNet[data.netId] = nil -- it is in the pack: not one of the room's any more
        objects.unnamedTakes[data.netId] = data
        return
    end
    if readopt(data) then return end -- OT3-611: the object we had before a reconnect
    -- M7 RecordsSync: a player-made item arrives as a server recordNetId; resolve it to the
    -- record we built locally for that id. Before M7 this string was the AUTHOR's local
    -- dynamic id, which could collide with an unrelated local record here.
    local recordId = worldmp.toLocal(data.recordId)
    local ok, obj = pcall(function() return world.createObject(recordId, data.count or 1) end)
    if data.actor then
        -- A runtime-spawned NPC/creature the holder named. Built from the record here and
        -- puppeted by the non-holder sweep like any other actor in the cell; no stand-in --
        -- a wrong body computes nothing, it just is not there.
        if not (ok and types.Actor.objectIsInstance(obj)) then
            if ok then pcall(function() obj:remove() end) end
            print('[mp] net actor unresolvable: ' .. tostring(data.recordId))
            return
        end
        local cellArg = data.cellKey and (data.cellKey:match('^%-?%d+,%-?%d+$') and '' or data.cellKey)
        if not cellArg then
            local player = deps.playerFn()
            cellArg = (player and player.cell and not player.cell.isExterior) and player.cell.name or ''
        end
        pcall(function() obj:teleport(cellArg, util.vector3(data.x, data.y, data.z),
            { rotation = util.transform.rotateZ(data.rotZ or 0) }) end)
        -- Finding 903: on the peer, a private spawn from before a restart: its owner's world only.
        if type(data.own) == 'string' and mp.isSystem() and mp.setRefPhases then pcall(mp.setRefPhases, obj, { data.own }) end
        netToObj[data.netId] = obj
        objIdToNet[obj.id] = data.netId
        netSpawned[obj.id] = true
        -- OT3-1477: puppeted now, not by the next attach sweep: a blow in between landed here.
        if deps.netActorPlacedFn then pcall(deps.netActorPlacedFn, obj, data.cellKey) end
        -- OT3-2680: its flash of light, on its own body (puppet.lua), for who sees it come.
        if not data.standing then pcall(function() if objects.isSummon(obj) then obj:sendEvent('MP_Summoned', {}) end end) end
        netActorCount = netActorCount + 1
        pcall(function() mp.set('netActors', tostring(netActorCount)) end) -- scenario mirror
        return
    end
    -- Foreign dynamic record ids can COLLIDE with unrelated local dynamic records (each
    -- client numbers its own "$dynamic" records — B's may be a puppet NPC record!): only
    -- accept a resolution that is actually an item; anything else gets the stand-in.
    if ok and not types.Item.objectIsInstance(obj) then
        pcall(function() obj:remove() end)
        ok = false
    end
    if not ok then
        -- Unknown/mismatched record here (per-client dynamic drop, content mismatch).
        local placeholder = deps.placeholderItemFn()
        if not placeholder then return end
        obj = world.createObject(placeholder, data.count or 1)
    end
    local cellArg = cellArgFor(data.cellKey)
    -- OT3-278: guarded as the actor branch above is (the cell and the coordinates are the
    -- wire's): a refused placement removes the new object instead of throwing with it orphaned.
    local okT, errT = pcall(function()
        obj:teleport(cellArg, util.vector3(data.x, data.y, data.z),
            { rotation = util.transform.rotateZ(data.rotZ or 0) })
    end)
    if not okT then
        pcall(function() obj:remove() end)
        print('[mp] ObjectPlace refused for net ' .. tostring(data.netId) .. ': ' .. tostring(errT))
        return
    end
    if ok then applyItemState(obj, data.state) end -- the dropper's wear/charge/soul, not a fresh copy's
    if ok then guardianCame(obj) end
    netToObj[data.netId] = obj
    objIdToNet[obj.id] = data.netId
    netSpawned[obj.id] = true
end

-- Finding 2550: a private spawn that stands already goes under another tag: whoever carried the old one does not see it any more.
handlers.MP_SpawnOwn = function(data)
    if not (mp.isSystem() and mp.setRefPhases and type(data) == 'table' and type(data.own) == 'string' and data.own:sub(1, 4) == 'own:') then return end
    local obj = data.netId and netToObj[data.netId]
    if obj and obj:isValid() then pcall(mp.setRefPhases, obj, { data.own }) end
end

handlers.MP_ObjectDelete = function(data)
    local obj = resolveBody(data)
    if not obj then return end
    -- OUR OWN TAKE'S ECHO is the delete for the NET ID we took, not for the object. The
    -- object outlives the take (it moves into our inventory), and if we drop it again it is
    -- placed under a NEW net id -- a delete naming that one is a friend picking it up, which
    -- keyed on the object id read as our stale echo and left the item lying on our screen
    -- after they had it in their pocket. Trading back within the guard window did exactly this.
    if isOwnEcho(data) or (data.net ~= nil and recentTakes[data.net]) then return end
    -- Finding 1531: a place in the world, not what we took from it. By net id it is meant: someone else has that thing.
    if data.net == nil and not inWorld(obj) then return end
    local netId = objIdToNet[obj.id]
    if netId then
        netToObj[netId] = nil
        objIdToNet[obj.id] = nil
    end
    -- OT3-2680: ...and the flash where a summoned creature stood.
    if netId and netSpawned[obj.id] then
        pcall(function()
            if not objects.isSummon(obj) then return end
            local static = types.Static.record('VFX_Summon_End')
            if static then world.vfx.spawn(static.model, obj.position) end
        end)
    end
    retry.remove(obj) -- refused mid-teleport: disabled now (no pickup), removed next frames
end

-- (Lives here, below `local handlers = {}`, on purpose: a `handlers.X = ...` placed ABOVE that
-- declaration indexes a nil GLOBAL at module load and takes the whole script down.)
-- OT3-273: the server refused because the target is absent in the story this player is in
-- (absent_in_phase). The player script turns it into the page's one-line "isn't here" hint.
local function phaseRefused(obj)
    if not deps.phaseRefusedFn then return end
    local ok, name = pcall(function()
        local rec = obj.type.records[obj.recordId]
        return rec and rec.name ~= '' and rec.name or obj.recordId
    end)
    deps.phaseRefusedFn(ok and type(name) == 'string' and name or 'That')
end

handlers.MP_ObjectTakeResult = function(data)
    local op = data and pendingTakes[data.opId]
    if not op then return end
    pendingTakes[data.opId] = nil
    local lies = op.net and objects.unnamedTakes[op.net] -- finding 3850
    if op.net then objects.unnamedTakes[op.net] = nil end
    -- OT3-1063 finding 114: a shelf purchase settles with its trade's purse (refused: refunded).
    if op.barter and op.taken then noteBarterOp(op, not data.ok) end
    if not data.ok then
        -- SAY SO. A refused pickup is an item that did not move when the player clicked it, and
        -- silence there reads as a broken game. The reasons are read out of worldstate.ts by
        -- the Lua test suite, so a new one server-side fails a test here instead of shipping.
        if deps.noticeFn then
            local why = {
                gone = 'cl.take.gone',
                unreachable = 'cl.take.unreachable',
                cell_full = 'cl.take.cell_full',
                guest = 'cl.take.guest',
                not_yours = 'cl.take.not_yours', -- finding 330: someone's drop in their stronghold
                hub_copy = 'cl.take.hub_copy', -- OT3-503
                absent_in_phase = 'cl.take.absent_in_phase', -- OT3-273
            }
            deps.noticeFn(l10n.msg(why[tostring(data.reason or '')] or 'cl.take.refused')) -- OT3-721: message codes
        end
        if data.reason == 'absent_in_phase' then phaseRefused(op.obj) end
        -- OT3-600: a book's take was made natively before the ask: the copy goes back out of
        -- the pack (the world copy returns with the cell's next load; a net one was someone else's).
        if op.taken then
            local player = deps.playerFn()
            local back, packed = 0, reconcile.packId(op.taken.rec) -- a pile is coins in the pack (finding 1496)
            local okR, err = pcall(function()
                local item = types.Actor.inventory(player):find(packed)
                if item then
                    back = math.min(op.taken.n, item.count)
                    item:remove(back)
                end
            end)
            objects.unmarkStolen(player, op.taken.rec, back, op.taken.owner)
            if op.kept then objects.undoOwes(packed, op.taken.n - back) end -- finding 2002: put away or dropped since
            print(string.format('[mp] native take refused (%s): %s x %s %s', tostring(data.reason), tostring(op.taken.rec),
                guard.int(op.taken.n), okR and 'removed from the pack' or ('NOT removed: ' .. tostring(err))))
        end
        if type(lies) == 'table' and data.reason ~= 'gone' then handlers.MP_ObjectPlace(lies) end -- finding 3850
        return -- the relayed ObjectDelete tidies the view if somebody else took it
    end
    local player = deps.playerFn()
    local obj = op.obj
    if op.taken then
        -- OT3-600: the window's Take already ran; only the net bookkeeping is left.
        local netId = obj and objIdToNet[obj.id]
        if netId then
            recentTakes[netId] = core.getRealTime()
            netToObj[netId] = nil
            objIdToNet[obj.id] = nil
        end
        if obj then netSpawned[obj.id] = nil end -- finding 1530: ours to drop, as below
        return
    end
    if not player or not obj or not obj:isValid() then return end
    recentPickups[obj.id] = core.getRealTime() -- the cell frame's deleted list must not remove it twice
    local netId = objIdToNet[obj.id]
    if netId then
        recentTakes[netId] = core.getRealTime() -- our own ObjectDelete echo, by the id it names
        netToObj[netId] = nil
        objIdToNet[obj.id] = nil
    end
    -- ONCE IT IS IN OUR POCKET IT IS OURS TO DROP. An item that ARRIVED from the net was
    -- marked so its own ObjectPlace could never read as a local drop -- and the mark followed
    -- the object into the inventory, so dropping it again was ignored as that same echo. An
    -- item a friend handed you could not be handed on; trading stopped after one hop.
    netSpawned[obj.id] = nil
    -- The genuine ActionTake: itemTaken (crime), inventory add, world delete.
    pcall(function() world._runStandardActivationAction(obj, player) end)
end

-- OT3-271: a quest moved this NPC to another cell for our character (live; the cell state's
-- `foreign` says the same on every load).
handlers.MP_ObjectRelocate = function(data)
    if data.home == true then objects.takeHome(data.refKey, data.from) return end -- finding 773
    relocate(data.refKey, data.from, data.cellKey, data)
end

handlers.MP_ObjectMove = function(data)
    if isOwnEcho(data) then return end
    local obj = resolveBody(data)
    if not obj or not inWorld(obj) then return end -- finding 1531: not out of a pack
    retry.teleport(obj, cellArgFor(data.cellKey), util.vector3(data.x, data.y, data.z), nil,
        { rotation = util.transform.rotateZ(data.rotZ or 0) })
end

-- A lock this client has just REPORTED itself (the harness door commands): the cell poll must
-- not see the change as a script's and report it a second time. That duplicate arrived after a
-- friend's unlock on a slow client and locked the door again under them (s32, #144/#147).
function objects.noteLockSent(obj, level)
    if obj then poll.know(scriptLockWatch, obj.id, level or false) end
end

-- OT3-366: one poll step for one lockable: a trap that was there and is gone is reported once.
-- True when ObjectTrap was sent.
function objects.trapPoll(obj)
    local okT, spell = pcall(types.Lockable.getTrapSpell, obj)
    if not okT then return false end
    local id = spell and spell.id or false
    local had = trapWatch[obj.id]
    trapWatch[obj.id] = id
    if had and not id then return sendAddressed('ObjectTrap', obj, {}) end
    return false
end

-- OT3-366: the server's word that a trap is gone (disarmed or sprung by someone, any session).
local function removeTrap(obj)
    local okI, isLock = pcall(function() return obj and types.Lockable.objectIsInstance(obj) end)
    if not (okI and isLock) then return false end
    poll.know(trapWatch, obj.id, false) -- the poll must not report it back
    return (pcall(types.Lockable.setTrapSpell, obj, nil))
end
handlers.MP_ObjectTrap = function(data)
    if isOwnEcho(data) then return end
    removeTrap(resolveBody(data))
end

handlers.MP_ObjectLock = function(data)
    if isOwnEcho(data) then return end
    local obj = resolveBody(data)
    -- OT3-278: the netToObj handle may be valid but not loaded here: objectIsInstance throws.
    local okI, isLock = pcall(function() return obj and types.Lockable.objectIsInstance(obj) end)
    if not (okI and isLock) then return end
    -- Mute the lock watchers: a network apply must not bounce back as a local change.
    lockWatch[obj.id] = nil
    poll.know(scriptLockWatch, obj.id, data.lockLevel or false)
    if data.lockLevel then
        pcall(function() types.Lockable.lock(obj, data.lockLevel) end)
    else
        pcall(function() types.Lockable.unlock(obj) end)
    end
end

-- Phase 4: a script enabled or disabled a ref (the Ghostfence falling, a quest NPC
-- appearing, a hidden door becoming real). Vanilla runs these locally on every client, but
-- only the client whose script ran sees them once quest globals stop being world-relayed —
-- so the change travels explicitly. enableWatch mutes the echo, exactly like locks.
-- An ACTOR switched on or off by the network, said once per apply (s59 #150: an NPC that took
-- one spell and then no more; enable/disable only started landing with 2094ccaf).
local function sayActorEnabled(obj, want, via)
    local ok, actor = pcall(function() return types.Actor.objectIsInstance(obj) end)
    if ok and actor then print(string.format('[mp] actor %s %s via %s', guard.rid(obj), want and 'ENABLED' or 'DISABLED', via)) end
end

handlers.MP_ObjectEnabled = function(data)
    if isOwnEcho(data) then return end
    local obj = resolveBody(data)
    if not (obj and obj:isValid() and inWorld(obj)) then return end -- finding 1531
    local want = data.enabled ~= false
    sayActorEnabled(obj, want, 'ObjectEnabled')
    -- A PROPERTY, NOT A METHOD. A global script turns a ref on and off by assigning
    -- `obj.enabled` (mwlua/objectbindings.cpp); there is no obj:setEnabled, so this and the
    -- snapshot paths below threw inside their pcalls and no enable or disable ever landed
    -- on another client.
    if data.own ~= nil then holdView(obj, data.own, data.cellKey) else releaseView(obj) end -- finding 812
    applyEnabled(obj, want) -- records the mute BEFORE applying: the poll must not re-report this
    -- OT3-277: a per-character death taken back (staff `/facts clear`) on an actor alive in the
    -- shared world. Our body may be a LOCAL CORPSE (a fork's copy that died on our screen is left
    -- lying, phase/facts.ts factDelta), which enabling alone leaves dead. Stand it back up the
    -- way a respawned puppet is (global.lua revivePuppet): engine resurrect, then clear
    -- puppet.lua's dead latch so it follows the peer's live stream again.
    -- Finding 2598: not before the script has read the death, on a page that got both in one frame.
    if want and data.revive and not (deps.riseWaitsFn and deps.riseWaitsFn(data, obj)) then objects.reviveBody(obj) end
end

-- Exposed for the Lua runner (wasm-build/lua-tests). A living body is left alone.
function objects.reviveBody(obj)
    local okD, isDead = pcall(types.Actor.isDead, obj)
    if not (okD and isDead) then return false end
    -- Finding 2599: this word comes before the ActorRevive. `script`: a death this page is credited with and has not read yet (a menu is
    -- open) stays to be read; without that credit the engine drops it as ever.
    pcall(mp.resurrect, obj, { script = true })
    pcall(function() obj:sendEvent('MP_Revive', {}) end)
    print(string.format('[mp] actor %s REVIVED (per-character death cleared)', guard.rid(obj)))
    return true
end

-- Finding 452: IS THE DOOR OPEN, OR ON ITS WAY? types.Door.isOpen is false for as long as it swings,
-- so a "shut" that arrived inside the one-second swing found nothing to do and the door opened on.
function objects.doorOpens(obj)
    local st = types.Door.getDoorState(obj)
    if st == types.Door.STATE.Opening then return true end
    return st ~= types.Door.STATE.Closing and types.Door.isOpen(obj)
end

-- Finding 524: locked or trapped in this engine.
function objects.isShutToOthers(obj)
    local ok, shut = pcall(function()
        return types.Lockable.isLocked(obj) or types.Lockable.getTrapSpell(obj) ~= nil
    end)
    return ok and shut == true
end

handlers.MP_DoorState = function(data)
    local obj = resolveBody(data)
    if isOwnEcho(data) then
        -- Finding 452: the server has our touch: whatever it says next about this door is newer.
        local mine = obj and doorPending[obj.id]
        if mine and mine.sent == data.open then mine.heard = true end
        return
    end
    local okI, isDoor = pcall(function() return obj and types.Door.objectIsInstance(obj) end) -- OT3-278: as ObjectLock
    if not (okI and isDoor) then return end
    -- Network wins over a pending local read -- except the stale-open race: a DoorState
    -- for a door WE just activated that contradicts what we already sent is the other
    -- side's echo of the state before our touch (#199); keep ours.
    -- Finding 524: opened by a player though it is locked (or trapped) here: their own unlock. Whoever walks
    -- with them opens it too (AiPackage::openDoors).
    if data.open == true and mp.isSystem() and objects.isShutToOthers(obj) and mp.noteDoorOpened then
        local body = deps.avatarOfFn and deps.avatarOfFn(data.byId)
        if body then pcall(mp.noteDoorOpened, obj, body) end
    end
    local pending = doorPending[obj.id]
    if pending and pending.sent ~= nil and pending.sent ~= data.open and not pending.heard
        and core.getRealTime() - (pending.activatedAt or 0) < 1.5 then
        return
    end
    doorPending[obj.id] = nil
    if type(data.open) == 'boolean' then doorStateWatch[obj.id] = data.open end -- the poll must not re-report this
    local okO, isOpen = pcall(objects.doorOpens, obj)
    if type(data.open) == 'boolean' and okO and isOpen ~= data.open then
        pcall(function() types.Door.activateDoor(obj, data.open) end)
        -- activateDoor swings it silently (the sound lives in Door::activate): backlog 135.
        pcall(function()
            local snd = types.Door.record(obj)[data.open and 'openSound' or 'closeSound']
            if snd and snd ~= '' then core.sound.playSound3d(snd, obj) end
        end)
    end
end

-- The merchant's purse is server truth like the stock. Applied whenever it is present so a
-- trader a second player already traded with does not offer THIS player a full purse again.
local function applyMerchantGold(obj, gold)
    if not (obj and obj:isValid()) or type(gold) ~= 'number' then return end
    if not types.Actor.objectIsInstance(obj) then return end
    local canon = math.max(0, math.floor(gold))
    -- The purse delta we report on close is (now - baseline). The baseline was read from the
    -- LOCAL purse before the canonical figure arrived, so closing a shop without trading
    -- after somebody else had sent the server's delta of (canonical - local): every second
    -- trader left the merchant broke. So the baseline becomes the canonical figure.
    -- OT3-1438: ...and what THIS window already paid in or out since that baseline stays on top
    -- of it. An enchantment (or any fee, or a sale) made before the server's figure landed was
    -- wiped by it: the purse was set back to the canonical 900 and rebased there, the close
    -- measured 0 and sent no purse op, and the 2936 B paid Galbedir went nowhere (s1335 on
    -- 2cdbf4ea: the ContainerState answering B's first open after a relog came after the fee).
    local watch, pend = containerWatch[obj.id], containerOpenPending[obj.id]
    local base = (watch and watch.gold) or (pend and pend.live and pend.gold) or nil
    local made = 0
    if base ~= nil then
        local okg, cur = pcall(function() return types.Actor.getBarterGold(obj) end)
        if okg and type(cur) == 'number' then made = math.floor(cur - base) end
    end
    pcall(function() types.Actor.setBarterGold(obj, math.max(0, canon + made)) end)
    if watch and watch.gold ~= nil then watch.gold = canon end
    if pend and pend.live and pend.gold ~= nil then pend.gold = canon end
end

handlers.MP_ContainerState = function(data)
    local obj = resolveBody(data)
    local key = data.net and netKey(data.net) or (obj and refKeyOfObj(obj))
    if key then trackContainerData(key, data.items or {}, data.stateSeq) end
    -- OT3-617: WHAT WE DID SINCE THE LAST POLL IS SAID BEFORE THE SERVER'S WORD LANDS. A purchase
    -- between our open's snapshot and this reply (a reopened shop) was otherwise rewritten away:
    -- the store came back to the server's list (which still holds the item), the expected store
    -- matched, and the take became the new baseline, never reported. Said first, it is a pending
    -- op, so withPendingOps leaves it out of the list and the server arbitrates it.
    local watch = obj and containerWatch[obj.id]
    if watch then guard.entry('containerState.flush', diffContainer, obj, watch) end
    if obj then setContainerContents(obj, objects.withPendingOps(key, data.items or {})) end
    if obj and types.Actor.objectIsInstance(obj) then pcall(mp.setBodyNotOurs, obj, false) end -- OT3-2641
    applyMerchantGold(obj, data.gold)
    if obj and data.stash == true then objects.ownStash(obj) end
end

-- OT3-2641: a body this character may not search (a friend's quest NPC died beside us, and the quest is not ours: finding 496). The
-- window shows nothing on it. The store is left alone: the body, and the NPC once it lives again for us, keep their clothes.
handlers.MP_ContainerNotYours = function(data)
    local obj = resolveBody(data)
    if obj and obj:isValid() and types.Actor.objectIsInstance(obj) then pcall(mp.setBodyNotOurs, obj, true) end
end

-- OT3-179: A STASH IS YOURS. The rented rooms' stash chests are the innkeeper's in the content
-- files, and the engine judges a take by the container's owner: taking back what you stored
-- there was theft (a bounty if seen, the item flagged stolen). The server marks a stash's state
-- (worldstate.ts containerOpen); this engine forgets the chest's owner, for this character only.
function objects.ownStash(obj)
    local ok = pcall(function()
        if obj.owner.recordId ~= nil then obj.owner.recordId = nil end
        if obj.owner.factionId ~= nil then obj.owner.factionId = nil end
    end)
    -- The page mirror (s690): which chest, and whether it still has an owner.
    local okO, left = pcall(function() return obj.owner.recordId or obj.owner.factionId end)
    mp.set('stashOwned', guard.rid(obj) .. '|' .. ((ok and okO and left == nil) and 'unowned' or 'owned'))
end

-- OT3-278: A STATE DOES NOT YET HOLD OUR UNANSWERED OPS. The server answers an op after the
-- open it followed (FIFO; an op waiting for the holder's seed is replayed after the openers are
-- served), so a take still pending when the state lands is not in it -- and its Update is later
-- consumed as our own echo. Applied raw, the state put the taken item (a harvested plant's
-- yield) back into the store for good. (pure: key + items -> items)
function objects.withPendingOps(key, items)
    local adj, unheard = nil, nil
    for opId, op in pairs(pendingOps) do
        if op.kept then unheard = unheard or outbox.pendingBy('ContainerOpRequest', 'opId') end -- finding 1501: heard after all, it is in the list
        if not op.resolved and op.key == key and key ~= nil and type(op.itemId) == 'string' and not (op.kept and not unheard[opId]) then
            adj = adj or {}
            adj[op.itemId] = (adj[op.itemId] or 0) + (op.op == 'take' and -(op.n or 0) or (op.n or 0))
        end
    end
    if not adj then return items end
    local out, seen = {}, {}
    for _, e in ipairs(items) do
        local n = (e.n or 0) + (adj[e.id] or 0)
        seen[e.id] = true
        if n > 0 then out[#out + 1] = { id = e.id, n = n } end
    end
    for id, d in pairs(adj) do
        if not seen[id] and d > 0 then out[#out + 1] = { id = id, n = d } end
    end
    return out
end

-- OT3-278 (containers): THE SERVER ASKS THE HOLDER FOR A FIRST SEED. Only the holder's copy may
-- become a container's first contents (worldstate.ts containerOpen), and nothing here opened a
-- chest, a plant or a merchant by itself -- so a player's first open in a cell this peer holds
-- got no state at all. The answer is the ordinary first-opener read of OUR copy, at once (the
-- peer has no window to wait for: its cells are loaded), one-shot like a script-op read.
--
-- OT3-678: THE ASK MAY NAME A COPY (`vphase`). A quest moved R to another cell for a character,
-- and this peer stands a copy of R there for that character's phase (variants.lua, a row with
-- `from`). The character's open of R is about THAT body; resolved as before, the ask found the
-- original (alive, in its home cell) and the answer was filed under the home cell, so the opener
-- never got a state: no barter with a relocated merchant, no loot from one killed (s460:
-- Brallion's ring). The copy has no address of its own (never a net id), so the answer names the
-- original plus `vphase`, like every report about a copy -- and it is read and sent HERE, not on
-- the next update: the server asks for a dead copy's corpse just before the cell state that
-- takes the body away. No copy of that ref in that phase: nothing is said, never the original's.
function objects.variantSeedAnswer(data)
    local obj = variants.resolve(data)
    local orig, cellKey = nil, nil
    if obj then orig, cellKey = variants.originalOf(obj) end
    if not (obj and orig and cellKey) then return nil end
    local live = false
    if types.Actor.objectIsInstance(obj) then
        local okd, dead = pcall(function() return types.Actor.isDead(obj) end)
        live = not (okd and dead)
    end
    local snapshot = snapshotContainer(obj, live)
    if not snapshot then return nil end
    local body = { ref = orig, cellKey = cellKey, vphase = data.vphase, contents = countsToItems(snapshot) }
    if live then -- a merchant's purse and restocking entries ride the first open (openContainerNow)
        local okg, g = pcall(function() return types.Actor.getBarterGold(obj) end)
        if okg and type(g) == 'number' then body.gold = g end
        local okr, ids = pcall(function() return obj.type.record(obj).restockingItems end)
        if body.gold ~= nil and okr and ids then
            body.restocking = {}
            for _, id in ipairs(ids) do body.restocking[#body.restocking + 1] = worldmp.toNet(id) end
        end
    end
    return body
end

handlers.MP_ContainerSeedAsk = function(data)
    if not mp.isSystem() then return end
    if data.vphase ~= nil then -- OT3-678
        local body = objects.variantSeedAnswer(data)
        if body then
            mp.sendEvent('ContainerOpen', body)
        else
            print('[mp] container seed ask: no copy of that ref in phase ' .. tostring(data.vphase) .. ' here, nothing answered')
        end
        return
    end
    local obj = resolveBody(data)
    if not (obj and obj:isValid()) then
        print('[mp] container seed ask: ref not resolvable here, the server falls back')
        return
    end
    -- Finding 780: THE BODY OF AN ACTOR A QUEST BROUGHT IN. It is the killers' alone, and the next
    -- message from the server stands this one object up again, so it is read and answered HERE (as a
    -- copy's is, above), under the ask's own number.
    if data.corpse ~= nil then
        local snapshot = snapshotContainer(obj, true)
        if snapshot then
            mp.sendEvent('ContainerOpen', { ref = data.ref, cellKey = data.cellKey, corpse = data.corpse, contents = countsToItems(snapshot) })
        end
        return
    end
    local live = false
    if types.Actor.objectIsInstance(obj) then
        local okd, dead = pcall(function() return types.Actor.isDead(obj) end)
        live = not (okd and dead) -- a living actor is asked about for its barter stock
    end
    if not lootStore(obj, live) or containerOpenPending[obj.id] then return end
    -- OT3-655: A CONTAINER'S LEVELLED LOOT ROLLS WHEN IT IS RESOLVED, and nothing resolved it here.
    -- The engine fills a container with its fixed items only (fillNonRandom) and rolls its
    -- levelled lists at the first resolve(): on a client the Container window does that, and the
    -- peer has no window. Its seed read saw the fixed items alone, and that seed is the world's:
    -- every barrel, crate and chest of a held cell opened without its random_* loot (one that
    -- holds only levelled lists: empty, for everyone). Resolved first, the roll is the holder's,
    -- at the lowest level of the avatars in the cell (OT3-599). A no-op on a resolved store; an
    -- actor's inventory fills at load and is not touched.
    if types.Container.objectIsInstance(obj) then
        pcall(function() types.Container.content(obj):resolve() end)
    end
    containerOpenPending[obj.id] = { obj = obj, at = core.getRealTime(), live = live or nil, once = true }
end

handlers.MP_ContainerUpdate = function(data)
    if data.vphase ~= nil then
        -- Finding 740: the pack of one character's copy of a follower (the peer only). Never the
        -- original: everybody else meets that one, and a sword handed to a companion was laid on it.
        local d = data.delta or {}
        if not mp.isSystem() or type(d.itemId) ~= 'string' or type(d.dn) ~= 'number' then return end
        local copy = variants.packDelta(data, d.itemId, d.dn)
        if copy then applyContainerDelta(copy, d.itemId, d.dn, type(d.st) == 'table' and d.st or nil) end
        return
    end
    local obj = resolveBody(data)
    local key = data.net and netKey(data.net) or (obj and refKeyOfObj(obj))
    applyMerchantGold(obj, data.gold)
    local delta = data.delta or {}
    -- A purse-only update (a merchant's gold refill, #165) carries no item: nothing to track
    -- (objects.lua:942 'table index is nil' failed s160-s162 in #106).
    if key and type(delta.itemId) == 'string' then
        local tracked = containerData[key] or { items = {}, seq = 0 }
        tracked.items[delta.itemId] = math.max(0, (tracked.items[delta.itemId] or 0) + (delta.dn or 0))
        tracked.seq = data.stateSeq or tracked.seq
        containerData[key] = tracked
    end
    -- Our own committed op comes back as an Update too (single apply path server-side);
    -- the native transfer already happened locally — consume instead of double-applying.
    -- ONLY AN ANSWERED OP: our Result always precedes our own Update (worldstate.ts containerOp),
    -- so an unanswered one is somebody else's win. Consumed, it ate the op that our "gone"
    -- needed to undo the local take, and the loser of the race kept a duplicate.
    for opId, op in pairs(pendingOps) do
        if op.resolved and op.key == key and op.itemId == delta.itemId
            and ((op.op == 'take' and (delta.dn or 0) < 0) or (op.op == 'put' and (delta.dn or 0) > 0)) then
            pendingOps[opId] = nil
            return
        end
    end
    -- OT3-278: and nothing to apply. A purse-only update during an open barter reached
    -- applyContainerDelta with no item and threw "table index is nil" on the watch's expect.
    if obj and type(delta.itemId) == 'string' then
        -- OT3-617: our own unreported move first (MP_ContainerState). Two players buy the shop's
        -- only coin: the winner's Update reaches the loser after the loser's engine already took
        -- it; the -1 removed nothing, the expected store (baseline - 1) matched the store, and the
        -- loser's take was absorbed into the rebase: never sent, never refused, a second copy.
        local watch = containerWatch[obj.id]
        if watch then guard.entry('containerUpdate.flush', diffContainer, obj, watch) end
        applyContainerDelta(obj, delta.itemId, tonumber(delta.dn) or 0, type(delta.st) == 'table' and delta.st or nil) -- OT3-975
    end
end

-- Finding 1501: a put said again after a dead line was refused, and the chest is out of sight or shows the server's contents
-- again: the piece itself is gone, so it comes back as a new one, with the wear, charge and soul it was put away with. Answers how many.
function objects.returnKept(op, player)
    local localId = worldmp.toLocal(op.itemId)
    local n = op.n - objects.undoPaid(localId, op.n, op)
    local back = reconcile.applyDelta(types.Actor.inventory(player), localId, n, op.stacks, types.Item.itemData, world.createObject)
    if back < n then print('[mp] a refused put could not go back into the pack: ' .. tostring(back) .. ' of ' .. tostring(n) .. ' ' .. tostring(localId)) end
    local watch = op.obj and containerWatch[op.obj.id]
    if watch and watch.pack and back > 0 then watch.pack[localId] = (watch.pack[localId] or 0) + back end
end
-- ...and what a refused take could not find in the pack: it was put away or dropped again on the same dead line. That move is
-- refused next, and then there is nothing to give back (the thing never left where it was taken from).
objects.undoOwed = {}
function objects.undoOwes(localId, n)
    if n <= 0 then return end
    local o, now = objects.undoOwed[localId], core.getRealTime()
    objects.undoOwed[localId] = { n = n + (o and now - o.at <= 20 and o.n or 0), at = now }
end
-- Finding 2514: what the record no longer had when the pack was set to it (reconcile.withStoredPack). The puts and drops of that thing
-- which nobody had answered THEN owe it, together, and no other does: owed by the kind for 20 s, as above, a drop laid down after them
-- and refused came back short. Said anew at every return of the line. `only`: the ids set to the record's count; none: nothing is owed.
objects.short = {} -- local id, lower case -> { n, moves = { [entry of pendingOps, or tempId of a drop] = true } }
function objects.shortIs(only, list)
    if not only then objects.short = {} return end
    for id in pairs(only) do objects.short[string.lower(tostring(worldmp.toLocal(id)))] = nil end
    for _, e in ipairs(list or {}) do
        local id, moves = string.lower(tostring(worldmp.toLocal(e.id))), {}
        for _, op in pairs(pendingOps) do
            if op.op == 'put' and not op.script and not op.resolved and string.lower(tostring(worldmp.toLocal(op.itemId))) == id then moves[op] = true end
        end
        for tempId, obj in pairs(pendingSpawns) do
            local okR, rec = pcall(function() return obj.recordId end)
            if pendingDrops[tempId] and okR and string.lower(tostring(reconcile.packId(rec))) == id then moves[tempId] = true end
        end
        objects.short[id] = { n = e.n, moves = moves }
    end
end
function objects.undoPaid(localId, n, move) -- how many of `n` stay out of the pack; `move`: which one was refused
    local s, use = objects.short[string.lower(tostring(localId))], 0
    if s and move ~= nil and s.moves[move] then
        use = math.min(s.n, n)
        s.n = s.n - use
    end
    local o = objects.undoOwed[localId]
    if not o or core.getRealTime() - o.at > 20 then return use end
    local more = math.min(o.n, n - use)
    o.n = o.n - more
    return use + more
end
handlers.MP_ContainerOpResult = function(data)
    local op = pendingOps[data.opId]
    if not op then return end
    if data.ok then
        -- The server sends the Result FIRST, then the Update broadcast: keep the entry so
        -- the Update-consume can recognize our own echo (removing it here made the echo
        -- re-apply physically, which the watch re-diffed into a fresh op — runaway loop).
        op.resolved = true
        noteBarterOp(op, false)
        return
    end
    pendingOps[data.opId] = nil
    -- OT3-585: A SCRIPT'S ITEM MOVE IS NOT UNDONE ON THE PACK. The engine's report of a script's
    -- AddItem/RemoveItem on this container never touched the player's pack, so the take/put undo
    -- below would remove (or return) an item the player holds for some other reason. The server
    -- refuses it ('script_refused') when the script's claim was not a fact: the container is
    -- trued up to the server's copy, and nothing is said (the player did nothing).
    if op.script then
        print('[mp] script item op not taken: ' .. tostring(data.reason))
        mp.sendEvent('ResyncRequest', { cellKey = deps.ownCellKeyFn() })
        return
    end
    -- Lost the race ("gone"): undo the optimistic local take — the item leaves the player
    -- inventory again, and the container is trued up by the ResyncRequest cell state.
    print('[mp] container op rejected: ' .. tostring(data.reason))
    -- TELL THEM. The undo below removes the item from the player's inventory again, so from
    -- their side a thing they just picked up vanishes on its own. "gone" is the ordinary case
    -- and it is not an error: somebody else reached the container first.
    -- The five the server actually sends (worldstate.ts containerOp): nostate, contained,
    -- gone, rolling, full. `rolling` is the one that most needs saying — with party loot rolls
    -- on, grabbing a rare item refuses the take and starts a roll instead, so silence reads as
    -- the game ignoring you at the exact moment it is doing something interesting.
    if deps.noticeFn then
        local why = {
            gone = 'cl.container.gone',
            rolling = 'cl.container.rolling',
            full = 'cl.container.full',
            contained = 'cl.container.contained',
            bound = 'cl.container.bound',
            nostate = 'cl.container.nostate',
            guest = 'cl.container.guest',
            members = 'cl.container.members', -- OT3-716
            hub_copy = 'cl.container.hub_copy', -- OT3-503
            locked = 'cl.container.locked', -- OT3-272: locked in your world by your quest
            absent_in_phase = 'cl.container.absent_in_phase', -- OT3-273
            unowned = 'cl.container.unowned',
            trade_locked = 'cl.container.trade_locked',
            refused = 'cl.container.refused',
            detected = 'cl.container.detected', -- OT3-386: the peer's pickpocket roll
            taken = 'cl.container.taken', -- OT3-386: a quest item, once per character
        }
        deps.noticeFn(l10n.msg(why[tostring(data.reason or '')] -- OT3-721: message codes
            or (op.op == 'take' and 'cl.container.take_failed' or 'cl.container.put_failed')))
    end
    if data.reason == 'absent_in_phase' then phaseRefused(op.obj) end
    if op.op == 'take' then
        local player = deps.playerFn()
        if player then
            local localId = worldmp.toLocal(op.itemId)
            local removed = 0
            pcall(function()
                local left = op.n
                for _, item in ipairs(types.Actor.inventory(player):getAll()) do
                    if item.recordId == localId and left > 0 then
                        local take = math.min(left, item.count)
                        item:remove(take)
                        left = left - take
                        removed = removed + take
                    end
                end
            end)
            if op.kept then objects.undoOwes(localId, op.n - removed) end
            if not op.barter then objects.unmarkStolen(player, localId, removed, objects.ownerOf(op.obj)) end
            -- The pack's baseline still holds the +n this take was reported from, and a rebase
            -- keeps the pack's (OT3-529): without this the undo books p=-n, a retake inside
            -- MATCH_WINDOW_S nets against it, no take is sent, and the item sits in our pack while
            -- the server's container still holds it (the mirror of the refused put below).
            local watch = op.obj and containerWatch[op.obj.id]
            if watch and watch.pack and removed > 0 then
                watch.pack[localId] = math.max(0, (watch.pack[localId] or 0) - removed)
                if watch.pack[localId] == 0 then watch.pack[localId] = nil end
            end
        end
    elseif op.op == 'put' then
        -- OT3-278: A REFUSED PUT COMES BACK. The item already left the pack, and the resync below
        -- trues the container up to the server's copy, which never had it: it vanished (a sale
        -- to a full merchant, a bound item into a chest). The object itself moves back, so its
        -- condition and charge come with it.
        local player = deps.playerFn()
        local store = lootStore(op.obj, true)
        if player and op.kept then
            objects.returnKept(op, player)
        elseif player and store then
            local localId = worldmp.toLocal(op.itemId)
            local watch = op.obj and containerWatch[op.obj.id]
            if watch then
                -- Not a take of ours: the watch's next baseline is the store without it.
                local expect = {}
                for id, n in pairs(watch.last or snapshotContainer(op.obj, watch.live) or {}) do expect[id] = n end
                expect[localId] = math.max(0, (expect[localId] or 0) - op.n)
                if expect[localId] == 0 then expect[localId] = nil end
                watch.last = nil; watch.lastSt = nil; watch.rebase = true; watch.nextPoll = core.getRealTime() + CONTAINER_POLL
                watch.expect, watch.expectFrame = expect, frameNo + EXPECT_FRAMES
            end
            local moved = 0
            pcall(function()
                local inv = types.Actor.inventory(player)
                local left = op.n
                for _, item in ipairs(store:getAll()) do
                    if item.recordId == localId and left > 0 then
                        local take = math.min(left, item.count)
                        local piece = take < item.count and item:split(take) or item
                        piece:moveInto(inv)
                        left = left - take
                        moved = moved + take
                    end
                end
            end)
            -- ...and the pack it comes back to is the pack's baseline too: the rebase keeps the
            -- pack's (OT3-529), so this return must not read as a lone take into the pack.
            if watch and watch.pack and moved > 0 then
                watch.pack[localId] = (watch.pack[localId] or 0) + moved
            end
        end
    end
    noteBarterOp(op, true)
    mp.sendEvent('ResyncRequest', { cellKey = deps.ownCellKeyFn() })
end

-- Phase 3.7: authoritative full-cell REPLACE. Unlike WorldCellState (which layers server
-- truth over what we have), this says "discard your view of this cell and adopt mine" —
-- the primitive that makes a reset transparent to a player standing in the room instead
-- of the TES3MP kick-or-desync. Re-enables everything we had disabled, restocks every
-- container to the server's restored contents, then applies the normal state.
handlers.MP_CellSnapshotReplace = function(data)
    -- Anything disabled locally that the snapshot does not list is stale: turn it back on.
    -- Walking the cell (rather than enableWatch) also catches objects a script disabled
    -- before we started watching, which is exactly the state a reset has to undo.
    local disabled = {}
    for _, refKey in ipairs(data.disabled or {}) do disabled[refKey] = true end
    local player = deps.playerFn()
    local cell = player and player.cell
    -- Finding 776: the cell the frame is about. A neighbouring one's showed whoever a quest hides where we stand.
    if cell and type(data.cellKey) == 'string' and shared.cellKeyOf(cell) ~= data.cellKey:lower() then
        local x, y = data.cellKey:match('^(%-?%d+),(%-?%d+)$')
        local ok, named = pcall(function() return x and world.getExteriorCell(tonumber(x), tonumber(y)) or world.getCellByName(data.cellKey) end)
        cell = ok and named or nil
    end
    if cell then
        for _, obj in ipairs(cell:getAll()) do
            if obj:isValid() and not obj.enabled and not disabled[refKeyOfObj(obj)] then
                applyEnabled(obj, true)
            end
        end
    end
    -- Containers in the snapshot carry the RESTOCKED contents, so the normal state apply
    -- (setContainerContents) refills the chest the player is standing in front of.
    data.replaced = true -- finding 773: such a frame does not name `foreign`
    handlers.MP_WorldCellState(data)
end

-- OT3-206: PHASE TAGS ON THE PEER. The server sends the peer every active phase of a cell side
-- by side (server/src/phase/peertags.ts): the refs that differ between phases arrive enabled
-- and listed in phaseRefs with the phase keys they are present in. The engine keeps the tag
-- (mwmp/phases.hpp) and masks collision and AI by it. A ref the new state no longer lists goes
-- back to base (untagged). No phaseRefs -- every unphased cell, and every player client --
-- leaves nothing tagged, exactly as before.
local phaseTagged = {} -- cellKey -> { refKey -> { obj = GameObject, keys = { ... } } }
-- OT3-1165: obj.id -> the cell whose phase view tagged it (its TAG HOME). The tags ride the body
-- wherever it walks (mwmp/phases.cpp keys them by RefNum), but the server names a cell's tag sets
-- (ActorPhaseSets) and judges a viewer's phase key per cell, from the cell that tagged the ref.
-- So actors.lua streams a tagged actor under its tag home, never untagged from a cell that does
-- not know its tags (duma gro-lag2, A's alone, wandered from -9,4 into -9,5 and every client
-- puppeted him there). Peer only, like the tags.
local phaseHome = {}
function objects.phaseHomeOf(obj, id) return phaseHome[id or obj.id] end -- a valid object: no closure at 20 Hz
function objects.anyPhaseHome() return next(phaseHome) ~= nil end
local function applyPhaseRefs(cellKey, phaseRefs)
    if not (mp.isSystem() and mp.setRefPhases) or type(cellKey) ~= 'string' then return end
    local was = phaseTagged[cellKey] or {}
    local now = {}
    if type(phaseRefs) == 'table' then
        for refKey, keys in pairs(phaseRefs) do
            local obj = resolveRefKey(refKey)
            if obj and obj:isValid() and type(keys) == 'table' then
                pcall(mp.setRefPhases, obj, keys)
                now[refKey] = { obj = obj, keys = keys }
                phaseHome[obj.id] = cellKey
            end
        end
    end
    for refKey, e in pairs(was) do
        if not now[refKey] then
            if e.obj:isValid() then pcall(mp.setRefPhases, e.obj, {}) end
            if phaseHome[e.obj.id] == cellKey then phaseHome[e.obj.id] = nil end
        end
    end
    phaseTagged[cellKey] = next(now) and now or nil
    if next(now) then print('[mp] phase refs ' .. objects.phaseDump(cellKey)) end
end

-- "<cellKey>: <refKey>=<k1>+<k2> ..." from the engine's own tags, sorted by refKey.
function objects.phaseDump(cellKey)
    local rows = {}
    for refKey, e in pairs(phaseTagged[cellKey] or {}) do
        local ok, keys = pcall(mp.refPhases, e.obj)
        rows[#rows + 1] = refKey .. '=' .. ((ok and type(keys) == 'table') and table.concat(keys, '+') or '?')
    end
    table.sort(rows)
    return tostring(cellKey) .. ': ' .. table.concat(rows, ' ')
end

-- OT3-278: ONE BAD ENTRY APPLIES NOTHING ELSE WRONG. Each entry of each section runs isolated
-- (guard.entry, '[mp] entry WorldCellState.<section> failed'): an unknown item record or a
-- refused teleport used to throw out of the handler and lose every death, delete, lock, door,
-- container and enabled ref after it in the cell -- on every resend. A section that is not a
-- table at all is skipped (sectionOf), the others still apply.
-- Finding 1162: a state the server built before it heard this page's un-acknowledged script locals must not put them
-- back: `into` (refKey -> name -> value, may be nil) takes ours where it names the same local.
local function oursOverMembers(cellKey, into)
    if type(into) ~= 'table' then return end
    for refKey, vars in pairs(outbox.pendingMembers(cellKey)[cellKey] or {}) do
        for name, value in pairs(vars) do
            if type(into[refKey]) == 'table' and into[refKey][name] ~= nil then into[refKey][name] = value end
        end
    end
end

local function sectionOf(t) return type(t) == 'table' and t or {} end

-- OT3-1676: crossState= on the page's [telemetry] line: real ms from this client's cell change
-- (global.lua puppetTick, the moment it tells the server) to the server's WorldCellState for that
-- cell being applied. Published as running totals 'n:ms' (state.crossState); the page takes the 5 s
-- delta. Only the first state for the new cell counts; a later resend or a neighbour cell does not.
local crossState = { key = nil, t0 = 0, n = 0, ms = 0 }
function objects.noteCellChange(key)
    crossState.key = key ~= nil and string.lower(tostring(key)) or nil
    crossState.t0 = core.getRealTime()
end
local function noteCellStateApplied(cellKey)
    if crossState.key == nil or type(cellKey) ~= 'string' or string.lower(cellKey) ~= crossState.key then return end
    crossState.key = nil
    crossState.n = crossState.n + 1
    crossState.ms = crossState.ms + math.max(0, (core.getRealTime() - crossState.t0) * 1000)
    pcall(function() mp.set('crossState', tostring(crossState.n) .. ':' .. tostring(math.floor(crossState.ms + 0.5))) end)
end

-- A cell state names everything still held in its cell (`hold`: refKey -> own); the rest is ours again,
-- as our scripts left it, before the state's own lists are laid over it.
function objects.releaseHeld(cellKey, hold)
    local gone = {}
    for _, h in pairs(heldRefs) do
        if h.cellKey == cellKey and h.obj:isValid() and hold[refKeyOfObj(h.obj)] == nil then gone[#gone + 1] = h.obj end
    end
    for _, obj in ipairs(gone) do
        local own = releaseView(obj)
        if own ~= nil then applyEnabled(obj, own) end
    end
end
handlers.MP_WorldCellState = function(data)
    local named = {}
    for _, place in ipairs(sectionOf(data.placed)) do
        guard.entry('WorldCellState.placed', function()
            -- Finding 445: the peer's own named body, in a cell it takes again.
            local had = place.actor and place.netId and mp.isSystem() and netToObj[place.netId]
            place.standing = true -- OT3-2680: it was here before us
            handlers.MP_ObjectPlace(place)
            if place.actor and place.netId then named[place.netId] = true end
            if had and deps.netActorHeldFn then deps.netActorHeldFn(had, place.netId, data.cellKey) end
        end)
    end
    -- COPIES THE WORLD NO LONGER HAS. A peer restart or a cell release purges the named actors
    -- (worldstate.ts purgeNamedActors) with deletes only to whoever heard that cell then; anyone
    -- else kept a nix-hound or cliff racer nothing streams (npcNoPose, prod 2026-10-23). The full
    -- list (actorsComplete: the server did not trim it) says which of ours are still real.
    -- Never on the peer: its named actors are the originals, not copies.
    if data.actorsComplete == true and data.cellKey and not (mp.isSystem()) then
        dropStalePrev(data.cellKey) -- OT3-611
        local purge = {}
        for netId, obj in pairs(netToObj) do
            guard.entry('WorldCellState.actorsComplete', function()
                if not named[netId] and obj:isValid() and netSpawned[obj.id]
                    and types.Actor.objectIsInstance(obj) and cellKeyOfObj(obj) == data.cellKey then
                    purge[#purge + 1] = netId
                end
            end)
        end
        for _, netId in ipairs(purge) do -- not removed inside the pairs() above
            local obj = netToObj[netId]
            netToObj[netId] = nil
            pcall(function() objIdToNet[obj.id] = nil; netSpawned[obj.id] = nil end)
            netActorCount = math.max(0, netActorCount - 1)
            retry.remove(obj)
        end
    end
    -- The dead stay dead for a late arrival (see actors.noteCellDeaths). Called with an empty
    -- list too: the holder waits for the record itself before streaming bars (#431).
    if deps.cellDeathsFn then guard.entry('WorldCellState.deaths', deps.cellDeathsFn, data.cellKey, data.deaths or {}, data.raised) end
    for _, refKey in ipairs(sectionOf(data.deleted)) do
        guard.entry('WorldCellState.deleted', function()
            local obj = resolveRefKey(refKey)
            if obj and obj:isValid() and not recentPickups[obj.id] and inWorld(obj) then
                local netId = objIdToNet[obj.id]
                if netId then
                    netToObj[netId] = nil
                    objIdToNet[obj.id] = nil
                end
                retry.remove(obj)
            end
        end)
    end
    for refKey, m in pairs(sectionOf(data.moved)) do
        guard.entry('WorldCellState.moved', function()
            local obj = resolveRefKey(refKey)
            if obj and obj:isValid() and inWorld(obj) then
                retry.teleport(obj, cellArgFor(data.cellKey), util.vector3(m.x, m.y, m.z), nil,
                    { rotation = util.transform.rotateZ(m.rotZ or 0) })
            end
        end)
    end
    for refKey, lockInfo in pairs(sectionOf(data.locks)) do
        guard.entry('WorldCellState.locks', function()
            local obj = resolveRefKey(refKey)
            if obj and obj:isValid() and types.Lockable.objectIsInstance(obj) then
                lockWatch[obj.id] = nil
                poll.know(scriptLockWatch, obj.id, lockInfo.lockLevel or false)
                if lockInfo.lockLevel then
                    pcall(function() types.Lockable.lock(obj, lockInfo.lockLevel) end)
                else
                    pcall(function() types.Lockable.unlock(obj) end)
                end
            end
        end)
    end
    for refKey in pairs(sectionOf(data.traps)) do -- OT3-366
        guard.entry('WorldCellState.traps', function()
            local obj = resolveRefKey(refKey)
            if obj and obj:isValid() then removeTrap(obj) end
        end)
    end
    for refKey, open in pairs(sectionOf(data.doors)) do
        guard.entry('WorldCellState.doors', function()
            local obj = resolveRefKey(refKey)
            local mine = obj and doorPending[obj.id]
            if mine and mine.sent ~= nil and not mine.heard then return end -- finding 452: older than our touch
            if obj and obj:isValid() and types.Door.objectIsInstance(obj)
                and type(open) == 'boolean' and objects.doorOpens(obj) ~= open then
                -- OT3-2695: it was left so before we came: it stands there, it does not swing before us.
                if mp.standDoor and not mp.isSystem() then pcall(mp.standDoor, obj, open)
                else pcall(function() types.Door.activateDoor(obj, open) end) end
            end
        end)
    end
    -- OT3-271: refs of other cells that stand here for us: moved in before the lists below. Finding 760:
    -- and before what they carry (containers, invDeltas): at a login here nothing had loaded their home cell.
    if type(data.foreign) == 'table' then
        for refKey, m in pairs(data.foreign) do
            guard.entry('WorldCellState.foreign', relocate, refKey, type(m) == 'table' and m.from or nil, data.cellKey, m)
        end
        -- Finding 1142: one of them may be dead (the body of a companion who fell here). At a login its ref
        -- resolves only now that its home is loaded, so the dead are named once more.
        for _, refKey in ipairs(sectionOf(data.deaths)) do
            if data.foreign[refKey] and deps.cellDeathsFn then
                guard.entry('WorldCellState.deaths', deps.cellDeathsFn, data.cellKey, data.deaths)
                break
            end
        end
    end
    for refKey, cont in pairs(sectionOf(data.containers)) do
        guard.entry('WorldCellState.containers', function()
            trackContainerData(refKey, cont.items or {}, cont.stateSeq)
            local obj = resolveRefKey(refKey)
            if obj then
                setContainerContents(obj, cont.items or {})
                objects.giftsInList(obj, sectionOf(data.gifts)[refKey])
            end
        end)
    end
    if not data.replaced then guard.entry('WorldCellState.relocated', objects.settleRelocated, data) end -- finding 773
    if type(data.invDeltas) == 'table' then guard.entry('WorldCellState.invDeltas', objects.applyInvDeltas, data.invDeltas, data.cellKey) end -- OT3-272
    guard.entry('WorldCellState.noDelta', objects.takeBackLaid, data) -- finding 2282
    -- Phase 4: refs a script disabled, and (backlog 218) refs a script re-enabled after a
    -- persisted disable -- a reveal the content files do not know about. Everything absent
    -- from both keeps whatever the content files say.
    for refKey, m in pairs(sectionOf(data.visitors)) do -- OT3-1063 (finding 048)
        guard.entry('WorldCellState.visitors', objects.applyVisitor, refKey, data.cellKey, m)
    end
    for refKey, m in pairs(sectionOf(data.away)) do
        guard.entry('WorldCellState.away', objects.applyAway, refKey, data.cellKey, m)
    end
    guard.entry('WorldCellState.home', objects.homeUnlessFiled, data) -- OT3-1063 (finding 049)
    local hold = sectionOf(data.hold)
    guard.entry('WorldCellState.release', objects.releaseHeld, data.cellKey, hold) -- finding 812
    for _, refKey in ipairs(sectionOf(data.disabled)) do
        guard.entry('WorldCellState.disabled', function()
            local obj = resolveRefKey(refKey)
            -- OT3-271: the home cell hides a ref we relocated: it is not here, leave it where it is.
            if relocated[refKey] ~= nil and relocated[refKey] ~= data.cellKey then obj = nil end
            -- Finding 1460: nor one that walked there with us (a private copy's crossings are no relocation).
            local at = sectionOf(data.elsewhere)[refKey]
            if obj and at ~= nil and deps.bodyCellFn and deps.bodyCellFn(obj) == at then obj = nil end
            if obj and obj:isValid() then
                sayActorEnabled(obj, false, 'cell state')
                applyEnabled(obj, false)
            end
        end)
    end
    for _, refKey in ipairs(sectionOf(data.enabled)) do
        guard.entry('WorldCellState.enabled', function()
            local obj = resolveRefKey(refKey)
            if obj and obj:isValid() then
                applyEnabled(obj, true)
            end
        end)
    end
    for refKey, own in pairs(hold) do -- finding 812: the other way round in the world we see
        guard.entry('WorldCellState.hold', function()
            local obj = resolveRefKey(refKey)
            if obj and obj:isValid() and inWorld(obj) then -- finding 1531
                holdView(obj, own, data.cellKey)
                applyEnabled(obj, own ~= true)
            end
        end)
    end
    guard.entry('WorldCellState.phaseRefs', applyPhaseRefs, data.cellKey, data.phaseRefs)
    guard.entry('WorldCellState.variants', variants.applyCellState, data.cellKey, data.variants) -- OT3-268: phase-only copies (peer only)
    -- M6 per-object script locals: the same apply path as a live MemberVarUpdate (quests.lua),
    -- one call per variable, so a late arrival's scripted objects resume where the cell left off.
    if deps.memberVarFn then
        if not mp.isSystem() then oursOverMembers(data.cellKey, data.memberVars) end -- finding 1162
        for refKey, vars in pairs(sectionOf(data.memberVars)) do
            guard.entry('WorldCellState.memberVars', function()
                local obj = resolveRefKey(refKey)
                if obj then
                    for name, value in pairs(vars) do deps.memberVarFn({ ref = obj, name = name, value = value, replay = true, all = vars, whole = true }) end
                end
            end)
        end
    end
    if deps.cellStateFn then deps.cellStateFn(data.cellKey) end -- finding 1280
    noteCellStateApplied(data.cellKey) -- OT3-1676
    -- Finding 1412: with all of it in place the cell's scripts may run (mwmp/awaitedrecord.hpp).
    if mp.isSystem() and mp.cellRecorded and type(data.cellKey) == 'string' then mp.cellRecorded(data.cellKey) end
end

-- Finding 1412, sim peer only: THE RECORD OF EVERY CELL THIS ENGINE HAS JUST LOADED. SimAnchors only asks for
-- a cell; the grant's own ResyncRequest is answered before a slow one is loaded, and what it says about refs that
-- are not here is dropped. The first living actor of the cell asked again (actors.lua broadcastCell), so a crypt or a
-- vault with nobody alive in it never got its locks, doors and script memories back. The engine holds the
-- cell's scripts until the answer is applied.
function objects.askRecords()
    if not (mp.isSystem() and mp.takeLoadedCells) then return end
    for _, cellKey in ipairs(mp.takeLoadedCells()) do mp.sendEvent('ResyncRequest', { cellKey = cellKey }) end
end

-- OT3-723: MIRROR THE CHARACTER'S VIEW INTO THIS ENGINE. World::enable records a script note
-- only when the ref WAS disabled here, and this engine never ran Startup: a cell it has not
-- loaded holds every ref at the content default (enabled), whatever the world's base or the
-- character's facts say, so a quest script's Enable there (a gate on a global, a day counter, a
-- distance) changed nothing and was never reported. The server sends the refs some script
-- Enables that are OFF in the character's view, for the cells their screen does not show:
--   { full = true, cells = { cellKey = { refKey, ... } } }  at join: these off, every other
--                                                          ref this mirror held off back on;
--   { cells = { cellKey = { refKey = bool } } }            one fact of theirs changed it.
-- A cell's store is loaded (as a global script's cell:getAll does) only to switch a ref OFF: a
-- ref of a store not loaded stands at the content default already. Each apply is a network
-- apply (applyEnabled: muted, never reported back). The cell state still governs a cell when it
-- loads (same view). Never on the sim peer, never a chargen cell, never a relocated ref.
local function applyViewCell(cellKey, refs)
    if type(cellKey) ~= 'string' or isChargenCell(cellKey) or type(refs) ~= 'table' then return end
    local loaded = false
    for refKey, on in pairs(refs) do
        guard.entry('PhaseView.ref', function()
            if type(refKey) ~= 'string' or type(on) ~= 'boolean' or relocated[refKey] ~= nil then return end
            local obj = resolveRefKey(refKey)
            if not on and not (obj and obj:isValid()) and not loaded then
                loaded = true
                loadCellStore(cellKey)
                obj = resolveRefKey(refKey)
            end
            if on then viewOff[refKey] = nil else viewOff[refKey] = cellKey end
            if not (obj and obj:isValid() and inWorld(obj)) then return end
            if (obj.enabled == true) ~= on then
                viewMuting[obj.id] = true
                applyEnabled(obj, on)
                if on then viewStats.on = viewStats.on + 1 else viewStats.off = viewStats.off + 1 end
            end
        end)
    end
    viewStats.cells = viewStats.cells + 1
end

-- Finding 117 (OT3-1580): the character's own locals of refs a client script reads from another
-- cell (Therdon2Script at the smithy reads Therdon's `change`, filed under the tavern). They come
-- with the full PhaseView (`members`): the cell's store is loaded, the ref resolved, and each local
-- set by the same path as a cell-state replay, so the script reads the character's value after a
-- relog instead of 0. The cell state replays them again when the cell loads (same values).
local function applyViewMembers(cellKey, refs)
    if type(cellKey) ~= 'string' or isChargenCell(cellKey) or type(refs) ~= 'table' or not (deps and deps.memberVarFn) then return end
    local loaded = false
    for refKey, vars in pairs(refs) do
        guard.entry('PhaseView.members', function()
            if type(refKey) ~= 'string' or type(vars) ~= 'table' then return end
            local obj = resolveRefKey(refKey)
            if not (obj and obj:isValid()) and not loaded then
                loaded = true
                loadCellStore(cellKey)
                obj = resolveRefKey(refKey)
            end
            if not (obj and obj:isValid()) then return end
            for name, value in pairs(vars) do
                if type(name) == 'string' and type(value) == 'number' then
                    deps.memberVarFn({ ref = obj, name = name, value = value, replay = true, all = vars })
                    viewStats.members = viewStats.members + 1
                end
            end
        end)
    end
end

-- Finding 1162: what the closed page's stored tail holds of objects' own locals (cellKey -> refKey -> name -> value).
function objects.applyMemberTail(cells)
    for cellKey, refs in pairs(cells) do applyViewMembers(cellKey, refs) end
end

handlers.MP_PhaseView = function(data)
    if mp.isSystem() or type(data) ~= 'table' or type(data.cells) ~= 'table' then return end
    if data.full == true then
        viewQueue = {} -- a newer full view replaces everything still queued
        local listed = {}
        for cellKey, list in pairs(data.cells) do
            if type(cellKey) == 'string' and type(list) == 'table' then
                local refs = {}
                for _, refKey in ipairs(list) do
                    if type(refKey) == 'string' then refs[refKey] = false; listed[refKey] = true end
                end
                viewQueue[#viewQueue + 1] = { cellKey = cellKey, refs = refs }
            end
        end
        -- What this mirror held off and the new view does not: back on (a reconnect's newer view).
        local back = {}
        for refKey, cellKey in pairs(viewOff) do
            if not listed[refKey] then
                back[cellKey] = back[cellKey] or {}
                back[cellKey][refKey] = true
            end
        end
        for cellKey, refs in pairs(back) do viewQueue[#viewQueue + 1] = { cellKey = cellKey, refs = refs } end
        if type(data.members) == 'table' then -- finding 117 (OT3-1580)
            for cellKey, refs in pairs(data.members) do
                if type(cellKey) == 'string' and type(refs) == 'table' then
                    oursOverMembers(cellKey, refs) -- finding 1162
                    -- OT3-1580: first, ahead of the 150-odd far cells: the arrival cell's scripts
                    -- read these as soon as the restore gate opens.
                    table.insert(viewQueue, 1, { cellKey = cellKey, members = refs })
                end
            end
        end
        viewStats.full = viewStats.full + 1
        print('[mp] phase view: ' .. tostring(#viewQueue) .. ' cells queued')
        return
    end
    for cellKey, refs in pairs(data.cells) do
        if type(cellKey) == 'string' and type(refs) == 'table' then
            viewQueue[#viewQueue + 1] = { cellKey = cellKey, refs = refs }
        end
    end
    viewStats.deltas = viewStats.deltas + 1
end

-- A few cells per frame: a join's view loads cell stores like a new game's Startup does.
function objects.viewTick()
    if #viewQueue == 0 then return 0 end
    local n = 0
    while n < VIEW_CELLS_PER_TICK and #viewQueue > 0 do
        local e = table.remove(viewQueue, 1)
        if e.members then applyViewMembers(e.cellKey, e.members) else applyViewCell(e.cellKey, e.refs) end
        n = n + 1
    end
    if #viewQueue == 0 then
        print('[mp] phase view applied: cells=' .. tostring(viewStats.cells) .. ' off=' .. tostring(viewStats.off) .. ' on=' .. tostring(viewStats.on))
    end
    return n
end

-- Finding 2541: MWScript is let go with the login's last word (MP_RestoreDone), however much of the queue above is left. What
-- the scripts of the cells we stand among remember is set before that: a character with many such cells had their own
-- room's turn come some frames after its scripts had begun from zero. `home`: where the login is about to put them. A new page
-- still stands in the boot room then (bootroom.lua), and the scripts of home begin with the first frame there.
function objects.viewMembersNear(home)
    local own = deps and deps.ownCellKeyFn and deps.ownCellKeyFn() or nil
    local okP, here = pcall(function() return cellKeyOfObj(deps.playerFn()) end)
    if not okP then here = nil end
    for i = #viewQueue, 1, -1 do
        local e = viewQueue[i]
        if e.members and (e.cellKey == here or e.cellKey == own or e.cellKey == home or shared.cellsVisible(here, e.cellKey)
                or shared.cellsVisible(own, e.cellKey) or shared.cellsVisible(home, e.cellKey)) then
            table.remove(viewQueue, i)
            applyViewMembers(e.cellKey, e.members)
        end
    end
end

-- For the tests and the scenario probe: what the mirror did, and whether refKey is held off by it.
-- Finding 130 (OT3-1594): a content ref in a cell that may not be loaded (its store is loaded the
-- way applyViewMembers does), for quests.lua's cross-cell member-write watches.
function objects.resolveInCell(cellKey, refKey)
    if type(refKey) ~= 'string' then return nil end
    local obj = resolveRefKey(refKey)
    if obj and obj:isValid() then return obj end
    loadCellStore(cellKey)
    obj = resolveRefKey(refKey)
    if obj and obj:isValid() then return obj end
    return nil
end

-- Finding 498 (OT3-1882): THE FAR CHESTS OUR SCRIPTS COUNT, at join and before GlobalScriptsSync. A chest's
-- contents reach this engine with its cell's state only, so after a relog boneScript (a global) counted the
-- content default in Jeanne's shop from anywhere and ended EB_Bone; staceyScript in Vivec saw nothing in the
-- chest at Ghostgate. The server sends our own copy of each; the store is loaded and written where it is.
-- The adds land a frame or more later: quests.lua holds the scripts' locals back until they have.
local farContainers = {} -- obj.id -> true, or the frame its things were laid in
handlers.MP_FarContainers = function(data)
    if mp.isSystem() or type(data) ~= 'table' or type(data.c) ~= 'table' then return end
    for _, row in ipairs(data.c) do
        if type(row) == 'table' and type(row.cellKey) == 'string' and type(row.ref) == 'string' then
            local obj = objects.resolveInCell(row.cellKey, row.ref)
            if obj then
                farContainers[obj.id] = true
                guard.entry('FarContainers', setContainerContents, obj, row.items or {})
            else print('[mp] far container ' .. row.ref .. ' of "' .. row.cellKey .. '" not found') end
        end
    end
    -- Finding 2282: a chest nobody has opened on the server yet: only what our quests laid into it, as a cell state's invDeltas.
    for _, row in ipairs(type(data.laid) == 'table' and data.laid or {}) do
        if type(row) == 'table' and type(row.cellKey) == 'string' and type(row.ref) == 'string' and type(row.items) == 'table' then
            local obj = objects.resolveInCell(row.cellKey, row.ref)
            if obj then
                farContainers[obj.id] = reconcile.generation()
                guard.entry('FarContainers.laid', objects.applyInvDeltas, { [row.ref] = row.items }, row.cellKey)
            end
        end
    end
end
function objects.farContainersSettled()
    for id in pairs(farContainers) do
        if containerRedo[id] or farContainers[id] == reconcile.generation() then return false end
        farContainers[id] = nil
    end
    return true
end

function objects.viewMirror(refKey)
    local s = { full = viewStats.full, deltas = viewStats.deltas, cells = viewStats.cells, off = viewStats.off,
        on = viewStats.on, members = viewStats.members, queued = #viewQueue }
    if refKey ~= nil then s.held = viewOff[refKey] ~= nil end
    return s
end

-- Inbound side of the chargen sanctuary: any server-pushed object state addressed to a
-- tutorial cell is dropped before it can clobber the chargen script's props (the persisted
-- "papers were taken" delta being the poster child). Ops without a cellKey pass through.
for name, fn in pairs(handlers) do
    handlers[name] = function(data)
        if type(data) == 'table' and data.cellKey ~= nil and isChargenCell(data.cellKey) then return end
        return fn(data)
    end
end

objects.handlers = handlers
-- OT3-307: a world script's pose, sound and message from the peer (scripts/mp/scriptfx.lua).
for name, fn in pairs(scriptfx.handlers) do handlers[name] = fn end
objects.scriptfx = scriptfx

-- ---------------------------------------------------------------- script notes

-- OT3-283: `by` is the causing player id from the sim peer's engine (ScriptNote mBy). Only the
-- peer sends it: a human's engine is the causer of what its own scripts do.
local function causerArg(by)
    if not mp.isSystem() then return nil end
    by = tonumber(by)
    if by == nil or by <= 0 then return nil end
    return math.floor(by)
end

-- WHAT A SCRIPT DID THAT THE OWN-CELL POLL CANNOT SEE (mp.takeScriptNotes, backlog 213/214/218).
-- The engine records every Enable/Disable at its one choke point (World::enable), so a Startup
-- or dialogue script toggling a ref in a cell the player has never visited is reported under
-- THE OBJECT's cell -- the object itself may not even resolve here (no cell loaded), and the
-- relay needs only its id and that key. And a PlaceAtPC actor the client declined to build
-- (localSpawns off) is asked of the server, which has the holder spawn it (mpQuestSpawn).
-- OT3-869: THE ECHO MUTE IS DECIDED WHEN THE NOTE LEAVES THE ENGINE, not when the meter sends it.
-- avatars.lua meters notes at NOTE_SENDS_PER_SEC, so a cell that activates with a busy second
-- (Fort Frostmoth: 8 intact walls and 11 ruins toggled in one frame) holds most of its enable
-- notes for a second or more. The 1 Hz enable poll ran meanwhile: its first sighting of a wall
-- the script had just disabled took `false` as the baseline, and of a ruin the view had held off
-- it reported the enable itself (no script). When the held notes were sent, enableWatch already
-- matched them, so they read as a network apply's echo and were dropped: A's journal hid 6 of 8
-- walls on A's engine and the server never got A's `disabled` facts. avatars.lua claims each
-- enable note here as it is taken (claimEnableNote) and the send later trusts that verdict.
-- Returns true when the note is a real change to forward, false when it is muted or unusable.
function objects.claimEnableNote(n)
    if n._claimed ~= nil then return n._claimed end
    local obj = n.ref
    if not obj or type(n.cellKey) ~= 'string' or n.cellKey == '' then n._claimed = false; return false end
    if n.held then n._claimed = true; return true end -- finding 812: the ref here did not change
    local on = n.on == true
    -- OT3-855: a stale network apply landing over the script toggle that overtook it. Decided
    -- here, as the note is taken (OT3-869), so a note the meter holds cannot outlive the window.
    if staleApplyLanded(obj, on) then takeEcho(obj, on); n._claimed = false; return false end
    -- enableWatch is the echo mute: a network apply (MP_ObjectEnabled) writes the value
    -- before touching the object, so its own World::enable note reads as already known.
    -- OT3-1027: and so is the note of any apply still queued (a later apply of the other value
    -- has already moved the watch). Taken first, so the queue is consumed either way.
    -- OT3-278 diagnostic: a script's Enable/Disable on this engine, forwarded or muted, and
    -- why (sendAddressed logs its own OUTBOUND DROPPED). Rare: one line per toggle.
    local echoed = takeEcho(obj, on)
    local muted = echoed or enableWatch[obj.id] == on
    -- OT3-723: the phase view's own apply in a far cell: muted, and not a log line each.
    if muted and viewMuting[obj.id] then
        viewMuting[obj.id] = nil
        local pend0 = enablePending[obj.id]
        if pend0 and pend0.want == on then enablePending[obj.id] = nil end
        n._claimed = false
        return false
    end
    -- OT3-987: a net object another player or the peer placed is not ours to report (the server
    -- refuses it, object.not_owner): the watch takes the value, so the poll does not either.
    if othersNet(obj) then
        local pendN = enablePending[obj.id]
        if pendN and pendN.want == on then enablePending[obj.id] = nil end
        if not muted then poll.know(enableWatch, obj.id, on) end
        n._claimed = false
        return false
    end
    -- OT3-1080: A FORK'S VARIANT IS THE PEER'S OWN COPY (variants.lua: world.createObject, placed
    -- and enabled for one phase). Its enable is no world state anyone could address: reported, it
    -- was refused here as 'OUTBOUND DROPPED: ObjectEnabled why=unaddressable <npc>' at every fork,
    -- which read like the cause of a bystander's broken view. The server already knows the variant
    -- (it asked for it); nothing goes out and nothing is logged.
    if variants.isVariant(obj) then
        poll.know(enableWatch, obj.id, on)
        n._claimed = false
        return false
    end
    -- FINDINGS 419 AND 450: AN ITEM ON ITS WAY INTO A PACK WAS NOT DISABLED BY ANYBODY. Every item Lua makes
    -- and moves into an inventory leaves the draft cell through World::disable, which notes it.
    -- Nothing can address such an item, so the note was dropped at the send, after it had held a
    -- slot of the 20-a-second meter: every pack restored or avatar dressed held the scripts' own
    -- notes back a second for each 20 stacks. A placed object still waiting for its net id is not
    -- in a pack and has a count, so it passes.
    if not on and addrOf(obj) == nil then
        local okI, inPack = pcall(function() return obj.count == 0 or obj.parentContainer ~= nil end)
        if okI and inPack then n._claimed = false; return false end
    end
    -- OT3-278: the ref usually does NOT resolve here (unloaded cell): obj.recordId needs the
    -- live object and throws "Object is not available"; obj.id does not. Read it guarded.
    local okR, rid = pcall(function() return obj.recordId end)
    print(string.format('[mp] script enable note: %s id=%s on=%s script=%s cell=%s -> %s',
        okR and tostring(rid) or '(not loaded)', tostring(obj.id), tostring(on), tostring(n.script), n.cellKey,
        muted and 'muted (network apply echo)' or 'ObjectEnabled'))
    local pend = enablePending[obj.id]
    if pend and pend.want == on then enablePending[obj.id] = nil end -- OT3-612: it landed
    if muted then n._claimed = false; return false end
    keepScriptValue(obj, on) -- OT3-855: this script's value outlives the apply still in flight
    -- The watch takes the script's value now, so the poll reads no change of its own while the
    -- note waits for the meter (OT3-869).
    poll.know(enableWatch, obj.id, on)
    n._claimed = true
    return true
end

function objects.onScriptNote(n)
    if n.kind == 'enable' then
        if not objects.claimEnableNote(n) then return end
        local obj, on = n.ref, n.on == true
        -- OT3-286: which script did it ("@dialogue:<speaker>" for a dialogue result).
        sendAddressed('ObjectEnabled', obj, { enabled = on, cellKey = n.cellKey, script = n.script, by = causerArg(n.by),
            held = n.held or nil }) -- finding 812
    elseif n.kind == 'spawn' then
        if type(n.recordId) ~= 'string' or type(n.cellKey) ~= 'string' or isChargenCell(n.cellKey) then return end
        -- OT3-278: a script's PlaceAtPC runs once, so its request is held until acknowledged.
        outbox.send('ObjectSpawnRequest', {
            tempId = 0, actor = true, recordId = n.recordId, cellKey = n.cellKey,
            x = n.x, y = n.y, z = n.z, rotZ = 0, count = math.max(1, math.floor(tonumber(n.count) or 1)),
        })
    elseif n.kind == 'confiscate' then
        -- OT3-475: an arrest (or a fine paid) moved stolen goods into the prison's evidence chest
        -- on this engine (MechanicsManager::confiscateStolenItems). The chest is far away and
        -- nobody opened it, so nothing reported it: the goods were gone after the session. The
        -- server files them under this character's own view of that chest.
        objects.noteConfiscated({ n })
    end
end
-- Finding 1536: ALL OF ONE ARREST AT ONCE, up to CONFISCATED_AT_ONCE stacks a message. It was a message a
-- stack, and the server takes 64 a minute: what a thief with a full bag lost beyond that was in no evidence chest. Nor may
-- they wait behind the note meter (20 a second): the server counts goods as held for 5 s after the pack was declared without them.
objects.CONFISCATED_AT_ONCE = 100
function objects.noteConfiscated(notes)
    local open = {} -- chest -> the message being filled; by id, the engine hands out a new object for every note
    local order = {}
    for _, n in ipairs(notes) do
        if n.ref and type(n.recordId) == 'string' and n.recordId ~= '' and type(n.cellKey) == 'string' and n.cellKey ~= '' then
            local at = tostring(n.ref.id) .. '|' .. n.cellKey
            local m = open[at]
            if not m or #m.items >= objects.CONFISCATED_AT_ONCE then
                m = { ref = n.ref, cellKey = n.cellKey, items = {} }
                open[at], order[#order + 1] = m, m
            end
            m.items[#m.items + 1] = { id = worldmp.toNet(n.recordId), n = math.max(1, math.floor(tonumber(n.count) or 1)) }
        end
    end
    for _, m in ipairs(order) do sendAddressed('Confiscated', m.ref, { cellKey = m.cellKey, items = m.items }) end
end

-- WHAT A QUEST SCRIPT DID TO A REF (OT3-286, mwmp/puppets.hpp ScriptNote effect kinds). The
-- engine records every AddItem / RemoveItem on a ref, SetDelete, Lock / Unlock, a script kill
-- (health to 0), a script move (PositionCell, Position, SetPos, Move, MoveWorld, SetAtStart),
-- an AI package that sends an actor somewhere and a StartCombat / StopCombat -- on the client
-- and on the peer. Each goes out as one ScriptEffect {kind, ref|net, cellKey, args, script};
-- the server checks and counts it and does not apply it yet (a later ticket decides where
-- each effect is stored). The state changes themselves still travel as before (the lock
-- poll's ObjectLock, the actor streams), so nothing reported today is reported differently.
local EFFECT_KINDS = {
    additem = true, removeitem = true, setdelete = true, lock = true, unlock = true,
    kill = true, move = true, ai = true, combat = true,
    -- OT3-291: order-only kinds (a client-class script on a puppet; never applied here).
    aisetting = true, cast = true, spell = true, stat = true, resurrect = true,
    werewolf = true, -- OT3-1652: BecomeWerewolf / UndoWerewolf on a puppet NPC
    drop = true, -- OT3-1659: Drop from a puppet's inventory (a freed slave's bracers)
    arm = true, -- OT3-1665: AddItem of a weapon/ammo on a living puppet (Golena Sadri's arrows)
    face = true, -- finding 2681: Face on a puppet (Helseth's court, before the duel)
}
objects.EFFECT_KINDS = EFFECT_KINDS

local function effectArgs(n)
    local k = n.kind
    if k == 'additem' or k == 'removeitem' or k == 'drop' or k == 'arm' then -- drop: OT3-1659, arm: OT3-1665
        return { item = n.recordId, count = math.floor(tonumber(n.count) or 1) }
    elseif k == 'setdelete' then
        return { deleted = n.on == true }
    elseif k == 'lock' or k == 'unlock' then
        return { level = math.floor(tonumber(n.level) or 0) }
    elseif k == 'move' then
        return { x = n.x, y = n.y, z = n.z, rotZ = n.rotZ, destCellKey = n.destCellKey, cellName = n.cellName }
    elseif k == 'ai' then
        return { package = n.recordId, target = n.target, destCellKey = n.destCellKey, x = n.x, y = n.y, z = n.z,
            -- OT3-291: what the holder needs to rebuild the package (wander range, follow time)
            range = (tonumber(n.level) or 0) ~= 0 and math.floor(n.level) or nil,
            duration = (tonumber(n.value) or 0) ~= 0 and n.value or nil,
            sneak = n.on == true or nil, -- finding 2062
            run = n.run == true or nil } -- finding 2680
    elseif k == 'combat' then
        return { on = n.on == true, target = n.target }
    elseif k == 'aisetting' then -- OT3-291: recordId "set:fight" | "mod:hello" ...
        local op, name = tostring(n.recordId or ''):match('^(%a+):(%a+)$')
        -- target: the actor's record, only on a calm of an actor of a cell not loaded here (finding 620)
        return { op = op, setting = name, value = math.floor(tonumber(n.count) or 0), target = n.target }
    elseif k == 'cast' then
        -- Finding 1376: an actor that names itself (GaenorScript's `Cast, gaenor_spell, "Gaenor"`) casts on
        -- itself, the engine's own rule (AiCast). The server refuses a cast at any other actor.
        local own = n.ref and type(n.ref.recordId) == 'string' and type(n.target) == 'string'
            and n.ref.recordId:lower() == n.target:lower()
        return { spell = n.recordId, target = not own and n.target or nil }
    elseif k == 'spell' then
        return { spell = n.recordId, added = n.on == true }
    elseif k == 'face' then -- finding 2681
        return { x = n.x, y = n.y }
    elseif k == 'werewolf' then -- OT3-1652
        return { on = n.on == true }
    elseif k == 'stat' then -- recordId "set:health" | "mod:magicka" | "modcurrent:fatigue"
        local op, name = tostring(n.recordId or ''):match('^(%a+):(%a+)$')
        return { op = op, stat = name, value = tonumber(n.value) or 0 }
    end
    return {}
end
objects.effectArgs = effectArgs

-- OT3-291: AN ORDER IS SENT ONCE, NOT PER FRAME. A client-class script that orders a puppet
-- every frame (`if ( GetDistance player < 300 ) StartCombat player` is the usual shape) leaves
-- one pending note per frame drain; the meter would still let ~20 a second through. An order
-- identical to one sent less than ORDER_REPEAT_S ago is dropped here (the server drops repeats
-- too). Relative orders (ModFight, ModHealth) are never identical by intent and pass.
local ORDER_REPEAT_S = 10
local ORDER_MEMORY = 256
local sentOrders, sentOrderCount = {}, 0 -- key -> { sig, at }
local function orderSig(args)
    local keys = {}
    for k in pairs(args) do keys[#keys + 1] = k end
    table.sort(keys)
    local out = {}
    for _, k in ipairs(keys) do
        local v = args[k]
        out[#out + 1] = k .. '=' .. (type(v) == 'number' and string.format('%.0f', v) or tostring(v))
    end
    return table.concat(out, ',')
end
function objects.orderRepeated(kind, obj, args, now)
    if (kind == 'aisetting' or kind == 'stat') and tostring(args.op or ''):sub(1, 3) == 'mod' then return false end
    -- Finding 634: an AI package replaces the one before, so only the LAST package is repeated: trackerScript's
    -- AiTravel, AiWander (the player lags behind), the same AiTravel are three orders, not two.
    local key = kind .. '|' .. tostring(obj and obj.id) .. '|' .. tostring(args.setting or args.stat or args.spell or '')
    local sig = orderSig(args)
    local prev = sentOrders[key]
    if prev and prev.sig == sig and now - prev.at < ORDER_REPEAT_S then return true end
    if not prev then
        if sentOrderCount >= ORDER_MEMORY then sentOrders, sentOrderCount = {}, 0 end
        sentOrderCount = sentOrderCount + 1
    end
    sentOrders[key] = { sig = sig, at = now }
    return false
end
-- Finding 2424: it died: what a script orders for its next life is no repeat. ColonySpriggan1-4 order the same bare Resurrect
-- after the first and the second death, once each: killed again within ten seconds, she lay there for good.
function objects.forgetOrders(obj)
    local tag = '|' .. tostring(obj and obj.id) .. '|'
    for key in pairs(sentOrders) do
        if key:find(tag, 1, true) then sentOrders[key] = nil; sentOrderCount = sentOrderCount - 1 end
    end
end

-- OT3-272: A QUEST GIFT ON A REF THE SERVER HAS NO ROW FOR (nobody opened that NPC / chest).
-- The cell state then names our world's delta itself (invDeltas = {refKey = {recordId = signed
-- count}}), and our engine's copy is the content file's: lay the delta over it ONCE per page
-- per ref. A fresh engine (relog) starts from the content files again, with a fresh copy of this
-- script; a line that drops and comes back does not (finding 2282); a later cell state lays only what differs, and a ref our own engine changed by script this
-- session already holds its share (onScriptEffect marks it). A row arriving later replaces the
-- local copy with row + delta (the server stops naming the ref here), so nothing doubles.
-- Finding 2282, from the review: by the amounts. A friend's quest took something out again while the line was down: the server says less
-- than what lies there, and only the difference is laid.
-- Finding 2293: WHAT A QUEST GAVE SOMEBODY TO WEAR is this character's own: the shared body on the simulator never has it, so the
-- outfit it names (MP_ActorEquip) must not take it off here. obj.id -> { record id, lower case -> true }. It goes with the page.
objects.gifts = {}
function objects.noteGift(obj, id, given)
    local ok, wear = pcall(function()
        return types.NPC.objectIsInstance(obj) and (types.Armor.records[id] or types.Clothing.records[id]) ~= nil
    end)
    if not ok or not wear then return false end
    local of = objects.gifts[obj.id] or {}
    of[id], objects.gifts[obj.id] = given or nil, of
    return given
end

-- ...and of somebody whose pack the server keeps as a list (somebody opened it: a theft, a trade): the gifts are in that list, and `ids`
-- says which they are. New to this page (a login): the engine is asked to dress them once the list lies in their pack (equipPending).
function objects.giftsInList(obj, ids)
    if type(ids) ~= 'table' or mp.isSystem() then return end
    for _, id in ipairs(ids) do
        local rid = type(id) == 'string' and string.lower(worldmp.toLocal(id)) or nil
        if rid and not (objects.gifts[obj.id] or {})[rid] and objects.noteGift(obj, rid, true) then
            local due = equipPending[obj.id] or { obj = obj, slots = {}, until_ = core.getRealTime() + EQUIP_RESTORE_WINDOW }
            due.gifts, equipPending[obj.id] = due.gifts or {}, due
            due.gifts[rid] = true
        end
    end
end

function objects.layInvDelta(obj, store, laid, delta)
    local want, name = {}, {}
    for id, n in pairs(delta) do
        if type(id) == 'string' and type(n) == 'number' and n == math.floor(n) and n ~= 0 then
            local rid = worldmp.toLocal(id)
            name[string.lower(rid)] = rid
            want[string.lower(rid)] = n
        end
    end
    for rid in pairs(laid.n) do want[rid] = want[rid] or 0 end
    local resolved, dress = false, false
    for rid, n in pairs(want) do
        local had = laid.n[rid] or 0
        local d, mine = n - had, laid.mine[rid] or 0
        if d == 0 then
            laid.mine[rid] = nil
        elseif d * mine < 0 and math.abs(d) <= math.abs(mine) then
            d = 0 -- our own engine did it and the server has not heard of it yet, or counts it elsewhere: it stays
        else
            laid.n[rid], laid.mine[rid] = n, nil
        end
        if d ~= 0 and not resolved then
            resolved = true
            -- OT3-1063 (finding 161): RESOLVED BEFORE THE DELTA, like applyContainerDelta (160). The
            -- refs named here are the ones nobody opened (no server row), so a chest is almost
            -- always unresolved: a quest's removal (item:remove) was undone by the delayed
            -- ContainerStore::remove's resolve() (the record's list refilled), and a gift added
            -- before it in the same pass rolled that refill too. A no-op on an actor's inventory.
            if types.Container.objectIsInstance(obj) then
                pcall(function() store:resolve() end)
            end
        end
        local moved = 0
        pcall(function()
            if d > 0 then
                world.createObject(name[rid] or rid, d):moveInto(store)
                moved = d
            elseif d < 0 then
                local need = -d
                for _, item in ipairs(store:getAll()) do
                    if need <= 0 then break end
                    if string.lower(item.recordId) == rid then
                        local k = math.min(item.count, need)
                        item:remove(k)
                        need = need - k
                        moved = moved - k
                    end
                end
            end
        end)
        -- What was really moved, not what was asked for: five taken out of a chest that holds two are two, and no more come back.
        if d ~= 0 then laid.n[rid] = had + moved end
        if moved ~= 0 and objects.noteGift(obj, rid, laid.n[rid] > 0) and moved > 0 then dress = true end
    end
    -- Finding 2293: the engine dresses whom a script's AddItem gives something, but not whom Lua's moveInto does.
    if dress then guard.step('actors.dressInGifts', require('scripts.mp.actors').dressInGifts, obj) end
end

function objects.applyInvDeltas(deltas, cellKey)
    if mp.isSystem() then return end
    for refKey, delta in pairs(deltas) do
        local obj = (type(refKey) == 'string' and type(delta) == 'table') and resolveRefKey(refKey) or nil
        local store = obj and invLaid[obj.id] ~= true and lootStore(obj, true)
        if store then
            local laid = invLaid[obj.id] or { n = {}, mine = {} }
            laid.obj, laid.cell = obj, cellKey
            invLaid[obj.id] = laid
            objects.layInvDelta(obj, store, laid, delta)
        end
    end
end

-- A cell state that names a chest neither with contents nor with a delta: in our world nothing is laid there any more. Chests only:
-- somebody who walks about may be named by another cell.
function objects.takeBackLaid(data)
    if mp.isSystem() then return end
    local named
    for id, laid in pairs(invLaid) do
        if laid ~= true and laid.cell == data.cellKey and next(laid.n) ~= nil and laid.obj:isValid() and types.Container.objectIsInstance(laid.obj) then
            if not named then
                named = {}
                for _, part in ipairs({ sectionOf(data.containers), sectionOf(data.invDeltas) }) do
                    for refKey in pairs(part) do
                        local obj = resolveRefKey(refKey)
                        if obj then named[obj.id] = true end
                    end
                end
            end
            local store = not named[id] and lootStore(laid.obj, true)
            if store then objects.layInvDelta(laid.obj, store, laid, {}) end
        end
    end
end

function objects.onScriptEffect(n)
    if not EFFECT_KINDS[n.kind] then return false end
    local obj = n.ref
    -- OT3-272: our engine just changed this ref's copy itself: a delta the cell state names for
    -- it later already includes this, so it is not laid over again (applyInvDeltas).
    if (n.kind == 'additem' or n.kind == 'removeitem') and obj and obj.id and not mp.isSystem() then
        local laid, item, count = invLaid[obj.id] or { n = {}, mine = {} }, n.recordId, math.floor(tonumber(n.count) or 1)
        if type(item) == 'string' then objects.noteGift(obj, string.lower(item), n.kind == 'additem') end -- finding 2293
        if laid ~= true and type(item) == 'string' then
            laid.obj, laid.cell, item = obj, n.cellKey, string.lower(item)
            if n.kind == 'removeitem' then count = -count end
            laid.n[item], laid.mine[item] = (laid.n[item] or 0) + count, (laid.mine[item] or 0) + count
        else
            laid = true
        end
        invLaid[obj.id] = laid
    end
    if not obj or type(n.cellKey) ~= 'string' or n.cellKey == '' or isChargenCell(n.cellKey) then return false end
    local by = causerArg(n.by)
    -- OT3-283: the lock poll reports the state a scripted Lock leaves; it carries the same causer.
    if (n.kind == 'lock' or n.kind == 'unlock') and obj.id then lockCauser[obj.id] = by end
    local args = effectArgs(n)
    if n.order == true then
        -- OT3-291: the engine did not apply this to the puppet (ordersPuppet); the server
        -- forwards it to the holder as ScriptOrder. Only a client issues orders, and an order
        -- repeated every frame goes out once (orderRepeated).
        if mp.isSystem() then return false end
        if objects.orderRepeated(n.kind, obj, args, core.getRealTime()) then return false end
        args.order = true
    end
    return sendAddressed('ScriptEffect', obj, {
        kind = n.kind, cellKey = n.cellKey, args = args, script = n.script, by = by,
    })
end

-- ---------------------------------------------------------------- tick

-- Finding 1890: THE TAKE BEFORE ITS REPORT. The player script sees a gain on a 0.25 s beat of its own, a chest is looked into on
-- another, so about every second report went out before the take it tells of. A line that died between the two left the server with
-- a gain from nowhere, and the take said again after it brought the same thing a second time. global.lua asks for this first.
-- A chest whose contents the server has just replaced is looked into as well, when what it will hold is known (watch.expect):
-- diffContainer waits for the frame they land in by itself. Without that nothing was said for a look's time after the first open
-- of a chest. One nobody watches yet (CONTAINER_OPEN_DELAY) is opened now, once something has gone out of it into the pack.
function objects.takesFirst()
    if objects.takesFirstAt == frameNo then return end
    objects.takesFirstAt = frameNo
    local early, pack = nil, nil
    for id, pending in pairs(containerOpenPending) do
        local moved = harvestTaken[id] ~= nil
        if not moved and pending.contents and pending.pack and not containerWatch[id] and pending.obj:isValid() then
            pack = pack or packSnapshot()
            moved = select(2, objects.preArmContents(snapshotContainer(pending.obj, pending.live), pending.contents, pending.pack, pack))
        end
        if moved then early = early or {}; early[#early + 1] = id end
    end
    for _, id in ipairs(early or {}) do guard.entry('containerOpenPending.first', objects.openPendingNow, id, core.getRealTime()) end
    for _, watch in pairs(containerWatch) do
        -- (Some frames later than the regular look may: a big chest is filled in several passes, and half full it reads as taken out of.)
        if (watch.last and not watch.rebase or watch.expect and frameNo >= watch.expectFrame + EXPECT_FRAMES) and watch.obj:isValid() then
            watch.nextPoll = core.getRealTime() + CONTAINER_POLL
            guard.entry('containerWatch.first', diffContainer, watch.obj, watch)
        end
    end
end

-- A deferred open whose time has come: told to the server, and its watch armed.
function objects.openPendingNow(id, now)
    local pending, hadWatch = containerOpenPending[id], containerWatch[id]
    containerOpenPending[id] = nil
    openContainerNow(pending.obj, now, pending.live, pending.pack, pending.pick, pending.contents, pending.gold, pending.script)
    -- OT3-72: a script-op first report is a one-shot canonical read, not a window.
    if pending.once and not hadWatch then containerWatch[id] = nil end
end

function objects.tick(now)
    frameNo = frameNo + 1
    -- OT3-278: each section runs isolated (guard.step, '[mp] onUpdate tick objects.<section>
    -- failed'): the tick was one chain, so a stored object that could not be read in one
    -- section cut every later one short, frame after frame.
    guard.step('objects.containerRedo', function()
        -- Finish container rewrites whose adds have landed since (setContainerContents).
        for id, redo in pairs(containerRedo) do
            if redo.gen < reconcile.generation() then
                redo.again = true
                if redo.obj:isValid() then setContainerContents(redo.obj, redo.items) end
                if containerRedo[id] == redo then containerRedo[id] = nil end -- nothing was applied: gone
            end
        end
    end)
    guard.step('objects.askRecords', objects.askRecords) -- finding 1412
    guard.step('objects.viewTick', objects.viewTick) -- OT3-723
    guard.step('objects.enablePoll', function()
        -- Phase 4: watch the player's cell for scripted enable/disable. Cheap (a boolean read
        -- per object at 1 Hz) and only for the cell we are standing in. The fallback behind
        -- onScriptNote above, for an engine baked before the choke-point hook existed.
        if now >= poll.at then
            poll.at = shared.nextBeat(now, 'poll')
            local player = deps.playerFn()
            local cell = player and player.cell
            if cell then
                local peer = mp.isSystem()
                local function keyOf(c) return c.isExterior and (c.gridX .. ',' .. c.gridY) or c.name end
                -- Finding 712: these reads were the longest Lua a client ran: 650 objects of Seyda Neen
                -- in one frame, every second, to find them as they were. Forgotten first, so a poll that
                -- throws reads everything the next time, as it did. A cell of an earlier poll is read
                -- again too: an object carried there and back may have been read elsewhere meanwhile.
                local before, settled = poll.stamps, {}
                poll.stamps = {}
                local function unchanged(c, key, own)
                    local stamp = not peer and mp.cellWatch and mp.cellWatch(c, own) or nil
                    settled[key] = stamp
                    return stamp ~= nil and before[key] == stamp
                end
                local ownKey = keyOf(cell)
                local ownStamp = 'own ' .. ownKey
                local ownSame = unchanged(cell, ownStamp, true)
                for _, obj in ipairs(ownSame and {} or cell:getAll()) do
                    if obj:isValid() and not types.Player.objectIsInstance(obj) then
                        local on = obj.enabled
                        local was = enableWatch[obj.id]
                        -- OT3-612: a network apply still in flight is not this player's change.
                        local pend = enablePending[obj.id]
                        -- OT3-855: the stale apply landed before its note was read: undo it here.
                        if pend and staleApplyLanded(obj, on) then
                            on, pend = was, nil
                        end
                        if pend then
                            pend.polls = pend.polls + 1
                            if on == pend.want or pend.polls >= ENABLE_PENDING_POLLS then
                                enablePending[obj.id] = nil
                            else
                                on = was -- read as unchanged until it lands
                            end
                        end
                        if was == nil then
                            enableWatch[obj.id] = on -- first sighting: baseline, never reported
                        elseif was ~= on then
                            enableWatch[obj.id] = on
                            -- A client-local body (a puppet being retired: retry.remove disables it
                            -- when the remove is refused mid-teleport) has no wire address and is
                            -- nobody's scripted change. This poll is not a player action, so it is
                            -- skipped rather than logged as OUTBOUND DROPPED on every join.
                            -- OT3-987: nor a net object another player or the peer placed.
                            if addrOf(obj) and not othersNet(obj) then
                                sendAddressed('ObjectEnabled', obj, { enabled = on })
                            end
                        end
                        if enablePending[obj.id] then settled[ownStamp] = nil end -- to be counted again
                    end
                end
                -- Locks, over the 3x3 (doors and containers only, so it stays cheap): the door a
                -- script locks is often in the NEXT cell over from where the player stands --
                -- an exterior loads its neighbours, and a village straddles a cell line.
                -- On the peer, every held cell too (the dummy's 3x3 is not where the NPCs are).
                local cells, seen = { cell }, { [ownKey] = true }
                local function addCell(c)
                    local k = keyOf(c)
                    if not seen[k] then seen[k] = true; cells[#cells + 1] = c end
                end
                if cell.isExterior then
                    for dx = -1, 1 do
                        for dy = -1, 1 do
                            if dx ~= 0 or dy ~= 0 then
                                local okC, c = pcall(world.getExteriorCell, cell.gridX + dx, cell.gridY + dy)
                                if okC and c then addCell(c) end
                            end
                        end
                    end
                end
                if peer and deps.heldCellsFn then
                    for _, c in ipairs(deps.heldCellsFn()) do addCell(c) end
                end
                for i, c in ipairs(cells) do
                    local key = i == 1 and ownStamp or not peer and keyOf(c) or ''
                    local same = ownSame
                    if i > 1 then same = unchanged(c, key, false) end
                    for _, kind in ipairs(same and {} or { types.Door, types.Container }) do
                        local okL, list = pcall(function() return c:getAll(kind) end)
                        for _, obj in ipairs(okL and list or {}) do
                            if obj:isValid() then
                                if peer and kind == types.Door and not types.Door.isTeleport(obj) then
                                    -- Door swing (#289). Finding 453: said as it STARTS. Reported once
                                    -- settled, a door an escort opened moved on screen up to two seconds
                                    -- later: they had walked through it shut.
                                    local okS, open = pcall(objects.doorOpens, obj)
                                    if okS then
                                        local had = doorStateWatch[obj.id]
                                        if had == nil then
                                            doorStateWatch[obj.id] = open
                                        elseif had ~= open then
                                            doorStateWatch[obj.id] = open
                                            -- Finding 524: a walker opened a door that is still locked here:
                                            -- it goes with somebody who may. Heard, not kept for the world.
                                            sendAddressed('DoorState', obj, { open = open,
                                                own = open and objects.isShutToOthers(obj) or nil })
                                        end
                                    end
                                end
                                if not peer then objects.trapPoll(obj) end -- OT3-366
                                local level = types.Lockable.isLocked(obj) and types.Lockable.getLockLevel(obj) or false
                                local had = scriptLockWatch[obj.id]
                                if had == nil then
                                    scriptLockWatch[obj.id] = level
                                elseif had ~= level and not lockWatch[obj.id] then -- an activation's own watch reports its own
                                    scriptLockWatch[obj.id] = level
                                    local by = lockCauser[obj.id] -- OT3-283
                                    lockCauser[obj.id] = nil
                                    sendAddressed('ObjectLock', obj, { lockLevel = level or nil, by = by })
                                elseif had ~= level then
                                    settled[key] = nil -- the watch's to report; ours if it ends first
                                end
                            end
                        end
                    end
                end
                poll.stamps = settled
            end
        end
    end)

    guard.step('objects.containerOpenPending', function()
        for id, pending in pairs(containerOpenPending) do
            if now >= pending.at then objects.openPendingNow(id, now) end
        end
    end)
    guard.step('objects.flushScriptItemOps', objects.flushScriptItemOps, now)
    guard.step('objects.barterDeadline', function()
        for w in pairs(barterOpen) do
            if now >= (w.deadline or 0) then
                local unheard, waits = outbox.pendingBy('ContainerOpRequest', 'opId'), false
                for _, id in ipairs(w.ops or {}) do waits = waits or (pendingOps[id] ~= nil and not pendingOps[id].resolved and unheard[id] ~= nil) end
                local takes = outbox.pendingBy('ObjectTakeRequest', 'opId') -- finding 2002
                for _, id in ipairs(w.takes or {}) do waits = waits or (pendingTakes[id] ~= nil and takes[id] ~= nil) end
                if waits then w.deadline = now + BARTER_SETTLE_S -- finding 1501: nobody heard it yet
                else
                    if objects.unjudged then w.heardLate = true end -- finding 2515: half of it was heard by the session before
                    settleBarter(w) -- an op never answered: it stands
                end
            end
        end
    end)

    guard.step('objects.equipPending', function()
        -- Put equipment back once the recreated items have landed. Applied the moment they are
        -- all present, and abandoned at the deadline so a record that never rematerialises (a
        -- mod removed between sessions, say) does not retry for the life of the session.
        for id, pending in pairs(equipPending) do
            local obj = pending.obj
            if not (obj and obj:isValid()) then
                equipPending[id] = nil
            else
                local have = {}
                local okinv = pcall(function()
                    for _, item in ipairs(types.Actor.inventory(obj):getAll()) do have[item.recordId] = true end
                end)
                local ready = okinv
                for _, rid in pairs(pending.slots) do
                    if not have[rid] then ready = false end
                end
                for rid in pairs(pending.gifts or {}) do
                    if not have[rid] then ready = false end
                end
                if ready or now > pending.until_ then
                    equipPending[id] = nil
                    -- ON THE ACTOR. setEquipment is Self-gated (mwlua/types/actor.cpp), so called
                    -- from here it threw inside the pcall and every merchant stayed stripped;
                    -- companion.lua is on every NPC and creature and equips itself.
                    -- Finding 2293: with a gift among it the engine chooses, and the simulator's outfit follows.
                    if pending.gifts then guard.step('actors.dressInGifts', require('scripts.mp.actors').dressInGifts, obj)
                    else pcall(function() obj:sendEvent('mpSetEquipment', pending.slots) end) end
                end
            end
        end
    end)

    guard.step('objects.doorPending', function()
        for id, pending in pairs(doorPending) do
            if now >= pending.at then
                doorPending[id] = nil
                local obj = pending.obj
                if obj:isValid() then
                    -- ONCE THE SWING IS OVER. isClosed is only true in the Idle state, and a
                    -- closing door at 90 deg/s is still Closing 0.4 s after the touch -- so every
                    -- close was reported as "open", nobody else ever saw a door shut, and the
                    -- closer found it open again on their next visit. Wait for Idle (bounded).
                    local okS, st = pcall(types.Door.getDoorState, obj)
                    local idle = not okS or st == nil or st == types.Door.STATE.Idle
                    if not idle and (pending.tries or 0) < 8 then
                        pending.tries = (pending.tries or 0) + 1
                        pending.at = now + 0.3
                        doorPending[id] = pending
                    else
                        -- Finding 452: one still held by somebody in its way is where it is going.
                        local open = objects.doorOpens(obj)
                        if pending.sent ~= open then sendAddressed('DoorState', obj, { open = open }) end
                    end
                end
            end
        end
    end)

    guard.step('objects.lockWatch', function()
        for id, watch in pairs(lockWatch) do
            local obj = watch.obj
            if now > watch.until_ or not obj:isValid() then
                lockWatch[id] = nil
            else
                -- OT3-278: a watched object that cannot be read here (its cell unloaded) is let
                -- go: it threw every frame until the window closed.
                local okL, locked = pcall(types.Lockable.isLocked, obj)
                if not okL then
                    lockWatch[id] = nil
                elseif locked ~= watch.locked then
                    watch.locked = locked
                    local level = locked and types.Lockable.getLockLevel(obj) or nil
                    poll.know(scriptLockWatch, id, level or false) -- the cell poll must not report it again
                    sendAddressed('ObjectLock', obj, { lockLevel = level, hand = level == nil or nil }) -- OT3-381: opened inside the activation window (lockpick, key, spell): the character's own
                end
            end
        end
    end)

    guard.step('objects.containerWatch', function()
        for id, watch in pairs(containerWatch) do
            local obj = watch.obj
            if not obj:isValid() then
                -- The object went away while we were watching it. Whatever was taken since the last
                -- poll is UNREPORTABLE now -- the contents cannot be read and the object cannot be
                -- addressed -- so say so rather than dropping the watch in silence. A harvested plant
                -- that disables itself lands here.
                dropOut('ContainerOpRequest', 'object-gone-while-watched', tostring(id))
                containerWatch[id] = nil
            elseif now > watch.until_ and containerWindowOn(obj) then
                -- OT3-886: and while its Container window is still open (the UI mode mirror,
                -- setUiMode), the window has not "expired": a player who looks for a while, then
                -- puts, is still reported.
                watch.until_ = now + CONTAINER_WATCH_SECONDS
            elseif now > watch.until_ then
                -- FINAL DIFF BEFORE LETTING GO. The window expiring is not evidence that nothing was
                -- taken in it: the object is still valid here, so read it one last time. Dropping the
                -- watch without this lost every take made in the last poll interval.
                -- OT3-278: and let go FIRST: a final diff that threw left the watch in place, and it
                -- threw again every frame, cutting the rest of objects.tick short.
                containerWatch[id] = nil
                guard.entry('containerWatch.final', diffContainer, obj, watch, true) -- OT3-617
            elseif now >= watch.nextPoll then
                watch.nextPoll = now + CONTAINER_POLL
                -- A poll that throws is retried on the next poll, three times at most, then dropped.
                if not guard.entry('containerWatch.poll', diffContainer, obj, watch) then
                    watch.failed = (watch.failed or 0) + 1
                    if watch.failed >= 3 then containerWatch[id] = nil end
                end
            end
        end
    end)

    for id, t in pairs(recentPickups) do
        if now - t > ECHO_GUARD_SECONDS then recentPickups[id] = nil end
    end
    for id, t in pairs(recentTakes) do
        if now - t > ECHO_GUARD_SECONDS then recentTakes[id] = nil end
    end

    for opId, op in pairs(pendingOps) do
        if op.at and now - op.at > 10 then
            if not op.resolved and outbox.pendingBy('ContainerOpRequest', 'opId')[opId] then op.at = now -- finding 1501: not heard yet (a line is found dead after 12 s)
            elseif objects.unjudged and objects.awaitsJudge(op) then op.at = now -- finding 2515: barterHeard comes with the pack
            else pendingOps[opId] = nil end
        end
    end
    for opId, op in pairs(pendingTakes) do
        if now - op.at > 10 then
            if op.taken and outbox.pendingBy('ObjectTakeRequest', 'opId')[opId] then op.at = now -- finding 2002: not heard yet
            elseif objects.unjudged and objects.awaitsJudge(op) then op.at = now -- finding 2515
            else pendingTakes[opId] = nil end -- an unanswered take is a native no-op
        end
    end
    guard.step('objects.windowPickups', function() objects.pollWindowPickups(now) end) -- finding 060, before the book reads
    guard.step('objects.bookReads', function() objects.pollBookReads(now) end) -- OT3-600
    guard.step('objects.unackedTakes', function() objects.pollUnackedTakes(now) end) -- finding 074
    -- OT3-278: a spawn whose answer never came and whose object is gone: the ack and the refusal
    -- both do nothing for an invalid object, and the row was kept for the life of the session.
    for tempId, obj in pairs(pendingSpawns) do
        local okV, v = pcall(function() return obj:isValid() end)
        if not (okV and v) then pendingSpawns[tempId] = nil; pendingDrops[tempId] = nil end
    end

    -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
    -- Finding 711: for the scenarios only. The page reads none of it, and a player paid for it twice a second.
    guard.step('objects.mirror', function()
        -- Finding 611: for the page only. On the peer it wrote every net object and every container
        -- the world ever opened out as JSON, twice a second, for a call that does nothing there.
        if now - lastMirror >= 0.5 and not (mp.isSystem and mp.isSystem()) then
            lastMirror = now
            local netObjs = {}
            -- Display names of the net objects: a PLACEHOLDER stand-in still "exists", so the
            -- scenarios have to compare the resolved record, not the count (§M7 records). An actor has none here: its record is
            -- of none of the kinds recordNameOf asks, all eight in vain, and a page that has been everywhere holds 400 of them.
            local netNames = {}
            for netId, obj in pairs(netToObj) do
                -- OT3-278: valid is not loaded: an object whose cell unloaded throws on recordId.
                if obj:isValid() then
                    pcall(function()
                        local key, recordId = string.format('%.0f', netId), obj.recordId
                        netObjs[key] = recordId
                        netNames[key] = not types.Actor.objectIsInstance(obj) and worldmp.recordNameOf(recordId) or ''
                    end)
                end
            end
            mp.set('netObjects', json.encode(netObjs))
            mp.set('netObjectNames', json.encode(netNames))
            local conts = {}
            for key, c in pairs(containerData) do
                conts[key] = c.items
            end
            mp.set('containerItems', json.encode(conts))
        end
    end)
    -- @testhook end
end

-- OT3-972: `stacks`, the moved units by state as this engine saw them in the container
-- ({ {n=, condition=, charge=, soul=}, ... } covering n; reconcile.drawStacks): the server picks the
-- matching stack of its record (a put) or of its row (a take), never a state it does not hold.
function objects.sendContainerOp(obj, op, itemId, n, watch, script, stacks)
    -- SAID, so a lost loot can be followed on prod (clientlog ships '[mp] loot:' lines).
    print(string.format('[mp] loot: %s %s x %s %s %s', tostring(op), guard.int(n or 0), tostring(itemId), op == 'take' and 'from' or 'into', guard.rid(obj)))
    if isChargenCell(cellKeyOfObj(obj)) and not objects.chargenMayLeave('ContainerOpRequest', obj) then
        if op == 'put' and watch and watch.keepsNothing and not script then -- finding 2240
            watch.give = watch.give or {}
            watch.give[#watch.give + 1] = { id = itemId, n = n, stacks = stacks }
            return nil
        end
        dropOut('ContainerOpRequest', 'chargen-cell', guard.rid(obj))
        return nil -- tutorial cells are local-only, by design (the evidence chest aside: finding 019)
    end
    opCounter = opCounter + 1
    local addr = addrOf(obj)
    if not addr then
        -- No netId and no contentFile: nothing on the wire can name this object, so the take or
        -- put cannot be reported at all. The item still moved locally.
        dropOut('ContainerOpRequest', 'unaddressable', guard.rid(obj))
        return nil
    end
    itemId = worldmp.toNet(itemId) -- net form: the Update echo names it in net form and consumes this op
    pendingOps[opCounter] = { op = op, itemId = itemId, n = n, key = refKeyOfObj(obj), obj = obj, at = core.getRealTime(),
        script = script == true or nil, stacks = stacks }
    -- OT3-278: an op a barter window made settles with that barter's purse delta (settleBarter).
    -- OT3-617: the watch that diffed it, when given: onBarterClose lets the watch go BEFORE its last
    -- diff, so a take that diff found was linked to no barter: a lost race ('gone') took the item
    -- back but the purse kept the whole delta and the loser was never refunded.
    local bw = watch or containerWatch[obj.id]
    local linked = bw and bw.live and bw.gold ~= nil
    if linked then
        bw.ops = bw.ops or {}
        bw.ops[#bw.ops + 1] = opCounter
    end
    local body = { opId = opCounter, op = op, itemId = itemId, n = n, cellKey = cellKeyOfObj(obj) }
    if bw and bw.pick and op == 'take' then body.pick = true end -- OT3-386: the peer rolls it
    if script ~= true and obj and invLaid[obj.id] then invLaid[obj.id] = true end -- finding 2282: by hand: what lies there is no longer what was laid
    if script == true then body.script = true end -- OT3-585: a script's item move, not the player's hand
    if type(stacks) == 'table' and #stacks > 0 then body.stacks = stacks end -- OT3-972
    for k, v in pairs(addr) do body[k] = v end
    outbox.send('ContainerOpRequest', body) -- OT3-278: the item already moved here
    if linked then objects.barterMove(bw, pendingOps[opCounter], op, worldmp.toLocal(itemId), n, body) end
    return opCounter
end

-- Direct-address variant for test commands driving a container we only know by netId.
-- Merchant purse delta. Same addressing and refusal protocol as a take/put, so it inherits the
-- chargen-cell and unaddressable guards rather than needing its own.
-- `fee` (finding 1692): the window was no Barter, so the server must not judge it by the trade before it.
function objects.sendGoldOp(obj, delta, fee)
    if delta == 0 then return nil end
    if isChargenCell(cellKeyOfObj(obj)) then return nil end
    local addr = addrOf(obj)
    if not addr then
        dropOut('ContainerOpRequest', 'unaddressable-gold', guard.rid(obj))
        return nil
    end
    opCounter = opCounter + 1
    local body = { opId = opCounter, op = 'gold', goldDelta = delta, cellKey = cellKeyOfObj(obj), fee = fee or nil }
    for k, v in pairs(addr) do body[k] = v end
    outbox.send('ContainerOpRequest', body) -- OT3-278: the item already moved here
    return opCounter
end

function objects.sendContainerOpByNet(netId, op, itemId, n, cellKey)
    opCounter = opCounter + 1
    pendingOps[opCounter] = { op = op, itemId = itemId, n = n, key = netKey(netId), obj = netToObj[netId], at = core.getRealTime() }
    outbox.send('ContainerOpRequest',
        { opId = opCounter, op = op, itemId = itemId, n = n, cellKey = cellKey, net = netId })
    return opCounter
end

function objects.netIdOf(obj, id) -- `id`: obj.id, when the caller has it (finding 618)
    return objIdToNet[id or obj.id]
end

-- OT3-611: an open of this object is still waiting to arm its watch (CONTAINER_OPEN_DELAY, or the
-- retries of an object with no address yet). The chest:put test hook waits for it.
function objects.openPending(obj)
    return obj ~= nil and containerOpenPending[obj.id] ~= nil
end

function objects.objOfNet(netId)
    return netToObj[netId]
end

function objects.markNetSpawned(obj)
    netSpawned[obj.id] = true
end

-- M7 WorldCellReset: the server wiped that cell's doc. Drop every local mapping for it so
-- a stale netId can never resolve onto a live object after the reload.
function objects.forgetCell(cellKey)
    for netId, obj in pairs(netToObj) do
        local ok, key = pcall(cellKeyOfObj, obj)
        if not ok or key == cellKey then
            netToObj[netId] = nil
            if obj and obj:isValid() then
                objIdToNet[obj.id] = nil
                netSpawned[obj.id] = nil
                retry.remove(obj)
            end
        end
    end
    for key in pairs(containerData) do
        containerData[key] = nil
    end
end

-- Finding 2500: LAID DOWN AS THE LINE DIED: THE SERVER HEARD IT, AND ITS ANSWER NEVER CAME. It lies there by the server's list, or it
-- was refused and is in the pack by the record; the object we laid down has no name, and picked up it was one more of the thing.
-- It goes when we are back: the cell's list, or the pack, brings the one there is. Not one the server has not heard of (it is said again, or a
-- full outbox threw it away: then this object is the only one there is).
objects.unanswered = {}
function objects.dropUnanswered()
    if mp.isSystem and mp.isSystem() then objects.unanswered = {} return end
    local held = outbox.pendingBy('ObjectSpawnRequest', 'tempId')
    for tempId, obj in pairs(pendingSpawns) do -- known now: the Welcome says how far the server heard
        if not held[tempId] then
            objects.unanswered[#objects.unanswered + 1] = { obj, tempId }
            pendingSpawns[tempId] = nil; pendingDrops[tempId] = nil
        end
    end
    local gone = objects.unanswered
    objects.unanswered = {}
    for _, u in ipairs(gone) do
        local obj = u[1]
        local okV, v = pcall(function() return obj:isValid() and inWorld(obj) and not objIdToNet[obj.id] end)
        if not outbox.neverHeard(u[2]) and okV and v then retry.remove(obj) end
    end
end

function objects.reset()
    guard.entry('containerWatch.reset', objects.takesFirst) -- finding 1890: the watches are thrown away below; what came out since their last look goes into the outbox, which waits
    relocated, objects.relocatedFrom = {}, {} -- OT3-271, finding 773
    -- OT3-723: a queued view is the old link's; viewOff is this ENGINE's state and is kept (the
    -- next full view turns back on what it no longer lists).
    viewQueue = {}
    -- OT3-611: kept, not forgotten (readopt). Merged: reset runs on every state short of Joined.
    for netId, obj in pairs(netToObj) do
        pcall(function()
            if obj:isValid() and netSpawned[obj.id] and inWorld(obj) then
                prevNet[netId] = { obj = obj, rec = obj.recordId, recNet = worldmp.netOfLocal(obj.recordId) }
            end
        end)
    end
    netToObj = {}
    objIdToNet = {}
    netSpawned = {}
    -- OT3-278: a drop whose request is still in the outbox keeps its local object, so the ack
    -- of the replay adopts it as the net object instead of the Place building a second one.
    local heldSpawns = outbox.pendingBy('ObjectSpawnRequest', 'tempId')
    local keptSpawns = {}
    for tempId, obj in pairs(pendingSpawns) do
        if heldSpawns[tempId] then keptSpawns[tempId] = obj else objects.unanswered[#objects.unanswered + 1] = { obj, tempId } end
    end
    pendingSpawns = keptSpawns
    local keptDrops = {}
    for tempId in pairs(keptSpawns) do keptDrops[tempId] = pendingDrops[tempId] end
    pendingDrops = keptDrops
    -- Finding 1501: so does a take or put still in the outbox. It is said again and may be refused then: without its entry
    -- the refusal was passed over, and what was taken stayed in the pack while the chest still had it.
    local heldOps, keptOps = outbox.pendingBy('ContainerOpRequest', 'opId'), {}
    for opId, op in pairs(pendingOps) do
        if heldOps[opId] then keptOps[opId] = op op.kept = true op.at = core.getRealTime()
        elseif objects.awaitsJudge(op) then keptOps[opId] = op op.kept = true op.at = core.getRealTime() end -- finding 2515: heard, and not answered yet
    end
    pendingOps = keptOps
    recentPickups = {}
    local heldTakes, keptTakes = outbox.pendingBy('ObjectTakeRequest', 'opId'), {} -- finding 2002: and what was taken before the ask
    for opId, op in pairs(pendingTakes) do
        if heldTakes[opId] then keptTakes[opId] = op op.kept = true op.at = core.getRealTime()
        elseif objects.awaitsJudge(op) then keptTakes[opId] = op op.kept = true op.at = core.getRealTime() end -- finding 2515
    end
    pendingTakes = keptTakes
    local unnamed = {} -- finding 3850: with its take
    for _, op in pairs(keptTakes) do if op.net then unnamed[op.net] = objects.unnamedTakes[op.net] end end
    objects.unnamedTakes = unnamed
    objects.unjudged = true -- finding 2515
    bookReads = {} -- OT3-600
    for id, u in pairs(unackedTakes) do -- finding 074
        if not objects.isUnackedDrop(u.obj) then unackedTakes[id] = nil end -- finding 2512: with its drop
    end
    doorPending = {}
    containerOpenPending = {}
    scriptItemOps = {}
    barterSession = nil -- OT3-314
    barterOpen = {} -- OT3-278
    packGains = {}
    packCandidates = {}
    harvestTaken = {} -- OT3-278
    packGainAt = nil
    uiState = { mode = nil, arg = nil }
    -- Retry counters go with the pending opens they belong to, or a world switch would
    -- carry a stale attempt count into the next world and give up early there.
    openRetries = {}
    lockWatch = {}
    trapWatch = {} -- OT3-366
    enableWatch = {}
    enablePending = {} -- OT3-612
    enableEchoes = {} -- OT3-1027
    netApplied = {} -- OT3-1580
    doorStateWatch = {}
    poll.at, poll.stamps = 0, {}
    containerWatch = {}
    containerData = {}
end

function objects.init(d)
    -- Arm the pickup veto for every carriable type (see onItemActivate). An EXPLICIT list,
    -- per concrete type, because addHandlerForType keys on obj.type (a weapon's type is
    -- Weapon, not Item). The first version iterated `pairs(types)` and matched on
    -- `t.baseType == types.Item`; through the read-only proxy that armed ZERO types --
    -- measured -- and the native take then ran with nobody asking, which is worse than the
    -- announce path it replaced. These names are the engine's own (mwlua ObjectTypeName).
    if I and I.Activation and I.Activation.addHandlerForType then
        local n, missing = 0, {}
        for _, name in ipairs({ 'Armor', 'Clothing', 'Ingredient', 'Light', 'Miscellaneous', 'Potion', 'Weapon', 'Book', 'Lockpick', 'Probe', 'Apparatus', 'Repair' }) do
            local t = types[name]
            if t then I.Activation.addHandlerForType(t, onItemActivate); n = n + 1
            else missing[#missing + 1] = name end
        end
        print('[mp] pickup veto armed for ' .. n .. ' item types'
            .. (#missing > 0 and (' (missing: ' .. table.concat(missing, ',') .. ')') or ''))
    else
        print('[mp] WARNING: I.Activation unavailable -- pickups are announced, not requested')
    end
    -- OT3-1063 finding 148: what a key is about to open (onActivate reads it after the action).
    if I and I.Activation and I.Activation.addHandlerForType then
        for _, t in ipairs({ types.Container, types.Door }) do
            -- guard.hook: a throw here must not stop the builtin's handler loop (the chest stays shut).
            I.Activation.addHandlerForType(t, guard.hook('objects.preActivateLock', function(obj, actor)
                objects.notePreActivateLock(obj, actor)
            end))
        end
    end
    deps = d
    scriptfx.init({ -- OT3-307
        sendAddressed = sendAddressed, send = mp.sendEvent, resolveBody = resolveBody, cellArgFor = cellArgFor,
        teleport = retry.teleport, playerFn = d and d.playerFn,
    })
end

return objects
