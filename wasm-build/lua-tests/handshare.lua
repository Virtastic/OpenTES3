-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- WHO MAY HURT WHOM, TOLD TO EVERY BODY (finding 1027). On the sim peer every player's body asks "whose hand
-- is this?" of a blow. The list of all hands went to every body in its own event, each packed and unpacked:
-- players times players, at every cell change of anybody. This runs the two real scripts (avatars.lua pushes,
-- one avatar.lua per body judges), counts what is packed, and asks every body about every attacker.
-- run.lua calls this with its own check() and stubs.
return function(check, stubs)
  local AVATAR = './openmw/files/data/scripts/mp/avatar.lua'
  local packed = 0
  -- What the engine does with an event body or a stored value: a copy, value by value.
  local function pack(v)
    packed = packed + 1
    if type(v) ~= 'table' then return v end
    local t = {}
    for k, x in pairs(v) do t[k] = pack(x) end
    return t
  end
  -- section:get hands a table back as read-only USERDATA: it can be indexed, and nothing else is promised.
  local function readOnly(t) return setmetatable({}, { __index = t, __newindex = function() error('read only') end }) end

  local function world(n)
    local env = stubs.install({ system = true })
    package.loaded['scripts.mp.avatars'] = nil
    local values, broken = {}, false
    package.loaded['openmw.storage'] = { globalSection = function(name) return {
      set = function(_, k, v) if broken then error('no store') end values[name .. '/' .. k] = pack(v) end,
      get = function(_, k) local v = values[name .. '/' .. k]; return type(v) == 'table' and readOnly(v) or v end,
      getCopy = function(_, k) return values[name .. '/' .. k] end } end }
    local pets = {} -- player 2 and 3 lead a guar
    local fake = { objects = {}, quests = {}, world = {}, actors = { followersOf = function(id) return pets[id] or {} end } }
    local saved = {}
    for m, v in pairs(fake) do saved[m] = package.loaded['scripts.mp.' .. m]; package.loaded['scripts.mp.' .. m] = v end
    local ok, av = pcall(require, 'scripts.mp.avatars')
    for m in pairs(fake) do package.loaded['scripts.mp.' .. m] = saved[m] end
    if not ok then error(av) end
    local puppets, bodies = {}, {}
    local function obj(id) return { id = id, isValid = function() return true end } end
    local function join(id)
      local o = obj('body' .. id)
      local b = { obj = o, inbox = {} }
      o.sendEvent = function(_, name, d) b.inbox[#b.inbox + 1] = { name, pack(d) } end
      puppets[id], bodies[id] = { obj = o }, b
      -- The body's own script, with the engine around it.
      local wasSelf, wasI, wasT, wasMp = package.loaded['openmw.self'], package.loaded['openmw.interfaces'], package.loaded['openmw.types'], package.loaded['openmw.mp']
      package.loaded['openmw.self'] = { controls = {}, object = o, enableAI = function() end }
      package.loaded['openmw.interfaces'] = { Combat = { addOnHitHandler = function(h) b.hit = h end } }
      package.loaded['openmw.types'] = { Actor = { STANCE = { Nothing = 0, Weapon = 1 }, getStance = function() return 0 end, setStance = function() end,
        inventory = function() return { getAll = function() return {} end } end, activeSpells = function() return {} end } }
      package.loaded['openmw.mp'] = setmetatable({ summonerOf = function(a) local m = a.id:match('^scamp(%d+)$'); return m and obj('body' .. m) or nil end },
        { __index = function() return function() end end })
      b.script = dofile(AVATAR)
      pcall(b.script.engineHandlers.onActive)
      package.loaded['openmw.self'], package.loaded['openmw.interfaces'], package.loaded['openmw.types'], package.loaded['openmw.mp'] = wasSelf, wasI, wasT, wasMp
    end
    for id = 1, n do join(id) end
    pets[2], pets[3] = { { obj = obj('guar2') } }, { { obj = obj('guar3') } }
    av.init({ puppets = puppets, remoteIdentity = {}, pushEquipmentToPuppet = function() end, kit = { idKey = tostring }, applyItemStates = function() end })
    local W = { av = av, bodies = bodies, puppets = puppets, join = join, env = env, breakStore = function() broken = true; values = {} end }
    function W.deliver()
      for _, b in pairs(bodies) do
        for _, e in ipairs(b.inbox) do b.script.eventHandlers[e[1]](e[2]) end
        b.inbox = {}
      end
    end
    -- Every body asked about every attacker, against the rule itself. Returns how many answers are wrong.
    function W.wrong(may)
      local bad, asked = 0, 0
      for v in pairs(puppets) do
        for a = 1, n + 1 do
          for _, kind in ipairs({ 'body', 'scamp', 'guar' }) do
            local known = puppets[a] ~= nil and (kind ~= 'guar' or pets[a] ~= nil)
            local want = not known or a == v or (may[v] or {})[a] == true
            asked = asked + 1
            if (bodies[v].hit({ attacker = obj(kind .. a) }) ~= false) ~= want then bad = bad + 1 end
          end
        end
        asked = asked + 1
        if bodies[v].hit({ attacker = obj('npc') }) == false then bad = bad + 1 end
      end
      return bad, asked
    end
    return W
  end

  local saved = {}
  for _, m in ipairs({ 'openmw.storage', 'scripts.mp.avatars', 'openmw.self', 'openmw.interfaces', 'openmw.types', 'openmw.mp', 'openmw.core', 'openmw.util', 'openmw.world', 'openmw.nearby' }) do
    saved[m] = package.loaded[m] or false
  end

  local function costOf(n)
    local w = world(n)
    packed = 0
    w.av.applyPvpPairs({ v = {} })
    return packed
  end
  local few, many = costOf(20), costOf(80)
  check('telling four times the players who may hurt whom packs about four times as much, not sixteen',
    many <= few * 5, string.format('%d values for 20 players, %d for 80', few, many))

  local w = world(12)
  check('before the first list a blow is not judged', (w.wrong({})) > 0 and w.bodies[1].hit({ attacker = { id = 'body2' } }) ~= false)
  w.av.applyPvpPairs({ v = {} }); w.deliver()
  local bad, asked = w.wrong({})
  check('nobody may hurt anybody: every blow, summon and companion of another player is refused, every NPC lands', bad == 0 and asked > 400, bad .. ' of ' .. asked)
  w.av.applyPvpPairs({ v = { ['1'] = { 2 }, ['2'] = { 1, 5 } } }); w.deliver()
  bad = w.wrong({ [1] = { [2] = true }, [2] = { [1] = true, [5] = true } })
  check('a duel and a one-way pair: exactly those land', bad == 0, bad)
  w.av.applyPvpPairs({ v = {} }); w.deliver()
  check('...and end', (w.wrong({})) == 0)
  -- A newcomer's body, before its own first event: the others know it as soon as the list is said.
  w.join(13); w.av.pushAvatarPolicy(); w.deliver()
  check('a newcomer is a hand to everybody at once', w.bodies[1].hit({ attacker = { id = 'body13' } }) == false and (w.wrong({})) == 0)
  w.puppets[13], w.bodies[13] = nil, nil
  w.av.pushAvatarPolicy(); w.deliver()
  check('...and none any more once gone', w.bodies[1].hit({ attacker = { id = 'body13' } }) ~= false and (w.wrong({})) == 0)
  -- The engine unloads an inactive body's script and brings it back.
  local kept = pack(w.bodies[1].script.engineHandlers.onSave())
  w.join(1); w.bodies[1].script.engineHandlers.onLoad(kept)
  check('a reloaded body still refuses, before any new list', w.bodies[1].hit({ attacker = { id = 'body2' } }) == false)
  -- The veto must not open when the shared list cannot be written.
  w = world(4); w.breakStore()
  w.av.applyPvpPairs({ v = {} }); w.deliver()
  check('no shared store: the list travels with the event, nothing opens', (w.wrong({})) == 0)

  for m, v in pairs(saved) do package.loaded[m] = v or nil end
end
