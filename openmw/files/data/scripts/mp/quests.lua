-- M6 quest-layer hub (GLOBAL context; wired from scripts/mp/global.lua).
-- See server/PROTOCOL.md §M6. Families: shared journal, MWScript globals, per-object
-- MWScript locals, factions, crime, and the one-at-a-time dialogue lock.
--
-- Why GLOBAL and not player: every writable end of this layer is global-gated in 0.52 —
--   types.Player.setCrimeLevel  -> "Only global scripts can change crime level"
--                                  (mwlua/types/player.cpp:429)
--   world.mwscript.*            -> openmw.world is a global-only package
--                                  (mwlua/worldbindings.cpp:164)
-- The one PLAYER-only piece is the `onQuestUpdate(questId, stage)` engine handler, which
-- lives in scripts/mp/player.lua and forwards here as `mpQuestUpdate`. Keeping the state
-- in one context means one echo guard instead of two.
--
-- ECHO GUARD (PROTOCOL.md §M6: "applying a received update MUST NOT re-broadcast it"):
-- every family keeps a diff cache that is written BEFORE the local apply, so the engine
-- signal the apply produces (a journal update, a changed global) matches the cache and is
-- swallowed. `applying` additionally covers the same-frame window.
local core = require('openmw.core')
local types = require('openmw.types')
local world = require('openmw.world')
local mp = require('openmw.mp')
local I = require('openmw.interfaces')

local json = require('scripts.mp.json')
local shared = require('scripts.mp.shared')
local guard = require('scripts.mp.guard') -- OT3-278
local l10n = require('scripts.mp.l10n') -- OT3-721
local scriptClasses = require('scripts.mp.scriptclasses')
-- OT3-278: one-shot progress (journal, story globals, factions, crime, topics, NPC locals) is
-- held until the server acknowledges it and replayed after a reconnect.
local outbox = require('scripts.mp.outbox')
local variants = require('scripts.mp.variants') -- OT3-552: a fork's body is addressed as its original

local quests = {}

-- OT3-95: hand the engine the script-class table (mwmp/puppets.hpp ScriptClass) before any
-- script runs. Nil-guarded: an engine baked before the binding runs everything, as before.
-- OT3-282: the checked-in table (empty) is only the fallback; the server replaces it at join
-- with the one built from the game data (MP_ScriptClasses below).
-- OT3-285: worldScripts mirrors the table's world ids, so a client never reports one as its own.
local worldScripts = {}
-- OT3-153: the client-class ids, so this client keeps its own scripts' locals filed
-- (armOwnCellWatches). With the class table off the server names some anyway (OwnScripts).
local clientScripts = {}
local namedOwnScripts = {}
local ownWalk = {} -- OT3-2781: what armOwnCellWatches found in our cell; empty = look again
local function isOwnScript(rid)
    if type(rid) ~= 'string' then return false end
    local id = string.lower(rid)
    return clientScripts[id] == true or namedOwnScripts[id] == true
end
local function applyScriptClasses(classes)
    worldScripts = {}
    clientScripts, ownWalk, quests.near = {}, {}, nil
    for _, id in ipairs(type(classes.world) == 'table' and classes.world or {}) do
        if type(id) == 'string' then worldScripts[string.lower(id)] = true end
    end
    for _, id in ipairs(type(classes.client) == 'table' and classes.client or {}) do
        if type(id) == 'string' then clientScripts[string.lower(id)] = true end
    end
    if mp.setScriptClasses then
        local ok, err = pcall(mp.setScriptClasses, classes)
        if not ok then print('[mp] setScriptClasses failed: ' .. tostring(err)) end
    end
    -- OT3-290: the world scripts that read OnActivate (after setScriptClasses, which clears
    -- them). Only their objects' activations go to the peer; absent = forward every world script.
    if type(classes.worldOnActivate) == 'table' and #classes.worldOnActivate > 0 and mp.setScriptsUsingOnActivate then
        local ok, err = pcall(mp.setScriptsUsingOnActivate, classes.worldOnActivate)
        if not ok then print('[mp] setScriptsUsingOnActivate failed: ' .. tostring(err)) end
    end
    -- OT3-607: the scripts that gate their own object on the journal (sim peer only; after
    -- setScriptClasses, which clears them). The peer's copy of such a script no longer Enables /
    -- Disables its object: that ref's presence is each character's, kept by the server.
    if type(classes.selfGates) == 'table' and #classes.selfGates > 0 and mp.isSystem() and mp.setScriptsGatingSelf then
        local ok, err = pcall(mp.setScriptsGatingSelf, classes.selfGates)
        if not ok then print('[mp] setScriptsGatingSelf failed: ' .. tostring(err)) end
    end
    -- OT3-665: the "script|target" pairs whose explicit "target"->Enable / Disable the peer skips
    -- (a quest script toggling ANOTHER phase ref by name on its dummy journal). Sim peer only.
    if type(classes.refGates) == 'table' and #classes.refGates > 0 and mp.isSystem() and mp.setScriptsGatingRefs then
        local ok, err = pcall(mp.setScriptsGatingRefs, classes.refGates)
        if not ok then print('[mp] setScriptsGatingRefs failed: ' .. tostring(err)) end
    end
end
applyScriptClasses(scriptClasses)

-- injected by global.lua at init: {playerFn, ownCellKeyFn, ownIdFn, noticeFn,
--                                  rosterNameFn, isMpPuppetFn}
local deps = nil

-- Wire address of an NPC: its content ref, or the net id of a runtime actor the holder named
-- (a quest NPC placed by a script). Nil for a body nobody else can resolve.
local function npcAddr(obj)
    local netId = deps.netIdOf and deps.netIdOf(obj)
    if netId then return { net = netId } end
    if obj.contentFile then return { ref = obj } end
    return nil
end

-- OT3-552: THE ADDRESS OF AN ACTIVATION NOTE's OBJECT. The engine notes it by RefNum, and a
-- runtime object's RefNum (a quest NPC or chest placed by a script, a peer's fork body) is a
-- DYNAMIC index this engine alone gave out: sent raw it passed the server's ref check as
-- "c:<n>:-1" and the receiver resolved its own object number n -- the peer fed some other
-- object's OnActivate, a client ran a stranger's default action, or nothing at all. Net id first
-- (npcAddr), a content ref as before, a fork's body as the original every client's copy shares;
-- anything else stays here.
local function noteAddr(obj)
    if obj == nil then return nil end
    local ok, a = pcall(npcAddr, obj)
    if ok and a then return a end
    local orig = variants.originalOf(obj)
    if orig then return { ref = orig } end
    return nil
end
quests._noteAddr = noteAddr -- test handle

-- s717 (d28601ee, diag/s717.md): THE ADDRESS A CONVERSATION LOCK NAMES. npcAddr, or a fork's /
-- variant's body as its original (noteAddr's rule): a runtime copy of an NPC with neither a net id
-- nor a content file used to pass onNpcActivate unarbitrated, so its dialogue window opened with no
-- lock and every result of that conversation was dropped as "without the conversation".
local function lockAddr(obj)
    local ok, a = pcall(npcAddr, obj)
    if ok and a then return a end
    local okO, orig = pcall(variants.originalOf, obj)
    if okO and orig then return { ref = orig } end
    return nil
end
quests._lockAddr = lockAddr -- test handle
local locklessSaid = {} -- obj.id -> true: said once that it was let through without a lock


local MEMBER_WATCH_SECONDS = 6 -- MemberVarUpdate piggybacks on an interaction window
-- Finding 173: an activation's watch stays open while the script keeps moving (each change
-- re-arms the 6 s), up to this long after the activation. cavein_script counts 5 s down after the
-- answer and ends at state 4; the plain 6 s window filed state 2 and a relog set the charge off again.
local MEMBER_WATCH_MAX = 60
local MEMBER_POLL = 0.25
local MIRROR_INTERVAL = 0.5
local MAX_GLOBALS_PER_TICK = 24 -- stay well inside the server's 60 msg/s bucket

