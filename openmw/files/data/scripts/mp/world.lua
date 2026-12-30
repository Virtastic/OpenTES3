-- M7 world-state hub (GLOBAL context; wired from scripts/mp/global.lua).
-- See server/PROTOCOL.md §M7: the server-owned clock, per-region weather authority,
-- server-issued custom records, operator cell resets, shared map exploration and the
-- server-pushed GUI.
--
-- GLOBAL context because every writer here is global-only in 0.52:
--   world.mwscript.getGlobalVariables()  -- the calendar globals (worldbindings.cpp:164)
--   world.setGameTimeScale               -- worldbindings.cpp:85
--   world.createRecord                   -- custom records
-- The GUI is the exception (openmw.ui is player-context), so this module only routes the
-- Gui* bodies to player.lua and posts the reply that comes back.
local core = require('openmw.core')
local types = require('openmw.types')
local util = require('openmw.util')
local world = require('openmw.world')
local mp = require('openmw.mp')

local json = require('scripts.mp.json')
local guard = require('scripts.mp.guard') -- OT3-278
local outbox = require('scripts.mp.outbox') -- OT3-278: rest, map, pickup credit are one-shots

local worldmp = {}

-- injected by global.lua: {playerFn, ownCellKeyFn, ownIdFn, noticeFn, toPlayerFn}
local deps = nil

local TICK = 0.25
local MIRROR_INTERVAL = 0.5
local WEATHER_POLL = 2.0
local MAP_FLUSH = 5.0
-- Slew, never snap (PROTOCOL.md §M7): each tick we close a FRACTION of the gap to the
-- server clock instead of assigning it. A rest by another player therefore rolls the sky
-- forward over a couple of seconds rather than teleporting it.
local SLEW_FRACTION = 0.2
local SLEW_MIN_HOURS = 0.02 -- below this the difference is engine jitter; leave it alone
-- Above this, SNAP instead of slewing. This was 1.0, and at that value it caught the one case
-- it must never catch: ANOTHER PLAYER RESTING. A rest is 1-24 hours, so every rest snapped,
-- and the sky teleported for everyone else in the world -- the exact opposite of what the
-- header of this file promises.
--
-- The old justification was "a jump this large is a new world, not drift". That is no longer
-- true of anything reaching this branch: arrival is adopted OUTRIGHT and separately, by
-- `adoptedClock` in the WorldTime handler below, which takes the world's time in one step and
-- says so. By the time the slew loop runs, arrival has already been absorbed, so a large delta
-- here is a rest -- and a rest is precisely what should roll the sky rather than teleport it.
--
-- Sized to sit above the largest rest the game can produce (a single wait tops out at 24
-- hours) with room to spare. What is left above the line is a genuine desync or a missed
-- adoption, where taking the world's time in one step is still right.
local SNAP_HOURS = 48.0
-- An unexplained local jump this large means the ENGINE advanced time (rest/wait/script).
local LOCAL_JUMP_HOURS = 0.05
local MAX_REQUEST_HOURS = 30 * 24 -- server cap (worldtime.ts MAX_ADVANCE_HOURS)
-- Finding 126: the largest local jump still taken as the engine's own advance (sent as several
-- requests of at most MAX_REQUEST_HOURS). A jail term runs bounty/100 days; a year covers a
-- 36,500 bounty. Beyond it the jump is a desync and the slew takes the world's time.
local MAX_JUMP_HOURS = 365 * 24
-- How long a record may wait for a record it REFERENCES to be acked (see registerRecord).
local DEP_WAIT_SECONDS = 15

local MONTH_DAYS = { 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31 }

-- --- state -------------------------------------------------------------------------------

