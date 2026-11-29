-- OT3-296: THE PARTY FRAME IN THE ENGINE'S OWN GUI (openmw.ui, the HUD layer).
--
-- The frame play/index.html drew as #omw-party (renderParty, removed by OT3-296), from the SAME Lua
-- state the page read: the server's 2 s PartyUpdate rows (social.lua mirrors them as `partyFrame`), the
-- downed snapshot (downed.lua, `downed`) and whose story the party is in (partyworld.lua,
-- `partyWorld`). Drawn in the engine it scales with the game's GUI scale, looks like the rest of
-- the HUD and stays up while the pointer is captured.
--
-- ON by default: the page's HTML frame and compass are gone (OT3-296, after s874's look). The
-- page keeps an invisible live region (omw-party-live) that says the party's changes from the
-- same state, for screen readers. `hud:party|compass:on|off` (player.lua PAGE_COMMANDS) still
-- switches each piece: a QA switch, not a setting.
--
-- HIDDEN UNDER A GAME WINDOW (OT3-296 follow-up): the frame and the compass go away while an
-- engine window is open (inventory, map, journal, dialogue, barter, rest, a message box...) and
-- come back when it closes, as the page's HTML versions did (body.omw-engine-window, from
-- omwHudLayout's engineWindow). The page's own overlays (chat, Social) hold the Interface mode
-- too; they do not hide it (M.menuHides). The revive HUD (reviveui.lua) is NOT hidden: the
-- downed panel carries the bleed-out countdown and the reviver's hold, and the protection line
-- its seconds; the reviver's prompt is already absent in a menu (downed.lua pickPrompt: a hold
-- started there is cancelled 'menu'). The live region (omw-party-live) reads the party state,
-- not what is drawn, and keeps announcing.
--
-- Everything that touches the engine is injected (`env`); the rows, the text and the layout
-- (a flat list of positioned text and bar primitives) are plain Lua and executed by
-- wasm-build/lua-tests/run.lua. The engine part only turns primitives into widgets.
local M = {}

M.RATE = 0.5 -- the page re-renders at 2 Hz too; the server sends rows every 2 s
M.X, M.Y = 12, 96 -- where the HTML frame sits (UI units: the HUD layer applies the GUI scale)
-- The frame fits its text like the page's (#omw-party: min-width 170, max-width 240, padding 8):
-- as wide as its longest line, between MIN_W and W, and a line longer than that wraps (a MyGUI
-- child is cropped to its parent, so an unwrapped long line lost its end: the tags, the cell).
M.W = 256 -- the widest the frame grows
M.MIN_W = 186
-- Text widths are ESTIMATED (Lua has no font metrics): EM of the text size per character, a
-- little over the HUD font's average so an estimate errs towards wrapping, never cropping.
M.EM = 0.55
M.SIZE = { head = 13, name = 14, down = 14, sub = 12 }
M.PAD = 6
M.LINE = 16 -- one text line
M.SUB = 14 -- the smaller cell line
M.BAR_H, M.BAR_GAP = 5, 2
M.ROW_GAP = 4
M.NAME_MAX = 22

-- Characters in a UTF-8 string (a name or a translation is not ASCII).
local function ulen(s) return select(2, tostring(s):gsub('[^\128-\191]', '')) end
-- The estimated width of a text at a text size, in UI units.
function M.textW(text, size) return ulen(text) * (size or 14) * M.EM end

