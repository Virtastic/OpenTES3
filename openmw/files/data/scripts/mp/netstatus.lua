-- OT3-652: THE CONNECTION INDICATOR IN THE ENGINE'S OWN GUI (openmw.ui, the HUD layer).
--
-- Melee has no latency compensation and one TCP socket stalls every stream on packet loss
-- (KNOWN-LIMITS OT3-402), so a player whose swings miss or whose world froze must be able to see
-- why. Three things, from what net.lua already measures (global.lua relays it as MP_NetQuality):
--   * the round trip as signal bars (green / amber / red) and the number beside them;
--   * "Connection stalled" when no session frame has come back for STALL_S of play (net.lua's
--     `silence`, which a 1 s probe ping keeps short on a healthy link);
--   * "Reconnecting" while a dropped session dials back in (the resume ladder).
-- Nothing is drawn before the first join, so single player (no session) never shows it, and
-- nothing on the sim peer. The corner indicator is on by default and the page's Social > Settings
-- hides it ('hud:net:off'); the stall / reconnecting notice shows either way.
--
-- Like partyui.lua: the bands, the text and the layout (a flat list of positioned primitives)
-- are plain Lua, executed by wasm-build/lua-tests/run.lua; engineEnv only turns primitives into
-- widgets, in the game's own window look (I.MWUI's thin border, the menu transparency, the
-- GMST font colours).
local l10n = require('scripts.mp.l10n') -- OT3-721: the words are message codes
local M = {}

M.RATE = 0.25 -- redraw check; a redraw happens only when the signature changed
M.GOOD_MS = 150 -- below: green (a LAN, or a nearby server)
M.POOR_MS = 400 -- at or above: red (melee feels it: a swing lands a beat late)
M.STALL_S = 2.5 -- of silence (play time) before the stall notice
M.SAMPLES = 3 -- the band follows the median of the last few round trips, not one spike
-- Where the indicator sits: the top-right corner, under the page's corner buttons.
M.X, M.Y = 10, 48 -- from the right edge / the top (UI units)
M.W, M.H = 78, 20
M.PAD = 4
M.BAR_W, M.BAR_GAP = 3, 2
M.BAR_HS = { 4, 8, 12 }
-- The stall / reconnecting notice: centred, under the compass strip.
M.N_Y, M.N_W, M.N_H = 40, 300, 44

-- A round trip (ms) -> 'good' | 'fair' | 'poor', or nil when unknown.
function M.band(ms)
    ms = tonumber(ms)
    if not ms or ms < 0 then return nil end
    if ms < M.GOOD_MS then return 'good' end
    if ms < M.POOR_MS then return 'fair' end
    return 'poor'
end

