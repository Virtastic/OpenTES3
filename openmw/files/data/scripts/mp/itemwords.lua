-- OT3-1063 finding 2860: AN ITEM ON THE TABLE IN THE WORDS OF THE GAME'S OWN TOOLTIP. The trade card and a
-- letter knew an item only by its record id, unless the reader happened to carry one too: no name, no wear, no
-- charge, no soul, no enchantment. The server knows which stacks would go (trade.ts offerLines) and says their
-- figures; the words are looked up here, in this page's own game data, as openmw's mwgui/tooltips.cpp and
-- mwgui/widgets.cpp write them. Pure over what it is given (`api`), so the Lua runner can check it.
local M = {}

M.TYPES = { 'Miscellaneous', 'Weapon', 'Armor', 'Clothing', 'Book', 'Ingredient', 'Potion',
    'Light', 'Lockpick', 'Probe', 'Repair', 'Apparatus' }
local USES = { Lockpick = true, Probe = true, Repair = true }

local function try(fn)
    local ok, v = pcall(fn)
    if ok then return v end
    return nil
end

-- The record of a (local) id and the name of its type; nil for one this page does not have.
function M.recordOf(types, id)
    for _, t in ipairs(M.TYPES) do
        local rec = try(function() return types[t].records[id] end)
        if rec then return rec, t end
    end
    return nil
end

-- %d refuses a number with a fraction in the browser's Lua 5.4.
local function whole(v) return math.floor(tonumber(v) or 0) end

local function gmst(core, id, plain)
    local v = try(function() return core.getGMST(id) end)
    return type(v) == 'string' and v or plain
end

-- ESM::MagicEffect::getMagnitudeDisplayType (loadmgef.cpp), by the effect's id.
local FEET = { telekinesis = true, detectanimal = true, detectenchantment = true, detectkey = true }
local LEVEL = { commandcreature = true, commandhumanoid = true }
local PERCENT = { chameleon = true, blind = true, dispel = true, reflect = true }
local function display(id)
    if id == 'fortifymaximummagicka' then return 'times' end
    if FEET[id] then return 'feet' end
    if LEVEL[id] then return 'level' end
    if PERCENT[id] or id:find('^weaknessto') or id:find('^resist') then return 'percent' end
    return 'points'
end

-- MWMechanics::getMagicEffectString: "Fortify Attribute" names the attribute instead.
local OF_WHAT = { absorb = 'sAbsorb', damage = 'sDamage', drain = 'sDrain', fortify = 'sFortify', restore = 'sRestore' }
local function effectName(core, e, id)
    local what = nil
    if type(e.affectedSkill) == 'string' then
        what = try(function() return core.stats.Skill.records[e.affectedSkill].name end)
    elseif type(e.affectedAttribute) == 'string' then
        what = try(function() return core.stats.Attribute.records[e.affectedAttribute].name end)
    end
    local plain = try(function() return e.effect.name end) or id
    if not what then return plain end
    local verb = id:match('^(%a+)attribute$') or id:match('^(%a+)skill$')
    if verb and OF_WHAT[verb] then plain = gmst(core, OF_WHAT[verb], plain) end
    return plain .. ' ' .. what
end

