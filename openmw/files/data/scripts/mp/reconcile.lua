-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- Inventory reconciliation: bringing a pack to what a document says it should hold. No engine
-- requires -- the engine's calls arrive as arguments -- so wasm-build/lua-tests runs this code
-- against a stub inventory that applies changes the way the engine does.
--
-- THE ENGINE RULE (mwlua/objectbindings.cpp, mwlua/luamanagerimp.cpp):
--   * remove(n), and the source side of split(n) and moveInto(), change counts AT ONCE;
--   * the add side of moveInto() lands in applyDelayedActions(), which runs after every event
--     handler and the global onUpdate of the frame;
--   * a moved object's own count reads 0 from the call until the end of the frame. Then, if it
--     stacked with an item already held, that stack grew and the moved object stays at 0;
--     otherwise it is the SAME object (same id: ContainerStore::addNewStack keeps the RefNum and
--     registerPtr repoints it), back at its count, with the destination as its parentContainer.
-- So within one frame countOf/getAll see removals but not adds. On a sim peer many network
-- events land in one frame, and every read-then-add reconcile raced itself: an avatar granted
-- the same shortfall twice, an equipped item fabricated three times at spawn (backlog 507),
-- item states written onto stacks that had not arrived yet on a relog. An add is therefore
-- remembered here by the count recorded when it was queued and the frame it was queued in, and
-- a reconcile counts it as held until that frame is over.
local R = {}

-- ---------------------------------------------------------------- frames and in-flight adds
local gen = 0
-- Called at the END of the global onUpdate: every event handler and onUpdate of this frame has
-- run, and the adds queued in it land in applyDelayedActions right after.
function R.nextFrame() gen = gen + 1 end
function R.generation() return gen end

local inflight, inflightGen = {}, 0 -- key -> recordId -> count queued this frame
local function current()
    if inflightGen ~= gen then inflight, inflightGen = {}, gen end
    return inflight
end
function R.queued(key, recordId, n)
    local t = current()
    t[key] = t[key] or {}
    t[key][recordId] = (t[key][recordId] or 0) + n
end
-- How many of a record are on their way into `key`'s inventory and not yet visible to countOf.
function R.inFlight(key, recordId)
    local t = current()[key]
    return (t and t[recordId]) or 0
end
function R.anyInFlight(key)
    local t = current()[key]
    return t ~= nil and next(t) ~= nil
end

-- Move ALL of `obj` into `inventory`, remembering the add until it lands. The count is read
-- before the call: after it, the object says 0.
function R.moveInto(obj, inventory, key, recordId)
    local n = obj.count or 1
    obj:moveInto(inventory)
    if key then R.queued(key, recordId or obj.recordId, n) end
    return n
end

-- What `inventory` holds of a record, counting what is on its way in.
function R.held(inventory, key, recordId)
    local ok, landed = pcall(function() return inventory:countOf(recordId) end)
    return ((ok and landed) or 0) + (key and R.inFlight(key, recordId) or 0)
end