-- The median of a list of numbers (the middle one; the upper middle of an even count).
function M.median(list)
    if type(list) ~= 'table' or #list == 0 then return nil end
    local s = {}
    for i, v in ipairs(list) do s[i] = v end
    table.sort(s)
    return s[math.floor(#s / 2) + 1]
end

local LIT = { good = 3, fair = 2, poor = 1 }
local RECONNECTING = { Reconnecting = true, Connecting = true, HelloSent = true, Authing = true }

-- What to show. q: the last MP_NetQuality ({state, silence, everJoined}); ms: the smoothed round
-- trip or nil. -> nil (nothing) or { mode = 'ok'|'stall'|'reconnecting', band, ms, text, lit }
function M.view(q, ms)
    if type(q) ~= 'table' or q.everJoined ~= true then return nil end -- single player, first boot
    local st = q.state
    if RECONNECTING[st] then
        return { mode = 'reconnecting', lit = 0, text = l10n.text('cl.netstatus.reconnecting'), sub = l10n.text('cl.netstatus.reconnecting_sub') }
    end
    if st ~= 'Joined' then return nil end -- Failed / Offline: the page's own screen says why
    if (tonumber(q.silence) or 0) >= M.STALL_S then
        return { mode = 'stall', lit = 0, text = l10n.text('cl.netstatus.stalled'), sub = l10n.text('cl.netstatus.stalled_sub') }
    end
    local band = M.band(ms)
    return { mode = 'ok', band = band, ms = ms, lit = band and LIT[band] or 0,
        text = ms and l10n.text('cl.netstatus.ms', { ms = math.floor(ms + 0.5) }) or l10n.text('cl.netstatus.ms_unknown') }
end

-- View -> primitives. The corner indicator (bars + text) unless the player hid it (corner =
-- false); a stall or a reconnect adds the centred notice. Nothing to draw -> nil.
--   corner: { w, h, prims = { {kind='bar', x, y, w, h, style='good'|'fair'|'poor'|'off'},
--                             {kind='text', x, y, text, style='normal'|'bad'} } }
--   notice: { w, h, prims = { {kind='text', x, y, text, style='head'|'normal'} } } | nil
function M.layout(v, corner)
    if not v then return nil end
    if corner == false and v.mode == 'ok' then return nil end
    local prims = {}
    local x, base = M.PAD, M.H - M.PAD
    for i, h in ipairs(M.BAR_HS) do
        prims[#prims + 1] = { kind = 'bar', x = x, y = base - h, w = M.BAR_W, h = h,
            style = (i <= v.lit and v.band) or 'off' }
        x = x + M.BAR_W + M.BAR_GAP
    end
    local cornerText = v.mode == 'ok' and v.text or l10n.text(v.mode == 'stall' and 'cl.netstatus.corner_stalled' or 'cl.netstatus.corner_offline')
    prims[#prims + 1] = { kind = 'text', x = x + 4, y = M.H / 2, text = cornerText,
        style = v.mode == 'ok' and 'normal' or 'bad' }
    local out = { corner = corner ~= false and { w = M.W, h = M.H, prims = prims } or nil }
    if v.mode ~= 'ok' then
        out.notice = { w = M.N_W, h = M.N_H, prims = {
            { kind = 'text', x = M.N_W / 2, y = 13, text = v.text, style = 'head' },
            { kind = 'text', x = M.N_W / 2, y = 31, text = v.sub or '', style = 'normal' },
        } }
    end
    return out
end

function M.sig(lay)
    if not lay then return '' end
    local parts = {}
    for _, part in ipairs({ lay.corner or false, lay.notice or false }) do
        if part then
            for _, q in ipairs(part.prims) do parts[#parts + 1] = q.kind == 'text' and q.text or q.style end
        end
        parts[#parts + 1] = '/'
    end
    return table.concat(parts, '|')
end

-- env = { render(layout), hide(), destroy() }
function M.new(env)
    -- enabled: always (the stall notice is not optional); corner: the indicator, the player's choice.
    local self = { enabled = true, corner = true, q = nil, samples = {}, lastSeq = nil, acc = M.RATE, drawnSig = nil }

    function self.setEnabled(on)
        self.corner = on == true
        self.acc = M.RATE
    end
    -- q = { state, rttMs, rttSeq (counts pongs: a new sample when it moves), silence, everJoined }
    function self.push(q)
        if type(q) ~= 'table' then return end
        if q.rttSeq ~= nil and q.rttSeq ~= self.lastSeq and tonumber(q.rttMs) then
            self.lastSeq = q.rttSeq
            local s = self.samples
            s[#s + 1] = tonumber(q.rttMs)
            while #s > M.SAMPLES do table.remove(s, 1) end
        end
        -- A new session measures afresh: the old link's numbers say nothing about this one.
        if q.state ~= 'Joined' then self.samples = {} end
        self.q = q
    end
    function self.ms() return M.median(self.samples) end
    function self.view() return M.view(self.q, self.ms()) end

    -- -> the layout drawn (or nil)
    function self.update(dt)
        self.acc = self.acc + (dt or 0)
        if self.acc < M.RATE then return nil end
        self.acc = 0
        local lay = M.layout(self.view(), self.corner)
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
function M.engineEnv()
    local okMp, mpapi = pcall(require, 'openmw.mp')
    if okMp and mpapi and mpapi.isSystem and mpapi.isSystem() then error('netstatus: no UI on the sim peer') end
    local ui = require('openmw.ui')
    local util = require('openmw.util')
    local okI, I = pcall(require, 'openmw.interfaces')
    local mwui = okI and I and I.MWUI or nil
    local white = ui.texture({ path = 'white' })
    -- play/ui/omw-theme.css: --mw-good / --mw-text / --mw-bad, the dark bevel for an unlit bar.
    local C = {
        good = util.color.rgb(0.561, 0.749, 0.353), fair = util.color.rgb(0.792, 0.647, 0.376),
        poor = util.color.rgb(0.843, 0.392, 0.235), off = util.color.rgb(0.29, 0.235, 0.15),
        bad = util.color.rgb(0.843, 0.392, 0.235),
        normal = util.color.rgb(0.792, 0.647, 0.376), head = util.color.rgb(0.875, 0.788, 0.624),
    }
    pcall(function() -- the GMST colours when the game has them (a mod may recolour its menus)
        local consts = require('scripts.omw.mwui.constants')
        C.normal, C.head = consts.normalColor, consts.headerColor
    end)
    local function box(w, h, content, props)
        local inner = { type = ui.TYPE.Widget, props = { size = util.vector2(w, h) }, content = ui.content(content) }
        props.visible = true
        if mwui and mwui.templates and mwui.templates.boxTransparent then
            return { layer = 'HUD', type = ui.TYPE.Container, template = mwui.templates.boxTransparent, props = props,
                content = ui.content({ inner }) }
        end
        -- No MWUI (a stripped build): the same dark panel the party frame uses.
        props.size = util.vector2(w, h)
        table.insert(content, 1, { type = ui.TYPE.Image, props = { resource = white, color = util.color.rgb(0, 0, 0),
            alpha = 0.6, size = util.vector2(w, h) } })
        return { layer = 'HUD', type = ui.TYPE.Widget, props = props, content = ui.content(content) }
    end
    local function prims(list, centred)
        local out = {}
        for _, q in ipairs(list) do
            if q.kind == 'bar' then
                out[#out + 1] = { type = ui.TYPE.Image, props = { resource = white, color = C[q.style] or C.off,
                    position = util.vector2(q.x, q.y), size = util.vector2(q.w, q.h) } }
            else
                out[#out + 1] = { type = ui.TYPE.Text, props = { text = q.text, position = util.vector2(q.x, q.y),
                    anchor = util.vector2(centred and 0.5 or 0, 0.5), textSize = q.style == 'head' and 16 or 14,
                    textColor = C[q.style] or C.normal, textShadow = true, textShadowColor = util.color.rgb(0, 0, 0) } }
            end
        end
        return out
    end
    local corner, notice = nil, nil
    local function put(el, layout)
        if el then el.layout = layout; el:update(); return el end
        return ui.create(layout)
    end
    local function hideEl(el)
        if el then el.layout.props.visible = false; el:update() end
    end
    return {
        render = function(lay)
            if lay.corner then
                corner = put(corner, box(lay.corner.w, lay.corner.h, prims(lay.corner.prims, false), {
                    relativePosition = util.vector2(1, 0), anchor = util.vector2(1, 0), position = util.vector2(-M.X, M.Y) }))
            else
                hideEl(corner)
            end
            if lay.notice then
                notice = put(notice, box(lay.notice.w, lay.notice.h, prims(lay.notice.prims, true), {
                    relativePosition = util.vector2(0.5, 0), anchor = util.vector2(0.5, 0), position = util.vector2(0, M.N_Y) }))
            else
                hideEl(notice)
            end
        end,
        hide = function() hideEl(corner); hideEl(notice) end,
        destroy = function()
            if corner then corner:destroy(); corner = nil end
            if notice then notice:destroy(); notice = nil end
        end,
    }
end

return M