-- One effect as MWSpellEffect::updateWidgets writes it. `constant`: no duration, no target.
function M.effectLine(core, e, constant)
    local id = string.lower(tostring(e.id))
    local line = effectName(core, e, id)
    local lo, hi = whole(e.magnitudeMin), whole(e.magnitudeMax)
    local mgef = e.effect
    local to = ' ' .. gmst(core, 'sTo', 'to') .. ' '
    if (lo ~= 0 or hi ~= 0) and try(function() return mgef.hasMagnitude end) ~= false then
        local kind = display(id)
        if kind == 'times' then
            line = line .. string.format(' %.1f', lo / 10)
            if lo ~= hi then line = line .. to .. string.format('%.1f', hi / 10) end
            line = line .. gmst(core, 'sXTimesINT', 'x INT')
        else
            line = line .. string.format(' %d', lo)
            if lo ~= hi then line = line .. to .. string.format('%d', hi) end
            local one = lo == hi and math.abs(lo) == 1
            if kind == 'percent' then line = line .. gmst(core, 'spercent', '%')
            elseif kind == 'feet' then line = line .. ' ' .. gmst(core, 'sfeet', 'ft')
            elseif kind == 'level' then line = line .. ' ' .. (one and gmst(core, 'sLevel', 'Level') or gmst(core, 'sLevels', 'Levels'))
            else line = line .. ' ' .. (one and gmst(core, 'spoint', 'pt') or gmst(core, 'spoints', 'pts')) end
        end
    end
    if constant then return line end
    local secs = whole(e.duration)
    if try(function() return mgef.isAppliedOnce end) ~= true then secs = math.max(1, secs) end
    if secs > 0 and try(function() return mgef.hasDuration end) ~= false then
        line = line .. ' ' .. gmst(core, 'sfor', 'for') .. string.format(' %d ', secs)
            .. (secs == 1 and gmst(core, 'ssecond', 'sec') or gmst(core, 'sseconds', 'secs'))
    end
    local area = whole(e.area)
    if area > 0 then line = line .. ' ' .. gmst(core, 'sin', 'in') .. string.format(' %d ', area) .. gmst(core, 'sfootarea', 'ft') end
    local range = try(function() return core.magic.RANGE end) or {}
    local where = e.range == range.Self and gmst(core, 'sRangeSelf', 'Self')
        or e.range == range.Touch and gmst(core, 'sRangeTouch', 'Touch')
        or e.range == range.Target and gmst(core, 'sRangeTarget', 'Target') or nil
    if where then line = line .. ' ' .. gmst(core, 'sonword', 'on') .. ' ' .. where end
    return line
end

-- Arrows, bolts and thrown weapons have no condition (Weapon::hasItemHealth).
local function hasCondition(types, rec, kind)
    if kind == 'Armor' then return true end
    if kind ~= 'Weapon' then return false end
    local T = try(function() return types.Weapon.TYPE end) or {}
    return not (rec.type ~= nil and (rec.type == T.Arrow or rec.type == T.Bolt or rec.type == T.MarksmanThrown))
end