-- ---------------------------------------------------------------- item states (#234)
-- Write one record's item-state bucket onto the stacks the inventory holds for it. Entries are
-- one per stack, each with its stack size `n`; a stateless entry ({n=k}) writes nothing. A
-- stateful entry is written to a piece of EXACTLY n items: the stack is split first when it
-- holds more, and the piece goes back into the inventory (a partly-used or souled item never
-- restacks with fresh ones). Returns how many stateful entries the stacks hold now.
--
-- OT3-1024: BY STATE, NOT BY POSITION. The bucket is in the order of the pack that sent it (the
-- owner's, the server's record), and THIS inventory may hold the same stacks in another order:
-- an avatar body re-adds a relogged pack in its own order, an item dropped and picked up goes to
-- the back of one pack only. Walked by position, and writing never clears a soul, a filled and an
-- empty petty gem held the other way round became two filled gems (s1030 leg 2 retry on
-- 88b3e8a1). Each stateful entry now goes to the stack that most plausibly is it, in passes over
-- all entries (core/stalestates.ts pairStacks on the server): a stack already in that state (no
-- write), then one with the same soul, then a soulless one for a soulless entry, then any; within
-- a pass the nearest condition and charge, then the first in inventory order. A pre-#234 bucket
-- (an entry without `n`) is walked by position, whole stacks, as before.
--
-- The split test reads the stack's LIVE count (split() lowers it at once): a stack of three
-- walked as {n=2},{n=1,soul} must split, or the soul lands on all three gems.
--
-- `itemData(obj)` is types.Item.itemData; `key`, when given, records each moved piece as in
-- flight, so a reconcile later in the same frame does not read the split as a shortfall.
local function writeState(inventory, item, n, st, itemData, key, localId)
    local piece = item
    if n < (item.count or 1) then piece = item:split(n) end
    local d = itemData(piece)
    if st.condition ~= nil then pcall(function() d.condition = st.condition end) end
    if st.charge ~= nil then pcall(function() d.enchantmentCharge = st.charge end) end
    if st.soul ~= nil then pcall(function() d.soul = st.soul end) end
    if piece ~= item then R.moveInto(piece, inventory, key, localId) end
end

local function isStateful(st)
    return st.condition ~= nil or st.charge ~= nil or st.soul ~= nil
end

function R.applyItemStates(inventory, localId, bucket, itemData, key)
    local stacks = {}
    for _, item in ipairs(inventory:getAll()) do
        if item.recordId == localId and (item.count or 1) > 0 then stacks[#stacks + 1] = item end
    end
    if #stacks == 0 then return 0 end
    local legacy = false
    for _, st in ipairs(bucket or {}) do if st.n == nil then legacy = true end end
    local applied = 0
    if legacy then
        local si, left = 1, stacks[1].count or 1
        for _, st in ipairs(bucket or {}) do
            local item = stacks[si]
            if not item then break end
            local n = st.n or left
            if n > left then n = left end
            if isStateful(st) and n > 0 then
                writeState(inventory, item, n, st, itemData, key, localId)
                applied = applied + 1
            end
            left = left - n
            if left <= 0 then
                si = si + 1
                left = stacks[si] and (stacks[si].count or 1) or 0
            end
        end
        return applied
    end
    -- Each stack: its state as this engine holds it and the units no entry has claimed yet.
    local cur, used = {}, {}
    for i, item in ipairs(stacks) do cur[i] = R.readState(item, itemData); used[i] = 0 end
    local function avail(i) return (stacks[i].count or 1) - used[i] end
    local function soulOf(st) return string.lower(tostring(st.soul or '')) end
    local function dist(a, b)
        local d = 0
        for _, f in ipairs({ 'condition', 'charge' }) do
            local x, y = a[f], b[f]
            if x ~= nil or y ~= nil then
                if x == nil or y == nil then d = d + 1e6 else d = d + math.abs(x - y) end
            end
        end
        return d
    end
    -- The entry already describes the stack: the soul is the same (none is none) and each figure
    -- the entry names is there.
    local function holds(st, c)
        if soulOf(st) ~= soulOf(c) then return false end
        if st.condition ~= nil and (c.condition == nil or math.abs(c.condition - st.condition) >= 0.5) then return false end
        if st.charge ~= nil and (c.charge == nil or math.abs(c.charge - st.charge) >= 0.01) then return false end
        return true
    end
    local passes = {
        holds,
        function(st, c) return st.soul ~= nil and soulOf(st) == soulOf(c) end,
        function(st, c) return st.soul == nil and c.soul == nil end,
        function() return true end,
    }
    local need, done = {}, {}
    for e, st in ipairs(bucket or {}) do need[e] = isStateful(st) and math.max(0, st.n) or 0; done[e] = false end
    -- Finding 1524: AN ENTRY THAT WRITES NOTHING STILL HAS ITS STACK (`was`, itemStatesToApply). One of two swords
    -- repaired: the new figure went to the stack nearest to it, the good one beside it, and the worn one stayed worn.
    -- First whoever is there exactly as named, the unchanged ones before the changed; then the unchanged take the nearest.
    local function reserve(ok)
        for _, st in ipairs(bucket or {}) do
            local left = st.was and math.max(0, st.n) - (st.has or 0) or 0
            while left > 0 do
                local best, bestD
                for i = 1, #stacks do
                    if avail(i) > 0 and ok(st.was, cur[i]) then
                        local d = dist(st.was, cur[i])
                        if best == nil or d < bestD then best, bestD = i, d end
                    end
                end
                if not best then break end
                local k = math.min(left, avail(best))
                used[best], left, st.has = used[best] + k, left - k, (st.has or 0) + k
            end
        end
    end
    reserve(holds)
    for p, ok in ipairs(passes) do
        if p == 2 then reserve(function(a, b) return soulOf(a) == soulOf(b) end) end
        for e, st in ipairs(bucket or {}) do
            while need[e] > 0 do
                local best, bestD
                for i = 1, #stacks do
                    if avail(i) > 0 and ok(st, cur[i]) then
                        local d = dist(st, cur[i])
                        if best == nil or d < bestD then best, bestD = i, d end
                    end
                end
                if not best then break end
                local k = math.min(need[e], avail(best))
                if holds(st, cur[best]) then
                    used[best] = used[best] + k
                elseif k < (stacks[best].count or 1) then
                    -- A piece splits off (its live count drops by k): what is left keeps its state.
                    writeState(inventory, stacks[best], k, st, itemData, key, localId)
                else
                    writeState(inventory, stacks[best], k, st, itemData, key, localId)
                    used[best] = used[best] + k
                end
                need[e] = need[e] - k
                done[e] = true
            end
        end
    end
    for e in ipairs(bucket or {}) do if done[e] then applied = applied + 1 end end
    return applied
end

-- Finding 1532: the armour and weapons this actor wears that are worn out (nil: none). Every engine takes such a piece off
-- the body it breaks on; the owner's page only heard the figure and kept it on. A torch counts its light in `condition` and
-- is none of these; a record without any health cannot break.
function R.wornBroken(types, actor)
    local out
    local ok, worn = pcall(types.Actor.getEquipment, actor)
    for _, item in pairs(ok and type(worn) == 'table' and worn or {}) do
        pcall(function()
            if not (types.Armor.objectIsInstance(item) or types.Weapon.objectIsInstance(item)) then return end
            local cond = types.Item.itemData(item).condition
            if cond ~= nil and cond <= 0 and (item.type.record(item).health or 0) > 0 then
                out = out or {}
                out[#out + 1] = item
            end
        end)
    end
    return out
end

-- ---------------------------------------------------------------- a container's stacks (OT3-972)
-- A container op named a record and a count, so the server's debit took the record's TAIL stack:
-- put the empty one of a filled and an empty gem away and the record moved the filled one. The op
-- now names the moved stacks as this engine sees them (objects.lua diffContainer reads the
-- container's stacks before and after); the server only chooses among the stacks it holds.
-- And a chest the server rebuilds carries each entry's stateful stacks (`st`), written onto the
-- objects here (applyContainerStates), so a stored filled gem shows filled before it is taken.

-- An item's own state as the engine holds it: { condition, charge, soul }, each when it has one.
function R.readState(item, itemData)
    local st = {}
    local ok, d = pcall(itemData, item)
    if not ok or d == nil then return st end
    local okc, c = pcall(function() return d.condition end)
    if okc and type(c) == 'number' then st.condition = c end
    local oke, e = pcall(function() return d.enchantmentCharge end)
    if oke and type(e) == 'number' then st.charge = e end
    local oks, sl = pcall(function() return d.soul end)
    if oks and type(sl) == 'string' and sl ~= '' then st.soul = sl end
    return st
end

-- Finding 393: the stacks a player has on ({id, n, condition, charge, soul}), named with a trade's
-- confirm and a letter: this engine gives those away last (MP_TradeApply), so the server must too.
function R.wornStacks(equipment, itemData, toNet)
    local out = {}
    for _, item in pairs(equipment or {}) do
        local st = R.readState(item, itemData)
        st.id, st.n = toNet(item.recordId), item.count or 1
        out[#out + 1] = st
    end
    return out
end

-- Finding 1116: the server names the stacks a trade that fell through takes back (`named`, {n, condition,
-- charge, soul}): of `stacks`, all of one record, the nearest to each, the same soul before any figure and
-- the later in the pack of two alike (what just arrived is at the end). Returns {item, n} in that order.
function R.pickNamed(stacks, named, itemData)
    local out, left = {}, {}
    for i, item in ipairs(stacks) do left[i] = item.count or 1 end
    for _, st in ipairs(named or {}) do
        local need = st.n or 1
        while need > 0 do
            local best, bestD
            for i, item in ipairs(stacks) do
                if left[i] > 0 then
                    local c = R.readState(item, itemData)
                    local d = string.lower(tostring(st.soul or '')) == string.lower(tostring(c.soul or '')) and 0 or 1e9
                    for _, f in ipairs({ 'condition', 'charge' }) do
                        if st[f] ~= nil then d = d + (c[f] == nil and 1e6 or math.abs(st[f] - c[f])) end
                    end
                    if best == nil or d <= bestD then best, bestD = i, d end
                end
            end
            if not best then return out end
            local n = math.min(need, left[best])
            left[best], need = left[best] - n, need - n
            out[#out + 1] = { item = stacks[best], n = n }
        end
    end
    return out
end

-- Units of `localId` in `inventory` whose gem holds a soul (finding 051: MP_SelfItemStates says
-- "soul captured" when the peer's report raises it).
function R.soulUnits(inventory, localId, itemData)
    local n = 0
    for _, item in ipairs(inventory:getAll()) do
        if item.recordId == localId and (item.count or 1) > 0 and R.readState(item, itemData).soul then
            n = n + (item.count or 1)
        end
    end
    return n
end

-- One text per distinct state ('' = none), to count a container's units by state.
function R.stateKey(st)
    if type(st) ~= 'table' then return '' end
    if st.condition == nil and st.charge == nil and st.soul == nil then return '' end
    return string.lower(tostring(st.soul or '')) .. '|' .. tostring(st.condition or '') .. '|' .. tostring(st.charge or '')
end

-- Count one stack into `byState` (stateKey -> { n, st }).
function R.countState(byState, st, n)
    local k = R.stateKey(st)
    local e = byState[k]
    if not e then e = { n = 0, st = st }; byState[k] = e end
    e.n = e.n + (n or 1)
end

-- What changed between two such counts of one record: the states that rose (`rising`) or fell,
-- each with how many units, into `pool` (stateKey -> { n, st }).
function R.addStateMoves(pool, before, after, rising)
    local keys = {}
    for k in pairs(before or {}) do keys[k] = true end
    for k in pairs(after or {}) do keys[k] = true end
    for k in pairs(keys) do
        local b = (before and before[k] and before[k].n) or 0
        local a = (after and after[k] and after[k].n) or 0
        local d = rising and (a - b) or (b - a)
        if d > 0 then
            local st = (after and after[k] and after[k].st) or (before and before[k] and before[k].st)
            local e = pool[k]
            if not e then e = { n = 0, st = st }; pool[k] = e end
            e.n = e.n + d
        end
    end
end

-- The op's `stacks` for `n` units out of `pool`: { {n=, condition=, charge=, soul=}, ... }
-- covering exactly n units, taken out of the pool; nil (and the pool untouched) when the pool
-- cannot say what all n units were -- the op then names nothing and the server keeps its rule.
function R.drawStacks(pool, n)
    if not pool or not n or n <= 0 then return nil end
    local keys, have = {}, 0
    for k, e in pairs(pool) do if e.n > 0 then keys[#keys + 1] = k; have = have + e.n end end
    if have < n then return nil end
    table.sort(keys)
    local out, need = {}, n
    for _, k in ipairs(keys) do
        if need <= 0 then break end
        local e = pool[k]
        local take = math.min(e.n, need)
        local one = { n = take }
        if e.st then one.condition, one.charge, one.soul = e.st.condition, e.st.charge, e.st.soul end
        out[#out + 1] = one
        e.n = e.n - take
        if e.n <= 0 then pool[k] = nil end
        need = need - take
    end
    return out
end

local function sameAs(cur, want)
    if string.lower(tostring(cur.soul or '')) ~= string.lower(tostring(want.soul or '')) then return false end
    if want.condition ~= nil and (cur.condition == nil or math.abs(cur.condition - want.condition) >= 0.5) then return false end
    if want.charge ~= nil and (cur.charge == nil or math.abs(cur.charge - want.charge) >= 0.01) then return false end
    return true
end

-- Write a container entry's stateful stacks `want` (the server's row: { {n, condition?, charge?,
-- soul?}, ... }; units it does not cover are fresh) onto the store's stacks of `localId`.
-- IDEMPOTENT: a wanted state some stack already holds is that stack (a resync, a second canonical
-- state in a frame, writes nothing again); only the rest is written, onto a piece split off a
-- stack nobody wants as it is -- one with no soul first. Never a count change: what this writes
-- is fidelity, the reconcile above owns the items. `key` records the split pieces as in flight.
-- Returns how many pieces were written.
function R.applyContainerStates(inventory, localId, want, itemData, key)
    if type(want) ~= 'table' or #want == 0 then return 0 end
    local stacks = {}
    for _, item in ipairs(inventory:getAll()) do
        if item.recordId == localId and (item.count or 1) > 0 then
            stacks[#stacks + 1] = { item = item, st = R.readState(item, itemData), left = item.count or 1 }
        end
    end
    local need = {}
    for _, w in ipairs(want) do
        local n = tonumber(type(w) == 'table' and w.n) or 1
        if type(w) == 'table' and (w.condition ~= nil or w.charge ~= nil or w.soul ~= nil) then
            for _, s in ipairs(stacks) do
                if n <= 0 then break end
                if s.left > 0 and sameAs(s.st, w) then
                    local k = math.min(s.left, n)
                    s.left, n = s.left - k, n - k
                end
            end
            if n > 0 then need[#need + 1] = { st = w, n = n } end
        end
    end
    local written = 0
    for _, nd in ipairs(need) do
        local n = nd.n
        for pass = 1, 2 do
            for _, s in ipairs(stacks) do
                if n <= 0 then break end
                if s.left > 0 and (pass == 2 or s.st.soul == nil) then
                    local k = math.min(s.left, n)
                    local piece = s.item
                    local whole = k >= (s.item.count or 1)
                    local ok = pcall(function()
                        if not whole then piece = s.item:split(k) end
                        local d = itemData(piece)
                        if nd.st.condition ~= nil then pcall(function() d.condition = nd.st.condition end) end
                        if nd.st.charge ~= nil then pcall(function() d.enchantmentCharge = nd.st.charge end) end
                        if nd.st.soul ~= nil then pcall(function() d.soul = nd.st.soul end) end
                        if piece ~= s.item then R.moveInto(piece, inventory, key, localId) end
                    end)
                    if ok then written = written + 1 end
                    s.left, n = s.left - k, n - k
                end
            end
        end
    end
    return written
end

-- ---------------------------------------------------------------- a relayed delta's stacks (OT3-975)
-- A ContainerUpdate relayed to another viewer of a shared row (a merchant's stock) carried a count
-- only, so the dn > 0 created a fresh object: a filled gem somebody sold in showed empty here until
-- the next ContainerState, and the dn < 0 removed the first stacks of the record, which could be
-- the filled one when the buyer took an empty gem. The delta now names the stacks that moved
-- (`st`, the server's row: { {n, condition?, charge?, soul?}, ... }; units it does not cover are
-- fresh), and both sides follow it.

-- A put's pieces: one per stateful stack (capped at dn units in all), then the fresh rest.
-- { {n = k, st = {...}}, ..., {n = rest} }; no st = one fresh piece of dn.
function R.deltaPieces(dn, st)
    local out, left = {}, dn
    if type(st) == 'table' then
        for _, w in ipairs(st) do
            if left <= 0 then break end
            if type(w) == 'table' and (w.condition ~= nil or w.charge ~= nil or w.soul ~= nil) then
                local k = math.min(left, math.max(1, math.floor(tonumber(w.n) or 1)))
                out[#out + 1] = { n = k, st = { condition = w.condition, charge = w.charge, soul = w.soul } }
                left = left - k
            end
        end
    end
    if left > 0 then out[#out + 1] = { n = left } end
    return out
end

-- Write one stack's state onto `item` (its item data); false when the engine refused it.
function R.writeState(item, st, itemData)
    if type(st) ~= 'table' then return false end
    return (pcall(function()
        local d = itemData(item)
        if st.condition ~= nil then pcall(function() d.condition = st.condition end) end
        if st.charge ~= nil then pcall(function() d.enchantmentCharge = st.charge end) end
        if st.soul ~= nil then pcall(function() d.soul = st.soul end) end
    end))
end

-- Apply a relayed delta of `dn` units of `localId` to `inventory`. A put creates one object per
-- piece (deltaPieces), each with its state written before it moves in (states differ, so the
-- engine keeps them apart). A take removes the stacks `st` names first, then fresh units (what the
-- server's row gave up was fresh when the delta names nothing more), then whatever is left.
-- Returns the units created (dn > 0) or removed (dn < 0).
function R.applyDelta(inventory, localId, dn, st, itemData, createObject)
    local done = 0
    if dn > 0 then
        for _, piece in ipairs(R.deltaPieces(dn, st)) do
            local ok = pcall(function()
                local created = createObject(localId, piece.n)
                if piece.st then R.writeState(created, piece.st, itemData) end
                created:moveInto(inventory)
            end)
            if ok then done = done + piece.n end
        end
        return done
    end
    if dn >= 0 then return 0 end
    local stacks = {}
    for _, item in ipairs(inventory:getAll()) do
        if item.recordId == localId and (item.count or 1) > 0 then
            stacks[#stacks + 1] = { item = item, st = R.readState(item, itemData), left = item.count or 1 }
        end
    end
    local function take(s, k)
        if k <= 0 then return 0 end
        local ok = pcall(function() s.item:remove(k) end)
        if not ok then return 0 end
        s.left = s.left - k
        return k
    end
    local need = -dn
    if type(st) == 'table' then
        for _, w in ipairs(st) do
            local n = math.min(need, math.max(1, math.floor(tonumber(type(w) == 'table' and w.n) or 1)))
            if type(w) == 'table' and (w.condition ~= nil or w.charge ~= nil or w.soul ~= nil) then
                for _, s in ipairs(stacks) do
                    if n <= 0 then break end
                    if s.left > 0 and sameAs(s.st, w) then
                        local k = take(s, math.min(s.left, n))
                        n, need, done = n - k, need - k, done + k
                    end
                end
            end
        end
    end
    for pass = 1, 2 do
        for _, s in ipairs(stacks) do
            if need <= 0 then break end
            if s.left > 0 and (pass == 2 or R.stateKey(s.st) == '') then
                local k = take(s, math.min(s.left, need))
                need, done = need - k, done + k
            end
        end
    end
    return done
end

-- Finding 2423: WHICH SOULS THE OWNER GAVE UP. `now`: this doc's states, `before`: what the last doc named (the second value
-- returned then). A soul the last doc named and this one does not was used, sold or handed in: its gem is the one to go.
-- A soul no doc has named yet is not in it: the body has just trapped it, and the owner's page has not heard.
function R.soulsGone(before, now)
    local souls, gone = {}, {}
    for rid, bucket in pairs(now or {}) do
        for _, st in ipairs(bucket) do
            if type(st.soul) == 'string' and st.soul ~= '' then
                local of, k = souls[rid] or {}, string.lower(st.soul)
                souls[rid], of[k] = of, (of[k] or 0) + math.max(1, math.floor(tonumber(st.n) or 1))
            end
        end
    end
    for rid, of in pairs(before or {}) do
        for k, n in pairs(of) do
            local d = n - (souls[rid] and souls[rid][k] or 0)
            if d > 0 then gone[rid] = gone[rid] or {}; gone[rid][k] = d end
        end
    end
    return gone, souls
end

-- OT3-3804: `n` of one server id over this engine's own ids for it (world.lua localsOf, the newest last): what the pack
-- holds of the older ones counts first, the newest takes the rest. One id, which is nearly always: that id, all of it.
function R.overLocals(inventory, locals, n)
    local out, left = {}, n
    for i, id in ipairs(locals) do
        local here = left
        if i < #locals then
            local ok, have = pcall(function() return inventory:countOf(id) end)
            here = math.min(left, ok and tonumber(have) or 0)
        end
        out[#out + 1] = { id = id, n = here }
        left = left - here
    end
    return out
end

-- ---------------------------------------------------------------- bringing a pack to a doc
-- opts:
--   inventory     the pack
--   items         { {id = localRecordId, n = count}, ... } -- what it must hold
--   createObject  function(recordId, n) -> object (world.createObject)
--   key           in-flight key for this pack
--   shed          true: remove surplus and every record `items` does not list (an avatar, whose
--                 doc is the truth); false: grant only (a player's own restore -- holding MORE
--                 than the debounced doc is ordinary)
--   keep          { [recordId] = true } never shed (what the owner has equipped)
--   onlyListed    with shed: bring the listed records to their counts (n = 0 removes them all)
--                 and leave every other record as it is
--   log           optional function(message)
--   states        optional { [recordId] = bucket }: with shed, a surplus goes from the units no
--                 stateful entry of the doc's bucket names first (OT3-1475); needs itemData
--   itemData      types.Item.itemData, to read each stack's state
--   gone          optional { [recordId] = { [soul] = n } } (soulsGone): a surplus takes these first (finding 2423)
-- Returns { added = n, removed = n, unresolved = {ids}, pending = bool }. `pending` means adds
-- are in flight or a surplus is still on its way in: call again next frame, and it converges.
function R.reconcileInventory(opts)
    local inv, key = opts.inventory, opts.key
    local out = { added = 0, removed = 0, unresolved = {}, pending = false }
    local want = {}
    for _, e in ipairs(opts.items or {}) do
        if e.id then
            -- OT3-1861 (finding 417): ONE SPELLING, THE ENGINE'S. A list naming `Misc_SoulGem_Lesser`
            -- was counted (countOf takes any letter case) and then shed (an object says its id in
            -- lower case): the item was deleted, or made and shed for ever, and a container
            -- refilled itself on every pass. A record this engine minted keeps its id.
            local id = e.id:find('^Generated:') and e.id or e.id:lower()
            want[id] = (want[id] or 0) + (e.n or 1)
        end
    end
    -- OT3-1475: A SURPLUS IS SHED FROM THE UNITS THE DOC'S STATES DO NOT NAME. The first stacks
    -- went whatever they held, so an avatar holding a filled and an empty petty gem, its owner
    -- having put the EMPTY one away, shed the filled one; the state gate (itemStatesToApply) never
    -- wrote the record's unchanged soul back, the body's next report said "no soul", and that
    -- report (the soul is the peer's outright) emptied the record (s1030 leg 2 round 2). With
    -- `opts.states[recordId]` (the doc's bucket) and `opts.itemData`, the units a
    -- stateful entry matches are kept for it and the rest go first; then anything.
    local function removeFromStacks(recordId, n, bucket)
        local gone = opts.gone and opts.gone[recordId] -- finding 2423
        local stacks = {}
        for _, item in ipairs(inv:getAll()) do
            if item.recordId == recordId and (item.count or 1) > 0 then
                stacks[#stacks + 1] = { item = item, left = item.count or 1, keep = 0,
                    st = ((type(bucket) == 'table' or gone) and opts.itemData) and R.readState(item, opts.itemData) or nil }
            end
        end
        if type(bucket) == 'table' and opts.itemData then
            for _, w in ipairs(bucket) do
                if type(w) == 'table' and isStateful(w) then
                    local want = math.max(1, math.floor(tonumber(w.n) or 1))
                    for _, s in ipairs(stacks) do
                        if want <= 0 then break end
                        local free = s.left - s.keep
                        if free > 0 and sameAs(s.st, w) then
                            local k = math.min(free, want)
                            s.keep, want = s.keep + k, want - k
                        end
                    end
                end
            end
        end
        local done = 0
        -- Finding 2423: pass 0 is the gem whose soul the owner used. An empty one names no state, so nothing kept it, and
        -- after a login it lies before the filled ones: it went, the body reported the used soul, and the owner had it back.
        for pass = gone and 0 or 1, 2 do
            for _, s in ipairs(stacks) do
                if done >= n then break end
                local avail = pass < 2 and (s.left - s.keep) or s.left
                if pass == 0 then
                    local k = s.st and s.st.soul and string.lower(s.st.soul)
                    avail = math.min(avail, k and gone[k] or 0)
                    if avail > 0 then avail = math.min(avail, n - done); gone[k] = gone[k] - avail end
                end
                if avail > 0 then
                    local take = math.min(n - done, avail)
                    if pcall(function() s.item:remove(take) end) then
                        done, s.left = done + take, s.left - take
                        if s.keep > s.left then s.keep = s.left end
                    end
                end
            end
        end
        return done
    end
    for recordId, n in pairs(want) do
        local ok, landed = pcall(function() return inv:countOf(recordId) end)
        landed = (ok and landed) or 0
        local coming = key and R.inFlight(key, recordId) or 0
        local short = n - landed - coming
        if short > 0 then
            local okc, obj = pcall(opts.createObject, recordId, short)
            if okc and obj then
                R.moveInto(obj, inv, key, recordId)
                out.added = out.added + short
                if opts.log then opts.log(string.format('adds %d x %s (doc says %d, had %d, %d on the way)', short, recordId, n, landed, coming)) end
            else
                out.unresolved[#out.unresolved + 1] = recordId
            end
        elseif short < 0 and opts.shed then
            local surplus = -short
            local done = removeFromStacks(recordId, math.min(surplus, landed), opts.states and opts.states[recordId])
            out.removed = out.removed + done
            if opts.log then opts.log(string.format('sheds %d x %s (doc says %d, had %d, %d on the way)', done, recordId, n, landed, coming)) end
            -- Whatever is still in flight lands after this frame; the next pass removes it.
            if done < surplus then out.pending = true end
        end
    end
    -- onlyListed (OT3-278 warm resume): `items` names the only records to touch; nothing else is shed.
    if opts.shed and not opts.onlyListed then
        local keep = opts.keep or {}
        for _, item in ipairs(inv:getAll()) do
            local rid = item.recordId
            if not want[rid] and not keep[rid] and (item.count or 1) > 0 then
                local n = item.count or 1
                if pcall(function() item:remove(n) end) then
                    out.removed = out.removed + n
                    if opts.log then opts.log(string.format('sheds %d x %s (not in the doc)', n, tostring(rid))) end
                end
            end
        end
        -- A record the doc no longer lists that is still arriving: gone next pass.
        local t = key and current()[key]
        if t then
            for rid in pairs(t) do if not want[rid] and not keep[rid] then out.pending = true end end
        end
    end
    if key and R.anyInFlight(key) then out.pending = true end
    return out
end

-- ---------------------------------------------------------------- what the body spends itself
-- How many of a record the body SPENDS ON ITS OWN (arrows, bolts, thrown weapons: the avatar
-- looses them on the peer) a re-applied doc may bring it to (OT3-278). The owner's engine spends
-- its own copy too (weaponanimation.cpp releaseArrow), so the record follows -- but only on the
-- owner's next 2 s inventory diff. A doc built in between (a Marksman skill-up right after the
-- shot is the usual one) still lists the shot arrow, and granting that "shortfall" put it back
-- on the body: the last arrows of a quiver were fired twice, each landing in the world for anyone
-- to pick up. So after a body's first doc the doc may LOWER such a count (the owner fired, sold,
-- dropped) but RAISE it only by what the doc itself gained since the previous doc (bought,
-- looted, picked up): want = min(docNow, held + max(0, docNow - docPrev)). A shot the peer
-- loosed and the owner did not leaves the body one short, never one over.
function R.spendableWant(docNow, docPrev, held)
    return math.min(docNow, held + math.max(0, docNow - (docPrev or 0)))
end
-- Finding 535: A LOWER COUNT WAITS FOR THE SHOT IT MAY BE. The owner's record can say one arrow fewer
-- just before this body looses that same arrow (live 2026-12-13: 50 ms after the release). Taking one
-- off then, and the shot taking another, left the body one short for good, and the last arrow of every
-- quiver was shot by nobody. So a lower count is applied only once the record has not fallen for
-- SPEND_SETTLE: by then the shot has left, and a count the shot did not explain (sold, dropped, a shot
-- this body never loosed) still comes off. `wait` is this body's { record -> when }; `fell`: this
-- doc lists fewer than the one before. Returns the count to use now.
R.SPEND_SETTLE = 2.0
function R.spendableCut(wait, rid, want, fell, held, now)
    if want >= held then wait[rid] = nil; return want end
    if fell or not wait[rid] then wait[rid] = now + R.SPEND_SETTLE end
    if now < wait[rid] then return held end
    wait[rid] = nil
    return want
end

-- ---------------------------------------------------------------- item states a doc may write
-- Which of a record's item-state entries a doc applied to an avatar body may write (OT3-278).
-- The body's wear and cast-on-strike drain are the PEER's: the doc's figure for them is the
-- server's copy of the body's last report, older than any swing since, and writing it on every
-- refresh refunded that wear (a free repair per inventory change). So: on a body's FIRST doc
-- (appliedV nil) every entry seeds the body; afterwards only an entry whose client stamp `vs[i]`
-- (AvatarState.itemStatesV, server playerstate.ts stampItemStates) is newer than the newest the
-- body has applied -- a repair, a recharge, a cast from the item, a stack just acquired. The
-- others become bare {n} and write nothing; `was` says which stack each one is (finding 1524).
-- Returns the bucket to hand applyItemStates, or nil when nothing in it may be written.
function R.itemStatesToApply(bucket, vs, appliedV)
    if appliedV == nil then return bucket end
    local out, any = {}, false
    for i, st in ipairs(bucket or {}) do
        local v = (vs and tonumber(vs[i])) or 0
        if v > appliedV then out[i] = st; any = true
        else out[i] = { n = st.n, was = isStateful(st) and st.n and st or nil } end -- finding 1524: which one it is
    end
    return any and out or nil
end
-- Finding 1697: AZURA'S STAR IS EMPTIED IN PLACE. Writing a state never takes a soul away, so the body kept the soul its
-- owner had used and reported it back: the star was full again. `bucket`: the doc's word on the record, asked only when it
-- holds a newer change of the owner's. As many souls come off as the body has over the doc, those the doc does not name first.
R.STAR = 'misc_soulgem_azura'
function R.emptyStars(inventory, localId, bucket, itemData)
    if string.lower(tostring(localId)) ~= R.STAR then return 0 end
    local named, want = {}, 0
    for _, st in ipairs(bucket or {}) do
        if st.soul ~= nil then
            local k, n = string.lower(tostring(st.soul)), st.n or 1
            named[k], want = (named[k] or 0) + n, want + n
        end
    end
    local over, gone, stacks = R.soulUnits(inventory, localId, itemData) - want, 0, {}
    for _, item in ipairs(inventory:getAll()) do
        if item.recordId == localId and (item.count or 1) > 0 then
            local soul = R.readState(item, itemData).soul
            if soul then stacks[#stacks + 1] = { item = item, k = string.lower(soul) } end
        end
    end
    for pass = 1, 2 do
        for _, s in ipairs(stacks) do
            local n = s.item.count or 1
            if over >= n and not s.done then
                if pass == 1 and (named[s.k] or 0) >= n then named[s.k] = named[s.k] - n
                elseif pcall(function() itemData(s.item).soul = nil end) then s.done, over, gone = true, over - n, gone + n end
            end
        end
    end
    return gone
end
-- The newest client stamp a doc's itemStatesV carries (0 when none).
function R.maxStateV(statesV)
    local m = 0
    for _, vs in pairs(statesV or {}) do
        for _, v in ipairs(vs) do if (tonumber(v) or 0) > m then m = tonumber(v) end end
    end
    return m
end

-- ---------------------------------------------------------------- spells a doc sheds
-- Which spells to take off an avatar's body when its doc is (re)applied (OT3-278). On a body's
-- FIRST apply (prevGranted nil) everything the doc does not list goes: that is the template
-- NPC's own spell kit. On every later apply only what an EARLIER doc granted and this one no
-- longer lists goes (the owner cured it, unlearned it, a curse was lifted). A spell the body
-- picked up on the peer itself -- a disease from a bite, a blight, a curse -- was never in a
-- doc the record could have had: the server only learns of it from avatarEffectsTick's report,
-- a second or more later, and an AvatarState already in flight (or any inventory change before
-- the report lands) lacks it. Shedding "everything not listed" stripped it before the owner
-- ever heard of it. present / docSet / prevGranted are { spellId -> true }.
function R.spellsToShed(present, docSet, prevGranted)
    local drop = {}
    for sid in pairs(present) do
        if not docSet[sid] and (prevGranted == nil or prevGranted[sid]) then drop[#drop + 1] = sid end
    end
    table.sort(drop)
    return drop
end

-- ---------------------------------------------------------------- spells the world gave
-- Which spells on an avatar's body to report as the WORLD's (a disease, blight, a curse) rather
-- than its owner's: present on the body, absent from the doc, not reported yet. Only once the
-- doc has been applied in an EARLIER frame: spell add/remove land at the end of the frame
-- (magicbindings.cpp), so until then the body still carries the template NPC's spells, or one
-- the doc just dropped -- and every one of them was reported as the player's and kept by the
-- server for good (phantom spells, PLAYTEST item 12). appliedGen is the frame the doc was last
-- applied in, nil when it has not been or is due again.
function R.worldGivenSpells(present, docSpells, reported, appliedGen)
    local adds = {}
    if appliedGen == nil or appliedGen >= gen then return adds end
    for sid in pairs(present) do
        if not docSpells[sid] and not reported[sid] then adds[#adds + 1] = sid end
    end
    table.sort(adds)
    return adds
end

-- ---------------------------------------------------------------- spells the world cured
-- OT3-1063 (finding 260): which doc-held spells the WORLD took off an avatar's body: on it at the
-- last tick (prev, same body), gone now, still in the doc, curable (a disease or blight: a
-- friend's Cure Common Disease Other lands on the avatar of a driving player, and is instant,
-- so no relayed effect ever tells the owner), not reported yet. Only against a doc applied in an
-- earlier frame, as worldGivenSpells: a shed the doc itself asked for drops it from docSpells.
function R.worldCuredSpells(prev, present, docSpells, reported, appliedGen, curable)
    local out = {}
    if prev == nil or appliedGen == nil or appliedGen >= gen then return out end
    for sid in pairs(prev) do
        if not present[sid] and docSpells[sid] and not reported[sid] and curable(sid) then out[#out + 1] = sid end
    end
    table.sort(out)
    return out
end

-- ---------------------------------------------------------------- whose instance is it
-- OT3-1063 (finding 261): is this active-spell instance on an avatar the OWNER's own copy (put
-- there by MP_AvatarActiveSpells with caster = the avatar), or one the world cast? The record id
-- alone cannot tell: a friend's Fortify Strength on a player already running their own Fortify
-- Strength is the same record, and the engine stacks it (activespells.cpp addToSpells merges
-- only the same source AND the same caster) -- but the tick skipped it as the owner's, so the
-- friend's buff never reached the player until their own copy ran out. The caster decides; an
-- instance with no caster readable falls back to the record rule.
function R.ownerInstance(knownRecord, casterId, bodyId)
    if not knownRecord then return false end
    if casterId == nil or bodyId == nil then return true end
    return casterId == bodyId
end

-- OT3-1063 (finding 264): ABSORB, THE CASTER'S HALF, AS THE PEER SEES IT. A player's Absorb hit on
-- a peer NPC (or a friend) is applied on the peer with the player's AVATAR as caster, so the
-- caster's gain lands on the avatar. The peer reports what its instances hold and the owner mirrors
-- it, so a refused, reflected, resisted or absorbed hit gives nothing, and the gain ends with the
-- peer's instance (expiry, dispel, the target gone), never with a local copy of the target.
-- `instances` = plain { casterId, effects = { { id, affectedAttribute, affectedSkill,
-- magnitudeThisFrame } } }. Returns levels (['attr:strength'] = n, ['skill:block'] = n: fortify
-- while the instance runs), rates (health/magicka/fatigue per second) and whether any absorb
-- effect of this caster is on the target at all.
local ABSORB_LEVEL = { absorbattribute = 'attr', absorbskill = 'skill' }
local ABSORB_DYN = { absorbhealth = 'health', absorbmagicka = 'magicka', absorbfatigue = 'fatigue' }
R.ABSORB_LEVEL, R.ABSORB_DYN = ABSORB_LEVEL, ABSORB_DYN
-- Finding 1895: WHOM A MIRRORED EFFECT NAMES AS ITS CASTER. Put on a player's second body, an effect names that body. The
-- engine gives the caster of an Absorb what it takes, so an enemy's Absorb Strength took 10 and gave 10 back at once: only
-- the body it had struck was weaker. Nobody is named for those. (A record that moves a bar too keeps the body: the bars
-- travel by themselves, and with no caster it would lose them twice.)
function R.mirrorCaster(rec, indexes, body)
    local level = false
    for _, i in ipairs(indexes or {}) do
        local e = rec and rec.effects and rec.effects[i + 1]
        local id = e and string.lower(tostring(e.id))
        if id and ABSORB_DYN[id] then return body end
        if id and ABSORB_LEVEL[id] then level = true end
    end
    if level then return nil end
    return body
end
function R.absorbSum(instances, casterId)
    local levels, rates, any = {}, {}, false
    for _, sp in ipairs(instances or {}) do
        if casterId ~= nil and sp.casterId == casterId then
            for _, e in ipairs(sp.effects or {}) do
                local id = string.lower(tostring(e.id))
                local m = tonumber(e.magnitudeThisFrame) or 0
                if ABSORB_LEVEL[id] then
                    any = true
                    local stat = ABSORB_LEVEL[id] == 'attr' and e.affectedAttribute or e.affectedSkill
                    if stat and m > 0 then
                        local k = ABSORB_LEVEL[id] .. ':' .. string.lower(tostring(stat))
                        levels[k] = (levels[k] or 0) + m
                    end
                elseif ABSORB_DYN[id] then
                    any = true
                    if m > 0 then rates[ABSORB_DYN[id]] = (rates[ABSORB_DYN[id]] or 0) + m end
                end
            end
        end
    end
    return levels, rates, any
end

-- Finding 1381: WHAT THE SERVER GAVE INTO A DEAD LINE (a friend's step: gold for the help, the item of the stage). The
-- player went on for up to 12 s: sold, paid a trainer, was paid. Taking the record's count of the gold threw that away,
-- or gave back what was spent. So the record names the gives nobody confirmed, `gives` [{k, id, n}], and a page that
-- already held this character adds the ones it has not had (`had`, by k). None of an id whose count comes from the
-- record (`only`: a trade moved it as well), and none of a quest line's own (`line`: this page ran the line). A page that
-- starts from the record (`only` nil) has them all in it. Returns [{id, n}] to add.
function R.lateGives(gives, only, had)
    local out = {}
    for _, g in ipairs(type(gives) == 'table' and gives or {}) do
        if type(g.k) == 'string' and not had[g.k] then
            had[g.k] = true
            if only and not g.line and only[string.lower(tostring(g.id))] == nil and (tonumber(g.n) or 0) > 0 then
                out[#out + 1] = { id = g.id, n = g.n }
            end
        end
    end
    return out
end

-- Finding 1496: money laid on the ground is one pile, gold_005 to gold_100 by its size, and its count is the money
-- (mwclass/misc.cpp createGold). Every pack and record knows it as gold_001 (the server: finding 1528).
function R.packId(id)
    return ({ gold_005 = true, gold_010 = true, gold_025 = true, gold_100 = true })[string.lower(tostring(id))] and 'gold_001' or id
end

-- Finding 1159: THE PACK OF A RELOADED PAGE. The record is what the server had; what a quest's line gave and took in
-- the seconds before a page was closed on a dead link is in the outbox tail that page left (outbox.stored), beside the
-- stage the line wrote. The stage is applied to the new engine (1157), so the reward has to be as well. `list` is
-- the record's [{id,n}]; ids are the server's. Once: a second drop finds nothing here.
-- `gives` (1381) names what the record counts already: the server heard the stage and not the item (`line`, 1416).
-- Finding 1384: `only` = the ids a page that DROPPED sets to the record's count (record.invSrv: a trade, a put, a drop moved them a
-- moment ago); nil on a reloaded page. A line gave one of them meanwhile and the server has not heard: it is no copy of what the
-- server moved, and counts on top. Only a script's gain is told apart so; any other may be the server's own, reported back.
-- Finding 2514: the second answer: what this page laid down or put away of an id, unheard, and the record no longer had: [{id,n}].
function R.withStoredPack(list, outbox, since, gives, only)
    local read = only and outbox.pending or outbox.stored
    local delta, order, any, laid, short = {}, {}, false, {}, {}
    local function away(id, n)
        local k = string.lower(tostring(id))
        laid[k] = (laid[k] or 0) + n
    end
    local function add(id, n)
        if type(id) ~= 'string' or type(n) ~= 'number' then return end
        local k = string.lower(id)
        if only and only[k] == nil then return end
        if not delta[k] then delta[k] = 0 order[#order + 1] = id end
        delta[k] = delta[k] + n
        any = true
    end
    local counted = {}
    for _, g in ipairs(type(gives) == 'table' and gives or {}) do
        if g.line and type(g.id) == 'string' then counted[string.lower(g.id)] = (counted[string.lower(g.id)] or 0) + (tonumber(g.n) or 0) end
    end
    for _, b in ipairs(read('PlayerItemAcquired', since)) do
        local n, k = b.n, string.lower(tostring(b.id))
        if type(n) == 'number' and b.script == true then
            local use = math.min(n, counted[k] or 0)
            counted[k] = (counted[k] or 0) - use
            add(b.id, n - use)
        end
    end
    for _, b in ipairs(read('ItemGain', since)) do
        for _, e in ipairs(type(b.took) == 'table' and b.took or {}) do add(e.id, type(e.n) == 'number' and -e.n or nil) end
    end
    if only then
        -- Finding 1502: this page's pack is ahead of the record by what it moved and nobody heard, and says it again after this.
        -- Set to the record's count, a ring laid in a chest or dropped was there AND in the pack; one taken was nowhere.
        for _, b in ipairs(read('ContainerOpRequest', since)) do
            if type(b.n) == 'number' and b.script ~= true then
                add(b.itemId, b.op == 'take' and b.n or b.op == 'put' and -b.n or nil)
                if b.op == 'put' then away(b.itemId, b.n) end
            end
        end
        for _, b in ipairs(read('ObjectSpawnRequest', since)) do
            -- (`back`, finding 2512: so many are in the pack again.)
            if b.fromInventory == true and type(b.count) == 'number' then
                local n = math.max(0, b.count - (tonumber(b.back) or 0))
                add(R.packId(b.recordId), -n)
                away(R.packId(b.recordId), n)
            end
        end
        for _, b in ipairs(read('ObjectTakeRequest', since)) do -- finding 2002: it is in the pack already
            if b.native == true and type(b.n) == 'number' then add(R.packId(b.itemId), b.n) end
        end
        for _, b in ipairs(read('BarterDone', since)) do add('gold_001', b.gold) end
    end
    if not only then outbox.storedTaken('PlayerItemAcquired', 'ItemGain') end
    if not any then return list end
    local out = {}
    for _, e in ipairs(list or {}) do
        local k = string.lower(tostring(e.id))
        local n = (e.n or 1) + (delta[k] or 0)
        delta[k] = math.min(0, n) -- a second stack of it takes the rest
        if n > 0 then out[#out + 1] = { id = e.id, n = n } end
    end
    for _, id in ipairs(order) do
        local n = delta[string.lower(id)]
        if n > 0 then out[#out + 1] = { id = id, n = n } end
        local lost = math.min(-n, laid[string.lower(id)] or 0)
        if lost > 0 then short[#short + 1] = { id = id, n = lost } end
    end
    return out, short
end

return R
