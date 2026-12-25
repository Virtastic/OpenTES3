-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- WHAT THE PAGE'S SCRIPTS DO IN ONE FRAME (findings 2024, 2025): a slow machine feels the longest frame, not the mean.
-- run.lua calls this with its own check(), stubs and fresh().
return function(check, stubs, fresh)
  local rnd = 7
  local function rand(n) rnd = (rnd * 1103515245 + 12345) % 2147483648; return math.floor(rnd / 65536) % n + 1 end

  -- 2024: the journal's topics. The entries are read again only where there are more, or others.
  local reads = 0
  local function entry(id) return setmetatable({}, { __index = function(_, k) reads = reads + 1; return k == 'id' and id or k == 'actor' and 'Somebody' or nil end }) end
  local function journal()
    package.loaded['scripts.mp.quests'] = nil
    fresh()
    local env = stubs.install({})
    local topics = {}
    env.types.Player.journal = function() return { topics = topics } end
    local q = require('scripts.mp.quests')
    q.init({ playerFn = function() return {} end })
    return q, topics
  end
  local q, topics = journal()
  local said, wrong, last = {}, nil, 0
  local function look(tick)
    for _, e in ipairs(q._freshTopicEntries() or {}) do
      local k = e.t .. '/' .. e.i
      if said[k] then wrong = wrong or (k .. ' said twice') end
      said[k] = tick
    end
  end
  local due = {}
  for tick = 1, 3000 do
    if rand(3) == 1 then
      local t = 'topic ' .. rand(40)
      topics[t] = topics[t] or { entries = {} }
      local list = topics[t].entries
      if rand(4) == 1 and #list > 0 then table.remove(list, rand(#list)) end -- ClearInfoActor
      last = last + 1
      list[#list + 1] = entry('i' .. last)
      due[t .. '/i' .. last] = tick
    end
    look(tick)
  end
  for tick = 3001, 3010 do look(tick) end
  local late, n = 0, 0
  for k, at in pairs(due) do
    n = n + 1
    if not said[k] then
      local t, i = k:match('^(.-)/(.*)$')
      for _, e in ipairs(topics[t].entries) do if e.id == i then wrong = wrong or (k .. ' never said') end end -- taken out unread: as before
    elseif said[k] > at then late = math.max(late, said[k] - at) end
  end
  check('finding 2024: every answer heard is said once, a swapped one ten looks later at most', wrong == nil and n > 800 and late <= 10, wrong or (n .. ' answers, ' .. late .. ' looks late'))
  q, topics = journal()
  for t = 1, 250 do
    topics['topic ' .. t] = { entries = {} }
    for i = 1, 4 do topics['topic ' .. t].entries[i] = entry(t .. '-' .. i) end
  end
  for _ = 1, 40 do q._freshTopicEntries() end
  reads = 0
  for _ = 1, 10 do q._freshTopicEntries() end
  check('finding 2024: a thousand answers heard before are not read again', reads <= 250, reads .. ' reads in ten looks')
  package.loaded['scripts.mp.quests'] = nil

  -- 2024: the topics known and the global variables. What is learned or written is said as before, within two looks and once;
  -- a second in which nothing happens makes no names.
  do
    fresh()
    local G = {}
    for i = 1, 300 do G['SomeGlobal' .. i] = i end
    local env = stubs.install({ globals = G })
    local journalTopics, knows, now = {}, {}, 100
    for i = 1, 200 do knows[i] = 'Topic ' .. i end
    env.types.Player.journal = function() return { topics = journalTopics, journalTextEntries = {} } end
    rawset(env.mp, 'knownTopics', function() local l = {}; for i, id in ipairs(knows) do l[i] = id end; return l end)
    local learned, wrote, twice, sendWas = {}, {}, nil, env.mp.sendEvent
    env.mp.sendEvent = function(name, d)
      if name == 'TopicsLearned' then
        for _, id in ipairs(d.topics) do if learned[id] then twice = twice or id end; learned[id] = now end
      elseif name == 'GlobalVarUpdate' then wrote[string.lower(d.name)] = { d.value, now } end
      return sendWas and sendWas(name, d)
    end
    local qs = require('scripts.mp.quests')
    qs.init({ playerFn = function() return { sendEvent = function() end } end, charIdFn = function() return 'c' end, chargenReportedFn = function() return false end })
    qs.handlers.MP_JournalSync({ log = {}, topics = {} })
    local function run(s) for _ = 1, s * 10 do now = now + 0.1; env.advance(0.1); qs.tick(now) end end
    run(6)
    local bad, topicsAsked, written = nil, {}, {}
    for i = 1, 60 do
      if i % 3 == 0 then knows[#knows + 1] = 'New ' .. i; topicsAsked['new ' .. i] = now end
      if i % 4 == 0 then journalTopics['Asked ' .. i] = { entries = {} }; topicsAsked['asked ' .. i] = now end
      if i % 5 == 0 then G['SomeGlobal' .. i] = 1000 + i; written['someglobal' .. i] = { 1000 + i, now } end
      run(1)
    end
    run(3)
    for id, at in pairs(topicsAsked) do if not learned[id] or learned[id] - at > 2.05 then bad = bad or id end end
    for id, w in pairs(written) do if not wrote[id] or wrote[id][1] ~= w[1] or wrote[id][2] - w[2] > 2.05 then bad = bad or id end end
    for id in pairs(learned) do if not topicsAsked[id] then bad = bad or (id .. ' was known before') end end
    check('finding 2024: a topic learned and a variable written are said as before, once', bad == nil and twice == nil and next(learned) ~= nil and next(wrote) ~= nil, tostring(bad or twice))
    local lower, made = string.lower, 0
    string.lower = function(s) made = made + 1; return lower(s) end
    run(10)
    string.lower = lower
    check('finding 2024: ...and ten seconds in which nothing happens make few names', made < 500, made .. ' names')
    env.mp.sendEvent = sendWas
    package.loaded['scripts.mp.quests'] = nil
  end

  -- 2025: the character's own looks. After the first second no two of the four fall into one frame, and none comes late.
  fresh()
  local env = stubs.install({})
  local identity = require('scripts.mp.identity')
  local seen, A, N = {}, env.types.Actor, env.types.NPC
  local function watch(t, k, name) local was = t[k]; t[k] = function(...) seen[name] = true; return was(...) end end
  watch(N, 'record', 'look'); watch(A, 'getEquipment', 'gear'); 
  rawset(env.mp, 'usedIds', function() seen.numbers = true; return {} end)
  local look2 = identity.packLook
  identity.packLook = function(...) seen.pack = true; return look2(...) end
  identity.markBaselineReady()
  local period, at, gap, together, now = { look = 1, gear = 0.5, numbers = 1, pack = 2 }, {}, 0, 0, 50
  for f = 1, 6000 do
    local frame = rand(200) == 1 and 0.7 or 1 / 30 + rand(17) / 1000
    now = now + frame; env.advance(frame)
    seen = {}
    identity.tick(now)
    local c = 0
    for name, p in pairs(period) do
      if seen[name] then
        c = c + 1
        if at[name] then gap = math.max(gap, (now - at[name] - frame) / p) end
        at[name] = now
      end
    end
    if c > 1 and frame < 0.1 and now > 53 then together = together + 1 end
  end
  check('finding 2025: the look, the gear, the numbers and the pack never fall into one frame', at.pack and at.look and at.gear and at.numbers and together == 0, together .. ' frames of 6000')
  check('finding 2025: ...and none later than its period', gap <= 1.0001, tostring(gap))
end
