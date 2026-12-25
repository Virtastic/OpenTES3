-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- A stub world whose inventories change the way the ENGINE's do (mwlua/objectbindings.cpp):
--   * remove(n) and the source side of split(n)/moveInto() change counts at once;
--   * split(n) returns a new object OUTSIDE any inventory;
--   * moveInto() zeroes the moved object at once and lands only at endFrame() -- the engine's
--     applyDelayedActions. There, when it stacks with an item already held, that stack grows and
--     the moved object stays at count 0; otherwise the SAME object (same id: ContainerStore::
--     addNewStack copies the RefNum and registerPtr repoints it) is in the destination with its
--     count back and a parentContainer. Gold always lands as a gold_001 stack (a new object);
--   * a count of 0 (or asking for more than the count) throws "Can't remove", as the engine does;
--   * items stack when record and item data are equal (ContainerStore::stacks);
--   * a record id is one id in any letter case: countOf and createObject take either spelling, and
--     an object says its own in lower case (a minted `Generated:` id keeps its form).
-- The old run.lua fake applied adds at once and removals never, so it could not see a single
-- one of the same-frame bugs this exists to catch (backlog 507).
local F = {}

local function copy(t)
    local o = {}
    for k, v in pairs(t or {}) do o[k] = v end
    return o
end
local function norm(id) return id:match('^Generated:') and id or id:lower() end
local function sameData(a, b)
    for _, k in ipairs({ 'condition', 'enchantmentCharge', 'soul' }) do
        if (a or {})[k] ~= (b or {})[k] then return false end
    end
    return true
end

function F.new()
    local W = { queue = {} }
    local Obj = {}
    Obj.__index = Obj
    local nextId = 0
    local function newObj(recordId, count, data)
        nextId = nextId + 1
        return setmetatable({ recordId = norm(recordId), count = count, data = copy(data), id = 'o' .. nextId }, Obj)
    end
    local function removeCheck(self, n)
        if n <= 0 or n > self.count then
            error("Can't remove " .. tostring(n) .. ' of ' .. tostring(self.count) .. ' items')
        end
    end
    function Obj:isValid() return true end
    function Obj:remove(n)
        n = n or self.count
        removeCheck(self, n)
        self.count = self.count - n
    end
    function Obj:split(n)
        removeCheck(self, n)
        self.count = self.count - n
        return newObj(self.recordId, n, self.data)
    end
    function Obj:moveInto(inv)
        local n = self.count
        removeCheck(self, n)
        self.count = 0
        W.queue[#W.queue + 1] = function() inv:_land(self, n) end
    end

    local Inv = {}
    Inv.__index = Inv
    function Inv:getAll()
        local out = {}
        for _, it in ipairs(self.items) do if it.count > 0 then out[#out + 1] = it end end
        return out
    end
    function Inv:countOf(recordId)
        local n = 0
        recordId = norm(recordId)
        for _, it in ipairs(self.items) do if it.recordId == recordId then n = n + it.count end end
        return n
    end
    function Inv:_add(recordId, n, data)
        recordId = norm(recordId)
        for _, it in ipairs(self.items) do
            if it.recordId == recordId and it.count > 0 and sameData(it.data, data) then
                it.count = it.count + n
                return
            end
        end
        local o = newObj(recordId, n, data)
        o.within = self
        self.items[#self.items + 1] = o
    end
    -- ContainerStore::add with an existing object (moveInto's delayed action).
    function Inv:_land(obj, n)
        local rec = obj.recordId
        if rec:lower():match('^gold_%d+$') then return self:_add('gold_001', n, {}) end
        for _, it in ipairs(self.items) do
            if it ~= obj and it.recordId == rec and it.count > 0 and sameData(it.data, obj.data) then
                it.count = it.count + n
                return
            end
        end
        obj.count = n
        obj.parentContainer = self.owner
        if obj.within then -- it left the store it came from: one object is in one place
            for i, it in ipairs(obj.within.items) do if it == obj then table.remove(obj.within.items, i) break end end
        end
        obj.within = self
        self.items[#self.items + 1] = obj
    end
    -- test helpers: what the pack holds, and how many of a record carry a given field value
    function Inv:put(recordId, n, data) self:_add(recordId, n, data) end
    function Inv:countWhere(recordId, field, value)
        local c = 0
        for _, it in ipairs(self.items) do
            if it.recordId == recordId and it.count > 0 and it.data[field] == value then c = c + it.count end
        end
        return c
    end

    function W.inventory(owner) return setmetatable({ items = {}, owner = owner }, Inv) end
    function W.createObject(recordId, n) return newObj(recordId, n or 1, {}) end
    function W.itemData(obj) return obj.data end
    -- The engine's applyDelayedActions: every add queued this frame lands.
    function W.endFrame()
        local q = W.queue
        W.queue = {}
        for _, fn in ipairs(q) do fn() end
    end
    return W
end

return F
