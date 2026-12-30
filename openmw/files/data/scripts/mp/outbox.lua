-- OT3-278: the one-shot outbox (server/PROTOCOL.md "One-shot outbox", server/src/net/outbox.ts).
--
-- A one-shot progress event (a journal stage, a story global, a faction change, a container take)
-- used to be sent once into the WebSocket. A connection that died without closing (WiFi, a NAT
-- timeout) swallowed everything sent until the client noticed, and the rejoin's sync then rolled
-- the client back to the server's older state: a quest step done just before the drop was undone.
--
-- Now each such event is stamped with `oseq`, a per-character counter, and kept here until the
-- server acknowledges it (a cumulative Ack). After any reconnect or resume every un-acknowledged
-- event is sent again, in order, before anything newer (the server drops the ones it already
-- applied). The syncs that follow name the seq they include, so the receivers can keep the local
-- state of anything still un-acknowledged instead of regressing it (quests.lua, global.lua).
--
-- Global-script context only (net.lua, quests.lua, objects.lua, world.lua, global.lua). A module
-- required from a player script gets its own copy that is never enabled, and sends directly.
--
-- Sandbox: openmw.core / openmw.mp and plain Lua only.
-- Looked up per use, not captured at load: the module outlives a test's engine stubs.
local function mpApi() return require('openmw.mp') end
local function now() return require('openmw.core').getRealTime() end

local M = {}

M.MAX_COUNT = 600                 -- events held at most: "Take All" of a full chest is 512 (finding 2400), and 600 are out in 28.5 s (world.lua HOLD_BEHIND_S waits longer)
M.MAX_BYTES = 192 * 1024          -- estimated body bytes held at most (bytesBurst is 256 KB)
M.REPLAY_PER_SECOND = 20          -- the server's msgsPerSec is 60 for EVERYTHING this client sends
M.REPLAY_BURST = 30
M.DRAIN_MAX = 400                 -- at an exit, all at once

-- Events whose replay changes what a cell shows: after their ack, the cell is asked for again so
-- the state the resume sync put back (older) is replaced by the one the replay wrote.
local CELL_EVENTS = { ObjectLock = true, ObjectEnabled = true, ScriptEffect = true, ObjectPose = true,
    ContainerOpRequest = true, BarterDone = true, ObjectSpawnRequest = true }

local queue = {}      -- { seq, name, body, bytes }, oldest first
local bytes = 0
local nextSeq = 1
local enabled = false -- the server speaks the outbox (Welcome flags.oseq)
local live = false    -- in the world: entries may go on the wire
local cursor = 1      -- queue index of the first entry not yet sent on THIS connection
local tokens, tokensAt = M.REPLAY_BURST, nil
local charId = nil
local dropped = 0
local acked = 0        -- the newest seq the server has said it applied
local thrown = {}      -- finding 2500: tempId of a drop a full outbox threw away -> its seq, or true when it was never on the wire
local resync = {}     -- cellKey -> the seq whose ack makes the cell worth asking for again
local plain = nil     -- an older server: what to send once, unstamped, at Ready

M.noticeFn = nil

local function estimate(v, depth)
    local t = type(v)
    if t == 'string' then return #v + 2 end
    if t ~= 'table' then return 9 end
    if depth > 4 then return 16 end
    local n = 2
    for k, x in pairs(v) do n = n + estimate(k, depth + 1) + estimate(x, depth + 1) end
    return n
end

local function mirror()
    mpApi().set('outboxDepth', tostring(#queue))
    mpApi().set('outboxNext', tostring(nextSeq))
end

-- OT3-1063 finding 405: THE TAB CLOSED WITH ONE-SHOTS UN-ACKNOWLEDGED. The queue lived in this
-- page's Lua memory only: a closed or crashed tab, or one that slept into a dead link, took the
-- un-acknowledged tail with it, and the next login's sync rolled the character back (a journal
-- stage, a story global, an item gain from the last seconds of play). The page cannot flush a
-- WebSocket on pagehide (sendBeacon/keepalive carry HTTP only), so the tail is written through
-- to the browser's storage on every change, per character (mp.setOutboxJournal: localStorage,
-- synchronous), and the next page's first Welcome replays the entries above the server's ack.
-- Only plain values are stored: an entry carrying an engine object (a GObject ref) cannot
-- outlive the page, and a script local is re-sent by the next diff anyway.
local function plainValue(v, depth)
    local t = type(v)
    if t == 'string' or t == 'boolean' then return true end
    if t == 'number' then return v == v and v ~= math.huge and v ~= -math.huge end
    if t ~= 'table' or depth > 6 then return false end
    for k, x in pairs(v) do
        if (type(k) ~= 'string' and type(k) ~= 'number') or not plainValue(x, depth + 1) then return false end
    end
    return true
