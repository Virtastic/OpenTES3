-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- WHAT A BROWSER'S SCRIPTS DO THOUGH NOTHING HAPPENED (OT3-2763, -2764, -2766): counted, and the answers held
-- against the ones the older, longer way gives. run.lua calls this with its own check(), stubs and fresh().
return function(check, stubs, fresh)
  local MP = './openmw/files/data/scripts/mp/'
  local load = loadstring or load
  local function rd(f) local h = assert(io.open(f)); local s = h:read('*a'); h:close(); return s end
  local function strip(src) -- strip-testhooks.awk, in Lua
    local out, skip = {}, false
    for line in (src .. '\n'):gmatch('([^\n]*)\n') do
      if line:match('^%s*%-%- @testhook begin') then skip = true; out[#out + 1] = ''
      elseif line:match('^%s*%-%- @testhook end') then skip = false; out[#out + 1] = ''
      else out[#out + 1] = skip and '' or line end
    end
    return table.concat(out, '\n')
  end
  local rnd = 1
  local function rand(n) rnd = (rnd * 1103515245 + 12345) % 2147483648; return math.floor(rnd / 65536) % n + 1 end
  local function text(v)
    if type(v) ~= 'table' then return type(v) == 'number' and string.format('%.17g', v) or tostring(v) end
    local ks, out = {}, {}
    for k in pairs(v) do ks[#ks + 1] = k end
    table.sort(ks, function(a, b) return tostring(a) < tostring(b) end)
    for _, k in ipairs(ks) do out[#out + 1] = tostring(k) .. '=' .. text(v[k]) end
    return '{' .. table.concat(out, ',') .. '}'
  end

  print('OT3-2763: the page\'s list of the people near by asks the engine once or twice for each of them')
  local release = assert(load(strip(rd(MP .. 'actors.lua')), '@actors.lua(release)'))
  -- One browser in cell 0,0 with n people about; how = 'one' (mp.streamBody), 'each' (an engine without it) or
  -- 'some' (it fails on every fifth). -> the list the page got after each beat, crossings in the frames with a beat.
  local function run(how, n, seed)
    rnd = seed
    fresh()
    package.loaded['scripts.mp.actors'] = nil
    package.loaded['scripts.mp.quests'] = { isTalkingTo = function() return false end }
    local env = stubs.install({ system = false })
    local A = env.types.Actor
    local calls = 0
    local function hit() calls = calls + 1 end
    local function on(f) return function(o) hit(); return f(o.body) end end
    for i = 1, n do
      -- Every fourth shares a record with another; some lie dead, stand far off, next door or in a room.
      local b = { id = 'b' .. i, num = i, rec = 'npc_' .. (i % 4 == 0 and i / 4 or i), x = rand(4000) / 7, y = rand(4000) / 3, z = rand(90),
        yaw = rand(628) / 100, dead = rand(6) == 1, gx = rand(5) == 1 and 1 or 0, valid = rand(9) ~= 1 }
      if rand(7) == 1 then b.x = 9000 end
      if rand(8) == 1 then b.gx = nil end
      env.world.activeActors[i] = setmetatable({}, { __index = function(_, k)
        if k == 'body' then return b end
        hit()
        if k == 'isValid' then return function() return b.valid end end
        if k == 'sendEvent' or k == 'addScript' then return function() end end
        if k == 'contentFile' then return 'morrowind.esm' end
        if k == 'recordId' then return b.rec end
        if k == 'enabled' then return true end
        if k == 'position' then return { x = b.x, y = b.y, z = b.z } end
        if k == 'rotation' then return { getYaw = function() hit(); return b.yaw end } end
        if k == 'cell' then return b.gx and { isExterior = true, gridX = b.gx, gridY = 0 } or { isExterior = false, name = 'A Room' } end
        return b[k]
      end })
    end
    env.types.Player.objectIsInstance = on(function() return false end)
    env.types.NPC.objectIsInstance = on(function() return true end)
    A.isDead = on(function(b) return b.dead end)
    if how == 'each' then
      local mt = getmetatable(env.mp)
      local any = mt.__index
      mt.__index = function(t, k) if k == 'streamBody' then return nil end return any(t, k) end
    else
      env.mp.streamBody = on(function(b)
        if not b.valid then return nil end
        if how == 'some' and b.num % 5 == 0 then error('no stats') end
        return b.num, b.gx and 2 or 1, b.gx or 0, 0, 1, b.x, b.y, b.z, b.yaw, 0, 100, 0, b.dead, 0, false, 0, 1, 1, 1
      end)
    end
    env.world.players = { { id = 'player', isValid = function() return true end, position = { x = 0, y = 0, z = 0 } } }
    local seen = {}
    env.mp.set = function(k, v) if k == 'actorProbe' then seen[#seen + 1] = v end end
    local actors = release()
    package.loaded['scripts.mp.actors'] = actors
    actors.init({ ownIdFn = function() return 7 end, playerIdOf = function() return nil end, requestNetActor = function() end,
      netIdOf = function(o, id) id = id or o.id; local i = tonumber(id:match('%d+')); return i % 6 == 0 and 900 + i or nil end,
      isMpPuppetFn = function(o, id) return (id or o.id) == 'b2' end, ownCellKeyFn = function() return '0,0' end })
    local worst = 0
    for f = 1, 70 do
      env.advance(0.05)
      local c0, s0 = calls, #seen
      actors.tick(f * 0.05)
      if #seen > s0 and #seen > 2 then worst = math.max(worst, calls - c0) end
    end
    return seen, worst
  end
  local differ, rows = nil, 0
  for seed = 1, 12 do
    local json = require('scripts.mp.json')
    local each = run('each', 40, seed)
    for _, how in ipairs({ 'one', 'some' }) do
      local got = run(how, 40, seed)
      if #got ~= #each or #got < 4 then differ = differ or ('beats ' .. #got .. ' and ' .. #each) end
      for i = 1, #each do
        local a, b = text(json.decode(got[i] or '{}')), text(json.decode(each[i]))
        for _ in pairs(json.decode(each[i])) do rows = rows + 1 end
        if a ~= b and not differ then differ = how .. ', seed ' .. seed .. '\n    now:  ' .. a:sub(1, 300) .. '\n    each: ' .. b:sub(1, 300) end
      end
    end
  end
  check('the page gets the same list as with one property at a time', differ == nil and rows > 1000, differ or rows .. ' rows')
  local _, before = run('each', 60, 3)
  local _, now = run('one', 60, 3)
  check('60 people: at most three questions for each in the frame that makes the list', now <= 3 * 60,
    now .. ' questions, one property at a time ' .. before)
  -- What the page reads of a row is in a release's row.
  local page = rd('./play/index.html')
  local a = assert(page:find('for (var rec in probe) {', 1, true))
  local body = page:sub(a, assert(page:find('}, 1000);', a, true))) .. page:match('function tapKey%(p%).-\n   }')
  local missing, asked = {}, 0
  local row = strip(rd(MP .. 'actors.lua')):match('probe%[rec%] = (%b{})')
  for f in body:gmatch('%f[%w]p%.([%a]+)') do
    asked = asked + 1
    if not row:find('%f[%w]' .. f .. ' = ') then missing[#missing + 1] = f end
  end
  check('a release\'s row has every field the page reads', #missing == 0 and asked >= 9, table.concat(missing, ' '))
end
