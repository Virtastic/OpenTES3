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

  -- What mp.packWatch says, on a model of it: another number when a stack, its count or (`states`) its condition, charge or
  -- soul is another. `raw` itself is looked at, so that this costs no reads: in the engine it is one call.
  local function watchOf(raw)
    local numbers, n = {}, 0
    return function(_, states)
      local t = { tostring(states) }
      for _, r in ipairs(raw) do
        t[#t + 1] = tostring(r) .. r.recordId .. '*' .. r.count
        if states then t[#t + 1] = text(r.itemData) end
      end
      local s = table.concat(t, ';')
      if not numbers[s] then n = n + 1; numbers[s] = n end
      return numbers[s]
    end
  end

  local function life(seed, compared, ticks, stacks, quiet, watched)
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
    if watched then rawset(env.mp, 'packWatch', watchOf(raw)) end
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
  local watchWrong, credited = nil, 0 -- OT3-3590
  for seed = 1, lives do
    local a, b = life(seed * 7919, true, 600, 6, false), life(seed * 7919, false, 600, 6, false)
    local c = life(seed * 7919, true, 600, 6, false, true)
    for i = 1, math.max(#b, #c) do
      if c[i] ~= b[i] then watchWrong = watchWrong or ('life ' .. seed .. ': ' .. tostring(c[i]):sub(1, 150) .. ' // ' .. tostring(b[i]):sub(1, 150)); break end
      if c[i]:find('mpItemAcquiredOut', 1, true) then credited = credited + 1 end
    end
    for i = 1, math.max(#a, #b) do
      if a[i] ~= b[i] then wrong = wrong or ('life ' .. seed .. ': ' .. tostring(a[i]):sub(1, 150) .. ' // ' .. tostring(b[i]):sub(1, 150)); break end
      if a[i]:find('mpInventoryOut', 1, true) then declared = declared + 1 end
    end
  end
  check('finding 2023: the pack is declared as before, in the same ticks (' .. lives .. ' lives)', wrong == nil and declared > 200, wrong or declared)
  local n = 300
  local most = life(1, true, 200, n, true).most
  check('finding 2023: looking at a pack nothing happened to asks at most 9 things a stack', most <= 9.1 * n, most / n)

  -- Finding 2671: WHAT A BIG PACK AND BUSY HANDS WEIGH ON THE LINE. Something is used up four times a second for a minute (gold counts as
  -- used, identity.lua isUsedKind). What goes out is weighed as the wire writes it and put through the server's own rule: 65,536 bytes a
  -- second, 262,144 at once, cut when it stays over for 3 s or owes 3 s' worth (net/ratelimit.ts SustainedBucket, config [limits]).
  local function wire(v)
    if type(v) == 'table' then
      local n = 2
      for k, x in pairs(v) do n = n + wire(k) + wire(x) end
      return n
    end
    if type(v) == 'string' then return (#v < 32 and 1 or 5) + #v end
    return type(v) == 'number' and 9 or 2
  end
  local function busy(stacks)
    fresh()
    local env = stubs.install({})
    local identity = require('scripts.mp.identity')
    local gold, list = { recordId = 'gold_001', count = 100000, itemData = {} }, {}
    list[1] = gold
    for i = 2, stacks do
      list[i] = { recordId = string.format('a_thing_of_kind_%d', i), count = 1, itemData = { condition = i % 3 == 0 and 50 or nil } }
    end
    env.setInventory(list)
    identity.markBaselineReady()
    local now, seenN = 100, 0
    local tokens, last, over, cut, sent, told = 262144, now, nil, nil, 0, nil
    for t = 1, 1400 do -- a minute, and ten seconds of rest
      now = now + 0.05
      if t > 60 and t <= 1200 and t % 5 == 0 then gold.count = gold.count - 1 end
      identity.tick(now)
      local ev = env.calls.events
      for i = seenN + 1, #ev do
        if ev[i].name == 'mpInventoryOut' then
          local n = wire(ev[i].body)
          sent = sent + 1
          for _, e in ipairs(ev[i].body.items) do if e.id == 'gold_001' then told = e.n end end
          tokens = math.min(262144, tokens + (now - last) * 65536)
          last = now
          if over and tokens >= 131072 then over = nil end
          if not (tokens >= n and not over) then
            over = over or now
            if tokens - n < -3 * 65536 or now - over >= 3 then cut = cut or string.format('%.1f s, %d bytes each', now - 103, n) end
          end
          tokens = tokens - n
        end
      end
      seenN = #ev
    end
    return cut, sent, told == gold.count
  end
  for _, stacks in ipairs({ 500, 1000 }) do
    local cut, sent, whole = busy(stacks)
    check('finding 2671: a minute of using things up out of ' .. stacks .. ' stacks does not cut the line', cut == nil and sent > 10, cut or sent)
    check('finding 2671: ...and what was used last is told (' .. stacks .. ')', whole)
  end
  do -- A pack that was held back for the id of something just made is not paid for twice.
    fresh(); stubs.install({})
    local identity, snap = require('scripts.mp.identity'), { items = {}, itemStates = {} }
    for i = 1, 2200 do snap.items[i] = { id = string.format('a_thing_of_kind_%d', i), n = 1 } end
    identity.packSaid(100, snap)
    local waits = identity.packRoomAt(100) > 100
    identity.declarePackNow(true)
    check('finding 2671: the pack that carries a new thing\'s id goes at once', waits and identity.packRoomAt(100) == 0, identity.packRoomAt(100))
    identity.packSaid(100, snap)
    identity.packSaid(100, snap) -- the first went out, this one was held
    local one = identity.packLoad.weight
    identity.declarePackNow(true); identity.declarePackNow(true)
    check('finding 2671: what went out before it still counts, and it is given back once', identity.packLoad.left == one, identity.packLoad.left .. ' of ' .. one)
    identity.packSaid(100, snap)
    identity.declarePackNow()
    check('finding 2671: a pack that did go out is not given back', identity.packLoad.left == 2 * one, identity.packLoad.left .. ' of ' .. one)
  end
  local cut, sent, whole = busy(100)
  check('finding 2671: a pack of 100 stacks is told twice a second, as before', cut == nil and whole and sent >= 100, cut or sent)
  -- OT3-3590: and with the engine's number for the whole pack nothing of a quiet pack is asked, whatever lies in it.
  check('OT3-3590: with mp.packWatch every gain, use and declaration goes out as before, in the same ticks', watchWrong == nil and credited > 100, watchWrong or credited)
  local quietMost = life(1, true, 200, n, true, true).most
  check('OT3-3590: ...and a pack nothing happened to is not looked through', quietMost < n / 10, quietMost .. ' reads for ' .. n .. ' stacks')
end