local target = nil -- last WorldTime body from the server
-- False until this session has taken a world's clock as its own. Reset on every join, so
-- switching worlds adopts the destination's time instead of dragging the old one along.
local adoptedClock = false
local targetAbs = nil -- ...as absolute game hours
local lastLocalAbs = nil -- our own clock at the previous tick (jump detector baseline)
local lastTickAt = nil
-- Finding 199: when the oldest in-flight rest hours were adopted (tick time), and how long a
-- heartbeat keeps them held waiting for their TimeOffset answer; a server advance over
-- ECHO_HOURS past its projected clock is a shared rest's echo (the server took the hours).
local pendingSince = nil
local PENDING_HOLD_SECONDS = 30
local ECHO_HOURS = 0.5
local LATE_WORD_HOURS = 0.5 -- finding 2954: a minute of play; further back than that is no late word
local timeScale = nil
local timeRequests = 0 -- WorldTimeRequests WE originated (mechanism evidence)
-- Hours we adopted locally on the strength of a request the server has not answered yet. A
-- refusal hands them back (see worldmp.timeRefused); a WorldTime clears them, whichever way
-- it went, because the server's clock is the truth from then on.
local pendingJump = 0
-- OT3-108: hours THIS character has rested past the shared clock (the server's TimeOffset).
-- Our clock runs this far ahead of the world's; the world's clock never moves for a rest.
-- OT3-1096: this is the CHARACTER's clock -- GameHour, Day, Month, Year and DaysPassed as every
-- script and dialogue filter on this engine reads them -- and the drawn sky can stay behind it:
local personalOffset = 0
-- Finding 198: the server's whole offset (TimeOffset `hours`) at its last answer. Each answer
-- covers only the hours its own request added (a jail term over 30 days goes out in parts).
local personalRaw = 0
-- OT3-1096: the part of personalOffset the sky shows (TimeOffset `sky`: whole days under the
-- server's shared sky), so the engine draws the sun, moons and torches personalOffset - skyOffset
-- hours behind the clock (mp.setSkyLagHours, DateTimeManager::getSkyTimeStamp): the world's
-- hour, which the friend beside us sees and the sim peer burns a vampire by.
local skyOffset = 0
-- The server keeps our sky behind our clock (TimeOffset `split`); until it says so, a rest of
-- ours moves the sky with the clock, as before.
local splitSky = false
local splitWas = false -- finding 2603: ...what it said in this page's last session
-- The hours of our own rest that the sky is held back for before the server has answered it
-- (the jump detector's; TimeOffset replaces them with the filed offset, a refusal drops them).
local pendingSky = 0
local skyLagApplied = 0
local timeRefused = 0 -- refusals received (mechanism evidence)
local timeApplied = 0 -- WorldTime bodies applied

local ownRegion = nil
local regionHolder = {} -- region -> holderId (0 = nobody)
local lastWeatherSent = nil -- fingerprint of the last WorldWeather we broadcast
local lastWeatherAt = 0
local weatherApplied = nil -- last inbound {region, current} we applied
local modRegionApplied = 0 -- OT3-83: relayed ModRegion bodies applied (scenario evidence)
-- OT3-278: a quest script's ModRegion / ChangeWeather is this CHARACTER's sky, kept over the
-- shared one. personalMode = the server said so (a WeatherOverrides arrived); until then the
-- OT3-83 world-wide rule holds. Keys are lowercased region names.
local personalMode = false
local personalChances = {} -- region -> chances (ModRegion: the region rolls on this engine alone)
local personalWeather = {} -- region -> { current, shared } (ChangeWeather until the shared sky moves on)
local lastShared = {} -- region -> the shared target last heard (WorldWeather)
local lastSaidTarget = {} -- region -> the target we last said as holder (the peer reverts to it)
local weatherOverrideCount = 0
-- OT3-1021: our character's sky in our own region, held against the engine's transition queue
-- (tickPersonalSky): how often the engine was told it again, and when it was last looked at.
local personalReasserts = 0
local lastPersonalSkyAt = 0

local netToLocal = {} -- recordNetId -> local record id
local localToNet = {} -- local record id -> recordNetId
local olderLocals = {} -- recordNetId -> the local ids it had before the one in netToLocal (OT3-3804)
local pendingRecords = {} -- tempId -> local record id
-- A gain of a just-made item whose record has no net id yet: held back by global's
-- mpItemAcquiredOut and credited the moment the ack names it (see MP_RecordCreateAck).
local pendingAcquired = {} -- local record id -> count gained before the ack
local MAX_PENDING_ACQUIRED = 64
-- Finding 092: a just-made spell added to the book before its record had a net id. Its add goes
-- out in the ack handler itself, not a spellbook diff (1 s) later.
local pendingSpellAdds = {} -- local record id -> true
local waiting = {} -- finding 1242: local record id -> { { key, fn } ... }
-- localId -> {dep=<local id it references>, until_=} : a record whose RecordCreate must
-- WAIT for another record's ack (see registerRecord).
local pendingDeps = {}
local recordTemp = 0
-- Finding 913: WHAT WAS MADE AND WHAT IT COST REACH THE SERVER TOGETHER. The ingredients (the sword, the gem, the
-- fee) are gone in the frame the potion appears, but its server id comes a round trip later, two for an
-- enchanted item. A declaration in between left the cost paid and the product under a name that means
-- nothing to the next page; a credit before the declaration left both the product and what it was made of.
local HOLD_PACK_S = 10 -- the longest a declaration waits for an id
local holdSince, holdNudged = nil, false
-- Finding 1417: THE PACK GOES BEHIND THE REPORTS IT ALREADY COUNTS. It is not in the outbox, whose replay is paced (20 a
-- second): declared past a queued PlayerItemAcquired, the server took that report for one more item, and past a queued
-- stage it owed the stage's item once more (finding 737).
local HOLD_BEHIND_S = 40 -- a full outbox (600) is out in 28.5 s, and something is always added meanwhile
local behindSince, behindOwes = nil, false
local noHold = {} -- local record id -> true: refused, or waited for long enough
local readyCredits = {} -- { id = net id, n = }: acked, to go out with the declaration
local readyAt = nil
local recordsSynced = 0

local exploredPending = {} -- cellKey -> true (not yet sent)
local exploredSent = {} -- cellKey -> true
local exploredIn = {} -- cellKeys received from peers (see the note in the handler)
local lastMapFlush = 0
-- OT3-2104 (finding 723): THE PAINTED PART OF THE WORLD MAP. The engine paints an exterior cell into the
-- map when it is entered; a save game keeps that picture and online there is none, so the ground was
-- blank again at every login. Each explored cell's small picture goes to the server once it is painted
-- (mp.getWorldMapTile), and a fresh page asks for the character's pictures and has them painted back.
local MAP_TILE_SETTLE = 5.0 -- the overlay's picture lands a few frames after the cell is entered
local MAP_TILE_TRIES = 6
local MAP_TILES_PER_MSG = 16 -- the server's cap (server/src/core/maptiles.ts)
local mapTileDue = {} -- cellKey -> { at=, tries= }
local mapTileKnown = {} -- cellKey -> the picture the server holds, as far as we know
local mapTilesWanted = false -- a record with explored cells was restored: ask for their pictures
-- Finding 558: places ShowMap marked, lowercased: still to send, and known to the server.
local shownPending, shownKnown = {}, {}
local SHOWN_PER_MSG = 64
local mapTilesPainted = false -- once per page: the engine keeps the painted map across a reconnect
local mapTilesIn = {} -- the parts of the answer so far
local mapTilesOut = 0 -- pictures sent by this page (s1786)
-- Finding 2820: HOW FAR A ROOM'S OWN MAP WAS WALKED. A save game keeps it; online only the room's name was kept, and at the next login
-- its whole map lay open. asked, ready: the page has the character's rooms of before. Nothing is said until then: the room around
-- a player who has just logged in stands open, and would be told as walked.
local rooms = { asked = false, ready = false, known = {}, due = {}, at = 0, EVERY = 30.0, PER_MSG = 4, CHARS = 16 * 1024, told = {}, now = 0 }

local lastMirror = 0
local nextTickAt = 0

-- --- helpers -----------------------------------------------------------------------------

local function playerObj()
    return deps.playerFn()
end

local function globalStore()
    return world.mwscript.getGlobalVariables()
end

local function absHours(t)
    -- Same calendar the server normalizes with (worldtime.ts MONTH_DAYS): both sides must
    -- agree or the slew would chase a phantom difference across a month boundary.
    local days = 0
    for m = 1, math.max(0, (t.month or 1) - 1) do
        days = days + (MONTH_DAYS[m] or 30)
    end
    days = days + ((t.day or 1) - 1)
    return (((t.year or 0) * 365) + days) * 24 + (t.gameHour or 0)
end

-- The calendar globals, spelled EXACTLY as the engine keys them: lowercase.
--
-- This is a silent-write trap, measured on a live client rather than assumed. The store's
-- read path resolves case-insensitively (ESM RefId search), so `store['GameHour']` reads
-- fine — but the write path goes through World::getGlobalVariableType(), which looks the
-- name up in MWWorld::Globals (keys: "gamehour", "day", ... — globals.hpp:46-52), and
-- setGlobalVariableValue() has NO else branch (mwscriptbindings.cpp:82-96): an unmatched
-- type means the assignment is dropped with no error, no exception, nothing to pcall.
-- Probed: `gamehour=16` moved the clock, `GameHour=15` did nothing at all; same for
-- `day` vs `Day`. Hence lowercase here, plus the read-back check in writeLocalTime.
local TIME_FIELDS = { 'gamehour', 'day', 'month', 'year' }
local timeFields = nil
local clockWarned = false
-- DAYSPASSED MOVES WITH THE CALENDAR. The engine's TimeStamp is (gamehour, dayspassed), and
-- everything that ages by days reads it -- powers once a day, corpse disposal, disease
-- worsening, levelled respawn. The calendar fields above were written and this one never
-- was, so a shared clock a day ahead of this engine's boot left every such timer a day
-- late, and a slew across midnight ran them backwards. It used to be kept relative to what
-- THIS engine booted with, which made it boot-relative: every relog reset it and no two
-- engines agreed, so DaysPassed-stamped timers (vampire incubation, lycanthropy, mod
-- timers) misfired (backlog #150). Now it is a pure function of the calendar: days since
-- the vanilla start (16 Last Seed, 3E 427 = day 1) in the same totalDays basis absHours
-- uses, so every engine sharing the clock shares dayspassed.
local EPOCH_DAYS = math.floor(absHours({ year = 427, month = 8, day = 16, gameHour = 0 }) / 24)

local function daysPassedOf(t)
    return math.max(1, math.floor(absHours(t) / 24) - EPOCH_DAYS + 1)
end

local function probeTimeFields()
    if timeFields then return timeFields end
    local store = globalStore()
    timeFields = {}
    local present = 0
    for _, name in ipairs(TIME_FIELDS) do
        local ok, value = pcall(function() return store[name] end)
        timeFields[name] = ok and value ~= nil
        if timeFields[name] then present = present + 1 end
    end
    if present < #TIME_FIELDS then
        local missing = {}
        for _, name in ipairs(TIME_FIELDS) do
            if not timeFields[name] then missing[#missing + 1] = name end
        end
        print('[mp] world clock: this content has no ' .. table.concat(missing, '/')
            .. ' global; those components stay local')
    end
    return timeFields
end

local function readLocalTime()
    local store = globalStore()
    local fields = probeTimeFields()
    local function get(name, default)
        if not fields[name] then return default end
        local ok, value = pcall(function() return store[name] end)
        if not ok or value == nil then return default end
        return value
    end
    return {
        gameHour = get('gamehour', 0),
        day = get('day', 1),
        month = get('month', 0) + 1, -- MWScript Month is 0-based; the wire is 1-based
        year = get('year', 0),
    }
end

local clockWritable = nil -- nil = not proven yet, true/false = read-back verdict

local function writeLocalTime(t)
    local store = globalStore()
    local fields = probeTimeFields()
    local values = { gamehour = t.gameHour, day = t.day, month = t.month - 1, year = t.year }
    local wrote = false
    pcall(function()
        local want = daysPassedOf(t)
        if store['dayspassed'] ~= want then store['dayspassed'] = want end
    end)
    for _, name in ipairs(TIME_FIELDS) do
        if fields[name] then
            local ok, err = pcall(function() store[name] = values[name] end)
            if ok then
                wrote = wrote or name == 'gamehour'
            elseif not clockWarned then
                clockWarned = true
                print('[mp] world clock: ' .. name .. ' not writable: ' .. tostring(err))
            end
        end
    end
    -- The engine can drop a global write silently (see the TIME_FIELDS note), so PROVE the
    -- first one landed by reading it back instead of trusting the absence of an error.
    if wrote and clockWritable == nil then
        local okr, value = pcall(function() return store['gamehour'] end)
        clockWritable = okr and type(value) == 'number'
            and math.abs(value - t.gameHour) < 0.5
        if not clockWritable then
            print('[mp] world clock: writes are being dropped by the engine (wrote '
                .. tostring(t.gameHour) .. ', read back ' .. tostring(value) .. ')')
        end
    end
    return wrote
end

-- The server clock, with any component this content cannot store folded to our own value —
-- otherwise the slew would chase a difference it can never close (and write every tick).
local function targetAbsOf(body)
    local fields = probeTimeFields()
    local localT = readLocalTime()
    return absHours({
        gameHour = body.gameHour,
        day = fields.day and body.day or localT.day,
        month = fields.month and body.month or localT.month,
        year = fields.year and body.year or localT.year,
    })
end

-- Absolute hours -> {gameHour, day, month, year}, MW calendar.
local function fromAbs(abs)
    local totalDays = math.floor(abs / 24)
    local gameHour = abs - totalDays * 24
    local year = math.floor(totalDays / 365)
    local dayOfYear = totalDays - year * 365
    local month = 1
    while month <= 12 and dayOfYear >= (MONTH_DAYS[month] or 30) do
        dayOfYear = dayOfYear - (MONTH_DAYS[month] or 30)
        month = month + 1
    end
    if month > 12 then month = 12 end
    return { gameHour = gameHour, day = dayOfYear + 1, month = month, year = year }
end

-- ================================================================== clock

-- OT3-1096: tell the engine how far its sky runs behind its clock.
local function applySkyLag()
    local lag = personalOffset - skyOffset + pendingSky
    if lag ~= lag or lag < 0 then lag = 0 end -- NaN or a sky ahead of the clock: no lag
    if lag == skyLagApplied then return end
    if not mp.setSkyLagHours then return end -- an engine baked before the binding
    local ok, err = pcall(mp.setSkyLagHours, lag)
    if not ok then
        print('[mp] setSkyLagHours failed: ' .. tostring(err))
        return
    end
    skyLagApplied = lag
end

local function tickClock(now)
    local localT = readLocalTime()
    if not localT then return end
    local localAbs = absHours(localT)
    if pendingJump > 0 then pendingSince = pendingSince or now end -- finding 2603: taken over from the outbox

    -- Engine-side advance detector: the player rested/waited (or a script moved the clock).
    -- Anything beyond the free-run we expect since the last tick is a local jump, and §M7
    -- says one player resting advances time for EVERYONE — so it becomes a request.
    if lastLocalAbs and lastTickAt then
        local expectedDrift = (now - lastTickAt) * (timeScale or 0) / 3600
        local jump = localAbs - lastLocalAbs - expectedDrift
        if jump > LOCAL_JUMP_HOURS and jump <= MAX_JUMP_HOURS then
            -- Finding 126: a jail sentence is bounty / iDaysinPrisonMod (100) days, so a bounty
            -- over 3000 jails for more than the server's 30-day cap per request. That jump was
            -- never reported and the slew snapped the prisoner's clock back a month or more:
            -- the sentence's days were lost for their quests and timers. Sent in parts instead.
            -- Finding 591: how many of these hours were slept (a bed, a trip, jail): the peer heals our
            -- followers over them. A wait or a training session is none.
            local okS, slept = pcall(function() return mp.takeSleptHours() end)
            slept = okS and tonumber(slept) or 0
            for _, part in ipairs(worldmp.requestParts(jump)) do
                timeRequests = timeRequests + 1
                local mine = math.min(slept, math.floor(part + 0.05)) -- (the engine sleeps whole hours)
                slept = slept - mine
                outbox.send('WorldTimeRequest', { advanceHours = part, reason = 'rest', slept = mine > 0 and mine or nil }) -- OT3-278
            end
            -- Adopt it locally: the server will echo it back as WorldTime and the slew
            -- must not then treat our own rest as a gap to close twice.
            if targetAbs then targetAbs = targetAbs + jump end
            pendingJump = pendingJump + jump
            pendingSince = pendingSince or now -- finding 199
            -- OT3-1096: our rest moves our clock, not the world's sky: hold the sky back now,
            -- not a round trip later (the sun flashed to the rested hour and back).
            if splitSky then
                pendingSky = pendingSky + jump
                applySkyLag()
            end
        end
    end

    -- Slew toward the server clock.
    if targetAbs then
        -- The server free-runs too; extrapolate its clock so we converge on a moving target.
        if lastTickAt then targetAbs = targetAbs + (now - lastTickAt) * (timeScale or 0) / 3600 end
        local delta = targetAbs - localAbs
        if math.abs(delta) >= SLEW_MIN_HOURS then
            -- A gap this big is a desync, not arrival (see SNAP_HOURS) -- take it in one step.
            local step = (math.abs(delta) >= SNAP_HOURS) and delta or (delta * SLEW_FRACTION)
            local newAbs = localAbs + step
            -- Finding 2954: A DAY DOES NOT COME BACK BECAUSE THE SERVER'S WORD WAS LATE. Over a line that stood still for some
            -- seconds WorldTime says an hour that is past. A moment after midnight that put the calendar back a day and forward
            -- again, and every "come back tomorrow" counter saw two new days. The hour is put right once both are over midnight.
            if delta < 0 and delta > -LATE_WORD_HOURS and math.floor(newAbs / 24) < math.floor(localAbs / 24) then
                newAbs = localAbs
            elseif writeLocalTime(fromAbs(newAbs)) then
                localAbs = newAbs
            end
        end
    end

    lastLocalAbs = localAbs
    lastTickAt = now
end

-- ================================================================== weather

local weatherIndex = nil -- recordId -> 0-based wire index

local function buildWeatherIndex()
    if weatherIndex then return weatherIndex end
    weatherIndex = {}
    local ok = pcall(function()
        for i, rec in ipairs(core.weather.records) do
            weatherIndex[rec.recordId] = i - 1 -- the wire is 0-based (TES3MP convention)
        end
    end)
    if not ok then weatherIndex = {} end
    return weatherIndex
end

local function weatherRecordAt(index)
    local ok, rec = pcall(function() return core.weather.records[index + 1] end)
    if ok then return rec end
    return nil
end

local function isHolderOf(region)
    return region ~= nil and regionHolder[region] ~= nil and regionHolder[region] == deps.ownIdFn()
end

-- Finding 1291: the engine forgets every region's weather each 20 hours of the character's OWN clock and
-- rolls anew. Only the regions we hold, and those our own ModRegion changed, are ours to roll; the rest
-- keep what the world told us. Said to the engine whenever that set changes.
local function tellRolledRegions()
    if not mp.setRolledRegions then return end -- an engine baked before the binding
    local out = {}
    for region in pairs(regionHolder) do
        if isHolderOf(region) then out[#out + 1] = region end
    end
    for low in pairs(personalChances) do out[#out + 1] = low end
    local ok, err = pcall(mp.setRolledRegions, out)
    if not ok then print('[mp] setRolledRegions failed: ' .. tostring(err)) end
end

local lastWeatherSaidAt = nil
-- Finding 2953: a region just handed to us -> { target =, till = }: the weather the world has there, not yet the one we are heading for.
local handed = {}
local HANDED_SECONDS = 120 -- two changes of weather, one after the other
local lastSkyLogged = nil -- region|current|next of the last 'weather said' line
local WEATHER_RESAY = 60 -- seconds
local function isOverridden(region)
    local low = region and string.lower(region)
    return low ~= nil and (personalChances[low] ~= nil or personalWeather[low] ~= nil)
end

local function tickWeather(now)
    if now - lastWeatherAt < WEATHER_POLL then return end
    lastWeatherAt = now
    if not ownRegion or not isHolderOf(ownRegion) then return end
    -- OT3-278: our sky here is our character's own; saying it would make it everyone's. The
    -- server hands a silent holder's region to another occupant (#53).
    if isOverridden(ownRegion) then return end
    -- THE CELL IS REQUIRED. core.weather.getCurrent/getNext/getTransition exist only as
    -- (cell) overloads (mwlua/weatherbindings.cpp overloadForActiveCell); called bare they threw
    -- inside this pcall, so no holder -- player or peer -- ever sent the weather, every region's
    -- holder read as silent to the server and was handed off every three minutes, and players
    -- never shared a sky (s175, #148; weather.silent_holder on the dev box).
    local p = playerObj()
    local cell = p and p.cell
    if not cell then return end
    -- Finding 2953: over the border already, and tickRegion has not looked yet (four times a second): the sky turns to the next
    -- region's weather, and said now that would be this one's, for everybody in it, until it rolls again.
    local okr, here = pcall(function() return cell.region end)
    if okr and type(here) == 'string' and here ~= '' and here ~= ownRegion then return end
    local okc, current = pcall(function() return core.weather.getCurrent(cell) end)
    if not okc or not current then return end -- interiors have no sky
    local index = buildWeatherIndex()
    local body = { region = ownRegion, current = index[current.recordId] or 0 }
    local okn, nextW = pcall(function() return core.weather.getNext(cell) end)
    if okn and nextW then body.next = index[nextW.recordId] end
    -- ...and back over the border within one change of weather: the engine first ends the change to the neighbour's weather and has
    -- ours queued behind it (live, 25 December: the Ascadian Isles were told the Bitter Coast's for 8 s). Nothing is said meanwhile.
    local wait = handed[string.lower(ownRegion)]
    if wait then
        if (body.next or body.current) ~= wait.target and now < wait.till then return end
        handed[string.lower(ownRegion)] = nil
    end
    local okt, transition = pcall(function() return core.weather.getTransition(cell) end)
    if okt and type(transition) == 'number' then
        body.transition = math.max(0, math.min(1, transition))
    end
    local fp = string.format('%s|%d|%s|%.2f', body.region, body.current,
        tostring(body.next), body.transition or 0)
    -- Re-said once a minute even when unchanged: a guest's refused rest ran their own
    -- weather forward (advanceTime moves the sky), the rollback does not undo it, and a
    -- holder that only speaks on change left them under the wrong sky until the next front.
    if fp == lastWeatherSent and now - (lastWeatherSaidAt or 0) < WEATHER_RESAY then return end
    lastWeatherSent = fp
    lastWeatherSaidAt = now
    lastSaidTarget[string.lower(body.region)] = body.next or body.current
    mp.sendEvent('WorldWeather', body)
    -- s175: which half of a missed sky stalled. A new sky only: said at every beat (the re-say, each
    -- step of a transition) it was a quarter of the sim peer's log (18,377 lines in nine days).
    local sky = fp:match('^(.*)|') -- all but the transition
    if sky ~= lastSkyLogged then
        lastSkyLogged = sky
        print('[mp] weather said: ' .. fp)
    end
end

-- OT3-1021: our character's own ChangeWeather (personalWeather) in the region we stand in is
-- the sky this engine must END on. The engine queues a change asked for during a transition
-- (WeatherManager::addWeatherTransition) and kept that queue when the weather it was already
-- turning to was asked for again (until OT3-3780), so a shared weather applied between our script's ChangeWeather
-- and the override taking hold played out AFTER it: s992 on 88b3e8a1, walk-a's ChangeWeather
-- Clear sat 3 s behind 200 gold notes while two WorldWeather applies queued the Bitter Coast's
-- Cloudy behind it, and the engine drew Cloudy, settled, for six minutes with the override filed.
-- Nothing ever asked for Clear again. Here: whenever the weather the engine is heading for (next,
-- else current) is not ours, ask for ours (it starts, or replaces the queue). Once per heading.
local function tickPersonalSky(now)
    if now - lastPersonalSkyAt < WEATHER_POLL then return end
    lastPersonalSkyAt = now
    if not ownRegion then return end
    local pw = personalWeather[string.lower(ownRegion)]
    if not pw then return end
    local p = playerObj()
    local cell = p and p.cell
    if not cell then return end
    -- Over the border already, and tickRegion has not looked yet (as in tickWeather): the sky turns to the next region's weather.
    local okr, here = pcall(function() return cell.region end)
    if okr and type(here) == 'string' and here ~= '' and here ~= ownRegion then return end
    local okc, current = pcall(function() return core.weather.getCurrent(cell) end)
    if not okc or not current then return end -- interiors have no sky
    local index = buildWeatherIndex()
    local okn, nextW = pcall(function() return core.weather.getNext(cell) end)
    local heading = index[((okn and nextW) or current).recordId]
    -- Finding 2951: A SCRIPT'S ChangeWeather LASTS UNTIL THE REGION ROLLS AGAIN. For who holds the region that roll is this
    -- engine's own (nobody else tells it one). Asked for ours again each time, a new character alone on the Bitter Coast kept the
    -- weather of the opening for good, and as the holder said none to anybody. Settled on ours once, another one here is the roll.
    if isHolderOf(ownRegion) then
        if heading == pw.current and not (okn and nextW) then
            pw.settled = true
        elseif pw.settled and heading ~= nil and heading ~= pw.current then
            personalWeather[string.lower(ownRegion)] = nil
            lastWeatherSent = nil -- the region's weather again: said at the next look
            print('[mp] weather: our own over ' .. ownRegion .. ' is over')
            return
        end
    end
    if heading == nil or heading == pw.current then
        pw.answered = nil
        return
    end
    -- Asked already: ours is queued behind this transition. OT3-3780: that queue is dropped when the weather on its way is asked
    -- for again (the region's own roll can do that), so once the engine has settled on it, ours is asked for once more.
    local asked = heading .. (okn and nextW and ' coming' or ' here')
    if pw.answered == asked then return end
    local rec = weatherRecordAt(pw.current)
    if not rec then return end
    local ok, err = pcall(function() core.weather.changeWeather(ownRegion, rec) end)
    if not ok then
        print('[mp] personal changeWeather(' .. ownRegion .. ') failed: ' .. tostring(err))
        return
    end
    pw.answered = asked
    personalReasserts = personalReasserts + 1
    print(string.format('[mp] weather reasserted: %s heading=%s ours=%.0f', ownRegion, tostring(heading), pw.current))
end

-- ================================================================== records

-- Every §M7 RecordCreate kind, with the store that owns it. Spells and enchantments are
-- NOT under openmw.types (they live in core.magic — magicbindings.cpp:242/248), which is
-- why a types-only search makes them look absent; world.createRecord takes both
-- (worldbindings.cpp createRecord overloads for ESM::Spell / ESM::Enchantment).
local RECORD_KIND_OF_TYPE = {
    { kind = 'armor', t = types.Armor },
    { kind = 'weapon', t = types.Weapon },
    { kind = 'clothing', t = types.Clothing },
    { kind = 'book', t = types.Book },
    { kind = 'potion', t = types.Potion },
    { kind = 'misc', t = types.Miscellaneous },
    { kind = 'spell', t = core.magic.spells },
    { kind = 'enchantment', t = core.magic.enchantments },
}

local DRAFT_OF_KIND = {
    armor = types.Armor, weapon = types.Weapon, clothing = types.Clothing,
    book = types.Book, potion = types.Potion, misc = types.Miscellaneous,
    spell = core.magic.spells, enchantment = core.magic.enchantments,
}

-- Effect entries are userdata (ESM3_EffectParams), so they are copied field by field in
-- both directions; the names match tableToEnamStruct (magictypebindings.cpp:149).
local EFFECT_FIELDS = {
    'id', 'affectedSkill', 'affectedAttribute', 'range', 'area',
    'magnitudeMin', 'magnitudeMax', 'duration',
}

-- Fields we copy both ways. Anything absent on a given kind is simply skipped, so one
-- table serves every item kind.
local RECORD_FIELDS = {
    'name', 'model', 'icon', 'weight', 'value', 'type', 'health', 'baseArmor',
    'enchantCapacity', 'isScroll', 'skill', 'chopMinDamage', 'chopMaxDamage',
    'slashMinDamage', 'slashMaxDamage', 'thrustMinDamage', 'thrustMaxDamage', 'speed',
    'reach', 'text', 'isAutocalc', 'cost', 'charge', 'alwaysSucceedFlag',
    'starterSpellFlag',
}

-- A record the local client MINTED (world.createRecord): those ids are per-client and must
-- never travel — that is the M3 bug §M7 exists to close (a peer resolved a foreign dynamic
-- id onto an unrelated local record).
--
-- 0.52 mints them as "Generated:0x<n>" (ESM::RefId::generated -> serializeText), numbered
-- per client, which is exactly why two clients can hand each other the same string for two
-- different records. VERIFIED against a live client, not assumed: a runtime armor record
-- came back as `Generated:0x0`. '$' is kept because older builds used that form.
local function isDynamicId(id)
    if type(id) ~= 'string' then return false end
    return id:sub(1, 1) == '$' or id:sub(1, 10) == 'Generated:'
end

local function kindOfLocalRecord(id)
    for _, entry in ipairs(RECORD_KIND_OF_TYPE) do
        local ok, rec = pcall(function() return entry.t.records[id] end)
        if ok and rec then return entry.kind, rec end
    end
    return nil
end

local function effectsData(rec)
    local ok, list = pcall(function() return rec.effects end)
    if not ok or not list then return nil end
    local out = {}
    local okIter = pcall(function()
        for _, effect in ipairs(list) do
            local entry = {}
            for _, field in ipairs(EFFECT_FIELDS) do
                local okf, value = pcall(function() return effect[field] end)
                if okf and value ~= nil then entry[field] = value end
            end
            out[#out + 1] = entry
        end
    end)
    if not okIter or #out == 0 then return nil end
    return out
end

-- Forward declaration: an enchanted item's `enchant` field is itself a record id, and it
-- has to be mapped through the registry in both directions or the peer would resolve the
-- AUTHOR's local enchantment id (the same class of bug as the item id itself).
local toNetId, toLocalId

local function recordData(rec)
    local data = {}
    for _, field in ipairs(RECORD_FIELDS) do
        local ok, value = pcall(function() return rec[field] end)
        if ok and value ~= nil and type(value) ~= 'userdata' and type(value) ~= 'function' then
            data[field] = value
        end
    end
    local okEnchant, enchant = pcall(function() return rec.enchant end)
    if okEnchant and type(enchant) == 'string' and enchant ~= '' then
        data.enchant = toNetId(enchant)
    end
    local effects = effectsData(rec)
    if effects then data.effects = effects end
    return data
end

-- Announce a locally minted record so every client can resolve it by the SERVER's id.
local unsharable = {} -- local record ids registerRecord refused: said once, not per retry (336)
local function inFlight(localId)
    for _, pendingId in pairs(pendingRecords) do
        if pendingId == localId then return true end
    end
    return false
end

local function keepOlder(netId, localId)
    local had = netToLocal[netId]
    if had == nil or had == localId then return end
    local list = olderLocals[netId] or {}
    olderLocals[netId] = list
    for i = #list, 1, -1 do if list[i] == had or list[i] == localId then table.remove(list, i) end end
    list[#list + 1] = had
end

function worldmp.registerRecord(localId)
    if not isDynamicId(localId) or localToNet[localId] then return localToNet[localId] end
    if unsharable[localId] or inFlight(localId) then return nil end
    local kind, rec = kindOfLocalRecord(localId)
    if not kind then
        unsharable[localId] = true
        print('[mp] record ' .. tostring(localId) .. ' is not an item kind we can share')
        return nil
    end
    -- An enchanted item REFERENCES another custom record. Its server id only exists once
    -- the server has acked it, so the item's own RecordCreate has to wait for that ack —
    -- otherwise recordData() serializes the enchantment as our LOCAL id and the peer
    -- rebuilds an item pointing at a record it does not have. (Caught by s71: B received
    -- `enchant="Generated:0x3"` — the author's id — and lost the enchantment entirely.)
    local okEnchant, enchant = pcall(function() return rec.enchant end)
    if okEnchant and type(enchant) == 'string' and enchant ~= '' and isDynamicId(enchant) then
        worldmp.registerRecord(enchant)
        if not localToNet[enchant] then
            -- Wait only for a dependency that is actually IN FLIGHT (backlog 336): one the
            -- server cannot register would park this record for DEP_WAIT_SECONDS and then be
            -- re-asked on every toNet, warning each time.
            if inFlight(enchant) then
                pendingDeps[localId] = { dep = enchant, until_ = core.getRealTime() + DEP_WAIT_SECONDS }
            end
            return nil
        end
    end
    recordTemp = recordTemp + 1
    pendingRecords[recordTemp] = localId
    mp.sendEvent('RecordCreate', { tempId = recordTemp, kind = kind, data = recordData(rec) })
    return nil
end

-- Wire id for a local record id (identity for content records).
toNetId = function(localId) return worldmp.toNet(localId) end
toLocalId = function(netId) return worldmp.toLocal(netId) end

function worldmp.isDynamicId(id) return isDynamicId(id) end

-- A just-made item was gained before its record had a net id. The 2 s declaration carries
-- it only after the ack, so a drop in between was refused as unowned (s108: equiptest, drop
-- 1.1 s later, `object.unowned_drop_refused held 0`). Credit it at the ack instead -- in the
-- ack handler itself, so it still precedes the first declaration that names the net id.
function worldmp.spellOnRegister(localId)
    if type(localId) ~= 'string' or not inFlight(localId) then return end
    pendingSpellAdds[localId] = true
end

function worldmp.creditOnRegister(localId, n)
    if type(localId) ~= 'string' or type(n) ~= 'number' or n < 1 then return end
    if pendingAcquired[localId] == nil then
        local size = 0
        for _ in pairs(pendingAcquired) do size = size + 1 end
        if size >= MAX_PENDING_ACQUIRED then return end
    end
    pendingAcquired[localId] = (pendingAcquired[localId] or 0) + n
end

-- True while the pack must not be declared yet: something in it (or a made spell its gold paid for) is
-- still waiting for its server id.
function worldmp.holdPack(items, now)
    if outbox.behind() then
        behindSince = behindSince or now
        if now - behindSince <= HOLD_BEHIND_S then behindOwes = true return true end
    end
    local waits = {}
    for _, e in ipairs(items or {}) do
        local id = e.id
        if isDynamicId(id) and not localToNet[id] and not noHold[id] then
            worldmp.registerRecord(id)
            if inFlight(id) or pendingDeps[id] then waits[#waits + 1] = id end
        end
    end
    for id in pairs(pendingSpellAdds) do
        if not noHold[id] and inFlight(id) then waits[#waits + 1] = id end
    end
    if #waits == 0 then holdSince = nil return false end
    if holdSince == nil then holdSince, holdNudged = now, false end
    if now - holdSince <= HOLD_PACK_S then return true end
    for _, id in ipairs(waits) do noHold[id] = true end
    holdSince = nil
    return false
end

-- The credits of made items whose id has come: sent just before the declaration that shows their cost.
function worldmp.sendReadyCredits()
    local list = readyCredits
    readyCredits, readyAt = {}, nil
    for _, c in ipairs(list) do outbox.send('PlayerItemAcquired', c) end
end

local function tickHold(now)
    if not outbox.behind() then behindSince = nil end
    if behindOwes and (behindSince == nil or now - behindSince > HOLD_BEHIND_S) then
        behindOwes = false
        if deps and deps.declareNowFn then deps.declareNowFn() end
    end
    if holdSince and not holdNudged and now - holdSince > HOLD_PACK_S then
        holdNudged = true
        if deps and deps.declareNowFn then deps.declareNowFn() end
    end
    -- No declaration came (the character is being restored): the credit does not wait for ever.
    if readyAt and not holdSince and now - readyAt > 1 then worldmp.sendReadyCredits() end
end


-- Finding 1242: WHAT CANNOT BE SAID WITHOUT THE NET ID WAITS FOR IT. `fn` runs once in the ack handler, after
-- the credits; a later call with the same `key` takes the place of the first. A refused record, or a new
-- session, forgets it. False: no wait needed (the record has its net id, or is not ours).
function worldmp.whenRegistered(localId, key, fn)
    if type(localId) ~= 'string' or not isDynamicId(localId) or worldmp.toNet(localId) ~= localId then return false end
    local list = waiting[localId]
    if not list then list = {}; waiting[localId] = list end
    for _, w in ipairs(list) do if w.key == key then w.fn = fn; return true end end
    list[#list + 1] = { key = key, fn = fn }
    return true
end
-- True when it was still waiting (and now never runs).
function worldmp.cancelWaiting(localId, key)
    local list = waiting[localId]
    for i, w in ipairs(list or {}) do
        if w.key == key then
            table.remove(list, i)
            if #list == 0 then waiting[localId] = nil end
            return true
        end
    end
    return false
end

function worldmp.toNet(localId)
    if localToNet[localId] then return localToNet[localId] end
    if isDynamicId(localId) then
        worldmp.registerRecord(localId) -- late: still local this frame, netId lands shortly
    end
    return localId
end

-- OT3-611: the server's id for a local record, or nil (a pure lookup: toNet registers a dynamic one).
function worldmp.netOfLocal(localId)
    return localToNet[localId]
end

-- Local record id for a wire id (identity for content records / unknown ids).
function worldmp.toLocal(netId)
    return netToLocal[netId] or netId
end

-- OT3-3804: EVERY local id of a wire id, the one of toLocal last. Two things alike made in one session are two records of
-- this engine and one of the server's, and both can lie in the pack.
function worldmp.localsOf(netId)
    local list = {}
    for _, id in ipairs(olderLocals[netId] or {}) do list[#list + 1] = id end
    list[#list + 1] = worldmp.toLocal(netId)
    return list
end

function worldmp.isNetRecord(netId)
    return netToLocal[netId] ~= nil
end

-- OT3-1063 finding 906: THE ITEM A MADE PIECE WAS ENCHANTED FROM. The engine's enchanting copies the
-- whole base record; what travels is what Lua can read of the copy, and that leaves out the body parts
-- armour and clothes are drawn with, the silver of a silver blade and the script. Built from the fields
-- alone, a cuirass was worn and not seen: a bare chest on every other screen, and on its maker's own
-- after the next login. The base has the same type and mesh, and everything enchanting leaves alone.
local MADE_FROM_BASE = { armor = true, clothing = true, weapon = true }
local BASE_SAME = { 'icon', 'weight', 'value', 'health', 'baseArmor', 'chopMinDamage', 'chopMaxDamage',
    'slashMinDamage', 'slashMaxDamage', 'thrustMinDamage', 'thrustMaxDamage', 'speed', 'reach' }
-- The scripts that only say what the wearer has on (a Legion or Ordinator uniform, the Hlaalu disguise,
-- the Bal Molagmer gloves). No other script comes back with a made piece, as before (wire F1).
local WORN_SCRIPTS = { legionuniform = true, ordinatoruniform = true, disguisedarmor = true, glovescript = true }

local madeFromId = {} -- server record id -> the content record it was built from (s2021)

-- (pure) The content record among `records` that `data` was made from, and whether everything they can
-- share is equal; nil when no piece of that type has that mesh. Of two alike, the one without a script.
function worldmp.madeFrom(data, records)
    local best, bestScore, bestPlain, bestExact
    for _, rec in ipairs(records) do
        if rec.type == data.type and rec.model == data.model and not isDynamicId(rec.id)
            and (rec.enchant == nil or rec.enchant == '') then
            local score, exact = 0, true
            for _, field in ipairs(BASE_SAME) do
                local v = data[field]
                if v ~= nil then
                    local w = rec[field]
                    if v == w or (type(v) == 'number' and type(w) == 'number' and math.abs(v - w) < 1e-4) then
                        score = score + 1
                    else
                        exact = false
                    end
                end
            end
            local plain = rec.mwscript == nil or rec.mwscript == ''
            if best == nil or score > bestScore or (score == bestScore and plain and not bestPlain) then
                best, bestScore, bestPlain, bestExact = rec, score, plain, exact
            end
        end
    end
    return best, bestExact == true
end

local function applyRecord(entry)
    local netId = entry.recordNetId
    if type(netId) ~= 'string' or netToLocal[netId] then return end
    local draftType = DRAFT_OF_KIND[entry.kind]
    if not draftType then
        print('[mp] RecordsSync: unsupported kind ' .. tostring(entry.kind))
        return
    end
    -- OT3-278 (wire F1): only the fields recordData() sends, never `mwscript` or `template`,
    -- and `enchant` only when it names a custom enchantment this engine has already built
    -- from the server's registry (a retail enchantment id is dropped, not resolved). The
    -- server checks the same thing; this is the second wall for a record stored before it.
    local src = type(entry.data) == 'table' and entry.data or {}
    local data = {}
    for _, field in ipairs(RECORD_FIELDS) do
        local v = src[field]
        local tv = type(v)
        if tv == 'string' or tv == 'boolean' or (tv == 'number' and v == v and v ~= math.huge and v ~= -math.huge) then
            data[field] = v
        end
    end
    if type(src.enchant) == 'string' and src.enchant ~= '' then
        if netToLocal[src.enchant] then
            data.enchant = netToLocal[src.enchant]
        else
            print('[mp] RecordsSync: ' .. netId .. ' names an enchantment that is not a shared record; dropped')
        end
    end
    if type(src.effects) == 'table' then
        -- LSER arrays come back 1-based integer-keyed, which is what createRecordDraft wants.
        local effects = {}
        for _, e in ipairs(src.effects) do
            if type(e) == 'table' then
                local copy = {}
                for _, field in ipairs(EFFECT_FIELDS) do
                    if e[field] ~= nil then copy[field] = e[field] end
                end
                effects[#effects + 1] = copy
            end
        end
        data.effects = effects
    end
    if MADE_FROM_BASE[entry.kind] then -- finding 906
        local okB, base, exact = pcall(worldmp.madeFrom, data, draftType.records)
        if okB and base then
            local script = exact and type(base.mwscript) == 'string' and base.mwscript or ''
            data.template = base
            madeFromId[entry.recordNetId] = base.id
            data.mwscript = WORN_SCRIPTS[string.lower(script)] and script or ''
        end
    end
    local ok, rec = pcall(function()
        return world.createRecord(draftType.createRecordDraft(data))
    end)
    if not ok then
        print('[mp] RecordsSync: could not build ' .. tostring(entry.kind) .. ' ' .. netId
            .. ': ' .. tostring(rec))
        return
    end
    netToLocal[netId] = rec.id
    localToNet[rec.id] = netId
    recordsSynced = recordsSynced + 1
end

-- ================================================================== handlers

local handlers = {}

handlers.MP_WorldTime = function(data)
    if type(data.gameHour) ~= 'number' then return end
    target = data
    -- Finding 199: a heartbeat between a rest and its TimeOffset answer dropped the rest's
    -- in-flight hours (pendingJump = 0), so until the answer the target sat that many hours
    -- behind the clock and the slew walked the character's calendar back (a day counter could
    -- see Day go back and forward). Keep them held -- unless the server's own clock took them
    -- (a shared rest, [rules] restsPersonal off: the WorldTime is the echo) or no answer came.
    local serverAbs = targetAbsOf(data)
    -- Finding 2603: A REST THE SERVER HAS NOT HEARD OF IS IN FLIGHT AT THE JOIN TOO. It waits in the outbox and goes out
    -- again after this. Without it the arrival below put the calendar back by the rest, and the answer forward again: every
    -- day counter saw two new days. The Welcome has taken out of the outbox what the server did apply (its offset has that).
    if not adoptedClock then
        local hours = 0
        for _, b in ipairs(outbox.pending('WorldTimeRequest')) do hours = hours + (tonumber(b.advanceHours) or 0) end
        if hours > pendingJump then
            splitSky = splitSky or splitWas
            if splitSky then pendingSky = pendingSky + hours - pendingJump end
            pendingJump = hours
        end
    end
    local held = pendingJump
    if held > 0 and targetAbs then
        local advance = serverAbs - (targetAbs - personalOffset - pendingJump)
        if advance > ECHO_HOURS then held = math.max(0, held - advance) end
    end
    if held > 0 and pendingSince and lastTickAt and lastTickAt - pendingSince > PENDING_HOLD_SECONDS then
        held = 0
    end
    targetAbs = serverAbs + personalOffset + held
    timeApplied = timeApplied + 1
    pendingJump = held
    if held == 0 then pendingSince = nil end
    pendingSky = splitSky and math.min(pendingSky, held) or 0
    applySkyLag()
    -- ADOPT THE WORLD'S CLOCK OUTRIGHT ON ARRIVAL. The server's clock free-runs whether or
    -- not anyone is connected, so a world left alone for an afternoon is game-DAYS ahead of
    -- a client that just booted. Slewing that difference walks the sky through cycle after
    -- cycle of day and night while the player stands there watching. Time of day is not
    -- something to converge on — it is a fact about the world you just entered. Take it in
    -- one step, then slew from there for the ordinary drift between two running clocks.
    if not adoptedClock then
        adoptedClock = true
        local t = readLocalTime()
        if t and writeLocalTime(fromAbs(targetAbs)) then
            lastLocalAbs = targetAbs   -- ours, not a rest: keep the jump detector quiet
        end
    end
    if type(data.timeScale) == 'number' and data.timeScale ~= timeScale then
        timeScale = data.timeScale
        -- The server owns the rate too: match it so our free-run does not drift away
        -- between broadcasts. timeScale 0 is legal (a frozen world).
        local ok, err = pcall(function() world.setGameTimeScale(timeScale) end)
        if not ok then print('[mp] setGameTimeScale failed: ' .. tostring(err)) end
    end
end

handlers.MP_WorldWeatherAuthority = function(data)
    if type(data.region) ~= 'string' then return end
    local holder = data.holderId
    regionHolder[data.region] = (type(holder) == 'number' and holder ~= 0) and holder or nil
    if regionHolder[data.region] == nil then
        lastWeatherSent = nil -- lost it: re-announce from scratch if we get it back
    end
    tellRolledRegions()
end

handlers.MP_WorldWeather = function(data)
    if type(data.region) ~= 'string' or type(data.current) ~= 'number' then return end
    -- The broadcast is global; only the region we are standing in is ours to render, and
    -- the holder must never apply its own echo back onto itself.
    --
    -- EXCEPT the continuity handback (`restore`), which the server sends to the NEW HOLDER
    -- immediately after granting it the region, carrying the weather that region had before it
    -- went dormant. That arrives after the grant, so this guard used to discard it — leaving the
    -- holder on whatever weather it rolled at boot. Solo, that is a fresh roll every session:
    -- the "weather is randomised on each load" report.
    if isHolderOf(data.region) and data.restore ~= true then return end
    -- TRANSITION WITH THE HOLDER, not after it. changeWeather on the holder starts a transition:
    -- its `current` stays the OLD weather, with the new one as `next`, until the transition has
    -- run its game time -- and applying only `current` left everyone else under the old sky for
    -- the holder's whole transition (s175: 90 s on a slow client and still not there). Start the
    -- same transition here the moment it begins.
    local target = (type(data.next) == 'number' and data.next ~= data.current) and data.next or data.current
    -- OT3-278: a region our character's quest changed keeps our sky. A ModRegion makes the region
    -- ours for good; a ChangeWeather holds until the shared sky moves on from what it was.
    local low = string.lower(data.region)
    lastShared[low] = target
    if isHolderOf(data.region) then handed[low] = { target = target, till = lastWeatherAt + HANDED_SECONDS } end -- finding 2953
    if personalChances[low] then return end
    local pw = personalWeather[low]
    if pw then
        if pw.shared == nil then pw.shared = target end
        if target == pw.shared then return end
        personalWeather[low] = nil
    end
    local rec = weatherRecordAt(target)
    if not rec then
        print('[mp] weather index ' .. tostring(data.current) .. ' unknown here')
        return
    end
    local ok, err = pcall(function() core.weather.changeWeather(data.region, rec) end)
    if not ok then
        print('[mp] changeWeather(' .. data.region .. ') failed: ' .. tostring(err))
        return
    end
    weatherApplied = { region = data.region, current = data.current, next = data.next, target = target }
    print(string.format('[mp] weather applied: %s current=%s next=%s target=%s', data.region, tostring(data.current), tostring(data.next), tostring(target)))
end

-- OT3-83: a script's ChangeWeather on a NON-holder, forwarded by the server to us, the holder.
-- Applied like any change of ours: the next tickWeather says it to everyone.
handlers.MP_WorldWeatherScript = function(data)
    if type(data.region) ~= 'string' or type(data.current) ~= 'number' then return end
    if not isHolderOf(data.region) then return end -- lost the region meanwhile: the new holder's sky wins
    local rec = weatherRecordAt(data.current)
    if not rec then return end
    local ok, err = pcall(function() core.weather.changeWeather(data.region, rec) end)
    if not ok then print('[mp] script changeWeather(' .. data.region .. ') failed: ' .. tostring(err)) end
end

-- OT3-83: ModRegion (endgame blight) somebody's script ran, saved by the server and replayed at
-- join. mp.modRegion applies without noting, so this never echoes back.
handlers.MP_WorldModRegion = function(data)
    if type(data.region) ~= 'string' or type(data.chances) ~= 'table' then return end
    if not mp.modRegion then return end -- engine baked before the binding
    -- OT3-278: our own ModRegion for this region is still on its way (un-acknowledged): the
    -- join's replay of the saved chances is the older word. Ours stays; the replay overwrites it there.
    for region in pairs(outbox.pendingBy('WorldModRegion', 'region')) do
        if string.lower(tostring(region)) == string.lower(data.region) then return end
    end
    local ok, err = pcall(mp.modRegion, data.region, data.chances)
    if not ok then print('[mp] modRegion(' .. data.region .. ') failed: ' .. tostring(err)) end
    modRegionApplied = modRegionApplied + 1
end

-- OT3-278: S->C WeatherOverrides {modRegions, weather}: the full set of sky overrides of the
-- world we see (our character's, or the party anchor's while following). Applied over the
-- shared sky. A region dropped from the set goes back to the shared sky; ModRegion chances
-- cannot be read back, so a dropped one keeps its chances on this engine until the next
-- region roll (the shared WorldWeather still wins over it from here on).
handlers.MP_WeatherOverrides = function(data)
    personalMode = true
    if mp.isSystem and mp.isSystem() == true then return end -- the peer keeps the shared sky only
    local mods = type(data.modRegions) == 'table' and data.modRegions or {}
    local weather = type(data.weather) == 'table' and data.weather or {}
    local nextChances, nextWeather = {}, {}
    for region, chances in pairs(mods) do
        if type(region) == 'string' and type(chances) == 'table' then
            local low = string.lower(region)
            nextChances[low] = chances
            if mp.modRegion then
                local ok, err = pcall(mp.modRegion, region, chances)
                if not ok then print('[mp] personal modRegion(' .. region .. ') failed: ' .. tostring(err)) end
            end
        end
    end
    for region, current in pairs(weather) do
        if type(region) == 'string' and type(current) == 'number' then
            current = math.floor(current + 0.5) -- a whole weather index (it came as a float)
            local low = string.lower(region)
            local prev = personalWeather[low]
            nextWeather[low] = (prev and prev.current == current) and prev or { current = current, shared = lastShared[low] }
            local rec = weatherRecordAt(current)
            if rec then pcall(function() core.weather.changeWeather(region, rec) end) end
        end
    end
    for low in pairs(personalWeather) do
        if not nextWeather[low] and not nextChances[low] and lastShared[low] ~= nil then
            local rec = weatherRecordAt(lastShared[low])
            if rec and ownRegion and string.lower(ownRegion) == low then
                pcall(function() core.weather.changeWeather(ownRegion, rec) end)
            end
        end
    end
    personalChances, personalWeather = nextChances, nextWeather
    tellRolledRegions()
    weatherOverrideCount = weatherOverrideCount + 1
end

handlers.MP_RecordCreateAck = function(data)
    if data.tempId == nil then return end -- no key, nothing to clear: t[nil] = nil throws, and a throwing handler goes silent
    local localId = pendingRecords[data.tempId]
    pendingRecords[data.tempId] = nil
    if not localId or type(data.recordNetId) ~= 'string' then return end
    keepOlder(data.recordNetId, localId)
    netToLocal[data.recordNetId] = localId
    localToNet[localId] = data.recordNetId
    local gained = pendingAcquired[localId]
    pendingAcquired[localId] = nil
    if gained and deps and deps.declareNowFn then
        readyCredits[#readyCredits + 1] = { id = data.recordNetId, n = gained } -- finding 913
        readyAt = readyAt or core.getRealTime()
    elseif gained then
        outbox.send('PlayerItemAcquired', { id = data.recordNetId, n = gained })
    end
    if pendingSpellAdds[localId] then
        pendingSpellAdds[localId] = nil
        outbox.send('PlayerSpellbook', { add = { data.recordNetId }, remove = {} })
    end
    if (gained or holdSince) and deps and deps.declareNowFn then deps.declareNowFn() end
    local list = waiting[localId]
    waiting[localId] = nil
    for _, w in ipairs(list or {}) do guard.step('worldmp.whenRegistered', w.fn) end
end

-- The server would not mint the record (caps or ceiling, backlog 323): forget the pending
-- id so a later ack for a reused tempId cannot bind the wrong local record, and say why.
handlers.MP_RecordCreateRefused = function(data)
    if data.tempId ~= nil then
        local localId = pendingRecords[data.tempId]
        if localId then pendingAcquired[localId] = nil; pendingSpellAdds[localId] = nil; noHold[localId] = true; waiting[localId] = nil end
        pendingRecords[data.tempId] = nil
        if holdSince and deps and deps.declareNowFn then deps.declareNowFn() end -- finding 913
    end
    print('[mp] record refused: ' .. tostring(data.reason))
end

handlers.MP_RecordsSync = function(data)
    -- OT3-278: each record isolated: one the engine refuses must not lose every later one.
    for _, entry in ipairs(data.records or {}) do
        guard.entry('RecordsSync', applyRecord, entry)
    end
end

handlers.MP_WorldCellReset = function(data)
    if type(data.cellKey) ~= 'string' then return end
    print('[mp] cell reset: ' .. data.cellKey)
    if deps.onCellResetFn then deps.onCellResetFn(data.cellKey) end
end

handlers.MP_WorldMapExplored = function(data)
    -- Applied through mp.setMapExplored (mwmp/luabindings.cpp -> WindowManager::
    -- addVisitedLocation): a peer's discovery puts the location on OUR map. Interior keys
    -- carry no grid position, so only exterior cells can travel.
    local applied = 0
    for _, key in ipairs(data.cellKeys or {}) do
        if type(key) == 'string' then
            exploredIn[key] = true
            -- OT3: the cell's local-map fog starts clear (it was explored in an earlier
            -- session; fog is not kept anywhere else, so a rejoin painted it black again).
            if mp.revealMapCell then pcall(mp.revealMapCell, key) end
            local gx, gy = key:match('^(-?%d+),(-?%d+)$')
            if gx then
                -- NAMED cells only: vanilla adds a visited location when the player enters
                -- a named exterior (windowmanagerimp.cpp), never the wilderness. An unnamed
                -- key fell back to the key itself and painted markers called "3" (backlog 259).
                local okc, cell = pcall(function() return world.getExteriorCell(tonumber(gx), tonumber(gy)) end)
                local name = okc and cell and cell.name or ''
                if name ~= '' then
                    local ok, err = pcall(function() mp.setMapExplored(name, tonumber(gx), tonumber(gy)) end)
                    if ok then
                        applied = applied + 1
                    else
                        print('[mp] setMapExplored(' .. key .. ') failed: ' .. tostring(err))
                    end
                end
            end
        end
    end
    mp.set('mapExploredIn', string.format('%.0f', applied))
    if not mapTilesPainted and #(data.cellKeys or {}) > 0 then mapTilesWanted = true end -- asked for in tickMap
end

-- Finding 558: places ShowMap marked for this character: the record's at a login, or those beside a
-- journal stage a friend was just credited with.
handlers.MP_MapShown = function(data)
    if not mp.showMap then return end -- an engine without the binding
    for _, name in ipairs(type(data.names) == 'table' and data.names or {}) do
        if type(name) == 'string' and name ~= '' then
            shownKnown[name:lower()] = true
            mp.showMap(name)
        end
    end
end

-- Finding 723: the pictures of the cells this character explored, in parts; painted in one go.
handlers.MP_WorldMapTiles = function(data)
    for _, t in ipairs(type(data.tiles) == 'table' and data.tiles or {}) do
        local gx, gy = tostring(t.cellKey):match('^(-?%d+),(-?%d+)$')
        if gx and type(t.px) == 'string' then
            mapTilesIn[#mapTilesIn + 1] = { x = tonumber(gx), y = tonumber(gy), px = t.px }
            if mapTileKnown[t.cellKey] == nil then mapTileKnown[t.cellKey] = t.px end -- never over one sent since
        end
    end
    if data.last ~= true then return end
    local tiles = mapTilesIn
    mapTilesIn = {}
    mapTilesPainted = true
    if #tiles > 0 and mp.setWorldMapTiles then mp.setWorldMapTiles(tiles) end
    mp.set('mapTilesIn', string.format('%.0f', #tiles))
end

-- Finding 2820: the rooms walked before, in parts.
handlers.MP_RoomsWalked = function(data)
    if not mp.setWalkedRoom then return end
    for _, r in ipairs(type(data.rooms) == 'table' and data.rooms or {}) do
        if type(r.cellKey) == 'string' and type(r.walked) == 'string' then
            rooms.known[r.cellKey] = r.walked
            mp.setWalkedRoom(r.cellKey, r.walked)
        end
    end
    if data.last == true then rooms.ready = true end
end

worldmp.handlers = handlers

-- The server refused our Rest/Wait ([rules] timeSkip: a guest may not fast-forward the
-- host's game). The engine already advanced OUR clock and the jump detector adopted it into
-- the target, so without this the refused player lived up to a minute ahead of everyone
-- else until the next periodic WorldTime slewed them back. Hand the hours back now; the
-- slew rolls the sky back over a couple of seconds, the same way another player's rest
-- rolls it forward. social.lua tells the player why.
-- OT3-108: the server took our rest as personal and says what our offset is now. The jump
-- the detector already adopted (pendingJump) is part of it, so swap one for the other; this
-- holds whether or not a WorldTime landed in between and cleared pendingJump.
-- OT3-278: `sky` is the part of the offset our clock shows (whole days under the server's shared
-- sky rule): the sun here is the peer's sun, which is what burns a vampire. An older server sends
-- only `hours`.
-- OT3-1096: `clock` is the part our CLOCK applies (what scripts and dialogue read), `sky` the part
-- the drawn sky shows, `split` that the server keeps them apart ([rules] restClock = "character"
-- under the shared sky). A server before OT3-1096 sends no `clock`: the clock is the sky, as before.
handlers.MP_TimeOffset = function(data)
    local sky = tonumber(data.sky) or tonumber(data.hours) or 0
    local hours = tonumber(data.clock) or sky
    -- Finding 198: swap out only the in-flight hours THIS answer covers (the growth of the
    -- server's total). A 40-day jail term is two requests and two answers; the first dropped the
    -- whole jump and added back 720 h, so the slew snapped the prisoner's calendar back ten days
    -- until the second answer, and every day counter saw two new days.
    local raw = tonumber(data.hours) or hours
    local covered = math.min(pendingJump, math.max(0, raw - personalRaw))
    if targetAbs then targetAbs = targetAbs - covered + (hours - personalOffset) end
    pendingJump = pendingJump - covered
    if pendingJump <= 0 then pendingSince = nil end -- finding 199
    personalRaw = raw
    personalOffset = hours
    skyOffset = math.min(sky, hours)
    splitSky = data.split == true
    -- Finding 198: hours still in flight (a later part's answer) keep the sky held back.
    pendingSky = splitSky and math.min(pendingSky, pendingJump) or 0
    applySkyLag()
    -- Finding 2501: a werewolf who died wakes in the morning. In one step: walked there, it took a quarter of a minute among
    -- people who attack a wolf. And nobody there saw them change: known as a werewolf for good is worse than the night (quietturn.hpp).
    if data.now == true and mp.quietWolfTurn then pcall(mp.quietWolfTurn) end
    if data.now == true and targetAbs and adoptedClock and writeLocalTime(fromAbs(targetAbs)) then lastLocalAbs = targetAbs end
end

-- OT3-3689 (the rest of finding 2678): while the computer slept with the tab open nobody played, and the server has put the next
-- worsening of Corprus as much later. This engine's own copy goes above the record's (identity.lua keepLiveExtras), so that one is
-- moved: at the Welcome, before the world's clock comes in and the engine makes up for every day in between.
function worldmp.corprusWaited(record)
    local due = type(record.corprus) == 'table' and tonumber(record.corprus.next)
    local ok, st = pcall(function() return mp.corprusState() end)
    if due and ok and type(st) == 'table' and type(st.next) == 'number' and due > st.next then
        pcall(function() mp.setCorprusState(st.worsenings, due) end)
    end
end

function worldmp.timeRefused()
    if targetAbs and pendingJump > 0 then targetAbs = targetAbs - pendingJump end
    pendingJump = 0
    pendingSince = nil
    pendingSky = 0 -- OT3-1096: the clock goes back, so the sky is not held behind it
    applySkyLag()
    timeRefused = timeRefused + 1
end

-- ================================================================== region / map

local function tickRegion()
    local player = playerObj()
    if not player or not player.cell then return end
    local ok, region = pcall(function() return player.cell.region end)
    if not ok then return end
    -- Interiors report no region (RefId empty -> nil): keep the last exterior one rather
    -- than flapping the server's occupancy on every doorway.
    if type(region) ~= 'string' or region == '' or region == ownRegion then return end
    ownRegion = region
    lastWeatherSent = nil
    -- Finding 2951: back within one change of weather the sky still turns to the neighbour's, and that is no roll of this region's.
    for _, pw in pairs(personalWeather) do pw.settled = nil end
    mp.sendEvent('WorldRegionChange', { region = region })
end

function worldmp.onCellEntered(cellKey)
    if type(cellKey) == 'string' and not exploredSent[cellKey] then
        exploredPending[cellKey] = true
    end
end

-- Finding 723: ask once for the painted map, and send the pictures of the cells painted since.
local function tickMapTiles(now)
    if not mp.getWorldMapTile then return end -- an engine without the binding
    if mapTilesWanted then
        mapTilesWanted, mapTilesIn = false, {}
        mp.sendEvent('WorldMapTilesGet', {})
    end
    local tiles = {}
    for key, due in pairs(mapTileDue) do
        if now >= due.at and #tiles < MAP_TILES_PER_MSG then
            local gx, gy = key:match('^(-?%d+),(-?%d+)$')
            local px = mp.getWorldMapTile(tonumber(gx), tonumber(gy))
            if px then
                mapTileDue[key] = nil
                if px ~= mapTileKnown[key] then
                    mapTileKnown[key] = px
                    tiles[#tiles + 1] = { cellKey = key, px = px }
                end
            else
                due.tries = due.tries + 1
                due.at = now + MAP_TILE_SETTLE
                if due.tries >= MAP_TILE_TRIES then mapTileDue[key] = nil end
            end
        end
    end
    if #tiles > 0 then
        mp.sendEvent('WorldMapTiles', { tiles = tiles })
        mapTilesOut = mapTilesOut + #tiles
        mp.set('mapTilesOut', string.format('%.0f', mapTilesOut))
    end
end

-- Finding 558: "I have marked it on your map" (ShowMap) was this page's only: tell the server the names.
local function tickMapShown()
    if not mp.takeMapShown then return end -- an engine without the binding
    for _, name in ipairs(mp.takeMapShown()) do
        name = name:lower()
        if not shownKnown[name] then
            shownKnown[name] = true
            shownPending[#shownPending + 1] = name
        end
    end
    while #shownPending > 0 do
        local names = {}
        for i = 1, math.min(#shownPending, SHOWN_PER_MSG) do names[i] = shownPending[i] end
        outbox.send('MapShown', { names = names })
        for _ = 1, #names do table.remove(shownPending, 1) end -- only once the send went out
    end
end

-- Finding 2820: a room that was left is told at the next beat, the one around the player twice a minute.
local function tickRooms(now)
    if not mp.takeWalkedRooms then return end -- an engine without the binding
    if not rooms.ready then
        if not rooms.asked and (next(exploredSent) or next(exploredIn)) then
            rooms.asked = true
            mp.sendEvent('RoomsWalkedGet', {})
        end
        return
    end
    rooms.now = now
    local here = deps.ownCellKeyFn and deps.ownCellKeyFn() or nil
    for key, walked in pairs(mp.takeWalkedRooms()) do
        if walked == rooms.known[key] then rooms.due[key] = nil else rooms.due[key] = walked end
    end
    local list, chars = {}, 0
    for key, walked in pairs(rooms.due) do
        if #list < rooms.PER_MSG and (chars == 0 or chars + #walked <= rooms.CHARS) and (key ~= here or now >= rooms.at) then
            list[#list + 1] = { cellKey = key, walked = walked }
            chars = chars + #walked
            if key == here then rooms.at = now + rooms.EVERY end
        end
    end
    if #list == 0 then return end
    if mp.sendEvent('RoomsWalked', { rooms = list }) == false then return end -- no line: they stay due
    for _, r in ipairs(list) do rooms.known[r.cellKey], rooms.due[r.cellKey], rooms.told[r.cellKey] = r.walked, nil, now end
end

local function tickMap(now)
    if now - lastMapFlush < MAP_FLUSH then return end
    lastMapFlush = now
    guard.step('worldmp.tickMapTiles', tickMapTiles, now)
    guard.step('worldmp.tickMapShown', tickMapShown)
    guard.step('worldmp.tickRooms', tickRooms, now)
    local keys = {}
    for key in pairs(exploredPending) do keys[#keys + 1] = key end
    if #keys == 0 then return end
    outbox.send('WorldMapExplored', { cellKeys = keys })
    -- OT3-278: remembered as sent only once the send went out (it is tried again at the next
    -- flush otherwise; the cells were marked sent and dropped before it).
    for _, key in ipairs(keys) do
        exploredSent[key] = true
        if key:match('^%-?%d+,%-?%d+$') then mapTileDue[key] = { at = now + MAP_TILE_SETTLE, tries = 0 } end
    end
    exploredPending = {}
end

-- ================================================================== tick / mirror

-- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
-- Finding 711: for the scenarios only. The page reads none of it, and a player paid for it twice a second.
local function mirror()
    local localT = readLocalTime()
    if localT then
        mp.set('gameTime', json.encode({
            gameHour = math.floor((localT.gameHour or 0) * 100 + 0.5) / 100,
            day = localT.day, month = localT.month, year = localT.year,
            abs = math.floor(absHours(localT) * 100 + 0.5) / 100,
        }))
    end
    -- OT3-1096: the hour the sky is drawn at, and how far it is behind the clock above.
    local okh, skyHour = pcall(function() return mp.skyHour and mp.skyHour() end)
    mp.set('skyHour', (okh and type(skyHour) == 'number') and string.format('%.2f', skyHour) or '')
    mp.set('skyLag', string.format('%.2f', skyLagApplied))
    mp.set('timeScale', timeScale and string.format('%.2f', timeScale) or '')
    mp.set('clockWritable', clockWritable == nil and '' or tostring(clockWritable))
    mp.set('timeApplied', string.format('%.0f', timeApplied))
    mp.set('timeRequests', string.format('%.0f', timeRequests))
    mp.set('timeRefused', string.format('%.0f', timeRefused))
    mp.set('region', ownRegion or '')
    local holder = ownRegion and regionHolder[ownRegion] or nil
    mp.set('weatherHolder', holder and string.format('%.0f', holder) or 'none')
    mp.set('isWeatherHolder', tostring(isHolderOf(ownRegion)))
    mp.set('weatherApplied', weatherApplied and json.encode(weatherApplied) or '')
    -- OT3-249: the sky this engine DRAWS (core.weather, the cell overloads tickWeather uses), not
    -- what was asked: a ChangeWeather during a transition is queued behind it (WeatherManager::
    -- addWeatherTransition), so a scenario waits for {current = the index, next = none} before it
    -- shoots a weather. Indices on the wire's order; '' indoors (no sky).
    local sky = ''
    -- Before init (no deps) there is no player: '' and the rest of the mirror goes on.
    local okp, cell = pcall(function() local p = playerObj(); return p and p.cell end)
    if okp and cell then
        local okc, cur = pcall(function() return core.weather.getCurrent(cell) end)
        if okc and cur then
            local index = buildWeatherIndex()
            local okn, nxt = pcall(function() return core.weather.getNext(cell) end)
            local okt, tr = pcall(function() return core.weather.getTransition(cell) end)
            sky = json.encode({ current = index[cur.recordId], next = (okn and nxt) and index[nxt.recordId] or nil,
                transition = (okt and type(tr) == 'number') and math.floor(tr * 100 + 0.5) / 100 or nil })
        end
    end
    mp.set('skyWeather', sky)
    mp.set('modRegionApplied', tostring(modRegionApplied))
    local po = {}
    for k in pairs(personalChances) do po[#po + 1] = 'm:' .. k end
    -- %.0f, not tostring: a weather index that came over the network is a float on this Lua
    -- (tostring(6.0) == "6.0"), one the engine noted is an integer ("6"), and the set read
    -- "w:mournhold region=6.0" after a relog (s719/s717, sweep of 1d545cd5).
    for k, w in pairs(personalWeather) do po[#po + 1] = 'w:' .. k .. '=' .. string.format('%.0f', w.current) end
    table.sort(po)
    mp.set('weatherOverrides', table.concat(po, ','))
    mp.set('weatherOverridesApplied', tostring(weatherOverrideCount))
    mp.set('weatherReasserts', tostring(personalReasserts)) -- OT3-1021
    local recs = {}
    local described = {}
    for netId, localId in pairs(netToLocal) do
        recs[netId] = localId
        local info = worldmp.describeRecord(localId)
        if info then described[netId] = info end
    end
    mp.set('netRecords', json.encode(recs))
    -- What each shared record actually IS on this client (name/effect/enchantment), so a
    -- scenario can prove the REAL record resolved rather than a same-shaped placeholder.
    mp.set('netRecordInfo', json.encode(described))
    mp.set('recordsSynced', string.format('%.0f', recordsSynced))
end
-- @testhook end

local function tickRecordDeps(now)
    for localId, entry in pairs(pendingDeps) do
        if localToNet[entry.dep] then
            pendingDeps[localId] = nil
            worldmp.registerRecord(localId) -- the dependency has a server id now
        elseif now > entry.until_ then
            pendingDeps[localId] = nil
            -- Never ship it with an untranslatable reference: say so instead.
            print('[mp] record ' .. tostring(localId) .. ' not shared: its referenced record '
                .. tostring(entry.dep) .. ' was never acked')
        end
    end
end

function worldmp.tick(now)
    -- OT3-278: each isolated (guard.step): the clock, the weather, the map and the mirror do not
    -- depend on each other, and one that threw skipped every later one.
    guard.step('worldmp.tickRecordDeps', tickRecordDeps, now)
    guard.step('worldmp.tickHold', tickHold, now)
    if now >= nextTickAt then
        nextTickAt = now + TICK
        guard.step('worldmp.tickClock', tickClock, now)
        guard.step('worldmp.tickRegion', tickRegion)
    end
    guard.step('worldmp.tickWeather', tickWeather, now)
    guard.step('worldmp.tickPersonalSky', tickPersonalSky, now) -- OT3-1021
    guard.step('worldmp.tickMap', tickMap, now)
    -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
    if now - lastMirror >= MIRROR_INTERVAL then
        lastMirror = now
        guard.step('worldmp.mirror', mirror)
    end
    -- @testhook end
end

-- OT3-1063 finding 720: A REST IS TOLD BEFORE WHAT IT CHANGED. The jump detector runs every TICK, the
-- pack is declared on its own 2 s beat: a declaration that fell between the end of a rest (a wait, a trip,
-- a jail term) and the next tick showed enchanted items recharged by hours the server had not heard of. It
-- kept the old charge, and the peer's next report took the recharge off the player's own item (live
-- 2026-12-18: a seven-hour rest arrived 5 ms after the pack). Called before a pack goes out.
function worldmp.tellRest(now)
    guard.step('worldmp.tickClock', tickClock, now)
end

function worldmp.reset()
    target = nil
    targetAbs = nil
    adoptedClock = false -- next world's clock is adopted outright, not slewed towards
    lastLocalAbs = nil
    lastTickAt = nil
    timeRequests = 0
    timeRefused = 0
    pendingJump = 0
    pendingSince = nil
    personalOffset = 0
    personalRaw = 0
    skyOffset = 0 -- OT3-1096: the next world's TimeOffset says again
    splitWas = splitWas or splitSky
    splitSky = false
    pendingSky = 0
    -- Finding 2950: THE SKY STAYS WHERE IT IS. This runs when the line is lost, too, and the engine goes on drawing: with the lag
    -- dropped here, whoever had rested saw noon turn to midnight until the join was answered. The clock runs on, so the sky
    -- behind it does; every join says the lag anew (MP_TimeOffset, and MP_WorldTime for a character without one).
    pcall(function() mp.takeSleptHours() end) -- finding 591: hours slept before this world are not its followers'
    timeApplied = 0
    ownRegion = nil
    regionHolder = {}
    lastWeatherSent = nil
    weatherApplied = nil
    personalMode = false
    personalChances = {}
    personalWeather = {}
    tellRolledRegions()
    lastShared = {}
    lastSaidTarget = {}
    handed = {}
    personalReasserts = 0
    lastPersonalSkyAt = 0
    -- netToLocal / localToNet STAY (finding 554). This engine keeps every record it made or built
    -- until the page goes, and the server never reuses an id (one registry for every world, backlog
    -- 315). Cleared, a reconnect had a second copy of each built under the same server id: the
    -- restored record named the copy, so the player's own enchanted gear came off, quick keys to
    -- made spells and potions pointed at nothing, and the first declaration dropped the items.
    pendingRecords = {}
    pendingAcquired = {}
    waiting = {}
    pendingDeps = {}
    pendingSpellAdds = {}
    holdSince, holdNudged, noHold, readyCredits, readyAt = nil, false, {}, {}, nil
    behindSince, behindOwes = nil, false
    recordsSynced = 0
    exploredPending = {}
    exploredSent = {}
    -- Finding 723: what the lost connection carried may not have arrived; a cell entered again says
    -- its picture again. The painted map itself is this page's and stays (mapTilesPainted); an answer
    -- cut off half way is asked for again at the next restore.
    mapTileDue, mapTileKnown, mapTilesIn, mapTilesWanted = {}, {}, {}, false
    shownPending, shownKnown = {}, {}
    -- Finding 2820: a room told on the lost line may not have arrived: what was told in the last half minute is told again.
    for key, at in pairs(rooms.told) do
        if rooms.now - at <= rooms.EVERY then rooms.due[key] = rooms.due[key] or rooms.known[key] end
    end
    rooms.told = {}
    rooms.known, rooms.asked = {}, rooms.ready
end

-- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
-- ================================================================== test hooks

-- Advance the LOCAL clock the way resting does, so the jump detector (the real mechanism)
-- is what produces the WorldTimeRequest.
function worldmp.testRest(hours)
    local localT = readLocalTime()
    if not localT then return end
    writeLocalTime(fromAbs(absHours(localT) + hours))
end

-- Mint a custom item record locally, exactly like enchanting/alchemy would, and register
-- it with the server. Returns the local id.
-- `noRegister` mints a record that never reaches the server. Its only use is to make one
-- client's dynamic-id counter diverge from the other's: both clients rebuild every SHARED
-- record, so their `Generated:0x<n>` counters otherwise advance in lockstep and the same
-- number means the same record by accident — which would let a broken registry pass a
-- cross-client test (measured: both clients minted `Generated:0x2` for it).
function worldmp.testCreateRecord(name, noRegister)
    local ok, rec = pcall(function()
        return world.createRecord(types.Armor.createRecordDraft({
            name = name,
            model = 'meshes/marker_error.osgt',
            icon = '',
            type = types.Armor.TYPE.Cuirass,
            weight = 3,
            value = 777,
            health = 250,
            baseArmor = 17,
            enchantCapacity = 0,
        }))
    end)
    if not ok then
        print('[mp] testCreateRecord failed: ' .. tostring(rec))
        return nil
    end
    if not noRegister then
        worldmp.registerRecord(rec.id)
        local player = playerObj()
        if player then
            world.createObject(rec.id):moveInto(types.Actor.inventory(player))
        end
    end
    mp.set('lastRecordLocalId', rec.id)
    return rec.id
end

-- Mint a custom SPELL the way spellmaking does, and register it (§M7 kind "spell").
function worldmp.testCreateSpell(name)
    local effectId = nil
    local okE = pcall(function()
        for _, rec in ipairs(core.magic.effects.records) do
            if rec.id then effectId = rec.id break end
        end
    end)
    if not okE or not effectId then
        print('[mp] testCreateSpell: no magic effects in this content')
        return nil
    end
    local ok, rec = pcall(function()
        return world.createRecord(core.magic.spells.createRecordDraft({
            name = name,
            type = core.magic.SPELL_TYPE.Spell,
            cost = 15,
            effects = { { id = effectId, range = 0, area = 0,
                magnitudeMin = 5, magnitudeMax = 9, duration = 7 } },
        }))
    end)
    if not ok then
        print('[mp] testCreateSpell failed: ' .. tostring(rec))
        return nil
    end
    worldmp.registerRecord(rec.id)
    mp.set('lastSpellLocalId', rec.id)
    return rec.id
end

-- Mint an ENCHANTED item: enchantment record + an armor record that references it, which
-- is the case where a raw local id would poison the peer twice over.
-- `name@base` enchants that armour of the content files instead, as the engine does: its whole record,
-- another name and capacity and the enchantment (finding 906).
function worldmp.testCreateEnchanted(name)
    local base = nil
    if name:find('@', 1, true) then name, base = name:match('^(.-)@(.+)$') end
    local effectId = nil
    pcall(function()
        for _, rec in ipairs(core.magic.effects.records) do
            if rec.id then effectId = rec.id break end
        end
    end)
    if not effectId then
        print('[mp] testCreateEnchanted: no magic effects in this content')
        return nil
    end
    local okE, ench = pcall(function()
        return world.createRecord(core.magic.enchantments.createRecordDraft({
            type = core.magic.ENCHANTMENT_TYPE.ConstantEffect,
            charge = 100,
            cost = 10,
            isAutocalc = false,
            effects = { { id = effectId, range = 0, area = 0,
                magnitudeMin = 3, magnitudeMax = 3, duration = 0 } },
        }))
    end)
    if not okE then
        print('[mp] testCreateEnchanted: enchantment failed: ' .. tostring(ench))
        return nil
    end
    local okA, armor = pcall(function()
        if base then
            return world.createRecord(types.Armor.createRecordDraft({ template = types.Armor.records[base],
                name = name, enchantCapacity = 40, enchant = ench.id }))
        end
        return world.createRecord(types.Armor.createRecordDraft({
            name = name,
            model = 'meshes/marker_error.osgt',
            icon = '',
            type = types.Armor.TYPE.Helmet,
            weight = 2,
            value = 900,
            health = 200,
            baseArmor = 11,
            enchantCapacity = 20,
            enchant = ench.id,
        }))
    end)
    if not okA then
        print('[mp] testCreateEnchanted: armor failed: ' .. tostring(armor))
        return nil
    end
    worldmp.registerRecord(armor.id) -- registers the enchantment first
    local player = playerObj()
    if player then
        world.createObject(armor.id):moveInto(types.Actor.inventory(player))
    end
    mp.set('lastEnchantLocalId', armor.id)
    return armor.id
end
-- @testhook end

-- What a record resolves to here, including its enchantment chain: the scenarios compare
-- this across clients, because a placeholder stand-in still "exists".
function worldmp.describeRecord(recordId)
    for _, entry in ipairs(RECORD_KIND_OF_TYPE) do
        local ok, rec = pcall(function() return entry.t.records[recordId] end)
        if ok and rec then
            local out = { kind = entry.kind, name = rec.name or '', base = madeFromId[localToNet[recordId]] }
            local okc, cost = pcall(function() return rec.cost end)
            if okc and cost then out.cost = cost end
            local oke, enchant = pcall(function() return rec.enchant end)
            if oke and type(enchant) == 'string' and enchant ~= '' then
                out.enchant = enchant
                local oken, ench = pcall(function() return core.magic.enchantments.records[enchant] end)
                if oken and ench then
                    local effects = effectsData(ench)
                    out.enchantEffect = effects and effects[1] and effects[1].id or ''
                    local okch, charge = pcall(function() return ench.charge end)
                    if okch then out.enchantCharge = charge end
                end
            end
            local effects = effectsData(rec)
            if effects and effects[1] then
                out.effect = effects[1].id
                out.magnitude = effects[1].magnitudeMax
            end
            return out
        end
    end
    return nil
end

-- Region ids from a ScriptNote are the script's spelling; the server keys regions by what
-- cell.region reports here. Map case-insensitively onto a region we already know of.
local function canonRegion(region)
    local low = string.lower(region)
    if ownRegion and string.lower(ownRegion) == low then return ownRegion end
    for r in pairs(regionHolder) do
        if string.lower(r) == low then return r end
    end
    return region
end

-- OT3-1021: a script's ChangeWeather on this engine is our character's sky from the frame the
-- engine noted it, not from the frame the note is sent: the note goes out through the meter
-- (avatars.lua NOTE_SENDS_PER_SEC) and sat 3 s behind a purse's 200 enable notes in s992, while
-- every WorldWeather in that gap re-applied the shared weather over it. avatars.lua calls this
-- as it takes the note; noteChangeWeather (the send) keeps the claim.
function worldmp.claimChangeWeather(n)
    if not personalMode then return end
    if type(n) ~= 'table' or type(n.region) ~= 'string' or type(n.weather) ~= 'number' then return end
    if mp.isSystem and mp.isSystem() == true then return end -- the peer's copy is nobody's sky
    local low = string.lower(canonRegion(n.region))
    personalWeather[low] = { current = n.weather, shared = lastShared[low] }
end

-- OT3-83 (ScriptNote kind='weather'): a script ran ChangeWeather here. The holder's own tick
-- already says it; anyone else forwards it, or the holder's next say overwrites it.
function worldmp.noteChangeWeather(n)
    if type(n.region) ~= 'string' or type(n.weather) ~= 'number' then return end
    local region = canonRegion(n.region)
    if personalMode then
        -- OT3-278: our character's sky. The peer's copy of a client quest script is nobody's: as
        -- the holder it goes back to the shared weather it last said; the server counts the note.
        local low = string.lower(region)
        if mp.isSystem and mp.isSystem() == true then
            local back = lastSaidTarget[low] or lastShared[low]
            local rec = back and weatherRecordAt(back)
            if rec then pcall(function() core.weather.changeWeather(region, rec) end) end
        else
            -- OT3-1021: the claim made when the note was taken stands (its shared sky is the one
            -- heard then, not one a WorldWeather brought while the note waited in the meter).
            local prev = personalWeather[low]
            if not (prev and prev.current == n.weather) then
                personalWeather[low] = { current = n.weather, shared = lastShared[low] }
            end
        end
        mp.sendEvent('WorldWeatherScript', { region = region, current = n.weather })
        return
    end
    if isHolderOf(region) then
        lastWeatherSent = nil -- say it now, not at the next resay
        return
    end
    mp.sendEvent('WorldWeatherScript', { region = region, current = n.weather })
end

-- OT3-83 (ScriptNote kind='modregion'): a script ran ModRegion here (endgame blight). The server
-- saves the chances and replays them to everyone, now and at every join.
function worldmp.noteModRegion(n)
    if type(n.region) ~= 'string' or type(n.chances) ~= 'table' then return end
    -- OT3-278: in personal mode the region now rolls on this engine alone (the server keeps it
    -- on the character). On the peer the engine has already applied it: the chances cannot be
    -- read back here, so the peer's own roll of that region follows them until a restart (the
    -- server never shares it); only the report is made, for the count.
    if personalMode and not (mp.isSystem and mp.isSystem() == true) then
        personalChances[string.lower(n.region)] = n.chances
        tellRolledRegions()
    end
    outbox.send('WorldModRegion', { region = canonRegion(n.region), chances = n.chances }) -- OT3-278: a world fact, one-shot
end

-- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
function worldmp.testWeather(index)
    local rec = weatherRecordAt(index)
    if not rec then
        print('[mp] testWeather: no weather index ' .. tostring(index))
        return
    end
    if not ownRegion then
        print('[mp] testWeather: no region yet')
        return
    end
    local ok, err = pcall(function() core.weather.changeWeather(ownRegion, rec) end)
    if not ok then print('[mp] testWeather failed: ' .. tostring(err)) end
end
-- @testhook end

-- Name of the record an object resolves to here (scenario evidence that a peer got the
-- REAL record and not a placeholder).
function worldmp.recordNameOf(recordId)
    for _, entry in ipairs(RECORD_KIND_OF_TYPE) do
        local ok, rec = pcall(function() return entry.t.records[recordId] end)
        if ok and rec then return rec.name or '' end
    end
    return nil
end

function worldmp.init(d)
    deps = d
end

-- Finding 126: a local jump as the requests that carry it, each within the server's cap.
function worldmp.requestParts(jump)
    local parts = {}
    local left = jump
    while left > MAX_REQUEST_HOURS do
        parts[#parts + 1] = MAX_REQUEST_HOURS
        left = left - MAX_REQUEST_HOURS
    end
    if left > 0 then parts[#parts + 1] = left end
    return parts
end

-- Exposed for the Lua unit runner (wasm-build/lua-tests): the dayspassed math is pure.
worldmp.daysPassedOf = daysPassedOf

return worldmp
