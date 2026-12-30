-- Multiplayer GLOBAL orchestrator (omw-mp/1, M0+M1) — see server/PROTOCOL.md.
-- Connects on game start when the boot JS enabled MP (?mp= -> ENV OPENMW_MP_URL), drives the
-- session via scripts/mp/net.lua, maintains the player roster and forwards chat to the
-- player script. M1: owns remote-player puppet lifecycle (spawn/despawn/teleport) and routes
-- MP_MoveBatch entries to the per-puppet scripts. Mirrors {state, playerId, players, puppets}
-- into window.omw.state for the page and the harness.
local core = require('openmw.core')
local mp = require('openmw.mp')
local types = require('openmw.types')
local I = require('openmw.interfaces')
local util = require('openmw.util')
local world = require('openmw.world')

local json = require('scripts.mp.json')
local net = require('scripts.mp.net')
local shared = require('scripts.mp.shared')
local guard = require('scripts.mp.guard') -- OT3-278: isolated steps, handlers, batch entries
local stageanims = require('scripts.mp.stageanims') -- OT3-1063 finding 186
local l10n = require('scripts.mp.l10n') -- OT3-721: notices are message codes (rendered by player.lua)

-- Helpers that would each cost one of the main chunk's 200 locals (Lua's hard limit; global.lua
-- sits at it), kept as fields of one table instead.
local kit = {}
-- A player id as a table key or mirror key. LSER numbers are doubles, and Lua 5.4's tostring(2.0)
-- is "2.0" where LuaJIT's is "2": the same id keyed two ways on two engines (objects.lua netKey).
function kit.idKey(id)
    return type(id) == 'number' and string.format('%.0f', id) or tostring(id)
end

-- Chargen gate: multiplayer surfaces (chat, social) unlock only once
-- character creation is DONE (race/class/sign chosen — mwscript CharGenState == -1). Mirrored
-- to JS so the HTML overlays hide themselves until then; mpWhere refuses too. Never un-done:
-- once true it stays true for the session (an existing character starts at -1 immediately).
local chargenDone = false
local chargenReported = false
-- SessionWelcome.playerRecord (captured by net.lua), held here until restoreTick applies it.
-- Declared above chargenTick because chargenTick must see it (backlog 404).
local pendingRestore = nil

local function chargenTick()
    -- RE-REPORT ON EVERY CONNECTION, not once per process. identity.reset() shuts the baseline
    -- gate whenever we are not Joined, and for a brand new character MP_ChargenDone is the only
    -- thing that reopens it -- so a character that finished creation and then merely RECONNECTED
    -- (same process, so no page reload) would find the gate shut and nothing to reopen it, and
    -- would silently stop persisting anything. The send is idempotent by design, which is what
    -- makes re-reporting the safe direction.
    if net.state ~= 'Joined' then chargenReported = false end
    if chargenDone and chargenReported then return end
    -- NOT WHILE A RESTORE IS STILL PENDING (backlog 404). A skip-menu boot has chargenstate
    -- == -1 from the first frame, so a RETURNING character reaches the send below on its
    -- first Joined tick. restoreTick runs earlier in the same tick, but it DEFERS the grant
    -- while a player-made `mp_*` item's record has not landed through RecordsSync yet -- and
    -- MP_ChargenDone opens identity's baseline gate on the engine's raw template, which the
    -- server then stored over the real character (level 1, an empty pack) before the record
    -- ever applied. Wait for the restore to fire; applyPhase2 opens the gate itself.
    if pendingRestore then return end
    if not chargenDone then
        local ok, v = pcall(function() return world.mwscript.getGlobalVariables()['chargenstate'] end)
        if ok and v == -1 then
            chargenDone = true
            mp.set('chargenDone', '1')
            -- Tell the PLAYER script too, not just the server. identity.lua holds the persistent
            -- halves of the sync (attributes, skills, level, spellbook, inventory) and keeps them
            -- silent until it knows what this character is -- otherwise it broadcasts the raw
            -- template the engine starts with (every attribute 30, every skill 5, hand-to-hand
            -- 100) and the server stores that over the real character, permanently. A returning
            -- character opens that gate when its record finishes applying; a BRAND NEW one has no
            -- record to apply, and this is the only other moment it stops being a template.
            local p = world.players[1]
            if p then p:sendEvent('MP_ChargenDone', {}) end
        end
    end
    -- Tell the server creation FINISHED for this slot: until this lands the character is
    -- provisional, and abandoning creation resets it instead of saving a half-made one.
    -- Re-sent each session (idempotent): the server's flag is the record, this only confirms it.
    if chargenDone and not chargenReported and net.state == 'Joined' then
        mp.sendEvent('ChargenComplete', {})
        mp.set('chargenReported', '1') -- finding 553: from here a page reload is a returning character
        -- ...AND THE PLAYER SCRIPT, every connection, not only the first. identity.reset() runs
        -- on every tick spent outside Joined and shuts the baseline gate; the block above only
        -- reopened it the ONE time chargenstate flipped. A brand-new character whose page
        -- dialled after chargen (a direct boot), or who reconnected after a blip, therefore
        -- kept its inventory, skills and level to itself for the rest of the session -- the
        -- avatar fought bare-handed and nothing persisted until the next reload (s138).
        local p = world.players[1]
        if p then p:sendEvent('MP_ChargenDone', {}) end
        chargenReported = true
    end
end
local objects = require('scripts.mp.objects')
local actors = require('scripts.mp.actors')
local combat = require('scripts.mp.combat')
local quests = require('scripts.mp.quests')
local worldmp = require('scripts.mp.world')
local admin = require('scripts.mp.admin')
-- Inventory reconciliation under the engine's end-of-frame rule (backlog 507, MP-READINESS-AUDIT).
local reconcile = require('scripts.mp.reconcile')
-- OT3-724: a finished character's engine puts the opening's actors in their finished state.
-- In a block, as a kit field: the main chunk has no locals to spare (see kit above).
do
    local chargenseal = require('scripts.mp.chargenseal')
    local env = {
        types = types,
        isChargenCell = shared.isChargenCell,
        exteriorCell = function(x, y) return world.getExteriorCell(x, y) end,
        getLocalScript = function(obj) return world.mwscript.getLocalScript(obj) end,
        chargenState = function() return world.mwscript.getGlobalVariables()['chargenstate'] end,
        door = types.Door,
        lockable = types.Lockable, -- OT3-742: the census hall door
        item = types.Item, container = types.Container, -- finding 268: the opening's loot, taken once
        isKey = function(o) -- finding 269: keys are kept (a way in, not loot)
            return types.Miscellaneous.objectIsInstance(o) and types.Miscellaneous.record(o).isKey == true
        end,
        teleport = function(actor, cell, pos, rot) actor:teleport(cell, pos, rot) end,
    }
    -- OT3-742: the captain's tutorial doors let a finished character through. Registered before
    -- the door cell-load handler below, so that one (handlers run last-added first) still raises
    -- the loading overlay before this one answers the activation.
    I.Activation.addHandlerForType(types.Door, guard.hook('global.chargenSealDoor', function(door, actor)
        env.isSystem = mp.isSystem()
        env.player = world.players[1]
        return chargenseal.onDoorActivate(door, actor, env)
    end))
    function kit.chargenSealTick()
        env.isSystem = mp.isSystem()
        env.player = world.players[1]
        env.cellKey = env.player and shared.cellKeyOf(env.player.cell) or nil
        if chargenseal.tick(core.getRealTime(), env) > 0 then
            pcall(function() mp.set('chargenSealed', tostring(chargenseal._state.written)) end) -- scenario mirror (s183)
        end
    end
end

local roster = {} -- array of {id=u16, name=string}, server order
local function mirrorRoster()
    mp.set('players', json.encode(roster))
    -- WHO WE ARE, by id. The UI used to filter itself out of the Players list by comparing
    -- the roster name against the character name it was booted with — and those are two
    -- different strings now that the roster carries USERNAMES, so players saw themselves
    -- with add-friend/party/mute/block buttons. The connection id is the only identity both
    -- sides agree on.
    mp.set('selfId', tostring(net.playerId or ''))
    -- The social hub lists everyone currently playing, and the roster lives here. Forwarded
    -- rather than duplicated so there is one source of truth for who is online.
    local player = world.players[1]
    if player then player:sendEvent('MP_Roster', { players = roster }) end
end

local function playerScript()
    return world.players[1]
end

-- G2 render LOD. Everyone stays VISIBLE; distance buys a cheaper simulation, not a
-- despawn. Tiers reuse the server's network-LOD radii (delivered in SessionWelcome) so a
-- puppet whose poses arrive at 1 Hz is never simultaneously asked to walk smoothly between
-- them — matching the two is what makes the degradation look deliberate instead of broken.
-- Radii are squared once per batch, never per puppet.
local TIER_NEAR, TIER_MID, TIER_FAR = 0, 1, 2
-- Counts are keyed by NAME, not by the numeric tier: a Lua table keyed {[0]=n} serialises
-- as an empty object (json sees no index 1 and calls it an empty array), so the numeric
-- version mirrored "{}" no matter how many avatars were degraded — and a test asserting
-- "nobody was degraded" then passed against no data at all.
local TIER_NAME = { [0] = 'near', [1] = 'mid', [2] = 'far' }
local tierSeen = {} -- tier name -> count, reset each batch (mirrored for the capacity tests)
local d2Buf, entryBuf = {}, {} -- scratch, reused across batches (runs 15x/second)

-- The near RADIUS alone does not bound cost, and the case where it fails is the one that
-- matters: in a tight crowd — a market square, a guild hall, everyone piling onto one
-- quest giver — every avatar is inside the near radius, so every avatar stays fully
-- simulated and frame time scales with the crowd exactly as it did before any of this.
-- The cap fixes the worst case regardless of how players cluster: at most `lodNearMaxAvatars`
-- avatars are ever fully simulated.
-- Who they are: kit.chooseNear.

-- teleport() throws when the object is mid-teleport or was removed between the isValid()
-- check and the call, and an engine handler that throws aborts — taking the rest of the
-- handler with it and polluting the error log, which then masks real failures.
--
-- Deliberately different from the removeScript case: THAT pcall hid a permanent API mistake
-- (the binding does not exist on a local self) and should never have been swallowed. This
-- guards a genuinely TRANSIENT engine state, and the position self-corrects — the next pose
-- batch sees the divergence and requests a snap. Returns whether the move happened.
-- A teleport is deferred by the engine, and a SECOND one on the same object before the first
-- has applied throws ("already in the process of teleporting"). Two cell-change relays in
-- one peer frame -- every login with a stored position sends the boot spawn and the restored
-- spot a frame apart -- left the avatar parked at the first and gated out of its owner's
-- cell for the rest of the stay: no melee, NPCs fighting a ghost. Keep the latest target and
-- retry it on the next ticks until it lands (30 s: a COLD interior load on the peer).
-- `onLanded` (optional) runs once the move actually happens, now or from a later retry: the
-- door path hangs the avatar's followers on it (#294), so a retried teleport carries them too.
-- THE ONE COPY lives in retry.lua, shared with objects.lua and actors.lua, whose bare pcalls
-- lost the same moves and removes; ticked once a frame below.
local retry = require('scripts.mp.retry')
local tryTeleport = retry.teleport

