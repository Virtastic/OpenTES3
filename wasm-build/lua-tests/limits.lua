-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- HOW NEAR EACH FUNCTION IS TO WHAT LUA CAN COMPILE. A function may use 60 locals of the functions around it
-- (upvalues; LuaJIT and 5.1, so the sim peer) and hold 200 of its own at one time (every Lua). One more and the
-- WHOLE FILE does not load. Two agents who each add one local to the same function are both green alone, and
-- their merge is not: run.lua warns while there is still room. Read from the compiled code (Lua 5.1's
-- string.dump), so no tool besides the interpreter is needed.
local M = { UPVALUES = 60, LOCALS = 200 }

-- Every function of `path`, as compiled: { line =, last =, upvalues =, locals = (most at one time) }.
function M.functions(path)
  local code = string.dump(assert(loadfile(path)))
  assert(code:sub(1, 5) == '\27Lua\81', 'not Lua 5.1 bytecode')
  local intSize, sizeSize, opSize, numSize = code:byte(8, 11)
  assert(code:byte(7) == 1, 'little-endian bytecode only')
  local at, out = 13, {}
  local function byte() at = at + 1; return code:byte(at - 1) end
  local function int(size)
    local n = 0
    for i = size, 1, -1 do n = n * 256 + code:byte(at + i - 1) end
    at = at + size
    return n
  end
  local function skip(n) at = at + n end -- (its argument moves `at` first)
  local function str() skip(int(sizeSize)) end
  local function proto()
    str()
    local f = { line = int(intSize), last = int(intSize), upvalues = byte() }
    out[#out + 1] = f
    skip(3) -- parameters, vararg, stack
    skip(int(intSize) * opSize)
    for _ = 1, int(intSize) do
      local t = byte()
      if t == 1 then skip(1) elseif t == 3 then skip(numSize) elseif t == 4 then str() end
    end
    for _ = 1, int(intSize) do proto() end
    skip(int(intSize) * intSize) -- the line of each instruction
    local change, pcs = {}, {}
    local function add(pc, d)
      if not change[pc] then change[pc] = 0; pcs[#pcs + 1] = pc end
      change[pc] = change[pc] + d
    end
    for _ = 1, int(intSize) do
      str()
      add(int(intSize), 1)
      add(int(intSize), -1)
    end
    table.sort(pcs)
    local held = 0
    f.locals = 0
    for _, pc in ipairs(pcs) do held = held + change[pc]; f.locals = math.max(f.locals, held) end
    for _ = 1, int(intSize) do str() end
  end
  proto()
  assert(at == #code + 1, 'the bytecode was not read to its end')
  return out
end

return M