-- M7 owns the clock: these are excluded client-side too (the server drops them anyway,
-- quests.ts TIME_GLOBALS).
local TIME_GLOBALS = {
    gamehour = true, day = true, month = true, year = true, dayspassed = true,
}
-- OT3-528: this engine's own dice, never anyone's state. Morrowind.esm's always-running `Main`
-- sets Random100 to a fresh roll EVERY frame outside menus, so it changed at every 1 s diff:
-- a GlobalVarUpdate per second through the one-shot outbox, which therefore never drained (the
-- next roll was always in flight before the last one's Ack), and a doc write per second on the
-- server. Never sent, never applied (the server drops it too: quests.ts CLIENT_GLOBALS).
local LOCAL_GLOBALS = { random100 = true }
local function notShared(name)
    local l = string.lower(name)
    return TIME_GLOBALS[l] == true or LOCAL_GLOBALS[l] == true
end
-- Finding 2024: the names of the variables in lower case, once each and not three times a second for each. false: not shared.
quests.globalKey = setmetatable({}, { __index = function(t, name)
    t[name] = not notShared(name) and string.lower(name)
    return t[name]
end })

-- --- state -------------------------------------------------------------------------------

local applying = false -- same-frame guard around a network apply

local journal = {} -- questId -> index (diff cache AND echo guard)
-- questId -> { [index] = true } for every stage a network apply pushed into the engine. The
-- engine queues one onQuestUpdate per addEntry/setIndex a frame later, so a JournalSync
-- replaying a 3-stage log arrives as three echoes that `journal` (a single slot, already at
-- the last stage) would read as local regressions and send back (backlog 335).
local applied = {}
local APPLIED_ECHO_S = 5 -- how long an applied stage's onQuestUpdate counts as its echo
local journalSent = 0 -- JournalEntry broadcasts WE originated (echo-guard evidence)
local journalSynced = false -- MP_JournalSync consumed?
local pendingJournal = {} -- questId -> index observed locally before the sync landed
local pendingApply = {} -- inbound {q,i,stamp} that arrived before the player object existed, in order
-- A REJOIN IS NOT A NEW JOURNAL (OT3-454). A connection that died silently stays "Joined" for
-- up to the keepalive timeout, and a JournalEntry sent in that window is lost: no ack, no
-- resend. The rejoin's JournalSync then carried the server's older stage as authoritative and
-- walked the engine back, and the engine never reports that stage again. What this engine had
-- when the session ended is kept across reset() (`carry`); a sync of the SAME journal (the
-- server's epoch: character + journal revision, changed by a moderator's edit or a restore)
-- never moves a stage below it, and the stages and topics the server lacks are sent again.
-- An engine never outlives its world or character (both reload the page), so `carry` is only
-- ever this character's.
-- Finding 559: AN ENTRY BELOW THE QUEST'S STAGE. The engine reports a write only when it raises the
-- stage; one that does not still puts its text in the journal (and may finish the quest). So the
-- journal's own list is read too: what is in it and was neither reported nor applied is told to the
-- server. Kept across reset(): the engine's journal is this page's, and this character's (see above).
local written = {} -- "quest:stage" (lowercased) -> true: reported by the engine, applied, or told
local entriesSeen = 0 -- how many of the journal's entries were looked at
local entriesDue = {} -- found last beat: the engine's own report comes a frame after the text
local function writtenKey(questId, stage) return string.lower(questId) .. ':' .. guard.int(stage) end
local carry = nil -- { journal = questId -> stage, topics = set, epoch = string } from the last session
local syncEpoch = nil -- the epoch of the JournalSync this session applied
local baselineTopics = nil -- the engine's topics at its first snapshot: never reported, never resent

-- OT3-800: every table below is keyed by the LOWERCASED name. The engine's names are
-- case-insensitive and it reports them in two spellings: the store's pairs and every mwscript
-- write (the compiler lowercases) say "rent_vos_varo", a Lua-side write by name or a network
-- apply says the name as given ("Rent_Vos_Varo"). Keyed as reported, one global was two cache
-- entries: a scripted write moved only the lowercase one, the mirror published both, and the
-- stale spelling read as the value (s862/s863: the engine at 0 and 3, the page still at -7).
local globals = {} -- lowercased name -> last seen value
local globalSeq = {} -- lowercased name -> last sequence WE stamped
local globalName = {} -- lowercased name -> a spelling the engine accepted (store lookups)
local globalsSeeded = false
-- FIFO queue of globals waiting to be sent, plus a membership set so a variable that changes
-- again while queued keeps its ORIGINAL place rather than going to the back forever.
--
-- Without this the send order was pairs(store), which Lua explicitly does not define, capped at
-- MAX_GLOBALS_PER_TICK. Above that many churning globals -- and Morrowind has scripts that set
-- values every other frame -- WHICH ones got through was arbitrary each tick, so a quest global
-- could sit unsent indefinitely behind them while the log showed a healthy, rate-limited sync.
-- TES3MP hit the same class and solved it with a whitelist; a queue fixes the fairness without
-- needing to enumerate every global in the game.
local globalQueue = {} -- array of names, oldest first
local globalQueued = {} -- name -> true while it is in globalQueue

local factions = {} -- factionId -> fingerprint string
local factionsSeeded = false
local bounty = nil -- last seen crime level
local nextCrimeAt = 0 -- finding 1440
local serverBounty = nil -- crime-law F7: the server total we know of: the last it said, or our last claim (finding 560); sent as `base`
local peerLevel = {} -- peer only: last level per avatar id (or 'shared'), backlog 140

-- THE AVATAR'S BOUNTY IS THE SERVER'S NEWEST WORD (OT3-278), peer only. Two messages carry it:
-- AvatarState (the server's live figure when it built the doc) and CrimeUpdate (a crime, a fine
-- paid, a jail term). MP_AvatarState is applied a frame later by avatarDocTick, so a doc that
-- arrived BEFORE a CrimeUpdate was written AFTER it: a paid fine came back, or a crime the
-- guards should hunt was forgotten until the next change. Each statement is kept here in
-- arrival order and applyAvatarDoc writes the newest, never the doc's own copy.
local avatarBounty = { byId = {}, shared = nil, n = 0 }
function quests.noteAvatarBounty(id, level)
    level = tonumber(level)
    if level == nil then return end
    avatarBounty.n = avatarBounty.n + 1
    local st = { level = level, n = avatarBounty.n }
    if id == nil then avatarBounty.shared = st else avatarBounty.byId[id] = st end
end
function quests.avatarBountyFor(id, fallback)
    local own, sh = avatarBounty.byId[id], avatarBounty.shared
    local best = own
    if sh and (not best or sh.n > best.n) then best = sh end
    if best then return best.level end
    return fallback or 0
end
function quests.forgetAvatarBounty(id) avatarBounty.byId[id] = nil end

local memberWatch = {} -- obj.id -> {obj=, script=, last={name->value}, nextPoll=, until_=}
local memberApplied = {} -- "<recordId>.<var>" -> value (inbound MemberVarUpdate mirror)
-- OT3-153: obj.id -> {name->value} the server holds for a CLIENT-class script's object, as this
-- session last sent or applied it. Kept past the watch (its baseline when the cell is entered
-- again). ownReplayed: obj.id -> {name} whose cell-state replay this session already applied once.
local ownKnown = {}
local ownReplayed = {}
local ownStage = {} -- finding 1282: lower-case quest -> the last stage THIS engine's own dialogue or script wrote
local cellStateAt = {} -- finding 1280: lower-case cell key -> when this session applied the server's state for it
-- Finding 130 (OT3-1594): member-writes.json rows from the server (MP_MemberWrites): a client-class
-- script on a ref in `from` sets `vars` of `ref` in `cellKey`. While we stand in `from`, each target
-- is watched and its changes filed under ITS cell (armCrossWatches). crossSent[obj.id][name]: a
-- value this session wrote there; the engine's copy is then newer than anything the server can
-- replay (a cell entry's state, the login restore), so such a replay is skipped.
local crossRows = {}
local crossSent = {}

-- Dialogue lock (PROTOCOL.md §M6 DialogueLock/DialogueLockResult).
local lockPending = nil -- GameObject we asked for and have not heard back about
local lockHeld = nil -- GameObject we currently hold the conversation on
local lockAllowOnce = nil -- obj.id whose next activation must pass through unblocked
local lockForced = false -- the window is already open (ForceGreeting): no activateBy on grant
-- Real time of a grant whose window has not opened yet (1.7.1). The grant re-runs the
-- activation; if no Dialogue (or pickpocket Container) opens -- the NPC turned hostile, the
-- engine refused, the activation was eaten -- nothing ever released the lock and the NPC
-- read "talking to <you>" for everyone until you left the cell.
-- OT3-155: WALL TIME ALONE IS NOT ENOUGH. The window opens a few frames after the grant (the
-- re-run activation, then the player script's UiModeChanged -> mpLockWindowOpened event); at
-- 1-2 fps (a loaded box, a low-end device) or after one long stall, a 1 s wall-clock timeout
-- fired on the very next frame and let go of a conversation that was opening (s200: Fargoth,
-- a real talker, granted and released as 'noopen' with the window on its way). Release only
-- once BOTH a few frames have rendered since the grant AND a longer wall-time floor passed.
local lockGrantedAt = nil
local lockGrantFrames = 0 -- quests.tick frames since the grant
local LOCK_OPEN_TIMEOUT = 3.0
local LOCK_OPEN_MIN_FRAMES = 5
local lastLockMirror = nil

local nextDiffAt = 0
local storedSince = nil -- finding 1157: the seq the last JournalSync already includes
local away = nil -- finding 1158: { globals, scripts } of this page's last session, for the rejoin's syncs
local stageWritten = false -- finding 1156: this engine wrote a stage: the next tick says all its line did
local lastMirror = 0
local scriptedCache = {} -- recordId -> first MWScript local name (mirror; slow refresh)
local scriptedAt = 0
local SCRIPTED_SCAN_INTERVAL = 5

-- --- helpers -----------------------------------------------------------------------------

local function playerObj()
    return deps.playerFn()
end

-- Server-side arbitration works on integers; LSER numbers are doubles.
local function asInt(v)
    if type(v) ~= 'number' then return nil end
    return math.floor(v + (v >= 0 and 0.5 or -0.5))
end

local function notice(text)
    if deps.noticeFn then deps.noticeFn(text) end
end

-- The server's cell key for a cell: "x,y" for an exterior, the lowercased name otherwise.
local function cellKeyOf(cell)
    if not cell then return deps.ownCellKeyFn and deps.ownCellKeyFn() or nil end
    return shared.cellKeyOf(cell)
end

-- ================================================================== journal

-- `stamp` (optional, from JournalSync's journalLog): {d=dayspassed, m=month, dm=day of
-- month} the entry was earned on. With mp.addJournalEntryAt the engine keeps that date;
-- without it (older engine) the entry lands dated today, as before (backlog 257).
-- `regress` (1.7.1): the server says this is an AUTHORISED move down (an owner's or the
-- peer's restart, JournalSync's authoritative map). Anything else only ever raises the stage:
-- a relayed entry from a lagging engine, or a log line replayed under a later stage, used to
-- set quest.stage unconditionally and walk the quest backwards.
local function applyJournalEntry(questId, index, stamp, regress)
    -- Cache FIRST: the engine's onQuestUpdate for this apply arrives a frame later and is
    -- recognised as our own echo by value. Caching before the player-object check matters:
    -- JournalSync can land before world.players[1] exists, and an unseeded cache would make
    -- the first local quest signal look like a fresh local change.
    local cached = journal[questId]
    journal[questId] = (regress or cached == nil) and index or math.max(cached, index)
    -- Kept through a network regression: JournalSync's map lands after its log, and the log's
    -- later stages still echo a frame later. Entries expire (APPLIED_ECHO_S) instead.
    applied[questId] = applied[questId] or {}
    applied[questId][index] = core.getRealTime()
    written[writtenKey(questId, index)] = true
    local player = playerObj()
    if not player then
        pendingApply[#pendingApply + 1] = { q = questId, i = index, stamp = stamp, regress = regress } -- retried from tick()
        return false
    end
    local all = types.Player.quests(player)
    local quest = all[questId]
    if not quest then
        -- Not a Journal-type dialogue record in OUR content (mwlua/types/player.cpp:299).
        -- Reported, never swallowed: on mismatched content this is the real failure.
        print('[mp] journal: no quest record "' .. tostring(questId) .. '" in this content')
        return false
    end
    local okHave, have = pcall(function() return quest.stage end)
    local target = index
    if not regress and okHave and type(have) == 'number' and have > index then target = have end
    journal[questId] = target
    applying = true
    -- addJournalEntry writes the REAL entry text from the content records; quest.stage alone
    -- only moves the index (mwdialogue/quest.cpp:52 — "The index must be set even if no
    -- related journal entry was found"). MP boots as a fresh game and never loads a save, so
    -- the engine journal starts EMPTY every session and is rebuilt from JournalSync: with
    -- index-only, every player's journal read blank after a relog while their quests still
    -- gated correctly. Repeats are safe — Topic::addEntry dedupes by info id.
    -- OT3-1063 (finding 011): `stamp.n`, the speaker the entry was written by (the server's log
    -- keeps it), rebuilds the text as their dialogue wrote it: "I showed %Name my Wizard's Staff."
    -- named the PLAYER after every relog. A live relay (no stamp) carries it as `stamp = { n = }`
    -- too, dated today (d = -1).
    local ok = pcall(function()
        local named = stamp and type(stamp.n) == 'string' and stamp.n ~= '' and stamp.n or nil
        if stamp and stamp.d then
            mp.addJournalEntryAt(questId, index, stamp.d, stamp.m, stamp.dm, named or '', stamp.quiet == true)
        elseif named and mp.addJournalEntryAt then
            mp.addJournalEntryAt(questId, index, -1, 0, 0, named)
        else
            quest:addJournalEntry(index)
        end
    end)
    if not ok then
        -- No info record at this exact stage (common: the server stores the current index,
        -- not every stage passed through). The index still has to land.
        print('[mp] journal: no entry text for "' .. tostring(questId) .. '" @' .. tostring(index))
    end
    -- PROTECTED, AND `applying` RESET WHATEVER HAPPENS. This assignment used to sit outside any
    -- pcall between `applying = true` and `applying = false`, so one throw here left the flag
    -- stuck true for the rest of the session -- and onQuestUpdate early-returns on `applying`,
    -- which means the client would silently stop reporting ANY local quest progress from that
    -- moment on. No error, no recovery, and the player's quests simply stop travelling.
    -- belt and braces: never assume addEntry left the index where we want it.
    -- max(local, index) unless authorised: addEntry may have moved the index to `index`.
    local okStage, stageErr = pcall(function() quest.stage = target end)
    applying = false
    if not okStage then
        print('[mp] journal: could not set stage for "' .. tostring(questId) .. '" @'
            .. tostring(target) .. ': ' .. tostring(stageErr))
        return false
    end
    return true
end

-- OT3-283: `by` (a player id) travels only from the sim peer and only when known; a human's
-- engine is itself the causer of what its scripts do, and the server says so.
local function causerArg(by)
    if not mp.isSystem() then return nil end
    by = tonumber(by)
    if by == nil or by <= 0 then return nil end
    return math.floor(by)
end
quests.causerArg = causerArg
-- name -> the causing player of the last hooked write to that global (peer only).
local globalCauser = {}

-- From player.lua's onQuestUpdate engine handler (PLAYER context) via mpQuestUpdate.
function quests.onQuestUpdate(questId, stage, by)
    stage = asInt(stage)
    if type(questId) ~= 'string' or stage == nil then return end
    written[writtenKey(questId, stage)] = true -- finding 559
    if applying then return end
    if journal[questId] == stage then return end -- echo of an applied entry
    -- Echo of a replayed log stage -- but only for a moment (1.7.1). The engine reports an
    -- apply a frame later; held for the whole session, the set swallowed a REAL restart to
    -- any stage the log had ever replayed, and the quest's later steps with it.
    local at = applied[questId] and applied[questId][stage]
    if at and core.getRealTime() - at <= APPLIED_ECHO_S then return end
    -- The local player moved this quest DOWN (a restart): its old echo set is stale.
    if journal[questId] ~= nil and stage < journal[questId] then applied[questId] = nil end
    ownStage[string.lower(questId)] = stage -- finding 1282
    journal[questId] = stage
    if not journalSynced then
        -- Broadcasting before the join-time sync would race the server's stored state.
        pendingJournal[questId] = stage
        return
    end
    journalSent = journalSent + 1
    -- OT3-283: on the peer, the player whose activation / started script / kill ran the
    -- script that wrote this entry (the server credits that character alone).
    -- OT3-1063 (finding 011): and the speaker whose dialogue wrote it, kept in the server's log
    -- so the relog's rebuild names them (%Name), not the player.
    outbox.send('JournalEntry', { questId = questId, index = stage, by = causerArg(by), actor = quests.entrySpeaker(questId, stage) })
    -- Finding 1156: A STAGE NEVER TRAVELS ALONE. The line that wrote it also starts scripts, sets story
    -- globals, joins factions and adds topics, and is not offered again once the stage is stored. Those went
    -- out at their own polls (1 s; the script list 5 s): a page closed or reloaded in between kept the
    -- stage and lost the rest for good (the stronghold's builder, the sleepers' dreams, Raven Rock's clock).
    if not mp.isSystem() then stageWritten = true end
end

-- OT3-1063 (finding 011): the speaker of this stage's journal entry on this engine (the engine
-- adds the entry before onQuestUpdate reports the stage), or nil: a script's entry, a stage set
-- without an entry (SetJournalIndex), an older engine without the field. The entry is matched by
-- the stage's INFO id, so another stage's speaker is never taken. Pure but for the engine reads
-- it is handed (journal entries, the quest's infos), so the Lua runner drives it with stubs.
function quests.speakerOf(entries, infos, stage)
    local infoId
    for _, info in ipairs(infos or {}) do
        if info.questStage == stage then infoId = info.id; break end
    end
    if not infoId then return nil end
    for i = #entries, math.max(1, #entries - 32), -1 do
        local e = entries[i]
        if e and e.id == infoId then
            local n = e.actorName
            return (type(n) == 'string' and n ~= '') and n or nil
        end
    end
    return nil
end
function quests.entrySpeaker(questId, stage)
    local player = playerObj()
    if not player then return nil end
    local ok, name = pcall(function()
        local rec = core.dialogue.journal.records[questId]
        return quests.speakerOf(types.Player.journal(player).journalTextEntries, rec and rec.infos, stage)
    end)
    return ok and name or nil
end

-- Finding 559: once a beat, the entries the journal gained that nobody reported (see `written`).
local function tellWrittenEntries()
    if not journalSynced or mp.isSystem() then return end
    local player = playerObj()
    if not player then return end
    for _, d in ipairs(entriesDue) do
        local key = writtenKey(d.questId, d.index)
        if not written[key] then
            outbox.send('JournalWritten', d)
            written[key] = true
        end
    end
    entriesDue = {}
    local entries = types.Player.journal(player).journalTextEntries
    local n = #entries
    if n < entriesSeen then entriesSeen = 0 end -- another journal: `written` still knows ours
    for i = entriesSeen + 1, n do
        local e = entries[i]
        local rec = core.dialogue.journal.records[e.questId]
        for _, info in ipairs(rec and rec.infos or {}) do
            local stage = info.id == e.id and asInt(info.questStage)
            if stage then
                if not written[writtenKey(e.questId, stage)] then
                    local who = e.actorName
                    entriesDue[#entriesDue + 1] = { questId = e.questId, index = stage, actor = type(who) == 'string' and who ~= '' and who or nil }
                end
                break
            end
        end
    end
    entriesSeen = n
end

-- ================================================================== mwscript globals

local function globalStore()
    return world.mwscript.getGlobalVariables()
end

local function diffGlobals()
    local store = globalStore()
    -- 1. Notice every change and ENQUEUE it. Detection is not rate limited; only sending is,
    --    so a change can never be missed just because the tick's budget was already spent.
    for engineName, value in pairs(store) do
        local name = quests.globalKey[engineName]
        if name then
            globalName[name] = globalName[name] or engineName
            if globals[name] ~= value then
                globals[name] = value
                if globalsSeeded and not globalQueued[name] then
                    globalQueued[name] = true
                    globalQueue[#globalQueue + 1] = name
                end
            end
        end
    end
    globalsSeeded = true

    -- 2. Drain the FRONT of the queue. Oldest waiting first, so nothing starves however many
    --    other globals are churning. The value sent is the CURRENT one, not the one that was
    --    current when it was queued -- the receiver wants where the variable ended up.
    local sent = 0
    while sent < MAX_GLOBALS_PER_TICK and #globalQueue > 0 do
        local name = table.remove(globalQueue, 1)
        globalQueued[name] = nil
        local value = store[globalName[name] or name]
        if value ~= nil then
            local seq = (globalSeq[name] or 0) + 1
            globalSeq[name] = seq
            outbox.send('GlobalVarUpdate', { name = name, value = value, seq = seq, by = globalCauser[name] })
            globalCauser[name] = nil
            sent = sent + 1
        end
    end
    if #globalQueue > 0 then mp.set('globalBacklog', tostring(#globalQueue)) end
end

-- E5 (MP): the engine now REPORTS MWScript global writes (_onGlobalVariableChanged in
-- global.lua -> here), so a quest advanced by mwscript on the sim peer reaches the network
-- the same frame instead of on the next 1 s diff poll. The poll stays as the safety net —
-- it also covers anything the hook's exclusions skip — and the queue/echo machinery is
-- shared, so a pushed change cannot double-send.
function quests.onGlobalWritten(name, value)
    if type(name) ~= 'string' or notShared(name) then return end
    local engineName = name
    name = string.lower(name) -- OT3-800
    globalName[name] = globalName[name] or engineName
    if globals[name] == value then return end -- echo of our own apply, or no real change
    globals[name] = value
    -- Finding 987: a transformation is as much a one-off as a stage, and Vampire_<Clan>_PC writes none.
    if (name == 'pcvampire' or name == 'pcwerewolf') and globalsSeeded and not mp.isSystem() then stageWritten = true end
    -- OT3-283: the hook fires INSIDE the writing script's run, so its causer is current now.
    if mp.isSystem() and mp.currentCauser then
        local okBy, by = pcall(mp.currentCauser)
        globalCauser[name] = (okBy and causerArg(by)) or nil
    end
    if globalsSeeded and not globalQueued[name] then
        globalQueued[name] = true
        globalQueue[#globalQueue + 1] = name
    end
end

-- ================================================================== factions / crime

local function factionFingerprint(rank, reputation, expelled)
    return string.format('%d|%d|%s', rank, reputation, tostring(expelled))
end

-- Finding 1385: the faction credits of a friend's steps this page has (`add.k`), and by faction the last of them, which our own
-- reports name (`had`): after a reload the numbers of such a report are known to have them in. Kept over a reconnect.
local giftsHad, giftsOf = {}, {}
local function hadGift(id, k)
    if giftsHad[k] then return end
    giftsHad[k] = true
    local list = giftsOf[id] or {}
    list[#list + 1] = k
    if #list > 8 then table.remove(list, 1) end
    giftsOf[id] = list
end

local function sayFaction(id, rank, reputation, expelled)
    local had
    for _, k in ipairs(giftsOf[id] or {}) do had = had or {}; had[#had + 1] = k end
    outbox.send('FactionUpdate', { factionId = id, rank = rank, reputation = reputation, expelled = expelled, had = had })
end

local function diffFactions()
    local player = playerObj()
    if not player then return end
    for _, rec in ipairs(core.factions.records) do
        local id = rec.id
        -- getFactionRank returns a 1-BASED rank and 0 when not a member
        -- (mwlua/types/npc.cpp:311). The wire carries that same 1-based number, so
        -- setFactionRank on the receiver is symmetric.
        local rank = types.NPC.getFactionRank(player, id) or 0
        -- Finding 1160: and what a faction not joined yet thinks of us (ModPCFacRep from a quest for one of its
        -- people): the engine keeps it for the day we join, so rank 0 travels when there is any, and when it is gone.
        local reputation = types.NPC.getFactionReputation(player, id) or 0
        if rank > 0 or reputation ~= 0 or factions[id] then
            local expelled = types.NPC.isExpelled(player, id) == true
            local fp = factionFingerprint(rank, reputation, expelled)
            if factions[id] ~= fp then
                factions[id] = fp
                if factionsSeeded then sayFaction(id, rank, reputation, expelled) end
            end
        end
    end
    factionsSeeded = true
end

-- OT3-510: "THIEF!" OUT LOUD. A witness saw our theft or pickpocket (the engine's 'theftseen'
-- script note from commitCrime, avatars.lua; not the witness's voice line: say() skips an NPC
-- already speaking, and in a browser whose audio never started every NPC that ever spoke stays
-- "speaking"); the raise that crime made is tagged with its kind, and the server has the peer's
-- copy of a witness shout it for everyone else near. The note and the raise land in either
-- order (the raise is polled once a second), so whichever comes second does it:
-- a raise sent untagged is re-sent at the same figure with the tag (base = that figure, so the
-- server reads no change). The server shouts once per raise and only with one behind it.
local THIEF_TAG_S = 2
local thiefHeardAt = nil -- a witnessed theft not yet matched with a raise
local thiefKind = 'theft' -- ...and its kind: 'theft' | 'pickpocket' | 'trespass' (finding 2661)
local lastRaise = nil -- { at, level, tagged }: the newest raise we sent

local function diffCrime()
    local player = playerObj()
    if not player then return end
    local level = types.Player.getCrimeLevel(player)
    if level == bounty then return end
    local first = bounty == nil
    local raised = not first and level > bounty
    bounty = level
    if not first then
        local now = core.getRealTime()
        local kind = nil
        if raised and thiefHeardAt and now - thiefHeardAt <= THIEF_TAG_S then kind = thiefKind end
        if raised then thiefHeardAt = nil; lastRaise = { at = now, level = level, tagged = kind ~= nil } end
        -- crime-law F7: `base`, the server total we last applied, so a claim that crosses a
        -- peer-reported raise in flight is read relative to it, not as a drop.
        outbox.send('CrimeUpdate', { bounty = level, base = serverBounty, kind = kind })
        -- OT3-1063 finding 560: what we claimed we know. Left at the login's 0, the paid fine was
        -- { 0, base 0 }: "no change" to a record of 35, so the thief paid and stayed wanted.
        serverBounty = level
    end
end

function quests.noteThiefShout(now, kind)
    kind = (kind == 'pickpocket' or kind == 'trespass') and kind or 'theft'
    local r = lastRaise
    if r and not r.tagged and now - r.at <= THIEF_TAG_S and bounty == r.level then
        r.tagged = true
        outbox.send('CrimeUpdate', { bounty = r.level, base = r.level, kind = kind })
        return
    end
    thiefHeardAt, thiefKind = now, kind
end
-- The newest server statement of our own bounty (echo, restore, PlayerCrime total).
function quests.noteServerBounty(n)
    n = tonumber(n)
    if n ~= nil then serverBounty = n end
end
-- The peer reported a crime of ours (MP_PlayerCrime): `total` is the server's new record. Returns the
-- level our player must carry: that total plus what we have not claimed yet (the diff runs once a
-- second): a theft just made is added to it, a fine just paid stays paid (finding 560).
function quests.levelAfterRaise(level, total)
    local unsent = serverBounty ~= nil and level - serverBounty or math.max(0, level - total)
    quests.noteServerBounty(total)
    return math.max(0, math.floor(total + unsent + 0.5))
end

-- ================================================================== dialogue topics

-- TOPICS ARE THE CHARACTER'S OWN (OT3-51), like the journal: what this character learned is
-- diffed and sent to the server (TopicsLearned), which keeps it on the character's doc
-- (quests.ts topics) and relays it to NOBODY. It comes back to this character only, in
-- JournalSync on join/relog (quests.applyTopics). Another player's topics never reach us.
-- (An older design shared topics world-wide; MP_TopicsLearned below is that path's applier and
-- has no live sender on this server.)
--
-- TES3MP synced topics and earned "server freezes caused by infinite topic packet spam from
-- local scripts" for it. What keeps that from happening here:
--   * only ADDITIONS are sent, diffed against a set, so a steady state is silent;
--   * a topic APPLIED from the server's sync is written into that set BEFORE it is added, so
--     it is never seen as a new local discovery and echoed back;
--   * they ride the same slow diff beat as globals, factions and bounty.
local knownTopics = nil -- nil until the first snapshot; a set of topic id -> true
-- Topics this client APPLIED from the server's sync (its own, from an earlier session). Test-visible only.
local appliedTopics = {}

-- A TEST SEAM, and the reason it has to exist is a real engine limitation rather than
-- convenience. `types.Player.addTopic` is the only topic WRITE the Lua API offers and there is
-- no matching READ of "topics this player knows" -- `journal(player).topics` is journal TEXT
-- data, the topics a player has accumulated dialogue ENTRIES for. Measured directly
-- (s75-topic-probe): five real topic records added, zero engine complaints, nothing visible
-- here afterwards.
--
-- So a topic learned the way a PLAYER learns one (by talking, which records entries) is
-- broadcast normally, and a topic added programmatically is invisible to this diff. That left
-- the sync untestable: s73 drove learning with addTopic and then polled this collection, so it
-- could never observe its own input and skipped for months behind a wrong explanation.
--
-- This set lets a scenario say "treat this as locally learned" and exercise the REAL path from
-- there: diff -> send -> server relay -> receiver applies. What it does not simulate is the
-- engine's own bookkeeping, which is exactly the part no test could observe anyway. Empty in
-- normal play, so it costs one table lookup per diff and changes nothing for a player.
local testLearned = {}

local topicReadFailed = false -- topicSet's failure is printed once, not every diff
-- Finding 2024: `had`: the set of the last look; `asked`: how many topics the journal has. Topics are never unlearned: as many as
-- then in the engine's list and in the journal, and nothing is read or made (nil, as where nothing can be read).
-- OT3-3591: `stamp`: mp.topicStamp at a look that got through whole: the same number, and neither the journal nor the list is asked.
quests.topicCount = {} -- { of = the set, known =, asked =, stamp = }
local function topicSet(had, asked)
    local player = playerObj()
    if not player then return nil end
    local out = {}
    local okN, known = pcall(function() return #mp.knownTopics() end)
    local was = quests.topicCount
    if okN and had and asked and was.of == had and was.known == known and was.asked == asked and next(testLearned) == nil then return nil end
    quests.topicCount = { of = okN and had or nil, known = known, asked = asked }
    -- 1.7.1: the engine's KNOWN topics (DialogueManager::mKnownTopics, mp.knownTopics) -- an
    -- AddTopic unlock lands there and nowhere else, so diffing only the journal's asked-about
    -- topics never sent one. The journal set stays for an engine baked before the binding.
    local okKnown, errKnown = pcall(function()
        for _, id in ipairs(mp.knownTopics()) do out[string.lower(id)] = true end
    end)
    -- types.Player.journal(player).topics -- the topic store hangs off the JOURNAL
    -- binding, not off the player directly.
    local okJournal, errJournal = pcall(function()
        for id in pairs(types.Player.journal(player).topics) do out[string.lower(id)] = true end
    end)
    if not (okKnown or okJournal) then
        if not topicReadFailed then
            topicReadFailed = true
            print('[mp] topics: cannot read known topics: ' .. tostring(errKnown) .. ' / ' .. tostring(errJournal))
        end
        return nil
    end
    for id in pairs(testLearned) do out[id] = true end
    return out
end

-- BASELINE FIRST, THEN LEARN. A client that has not diffed yet has knownTopics == nil, and the
-- first diff is deliberately a BASELINE rather than a broadcast -- otherwise logging in would
-- announce every topic a character has ever learned. Setting the flag before that first
-- snapshot therefore gets the topic absorbed as pre-existing knowledge and it is never sent,
-- which is precisely what happened on the first real run of s73: A 'learned' the topic, no
-- TopicsLearned ever left, and B waited out its timeout for something nobody had said.
--
-- Taking the baseline here, before the flag is set, makes the seam behave like a genuine
-- post-login discovery no matter how early a scenario calls it -- which is the whole point of
-- a seam that is supposed to exercise the real path.
-- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
function quests.testLearnTopic(id)
    if type(id) ~= 'string' or id == '' then return end
    if knownTopics == nil then knownTopics = topicSet() or {} end
    testLearned[string.lower(id)] = true
end
-- @testhook end

-- OT3-278 (state F4): THE JOURNAL'S TOPICS TAB. The engine records the INFO an NPC answered
-- under each topic (Journal::addTopic); nothing carried those, so the tab -- the player's notes
-- on who is where -- was empty after every relog. Read off journal().topics[*].entries (id =
-- the INFO id, actor = the speaker's name), sent as REFERENCES only (never text) on the
-- TopicsLearned beat, stored capped, and replayed at join through mp.addTopicEntry. No
-- baseline: the only entries in a fresh session are the replayed ones, marked seen first.
local seenTopicEntries = {} -- topic .. '\0' .. info -> true
local MAX_TOPIC_ENTRIES_PER_EVENT = 64
-- Finding 2024: every answer ever heard was read again every second, each with a text made of its topic and its id. A topic with
-- as many as at the last look is not read. ClearInfoActor takes one out, and with a new one in the same second the number is
-- the same: every tenth look asks for the newest as well. Emptied where the journal is another's.
quests.topicRead, quests.topicLast, quests.topicLooks = {}, {}, 0 -- topic -> how many were read, the id of the newest
-- OT3-3591: `changed`: the engine's stamp says there is something new (diffTopics): then the newest is asked for at once.
local function freshTopicEntries(changed)
    local player = playerObj()
    if not player then return nil end
    local out, read, last, topics = nil, quests.topicRead, quests.topicLast, 0
    quests.topicLooks = (quests.topicLooks + 1) % 10
    local whole = pcall(function()
        for tid, topic in pairs(types.Player.journal(player).topics) do
            local entries = topic.entries
            local n = #entries
            topics = topics + 1
            local same = read[tid] == n and (quests.topicLooks ~= 0 and not changed or n == 0 or entries[n].id == last[tid])
            for _, e in ipairs(same and {} or entries) do
                local key = string.lower(tostring(tid)) .. '\0' .. tostring(e.id)
                if not seenTopicEntries[key] then
                    if out and #out >= MAX_TOPIC_ENTRIES_PER_EVENT then topics = nil return end
                    seenTopicEntries[key] = true
                    out = out or {}
                    out[#out + 1] = { t = string.lower(tostring(tid)), i = tostring(e.id), a = string.sub(tostring(e.actor or ''), 1, 64) }
                end
            end
            if not same then read[tid], last[tid] = n, n > 0 and entries[n].id or nil end
        end
    end)
    return out, whole and topics or nil
end
quests._freshTopicEntries = freshTopicEntries -- test handle
-- Finding 599: the engine fills %PCName, %PCRace, %PCClass and %PCRank as an entry is added, and keeps
-- the text. The sync can land before the record is on the engine (the restore waits for the pack's own
-- records): the tab then called the character "player" for the session. So the list waits.
local topicLogDue, restoreGone = nil, 0 -- the list; how many ticks the record has been forwarded for
local function topicLogTick()
    if not topicLogDue then return end
    restoreGone = (deps.restoreOwedFn and deps.restoreOwedFn()) and 0 or restoreGone + 1
    if deps.restoreOwedFn and restoreGone < 2 then return end -- the player script applies it a frame later
    -- Finding 2674: the sync brings the newest 2,000. The older ones are asked for and go in first: a topic shows its answers in the
    -- order they went in. So many a frame: each looks its speaker up among all people.
    local older, now = quests.topicsOlder, core.getRealTime()
    if older then
        if not older.at then
            older.at = now
            mp.sendEvent('TopicLogGet', {})
        end
        if not older.done and now - older.at < 15 then return end -- nothing for so long: what is here goes in
        for _, e in ipairs(topicLogDue) do older[#older + 1] = e end
        topicLogDue, quests.topicsOlder = older, nil
        quests.topicsWhole = older.done
    end
    local list, last = {}, #topicLogDue
    quests.topicsIn = quests.topicsIn or 0
    for i = quests.topicsIn + 1, math.min(quests.topicsIn + quests.TOPICS_PER_FRAME, last) do list[#list + 1] = topicLogDue[i] end
    quests.topicsIn = quests.topicsIn + quests.TOPICS_PER_FRAME
    if quests.topicsIn >= last then
        topicLogDue, quests.topicsIn = nil, nil
        quests.topicsHad = quests.topicsWhole -- a rejoin on this page needs only the newest
    end
    quests.applyTopicEntries(list)
end
quests.TOPICS_PER_FRAME = 40
function quests.applyTopicEntries(list)
    if type(list) ~= 'table' then return 0 end
    local n = 0
    quests.topicRead = {}
    for _, e in ipairs(list) do
        if type(e) == 'table' and type(e.t) == 'string' and type(e.i) == 'string' then
            seenTopicEntries[e.t .. '\0' .. e.i] = true
            -- Engine binding mwmp/luabindings.cpp addTopicEntry (OT3-505). On an older engine the
            -- name reads nil and pcall(nil) is false; the record keeps the entry. (The guarded
            -- form is the one the sandbox checker accepts.)
            if pcall(mp.addTopicEntry, e.t, e.i, e.a or '') then n = n + 1 end
        end
    end
    return n
end

-- OT3-278 (state F7): FACTION REACTIONS A SCRIPT CHANGED (ModFactionReaction / SetFactionReaction:
-- 19 calls in 8 Morrowind.esm records, one script and seven dialogue results). The engine keeps
-- them in DialogueManager memory only, so every relog forgot them. Read through the faction
-- records' `reactions` (factionbindings.cpp: the record's value with the override on top),
-- diffed against what this session saw FIRST (the record's, before any replay), sent as the
-- changed pairs, stored on the character, and replayed at join as SetFactionReaction through the
-- console runner (mp.runConsole: there is no Lua setter).
local reactionBase = nil -- 'a|b' -> value first seen this session
local reactionSent = {}  -- 'a|b' -> value last sent
local nextReactionAt = 0
local function readReactions()
    local out = {}
    local ok = pcall(function()
        for _, rec in pairs(core.factions.records) do
            for other, v in pairs(rec.reactions) do out[string.lower(rec.id) .. '|' .. string.lower(other)] = v end
        end
    end)
    return ok and out or nil
end
-- Finding 1507: `withStage`: at once, for the line that wrote a stage may have changed one (the Nerevarine and the Temple); ten
-- seconds later the page may be closed. Through the outbox like the stage: said into a dead line it was never said again.
function quests.diffReactions(now, withStage)
    if mp.isSystem() or (now < nextReactionAt and not withStage) then return end
    nextReactionAt = shared.nextBeat(now, 'reactions')
    local cur = readReactions()
    if not cur then return end
    if reactionBase == nil then reactionBase = cur; return end
    local list = nil
    for k, v in pairs(cur) do
        if v ~= reactionBase[k] and reactionSent[k] ~= v then
            local a, b = k:match('^(.-)|(.*)$')
            list = list or {}
            if #list < 64 then list[#list + 1] = { a = a, b = b, v = v }; reactionSent[k] = v end
        end
    end
    if list then outbox.send('FactionReactions', { list = list }) end
end
-- `since`: the seq the server's list includes. What we have said after it is newer than the list.
function quests.applyReactions(list, since)
    if type(list) ~= 'table' then return 0 end
    local newer = {}
    for _, b in ipairs(since and outbox.pending('FactionReactions', since) or {}) do
        for _, e in ipairs(type(b.list) == 'table' and b.list or {}) do if type(e.a) == 'string' and type(e.b) == 'string' then newer[e.a .. '|' .. e.b] = true end end
    end
    if reactionBase == nil then reactionBase = readReactions() end -- the record's, before the replay
    local n = 0
    for _, e in ipairs(list) do
        if type(e) == 'table' and type(e.a) == 'string' and type(e.b) == 'string' and type(e.v) == 'number'
            and not e.a:find('"', 1, true) and not e.b:find('"', 1, true) and not newer[e.a .. '|' .. e.b] then
            reactionSent[e.a .. '|' .. e.b] = e.v
            if pcall(mp.runConsole, string.format('SetFactionReaction "%s" "%s" %s', e.a, e.b, guard.int(math.floor(e.v)))) then n = n + 1 end
        end
    end
    return n
end

local function diffTopics()
    local okS, stamp = pcall(mp.topicStamp)
    stamp = okS and stamp or nil -- nil: an engine without it
    local was = quests.topicCount
    if stamp and journalSynced and knownTopics and was.of == knownTopics and was.stamp == stamp and next(testLearned) == nil then return end
    local entries, asked
    if journalSynced then entries, asked = freshTopicEntries(stamp ~= nil) end
    if entries then outbox.send('TopicsLearned', { topics = {}, entries = entries }) end -- finding 608: said once, so kept until it is acknowledged
    local now = topicSet(knownTopics, asked)
    quests.topicCount.stamp = asked and stamp or nil -- `asked` is nil where answers are still to be said (64 at a time)
    if not now then return end
    -- FIRST SNAPSHOT IS A BASELINE, never a broadcast. A character logs in already knowing
    -- every topic they have ever learned; announcing all of them would hand the whole set to
    -- everyone on every join.
    if knownTopics == nil then
        knownTopics = now
        if baselineTopics == nil then -- OT3-454: once per engine, not per session
            baselineTopics = {}
            for id in pairs(now) do baselineTopics[id] = true end
        end
        return
    end
    local fresh = nil
    for id in pairs(now) do
        if not knownTopics[id] then
            knownTopics[id] = true
            fresh = fresh or {}
            fresh[#fresh + 1] = id
        end
    end
    -- Topics are never UNLEARNED, so there is no removal half to carry.
    if fresh then outbox.send('TopicsLearned', { topics = fresh }) end
end

-- Applied from the server. Recorded in the baseline FIRST: addTopic makes it a local fact,
-- and the next diff would otherwise read it as this player's own discovery and send it
-- straight back to the person it came from.
function quests.applyTopics(list)
    local player = playerObj()
    if not player or type(list) ~= 'table' then return end
    if knownTopics == nil then knownTopics = topicSet() or {} end
    for _, id in ipairs(list) do
        local key = type(id) == 'string' and id ~= '' and string.lower(id) or nil
        if key and not knownTopics[key] then
            knownTopics[key] = true
            -- DialogueManager::addTopic (mwlua/types/player.cpp): the topic joins mKnownTopics,
            -- so NPCs offer it. A failure (a topic this content lacks) is said, and left out
            -- of the baseline so the next sync retries it.
            local ok, err = pcall(function() types.Player.addTopic(player, id) end)
            if ok then
                -- OBSERVABLE RECEIPT. addTopic itself leaves no trace a script can read, so
                -- without this the receiving half of topic sync cannot be asserted on at all.
                -- Recorded, not mirrored here; the mirror below publishes it on the ordinary beat.
                appliedTopics[#appliedTopics + 1] = id
            else
                knownTopics[key], quests.topicCount = nil, {}
                print('[mp] topics: addTopic "' .. id .. '" failed: ' .. tostring(err))
            end
        end
    end
end

-- ================================================================== mwscript locals

local function scriptVarSnapshot(script)
    local snap = {}
    for name, value in pairs(script.variables) do
        snap[name] = value
    end
    return snap
end
-- OT3-278: `variables` is userdata that throws (see armCellWatches): a baseline that cannot be
-- read is an empty one, never a throw out of the activation or the arming scan.
local function safeSnapshot(script)
    local ok, snap = pcall(scriptVarSnapshot, script)
    return ok and snap or {}
end

-- Called from the GLOBAL onActivate hook: an object with a local MWScript was touched, so
-- its locals may be about to change. Watch them for a short window and relay the deltas
-- (PROTOCOL.md §M6: MemberVarUpdate "piggybacked on object interaction").
function quests.onActivate(object, actor)
    local player = playerObj()
    if not player or not actor or actor.id ~= player.id then return end
    if not object.contentFile then return end -- runtime objects have no portable RefNum
    local script = world.mwscript.getLocalScript(object)
    if not script then return end
    -- 1.7.1: the server's trace for a quest write this activation's OnActivate may make outside
    -- a conversation (quests.ts guestWriteUnbacked). Sent before the script runs, so it lands first.
    -- OT3-322: rid = the record, so the server knows what this object's script may do to us (a
    -- shrine's cast is a cure cause: core/curecheck.ts). It classifies; it grants nothing.
    mp.sendEvent('ObjectActivated', { ref = object, cellKey = cellKeyOf(object.cell), rid = object.recordId })
    -- The NPC we are talking to is already watched for the whole conversation (armWatch on
    -- the grant); the re-run activation must not shorten that to the 6 s window.
    if lockHeld and lockHeld.id == object.id and memberWatch[object.id] then return end
    memberWatch[object.id] = {
        obj = object,
        script = script,
        last = safeSnapshot(script),
        nextPoll = core.getRealTime() + MEMBER_POLL,
        until_ = core.getRealTime() + MEMBER_WATCH_SECONDS,
        cap = core.getRealTime() + MEMBER_WATCH_MAX, -- finding 174
    }
end

-- Finding 3851, sim peer only: `obj` has just been stood up as the content files have it (actors.lua reviveLocal), its script's locals at 0.
-- Of a script that players' pages alone run that is no news: said, the server took the zeros for what the one who had touched it last had
-- done, and their page's own count (a spriggan's three deaths) was gone. Kept quiet for the looks right after.
local FRESH_QUIET_S = 2.5
function quests.freshRise(obj)
    if not mp.isSystem() then return end
    local watch = obj and memberWatch[obj.id]
    if not watch then return end
    local ok, rid = pcall(function() return watch.script.recordId end)
    if ok and isOwnScript(rid) then watch.freshUntil = core.getRealTime() + FRESH_QUIET_S end
end

local function flushMemberVars(watch)
    if watch.freshUntil and core.getRealTime() > watch.freshUntil then watch.freshUntil = nil end
    if watch.cross then
        -- Finding 131 (OT3-1595): standing in the target's own cell, its own-cell watch files the
        -- change (relayed as usual); this one waits, unchanged, until we have left.
        local player = playerObj()
        local okp, cell = pcall(function() return player and player.cell end)
        if okp and cell and string.lower(cellKeyOf(cell) or '') == string.lower(watch.cellKey) then return end
    end
    local snap = scriptVarSnapshot(watch.script)
    for name, value in pairs(snap) do
        if watch.only and not watch.only[string.lower(name)] then
            -- finding 130: a cross-cell watch files only the locals the table names
        elseif watch.freshUntil and value == 0 then
            watch.last[name] = 0 -- finding 3851
        elseif watch.last[name] ~= value then
            watch.last[name] = value
            watch.moved = true -- finding 174
            local own = watch.own or (not watch.cross and ownKnown[watch.obj.id]) -- finding 2527: a click's watch, or a talk's, has none of its own
            if own then own[name] = value end
            local known = (carry or away or {}).known -- finding 2527: said while the line was down, or before the record came
            if known and known[watch.obj.id] then known[watch.obj.id][name] = value end
            -- The OBJECT's cell (1.7.1), which the server validates against our reach: inferred
            -- from ours, an NPC's locals were filed under whatever cell the player stood in.
            local okk, key = pcall(function() return cellKeyOf(watch.obj.cell) end)
            local a = npcAddr(watch.obj)
            -- OT3-340: the peer names the script, so the server can tell its copy of a client-class
            -- (quest) script's locals, run against the dummy, from a world script's.
            local sid = nil
            if mp.isSystem() then
                local oks, rid = pcall(function() return watch.script.recordId end)
                if oks and type(rid) == 'string' then sid = rid end
            end
            if watch.cross then
                -- Finding 130 (OT3-1594): the target's own cell (it may not be loaded), and never expendable.
                crossSent[watch.obj.id] = crossSent[watch.obj.id] or {}
                crossSent[watch.obj.id][name] = value
                if a then outbox.send('MemberVarUpdate', { ref = a.ref, name = name, value = value, cellKey = watch.cellKey, cross = true }) end
            elseif a then outbox.send('MemberVarUpdate', { ref = a.ref, net = a.net, name = name, value = value, cellKey = (okk and key) or watch.cellKey, script = sid }) end
        end
    end
end

-- THE PEER'S SCRIPTS RUN ALL THE TIME (backlog 217). Nobody activates anything on the peer, so
-- the 6 s window never opened there and a local a peer-run script advanced (the Heart's
-- countHits, a lookout's state) never travelled and was lost on a restart. Every scripted
-- object in a held cell gets an open-ended watch, at a slower beat: the object count is a
-- whole cell's, not one conversation's. cellKey rides along because the peer's own cell is
-- rarely the object's.
local HELD_WATCH_POLL = 1.0
local heldScanAt = 0
local heldDone -- finding 1034: the cells this round has looked through; nil between two rounds
-- Arm an open-ended watch on every scripted, addressable object in `cell` not already watched.
local function armCellWatches(cell, now, poll, dialogue)
    local cellKey = cellKeyOf(cell)
    local okc, list = pcall(function() return cell:getAll() end)
    for _, obj in ipairs(okc and list or {}) do
        if not memberWatch[obj.id] and npcAddr(obj) then
            local oks, script = pcall(world.mwscript.getLocalScript, obj)
            -- `variables` is userdata with __pairs, not a table: next() throws (116 peer
            -- onUpdate failures in #102, s114); pairs() is the only way to ask.
            local hasVars = false
            if oks and script then
                local okp = pcall(function() for _ in pairs(script.variables) do hasVars = true; break end end)
                hasVars = okp and hasVars
            end
            if hasVars then
                memberWatch[obj.id] = {
                    obj = obj, script = script, last = safeSnapshot(script), cellKey = cellKey,
                    nextPoll = now + poll, poll = poll, until_ = math.huge, dialogue = dialogue,
                }
            end
        end
    end
end

local function armHeldWatches(now)
    if not (mp.isSystem()) or not deps.heldCellsFn or (heldDone == nil and now < heldScanAt) then return end
    if heldDone == nil then
        heldDone = {}
        heldScanAt = now + SCRIPTED_SCAN_INTERVAL
    end
    -- Finding 1034: every object of every held cell in one frame (72 cells, some 10,000 objects) made the whole world stop for
    -- it each five seconds. Eight cells a frame. Asked anew each time: a cell released meanwhile would be loaded again.
    local cells = deps.heldCellsFn()
    local left = math.max(8, math.ceil(#cells / 40))
    for _, cell in ipairs(cells) do
        local key = cellKeyOf(cell) or ''
        if not heldDone[key] then
            if left == 0 then return end
            left = left - 1
            heldDone[key] = true
            armCellWatches(cell, now, HELD_WATCH_POLL)
        end
    end
    heldDone = nil
end

-- OT3-153: A CLIENT-CLASS SCRIPT'S LOCALS ARE THIS CHARACTER'S, AND THEY MOVE ON THEIR OWN. Only
-- this client runs such a script (the peer skips it), and the server files a human's NPC locals
-- on the character (OT3-113) and replays them at every cell entry. They travelled only inside an
-- interaction window, so what the script did by itself later was never filed: a publican's
-- Pub_* script ends the rental on the first cell change after the day turns (rent, setup ->
-- 0), unwatched, and every later entry replayed rent = 1 -- the publican said "I hope everything
-- is adequate" for good and the inn could never be rented again. Every client-class scripted
-- object in our cell gets a slow watch, its baseline what the server holds (ownKnown), so a
-- change made on the entry frame, before the scan, still goes out.
local OWN_WATCH_MAX = 32
local ownScanAt = 0
-- Finding 1455: A SCRIPT WITH NOTHING TO FILE TAKES NO WATCH: one that declares no local (Raven Rock's houses), or one
-- the game itself does not save (DontSaveObject: every hanging sign, whose timer never rests). Unreadable = watched.
local fileless = {} -- script id -> true/false
local function hasNothingToFile(rid)
    local id = string.lower(rid)
    if fileless[id] == nil then
        local ok, text = pcall(function() return core.mwscripts.records[rid].text end)
        local vars, unsaved = false, false
        if ok and type(text) == 'string' then
            for line in string.gmatch(string.lower(text), '[^\r\n]+') do
                local word = string.match(line, '^%s*(%a+)')
                if word == 'short' or word == 'long' or word == 'float' then vars = true
                elseif word == 'dontsaveobject' then unsaved = true end
            end
            fileless[id] = unsaved or not vars
        else fileless[id] = false end
    end
    return fileless[id]
end
-- OT3-2781: which objects of our cell carry a script of ours. Every object of the cell is asked for its script (650 in
-- Seyda Neen, in one frame, every five seconds), so the answer is kept for as long as the engine says that the cell
-- holds the same objects (mp.cellWatch, as objects.lua's enablePoll). Not kept: an answer with an object that could not
-- be read or has no address yet.
local function ownScripted(cell, cellKey)
    local okw, stamp = pcall(function() return mp.cellWatch and mp.cellWatch(cell, true) end)
    if not okw or type(stamp) ~= 'number' then stamp = nil end
    if stamp and ownWalk.stamp == stamp and ownWalk.cellKey == cellKey then return ownWalk.mine end
    local mine, keep = quests.walkOwnScripted(cell, OWN_WATCH_MAX)
    ownWalk = keep and stamp and { stamp = stamp, cellKey = cellKey, mine = mine } or {}
    return mine
end
-- The walk itself: the list, the rarest scripts first where there are more than `most`; and whether it may be kept.
-- From next door (finding 2650) without rolfScript: the calendar runs on while its player is away, and a night that was
-- filed and is over at the next login ends the Ristaag as failed. Forgotten, as it always was from there, it does no harm.
function quests.walkOwnScripted(cell, most, nextDoor)
    local okc, list = pcall(function() return cell:getAll() end)
    local mine, carried, keep = {}, {}, okc
    for _, obj in ipairs(okc and list or {}) do
        local oks, script = pcall(world.mwscript.getLocalScript, obj)
        if not oks then
            keep = false
        elseif script then
            local okr, rid = pcall(function() return script.recordId end)
            if not okr then
                keep = false
            elseif isOwnScript(rid) and not hasNothingToFile(rid) and not (nextDoor and string.lower(rid) == 'rolfscript') then
                if npcAddr(obj) then
                    carried[rid] = (carried[rid] or 0) + 1
                    mine[#mine + 1] = { obj = obj, script = script, rid = rid, at = #mine }
                else
                    keep = false
                end
            end
        end
    end
    -- Finding 1455: a cell with more of them than there are watches (94 live and 94 dead trees before the Temple in
    -- Mournhold) watches the rarest scripts first: people and quest things stand there once, scenery by the dozen.
    if #mine > most then
        table.sort(mine, function(a, b)
            if carried[a.rid] ~= carried[b.rid] then return carried[a.rid] < carried[b.rid] end
            return a.at < b.at
        end)
    end
    return mine, keep
end
-- Finding 2690: A DOOR IS EVERYBODY'S, AND TWO SCRIPTS COUNT THEIR PLAYER'S CLICKS ON IT. The doors of Barenziah's anteroom tell
-- barAssScript "open" at the first click and "shut" at the next. Alone that is the truth. Here a door also stands as another player, or
-- somebody the simulator walks through it, has left it: the click that shut it, as the king had asked, was counted as opening it, and
-- the assassins never came (TR_Assassins 80). So the count follows the door, whenever it stands still.
quests.CLICK_DOORS = { bardoor1script = { 'door1open', 'doorcheck' }, bardoor2script = { 'door2open', 'door2check' } } -- all there are in the three files
quests.CLICK_READER = 'barassscript'
function quests.findClickDoors(mine)
    local doors, reader = {}, nil
    for _, m in ipairs(mine) do
        local id = string.lower(m.rid)
        if quests.CLICK_DOORS[id] then doors[#doors + 1] = { obj = m.obj, script = m.script, names = quests.CLICK_DOORS[id] }
        elseif id == quests.CLICK_READER then reader = m end
    end
    quests.clickDoors = reader and #doors > 0 and { doors = doors, reader = reader } or nil
    -- Finding 2760: the play in Mournhold turns its stage door once as it begins (MS_Performers 30), and thinks it opens it. Left open by
    -- somebody before, it fell shut before the player's cue. Until the play begins, "the door is open" follows the door.
    quests.stageDoor = nil
    for _, m in ipairs(mine) do
        if string.lower(m.rid) == 'playscript' then
            for _, o in ipairs(m.obj.cell:getAll(types.Door)) do
                if string.lower(o.recordId) == 'in_mh_door_02_play' then quests.stageDoor = { play = m, obj = o } end
            end
        end
    end
end
function quests.countStageDoor()
    local s = quests.stageDoor
    if not s or (journal['ms_performers'] or 0) >= 30 or not (s.play.obj:isValid() and s.obj:isValid()) then return end
    if types.Door.getDoorState(s.obj) ~= types.Door.STATE.Idle then return end
    local open, vars = types.Door.isOpen(s.obj) and 1 or 0, s.play.script.variables
    if vars.door ~= open then vars.door = open end
end
function quests.countClickDoors(now)
    local found = quests.clickDoors
    if not (found or quests.stageDoor) or now < (quests.clickDoorsAt or 0) then return end
    quests.clickDoorsAt = now + 0.5
    quests.countStageDoor()
    if not (found and found.reader.obj:isValid()) then return end
    local told = found.reader.script.variables
    for _, d in ipairs(found.doors) do
        if d.obj:isValid() and types.Door.getDoorState(d.obj) == types.Door.STATE.Idle then
            local open = types.Door.isOpen(d.obj) and 1 or 0
            local own = d.script.variables
            if own[d.names[1]] ~= open then own[d.names[1]] = open end
            if told[d.names[2]] ~= open then told[d.names[2]] = open end
        end
    end
end
-- Watch the first `most` of `mine`, all of one cell, for `last` seconds from now on.
local function watchOwnScripted(mine, cellKey, now, most, poll, last)
    for i = 1, math.min(#mine, most) do
        local obj, script = mine[i].obj, mine[i].script
        -- Finding 1280: an object the server's cell state named no locals for holds none there: every local
        -- a script has starts at 0, so what its first frames set (the ring that counts the days of an
        -- expulsion from the Mages Guild: myDay) is news. Read as the baseline it was never filed. Not
        -- before the state is here: ours would go out over the older value it brings. Finding 1390: nor with part of
        -- its memory here since the login (ownKnown): the rest still reads 0.
        local own = ownKnown[obj.id]
        local told = cellStateAt[string.lower(cellKey or '')]
        if told and (own or now >= told + 1) then
            local watch = memberWatch[obj.id]
            if not own then
                own = safeSnapshot(script)
                for k in pairs(own) do own[k] = 0 end
                ownKnown[obj.id] = own
            end
            if not watch then
                local seen = {}
                for k, v in pairs(own) do seen[k] = v end
                memberWatch[obj.id] = {
                    obj = obj, script = script, last = seen, cellKey = cellKey, own = own,
                    nextPoll = now, poll = poll, until_ = now + last,
                }
            else
                watch.own = own
                if watch.poll and watch.poll > poll then watch.poll = poll end -- finding 2650: seen from the next cell before
                if watch.until_ ~= math.huge then
                    watch.until_ = math.max(watch.until_, now + last)
                end
            end
        end
    end
end
local function armOwnCellWatches(now)
    if now < ownScanAt or mp.isSystem() or not (next(clientScripts) or next(namedOwnScripts)) then return end
    ownScanAt = now + SCRIPTED_SCAN_INTERVAL
    local player = playerObj()
    local okp, cell = pcall(function() return player and player.cell end)
    if not (okp and cell) then return end
    local cellKey = cellKeyOf(cell)
    local mine = ownScripted(cell, cellKey)
    quests.findClickDoors(mine)
    watchOwnScripted(mine, cellKey, now, OWN_WATCH_MAX, HELD_WATCH_POLL, 2 * SCRIPTED_SCAN_INTERVAL)
end

-- Finding 2650: OUTDOORS A SCRIPT GOES ON WHILE ITS PLAYER STANDS IN THE NEXT CELL, and nothing it did there was filed: the engine
-- runs the scripts of all nine cells around us. Fargoth's night walk is led by a marker at the lighthouse, one cell from the stump
-- it ends at: whoever followed him and signed in again had the walk begin anew. So the eight cells around ours are looked at too, one
-- a second, and what stands there is asked every other second (not seldomer: quests.ts MOVING_MS knows a timer by that). Only a cell the engine holds (mp.cellWatch): asking one that it
-- does not would load it. A cell whose objects changed is walked through again at most every NEAR_WALK_KEEP seconds.
local NEAR_WATCH_MAX = 8 -- for each cell, the rarest scripts first; in all eight no place of the three games has more than 18 that are not scenery
local NEAR_WALK_KEEP = 30
local function armNearCellWatches(now)
    if mp.isSystem() or not mp.cellWatch or not (next(clientScripts) or next(namedOwnScripts)) then return end
    local near = quests.near
    if not near then
        near = { at = 0, turn = 0, walks = {} }
        quests.near = near
    end
    if now < near.at then return end
    near.at = now + 1
    local player = playerObj()
    local okp, cell = pcall(function() return player and player.cell end)
    if not (okp and cell) then return end
    -- Just come here: the server may not know it yet, and what it refuses from too far away counts as filed with us (flushMemberVars).
    local here = cellKeyOf(cell)
    if near.cell ~= here then
        near.cell, near.at = here, now + 2
        return
    end
    if not (cell.isExterior and cell.gridX and cell.gridY) then return end
    near.turn = near.turn % 8 + 1
    local i = near.turn < 5 and near.turn - 1 or near.turn -- 0..8 without the middle one
    local okc, beside = pcall(world.getExteriorCell, cell.gridX + i % 3 - 1, cell.gridY + math.floor(i / 3) - 1)
    if not (okc and beside) then return end
    local stamp = mp.cellWatch(beside, true)
    if type(stamp) ~= 'number' then return end
    local cellKey = cellKeyOf(beside)
    local walk = near.walks[cellKey]
    if not walk or (walk.stamp ~= stamp and now >= walk.at + NEAR_WALK_KEEP) then
        local mine, keep = quests.walkOwnScripted(beside, NEAR_WATCH_MAX, true)
        walk = { stamp = keep and stamp or nil, at = now, mine = mine }
        if not near.walks[cellKey] then
            near.kept = (near.kept or 0) + 1
            if near.kept > 40 then near.walks, near.kept = {}, 1 end -- a long way behind us
        end
        near.walks[cellKey] = walk
    end
    -- Two rounds and a bit: a watch must not run out between two looks at its cell.
    watchOwnScripted(walk.mine, cellKey, now, NEAR_WATCH_MAX, 2 * HELD_WATCH_POLL, 20)
end

-- Finding 1280: objects.lua, once a WorldCellState (its locals included) is applied.
function quests.cellStateHere(cellKey)
    if type(cellKey) == 'string' then
        local key = string.lower(cellKey)
        cellStateAt[key] = cellStateAt[key] or core.getRealTime()
        ownScanAt = math.min(ownScanAt, core.getRealTime() + 1) -- finding 2540: a place just entered is looked through now, not up to 5 s later
    end
end

-- OT3-1063 (finding 130, OT3-1594): A CLIENT SCRIPT HERE WRITES AN OBJECT LOCAL IN ANOTHER CELL.
-- sirilonweChest (Vivec's guild) sets Edwinna's bookInBox in Ald-ruhn's; landDeedChest Odral's
-- replacedDocs in Caldera. The own-cell watches above only see objects in our cell, so such a write
-- lived in the engine alone: lost at relog, and replayed over by an older filed value at the
-- target's cell entry. While we stand in a row's writer cell, its target is resolved (its store
-- loaded) and watched; a change goes out under the target's cell, which the server accepts for
-- exactly these rows. The baseline is the engine's value at arming (what the replays gave it).
local function armCrossWatches(now)
    if mp.isSystem() or #crossRows == 0 or not (deps and deps.resolveInCellFn) then return end
    local player = playerObj()
    local okp, cell = pcall(function() return player and player.cell end)
    if not (okp and cell) then return end
    local here = string.lower(cellKeyOf(cell) or '')
    for _, row in ipairs(crossRows) do
        -- Finding 131 (OT3-1595): a "script:<id>" row (a dialogue-started global such as
        -- TherdonCellCheck) is armed while that global runs, wherever we stand: it writes on
        -- CellChanged, right after we left the target's cell, so the watch must be there before.
        local active = row.from == here
        if not active and row.script then
            local okR, running = pcall(function()
                local gs = world.mwscript.getGlobalScript(row.script)
                return gs and gs.isRunning
            end)
            active = okR and running == true
        end
        if active then
            local obj = deps.resolveInCellFn(row.cellKey, row.ref)
            local oks, script = false, nil
            if obj then oks, script = pcall(world.mwscript.getLocalScript, obj) end
            if oks and script then
                -- Its own key: an own-cell watch of the same object (we may stand by Therdon while
                -- his CellCheck runs) keeps working beside it.
                local watch = memberWatch['x:' .. obj.id]
                if not watch then
                    memberWatch['x:' .. obj.id] = {
                        obj = obj, script = script, last = safeSnapshot(script), cellKey = row.cellKey,
                        cross = true, only = row.vars, nextPoll = now + HELD_WATCH_POLL, poll = HELD_WATCH_POLL,
                        until_ = now + 2 * SCRIPTED_SCAN_INTERVAL,
                    }
                else
                    watch.until_ = now + 2 * SCRIPTED_SCAN_INTERVAL
                end
            end
        end
    end
end

-- OT3-278: each watch isolated. A flush that threw (script.variables is userdata that throws,
-- watch.obj a handle gone stale) starved every later watch and mirror() for good; that watch
-- is dropped now, said once per 5 s.
local function tickMemberVars(now)
    guard.step('quests.armHeldWatches', armHeldWatches, now)
    guard.step('quests.armOwnCellWatches', armOwnCellWatches, now)
    guard.step('quests.countClickDoors', quests.countClickDoors, now) -- finding 2690
    guard.step('quests.armNearCellWatches', armNearCellWatches, now) -- finding 2650
    guard.step('quests.armCrossWatches', armCrossWatches, now) -- finding 130 (OT3-1594)
    -- Finding 172: NO LOCAL IS FILED WHILE A SCRIPT'S MESSAGE BOX WAITS FOR ITS ANSWER. An activator
    -- that asks (WolfDoorScript's riddle at Hrothmund's Barrow, cavein_script's satchel, a crawl
    -- space, the ice wall) sets its "asked" local before the answer: filed and replayed after a
    -- relog with no box on screen, GetButtonPressed reads -1 for good and the activator never asks
    -- again (the wolf door: controlvar 1 is neither "ask" nor "open"). Vanilla cannot save over
    -- such a box either. The diff waits (its watch kept alive) and goes out once the box is answered.
    if not mp.isSystem() and mp.messageBox then
        local okB, box = pcall(mp.messageBox)
        if okB and box ~= nil then
            for _, watch in pairs(memberWatch) do
                if watch.until_ ~= math.huge then watch.until_ = math.max(watch.until_, now + 2 * (watch.poll or MEMBER_POLL)) end
                if watch.cap then watch.cap = math.max(watch.cap, now + MEMBER_WATCH_MAX) end -- finding 174
            end
            return
        end
    end
    for id, watch in pairs(memberWatch) do
        if now > watch.until_ then
            memberWatch[id] = nil
        elseif now >= watch.nextPoll then -- (OT3-2781: nothing is asked of one that is not due)
            watch.nextPoll = now + (watch.poll or MEMBER_POLL)
            watch.moved = nil
            local okV, valid = pcall(function() return watch.obj:isValid() end)
            if not (okV and valid) then memberWatch[id] = nil
            elseif not guard.entry('quests.flushMemberVars', flushMemberVars, watch) then memberWatch[id] = nil
            elseif watch.moved and watch.cap and watch.until_ ~= math.huge then
                -- finding 174: still moving -- keep watching until it rests (or the cap)
                watch.until_ = math.max(watch.until_, math.min(now + MEMBER_WATCH_SECONDS, watch.cap))
            end
        end
    end
end

-- A CONVERSATION IS NOT A 6 s WINDOW. The activation watch above expired while the player
-- was still reading topics, so a dialogue result that wrote the NPC's locals (a quest
-- counter, a "talked" flag) after that was never relayed (backlog 222). The lock grant arms
-- an open-ended watch that the release closes with one last diff.
local function armLockWatch(obj)
    local ok, script = pcall(world.mwscript.getLocalScript, obj)
    if not (ok and script) then return end
    memberWatch[obj.id] = {
        obj = obj, script = script, last = safeSnapshot(script),
        nextPoll = core.getRealTime() + MEMBER_POLL, until_ = math.huge,
    }
    -- A dialogue result may write ANOTHER object's locals ("lever"->Set state to 1): every
    -- scripted object in the conversation's cell is watched until the release (1.7.1).
    -- ponytail: an object in a cell this client has not loaded is written on no engine here
    -- and cannot be watched; a result script writing such a far ref still does not travel.
    if not (mp.isSystem()) then
        local okc, cell = pcall(function() return obj.cell end)
        if okc and cell then armCellWatches(cell, core.getRealTime(), HELD_WATCH_POLL, true) end
    end
end

-- ================================================================== dialogue lock

local function refName(obj)
    if not (obj and obj:isValid()) then return '?' end
    local rec = types.NPC.records[obj.recordId]
    if not rec and types.Creature then rec = types.Creature.records[obj.recordId] end -- OT3-765
    return (rec and rec.name and rec.name ~= '' and rec.name) or obj.recordId
end

local function mirrorLock(state)
    lastLockMirror = state
    mp.set('dialogueLock', json.encode(state))
end

local function requestLock(obj, forced)
    quests.askAgain = nil
    lockPending = obj
    lockForced = forced == true
    local a = lockAddr(obj)
    if not a then return end
    mp.sendEvent('DialogueLock', {
        ref = a.ref, net = a.net, cellKey = deps.ownCellKeyFn(), want = true,
        rid = obj.recordId, -- OT3-322: the speaker, whose dialogue results may cure us (curecheck)
        -- OT3-827: the window is already open (mwscript ForceGreeting): the server grants it even
        -- from an NPC fighting us, as vanilla's OpForceGreeting does (only activation refuses).
        forced = lockForced or nil,
    })
end

local lockDisposition = nil -- the NPC's disposition when the conversation began
local lockAi = nil -- and its Fight/Flee/Alarm (#229), read the same way
local lockMc = nil -- and its Mercantile (finding 732)

-- Is this client in conversation with `obj` (holding the server's dialogue lock on it)? The
-- server admits a non-holder's combat/travel claim about an actor on exactly this condition
-- (worldstate.ts), so actors.lua asks before sending one it would only see refused.
-- ...OR WAS, A MOMENT AGO. A dialogue result lands as the window closes (AITravel in a topic's
-- result script, a taunt's StartCombat), and companion.lua notices the new package on its 1 s
-- poll -- usually after the release. The server keeps the talker as the NPC's holder for
-- RECENT_LOCK_MS (5 s, quests.ts) for exactly this; without the same grace here the claim was
-- never sent and the NPC stood still (s124, #150). A little under the server's window.
local RELEASED_GRACE_S = 4
local releasedId, releasedAt = nil, 0
function quests.isTalkingTo(obj)
    if obj == nil then return false end
    if lockHeld ~= nil and lockHeld:isValid() and lockHeld.id == obj.id then return true end
    return releasedId == obj.id and core.getRealTime() - releasedAt <= RELEASED_GRACE_S
end

-- Finding 1703: may the holder's word on Fight, Flee and Alarm be written on `obj`? Not over what the open talk has
-- changed (a taunt, a line's ModFight), which is told at its end: the end found nothing changed and told nothing. A
-- change of the holder's own is what the talk is measured against from here on.
function quests.takesAiOf(obj, ai)
    if lockHeld == nil or lockAi == nil or lockHeld.id ~= obj.id or not deps.aiSettingsFn then return true end
    local now = deps.aiSettingsFn(obj)
    if now and (now.fight ~= lockAi.fight or now.flee ~= lockAi.flee or now.alarm ~= lockAi.alarm) then return false end
    for k, v in pairs(ai) do lockAi[k] = v end
    return true
end

-- Finding 2653: WHOM THE TALK ITSELF HAS SET ON US ATTACKS WHEN IT ENDS. A taunt, or a line with SetFight or ModFight and no
-- StartCombat (Foryn Gilnith), leaves that to the engine's aggression check, and a page's copy has none (finding 1433). So the
-- check is asked once, here, about nobody else: a Fight the talk has not raised is the simulator's business. The fight goes on
-- the copy as one the simulator says (MP_ActorAI), and is claimed like a line's StartCombat, but now: they may strike at once.
quests.angry = {} -- obj.id -> the Fight a talk has left them with on this page
function quests.angered(obj, why)
    local ai = deps and deps.aiSettingsFn and obj:isValid() and deps.aiSettingsFn(obj) or nil
    if not ai or type(ai.fight) ~= 'number' then return end
    if lockAi and type(lockAi.fight) == 'number' and ai.fight > lockAi.fight then quests.angry[obj.id] = ai.fight end
    local left = quests.angry[obj.id]
    if not left then return end
    if ai.fight < left then quests.angry[obj.id] = nil; return end -- calmed since: a line, or the simulator's word
    if (why ~= 'windowclosed' and why ~= 'idle') or not mp.wouldFightUs then return end -- we fell, or are somewhere else
    local player = playerObj()
    local ok, fights = pcall(mp.wouldFightUs, obj)
    if player and ok and fights == true then
        print('[mp] the talk has set ' .. tostring(obj.recordId) .. ' on us')
        pcall(function() obj:sendEvent('StartAIPackage', { type = 'Combat', target = player }) end)
        if deps.talkFightFn then pcall(deps.talkFightFn, obj, player) end
    end
end

-- Finding 2668: WHAT A TALK CHANGES IS TOLD WHILE IT GOES ON. The gold of a bribe was told at once and what it bought at the goodbye, as were a
-- line's kind words: a page closed, or gone, over the open window left the bribe paid and the person as before. So what a goodbye said now would
-- leave is told whenever it is another figure than the last one. The goodbye still has the last word (releaseLock).
function quests.tellTalkSoFar(now)
    if not lockHeld or lockDisposition == nil or not (mp.talkDisposition and deps.talkSoFarFn) then return end
    if now < (quests.talkLookAt or 0) and now + 1 > quests.talkLookAt then return end
    quests.talkLookAt = now + 0.25
    local ok, d = pcall(mp.talkDisposition, lockHeld)
    if not ok or type(d) ~= 'number' or d == (quests.talkTold or lockDisposition) then return end
    quests.talkTold = d
    deps.talkSoFarFn(lockHeld, d, lockDisposition)
end

function quests.releaseLock(why)
    lockGrantedAt = nil
    local obj = lockHeld
    if obj then releasedId, releasedAt = obj.id, core.getRealTime() end
    lockHeld = nil
    lockPending = nil
    lockAllowOnce = nil
    if not obj then return end
    -- Did the conversation change their mind? Admire, intimidate, taunt, bribe all write the
    -- NPC's base disposition on THIS engine only; tell the holder while the lock still says
    -- we were the one talking. Sent before the release below on purpose.
    if lockDisposition ~= nil and deps.dispositionOutFn then
        local player = playerObj()
        local okd, now = pcall(function()
            return player and obj:isValid() and types.NPC.getBaseDisposition(obj, player) or nil
        end)
        local ai = deps.aiSettingsFn and obj:isValid() and deps.aiSettingsFn(obj) or nil
        local aiChanged = ai ~= nil and lockAi ~= nil
            and (ai.fight ~= lockAi.fight or ai.flee ~= lockAi.flee or ai.alarm ~= lockAi.alarm)
        local mc = lockMc and deps.mercantileFn and obj:isValid() and deps.mercantileFn(obj) or nil
        if mc == lockMc then mc = nil end
        if okd and type(now) == 'number' and (now ~= lockDisposition or quests.talkTold or aiChanged or mc) then
            deps.dispositionOutFn(obj, now, aiChanged and ai or nil, lockDisposition, mc)
        end
    end
    quests.angered(obj, why) -- finding 2653
    lockDisposition, quests.talkTold = nil, nil
    lockAi, lockMc = nil, nil
    -- Their script locals too: the last diff, then the watch runs out like any other.
    local watch = memberWatch[obj.id]
    if watch then
        if obj:isValid() then
            local okf, errf = pcall(flushMemberVars, watch)
            if not okf then print('[mp] memberVar: final flush on release failed: ' .. tostring(errf)) end
        end
        watch.until_ = core.getRealTime() + MEMBER_WATCH_SECONDS
    end
    for _, w in pairs(memberWatch) do
        if w.dialogue then
            if w.obj:isValid() then
                local okf, errf = pcall(flushMemberVars, w)
                if not okf then print('[mp] memberVar: final flush on release failed: ' .. tostring(errf)) end
            end
            w.dialogue = nil
            w.until_ = core.getRealTime() + MEMBER_WATCH_SECONDS
        end
    end
    local a = npcAddr(obj)
    if a then mp.sendEvent('DialogueLock', { ref = a.ref, net = a.net, cellKey = deps.ownCellKeyFn(), want = false }) end
    mirrorLock({ ref = obj:isValid() and obj.recordId or '?', granted = false, why = why or 'released' })
end

-- I.Activation handler for NPCs: block the conversation until the server grants the lock.
-- Returning false cancels the activation entirely, so the dialogue window never opens.
function quests.onNpcActivate(obj, actor)
    local player = playerObj()
    if not player or not actor or actor.id ~= player.id then return end
    -- A REMOTE PLAYER'S BODY IS NOT AN NPC. Letting the engine's own activation through opened
    -- a dialogue window on a friend (blank: the puppet record has no dialogue) and, on a
    -- fallen friend, the LOOT window on their puppet -- a per-screen copy of their inventory
    -- that nothing on the wire backs. Player-to-player exchange is a drop and a pickup.
    -- OT3-294: still refused here (exactly as before), but the press is reported: on a DOWNED
    -- player's body it is the start of a hold-to-revive (player.lua decides; flag-gated).
    if require('scripts.mp.ghosts').isGhost(obj) then return false end -- OT3-274: another phase's figure: inert
    if deps.isMpPuppetFn and deps.isMpPuppetFn(obj) then
        if deps.puppetActivatedFn then pcall(deps.puppetActivatedFn, obj) end
        return false
    end
    if not lockAddr(obj) then -- no portable ref (nor an original): cannot be arbitrated
        local okI, id = pcall(function() return obj.id end)
        if okI and not locklessSaid[id] then
            locklessSaid[id] = true
            print(string.format('[mp] dialogue lock: %s (%s) has no address; activated without a lock',
                tostring(id), tostring(obj.recordId)))
        end
        return
    end
    -- A CORPSE IS LOOTED, NOT TALKED TO. Locked like a conversation, the loot window held the
    -- lock until the looter left the cell, and everyone else was told "talking to <them>".
    local okDead, dead = pcall(types.Actor.isDead, obj)
    if okDead and dead then return end
    -- Finding 2414: a werewolf talks to nobody (Npc::activate, Creature::activate refuse with a growl). Asked for first, the
    -- conversation was granted: no window came, and the one clicked stood still for three seconds, also in the middle of a flight.
    local okW, wolf = pcall(function() return types.NPC.isWerewolf(player) end)
    if okW and wolf == true then return end
    if lockAllowOnce == obj.id then
        lockAllowOnce = nil
        return -- granted: let the engine open the dialogue window
    end
    if lockHeld and lockHeld:isValid() and lockHeld.id == obj.id then return end
    requestLock(obj)
    return false
end

-- OT3-765: TALKING CREATURES. Vivec, Almalexia, Yagrum Bagarn, Dagoth Ur, Creeper and some
-- forty more speakers are CREA records; the engine's activation of a living creature is a talk
-- (Creature::activate -> ActionTalk), so without a creature handler two players could talk to
-- one at once with nothing arbitrated. But most creatures say nothing: the engine opens no
-- window for them, and a lock taken for a mudcrab would only park it until the 'noopen'
-- release. The dialogue filter gives a creature only the infos written for its own id
-- (mwdialogue/filter.cpp testActor: "Creatures must not have topics aside of those specific to
-- their id"), and no window opens without a greeting, so a creature talks exactly when some
-- Greeting info names it as the actor. That set is read once from core.dialogue (lowercase
-- record ids). A speaker whose greeting conditions all fail on the day still opens no window:
-- the grant's 'noopen' release (quests.tick) lets go as it does for an NPC.
local creatureSpeakers = nil
local function speakerSet()
    if creatureSpeakers then return creatureSpeakers end
    local set = {}
    local ok, err = pcall(function()
        local records = core.dialogue.greeting.records
        for i = 1, #records do
            local infos = records[i].infos
            for j = 1, #infos do
                local actorId = infos[j].filterActorId
                if actorId then set[string.lower(actorId)] = true end
            end
        end
    end)
    if not ok then print('[mp] dialogue lock: greeting speakers unreadable: ' .. tostring(err)) end
    creatureSpeakers = set
    return set
end
quests._resetSpeakers = function() creatureSpeakers = nil end -- test handle

-- Does this creature have anything to say (a Greeting written for its record)?
function quests.creatureTalks(obj)
    local okR, rid = pcall(function() return obj.recordId end)
    if not (okR and type(rid) == 'string') then return false end
    return speakerSet()[string.lower(rid)] == true
end

-- I.Activation handler for creatures: a talking creature is locked exactly like an NPC; any
-- other creature (and a corpse, which is looted) passes through untouched.
function quests.onCreatureActivate(obj, actor)
    local player = playerObj()
    if not player or not actor or actor.id ~= player.id then return end
    local okDead, dead = pcall(types.Actor.isDead, obj)
    if not okDead or dead then return end
    if not quests.creatureTalks(obj) then return end
    return quests.onNpcActivate(obj, actor)
end

-- The dialogue window opened WITHOUT an activation: ForceGreeting from a script (Fargoth's
-- welcome, the Census clerk, a guard's arrest). No handler ran, so no lock was taken and
-- every result of that conversation (AITravel, StartCombat, ModDisposition, the NPC's
-- locals) was dropped as "without the conversation" (backlog 226). Take the lock now; the
-- grant path knows the window is already open.
function quests.onDialogueForced(obj)
    local okValid, valid = pcall(function() return obj:isValid() end)
    if not (okValid and valid) or not npcAddr(obj) then return end
    if lockHeld and lockHeld:isValid() and lockHeld.id == obj.id then return end
    if lockPending and lockPending.id == obj.id then return end
    if deps.isMpPuppetFn and deps.isMpPuppetFn(obj) then return end
    requestLock(obj, true)
end

-- The one we are talking to died (a friend's blow, reported by the holder): the window would
-- stay open on the corpse and its results still execute (backlog 228). Close it, let go.
function quests.onActorDeath(obj)
    if not obj then return end
    local player = playerObj()
    if not (lockHeld and lockHeld:isValid() and lockHeld.id == obj.id) then
        -- Finding 2373: a guard's arrest takes no lock, so his death went unnoticed here: the page of the one
        -- he was arresting went on asking for the fine, and a dead man took it. player.lua knows whom the window is on.
        if player then pcall(function() player:sendEvent('MP_CloseDialogue', { with = obj.id }) end) end
        return
    end
    if player then pcall(function() player:sendEvent('MP_CloseDialogue', {}) end) end
    quests.releaseLock('dead')
end

-- ================================================================== network appliers

local handlers = {}

-- OT3-2151 (finding 784): A STAGE FROM SOMEBODY ELSE CAN LEAVE A CLICK HELD FOR GOOD. A script that asks OnActivate takes
-- the click on its object until it calls Activate. RigNoteScript asks only while BM_Trial is 20 to 49, and picking
-- Rigmor's letter up writes 50: the friend who is credited with 50 keeps a letter whose click goes to a script that no
-- longer asks. So once the scripts have run with the new stage, the loose scripted items let go of their clicks; one
-- whose script still asks has it back on its next frame.
-- Finding 785: SadriDoor (MS_Thief 40, writes 50) and WarlordOren (MS_Warlords_a 35, writes 40) do the same with a
-- trapdoor and a person. Scripts also keep doors shut on purpose, so those let go only when their script reads one of
-- the quests that moved, which are named here.
local RELEASE_CLICKS_S = 0.25
local releaseClicksAt = nil
local movedQuests, movedSeen = {}, {}
local function questMoved(questId)
    local id = string.lower(questId)
    if not movedSeen[id] then movedSeen[id] = true; movedQuests[#movedQuests + 1] = id end
end
local function stageCameFromServer() releaseClicksAt = core.getRealTime() + RELEASE_CLICKS_S end
local function releaseClicks()
    if not releaseClicksAt or core.getRealTime() < releaseClicksAt then return end
    releaseClicksAt = nil
    local moved = movedQuests
    movedQuests, movedSeen = {}, {}
    if mp.releaseItemActivations and not mp.isSystem() then mp.releaseItemActivations(moved) end
end

handlers.MP_JournalEntry = function(data)
    local index = asInt(data.index)
    if type(data.questId) ~= 'string' or index == nil then return end
    -- OT3-1063 (finding 011): a stage credited from someone else's dialogue names its speaker.
    local stamp = (type(data.actor) == 'string' and data.actor ~= '') and { n = data.actor } or nil
    applyJournalEntry(data.questId, index, stamp, data.regress == true)
    questMoved(data.questId)
    stageCameFromServer()
end

handlers.MP_JournalSync = function(data)
    -- One world (OT3-31): every sync is this character's own journal. An older server may
    -- still send `borrowed = false`; it is ignored. (The v1 stash/unstash for visiting another
    -- player's campaign is gone, OT3-298: v2 starts on a fresh data dir, no v1 character
    -- can arrive holding a stashed journal.)
    local player = playerObj()
    local before = {} -- finding 785: what this engine's scripts last ran with
    for q, i in pairs(carry and carry.journal or journal) do before[q] = i end
    -- OT3-454: the same journal as the session that ended (see `carry`)? Then its stages are
    -- a floor, and what the server lacks goes back to it.
    local epoch = type(data.epoch) == 'string' and data.epoch or nil
    local rejoin = carry ~= nil and epoch ~= nil and carry.epoch == epoch
    local floor = {}
    away = rejoin and not mp.isSystem() and { globals = carry.globals, unsent = carry.unsent, scripts = carry.scripts, known = carry.known } or nil -- finding 1158
    if rejoin then
        for q, i in pairs(carry.journal or {}) do floor[q] = i end
        for q, i in pairs(pendingJournal) do floor[q] = math.max(floor[q] or i, i) end
        pendingJournal = {}
    end
    local resend = {}
    -- The dated log first, IN ORDER (ipairs: the server sends it oldest first), so the
    -- journal reads as it was earned; the map below then lands whatever the log lacks and
    -- settles every current stage.
    for _, e in ipairs(data.journalLog or {}) do
        local idx = asInt(e.i)
        if type(e.q) == 'string' and idx and type(e.d) == 'number' then
            -- OT3-278: each isolated: one that throws must not lose the rest or journalSynced.
            guard.entry('JournalSync.log', applyJournalEntry, e.q, idx, { d = asInt(e.d), m = asInt(e.m) or 1, dm = asInt(e.dm) or 1,
                n = type(e.n) == 'string' and e.n or nil, -- OT3-1063 finding 011: the speaker
                quiet = not rejoin }) -- finding 2809: a login brings the journal back, it is no news; a step credited while the line was gone is
        end
    end
    -- OT3-278: a stage this client wrote that the sync does not include yet -- still in the
    -- outbox above the seq the sync names, or observed while we were not connected -- is NEWER
    -- than the server's: the replay is carrying it there. Keep it rather than regress to the
    -- older stage (the engine never reports a stage it already has, so it would stay undone).
    -- Without either, the server's stage wins as before (staff edits, party credit).
    local mine = outbox.pendingBy('JournalEntry', 'questId', data.oseq)
    for questId, index in pairs(data.quests or {}) do
        local idx = asInt(index)
        local held = mine[questId] or (pendingJournal[questId] ~= nil and { index = pendingJournal[questId] }) or nil
        -- The map is the campaign's CURRENT stage, restarts included: authoritative over the
        -- log above, which may hold later stages of a quest that was since restarted.
        if held and type(questId) == 'string' then
            -- OT3-278 outbox: still un-acked here, the replay carries it (not re-sent below).
            journal[questId] = asInt(held.index) or journal[questId]
            print('[mp] journal sync: kept ' .. questId .. ' ' .. tostring(held.index) .. ' over the server\'s ' .. tostring(idx) .. ' (not acknowledged yet)')
        elseif type(questId) == 'string' and idx then
            if floor[questId] ~= nil and floor[questId] > idx then
                -- The server is behind this engine: a stage written while the link was dead.
                -- Raise-only here (the engine keeps its stage), and the stage is said again.
                guard.entry('JournalSync.quests', applyJournalEntry, questId, idx, nil, false)
                resend[questId] = floor[questId]
            else
                guard.entry('JournalSync.quests', applyJournalEntry, questId, idx, nil, true)
            end
        end
    end
    -- Finding 1157: on a reloaded page the tail came out of storage, and this engine never had it: apply it, or
    -- the step done just before the reload is undone here until the next login (the server has it from the replay).
    storedSince = data.oseq
    for _, b in ipairs(outbox.stored('JournalEntry', data.oseq)) do
        local idx = asInt(b.index)
        if type(b.questId) == 'string' and idx then
            guard.entry('JournalSync.stored', applyJournalEntry, b.questId, idx, type(b.actor) == 'string' and { n = b.actor } or nil)
        end
    end
    if rejoin then
        for q, i in pairs(floor) do
            if (data.quests or {})[q] == nil and not mine[q] then resend[q] = i end
        end
    end
    -- The campaign's learned topics (backlog 51), through the same path a live TopicsLearned
    -- takes -- so they land in the baseline and are never re-announced as a discovery.
    -- On a rejoin the baseline is what this engine knew (OT3-454), so a topic learned in the dead
    -- window is neither swallowed into a fresh baseline nor lost: the server's list is applied
    -- over it, and what the server lacks is said again.
    local lostTopics = nil
    if rejoin then for q, i in pairs(carry.own or {}) do ownStage[q] = math.max(ownStage[q] or i, i) end end -- finding 1385
    if rejoin and type(carry.topics) == 'table' then
        knownTopics = carry.topics
        local server = {}
        for _, id in ipairs(type(data.topics) == 'table' and data.topics or {}) do
            if type(id) == 'string' then server[string.lower(id)] = true end
        end
        for id in pairs(carry.topics) do
            if not server[id] and not (baselineTopics and baselineTopics[id]) then
                lostTopics = lostTopics or {}
                lostTopics[#lostTopics + 1] = id
            end
        end
    end
    if type(data.topics) == 'table' then guard.entry('JournalSync.topics', quests.applyTopics, data.topics) end
    for _, b in ipairs(outbox.stored('TopicsLearned', data.oseq)) do guard.entry('JournalSync.storedTopics', quests.applyTopics, b.topics) end -- finding 1157
    if type(data.topicLog) == 'table' then -- OT3-278 (state F4)
        topicLogDue, restoreGone, quests.topicsIn = data.topicLog, 0, nil
        quests.topicsWhole = quests.topicsHad
        quests.topicsOlder = (tonumber(data.topicLogOlder) or 0) > 0 and not quests.topicsHad and {} or nil
        if not deps.restoreOwedFn then guard.entry('JournalSync.topicLog', topicLogTick) end
    end
    if type(data.factionReactions) == 'table' then guard.entry('JournalSync.factionReactions', quests.applyReactions, data.factionReactions, tonumber(data.oseq) or 0) end -- OT3-278 (state F7)
    for _, b in ipairs(outbox.stored('FactionReactions', data.oseq)) do guard.entry('JournalSync.storedReactions', quests.applyReactions, b.list) end -- finding 1507
    outbox.storedTaken('FactionReactions')
    journalSynced = true
    syncEpoch = epoch
    -- OT3-1669 (finding 186): objects that went active before the journal arrived (a relog into the
    -- Heart chamber) are held now, from the journal just restored.
    guard.entry('JournalSync.stageanims', require('scripts.mp.stageanims').recheck, function(q) return journal[q] end)
    for q, i in pairs(journal) do if before[q] ~= i then questMoved(q) end end
    stageCameFromServer()
    carry = nil
    local nResent = 0
    for questId, index in pairs(resend) do
        journal[questId] = index
        journalSent = journalSent + 1
        nResent = nResent + 1
        outbox.send('JournalEntry', { questId = questId, index = index }) -- integration: a one-shot like any stage
    end
    if lostTopics then
        table.sort(lostTopics)
        outbox.send('TopicsLearned', { topics = lostTopics })
    end
    if rejoin then
        print(string.format('[mp] journal sync on rejoin: %s stage(s) kept and sent again, %s topic(s) sent again',
            guard.int(nResent), guard.int(lostTopics and #lostTopics or 0)))
    end
    -- Anything we observed locally before the sync landed is now diffed AGAINST it.
    for questId, index in pairs(pendingJournal) do
        if journal[questId] ~= index then
            journal[questId] = index
            journalSent = journalSent + 1
            outbox.send('JournalEntry', { questId = questId, index = index })
        end
    end
    pendingJournal = {}
    quests.dropBorrowedCurse(player)
    print('[mp] journal sync applied')
end

-- #220: Dagoth Gares' CorprusOnPC runs OnDeath on every client in the cell, so "player->AddSpell
-- Corprus" cursed every guest standing there -- while the A2_2 journal entry, and with it the
-- whole cure, went to the HOST's campaign (v1). Still run on every JournalSync: a character
-- whose own journal never reached the curse (A2_2_6thHouse 50) does not carry it.
function quests.dropBorrowedCurse(player)
    if not player then return end
    pcall(function()
        local spells = types.Actor.spells(player)
        if not spells.corprus then return end
        local q = types.Player.quests(player)['a2_2_6thhouse']
        if q and (q.stage or 0) >= 50 then return end
        spells:remove('corprus')
        print('[mp] corprus: removed a curse from another campaign')
        notice(l10n.msg('cl.quest.curse_lifted'))
    end)
end

-- OT3-356 (s862, s863): the scratch global _mwread.mjs reads opcodes through (wasm-build/mp-scenarios).
-- Its "line ran, scratch stuck at the sentinel, nothing logged" failures could be an inbound
-- update putting the sentinel back; test builds say every inbound value for it.
local WATCHED_GLOBALS = { rent_vos_varo = true }
local function sayWatched(how, name, value, extra) -- called only from test-hook lines (blank in a release bake)
    if type(name) == 'string' and WATCHED_GLOBALS[string.lower(name)] then
        print(string.format('[mp] global %s inbound %s = %s%s', name, how, tostring(value), extra or ''))
    end
end

handlers.MP_GlobalVarUpdate = function(data)
    if type(data.name) ~= 'string' or type(data.value) ~= 'number' then return end
    if notShared(data.name) then return end
    -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
    if WATCHED_GLOBALS[string.lower(data.name)] then
        local okE, had = pcall(function() return globalStore()[data.name] end)
        sayWatched('GlobalVarUpdate', data.name, data.value, string.format(' (seq %s; the engine had %s)', tostring(data.seq), okE and tostring(had) or '?'))
    end
    -- @testhook end
    -- Cache first (echo guard), then write through to the engine. OT3-800: cached under the
    -- lowercased name, the one every later engine report of it is matched by.
    local key = string.lower(data.name)
    globals[key] = data.value
    if type(data.seq) == 'number' then globalSeq[key] = data.seq end
    applying = true
    -- new_index throws when the global does not exist here (mwscriptbindings.cpp:246):
    -- a content mismatch, which must be visible rather than swallowed.
    local ok, err = pcall(function() globalStore()[data.name] = data.value end)
    applying = false
    if not ok then
        print('[mp] global "' .. data.name .. '" not settable here: ' .. tostring(err))
    end
end

-- Phase 4: this CHARACTER's shadowed quest globals, restored at join. They never travel
-- between players (that is what stops two party members at different stages overwriting
-- each other), so this is the only way progress survives a relog or a world hop.
handlers.MP_GlobalVarSync = function(data)
    local n = 0
    -- World-shared globals arrive with the server's stored seq (1.7.1): ours restarts at 1
    -- every session, and a write stamped below the stored one is refused as stale.
    for name, seq in pairs(data.seqs or {}) do
        if type(name) == 'string' and type(seq) == 'number' then
            local key = string.lower(name)
            globalSeq[key] = math.max(globalSeq[key] or 0, seq)
        end
    end
    -- OT3-278: a global this client wrote that the sync does not include yet stays ours.
    -- OT3-800: matched whatever the spelling it was sent under.
    local mine = {}
    for name, pending in pairs(outbox.pendingBy('GlobalVarUpdate', 'name', data.oseq)) do
        if type(name) == 'string' then mine[string.lower(name)] = pending end
    end
    -- Finding 1158: a rejoin on the same page. The engine's scripts ran on while the link was down and nothing
    -- looked at the globals: one that moved since is newer than the server's. It stays and is told.
    local moved = {}
    if away and away.globals then
        for engineName, value in pairs(globalStore()) do
            local key = string.lower(engineName)
            -- OT3-3547: ...also from a write of ours the server has not confirmed: what is sent again is the older value.
            local p, was = mine[key], away.globals[key]
            if p then was = p.value end
            if not notShared(engineName) and (away.unsent[key] or (was ~= nil and was ~= value)) then
                moved[key] = true
                globals[key] = value
                globalName[key] = globalName[key] or engineName
                if not globalQueued[key] then
                    globalQueued[key] = true
                    globalQueue[#globalQueue + 1] = key
                end
            end
        end
        away.globals = nil
    end
    for name, value in pairs(data.globals or {}) do
        local key = type(name) == 'string' and string.lower(name) or name
        -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
        sayWatched('GlobalVarSync', name, value, mine[key] ~= nil and ' (kept ours: pending)' or '')
        -- @testhook end
        if mine[key] ~= nil then
            globals[key] = mine[key].value
            -- ...and its next write is stamped above the replay's, or the server refuses it.
            if type(mine[key].seq) == 'number' then globalSeq[key] = math.max(globalSeq[key] or 0, mine[key].seq) end
        elseif moved[key] then -- finding 1158
        elseif type(name) == 'string' and type(value) == 'number' and not notShared(name) then
            globals[key] = value
            applying = true
            local ok, err = pcall(function() globalStore()[name] = value end)
            applying = false
            if ok then n = n + 1
            else print('[mp] global "' .. name .. '" not restorable here: ' .. tostring(err)) end
        end
    end
    if n > 0 then print('[mp] restored ' .. tostring(n) .. ' character globals') end
    -- s2191: from here on a write is news. Until the first look at the globals (up to a second) one went into the cache untold.
    if not globalsSeeded then
        for engineName, value in pairs(globalStore()) do
            local key = quests.globalKey[engineName]
            if key and globals[key] == nil then
                globals[key] = value
                globalName[key] = globalName[key] or engineName
            end
        end
        globalsSeeded = true
    end
    nextDiffAt = 0 -- and what is written next is told at the next look, not up to a second later
end

-- Phase 4: a one-shot scripted encounter this character was owed. Morrowind fires these
-- once (Azura's Staada, the Tribunal Fabricants), so a player who was not there — or who
-- joined after the fight started — otherwise stands in an empty room with an active quest
-- entry, which is the single most reported co-op quest break.
handlers.MP_QuestSpawn = function(data)
    if type(data.recordId) ~= 'string' then return end
    core.sendGlobalEvent('mpQuestSpawn', {
        recordId = data.recordId, questId = tostring(data.questId or ''), forId = data.forId,
        -- Backlog 214: a client's PlaceAtPC, forwarded with its spot; nil for a replay.
        cellKey = data.cellKey, x = data.x, y = data.y, z = data.z, count = data.count,
        -- OT3-542: a sleeper's attacker (PlaceAtPC on GetPCSleep, a rest ambush) is PRIVATE.
        -- Without these two the peer never remembered the owner, named it with no forId, and the
        -- server made it an ordinary shared actor every bystander saw (s458, s345).
        private = data.private == true or nil, phase = data.phase,
    })
end

-- RUNNING GLOBAL SCRIPTS (backlog 219). Sleepers, VampireCheck, MoveMehra, All_Nerevarine
-- are started once by a script and expected to run for the rest of the game; this engine
-- starts every session with none of them, so a relog silently ended the sleeper dreams and
-- made vampirism unreachable. Diffed every few seconds against the last report and sent as
-- started/stopped; the campaign doc keeps the union and hands it back at join.
-- Nil-guarded: an engine baked before mp.runningGlobalScripts keeps the vanilla behaviour.
local nextScriptsAt = 0
local reportedScripts = nil -- name -> true, as last told to the server
local scriptsReadFailed = false
-- Never persisted: the tutorial's scripts stop themselves and would drag a joiner into chargen;
-- Startup is the engine's own once-per-game entry (main is left alone -- it always runs).
local function scriptIsCampaign(id)
    local l = string.lower(id)
    return l:sub(1, 7) ~= 'chargen' and l ~= 'startup'
end

-- OT3-278: a running global script's locals are this character's quest state (the sleepers'
-- stage, a build-day counter, a writ count). Diffed with the script list and sent per script;
-- the server hands them back with GlobalScriptsSync, restored the moment the script runs again.
local lastScriptVars = {} -- id -> { var -> value } as last sent / restored
local pendingScriptVars = {} -- id -> { var -> value } waiting for the script to be running
local pendingVarsUntil = 0
local MAX_VARS_PER_SCRIPT = 64

local function globalScriptOf(id)
    local ok, script = pcall(function() return world.mwscript.getGlobalScript(id) end)
    if ok and script then return script end
    return nil
end

local function readScriptVars(script)
    local out, n = {}, 0
    pcall(function()
        for k, v in pairs(script.variables) do
            if type(k) == 'string' and type(v) == 'number' and v == v and n < MAX_VARS_PER_SCRIPT then
                out[string.lower(k)] = v
                n = n + 1
            end
        end
    end)
    return out
end

-- `withStage` (finding 986): this look was called by a stage this engine wrote. The script that wrote it set
-- its locals in the same run (WereChangeScript: Journal BM_Ceremony2 10, dreamcount 1), and the pair must not
-- come apart: with the stage and without the local the quest never moves again. They go the stage's way.
local function diffScriptVars(ids, fresh, withStage)
    if mp.isSystem() then return end -- the peer's scripts serve everyone; not kept
    local waiting = outbox.pendingBy('GlobalScriptVars', 'id') -- a later value never overtakes one still held
    for id in pairs(ids) do
        if not pendingScriptVars[id] then
            local script = globalScriptOf(id)
            if script then
                local now = readScriptVars(script)
                local last = lastScriptVars[id] or {}
                local changed, any = {}, false
                for k, v in pairs(now) do
                    if last[k] ~= v then changed[k] = v; any = true end
                end
                lastScriptVars[id] = now
                if any then
                    -- Finding 1156: a new script's go behind its start (the server files none for a script it
                    -- does not know). The rest stay plain: some tick all the time, and a one-shot costs a disk write.
                    local body = { id = id, vars = changed }
                    if fresh[id] or withStage or waiting[id] then outbox.send('GlobalScriptVars', body) else mp.sendEvent('GlobalScriptVars', body) end
                end
            end
        end
    end
    for id in pairs(lastScriptVars) do if not ids[id] then lastScriptVars[id] = nil end end
end

-- Restore what the server kept, once each script is running again (startGlobalScript is queued).
quests.tailVars = {} -- script id -> true: its pending locals include the stored tail's (applyStoredTail)
quests.varsLook = nil -- when restoreScriptVars last ran
local function restoreScriptVars(now)
    -- Finding 1535: the wait is of the time we play. The frame that loads the place we were in comes right after the sync, and on a slow
    -- line it alone is longer than 30 s: the locals were given up before the first look, and the script's zeros filed over them.
    local late = now - (quests.varsLook or now) - 1
    quests.varsLook = now
    if late > 0 then pendingVarsUntil = pendingVarsUntil + late end
    if not next(pendingScriptVars) then return end
    if now > pendingVarsUntil then
        for id in pairs(pendingScriptVars) do print('[mp] global script vars: "' .. id .. '" never started; not restored') end
        pendingScriptVars = {}
        return
    end
    -- Finding 498 (OT3-1882): "the haunting has begun" beside a chest not yet filled is "the bone was taken".
    if deps and deps.farContainersSettledFn and not deps.farContainersSettledFn() then return end
    for id, vars in pairs(pendingScriptVars) do
        local script = globalScriptOf(id)
        local okR, running = pcall(function() return script and script.isRunning end)
        if okR and running then
            local applied = {}
            for k, v in pairs(vars) do
                -- Finding 728: "the moon is red" (bloodmoonScript, TurnMoonRed once). The colour is the engine's
                -- alone and white on every new page: left at 0, the script paints it again. 2 = it is over.
                if id == 'bloodmoonscript' and k == 'doonce' and v == 1 then v = 0 end
                if type(k) == 'string' and type(v) == 'number' then
                    local ok = pcall(function() script.variables[k] = v end)
                    if ok then applied[k] = v end
                end
            end
            lastScriptVars[id] = applied
            pendingScriptVars[id] = nil
            -- Finding 679: this script has what the storage held for it: never again over what it does from here on.
            if quests.tailVars[id] then quests.tailVars[id] = nil; outbox.storedTakenOf('GlobalScriptVars', 'id', id) end
        end
    end
end
quests.restoreScriptVars = restoreScriptVars -- (tests)

-- OT3-1982 (finding 594): THE LOCALS OF A CARRIED ITEM'S SCRIPT ARE THE CHARACTER'S STATE TOO. A save
-- game holds them; the login restore makes new objects, all zero. The Ring of Hircine ends the wolf's
-- form only from its own `usering`, so a relog while it worked left a werewolf for good; the client
-- list turned Audenian Valius's Hunger on its carrier again at every login. All the locals of each
-- scripted item in the pack go out whole when one changed, and come back with GlobalScriptsSync
-- (`items`), set the tick the item is in the pack: MWScript is still held then (restoregate.lua).
do
    -- Set by the engine from the player's own hands, not by the script: true now or not at all (but read()).
    local ENGINE_SET = { onpcequip = true, onpcadd = true, onpcdrop = true, onpchitme = true, onpcrepair = true, onpcsoulgemuse = true }
    local ready = false -- the server's restore set is here: only now is a zero the item's own
    local last = {}     -- record id -> { var -> value } as last filed / restored
    local pending = {}  -- record id -> { var -> value } waiting for the item
    local holder = {}   -- object id -> the character its locals are of; kept over a reset, as the object is
    local nextAt = 0
    local eager = nil -- until when a waiting restore looks at the pack every tick (then every 5 s)

    -- record id -> { obj, script }, or false where two objects share the id: whose locals would it be?
    -- OT3-3590: the same stacks as at the last look (mp.packWatch) are the same handles: only their locals are read again.
    local pack = nil -- { stamp =, items = }
    local function carried()
        local player = playerObj()
        if not player then return nil end
        local okW, stamp = pcall(mp.packWatch, player, false)
        stamp = okW and stamp or nil
        if stamp and pack and pack.stamp == stamp then return pack.items end
        local out, whole = {}, true
        for _, obj in ipairs(types.Actor.inventory(player):getAll()) do
            local ok, script = pcall(world.mwscript.getLocalScript, obj)
            if not ok then whole = false end
            if ok and script then
                local id = string.lower(obj.recordId)
                if out[id] == nil then out[id] = { obj = obj, script = script } else out[id] = false end
            end
        end
        pack = stamp and whole and { stamp = stamp, items = out } or nil
        return out
    end

    -- Finding 981: the clan amulets, the Mazed Band and the Ring of Hircine set OnPCEquip to 0 once
    -- they have asked, still worn, and a save game keeps it. That 0 is the script's and is filed. The
    -- item goes back into the pack with CLEARED, which the equip that follows turns into 0 and not
    -- into 1 (mwlua/types/actor.cpp): the question came again at every login.
    local CLEARED = -1
    local function worn(it)
        local ok, on = pcall(function() return types.Actor.hasEquipped(playerObj(), it.obj) end)
        return ok and on == true
    end

    local function read(it)
        local vars = readScriptVars(it.script)
        local equip = vars.onpcequip
        for name in pairs(ENGINE_SET) do vars[name] = nil end
        if equip == CLEARED or (equip == 0 and worn(it)) then vars.onpcequip = 0 end
        return vars
    end

    local function write(it, vars)
        for k, v in pairs(vars) do
            if type(k) == 'string' and type(v) == 'number' and not ENGINE_SET[k] then
                pcall(function() it.script.variables[k] = v end)
            end
        end
        if vars.onpcequip == 0 then
            pcall(function() it.script.variables.onpcequip = worn(it) and 0 or CLEARED end)
        end
    end

    local function same(a, b)
        for k, v in pairs(a) do if b[k] ~= v then return false end end
        for k in pairs(b) do if a[k] == nil then return false end end
        return true
    end

    -- Finding 2410: these scripts alone put their global back to 0, once the piece is taken off. One given away
    -- while worn (a trade, a letter) takes its script with it: every guard and Ordinator went on attacking for the
    -- uniform the character no longer had, for good. A piece still worn says 1 again the next frame.
    local WORN_SAYS = { ordinatoruniform = 'wearingordinatoruni', legionuniform = 'wearinglegionuni', glovescript = 'tgglove' }
    local function undress()
        local ok, eq = pcall(types.Actor.getEquipment, playerObj())
        if not ok or type(eq) ~= 'table' then return end
        local on = {}
        for _, obj in pairs(eq) do
            local okS, script = pcall(world.mwscript.getLocalScript, obj)
            if not okS then return end
            if script then on[string.lower(script.recordId)] = true end
        end
        local store = globalStore()
        for script, name in pairs(WORN_SAYS) do
            local key = globalName[name] or name
            if not on[script] and store[key] == 1 then
                store[key] = 0
                print('[mp] ' .. key .. ' back to 0: nothing worn says it')
            end
        end
    end

    function quests.itemVarsTick(now)
        if mp.isSystem() then return end
        if next(pending) and not eager then eager = now + 30 end
        if not (next(pending) and now < eager) and now < nextAt then return end
        local me = deps.charIdFn and deps.charIdFn()
        local items = me and carried()
        if not items then return end
        for id, vars in pairs(pending) do
            local it = items[id]
            if it then
                if holder[it.obj.id] == me then
                    -- A dropped connection left the engine and its items running: theirs is the
                    -- newer, and what differs from the server's copy goes out below.
                    last[id] = vars
                else
                    write(it, vars)
                    holder[it.obj.id] = me
                    last[id] = read(it)
                    print('[mp] restore: script locals of ' .. id)
                end
                pending[id] = nil
            end
        end
        if now < nextAt then return end
        nextAt = shared.nextBeat(now, 'itemVars')
        if not ready then return end
        undress()
        -- Finding 172: a script that waits for an answer has filed nothing yet.
        if mp.messageBox then
            local okB, box = pcall(mp.messageBox)
            if okB and box ~= nil then return end
        end
        for id, it in pairs(items) do
            if it and not pending[id] then
                local own = holder[it.obj.id]
                if own ~= nil and own ~= me then -- another character's, on this same page
                    local zero = read(it)
                    for k in pairs(zero) do zero[k] = 0 end
                    zero.onpcequip = nil
                    write(it, zero)
                end
                holder[it.obj.id] = me
                local vars = read(it)
                if next(vars) and not (last[id] and same(vars, last[id])) then
                    last[id] = vars
                    mp.sendEvent('ItemScriptVars', { id = id, vars = vars })
                end
            end
        end
        for id in pairs(last) do
            if items[id] == nil then
                last[id] = nil
                mp.sendEvent('ItemScriptVars', { id = id, vars = {} })
            end
        end
    end

    -- The next tick looks at once: before MWScript is let go, another character's locals are gone.
    function quests.itemVarsReady() ready, nextAt = true, 0 end

    function quests.itemVarsStored(items)
        for id, vars in pairs(items) do
            if type(id) == 'string' and type(vars) == 'table' then pending[string.lower(id)] = vars end
        end
    end

    function quests.itemVarsReset() ready, last, pending, nextAt, eager = false, {}, {}, 0, nil end
end

local function diffGlobalScripts(withStage)
    local ok, list = pcall(mp.runningGlobalScripts)
    if not (ok and type(list) == 'table') then
        if not scriptsReadFailed then
            scriptsReadFailed = true -- once: this runs every 5 s
            print('[mp] global scripts: cannot list running scripts: ' .. tostring(list))
        end
        return
    end
    local now = {}
    -- OT3-285: a client's StartScript of a world-class script still lists it as running here
    -- (the engine adds it, then skips it), but it is the peer's: never put it on the character.
    local client = not mp.isSystem()
    for _, id in ipairs(list) do
        if type(id) == 'string' and scriptIsCampaign(id)
            and not (client and worldScripts[string.lower(id)]) then
            now[string.lower(id)] = true
        end
    end
    -- Finding 469: the record a script was started on (a dialogue result's StartScript: the speaker).
    -- Its orders without a ref mean that NPC, so the relog has to start it there again.
    if client and mp.globalScriptTargets then
        local okT, on = pcall(mp.globalScriptTargets)
        for id, rec in pairs(okT and type(on) == 'table' and on or {}) do
            if type(rec) == 'string' and rec ~= '' and now[string.lower(id)] then now[string.lower(id)] = string.lower(rec) end
        end
    end
    local started, stopped, targets = {}, {}, nil
    for id, on in pairs(now) do
        local was = reportedScripts and reportedScripts[id]
        if not was or (on ~= true and was ~= on) then
            started[#started + 1] = id
            if on ~= true then
                targets = targets or {}
                targets[id] = on
            end
        end
    end
    for id in pairs(reportedScripts or {}) do
        if not now[id] then stopped[#stopped + 1] = id end
    end
    reportedScripts = now
    if #started > 0 or #stopped > 0 then
        outbox.send('GlobalScriptsUpdate', { started = started, stopped = stopped, targets = targets }) -- finding 1156: a one-shot, kept over a reload
    end
    local fresh = {}
    for _, id in ipairs(started) do fresh[id] = true end
    diffScriptVars(now, fresh, withStage) -- OT3-278 (after the list: the server files vars only for listed scripts)
end

-- OT3-153: the class table is off, so the engine runs everything; these client-class ids (the inn
-- publicans' rent scripts, [sharing] ownLocalScripts) are still filed outside a conversation.
handlers.MP_OwnScripts = function(data)
    namedOwnScripts, ownWalk, quests.near = {}, {}, nil
    local n = 0
    for _, id in ipairs(type(data.ids) == 'table' and data.ids or {}) do
        if type(id) == 'string' and id ~= '' then
            namedOwnScripts[string.lower(id)] = true
            n = n + 1
        end
    end
    print('[mp] own scripts: ' .. n .. ' client-class ids filed outside a conversation')
end

-- OT3-282: the server's script-class table, sent first at join in parts 1..parts. Collected and
-- applied once, whole, on the last part (mp.setScriptClasses replaces the table).
local pendingClasses = nil
handlers.MP_ScriptClasses = function(data)
    local part, parts = tonumber(data.part) or 1, tonumber(data.parts) or 1
    if part == 1 or not pendingClasses then pendingClasses = { world = {}, client = {}, both = {}, worldOnActivate = {}, selfGates = {}, refGates = {} } end
    for _, k in ipairs({ 'world', 'client', 'both', 'worldOnActivate', 'selfGates', 'refGates' }) do
        local dst = pendingClasses[k]
        for _, id in ipairs(type(data[k]) == 'table' and data[k] or {}) do
            if type(id) == 'string' and id ~= '' then dst[#dst + 1] = id end
        end
    end
    if part < parts then return end
    local t = pendingClasses
    pendingClasses = nil
    if not guard.entry('ScriptClasses', applyScriptClasses, t) then return end -- OT3-278: said, not thrown
    print(string.format('[mp] script classes: %d world (%d on-activate), %d client, %d both%s%s',
        #t.world, #t.worldOnActivate, #t.client, #t.both,
        #t.selfGates > 0 and (', ' .. #t.selfGates .. ' self-gating') or '',
        #t.refGates > 0 and (', ' .. #t.refGates .. ' ref-gating') or ''))
end

-- Finding 1157: the rest of a stored tail (see outbox.stored), once the whole restore set is here and before
-- MWScript is let go (global.lua MP_RestoreDone): the globals the last lines set and the scripts they started.
function quests.applyStoredTail()
    if mp.isSystem() then return end
    for _, b in ipairs(outbox.stored('GlobalVarUpdate', storedSince)) do
        if type(b.name) == 'string' and type(b.value) == 'number' and not notShared(b.name) then
            globals[string.lower(b.name)] = b.value
            applying = true
            pcall(function() globalStore()[b.name] = b.value end)
            applying = false
        end
    end
    local want, on = {}, {}
    for _, b in ipairs(outbox.stored('GlobalScriptsUpdate', storedSince)) do
        for _, id in ipairs(type(b.stopped) == 'table' and b.stopped or {}) do want[id] = nil end
        for _, id in ipairs(type(b.started) == 'table' and b.started or {}) do
            want[id] = true
            on[id] = type(b.targets) == 'table' and b.targets[id] or nil
        end
    end
    for id in pairs(want) do
        if type(id) == 'string' and scriptIsCampaign(id) then pcall(mp.startGlobalScript, id, nil, nil, on[id]) end
    end
    outbox.storedTaken('GlobalVarUpdate', 'GlobalScriptsUpdate') -- finding 678
    if not next(pendingApply) then outbox.storedTaken('JournalEntry', 'TopicsLearned') end -- (else no player object yet)
    -- Finding 986: and the locals that go with them, over the server's older copy.
    for _, b in ipairs(outbox.stored('GlobalScriptVars', storedSince)) do
        if type(b.id) == 'string' and type(b.vars) == 'table' then
            local id = string.lower(b.id)
            local all = {}
            for k, v in pairs(pendingScriptVars[id] or lastScriptVars[id] or {}) do all[k] = v end
            for k, v in pairs(b.vars) do all[k] = v end
            pendingScriptVars[id] = all
            quests.tailVars[id] = true
            pendingVarsUntil = core.getRealTime() + 30
        end
    end
    guard.step('quests.restoreScriptVars', restoreScriptVars, core.getRealTime())
    -- Finding 1162: and the locals of the objects the closed page's lines and scripts set.
    if deps and deps.memberTailFn then deps.memberTailFn(outbox.pendingMembers(nil, true)) end
    outbox.storedTaken('MemberVarUpdate')
end

handlers.MP_GlobalScriptsSync = function(data)
    if type(data.items) == 'table' and not mp.isSystem() then quests.itemVarsStored(data.items) end -- finding 594
    if type(data.running) ~= 'table' then return end
    if type(data.vars) == 'table' then -- OT3-278
        -- Finding 986: a rejoin on the same page. The script never stopped here, so its own locals are the newer
        -- ones and stay; what differs from the server's copy is said again by the next look.
        local here = {}
        if away and away.scripts then
            local okH, list = pcall(mp.runningGlobalScripts)
            for _, id in ipairs(okH and type(list) == 'table' and list or {}) do
                if type(id) == 'string' and away.scripts[string.lower(id)] then here[string.lower(id)] = true end
            end
        end
        for id, vars in pairs(data.vars) do
            if type(id) == 'string' and type(vars) == 'table' then
                id = string.lower(id)
                if here[id] then lastScriptVars[id] = vars else pendingScriptVars[id] = vars end
            end
        end
        pendingVarsUntil = core.getRealTime() + 30
    end
    local n = 0
    local targets = type(data.targets) == 'table' and data.targets or {} -- finding 469
    -- Finding 1158: a script this page ran to its end is not started again: one whose stop is still in the outbox
    -- (a reloaded page's too), and one that ended while the link was down, which the next report names as stopped.
    local ended = {}
    for _, b in ipairs(outbox.pending('GlobalScriptsUpdate', storedSince)) do
        for _, id in ipairs(type(b.stopped) == 'table' and b.stopped or {}) do ended[string.lower(id)] = true end
        for _, id in ipairs(type(b.started) == 'table' and b.started or {}) do ended[string.lower(id)] = nil end
    end
    if away and away.scripts then
        local okR, list = pcall(mp.runningGlobalScripts)
        if okR and type(list) == 'table' then
            local on = {}
            for _, id in ipairs(list) do if type(id) == 'string' then on[string.lower(id)] = true end end
            for id in pairs(away.scripts) do
                if not on[id] then
                    ended[id] = true
                    reportedScripts = reportedScripts or {}
                    reportedScripts[id] = true
                end
            end
        end
        away.scripts = nil
    end
    for id in pairs(ended) do pendingScriptVars[id] = nil end
    for _, id in ipairs(data.running) do
        if type(id) == 'string' and scriptIsCampaign(id) and not ended[string.lower(id)] then
            local ok, err = pcall(mp.startGlobalScript, id, nil, nil, targets[string.lower(id)])
            if ok then n = n + 1
            else print('[mp] global scripts: could not start "' .. id .. '": ' .. tostring(err)) end
        end
    end
    if n > 0 then print('[mp] started ' .. tostring(n) .. ' campaign global scripts') end
end

-- Finding 130 (OT3-1594): The server's rows (at join). { w = { { from, cellKey, ref, vars = { ... } }, ... } }
handlers.MP_MemberWrites = function(data)
    if mp.isSystem() or type(data) ~= 'table' or type(data.w) ~= 'table' then return end
    local rows = {}
    for _, r in ipairs(data.w) do
        if type(r) == 'table' and type(r.from) == 'string' and type(r.cellKey) == 'string' and type(r.ref) == 'string' and type(r.vars) == 'table' then
            local only, n = {}, 0
            for _, v in ipairs(r.vars) do if type(v) == 'string' then only[string.lower(v)] = true; n = n + 1 end end
            local from = string.lower(r.from)
            local sid = string.match(from, '^script:(.+)$') -- finding 131 (OT3-1595)
            if n > 0 then rows[#rows + 1] = { from = from, script = sid, cellKey = r.cellKey, ref = r.ref, vars = only } end
        end
    end
    crossRows = rows
    print('[mp] member writes: ' .. tostring(#rows) .. ' cross-cell targets')
end

-- Finding 2527: AFTER A DROPPED LINE THE SAME PAGE IS TOLD ITS OWN OLD NUMBERS. Its engine and scripts ran on meanwhile, and what a script
-- did in the last seconds, or in a cell around us beyond the watches of finding 2650, was not filed: the server's record is behind. One object's record (`data.all`, once, before
-- its first local) is held against what the server had when the line dropped (carry.known). The same: nobody else wrote it, the engine keeps
-- its own, and the watch says what is new. Anything else is somebody's word (a friend's step, a repair at the login): all of it is taken, as at any login.
function quests.judgeRecord(obj, data)
    quests.judged = data.all
    local known = away and away.known
    local was = known and known[obj.id]
    if not was then return end
    local cross, news = crossSent[obj.id] or {}, false
    for name, value in pairs(data.all) do
        if was[name] ~= value and cross[name] == nil then news = true end
    end
    if news or data.whole then known[obj.id] = nil end -- a view may hold a part of the record: the cell's state decides
    if news then ownReplayed[obj.id] = nil return end
    local seen, own, watch = ownReplayed[obj.id] or {}, ownKnown[obj.id] or {}, memberWatch[obj.id]
    ownReplayed[obj.id], ownKnown[obj.id] = seen, own
    for name, value in pairs(data.all) do
        seen[name] = true
        if own[name] == nil then
            own[name] = value
            if watch then watch.last[name] = value end
        end
    end
end

-- OT3-3511: A RECORD IN WHICH EVERY NUMBER IS THE ONE WE KNOW THE SERVER TO HOLD (a friend's step credited it live, or we filed it) is no
-- news: where the engine has another by now, the script has moved on where nothing is filed. One that differs is somebody's word, and then all
-- of the record is taken, as above. Asked once for a record, before its first number changes what we know.
function quests.oldNews(all, own)
    if type(all) ~= 'table' then return false end
    if quests.newsAsked ~= all then
        quests.newsAsked, quests.noNews = all, true
        for name, value in pairs(all) do if own[name] ~= value then quests.noNews = false end end
    end
    return quests.noNews
end

handlers.MP_MemberVarUpdate = function(data)
    if type(data.name) ~= 'string' or type(data.value) ~= 'number' then return end
    local obj = data.ref
    if data.net ~= nil and deps.objOfNet then obj = deps.objOfNet(data.net) end
    local okValid, valid = pcall(function() return obj:isValid() end)
    if not (okValid and valid) then return end
    -- OT3-566: on the peer a live write is a human's, forwarded with the cell they named; the
    -- object must be there (a replay of stored state names the cell it was filed under).
    if mp.isSystem() and not data.replay and not shared.inClaimedCell(obj, data.cellKey) then
        print('[mp] memberVar: object is not in the named cell (' .. tostring(data.cellKey) .. ')')
        return
    end
    local script = world.mwscript.getLocalScript(obj)
    if not script then
        print('[mp] memberVar: no local script on ' .. tostring(obj.recordId))
        return
    end
    -- OT3-153: a cell-state REPLAY of a client-class script's local this session already holds
    -- is older than the engine's copy: only this client runs the script, the engine keeps a cell's
    -- locals for the whole session, and the server holds only what this client sent. Applied, it
    -- undid what the script did on the entry frame (a publican's end of rental). The first replay
    -- of a session (after a relog) still restores.
    -- Finding 130 (OT3-1594): this session wrote that local from another cell; the engine's value is
    -- newer than any replay (the cell state filed before, the login restore still queued).
    if data.replay and data.all and quests.judged ~= data.all then quests.judgeRecord(obj, data) end -- finding 2527
    if data.replay and crossSent[obj.id] and crossSent[obj.id][data.name] ~= nil then return end
    local own = ownKnown[obj.id]
    if data.replay then
        local okr, rid = pcall(function() return script.recordId end)
        if okr and isOwnScript(rid) then
            -- per variable: a replay is one call per local
            local seen = ownReplayed[obj.id]
            if seen and seen[data.name] then return end
            if not seen then
                seen = {}
                ownReplayed[obj.id] = seen
            end
            seen[data.name] = true
            if not own then
                own = {}
                ownKnown[obj.id] = own
            end
            if quests.oldNews(data.all, own) then return end
        end
    end
    local watch = memberWatch[obj.id]
    if watch then watch.last[data.name] = data.value end -- never re-diff a network apply
    local xw = obj.id ~= nil and memberWatch['x:' .. tostring(obj.id)] or nil -- finding 131: nor in the cross-cell watch
    if xw then xw.last[data.name] = data.value end
    local ok, err = pcall(function() script.variables[data.name] = data.value end)
    if not ok then
        print('[mp] memberVar "' .. data.name .. '" not settable: ' .. tostring(err))
        return
    end
    if own then own[data.name] = data.value end
    -- Finding 2527: a live word before this object's record has come is the server's too, and no news when the record brings it.
    if not data.replay and away and away.known and away.known[obj.id] then away.known[obj.id][data.name] = data.value end
    memberApplied[obj.recordId .. '.' .. data.name] = data.value
    if data.replay and not mp.isSystem() then -- finding 1450: what the script had played by then
        guard.entry('stageanims.localRestored', require('scripts.mp.stageanims').localRestored, obj, script.recordId, data.name, data.value)
    end
end

-- Our own dialogue or script wrote stage `i` of `q` (or a later one): on this engine, or on the page before a reload (still unheard).
local function ownWrote(q, i)
    if (ownStage[q] or -1) >= i or (carry and carry.own and carry.own[q] or -1) >= i then return true end
    for _, b in ipairs(outbox.pending('JournalEntry')) do
        if string.lower(tostring(b.questId)) == q and (asInt(b.index) or -1) >= i then return true end
    end
    return false
end

handlers.MP_FactionUpdate = function(data)
    local player = playerObj()
    local rank = asInt(data.rank)
    if not player or type(data.factionId) ~= 'string' or rank == nil then return end
    local id = data.factionId
    local reputation = asInt(data.reputation) or 0
    local expelled = data.expelled == true
    if type(data.add) == 'table' and type(data.add.k) == 'string' then
        if giftsHad[data.add.k] then return end
        hadGift(id, data.add.k)
    end
    -- Cache first (echo guard) so the next diff sees no change.
    factions[id] = factionFingerprint(rank, reputation, expelled)
    -- Finding 1282: a friend's step gave us this. The server's numbers may lack what we earned ourselves within the
    -- last second, so the gift is laid on what we have; if that is not what the server holds, the next diff says so.
    local live = type(data.add) == 'table' and types.NPC.getFactionRank(player, id) or 0
    if type(data.add) == 'table' and (live > 0 or data.add.join == true) then
        -- We were thrown out before the gift came, or took that step ourselves (a duel both fight), and our own
        -- engine gave its reward: nothing is added, and what we have is said again if the server holds less.
        if types.NPC.isExpelled(player, id) == true
            or (type(data.add.q) == 'string' and ownWrote(data.add.q, asInt(data.add.i) or 0)) then return end
        local up = math.max(live, 1) + (asInt(data.add.rank) or 0)
        rank = math.max(live, math.min(up, asInt(data.add.max) or up))
        reputation = (types.NPC.getFactionReputation(player, id) or 0) + (asInt(data.add.reputation) or 0)
        data = { reputation = reputation }
    end
    -- joinFaction/setFactionRank/setFactionReputation/expel are all writable from a global
    -- script (mwlua/types/npc.cpp:333/406/443/473 gate on "local scripts may modify only
    -- self"); setFactionRank additionally REQUIRES membership and a 1..ranksCount value.
    local ok, err = pcall(function()
        if rank > 0 then
            types.NPC.joinFaction(player, id)
            types.NPC.setFactionRank(player, id, rank)
        else
            types.NPC.leaveFaction(player, id)
        end
        if data.reputation ~= nil then types.NPC.setFactionReputation(player, id, reputation) end
        if data.expelled ~= nil then
            if expelled then types.NPC.expel(player, id) else types.NPC.clearExpelled(player, id) end
        end
    end)
    if not ok then
        print('[mp] faction apply failed for ' .. id .. ': ' .. tostring(err))
    end
end

-- A topic list from the server (no live sender: the server relays nobody's topics, OT3-51;
-- kept for an older server). quests.applyTopics records them in the local baseline BEFORE
-- adding them, so the next diff does not send them straight back.
-- Finding 2674: the answers older than the sync's, oldest first, in parts.
handlers.MP_TopicLog = function(data)
    local older = quests.topicsOlder
    if not older or not older.at then return end
    older.at = core.getRealTime()
    for _, e in ipairs(type(data.list) == 'table' and data.list or {}) do older[#older + 1] = e end
    if data.last == true then older.done = true end
end

handlers.MP_TopicsLearned = function(data)
    if data.byId ~= nil and data.byId == deps.ownIdFn() then return end -- own echo
    quests.applyTopics(data.topics)
end

-- Finding 2745: a credited friend's own copy of what the line changed between two factions (Vivec's, and the Temple). An older page has it from the next login.
handlers.MP_FactionViews = function(data) quests.applyReactions(data.list) end

handlers.MP_CrimeUpdate = function(data)
    local level = asInt(data.bounty)
    if level == nil then return end
    -- ON THE SIM PEER, A BOUNTY BELONGS TO AN AVATAR, NOT TO US.
    --
    -- The peer has a player object like any client, but it is an idle dummy nobody drives, so
    -- setting the crime level on it made the bounty real for a body no guard would ever have a
    -- reason to arrest. The people who can actually commit crimes here are the avatars, and the
    -- engine's own bounty field is player-only -- hence the MP registry (mwmp/puppets.hpp),
    -- which is what the generalised crime pursuit reads.
    if mp.isSystem() then
        -- Backlog 140: a drop is a paid fine. Record it so witnesses/guards already pursuing
        -- calm down (actors.cpp compares their crime id with the player's paid id); zeroing
        -- the registry alone left them hunting. Keyed per source so a joiner restoring
        -- bounty 0 does not forgive everyone else's crimes.
        local key = data.shared and 'shared' or data.byId or 'none'
        if data.shared then quests.noteAvatarBounty(nil, level)
        elseif data.byId ~= nil then quests.noteAvatarBounty(data.byId, level) end
        local prev = peerLevel[key]
        peerLevel[key] = level
        -- 1.7.0: a player's own fine settles only THEIR crimes (the avatar's paid mark); the
        -- shared record, or a drop nobody can be named for, settles every crime as before.
        local payer = (not data.shared and data.byId ~= nil and deps.avatarObjFn) and deps.avatarObjFn(data.byId) or nil
        if prev ~= nil and level < prev then
            if payer then mp.recordCrimePaid(payer) else mp.recordCrimePaid() end
        end
        -- SHARED CRIME IS ONE RECORD FOR THE PARTY: every client applies it to its own
        -- player, so every avatar here has to carry it too, or the peer's guards hunt only
        -- the one who did it while the clients believe everyone is wanted.
        if data.shared and deps.allAvatarsFn then
            local n = 0
            for _, obj in pairs(deps.allAvatarsFn()) do
                if obj and obj:isValid() then mp.setAvatarBounty(obj, level); n = n + 1 end
            end
            print(string.format('[mp] peer CrimeUpdate shared level=%d avatars=%d', level, n))
            return
        end
        local obj = (data.byId ~= nil and deps.avatarObjFn) and deps.avatarObjFn(data.byId) or nil
        -- crime-law F2: the body files its crime marks under its CHARACTER (they outlive a relog).
        if obj and type(data.ck) == 'string' and data.ck ~= '' and mp.setAvatarKey then
            pcall(mp.setAvatarKey, obj, data.ck)
        end
        print(string.format('[mp] peer CrimeUpdate byId=%s level=%d avatar=%s',
            tostring(data.byId), level, obj and 'yes' or 'NO'))
        if obj then mp.setAvatarBounty(obj, level) end
        return
    end
    local player = playerObj()
    if not player then return end
    if data.byId ~= nil and data.byId == deps.ownIdFn() then return end -- own echo
    -- Finding 2374: pardoned while a guard waits for the fine: his window goes, or it would still take the gold.
    if level == 0 and types.Player.getCrimeLevel(player) > 0 then pcall(function() player:sendEvent('MP_CloseDialogue', { guard = true }) end) end
    bounty = level -- echo guard
    serverBounty = level
    types.Player.setCrimeLevel(player, level) -- global-only setter; we ARE global
end

-- A CHARACTER'S CRIMES ARE PAID (crime-law F2/F4), said by the server, which owns the bounty
-- (quests.ts crimeCleared). The drop inference above needs an earlier figure for that player,
-- and a joiner's bounty arrives in AvatarState, so the first fine after a login calmed nobody.
-- Keyed by character (`ck`): witnesses of a crime this character committed in an earlier
-- session, with an earlier body, calm too. Peer only.
handlers.MP_CrimeCleared = function(data)
    if not mp.isSystem() or type(data) ~= 'table' then return end
    local ck = type(data.ck) == 'string' and data.ck ~= '' and data.ck or nil
    local obj = (data.byId ~= nil and deps.avatarObjFn) and deps.avatarObjFn(data.byId) or nil
    -- A string key needs the engine that knows it (setAvatarKey came with it); an older one
    -- would read a string as "no avatar" and forgive everyone's crimes.
    if ck and mp.setAvatarKey then
        if obj then pcall(mp.setAvatarKey, obj, ck) end
        pcall(mp.recordCrimePaid, ck)
    elseif obj then
        pcall(mp.recordCrimePaid, obj)
    end
    if data.byId ~= nil then
        peerLevel[data.byId] = 0
        quests.noteAvatarBounty(data.byId, 0)
        if obj then pcall(mp.setAvatarBounty, obj, 0) end
        -- F4: witnesses that fought this thief on its own client's claim (no crime id here).
        if deps.crimeCalmFn then pcall(deps.crimeCalmFn, data.byId, obj) end
    end
    print(string.format('[mp] peer CrimeCleared byId=%s key=%s avatar=%s', tostring(data.byId),
        ck and 'yes' or 'no', obj and 'yes' or 'NO'))
end

-- REJOIN RESTORE for standing. The server records faction rank/reputation/expulsion and
-- crime bounty on the character doc and sends the whole doc back as playerRecord — but
-- nothing ever applied them, so "your standing follows you" was written-only: recorded on
-- the way out, silently dropped on the way in.
--
-- Deliberately reuses the live appliers rather than repeating the engine calls, so the
-- restore path cannot drift from the update path (and inherits the same echo-guard caching,
-- which is what stops the first diff after a join re-uploading everything we just applied).
function quests.restoreStanding(record, since)
    if type(record) ~= 'table' then return end
    -- OT3-278: a faction change or bounty still in the outbox is newer than the doc's.
    local mineF = outbox.pendingBy('FactionUpdate', 'factionId', since)
    for id, st in pairs(record.factions or {}) do
        if type(st) == 'table' and not mineF[id] then
            handlers.MP_FactionUpdate({
                factionId = id, rank = st.rank,
                reputation = st.reputation, expelled = st.expelled,
            })
        end
    end
    if record.bounty ~= nil and not outbox.hasPending('CrimeUpdate', since) then handlers.MP_CrimeUpdate({ bounty = record.bounty }) end
    -- Finding 1157: and one out of a reloaded page's storage is applied here, not only kept.
    for _, b in ipairs(outbox.stored('FactionUpdate', since)) do handlers.MP_FactionUpdate(b) end
    local crimes = outbox.stored('CrimeUpdate', since)
    if #crimes > 0 then handlers.MP_CrimeUpdate({ bounty = crimes[#crimes].bounty }) end
    outbox.storedTaken('FactionUpdate', 'CrimeUpdate') -- finding 678: here, the record can land after RestoreDone
    -- Finding 1385: the record's numbers have a friend's credit in. Where ours stand over them, because the server has not heard
    -- them yet, the credit is laid on ours, and the sum is said behind what is waiting.
    for _, g in ipairs(type(record.standings) == 'table' and record.standings or {}) do
        local id, st = g.factionId, type(g.factionId) == 'string' and (record.factions or {})[g.factionId]
        if type(g.k) == 'string' and type(g.add) == 'table' and st and not giftsHad[g.k] then
            local mine, theirs = mineF[id], false
            for _, k in ipairs(mine and type(mine.had) == 'table' and mine.had or {}) do theirs = theirs or k == g.k end
            local player = playerObj()
            local live = player and types.NPC.getFactionRank(player, id) or 0
            if not mine or theirs or not (live > 0 or g.add.join == true) then
                hadGift(id, g.k)
            else
                g.add.k = g.k
                handlers.MP_FactionUpdate({ factionId = id, rank = st.rank, reputation = st.reputation, expelled = st.expelled, add = g.add })
                local rank, rep = types.NPC.getFactionRank(player, id) or 0, types.NPC.getFactionReputation(player, id) or 0
                local out = types.NPC.isExpelled(player, id) == true
                if rank ~= mine.rank or rep ~= mine.reputation then sayFaction(id, rank, rep, out) end
                factions[id] = factionFingerprint(rank, rep, out)
            end
        end
    end
end

handlers.MP_DialogueLockResult = function(data)
    local obj = data.ref
    -- A net-addressed NPC comes back as its net id (quests.ts refBody), not a GObject.
    if type(obj) == 'number' and deps.objOfNet then obj = deps.objOfNet(obj) end
    local okValid, valid = pcall(function() return obj:isValid() end)
    if not (okValid and valid) then return end
    -- OT3-278 (dialogue F8): the server ended a conversation that sent nothing for a long
    -- time. Say so, close the window and release as Goodbye does: the release sends what the
    -- conversation agreed (disposition, Fight/Flee), which the server still admits for a while.
    if data.reason == 'idle' and not data.granted and lockHeld and lockHeld:isValid() and lockHeld.id == obj.id then
        notice(l10n.msg('cl.dialogue.idle', { name = refName(obj) }))
        local player = playerObj()
        if player then pcall(function() player:sendEvent('MP_CloseDialogue', {}) end) end
        quests.releaseLock('idle')
        return
    end
    -- OT3-352 (s340): the answer to one of our RELEASES is never the answer to a request. At
    -- 1-2 fps a 'noopen' release and the late re-run activation's new request crossed: this ack
    -- was taken as the refusal of the new request, and the grant that followed was ignored.
    if data.released then return end
    if not lockPending or lockPending.id ~= obj.id then
        -- A grant nobody waits for any more (we asked for someone else, or let go): give it
        -- back, or the server holds -- and parks the NPC for everyone -- a conversation this
        -- client does not know it has, which no Goodbye will ever release.
        if data.granted and not (lockHeld and lockHeld:isValid() and lockHeld.id == obj.id) then
            local a = npcAddr(obj)
            if a then mp.sendEvent('DialogueLock', { ref = a.ref, net = a.net, cellKey = deps.ownCellKeyFn(), want = false }) end
        end
        return -- a want=false acknowledgement, or a result we no longer care about
    end
    lockPending = nil
    local forced = lockForced
    lockForced = false
    if data.granted then
        lockHeld = obj
        lockAllowOnce = not forced and obj.id or nil
        local player = playerObj()
        local okd, d = pcall(function() return player and types.NPC.getBaseDisposition(obj, player) or nil end)
        lockDisposition, quests.talkTold = (okd and type(d) == 'number') and d or nil, nil
        lockAi = deps.aiSettingsFn and deps.aiSettingsFn(obj) or nil
        lockMc = deps.mercantileFn and deps.mercantileFn(obj) or nil
        armLockWatch(obj)
        mirrorLock({ ref = obj.recordId, granted = true })
        -- Finding 1433: granted = the simulator's actor does not fight us. A fight our copy still holds
        -- would have the engine answer "in combat", and no window opens.
        if not forced and mp.endFightWithUs then
            local okE, ended = pcall(mp.endFightWithUs, obj)
            if okE and ended == true then print('[mp] dialogue granted: our copy of ' .. tostring(obj.recordId) .. ' still fought us, ended') end
        end
        -- Re-run the activation we cancelled; this time the handler lets it through. A forced
        -- greeting's window is already open: nothing to re-run.
        if player and not forced then
            lockGrantedAt = core.getRealTime()
            lockGrantFrames = 0
            obj:activateBy(player)
        end
    else
        -- A forced greeting on an NPC someone else holds: the window is open on our screen
        -- with no right to its results. Shut it; the notice says why.
        if forced then
            local player = playerObj()
            if player then pcall(function() player:sendEvent('MP_CloseDialogue', {}) end) end
        end
        -- OT3-278 (dialogue F6): fighting another player; nobody talks to it until that ends.
        if data.reason == 'busy_combat' then
            mirrorLock({ ref = obj.recordId, granted = false, reason = 'busy_combat' })
            notice(l10n.msg('cl.dialogue.busy_combat', { name = refName(obj) }))
            return
        end
        -- OT3-273: not "talking to someone else": absent in the story this player is in.
        if data.reason == 'absent_in_phase' then
            mirrorLock({ ref = obj.recordId, granted = false, reason = 'absent_in_phase' })
            notice(l10n.msg('cl.dialogue.absent_in_phase', { name = refName(obj) }))
            if deps.phaseRefusedFn then deps.phaseRefusedFn(refName(obj)) end
            return
        end
        local holder = data.holderId and deps.rosterNameFn and deps.rosterNameFn(data.holderId)
        local whoArg = holder or (data.holderId and l10n.msg('cl.who.player', { id = string.format('%.0f', data.holderId) }))
            or l10n.msg('cl.who.someone_else')
        local who = type(whoArg) == 'table' and whoArg.text or whoArg
        mirrorLock({ ref = obj.recordId, granted = false,
            holderId = data.holderId and string.format('%.0f', data.holderId) or nil, holder = who })
        notice(l10n.msg('cl.dialogue.held', { name = refName(obj), who = whoArg }))
    end
end

-- OT3-95 (ScriptNote 'scriptactivate'): this client activated an object whose local script is
-- WORLD-class. The script does not run here, so the holder must see the activation.
function quests.noteScriptActivate(n)
    if n.ref == nil or type(n.cellKey) ~= 'string' or n.cellKey == '' then return end
    local a = noteAddr(n.ref)
    if not a then print('[mp] script activate: object has no wire address, not forwarded (' .. n.cellKey .. ')') return end
    mp.sendEvent('ScriptActivate', { ref = a.ref, net = a.net, cellKey = n.cellKey })
end

-- OT3-290 (ScriptNote 'defaultactivate', sim peer): a world script asked for the default
-- action of its object (Activate), or did not take a forwarded activation. That action is the
-- activating player's: the server has their client run it (MP_ScriptDefaultActivate).
function quests.noteDefaultActivate(n)
    if not mp.isSystem() then return end
    if n.ref == nil or type(n.cellKey) ~= 'string' or n.cellKey == '' then return end
    local a = noteAddr(n.ref)
    if not a then print('[mp] default activation: object has no wire address, not sent (' .. n.cellKey .. ')') return end
    mp.sendEvent('ScriptDefaultActivate', { ref = a.ref, net = a.net, cellKey = n.cellKey, by = causerArg(n.by) })
end

-- OT3-292 (ScriptNote 'clientstartscript', sim peer): a world script started a CLIENT-class
-- global script; the causing player's client runs it (server: quests.ts peerScriptStart).
function quests.notePeerStartScript(n)
    if not mp.isSystem() then return end
    if type(n.recordId) ~= 'string' or n.recordId == '' then return end
    -- `x->StartScript`: the target (a content ref) travels so the client runs it on its x.
    local ev = { script = n.recordId, by = causerArg(n.by) }
    if n.ref ~= nil and type(n.cellKey) == 'string' and n.cellKey ~= '' then
        ev.ref = n.ref
        ev.cellKey = n.cellKey
    end
    mp.sendEvent('PeerScriptStart', ev)
end

-- OT3-95 (ScriptNote 'startscript'): this client started a WORLD-class global script, which
-- only the peer runs.
function quests.noteStartScript(n)
    if type(n.recordId) ~= 'string' or n.recordId == '' then return end
    mp.sendEvent('ScriptStart', { script = n.recordId })
end

-- OT3-95: scripts this engine ran that the class table does not name. The sweep fails on the line.
function quests.reportUnclassifiedScripts()
    if not mp.takeUnclassifiedScripts then return end
    local ok, ids = pcall(mp.takeUnclassifiedScripts)
    if not ok or not ids then return end
    for _, id in ipairs(ids) do print('[mp] UNCLASSIFIED SCRIPT ' .. tostring(id)) end
end

-- OT3-451 (mwscript #13, the OT3-440 census), sim peer only: the scripts this engine ran with no
-- causer, counted per id by the engine (mwmp noteScriptRun), reported every SCRIPT_RUNS_EVERY
-- seconds as PeerScriptRuns { runs = { [id] = n } } (server: quests.ts peerScriptRuns), at most
-- SCRIPT_RUNS_BATCH ids per event.
local SCRIPT_RUNS_EVERY, SCRIPT_RUNS_BATCH = 10, 500
local scriptRunsAt
function quests.reportScriptRuns(now)
    if not mp.isSystem() or not mp.takeScriptRuns then return end
    if scriptRunsAt and now - scriptRunsAt < SCRIPT_RUNS_EVERY then return end
    scriptRunsAt = now
    local ok, runs = pcall(mp.takeScriptRuns)
    if not ok or type(runs) ~= 'table' then return end
    local batch, n = {}, 0
    for id, c in pairs(runs) do
        batch[id], n = c, n + 1
        if n >= SCRIPT_RUNS_BATCH then
            mp.sendEvent('PeerScriptRuns', { runs = batch })
            batch, n = {}, 0
        end
    end
    if n > 0 then mp.sendEvent('PeerScriptRuns', { runs = batch }) end
end

-- OT3-566: how far from the object the activating player's body may stand. Vanilla activation is
-- a hand's reach; Telekinesis tops out near 2200 units (the server's REACH_FAR is 3000).
-- (a module field, not a local: the chunk's local count is near the 5.4 compiler's limit)
quests.SCRIPT_ACTIVATE_REACH = 3000
-- The holder's half of a forwarded world-script activation (server: quests.ts scriptActivate).
handlers.MP_ScriptActivate = function(data)
    if not mp.isSystem() or not mp.activateForScript then return end
    local obj = data.ref
    if data.net ~= nil and deps.objOfNet then obj = deps.objOfNet(data.net) end
    local okValid, valid = pcall(function() return obj:isValid() end)
    if not (okValid and valid) then
        print('[mp] script activate: object not here (' .. tostring(data.cellKey) .. ')')
        -- OT3-290: no script here to run it, so the player activates it as in single player.
        if data.ref ~= nil or data.net ~= nil then
            mp.sendEvent('ScriptDefaultActivate', { ref = data.ref, net = data.net, cellKey = data.cellKey,
                by = causerArg(data.by) })
        end
        return
    end
    -- OT3-566: the object must be in the cell the activating player named, and their body within
    -- reach of it. Nothing is handed back: the claim was false, there is no default action to run.
    local body = data.by ~= nil and deps.avatarObjFn and deps.avatarObjFn(data.by) or nil
    if not shared.inClaimedCell(obj, data.cellKey) or shared.bodyWithin(body, obj, quests.SCRIPT_ACTIVATE_REACH) == false then
        print('[mp] script activate: object is not in reach of player ' .. tostring(data.by) .. ' (' .. tostring(data.cellKey) .. ')')
        return
    end
    -- OT3-283: `by` (the activating player) is the causer of the script run that consumes
    -- this activation (mwmp/luabindings.cpp activateForScript).
    local ok, err = pcall(mp.activateForScript, obj, causerArg(data.by))
    if not ok then print('[mp] script activate failed: ' .. tostring(err)) end
end

-- A world-class global script a client started: the peer runs it.
handlers.MP_ScriptStart = function(data)
    if not mp.isSystem() or type(data.script) ~= 'string' then return end
    -- OT3-283: the player who started it is its causer for as long as it runs.
    local ok, err = pcall(mp.startGlobalScript, data.script, causerArg(data.by))
    if not ok then print('[mp] script start "' .. data.script .. '" failed: ' .. tostring(err)) end
end

-- OT3-290: the activating player's half of a world script's default action (server: quests.ts
-- defaultActivate). Runs the standard activation directly (mp.runDefaultActivation), so it is
-- not forwarded to the peer again: no loop.
handlers.MP_ScriptDefaultActivate = function(data)
    if mp.isSystem() or not mp.runDefaultActivation then return end
    local obj = data.ref
    if data.net ~= nil and deps.objOfNet then obj = deps.objOfNet(data.net) end
    local okValid, valid = pcall(function() return obj:isValid() end)
    -- One line per default action (rare): s211 could not tell "never arrived" from "arrived
    -- for an object this client cannot resolve" from "ran and opened nothing".
    if not (okValid and valid) then
        print('[mp] default activation: object not here (' .. tostring(data.cellKey) .. ')')
        return
    end
    local okL, locked = pcall(function() return types.Lockable.objectIsInstance(obj) and types.Lockable.isLocked(obj) end)
    print(string.format('[mp] default activation: %s locked=%s', tostring(obj.recordId), okL and tostring(locked) or '?'))
    local ok, err = pcall(mp.runDefaultActivation, obj)
    if not ok then print('[mp] default activation failed: ' .. tostring(err)) end
end

-- OT3-292: a client-class global script a world script on the peer started for this character.
handlers.MP_ClientScriptStart = function(data)
    if mp.isSystem() or type(data.script) ~= 'string' or data.script == '' then return end
    -- OT3-292: `x->StartScript` on the peer names x; it runs on this client's copy of x. An x
    -- this client does not have starts it untargeted (as the peer's own fallback would).
    local target = nil
    if data.ref ~= nil then
        local okV, valid = pcall(function() return data.ref:isValid() end)
        if okV and valid then target = data.ref
        else print('[mp] client script start "' .. data.script .. '": target not here (' .. tostring(data.cellKey) .. ')') end
    end
    local ok, err = pcall(mp.startGlobalScript, data.script, nil, target)
    if not ok then print('[mp] client script start "' .. data.script .. '" failed: ' .. tostring(err)) end
end

quests.handlers = handlers

-- ================================================================== lifecycle

-- player.lua: a Dialogue/Container window opened on `obj`. The lock we hold on it is in use.
function quests.onLockWindowOpened(obj)
    if lockHeld and obj and lockHeld.id == obj.id then lockGrantedAt = nil end
end

-- Is `obj` still by us? The same room, or outdoors a few steps off (a cell's edge lies between).
function quests.stillBy(obj)
    local player, STILL_BY = playerObj(), 1024
    local ok, by = pcall(function()
        local a, b = obj.cell, player.cell
        if a.isExterior ~= b.isExterior then return false end
        if not a.isExterior then return a.name == b.name end
        local d = obj.position - player.position
        return d.x * d.x + d.y * d.y + d.z * d.z <= STILL_BY * STILL_BY
    end)
    return ok and by == true
end

function quests.onCellChanged()
    -- Walking away ends the conversation (the server releases on cell change too).
    if lockHeld then quests.releaseLock('cellchange') end
    -- Finding 2522: and one still asked for. A script or a door took us away between the click and the answer, and the window opened with
    -- somebody in another place. Over a cell's edge they stand by us yet: asked again. (A window a script has opened is there already:
    -- its answer is still wanted.)
    if lockPending and not lockForced then
        quests.askAgain = { obj = lockPending, till = core.getRealTime() + 5 }
        lockPending = nil
    end
    quests.askAfterStep()
end
-- Not before the server has heard of the step: it lets go of every conversation then, the one asked for in the new cell too, and we
-- would believe that we have it. player.lua says the cell, a frame after we have seen it here, and then calls cellTold.
function quests.cellTold(cellKey)
    quests.toldCell = cellKey
    quests.askAfterStep()
end
function quests.askAfterStep()
    local a = quests.askAgain
    if not a or quests.toldCell ~= deps.ownCellKeyFn() then return end
    quests.askAgain = nil
    if lockPending or lockHeld or core.getRealTime() > a.till then return end
    local ok, valid = pcall(function() return a.obj:isValid() end)
    if ok and valid and quests.stillBy(a.obj) then requestLock(a.obj) end
end

-- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
-- Finding 711: for the scenarios only. The page reads none of it, and a player paid for it twice a second.
local function mirror()
    local j = {}
    for id, idx in pairs(journal) do j[id] = idx end
    mp.set('journal', json.encode(j))
    -- WHAT THIS CLIENT APPLIED BECAUSE SOMEONE ELSE LEARNED IT. The receiving half of topic
    -- sync has no other outward signal at all: addTopic leaves nothing a script can read back,
    -- so "B got the topic" was previously unassertable and the whole feature went unproven.
    -- Published on the ordinary mirror beat rather than at apply time, so a burst of topics
    -- costs one message rather than one each.
    mp.set('topicsApplied', json.encode(appliedTopics))
    mp.set('journalSynced', tostring(journalSynced))
    mp.set('journalSent', string.format('%.0f', journalSent))
    -- The ENGINE's own journal (types.Player.quests pairs over MWBase::Journal), not our
    -- cache: scenarios assert the real game state, and the two disagreeing is a bug.
    local engineJournal = {}
    local player0 = playerObj()
    if player0 then
        local okj = pcall(function()
            for id, quest in pairs(types.Player.quests(player0)) do
                engineJournal[id] = quest.stage
            end
        end)
        if not okj then engineJournal = {} end
    end
    mp.set('journalEngine', json.encode(engineJournal))
    local g = {}
    for name, value in pairs(globals) do g[name] = value end
    mp.set('globalVars', json.encode(g))
    local f = {}
    for id, fp in pairs(factions) do f[id] = fp end
    mp.set('factions', json.encode(f))
    mp.set('bounty', bounty and string.format('%.0f', bounty) or '')
    if lastLockMirror == nil then mp.set('dialogueLock', '') end
    -- NPC records in our own cell, sorted: gives the scenarios a deterministic, shared
    -- target to lock (world.activeActors order differs per client).
    local player = playerObj()
    local names = {}
    if player and player.cell then
        local ok, list = pcall(function() return player.cell:getAll(types.NPC) end)
        if ok then
            local seen = {}
            for _, obj in ipairs(list) do
                if obj.contentFile and not seen[obj.recordId]
                    and not (deps.isMpPuppetFn and deps.isMpPuppetFn(obj)) then
                    seen[obj.recordId] = true
                    names[#names + 1] = obj.recordId
                end
            end
            table.sort(names)
        end
    end
    mp.set('cellNpcs', json.encode(names))
    mp.set('memberVars', json.encode(memberApplied))
    -- Scripted content objects in our cell (recordId -> first local var name), so a
    -- scenario can pick a MemberVarUpdate target that exists on BOTH clients. Walking
    -- every object in an exterior cell is not free: refresh it on a slow timer.
    local scripted = scriptedCache
    if player and player.cell and core.getRealTime() >= scriptedAt then
        scriptedAt = core.getRealTime() + SCRIPTED_SCAN_INTERVAL
        scripted = {}
        local okc, list = pcall(function() return player.cell:getAll() end)
        if okc then
            for _, obj in ipairs(list) do
                if obj.contentFile and not scripted[obj.recordId] then
                    local oks, script = pcall(function() return world.mwscript.getLocalScript(obj) end)
                    if oks and script then
                        for varName in pairs(script.variables) do
                            scripted[obj.recordId] = varName
                            break
                        end
                    end
                end
            end
        end
        scriptedCache = scripted
    end
    mp.set('cellScripted', json.encode(scripted))
end
-- @testhook end

-- PAST CHARGEN, EVERYTHING THE CENSUS EXIT GIVES. CharGenDoorExitCaptain is the one place
-- vanilla re-enables the menus, and nothing re-runs it: a character whose windows went missing
-- (chargen's disallowAll never undone, or a toggleVisible hide that settings.cfg keeps across
-- reloads -- see mp.allowAllWindows) stayed that way, with the console off in MP. Re-applied
-- every connection, so an already-stuck character is repaired on its next join. The package:
-- Sellus hands it over once (journal 0 -> 1) and every later "duties" line adds nothing, so a
-- character at stage 1 without it can never get it again. Finding 2067: nor at 2, 5, 10 or 11, which asking the
-- way to Caius writes; from 12 on he has had it. Run a beat after chargenReported so
-- the restore's moveInto has landed (end-of-frame) before countOf reads the pack.
local EXIT_REPAIR_DELAY = 2
local exitRepairAt = nil -- false = done for this connection
local function repairChargenExit(player)
    mp.allowAllWindows()
    local q = types.Player.quests(player)['a1_1_findspymaster']
    local inv = types.Actor.inventory(player)
    if q and q.stage >= 1 and q.stage < 12 and inv:countOf('bk_a1_1_caiuspackage') == 0 then
        print('[mp] chargen repair: re-granting the package for Caius')
        world.createObject('bk_a1_1_caiuspackage'):moveInto(inv)
    end
end

local function exitRepairTick(now)
    if not (deps.chargenReportedFn and deps.chargenReportedFn()) then exitRepairAt = nil; return end
    if exitRepairAt == false then return end
    exitRepairAt = exitRepairAt or now + EXIT_REPAIR_DELAY
    if now < exitRepairAt then return end
    local player = playerObj()
    if not player then return end
    exitRepairAt = false
    local ok, err = pcall(repairChargenExit, player)
    if not ok then print('[mp] chargen repair failed: ' .. tostring(err)) end
end

-- Finding 2667: WHAT A LINE TAKES AND WHAT IT GIVES FOR IT GO OUT TOGETHER, WITH A STAGE OR WITHOUT ONE. A payment is declared within a
-- quarter of a second (finding 090). What was bought (Bols Indalen's order, a slave, the pardon of a guild) is a local, a global or a
-- faction's word, and waited for its own beat, up to 1 s, a script up to 5 s: a page closed in between had paid for nothing. So a script
-- that moves something into or out of the player's pack is looked after as one that writes a stage is, at most twice a second.
-- WHOSE LOSS COUNTS DECIDES THE ORDER. Taken from the player: what it bought goes first. Given to the player: the pack goes first and the
-- script's "I have given it" three frames later, or a page closed in between never gets the thing (finding 1618). THREE, NOT TWO: MP_BodyNow
-- arrives in the next frame, the player script looks after that one, and its word reaches the outbox at the head of the third.
quests.packAsked = {} -- 'gave' / 'took' -> the player script was told since the last look
function quests.packByScript(container, added)
    if mp.isSystem() then return end
    local ok, mine = pcall(function() return types.Player.objectIsInstance(container) end)
    if not (ok and mine) then return end
    local kind = added and 'gave' or 'took'
    if not quests.packAsked[kind] then
        quests.packAsked[kind] = true
        pcall(function() container:sendEvent('MP_BodyNow', { took = not added or nil }) end) -- the pack is looked at now
    end
    quests.paid = added and (quests.paid or 3) or 0
end

function quests.tick(now)
    guard.step('quests.exitRepairTick', exitRepairTick, now)
    guard.step('quests.restoreScriptVars', restoreScriptVars, core.getRealTime())
    guard.step('quests.itemVarsTick', quests.itemVarsTick, now) -- finding 594
    guard.step('quests.topicLogTick', topicLogTick) -- finding 599
    if next(pendingApply) and playerObj() then
        local retry = pendingApply
        pendingApply = {}
        -- OT3-278: each isolated: one that throws must not lose the entries after it.
        for _, e in ipairs(retry) do guard.entry('quests.pendingApply', applyJournalEntry, e.q, e.i, e.stamp, e.regress) end
    end
    if quests.paid and quests.paid > 0 then quests.paid = quests.paid - 1 end -- finding 2667
    local withStage = journalSynced and (stageWritten or (quests.paid == 0 and math.abs(now - (quests.paidAt or -1)) >= 0.5))
    if withStage then
        quests.paid, quests.paidAt, quests.packAsked = nil, now, {}
        stageWritten, nextDiffAt, nextScriptsAt = false, 0, 0 -- finding 1156
        local player = playerObj()
        if player then pcall(function() player:sendEvent('MP_BodyNow', {}) end) end -- finding 987
        for _, watch in pairs(memberWatch) do watch.nextPoll = 0 end -- finding 1162
        ownScanAt = 0 -- finding 2540: and what it told somebody here whom we have not looked at yet (wildhuntStartScript: BM_WildHunt 20, then Hircine's `speech`)
    end
    -- Finding 1440: ten times a second. The gold of a fine goes out at once; a page closed before the bounty did stayed wanted.
    if now >= nextCrimeAt or nextCrimeAt - now > 1 then
        nextCrimeAt = now + 0.1
        guard.step('quests.diffCrime', diffCrime)
    end
    if now >= nextDiffAt then
        nextDiffAt = shared.nextBeat(now, 'diffs')
        guard.step('quests.diffGlobals', diffGlobals)
        guard.step('quests.diffFactions', diffFactions)
        guard.step('quests.diffTopics', diffTopics)
        guard.step('quests.tellWrittenEntries', tellWrittenEntries)
    end
    if journalSynced then guard.step('quests.diffReactions', quests.diffReactions, now, withStage) end -- OT3-278 (state F7)
    if now >= nextScriptsAt then
        nextScriptsAt = shared.nextBeat(now, 'scripts')
        guard.step('quests.diffGlobalScripts', diffGlobalScripts, withStage)
    end
    if lockGrantedAt then
        lockGrantFrames = lockGrantFrames + 1
        if lockGrantFrames >= LOCK_OPEN_MIN_FRAMES and now - lockGrantedAt > LOCK_OPEN_TIMEOUT then
            print('[mp] dialogue lock: no window opened within ' .. LOCK_OPEN_TIMEOUT .. ' s and '
                .. lockGrantFrames .. ' frames of the grant, releasing')
            quests.releaseLock('noopen')
        end
    end
    guard.step('quests.tickMemberVars', tickMemberVars, now)
    guard.step('quests.tellTalkSoFar', quests.tellTalkSoFar, now) -- finding 2668
    guard.step('quests.releaseClicks', releaseClicks)
    -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
    if now - lastMirror >= MIRROR_INTERVAL then
        lastMirror = now
        guard.step('quests.mirror', mirror)
    end
    -- @testhook end
end

function quests.reset()
    -- Finding 1385: a promotion of the last second has not been looked at, and the record would take it back at the reconnect.
    if factionsSeeded and not mp.isSystem() then guard.step('quests.diffFactions', diffFactions) end
    if bounty ~= nil and not mp.isSystem() then guard.step('quests.diffCrime', diffCrime) end -- finding 1440: nor a fine
    if journalSynced then guard.step('quests.diffReactions', quests.diffReactions, 0, true) end -- finding 1507
    -- OT3-454: what this session's engine had, for the rejoin's sync. Only from a synced
    -- session (reset runs on every non-Joined state; the later ones carry nothing new).
    if journalSynced then
        -- Finding 1158: a global seen but not sent yet is not known to the server either.
        for _, name in ipairs(globalQueue) do globals[name] = nil end
        for id, vars in pairs(away and away.known or {}) do -- finding 2527: no record has come for these since the drop before
            local own = ownKnown[id] or {}
            for name, value in pairs(vars) do if own[name] == nil then own[name] = value end end
            ownKnown[id] = own
        end
        carry = { journal = journal, topics = knownTopics, epoch = syncEpoch, globals = globalsSeeded and globals or nil,
            unsent = globalQueued, scripts = reportedScripts, own = ownStage, known = ownKnown }
        globalQueue, globalQueued = {}, {}
    elseif carry then
        -- Finding 1505: a redial goes through several states and each of them resets. A stage written after the line had
        -- dropped (a script's timer, the last click before the page paused) was forgotten at the next one, and the sync walked the engine back.
        for q, i in pairs(pendingJournal) do carry.journal[q] = i end
        for q, i in pairs(ownStage) do carry.own[q] = i end
    end
    syncEpoch = nil
    knownTopics = nil -- re-baseline on the next world; never replay a set across a switch
    topicLogDue, quests.topicsOlder, quests.topicsIn = nil, nil, nil -- finding 599: the next sync brings it again
    quests.topicRead = {} -- finding 2024
    journal = {}
    applied = {}
    journalSent = 0
    journalSynced = false
    pendingJournal = {}
    pendingApply = {}
    globals = {}
    globalSeq = {}
    globalsSeeded = false
    factions = {}
    factionsSeeded = false
    reportedScripts = nil -- the next world hears the full running list again
    lastScriptVars = {} -- finding 986: and their locals; what went into a dead link was never heard
    quests.tailVars = {}
    quests.angry = {}
    stageWritten = false
    quests.itemVarsReset() -- finding 594
    bounty = nil
    memberWatch = {}
    memberApplied = {}
    ownKnown = {}
    cellStateAt = {}
    ownStage = {}
    ownReplayed = {}
    namedOwnScripts, ownWalk, quests.near, quests.clickDoors, quests.stageDoor = {}, {}, nil, nil, nil
    ownScanAt = 0
    lockPending = nil
    quests.askAgain, quests.toldCell = nil, nil
    lockHeld = nil
    lockAllowOnce = nil
    lockForced = false
    lockGrantedAt = nil
end

-- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
-- ================================================================== test hooks

-- Drive a quest stage through the REAL engine path (setJournalIndex -> onQuestUpdate ->
-- quests.onQuestUpdate -> JournalEntry), i.e. exactly what a dialogue result does.
function quests.testSetQuestStage(questId, stage)
    local player = playerObj()
    if not player then return end
    local all = types.Player.quests(player)
    local quest = all[questId]
    if not quest then
        print('[mp] testSetQuestStage: no quest "' .. tostring(questId) .. '"')
        return
    end
    quest.stage = stage
end

function quests.testSetGlobal(name, value)
    local ok, err = pcall(function() globalStore()[name] = value end)
    if not ok then print('[mp] testSetGlobal ' .. name .. ': ' .. tostring(err)) end
end

function quests.testSetBounty(n)
    local player = playerObj()
    if player then types.Player.setCrimeLevel(player, n) end
end

function quests.testJoinFaction(id, rank, expel)
    local player = playerObj()
    if not player then return end
    local ok, err = pcall(function()
        if expel then types.NPC.expel(player, id); return end -- PCExpell (OT3-650 s841)
        types.NPC.joinFaction(player, id)
        types.NPC.setFactionRank(player, id, rank)
    end)
    if not ok then print('[mp] testJoinFaction ' .. id .. ': ' .. tostring(err)) end
end

-- Activate an NPC by record id through the engine's activation pipeline, so the dialogue
-- lock is exercised by the same handler a mouse click would hit.
-- OT3-765: A TALKER IS AN NPC OR A LIVING CREATURE. Vivec, Almalexia, Yagrum Bagarn, Dagoth Ur,
-- Creeper and some forty more speakers are CREA records (s660: "no NPC vivec_god among the active
-- actors ... npc=false"); the engine's activation of a living creature is a talk (Creature::activate
-- -> ActionTalk), so the bot asks the same pipeline for them.
local function talker(obj)
    if types.NPC.objectIsInstance(obj) then return true end
    local okC, isC = pcall(function() return types.Creature ~= nil and types.Creature.objectIsInstance(obj) end)
    if not (okC and isC) then return false end
    local okD, dead = pcall(types.Actor.isDead, obj)
    return not (okD and dead)
end

function quests.testActivateNpc(recordId, picked)
    local player = playerObj()
    if not player then return false end
    -- s717 (sweep of 1d545cd5, both tries): the bot's own search (nearby.actors, questbot.lua
    -- findNpc) found Almalexia within reach, and this scan then answered "no NPC among the
    -- active actors": the conversation was never asked for. The bot now hands over the object
    -- it measured; it is activated when it is still a valid NPC here.
    -- d28601ee (diag/s717.md): ONLY AN ADDRESSABLE PICK. The bot's pick was a runtime copy of
    -- Almalexia (no content file, no net id): activated, it opened a window with no lock. A pick
    -- with no address (lockAddr) is passed over for the content ref of the record.
    local okp, usable = pcall(function()
        return picked ~= nil and picked:isValid() and picked.recordId == recordId and talker(picked) and lockAddr(picked) ~= nil
    end)
    local function said(obj, via)
        print(string.format('[mp] testActivateNpc: %s id=%s content=%s via %s', tostring(recordId), tostring(obj.id), tostring(obj.contentFile), via))
    end
    if okp and usable then
        said(picked, 'the bot\'s pick')
        picked:activateBy(player)
        return true
    end
    -- Every loaded actor, not player.cell:getAll: the harness probe lists the whole loaded
    -- neighbourhood, and an NPC one exterior cell over (Vodunius Nuccius at Seyda Neen's
    -- edge, s114/s123 in #105-#106) answered "no NPC in cell" while standing 80 u away.
    local seen = {}
    for _, obj in ipairs(world.activeActors) do
        if obj:isValid() and obj.recordId == recordId then
            if obj.contentFile and talker(obj) then
                said(obj, 'activeActors')
                obj:activateBy(player)
                return true
            end
            seen[#seen + 1] = string.format('%s content=%s npc=%s', tostring(obj.id), tostring(obj.contentFile),
                tostring(types.NPC.objectIsInstance(obj)))
        end
    end
    -- The content ref of the player's cell(s), as nearestContentRef finds it (cell:getAll): the
    -- enabled one nearest the player. s717's Almalexia, enabled by a test hook, was found here
    -- while the activeActors scan missed her.
    local best, bestD = nil, math.huge
    pcall(function()
        for _, obj in ipairs(player.cell:getAll()) do
            local okc, c = pcall(function()
                return obj:isValid() and obj.recordId == recordId and obj.contentFile ~= nil and obj.enabled ~= false and talker(obj)
            end)
            if okc and c then
                local d = (obj.position - player.position):length()
                if d < bestD then best, bestD = obj, d end
            end
        end
    end)
    if best then
        said(best, 'cell:getAll')
        best:activateBy(player)
        return true
    end
    -- What the scan did see of that record, and what the bot handed over: the next run says why.
    print('[mp] testActivateNpc: no NPC "' .. tostring(recordId) .. '" among the active actors'
        .. ' (same record: ' .. (#seen > 0 and table.concat(seen, '; ') or 'none')
        .. '; picked: ' .. (picked ~= nil and tostring(picked.id) .. ' usable=' .. tostring(okp and usable) or 'none') .. ')')
    return false
end

-- Arm the interaction watch on a scripted cell object and then change one of its locals
-- through the engine bridge: the SAME path a vanilla script write takes, so the relay is
-- produced by the watch rather than by a bespoke send.
function quests.testSetMemberVar(recordId, name, value)
    local player = playerObj()
    if not (player and player.cell) then return end
    local ok, list = pcall(function() return player.cell:getAll() end)
    if not ok then return end
    for _, obj in ipairs(list) do
        if obj.recordId == recordId and obj.contentFile then
            local script = world.mwscript.getLocalScript(obj)
            if script then
                quests.onActivate(obj, player)
                local okw, err = pcall(function() script.variables[name] = value end)
                if not okw then print('[mp] testSetMemberVar: ' .. tostring(err)) end
                return
            end
        end
    end
    print('[mp] testSetMemberVar: no scripted object "' .. tostring(recordId) .. '" in cell')
end
-- @testhook end

function quests.init(d)
    deps = d
    -- Real blocking path: an activation handler that returns false cancels the activation
    -- (files/data/scripts/omw/activationhandlers.lua), so no dialogue window opens.
    I.Activation.addHandlerForType(types.NPC, function(obj, actor)
        return quests.onNpcActivate(obj, actor)
    end)
    -- OT3-765: talking creatures take the same lock (quests.onCreatureActivate).
    if types.Creature then
        I.Activation.addHandlerForType(types.Creature, function(obj, actor)
            return quests.onCreatureActivate(obj, actor)
        end)
    end
end

return quests
