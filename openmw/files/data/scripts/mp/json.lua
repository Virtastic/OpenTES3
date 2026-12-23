-- Strict, dependency-free JSON for the omw-mp/1 session tier (server/PROTOCOL.md).
-- OpenMW Lua has no built-in JSON parser, so the transport hands session frames to Lua as
-- plain strings and this module does the (de)coding. Not a general-purpose library: it is
-- strict (rejects trailing garbage, bad escapes, unterminated values) and small on purpose.
local json = {}

-- JSON null cannot be a table key/value distinct from absence in Lua; use a sentinel.
json.null = setmetatable({}, { __tostring = function() return 'json.null' end })

local escapeMap = {
    ['"'] = '\\"', ['\\'] = '\\\\', ['\b'] = '\\b', ['\f'] = '\\f',
    ['\n'] = '\\n', ['\r'] = '\\r', ['\t'] = '\\t',
}

-- %c, not %z\1-\31: Lua 5.4 (the browser) has no %z -- it read as a literal 'z', so NUL went
-- out raw (invalid JSON) and every 'z' as z. %c is every control byte, NUL included, on
-- 5.4 and LuaJIT alike (DEL as well, a valid escape).
local find, floor, format, HUGE = string.find, math.floor, string.format, math.huge
local function escape(c) return escapeMap[c] or format('\\u%04x', c:byte()) end
local function encodeString(s)
    if not find(s, '[%c"\\]') then return '"' .. s .. '"' end
    return '"' .. s:gsub('[%c"\\]', escape) .. '"'
end

-- OT3-2764: the names of the fields are few and come again in every row: `"name":`, made once. Ids are keys too, so the
-- set is bounded.
local keyText, keyN = {}, 0
local function encodeKey(k)
    local t = encodeString(k) .. ':'
    if keyN >= 512 then keyText, keyN = {}, 0 end
    keyText[k], keyN = t, keyN + 1
    return t
end

local function isArray(t)
    local n = 0
    for k in pairs(t) do
        if type(k) ~= 'number' or k ~= math.floor(k) or k < 1 then return false end
        if k > n then n = k end
    end
    -- dense 1..n only
    for i = 1, n do
        if t[i] == nil then return false end
    end
    return true, n
end

-- The text of anything but a table.
local function encodeScalar(v, tv)
    if tv == 'number' then
        if v ~= v or v == HUGE or v == -HUGE then
            error('json.encode: cannot encode NaN/Inf')
        end
        if v == floor(v) and v < 2^53 and v > -2^53 then return format('%d', v) end
        return format('%.17g', v)
    elseif tv == 'boolean' then
        return v and 'true' or 'false'
    elseif tv == 'string' then
        return encodeString(v)
    elseif tv == 'nil' then
        return 'null'
    end
    error('json.encode: unsupported type ' .. tv)
end

-- Writes `v` behind out[at]; -> where it ended.
local function encodeValue(v, out, at, depth)
    if depth > 16 then error('json.encode: too deeply nested') end
    local tv = type(v)
    if tv ~= 'table' then out[at + 1] = encodeScalar(v, tv); return at + 1 end
    if v == json.null then out[at + 1] = 'null'; return at + 1 end
    local array, n = isArray(v)
    if array then
        at = at + 1
        out[at] = '['
        for i = 1, n do
            if i > 1 then at = at + 1; out[at] = ',' end
            at = encodeValue(v[i], out, at, depth + 1)
        end
        out[at + 1] = ']'
        return at + 1
    end
    local before = '{'
    for k, val in pairs(v) do
        if type(k) ~= 'string' then error('json.encode: object keys must be strings') end
        out[at + 1], out[at + 2] = before, keyText[k] or encodeKey(k)
        before = ','
        local t = type(val)
        if t == 'table' then
            at = encodeValue(val, out, at + 2, depth + 1)
        else
            if depth > 15 then error('json.encode: too deeply nested') end
            at = at + 3
            out[at] = encodeScalar(val, t)
        end
    end
    out[at + 1] = '}'
    return at + 1
end

function json.encode(v)
    local out = {}
    encodeValue(v, out, 0, 0)
    return table.concat(out)
end

-- --- decoding ---

local function skipWs(s, i)
    local _, j = s:find('^[ \t\r\n]*', i)
    return j + 1
end

local decodeValue

local unescapeMap = {
    ['"'] = '"', ['\\'] = '\\', ['/'] = '/', b = '\b', f = '\f', n = '\n', r = '\r', t = '\t',
}