end

-- What may outlive the page: character facts named by record or quest ids. Object-addressed
-- events (a container take, a lock picked by hand, a script local by net id, a record net id) name
-- things a later session (or a restarted server) may number differently: those are not stored.
local DURABLE = { JournalEntry = true, JournalWritten = true, GlobalVarUpdate = true, FactionUpdate = true, CrimeUpdate = true,
    FactionReactions = true, -- finding 1507
    TopicsLearned = true, WorldMapExplored = true, MapShown = true, ItemGain = true,
    GlobalScriptsUpdate = true, GlobalScriptVars = true, -- finding 1156: the scripts a stage's line started
    PartyTravel = true, -- finding 2000: the friends' card hangs on it
    DialogueMenu = true, -- finding 436: kept with the stage it belongs to
    PlayerSpellbook = true } -- finding 987: the spells a stage or a transformation gives and takes

-- Finding 1159: and the credit of what a SCRIPT put in the pack (a line's reward): its stage is stored and is never
-- written twice, so nobody would give it again. Any other gain is not: the chest, the ground or the
-- merchant it came from never heard of it either, and still has it.
--
-- Finding 1162: and a script local of an object the game files place (`set "Aldam Berendus".factorestate to 2`, said once
-- with CO_Estate 40). The body names the object by an engine handle; stored, it names it by its place in the files
-- (`key`, the server's own refKey), which the next page and the server both know. A runtime object's is not stored.
local function refKeyOf(obj)
    local ok, id = pcall(function() return obj.id end)
    local n = ok and type(id) == 'string' and tonumber(id:match('^0x(%x+)$') or '', 16)
    return n and string.format('c:%.0f:%.0f', n % 0x1000000, math.floor(n / 0x1000000)) or nil
end

local function memberKeyOf(body)
    if type(body) ~= 'table' or type(body.name) ~= 'string' or type(body.cellKey) ~= 'string' or body.net ~= nil then return nil end
    if type(body.key) == 'string' then return body.key end
    return body.ref ~= nil and refKeyOf(body.ref) or nil
end

-- Finding 1446: and "they follow me now" / "wait here" (actors.lua noteFollow), said once with the stage of the same line: the
-- next page's journal had them on their way, and they stood there. By their place in the game files, as above.
local function followKeyOf(body)
    if type(body) ~= 'table' or body.mine ~= true or type(body.cellKey) ~= 'string' or body.net ~= nil then return nil end
    if type(body.key) == 'string' then return body.key end
    return body.ref ~= nil and refKeyOf(body.ref) or nil
end

-- Finding 2543: WHAT A SCRIPT OF THE PLACE DID TO SOMEBODY OR SOMETHING: showed, hid, locked, moved, killed them, or ordered them to walk,
-- to fight, to be calm. Its own number, which says "done", was kept (1162) and the act was not, so the next page had a script that did
-- nothing more and a place where nothing had happened. By their place in the game files, as above. Not what a line of dialogue does: the server
-- does that itself with the stage (1556). Not a spell being thrown: it is over by then.
local ACTS = { lock = true, unlock = true, kill = true, move = true, setdelete = true, additem = true, removeitem = true }
local function ownId(id) return type(id) == 'string' and (id:sub(1, 1) == '$' or id:sub(1, 10) == 'Generated:') end -- as in finding 987
local function actKeyOf(name, body)
    if type(body) ~= 'table' or type(body.cellKey) ~= 'string' or body.net ~= nil then return nil end
    if type(body.script) ~= 'string' or body.script == '' or body.script:sub(1, 1) == '@' then return nil end
    if name == 'ScriptEffect' then
        local a = body.args
        if type(a) ~= 'table' or body.kind == 'cast' or not (a.order == true or ACTS[body.kind]) or ownId(a.item) or ownId(a.spell) then return nil end
    end
    if type(body.key) == 'string' then return body.key end
    return body.ref ~= nil and refKeyOf(body.ref) or nil
end

local function outlives(name, body)
    if name == 'ObjectEnabled' or name == 'ScriptEffect' then return actKeyOf(name, body) ~= nil end
    if name == 'ObjectSpawnRequest' then return type(body) == 'table' and body.actor == true and not ownId(body.recordId) end -- a script's PlaceAtPC
    if name == 'ActorAI' then return followKeyOf(body) ~= nil end
    if name == 'MemberVarUpdate' then return memberKeyOf(body) ~= nil end
    return DURABLE[name] == true or (name == 'PlayerItemAcquired' and type(body) == 'table' and body.script == true)
end

-- Finding 987: a record this engine made is known by its own number here ("$dynamic3", "Generated:0x1"),
-- which names another thing on the next page. The body to store, or nil for none.
local function storedBody(name, body)
    if not outlives(name, body) then return nil end
    if name == 'MemberVarUpdate' then body = { key = memberKeyOf(body), name = body.name, value = body.value, cellKey = body.cellKey, cross = body.cross } end
    if name == 'ActorAI' then body = { key = followKeyOf(body), cellKey = body.cellKey, epoch = 0, mine = true, follow = body.follow, escort = body.escort } end
    if name == 'ObjectEnabled' then body = { key = actKeyOf(name, body), cellKey = body.cellKey, enabled = body.enabled, script = body.script, held = body.held } end
    if name == 'ScriptEffect' then body = { key = actKeyOf(name, body), cellKey = body.cellKey, kind = body.kind, args = body.args, script = body.script } end
    if not plainValue(body, 0) then return nil end
    if name ~= 'PlayerSpellbook' then return body end
    local out, n = {}, 0
    for _, field in ipairs({ 'add', 'remove' }) do
        out[field] = {}
        for _, id in ipairs(type(body[field]) == 'table' and body[field] or {}) do
            if type(id) == 'string' and id:sub(1, 1) ~= '$' and id:sub(1, 10) ~= 'Generated:' then
                n = n + 1
                out[field][#out[field] + 1] = id
            end
        end
    end
    return n > 0 and out or nil
end

-- OT3-1063 finding 406: ONE SLOT, MANY TABS. localStorage is per origin, so every tab of this
-- character writes the same key. Opening the character in tab B supersedes tab A and B's first
-- Welcome takes A's tail, but A's page lives on (behind its modal, or unaware on a dead link) and
-- a one-shot its scripts queued rewrote the slot with A's queue: B's own tail was lost, and the
-- next page replayed events from a session the server had ended. So each page signs what it
-- stores (`tab`), claims the slot at its Welcome, and never writes over another page's journal;
-- a session that ended (SUPERSEDED, KICKED, BANNED) writes nothing at all.
local tabId = nil
local slotLost = false -- another page holds the slot, or this session was ended
local function myTab()
    if not tabId then
        local okT, t = pcall(now)
        tabId = tostring(math.floor(((okT and type(t) == 'number') and t or 0) * 1000) % 2147483647)
            .. '-' .. tostring(math.random(1, 1073741823))
    end
    return tabId
end

-- OT3-2711: the text one entry is stored as, or false when it is not stored; made once. The tail is written at
-- every send and every ack, and encoding all of it each time cost 100 stages at once some 100 ms of one frame.
local function storedText(e)
    if e.text == nil then
        local body = storedBody(e.name, e.body)
        local ok, enc = pcall(require('scripts.mp.json').encode, body and { seq = e.seq, name = e.name, body = body })
        e.text = body and ok and enc or false
    end
    return e.text
end

local function persist(claim)
    if not enabled or type(charId) ~= 'string' or charId == '' then return end
    local api = mpApi()
    if type(api.setOutboxJournal) ~= 'function' then return end
    if slotLost then return end
    if not claim and type(api.getOutboxJournal) == 'function' then
        local okGet, cur = pcall(api.getOutboxJournal, charId)
        if okGet and type(cur) == 'string' and cur ~= '' and string.find(cur, '"tab":', 1, true)
            and not string.find(cur, '"tab":"' .. myTab() .. '"', 1, true) then
            slotLost = true
            print('[mp] outbox: another tab holds this character now; this one stops storing its tail')
            return
        end
    end
    local entries = {}
    for _, e in ipairs(queue) do entries[#entries + 1] = storedText(e) or nil end
    -- OT3-1806 (finding 408): an EMPTY tail is still signed. Clearing the slot to '' erased the
    -- claim with it, and an older tab that had not written since the newer one took over (so it
    -- never saw the signature) then wrote its stale tail into the empty slot.
    local ok, enc = pcall(require('scripts.mp.json').encode, { v = 1, char = charId, tab = myTab() })
    if not ok then return end
    pcall(api.setOutboxJournal, charId, enc:sub(1, -2) .. ',"entries":[' .. table.concat(entries, ',') .. ']}')
end

-- The stored tail of `character` (the closed tab's), entries above `ackSeq` only. A tail the
-- server is already past (its ack covers the newest stored seq: another session has played this
-- character since, or this one's ack was lost) is stale and is dropped; seqs at or below the ack
-- were applied.
local function restore(character, ackSeq)
    local api = mpApi()
    if type(api.getOutboxJournal) ~= 'function' or type(character) ~= 'string' then return end
    local okGet, raw = pcall(api.getOutboxJournal, character)
    if not okGet or type(raw) ~= 'string' or raw == '' then return end
    local ok, j = pcall(require('scripts.mp.json').decode, raw)
    if not ok or type(j) ~= 'table' or j.v ~= 1 or j.char ~= character or type(j.entries) ~= 'table' then return end
    local n = 0
    for _, e in ipairs(j.entries) do
        if type(e) == 'table' and type(e.seq) == 'number' and e.seq > ackSeq and outlives(e.name, e.body)
            and type(e.body) == 'table' and (#queue == 0 or e.seq > queue[#queue].seq) then
            e.body.oseq = e.seq
            -- findings 736, 2000, 2543: this page did not run the line, make the trip, or stand in the room yet
            if e.name == 'JournalEntry' or e.name == 'PartyTravel' or e.name == 'ObjectSpawnRequest' then e.body.stored = true end
            queue[#queue + 1] = { seq = e.seq, name = e.name, body = e.body, bytes = estimate(e.body, 0) + #e.name, stored = true }
            bytes = bytes + queue[#queue].bytes
            if nextSeq <= e.seq then nextSeq = e.seq + 1 end
            n = n + 1
        end
    end
    if n > 0 then
        print('[mp] outbox: restored ' .. tostring(n) .. ' event(s) a closed tab never had acknowledged (from #' .. tostring(queue[1].seq) .. ')')
    end
end

-- OT3-1417: WHAT A FULL OUTBOX MAY LOSE. A script local's newest value is re-sent by the next
-- diff and refiled at every cell entry; a journal stage, a faction rank or a container take is
-- said once. Dropping strictly the oldest lost the latter behind a burst of the former (s1101 on
-- 2cdbf4ea: a backlog of MemberVarUpdates past 400 dropped JournalEntry #371 and the report's
-- FactionUpdate never reached players.db). The oldest EXPENDABLE entry goes first.
local EXPENDABLE = { MemberVarUpdate = true }

-- Finding 2400: before anything else, the report that a thing is in the pack: a quarter of a second after a "Take All" there is one
-- for every take, and 512 of them pushed the takes themselves out. The take credits its thing, and the pack is declared behind the
-- queue. Not a reward's (`script`): nothing else says that one.
local function dropReport()
    for i, q in ipairs(queue) do
        if q.name == 'PlayerItemAcquired' and not (type(q.body) == 'table' and q.body.script == true) then
            table.remove(queue, i)
            bytes = bytes - q.bytes
            if cursor > i then cursor = cursor - 1 end
            return true
        end
    end
    return false
end

local function dropOldest()
    if dropReport() then return end -- nothing is lost: not a word about it
    local at = 1
    for i, q in ipairs(queue) do
        -- Finding 130 (OT3-1594): a cross-cell write is said once (no cell entry refiles it).
        if EXPENDABLE[q.name] and not (type(q.body) == 'table' and q.body.cross == true) then at = i; break end
    end
    local e = table.remove(queue, at)
    if e.name == 'ObjectSpawnRequest' and type(e.body) == 'table' and e.body.tempId ~= nil then thrown[e.body.tempId] = at < cursor and e.seq or true end
    bytes = bytes - e.bytes
    if cursor > at then cursor = cursor - 1 end
    dropped = dropped + 1
    mpApi().set('outboxDropped', tostring(dropped))
    print(string.format('[mp] outbox full: dropped %s #%d unacknowledged', e.name, e.seq))
    if dropped == 1 or dropped % 50 == 0 then
        if M.noticeFn then pcall(M.noticeFn, require('scripts.mp.l10n').msg('cl.net.outbox_dropped')) end -- OT3-721
    end
end

function M.enabled() return enabled end
-- Finding 2500: the drop `tempId` was thrown out of a full outbox, and the server has not heard of it (asked right after a Welcome). Once.
function M.neverHeard(tempId)
    local seq = thrown[tempId]
    thrown[tempId] = nil
    return seq == true or (seq ~= nil and seq > acked)
end
function M.depth() return #queue end
function M.nextSeq() return nextSeq end
-- Finding 1417: something is queued that has not gone out on this connection yet (the replay is paced).
function M.behind() return enabled and live and cursor <= #queue end

-- Send what the cursor has reached, paced. Returns how many went out.
function M.pump(t)
    if not live then return 0 end
    t = t or now()
    if tokensAt then tokens = math.min(M.REPLAY_BURST, tokens + (t - tokensAt) * M.REPLAY_PER_SECOND) end
    tokensAt = t
    local sent = 0
    while cursor <= #queue and tokens >= 1 do
        local e = queue[cursor]
        local ok, r = pcall(mpApi().sendEvent, e.name, e.body)
        if ok and r == false then live = false; break end -- the socket is gone: keep it queued
        if not ok then print('[mp] outbox: ' .. e.name .. ' #' .. e.seq .. ' could not be sent: ' .. tostring(r)) end
        cursor = cursor + 1
        tokens = tokens - 1
        sent = sent + 1
    end
    return sent
end

-- OT3-1063 finding 404: A DELIBERATE EXIT SENDS THE TAIL FIRST. The pace above holds back what
-- a burst queued (a quest's stages, globals, item gains); PlayerLeaving straight onto the wire
-- overtook that tail, the server ended the session on it, and the page that held the tail
-- navigated away: those one-shots were lost for good. Everything not yet on this connection goes
-- now, unpaced (the server handles a message over its burst; only a 3 s sustained overrun kicks).
-- Finding 2400: not more than DRAIN_MAX, though. At some 480 at once the server cuts the line, and the exit is a broken connection to it. What is
-- left over: a stage and the like is in the browser's storage and is said at the next login; a take was never made, its thing is in the chest.
function M.drain()
    if not live then return 0 end
    local sent = 0
    while cursor <= #queue and sent < M.DRAIN_MAX do
        local e = queue[cursor]
        local ok, r = pcall(mpApi().sendEvent, e.name, e.body)
        if ok and r == false then live = false; break end
        cursor = cursor + 1
        sent = sent + 1
    end
    return sent
end

-- The server applied every seq up to `seq` (cumulative).
function M.ack(seq)
    if type(seq) ~= 'number' then return end
    acked = seq
    local n = 0
    while queue[1] and queue[1].seq <= seq do
        bytes = bytes - queue[1].bytes
        table.remove(queue, 1)
        n = n + 1
    end
    cursor = math.max(1, cursor - n)
    if nextSeq <= seq then nextSeq = seq + 1 end
    for cellKey, at in pairs(resync) do
        if seq >= at then
            resync[cellKey] = nil
            pcall(mpApi().sendEvent, 'ResyncRequest', { cellKey = cellKey })
        end
    end
    if n > 0 then persist() end
    mirror()
end

-- SessionWelcome. `ackSeq` = flags.oseq (nil from an older server); `character` = the session's.
function M.onWelcome(ackSeq, character)
    live = false
    plain = nil
    if character ~= charId then
        -- Another character's events must never land on this one.
        queue, bytes, resync = {}, 0, {}
        charId = character
    end
    if type(ackSeq) == 'number' then
        enabled = true
        local fresh = #queue == 0
        M.ack(ackSeq)
        -- Finding 405: a page (or a character) that holds nothing takes back the tail a closed tab
        -- left in storage. A page that still holds events keeps its own: they are the newer ones.
        if fresh then restore(character, ackSeq) end
        slotLost = false
        persist(true) -- finding 406: this page's session holds the character now: it claims the slot
    else
        -- An older server: it cannot dedupe, so what is held goes once, unstamped, and the
        -- outbox stays off for this session.
        enabled = false
        if #queue > 0 then plain = queue end
        queue, bytes = {}, 0
    end
    cursor = 1
    mirror()
end

-- Finding 406: the server ended this session for good (SUPERSEDED: the character opened in another
-- tab or device; KICKED; BANNED). What this page still holds was refused or belongs to a session
-- that is over: it must never be stored for a later page to replay.
function M.onEnded()
    slotLost = true
end

-- SessionReady is on the wire: everything un-acknowledged goes again, oldest first, ahead of
-- anything newer (send() appends behind the cursor).
function M.onReady()
    live = true
    cursor = 1
    tokensAt = nil
    tokens = M.REPLAY_BURST
    if plain then
        for _, e in ipairs(plain) do
            e.body.oseq = nil
            pcall(mpApi().sendEvent, e.name, e.body)
        end
        plain = nil
    end
    if enabled and #queue > 0 then
        print(string.format('[mp] outbox: replaying %d unacknowledged event(s) from #%d', #queue, queue[1].seq))
        for _, e in ipairs(queue) do
            local ck = CELL_EVENTS[e.name] and type(e.body) == 'table' and e.body.cellKey
            if type(ck) == 'string' then resync[ck] = math.max(resync[ck] or 0, e.seq) end
        end
    end
    M.pump()
end

-- The connection is gone or presumed dead: hold everything from here on.
function M.onLost()
    live = false
end

-- A one-shot event. Without the outbox (an older server, a player-script copy) it is sent
-- directly, exactly as before.
-- OT3-1417: one queued value per script local. A local that moves every poll (a timer, a
-- counter) under a watch queued a MemberVarUpdate per poll per object; past the replay pace
-- (20/s) the backlog grew without bound, held every later one-shot behind it for tens of seconds
-- and finally overflowed. An entry not yet on the wire for the same object, variable and cell
-- takes the newer value in place: the server files only the latest anyway.
local function memberKey(body)
    if type(body) ~= 'table' or type(body.name) ~= 'string' then return nil end
    local who = body.net or memberKeyOf(body)
    if who == nil and body.ref ~= nil then
        local ok, id = pcall(function() return body.ref.id end)
        who = ok and id or nil
    end
    if who == nil then return nil end
    return tostring(who) .. '|' .. tostring(body.cellKey) .. '|' .. body.name
end

local function coalesce(name, body)
    if name ~= 'MemberVarUpdate' then return false end
    local key = memberKey(body)
    if not key then return false end
    for i = #queue, math.max(cursor, 1), -1 do
        local q = queue[i]
        if q.name == name and memberKey(q.body) == key then
            q.body.value = body.value
            if body.script ~= nil then q.body.script = body.script end
            q.text = nil -- OT3-2711
            return true
        end
    end
    return false
end

function M.send(name, body)
    if not enabled then return mpApi().sendEvent(name, body) end
    body = body or {}
    if coalesce(name, body) then
        M.pump()
        persist()
        return true
    end
    body.oseq = nextSeq
    local e = { seq = nextSeq, name = name, body = body, bytes = estimate(body, 0) + #name }
    nextSeq = nextSeq + 1
    queue[#queue + 1] = e
    bytes = bytes + e.bytes
    while #queue > M.MAX_COUNT or (bytes > M.MAX_BYTES and #queue > 1) do dropOldest() end
    M.pump()
    persist()
    mirror()
    return true
end

function M.tick(t)
    M.pump(t)
end

-- The newest un-acknowledged body per `field` value for events called `name`, stamped above
-- `since` (the seq a sync says it already includes; nil = all). For "keep mine, the server has
-- not seen it yet" decisions.
function M.pendingBy(name, field, since)
    local out = {}
    since = type(since) == 'number' and since or 0
    for _, e in ipairs(queue) do
        if e.name == name and e.seq > since and type(e.body) == 'table' then
            local k = e.body[field]
            if k ~= nil then out[k] = e.body end
        end
    end
    return out
end

-- Every un-acknowledged body of `name` above `since`, oldest first.
function M.pending(name, since, storedOnly)
    local out = {}
    since = type(since) == 'number' and since or 0
    for _, e in ipairs(queue) do
        if e.name == name and e.seq > since and (e.stored or not storedOnly) then out[#out + 1] = e.body end
    end
    return out
end

-- Finding 1162: the un-acknowledged script locals of `cellKey` (nil: every cell), newest value each: cellKey -> refKey ->
-- name -> value. What the server sends meanwhile about them is older.
function M.pendingMembers(cellKey, storedOnly)
    local out = {}
    for _, b in ipairs(M.pending('MemberVarUpdate', nil, storedOnly)) do
        local key = (cellKey == nil or b.cellKey == cellKey) and memberKeyOf(b)
        if key and type(b.value) == 'number' then
            out[b.cellKey] = out[b.cellKey] or {}
            out[b.cellKey][key] = out[b.cellKey][key] or {}
            out[b.cellKey][key][b.name] = b.value
        end
    end
    return out
end

-- Finding 1157: only those that came from storage (restore). This page's engine never ran them, so
-- "keep mine" is not enough for these: the receiver has to apply them.
function M.stored(name, since) return M.pending(name, since, true) end
-- Finding 678: ...once. From then on this page's engine has them like its own: a second drop before the ack
-- must not apply them again over what the player has done since. They are still sent.
function M.storedTaken(...)
    for _, name in ipairs({ ... }) do
        for _, e in ipairs(queue) do if e.name == name then e.stored = nil end end
    end
end
-- Finding 679: the same for the entries about one thing only (`body[field]` is `value`, in lower case).
function M.storedTakenOf(name, field, value)
    for _, e in ipairs(queue) do
        if e.name == name and string.lower(tostring(e.body[field])) == value then e.stored = nil end
    end
end

-- Finding 987: the Welcome's character is older than a stored tail that gives or takes spells. The page would
-- build it from the old book, and the next diff would be made against that. `spells` becomes the book as the
-- closed page left it; `statSpells` keeps the one the record's numbers were taken with (an ability's points
-- are inside them: identity.abilityRestoreShift).
function M.storedBook(record)
    if type(record) ~= 'table' then return end
    local tail = M.stored('PlayerSpellbook')
    if #tail == 0 then return end
    local was, book = {}, {}
    for _, id in ipairs(type(record.spells) == 'table' and record.spells or {}) do
        was[#was + 1], book[#book + 1] = id, id
    end
    local function drop(id)
        for i = #book, 1, -1 do
            if string.lower(tostring(book[i])) == string.lower(id) then table.remove(book, i) end
        end
    end
    for _, b in ipairs(tail) do
        for _, id in ipairs(type(b.remove) == 'table' and b.remove or {}) do if type(id) == 'string' then drop(id) end end
        for _, id in ipairs(type(b.add) == 'table' and b.add or {}) do
            if type(id) == 'string' then drop(id); book[#book + 1] = id end
        end
    end
    record.spells, record.statSpells = book, was
end

-- Any un-acknowledged event called `name` above `since`?
function M.hasPending(name, since)
    since = type(since) == 'number' and since or 0
    for _, e in ipairs(queue) do
        if e.name == name and e.seq > since then return true end
    end
    return false
end

-- Tests only: back to a fresh page.
function M._reset()
    queue, bytes, nextSeq, enabled, live, cursor = {}, 0, 1, false, false, 1
    tokens, tokensAt, charId, dropped, resync, plain = M.REPLAY_BURST, nil, nil, 0, {}, nil
    tabId, slotLost, acked, thrown = nil, false, 0, {}
end

return M
