-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- Finding 2020: A NAME THAT NOBODY ANSWERS TO SAYS NOTHING. An event without a handler is dropped by the engine
-- without a word, and a binding that does not exist throws into the pcall around it: either way a mend does nothing
-- and no log tells. So every name the client scripts use is looked up here at the other end.
-- run.lua calls this with its own check().
return function(check)
  local DIR = './openmw/files/data/scripts/mp/'
  local function read(path) local h = io.open(path, 'rb'); if not h then return '' end; local s = h:read('*a'); h:close(); return s end
  local function code(path) -- without the comments that take a whole line, or follow two spaces or a statement
    return '\n' .. (read(path):gsub('%-%-[^\n]*', ''))
  end
  local p, files, all = io.popen("find " .. DIR .. " -name '*.lua' | LC_ALL=C sort"), {}, {}
  for f in p:lines() do files[#files + 1] = f; all[#all + 1] = code(f) end
  p:close()
  local lua = table.concat(all, '\n')
  local function missing(patterns, known, except)
    local out, seen, n = {}, {}, 0
    for _, pat in ipairs(patterns) do for name in lua:gmatch(pat) do
      if not seen[name] then
        seen[name] = true; n = n + 1
        if not known(name) and not (except or {})[name] then out[#out + 1] = name end
      end
    end end
    table.sort(out)
    return table.concat(out, ' '), n
  end

  local cpp = {}
  local q = io.popen("find ./openmw/apps/openmw/mwmp -name '*.cpp' | LC_ALL=C sort")
  for f in q:lines() do cpp[#cpp + 1] = read(f) end
  q:close()
  local bound = {}
  for x in table.concat(cpp, '\n'):gmatch('%["([%w_]+)"%]') do bound[x] = true end
  -- phasesMeet: puppet.lua has the same rule in Lua for an engine without it.
  local gone, n = missing({ '[^%w_%.]mp%.([%a_]+)' }, function(x) return bound[x] end, { phasesMeet = true })
  check('wired: every openmw.mp function a client script calls is bound in the engine', gone == '' and n > 200, gone .. ' (' .. n .. ' names)')

  local omw = code('./openmw/files/data/scripts/omw/ui.lua') -- the engine's own scripts answer to a few
  local more = io.popen("find ./openmw/files/data/scripts/omw -name '*.lua' | LC_ALL=C sort")
  for f in more:lines() do omw = omw .. code(f) end
  more:close()
  local defined = {}
  for _, text in ipairs({ lua, omw }) do for x in text:gmatch('([%w_]+)%s*=[^=]') do defined[x] = true end end
  local function handled(x) return defined[x] == true end
  gone, n = missing({ ":sendEvent%(%s*'([%w_]+)'", "sendGlobalEvent%(%s*'([%w_]+)'" }, handled)
  check('wired: every event one client script sends to another has a handler', gone == '' and n > 120, gone .. ' (' .. n .. ' names)')

  local ts = {}
  local t = io.popen("find ./server/src -name '*.ts' 2>/dev/null | LC_ALL=C sort")
  for f in t:lines() do ts[#ts + 1] = read(f) end
  t:close()
  if #ts > 0 then
    ts = table.concat(ts, '\n')
    local words = {}
    for w in ts:gmatch('[%w_]+') do words[w] = true end
    gone, n = missing({ "[^%w_:]mp%.sendEvent%(%s*'([%w_]+)'", "outbox%.send%(%s*'([%w_]+)'", "pcall%(mp%.sendEvent,%s*'([%w_]+)'" }, function(x) return words[x] end)
    check('wired: every message a client script sends is one the server knows', gone == '' and n > 80, gone .. ' (' .. n .. ' names)')
    local unheard = {}
    for name in ts:gmatch("sendEvent%(%s*'([%w_]+)'") do if not handled('MP_' .. name) and not unheard[name] then unheard[name] = true; unheard[#unheard + 1] = name end end
    table.sort(unheard)
    check('wired: every event the server sends has a handler', #unheard == 0, table.concat(unheard, ' '))
  end
end
