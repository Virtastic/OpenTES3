-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
-- OT3-721: MESSAGE CODES AND THE STRING TABLE, client side.
--
-- A line the server sends a player is {code, args, text}: `text` is the English sentence (what a
-- client that knows no codes shows), `code` names it in the string table (scripts/mp/strings.lua,
-- generated from server/src/l10n/*.json; never edit it by hand) and `args` fills its {names}.
-- The client Lua's own notices are made the same way, with l10n.msg('cl.…', args).
--
-- Rendering happens in ONE place, the player script's MP_UiChatMessage (localize), in the
-- language the page chose (the page sends 'lang:<xx>'; default English). Global scripts only
-- pass codes along: they run in another Lua state and do not know the language.
local strings = require('scripts.mp.strings')

local M = { lang = 'en' }

local function template(code, lang)
    if type(code) ~= 'string' then return nil end
    local t = strings[lang]
    local s = t and t[code]
    if s == nil then s = strings.en[code] end
    return s
end

-- OT3-987: A WHOLE NUMBER READS WHOLE. Every number in a server line's args crossed the wire as
-- a double, and Lua 5.4 (the browser) prints a float with its fraction: tostring(40.0) is
-- "40.0", so the party credit read "... you helped with: 40.0 gold". LuaJIT (the peer) printed
-- "40". A whole value is printed as an integer on both; a fraction keeps tostring's form.
local function argText(v)
    if type(v) == 'number' and v == math.floor(v) and v > -2 ^ 53 and v < 2 ^ 53 then
        return string.format('%.0f', v + 0) -- + 0: -0.0 reads "0"
    end
    return tostring(v)
end
M.argText = argText

local function fill(t, args, lang)
    if type(args) ~= 'table' then return t end
    return (t:gsub('{([%w_]+)}', function(k)
        local v = args[k]
        if v == nil then return nil end -- an unknown {name} stays as it is
        if type(v) == 'table' then return M.render(v, lang) end
        return argText(v)
    end))
end

--- A message {code, args, text} in `lang` (default: the chosen one): its own table, else
--- English, else the text it carries.
function M.render(m, lang)
    if type(m) ~= 'table' then return tostring(m or '') end
    lang = lang or M.lang
    local t = template(m.code, lang)
    if t == nil then return tostring(m.text or '') end
    return fill(t, m.args, lang)
end

--- A client notice: {code, args, text} with the English text filled in.
function M.msg(code, args)
    local t = template(code, 'en')
    return { code = code, args = args, text = t and fill(t, args, 'en') or tostring(code) }
end

--- The text of `code` in the chosen language (for UI drawn directly, not a chat notice).
function M.text(code, args)
    return M.render(M.msg(code, args))
end

--- Set the language: only one with a table ('en' always). Returns the language in use.
function M.setLang(l)
    if type(l) == 'string' and strings[l] ~= nil then M.lang = l end
    return M.lang
end

--- A chat line as it arrives (a ChatMessage body or a client notice): when it has a code, its
--- text becomes the rendered one. Returns the same table.
function M.localize(data)
    if type(data) == 'table' and type(data.code) == 'string' then
        data.text = M.render(data)
    end
    return data
end

--- A coded field of another event ({note, noteCode, noteArgs}) as a message, or nil.
function M.field(data, name)
    if type(data) ~= 'table' or data[name] == nil then return nil end
    return { code = data[name .. 'Code'], args = data[name .. 'Args'], text = tostring(data[name]) }
end

M.strings = strings
return M
