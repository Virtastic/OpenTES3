-- OT3-650 (OT3-424): the client half of the lasting social groups: the fellowship (a named
-- friend group with a roster and a channel) and, below it, the faction chat channels. Pure
-- functions over what the server sent, so the Lua runner can check them without an engine;
-- social.lua mirrors the results to the page (mp.set) and the page draws them.
local M = {}

local function str(v) return type(v) == 'string' and v or '' end

-- FellowshipState -> the page's `fellowship` mirror. A malformed body is "no fellowship":
-- never a throw (guard.lua would log it and the panel would keep a stale roster).
function M.fellowship(data)
    if type(data) ~= 'table' then data = {} end
    local id = tonumber(data.id) or 0
    local out = { id = id, name = str(data.name), leader = str(data.leader), youLead = data.youLead == true,
        members = {}, invites = {}, online = 0 }
    if id ~= 0 then
        for _, m in ipairs(type(data.members) == 'table' and data.members or {}) do
            if type(m) == 'table' and type(m.acct) == 'string' then
                local row = { acct = m.acct, name = str(m.name), online = m.online == true, leader = m.leader == true }
                out.members[#out.members + 1] = row
                if row.online then out.online = out.online + 1 end
            end
        end
    end
    for _, iv in ipairs(type(data.invites) == 'table' and data.invites or {}) do
        if type(iv) == 'table' and tonumber(iv.id) then
            out.invites[#out.invites + 1] = { id = tonumber(iv.id), name = str(iv.name),
                fromAcct = str(iv.fromAcct), fromName = str(iv.fromName) }
        end
    end
    return out
end

-- FactionChannels -> the page's `factionChannels` mirror: one row per channel the server says
-- this character may use, named from OUR game data (the wire carries only the faction id and the
-- 1-based rank, as PlayerTitles does). `records` is core.factions.records (indexable by id); a
-- faction it does not know keeps its id as its name. `ranks` lets the page name another
-- speaker's rank on a line of that channel.
function M.factionChannels(list, records)
    local out = {}
    for _, c in ipairs(type(list) == 'table' and list or {}) do
        if type(c) == 'table' and type(c.id) == 'string' and c.id ~= '' then
            local rec
            if records then pcall(function() rec = records[c.id] end) end
            local ranks = {}
            if rec then
                -- Indexed, not ipairs: the engine's list is userdata (rankTitle in global.lua
                -- indexes it the same way). Past its end an index may throw; pcall stops there.
                pcall(function()
                    for i = 1, 30 do
                        local r = rec.ranks[i]
                        if r == nil then break end
                        ranks[i] = tostring(r.name or '')
                    end
                end)
            end
            local rank = math.floor(tonumber(c.rank) or 0)
            local name = c.id
            if rec then pcall(function() if type(rec.name) == 'string' and rec.name ~= '' then name = rec.name end end) end
            out[#out + 1] = { id = c.id, name = name, rank = rank, rankName = ranks[rank] or '', ranks = ranks }
        end
    end
    return out
end

return M
