-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-252 (WG10 acceptance, s1010): THE POST-PROCESSING CHAIN, LIVE, from the harness (client,
-- PLAYER context; player.lua, a test hook). The in-game post-processor HUD (postprocessorhud.cpp)
-- toggles a technique with PostProcessor::enableTechnique / disableTechnique and the next frame
-- draws the new chain, no reload. openmw.postprocessing's Shader:enable / Shader:disable queue
-- exactly those two calls (postprocessingbindings.cpp), so `pp:` here is the HUD's own path
-- without the HUD's mouse layout, and s1010 can say whether a toggled chain draws on WebGPU the
-- frame after, as it does on WebGL2.
--   pp:on:<name>[:<pos>]           enable technique <name> (fsroot shaders/<name>.omwfx) at <pos>
--                                  of the user chain (0 = first; none = last)
--   pp:off:<name>                  disable it (a technique that is not on: unchanged, no error)
--   pp:bool:<name>:<uniform>:0|1   a bool uniform of it (debug's uDisplayDepth)
--   pp:float:<name>:<uniform>:<v>  a float uniform of it
--   pp:chain                       only re-read the chain
-- Every command mirrors ppResult (JSON: seq, cmd, ok, err, chain) and ppChain (the user chain,
-- lower-case names, comma-separated; the internal techniques -- internal_distortion -- are not
-- in it, as getChain hides them). An enable or a disable is a QUEUED action: the chain it reads
-- back is the one before it; the harness re-reads with pp:chain until the chain is the one asked.
--
-- Pure: the postprocessing package, mp and json come in through new(), so the Lua runner drives
-- it with plain tables.
local M = {}

local NAME = '([%w_]+)'

--- The command after 'pp:' -> { op, name, pos, uniform, value }, or nil when it is not one.
function M.parse(arg)
    if type(arg) ~= 'string' then return nil end
    if arg == 'chain' then return { op = 'chain' } end
    local name, pos = arg:match('^on:' .. NAME .. ':?(%d*)$')
    if name then return { op = 'on', name = name:lower(), pos = pos ~= '' and tonumber(pos) or nil } end
    name = arg:match('^off:' .. NAME .. '$')
    if name then return { op = 'off', name = name:lower() } end
    local n, u, v = arg:match('^bool:' .. NAME .. ':' .. NAME .. ':([01])$')
    if n then return { op = 'bool', name = n:lower(), uniform = u, value = v == '1' } end
    n, u, v = arg:match('^float:' .. NAME .. ':' .. NAME .. ':(-?[%d.]+)$')
    if n and tonumber(v) then return { op = 'float', name = n:lower(), uniform = u, value = tonumber(v) } end
    return nil
end

--- deps: { pp = require('openmw.postprocessing') (nil: every command fails, said so), mp, json }.
function M.new(deps)
    local o = { seq = 0, shaders = {} }
    -- One Shader per technique for the whole session: enable/disable queue an action that holds
    -- the Shader by reference (postprocessingbindings.cpp `[=, &self]`), so it must outlive it.
    local function load(name)
        local s = o.shaders[name]
        if s == nil then
            s = deps.pp.load(name)
            o.shaders[name] = s
        end
        return s
    end
    function o.chain()
        local out = {}
        for _, s in ipairs(deps.pp.getChain()) do out[#out + 1] = tostring(s.name):lower() end
        return out
    end
    function o.command(arg)
        o.seq = o.seq + 1
        local r = { seq = o.seq, cmd = arg, ok = false }
        local c = M.parse(arg)
        if not deps.pp then
            r.err = 'no openmw.postprocessing in this context'
        elseif not c then
            r.err = 'not a pp: command: ' .. tostring(arg)
        else
            local ok, err = pcall(function()
                if c.op == 'on' then load(c.name):enable(c.pos)
                elseif c.op == 'off' then load(c.name):disable()
                elseif c.op == 'bool' then load(c.name):setBool(c.uniform, c.value)
                elseif c.op == 'float' then load(c.name):setFloat(c.uniform, c.value) end
            end)
            r.ok = ok
            if not ok then r.err = tostring(err) end
        end
        local okc, chain = false, nil
        if deps.pp then okc, chain = pcall(o.chain) end
        if okc then r.chain = chain end
        pcall(deps.mp.set, 'ppResult', deps.json.encode(r))
        if okc then pcall(deps.mp.set, 'ppChain', table.concat(chain, ',')) end
        return r
    end
    return o
end

return M
