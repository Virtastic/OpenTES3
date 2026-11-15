-- OT3-296: THE PARTY FRAME IN THE ENGINE'S OWN GUI (openmw.ui, the HUD layer).
--
-- The same frame play/index.html draws as #omw-party (renderParty), from the SAME Lua state the
-- page reads: the server's 2 s PartyUpdate rows (social.lua mirrors them as `partyFrame`), the
-- downed snapshot (downed.lua, `downed`) and whose story the party is in (partyworld.lua,
-- `partyWorld`). Drawn in the engine it scales with the game's GUI scale, looks like the rest of
-- the HUD and stays up while the pointer is captured.
--
-- BEHIND A SETTING during the switch (the ticket's rule): OFF by default, so the HTML frame is
-- what players see until the engine one has passed a harness run and a human look. The page
-- sends `hud:party:on|off` (player.lua PAGE_COMMANDS) and, while it is on, keeps its own frame
-- as a visually hidden live region so screen readers still hear the party state.
--
-- Everything that touches the engine is injected (`env`); the rows, the text and the layout
-- (a flat list of positioned text and bar primitives) are plain Lua and executed by
-- wasm-build/lua-tests/run.lua. The engine part only turns primitives into widgets.
local M = {}

M.RATE = 0.5 -- the page re-renders at 2 Hz too; the server sends rows every 2 s
M.X, M.Y = 12, 96 -- where the HTML frame sits (UI units: the HUD layer applies the GUI scale)
M.W = 200 -- frame width
M.PAD = 6
M.LINE = 16 -- one text line
M.SUB = 14 -- the smaller cell line
M.BAR_H, M.BAR_GAP = 5, 2
M.ROW_GAP = 4
M.NAME_MAX = 22

-- {cur, base} -> 0..1, or nil when the pair is unusable (same rule as the page's bar()).
function M.fraction(v)
    if type(v) ~= 'table' then return nil end
    local c, b = tonumber(v[1]), tonumber(v[2])
    if not c or not b or b <= 0 then return nil end
    return math.max(0, math.min(1, c / b))
end

-- The server's co-presence rule (partyphase.ts partyNear = cellsVisible), as the page's pwNear:
-- same cell, or exteriors ("x,y") at most one cell apart.
function M.near(a, b)
    if a == nil or b == nil or a == '' or b == '' then return false end
    a, b = tostring(a), tostring(b)
    if a == b then return true end
    local ax, ay = a:match('^(-?%d+),(-?%d+)$')
    local bx, by = b:match('^(-?%d+),(-?%d+)$')
    if not (ax and bx) then return false end
    return math.abs(tonumber(ax) - tonumber(bx)) <= 1 and math.abs(tonumber(ay) - tonumber(by)) <= 1
end

-- The frame's first line (the page's pwLine): whose story the party is in.
function M.headline(w)
    if type(w) ~= 'table' or not w.inParty then return nil end
    if w.youAnchor == true then return 'In your story' end
    local n = type(w.anchorName) == 'string' and w.anchorName ~= '' and w.anchorName or nil
    if w.viewing == 'party' then return 'In ' .. (n and (n .. "'s") or "the party's") .. ' story' end
    return n and 'In your own story' or nil
end

-- Seconds left on a downed member's bleed-out, from the snapshot entry and when we saw it.
function M.bleedLeft(o, now)
    local left = tonumber(o.bleedMs) or 0
    if not o.paused then left = left - math.floor(((now or 0) - (o.at or now or 0)) * 1000) end
    return math.max(0, left)
end

-- One view row per member, in the server's order. members: PartyUpdate rows ({acct, name,
-- playerId?, hp?, mp?, ft?, busy?, cell?}); downed: id -> snapshot entry (+ at); w: partyWorld;
-- myCell: our cell key. -> { {name, tags = {..}, cell, hp, mp, ft (0..1 or nil), down = bool} }
function M.rows(members, downed, w, myCell, now)
    local out = {}
    if type(members) ~= 'table' then return out end
    downed = downed or {}
    local anchorCell = nil
    if type(w) == 'table' and w.inParty and w.anchorId then
        if w.youAnchor == true then anchorCell = myCell
        else
            for _, r in ipairs(members) do
                if type(r) == 'table' and r.acct == w.anchorId then anchorCell = r.cell end
            end
        end
    end
    for _, r in ipairs(members) do
        if type(r) == 'table' then
            local name = tostring(r.name or '?')
            if #name > M.NAME_MAX then name = name:sub(1, M.NAME_MAX - 1) .. '.' end
            local tags = {}
            if r.busy then tags[#tags + 1] = '(busy)' end
            local o = type(r.playerId) == 'number' and downed[r.playerId] or nil
            if o then
                tags[#tags + 1] = 'DOWN ' .. math.ceil(M.bleedLeft(o, now) / 1000) .. ' s' .. (o.held and ', being revived' or '')
            end
            if type(w) == 'table' and w.inParty and w.anchorId then
                if r.acct == w.anchorId then tags[#tags + 1] = '<> story'
                elseif anchorCell and r.cell ~= nil and not M.near(r.cell, anchorCell) then tags[#tags + 1] = 'apart' end
            end
            out[#out + 1] = { name = name, tags = tags, down = o ~= nil,
                cell = r.cell == nil and 'offline' or tostring(r.cell),
                hp = M.fraction(r.hp), mp = M.fraction(r.mp), ft = M.fraction(r.ft) }
        end
    end
    return out
end

-- Rows -> primitives, relative to the frame's top-left:
--   { kind = 'text', x, y, text, style = 'head'|'name'|'down'|'sub' }
--   { kind = 'bar',  x, y, w, h, frac, style = 'hp'|'mp'|'ft' }
-- and the frame's size. No rows -> nil (nothing drawn).
function M.layout(rows, head)
    if type(rows) ~= 'table' or #rows == 0 then return nil end
    local p, y, inner = {}, M.PAD, M.W - 2 * M.PAD
    if head then
        p[#p + 1] = { kind = 'text', x = M.PAD, y = y, text = head, style = 'head' }
        y = y + M.LINE + 2
    end
    for i, r in ipairs(rows) do
        if i > 1 then y = y + M.ROW_GAP end
        local line = r.name
        if #r.tags > 0 then line = line .. '  ' .. table.concat(r.tags, '  ') end
        p[#p + 1] = { kind = 'text', x = M.PAD, y = y, text = line, style = r.down and 'down' or 'name' }
        y = y + M.LINE
        p[#p + 1] = { kind = 'text', x = M.PAD, y = y, text = r.cell, style = 'sub' }
        y = y + M.SUB
        -- The page draws the three bars only when the row carries health (an online member).
        if r.hp then
            for _, k in ipairs({ 'hp', 'mp', 'ft' }) do
                y = y + M.BAR_GAP
                p[#p + 1] = { kind = 'bar', x = M.PAD, y = y, w = inner, h = M.BAR_H, frac = r[k] or 0, style = k }
                y = y + M.BAR_H
            end
        end
    end
    return { w = M.W, h = y + M.PAD, prims = p }
end

-- A signature of what is drawn: re-render only when it changed (bars to the percent).
function M.sig(lay)
    if not lay then return '' end
    local parts = {}
    for _, q in ipairs(lay.prims) do
        parts[#parts + 1] = q.kind == 'text' and (q.style .. ':' .. q.text) or (q.style .. ':' .. math.floor(q.frac * 100 + 0.5))
    end
    return table.concat(parts, '|')
end

-- env = { render(layout) (draw or redraw the frame), hide(), destroy(), now() -> seconds,
--         cellKey() -> our cell key }
function M.new(env)
    local self = { enabled = false, members = {}, downed = {}, world = nil, acc = M.RATE, drawnSig = nil }
    local function now() return env.now and env.now() or 0 end

    function self.setEnabled(on)
        self.enabled = on == true
        self.acc = M.RATE
        if not self.enabled and self.drawnSig ~= nil then env.hide(); self.drawnSig = nil end
    end
    -- PartyUpdate rows (OTHER members), [] on leave / disband / session reset.
    function self.setMembers(list) self.members = type(list) == 'table' and list or {}; self.acc = M.RATE end
    -- downed.lua snapshot().others: timed from when we saw it, like the page (dn.seenAt).
    function self.setDowned(others)
        local t, m = now(), {}
        for _, o in ipairs(type(others) == 'table' and others or {}) do
            if type(o) == 'table' and type(o.id) == 'number' then
                m[o.id] = { bleedMs = o.bleedMs, paused = o.paused == true, held = o.held ~= nil and o.held ~= false, at = t }
            end
        end
        self.downed = m
        self.acc = M.RATE
    end
    function self.setWorld(w) self.world = w; self.acc = M.RATE end

    -- -> the layout drawn (or nil). Cheap when nothing changed: a signature compare at RATE Hz.
    function self.update(dt)
        if not self.enabled then return nil end
        self.acc = self.acc + (dt or 0)
        if self.acc < M.RATE then return nil end
        self.acc = 0
        local myCell = env.cellKey and env.cellKey() or nil
        local lay = M.layout(M.rows(self.members, self.downed, self.world, myCell, now()), M.headline(self.world))
        local s = M.sig(lay)
        if s == self.drawnSig then return lay end
        if lay then env.render(lay) else env.hide() end
        self.drawnSig = lay and s or nil
        return lay
    end

    function self.destroy() if env.destroy then env.destroy() end end
    return self
end

-- The real engine environment, built lazily so the module loads (and is testable) without it.
-- cellKey is the player script's (shared.cellKeyOf(self.cell)), passed in.
function M.engineEnv(cellKey)
    local okMp, mpapi = pcall(require, 'openmw.mp')
    if okMp and mpapi and mpapi.isSystem and mpapi.isSystem() then error('partyui: no UI on the sim peer') end
    local ui = require('openmw.ui')
    local util = require('openmw.util')
    local okCore, core = pcall(require, 'openmw.core')
    local white = ui.texture({ path = 'white' })
    -- The page's palette (#omw-party): parchment text, gold story line, red / blue / green bars.
    local C = {
        head = util.color.rgb(0.91, 0.78, 0.42), name = util.color.rgb(0.91, 0.86, 0.76),
        down = util.color.rgb(0.96, 0.93, 0.85), sub = util.color.rgb(0.70, 0.66, 0.58),
        hp = util.color.rgb(0.72, 0.23, 0.18), mp = util.color.rgb(0.23, 0.44, 0.72), ft = util.color.rgb(0.25, 0.60, 0.29),
        track = util.color.rgb(0.16, 0.13, 0.09), panel = util.color.rgb(0.055, 0.043, 0.031),
    }
    local SIZE = { head = 13, name = 14, down = 14, sub = 12 }
    local el = nil
    local function image(x, y, w, h, color, alpha)
        return { type = ui.TYPE.Image, props = { resource = white, color = color, alpha = alpha or 1,
            position = util.vector2(x, y), size = util.vector2(w, h) } }
    end
    local function build(lay)
        local content = { image(0, 0, lay.w, lay.h, C.panel, 0.72) }
        for _, q in ipairs(lay.prims) do
            if q.kind == 'bar' then
                content[#content + 1] = image(q.x, q.y, q.w, q.h, C.track, 1)
                if q.frac > 0 then content[#content + 1] = image(q.x, q.y, math.max(1, math.floor(q.w * q.frac + 0.5)), q.h, C[q.style], 1) end
            else
                content[#content + 1] = { type = ui.TYPE.Text, props = { text = q.text, position = util.vector2(q.x, q.y),
                    textSize = SIZE[q.style] or 14, textColor = C[q.style] or C.name,
                    textShadow = true, textShadowColor = util.color.rgb(0, 0, 0) } }
            end
        end
        return { layer = 'HUD', type = ui.TYPE.Widget,
            props = { position = util.vector2(M.X, M.Y), size = util.vector2(lay.w, lay.h), visible = true },
            content = ui.content(content) }
    end
    return {
        now = function() return okCore and core.getRealTime() or 0 end,
        cellKey = cellKey,
        render = function(lay)
            local layout = build(lay)
            if el then el.layout = layout; el:update() else el = ui.create(layout) end
        end,
        hide = function()
            if el then el.layout.props.visible = false; el:update() end
        end,
        destroy = function() if el then el:destroy(); el = nil end end,
    }
end

return M
