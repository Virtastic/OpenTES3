-- OT3-744: PARTY MEMBERS ON THE MAP (the map window's local map, the HUD minimap, the world map).
--
-- The follow-up of OT3-120's compass. PartyUpdate (2 s, the OTHER members) carries each online
-- member's cell and x/y; this turns those rows into the markers the engine draws
-- (mp.setPartyMarkers, mwmp/partymarkers.hpp) and hands them over only when they changed. The
-- engine decides per view what shows: on a local map, members in the same interior or, outdoors,
-- in any exterior; on the world map every member outdoors. A member offline (no playerId) or not
-- placed yet (no cell / x / y) has no marker; leaving the party or a session reset clears them.
-- The tooltip is the member's name, so there is no new text to translate.
--
-- Plain Lua, run by wasm-build/lua-tests/run.lua; player.lua wires it to mp.
local M = {}

M.MIRROR_S = 1 -- how often what the views drew is mirrored for the scenarios (on change only)
M.VIEWS = { 'map', 'minimap', 'global' }

local function isExt(k) return type(k) == 'string' and k:match('^%-?%d+,%-?%d+$') ~= nil end

-- PartyUpdate rows -> { {name, x, y, cell, exterior} } (cell = the interior's key, '' outdoors).
function M.markers(members)
    local out = {}
    if type(members) ~= 'table' then return out end
    for _, r in ipairs(members) do
        if type(r) == 'table' and type(r.playerId) == 'number' and type(r.x) == 'number' and type(r.y) == 'number'
            and type(r.cell) == 'string' and r.cell ~= '' then
            local ext = isExt(r.cell)
            out[#out + 1] = { name = tostring(r.name or '?'), x = r.x, y = r.y, cell = ext and '' or r.cell, exterior = ext }
        end
    end
    return out
end

function M.sig(list)
    local parts = {}
    for i, m in ipairs(list or {}) do
        parts[i] = m.name .. '|' .. m.x .. '|' .. m.y .. '|' .. m.cell .. '|' .. tostring(m.exterior)
    end
    return table.concat(parts, ';')
end

-- What the views drew, compact and stable for a mirror: view -> { cellPx, { {name, dx, dy} } },
-- pixels rounded to 0.1. drawn(view) is mp.partyMarkersDrawn (nil = that view never drew).
function M.drawnView(drawn)
    local out = {}
    for _, view in ipairs(M.VIEWS) do
        local d = drawn(view)
        if type(d) == 'table' then
            local list = {}
            for _, e in ipairs(d) do
                list[#list + 1] = { name = e.name, dx = math.floor(e.dx * 10 + 0.5) / 10, dy = math.floor(e.dy * 10 + 0.5) / 10 }
            end
            out[view] = { cellPx = d.cellPx, markers = list }
        end
    end
    return out
end

-- env = { apply(list) -> engine, drawn(view) -> table|nil, mirror(names, drawnByView) }
function M.new(env)
    local self = { last = nil, at = -math.huge, list = {} }
    function self.set(members)
        local list = M.markers(members)
        local s = M.sig(list)
        if s == self.last then return false end
        self.last, self.list = s, list
        env.apply(list)
        self.at = -math.huge -- mirror on the next step
        return true
    end
    function self.clear() return self.set({}) end
    -- The mirror: names handed to the engine and what each view drew, once a second of REAL time
    -- (the map window is open in a menu, where the game is paused and dt is 0).
    function self.update(now)
        if type(now) ~= 'number' or now - self.at < M.MIRROR_S then return false end
        self.at = now
        local names = {}
        for i, m in ipairs(self.list) do names[i] = m.name end
        env.mirror(names, env.drawn and M.drawnView(env.drawn) or {})
        return true
    end
    return self
end

return M