-- Pack `units` (strings kept whole when they fit) into lines no wider than maxW, joined by sep;
-- a unit wider than a line on its own is broken at its spaces. -> { line, ... } (at least one).
function M.wrapUnits(units, sep, maxW, size)
    local lines, cur = {}, nil
    local function push(u)
        if cur and M.textW(cur .. sep .. u, size) <= maxW then cur = cur .. sep .. u
        else
            if cur then lines[#lines + 1] = cur end
            cur = u
        end
    end
    for _, u in ipairs(units) do
        u = tostring(u)
        if M.textW(u, size) <= maxW or not u:find(' ', 1, true) then push(u)
        else
            local first = true
            for word in u:gmatch('%S+') do
                if first then push(word); first = false
                elseif M.textW(cur .. ' ' .. word, size) <= maxW then cur = cur .. ' ' .. word
                else lines[#lines + 1] = cur; cur = word end
            end
        end
    end
    lines[#lines + 1] = cur or ''
    return lines
end
-- One text wrapped at its spaces.
function M.wrap(text, maxW, size) return M.wrapUnits({ tostring(text or '') }, ' ', maxW, size) end

-- Does a UI mode hide the frame and the compass? mode: the uiMode mirror's value (I.UI.getMode(),
-- 'MessageBox' for an interactive message box, 'none' or nil in play). Interface (the inventory,
-- the map, or the page's own overlay hold: chat, Social) leaves them up, like Morrowind's own HUD
-- bars (windowmanagerimp.cpp updateVisible keeps the HUD in Interface): a player choosing a potion
-- for a hurt member sees the member's bars. Every other window (Dialogue, Journal, Barter, Rest,
-- the services, a message box) hides them. pageHold is kept for callers; it no longer changes it.
function M.menuHides(mode, pageHold)
    if mode == nil or mode == 'none' or mode == 'Interface' then return false end
    return true
end

-- The text of each text primitive (or compass mark) in order: what a piece shows, for a mirror.
function M.texts(list)
    local out = {}
    for _, q in ipairs(type(list) == 'table' and list or {}) do
        if type(q) == 'table' and type(q.text) == 'string' and q.kind ~= 'bar' then out[#out + 1] = q.text end
    end
    return out
end

-- {cur, base} -> 0..1, or nil when the pair is unusable (same rule as the page's bar()).
function M.fraction(v)
    if type(v) ~= 'table' then return nil end
    local c, b = tonumber(v[1]), tonumber(v[2])
    if not c or not b or b <= 0 then return nil end
    return math.max(0, math.min(1, c / b))
end

-- The server's co-presence rule (partyphase.ts partyNear = cellsVisible), as the page's pwNear was:
-- same cell, or exteriors ("x,y") at most one cell apart.
function M.near(a, b)
    if a == nil or b == nil or a == '' or b == '' then return false end
    a, b = tostring(a), tostring(b)
    if a == b then return true end
    local ax, ay = a:match('^(%-?%d+),(%-?%d+)$')
    local bx, by = b:match('^(%-?%d+),(%-?%d+)$')
    if not (ax and bx) then return false end
    return math.abs(tonumber(ax) - tonumber(bx)) <= 1 and math.abs(tonumber(ay) - tonumber(by)) <= 1
end

-- OT3-944: the frame's words are message codes (cl.hud.party.*). T(code, args) renders one in the
-- player's language: player.lua passes l10n.text (env.text), as it does to reviveui. Without one
-- (a test, an older caller) the string table's own lookup does it, which is English by default.
local function defaultT(code, args) return require('scripts.mp.l10n').text(code, args) end
M.defaultT = defaultT

-- The frame's first line (the page's pwLine): whose story the party is in.
function M.headline(w, T)
    T = T or defaultT
    if type(w) ~= 'table' or not w.inParty then return nil end
    if w.youAnchor == true then return T('cl.hud.party.in_yours') end
    local n = type(w.anchorName) == 'string' and w.anchorName ~= '' and w.anchorName or nil
    if w.viewing == 'party' then
        if n then return T('cl.hud.party.in_named', { name = n }) end
        return T('cl.hud.party.in_party')
    end
    return n and T('cl.hud.party.in_own') or nil
end

-- Seconds left on a downed member's bleed-out, from the snapshot entry and when we saw it.
function M.bleedLeft(o, now)
    local left = tonumber(o.bleedMs) or 0
    if not o.paused then left = left - math.floor(((now or 0) - (o.at or now or 0)) * 1000) end
    return math.max(0, left)
end

-- One view row per member, in the server's order. members: PartyUpdate rows ({acct, name,
-- playerId?, hp?, mp?, ft?, busy?, cell?}); downed: id -> snapshot entry (+ at); w: partyWorld;
-- myCell: our cell key; T: the translator (M.headline). -> { {name, tags = {..}, cell, hp, mp, ft (0..1 or nil), down = bool} }
function M.rows(members, downed, w, myCell, now, T)
    T = T or defaultT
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
            if r.busy then tags[#tags + 1] = T('cl.hud.party.busy') end
            local o = type(r.playerId) == 'number' and downed[r.playerId] or nil
            if o then
                tags[#tags + 1] = T(o.held and 'cl.hud.party.down_held' or 'cl.hud.party.down',
                    { s = math.ceil(M.bleedLeft(o, now) / 1000) })
            end
            if type(w) == 'table' and w.inParty and w.anchorId then
                if r.acct == w.anchorId then tags[#tags + 1] = T('cl.hud.party.story')
                elseif anchorCell and r.cell ~= nil and not M.near(r.cell, anchorCell) then tags[#tags + 1] = T('cl.hud.party.apart') end
            end
            out[#out + 1] = { name = name, tags = tags, down = o ~= nil,
                cell = r.cell == nil and T('cl.hud.party.offline') or tostring(r.cell),
                hp = M.fraction(r.hp), mp = M.fraction(r.mp), ft = M.fraction(r.ft) }
        end
    end
    return out
end

-- Rows -> primitives, relative to the frame's top-left:
--   { kind = 'text', x, y, text, style = 'head'|'name'|'down'|'sub' }
--   { kind = 'bar',  x, y, w, h, frac, style = 'hp'|'mp'|'ft' }
-- and the frame's size. No rows -> nil (nothing drawn). A row's name and its tags wrap as whole
-- pieces ("DOWN 12 s, being revived" stays on one line when it fits), the cell at its spaces.
function M.layout(rows, head)
    if type(rows) ~= 'table' or #rows == 0 then return nil end
    local p, y, maxInner, widest = {}, M.PAD, M.W - 2 * M.PAD, 0
    local function lines(list, style, step)
        for _, t in ipairs(list) do
            p[#p + 1] = { kind = 'text', x = M.PAD, y = y, text = t, style = style }
            widest = math.max(widest, M.textW(t, M.SIZE[style]))
            y = y + step
        end
    end
    if head then
        lines(M.wrap(head, maxInner, M.SIZE.head), 'head', M.LINE)
        y = y + 2
    end
    local bars = {}
    for i, r in ipairs(rows) do
        if i > 1 then y = y + M.ROW_GAP end
        local style = r.down and 'down' or 'name'
        local units = { r.name }
        for _, t in ipairs(r.tags) do units[#units + 1] = t end
        lines(M.wrapUnits(units, '  ', maxInner, M.SIZE[style]), style, M.LINE)
        lines(M.wrap(r.cell, maxInner, M.SIZE.sub), 'sub', M.SUB)
        -- The page draws the three bars only when the row carries health (an online member).
        if r.hp then
            for _, k in ipairs({ 'hp', 'mp', 'ft' }) do
                y = y + M.BAR_GAP
                local b = { kind = 'bar', x = M.PAD, y = y, h = M.BAR_H, frac = r[k] or 0, style = k }
                p[#p + 1] = b
                bars[#bars + 1] = b
                y = y + M.BAR_H
            end
        end
    end
    local w = math.max(M.MIN_W, math.min(M.W, math.ceil(widest) + 2 * M.PAD))
    for _, b in ipairs(bars) do b.w = w - 2 * M.PAD end
    return { w = w, h = y + M.PAD, prims = p }
end

-- OT3-976: the frame's box on the HUD layer (GUI units), mirrored as hudPartyBox: the page's key
-- reminder hangs at the same left edge from the bottom and must not land across the frame.
function M.box(lay)
    if type(lay) ~= 'table' then return nil end
    return { x = M.X, y = M.Y, w = lay.w, h = lay.h }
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
--         cellKey() -> our cell key, text(code, args) -> the frame's words (OT3-944; English without) }
function M.new(env)
    local self = { enabled = true, menu = false, members = {}, downed = {}, world = nil, acc = M.RATE, drawnSig = nil }
    local function now() return env.now and env.now() or 0 end

    function self.setEnabled(on)
        self.enabled = on == true
        self.acc = M.RATE
        if not self.enabled and self.drawnSig ~= nil then env.hide(); self.drawnSig = nil end
    end
    -- A game window opened (true) or closed (false). Only an edge does anything: hidden at once
    -- on the open, redrawn on the next update after the close. -> true when it changed.
    function self.setMenu(open)
        open = open == true
        if open == self.menu then return false end
        self.menu = open
        self.acc = M.RATE
        if open and self.drawnSig ~= nil then env.hide(); self.drawnSig = nil end
        return true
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
        if not self.enabled or self.menu then return nil end
        self.acc = self.acc + (dt or 0)
        if self.acc < M.RATE then return nil end
        self.acc = 0
        local myCell = env.cellKey and env.cellKey() or nil
        local T = env.text or defaultT
        local lay = M.layout(M.rows(self.members, self.downed, self.world, myCell, now(), T), M.headline(self.world, T))
        local s = M.sig(lay)
        if s == self.drawnSig then return lay end
        if lay then env.render(lay) else env.hide() end
        self.drawnSig = lay and s or nil
        return lay
    end

    function self.destroy() if env.destroy then env.destroy() end end
    return self
end

-- ==== THE COMPASS STRIP (the page's #omw-compass, OT3-120 + the OT3-294 downed pings) ====
M.C_RATE = 0.1 -- follows the view; a redraw only when a mark moved a whole UI unit
M.C_W, M.C_H, M.C_TOP = 260, 22, 8
-- OT3-980: a mark whose label overlaps one already on a line drops to the next (M.stack); each
-- row adds C_ROW to the strip. C_EM per character of the 13-point label (estimated, as the frame's
-- M.EM: errs wide), C_GAP between two labels on one line.
M.C_ROW, M.C_EM, M.C_GAP = 17, 7.2, 4
M.HELP_S = 6
M.UNITS_PER_M = 70 -- 70 game units ~ 1 m (the page's partyBearing)

-- Bearing of a point from us, relative to where we face, in radians (-pi..pi, 0 = dead ahead,
-- positive = to the right), and the distance in metres. OpenMW: yaw 0 faces +Y, clockwise.
function M.bearing(me, other, yaw)
    local dx, dy = other.x - me.x, other.y - me.y
    -- atan2(dx, dy) written out: no math.atan2 in Lua 5.4 (browser), and math.atan(y, x) is
    -- one-argument in LuaJIT (peer) -- the same as player.lua's face yaw.
    local ang = (dy > 0 and math.atan(dx / dy)) or (dy < 0 and math.atan(dx / dy) + (dx >= 0 and math.pi or -math.pi))
        or (dx > 0 and math.pi / 2) or (dx < 0 and -math.pi / 2) or 0
    local rel = ang - (yaw or 0)
    while rel > math.pi do rel = rel - 2 * math.pi end
    while rel < -math.pi do rel = rel + 2 * math.pi end
    return rel, math.floor(math.sqrt(dx * dx + dy * dy) / M.UNITS_PER_M + 0.5)
end

-- +-90 degrees map onto the strip; beyond that a mark pins to the edge with an arrow, so
-- "behind you" still reads as left or right. -> fraction across the strip (0..1), edge glyph.
function M.slot(rel)
    local half = math.pi / 2
    local c = math.max(-half, math.min(half, rel))
    local edge = ''
    if math.abs(rel) > half then edge = rel < 0 and '<' or '>' end
    return 0.5 + (c / half) * 0.46, edge
end

local function isExt(k) return type(k) == 'string' and k:match('^%-?%d+,%-?%d+$') ~= nil end -- '%-': a bare '-' is a quantifier

-- members: PartyUpdate rows; downed: id -> {x, y, cellKey, helpAt, ...}; me = {x, y, yaw}.
-- A standing member is marked only in our cell (the frame names other cells); a downed one from
-- where they FELL, also across exteriors (one coordinate space). -> { {frac, text, down, help} }
function M.marks(members, downed, me, myCell, now)
    local out = {}
    if type(members) ~= 'table' or type(me) ~= 'table' or type(me.x) ~= 'number' or type(me.y) ~= 'number' then return out end
    downed = downed or {}
    for _, r in ipairs(members) do
        if type(r) == 'table' then
            local short = tostring(r.name or '?'):sub(1, 6)
            local o = type(r.playerId) == 'number' and downed[r.playerId] or nil
            if o then
                local same = o.cellKey ~= nil and (o.cellKey == myCell or (isExt(o.cellKey) and isExt(myCell)))
                if same and type(o.x) == 'number' and type(o.y) == 'number' then
                    local rel, dist = M.bearing(me, o, me.yaw)
                    local frac, edge = M.slot(rel)
                    out[#out + 1] = { frac = frac, text = edge .. '+ ' .. short .. ' ' .. dist .. 'm', down = true,
                        help = o.helpAt ~= nil and (now or 0) - o.helpAt < M.HELP_S, dist = dist }
                end
            elseif type(r.x) == 'number' and type(r.y) == 'number' and (myCell == nil or myCell == '' or r.cell == myCell) then
                local rel, dist = M.bearing(me, r, me.yaw)
                local frac, edge = M.slot(rel)
                out[#out + 1] = { frac = frac, text = edge .. short .. ' ' .. dist .. 'm', down = false, help = false, dist = dist }
            end
        end
    end
    return M.stack(out)
end

-- OT3-980: two members at a similar bearing were drawn on one spot, their labels one jumble
-- (s874: "s874c- 9m" over "s874b- 10m"). Laid out like OT3-976's nameplates (nameplates.lua
-- deoverlap): nearest first, a mark keeps the strip's line unless its label overlaps one already
-- placed there, and then it drops a row (the strip grows to fit). A mark clear of the others
-- keeps row 0, exactly where it was. Sets k.row on each mark; -> marks (same order).
function M.markW(text) return ulen(text) * M.C_EM end
function M.stack(marks)
    local order = {}
    for i = 1, #marks do order[i] = i end
    table.sort(order, function(a, b)
        local da, db = tonumber(marks[a].dist) or 0, tonumber(marks[b].dist) or 0
        if da ~= db then return da < db end
        return a < b
    end)
    local placed = {}
    for _, i in ipairs(order) do
        local k = marks[i]
        local x, half = (k.frac or 0.5) * M.C_W, M.markW(k.text) / 2 + M.C_GAP / 2
        local x0, x1, row, hit = x - half, x + half, 0, true
        while hit do
            hit = false
            for _, p in ipairs(placed) do
                if p.row == row and x0 < p.x1 and p.x0 < x1 then hit = true; row = row + 1; break end
            end
        end
        placed[#placed + 1] = { row = row, x0 = x0, x1 = x1 }
        k.row = row
    end
    return marks
end
-- The rows a set of marks uses (at least 1: the strip itself).
function M.rowsOf(marks)
    local n = 0
    for _, k in ipairs(marks or {}) do if (k.row or 0) > n then n = k.row end end
    return n + 1
end

-- OT3-996: the strip's box on the HUD layer (GUI units; x from the screen's centre), mirrored as
-- hudCompassBox: the page's top-centre notes ("Mouse released", the story toast) hang below it.
function M.compassH(marks) return M.C_H + (M.rowsOf(marks) - 1) * M.C_ROW end
function M.compassBox(marks)
    return { x = -M.C_W / 2, y = M.C_TOP, w = M.C_W, h = M.compassH(marks) }
end

function M.compassSig(rows, marks)
    if #rows == 0 then return '' end
    local parts = { 'on' }
    for _, k in ipairs(marks) do
        parts[#parts + 1] = math.floor(k.frac * M.C_W + 0.5) .. ':' .. (k.row or 0) .. ':' .. k.text .. (k.help and '!' or '')
    end
    return table.concat(parts, '|')
end

-- env = { renderCompass(marks), hideCompass(), now(), cellKey(), pose() -> {x, y, yaw} | nil }
-- Shown while we are in a party with someone (the page: rows.length > 0), even with no marks.
function M.newCompass(env)
    local self = { enabled = true, menu = false, members = {}, downed = {}, acc = M.C_RATE, drawnSig = nil }
    local function now() return env.now and env.now() or 0 end
    function self.setEnabled(on)
        self.enabled = on == true
        self.acc = M.C_RATE
        if not self.enabled and self.drawnSig ~= nil then env.hideCompass(); self.drawnSig = nil end
    end
    -- As the frame's (M.new setMenu): hidden under a game window, back when it closes.
    function self.setMenu(open)
        open = open == true
        if open == self.menu then return false end
        self.menu = open
        self.acc = M.C_RATE
        if open and self.drawnSig ~= nil then env.hideCompass(); self.drawnSig = nil end
        return true
    end
    function self.setMembers(list) self.members = type(list) == 'table' and list or {}; self.acc = M.C_RATE end
    function self.setDowned(others)
        local t, m = now(), {}
        for _, o in ipairs(type(others) == 'table' and others or {}) do
            if type(o) == 'table' and type(o.id) == 'number' then
                m[o.id] = { x = o.x, y = o.y, cellKey = o.cellKey,
                    helpAt = tonumber(o.helpAgoMs) and (t - o.helpAgoMs / 1000) or nil }
            end
        end
        self.downed = m
        self.acc = M.C_RATE
    end
    -- -> the marks drawn (or nil when nothing was done)
    function self.update(dt)
        if not self.enabled or self.menu then return nil end
        self.acc = self.acc + (dt or 0)
        if self.acc < M.C_RATE then return nil end
        self.acc = 0
        local myCell = env.cellKey and env.cellKey() or nil
        local me = env.pose and env.pose() or nil
        local marks = M.marks(self.members, self.downed, me, myCell, now())
        local s = M.compassSig(self.members, marks)
        if s == self.drawnSig then return marks end
        if s ~= '' then env.renderCompass(marks) else env.hideCompass() end
        self.drawnSig = s ~= '' and s or nil
        return marks
    end
    return self
end

-- The pieces behind one object for player.lua: the same state feeds each, a switch apiece.
-- net (optional, OT3-652): the connection indicator (netstatus.new), fed by setNet.
-- revive (optional, OT3-296 part 1): the revive HUD (reviveui.new), fed by setRevive.
function M.newHud(env, net, revive)
    local hud = { frame = M.new(env), compass = M.newCompass(env), net = net, revive = revive }
    function hud.setMembers(list) hud.frame.setMembers(list); hud.compass.setMembers(list) end
    function hud.setDowned(others) hud.frame.setDowned(others); hud.compass.setDowned(others) end
    function hud.setWorld(w) hud.frame.setWorld(w) end
    function hud.setNet(q) if hud.net then hud.net.push(q) end end
    function hud.setRevive(snap) if hud.revive then hud.revive.setSnapshot(snap) end end
    -- what = 'party' | 'compass' | 'net' | 'revive' (| 'giveup'); -> true when it named a piece
    function hud.setEnabled(what, on)
        if what == 'party' then hud.frame.setEnabled(on) return true end
        if what == 'compass' then hud.compass.setEnabled(on) return true end
        if what == 'net' and hud.net then hud.net.setEnabled(on) return true end
        if what == 'revive' and hud.revive then hud.revive.setEnabled(on) return true end
        -- Not a piece: the page saying its give-up hold started / ended (the revive HUD draws it).
        if what == 'giveup' and hud.revive then hud.revive.setGiveUp(on) return true end
        return false
    end
    -- OT3-296: a game window is open (M.menuHides): the frame and the compass hide; the net
    -- indicator and the revive HUD stay (see the header). -> true on an edge (open/close).
    function hud.setMenu(open)
        local a = hud.frame.setMenu(open)
        local b = hud.compass.setMenu(open)
        return a or b
    end
    function hud.active() return hud.frame.enabled or hud.compass.enabled or (hud.net ~= nil and hud.net.enabled)
        or (hud.revive ~= nil and hud.revive.enabled) end
    function hud.update(dt)
        hud.frame.update(dt); hud.compass.update(dt)
        if hud.net then hud.net.update(dt) end
        if hud.revive then hud.revive.update(dt) end
    end
    return hud
end

-- The real engine environment, built lazily so the module loads (and is testable) without it.
-- cellKey is the player script's (shared.cellKeyOf(self.cell)), pose its {x, y, yaw}; passed in.
function M.engineEnv(cellKey, pose)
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
    local SIZE = M.SIZE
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
    -- The compass strip: a panel, a centre tick, one text per mark (anchored on its centre).
    local cel = nil
    local function buildCompass(marks)
        local h = M.compassH(marks) -- OT3-980: a row per stacked line
        local content = { image(0, 0, M.C_W, h, C.panel, 0.6), image(math.floor(M.C_W / 2), 0, 1, h, C.head, 1) }
        for _, k in ipairs(marks) do
            local dy = (k.row or 0) * M.C_ROW
            if k.help then
                content[#content + 1] = { type = ui.TYPE.Image, props = { resource = white, color = util.color.rgb(0, 0, 0), alpha = 0.5,
                    position = util.vector2(math.floor(k.frac * M.C_W), 2 + dy), size = util.vector2(#k.text * 7 + 6, M.C_H - 4),
                    anchor = util.vector2(0.5, 0) } }
            end
            content[#content + 1] = { type = ui.TYPE.Text, props = { text = k.text,
                position = util.vector2(math.floor(k.frac * M.C_W), math.floor(M.C_H / 2) + dy), anchor = util.vector2(0.5, 0.5),
                textSize = 13, textColor = k.help and C.head or (k.down and C.down or C.name),
                textShadow = true, textShadowColor = util.color.rgb(0, 0, 0) } }
        end
        return { layer = 'HUD', type = ui.TYPE.Widget,
            props = { relativePosition = util.vector2(0.5, 0), anchor = util.vector2(0.5, 0), position = util.vector2(0, M.C_TOP),
                size = util.vector2(M.C_W, h), visible = true },
            content = ui.content(content) }
    end
    return {
        now = function() return okCore and core.getRealTime() or 0 end,
        cellKey = cellKey,
        pose = pose,
        renderCompass = function(marks)
            local layout = buildCompass(marks)
            if cel then cel.layout = layout; cel:update() else cel = ui.create(layout) end
        end,
        hideCompass = function()
            if cel then cel.layout.props.visible = false; cel:update() end
        end,
        render = function(lay)
            local layout = build(lay)
            if el then el.layout = layout; el:update() else el = ui.create(layout) end
        end,
        hide = function()
            if el then el.layout.props.visible = false; el:update() end
        end,
        destroy = function()
            if el then el:destroy(); el = nil end
            if cel then cel:destroy(); cel = nil end
        end,
    }
end

return M
