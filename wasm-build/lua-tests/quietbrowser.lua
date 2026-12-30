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

  print('OT3-2764: json.encode writes the same text with less work')
  do
    package.loaded['scripts.mp.json'] = nil
    local json = require('scripts.mp.json')
    -- As it was before.
    local esc = { ['"'] = '\\"', ['\\'] = '\\\\', ['\b'] = '\\b', ['\f'] = '\\f', ['\n'] = '\\n', ['\r'] = '\\r', ['\t'] = '\\t' }
    local function str(s) return '"' .. s:gsub('[%c"\\]', function(c) return esc[c] or string.format('\\u%04x', c:byte()) end) .. '"' end
    local function isArray(t)
      local n = 0
      for k in pairs(t) do
        if type(k) ~= 'number' or k ~= math.floor(k) or k < 1 then return false end
        if k > n then n = k end
      end
      for i = 1, n do if t[i] == nil then return false end end
      return true, n
    end
    local function old(v, out)
      local tv = type(v)
      if v == json.null then out[#out + 1] = 'null'
      elseif tv == 'boolean' then out[#out + 1] = v and 'true' or 'false'
      elseif tv == 'number' then
        if v == math.floor(v) and math.abs(v) < 2^53 then out[#out + 1] = string.format('%d', v) else out[#out + 1] = string.format('%.17g', v) end
      elseif tv == 'string' then out[#out + 1] = str(v)
      else
        local array, n = isArray(v)
        if array then
          out[#out + 1] = '['
          for i = 1, n do if i > 1 then out[#out + 1] = ',' end old(v[i], out) end
          out[#out + 1] = ']'
        else
          out[#out + 1] = '{'
          local first = true
          for k, val in pairs(v) do
            if not first then out[#out + 1] = ',' end
            first = false
            out[#out + 1] = str(k); out[#out + 1] = ':'; old(val, out)
          end
          out[#out + 1] = '}'
        end
      end
    end
    local function before(v) local out = {}; old(v, out); return table.concat(out) end
    local bits = { 'a', 'z', ' ', '"', '\\', '\n', '\0', '\127', '\195\169', '%', 'npc', '/', '1' }
    local function word() local s = ''; for _ = 1, rand(6) - 1 do s = s .. bits[rand(#bits)] end return s end
    local function doc(d)
      local k = rand(d > 3 and 5 or 7)
      if k == 1 then return rand(2) == 1 elseif k == 2 then return json.null elseif k == 3 then return word()
      elseif k == 4 then return ({ 0, -0.0, -3, 1.5, 2^53, -2^53, 2^53 - 1, 1 - 2^53, 1e300, 0.1, -7168.25 })[rand(11)]
      elseif k == 5 then return rand(100000) / 7 end
      local t = {}
      for i = 1, rand(6) - 1 do if k == 6 then t[i] = doc(d + 1) else t[word()] = doc(d + 1) end end
      return t
    end
    rnd = 5
    local bad, n = nil, 0
    for _ = 1, 4000 do
      local d = doc(1)
      local x, y = before(d), json.encode(d)
      n = n + 1
      if x ~= y then bad = bad or ('\n    was: ' .. x:sub(1, 200) .. '\n    now: ' .. y:sub(1, 200)) end
    end
    check('4000 random documents: the same text, byte for byte', bad == nil and n == 4000, bad)
    local ids = {}
    for i = 1, 2000 do ids['id' .. i] = i end -- more names than are kept
    check('...and one with 2000 names', before(ids) == json.encode(ids) and before(ids) == json.encode(ids))
    local thrown = 0
    for _, v in ipairs({ 0 / 0, math.huge, -math.huge }) do if not pcall(json.encode, { v }) then thrown = thrown + 1 end end
    check('a NaN and an infinity are still refused', thrown == 3)
    local people = {}
    for i = 1, 60 do people['npc_' .. i] = { x = i / 7, y = i * 3.1, yaw = 1.25, dead = false, n = 1, puppet = true, id = '0x' .. i, net = i } end
    local function work(f)
      local c = 0
      debug.sethook(function() local g = debug.getinfo(2, 'f').func; if g == string.gsub or g == string.find then c = c + 1 end end, 'c')
      f(people)
      debug.sethook()
      return c
    end
    json.encode(people)
    local was, is = work(before), work(json.encode)
    check('a list of 60 people: its texts are searched for escapes, its field names are not', is == 60 and was >= 600, is .. ' searches, before ' .. was)
  end

  print('OT3-2766: a browser does not run the sim peer\'s steps')
  do
    local gl = rd(MP .. 'global.lua')
    local from = assert(gl:find('        onUpdate = function()\n', 1, true))
    local to = assert(gl:find('\n        end,\n', from, true))
    local src = 'return ' .. gl:sub(from, to):gsub('^%s*onUpdate = ', '') .. '        end'
    local function frame(peer)
      local steps = {}
      local any = setmetatable({}, { __index = function() return function() end end })
      local env = setmetatable({
        dialPending = false, net = { state = 'Joined', tick = function() end },
        mp = { isSystem = function() return peer end }, core = { getRealTime = function() return 100 end },
        kit = any, av = setmetatable({ AVATAR_POLICY_EVERY = 5, pushAvatarPolicyAt = 0, duelTagsAt = 0 }, { __index = function() return function() end end }),
        tickStep = function(name) steps[#steps + 1] = name end,
      }, { __index = function() return any end })
      local f = setfenv and setfenv(assert(load(src)), env) or assert(_G.load(src, '=onUpdate', 't', env))
      f()()
      return steps
    end
    local sim, browser = frame(true), frame(false)
    local has, skipped = {}, {}
    for _, n in ipairs(browser) do has[n] = true end
    local i = 1
    for _, n in ipairs(sim) do
      if browser[i] == n then i = i + 1 else skipped[#skipped + 1] = n end
    end
    check('the browser runs the others in the same order', i == #browser + 1 and #sim == #browser + #skipped, #sim .. ' and ' .. #browser)
    check('thirteen steps fewer in every frame', #skipped == 13, table.concat(skipped, ' '))
    -- Each of them has nothing to do in a browser: its first line says so.
    local sources = { av = rd(MP .. 'avatars.lua'), actors = rd(MP .. 'actors.lua'), combat = rd(MP .. 'combat.lua') }
    local wrong = {}
    for _, n in ipairs(skipped) do
      local m, f = n:match('^(%w+)%.(%w+)$')
      local first = sources[m]:match('function [%w%.]*%f[%w]' .. f .. '%([^\n]*%)\n([^\n]*)')
      if not (first and first:match('^%s+if not %(?mp%.isSystem%(%)%)?[^\n]* then return ?0? end') and not first:find(' and ', 1, true)) then
        wrong[#wrong + 1] = n .. ': ' .. tostring(first)
      end
    end
    check('...and each of them returned at once there', #wrong == 0, table.concat(wrong, ' | '))
  end
end
