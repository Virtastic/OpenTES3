-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- Finding 2023: WHAT A PACK NOTHING HAPPENS TO COSTS (identity.lua packTick). Every 2 s the pack was made into tables and one
-- sorted text to find it unchanged. Now its stacks are compared first. The same random lives are run with the comparison and
-- without it: the same events with the same bodies must go out in the same ticks. And the calls are counted.
-- run.lua calls this with its own check(), stubs and fresh().
return function(check, stubs, fresh)
  local rnd = 1
  local function rand(n) rnd = (rnd * 1103515245 + 12345) % 2147483648; return math.floor(rnd / 65536) % n + 1 end
  local function text(v)
    if type(v) ~= 'table' then return tostring(v) end
    local ks, out = {}, {}
    for k in pairs(v) do ks[#ks + 1] = k end
    table.sort(ks, function(a, b) return tostring(a) < tostring(b) end)
    for _, k in ipairs(ks) do out[#out + 1] = tostring(k) .. '=' .. text(v[k]) end
    return '{' .. table.concat(out, ',') .. '}'
  end
  local reads = 0
  local function thing(t) return setmetatable({}, { __index = function(_, k) reads = reads + 1; return t[k] end }) end
  local RECORDS = { 'gold_001', 'iron_dagger', 'potion', 'ring', 'soulgem', 'lockpick', 'book' }

  local function life(seed, compared, ticks, stacks, quiet)
    fresh()
    local env = stubs.install({})
    local identity = require('scripts.mp.identity')
    if not compared then identity.packLook = function() return false end end
    rnd = seed
    local raw = {}
    local function new() return { recordId = RECORDS[rand(#RECORDS)], count = rand(4), itemData = { condition = rand(2) == 1 and rand(100) or nil } } end
    for i = 1, stacks do raw[i] = new() end
    local function put()
      local list = {}
      for i, r in ipairs(raw) do list[i] = thing(r) end
      env.setInventory(list)
    end
    put()
    identity.markBaselineReady()
    local now, out, seenN = 100, {}, 0
    for t = 1, ticks do
      now = now + 0.05
      if not quiet and rand(12) == 1 then
        local what, i = rand(10), rand(math.max(1, #raw))
        local r = raw[i]
        if what == 1 then raw[#raw + 1] = new(); put()
        elseif what == 2 and r then table.remove(raw, i); put()
        elseif what == 3 and r then r.count = rand(4)
        elseif what == 4 and r then r.itemData.condition = rand(100)
        elseif what == 5 and r then r.itemData.enchantmentCharge = rand(3) == 1 and nil or rand(50)
        elseif what == 6 and r then r.itemData.soul = rand(3) == 1 and '' or 'rat'
        elseif what == 7 and #raw > 1 then raw[1], raw[#raw] = raw[#raw], raw[1]; put()
        elseif what == 8 then identity.redeclare = true
        elseif what == 9 then identity.forgetDeclared('PlayerInventory')
        elseif what == 10 and rand(6) == 1 then identity.reset(); identity.markBaselineReady() end
      end
      reads = 0
      identity.tick(now)
      local ev = env.calls.events
      for i = seenN + 1, #ev do out[#out + 1] = t .. ' ' .. tostring(ev[i].name) .. ' ' .. text(ev[i].body) end
      seenN = #ev
      if quiet then out.most = t > 60 and math.max(out.most or 0, reads) or 0 end
    end
    return out
  end

  local lives, wrong, declared = 40, nil, 0
  for seed = 1, lives do
    local a, b = life(seed * 7919, true, 600, 6, false), life(seed * 7919, false, 600, 6, false)
    for i = 1, math.max(#a, #b) do
      if a[i] ~= b[i] then wrong = wrong or ('life ' .. seed .. ': ' .. tostring(a[i]):sub(1, 150) .. ' // ' .. tostring(b[i]):sub(1, 150)); break end
      if a[i]:find('mpInventoryOut', 1, true) then declared = declared + 1 end
    end
  end
  check('finding 2023: the pack is declared as before, in the same ticks (' .. lives .. ' lives)', wrong == nil and declared > 200, wrong or declared)
  local n = 300
  local most = life(1, true, 200, n, true).most
  check('finding 2023: looking at a pack nothing happened to asks at most 9 things a stack', most <= 9.1 * n, most / n)
end