-- Apply one record's item-state bucket onto the stacks the inventory holds for it (#234).
-- Entries are one per stack, in inventory order, each carrying its stack size `n`; a stateless
-- one ({n=k}) only advances the walk. When a stateful entry is SMALLER than the stack it lands
-- on, the stack is split first and the state written to the piece BEFORE it goes back into
-- the inventory (a partly-used or souled item never restacks: ContainerStore::stacks), so one
-- Soultrap kill fills one gem, not the whole stack. An entry without `n` (a pre-#234 doc)
-- takes the whole stack, as it always did. Returns how many entries wrote a state.
-- Implemented in reconcile.lua, where it is tested against an engine-shaped stub; `key`
-- records the split pieces as in flight for a reconcile later in the same frame.
local function applyItemStates(inventory, localId, bucket, key)
    return reconcile.applyItemStates(inventory, localId, bucket, types.Item.itemData, key)
end

-- Throttle for MP_CombatRefused: one explanation per situation, not one per swing.
-- Which cell the sim peer is currently standing in, so it only relocates when that changes.
local peerStandingIn = nil
local combatRefusedAt = nil
local COMBAT_REFUSED_EVERY = 8 -- seconds

local function toPlayer(eventName, data)
    local player = playerScript()
    if player then player:sendEvent(eventName, data) end
end

-- Golden-vector dump for the server's LSER codec tests (&mpvectors=1 -> ENV OPENMW_MP_VECTORS).
-- Prints `MPVECTOR:<name>:<base64>` lines to the console log; capture headlessly and feed to
-- the server test suite.
local function dumpVectors()
    local util = require('openmw.util')
    local vectors = {
        { 'bool_true', true },
        { 'bool_false', false },
        { 'num_zero', 0 },
        { 'num_negzero', -0.0 },
        { 'num_neghalf', -0.5 },
        { 'num_int', 42 },
        { 'num_bigint', 2^52 },
        { 'num_huge', 1e300 },
        { 'str_empty', '' },
        { 'str_short', 'hello' },
        { 'str_31', string.rep('a', 31) },
        { 'str_32', string.rep('b', 32) },
        { 'str_255', string.rep('c', 255) },
        { 'str_unicode', 'héllo wörld — ✓ 日本語' },
        { 'table_empty', {} },
        { 'table_flat', { a = 1, b = 'two', c = true } },
        { 'table_nested', { outer = { inner = { deep = 'value', n = 3 } } } },
        { 'table_array', { 10, 20, 30 } },
        { 'table_mixed', { 1, 2, key = 'val' } },
    }
    local ok, vec3 = pcall(function() return util.vector3(1.5, -2.5, 3.25) end)
    if ok then vectors[#vectors + 1] = { 'vec3', vec3 } end
    for _, entry in ipairs(vectors) do
        local okSer, b64 = pcall(mp.debugSerialize, entry[2])
        if okSer then
            print('MPVECTOR:' .. entry[1] .. ':' .. b64)
        else
            print('MPVECTOR-SKIP:' .. entry[1] .. ':' .. tostring(b64))
        end
    end
end

-- Player-visible session notices. State changes can fire before the player object exists
-- (connection races game start), so buffer and flush from onUpdate once world.players[1]
-- is there. Chat lines also pop as screen messages (player.lua pushMessage), so these are
-- visible without the chat window open — that's the whole point for real players.
local pendingNotices = {}

-- OT3-721: `m` is a coded message (l10n.msg) or, for the engine's own words (a GMST), a string.
local function notice(m)
    if type(m) == 'table' then
        pendingNotices[#pendingNotices + 1] = { channel = 'server', text = m.text, code = m.code, args = m.args }
    else
        pendingNotices[#pendingNotices + 1] = { channel = 'server', text = m }
    end
end

local function flushNotices()
    if #pendingNotices == 0 then return end
    local player = playerScript()
    if not player then return end
    -- OT3-278: taken, then sent one by one: a notice that could not be sent threw before the
    -- queue was cleared, and the whole queue was sent again (and threw again) every frame.
    local queue = pendingNotices
    pendingNotices = {}
    for _, n in ipairs(queue) do
        guard.entry('notice', player.sendEvent, player, 'MP_UiChatMessage', n)
    end
end

-- Human-readable reasons for the codes a real player can actually hit. OT3-721: each is the
-- message code cl.fail.<CODE> (the English is in the string table). The detail carries the
-- reason (expired ticket, wrong character, sign in again); a fixed "wrong password" for
-- AUTH_FAILED was wrong for every one of them (backlog 276). TEST_BUILD: OT3-302;
-- CLIENT_ERROR: OT3-278 (net.lua setupFailures).
local FAIL_TEXT = {}
for _, code in ipairs({ 'AUTH_FAILED', 'BAD_CONTENT', 'BAD_ENGINE', 'BAD_PROTO', 'SERVER_FULL', 'BANNED',
    'KICKED', 'RATE', 'SUPERSEDED', 'SHUTDOWN', 'TEST_BUILD', 'UNREACHABLE', 'CLIENT_ERROR' }) do
    FAIL_TEXT[code] = 'cl.fail.' .. code
end

local wasJoined = false

-- --- M1: remote-player puppets ---------------------------------------------------------
-- Server rule mirrored client-side: a remote player is visible when in the same cell, or an
-- adjacent exterior grid cell. The server only relays poses/cell-changes of visible players
-- (and force-includes a pose when someone enters the bubble), so the authoritative spawn
-- trigger is simply "first MP_MoveBatch entry for a rostered id"; PlayerCellChange handles
-- teleports and despawns.
local isChargenCell = shared.isChargenCell -- the sanctuary objects.lua and the server apply

local PUPPET_TEMPLATE_ID = 'villager_00' -- demo NPC record (race "Imperial"), neutral kit

local puppets = {} -- id -> {obj=GameObject, name=string}
-- OT3-99 nameplates (pushNameplates below). OT3-1066: `dirty` = a body was spawned or removed:
-- the list goes out on the next tick, not up to 0.5 s later (a removed body kept its plate).
local plateState = { titles = {}, sig = nil, dirty = false }
-- body object id -> player id: "is this actor a puppet?" is asked for every active actor
-- several times a second (actors.lua actorsByCell), and a scan of every puppet per actor was
-- ~1000 binding calls a pass with a crowd of 20 (#159 s177).
local puppetBodies = {}
local remoteCell = {} -- id -> last cellKey (from PlayerCellChange relays)
local moveRx = 0 -- DIAGNOSTIC: total MoveBatch pose entries routed to puppets
local lastPose = {} -- id -> last known {x=, y=, z=}
-- HARNESS MIRROR ONLY: the newest posture flags of each remote player and how many jump
-- edges we have seen from them, so a scenario on THIS screen can assert that a friend's
-- run / sneak / jump / stance actually arrived (s145). Not used by the puppet itself.
local lastFlags = {} -- id -> flags of the newest routed batch entry
local jumpEdges = {} -- id -> count of bit-2 rising edges
local remoteIdentity = {} -- id -> {appearance=, equipment=, dynamic=} (M2; kept across spawns)
local puppetDeaths = {} -- id -> how many times a friend's bars hit zero on this screen (survives the puppet's despawn)
local puppetRecordIds = {} -- identity fingerprint -> generated NPC record id (immutable)
local ownCellKeyCache = nil
local nextPuppetMirror = 0
-- Inbound frames the engine shed past its 4 MB cap (a throttled background tab). Only the
-- lossy tiers are shed, but a shed actor batch can still leave an NPC parked where it was:
-- one ResyncRequest per second while the counter moves trues the own cell up.
local lastDroppedInbound = 0
local lastDropCheckAt = 0
local function droppedInboundTick(now)
    if now - lastDropCheckAt < 1 then return end
    lastDropCheckAt = now
    local dropped = mp.status().droppedInbound or 0
    if dropped == lastDroppedInbound then return end
    lastDroppedInbound = dropped
    if ownCellKeyCache then mp.sendEvent('ResyncRequest', { cellKey = ownCellKeyCache }) end
end

local function parseExteriorKey(key)
    local gx, gy = string.match(key or '', '^(-?%d+),(-?%d+)$')
    if gx then return tonumber(gx), tonumber(gy) end
    return nil
end

local function visibleFrom(ownKey, key)
    -- ON THE SIM PEER EVERY PLAYER IS "VISIBLE": one avatar per connected player, wherever
    -- they stand — the anchors keep every occupied cell loaded, and gating avatars on the
    -- peer's own parked cell would leave players outside it unembodied (Phase 3). Clients
    -- keep the neighbourhood rule: a puppet two cells away renders nothing.
    if mp.isSystem() then return key ~= nil end
    if not ownKey or not key then return false end
    if ownKey == key then return true end
    local ax, ay = parseExteriorKey(ownKey)
    local bx, by = parseExteriorKey(key)
    return ax ~= nil and bx ~= nil and math.abs(ax - bx) <= 1 and math.abs(ay - by) <= 1
end

local function rosterName(id)
    for _, p in ipairs(roster) do
        if p.id == id then return p.name end
    end
    return nil
end

-- Teleport destination worldspace: exterior keys resolve by position in the default
-- worldspace (''); interiors are by definition the local player's own cell.
local function destCellArg()
    local player = playerScript()
    if not player or not player.cell then return nil end
    return player.cell.isExterior and '' or player.cell.name
end

-- Phase C: worldspace for an invite teleport. Distinct from destCellArg(), which answers
-- for the LOCAL player's current cell — an invite is precisely the case where the
-- destination may be somewhere the invitee is not, including a different interior, so the
-- destination has to be derived from the target key rather than from where we stand.
-- Exterior keys ("x,y") resolve by position in the default worldspace; interiors are named.
local function inviteCellArg(cellKey)
    return cellKey:match('^%-?%d+,%-?%d+$') and '' or cellKey
end

-- THE WOW MODEL, ON THE PEER (net.flags.clientAuthority): the owner's game says where they are,
-- the server validated it, and the avatar simply STANDS THERE -- placed on every relayed pose
-- rather than walked from inputs, so its copy can never disagree with the player's on a ledge
-- or a jump. It still swings, blocks and readies from the owner's inputs (avatar.lua), and
-- NPCs fight and see it where the player really is. Only on a real move: a still player costs
-- nothing, and a body mid-swing is not nudged for a rounding error.
-- OT3-1084: A RESPAWN IS ONE MOVE. The server stands the body up at the respawn point
-- (MP_AvatarResurrect) a few hundred ms before the owner's own game gets there: until then every
-- pose the owner sends is still the death spot. Placed on those, the body went straight back to
-- its killer (and, placed in the same frame, it made the respawn's own teleport refused and
-- retried: live 2026-12-01, two deaths of one player). So a respawn holds the
-- placement until the owner's pose comes within RESPAWN_HOLD_NEAR of the respawn point (they
-- arrived) or RESPAWN_HOLD_S passes (they never did: the poses rule again).
local RESPAWN_HOLD_S = 10
local RESPAWN_HOLD_NEAR = 256 -- player.lua SNAP_DIST: nearer is the owner walking there
local respawnHolds = {} -- id -> { x, y, z, until_ }
kit.respawnHolds = respawnHolds
function kit.holdForRespawn(id, pose, now)
    respawnHolds[id] = { x = pose.x, y = pose.y, z = pose.z, until_ = now + RESPAWN_HOLD_S }
end
function kit.placeAvatar(obj, id, e)
    local key = remoteCell[id]
    if not key or isChargenCell(key) or not obj:isValid() then return end -- the chargen sanctuary
    local hold = respawnHolds[id]
    if hold then
        local dx, dy, dz = e.x - hold.x, e.y - hold.y, e.z - hold.z
        if dx * dx + dy * dy + dz * dz <= RESPAWN_HOLD_NEAR * RESPAWN_HOLD_NEAR or core.getRealTime() > hold.until_ then
            respawnHolds[id] = nil
        else
            return -- the owner's game has not reached the respawn point yet: a stale pose
        end
    end
    local tgt = util.vector3(e.x, e.y, e.z)
    local okp, cur = pcall(function() return obj.position end)
    if okp and cur and (cur - tgt):length2() <= 4 then return end -- within 2 units
    pcall(function()
        -- NO ROTATION: a rotation option is a yaw-only transform, which zeroed the PITCH on every
        -- placement -- melee reach below eye level (combat.cpp actorVerticalAngle) and arrows aimed
        -- level on most frames while the owner moved. Without one the body keeps its own facing,
        -- which avatar.lua already turns to the owner's yaw and pitch every frame.
        obj:teleport(inviteCellArg(key), tgt, { onGround = false })
    end)
end

-- OT3-895 (avatars.lua fallHealTick, fallheal.lua): the owner's last declared pose and cell, and
-- whether the body stands in that cell (an interior by name, an exterior as any exterior: a
-- border walk is the body's own). Nil while the body is mid-teleport: obj.position lags it.
function kit.ownerSpot(id, obj)
    local key, pose = remoteCell[id], lastPose[id]
    if not (key and pose) or isChargenCell(key) or retry.pendingTeleport(obj) then return nil end
    local okc, inCell = pcall(function()
        local c = obj.cell
        if not c then return false end
        if parseExteriorKey(key) then return c.isExterior == true end
        return not c.isExterior and string.lower(c.name or '') == key
    end)
    return pose, key, okc and inCell == true
end

-- OT3-895: put a fallen avatar back on its owner's pose (retried like any move: retry.lua).
function kit.putBackOnOwner(obj, id)
    local key, pose = remoteCell[id], lastPose[id]
    if not (key and pose) then return false end
    return tryTeleport(obj, inviteCellArg(key), util.vector3(pose.x, pose.y, pose.z), nil, { onGround = false })
end

-- OT3-916: ...or on a spot near it where the body can stand (a floor avatar.lua found, or the
-- last spot it stood still on: fallheal.lua). A few units up, so it lands rather than sticks.
function kit.putBackAt(obj, id, spot)
    local key = remoteCell[id]
    if not (key and spot and type(spot.z) == 'number') then return false end
    return tryTeleport(obj, inviteCellArg(key), util.vector3(spot.x, spot.y, spot.z + 4), nil, { onGround = false })
end

-- Vanilla's follower rules for a cell change (mwworld/actionteleport.cpp getFollowers): a
-- follower comes along unless it is more than 800 units from where the leader stood, or has
-- `stayoutside == 1` in an exterior and the destination is an interior (shared.followsThroughDoor).
-- Fighting or not (finding 211): vanilla passes includeHostiles=true for the player. The local
-- var is the memberVar mirrored per backlog #107.
local FOLLOW_RANGE = 800
local function canFollowThroughDoor(obj, from, destCellArg_, fromCell)
    if not (obj and obj:isValid()) then return false end
    -- Finding 1880: `from` is a spot in the leader's own room. Every interior has its own coordinates round 0, and this
    -- engine holds them all: a companion left in a tomb (Recall) can stand "200 u" from the shop door its leader takes.
    local okc, here, there = pcall(function() return shared.cellKeyOf(fromCell), shared.cellKeyOf(obj.cell) end)
    if okc and here and there and not shared.cellsVisible(here, there) then return false end
    -- Finding 211: combat does not keep it back (vanilla carries the player's followers fighting or not).
    local okd, dist = pcall(function() return (obj.position - from):length() end)
    if not okd then return false end
    local stay, outside = nil, false
    if destCellArg_ ~= '' then
        pcall(function()
            outside = obj.cell and obj.cell.isExterior or false
            local script = world.mwscript.getLocalScript(obj)
            stay = script and script.variables.stayoutside
        end)
    end
    return shared.followsThroughDoor(dist, stay, outside, destCellArg_ ~= '')
end

-- OT3-1004: THE CARRIED FOLLOWERS STEP ASIDE. The carry lands them on the leader's exact spot
-- (vanilla's ActionTeleport does the same), and an escort the depenetration left with its charge
-- in its way stood: actorconvexcallback.cpp blocks every step toward an overlapping actor. So
-- the leader's body is asked where they can stand behind it (avatar.lua mpFindCarrySpots: a
-- global script has no rays), and the answer (carrySpots) steps each follower still on the
-- landing point onto its own spot. No answer, a stale one, or no free spot: they stay on the
-- landing point, as before. Doors and travel still carry; this only moves them off the overlap.
local carryAsk = {} -- avatar id -> { token, at, avatar, dest, key, pose = {x,y,z}, followers = {obj...} }
local carryToken = 0
local function askCarrySpots(id, avatarObj, dest, cellKey, pose, carried)
    if #carried == 0 then return end
    carryToken = carryToken + 1
    local ask = { token = carryToken, at = core.getRealTime(), avatar = avatarObj, dest = dest,
        key = cellKey, pose = { x = pose.x, y = pose.y, z = pose.z }, followers = carried }
    carryAsk[id] = ask
    local ok = pcall(function()
        avatarObj:sendEvent('mpFindCarrySpots', { x = pose.x, y = pose.y, z = pose.z, n = #carried,
            key = cellKey, token = ask.token })
    end)
    if not ok then carryAsk[id] = nil end
end
-- The answer: { obj = the leader's body, token, spots = { {x,y,z}... }, tried, nav }.
local function carrySpots(d)
    if type(d) ~= 'table' or not d.obj then return end
    for id, ask in pairs(carryAsk) do
        local okS, same = pcall(function() return ask.avatar.id == d.obj.id end)
        if okS and same then
            if ask.token ~= d.token then return end -- an answer to an older carry
            carryAsk[id] = nil
            if core.getRealTime() - ask.at > shared.CARRY_ASK_S then return end -- stale: they may have walked
            local spots = type(d.spots) == 'table' and d.spots or {}
            local moved, held = {}, 0
            for i, f in ipairs(ask.followers) do
                local s = spots[i]
                local okP, pos, key = pcall(function() return f.position, shared.cellKeyOf(f.cell) end)
                if s and type(s.z) == 'number' and f:isValid() and not retry.pendingTeleport(f)
                    and okP and shared.carryStillOnSpot(pos, key, ask) then
                    if tryTeleport(f, ask.dest, util.vector3(s.x, s.y, s.z + 4)) then
                        moved[#moved + 1] = string.format('(%.0f,%.0f,%.0f)', s.x, s.y, s.z)
                    else held = held + 1 end
                else
                    held = held + 1
                end
            end
            print(string.format('[mp] avatar #%s carried followers step aside: %s to %s, %s left on the landing point (%s spots of %s tried, navmesh %s)',
                guard.int(id), tostring(#moved), #moved > 0 and table.concat(moved, ' ') or '-', tostring(held), tostring(#spots),
                tostring(d.tried), d.nav and 'checked' or 'not checked'))
            return
        end
    end
end

-- M2: the puppet record is built from the relayed PlayerAppearance when one is known —
-- the puppet then IS the remote player's look, not a generic villager. Records are
-- immutable, so each distinct identity gets its own generated record (cached).
local function puppetRecordId(id, name)
    local app = remoteIdentity[id] and remoteIdentity[id].appearance
    local key = name .. '|'
        .. (app and table.concat({ tostring(app.race), tostring(app.head), tostring(app.hair),
            tostring(app.isMale), tostring(app.class) }, '|') or 'default')
    if puppetRecordIds[key] then return puppetRecordIds[key] end
    -- Retail Morrowind has no villager_* records: fall back to the first NPC record in the
    -- content chain (any humanoid works — the puppet only needs a rigged body).
    local template = types.NPC.records[PUPPET_TEMPLATE_ID] or types.NPC.records[1]
    if not template then
        print('[mp] no NPC record available for the puppet template')
        return nil
    end
    -- No look yet: a template body until the first PlayerAppearance, whose relay always
    -- rebuilds (MP_PlayerAppearance: no previous look is never "same").
    if not app then print('[mp] puppet #' .. tostring(id) .. ' built from the template (no appearance yet)') end
    -- mwscript '': the template's own script (a villager's, or retail's first NPC record's) ran
    -- on every puppet, and on the avatar it restarted with reset locals at every placement
    -- (a same-cell teleport re-adds the local script, objectbindings.cpp).
    -- model '': no skeleton of the template's. Its base_anim.nif overrode the race's own pick
    -- (npcanimation.cpp: a set model wins), so a Khajiit or Argonian friend had no Tail node
    -- ("Error adding NPC part: Can't find attachment node Tail"). Empty = chosen by race and sex.
    local draft = { template = template, name = name, mwscript = '', model = '' }
    if app then
        draft.race = app.race
        draft.class = app.class
        draft.isMale = app.isMale
        if app.head and app.head ~= '' then draft.head = app.head end
        if app.hair and app.hair ~= '' then draft.hair = app.hair end
    end
    local ok, record = pcall(function() return world.createRecord(types.NPC.createRecordDraft(draft)) end)
    if not ok and app then
        -- Keep the LOOK before giving it up: an engine that refuses model '' ("Path should start
        -- with 'meshes\'", 1.7.0-1.7.17) failed every build here, and every player was drawn
        -- as the template -- a retail game's first NPC record, so everyone was the same Dark Elf.
        draft.model = nil
        ok, record = pcall(function() return world.createRecord(types.NPC.createRecordDraft(draft)) end)
    end
    if not ok then
        -- Bad/foreign record ids in the appearance (content mismatch): fall back to template look.
        -- LOUD: a template body is the wrong race, and race weight changes run speed -- the
        -- owner is corrected every step for as long as this body stands.
        print(string.format('[mp] WARNING puppet record build failed for #%s (race=%s head=%s hair=%s class=%s): %s -- using template look, owner will be corrected every step',
            tostring(id), tostring(app.race), tostring(app.head), tostring(app.hair), tostring(app.class), tostring(record)))
        record = world.createRecord(types.NPC.createRecordDraft({ template = template, name = name }))
    end
    puppetRecordIds[key] = record.id
    return record.id
end

-- Items another client references may not exist here (dynamic records are per-client;
-- content mismatches in retail): equip a local placeholder so the SLOT state still syncs.
local placeholderItemRecordId = nil
local function placeholderItemId()
    if placeholderItemRecordId then return placeholderItemRecordId end
    local ok, rec = pcall(function()
        return world.createRecord(types.Armor.createRecordDraft({
            name = 'Unknown Item',
            model = 'meshes/marker_error.osgt',
            icon = '',
            type = types.Armor.TYPE.Helmet,
            weight = 1,
            value = 1,
            health = 100,
            baseArmor = 0,
            enchantCapacity = 0,
        }))
    end)
    if ok then placeholderItemRecordId = rec.id end
    return placeholderItemRecordId
end

-- Grant any equipment items the puppet does not hold yet, then hand the slot map to the
-- puppet script (which retries setEquipment until the grants land in its inventory).
local function pushEquipmentToPuppet(id)
    local p = puppets[id]
    local eq = remoteIdentity[id] and remoteIdentity[id].equipment
    if not p or not p.obj:isValid() or not eq then return end
    if not kit.bodyHere(id, p.rec, 'gear') then return end -- finding 927: what they have on stays until then
    local inventory = types.Actor.inventory(p.obj)
    local effective = {}
    for slot, recordId in pairs(eq.slots or {}) do
        -- §M7: a peer's custom item arrives as the server's recordNetId; resolve it to the
        -- record THIS client built from RecordsSync (never trust a foreign local id).
        local grantId = worldmp.toLocal(recordId)
        -- COUNT WHAT IS ON ITS WAY IN. At spawn the doc grant and this push (twice) ran in one
        -- frame, each reading 0 because adds land at the end of it, so every equipped item was
        -- granted three times -- a player in heavy armour spawned carrying three sets.
        local key = 'p:' .. kit.idKey(id)
        -- OT3-447 (combat #15): A BOUND ITEM IS THE AVATAR'S OWN EFFECT'S. The owner's Bound
        -- Dagger effect reaches the avatar (avatars.lua), whose engine conjures the blade and takes
        -- it back at expiry; one fabricated here first was a second, permanent one beside it.
        -- The slot still rides MP_Equip, which waits for the conjured item to land.
        if mp.isSystem() and shared.isBoundRecord(core, grantId) then
            -- nothing to grant
        elseif reconcile.held(inventory, key, grantId) == 0 then
            local okc, item = pcall(function() return world.createObject(grantId) end)
            if okc then
                reconcile.moveInto(item, inventory, key, grantId)
            else
                if mp.isSystem() then
                    -- THE PLACEHOLDER BAN, equipment half (Phase 2b): an authoritative avatar
                    -- must never wield a stand-in -- a placeholder weapon computes the wrong
                    -- damage. Fail loud, leave the slot empty.
                    print('[mp] AVATAR EQUIP UNRESOLVABLE for #' .. tostring(id) .. ': ' .. tostring(recordId))
                    mp.set('avatarUnresolvable', tostring(recordId))
                    grantId = nil
                else
                    grantId = placeholderItemId() -- client puppet: a visible stand-in is fine
                    if grantId then
                        if reconcile.held(inventory, key, grantId) == 0 then
                            reconcile.moveInto(world.createObject(grantId), inventory, key, grantId)
                        end
                    end
                end
            end
        end
        if grantId then effective[slot] = grantId end
    end
    if mp.isSystem() and mp.setWornRolls then -- finding 916: the owner's engine rolled what these items give
        local list = {}
        for _, r in ipairs(eq.rolls or {}) do
            if effective[r.s] then list[#list + 1] = { slot = r.s, id = effective[r.s], effect = r.e, size = r.m } end
        end
        pcall(mp.setWornRolls, p.obj, list)
    end
    local nth -- finding 1523: which one of a kind the owner took
    if mp.isSystem() then
        nth = shared.nthMap(eq.nth)
        for slot in pairs(nth or {}) do if not effective[slot] then nth[slot] = nil end end
    end
    p.obj:sendEvent('MP_Equip', { slots = effective, nth = nth })
    return effective
end

local function pushStatsToPuppet(id)
    local p = puppets[id]
    local dyn = remoteIdentity[id] and remoteIdentity[id].dynamic
    if p and p.obj:isValid() and dyn then
        p.obj:sendEvent('MP_Stats', dyn)
    end
end
local av = require('scripts.mp.avatars') -- the peer driving the avatars (OT3-238)
av.absorbReport = combat.absorbReport -- OT3-1063 finding 264: the caster's half of an Absorb
av.init({ puppets = puppets, remoteIdentity = remoteIdentity, applyItemStates = applyItemStates,
    pushEquipmentToPuppet = pushEquipmentToPuppet, kit = kit, ownCellKey = function() return ownCellKeyCache end })
-- OT3-535 decision 4: busy is social only, so a revive's protection ends with the avatar not busy
-- (avatars.lua M.busyOf stays false): no NPC ever spares a player for being in a menu.

-- remove() refused (teleport in flight): retry.remove. NO DEADLINE: giving up after 30 s left
-- a live, solid, AI-off body standing -- on the peer, usually right where the reconnected
-- owner's new avatar spawns, blocking and shoving it. The body is disabled at the refusal,
-- so waiting costs nothing.

-- Whether a pose lies in a cell this CLIENT has loaded (own cell or an exterior neighbour).
-- The server relays by the mover's announced cellKey while the pose itself comes from the
-- peer's avatar, which follows a far teleport late (a cold cell load on the peer: 17 s in
-- fresh6) -- so a batch can carry a pose two cells behind the announced cell. A body placed
-- by such a pose lands in an UNLOADED cell, where its script never runs (no onUpdate off the
-- active grid): a ghost nothing can steer, until the owner next crosses a border (480).
local function poseInView(pose)
    if mp.isSystem() then return true end -- the peer anchors every occupied cell
    if not (ownCellKeyCache and parseExteriorKey(ownCellKeyCache)) then return true end -- interiors: same room by construction
    if type(pose.x) ~= 'number' or type(pose.y) ~= 'number' then return true end
    return visibleFrom(ownCellKeyCache, math.floor(pose.x / 8192) .. ',' .. math.floor(pose.y / 8192))
end

-- OT3-207: THE AVATAR STANDS IN ITS PLAYER'S PHASE. In a phased cell the peer holds every
-- phase's refs side by side (objects.lua applyPhaseRefs); the server names the player's phase
-- for the cell on PlayerCellChange (and AvatarPhase when a stage moves them), and the engine
-- then lets the body touch only base refs and that phase's (mwphysics/phasefilter.hpp). No key
-- -- every unphased cell -- leaves the avatar untagged, colliding with everything as before.
local avatarPhase = {} -- playerId -> phase key for the cell they are in
-- Finding 120 (OT3-1584): A PRIVATE SPAWN IS MET BY ITS OWN WORLD ONLY. A character's script actor
-- (the Dome of Serlyn fabricant, a sleeper's assassin) is shown only to the players who see that
-- character's world, but it stood on this engine untagged (or in a phase friends share), so a
-- friend's avatar fought a body their client was never shown. The server tags the spawn
-- `own:<world>` (mpQuestSpawn) and, while that world has one, names the same key for every avatar
-- that sees it (AvatarOwn); the engine lets only those two meet (mwmp/phases.hpp).
local avatarOwn = {} -- playerId -> { 'own:<charId>', ... } of the private spawns in their world (finding 704: more than one)
local function applyAvatarPhase(id)
    if not (mp.isSystem() and mp.setRefPhases) then return end
    local p = puppets[id]
    if not (p and p.obj:isValid()) then return end
    local key = avatarPhase[id]
    local keys = key and { key } or {}
    for _, k in ipairs(key and av.beside and av.beside[id] or {}) do keys[#keys + 1] = k end -- finding 2533: what their world has in the cells beside
    for _, own in ipairs(avatarOwn[id] or {}) do keys[#keys + 1] = own end
    -- Finding 970: a duel, the Arena pit, two flags: the two bodies meet, whatever each one's quests did to
    -- the place. One key for all of them: who may hurt whom is asked at the blow (mwmp/playersides.hpp).
    if #keys > 0 and av.pvpAble[string.format('%.0f', id)] then keys[#keys + 1] = 'pvp' end
    pcall(mp.setRefPhases, p.obj, keys)
end
av.retagAvatar = applyAvatarPhase
av.beside = {} -- finding 2533: playerId -> the keys of their world in the outdoor cells beside their own ([rules] fightsOverBorders)
function av.noteBeside(id, keys) -- before noteAvatarPhase, which tags the body
    local out = {}
    for _, k in ipairs(type(keys) == 'table' and keys or {}) do if type(k) == 'string' and k ~= '' then out[#out + 1] = k end end
    av.beside[id] = #out > 0 and out or nil
end
local function noteAvatarPhase(id, key)
    if not mp.isSystem() then return end
    local was = avatarPhase[id]
    avatarPhase[id] = (type(key) == 'string' and key ~= '') and key or nil
    applyAvatarPhase(id)
    -- Finding 2382: another world, and the roof they stood on may have gone with the old one. The player's own fall is
    -- forgiven by the server (finding 2381); whoever walks with them falls on this engine.
    if avatarPhase[id] ~= was and mp.forgiveFall then
        for _, f in pairs(actors.followersOf(id)) do pcall(mp.forgiveFall, f.obj) end
        for _, s in ipairs(actors.summonsOf(puppets[id] and puppets[id].obj)) do pcall(mp.forgiveFall, s) end
    end
end

local function despawnPuppet(id)
    local p = puppets[id]
    if not p then return end
    puppets[id] = nil
    plateState.dirty = true -- OT3-1066: its plate goes now, not at the next 0.5 s push
    pcall(combat.noteAvatarBody, p.obj, false) -- OT3-164
    if mp.isSystem() and mp.setAvatarPlayer then pcall(mp.setAvatarPlayer, p.obj, 0) end -- OT3-283
    if mp.isSystem() and mp.setRefPhases then pcall(mp.setRefPhases, p.obj, {}) end -- OT3-207: drop the body's tag
    pcall(function() puppetBodies[p.obj.id] = nil end)
    av.avatarStatsLast[id] = nil
    av.appliedPose[id] = nil -- a rejoin must not stream the last body's place
    av.pushAvatarPolicyQueued = true
    av.avatarStatsSentAt[id] = nil
    av.avatarUsing[id] = nil
    av.usePending[id] = nil
    av.lastInputFlags[id] = nil
    av.jumpPending[id] = nil
    lastFlags[id] = nil
    jumpEdges[id] = nil
    av.avatarItemStatesLast[id] = nil
    av.avatarItemStatesSentAt[id] = nil
    av.itemStatesBeat[id], av.effectsBeat[id] = nil, nil -- finding 614
    av.cries[id], av.rings[id] = nil, nil -- findings 2675, 2781
    av.ownerActive[id] = nil
    av.avatarSpellsReported[id] = nil
    av.avatarDocAppliedGen[id] = nil
    av.avatarEffectsReported[id] = nil
    av.leaving[id] = nil
    av.avatarOwnerEffectsSeen[id] = nil
    av.downedForget(id) -- OT3-294: no downed/protected flag outlives its body
    -- Guarded, and deliberately AFTER the bookkeeping above: remove() throws when the
    -- object is already gone or otherwise not removable ("Can't remove 0 of 0 items"), and
    -- an engine handler that throws ABORTS — which took the rest of MP_PlayerLeaveWorld
    -- with it, leaving the roster mirror stale and remoteCell/lastPose still holding a
    -- player who had left. Same transient-engine-state reasoning as tryTeleport.
    if mp.isSystem() then actors.refollow(id, nil) end -- release, re-aimed on respawn
    -- A REFUSED REMOVE IS RETRIED, NOT FORGOTTEN (480). remove() throws "Can't remove 0 of 0"
    -- while a teleport is in flight on the body (teleport zeroes the count until its action
    -- lands; the spawn's own placement and a PlayerCellChange follow both do this), and at
    -- a frame a second the despawn lands in that same frame often enough: fresh6's guest kept
    -- a live, untracked body of the host at the new spot whose puppet.lua then drove the
    -- tracked successor to its stale target every 3 s for the rest of the session.
    -- OUT OF THE AVATAR REGISTRY FIRST. Nothing else clears it: a SUPERSEDED reconnect left the
    -- old body registered beside the new one ("avatar registry ... (now 2)"), and guard and
    -- crime checks treat every registered body as a player.
    pcall(mp.setAvatar, p.obj, false)
    pcall(actors.dismissSummons, p.obj) -- finding 1898
    -- Disabled NOW if refused, removed later: a disabled object leaves the scene and its
    -- collision with it, so the retry can take as long as the teleport does.
    retry.remove(p.obj)
    print('[mp] puppet despawned for ' .. p.name .. ' (#' .. tostring(id) .. ')')
end

-- OT3-2696: LIGHT AROUND WHO ARRIVES BY AN INTERVENTION. Their own engine shows it on their body alone. Asked when it is
-- told, and once more when their copy is made: it may wait some seconds for its look.
function kit.arrivalLight(id)
    local r, p = remoteIdentity[id], puppets[id]
    if not (r and r.arrivedAt and p) then return end
    local okV, here = pcall(function() return p.obj:isValid() end)
    if not (okV and here) then return end
    if core.getRealTime() - r.arrivedAt <= 5 then pcall(function() p.obj:sendEvent('MP_Summoned', { fx = 'VFX_Summon_end' }) end) end
    r.arrivedAt = nil
end

local function spawnPuppet(id, pose)
    -- OT3-278: AN ENTRY WHOSE BODY IS GONE IS NO ENTRY. A body placed into a cell that then
    -- unloaded (or was removed under us) stays in `puppets`, and every later pose returned
    -- here -- that player had no avatar on the peer until they left view. Dropped and rebuilt.
    local had = puppets[id]
    if had then
        local okV, v = pcall(function() return had.obj:isValid() end)
        if okV and v then return end
        despawnPuppet(id)
    end
    if type(pose) ~= 'table' then return end
    if not poseInView(pose) then return end -- the next pose in range spawns it (480)
    -- OT3-1066: ON A CLIENT, NO BODY FOR A PLAYER WHOSE KNOWN CELL WE CANNOT SEE. A client puts
    -- every puppet in ITS OWN cell (destCellArg) at the pose's coordinates, and MP_MoveBatch
    -- spawns with no cell test of its own: after we take a door, the server -- which has not
    -- heard our cell change yet -- still batches the poses of the room we left, and each one
    -- built a body (and a nameplate) at the old room's coordinates inside the new one until the
    -- server's leave-view caught up; poseInView passes anything while we stand indoors. A
    -- player with no known cell (a first sighting outdoors) still spawns, as before.
    if not mp.isSystem() and remoteCell[id] ~= nil and not visibleFrom(ownCellKeyCache, remoteCell[id]) then return end
    -- ON THE PEER, NO CELL MEANS NO SPAWN. Falling back to destCellArg() puts the avatar in
    -- the PEER's own cell at the player's coordinates -- interior coords in an exterior, say
    -- -- and its pose stream then hard-snaps the owner into the void. The PlayerCellChange
    -- relay always arrives; waiting for it costs a frame, guessing costs the session.
    if mp.isSystem() and not remoteCell[id] then return end
    -- OT3-278: NO STRANGER'S BODY FIRST. Without a PlayerAppearance yet the body would be the
    -- template (another race, another face) and pop into the real look a moment later. A
    -- viewer waits for the look up to APPEARANCE_WAIT_S from the first pose, then falls back
    -- to the template as before (a lost relay must not leave a friend invisible). The peer
    -- never waits: its avatar is the simulation, not a picture.
    if not mp.isSystem() and not (remoteIdentity[id] and remoteIdentity[id].appearance) then
        remoteIdentity[id] = remoteIdentity[id] or {}
        local now = core.getRealTime()
        remoteIdentity[id].waitSince = remoteIdentity[id].waitSince or now
        if now - remoteIdentity[id].waitSince < 2.5 then return end -- APPEARANCE_WAIT_S
    end
    -- On the peer the body goes to the PLAYER'S cell (remoteCell relay); destCellArg is the
    -- LOCAL player's cell, which on a one-peer-many-anchors world is just where the peer
    -- happens to be parked.
    local cellArg
    if mp.isSystem() and remoteCell[id] then
        cellArg = inviteCellArg(remoteCell[id])
    else
        cellArg = destCellArg()
    end
    if not cellArg then return end
    -- %d, not tostring(): ids arrive through the JSON decoder as Lua floats, so tostring(2.0)
    -- is "2.0" and the fallback name rendered in the crosshair tooltip as "player 2.0".
    local name = rosterName(id) or string.format('player %d', math.floor(tonumber(id) or 0))
    local recordId = puppetRecordId(id, name)
    if not recordId then return end
    if not kit.bodyHere(id, recordId, 'spawn') then return end -- finding 927: bodyTick spawns it
    local obj = world.createObject(recordId)
    -- OT3-278: THE CELL NAME CAME OFF THE WIRE. An unknown interior (or a malformed pose) threw
    -- here, before the row below existed: the rest of MP_MoveBatch was lost for every later
    -- player, and each batch (~15 a second) orphaned one more body. Guarded; on a refusal the
    -- new body is removed and the refusal said once per player and cell.
    local okP, errP = pcall(function()
        local yaw = not mp.isSystem() and (pose.yaw or lastPose[id] and lastPose[id].yaw)
        if yaw then -- finding 1910: not facing north for the first pictures
            obj:teleport(cellArg, util.vector3(pose.x, pose.y, pose.z), { rotation = util.transform.rotateZ(yaw) })
        else
            obj:teleport(cellArg, util.vector3(pose.x, pose.y, pose.z))
        end
        -- Phase 3: on the SIM PEER the body is an AVATAR — driven by the owner's raw input
        -- (avatar.lua), producing the authoritative pose. Everywhere else it stays a puppet
        -- steered toward reported poses. Attaching both would have them fight over controls.
        if mp.isSystem() then
            print(string.format('[mp] avatar spawned for #%s at (%.0f,%.0f,%.0f) cell=%s',
                guard.int(id), pose.x or 0, pose.y or 0, pose.z or 0, tostring(remoteCell[id])))
            obj:addScript('scripts/mp/avatar.lua', { playerId = id })
        else
            obj:addScript('scripts/mp/puppet.lua', { playerId = id })
        end
    end)
    if not okP then
        guard.once('spawn:' .. tostring(id) .. ':' .. tostring(remoteCell[id]), string.format(
            '[mp] puppet spawn for #%s refused (cell %s): %s', guard.int(id), tostring(remoteCell[id]), tostring(errP)))
        retry.remove(obj)
        return
    end
    puppets[id] = { obj = obj, name = name, rec = recordId }
    puppetBodies[obj.id] = id
    plateState.dirty = true -- OT3-1066: the plate follows the NEW body (pushNameplates signs it)
    -- OT3-283: the engine maps this body to its player, so a kill or hit it lands hands that
    -- player to the victim's OnDeath / OnPCHitMe run (mwmp/puppets.hpp CauseTrigger).
    if mp.isSystem() and mp.setAvatarPlayer then pcall(mp.setAvatarPlayer, obj, id) end
    combat.noteAvatarBody(obj, true, id) -- OT3-164: a player's body, mapped or not (OT3-269: and whose)
    applyAvatarPhase(id) -- a new body (respawn, rebuild) keeps its player's phase
    -- THE WOLF. The appearance relay carries isWerewolf and a change rebuilds the body -- and
    -- the body was always built a man: nothing set the form on it. A transformed player looked
    -- human on every other screen, and the avatar fought with human hands on the peer.
    local app = remoteIdentity[id] and remoteIdentity[id].appearance
    if app and app.isWerewolf then
        pcall(function() types.NPC.setWerewolf(obj, true) end)
    end
    -- THE FANGS (backlog 154): the head swap reads the Vampirism effect, and the spellbook only
    -- reaches the avatar. The one spell that carries it goes on every puppet.
    if app and type(app.vampireSpell) == 'string' and app.vampireSpell ~= '' then
        pcall(function() types.Actor.spells(obj):add(app.vampireSpell) end)
    end
    if mp.isSystem() then actors.refollow(id, obj) end -- companions aim at the new body
    av.pushAvatarPolicy()
    av.applyAvatarDoc(id) -- Phase 2b: a doc that arrived before the body existed lands now
    -- OT3-1063 (finding 013): what this player is under goes on the new body (once it is placed).
    if av.observedActives[id] and next(av.observedActives[id]) then av.activesReplay[id] = true end
    print('[mp] puppet spawned for ' .. name .. ' (#' .. tostring(id) .. ')')
    kit.arrivalLight(id) -- OT3-2696
    -- Identity that arrived before the spawn applies now, so the first visible frame
    -- already has the right look/equipment/health.
    local worn = pushEquipmentToPuppet(id)
    if worn and not mp.isSystem() and types.Actor._dress then -- finding 1914: before it is drawn; its script is a frame later
        local slots = {}
        for slot, rec in pairs(worn) do slots[tonumber(slot) or slot] = rec end
        pcall(types.Actor._dress, obj, slots)
    end
    pushStatsToPuppet(id)
end

-- Appearance changed for a live puppet: records are immutable, so swap the object —
-- spawn a fresh one from the new record at the old pose, then remove the old.
local function rebuildPuppet(id)
    local p = puppets[id]
    if not p or not p.obj:isValid() then return end
    local look = not mp.isSystem() and puppetRecordId(id, rosterName(id) or p.name) -- as spawnPuppet names it
    if look and not kit.bodyHere(id, look, 'look') then return end -- finding 927: the old body stands until then
    -- WHERE IT IS GOING, not where it stood: obj.position lags a teleport still in flight (or
    -- queued in retry.lua), and the owner's last pose is newer than the body. Read before the
    -- despawn, which drops the queued move.
    local queued = retry.pendingTeleport(p.obj)
    local pos = (queued and queued.pos) or lastPose[id] or p.obj.position
    -- ON THE PEER THE OLD BODY'S OWN STATE GOES WITH IT (OT3-278). Its bars and attribute damage
    -- are the peer's, and the stored doc a rebuild re-applies is a mid-session one that carries
    -- neither (the server's copy would be a report old): the new body came up at the template's
    -- full bars -- a free heal for a look change -- and with every Damage Attribute gone.
    local carry = mp.isSystem() and av.carryBodyState(p.obj) or nil
    despawnPuppet(id)
    spawnPuppet(id, { x = pos.x, y = pos.y, z = pos.z })
    local np = puppets[id]
    if carry and np and np.obj and np.obj:isValid() then
        pcall(function() np.obj:sendEvent('mpAvatarStats', carry) end)
    end
    -- One line per look change (rare): what the new body was handed (OT3-300, s221 reads it).
    if carry then
        local dmg = {}
        for k, v in pairs(carry.attributes or {}) do if v ~= 0 then dmg[#dmg + 1] = k .. '=' .. tostring(v) end end
        table.sort(dmg)
        local d = carry.dynamic or {}
        print(string.format('[mp] avatar #%s rebuilt: carried hp=%.0f mp=%.0f ft=%.0f damage=%s at %.0f,%.0f,%.0f', tostring(id),
            (d.hp and d.hp.c) or -1, (d.mp and d.mp.c) or -1, (d.ft and d.ft.c) or -1,
            #dmg > 0 and table.concat(dmg, ',') or 'none', pos.x, pos.y, pos.z))
    end
end

-- finding 927 (bodywait.lua): may this player be shown so, wearing what they wear? The peer never waits: its
-- avatar is the simulation, not a picture.
kit.bodywait = require('scripts.mp.bodywait')
-- Finding 2860: names, wear, charge, soul and enchantment of what a trade or a letter carries, from our own records.
kit.itemwords = require('scripts.mp.itemwords')
kit.itemApi = { core = core, types = types, toLocal = function(id) return worldmp.toLocal(id) end }
function kit.bodyHere(id, look, what)
    if mp.isSystem() or not mp.prefetchBody then return true end
    local worn = {}
    local eq = remoteIdentity[id] and remoteIdentity[id].equipment
    for _, rec in pairs(eq and eq.slots or {}) do worn[#worn + 1] = tostring(worldmp.toLocal(rec)) end
    return kit.bodywait.here(mp, core.getRealTime(), id, look, worn, what)
end

function kit.bodyTick()
    local me = playerScript()
    local at = me and me.position
    local function far(id)
        local p = lastPose[id]
        return at and p and (p.x - at.x) ^ 2 + (p.y - at.y) ^ 2 + (p.z - at.z) ^ 2 or math.huge
    end
    for _, w in ipairs(kit.bodywait.due(mp, core.getRealTime(), far)) do
        print(string.format('[mp] player #%s: %s read ahead for %.1f s', guard.int(w.id), w.what, w.waited))
        if puppets[w.id] then
            if w.what == 'gear' then pushEquipmentToPuppet(w.id) else rebuildPuppet(w.id) end
        elseif lastPose[w.id] then
            spawnPuppet(w.id, lastPose[w.id])
        end
    end
end

-- A dead puppet/avatar stands back up where its owner respawned (backlog 138). Per-actor
-- resurrect (#293) un-deads the body and refills health in one engine step; MP_Revive clears
-- puppet.lua's dead latch; the bars follow. No body exists yet: spawn one instead.
local function revivePuppet(id, cellArg, pose)
    local p = puppets[id]
    if not (p and p.obj:isValid()) then
        if pose then spawnPuppet(id, pose) end
        return
    end
    -- FALLS, LATCHED (s20): the owner's respawn follows its death within a frame or two, so
    -- the 0.5 s mirror below can miss the whole time this body lay dead. Count it here.
    local okD, wasDead = pcall(types.Actor.isDead, p.obj)
    if okD and wasDead then p.falls = (p.falls or 0) + 1 end
    pcall(mp.resurrect, p.obj)
    if pose then
        -- OT3-1084: a body the peer placed on its owner's pose earlier in this frame is already
        -- mid-teleport (count 0 until the frame ends): queue the respawn for the next tick rather
        -- than have it refused. The placement then holds off until the owner arrives (placeAvatar).
        local okc, n = pcall(function() return p.obj.count end)
        local to = util.vector3(pose.x, pose.y, pose.z)
        if okc and n == 0 then retry.queue(p.obj, cellArg, to) else tryTeleport(p.obj, cellArg, to) end
        if mp.isSystem() then kit.holdForRespawn(id, pose, core.getRealTime()) end
    end
    pcall(function() p.obj:sendEvent('MP_Revive', {}) end)
    pushStatsToPuppet(id)
end

local function despawnAllPuppets()
    for id in pairs(puppets) do
        despawnPuppet(id)
    end
    remoteCell = {}
    lastPose = {}
    remoteIdentity = {}
end

-- Own cell changed: re-evaluate which remote players are still in the visibility bubble.
local function refreshVisibility()
    local ownKey = ownCellKeyCache
    for id, key in pairs(remoteCell) do
        if visibleFrom(ownKey, key) then
            if not puppets[id] and lastPose[id] then spawnPuppet(id, lastPose[id]) end
        else
            despawnPuppet(id)
        end
    end
end

local function mirrorPuppets()
    local m = {}
    for id, p in pairs(puppets) do
        if p.obj:isValid() then
            m[kit.idKey(id)] = 1 -- what the page reads: how many there are (finding 711)
            -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
            local pos = p.obj.position
            local eq = {}
            local ok, slots = pcall(types.Actor.getEquipment, p.obj)
            if ok then
                for _, item in pairs(slots) do eq[#eq + 1] = item.recordId end
                table.sort(eq)
            end
            local rec = types.NPC.records[p.obj.recordId]
            local okS, st = pcall(types.Actor.getStance, p.obj)
            -- What this puppet is visibly under (MP_AvatarActiveSpells on an observer).
            local actives = {}
            pcall(function()
                for _, sp in pairs(types.Actor.activeSpells(p.obj)) do
                    if sp.temporary then actives[#actives + 1] = tostring(sp.id) end
                end
            end)
            table.sort(actives)
            local okD, dead = pcall(types.Actor.isDead, p.obj)
            local okW, were = pcall(types.NPC.isWerewolf, p.obj) -- OT3-439: s459 reads the wolf form a friend sees
            -- OT3-649: the vampire face a friend sees. The head swap reads a Vampirism effect on the
            -- body; the puppet gets it from appearance.vampireSpell (spawnPuppet adds that spell), so
            -- s728 reads whether this body carries a spell with that effect, as identity.lua does.
            local okV, vamp = pcall(function()
                for _, spell in pairs(types.Actor.spells(p.obj)) do
                    for _, e in ipairs(spell.effects or {}) do
                        if e.id == 'vampirism' then return true end
                    end
                end
                return false
            end)
            -- OT3-321: the facing this observer draws, from the owner's relayed yaw (s991: a
            -- touch look drag turns the player as a friend sees it).
            local okY, yaw = pcall(function() return p.obj.rotation:getYaw() end)
            m[kit.idKey(id)] = { x = pos.x, y = pos.y, z = pos.z, yaw = okY and yaw or nil,
                name = rec and rec.name or p.name, eq = eq, actives = actives, dead = okD and dead or false, were = okW and were == true or false,
                vamp = okV and vamp == true or false, falls = p.falls or 0,
                flags = lastFlags[id] or 0, jumps = jumpEdges[id] or 0, stance = okS and st or -1,
                hp = remoteIdentity[id] and remoteIdentity[id].dynamic and remoteIdentity[id].dynamic.hp and remoteIdentity[id].dynamic.hp.c } -- s2590
            -- OT3-1538: what DRAWS this friend see-through, as the engine holds it (mp.testActorFade:
            -- the Invisibility modifier and Chameleon magnitude in its MagicEffects, the Animation's
            -- alpha). `actives` says the relay landed; this says the effect reached the renderer.
            if mp.testActorFade then
                local okF, f = pcall(mp.testActorFade, p.obj)
                local inv, cham, alpha = tostring(okF and f or ''):match('^([^,]+),([^,]+),([^,]+)$')
                if inv then
                    m[kit.idKey(id)].fade = { inv = tonumber(inv), cham = tonumber(cham), alpha = tonumber(alpha) }
                end
            end
            -- @testhook end
        end
    end
    mp.set('puppets', json.encode(m))
end

-- --- M2: rejoin restore orchestration ----------------------------------------------------
-- SessionWelcome.playerRecord (captured by net.lua) is applied once the player object
-- exists: grant the stored inventory (createObject+moveInto — only global can), teleport to
-- the stored position, then hand the record to player.lua (chargen/stats/spells/equipment).
-- (pendingRestore itself is declared above chargenTick.)
local testItemRecordId = nil -- dynamic record for the equiptest harness hook

-- M3 test-hook state
local chestRecordId = nil
local chestObj = nil
local lastChestOpId = nil
local testCastSpellId = nil -- created once by mpTestCastAt (harmful)
local testHealSpellId = nil -- ...and the beneficial one (Restore Health)
local lastDoorMirror = 0

local function nearestDoor()
    local player = playerScript()
    if not (player and player.cell) then return nil end
    local best, bestDist = nil, math.huge
    local function scan(cell)
        if not cell then return end
        local ok, doors = pcall(function() return cell:getAll(types.Door) end)
        if not ok then return end
        for _, door in ipairs(doors) do
            if not types.Door.isTeleport(door) then
                local d = (door.position - player.position):length()
                if d < bestDist then
                    best, bestDist = door, d
                end
            end
        end
    end
    if player.cell.isExterior then
        -- The village spans several grid cells; scan the player's 3x3 neighborhood.
        for dx = -1, 1 do
            for dy = -1, 1 do
                pcall(function() scan(world.getExteriorCell(player.cell.gridX + dx, player.cell.gridY + dy)) end)
            end
        end
    else
        scan(player.cell)
    end
    return best
end

-- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
-- OT3-278: the nearest content ref of `recordId` around the player (the 3x3 outdoors, the room
-- indoors) for which ok(obj) holds. Used by the setenabled: / activate: harness hooks.
local function nearestContentRef(recordId, ok, quiet)
    local player = playerScript()
    local best, bestD = nil, math.huge
    -- What the scan met of this record, said on a miss: s206 #3 had A's probe show the NPC
    -- standing while this returned nothing, and one throw anywhere used to abort the whole scan
    -- silently (a single pcall around every cell). Per object now, and each candidate's reason.
    local seen, why = {}, nil
    local rec = string.lower(tostring(recordId or ''))
    local cells = {}
    local okP = pcall(function()
        cells = { player.cell }
        if player.cell.isExterior then
            cells = {}
            local gx, gy = player.cell.gridX, player.cell.gridY
            for dx = -1, 1 do
                for dy = -1, 1 do
                    local okc, c = pcall(world.getExteriorCell, gx + dx, gy + dy)
                    if okc and c then cells[#cells + 1] = c end
                end
            end
        end
    end)
    if not okP then why = 'no player cell' end
    for _, cell in ipairs(cells) do
        local okA, all = pcall(function() return cell:getAll() end)
        if not okA then why = 'getAll threw: ' .. tostring(all); all = {} end
        for _, obj in ipairs(all) do
            local okO, err = pcall(function()
                if not obj:isValid() or string.lower(obj.recordId) ~= rec then return end
                local good = obj.contentFile ~= nil and ok(obj)
                if #seen < 6 then
                    seen[#seen + 1] = string.format('%s@%s enabled=%s content=%s', tostring(obj.id),
                        tostring(obj.cell and (obj.cell.isExterior and (obj.cell.gridX .. ',' .. obj.cell.gridY) or obj.cell.name)),
                        tostring(obj.enabled), tostring(obj.contentFile))
                end
                if good then
                    local d = (obj.position - player.position):length()
                    if d < bestD then best, bestD = obj, d end
                end
            end)
            if not okO then why = 'object threw: ' .. tostring(err) end
        end
    end
    if not best and not quiet then
        print(string.format('[mp] nearestContentRef %s: none of %d cells; saw [%s]%s', rec, #cells,
            table.concat(seen, '; '), why and (' ' .. why) or ''))
    end
    return best
end
-- @testhook end

-- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
-- Finding 711: for the scenarios only. The page reads none of it, and a player paid for it twice a second.
local function mirrorDoor(now)
    if mp.isSystem() or now - lastDoorMirror < 0.5 then return end -- finding 611: no page on the peer
    lastDoorMirror = now
    local door = nearestDoor()
    if door then
        mp.set('doorOpen', tostring(not types.Door.isClosed(door)))
        mp.set('doorLocked', tostring(types.Lockable.isLocked(door)))
        mp.set('doorTurning', tostring(types.Door.getDoorState(door) ~= types.Door.STATE.Idle)) -- s2084
    end
end
-- @testhook end

-- Does the cell a stored position names still exist in THIS load order? A character parked
-- in a removed mod's interior (or a disabled expansion's cell) has a cellKey nothing here
-- resolves; teleporting to it throws, and the F5 path then dropped them at exterior 0,0 --
-- open sea -- and persisted the drowning (backlog 317).
local function cellExists(cellKey)
    local gx, gy = parseExteriorKey(cellKey)
    local ok, cell = pcall(function()
        if gx then return world.getExteriorCell(gx, gy) end
        return world.getCellByName(cellKey)
    end)
    return ok and cell ~= nil
end

local function teleportPlayerTo(position)
    local player = playerScript()
    if not player or not position then return end
    local gx, gy = parseExteriorKey(position.cellKey)
    local cellArg = gx and '' or position.cellKey
    local ok, err = pcall(function()
        player:teleport(cellArg, util.vector3(position.x, position.y, position.z))
    end)
    if not ok then print('[mp] restore teleport failed: ' .. tostring(err)) end
end

-- Restoring the position ONCE loses a race. On a page reload the engine is still placing the
-- player itself (a ?start= deep-link, or the save/chargen spawn), and that placement can land
-- AFTER our teleport and silently overwrite it — observed intermittently as a resumed player
-- snapping back to the start point instead of where they logged out. So re-assert the target
-- for a short window and stop as soon as it sticks, rather than trusting a single apply.
local restoreTarget = nil -- {cellKey=, x=, y=, z=, deadline=}
local RESTORE_HOLD_SECONDS = 8
local bootRoom = require('scripts.mp.bootroom') -- finding 924
local RESTORE_EPSILON = 25 -- units; well inside the ~300u error this exists to catch

local function dist3(a, b)
    local dx, dy, dz = a.x - b.x, a.y - b.y, a.z - b.z
    return math.sqrt(dx * dx + dy * dy + dz * dz)
end

-- Deliberately dumb: re-assert the target EVERY tick it is off, for a short window.
--
-- A cleverer version (only correct on a detected single-tick "jump", so a player who walks
-- away is never dragged back) tested WORSE — the engine's post-reload placement does not
-- always arrive as one clean jump, and teleports are deferred to the next
-- synchronizedUpdate, so any one-shot correction is easily lost. The window is what keeps
-- this safe instead: 8s is long enough to outlast a slow world load on a busy machine, and
-- short enough that a player is very unlikely to have walked 25+ units of their own accord
-- before it lapses. Correctness of "you are where you logged out" beats elegance here.
-- ...UNLESS THE PLAYER HAS TAKEN THE CONTROLS. "Very unlikely to have walked 25+ units" was
-- wrong: walking is ~100 units a second, and a player who starts moving the instant the world
-- appears was dragged back to the spawn for the rest of the window, twice in a row (s110
-- measured it as a snap that never stuck). The engine's late placement never presses a key;
-- the player does. Any control input, or a scripted snap, ends the hold on the spot.
-- The hold is mirrored as restoreHold ('1' while it re-asserts, '0' once it lapsed or was
-- released): a scripted move inside the window (a quest's PositionCell on the player in the
-- first seconds after a login) was undone by it (s484 after its relog, sweep of 2026-11-17).
-- OT3-722: a script's move of the player ends the hold too (releaseHoldForScriptMove). The
-- engine's late placement is never an mwscript opcode (worldimp's ?start= / spawn), while a
-- quest's PositionCell / Position / SetPos on the player is (noteSelfScriptMove, OT3-349).
-- OT3-1063 (finding 402): THE DEFAULT START IS NEVER ANNOUNCED. player.lua sends its join-time
-- PlayerCellChange the moment the session is Joined; a returning character still stands at the
-- default start (cell 0,0) then, for up to restoreTick's 8 s wait plus the teleport. The server
-- took that for the character's real spot: it saved cell 0,0 as their position (a tab closed on
-- the loading screen logged them back in there), anchored the peer on cell 0,0, showed them to
-- everyone there, fired 0,0's owed quest spawns, then counted the restore teleport as a far jump.
-- mpSession.placePending is armed with recordPending (Joined with a record) and cleared here once
-- the record's placement is done: arrived, applied in place, the hold let go, or no spot to go to.
local function placeDone(why)
    if kit.ordered or kit.trip then return end -- finding 1241: the server's own move has not landed yet; bootRoomTick says when
    pcall(function()
        local sec = require('openmw.storage').globalSection('mpSession')
        if sec:get('placePending') == true then
            sec:set('placePending', false)
            print('[mp] placement done (' .. tostring(why) .. '): the cell may be announced')
        end
    end)
end

-- Finding 2788: a login is no visit: the innkeeper whose night is over locks the room when his guest next comes in, not
-- behind the one who signed out in it (mwworld/loginarrival.hpp).
function kit.takeHome(position)
    if mp.goesHome then pcall(mp.goesHome) end
    teleportPlayerTo(position)
end

-- finding 924: a returning character waits in the boot room (bootroom.lua). Home is named to the page, and the
-- teleport the hold below owes is made when its files are here.
function kit.readHomeAhead(t)
    mp.prefetchArrival(parseExteriorKey(t.cellKey) and '' or t.cellKey, t.x, t.y, t.z)
    t.homeSince = core.getRealTime()
    mp.set('homeWait', '1') -- the page's loading screen waits with us (index.html awaitRestore)
end

function kit.homeHere(t, now)
    local here, waited = mp.arrived(), now - t.homeSince
    if not here and waited < bootRoom.HOME_WAIT_S then return false end
    t.homeSince = nil
    t.deadline = now + RESTORE_HOLD_SECONDS
    mp.set('homeWait', '0')
    print(string.format('[mp] home %s after %.1f s', here and 'read ahead' or 'still on its way', waited))
    return true
end

local function releaseRestoreHold(why)
    if restoreTarget and restoreTarget.homeSince then
        -- finding 924: a key pressed behind the loading screen, or a correction of the pose in this room, is no
        -- reason to stay in it. Finding 1241: nor is its own door (finding 811), which leads nowhere they know.
        if why == 'controls' or why == 'snap' or why == 'door' then return end
        mp.set('homeWait', '0')
    end
    placeDone('hold released: ' .. tostring(why))
    if restoreTarget then
        restoreTarget = nil
        mp.set('restoreHold', '0')
        print('[mp] restore hold released: ' .. tostring(why))
    end
end

-- OT3-1063 finding 809: THE AMULET OF MAGAS VOLAR WORKS ONCE (amuletDaedraScript: doneonce -1), and no
-- door leads there. A single-player death in there loads a save from before the trip; here the dead come
-- back in a town with an amulet that says nothing, and Lord Volar's Crescent Blade out of reach. A move the
-- server orders out of there (a respawn, /stuck, staff) makes it ask again. His own death takes it away.
function kit.amuletAgain()
    pcall(function()
        local player = playerScript()
        if string.lower(player.cell.name) ~= 'magas volar' then return end
        for _, item in ipairs(types.Actor.inventory(player):findAll('daedric_special')) do
            local script = world.mwscript.getLocalScript(item)
            if script then script.variables.doneonce, script.variables.reset = 0, 0 end
        end
    end)
end

-- OT3-1063 finding 800: A MOVE THE SERVER ORDERS IS WHERE THE PLAYER BELONGS. The hold above and the
-- login record (queued, or still in net before the Joined transition) both carry the LOGOUT spot, and
-- only an accepted invite dropped them. A respawn whose wait ran out while the player was away comes
-- 1.5 s after the login: they stood at the respawn point for 70 ms, then were back where they had died (live
-- 2026-12-22). A Follow took the fare and brought them back; so did a staff move and /stuck. Every
-- ordered move calls this first.
function kit.orderedMove(why)
    kit.ordered = true -- finding 1241
    kit.trip = nil -- OT3-3272: the last order wins (a respawn in the frames a Follow waits)
    releaseRestoreHold(why)
    if pendingRestore then pendingRestore.position = nil end
    if net.playerRecord then net.playerRecord.position = nil end
    kit.amuletAgain()
    -- Finding 804: a chest or corpse window left open came along, and every take from it was refused.
    toPlayer('MP_OrderedMove', {})
end

-- OT3-1063 finding 803: ON THE GROUND UNDER THE FRIEND, NOT IN THE AIR BESIDE THEM. A Follow or an
-- invite names the other player's live spot, and they may be levitating, jumping or falling: the
-- arriving friend dropped from there. Vanilla sets a traveller down with the engine's ground trace
-- (onGround). The trace takes the seabed for ground, so landingTick finishes the landing where there
-- is water (shared.landingZ).
function kit.landBeside(player, data)
    local x, y, z = data.x or 0, data.y or 0, data.z or 0
    player:teleport(inviteCellArg(tostring(data.cellKey)), util.vector3(x, y, z), { onGround = true })
    kit.landing = { cellKey = string.lower(tostring(data.cellKey)), x = x, y = y, z = z, till = core.getRealTime() + 5 }
end

-- OT3-3272: THE LOADING SCREEN BEFORE THE JOURNEY. The load holds the page, so a Follow or an accepted invite left the
-- old picture standing until it was over. The page raises its screen first, as for a strider (mwgui/tripdelay.hpp),
-- and the move is made two updates later. A paused game makes no updates: then at once, for the fare is paid.
-- Until then it counts as a move under way (kit.ordered, finding 1241). `failed`: the line said when it cannot be made.
function kit.travelBeside(player, data, failed, done)
    local function go()
        kit.ordered = true
        local ok, err = pcall(kit.landBeside, player, data) -- finding 803
        if ok then if done then done() end return end
        print('[mp] the move beside a friend failed: ' .. tostring(err))
        notice(l10n.msg(failed))
    end
    kit.tripSeq = (kit.tripSeq or 0) + 1
    mp.set('cellLoad', 'beside-' .. kit.tripSeq)
    local okP, paused = pcall(core.isWorldPaused)
    if okP and paused then return go() end
    kit.trip = { go = go, updates = 0 }
end

function kit.tripTick()
    local t = kit.trip
    if not t then return end
    t.updates = t.updates + 1
    if t.updates <= 2 then return end -- the first one is the order's own
    kit.trip = nil
    t.go()
end

-- The teleport lands at the end of the frame: finish it on the first tick that sees us there, once.
function kit.landingTick()
    local l = kit.landing
    if not l then return end
    local player = playerScript()
    if not player or core.getRealTime() > l.till then kit.landing = nil return end
    local at = player.position
    if string.lower(tostring(shared.cellKeyOf(player.cell))) ~= l.cellKey
        or math.abs(at.x - l.x) > 64 or math.abs(at.y - l.y) > 64 then return end
    kit.landing = nil
    local z = shared.landingZ(l.z, at.z, player.cell.waterLevel)
    if z then player:teleport(player.cell, util.vector3(at.x, at.y, z)) end
end

-- OT3-722: player.lua drained a script move of us (mp.takeSelfScriptMove) and forwarded it.
-- The event lands a frame or two after the move, and the hold may have re-asserted the login
-- spot in between (a teleport, deferred); so once the hold lets go, the script's destination
-- is put back if the player is not standing on it. With no hold, nothing is done: the move
-- already stands.
-- OT3-752: NOT A NEW GAME'S OWN START SCRIPT. Every session is a new game (--skip-menu), and
-- its start scripts ("main", which the engine always starts, and the StartScript records)
-- run as soon as the restore gate lets MWScript go: the ?nomw demo's Main is
-- `player->positioncell ... "village"`, the new game's own placement done as mwscript. That is
-- exactly the late placement the hold exists to undo (s21 on ee5bc661: the rejoined player was
-- put back at the village spawn, 402 u off the logout spot). Such a move neither releases the
-- hold nor is put back; the hold goes on re-asserting the login spot.
local function newGameScriptMove(move)
    local name = type(move) == 'table' and type(move.script) == 'string' and string.lower(move.script) or ''
    return name == 'main' or name == 'startup' or name == 'marktrstartscript' or name == 'bmstartupscript'
end

local function releaseHoldForScriptMove(move)
    if not restoreTarget then return end
    if newGameScriptMove(move) then
        print('[mp] restore hold: a move by the new game\'s start script ' .. tostring(move.script) .. ' does not release it')
        return
    end
    releaseRestoreHold('script')
    if type(move) ~= 'table' or type(move.cellKey) ~= 'string' or move.cellKey == ''
        or type(move.x) ~= 'number' or type(move.y) ~= 'number' or type(move.z) ~= 'number' then return end
    local player = playerScript()
    if not player then return end
    local here = shared.cellKeyOf(player.cell)
    if here ~= move.cellKey or dist3(player.position, move) > RESTORE_EPSILON then
        print('[mp] restore hold: the script move to ' .. move.cellKey .. ' put back')
        teleportPlayerTo({ cellKey = move.cellKey, x = move.x, y = move.y, z = move.z })
    end
end

local function restorePositionTick(now)
    if not restoreTarget then return end
    local player = playerScript()
    if not player then return end
    if restoreTarget.homeSince and not kit.homeHere(restoreTarget, now) then return end
    if now > restoreTarget.deadline then
        if dist3(player.position, restoreTarget) > RESTORE_EPSILON then
            print('[mp] restore position never took hold')
        end
        placeDone('deadline')
        restoreTarget = nil
        mp.set('restoreHold', '0')
        return
    end
    if dist3(player.position, restoreTarget) > RESTORE_EPSILON then kit.takeHome(restoreTarget)
    else placeDone('arrived') end
end

-- OT3-1063 (finding 400): the default start's actors stay still until the restore moves us
-- (bootquiet.lua): their AI, run here because nobody holds cell 0,0, filled every join's loading
-- screen with a fight's noise.
local bootQuiet = require('scripts.mp.bootquiet')
local bootQuietState, bootQuietFrozen = bootQuiet.new(), {}
local function bootQuietTick(now)
    if bootQuietState.released and next(bootQuietFrozen) == nil then return end
    local player = playerScript()
    local hold = bootQuiet.step(bootQuietState, {
        system = mp.isSystem(), cellKey = player and shared.cellKeyOf(player.cell) or nil, now = now,
        joined = net.state == 'Joined', recordPending = pendingRestore ~= nil, positionPending = restoreTarget ~= nil })
    local list = {}
    if hold then
        for _, a in ipairs(world.activeActors) do
            if not types.Player.objectIsInstance(a) then list[#list + 1] = a end
        end
    end
    local n = bootQuiet.apply(hold, bootQuietFrozen, list, actors.isPuppetedActor, function(obj, on)
        pcall(function() obj:sendEvent('MP_BootQuiet', { on = on }) end)
    end)
    -- Said with how many were held: after the move home none of them is loaded any more, and a line
    -- for those still here alone was never printed (s1713, 2026-12-22).
    if hold then bootQuietState.held = (bootQuietState.held or 0) + n
    elseif (bootQuietState.held or 0) > 0 then
        print('[mp] default start released (' .. tostring(bootQuietState.why) .. '): held ' .. bootQuietState.held .. ' actor(s), AI back on ' .. n)
        bootQuietState.held = nil
    end
end

-- finding 924: joined with no place to go (nothing saved, or the cell is gone): out to the default start.
local bootRoomState = {}
function kit.bootRoomTick()
    local player = playerScript()
    if not player then return end
    local what = bootRoom.step(bootRoomState, { system = mp.isSystem(), cellKey = shared.cellKeyOf(player.cell), now = core.getRealTime(),
        joined = net.state == 'Joined', recordPending = pendingRestore ~= nil, positionPending = restoreTarget ~= nil, ordered = kit.ordered or kit.trip ~= nil })
    kit.ordered = nil
    if what == 'leave' then
        mp.set('homeWait', '1')
        player:teleport('', util.vector3(bootRoom.DEFAULT_START.x, bootRoom.DEFAULT_START.y, 0), { onGround = true })
    elseif what == 'left' then
        mp.set('homeWait', '0')
        placeDone('out of the boot room')
    end
end

local restoreWaitUntil = nil
-- Item states waiting for a restore grant to land (restoreTick queues, selfStatesTick applies).
local pendingSelfStates = nil
local function selfStatesTick()
    if not pendingSelfStates or reconcile.generation() <= pendingSelfStates.gen then return end
    local player = playerScript()
    if not player then return end
    local states = pendingSelfStates.states
    local inventory = types.Actor.inventory(player) -- OT3-278: read before the queue is let go
    pendingSelfStates = nil
    local restored = 0
    for recId, bucket in pairs(states) do
        local okAll, n = pcall(applyItemStates, inventory, worldmp.toLocal(recId), bucket, 'self')
        if okAll then restored = restored + n
        else print('[mp] restore: item state for "' .. tostring(recId) .. '" did not apply') end
    end
    if restored > 0 then print('[mp] restored state on ' .. tostring(restored) .. ' item(s)') end
end
-- Finding 540: what the pack held on this page's first frame, before any restore: the boot
-- template's clothes. restoreTick takes out what the record does not hold.
function kit.bootPackTick()
    if kit.bootPack or mp.isSystem() then return end
    local player = playerScript()
    if player then kit.bootPack = require('scripts.mp.restoregate').bootPack(types.Actor.inventory(player)) end
end
local function restoreTick()
    if not pendingRestore then return end
    local player = playerScript()
    if not player then return end
    -- PLAYER-MADE RECORDS FIRST. The inventory names a brewed potion or a self-enchanted ring
    -- by its server id (mp_<kind>_<n>); RecordsSync, which teaches this engine those records,
    -- is sent at the same join and may land a tick after the record we are about to apply.
    -- Creating the item before its record exists loses it. Wait for the registry, bounded:
    -- a record the server no longer has must not hold the whole restore hostage.
    local now = core.getRealTime()
    -- Finding 627: every part of the record that names one, not only the pack: with nothing made in
    -- the pack, a made spell in the book, on a quick key, readied or still running went out under an
    -- id this engine did not know yet, and was dropped. MP_RestoreDone ends the wait early: the
    -- server has sent every record it has by then (finding 609).
    restoreWaitUntil = restoreWaitUntil or (now + 8)
    if now < restoreWaitUntil and not kit.restoreSetIn then
        local function owed(v)
            if type(v) == 'string' then return v:sub(1, 3) == 'mp_' and not worldmp.isNetRecord(v) end
            if type(v) ~= 'table' then return false end
            for _, x in pairs(v) do
                if owed(x) then return true end
            end
            return false
        end
        for _, part in ipairs({ 'inventory', 'equipment', 'spells', 'quickKeys', 'selection', 'actives' }) do
            if owed(pendingRestore[part]) then return end
        end
    end
    restoreWaitUntil = nil
    mp.set('restoreFired', '1')
    -- OT3-278: APPLY, THEN CLEAR. pendingRestore was cleared first, so a throw in any step below
    -- (standing, the explored replay, the id maps) lost MP_ApplyRecord -- the whole rejoin
    -- restore -- for the session. Each step runs isolated and is remembered once done; the
    -- record stays pending until every step has run, and a step that keeps throwing is given
    -- up after RESTORE_TRIES frames (the record is then forwarded with what did apply).
    local record = pendingRestore
    local prog = record._mpRestore or { done = {}, tries = 0, granted = 0 }
    record._mpRestore = prog
    local function run(name, fn)
        if prog.done[name] then return end
        if guard.step('restore.' .. name, fn) then prog.done[name] = true end
    end
    run('inventory', function()
    local inventory = types.Actor.inventory(player)
    local granted = 0
    -- Server doc shape: inventory is a flat [{id,n},...] array (persist/playerstore.ts).
    --
    -- RECONCILE, NEVER RE-GRANT. This used to create the whole stored inventory outright, on
    -- the assumption that a restore lands in an empty character. It does not on a WORLD
    -- SWITCH: the engine keeps the same player actor, with everything already in it, so every
    -- Solo->Public->Solo trip added another full copy of the doc — 261 gold became 783 in two
    -- switches. Grant only the shortfall, using the same countOf idiom as the puppet grant
    -- path above.
    --
    -- Deliberately does NOT remove a surplus. The doc is written behind a debounce, so a
    -- player holding MORE than it records is the ordinary case of having picked something up
    -- since the last flush — treating that as a dupe to be confiscated would destroy real
    -- items to fix a cosmetic count. This stops the growth; it does not heal an inventory
    -- already inflated by the old behaviour.
    -- MAP THE RECORD ID FIRST. A player-made item (enchanted, alchemy) is a DYNAMIC record, and
    -- dynamic ids are minted per world by an engine-global counter -- so world A's
    -- "Generated:0x3" and world B's are different records wearing the same string. Handing the
    -- doc's raw id to createObject in another world builds whatever that string happens to mean
    -- HERE, silently. The object path has guarded this since M7 (objects.lua:325).
    -- OT3-278: A WARM RESUME -- this engine already holds this character (a redial, not a page
    -- load) -- is not a restore. The pack here is the newest copy of everything the server did
    -- not change itself, so those ids are left alone (the next declaration reports them through
    -- the normal checks). Granting the "shortfall" gave back whatever was spent or dropped in the
    -- seconds whose declaration the dead connection swallowed: a small duplication anyone could
    -- trigger by pulling the cable. The ids the server DID change since its last declaration
    -- (record.invSrv: a trade, a container take/put, a drop) take the server's count both ways.
    -- An older server sends no invSrv: the grant below is as before.
    local only = nil
    prog.sameChar = net.restoredChar ~= nil and net.restoredChar == net.characterId -- finding 313
    if type(record.invSrv) == 'table' and net.restoredChar ~= nil and net.restoredChar == net.characterId then
        only = {}
        for _, id in ipairs(record.invSrv) do only[string.lower(tostring(id))] = false end
    end
    if prog.firstHere == nil then prog.firstHere = net.restoredChar == nil and record.liveEngine ~= true end -- finding 540: this page's first character
    net.restoredChar = net.characterId
    if (prog.firstHere or only) and net.outbox then -- findings 1159 (a reloaded page), 1384 (a dropped line): what the last lines gave and took
        local told, short = record.inventory, nil
        record.inventory, short = reconcile.withStoredPack(told, net.outbox, net.flags and net.flags.oseq, record.gives, only)
        objects.shortIs(only, short) -- finding 2514
        if record.inventory ~= told then record.packAhead = true end
    end
    -- Finding 1159: the server has not heard of this pack: a line's last gives and takes are in it, or this page played on while the
    -- line was dead. It is told after the restore (identity.lua applyPhase2), not when something next changes in it.
    if only or record.liveEngine then record.packAhead = true end
    local items = {}
    for _, entry in ipairs(record.inventory or {}) do
        local lid = string.lower(tostring(entry.id or ''))
        if only == nil or only[lid] ~= nil then
            if only then only[lid] = true end
            for _, e in ipairs(reconcile.overLocals(inventory, worldmp.localsOf(entry.id), entry.n or 1)) do items[#items + 1] = e end
            -- A player-made item's restore, said once (s153 #148).
            if lid:sub(1, 3) == 'mp_' then
                print(string.format('[mp] restore made item %s -> %s: doc %s',
                    tostring(entry.id), tostring(items[#items].id), tostring(items[#items].n)))
            end
        end
    end
    -- A changed id the doc no longer lists at all: the server took every one (a trade, a put).
    for id, listed in pairs(only or {}) do
        for _, lid in ipairs(listed and {} or worldmp.localsOf(id)) do items[#items + 1] = { id = lid, n = 0 } end
    end
    local r = { added = 0, removed = 0 }
    if record.liveEngine and only == nil then
        -- OT3-480: grant only on a cold boot; on a live-engine resume declare the inventory afresh.
        -- (A server that names the ids it changed -- invSrv, the warm path above -- is reconciled
        -- for exactly those ids instead.)
        print('[mp] restore: live engine resumed, inventory grant skipped')
        toPlayer('MP_ForgetDeclared', { kind = 'PlayerInventory' })
        toPlayer('MP_ForgetDeclared', { kind = 'PlayerEquipment' })
    else
        r = reconcile.reconcileInventory({
            inventory = inventory, items = items, key = 'self', shed = only ~= nil, onlyListed = only ~= nil,
            createObject = function(rid, n) return world.createObject(rid, n) end,
        })
    end
    net.givesHad = net.givesHad or {}
    for _, g in ipairs(record.gives and reconcile.lateGives(record.gives, only, net.givesHad) or {}) do -- finding 1381
        local rid = worldmp.toLocal(g.id)
        local okG, obj = pcall(world.createObject, rid, g.n)
        if okG and obj then
            reconcile.moveInto(obj, inventory, 'self', rid)
            print(string.format('[mp] warm resume: %s x %s was given while the line was dead', guard.int(g.n), tostring(g.id)))
        end
    end
    if prog.firstHere and type(record.inventory) == 'table' then -- finding 540 (no declared pack: chargen never ended)
        for _, e in ipairs(require('scripts.mp.restoregate').templateLeftovers(kit.bootPack, items, record.equipment, inventory)) do
            local left = e.n
            for _, item in ipairs(inventory:getAll()) do
                if left > 0 and item.recordId == e.id then
                    local k = math.min(left, item.count or 1)
                    item:remove(k)
                    left = left - k
                end
            end
            print(string.format('[mp] restore: %s x %s of the start outfit taken out (not in the record)', guard.int(e.n), tostring(e.id)))
        end
    end
    granted = r.added
    mp.set('restoreMode', only and ('warm:' .. guard.int(#items)) or 'cold')
    if only then print(string.format('[mp] warm resume: %s server-changed id(s) set, %s added, %s removed', guard.int(#items), guard.int(r.added), guard.int(r.removed))) end
    prog.granted = granted
    prog.only = only -- the item-states step below reads the same warm set
    end)
    -- Finding 2515: a step of its own, and only behind a pack that was set: run again, the step above would count what waits in the outbox twice.
    if prog.done.inventory then run('barterHeard', function() objects.barterHeard(record.saidNo, prog.only) end) end
    run('itemStates', function()
    local only = prog.only
    -- PER-ITEM STATE, after the grant has LANDED. Without it every rejoin handed back fully
    -- repaired gear, fully charged enchantments and empty soul gems (createObject builds a
    -- FRESH object; the doc keeps the state). Applied in the grant's own frame it wrote onto
    -- stacks that were not there yet -- the adds land at the end of the frame -- and did the
    -- same thing silently. selfStatesTick applies it once the frame is over.
    if not (record.liveEngine and only == nil) and record.itemStates and next(record.itemStates) ~= nil then -- OT3-480
        local states = record.itemStates
        if only then -- warm: only the stacks the server changed; the rest wear what they wear here
            states = {}
            for id, bucket in pairs(record.itemStates) do
                if only[string.lower(tostring(id))] ~= nil then states[id] = bucket end
            end
        end
        if next(states) ~= nil then pendingSelfStates = { states = states, gen = reconcile.generation() } end
    end
    end)
    run('position', function()

    -- A position in a cell this load order no longer has: the Welcome's respawn point
    -- (flags.respawn, the world's [rules].respawn*) instead, and say so (backlog 317).
    if record.position and not cellExists(record.position.cellKey) then
        local fb = net.flags and net.flags.respawn
        print('[mp] restore: cell "' .. tostring(record.position.cellKey) .. '" is not in this load order')
        if type(fb) == 'table' and type(fb.cellKey) == 'string' and cellExists(fb.cellKey) then
            notice(l10n.msg('cl.restore.moved_to', { cell = tostring(fb.cellKey) }))
            record.position = { cellKey = fb.cellKey, x = fb.x or 0, y = fb.y or 0, z = fb.z or 0 }
        else
            notice(l10n.msg('cl.restore.start_default'))
            record.position = nil
        end
    end
    mp.set('restorePos', record.position and json.encode(record.position) or 'none')
    -- finding 313: a warm resume (live engine, same character) keeps the live spot when it is
    -- in the record's cell and within a short outage's reach: no snap back, no second fall.
    local keepLive, keepWhy = false, nil
    if record.position then
        -- Finding 1441: dead here and alive there: the server raised us, at the spot it names.
        local raised = record.deathWait == nil and types.Actor.isDead(player)
        keepLive, keepWhy = require('scripts.mp.restoregate').keepLivePosition(record.liveEngine == true and prog.sameChar == true and not raised,
            shared.cellKeyOf(player.cell), player.position, record.position, net.heardBefore)
        if keepLive then print('[mp] restore: warm resume keeps the live position (' .. tostring(keepWhy) .. ')') end
    end
    if record.position and not keepLive then
        restoreTarget = {
            cellKey = record.position.cellKey,
            x = record.position.x, y = record.position.y, z = record.position.z,
            deadline = core.getRealTime() + RESTORE_HOLD_SECONDS,
        }
        mp.set('restoreHold', '1')
        if bootRoom.here(player) then kit.readHomeAhead(restoreTarget) else kit.takeHome(record.position) end
    elseif keepLive or not bootRoom.here(player) then -- finding 924: else still owed, bootRoomTick
        placeDone(keepLive and 'kept the live spot' or 'no saved spot')
    end
    end)
    run('standing', function()
    -- Standing, applied HERE because faction and crime setters are global-context only
    -- (mwlua gates local scripts to "self"). The doc has carried these all along and nothing
    -- ever read them back, so a guild rank or a bounty was recorded and then quietly lost on
    -- the next join.
    quests.restoreStanding(record, net.flags and net.flags.oseq) -- OT3-278: un-acked changes stay
    end)
    run('explored', function()
    -- Backlog 260: the world map the doc remembers (own discoveries, or the campaign's when
    -- the map is shared), replayed through the same handler a peer's discovery uses.
    if type(record.explored) == 'table' and #record.explored > 0 then
        worldmp.handlers.MP_WorldMapExplored({ cellKeys = record.explored })
    end
    -- Finding 558: and the places somebody marked on it.
    if type(record.mapShown) == 'table' and worldmp.handlers.MP_MapShown then
        worldmp.handlers.MP_MapShown({ names = record.mapShown })
    end
    end)
    run('mapIds', function()
    -- MAP THE RECORD IDS BEFORE IT LEAVES. equipment and spells are stored FLAT in the doc
    -- (not world-keyed), and they went out through toNet but came back raw — so a dynamic or
    -- enchanted item saved in world A was fed to world B as A's id, where that same string
    -- means a different record or nothing at all. The inventory restore above has mapped
    -- since M7 (worldmp.toLocal); its two siblings never did. toLocal is global-only, which
    -- is exactly why this belongs here and not in identity.lua.
    if record.equipment then
        local slots = {}
        for slot, id in pairs(record.equipment) do slots[slot] = worldmp.toLocal(id) end
        record.equipment = slots
    end
    for _, field in ipairs({ 'spells', 'statSpells' }) do -- finding 987: the second
        if record[field] then
            local spells = {}
            for k, id in pairs(record[field]) do spells[k] = worldmp.toLocal(id) end
            record[field] = spells
        end
    end
    if type(record.selection) == 'table' then -- OT3-278 (state F6)
        if type(record.selection.spell) == 'string' then record.selection.spell = worldmp.toLocal(record.selection.spell) end
        if type(record.selection.item) == 'string' then record.selection.item = worldmp.toLocal(record.selection.item) end
    end
    if type(record.quickKeys) == 'table' then -- OT3-469
        for _, e in ipairs(record.quickKeys) do
            if type(e) == 'table' and type(e.id) == 'string' then e.id = worldmp.toLocal(e.id) end
        end
    end
    -- OT3-278 (state F1): the saved active effects name records the same way.
    if type(record.actives) == 'table' then
        for _, a in ipairs(record.actives) do
            if type(a) == 'table' and type(a.id) == 'string' then a.id = worldmp.toLocal(a.id) end
        end
    end
    end)
    local all = true
    for _, name in ipairs({ 'inventory', 'barterHeard', 'itemStates', 'position', 'standing', 'explored', 'mapIds' }) do
        if not prog.done[name] then all = false end
    end
    prog.tries = prog.tries + 1
    if not all and prog.tries < 3 then return end -- the steps still owed run again next frame
    if not all then print('[mp] rejoin restore: a step kept failing, forwarding what applied') end
    record._mpRestore = nil
    record.sameEngine = (record.liveEngine == true and prog.sameChar == true) or nil -- finding 556
    local okS, errS = pcall(function() player:sendEvent('MP_ApplyRecord', record) end)
    if not okS then
        guard.log('onUpdate tick', 'restore.forward', errS)
        if prog.tries < 10 then record._mpRestore = prog; return end -- the forward must land: kept, bounded
    end
    pendingRestore = nil
    print('[mp] rejoin restore: ' .. prog.granted .. ' item stack(s) granted, record '
        .. (okS and 'forwarded' or 'NOT forwarded (the send kept failing)'))
end

-- OT3-99: nameplates. The server's PlayerTitles ([{id, faction, rank}], 1-based rank) are kept
-- here; the rank NAME comes from our own game data, never from the wire. The player script
-- (nameplates.lua) projects the bodies we hand it. Re-sent only when the set of bodies or a
-- title changed (a GameObject cannot be hashed, so the signature is ids + titles).
local function rankTitle(t)
    if not t or t.faction == nil then return nil end
    local ok, name = pcall(function() return core.factions.records[t.faction].ranks[t.rank].name end)
    return ok and name or nil
end
local function pushNameplates()
    -- The sim peer draws nothing: its player script must never build plates (openmw.ui on a
    -- headless engine took the whole peer down with a stack overflow the first time an avatar
    -- stood beside its dummy player).
    if mp.isSystem() then return end
    local player = playerScript()
    if not player then return end
    plateState.dirty = false
    local list, parts = {}, {}
    for id, p in pairs(puppets) do
        -- OT3-1066: ONLY A LIVE BODY OF A PLAYER WE CAN SEE. The signature used to be ids and
        -- titles alone, so a body replaced inside one push period (a look-change rebuild, a
        -- leave-view and re-entry, the stale-handle drop in MP_MoveBatch) left the plate on the
        -- OLD object: removed (count 0, still valid, still at its last spot) or disabled by a
        -- refused remove -- a name standing where the player no longer was, until a title or a
        -- sneak changed. The body's object id is now part of the signature. And no plate for a
        -- player whose cell is not visible from ours or is the chargen sanctuary.
        local key = remoteCell[id]
        local okB, oid = pcall(function()
            if not p.obj:isValid() or p.obj.enabled == false then return nil end
            return tostring(p.obj.id)
        end)
        if okB and oid and not isChargenCell(key) and (key == nil or visibleFrom(ownCellKeyCache, key)) then
            local title = rankTitle(plateState.titles[id])
            -- OT3-278: sneaking (the pose's posture bit 1) hides a non-party plate beyond a few steps.
            local sneak = math.floor((lastFlags[id] or 0) / 2) % 2 == 1
            local tr = plateState.titles[id] or {}
            list[#list + 1] = { id = id, name = p.name, title = title, obj = p.obj, sneak = sneak or nil, level = tr.level, friend = tr.friend }
            parts[#parts + 1] = tostring(id) .. '=' .. tostring(title) .. ':' .. tostring(p.name) .. (sneak and ':s' or '')
                .. ':' .. tostring(tr.level) .. (tr.friend and ':f' or '') .. '@' .. oid
        end
    end
    table.sort(parts)
    local sig = table.concat(parts, ',')
    if sig == plateState.sig then return end
    plateState.sig = sig
    toPlayer('MP_Nameplates', { plates = list })
end

local function puppetTick()
    local now = core.getRealTime()
    local player = playerScript()
    if player then
        local key = shared.cellKeyOf(player.cell)
        if now >= (kit.traceAt or 0) and not mp.isSystem() then -- finding 1441
            kit.traceAt = now + 0.25
            require('scripts.mp.restoregate').trace(now, key, player.position)
        end
        if key ~= ownCellKeyCache then
            ownCellKeyCache = key
            plateState.dirty = true -- OT3-1066: who may have a plate is judged from our cell
            pcall(function() mp.set('cell', tostring(key)) end) -- scenario mirror
            -- OT3-278: each isolated: the new cell is already remembered above, so one that
            -- threw lost the cell change for the ones after it (no retry).
            guard.step('puppetTick.refreshVisibility', refreshVisibility)
            if net.state == 'Joined' then
                objects.noteCellChange(key) -- OT3-1676: crossState= starts here
                guard.step('puppetTick.quests.onCellChanged', quests.onCellChanged)
                guard.step('puppetTick.worldmp.onCellEntered', worldmp.onCellEntered, key)
            end
        end
    end
    if now >= nextPuppetMirror then
        nextPuppetMirror = shared.nextBeat(now, 'plates')
        guard.step('puppetTick.mirrorPuppets', mirrorPuppets)
        guard.step('puppetTick.pushNameplates', pushNameplates)
        -- OT3-278: ghosts and (flags.playerCollision off) strangers do not block us.
        pcall(require('scripts.mp.ghosts').syncBodies, puppets)
    elseif plateState.dirty then -- OT3-1066: a body came or went: its plate follows on this tick
        guard.step('puppetTick.pushNameplates', pushNameplates)
    end
end

local dialPending = false -- the first dial waits for the first frame (see start)
local function start()
    -- net.lua cannot reach the player script, so it announces through this. Set before
    -- anything can drop, or the very first outage would be the silent one.
    net.noticeFn = notice
    if not mp.isEnabled() then return end
    if mp.vectorsEnabled() then dumpVectors() end
    -- M3 world-object hub wiring (see scripts/mp/objects.lua).
    objects.init({
        playerFn = playerScript,
        cellDeathsFn = function(cellKey, keys, raised) actors.noteCellDeaths(cellKey, keys, raised) end,
        riseWaitsFn = function(data, obj) return actors.risesTooSoon({ ref = data.ref, net = data.net, cellKey = data.cellKey, script = true }, obj) end, -- finding 2598
        netActorPlacedFn = function(obj, cellKey) actors.puppetNetActor(obj, cellKey) end, -- OT3-1477
        netActorHeldFn = function(obj, netId, cellKey) actors.trackNamed(obj, netId, cellKey) end, -- finding 445
        heldCellsFn = function() return actors.heldCells() end,
        memberVarFn = function(data) quests.handlers.MP_MemberVarUpdate(data) end,
        cellStateFn = function(cellKey) quests.cellStateHere(cellKey) end, -- finding 1280
        avatarOfFn = function(id) -- finding 524
            local p = puppets[id]
            return p and p.obj and p.obj:isValid() and p.obj or nil
        end,
        allAvatarsFn = function()
            local out = {}
            for _, p in pairs(puppets) do
                if p.obj and p.obj:isValid() then out[#out + 1] = p.obj end
            end
            return out
        end,
        ownCellKeyFn = function() return ownCellKeyCache end,
        ownIdFn = function() return net.state == 'Joined' and net.playerId or nil end,
        creationOverFn = function() return chargenDone and net.playerId ~= nil and not mp.isSystem() end, -- finding 2240
        placeholderItemFn = placeholderItemId,
        -- A refused container op UNDOES the optimistic local take, so without this the item
        -- simply disappears out of the player's inventory a moment after they picked it up.
        -- notice() is queued and flushed against the player script, so it is a no-op on the
        -- headless sim peer rather than something that needs guarding at the call site.
        noticeFn = notice,
        phaseRefusedFn = function(target) toPlayer('MP_PhaseRefused', { target = target }) end, -- OT3-273
        atContentHomeFn = function(obj) return actors.atContentHome(obj) end, -- OT3-1063 (finding 048)
        carryAwayFn = function(obj, cellKey, m, why) return actors.carryAway(obj, cellKey, m, why) end,
        homeUnlessFiledFn = function(cellKey, filed) return actors.homeUnlessFiled(cellKey, filed) end, -- OT3-1063 (finding 049)
        homeFromQuestFn = function(obj) return actors.homeFromQuest(obj) end, -- finding 773
        bodyCellFn = function(obj) return actors.bodyCell(obj) end, -- finding 1460
    })
    -- M4 shared-NPC authority hub (see scripts/mp/actors.lua). isMpPuppetFn tells the actor
    -- sampler which active actors are remote-PLAYER puppets (driven by player move frames) so
    -- it never double-drives or broadcasts them as cell NPCs.
    actors.init({
        freshRiseFn = quests.freshRise,
        playerFn = playerScript,
        posesAgainFn = function(cellKey) objects.scriptfx.sayAgain(cellKey) end, -- finding 817
        -- Runtime-spawned actors: named by the server through the object-sync path, addressed
        -- by net id on the actor stream (actors.lua actorAddr / actorOf).
        showBodyFn = objects.showBody, -- finding 1460
        netIdOf = objects.netIdOf,
        objOfNet = objects.objOfNet,
        requestNetActor = function(obj, cellKey, phases) objects.requestSpawn(obj, nil, cellKey, false, true, phases) end, -- OT3-805
        phaseHomeFn = objects.phaseHomeOf, -- OT3-1165: the cell whose phase view tagged an actor
        anyPhaseHomeFn = objects.anyPhaseHome,
        avatarPhaseFn = function(id) return avatarPhase[id] end, -- OT3-819: the phase of an avatar a summoner fights
        puppetsFn = function() return puppets end, -- finding 519
        mayHurt = function(id) return av.ownMay[string.format('%.0f', id)] ~= nil end, -- finding 2523
        strayHomeFn = function() return net.flags ~= nil and net.flags.strayHome == true end, -- finding 1796
        ownCellKeyFn = function() return ownCellKeyCache end,
        ownIdFn = function() return net.state == 'Joined' and net.playerId or nil end,
        actorDeathFn = function(obj)
            quests.onActorDeath(obj)
            objects.forgetOrders(obj) -- finding 2424
            -- #110: the peer's engine showed sKilledEssential; the owner's copy never died locally.
            pcall(function()
                if types.NPC.objectIsInstance(obj) and types.NPC.record(obj).isEssential then
                    notice(core.getGMST('sKilledEssential'))
                end
            end)
        end,
        corpseFn = objects.onCorpse, -- #297: the holder's copy of a corpse becomes canonical
        toNet = worldmp.toNet, -- #296: visible NPC magic travels in wire record ids
        toLocal = worldmp.toLocal,
        isMpPuppetFn = function(obj, id) -- `id`: obj.id, when the caller has it (finding 618)
            id = id or obj.id
            local p = puppets[puppetBodies[id] or false]
            return p ~= nil and p.obj.id == id and p.obj:isValid()
        end,
        -- COMPANIONS, both directions. A follow target is a PLAYER on the client that
        -- recruited them and a PUPPET everywhere else, so the wire carries the player ID and
        -- each side translates: whoever recruited them sees their own avatar, everyone else
        -- sees the stand-in for that same person.
        playerIdOf = function(obj)
            if not (obj and obj:isValid()) then return nil end
            -- The sim peer's player is a parked dummy: a fight on it names nobody, never the
            -- peer's own id (1.7.0). Its avatars are found in puppets below.
            if not (mp.isSystem()) then
                for _, pl in ipairs(world.players) do
                    if pl:isValid() and pl.id == obj.id then
                        return net.state == 'Joined' and net.playerId or nil
                    end
                end
            end
            for id, p in pairs(puppets) do
                if p.obj:isValid() and p.obj.id == obj.id then return id end
            end
            return nil
        end,
        sneakingFn = function(id) return (av.lastInputFlags[id] or 0) % 4 >= 2 end, -- finding 1303 (peer)
        playerObjOf = function(id)
            if id == nil then return nil end
            if net.state == 'Joined' and id == net.playerId then
                local own = world.players[1]
                return own and own:isValid() and own or nil
            end
            local p = puppets[id]
            return p and p.obj:isValid() and p.obj or nil
        end,
    })
    -- M5 combat hub (see scripts/mp/combat.lua).
    combat.init({
        playerFn = playerScript,
        ownCellKeyFn = function() return ownCellKeyCache end,
        ownIdFn = function() return net.state == 'Joined' and net.playerId or nil end,
        puppetObjOf = function(id)
            local p = puppets[id]
            return p and p.obj:isValid() and p.obj or nil
        end,
        avatarIdOf = function(obj) -- OT3-3667 (peer): the player whose body this is
            for id, p in pairs(puppets) do
                if p.obj and p.obj:isValid() and p.obj.id == obj.id then return id end
            end
            return nil
        end,
        epochOf = actors.epochOf,
        isHolderOf = actors.isHolderOf,
        hasHolder = actors.hasHolder,
        cellKeyOfObj = actors.cellKeyOfObj,
        -- A runtime actor the holder named is addressed by its net id (actors.lua actorAddr).
        netIdOf = objects.netIdOf,
        objOfNet = objects.objOfNet,
        -- PvP is a server rule (SessionWelcome.flags.pvp); default OFF until told otherwise.
        isPvpEnabled = function() return net.flags and net.flags.pvp == true end,
        duelsEnabled = function() return net.flags and net.flags.duels ~= false end, -- absent (older server): on
        mayHurt = function(id) return av.ownMay[string.format('%.0f', id)] ~= nil end, -- finding 978
        struckBody = function(d) -- finding 1918
            if d.pid == nil then return actors.actorOf({ ref = d.ref, net = d.net }) end
            local p = puppets[d.pid]
            return p and p.obj and p.obj:isValid() and p.obj or nil
        end,
    })
    -- M6 quest layer (see scripts/mp/quests.lua): journal, MWScript globals/locals,
    -- factions, crime, dialogue locks. Global context because every writable end of it is
    -- global-gated in 0.52 (setCrimeLevel, world.mwscript).
    quests.init({
        memberTailFn = function(cells) objects.applyMemberTail(cells) end, -- finding 1162
        playerFn = playerScript,
        dispositionOutFn = function(obj, d, ai, before, mc) actors.noteDisposition(obj, d, ai, before, mc) end,
        mercantileFn = actors.mercantileOf, -- finding 732
        talkSoFarFn = actors.noteTalkSoFar, -- finding 2668
        aiSettingsFn = actors.aiSettings, -- #229: Fight/Flee/Alarm snapshot at lock grant
        talkFightFn = actors.claimTalkFight, -- finding 2653
        netIdOf = objects.netIdOf, -- a script-placed quest NPC is a net actor; lock it like any other
        objOfNet = objects.objOfNet,
        heldCellsFn = function() return actors.heldCells() end, -- #217: the peer watches scripted locals there
        ownCellKeyFn = function() return ownCellKeyCache end,
        ownIdFn = function() return net.state == 'Joined' and net.playerId or nil end,
        farContainersSettledFn = objects.farContainersSettled, -- finding 498 (OT3-1882)
        resolveInCellFn = objects.resolveInCell, -- finding 130 (OT3-1594): cross-cell member-write targets (finding 499: given to actors.init before, so never used)
        charIdFn = function() return net.characterId end, -- finding 594
        restoreOwedFn = function() return pendingRestore ~= nil end, -- finding 599
        noticeFn = notice,
        phaseRefusedFn = function(target) toPlayer('MP_PhaseRefused', { target = target }) end, -- OT3-273
        rosterNameFn = rosterName,
        chargenReportedFn = function() return chargenReported end, -- past chargen, record applied
        isMpPuppetFn = function(obj)
            local p = puppets[puppetBodies[obj.id] or false]
            return p ~= nil and p.obj.id == obj.id and p.obj:isValid()
        end,
        -- OT3-294: Activate on a player's body (refused above, as always) is reported to the
        -- player script, which starts a hold-to-revive when that player is downed (with the session
        -- flag), and else presses what is behind them (finding 578). Never on the peer.
        puppetActivatedFn = function(obj)
            local id = puppetBodies[obj.id]
            if not id or mp.isSystem() then return end
            local bodies = {}
            for _, p in pairs(puppets) do if p.obj and p.obj:isValid() then bodies[#bodies + 1] = p.obj end end
            toPlayer('MP_PuppetActivated', { id = id, bodies = bodies })
        end,
        -- The body that embodies a given player HERE. On the sim peer that is their avatar,
        -- which is what a bounty has to be attached to for the world to react to them.
        avatarObjFn = function(id)
            local p = puppets[id]
            if p and p.obj and p.obj:isValid() then return p.obj end
            return nil
        end,
        crimeCalmFn = function(id, body) actors.calmCrimeWitnesses(id, body) end, -- crime-law F4
        allAvatarsFn = function()
            local out = {}
            for _, p in pairs(puppets) do
                if p.obj and p.obj:isValid() then out[#out + 1] = p.obj end
            end
            return out
        end,
    })
    -- M7 world state (see scripts/mp/world.lua): clock, region/weather authority, custom
    -- records, cell resets, map sharing, server-pushed GUI.
    worldmp.init({
        playerFn = playerScript,
        ownCellKeyFn = function() return ownCellKeyCache end,
        ownIdFn = function() return net.state == 'Joined' and net.playerId or nil end,
        noticeFn = notice,
        toPlayerFn = toPlayer,
        declareNowFn = function() toPlayer('MP_DeclareNow', { held = worldmp.packHeld }) end, -- findings 913, 2671
        onCellResetFn = function(cellKey)
            -- Drop our local view of that cell and ask for the (now empty) server truth.
            objects.forgetCell(cellKey)
            if cellKey == ownCellKeyCache then
                mp.sendEvent('ResyncRequest', { cellKey = cellKey })
            end
        end,
    })
    -- M8 ops (see scripts/mp/admin.lua): the client end of /tp, /give and /console.
    admin.init({
        givenFn = function(k) net.givesHad = net.givesHad or {}; net.givesHad[k] = true end, -- finding 1381
        playerFn = playerScript,
        noticeFn = notice,
        teleportFn = function(to) kit.orderedMove('staff'); teleportPlayerTo(to) end, -- finding 800
        toLocalRecordFn = worldmp.toLocal,
    })
    net.onStateChanged = function(state)
        print('[mp] session state: ' .. state)
        if state == 'Joined' then
            actors.forgetToldWalks() -- finding 708
            -- OT3-1034: NO CONNECTION LINES IN CHAT. "Connected to <server> as <name>" came
            -- back with every page boot (and every world switch reboots the page); connection
            -- state is never chat (the page owns the one screen a long drop puts up).
            -- OT3-480: a RESUME into an engine that was already in play keeps the live
            -- inventory; the stored doc is older than it (a potion drunk or an item dropped just
            -- before the drop), so the restore must not grant the doc's "shortfall" back.
            local liveEngine = wasJoined and net.authPath == 'resume'
            wasJoined = true
            -- OT3-1063 (finding 022): our id in the engine's party table (PartyState may come first).
            if not mp.isSystem() then pcall(mp.setLocalPlayer, net.playerId or 0) end
            kit.restoreSetIn = false -- finding 627: this session's records are still to come
            objects.dropUnanswered() -- finding 2500
            if mp.setUnshownMasters then pcall(mp.setUnshownMasters, {}) end -- OT3-3383: the server tells it anew
            actors.setUnshown({})
            -- OT3-987: whether this welcome carried a record, for identity.lua (player context):
            -- its appearance waits for that record to be applied instead of sending the boot
            -- template's look. Written here, in the call that makes the session Joined, so the
            -- player script never sees Joined with the previous connection's answer.
            pcall(function()
                require('openmw.storage').globalSection('mpSession'):set('recordPending',
                    net.playerRecord ~= nil and not mp.isSystem())
                -- finding 402: and its placement is owed (placeDone clears it)
                require('openmw.storage').globalSection('mpSession'):set('placePending', (net.playerRecord ~= nil or bootRoom.here(playerScript())) and not mp.isSystem())
            end)
            -- OT3-278: a fresh character is built in THIS engine; a later resume is warm.
            if not net.playerRecord then net.restoredChar = net.characterId end
            if net.playerRecord then
                pendingRestore = net.playerRecord -- applied by restoreTick once the player exists
                if liveEngine then
                    pendingRestore.liveEngine = true
                    worldmp.corprusWaited(net.playerRecord) -- OT3-3689: before the world's clock comes in
                end
                net.playerRecord = nil
                -- OT3-278 (state F9): a returning character's MWScript waits for its restore.
                if not mp.isSystem() then toPlayer('MP_ScriptGate', { on = true }) end
                av.holdPreRestoreToggles(true) -- OT3-1580: and its pre-restore toggles are not its facts
            end
        elseif state == 'Failed' then
            local whyMsg = FAIL_TEXT[net.lastError] and l10n.msg(FAIL_TEXT[net.lastError])
                or (net.lastError and { text = tostring(net.lastError) }) or l10n.msg('cl.fail.connection')
            local why = whyMsg.text
            local detail = net.lastErrorDetail
            -- UNREACHABLE's detail is the same sentence; do not say it twice.
            if detail == why then detail = nil end
            mp.set('netfail', why .. (detail and detail ~= '' and (' (' .. detail .. ')') or ''))
            -- OT3-721: the same, coded, for the page to render in the player's language.
            mp.set('netfailMsg', json.encode({ code = whyMsg.code, text = why, detail = detail }))
        end
        -- CONNECTION STATE IS A MODAL, NOT CHAT. A drop repeats every backoff tick, so
        -- narrating it in the chat log buried the actual conversation under a wall of
        -- identical lines while the player stood in a world that was no longer live. The
        -- UI mirrors this and puts one overlay up, held until we rejoin or give up.
        mp.set('netstate', state)
        if state ~= 'Joined' then
            -- The NEXT world has its own peer, which has to come up before it holds anything.
            -- Leaving this at '1' from the world we just left meant a switch never waited:
            -- the loading screen saw a stale "ready", cleared, and dropped the player into an
            -- unsimulated world to rubber-band exactly as they did on a first join. The new
            -- world's own SimReady answers this on arrival.
            mp.set('simReady', '0')
            av.holdPreRestoreToggles(false) -- OT3-1580: the next Welcome decides again
            av.lastSimReady = nil
            av.peerRulesTick() -- finding 1904: nobody begins a fight on this page alone (puppets.cpp judgesItsFights)
            roster = {}
            mirrorRoster()
            despawnAllPuppets()
            objects.reset()
            actors.reset()
            quests.reset()
            worldmp.reset()
            admin.reset()
            require('scripts.mp.cutmenu').reset() -- finding 436
            -- OT3-546: the ghosts were the old session's: the server that named them forgot that
            -- viewer (no GhostActorEnd comes), and a restarted server hands the same gids to
            -- other targets. The next session's subscriptions draw them again.
            pcall(require('scripts.mp.ghosts').reset)
            -- OT3-1063 (finding 022): the old session's party and player id (the next PartyState
            -- names them again).
            if not mp.isSystem() then
                pcall(mp.setPlayerParties, {})
                pcall(mp.setPvpPairs, {}) -- finding 977
                av.ownMay = {}
                pcall(mp.setLocalPlayer, 0)
            end
            -- OT3-278: the server ended our trade, released our locks and closed our barter
            -- session; the player script closes every window and overlay that belonged to them.
            toPlayer('MP_SessionReset', {})
        end
    end
    -- DIAL FROM THE FIRST FRAME, NOT FROM SCRIPT LOAD. This runs inside the engine's new-game
    -- setup, BEFORE the starting cell is loaded, and mp.connect opens the socket at once --
    -- but the hello is sent from net.onOpen, which Lua only reaches once the game loop
    -- ticks, after the load. With retail data streamed on a first visit that is a minute or
    -- more, the server's hello window is 45 s, and the session died as BAD_PROTO before the
    -- player ever saw the world (s127: every join after a world switch, and any first join on
    -- a slow box). Opening the socket once we are actually ticking costs nothing.
    if net.state == 'Offline' or net.state == 'Failed' then
        dialPending = true
    end
end

-- Character slots + onboarding: net-level results push to the player script so the hub
-- re-renders without polling (same global -> player direction as every MP_* relay).
net.onCharacters = function(msg)
    toPlayer('MP_Characters', {
        characters = net.characters or {},
        active = net.characterId or '',
        ok = msg and msg.ok or nil,
        error = msg and msg.error or nil,
        reason = msg and msg.reason or nil, -- OT3-32: the server's readable refusal
    })
end
net.onProfileResult = function(msg)
    toPlayer('MP_ProfileResult', { ok = msg.ok == true, error = msg.error or '' })
end

-- OT3-1063 finding 1911: WHO IS WALKED (lodNearMaxAvatars) is chosen from everybody in view who moves, four times a second, not from whoever happened to be
-- in the batch: a batch holds only those who moved, so the choice changed with it. The party comes first, then friends,
-- then the nearest (as with the names, finding 1705). Whoever has a place counts a fifth nearer (as at the display cap,
-- OT3-2773), or two at the same distance took it from each other in turns, and stopped and ran in turns with it.
kit.near = { at = -1, set = {}, list = {}, key = {}, n = 0, cap = 0 }
-- Finding 1912: ROOM FOR MORE. Twelve is what a slow page can walk; a fast one stood the thirteenth still too, ten steps
-- away. Asked once a frame, answers how many are walked: `base` (lodNearMaxAvatars), and up to `most`
-- (lodNearRoomAvatars, 0 = never more) while more are in reach and every second's frames stay under 1/55 s on average:
-- then two more each second. The page measures the cost itself: whoever was added stays only while the frames stay that
-- short. The two just added go again after one second over 1/48 s, or two over 1/55; a page that has got slower for
-- another reason gives back four a second, so all 28 take it seven. Then no more for 20 s, and twice as long each time it did not hold,
-- five minutes at most: a page with room for eight more tries the ninth a handful of times an evening. Ten seconds
-- without a long one in any case. One long frame (a file, a GC) counts as 50 ms, so it decides nothing.
-- And no more than there are people for: when the crowd has gone (no batch for three seconds: nobody moves, or ten with fewer) the places go too, or the
-- next crowd would be walked at once by a page that may have no time for it any more.
function kit.nearRoom(now, base, most)
    local c = kit.near
    local room, dt = math.max(0, (most or 0) - base), c.frameAt and now - c.frameAt or 0
    c.frameAt, c.extra = now, math.min(c.extra or 0, room)
    if room == 0 or dt <= 0 then return base + c.extra end
    c.took, c.frames, c.since = (c.took or 0) + math.min(dt, 0.05), (c.frames or 0) + 1, c.since or now - dt
    if now - c.since < 1 then return base + c.extra end
    local mean = c.took / c.frames
    c.took, c.frames, c.since = 0, 0, now
    local wanted = c.at and now - c.at < 3 and c.wanted or 0
    local need = math.max(0, wanted - base)
    c.fewer = c.extra > need and (c.fewer or 0) + 1 or 0 -- people stop and go on: ten seconds of fewer, or nobody at all
    if wanted == 0 or c.fewer > 10 then c.extra = math.min(c.extra, need) end
    if mean < 1 / 55 then
        c.long, c.paid = 0, nil
        if wanted > base + c.extra and c.extra < room and now >= (c.restUntil or 0) then
            c.extra, c.raisedAt = math.min(room, c.extra + 2), now
        elseif c.rest and now - c.restUntil > 120 then c.rest = nil end -- it has held
        return base + c.extra
    end
    c.long = (c.long or 0) + 1
    if c.extra > 0 and (mean > 1 / 48 or c.long >= 2) then
        c.extra = math.max(0, c.extra - (c.raisedAt and now - c.raisedAt <= 4 and 2 or 4))
        c.raisedAt = nil
        if not c.paid then -- once for a row of long seconds
            c.paid, c.rest = true, math.min(300, (c.rest or 10) * 2)
            c.restUntil = now + c.rest
        end
    end
    c.restUntil = math.max(c.restUntil or 0, now + 10)
    return base + c.extra
end
function kit.nearTick()
    local f = net.flags
    local base = f and f.renderLod == 'tiered' and f.lodNearMaxAvatars or 0
    kit.near.room = base > 0 and not mp.isSystem() and kit.nearRoom(core.getRealTime(), base, f.lodNearRoomAvatars) or nil
end
function kit.chooseNear(now, origin, cap, midR2)
    local c = kit.near
    if now - c.at < 0.25 and c.cap == cap then return end
    c.at, c.cap = now, cap
    local ghosts = require('scripts.mp.ghosts')
    local list, key, n = c.list, c.key, 0
    for id in pairs(key) do key[id] = nil end
    for id in pairs(puppets) do
        local l = lastPose[id]
        local d2 = l and (l.x - origin.x) ^ 2 + (l.y - origin.y) ^ 2 + (l.z - origin.z) ^ 2
        -- Who has not moved for two seconds needs no place: in a square nearly everybody stands, and they kept it from who walks.
        if d2 and (d2 <= midR2 or d2 <= kit.walkR2(id, midR2)) and now - (l.moved or 0) < 2 then
            n = n + 1
            list[n] = id
            local far = d2 > midR2
            if c.set[id] then d2 = d2 * 0.64 end
            local t = plateState.titles[id]
            -- (past any distance squared in here: the mid radius squared is 7e7)
            -- OT3-3660: whoever is past it comes after everybody nearer, the party too: a dot on a hill takes no place from a face.
            key[id] = far and d2 + midR2 or d2 - (ghosts.inParty(id) and 2e12 or t and t.friend and 1e12 or 0)
        end
    end
    for i = n + 1, #list do list[i] = nil end
    table.sort(list, function(a, b) if key[a] ~= key[b] then return key[a] < key[b] end return a < b end)
    for id in pairs(c.set) do c.set[id] = nil end
    c.n, c.wanted = math.min(n, cap), n
    for i = 1, c.n do c.set[list[i]] = true end
end
-- May this one be walked? One who came since the last choice takes a place that is free.
function kit.isNear(id, d2, midR2)
    local c = kit.near
    if c.set[id] then return true end
    if c.key[id] or c.n >= c.cap or d2 > midR2 and d2 > kit.walkR2(id, midR2) then return false end
    c.n, c.set[id] = c.n + 1, true
    return true
end
-- OT3-3660: how far off this one may be walked, squared: the mid radius, and for the party as far as this page draws. The
-- server says with lodPartyMid that their poses come often enough out there.
function kit.walkR2(id, midR2)
    local far = kit.partyR2
    return far and far > midR2 and require('scripts.mp.ghosts').inParty(id) and far or midR2
end

-- OT3-3023: A PLACE BY THE NAME THE MAP GIVES IT, for the party frame: the server says a cell key ("-2,-9", "balmora, lucky
-- lockup"), and the frame showed that. A nameless piece of land has its region's name, as in the original. Looked up once a
-- key; neither getter loads the cell.
kit.places = {}
function kit.placeName(key)
    if type(key) ~= 'string' or key == '' then return nil end
    if kit.places[key] == nil then
        local ok, name = pcall(function()
            local gx, gy = parseExteriorKey(key)
            local cell = gx and world.getExteriorCell(gx, gy) or not gx and world.getCellByName(key) or nil
            if cell.displayName ~= '' then return cell.displayName end
            local region = cell.region and core.regions.records[cell.region]
            return region and region.name ~= '' and region.name or core.getGMST('sDefaultCellname')
        end)
        kit.places[key] = ok and type(name) == 'string' and name ~= '' and name or false
    end
    return kit.places[key] or nil
end
function kit.namePlaces(data)
    for _, r in ipairs(type(data) == 'table' and type(data.members) == 'table' and data.members or {}) do
        if type(r) == 'table' then r.place = kit.placeName(r.cell) end
    end
    return data
end

-- One pose of a batch, to its puppet (MP_MoveBatch below; it runs for every player in view at every
-- batch, so it makes no closure of its own). kit.route: what the batch's poses share.
kit.route = { now = 0, nearR2 = 0, midR2 = 0, capped = false }
kit.sendPose = actors.sendPose -- finding 1406: in this frame, unless the body is new
-- OT3-1063 finding 1910: THE WHOLE OF A PLAYER'S LAST POSE. The server says a pose once, when it changes, and only the
-- place of it was kept: a body made or shown later than that (its files were on their way, a door, a new look) had
-- nobody to tell it where its player faces, that they sneak or have a weapon out, until they moved.
function kit.notePose(id, e)
    local l = lastPose[id]
    if not l then l = {}; lastPose[id] = l end
    if l.x ~= e.x or l.y ~= e.y or l.z ~= e.z then l.moved = core.getRealTime() end -- (kit.chooseNear)
    l.x, l.y, l.z = e.x, e.y, e.z
    if e.yaw then l.yaw, l.pitch, l.flags = e.yaw, e.pitch, e.flags end
end
-- A player's body has come into the scene (puppet.lua onActive). Bits 0 to 2 and 3 are what they DO (run, jump, strike) and
-- belong to the moment the pose was made; sneaking and what is in the hands stay.
function kit.answerPose(data)
    local p, l = puppets[data.id], lastPose[data.id]
    if not (p and l and l.yaw) or (data.obj ~= nil and p.obj ~= data.obj) then return end
    local f = l.flags or 0
    f = (math.floor(f / 2) % 2) * 2 + (math.floor(f / 16) % 4) * 16
    lastFlags[data.id] = f
    pcall(kit.sendPose, p.obj, { id = data.id, x = l.x, y = l.y, z = l.z, yaw = l.yaw, pitch = l.pitch, flags = f, animVel = 0,
        t = core.getRealTime(), tier = p.tier }, true)
end
function kit.routePose(e, d2)
    if e.id ~= net.playerId then
        kit.notePose(e.id, e)
        local f = e.flags or 0
        if math.floor(f / 4) % 2 == 1 and math.floor((lastFlags[e.id] or 0) / 4) % 2 == 0 then
            jumpEdges[e.id] = (jumpEdges[e.id] or 0) + 1
        end
        lastFlags[e.id] = f
        -- NEVER into the chargen cells. spawnPuppet places a puppet in the LOCAL
        -- player's own cell (destCellArg), and this path has no cell test of its own —
        -- MP_PlayerCellChange checks visibility, a move batch does not. That is how a
        -- stranger materialises in your Imperial Prison Ship mid-character-creation,
        -- standing among the actors whose scripts drive the opening.
        local before = puppets[e.id]
        if not before and not isChargenCell(ownCellKeyCache) then
            spawnPuppet(e.id, e)
        end
        local p = puppets[e.id]
        if p and p.obj:isValid() and mp.isSystem() and net.flags and net.flags.clientAuthority == true then
            kit.placeAvatar(p.obj, e.id, e)
        end
        if p and p.obj:isValid() then
            local r = kit.route
            local tier
            if d2 < 0 then
                tier = TIER_NEAR -- not comparable: never degraded
            elseif r.capped and kit.isNear(e.id, d2, r.midR2) or not r.capped and d2 <= r.nearR2 then
                tier = TIER_NEAR
            elseif d2 <= r.midR2 then
                tier = TIER_MID
            else
                tier = TIER_FAR
            end
            e.t = r.now
            e.tier = tier
            p.tier = tier
            local tn = TIER_NAME[tier] or 'near'
            tierSeen[tn] = (tierSeen[tn] or 0) + 1
            -- A STALE HANDLE IS NOT AN INVALID ONE. When a puppet is removed the
            -- engine can reuse its object slot for something else entirely -- observed
            -- as `no script scripts/mp/puppet.lua on object@0x93 (Ingredient,
            -- "ingred_scales_01")`, i.e. this pose was being posted to a dropped item.
            -- isValid() is TRUE for the recycled object, so it cannot catch this.
            --
            -- The throw took the whole MoveBatch handler down mid-batch, so every
            -- player after this one in the same batch stopped being routed poses at
            -- all. Drop the stale entry instead: the next batch respawns the puppet.
            if not pcall(kit.sendPose, p.obj, e, p == before) then
                pcall(function() puppetBodies[p.obj.id] = nil end)
                puppets[e.id] = nil
                plateState.dirty = true -- OT3-1066: no plate left on the stale handle
            end
        end
    end
end

local eventHandlers = {
    MP_TransportOpen = function() net.onOpen() end,
    MP_TransportClose = function() net.onClose() end,
    MP_SessionJson = function(str) net.onJson(str) end,

    -- --- Phase C: social relays -----------------------------------------------------
    -- Straight pass-through to the player script, which owns the window. The one exception
    -- is InviteAccepted, which is an ACTION (a teleport) and therefore has to happen in the
    -- global context where teleport is available.
    MP_FriendList = function(data)
        mp.set('friends', json.encode(data.friends or {}))
        toPlayer('MP_FriendList', data)
    end,
    -- BOTH OF THESE WERE SENT BY THE SERVER AND HANDLED BY NOBODY. A server->client event with
    -- no handler is not an error anywhere: it arrives, matches nothing, and is dropped in
    -- silence, so the feature reads as unimplemented while the server-side half is complete
    -- and tested. Found by diffing every `sendEvent` on the server against every `MP_*`
    -- handler here.
    --
    -- WorldTimeRefused: the server refuses a Rest/Wait under `[rules] timeSkip` and says so
    -- deliberately — m7.ts's own comment is "Refusals are TOLD to the player — a Rest that
    -- silently does nothing gets pressed again and then reported as a bug". Which is exactly
    -- what happened, because the telling never arrived.
    -- world.lua first (hand the adopted hours back), then the player's notice.
    MP_WorldTimeRefused = function(data) worldmp.timeRefused(); toPlayer('MP_WorldTimeRefused', data) end,
    -- SocialNotice: server-side notices worth surfacing (kicks, closures).
    MP_SocialNotice = function(data) toPlayer('MP_SocialNotice', data) end,
    -- Why that swing did nothing. The attacker's client has ALREADY cancelled its own damage by
    -- the time the server sees the hit, so a drop costs the whole attack — and the cell being
    -- unsimulated is not something the player can see. Throttled here rather than on the server
    -- because the server would have to keep per-player state to do it, and one message per
    -- situation is what is wanted, not one per swing.
    MP_CombatRefused = function(data)
        local now = core.getRealTime()
        if combatRefusedAt and now - combatRefusedAt < COMBAT_REFUSED_EVERY then return end
        combatRefusedAt = now
        toPlayer('MP_CombatRefused', data)
    end,
    MP_FriendRequestReceived = function(data) toPlayer('MP_FriendRequestReceived', data) end,
    MP_InviteReceived = function(data) toPlayer('MP_InviteReceived', data) end,
    MP_PartyState = function(data)
        pcall(require('scripts.mp.ghosts').setParty, data) -- OT3-278: party members stay solid
        -- OT3-1063 (finding 022): the engine's party rule on this client (the peer has PvpPairs pt):
        -- a party member's companion is no witness to our theft or pickpocket (commitCrime).
        if not mp.isSystem() then
            pcall(mp.setLocalPlayer, net.playerId or 0)
            pcall(mp.setPlayerParties, require('scripts.mp.forkrule').partyTableOf(data))
        end
        toPlayer('MP_PartyState', data)
    end,
    -- OT3-273: the world this player sees moved (party anchor). player.lua folds it into the
    -- page's partyWorld (toast, fade, Stories panel); the server already sent the deltas.
    MP_PhaseShift = function(data) toPlayer('MP_PhaseShift', data) end,
    MP_PartyUpdate = function(data) toPlayer('MP_PartyUpdate', kit.namePlaces(data)) end, -- OT3-114, OT3-3023
    mpVoiceNote = function(data) -- OT3-278 (peer only)
        if not av.noteCry(data) then pcall(actors.noteVoice, data) end -- finding 2675: a player's body was struck
    end,
    -- OT3-278: each player puppet's 10 s drift summary; merged into one key for the page's
    -- telemetry line (drift.lua). Kept per id until the next merge, at most once a window.
    mpPuppetDrift = function(data)
        if mp.isSystem() or type(data) ~= 'table' or type(data.sum or data.steps) ~= 'table' then return end
        local D = require('scripts.mp.drift')
        plateState.drift = plateState.drift or { byId = {}, at = core.getRealTime(), steps = {} }
        local st = plateState.drift
        if data.sum then st.byId[data.id or 0] = data.sum end
        if data.steps then D.addSteps(st.steps, data.npc == true, data.steps) end -- finding 1405
        local now = core.getRealTime()
        -- (With no friend in view the NPCs' steps make the line, a little later than a friend's sum would.)
        if now - st.at >= D.WINDOW_S * (data.sum and 1 or 1.5) then
            local list = {}
            for _, s in pairs(st.byId) do list[#list + 1] = s end
            pcall(mp.set, 'puppetDrift', D.merge(list) .. D.stepLine(st.steps))
            st.byId, st.at, st.steps = {}, now, {}
        end
    end,
    MP_PartyInviteReceived = function(data) toPlayer('MP_PartyInviteReceived', data) end,
    -- OT3-650: the fellowship (persistent friend group): its roster and the invites waiting.
    MP_FellowshipState = function(data) toPlayer('MP_FellowshipState', data) end,
    MP_FellowshipInviteReceived = function(data) toPlayer('MP_FellowshipInviteReceived', data) end,
    MP_FactionChannels = function(data) toPlayer('MP_FactionChannels', data) end, -- OT3-650
    MP_PartyFinder = function(data) toPlayer('MP_PartyFinder', data) end,
    MP_PartyFollowPrompt = function(data) toPlayer('MP_PartyFollowPrompt', data) end,
    -- OT3-450: an inspect answer. The server sends record ids; names are resolved here (the
    -- global script reads every record store) so the page shows "Iron Cuirass", not an id.
    MP_InspectResult = function(data)
        local gear = {}
        for _, id in ipairs(data.equipped or {}) do
            local rid = worldmp.toLocal(tostring(id))
            local nm = worldmp.recordNameOf(rid)
            gear[#gear + 1] = (nm and nm ~= '') and nm or tostring(id)
        end
        toPlayer('MP_InspectResult', { acct = data.acct, name = data.name, level = data.level,
            race = data.race, class = data.class, gear = gear })
    end,
    MP_PresenceUpdate = function(data) toPlayer('MP_PresenceUpdate', data) end,
    MP_PresenceDelta = function(data) toPlayer('MP_PresenceDelta', data) end, -- OT3-76
    MP_SocialResult = function(data) toPlayer('MP_SocialResult', data) end,
    -- OT3-177: trade. The window lives on the page (social.lua mirrors it); only the apply
    -- needs the global script, because only global can create and remove inventory items.
    MP_TradeAsk = function(data) toPlayer('MP_TradeAsk', data) end,
    MP_TradeState = function(data)
        toPlayer('MP_TradeState', { id = data.id, with = data.with, myStage = data.myStage, theirStage = data.theirStage,
            mine = kit.itemwords.lines(kit.itemApi, data.mine), theirs = kit.itemwords.lines(kit.itemApi, data.theirs) })
    end,
    MP_TradeEnd = function(data)
        toPlayer('MP_TradeEnd', { ok = data.ok, open = data.open, why = kit.itemwords.why(worldmp.toLocal, data.why) }) -- finding 2867
    end,
    -- OT3-650: mail. The mailbox lives on the page (social.lua mirrors it); what a letter takes
    -- or gives comes through MP_TradeApply (id 0) like a trade's swap.
    MP_MailBox = function(data)
        local mails = {}
        for i, m in ipairs(data.mails or {}) do -- finding 2860: what a letter carries, in words
            local row = {}
            for k, v in pairs(m) do row[k] = v end
            row.items = kit.itemwords.lines(kit.itemApi, m.items)
            mails[i] = row
        end
        toPlayer('MP_MailBox', { unseen = data.unseen, mails = mails })
    end,
    MP_MailResult = function(data)
        toPlayer('MP_MailResult', { op = data.op, ok = data.ok, detail = data.detail, said = kit.itemwords.whyNamed(kit.itemApi, data.detail) })
    end,
    -- The server already swapped both docs; make this engine match. `short` = what we were
    -- told to give and no longer held (consumed in the doc's lag): the server takes that much
    -- back from the receiver (finding 392, trade.ts reclaim).
    MP_TradeApply = function(data)
        local player = playerScript()
        if not player then return end
        local inv = types.Actor.inventory(player)
        local short = {}
        -- OT3-1063 finding 393: a spare copy goes before the worn one (the pack's order put
        -- the equipped copy first, so giving one of two swords undressed the giver).
        local worn = {}
        local okE, eq = pcall(types.Actor.getEquipment, player)
        -- By id: every handle the engine hands out is a new one, so a key by handle never matched (OT3-2543).
        if okE and type(eq) == 'table' then for _, o in pairs(eq) do worn[o.id] = true end end
        for _, r in ipairs(data.remove or {}) do
            local rids, left = {}, r.n or 0
            for _, id in ipairs(worldmp.localsOf(r.id)) do rids[id] = true end -- OT3-3804: two alike, two ids here
            local order = {}
            for _, item in ipairs(inv:getAll()) do if not worn[item.id] then order[#order + 1] = item end end
            for _, item in ipairs(inv:getAll()) do if worn[item.id] then order[#order + 1] = item end end
            if type(r.st) == 'table' then -- finding 1116: these very stacks, worn or not
                local mine = {}
                for _, item in ipairs(order) do if rids[item.recordId] then mine[#mine + 1] = item end end
                for _, pick in ipairs(reconcile.pickNamed(mine, r.st, types.Item.itemData)) do
                    local take = math.min(left, pick.n)
                    if take > 0 and pcall(function() pick.item:remove(take) end) then left = left - take end
                end
            end
            for _, item in ipairs(order) do
                if left <= 0 then break end
                if rids[item.recordId] then
                    local take = math.min(left, item.count or 1)
                    if pcall(function() item:remove(take) end) then left = left - take end
                end
            end
            if left > 0 then short[#short + 1] = { id = r.id, n = left } end
        end
        for _, a in ipairs(data.add or {}) do
            local ok, obj = pcall(function() return world.createObject(worldmp.toLocal(a.id), a.n or 1) end)
            -- OT3-278: a refused moveInto must not skip TradeApplied (the server would wait on it).
            local okM = ok and pcall(function() obj:moveInto(inv) end)
            if not okM then print('[mp] trade: cannot build ' .. tostring(a.id)) end
        end
        -- Economy fix 3: the given stacks' wear, charge and soul (createObject builds FRESH
        -- items). The server sends our whole post-trade bucket for each record we gained; it
        -- is applied once the adds have landed, by the restore's own path (selfStatesTick).
        if type(data.states) == 'table' and next(data.states) ~= nil then
            local merged = (pendingSelfStates and pendingSelfStates.states) or {}
            for rid, bucket in pairs(data.states) do merged[rid] = bucket end
            pendingSelfStates = { states = merged, gen = reconcile.generation() }
        end
        -- OT3-505: stolen marks moved with the items: our whole list after the trade, into
        -- the engine's registry (the player script re-seeds its diff from it).
        if type(data.stolen) == 'table' then player:sendEvent('MP_SelfStolen', { list = data.stolen }) end
        mp.sendEvent('TradeApplied', { id = data.id, seq = data.seq, short = short })
        pcall(function() player:sendEvent('MP_PackRedeclare', { seq = data.seq }) end) -- finding 1118
    end,

    -- Phase 3: the authoritative self pose stream (S->C). Forward OUR OWN entry to the
    -- player script, which reconciles against it via mp.correctSelf. Remote entries do not
    -- ride this type (they come through MP_MoveBatch as always).
    MP_PlayerStateBatch = function(batch)
        local myId = net.playerId
        if not myId then return end
        for _, e in ipairs(batch or {}) do
            if e.id == myId then
                -- Under the WoW model the only entry we get is a REFUSED move's correction: the
                -- server put us back on purpose, and catching the avatar up to us would undo it.
                e.refused = (net.flags and net.flags.clientAuthority) == true
                toPlayer('MP_SelfState', e)
                return
            end
        end
    end,

    -- Phase 4A: our authoritative BARS, as the peer simulated them. The server addresses this
    -- to the client (this GLOBAL script); the applier is in player.lua, so forward it -- the
    -- exact same hop MP_SelfState makes above. Without this the event arrived here and stopped:
    -- the owner never saw damage their avatar took on the peer (measured: s66 selfStats stayed
    -- undefined while the peer reported and the server relayed correctly).
    MP_SelfStats = function(data)
        toPlayer('MP_SelfStats', data)
    end,
    -- Backlog 307, the missing last link: every server event arrives HERE (netmanager.cpp
    -- delivers MP_<name> as a global event), and player.lua's MP_SelfSkillUse is only
    -- reached through a forward. Without this line the server sent it, the player script
    -- counted it -- and nothing carried it between them, so on any peer-run world Block,
    -- Light/Medium/Heavy Armor and Unarmored never improved. Each half had its own test.
    MP_SelfSkillUse = function(data)
        toPlayer('MP_SelfSkillUse', data)
    end,
    -- OT3-1093: how the peer's roll went for our own blow (combat.lua: a miss cue on the body we hit).
    MP_SelfBlow = function(data)
        combat.onSelfBlow(data)
    end,
    -- OT3-322: a cure the server refused (no cause it saw): our sheet goes back to the record.
    MP_SelfRaise = function(data) -- finding 736
        if mp.isSystem() then return end
        toPlayer('MP_SelfRaise', data)
    end,
    MP_SelfAttrDamage = function(data)
        toPlayer('MP_SelfAttrDamage', data)
    end,
    -- OT3-988: the name the server kept for this character (a placeholder or refused name it
    -- swapped, a name it put back): identity.lua puts it on the engine's player record.
    MP_SelfName = function(data)
        toPlayer('MP_SelfName', data)
    end,

    -- Phase 4D: our item states as the peer simulated them (weapon wear from 4C swings,
    -- charge spent, souls captured). Applied HERE, not forwarded: the applier splits stacks
    -- (#234) and split() is global-context, as is the itemData write (the setcond: test hook
    -- already hops here for it). worldmp maps the record ids too (a dynamic enchanted/soul
    -- record never matched under its raw netId).
    MP_SelfItemStates = function(data)
        local player = playerScript()
        if not player or not data or type(data.itemStates) ~= 'table' then return end
        local inventory = types.Actor.inventory(player)
        local captured = false
        for rid, bucket in pairs(data.itemStates) do
            local localId = worldmp.toLocal(rid)
            local okB, before = pcall(reconcile.soulUnits, inventory, localId, types.Item.itemData)
            pcall(applyItemStates, inventory, localId, bucket)
            local okA, after = pcall(reconcile.soulUnits, inventory, localId, types.Item.itemData)
            if okB and okA and after > before then captured = true end
        end
        -- OT3-1063 finding 051: a creature that died under our Soul Trap died on the peer, whose
        -- body of us (the caster) holds the gem it filled; the engine says "sSoultrapSuccess" only
        -- when the caster is ITS player, so we never heard it. A soul this report put in one of
        -- our gems is that capture: vanilla's line, once per report.
        if captured then pcall(function() notice(core.getGMST('sSoultrapSuccess')) end) end
        -- seq (OT3-278): handed to the player script, whose next inventory snapshot -- taken after
        -- this write -- echoes it as statesSeen (identity.lua), so the server can tell a claim
        -- about a stack from one that predates the peer's latest wear on it.
        player:sendEvent('MP_SelfItemStatesApplied', { any = next(data.itemStates) ~= nil, seq = tonumber(data.seq),
            broken = reconcile.wornBroken(types, player) }) -- finding 1532
    end,

    -- Phase 4A/2: the peer replaced this player's avatar body after a respawn; resurrect the
    -- avatar and put it at the respawn point so its next bar report is ALIVE (else it keeps
    -- reporting hp 0 and the server re-kills the player -- a death loop).
    -- OT3-207: a stage moved this player to another phase of the cell they stand in.
    MP_AvatarPhase = function(data)
        if not (data and data.id) then return end
        local was = avatarPhase[data.id]
        av.noteBeside(data.id, data.beside)
        noteAvatarPhase(data.id, data.phase)
        if avatarPhase[data.id] ~= was then actors.worldChanged(remoteCell[data.id]) end -- finding 2762
    end,
    -- Finding 120: the private-spawn key of the world this avatar sees ('' = none).
    MP_AvatarOwn = function(data)
        if not (mp.isSystem() and data and data.id) then return end
        local own = {}
        for _, k in ipairs(type(data.own) == 'table' and data.own or { data.own }) do
            if type(k) == 'string' and k ~= '' then own[#own + 1] = k end
        end
        avatarOwn[data.id] = #own > 0 and own or nil
        applyAvatarPhase(data.id)
        actors.tagDuelCompanions(av.pvpAble, avatarOwn) -- finding 2105: with its leader, not a second later
    end,

    MP_AvatarResurrect = function(data)
        if not (mp.isSystem()) or not data or not data.id then return end
        actors.fightsAgainFor(data.id) -- finding 1433
        -- The body stands back up in place (backlog 138): mp.resurrect(obj) is the engine's
        -- MechanicsManager::resurrect on THAT actor (#293), which un-deads it and refills
        -- health to base in the same step, so its next bar report is alive and cannot
        -- re-kill the respawned player. Setting current = base on a dead actor would not do
        -- that -- it leaves a corpse that merely reports healthy bars -- which is why this
        -- used to despawn+spawn (no get-up animation, followers and the doc re-applied).
        if data.cellKey then remoteCell[data.id] = data.cellKey end
        local pose = (data.x and { x = data.x, y = data.y, z = data.z })
            or lastPose[data.id]
        if not pose then return end
        lastPose[data.id] = pose
        revivePuppet(data.id, remoteCell[data.id] and inviteCellArg(remoteCell[data.id]), pose)
        av.downedRevive(data.id, data) -- OT3-294: the server's bars; protectMs of no damage either way
    end,

    -- Who this character has talked to (backlog 230), refs decoded here; identity.lua keeps
    -- the set and re-flags each NPC as it comes near.
    -- OT3-278 (state F9): the server has sent the whole restore set (after GlobalScriptsSync).
    MP_RestoreDone = function()
        quests.applyStoredTail() -- finding 1157: what this page's storage still held, before the scripts run
        local home = restoreTarget or (pendingRestore and pendingRestore.position)
        objects.viewMembersNear(type(home) == 'table' and home.cellKey or nil) -- finding 2541: and what the scripts around us remember
        kit.restoreSetIn = true -- finding 627: no record the login waits for is still on its way
        quests.itemVarsReady() -- finding 594: what an item's script holds is filed from here on
        toPlayer('MP_ScriptGate', { done = true })
        av.holdPreRestoreToggles(false) -- OT3-1580: scripts run on the restored state from here
    end,
    MP_SelfTalkedTo = function(data)
        local player = playerScript()
        if player and type(data) == 'table' then player:sendEvent('MP_SelfTalkedTo', data) end
    end,
    MP_TalkNotCounted = function(data) -- finding 2272
        local player = playerScript()
        if player and type(data) == 'table' then player:sendEvent('MP_TalkNotCounted', data) end
    end,
    -- The world did something to our avatar on the peer (see avatarEffectsTick): a disease
    -- goes into our spell list; an effect is applied to our own body. Effects applied here
    -- are flagged to the player script so identity.lua's owner->avatar diff does not send them
    -- straight back and double them on the avatar.
    MP_SelfSpells = function(data)
        if mp.isSystem() then return end
        local player = playerScript()
        if not player or not data then return end
        for _, sid in ipairs(data.add or {}) do
            local localId = worldmp.toLocal(sid)
            if localId then
                pcall(function() types.Actor.spells(player):add(localId) end)
                -- Vanilla says "You have been infected with X" when a disease lands; the
                -- engine only says it on ITS OWN contact roll, and this one happened on the
                -- peer (backlog #158). Global context has no openmw.ui, so it goes through
                -- notice() -> MP_UiChatMessage, which player.lua also pops on screen.
                pcall(function()
                    local rec = core.magic.spells.records[localId]
                    local T = core.magic.SPELL_TYPE
                    -- quiet (OT3-322): the server refused our removal and gives it back; no
                    -- "infected" line for a disease we already had.
                    if rec and data.quiet ~= true and (rec.type == T.Disease or rec.type == T.Blight) then
                        notice((core.getGMST('sMagicContractDisease'):gsub('%%s', rec.name)))
                    end
                end)
            end
        end
        -- OT3-616: `remove`: the server did not keep a spell this engine added by itself (a
        -- bystander's copy of a dead NPC's OnDeath script: Dagoth Gares' Corprus, s445). Off
        -- the book again, with its effects; the next spellbook diff says so and the server,
        -- which never stored it, ignores that.
        for _, sid in ipairs(data.remove or {}) do
            local localId = worldmp.toLocal(sid)
            if localId then
                local ok = pcall(function() types.Actor.spells(player):remove(localId) end)
                print('[mp] spell not kept by the server, removed: ' .. tostring(sid) .. (ok and '' or ' (remove failed)'))
            end
        end
    end,
    -- OT3-712: THE PLAYER SCRIPT MARKS AND APPLIES, IN ONE HANDLER. This used to add the effect
    -- here and send the player script an MP_PeerEffect mark beside it. The add reached the body
    -- a frame before the mark reached identity.lua (an event sent from a global handler is
    -- delivered on the NEXT frame's event pass, after that frame's onUpdate), so the active-
    -- effects diff could see the instance unmarked and declare it as the player's own: s458's
    -- assassin's Wild Vipersword strike, put on the avatar by the peer, came back from A as
    -- "A cast wild vipersword" and the server refused it (state.implausible_gain
    -- active_spell_unknown; on a pass it would have landed on the avatar twice). The same gap
    -- in reverse made an expiry read as a cure. identity.applyPeerEffect notes, then adds or
    -- removes, on the player's own body (activeSpells of self), so no diff ever runs between.
    -- OT3-1063 (finding 264): the caster's half of our Absorb hits, as the peer's instances hold
    -- it (combat.absorbReport). Stat modifiers are the player script's (identity.applyAbsorb).
    MP_SelfAbsorb = function(data)
        if mp.isSystem() or type(data) ~= 'table' then return end
        toPlayer('MP_SelfAbsorb', data)
    end,
    MP_SelfActiveSpells = function(data)
        if mp.isSystem() then return end
        local player = playerScript()
        if not player or not data then return end
        for _, sp in ipairs(data.add or {}) do
            local localId = sp.id and worldmp.toLocal(sp.id)
            local effects = localId and av.withoutBarCarried(localId, sp.effects or {}) or {}
            if localId and #effects > 0 then
                toPlayer('MP_PeerEffect', { id = localId, on = true, effects = effects, once = sp.once == true or nil,
                    magnitudes = av.rolledMagnitudes(sp),
                    taken = av.mirrorCaster(localId, effects, true) == nil or nil,
                })
            end
            -- Finding 1893: and it is seen and heard, a friend's Restore Health too, which only the bars carry.
            local shown = localId and av.landedOnSelf(localId, sp.effects or {}) or {}
            if #shown > 0 then toPlayer('MP_SelfLanded', { fx = shown }) end
        end
        for _, sp in ipairs(data.remove or {}) do
            local localId = sp.id and worldmp.toLocal(sp.id)
            -- One instance, not all: a second potion of the same kind is a second instance.
            if localId then toPlayer('MP_PeerEffect', { id = localId, on = false, remove = true, own = sp.own == true or nil }) end
        end
    end,

    -- A guard reached OUR avatar on the peer. Open the dialogue with our copy of that guard:
    -- the local player carries the bounty (CrimeUpdate relay), so vanilla's greeting offers
    -- the fine, the cell, or resisting -- exactly what it would have done had the guard
    -- reached us here. Nothing to do if we cannot see the guard (another cell, not loaded):
    -- the peer's guard keeps re-reaching every cooldown, so the prompt comes back.
    -- Our avatar committed a crime on the peer and somebody reported it. Raise our own
    -- bounty by the increment; quests.lua's diff then sends the CrimeUpdate that every
    -- other screen -- and the peer -- takes as the truth.
    MP_PlayerCrime = function(data)
        if mp.isSystem() then return end
        if not data or type(data.bounty) ~= 'number' then return end
        local player = playerScript()
        if not player then return end
        pcall(function()
            local level = types.Player.getCrimeLevel(player) or 0
            if type(data.total) == 'number' then
                -- crime-law F7: the server's new record. Idempotent: a CrimeUpdate echo that
                -- already carried this raise is not added to again.
                types.Player.setCrimeLevel(player, quests.levelAfterRaise(level, data.total))
            else
                types.Player.setCrimeLevel(player, math.max(0, math.floor(level + data.bounty + 0.5)))
            end
        end)
        -- A crime against a guildmate expels (backlog 144): vanilla does it in commitCrime,
        -- which only the peer ran. Same test as vanilla: a rank in the victim's faction.
        if type(data.faction) == 'string' and data.faction ~= '' then
            pcall(function()
                if (types.NPC.getFactionRank(player, data.faction) or 0) > 0
                    and not types.NPC.isExpelled(player, data.faction) then
                    types.NPC.expel(player, data.faction)
                    -- Finding 562: vanilla says so in a message box; the Lua expel is the silent one.
                    toPlayer('MP_ScriptMessage', { text = tostring(core.getGMST('sExpelledMessage'))
                        .. tostring(core.factions.records[data.faction].name) })
                end
            end)
        end
        -- Finding 201: no chat line. Vanilla says nothing when a crime is reported; the bounty
        -- itself (the HUD's crime level, the guards' greeting) is the whole of the news.
    end,

    MP_PlayerArrest = function(data)
        if mp.isSystem() then return end
        local guard = data and data.guard
        local okv, valid = pcall(function() return guard and guard:isValid() end)
        if not (okv and valid) then return end
        local player = playerScript()
        if not player then return end
        actors.alarmOnArrest(guard) -- OT3-1063 (015): the arrest greeting, not "turned yourself in"
        toPlayer('MP_OpenDialogue', { target = guard })
    end,

    -- The owner's temporary active effects, mirrored onto the avatar (identity.lua snapActive
    -- says why). Applied with resistances/absorption/reflect ignored: the owner's engine has
    -- already rolled all of that once, and this is the same body. Stackable so a second
    -- potion of the same kind is a second instance, as it is on the owner.
    --
    -- On every OTHER client the same op arrives for the puppet, and only what is VISIBLE is
    -- kept (invisibility, chameleon, light): a friend who drank an invisibility potion fades
    -- on your screen too. The rest of the effect is the avatar's business; the puppet's bars
    -- are mirrored, and a local Damage Health on it would fight that mirror.
    MP_AvatarActiveSpells = function(data)
        if not data or not data.id then return end
        local observer = not (mp.isSystem())
        -- OT3-1063 (finding 013): AN OBSERVER REMEMBERS WHAT EACH PLAYER IS UNDER, body or no
        -- body. The catch-up (a resync: the server hands it over whenever that player comes into
        -- view) often lands before the body exists or just before a look rebuilds it, and a
        -- rebuilt body starts bare; spawnPuppet then queues the replay (activesReplayTick).
        -- Finding 865: so does the peer, with the moment each one began (`from`).
        local now = core.getRealTime()
        if not data.replay then
            local seen = av.observedActives[data.id]
            if data.resync or not seen then seen = {}; av.observedActives[data.id] = seen end
            -- The owner's instance key (a string on the wire; a number keyed as '%.0f').
            local function opKey(sp, i)
                local k = sp.key
                if k == nil then k = sp.id or i end
                return type(k) == 'number' and string.format('%.0f', k) or tostring(k)
            end
            for i, sp in ipairs(data.add or {}) do
                if type(sp) == 'table' then
                    seen[opKey(sp, i)] = observer and sp
                        or { key = sp.key, id = sp.id, effects = sp.effects, mags = sp.mags, from = now - (tonumber(sp.elapsed) or 0) }
                end
            end
            for _, sp in ipairs(data.remove or {}) do
                if type(sp) == 'table' then
                    local k = sp.key ~= nil and opKey(sp, 0) or nil
                    if k and seen[k] then
                        seen[k] = nil
                    else
                        for k, v in pairs(seen) do if v.id == sp.id then seen[k] = nil; break end end
                    end
                end
            end
            for _, sp in ipairs(data.shown or {}) do av.unveil(seen, opKey(sp, 0), sp.effects) end -- finding 1860
        end
        local p = puppets[data.id]
        if not (p and p.obj and p.obj:isValid()) then return end
        -- A body not placed yet takes the whole set next frame instead (activesReplayTick).
        if observer and data.resync and not data.replay and not p.obj.cell then
            av.activesReplay[data.id] = true
            return
        end
        local spells = types.Actor.activeSpells(p.obj)
        av.ownerActive[data.id] = av.ownerActive[data.id] or {}
        -- Finding 865: A BODY THE PEER DOES NOT SIMULATE TAKES NOTHING YET. In a cell it has not loaded the
        -- engine only queues the spell: it began, at full length, when the player got there, and one that had
        -- ended meanwhile could not be taken off (a queued spell is not listed). The replay hands it over then.
        local waits = not observer and not data.replay and not av.simulated(p.obj)
        if waits and data.add and #data.add > 0 then av.activesReplay[data.id] = true end
        if not observer and data.replay then av.ownerActive[data.id] = {} end
        -- A RESYNC IS THE WHOLE SET: what the body carries from before goes first (its glows too),
        -- so a set handed over twice is applied once.
        if observer and data.resync then
            av.ownerActive[data.id] = {}
            pcall(function()
                local old = {}
                for _, active in pairs(spells) do
                    if active.temporary and active.activeSpellId then old[#old + 1] = active.activeSpellId end
                end
                for _, aid in ipairs(old) do spells:remove(aid) end
            end)
            pcall(function() p.obj:sendEvent('MP_EffectFx', { reset = true }) end)
        end
        local replaced = {}
        for _, sp in ipairs(waits and {} or data.add or {}) do
            local localId = sp.id and worldmp.toLocal(sp.id)
            local effects = sp.effects or {}
            if observer and localId then effects = av.visibleEffectIndexes(localId, effects) end
            -- The peer's copy: the bars already carry what a restore did (backlog 248).
            if localId then effects = av.withoutBarCarried(localId, effects) end
            if localId and #effects > 0 then av.ownerActive[data.id][localId] = (av.ownerActive[data.id][localId] or 0) + 1 end
            if localId and #effects > 0 then
                -- #359: the SAME record from the same owner never stacks (a second add refreshes
                -- the instance): eight "Fortify Health 100" adds of one custom spell were eight
                -- times the effect. Distinct records still stack (two different potions).
                local stack = (av.ownerActive[data.id][localId] or 0) <= 1 and (observer or not data.replay)
                -- Finding 1371: a potion does (spellcasting.cpp Flag_Stackable): two are two effects. A
                -- replay hands all of them over again, so what the body still has of them goes first.
                if shared.stacksOnBody(types, localId) then
                    stack = true
                    if data.replay and not observer and not replaced[localId] then
                        replaced[localId] = true
                        pcall(function()
                            local old = {}
                            for _, active in pairs(spells) do
                                if active.temporary and active.id == localId and active.activeSpellId then old[#old + 1] = active.activeSpellId end
                            end
                            for _, aid in ipairs(old) do
                                spells:remove(aid)
                                if av.avatarOwnerEffectsSeen[data.id] then av.avatarOwnerEffectsSeen[data.id][aid] = nil end
                            end
                        end)
                    end
                end
                local ok, err = pcall(function()
                    spells:add({ id = localId, effects = effects, caster = av.mirrorCaster(localId, effects, p.obj), stackable = stack,
                        magnitudes = av.rolledMagnitudes(sp), elapsed = not observer and tonumber(sp.elapsed) or nil,
                        ignoreResistances = true, ignoreSpellAbsorption = true, ignoreReflect = true, quiet = true })
                end)
                if not ok then print('[mp] avatar active effect add failed: ' .. tostring(err)) end
            end
            -- OT3-1063 (finding 012): and what it SHOWS on this observer's puppet: the burst of
            -- what was applied (on a join's resync only what lasts of it: those were cast before we looked), and
            -- the glow of a shield or a burning body, which is never applied to a copy.
            if observer and localId then
                local fx = av.effectFxOf(localId, sp.effects or {})
                if fx and (#fx.glow > 0 or (#fx.burst > 0 and #effects > 0)) then
                    pcall(function()
                        p.obj:sendEvent('MP_EffectFx', {
                            burst = #effects > 0 and fx.burst or nil, before = data.resync and true or nil, -- OT3-2714
                            glow = #fx.glow > 0 and { key = localId, ids = fx.glow, ttl = fx.ttl, sound = not data.resync } or nil,
                        })
                    end)
                end
                -- OT3-2684: and the landing of all the rest, if it is their own doing (puppet.lua decides).
                if fx and #fx.landed > 0 and not data.resync then
                    pcall(function()
                        p.obj:sendEvent('MP_EffectFx', { landed = { key = localId, ids = fx.landed, potion = shared.stacksOnBody(types, localId) == true } })
                    end)
                end
            end
        end
        -- remove() takes the INSTANCE id (activeSpellId), not the record id, and the peer's
        -- instance is its own: find it by record. Every instance of that record goes, which
        -- is the same caveat as stacking above and costs nothing real.
        for _, sp in ipairs(data.remove or {}) do
            local localId = sp.id and worldmp.toLocal(sp.id)
            -- OT3-1063 (finding 012): one instance's glow off (the puppet ignores a key it has no glow for).
            if observer and localId then pcall(function() p.obj:sendEvent('MP_EffectFx', { unglow = localId }) end) end
            if localId and av.ownerActive[data.id][localId] then
                av.ownerActive[data.id][localId] = av.ownerActive[data.id][localId] - 1
                if av.ownerActive[data.id][localId] <= 0 then av.ownerActive[data.id][localId] = nil end
            end
            if localId then
                -- ONE instance per removal, not every instance of the record: the owner sends
                -- one remove per expiry, and two potions of the same kind are two instances
                -- -- the first expiring used to strip the second here, and the tick below then
                -- told the owner theirs was gone too. Forget the instance from the owner-seen
                -- set as well, so the tick does not report the owner's own expiry back to them.
                -- Findings 1371 and 1522: which of them is over: the one with the least time left, and none when the body
                -- has no more of them than still run. Its own copy ran out first, or (a spell cast again) the new cast
                -- already took the old one's place: the old one's end, told a moment later, took the new one off.
                local over
                local left, have, least = 0, 0, nil
                for _, v in pairs(av.observedActives[data.id] or {}) do if v.id == sp.id then left = left + 1 end end
                pcall(function()
                    for _, active in pairs(spells) do
                        if active.temporary and active.id == localId and active.activeSpellId then
                            have = have + 1
                            local e = (active.effects or {})[1]
                            local t = e and tonumber(e.durationLeft) or 0
                            if not least or t < least then least, over = t, active.activeSpellId end
                        end
                    end
                end)
                if have <= left then over = false end
                if over ~= false then pcall(function()
                    for _, active in pairs(spells) do
                        if active.temporary and active.id == localId and active.activeSpellId and (over == nil or active.activeSpellId == over) then
                            spells:remove(active.activeSpellId)
                            if av.avatarOwnerEffectsSeen[data.id] then av.avatarOwnerEffectsSeen[data.id][active.activeSpellId] = nil end
                            if av.avatarEffectsReported[data.id] then av.avatarEffectsReported[data.id][active.activeSpellId] = nil end
                            if not observer then av.leaving[data.id] = av.leaving[data.id] or {}; av.leaving[data.id][active.activeSpellId] = true end -- 1897
                            break
                        end
                    end
                end) end
            end
        end
        -- Finding 1860: they are seen again while the spell's other effect runs on.
        if data.shown then pcall(function() types.Actor.activeEffects(p.obj):remove('invisibility') end) end
    end,

    -- Phase 4A: a client restoration (potion/rest/heal) raised a bar; mirror it onto the
    -- avatar so the peer's next report does not overwrite the heal with the un-restored body.
    MP_AvatarRestore = function(data)
        if not (mp.isSystem()) or not data or not data.id then return end
        -- OT3-300: the held doc takes it too (a body built from it later -- a cell handover, a
        -- rebuild -- would otherwise come up without it), and the cures (`ad` attribute damage,
        -- `cure` spells) land on the body here (avatars.lua applyRestore).
        av.applyRestore(data.id, data)
        local p = puppets[data.id]
        if not p or not p.obj or not p.obj:isValid() then return end
        -- The owner's fall knocked them down (playerstate.ts hp.kd): so is the avatar.
        if data.kd == true then pcall(mp.setKnockedDown, p.obj) end
        if not (data.hp or data.mp or data.ft) then return end
        -- Self-gated write (see applyAvatarDoc): the avatar's script applies it. Done from
        -- here it threw inside a pcall, and no potion, rest or self-heal ever reached the
        -- avatar -- the next report undid every one of them (s112).
        pcall(function() p.obj:sendEvent('mpAvatarStats', { dynamic = { hp = data.hp, mp = data.mp, ft = data.ft } }) end)
    end,

    -- Phase 3: a player's input frame, routed to the avatar that embodies them. Only the
    -- peer ever receives this type (the server routes it nowhere else).
    MP_PlayerInput = function(data)
        if not data or not data.id then return end
        local p = puppets[data.id]
        if not p or not p.obj or not p.obj:isValid() then return end
        if data.seq then av.lastInputSeq[data.id] = data.seq end
        local f = data.flags or 0
        av.avatarUsing[data.id] = math.floor(f / 8) % 2 == 1
        if av.avatarUsing[data.id] then av.usePending[data.id] = true end
        av.lastInputFlags[data.id] = f
        if math.floor(f / 4) % 2 == 1 then av.jumpPending[data.id] = true end
        p.obj:sendEvent('mpAvatarInput', data)
    end,

    -- Phase 2b: the peer's copy of a character (see applyAvatarDoc). Sent only to system
    -- peers by the server; the guard is belt-and-braces against a confused relay.
    MP_AvatarState = function(data)
        if not (mp.isSystem()) then return end
        if not data or not data.id then return end
        av.avatarDocs[data.id] = data
        -- Its bounty is a server statement in ARRIVAL order with CrimeUpdate (OT3-278).
        if data.bounty ~= nil then quests.noteAvatarBounty(data.id, data.bounty) end
        av.avatarDocDirty[data.id] = true -- applied once this frame, by avatarDocTick
    end,
    -- OT3-348: the owner was found out as a werewolf (or forgiven) mid-session: kept on the doc
    -- the next AvatarState replaces, and applied with it (applyAvatarDoc).
    MP_AvatarKnownWerewolf = function(data)
        if not mp.isSystem() or type(data) ~= 'table' or type(data.id) ~= 'number' then return end
        local doc = av.avatarDocs[data.id]
        if not doc then return end
        doc.kw = data.on == true and 1 or nil
        av.avatarDocDirty[data.id] = true
    end,
    -- Finding 596: Hircine's dream gave the owner's werewolf form stronger claws: kept as above.
    MP_AvatarClaws = function(data)
        if not mp.isSystem() or type(data) ~= 'table' or type(data.id) ~= 'number' then return end
        local doc = av.avatarDocs[data.id]
        if not doc then return end
        doc.claw = tonumber(data.mult)
        av.avatarDocDirty[data.id] = true
    end,

    -- WHERE TO SIMULATE. Sent only to the sim peer: one anchor per populated region, so a
    -- single engine keeps several parts of the world active instead of one ~450MB process per
    -- region. A normal client never receives this, and without anchors the engine behaves
    -- exactly as it always has (the player is the only anchor).
    MP_SimAnchors = function(data)
        -- WORLD POSITIONS, not grid coordinates: each anchor is a player's live pose, so the
        -- engine's processing range follows players exactly (a cell-centre anchor reached
        -- only ~3072 units into a neighbour against the 7168 range).
        local out = {}
        for _, a in ipairs((data and data.anchors) or {}) do
            -- idle (OT3-288): a cell held after its last player left; the engine keeps only
            -- that cell loaded, with no ring around it and no processing range.
            if a.x and a.y then out[#out + 1] = { x = a.x, y = a.y, z = a.z or 0, idle = a.idle == true } end
        end
        -- Interiors come as NAMES: they have no grid coordinate, so they cannot ride in the
        -- anchor list. Held exactly like an exterior anchor — the peer keeps the room loaded
        -- and ticks its actors without standing in it.
        local rooms = {}
        for _, name in ipairs((data and data.interiors) or {}) do
            if type(name) == 'string' and name ~= '' then rooms[#rooms + 1] = name end
        end
        mp.setSimAnchors(out, rooms)

        -- AND GO STAND SOMEWHERE SENSIBLE. With the anchor gates finished (actorutil
        -- nearestSimDistanceSqr) every anchor simulates, so the peer's own position no
        -- longer decides WHAT ticks -- but a cold boot still lands at [simPeer].startCell,
        -- and standing in a real occupied cell keeps the avatar out of the void.
        --
        -- data.place is the position the server already computes to SPAWN the peer -- a real
        -- player's, so it is valid ground rather than a computed cell centre that might be
        -- inside terrain. Only move when the cell actually changes: teleporting every 5 s resets
        -- the actors' AI packages and would keep them permanently re-deciding what to do.
        local place = data and data.place
        if place and place.cellKey and place.cellKey ~= peerStandingIn then
            local cellArg = inviteCellArg(place.cellKey)
            local p = world.players[1]
            -- BESIDE the player, not ON them. The avatar spawns at the same spot, and a body
            -- that comes down there lands on this one's head (z + ~130), where the engine calls
            -- it neither on the ground nor landed: the fall never resolves and costs nothing
            -- (s147: 'avatar airborne z=220' for twenty seconds over ground at 87). 200 u aside
            -- is still inside every processing range and out from under everybody; the same
            -- offset keeps a drowning player from drowning it and a creature from biting it (430).
            if cellArg and p and tryTeleport(p, cellArg, util.vector3((place.x or 0) + 200, place.y or 0, place.z or 0)) then
                peerStandingIn = place.cellKey
                print(string.format('[mp] sim peer moved to %s to simulate it, standing at (%d,%d,%d)', tostring(place.cellKey), math.floor((place.x or 0) + 200), math.floor(place.y or 0), math.floor(place.z or 0)))
            end
        end
    end,
    -- The credential for the next world, minted by the one we are still connected to. The
    -- pending switch is waiting on exactly this.
    -- The world telling us what it IS. Authoritative, sent at join and on every flip.
    -- Does the simulation peer hold authority yet? Mirrored to JS, where the loading screen
    -- waits on it. Nothing in Lua acts on this: the engine is perfectly happy simulating
    -- locally in the meantime — the problem is purely that letting the PLAYER move during
    -- that window means the peer arrives, takes the cell and corrects them, which is the
    -- rubber-banding. Holding the screen is what makes the correction unobservable.
    -- The server refused one of our declarations (a shape or plausibility bar). Our diff
    -- cache had already marked it sent; forget that kind so the next tick says it again.
    MP_StateRefused = function(data)
        if mp.isSystem() then return end
        if data and type(data.kind) == 'string' then toPlayer('MP_ForgetDeclared', { kind = data.kind }) end
    end,
    -- OT3-278: one surface for any claim the server did not take or held back. The player-
    -- relevant ones also arrive as a one-time server chat line; this is the dev log trace.
    MP_Refused = function(data)
        if type(data) ~= 'table' then return end
        print(string.format('[mp] refused %s: %s%s', tostring(data.what), tostring(data.why), data.held and ' (held, lands later)' or ''))
    end,
    MP_SimReady = function(data)
        av.lastSimReady = (data and data.ready) == true
        mp.set('simReady', av.lastSimReady and '1' or '0')
        -- A peer that just became ready (the first one, or its replacement after a restart)
        -- built our avatar from the doc alone: re-send the effects on this body.
        if data and data.ready and not (mp.isSystem()) then toPlayer('MP_ResyncActive', {}) end
    end,

    -- The server answers InviteAccept with the host's live position. Travelling is done
    -- here rather than trusting a client-side coordinate: the server is the only thing that
    -- knows where the host actually is.
    MP_InviteAccepted = function(data)
        local player = playerScript()
        if not player then return end -- headless peer: nothing to travel
        -- ACCEPTING AN INVITE AND GOING NOWHERE USED TO BE SILENT. Both of these leave the
        -- player exactly where they were, having just pressed "accept" — which reads as the
        -- invite being broken rather than the travel being. One line each is the whole fix.
        if not data.cellKey then
            notice(l10n.msg('cl.travel.where_unknown'))
            return
        end
        -- The rejoin position hold re-asserts the stored spot for 8 s; a returning guest who
        -- joined straight from the launcher was put beside the host for a frame and then
        -- teleported back to wherever they last logged out. The invite is where they meant
        -- to go: it wins.
        -- ...and over a record NOT QUEUED YET: the Welcome has handed net its record, but the Joined
        -- transition that queues it runs on a later update, and on a fast client the invite comes
        -- first -- the record then took the guest back to where they logged out (s154 #158).
        kit.orderedMove('invite')
        kit.travelBeside(player, data, 'cl.travel.failed')
        mp.set('invitedTo', tostring(data.cellKey))
    end,

    -- OT3-79: following the party leader's travel. The destination is the server's copy of
    -- where the leader is now, as with MP_InviteAccepted. OT3-450: the server takes the fare
    -- (a TradeApply sent just before this removes the gold) and says so in `paid`; `fare` is
    -- then 0. A non-zero `fare` is an older server's: the member pays it here, or stays.
    MP_PartyFollowGo = function(data)
        local player = playerScript()
        if not player then return end
        if not data.cellKey then notice(l10n.msg('cl.travel.leader_unknown')) return end
        local fare = math.max(0, math.floor(tonumber(data.fare) or 0))
        if fare > 0 then
            local inv = types.Actor.inventory(player)
            if inv:countOf('gold_001') < fare then
                notice(l10n.msg('cl.travel.cannot_afford', { fare = fare }))
                return
            end
            local gold = inv:find('gold_001')
            if gold then gold:remove(fare) end
        end
        local paid = math.max(0, math.floor(tonumber(data.paid) or 0))
        if paid > 0 then notice(l10n.msg('cl.travel.paid', { fare = paid })) end
        kit.orderedMove('follow') -- finding 800
        kit.travelBeside(player, data, 'cl.travel.follow_failed', function()
            -- Finding 082: the trip's hours, rested and advanced as the Travel window does for the
            -- leader (the player script banks what they heal, as the sleep: hook does).
            local hours = math.max(0, math.min(math.floor(tonumber(data.hours) or 0), 24))
            if hours > 0 then toPlayer('MP_TravelRest', { hours = hours }) end
        end)
    end,

    MP_ChatMessage = function(data)
        mp.set('lastChat', json.encode(data))
        toPlayer('MP_UiChatMessage', data)
        -- OT3-103: a named emote animates the speaker's body (their puppet, or our own avatar
        -- body is not needed: the speaker sees their own action line). pcall: a body without
        -- that animation group is simply skipped, and a bad send must not stop chat.
        if data.emote == true and data.anim and data.fromId and data.fromId ~= net.playerId then
            local p = puppets[data.fromId]
            if p and p.obj and p.obj:isValid() then
                pcall(function() p.obj:sendEvent('MP_Emote', { group = tostring(data.anim) }) end)
            end
        end
    end,

    -- OT3-99: every player's highest faction rank, pushed by the server when it changes.
    MP_PlayerTitles = function(data)
        local t = {}
        for _, row in ipairs(data.titles or {}) do
            -- OT3-504: a row may carry only a level and/or a friend cue (the server decides, per
            -- viewer, who may see a level: [presence] plateLevel).
            if type(row) == 'table' and type(row.id) == 'number' then
                local lvl = tonumber(row.level)
                t[row.id] = { faction = row.faction, rank = row.rank,
                    level = (lvl and lvl >= 1 and lvl < 1e6) and math.floor(lvl) or nil, friend = row.friend == true or nil }
            end
        end
        plateState.titles = t
        plateState.sig = nil -- resend with the new titles
    end,

    MP_PlayerJoinWorld = function(data)
        for _, p in ipairs(roster) do
            if p.id == data.id then
                -- OT3-297: a known id re-announced is a RENAME (a handle chosen or changed
                -- mid-session). Update the roster (player list), the puppet's plate name, and
                -- drop the plate signature so the nameplate is re-sent. No "joined" line.
                if type(data.name) == 'string' and data.name ~= '' and data.name ~= p.name then
                    p.name = data.name
                    if puppets[data.id] then puppets[data.id].name = data.name end
                    plateState.sig = nil
                    mirrorRoster()
                end
                return
            end
        end
        roster[#roster + 1] = { id = data.id, name = data.name }
        mirrorRoster()
        -- Not your own arrival: you know you just joined, and on a world switch the server
        -- re-announces every occupant including you.
        -- OT3-1063 (finding 201): no "joined the world" chat line: connection chatter, and the
        -- HUD stays vanilla (the roster and the nameplate already show who is here).
        if data.id ~= net.playerId then print('[mp] player joined the world: ' .. tostring(data.name)) end
    end,

    MP_PlayerLeaveWorld = function(data)
        if data.id == nil then return end -- no key, nothing to clear: t[nil] = nil throws, and a throwing handler goes silent
        for i, p in ipairs(roster) do
            if p.id == data.id then
                -- OT3-1063 (finding 201): no "left the world" chat line (connection chatter).
                print('[mp] player left the world: ' .. tostring(p.name))
                table.remove(roster, i)
                break
            end
        end
        despawnPuppet(data.id)
        av.observedActives[data.id] = nil -- OT3-1063: gone for good, and a rejoin is caught up afresh
        av.activesReplay[data.id], av.effectsSay[data.id] = nil, nil
        actors.forgetFollowers(data.id) -- gone for good: their companions stop being theirs
        actors.forgetPersonals(data.id) -- finding 564
        remoteCell[data.id] = nil
        lastPose[data.id] = nil
        -- A full character doc per join, kept for ever on a 24/7 peer (backlog 330). Both
        -- are re-sent on the next join, so nothing is lost by dropping them here.
        av.avatarDocs[data.id] = nil
        av.avatarDocGranted[data.id] = nil
        av.avatarStateGate[data.id] = nil
        av.avatarDocCounts[data.id] = nil
        quests.forgetAvatarBounty(data.id)
        remoteIdentity[data.id] = nil
        -- The input seqs too, here and NOT in despawnPuppet (a rebuild keeps its stream): ids are
        -- reused, the next player's inputs count from 1 again, and mpAvatarApplied refused every
        -- seq under the stale one -- no reconciliation and no teleport gate for that player.
        av.appliedSeq[data.id] = nil
        av.lastInputSeq[data.id] = nil
        -- OT3-278: and the rest keyed by player id.
        avatarPhase[data.id] = nil
        avatarOwn[data.id] = nil
        av.noteBeside(data.id) -- finding 2533
        av.forgetPlayer(data.id)
        kit.respawnHolds[data.id] = nil -- finding 2021
        combat.forgetAbsorb(data.id) -- finding 674
        mirrorRoster()
    end,

    -- Interest management: this player left OUR view (distance cull or cell exit) — they are
    -- still in the world, just no longer streamed to us. Without this the server simply stops
    -- sending their poses and we would keep a ghost puppet frozen at the boundary forever.
    -- Despawn NOW rather than on a stale timeout (seconds of a motionless body is exactly the
    -- artefact this exists to prevent), drop the interp state so a re-entry starts clean, and
    -- KEEP the roster entry — only PlayerLeaveWorld means they actually left. Re-entry needs
    -- no signal: the server force-sends their pose and the first-sighting path respawns them.
    MP_PlayerLeaveView = function(data)
        if data.id == nil then return end
        -- THE PEER HAS NO VIEW (484). The server sweeps the interest set of EVERY recipient by
        -- that recipient's own cell, the sim peer included -- and the peer is parked in ONE of the
        -- cells it anchors. A player two cells from the parking spot fell out of the peer's
        -- "view" (fresh21: peer at -2,-7 with the host, the guest snapped to the -3,-9 seabed),
        -- this handler removed the AVATAR 1 ms after MP_PlayerCellChange spawned it, and cleared
        -- remoteCell so no later MoveBatch could respawn it: the guest never drowned, nothing
        -- reported for #3 until the next cell change. visibleFrom already says every player is
        -- visible on the peer; the sweep has to agree.
        if mp.isSystem() then return end
        despawnPuppet(data.id) -- idempotent; safe for an id we never spawned
        remoteCell[data.id] = nil
        lastPose[data.id] = nil
    end,

    -- OT3-3383: the summons, pack animals and companions of these players are not drawn: their owners are too many to be
    -- shown here. The whole list each time; the engine knows whom each of them serves (actors.lua MP_ActorEquip).
    MP_ServantsUnshown = function(data)
        if mp.isSystem() or not mp.setUnshownMasters or type(data.ids) ~= 'table' then return end
        local ids = {}
        for _, id in pairs(data.ids) do if type(id) == 'number' then ids[#ids + 1] = math.floor(id) end end
        pcall(mp.setUnshownMasters, ids)
        actors.setUnshown(ids) -- OT3-3714: ...and their poses rest
    end,

    -- M1: one decoded 0x0101 batch -> route each entry to its puppet (spawning on first
    -- sighting — the server only sends poses of players visible to us).
    MP_MoveBatch = function(batch)
        local now = core.getRealTime()
        -- G2: the render tier is decided HERE, once per batch, and stamped onto each pose.
        -- The alternative — every puppet asking `nearby` for the player each frame — pays
        -- the lookup per puppet per frame, which is the cost this is trying to remove.
        local me = playerScript()
        local origin = me and me.position or nil
        local f = net.flags
        local tiered = origin ~= nil and f ~= nil and f.renderLod == 'tiered' and not mp.isSystem() -- (its avatars have no tiers)
        local nearR2 = tiered and (f.lodNearRadius or 0) ^ 2 or 0
        local midR2 = tiered and (f.lodMidRadius or 0) ^ 2 or 0

        -- Pass 1: distances.
        --
        -- Entries are collected with ipairs and counted, NOT indexed via `#batch`. The `#`
        -- operator is only defined on a proper sequence, and using it here silently
        -- processed nothing: puppets then spawned ONLY via PlayerCellChange, so two players
        -- who spawn in the same cell and stand still never saw each other. It was asymmetric
        -- and easy to misread as a flake — the player who joins first sends its cell change
        -- before the second is in-world, so only the SECOND player's puppet went missing.
        local count = 0
        for _, e in ipairs(batch) do
            -- OT3-278: an entry without an id or a numeric position is not routable: skipped
            -- here, before the arithmetic below threw for the whole batch.
            if type(e) == 'table' and e.id ~= nil and type(e.x) == 'number' and type(e.y) == 'number'
                and type(e.z) == 'number' then
            count = count + 1
            entryBuf[count] = e
            if tiered then
                local dx, dy, dz = e.x - origin.x, e.y - origin.y, e.z - origin.z
                d2Buf[count] = dx * dx + dy * dy + dz * dz
            else
                d2Buf[count] = -1 -- not comparable: always near, never degraded
            end
            end
        end
        kit.partyR2 = tiered and f.lodPartyMid == true and kit.viewR2 or nil -- OT3-3660
        -- OT3-1063 finding 457: WITH THE CROWD CAP ON, THE CAP IS THE BOUND, so those chosen are
        -- walked out to the MID radius: two friends 5000 u apart saw each other hop 1024 u at a
        -- time. The cost is at most the K bodies a crowd in the near radius already costs; the mid
        -- stream (5 Hz) is walked over its own interval (interp.lua). Without a cap the near radius
        -- governs, as before.
        local maxNear = tiered and (kit.near.room or f.lodNearMaxAvatars or 0) or 0 -- (room: finding 1912)
        if maxNear > 0 then kit.chooseNear(now, origin, maxNear, midR2) end

        -- Pass 2: tier and route.
        local r = kit.route
        r.now, r.nearR2, r.midR2, r.capped = now, nearR2, midR2, maxNear > 0
        for i = 1, count do
            -- OT3-278: each entry isolated: one that throws does not stop the players after it.
            guard.entry('MoveBatch', kit.routePose, entryBuf[i], d2Buf[i])
        end
        -- Mirrored so a capacity run can prove puppets really ARE being degraded. Without
        -- it, a "tiered" run that silently classified every avatar as near would report a
        -- free performance win that is actually just the old behaviour.
        mp.set('puppetTiers', json.encode(tierSeen))
        -- How many pose entries this client has ROUTED to puppets. Kept because the
        -- `puppets` mirror reads the puppet OBJECT's position, so on its own it cannot tell
        -- "the batch never arrived" from "it arrived and the puppet did not act on it" --
        -- the two have completely different causes and looked identical for a long time.
        moveRx = moveRx + count
        mp.set('moveRx', tostring(moveRx))
        -- Cleared in place: `tierSeen = {}` allocated a fresh table 15x/second, and this
        -- module already goes out of its way to avoid per-tick garbage.
        tierSeen.near, tierSeen.mid, tierSeen.far = nil, nil, nil
    end,

    -- M1: relayed with the mover's id added; despawn/teleport their puppet. Our OWN
    -- relay comes back too — ignore it (PROTOCOL.md).
    MP_PlayerCellChange = function(data)
        if not data.id or data.id == net.playerId then return end
        local prevCell = remoteCell[data.id]
        remoteCell[data.id] = data.cellKey
        av.noteBeside(data.id, data.beside)
        noteAvatarPhase(data.id, data.phase) -- OT3-207: absent = untagged
        actors.catchUpCell(data.cellKey) -- backlog 142: newcomer hears the room's dispositions
        -- A CELL CHANGE WITHOUT A POSITION IS NOT A TELEPORT ORDER. On the peer the branch
        -- below MOVES that player's avatar to these coordinates, so a relay carrying no pose
        -- (or a fabricated one) would drop the body at the world origin and stream
        -- authoritative poses from there -- dragging the owner along with it. The cell is
        -- still worth recording: it is what lets the avatar spawn at all.
        if type(data.x) ~= 'number' or type(data.y) ~= 'number' or type(data.z) ~= 'number' then
            return
        end
        kit.notePose(data.id, data)
        -- THE CHARGEN SANCTUARY KEEPS THE AVATAR OUT TOO. The server never anchors the
        -- character-creation cells, so an avatar spawned there sat in a cell the peer does
        -- not simulate -- frozen, yet streaming a pose the server took as canonical -- and
        -- reconciliation pinned a brand-new character to the prison ship's floor. A player in
        -- those cells is client-authoritative until they walk out, like an unheld cell.
        if mp.isSystem() and isChargenCell(data.cellKey) then
            if puppets[data.id] then despawnPuppet(data.id) end
            return
        end
        if visibleFrom(ownCellKeyCache, data.cellKey) then
            if data.light == true and not mp.isSystem() then
                remoteIdentity[data.id] = remoteIdentity[data.id] or {}
                remoteIdentity[data.id].arrivedAt = core.getRealTime()
                kit.arrivalLight(data.id)
            end
            local p = puppets[data.id]
            if p and p.obj:isValid() then
                -- The destination is the MOVER'S cell on the peer (it holds every occupied
                -- cell); on a client it is our own cell, as before — the two agree whenever
                -- the mover is genuinely visible.
                local dest = (mp.isSystem()) and inviteCellArg(data.cellKey) or destCellArg()
                local from = p.obj.position -- the leader's position BEFORE the move
                local fromCell = p.obj.cell -- ...and its room (finding 1880)
                -- AN EXTERIOR BORDER IS NOT A DOOR. The body walked across it on its own; a
                -- follow-teleport there popped every friend's puppet and zeroed the avatar's
                -- fall height on the peer (no fall damage across a border, #200). Interiors
                -- and load doors still teleport.
                -- A SAME-CELL SNAP IS NOT A DOOR EITHER (#231, #74). player.lua re-sends the
                -- cell change on a self-snap (a levitate release the stream lagged, a
                -- reconcile), and the teleport that answered it zeroed the avatar's fall
                -- height mid-fall: the rest of the fall was free. Within SNAP_DIST the
                -- stream carries the body there on its own.
                local sameCell = prevCell == data.cellKey
                local walked = (sameCell or (parseExteriorKey(prevCell) ~= nil and parseExteriorKey(data.cellKey) ~= nil))
                    and (from - util.vector3(data.x, data.y, data.z)):length2() <= 256 * 256 -- player.lua SNAP_DIST
                if walked and data.door ~= true then return end -- finding 1881: a hatch in one room is a door
                -- COMPANIONS COME THROUGH THE DOOR TOO. The engine only carries followers
                -- of a PLAYER across cells; this avatar is an NPC to it, so its follower
                -- would be left standing at the door for everyone. Same move, same spot.
                -- With the engine's own follower rules (actionteleport.cpp getFollowers,
                -- backlog #159): a follower in combat stays, one
                -- flagged `stayoutside` stays out of an interior, and one more than 800
                -- units from where the leader stood was not really following.
                -- Hung on the teleport as onLanded (#294): when the avatar's move is deferred
                -- to a retry (cold interior load), the followers cross with it, not never.
                -- OT3-1002: A SNAP IN THE OPEN WORLD IS NOT A DOOR EITHER. A jump that stays
                -- outdoors and lands within FOLLOW_RANGE (a catch-up, a stride, a short Recall)
                -- leaves the followers to walk, as vanilla does: carried, an escort guide ahead
                -- of its charge was put back on the charge's spot and stood there (s340).
                local isSystem = mp.isSystem()
                -- Finding 025: a Recall or an Intervention (`alone`) leaves them where they stood.
                local carry = isSystem and shared.carriesFollowers(prevCell, data.cellKey, from, data)
                -- OT3-1004: then each steps aside, a body's width behind the leader (askCarrySpots).
                -- Finding 084: and its summons, gathered before the body moves (actors.summonsOf).
                -- Vanilla's rule for them: within FOLLOW_RANGE, fighting or not (getFollowers'
                -- includeHostiles for the player).
                local summons = carry and actors.summonsOf(p.obj) or nil
                local carryFollowers = carry and function()
                    local carried = {}
                    for _, follower in pairs(actors.followersOf(data.id)) do
                        if canFollowThroughDoor(follower.obj, from, dest, fromCell) then
                            if tryTeleport(follower.obj, dest, util.vector3(data.x, data.y, data.z)) then
                                carried[#carried + 1] = follower.obj
                            end
                        end
                    end
                    for _, s in ipairs(summons or {}) do
                        local okN, near = pcall(function() return s:isValid() and (s.position - from):length() <= FOLLOW_RANGE end)
                        if okN and near and tryTeleport(s, dest, util.vector3(data.x, data.y, data.z)) then
                            carried[#carried + 1] = s
                        end
                    end
                    askCarrySpots(data.id, p.obj, dest, data.cellKey, data, carried)
                end or nil
                local moved = tryTeleport(p.obj, dest, util.vector3(data.x, data.y, data.z), carryFollowers)
                if isSystem then
                    print(string.format('[mp] avatar #%s follow-teleport to (%.0f,%.0f,%.0f) ok=%s',
                        guard.int(data.id), data.x, data.y, data.z, tostring(moved)))
                end
            else
                spawnPuppet(data.id, data)
            end
        else
            despawnPuppet(data.id)
        end
    end,

    -- --- M2: identity relays -> puppet appliers ------------------------------------------
    MP_PlayerAppearance = function(data)
        if not data.id or data.id == net.playerId then return end
        remoteIdentity[data.id] = remoteIdentity[data.id] or {}
        -- ONLY a CHANGED look rebuilds the body. rebuildPuppet is destroy-and-respawn, and an
        -- identical relay (a rejoin resync, the server catching a client up) used to churn the
        -- puppet -- on the sim peer that meant the input-driven AVATAR was torn down every few
        -- seconds, resetting its input state and physics mid-simulation.
        local prev = remoteIdentity[data.id].appearance
        local same = prev ~= nil
        if same then
            for _, k in ipairs({ 'race', 'head', 'hair', 'isMale', 'class', 'birthsign', 'name' }) do
                if prev[k] ~= data[k] then same = false break end
            end
        end
        remoteIdentity[data.id].appearance = data
        -- FORM AND FANGS CHANGE IN PLACE (backlog 152/154): a transformation at moonrise, or
        -- the vampirism spell arriving, used to rebuild the body -- on the peer that tore down
        -- the avatar mid-fight. The engine can set both on the standing body.
        local body = same and puppets[data.id] and puppets[data.id].obj
        if body then
            if (prev.isWerewolf == true) ~= (data.isWerewolf == true) then
                pcall(function() types.NPC.setWerewolf(body, data.isWerewolf == true) end)
            end
            if prev.vampireSpell ~= data.vampireSpell then
                pcall(function()
                    local spells = types.Actor.spells(body)
                    if prev.vampireSpell then spells:remove(prev.vampireSpell) end
                    if data.vampireSpell then spells:add(data.vampireSpell) end
                end)
            end
        end
        if not same then
            rebuildPuppet(data.id) -- no-op when not spawned; spawn applies the stored look
        end
    end,

    MP_PlayerEquipment = function(data)
        if not data.id or data.id == net.playerId then return end
        remoteIdentity[data.id] = remoteIdentity[data.id] or {}
        remoteIdentity[data.id].equipment = { slots = data.slots or {}, rolls = data.rolls, nth = data.nth }
        pushEquipmentToPuppet(data.id)
    end,

    MP_PlayerStatsDynamic = function(data)
        if not data.id or data.id == net.playerId then return end
        remoteIdentity[data.id] = remoteIdentity[data.id] or {}
        local was = remoteIdentity[data.id].dynamic
        -- OT3-278: a bar's c may be missing: compared as nil it threw half-way through the apply.
        local function hpOf(t) return type(t) == 'table' and type(t.hp) == 'table' and tonumber(t.hp.c) or nil end
        local hpNow, hpWas = hpOf(data), hpOf(was)
        -- A FRIEND'S DEATH IS COUNTED WHEN THE BARS SAY SO, not only while their puppet still shows it:
        -- a respawn far away despawns the puppet a few hundred ms after the fall, and the page mirror
        -- (0.5 s) could sample that window or miss it (s131 #179/#181: 'the host sees the guest drown'
        -- passed one run in two). Event-driven, so nothing is sampled.
        if hpNow and hpNow <= 0 and not (hpWas and hpWas <= 0) and puppets[data.id] then
            local key = kit.idKey(data.id) -- json.encode wants string keys (#183: a numeric key threw and aborted the whole handler)
            puppetDeaths[key] = (puppetDeaths[key] or 0) + 1
            mp.set('puppetDeaths', json.encode(puppetDeaths))
        end
        -- speed: the owner's base Speed, stamped on by the server (backlog 134) -- the puppet
        -- runs at it instead of the template's.
        remoteIdentity[data.id].dynamic = { hp = data.hp, mp = data.mp, ft = data.ft, speed = data.speed }
        -- OT3-1063 finding 382: the friend's body was knocked down on the peer (a blow, a fall):
        -- the copy lies down too, rather than standing while its owner lies on the floor.
        if data.kd == true and puppets[data.id] then pcall(mp.setKnockedDown, puppets[data.id].obj) end
        -- Finding 575: they blocked a blow on the peer. Not on the peer itself: its own body did it.
        if type(data.blk) == 'string' and puppets[data.id] and not mp.isSystem() then
            pcall(function() puppets[data.id].obj:sendEvent('MP_Blocked', { snd = data.blk }) end)
        end
        if type(data.cry) == 'string' and puppets[data.id] and not mp.isSystem() then -- finding 2675: the blow made them cry out
            pcall(function() puppets[data.id].obj:sendEvent('MP_CriesOut', { file = data.cry }) end)
        end
        if type(data.arm) == 'string' and puppets[data.id] and not mp.isSystem() then -- finding 2781: it rang on their armour
            pcall(function() puppets[data.id].obj:sendEvent('MP_ArmourRang', { snd = data.arm }) end)
        end
        -- DEATH IS ONE-WAY FOR A BODY. hp 0 killed this puppet (MP_Stats zeroes health and
        -- the engine plays the death), and a later hp > 0 written onto a dead actor is the
        -- corpse-with-healthy-bars MP_AvatarResurrect describes: the friend respawned, but on
        -- every other screen they stayed a body on the floor while their poses steered a
        -- corpse. Same answer as the peer's: stand the body back up (#138). Not on the peer
        -- itself, where AvatarResurrect already did exactly this for the avatar.
        local revived = hpWas and hpWas <= 0 and hpNow and hpNow > 0
        if revived and puppets[data.id] and not (mp.isSystem()) then
            revivePuppet(data.id, destCellArg(), lastPose[data.id])
            return
        end
        pushStatsToPuppet(data.id)
    end,

    -- OT3-278: viewers' nameplate marks (a client only).
    MP_PlayerBusyMarks = function(data)
        if mp.isSystem() then return end
        toPlayer('MP_PlayerBusyMarks', { marks = data.marks or {} })
    end,
    -- OT3-535 decision 4: BUSY IS SOCIAL ONLY. The server no longer sends PlayerBusy (OT3-105
    -- made actors.cpp skip a player in a menu as a fresh NPC target: a menu was an
    -- invulnerability window, OT3-580). An older server's flag is ignored here: it never reaches
    -- the engine. The engine's avatar-busy switch now serves a revive's protection only (avatars.lua).
    MP_PlayerBusy = function() end,

    -- M2 respawn service: teleport self, then let player.lua revive/refill.
    MP_PlayerResurrect = function(data)
        -- standUp: a death the peer never confirmed (playerstate.ts) -- up where we lie.
        if not data.standUp then kit.orderedMove('respawn'); teleportPlayerTo(data) end -- finding 800
        if not data.standUp then actors.fightsWithUsOver() end -- finding 1433: our death ended them
        toPlayer('MP_DoResurrect', { restoreHp = data.restoreHp == true, standUp = data.standUp == true, hp = data.hp, weakened = data.weakened == true,
            fatigueFraction = data.fatigueFraction, protectMs = data.protectMs, life = data.life }) -- OT3-294: a hold revive's stand-up; finding 2601
    end,

    -- OT3-1076: the wait before a respawn {leftMs, totalMs} (server core/deathwait.ts): the
    -- player script shows it (scripts/mp/deathwait.lua). Never on the sim peer.
    MP_PlayerDeathWait = function(data)
        if not mp.isSystem() then toPlayer('MP_PlayerDeathWait', data) end
    end,

    -- OT3-294: downed and hold-to-revive (PROTOCOL.md). player.lua (scripts/mp/downed.lua) owns
    -- the client state; each event is stamped with our id and the session flag, and nothing is
    -- forwarded at all without the flag ([rules] downed = false: today's behaviour), nor on the
    -- sim peer (its half is avatars.lua's, chained onto these below; run.lua pins both halves).
    MP_PlayerDowned = function(data)
        local f = not mp.isSystem() and (net.flags or {}).downed
        if f then data.me, data.flag = net.playerId, f; toPlayer('MP_PlayerDowned', data) end
    end,
    MP_ReviveState = function(data)
        local f = not mp.isSystem() and (net.flags or {}).downed
        if f then data.me, data.flag = net.playerId, f; toPlayer('MP_ReviveState', data) end
    end,
    MP_PlayerRevived = function(data)
        local f = not mp.isSystem() and (net.flags or {}).downed
        if f then data.me, data.flag = net.playerId, f; toPlayer('MP_PlayerRevived', data) end
    end,
    MP_PlayerDownedEnd = function(data)
        local f = not mp.isSystem() and (net.flags or {}).downed
        if f then data.me, data.flag = net.playerId, f; toPlayer('MP_PlayerDownedEnd', data) end
    end,
    MP_DownedHelp = function(data)
        local f = not mp.isSystem() and (net.flags or {}).downed
        if f then data.me, data.flag = net.playerId, f; toPlayer('MP_DownedHelp', data) end
    end,
    MP_ReviveResult = function(data)
        local f = not mp.isSystem() and (net.flags or {}).downed
        if f then data.me, data.flag = net.playerId, f; toPlayer('MP_ReviveResult', data) end
    end,

    -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
    -- Test hook (scriptspawn:<record>, OT3-278): what a PlaceAtPC on this client's engine reports
    -- when a holder simulates the cell (the 'spawn' ScriptNote): the server makes it private.
    mpTestScriptSpawn = function(data)
        local player = playerScript()
        if not player or type(data.recordId) ~= 'string' then return end
        local p = player.position
        objects.onScriptNote({ kind = 'spawn', recordId = data.recordId, cellKey = actors.cellKeyOfObj(player),
            x = p.x + 120, y = p.y, z = p.z, count = 1 })
    end,
    -- Test hook (equip:<id>:<slot>): grant an item into the LOCAL player's inventory.
    mpGrantItem = function(data)
        local player = playerScript()
        if not player or type(data.id) ~= 'string' then return end
        local ok, item = pcall(function() return world.createObject(data.id) end)
        if ok then
            -- givecond: (s428) worn before it lands: moveInto carries the CellRef's charge.
            if type(data.condition) == 'number' then
                pcall(function() types.Item.itemData(item).condition = data.condition end)
            end
            -- givecharge: / givesoul: (OT3-439, s466): a part-charged enchantment, a filled gem.
            -- The soul write throws for a creature the content does not define: said, not hidden.
            if type(data.charge) == 'number' then
                pcall(function() types.Item.itemData(item).enchantmentCharge = data.charge end)
            end
            if type(data.soul) == 'string' then
                local okS, errS = pcall(function() types.Item.itemData(item).soul = data.soul end)
                if not okS then print('[mp] mpGrantItem: soul ' .. data.soul .. ' refused: ' .. tostring(errS)) end
            end
            item:moveInto(types.Actor.inventory(player))
        else
            print('[mp] mpGrantItem failed: ' .. tostring(item))
        end
    end,

    -- Test hook (equiptest): the clean demo content ships NO item records at all, so the
    -- equipment scenarios create a dynamic helmet record at runtime and grant it.
    mpTestItem = function()
        local player = playerScript()
        if not player then return end
        if not testItemRecordId then
            local ok, rec = pcall(function()
                return world.createRecord(types.Armor.createRecordDraft({
                    name = 'MP Test Helmet',
                    model = 'meshes/marker_error.osgt',
                    icon = '',
                    type = types.Armor.TYPE.Helmet,
                    weight = 1,
                    value = 1,
                    health = 100,
                    baseArmor = 5,
                    enchantCapacity = 0,
                }))
            end)
            if not ok then
                print('[mp] mpTestItem record creation failed: ' .. tostring(rec))
                return
            end
            testItemRecordId = rec.id
        end
        world.createObject(testItemRecordId):moveInto(types.Actor.inventory(player))
        toPlayer('MP_TestItem', { id = testItemRecordId })
    end,

    -- --- M3 test hooks (headless scenarios can't drive the mouse/UI) -------------------
    -- Drop the first inventory item matching recordId into the world in front of the
    -- player — via the NATIVE path (inventory->world teleport fires onItemActive, which is
    -- the same signal a UI drop produces), so the whole spawn pipeline is exercised.
    mpDropItem = function(data)
        local player = playerScript()
        if not player then return end
        for _, item in ipairs(types.Actor.inventory(player):getAll()) do
            if item.recordId == data.id then
                -- Taken off a shelf it keeps the shelf's number, and moved it would be told to nobody (s2132): the
                -- inventory window and Player->Drop make a new object (finding 1530). A Lua error, so the scenario says so.
                if item.contentFile ~= nil then
                    error('drop: ' .. tostring(data.id) .. ' was taken off a shelf; use mwscript:<ref>:Player->Drop')
                end
                local pos = player.position + util.vector3(0, 100, 0)
                local cellArg = player.cell.isExterior and '' or player.cell.name
                item:teleport(cellArg, pos)
                return
            end
        end
        print('[mp] mpDropItem: no ' .. tostring(data.id) .. ' in inventory')
    end,

    -- Pick up a net-tracked object through the REAL activation pipeline (activateBy ->
    -- native pickup + our onActivate hook relays the ObjectDelete).
    mpSetItemCondition = function(data)
        local player = playerScript()
        if not player then return end
        for _, item in ipairs(types.Actor.inventory(player):getAll()) do
            if item.recordId == data.id then
                pcall(function() types.Item.itemData(item).condition = data.condition end)
                return
            end
        end
    end,
    -- Test hook (setcharge:<id>:<n> / setsoul:<id>:<creatureId>, OT3-439 s466): the first stack's
    -- enchantment charge or soul. Answered in the itemStateSet mirror: ok:<id>, none:<id> (not in
    -- the pack), fail:<id>:<why> (a record with no enchantment ignores a charge silently in the
    -- engine, so a charge that does not read back is a fail; a soul that is no creature throws).
    mpSetItemState = function(data)
        local player = playerScript()
        if not player or type(data.id) ~= 'string' then return end
        for _, item in ipairs(types.Actor.inventory(player):getAll()) do
            if item.recordId == data.id then
                local ok, err = pcall(function()
                    local d = types.Item.itemData(item)
                    if type(data.charge) == 'number' then
                        d.enchantmentCharge = data.charge
                        if d.enchantmentCharge == nil then error('no enchantment') end
                    end
                    if type(data.soul) == 'string' then d.soul = data.soul end
                end)
                mp.set('itemStateSet', ok and ('ok:' .. data.id) or ('fail:' .. data.id .. ':' .. tostring(err)))
                return
            end
        end
        mp.set('itemStateSet', 'none:' .. data.id)
    end,
    mpTakeNet = function(data)
        local player = playerScript()
        local obj = data.netId and objects.objOfNet(data.netId)
        if player and obj and obj:isValid() then
            obj:activateBy(player)
        end
    end,
    -- Test hook (mendone:, s2190): what the repair window writes for one use: the tool loses a point, and of several
    -- of one kind the one whose condition is nearest to `from` gets `to`. Both in one frame, so one declaration has both.
    mpTestMend = function(data)
        local player = playerScript()
        if not player then return end
        local ok, err = pcall(function()
            local inv = types.Actor.inventory(player)
            local tool, pick, off = inv:find(data.tool), nil, nil
            for _, it in ipairs(inv:findAll(data.id)) do
                local d = math.abs(types.Item.itemData(it).condition - data.from)
                if not off or d < off then pick, off = it, d end
            end
            types.Item.itemData(tool).condition = types.Item.itemData(tool).condition - 1
            types.Item.itemData(pick).condition = data.to
        end)
        if not ok then print('[mp] mpTestMend: ' .. tostring(err)) end
    end,
    -- Test hook (rechargeone:, s2206): what the recharge window writes, all in one frame, so one declaration has both:
    -- the item's charge, and the filled gem gone (Azura's Star: its soul gone).
    mpTestRecharge = function(data)
        local player = playerScript()
        if not player then return end
        local ok, err = pcall(function()
            local inv = types.Actor.inventory(player)
            local item, gem = inv:find(data.id), nil
            for _, g in ipairs(inv:findAll(data.gem)) do if types.Item.itemData(g).soul then gem = g; break end end
            if not (item and gem) then error('no ' .. (item and 'filled gem' or 'item')) end
            types.Item.itemData(item).enchantmentCharge = data.to
            if data.gem == reconcile.STAR then types.Item.itemData(gem).soul = nil else gem:remove(1) end
        end)
        if not ok then print('[mp] mpTestRecharge: ' .. tostring(err)) end
    end,
    -- Test hook (contstates:<where>:<id>, OT3-972/975 s1030): what THIS engine holds of a record
    -- inside a container or an actor, stack by stack: '<where>|<id>=<n>x<cond>/<charge>/<soul>;...'
    -- (itemstates:'s form), '...=none' when it holds none, '...=no-holder' when <where> names
    -- nothing loaded. <where>: 'chest' (chestObj), a net id, or npc:<recordId> (the nearest
    -- content actor of that record). A read: it moves and writes nothing.
    mpTestContStates = function(data)
        local where, id = tostring(data.where or ''), string.lower(tostring(data.id or ''))
        local holder = nil
        local npcRec = where:match('^npc:(.+)$')
        if npcRec then
            holder = nearestContentRef(npcRec, function(obj) return types.Actor.objectIsInstance(obj) end, true)
        elseif where == 'chest' then
            holder = chestObj
        elseif tonumber(where) then
            holder = objects.objOfNet(tonumber(where))
        end
        local okV, valid = pcall(function() return holder ~= nil and holder:isValid() end)
        if not (okV and valid) then
            mp.set('contStates', where .. '|' .. id .. '=no-holder')
            return
        end
        local out = {}
        local ok, err = pcall(function()
            local store = types.Actor.objectIsInstance(holder) and types.Actor.inventory(holder) or types.Container.content(holder)
            for _, item in ipairs(store:getAll()) do
                if string.lower(item.recordId) == id then
                    local d = types.Item.itemData(item)
                    out[#out + 1] = string.format('%sx%s/%s/%s', tostring(item.count), tostring(d and d.condition),
                        tostring(d and d.enchantmentCharge), tostring(d and d.soul))
                end
            end
        end)
        mp.set('contStates', where .. '|' .. id .. '=' .. (not ok and ('error:' .. tostring(err)) or (#out > 0 and table.concat(out, ';') or 'none')))
    end,

    -- Spawn a shared chest: dynamic container record locally + ObjectSpawnRequest so the
    -- server nets it (peers get a placeholder object; the CONTAINER STATE still syncs —
    -- that is what M3 asserts; a real shared chest needs shared content records).
    mpSpawnChest = function()
        local player = playerScript()
        if not player then return end
        if not chestRecordId then
            local ok, rec = pcall(function()
                return world.createRecord(types.Container.createRecordDraft({
                    name = 'MP Test Chest',
                    model = 'meshes/marker_error.osgt',
                    weight = 500, -- capacity
                    isOrganic = false,
                    isRespawning = false,
                }))
            end)
            if not ok then
                print('[mp] chest record failed: ' .. tostring(rec))
                return
            end
            chestRecordId = rec.id
        end
        local obj = world.createObject(chestRecordId)
        local cellArg = player.cell.isExterior and '' or player.cell.name
        local pos = player.position + util.vector3(100, 100, 0)
        obj:teleport(cellArg, pos)
        objects.markNetSpawned(obj) -- containers are not items, but keep bookkeeping tidy
        -- teleport lands next frame; obj.position is not valid yet -> pass the target pos
        objects.requestSpawn(obj, pos, ownCellKeyCache)
        chestObj = obj
    end,

    -- Put an inventory item into the spawned chest (native transfer + the same
    -- ContainerOpRequest the container watch would send).
    mpChestPut = function(data)
        local player = playerScript()
        -- OT3-611: every way this hook does nothing is said (log + the chestPut mirror). It was
        -- silent, and s426's lost put could not be told from a put that was never made.
        if not (player and chestObj and chestObj:isValid()) then
            print('[mp] mpChestPut: no chest to put ' .. tostring(data.id) .. ' into (none spawned or adopted, or it is gone)')
            mp.set('chestPut', tostring(data.id) .. '=no-chest')
            return
        end
        -- OT3-611: NOT BEFORE THE OPEN'S WATCH IS ARMED. A window opens before a hand can move an
        -- item; a script's put lands in the frames between chest:open and its watch
        -- (CONTAINER_OPEN_DELAY), where it is the watch's baseline and is never reported. Asked
        -- again next frame until the open has armed, for at most three seconds.
        local waitUntil = data.waitUntil or (core.getRealTime() + 3)
        if objects.openPending(chestObj) and core.getRealTime() < waitUntil then
            core.sendGlobalEvent('mpChestPut', { id = data.id, waitUntil = waitUntil })
            return
        end
        for _, item in ipairs(types.Actor.inventory(player):getAll()) do
            if item.recordId == data.id then
                -- Native transfer only: the container watch (armed by chest:open) diffs the
                -- inventory change into the ContainerOpRequest — the same path a UI put takes.
                -- A corpse keeps its loot in Actor.inventory, a chest in Container.content.
                local store = types.Actor.objectIsInstance(chestObj) and types.Actor.inventory(chestObj)
                    or types.Container.content(chestObj)
                item:moveInto(store)
                print(string.format('[mp] mpChestPut: %s moved into %s (net %s)', tostring(data.id),
                    tostring(chestObj.recordId), tostring(objects.netIdOf(chestObj))))
                mp.set('chestPut', tostring(data.id) .. '=moved:' .. tostring(objects.netIdOf(chestObj)))
                return
            end
        end
        print('[mp] mpChestPut: no ' .. tostring(data.id) .. ' in the pack')
        mp.set('chestPut', tostring(data.id) .. '=no-item')
    end,

    -- OT3-179: chest:adopt:<recordId> -- the nearest content container of that record is the
    -- chest from here on (s690: a rented room's stash). chestAdopted = its containerItems key
    -- ('o:<object id>'), or 'none'.
    mpTestAdoptChest = function(data)
        -- body:<record> (s2380): the nearest dead one of that record, a companion's private copy as well.
        local body = type(data.id) == 'string' and data.id:match('^body:(.+)$') or nil
        local best = not body and nearestContentRef(data.id, function(obj) return types.Container.objectIsInstance(obj) end) or nil
        local me, bestD = world.players[1], math.huge
        for _, obj in ipairs(body and me and world.activeActors or {}) do
            local okD, dead = pcall(types.Actor.isDead, obj)
            if obj:isValid() and obj.recordId == body and okD and dead and (obj.position - me.position):length() < bestD then
                best, bestD = obj, (obj.position - me.position):length()
            end
        end
        if not best then
            print('[mp] mpTestAdoptChest: no container ' .. tostring(data.id))
            mp.set('chestAdopted', 'none')
            return
        end
        chestObj = best
        print(string.format('[mp] mpTestAdoptChest: %s id=%s', tostring(best.recordId), tostring(best.id)))
        mp.set('chestAdopted', 'o:' .. tostring(best.id))
    end,

    -- OT3-1619: chest:pick -- the adopted chest unlocked silently, as a lockpick does: no script
    -- runs and nothing is sent here; the lock watch chest:open armed reports the hand unlock.
    mpTestChestPick = function()
        if not (chestObj and chestObj:isValid()) then print('[mp] mpTestChestPick: no adopted chest'); mp.set('chestPicked', 'none'); return end
        local ok, err = pcall(function() types.Lockable.unlock(chestObj) end)
        print(string.format('[mp] mpTestChestPick: %s id=%s %s', tostring(chestObj.recordId), tostring(chestObj.id), ok and 'unlocked' or tostring(err)))
        mp.set('chestPicked', ok and ('o:' .. tostring(chestObj.id)) or 'failed')
    end,

    -- OT3-1619: chest:locked -- is the adopted chest locked on this engine? chestLocked = true |
    -- false | none.
    mpTestChestLocked = function()
        if not (chestObj and chestObj:isValid()) then mp.set('chestLocked', 'none'); return end
        local ok, locked = pcall(function() return types.Lockable.isLocked(chestObj) end)
        mp.set('chestLocked', ok and tostring(locked == true) or 'none')
    end,

    -- Open the chest formally (ContainerOpen with a contents snapshot; the first opener's
    -- snapshot becomes canonical server-side).
    mpChestOpen = function(data)
        -- A NET ID names any lootable body: the test chest, or a corpse the peer named
        -- (s111). Adopt it as the chest so chest:put / chesttake work on it too.
        -- OT3-592: only a LOOTABLE body is adopted. Another client's test chest is built from its
        -- author's dynamic record, which nobody else has (MP_ObjectPlace stands a placeholder ITEM
        -- in for it); adopting that made onActivate read a pickup, so the open sent nothing and
        -- the guest's chest was never registered (s175). It is announced by net id instead.
        if data and data.netId then
            local o = objects.objOfNet(data.netId)
            if o and o:isValid() and objects.isLootable(o) then
                chestObj = o
            else
                -- No real chest here (a placeholder): announce with nil contents.
                mp.sendEvent('ContainerOpen', { net = data.netId, cellKey = ownCellKeyCache })
                return
            end
        end
        if chestObj and chestObj:isValid() then
            objects.onActivate(chestObj, playerScript())
        end
    end,

    -- Race the take: request through the transactional server path; the ok/fail lands in
    -- the chestOp mirror via MP_ContainerOpResult below.
    mpTestLoot = function(data)
        local me = world.players[1]
        if not me then return end
        local corpse, bestD = nil, math.huge
        for _, obj in ipairs(world.activeActors) do
            local okD, dead = pcall(types.Actor.isDead, obj)
            if obj:isValid() and obj.recordId == data.record and okD and dead then
                local d = (obj.position - me.position):length()
                if d < bestD then corpse, bestD = obj, d end
            end
        end
        -- OT3-278 (s320): or the nearest CONTAINER of that record (a barrel, a chest).
        if not corpse then
            local okc, list = pcall(function() return me.cell:getAll(types.Container) end)
            for _, obj in ipairs(okc and list or {}) do
                if obj:isValid() and obj.recordId == data.record then
                    local d = (obj.position - me.position):length()
                    if d < bestD then corpse, bestD = obj, d end
                end
            end
        end
        if not corpse then print('[mp] mpTestLoot: no dead ' .. tostring(data.record)); mp.set('lootTest', 'no-corpse'); return end
        pcall(objects.onActivate, corpse, me)
        local async = require('openmw.async')
        async:newUnsavableSimulationTimer(1.5, function()
            if not corpse:isValid() then mp.set('lootTest', 'corpse-gone'); return end
            local moved = 0
            local store = types.Container.objectIsInstance(corpse) and types.Container.content(corpse) or types.Actor.inventory(corpse)
            for _, item in ipairs(store:getAll()) do
                if (data.item == '*' or item.recordId == data.item) and moved == 0 then
                    -- OT3-615: the count BEFORE the move. moveInto zeroes the moved object's own
                    -- count at once (objectbindings removeFn), so reading it after reported
                    -- moved:0 for every real take (s429/s433/s443 on Fargoth's ring).
                    local n = item.count or 1
                    if pcall(function() item:moveInto(types.Actor.inventory(me)) end) then
                        moved = n
                        mp.set('lootItem', tostring(item.recordId))
                    end
                end
            end
            print(string.format('[mp] mpTestLoot: moved %d x %s from %s', moved, tostring(data.item), tostring(data.record)))
            mp.set('lootTest', 'moved:' .. moved)
        end)
    end,
    mpChestTake = function(data)
        -- OT3-158 (s431): chesttake:<net>:<id>* -- a trailing '*' takes the WHOLE stack the way
        -- the container window's click does: a native move out of the chest with the container
        -- watch armed (chest:open first), so the diff reports ONE take of N. The plain form
        -- below asks the server for one unit and never moves a stack. Result in chestTakeAll.
        -- OT3-498 (s782): chesttake:<net>:** is the window's Take All: EVERY stack in one frame,
        -- answered '*=<units>/<stacks>'.
        local wholeId = type(data.id) == 'string' and data.id:match('^(.+)%*$') or nil
        if wholeId then
            local player = playerScript()
            if data.netId then
                local o = objects.objOfNet(data.netId)
                if o and o:isValid() then chestObj = o end
            end
            if not (player and chestObj and chestObj:isValid()) then mp.set('chestTakeAll', 'no-chest'); return end
            local store = types.Actor.objectIsInstance(chestObj) and types.Actor.inventory(chestObj)
                or types.Container.content(chestObj)
            -- OT3-1063 (finding 160): the Container window resolves the store before a hand moves
            -- anything; this seam has no window. A moveInto out of an UNRESOLVED chest is undone
            -- by the delayed removal's resolve() (the record's list refilled): the item lands in
            -- the pack AND stays in the chest, and the watch sees no change (s1564, s1559).
            if types.Container.objectIsInstance(chestObj) then pcall(function() store:resolve() end) end
            local moved, stacks = 0, 0
            for _, item in ipairs(store:getAll()) do
                if wholeId == '*' or item.recordId == wholeId then
                    local n = item.count or 1
                    if pcall(function() item:moveInto(types.Actor.inventory(player)) end) then
                        moved, stacks = moved + n, stacks + 1
                    end
                end
            end
            mp.set('chestTakeAll', wholeId .. '=' .. tostring(moved) .. (wholeId == '*' and ('/' .. stacks) or ''))
            return
        end
        local netId = data.netId or (chestObj and objects.netIdOf(chestObj))
        if netId then
            local opId = objects.sendContainerOpByNet(netId, 'take', data.id, 1, ownCellKeyCache)
            lastChestOpId = opId
        end
    end,

    -- M5 test hook: land a synthetic melee hit on a target. This posts the STOCK `Hit`
    -- event, so it travels the identical path a real weapon swing takes: for a puppet the
    -- interception handler forwards it and cancels locally; for an actor we hold, the
    -- builtin pipeline applies it. Headless CDP cannot swing a weapon, but everything
    -- downstream of the swing is exercised verbatim.
    mpTestHit = function(data)
        local victim = nil
        if data.playerId then
            local p = puppets[data.playerId]
            victim = p and p.obj:isValid() and p.obj or nil
        elseif data.net then
            -- OT3-1163 (s1320): that one body, even dead here.
            local o = objects.objOfNet(data.net)
            victim = o and o:isValid() and o or nil
        elseif data.record then
            -- Several bodies can share a record (two scribs in one cell): prefer the one we
            -- puppet -- the body everyone sees -- over a local-only twin, like a real swing at
            -- the creature in front of the player would.
            -- ...and the NEAREST such body, the one a real swing would reach. activeActors spans
            -- the whole loaded grid, so "the first rat" was often the next cell's: s120 (#147)
            -- killed a kwama forager a cell away (peer: hp=0 dead=true) while it watched the
            -- one standing beside the player, alive.
            local me = world.players[1]
            local best, bestD, bestPuppet = nil, math.huge, false
            for _, obj in ipairs(world.activeActors) do
                -- ...and a LIVE one: corpses stay in activeActors, so a hook repeated to clear a
                -- cell struck the same dead fish every time (s149 #161).
                local okD, dead = pcall(types.Actor.isDead, obj)
                -- OT3-531: never a ghost target: an inert local copy whose puppet.lua cancels
                -- every hit (a real swing passes through it: it is tagged out of our melee).
                if obj:isValid() and obj.recordId == data.record and not (okD and dead)
                    and not require('scripts.mp.ghosts').isGhost(obj) then
                    local puppet = actors.isPuppetedActor(obj)
                    local d = me and (obj.position - me.position):length() or 0
                    if (puppet and not bestPuppet) or (puppet == bestPuppet and d < bestD) then
                        best, bestD, bestPuppet = obj, d, puppet
                    end
                end
            end
            victim = best
        end
        if not victim then
            print('[mp] mpTestHit: no victim for ' .. json.encode(data))
            return
        end
        -- Which body the hook chose: a scenario that fails "hits do nothing" needs to know
        -- whether it swung at the puppet everyone else sees, or at a local twin.
        print(string.format('[mp] mpTestHit: %s id=%s content=%s net=%s puppeted=%s',
            tostring(victim.recordId), tostring(victim.id), tostring(victim.contentFile),
            tostring(objects.netIdOf(victim)), tostring(actors.isPuppetedActor(victim))))
        -- WHICH DAMAGE CHANNEL. The engine fills EITHER health OR fatigue and never both
        -- (mwlua/luamanagerimp.cpp onHit), and an UNARMED blow in Morrowind is a fatigue hit.
        -- This hook used to hardcode health, which is precisely why the suite could not catch
        -- the server refusing every hand-to-hand swing in the game: no scenario was able to
        -- express the failing case, so 46 of them passed while combat was completely broken for
        -- anyone without a weapon. A test hook that cannot produce the shape a real client
        -- produces is not covering the code, it is covering the half somebody remembered.
        local n = data.damage or 10
        local damage = data.channel == 'fatigue' and { fatigue = n } or { health = n }
        victim:sendEvent('Hit', {
            damage = damage,
            strength = 1,
            successful = true,
            sourceType = 'Melee',
            attacker = playerScript(),
            -- Phase 4C: a TEST hit is still forwarded over the relay even when the peer
            -- simulates (real swings are not -- the avatar's own swing computes those on the
            -- peer). Keeps s51/s58 as regression guards for the relay machinery, which stays
            -- live for degraded mode and for magic.
            mpTest = true,
        })
    end,

    -- M5 test hook: CAST a damaging spell at a cell NPC (castat:<recordId>:<magnitude>).
    -- The melee hook posts a `Hit` event; this one goes through the MAGIC path
    -- (mwmechanics/spelleffects.cpp), which is a different code path entirely and the one that
    -- never propagated before the puppet registry existed. Headless CDP cannot cast a spell, so
    -- without this there is no automated way to exercise it at all.
    mpTestCastAt = function(data)
        local victim = nil
        if data.playerId then
            local p = puppets[data.playerId]
            victim = p and p.obj:isValid() and p.obj or nil
        end
        for _, obj in ipairs(world.activeActors) do
            if victim then break end
            if obj:isValid() and obj.recordId == data.record then victim = obj break end
        end
        if not victim then
            print('[mp] mpTestCastAt: no victim for ' .. tostring(data.record))
            mp.set('castAt', 'no-victim')
            return
        end
        -- A SPELL THE OWNER ALSO HAS. Creating a record here would make a DYNAMIC spell that
        -- exists only on this client; the owner applies the spell by id
        -- (combat.lua MP_CombatSpellHit), finds nothing, and silently applies nothing — which
        -- is exactly how this failed the first time. Pick one out of the shared content
        -- instead, so both sides can resolve it.
        local want = data.beneficial and { restorehealth = true } or
            { damagehealth = true, firedamage = true, shockdamage = true, frostdamage = true, poison = true }
        local cachedRef = data.beneficial and 'heal' or 'harm'
        local spellId = data.beneficial and testHealSpellId or testCastSpellId
        -- OT3-1538: castspellat: names the shared spell itself (it must exist in the content).
        if type(data.spell) == 'string' then
            spellId = nil
            pcall(function() local r = core.magic.spells.records[data.spell]; spellId = r and r.id end)
            if not spellId then
                print('[mp] mpTestCastAt: no spell ' .. tostring(data.spell))
                mp.set('castAt', 'no-spell:' .. tostring(data.spell))
                return
            end
        end
        if not spellId then
            local okFind = pcall(function()
                for _, spell in pairs(core.magic.spells.records) do
                    for _, eff in ipairs(spell.effects or {}) do
                        local id = eff.effect and eff.effect.id or eff.id
                        if id and want[tostring(id)] then spellId = spell.id return end
                    end
                end
            end)
            if not okFind or not spellId then
                print('[mp] mpTestCastAt: no ' .. cachedRef .. ' spell in this content')
                mp.set('castAt', 'no-' .. cachedRef .. '-spell')
                return
            end
            if data.beneficial then testHealSpellId = spellId else testCastSpellId = spellId end
        end
        -- A SPELL THE CASTER KNOWS. The server routes a CombatSpellHit only for a spell in the
        -- caster's doc (combat.ts spellHit, backlog 252). The hook's cast is the player's, so
        -- the player learns it -- declared here, ahead of the hit on the same socket; the 1 s
        -- spellbook diff would lose that race.
        pcall(function() types.Actor.spells(playerScript()):add(spellId) end)
        mp.sendEvent('PlayerSpellbook', { add = { spellId }, remove = {} })
        -- And the cast itself: a player's press says CombatCast (player.lua), and the server drops a
        -- spell hit with no cast before it (s1717's first run: both hits, "nothing was tested").
        combat.onCast({ spellId = spellId })
        local okAdd, err = pcall(function()
            types.Actor.activeSpells(victim):add({
                id = spellId, effects = { 0 },
                caster = playerScript(), ignoreResistances = true,
            })
        end)
        local testCastSpellId = spellId -- for the mirror below
        if not okAdd then
            print('[mp] mpTestCastAt failed: ' .. tostring(err))
            mp.set('castAt', 'add-failed:' .. tostring(err))
        else
            mp.set('castAt', 'cast:' .. tostring(testCastSpellId))
        end
    end,

    -- Cast a spell on YOURSELF, the way the engine records it: an active spell on the player
    -- (a summon, a buff). Whether it does anything depends on the owner->avatar channel.
    mpTestSelfCast = function(data)
        local player = playerScript()
        if not player then return end
        local ok, err = pcall(function()
            local spell = core.magic.spells.records[data.id]
            if not spell then error('no such spell: ' .. tostring(data.id)) end
            local indexes = {}
            for i = 1, #spell.effects do indexes[i] = i - 1 end
            types.Actor.activeSpells(player):add({ id = data.id, effects = indexes, caster = player })
        end)
        pcall(function() mp.set('selfCast', ok and ('cast:' .. tostring(data.id)) or ('failed:' .. tostring(err))) end)
    end,

    -- M4 test hook: kill a specific cell NPC (holder side drives the death edge).
    mpKillNpc = function(data)
        if type(data.id) == 'string' and not actors.killActorByRecord(data.id) then
            print('[mp] mpKillNpc: no actor with record ' .. data.id .. ' in cell')
        end
    end,

    -- OT3-278: setenabled:<recordId>:<0|1> -- what a dialogue result's Disable/Enable does on
    -- THIS client: the nearest content ref of that record (any type, the 3x3 around the player)
    -- is toggled locally, and the engine's own enable note reports it (objects.onScriptNote ->
    -- ObjectEnabled), so the server sees exactly the event a quest script would cause (s206).
    mpTestSetEnabled = function(data)
        local want = data.on == true
        local best = nearestContentRef(data.id, function(obj) return obj.enabled ~= want end)
        if not best then
            print('[mp] mpTestSetEnabled: no ' .. (want and 'disabled' or 'enabled') .. ' ref of ' .. tostring(data.id))
            return
        end
        best.enabled = want
        print(string.format('[mp] mpTestSetEnabled: %s id=%s enabled=%s', tostring(best.recordId), tostring(best.id), tostring(want)))
    end,
    -- OT3-278: activate:<recordId> -- the hand's Activate on the nearest enabled content object of
    -- that record, through the engine's own activation (activateBy): a world-class OnActivate
    -- script then takes the ScriptActivate route exactly as a click does (s211).
    -- OT3-878: a ref mid-teleport (count 0) is invisible to the search for that frame: looked for
    -- again each frame for HOOK_REF_WAIT seconds before the miss is said (retry.again).
    -- OT3-1629 (s1567): the loot window's Dispose of Corpse, through its own handler (TEST_HOOKS).
    mpTestDisposeCorpse = function()
        if not mp.testDisposeCorpse then print('[mp] mpTestDisposeCorpse: engine built without OMW_TEST_HOOKS'); return end
        mp.testDisposeCorpse()
        print('[mp] mpTestDisposeCorpse: pressed')
    end,
    mpTestActivate = function(data)
        retry.again(function(last)
            local player = playerScript()
            local best = nearestContentRef(data.id, function(obj) return obj.enabled end, not last)
            if not (best and player) then
                if last then print('[mp] mpTestActivate: no ref of ' .. tostring(data.id)) end
                return false
            end
            print(string.format('[mp] mpTestActivate: %s id=%s', tostring(best.recordId), tostring(best.id)))
            best:activateBy(player)
            return true
        end, 3)
    end,
    -- OT3-307: objpose:<recordId> -- the pose of the nearest content ref of that record on THIS
    -- engine, published as objPose = "<recordId>|<rotX>|<rotY>|<rotZ>|<x>|<y>|<z>" (radians, the
    -- angles a teleport with obj.rotation would keep): a world script's Rotate on the peer
    -- reaches this copy as ObjectPose (s225).
    mpTestObjPose = function(data)
        local best = nearestContentRef(data.id, function() return true end)
        if not best then mp.set('objPose', 'none'); return end
        mp.set('objOn', tostring(best.enabled == true)) -- s2107: is it switched on here
        local ok, z, y, x = pcall(function() return best.rotation:getAnglesZYX() end)
        if not ok then mp.set('objPose', 'error'); return end
        local p = best.position
        mp.set('objPose', string.format('%s|%.4f|%.4f|%.4f|%.1f|%.1f|%.1f', tostring(best.recordId), x, y, z, p.x, p.y, p.z))
    end,
    -- OT3-278: mwscript:<recordId>:<line> -- ONE MWScript line run with the nearest enabled
    -- content ref of that record as its implicit ref, the way a dialogue result runs with its
    -- speaker (mp.testRunResult, compiled only into OMW_TEST_HOOKS engines): AddItem / RemoveItem
    -- / Lock / Unlock then record their real ScriptEffect notes ("@dialogue:<record>"), which the
    -- server captures as this player's fact like any of their quest effects (s209).
    mpTestRunScript = function(data)
        if not mp.testRunResult then print('[mp] mpTestRunScript: engine built without OMW_TEST_HOOKS'); return end
        -- OT3-878 (s728 at 8f7a1778): run 0.4 s after the tradehouse loaded, the search met
        -- Arrille in the frame his puppet snap was in flight (count 0: left out of getAll) and
        -- saw []; the line was lost and the scenario waited 60 s for a move never made.
        retry.again(function(last)
            local best = nearestContentRef(data.id, function(obj) return obj.enabled end, not last)
            if not best then
                if last then print('[mp] mpTestRunScript: no ref of ' .. tostring(data.id)) end
                return false
            end
            print(string.format('[mp] mpTestRunScript: %s id=%s line=%s%s', tostring(best.recordId), tostring(best.id), tostring(data.line),
                data.scope and (' as=' .. tostring(data.scope)) or ''))
            -- OT3-1578: data.scope runs the line as that script (mwscriptas:), so a client-class
            -- script's Cast / AddSpell on a puppet is ordered to the holder.
            local ok, err
            if data.scope then ok, err = pcall(mp.testRunResult, best, tostring(data.line), tostring(data.scope))
            else ok, err = pcall(mp.testRunResult, best, tostring(data.line)) end
            if not ok then print('[mp] mpTestRunScript failed: ' .. tostring(err)) end
            return true
        end, 3)
    end,
    -- OT3-614: gscript:<id>[:<nonce>] -- a GLOBAL script's state as the engine holds it, read in this
    -- handler (no MWScript compile, no dialogue result, no delayed action): mirror globalScript =
    -- {id, nonce, present, running, vars = {lowercased name = value}}. The same binding quests.lua's
    -- diff and restore of OT3-278 use, so it is the state the product files and restores. s427
    -- read Strong_Build1_H.daysPassed through `Set <scratch> to <script>.<var>` on Fargoth: a
    -- loaded lane twice never saw the scratch move, which could not tell "not running" from
    -- "never read".
    mpTestGlobalScript = function(data)
        local id = tostring(data.id or '')
        local out = { id = id, nonce = tostring(data.nonce or ''), present = false, running = false, vars = {} }
        local okG, script = pcall(function() return world.mwscript.getGlobalScript(id) end)
        if okG and script then
            out.present = true
            local okR, running = pcall(function() return script.isRunning end)
            out.running = okR and running == true
            pcall(function()
                for k, v in pairs(script.variables) do
                    if type(k) == 'string' and type(v) == 'number' and v == v then out.vars[string.lower(k)] = v end
                end
            end)
        elseif not okG then
            out.error = tostring(script)
        end
        mp.set('globalScript', json.encode(out))
        print(string.format('[mp] mpTestGlobalScript: %s present=%s running=%s', id, tostring(out.present), tostring(out.running)))
    end,
    -- OT3-619: lscript:<recordId>[:<nonce>] -- the LOCAL script of the nearest content ref of that
    -- record on THIS engine (enabled or not): whether the ref exists, is enabled, how far it is
    -- from the player, and its script's locals, published as the localScript mirror with the
    -- nonce echoed. A read, nothing else: no compile, no delayed action. s590's first run waited
    -- 120 s for a box of Socucius Ergalla's script (CharGenClassNPC) and could not say what
    -- state the script was in: a leftover name window kept MenuMode at 1, and every chargen
    -- script returns on its first line while a menu is up.
    mpTestLocalScript = function(data)
        local id = tostring(data.id or '')
        local out = { id = id, nonce = tostring(data.nonce or ''), present = false, scripted = false, vars = {} }
        local best = nearestContentRef(id, function() return true end)
        if best then
            out.present = true
            pcall(function() out.enabled = best.enabled == true end)
            pcall(function() out.d = math.floor((best.position - playerScript().position):length()) end)
            local okS, script = pcall(function() return world.mwscript.getLocalScript(best) end)
            if okS and script then
                out.scripted = true
                pcall(function()
                    for k, v in pairs(script.variables) do
                        if type(k) == 'string' and type(v) == 'number' and v == v then out.vars[string.lower(k)] = v end
                    end
                end)
            elseif not okS then
                out.error = tostring(script)
            end
        end
        mp.set('localScript', json.encode(out))
    end,

    -- Toggle/lock/unlock the nearest content-file door (the real ref path).
    -- The nearest load door, activated by the player: the engine's own transition, with
    -- everything the cell change drags along (avatar follow-teleport, followers, puppets).
    mpDoorEnter = function()
        local player = playerScript()
        if not (player and player.cell) then return end
        local best, bestDist = nil, math.huge
        local function scan(cell)
            local ok, doors = pcall(function() return cell:getAll(types.Door) end)
            if not ok then return end
            for _, door in ipairs(doors) do
                -- Not into the chargen sanctuary: the server never anchors it, so a scenario
                -- waiting for "the interior has a holder" behind the Census door waits forever
                -- (s117 in #106 walked into the Census and Excise Office).
                local okC, chargen = pcall(function()
                    local c = types.Door.destCell(door)
                    return c ~= nil and isChargenCell(c.name)
                end)
                if types.Door.isTeleport(door) and not (okC and chargen) then
                    local d = (door.position - player.position):length()
                    if d < bestDist then best, bestDist = door, d end
                end
            end
        end
        if player.cell.isExterior then
            for dx = -1, 1 do for dy = -1, 1 do
                pcall(function() scan(world.getExteriorCell(player.cell.gridX + dx, player.cell.gridY + dy)) end)
            end end
        else
            scan(player.cell)
        end
        if not best then print('[mp] door:enter: no load door nearby'); mp.set('doorEnter', 'none'); return end
        local dest = ''
        pcall(function() local c = types.Door.destCell(best); dest = c and (c.name ~= '' and c.name or (c.gridX .. ',' .. c.gridY)) or '' end)
        mp.set('doorEnter', tostring(best.recordId) .. ' -> ' .. dest)
        -- activateBy only raises the Lua OnActivate event; the engine's own door action (the
        -- teleport) runs on a real key press. Do what the key does.
        pcall(function() best:activateBy(player) end)
        local okT, errT = pcall(function()
            player:teleport(types.Door.destCell(best), types.Door.destPosition(best), types.Door.destRotation(best))
        end)
        if not okT then print('[mp] door:enter teleport failed: ' .. tostring(errT)); mp.set('doorEnter', 'failed:' .. tostring(errT)) end
    end,
    mpDoorToggle = function()
        local door = nearestDoor()
        if door then objects.onActivate(door, playerScript()) ; pcall(function() types.Door.activateDoor(door) end) end
    end,
    -- silent = what an MWScript Lock/Unlock does: the object changes and nothing is sent;
    -- the cell poll in objects.lua has to notice (s158).
    mpDoorLock = function(data)
        local door = nearestDoor()
        if door then
            pcall(function() types.Lockable.lock(door, data.level or 50) end)
            if not data.silent then
                mp.sendEvent('ObjectLock', { ref = door, cellKey = ownCellKeyCache, lockLevel = data.level or 50 })
                objects.noteLockSent(door, data.level or 50)
            end
        end
    end,
    mpDoorUnlock = function(data)
        local door = nearestDoor()
        if door then
            pcall(function() types.Lockable.unlock(door) end)
            if not (data and data.silent) then
                mp.sendEvent('ObjectLock', { ref = door, cellKey = ownCellKeyCache })
                objects.noteLockSent(door, false)
            end
        end
    end,
    -- @testhook end

    -- M1/M4 snap service: puppet.lua steering diverged (blocked, warp) -> hard teleport.
    -- actorKey => an M4 NPC puppet (routed to the actors hub); id => a remote-player puppet.
    -- OT3-1063 finding 578: what our crosshair is on behind the friend who took the click (shared.lua
    -- pressBehind). The engine's own activation, so locks and scripts are as for any click. NOT AN ITEM: the
    -- name under the crosshair is the friend's, so nobody would see that the bowl behind them is owned.
    mpActivateBehind = function(data)
        local obj = data and data.obj
        if mp.isSystem() or not obj or not obj:isValid() or puppetBodies[obj.id] then return end
        for _, T in ipairs({ types.Door, types.NPC, types.Creature, types.Container, types.Activator }) do
            if T.objectIsInstance(obj) then obj:activateBy(playerScript()); return end
        end
    end,
    mpPoseAsk = function(data) kit.answerPose(data) end, -- finding 1910
    mpSnapRequest = function(data)
        if data.actorKey then
            actors.snapActor(data.actorKey, data)
            return
        end
        local p = data.id and puppets[data.id]
        -- Only the body we track may move it (480): a stray script on an untracked body
        -- (remove refused mid-teleport) must not drag the successor to its stale target.
        if p and data.obj ~= nil and p.obj ~= data.obj then return end
        if p and tryTeleport(p.obj, destCellArg(), util.vector3(data.x, data.y, data.z)) then
            print('[mp] puppet snap #' .. tostring(data.id) .. ' (' .. tostring(data.why) .. ')')
        end
    end,

    MP_PlayerList = function(data)
        roster = {}
        for _, p in ipairs(data.players or {}) do
            if type(p) == 'table' and p.id ~= nil then roster[#roster + 1] = { id = p.id, name = p.name } end -- OT3-278
        end
        mirrorRoster()
    end,

    -- player.lua -> here -> server (Event tier, PROTOCOL.md `ChatSend`).
    -- Phase C uplink. One handler for the whole family: the player script names the op, so
    -- adding a social message does not mean touching the global script again. `op` is
    -- checked against a whitelist rather than forwarded blindly — a local script must not
    -- be able to name an arbitrary server event.
    mpSocial = function(data)
        local OPS = {
            FriendRequest = true, FriendAccept = true, FriendRemove = true,
            BlockAdd = true, BlockRemove = true, InviteSend = true, InviteAccept = true,
            FriendDecline = true, InviteDecline = true, -- finding 2839
            PresenceMode = true, MuteAdd = true, MuteRemove = true,
            ReportPlayer = true,
            -- Availability (Online/Offline). One world (OT3-58): no world ops.
            SetAvailability = true,
            -- OT3-67 sent MentorOptIn but never listed it here, so it was dropped silently.
            MentorOptIn = true,
            -- OT3-106 parties.
            PartyInvite = true, PartyAccept = true, PartyDecline = true,
            PartyLeave = true, PartyKick = true, PartyLead = true, PartySync = true,
            -- OT3-73 party finder.
            SetLfg = true, LfgQuery = true,
            -- OT3-79 group travel.
            PartyTravel = true, PartyFollow = true, PartyFollowDecline = true,
            -- OT3-450 inspect.
            InspectPlayer = true, SummonRequest = true,
            -- OT3-177 trade.
            TradeRequest = true, TradeAccept = true, TradeOffer = true,
            TradeConfirm = true, TradeCancel = true,
            -- OT3-650 mail.
            MailList = true, MailSend = true, MailCollect = true, MailReturn = true, MailDelete = true,
            -- OT3-163 consent PvP.
            DuelRequest = true, PvpFlag = true,
            -- OT3-650 fellowships.
            FellowshipCreate = true, FellowshipInvite = true, FellowshipAccept = true,
            FellowshipDecline = true, FellowshipLeave = true, FellowshipKick = true,
            FellowshipLead = true, FellowshipDisband = true,
        }
        local op = tostring(data.op or '')
        if not OPS[op] then return end
        local worn -- finding 393
        if op == 'TradeConfirm' or op == 'MailSend' then
            local okW, w = pcall(function()
                return reconcile.wornStacks(types.Actor.getEquipment(playerScript()), types.Item.itemData, worldmp.toNet)
            end)
            if okW then worn = w end
        end
        -- Finding 2000: the page says a trip by itself, once; everything else here is a click, and is clicked again.
        local send = op == 'PartyTravel' and net.outbox.send or mp.sendEvent
        send(op, {
            worn = worn,
            name = data.name, acct = data.acct, mode = data.mode, id = data.id,
            target = data.target, kind = data.kind,
            payload = (op == 'TradeOffer' or op == 'MailSend') and kit.itemwords.toNet(worldmp.toNet, data.payload) or data.payload, -- finding 2867
            reason = data.reason, value = data.value,
            state = data.state, hours = data.hours, -- finding 082: PartyTravel's trip hours
        })
    end,

    -- Character slots (player UI -> here). The slot list lives on net (from Welcome /
    -- CharacterResult); the hub asks for it, switches to another slot (redial with the
    -- selection), or creates one (session-tier message, answered by CharacterResult).
    mpChars = function()
        toPlayer('MP_Characters', { characters = net.characters or {}, active = net.characterId or '' })
    end,
    mpCharSwitch = function(data)
        local id = tostring(data.id or '')
        if id == '' or id == net.characterId then return end
        net.setCharacter(id)
        -- The reboot reuses the boot fragment, and net state dies with the Lua VM — so the
        -- chosen slot must ride the mirror or the reload boots the OLD character.
        mp.set('switchChar', id)
        net.switchTo(net.currentTarget())
    end,
    mpCharCreate = function(data)
        local name = tostring(data.name or '')
        if name == '' then return end
        net.sendSession({ t = 'CharacterCreate', name = name })
    end,
    -- Onboarding profile submit (email + unique public handle).
    -- Phase 4 spawn replay: place the owed actor next to the player. Created locally
    -- rather than through the object-sync path on purpose — it exists FOR THIS CHARACTER
    -- (that is the whole point of replaying a one-shot), so broadcasting it would put a
    -- second Staada in front of everyone who already killed theirs.
    mpQuestSpawn = function(data)
        if not data.recordId then return end
        local cell, pos, anchor
        if type(data.x) == 'number' then
            -- Backlog 214: a client's script placed an actor at a known spot (PlaceAtPC on a
            -- GetPCSleep / OnActivate / dialogue result) and its engine declined to build it;
            -- it lands exactly there, on the engine that simulates the cell (or back on the
            -- asker's own when nobody does). The holder's naming sweep nets it from there.
            local key = tostring(data.cellKey or '')
            local gx, gy = key:match('^(%-?%d+),(%-?%d+)$')
            local okc, c = pcall(function()
                if gx then return world.getExteriorCell(tonumber(gx), tonumber(gy)) end
                return world.getCellByName(key)
            end)
            if not (okc and c) then return end
            cell, pos = c, util.vector3(data.x, data.y or 0, data.z or 0)
        else
            -- On the peer the server names the player it is owed to (forId) and the encounter
            -- is placed beside THEIR avatar, where it is simulated like any other actor.
            if mp.isSystem() then
                local p = data.forId ~= nil and puppets[data.forId]
                anchor = (p and p.obj and p.obj:isValid()) and p.obj or nil
            else
                anchor = playerScript()
            end
            if not anchor then return end
            cell, pos = anchor.cell, anchor.position + util.vector3(150, 150, 0)
        end
        local n = math.min(math.max(math.floor(tonumber(data.count) or 1), 1), 10)
        -- OT3-278: a private spawn (`private`): the actor is that character's (and their party's).
        -- The server names it for them alone; here it lives in their peer phase, so other
        -- players' avatars neither meet it nor draw its AI (mwmp/phases.hpp).
        local private = mp.isSystem() and data.private == true and data.forId ~= nil
        local ok, err = pcall(function()
            for i = 1, n do
                -- Finding 518: beside a body, where the engine finds room (one direction each).
                if anchor and mp.spotBeside then
                    local x, y, z = mp.spotBeside(anchor, (i - 1) % 4, 212)
                    if x then pos = util.vector3(x, y, z) end
                end
                local obj = world.createObject(data.recordId)
                if mp.isSystem() then actors.voidheal.born('o:' .. obj.id, core.getRealTime(), data.forId) end -- finding 519
                if private then
                    objects.privateSpawnFor[obj.id] = data.forId
                    if type(data.phase) == 'string' and data.phase ~= '' and mp.setRefPhases then
                        pcall(mp.setRefPhases, obj, { data.phase })
                    end
                end
                obj:teleport(cell, pos, { onGround = true }) -- set down, as vanilla's safePlaceObject does
            end
        end)
        if ok then
            print('[mp] quest spawn replayed: ' .. tostring(data.recordId))
            -- OT3-1063 (finding 201): no "Something stirs nearby." line; vanilla never announces a spawn.
        else
            print('[mp] quest spawn failed: ' .. tostring(err))
        end
    end,
    mpProfileSetup = function(data)
        net.sendSession({
            t = 'ProfileSetup',
            email = tostring(data.email or ''),
            username = tostring(data.username or ''),
            marketingOptIn = data.marketingOptIn == true,
        })
    end,

    mpNetDrop = function()
        mp.disconnect()
    end,
    -- OT3-1063 finding 404: the page's Exit. Here, in the context that owns the outbox, so the
    -- one-shots still behind its pace go out before PlayerLeaving (net.leaving).
    mpLeaving = function() net.leaving() end,

    -- COMPANIONS. Sent by scripts/mp/companion.lua, which runs on the ACTOR because a global
    -- script cannot read AI package state for a foreign actor. This is the only route by which
    -- the fact reaches anywhere it can be acted on.
    mpActorFollow = function(data)
        actors.noteFollow(data and data.actor, data and data.target, data and data.escort)
    end,
    mpActorCasting = function(data)
        actors.noteCasting(data and data.actor, data and data.on)
    end,
    -- OT3-269: companion.lua withheld a player's blow on an original; ask for the fork.
    mpForkHit = function(data)
        combat.onForkHit(data)
    end,
    -- OT3-553: an actor siding with a forked victim answered (companion.lua mpForkSider).
    mpForkSiderYes = function(data)
        combat.onForkSider(data)
    end,
    mpActorCombat = function(data)
        actors.noteCombat(data and data.actor, data and data.target, nil, data and data.others)
        combat.forgetFriendly(data and data.actor) -- finding 968
    end,
    mpActorHitBy = function(data) -- kill credit: who hurt this actor (companion.lua, peer only)
        if mp.isSystem() then actors.noteHitBy(data and data.actor, data and data.attacker) end
        if mp.isSystem() then av.graceSummonStruck(data and data.attacker) end -- finding 2430
    end,
    mpActorHitPos = function(data) -- OT3-1220 (companion.lua, peer only)
        if mp.isSystem() and data and data.arm then -- finding 2100; a player's body: 2781
            if data.actor and actors.ARMOUR[data.arm] and av.noteArmour(data.actor, actors.ARMOUR[data.arm]) then return end
            return actors.noteArmour(data.actor, data.arm)
        end
        if mp.isSystem() and data and data.punch then return actors.notePunch(data.actor) end -- finding 1979
        if mp.isSystem() and data then actors.noteHitPos(data.actor, data.x, data.y, data.z, data.by) end
    end,
    mpActorTravel = function(data)
        actors.noteTravel(data and data.actor, data and data.dest, data and data.initial)
    end,

    -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
    mpSocialTab = function(data)
        -- toPlayer, not a world.players loop: the same helper every other player-bound
        -- bridge here uses, and the one that actually resolves the player script.
        toPlayer('MP_SocialTab', { tab = tostring(data.tab or '') })
    end,
    -- @testhook end

    mpSetTicket = function(data)
        net.setLoginTicket(tostring(data and data.ticket or ''))
    end,

    -- Online/Offline (the Social hub). One world (OT3-58): availability only, no world flip.
    mpWhere = function(data)
        local mode = tostring(data.mode or '')
        if mode == 'offline' or mode == 'online' then
            mp.sendEvent('SetAvailability', { state = mode })
        end
    end,

    -- Script removal lives here because removeScript is bound on GObject only. Both senders
    -- have already done whatever had to happen first (puppet.lua re-enables AI before
    -- asking), and the event hop is exactly what guarantees that ordering.
    -- Two MP_Detach senders (handoff and despawn) can queue two of these for one actor,
    -- and a creature that had already shed the script threw on the second removeScript
    -- (s125 in #90/#91): a detach on a body without the script is a no-op.
    mpPuppetAliveOnHolder = function(data) pcall(actors.puppetAliveOnHolder, data) end, -- OT3-781
    mpPuppetDetached = function(data)
        local obj = data.obj
        -- RE-ATTACHED IN THE MEANTIME. A creature crossing a cell border is detached, and its new
        -- cell's first pose can land before this hop: actors.lua records it as puppeted again (the
        -- addScript is a no-op on a script still attached) and the pose re-arms it. Removing the
        -- script now left a body running its own AI while counted as a puppet -- slaughterfish and
        -- cliff racers drawn up to 1,900 u off their path with no snap (prod 2026-10-23).
        if obj and obj:isValid() and actors.isPuppetedActor(obj) then return end
        if obj and obj:isValid() and obj:hasScript('scripts/mp/puppet.lua') then
            pcall(obj.removeScript, obj, 'scripts/mp/puppet.lua')
        end
    end,

    -- Phase 3: same asynchronous-detach contract as puppets — avatar.lua has already
    -- re-enabled AI by the time this hop runs.
    -- Phase 3: the reconciliation hard snap. Local-player teleport must run in the
    -- global context; player.lua rate-limits with its own cooldown.
    -- onGround (backlog 482): the harness snapto asks for it, so a target z below the
    -- destination's LAND surface is lifted onto the ground (World::adjustPosition force=true
    -- reads the LAND height straight from the ESM, so this holds on the streaming build before
    -- the render chunk exists). The reconciliation snap and tpz: do not ask, and keep a
    -- levitating or deliberately falling body where it is.
    mpSelfSnap = function(data)
        local player = playerScript()
        if not player or not data or not data.x then return end
        releaseRestoreHold('snap')
        local ok, err = pcall(function()
            player:teleport(player.cell, util.vector3(data.x, data.y, data.z), { onGround = data.onGround == true })
        end)
        -- OT3-768: a refused snap was silent (s637's control hop never moved A and nothing said why).
        if not ok then print('[mp] self snap refused: ' .. tostring(err)) end
        mp.set('selfSnapAsked', string.format('%.0f,%.0f,%.0f %s', data.x, data.y, data.z, ok and 'ok' or 'refused'))
    end,

    mpAvatarLanded = av.avatarLanded,
    mpAvatarFloor = av.avatarFloor, -- OT3-916: the floor search's answer (avatar.lua mpFindFloor)
    mpCarrySpots = carrySpots, -- OT3-1004: where the carried followers step aside (avatar.lua mpFindCarrySpots)

    -- Backlog 307 (peer): an armour/block skill use on an avatar, to its owner's progression.
    -- An avatar has put input `seq` into its controls. Checked against the body we know for
    -- that id, so a stale body (a rebuild in flight) cannot stamp its successor's stream.
    mpAvatarApplied = function(data)
        if not (data and data.id and data.seq and data.obj) then return end
        local p = puppets[data.id]
        if not (p and p.obj and p.obj:isValid() and p.obj.id == data.obj.id) then return end
        if av.appliedSeq[data.id] == nil or data.seq >= av.appliedSeq[data.id] then
            av.appliedSeq[data.id] = data.seq
            -- The pose AS OF that seq (avatar.lua backs it off to when the seq arrived), so the
            -- stream sends a matching pair instead of "seq N" with 1-2 frames of N already in it.
            if data.x then av.appliedPose[data.id] = { x = data.x, y = data.y, z = data.z, at = core.getRealTime() } end
        end
    end,

    mpAvatarSkillUse = function(data)
        if not (data and data.obj and data.skill) then return end
        for id, p in pairs(puppets) do
            if p.obj and p.obj:isValid() and p.obj.id == data.obj.id then
                mp.sendEvent('AvatarSkillUse', { id = id, skill = data.skill, useType = data.useType or 0 })
                return
            end
        end
    end,
    -- OT3-1093: an avatar's melee or ranged blow met a body here and was rolled (companion.lua's
    -- hit handler on the victim): the owner hears how (AvatarBlow -> SelfBlow), so a miss has
    -- vanilla's cue on their screen. Any other attacker is nobody's avatar: nothing goes out.
    mpAvatarBlow = function(data)
        if not (data and data.obj) then return end
        for id, p in pairs(puppets) do
            if p.obj and p.obj:isValid() and p.obj.id == data.obj.id then
                -- Finding 1918: ...and whom it struck: a content ref, a net id, or a player's id.
                local okA, said = pcall(actors.struckAddrFor, data.victim)
                said = okA and said or {}
                for pid, q in pairs(puppets) do
                    if data.victim and q.obj and q.obj:isValid() and q.obj.id == data.victim.id then said = { pid = pid } break end
                end
                mp.sendEvent('AvatarBlow', { id = id, ok = data.ok == true, ref = said.ref, net = said.net, pid = said.pid,
                    crit = data.ok == true and (tonumber(data.crit) or 0) > 0 and data.crit or nil }) -- finding 2061
                if data.ok == true then combat.noteStrike(data.victim, id, p.obj, data.with) end -- finding 1896
                return
            end
        end
    end,

    mpRemoveSelfKill = function(data)
        if data.obj and data.obj:isValid() then
            pcall(function() data.obj:removeScript('scripts/mp/selfkill.lua') end) -- OT3-278: already gone is fine
        end
    end,

    -- OT3-3660: how far this page draws (viewdist.lua, when it changes): nobody is walked past it.
    mpViewDistance = function(data)
        local vd = tonumber(data.vd)
        kit.viewR2 = vd and vd * vd or nil
    end,

    -- OT3-105: the player's UI mode edge -> the server's busy flag (player.lua decides what is busy).
    mpUiBusy = function(data)
        mp.sendEvent('UiBusy', { busy = data.busy == true })
    end,

    mpChatSend = function(data)
        if type(data.text) == 'string' and data.text ~= '' then
            -- Forward the channel selector's choice + whisper target, not just the text — the
            -- server reads {channel, to} (say/party/global/whisper). Dropping them here would
            -- silently flatten every message to 'say'.
            mp.sendEvent('ChatSend', {
                text = data.text,
                channel = tostring(data.channel or 'say'),
                to = tostring(data.to or ''),
            })
        end
    end,

    -- --- M7/M8 bridges + test hooks -------------------------------------------------------
    -- M2 PlayerEquipment is authored in the PLAYER script, but only the global script owns
    -- the custom-record registry (world.createRecord is global-only), so the snapshot is
    -- routed through here and every slot id is mapped to its SERVER record id first. A raw
    -- local dynamic id on the wire is the exact M3 bug §M7 exists to close.
    -- Inventory out, mapped (see identity.lua). A player-made record that is still
    -- registering maps to itself this tick; the declaration goes out (counts must not wait)
    -- and the kind is forgotten so the next tick says it again with the net id.
    -- A pickup, said by its NET id. A just-made record not registered yet is credited when
    -- its ack lands (world.lua creditOnRegister), before the first declaration naming it.
    mpItemAcquiredOut = function(data)
        if type(data.id) ~= 'string' then return end
        objects.takesFirst() -- finding 1890
        local netId = worldmp.toNet(data.id)
        if netId == data.id and worldmp.isDynamicId and worldmp.isDynamicId(data.id) then
            if worldmp.creditOnRegister then worldmp.creditOnRegister(data.id, data.n) end
            return
        end
        local given = type(data.n) == 'number' and objects.scriptGave(data.id, data.n) or 0 -- finding 1159: a line's reward outlives the page
        if given > 0 then net.outbox.send('PlayerItemAcquired', { id = netId, n = given, script = true }) end
        if given == data.n then return end
        net.outbox.send('PlayerItemAcquired', { id = netId, n = type(data.n) == 'number' and data.n - given or data.n }) -- OT3-278: a credit, one-shot
    end,
    -- OT3-278: a one-shot from the PLAYER script (identity.lua: the death edge, NPCs talked to,
    -- books read). The outbox lives in this context; the player script's copy would be a
    -- second counter the server could not order.
    mpOutbox = function(data)
        if type(data) == 'table' and type(data.name) == 'string' then net.outbox.send(data.name, data.body or {}) end
    end,
    mpInventoryOut = function(data)
        objects.takesFirst() -- finding 1890
        worldmp.tellRest(core.getRealTime()) -- finding 720: hours rested go out before what they recharged
        worldmp.packHeld = worldmp.holdPack(data.items, core.getRealTime()) or nil
        if worldmp.packHeld then return end -- finding 913: MP_DeclareNow asks again
        worldmp.sendReadyCredits()
        local pending = false
        local items = {}
        for i, e in ipairs(data.items or {}) do
            local netId = worldmp.toNet(e.id)
            if netId == e.id and worldmp.isDynamicId and worldmp.isDynamicId(e.id) then pending = true end
            items[i] = { id = netId, n = e.n }
        end
        local states = {}
        for id, bucket in pairs(data.itemStates or {}) do states[worldmp.toNet(id)] = bucket end
        -- OT3-314: isrc = this client reports its item sources (pickup ids, BarterDone, ItemGain).
        mp.sendEvent('PlayerInventory', { items = items, itemStates = states, statesSeen = tonumber(data.statesSeen), applies = tonumber(data.applies), isrc = 1 })
        if pending then toPlayer('MP_ForgetDeclared', { kind = 'PlayerInventory' }) end
    end,
    -- Same pending rule as the inventory: a just-made item on the hand maps to itself this
    -- tick; the declaration goes out and is forgotten so the next tick says it by net id.
    mpEquipmentOut = function(data)
        local slots, pending = {}, false
        for slot, recordId in pairs(data.slots or {}) do
            local netId = worldmp.toNet(recordId)
            if netId == recordId and worldmp.isDynamicId and worldmp.isDynamicId(recordId) then pending = true end
            slots[slot] = netId
        end
        mp.sendEvent('PlayerEquipment', { slots = slots, rolls = data.rolls, nth = data.nth })
        if pending then toPlayer('MP_ForgetDeclared', { kind = 'PlayerEquipment' }) end
    end,
    -- Spellbook out, mapped — the sibling of mpEquipmentOut, and for the same reason: the
    -- custom-record registry is global-only, so a player-script send would put a raw local
    -- dynamic id on the wire.
    -- OT3-278 (state F1): the persisted copy of every running effect (identity.lua
    -- snapActivesForSave), net ids like the diff below.
    mpSelectionOut = function(data) -- OT3-278 (state F6)
        mp.sendEvent('PlayerSelection', { spell = data.spell and worldmp.toNet(data.spell) or nil,
            item = data.item and worldmp.toNet(data.item) or nil, stance = data.stance })
    end,
    -- OT3-469: the quick keys, a made item's or spell's id as its net id (identity.reportUi).
    mpQuickKeysOut = function(data)
        local list = {}
        for i, e in ipairs(type(data) == 'table' and type(data.list) == 'table' and data.list or {}) do
            list[i] = type(e.id) == 'string' and { type = e.type, id = worldmp.toNet(e.id) } or { type = e.type }
        end
        mp.sendEvent('PlayerQuickKeys', { list = list })
    end,
    -- Finding 1242: an effect of a thing made a moment ago (a brew drunk at once) has no net id until the
    -- server's answer. Sent under the local id it was refused, held against the player and never said again:
    -- the avatar ran without it to its end, and the record for 10 s. It is said with the answer.
    mpActivesSaveOut = function(data)
        kit.activesToSave = data.list or {}
        local function save()
            local out = {}
            for _, e in ipairs(kit.activesToSave) do
                if not worldmp.whenRegistered(e.id, 'save', save) then
                    out[#out + 1] = { id = worldmp.toNet(e.id), effects = e.effects, mags = e.mags, elapsed = e.elapsed }
                end
            end
            mp.sendEvent('PlayerActivesSave', { list = out })
        end
        save()
    end,
    mpActiveSpellsOut = function(data)
        local add, remove = {}, {}
        local function op(e) return { key = e.key, id = worldmp.toNet(e.id), effects = e.effects, mags = e.mags } end
        for _, e in ipairs(data.add or {}) do
            local held = worldmp.whenRegistered(e.id, 'effect ' .. tostring(e.key), function()
                mp.sendEvent('PlayerActiveSpells', { add = { op(e) }, remove = {} })
            end)
            if not held then add[#add + 1] = op(e) end
        end
        for _, e in ipairs(data.remove or {}) do
            if not worldmp.cancelWaiting(e.id, 'effect ' .. tostring(e.key)) then remove[#remove + 1] = op(e) end
        end
        if #add > 0 or #remove > 0 or data.shown then
            mp.sendEvent('PlayerActiveSpells', { add = add, remove = remove, shown = data.shown }) -- shown: finding 1860
        end
    end,
    -- A spell made at the spellmaker's is a dynamic record still registering on the tick its
    -- add is diffed: toNet answers with the LOCAL id, and that is what the doc kept -- on
    -- relog it named nothing. Same cure as the inventory: the add goes out, and the diff
    -- cache forgets that spell so the next tick says it again with the net id.
    mpSpellbookOut = function(data)
        local pending = {}
        local function mapped(list)
            local out = {}
            for i, id in ipairs(list or {}) do
                local netId = worldmp.toNet(id)
                if netId == id and worldmp.isDynamicId and worldmp.isDynamicId(id) then pending[#pending + 1] = id end
                out[i] = netId
            end
            return out
        end
        local add = mapped(data.add)
        -- Finding 092: a just-made spell's add goes out at its record's ack (world.lua).
        if worldmp.spellOnRegister then for _, id in ipairs(pending) do worldmp.spellOnRegister(id) end end
        net.outbox.send('PlayerSpellbook', { add = add, remove = mapped(data.remove) }) -- OT3-278
        if #pending > 0 then toPlayer('MP_ForgetSpells', { ids = pending }) end
    end,
    -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
    mpTestRest = function(data) worldmp.testRest(data.hours) end,
    mpTestRecord = function(data) worldmp.testCreateRecord(data.name, data.noRegister) end,
    mpTestSpell = function(data) worldmp.testCreateSpell(data.name) end,
    -- Harness: mint a self-targeted spell with ONE known effect, at the price the spellmaker
    -- asks (a weak or short one is within a fresh character's skill; for a strong or long
    -- effect the scenarios drink a potion). The player script learns and selects it on
    -- MP_SpellMinted.
    mpMintSpell = function(data)
        local ok, rec = pcall(function()
            -- What the spellmaker's window asks for it: the server refuses a cheaper one (recordschema.ts spellmakerCost, finding 1690).
            local base = core.magic.effects.records[data.effect].baseCost
            local cost = (math.max(1, data.magnitude) * 0.1 * base * (1 + data.duration) + 0.05 * base) * core.getGMST('fEffectCostMult')
            return world.createRecord(core.magic.spells.createRecordDraft({
                name = 'harness ' .. tostring(data.effect),
                type = core.magic.SPELL_TYPE.Spell,
                cost = math.floor(math.max(1, cost)),
                effects = { { id = data.effect, range = 0, area = 0,
                    magnitudeMin = data.magnitude, magnitudeMax = data.magnitude, duration = data.duration } },
            }))
        end)
        if not ok then print('[mp] mpMintSpell failed: ' .. tostring(rec)) return end
        -- Registered with the server like any player-made spell (s71): the active-effect
        -- mirror maps ids to NET ids on the way to the avatar, and an unregistered record
        -- cannot cross -- the owner levitated while their avatar stood on the ground and
        -- reconciliation dragged them straight back down.
        worldmp.registerRecord(rec.id)
        toPlayer('MP_SpellMinted', { id = rec.id, effect = data.effect })
    end,
    mpTestEnchanted = function(data) worldmp.testCreateEnchanted(data.name) end,
    mpTestWeather = function(data) worldmp.testWeather(data.index) end,
    -- Test-only opener for the social overlay's signal. The harness cannot drive SDL keys
    -- (PLAYTEST.md 9), so without this no automated check of the panel is possible at all.
    mpOpenUi = function(data)
        if data.which == 'social' then toPlayer('MP_SocialUiOpen', {}) end
    end,
    -- @testhook end

    -- --- M6: quest-layer bridges + test hooks -------------------------------------------
    -- onQuestUpdate is a PLAYER-context engine handler; player.lua forwards it here so the
    -- journal cache/echo guard lives in exactly one place.
    mpQuestUpdate = function(data)
        quests.onQuestUpdate(data.questId, data.stage, data.by) -- OT3-283: the peer's causer
    end,
    -- Dialogue window closed on the player side -> release the lock.
    -- Barter opened/closed on a merchant. Routed through the global script because the
    -- container machinery lives there and a local script cannot read another actor's inventory.
    mpBarterOpen = function(data)
        if data and data.merchant then objects.onBarterOpen(data.merchant, data.mode) end
        -- OT3-322 (M1): an NPC's repair window opened: with gold falling, the server's cause for a
        -- condition rise (playerstate.ts observeItemRestore). Classifies only.
        if data and data.merchant and data.mode == 'MerchantRepair' then
            local ok, rid = pcall(function() return data.merchant.recordId end)
            mp.sendEvent('ServiceOpen', { mode = 'MerchantRepair', rid = ok and rid or nil })
        end
    end,
    mpBarterClose = function() objects.onBarterClose() end,
    -- OT3-314: the player's window, so a pack gain can say where it came from (ItemGain).
    mpItemSourceMode = function(data) objects.setUiMode(data and data.mode, data and data.arg) end,
    -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
    -- HARNESS ONLY (player.lua barter:sell:/barter:buy:): one item crosses between the pack and
    -- the merchant, and the merchant's purse moves by its value, as the trade window would.
    -- The player's gold does NOT move, so the purse op that follows a buy is refused under
    -- [economy] merchantGoldCheck = "enforce" (exceeds_paid: the BarterDone says nothing was
    -- paid). barter:buypaid: (data.pay) is the honest buy: the price leaves the pack as gold,
    -- so the server pairs the purse rise with what the player paid; no gold, no purchase.
    mpTestBarter = function(data)
        local player = playerScript()
        local m = data and data.merchant
        if not (player and m and m:isValid() and type(data.id) == 'string') then return end
        local from = data.sell and types.Actor.inventory(player) or types.Actor.inventory(m)
        local to = data.sell and types.Actor.inventory(m) or types.Actor.inventory(player)
        local item = from:find(data.id)
        if not item then
            print('[mp] barter:' .. (data.sell and 'sell' or 'buy') .. ': ' .. data.id .. ' is not in the ' .. (data.sell and 'pack' or 'stock'))
            return
        end
        local okv, value = pcall(function() return item.type.record(item).value end)
        value = (okv and type(value) == 'number') and value or 0
        if data.pay and not data.sell and value > 0 then
            local pack = types.Actor.inventory(player)
            local gold = pack:countOf('gold_001') >= value and pack:find('gold_001')
            if not (gold and pcall(function() gold:remove(value) end)) then
                print('[mp] barter:buypaid: ' .. data.id .. ' costs ' .. value .. ', the pack holds ' .. pack:countOf('gold_001'))
                return
            end
        end
        pcall(function() (item.count > 1 and item:split(1) or item):moveInto(to) end)
        if data.share then return end -- OT3-1063: the companion share moves no purse
        pcall(function()
            local gold = types.Actor.getBarterGold(m)
            types.Actor.setBarterGold(m, math.max(0, gold + (data.sell and -value or value)))
        end)
    end,
    -- @testhook end
    mpDialogueClosed = function()
        quests.releaseLock('windowclosed')
    end,
    mpLockWindowOpened = function(data)
        if data and data.target then quests.onLockWindowOpened(data.target) end
    end,
    -- The window opened without an activation (ForceGreeting): take the lock after the fact.
    mpDialogueForced = function(data)
        if data and data.target then quests.onDialogueForced(data.target) end
    end,
    -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
    mpTestQuest = function(data) quests.testSetQuestStage(data.id, data.stage) end,
    mpTestGlobal = function(data) quests.testSetGlobal(data.name, data.value) end,
    mpTestBounty = function(data) quests.testSetBounty(data.n) end,
    mpTestTakeOwned = function()
        local player = playerScript()
        if not (player and player.cell) then return end
        local best, bestD = nil, math.huge
        local scanned, errs = 0, nil
        local okScan, errScan = pcall(function()
            -- getAll() with no type: types.Item is a category, not a record type, and asking
            -- for it returned nothing (silently, under the pcall this used to hide in).
            for _, obj in ipairs(player.cell:getAll()) do
                scanned = scanned + 1
                local ok, owned = pcall(function()
                    return types.Item.objectIsInstance(obj) and types.Item.isCarriable(obj) and obj.owner and obj.owner.recordId ~= nil
                end)
                if not ok then errs = owned end
                if ok and owned and obj.contentFile then
                    local d = (obj.position - player.position):length()
                    if d < bestD then best, bestD = obj, d end
                end
            end
        end)
        if not okScan then errs = errScan end
        if not best then
            mp.set('takeOwned', 'none (scanned ' .. scanned .. (errs and (', err: ' .. tostring(errs)) or '') .. ')')
            print('[mp] takeowned: nothing owned here (scanned ' .. scanned .. ')')
            return
        end
        mp.set('takeOwned', string.format('%s of %s at %.0f', tostring(best.recordId), tostring(best.owner.recordId), bestD))
        -- Stand beside it first: theft is judged where the hand is.
        pcall(function() player:teleport(player.cell, best.position + util.vector3(40, 0, 8)) end)
        pcall(function() best:activateBy(player) end)
    end,
    -- takeref (s201, OT3-165): the nearest carriable content item matching the argument,
    -- activated by the player like takeowned. Mirrors takeRef = {id, rec, owned, d} or
    -- {none = <why>} so the scenario can aim the second player at the SAME object.
    mpTestTakeRef = function(data)
        local player = playerScript()
        if not (player and player.cell) then return end
        local arg = tostring(data.arg or '*')
        local wantObj = arg:match('^#(.+)$')
        local best, bestD, bestOwned = nil, math.huge, true
        local okScan, errScan = pcall(function()
            for _, obj in ipairs(player.cell:getAll()) do
                local ok, carry = pcall(function()
                    return obj.contentFile ~= nil and types.Item.objectIsInstance(obj) and types.Item.isCarriable(obj)
                end)
                -- '*' skips loose coins: every character carries gold, so a count proves nothing.
                -- And books (OT3-600): activating one reads it; only its window's Take moves it.
                local isBook = false
                pcall(function() isBook = types.Book.objectIsInstance(obj) end)
                local match = ok and carry and (wantObj and obj.id == wantObj
                    or (not wantObj and ((arg == '*' and not isBook and not tostring(obj.recordId):match('^gold_')) or obj.recordId == arg)))
                if match then
                    local owned = false
                    pcall(function() owned = obj.owner ~= nil and (obj.owner.recordId ~= nil or obj.owner.factionId ~= nil) end)
                    local d = (obj.position - player.position):length()
                    -- '*': an unowned item beats any owned one (a theft is not what is tested).
                    local better
                    if not best then better = true
                    elseif arg == '*' and owned ~= bestOwned then better = not owned
                    else better = d < bestD end
                    if better then best, bestD, bestOwned = obj, d, owned end
                end
            end
        end)
        if not best then
            mp.set('takeRef', json.encode({ none = okScan and 'no match' or tostring(errScan) }))
            print('[mp] takeref: nothing matches ' .. arg)
            return
        end
        -- before: what the player held of it, so the scenario can tell the take landed.
        local before = -1
        pcall(function() before = types.Actor.inventory(player):countOf(best.recordId) end)
        mp.set('takeRef', json.encode({ id = best.id, rec = best.recordId, owned = bestOwned, d = math.floor(bestD), before = before }))
        print(string.format('[mp] takeref: %s (%s) owned=%s at %.0f', tostring(best.recordId), tostring(best.id), tostring(bestOwned), bestD))
        pcall(function() player:teleport(player.cell, best.position + util.vector3(40, 0, 8)) end)
        pcall(function() best:activateBy(player) end)
    end,
    mpTestFaction = function(data) quests.testJoinFaction(data.id, data.rank, data.expel == true) end,
    mpTestDialogue = function(data) quests.testActivateNpc(data.id, data.obj) end,
    -- @testhook end
    -- The player pressed something (player.lua): the rejoin position hold must let go.
    mpPlayerTookControls = function() releaseRestoreHold('controls') end,
    -- OT3-722: a quest script moved the player (player.lua): the hold must not undo it.
    mpPlayerScriptMoved = function(data) releaseHoldForScriptMove(data) end,
    mpCellTold = function(data) quests.cellTold(data.cellKey) end, -- finding 2522
    -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
    mpTestFollow = function(data)
        for _, obj in ipairs(world.activeActors) do
            -- '#<index>': that one placed actor, where a record has several bodies (s2133's three guards).
            local n = obj:isValid() and data.probe and tonumber((obj.id:gsub('^@?0x', '')), 16)
            if obj:isValid() and (obj.recordId == data.id or (n and data.id == string.format('#%d', n % 0x1000000))) then
                if data.probe then
                    pcall(function() obj:sendEvent('mpTestFollowProbe', {}) end)
                    return
                end
                -- The builtin ai.lua handles this on the NPC's own script, exactly like a
                -- dialogue result's AIFollow / AIEscort / AITravel lands.
                local pkg
                if data.travel then
                    pkg = { type = 'Travel', destPosition = util.vector3(data.travel.x, data.travel.y, data.travel.z) }
                elseif data.escort then
                    pkg = { type = 'Escort', target = playerScript(), destPosition = util.vector3(data.escort.x, data.escort.y, data.escort.z), duration = 0 }
                else
                    pkg = { type = 'Follow', target = playerScript() }
                end
                local ok, err = pcall(function() obj:sendEvent('StartAIPackage', pkg) end)
                pcall(function() mp.set('testFollow', ok and ('sent:' .. tostring(obj.id)) or ('failed:' .. tostring(err))) end)
                return
            end
        end
        print('[mp] mpTestFollow: no actor with record ' .. tostring(data.id))
        pcall(function() mp.set('testFollow', 'no-actor') end)
    end,
    -- Marks a topic as locally learned for the DIFF only; see quests.testLearnTopic for why
    -- the engine gives no way to do this for real from a script.
    mpTestLearnTopic = function(data) quests.testLearnTopic(data.id) end,
    mpTestMemberVar = function(data) quests.testSetMemberVar(data.id, data.name, data.value) end,
    -- @testhook end
}

-- The appliers that live in their own modules, merged in this order (a later module wins a
-- shared name, as when these were six loops):
--   M3 objects.lua (MP_ObjectPlace/Delete/Move/Lock, MP_DoorState, MP_Container*,
--      MP_WorldCellState, MP_ObjectSpawnAck)
--   M4 actors.lua (MP_ActorAuthority*, MP_ActorMoveBatch/StatsDynamic/Death, MP_WorldKillCount)
--   M7 world.lua (MP_WorldTime, MP_WorldWeather*, MP_Record*, MP_WorldCellReset,
--      MP_WorldMapExplored, MP_Gui*) and M8 admin.lua
--   M6 quests.lua (MP_JournalEntry/JournalSync, MP_GlobalVarUpdate, MP_MemberVarUpdate,
--      MP_FactionUpdate, MP_CrimeUpdate, MP_DialogueLockResult)
--   M5 combat.lua (MP_CombatHit/SpellHit/Cast/Projectile)
-- INSIDE A FUNCTION ON PURPOSE. This main chunk sits at Lua's 200-local limit, and a top-level
-- `for ... in` holds hidden locals of its own -- one more under Lua 5.4 (the browser engine)
-- than 5.1 -- so one new top-level local made global.lua refuse to load in the browser while
-- the 5.1 test runner passed (Jenkins #263: "too many local variables" at the last loop).
;(function(mods) -- the ; keeps Lua from reading this as a call on the line above
    for _, mod in ipairs(mods) do
        for name, fn in pairs(mod.handlers) do eventHandlers[name] = fn end
    end
end)({ objects, actors, worldmp, admin, quests, combat, require('scripts.mp.cutmenu'), require('scripts.mp.scriptorders'), require('scripts.mp.ghosts'), require('scripts.mp.pickpocket') }) -- OT3-291/OT3-274/OT3-386: required here (no new top-level local)
-- OT3-294 part 4: the peer's downed handlers CHAIN onto whatever a client module put under the
-- same name (PlayerDowned & co. reach humans too); each half guards on mp.isSystem() itself.
;(function(hs)
    for name, fn in pairs(hs) do
        local base = eventHandlers[name]
        eventHandlers[name] = base and function(data) base(data); fn(data) end or fn
    end
end)(av.handlers)
-- puppet.lua -> here: a hit landed on a puppet; forward it to the victim's owner.
eventHandlers.mpCombatHit = combat.onPuppetHit

eventHandlers.mpCombatSpellHit = combat.onPuppetSpellHit
eventHandlers.mpCombatCast = combat.onCast
-- Wrap the op-result applier to expose the outcome to the harness (s31 race assert).
local baseOpResult = eventHandlers.MP_ContainerOpResult
eventHandlers.MP_ContainerOpResult = function(data)
    if data.opId == lastChestOpId then
        mp.set('chestOp', json.encode({ ok = data.ok == true, reason = data.reason }))
    end
    baseOpResult(data)
end

-- Web loading screen: a cell load BLOCKS the emscripten main loop, so the browser cannot
-- composite during it — OpenMW's own loading screen draws frames that never reach the screen
-- and the tab looks frozen. The only thing that works is having the overlay already ON SCREEN
-- before the block, so signal on door activation, which fires BEFORE the teleport.
-- ponytail: teleport doors only — that is the freeze players actually hit (boat -> dock,
-- entering a building). Widen to every cell boundary if the exteriors turn out to stall too.
local cellLoadSeq = 0
local lastCellLoadAt = 0
local lastCellLoadCell = nil
local CELL_LOAD_DEBOUNCE = 2.0
-- How long after a transition an ECHO is still plausible. Comfortably longer than a cell load,
-- and short enough that a player who walks to a second door is not affected.
local CELL_LOAD_ECHO_WINDOW = 10.0

local function currentCellId()
    local p = world.players[1]
    local ok, id = pcall(function() return p and p.cell and p.cell.id or nil end)
    if ok then return id end
    return nil
end

local function signalCellLoad()
    -- ONE SIGNAL PER TRANSITION. A single door raises this more than once -- the overlay
    -- appears, clears as the player arrives, then appears AGAIN over a world that has already
    -- finished loading. That is the double flash players see on every area change.
    --
    -- A TIME-ONLY DEBOUNCE CANNOT CATCH IT, which is why the previous one did not. The window
    -- is measured from when the overlay is SHOWN, and the cell load happens inside it: the load
    -- blocks the emscripten main loop for seconds, so by the time the echo arrives the 2 s
    -- window has long expired and it passes straight through. The guard was structurally unable
    -- to see the event it was written for.
    --
    -- So key on WHERE THE PLAYER IS instead. The legitimate signal fires BEFORE the teleport,
    -- while they still stand in the origin cell; the echo fires after they have arrived, from a
    -- different cell entirely. Same cell means a genuine new journey; different cell inside the
    -- echo window means the journey we already announced.
    local now = core.getRealTime()
    local cur = currentCellId()

    if now - lastCellLoadAt < CELL_LOAD_DEBOUNCE then return end

    if lastCellLoadCell ~= nil and cur ~= nil and cur ~= lastCellLoadCell
        and now - lastCellLoadAt < CELL_LOAD_ECHO_WINDOW then
        -- Absorbed, and the origin is updated to where we actually are. A player who now uses
        -- a second door from THIS cell matches on cell and signals normally, so at most one
        -- overlay is ever swallowed, and only for a door used within seconds of arriving.
        lastCellLoadCell = cur
        return
    end

    lastCellLoadAt = now
    lastCellLoadCell = cur
    cellLoadSeq = cellLoadSeq + 1
    mp.set('cellLoad', tostring(cellLoadSeq))
    -- OT3-278: the load is about to block us: the server protects the body from here until
    -- shortly after the arrival's PlayerCellChange (arrival grace, server/src/core/busy.ts).
    pcall(mp.sendEvent, 'UiBusy', { busy = true, kind = 'loading' })
end
-- OT3-278: guard.hook: this only raises the loading overlay; a throw in it stopped the builtin's
-- handler loop, and the door did not open.
I.Activation.addHandlerForType(types.Door, guard.hook('global.doorCellLoad', function(door, actor)
    if actor ~= world.players[1] then return end
    local ok, isTeleport = pcall(function() return types.Door.isTeleport(door) end)
    if not (ok and isTeleport) then return end
    -- A DOOR YOU CANNOT OPEN LOADS NOTHING. This fires on the ATTEMPT, which is the whole
    -- point — the overlay has to be on screen before the main loop blocks — but a locked door
    -- refuses the activation, so the player got a loading screen for a cell they never
    -- entered and were left standing in front of the same door.
    local lockOk, locked = pcall(function()
        return types.Lockable.objectIsInstance(door) and types.Lockable.isLocked(door)
    end)
    if lockOk and locked then return end
    -- OT3-1063 finding 811: A DOOR IS THE PLAYER'S OWN ACT too. Activate is no movement key, so the
    -- login's hold (restorePositionTick) stood them back in the room they had just left.
    if restoreTarget then releaseRestoreHold('door') end
    signalCellLoad()
end))

-- A SERVER EVENT WITH NO BODY IS AN EMPTY ONE. Every MP_ handler indexes its body, and one that
-- throws takes its whole subsystem down silently (the engine logs it and carries on). OT3-278:
-- and EVERY handler runs guarded (guard.lua): a malformed wire field is logged as
-- "[mp] handler <name> failed" (rate-limited) instead of escaping half-applied. Once, here,
-- after every handler is assigned -- run.lua calls each one with none.
guard.handlers(eventHandlers, { mpBody = true })

-- OT3-278: one sub-tick of onUpdate that throws (a stale object: "Object is not available")
-- must not abort every tick after it in the frame, frame after frame. Each runs guarded; a
-- failure is logged with WHICH tick and a traceback, at most once per tick per 5 s.
-- OT3-1063 (finding 013): a body that was spawned or rebuilt, or one the catch-up reached before
-- it was placed, is given what its player is under as soon as it stands in a cell: the whole set,
-- as a resync (no landing burst; what it carried goes first, so a second replay changes nothing).
-- On the peer (finding 865) as soon as the peer simulates it, each effect with the time it has run.
local function activesReplayTick()
    if next(av.activesReplay) == nil then return end
    local now, system = core.getRealTime(), mp.isSystem()
    if system and now < (av.activesReplayAt or 0) then return end
    av.activesReplayAt = now + 0.25 -- a far body can wait for minutes: not every frame
    for id in pairs(av.activesReplay) do
        local p = puppets[id]
        local okV, valid = pcall(function() return p and p.obj:isValid() end)
        if not (okV and valid) then
            av.activesReplay[id] = nil
        elseif (system and av.simulated(p.obj)) or (not system and p.obj.cell) then
            av.activesReplay[id] = nil
            local add = {}
            for _, sp in pairs(av.observedActives[id] or {}) do
                if system then sp.elapsed = math.max(0, now - sp.from) end
                add[#add + 1] = sp
            end
            if #add > 0 then
                eventHandlers.MP_AvatarActiveSpells({ id = id, add = add, remove = {}, resync = true, replay = true })
                if system then av.effectsSay[id] = {} end
            end
        end
    end
end
-- Finding 2032: which of the simulator's own steps and event handlers its Lua time goes to, beside the
-- engine's "[mp] sim frame" (phasesplit.hpp), once in 598 frames. The clock runs in one frame of 13 only: an event
-- comes for every player in every frame, and 13 never falls in step with what is done once a second (20 frames).
-- Called near the end of a frame: what it turns on is the next one, its events first.
function kit.frameCosts()
    local n = (kit.costFrames or 0) + 1
    if n >= 598 then
        print('[mp] sim lua: ' .. guard.costs(46, 16))
        n = 0
    end
    kit.costFrames = n
    guard.time(n % 13 == 6 and core.getRealTime or nil)
end
local tickStep = guard.step -- logs '[mp] onUpdate tick <name> failed: <msg>', rate-limited

return guard.script({
    engineHandlers = {
        onInit = start,
        onLoad = start,
        onActivate = function(object, actor)
            if net.state == 'Joined' then
                local ok, err = pcall(objects.onActivate, object, actor)
                if not ok then print('[mp] onActivate hook error: ' .. tostring(err)) end
                -- M6: watch the object's MWScript locals across the interaction window.
                local okq, errq = pcall(quests.onActivate, object, actor)
                if not okq then print('[mp] quests.onActivate hook error: ' .. tostring(errq)) end
            end
        end,
        -- OT3-1063 finding 186: a quest stage's one-shot animation (Akulakhan's collapse) put back
        -- at its end on every load of its object, from this character's own journal.
        onObjectActive = function(object)
            local ok, err = pcall(stageanims.onObjectActive, object)
            if not ok then print('[mp] stageanims.onObjectActive hook error: ' .. tostring(err)) end
        end,
        onActorActive = function(actor)
            if net.state == 'Joined' then
                local ok, err = pcall(actors.onActorActive, actor)
                if not ok then print('[mp] onActorActive hook error: ' .. tostring(err)) end
            end
        end,
        onItemActive = function(item)
            if net.state == 'Joined' then
                local ok, err = pcall(objects.onItemActive, item)
                if not ok then print('[mp] onItemActive hook error: ' .. tostring(err)) end
            end
        end,
        -- E5 (MP): an MWScript global was written (worldimp setGlobalInt/Float). Feeds the
        -- same queue the 1 s diff poll uses, so the peer's quest advances go out the frame
        -- they happen.
        -- OT3-72: a script AddItem/RemoveItem on a non-player ref (script=true).
        -- OT3-314: a 6th argument, the running script, from an engine that passes it.
        _onItemTransferred = function(container, recordId, count, added, script, scriptId)
            -- OT3-314: every transaction, not only script ones: objects.lua reads the engine's
            -- own pack adds for harvests and brews (an NPC's engine-made move still returns there).
            if net.state == 'Joined' then
                local ok, err = pcall(objects.onItemTransferred, container, recordId, count, added, script, scriptId)
                if not ok then print('[mp] onItemTransferred hook error: ' .. tostring(err)) end
                if script == true then quests.packByScript(container, added) end -- finding 2667
            end
        end,
        _onGlobalVariableChanged = function(name, value)
            quests.onGlobalWritten(name, value)
        end,
        onUpdate = function()
            if dialPending then
                dialPending = false
                if net.state == 'Offline' or net.state == 'Failed' then net.start() end
            end
            tickStep('net.tick', net.tick)
            tickStep('flushNotices', flushNotices)
            tickStep('tripTick', kit.tripTick) -- OT3-3272: before whatever asks for kit.ordered
            tickStep('bootPackTick', kit.bootPackTick) -- finding 540
            tickStep('restoreTick', restoreTick)
            tickStep('restorePositionTick', function() restorePositionTick(core.getRealTime()) end)
            tickStep('bootRoomTick', kit.bootRoomTick) -- finding 924
            tickStep('bodyTick', kit.bodyTick) -- finding 927
            tickStep('nearTick', kit.nearTick) -- finding 1912
            tickStep('landingTick', kit.landingTick) -- finding 803
            tickStep('bootQuietTick', function() bootQuietTick(core.getRealTime()) end) -- finding 400
            tickStep('puppetTick', puppetTick)
            tickStep('activesReplayTick', activesReplayTick) -- OT3-1063 finding 013
            tickStep('chargenTick', chargenTick)
            tickStep('chargenSealTick', kit.chargenSealTick) -- OT3-724: no opening replay for a finished character
            if net.state == 'Joined' then
                local now = core.getRealTime()
                tickStep('droppedInboundTick', function() droppedInboundTick(now) end)
                tickStep('av.scriptNotesTick', av.scriptNotesTick) -- backlog 213/214/216: what player-gated scripts did here
                local peer = mp.isSystem() -- OT3-2766: these steps are the sim peer's; a browser asked each of them every frame
                if peer then
                    tickStep('av.avatarMurderTick', av.avatarMurderTick) -- OT3-451: before actors.tick (PeerMurder ahead of ActorDeath)
                    tickStep('av.avatarCrimeTick', av.avatarCrimeTick) -- finding 398: PlayerCrime ahead of ActorDeath (OnDeath reads the bounty)
                    tickStep('av.stuckArrowTick', av.stuckArrowTick) -- OT3-1063 finding 294
                end
                tickStep('objects.tick', function() objects.tick(now) end)
                tickStep('actors.tick', function() actors.tick(now) end)
                if now - (av.duelTagsAt or 0) >= 1 then -- finding 976
                    av.duelTagsAt = now
                    tickStep('actors.tagDuelCompanions', function() actors.tagDuelCompanions(av.pvpAble, avatarOwn) end)
                end
                if peer then
                    tickStep('actors.knockoutTick', actors.knockoutTick) -- OT3-451: OnKnockout for the fighters only
                end
                tickStep('quests.tick', function() quests.tick(now) end)
                tickStep('combat.pollLaunches', function() combat.pollLaunches(now) end) -- OT3-517: our shots, for the others' screens
                if peer then
                    tickStep('combat.pollFlashes', combat.pollFlashes) -- OT3-3667: what showed on a body here, for the pages
                    tickStep('av.heldStrikeTick', function() av.heldStrikeTick(combat.onHeldStrike) end) -- finding 532: a weapon's enchantment goes where its blow went
                end
                tickStep('combat.tickHeldSpells', function() combat.tickHeldSpells(now) end) -- finding 530: a fork's first spell lands on the copy
                if peer then
                    tickStep('combat.tickStoryFights', function() combat.tickStoryFights(now) end) -- OT3-787: a story script's SetFight forks (peer only)
                end
                tickStep('av.peerRulesTick', av.peerRulesTick) -- the simulator away: this page rules our own body
                tickStep('worldmp.tick', function() worldmp.tick(now) end)
                -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
                tickStep('mirrorDoor', function() mirrorDoor(now) end)
                -- @testhook end
                tickStep('retry.tick', function() retry.tick(now) end) -- a teleport that threw last frame lands now; a refused remove too (480)
                if peer then
                    tickStep('av.avatarStreamTick', function() av.avatarStreamTick(now) end) -- Phase 3: peer streams authoritative avatar poses
                end
                -- Re-pushed on a cadence, not only on change: the veto FAILS OPEN (an empty
                -- avatar set vetoes nothing), so a single dropped event would silently permit
                -- player-vs-player damage on a pvp-off world until the next spawn.
                if av.pushAvatarPolicyQueued or now - av.pushAvatarPolicyAt >= av.AVATAR_POLICY_EVERY then
                    av.pushAvatarPolicyQueued = false
                    av.pushAvatarPolicyAt = now
                    tickStep('av.pushAvatarPolicy', av.pushAvatarPolicy)
                end
                if peer then
                    tickStep('av.avatarStatsTick', function() av.avatarStatsTick(now) end) -- Phase 4A: peer reports avatar bars to the server
                    tickStep('av.avatarItemStatesTick', function() av.avatarItemStatesTick(now) end) -- Phase 4D: peer reports avatar wear/charge/soul
                    tickStep('av.avatarArrestTick', av.avatarArrestTick) -- a guard reached a wanted avatar: tell its owner
                    tickStep('av.downedTick', function() av.downedTick(now) end) -- OT3-294: downed corpses, revive protection, the safety net
                    tickStep('av.avatarEffectsTick', function() av.avatarEffectsTick(now) end) -- disease, paralysis: what the world did to the avatar
                end
                tickStep('av.avatarDocTick', av.avatarDocTick) -- one doc apply per avatar per frame (backlog 507)
            end
            tickStep('selfStatesTick', selfStatesTick) -- a restore's item states, once its grant has landed
            if mp.isSystem() then kit.frameCosts() end
            -- LAST: every event handler and onUpdate of this frame has run; the adds they
            -- queued land in applyDelayedActions right after (luamanagerimp.cpp).
            tickStep('reconcile.nextFrame', reconcile.nextFrame)
        end,
    },
    eventHandlers = eventHandlers,
})