-- What one stack's figures (`st`: condition, charge, soul; each absent = as new) say under its name.
local function figures(core, types, rec, kind, ench, st, maxCharge)
    local out = {}
    if hasCondition(types, rec, kind) and tonumber(rec.health) then
        out[#out + 1] = string.format('%s: %d/%d', gmst(core, 'sCondition', 'Condition'), whole(st.condition or rec.health), whole(rec.health))
    elseif USES[kind] and tonumber(rec.maxCondition) then
        out[#out + 1] = string.format('%s: %d', gmst(core, 'sUses', 'Uses'), whole(st.condition or rec.maxCondition))
    end
    local E = try(function() return core.magic.ENCHANTMENT_TYPE end) or {}
    if ench and (ench.type == E.CastOnStrike or ench.type == E.CastOnUse) then
        -- An enchantment whose cost the game works out has its true capacity from the server's table (`maxCharge`).
        local full = maxCharge or (ench.isAutocalc ~= true and tonumber(ench.charge)) or nil
        local now = st.charge or full
        if now then
            out[#out + 1] = gmst(core, 'sCharges', 'Charges') .. ': '
                .. (full and string.format('%d/%d', whole(now), whole(full)) or string.format('%d', whole(now)))
        end
    end
    return out
end

local WHEN = { CastOnce = { 'sItemCastOnce', 'Cast Once' }, CastOnStrike = { 'sItemCastWhenStrikes', 'Cast When Strikes' },
    CastOnUse = { 'sItemCastWhenUsed', 'Cast When Used' }, ConstantEffect = { 'sItemCastConstant', 'Constant Effect' } }

-- One line of an offer or a letter: {id, n, st = {{n, condition, charge, soul}...}?, ch?} -> the same with `id`
-- the id this page uses, `name` as the tooltip's title and `info`, the lines under it. An item this page has no
-- record of keeps its id for a name (a player-made one whose record is still on its way).
function M.line(api, i)
    local core, types = api.core, api.types
    local id = api.toLocal and api.toLocal(tostring(i.id)) or tostring(i.id)
    local n = tonumber(i.n) or 1
    local out = { id = id, n = n, name = id, info = {} }
    local rec, kind = M.recordOf(types, id)
    if not rec then return out end
    if type(rec.name) == 'string' and rec.name ~= '' then out.name = rec.name end
    local stacks, listed = {}, 0
    for _, st in ipairs(type(i.st) == 'table' and i.st or {}) do
        stacks[#stacks + 1] = st
        listed = listed + (tonumber(st.n) or 1)
    end
    if listed < n then stacks[#stacks + 1] = { n = n - listed } end
    local function soulName(st)
        if type(st.soul) ~= 'string' or st.soul == '' then return nil end
        local nm = try(function() return types.Creature.records[st.soul].name end)
        return ' (' .. (type(nm) == 'string' and nm ~= '' and nm or st.soul) .. ')'
    end
    local ench = type(rec.enchant) == 'string' and rec.enchant ~= ''
        and try(function() return core.magic.enchantments.records[rec.enchant] end) or nil
    if #stacks == 1 then
        out.name = out.name .. (soulName(stacks[1]) or '')
        out.info = figures(core, types, rec, kind, ench, stacks[1], tonumber(i.ch))
    else
        -- Several stacks of one record that are not alike: each with its count, as the pack shows them.
        for _, st in ipairs(stacks) do
            local f = figures(core, types, rec, kind, ench, st, tonumber(i.ch))
            local soul = soulName(st)
            if soul then table.insert(f, 1, out.name .. soul) end
            if #f == 0 then f[1] = out.name end
            out.info[#out.info + 1] = string.format('%d x ', whole(st.n or 1)) .. table.concat(f, ', ')
        end
    end
    if ench then
        local E = try(function() return core.magic.ENCHANTMENT_TYPE end) or {}
        for k, w in pairs(WHEN) do
            if E[k] ~= nil and ench.type == E[k] then out.info[#out.info + 1] = gmst(core, w[1], w[2]) end
        end
        for _, e in ipairs(try(function() return ench.effects end) or {}) do
            local l = try(function() return M.effectLine(core, e, E.ConstantEffect ~= nil and ench.type == E.ConstantEffect) end)
            if l then out.info[#out.info + 1] = l end
        end
    end
    return out
end

function M.lines(api, list)
    local out = {}
    for _, i in ipairs(type(list) == 'table' and list or {}) do out[#out + 1] = M.line(api, i) end
    return out
end

-- Finding 2867: A SELF-MADE ITEM GOES BY TWO NAMES. A brewed potion or an enchanted blade is "Generated:0x3" in
-- this engine and "mp_potion_9" in the stored pack. Every list that goes out is put into the server's ids; what a
-- player offers in a trade or puts into a letter was not, and was refused as something they do not have.
-- `payload` is the page's JSON; inside a text of the player's a quote is escaped, so this finds only the ids.
function M.toNet(toNet, payload)
    if type(payload) ~= 'string' then return payload end
    return (payload:gsub('"id":"([^"\\]*)"', function(id) return '"id":"' .. tostring(toNet(id)) .. '"' end))
end

-- And a refusal that names an item ("not_held:<id>"), back in this page's ids, so its name is found (OT3-928).
function M.why(toLocal, why)
    local head, id = tostring(why or ''):match('^(%a+_?%a*):(.+)$')
    if not head then return why end
    return head .. ':' .. toLocal(id)
end

-- The same with the item's name in place of its id, for a line that is only read.
function M.whyNamed(api, why)
    local head, id = tostring(why or ''):match('^(%a+_?%a*):(.+)$')
    if not head then return why end
    return head .. ':' .. M.line(api, { id = id }).name
end

return M