local function utf8Char(code)
    if code < 0x80 then
        return string.char(code)
    elseif code < 0x800 then
        return string.char(0xC0 + math.floor(code / 0x40), 0x80 + code % 0x40)
    elseif code < 0x10000 then
        return string.char(0xE0 + math.floor(code / 0x1000),
            0x80 + math.floor(code / 0x40) % 0x40, 0x80 + code % 0x40)
    else
        return string.char(0xF0 + math.floor(code / 0x40000),
            0x80 + math.floor(code / 0x1000) % 0x40,
            0x80 + math.floor(code / 0x40) % 0x40, 0x80 + code % 0x40)
    end
end

local function decodeString(s, i)
    local out, n = {}, 0
    i = i + 1 -- opening quote
    while true do
        local c = s:sub(i, i)
        if c == '' then error('json.decode: unterminated string') end
        if c == '"' then return table.concat(out), i + 1 end
        if c == '\\' then
            local esc = s:sub(i + 1, i + 1)
            if esc == 'u' then
                local hex = s:sub(i + 2, i + 5)
                if not hex:match('^%x%x%x%x$') then error('json.decode: bad \\u escape') end
                local code = tonumber(hex, 16)
                i = i + 6
                if code >= 0xD800 and code <= 0xDBFF then -- surrogate pair
                    local lo = s:sub(i, i + 5)
                    local loHex = lo:match('^\\u(%x%x%x%x)$')
                    local loCode = loHex and tonumber(loHex, 16)
                    if not loCode or loCode < 0xDC00 or loCode > 0xDFFF then
                        error('json.decode: bad surrogate pair')
                    end
                    code = 0x10000 + (code - 0xD800) * 0x400 + (loCode - 0xDC00)
                    i = i + 6
                end
                n = n + 1; out[n] = utf8Char(code)
            else
                local mapped = unescapeMap[esc]
                if not mapped then error('json.decode: bad escape \\' .. esc) end
                n = n + 1; out[n] = mapped
                i = i + 2
            end
        elseif c:byte() < 0x20 then
            error('json.decode: raw control character in string')
        else
            n = n + 1; out[n] = c
            i = i + 1
        end
    end
end

local function decodeNumber(s, i)
    local numStr = s:match('^-?%d+%.?%d*[eE]?[+%-]?%d*', i)
    local v = tonumber(numStr)
    if not v then error('json.decode: bad number at ' .. i) end
    return v, i + #numStr
end

decodeValue = function(s, i, depth)
    if depth > 16 then error('json.decode: too deeply nested') end
    i = skipWs(s, i)
    local c = s:sub(i, i)
    if c == '"' then
        return decodeString(s, i)
    elseif c == '{' then
        local obj = {}
        i = skipWs(s, i + 1)
        if s:sub(i, i) == '}' then return obj, i + 1 end
        while true do
            i = skipWs(s, i)
            if s:sub(i, i) ~= '"' then error('json.decode: expected object key at ' .. i) end
            local key; key, i = decodeString(s, i)
            i = skipWs(s, i)
            if s:sub(i, i) ~= ':' then error('json.decode: expected ":" at ' .. i) end
            local val; val, i = decodeValue(s, i + 1, depth + 1)
            obj[key] = val
            i = skipWs(s, i)
            local sep = s:sub(i, i)
            if sep == '}' then return obj, i + 1 end
            if sep ~= ',' then error('json.decode: expected "," or "}" at ' .. i) end
            i = i + 1
        end
    elseif c == '[' then
        local arr = {}
        i = skipWs(s, i + 1)
        if s:sub(i, i) == ']' then return arr, i + 1 end
        while true do
            local val; val, i = decodeValue(s, i, depth + 1)
            arr[#arr + 1] = val
            i = skipWs(s, i)
            local sep = s:sub(i, i)
            if sep == ']' then return arr, i + 1 end
            if sep ~= ',' then error('json.decode: expected "," or "]" at ' .. i) end
            i = i + 1
        end
    elseif s:sub(i, i + 3) == 'true' then
        return true, i + 4
    elseif s:sub(i, i + 4) == 'false' then
        return false, i + 5
    elseif s:sub(i, i + 3) == 'null' then
        return json.null, i + 4
    elseif c:match('[%-%d]') then
        return decodeNumber(s, i)
    end
    error('json.decode: unexpected character "' .. c .. '" at ' .. i)
end

function json.decode(s)
    if type(s) ~= 'string' then error('json.decode: expected string, got ' .. type(s)) end
    local v, i = decodeValue(s, 1, 0)
    i = skipWs(s, i)
    if i <= #s then error('json.decode: trailing garbage at ' .. i) end
    return v
end

return json
