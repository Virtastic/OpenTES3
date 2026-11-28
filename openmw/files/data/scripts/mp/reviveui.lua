-- OT3-296 part 1: THE REVIVE HUD IN THE ENGINE'S OWN GUI (openmw.ui, the HUD layer).
--
-- What play/index.html drew (until OT3-296 removed it) as #omw-downed (the downed player's panel: bleed-out timer, "<name>
-- is reviving you" and its hold, the reason line, Help and Give up), #omw-revive (the reviver's
-- "Hold Activate to revive <name>" prompt and centre hold) and #omw-protect (the protection after
-- a revive), from the SAME Lua state: downed.lua's snapshot, the `downed` mirror the page reads.
-- Drawn in the engine it scales with the GUI scale and stays up while the pointer is captured.
--
-- ON by default: the page's HTML panel, prompt, rings and protection line are gone (OT3-296,
-- after s874's look). The page keeps its live region (omw-dn-live) and a screen-reader timer, and
-- the Give up / Help buttons and the revive button on touch screens: the engine HUD is display
-- only, and the engine GUI takes no touch in the browser build. The keys (G, H, Activate) and the
-- gamepad work as before: the page and downed.lua read them, not this. `hud:revive:on|off`
-- (player.lua PAGE_COMMANDS `hud`) still switches it: a QA switch, not a setting.
--
-- The engine GUI has no arc, so each ring is a bar: the bleed-out drains, a hold fills.
-- Everything that touches the engine is injected (`env`); the view (a flat list of text and
-- bar primitives) is plain Lua and executed by wasm-build/lua-tests/run.lua.
local M = {}

M.RATE = 0.1 -- the seconds tick and the hold bar move; a redraw only when the view changed
M.W = 420 -- the page's panels: width min(420px, 100vw - 32px)
M.PAD = 8
M.LINE = { title = 22, ink = 18, gold = 18, muted = 16, key = 16 }
M.SIZE = { title = 20, ink = 16, gold = 16, muted = 14, key = 14 }
M.BAR_H, M.BAR_W = 8, 200
M.GAP = 4
-- The page's give-up hold (index.html DN_GIVEUP_MS): G, the gamepad's Y or the button, held this
-- long. The page times it and tells us when it starts and stops (hud:giveup:on|off).
M.GIVEUP_S = 2
-- Where the panels sit: the downed panel low in the middle (the page's bottom 9vh), the
-- reviver's prompt under the crosshair (the page's top 58%). Fractions of the HUD layer.
M.Y_DOWN, M.Y_PROMPT = 0.66, 0.58

local function secs(ms) return math.max(0, math.ceil((tonumber(ms) or 0) / 1000)) end
local function clamp01(x) x = tonumber(x) or 0; return math.max(0, math.min(1, x)) end

-- Remaining ms of a timer the snapshot said was `ms` when it was seen `ageS` seconds ago.
function M.left(ms, ageS, paused)
    ms = tonumber(ms) or 0
    if paused then return ms end
    return math.max(0, ms - math.floor((ageS or 0) * 1000))
end

-- The view: { at = 'down'|'prompt', prims = { {kind='text', text, style} | {kind='bar', frac, style} } }
-- or nil when nothing is to be drawn. snap: downed.lua's snapshot; ageS: seconds since it was
-- seen; T(code, args): the string table (l10n.text); bleedMax: the most this down had left
-- (for a snapshot without bleedTotalMs, as the page does); giveS: seconds the give-up key has
-- been held (nil when it is not).
function M.view(snap, ageS, T, bleedMax, giveS)
    if type(snap) ~= 'table' or not snap.on then return nil end
    local prims = {}
    local function text(s, style) prims[#prims + 1] = { kind = 'text', text = s, style = style } end
    local function bar(f, style) prims[#prims + 1] = { kind = 'bar', frac = clamp01(f), style = style } end
    local s = snap.self
    local at = nil
    if type(s) == 'table' then
        at = 'down'
        text(T('cl.hud.down.title'), 'title')
        local left = M.left(s.bleedMs, ageS, s.paused)
        local total = tonumber(s.bleedTotalMs) or ((bleedMax or 0) > 0 and bleedMax) or left
        bar(total > 0 and left / total or 0, 'bleed')
        text(T(s.paused and 'cl.hud.down.bleed_paused' or 'cl.hud.down.bleed', { s = secs(left) }), 'ink')
        if type(s.held) == 'table' then
            text(T('cl.hud.down.reviving_you', { name = tostring(s.held.by or '?') }), 'gold')
            local hold = tonumber(s.held.holdMs) or 0
            local el = math.min(hold, (tonumber(s.held.elapsedMs) or 0) + math.floor((ageS or 0) * 1000))
            bar(hold > 0 and el / hold or 0, 'hold')
            -- The page's hold ring has the seconds until you stand in its middle.
            text(T('cl.hud.down.hold_left', { s = secs(hold - el) }), 'gold')
        end
        if type(snap.msg) == 'table' and snap.msg.text then text(tostring(snap.msg.text), 'muted') end
        local cd = M.left(s.helpReadyMs, ageS, false)
        text(cd > 0 and T('cl.hud.down.help_wait', { s = secs(cd) }) or T('cl.hud.down.help'), 'key')
        text(T('cl.hud.down.giveup'), 'key')
        -- The page fills its Give up button while the key is held; with the panel drawn here the
        -- button is hidden (unless touch), so the hold shows as a bar under the line.
        if tonumber(giveS) then bar(giveS / M.GIVEUP_S, 'giveup') end
    else
        local rv, pr = snap.revive, snap.prompt
        local toggle = snap.mode == 'toggle'
        if type(rv) == 'table' then
            at = 'prompt'
            if rv.state == 'holding' then
                local hold = tonumber(rv.holdMs) or 0
                local el = math.min(hold, (tonumber(rv.elapsedMs) or 0) + math.floor((ageS or 0) * 1000))
                bar(hold > 0 and el / hold or 0, 'hold')
                text(T(toggle and 'cl.hud.rv.reviving_toggle' or 'cl.hud.rv.reviving', { name = tostring(rv.name or '?') }), 'gold')
            else
                text(T('cl.hud.rv.starting', { name = tostring(rv.name or '?') }), 'gold')
            end
        elseif type(pr) == 'table' then
            at = 'prompt'
            text(T(toggle and 'cl.hud.rv.prompt_press' or 'cl.hud.rv.prompt_hold', { name = tostring(pr.name or '?') }), 'gold')
        end
        -- The page shows the last notice (#omw-rv-msg) whether or not a body is in reach: "You
        -- revived <name>", "<name> revived you", "<name> calls for help", a refused or cancelled
        -- hold. It lasts downed.lua's MSG_SECONDS.
        if type(snap.msg) == 'table' and snap.msg.text then
            at = at or 'prompt'
            text(tostring(snap.msg.text), 'muted')
        end
    end
    local pms = M.left(snap.protectMs, ageS, false)
    if pms > 0 then
        at = at or 'prompt'
        text(T('cl.hud.protect', { s = secs(pms) }), 'muted')
    end
    if not at then return nil end
    return { at = at, prims = prims }
end

-- Positions (UI units, top-left of the panel) and the panel size. -> view with x/y set, w, h.
-- A text longer than the panel wraps onto more lines of the same style (a MyGUI child is cropped
-- to its parent: "<n> s until you bleed out (paused while you are being revived)" lost both ends).
function M.layout(v)
    local wrap = require('scripts.mp.partyui').wrap
    local y, out = M.PAD, {}
    for _, q in ipairs(v.prims) do
        if q.kind == 'bar' then
            q.x, q.y, q.w, q.h = math.floor((M.W - M.BAR_W) / 2), y, M.BAR_W, M.BAR_H
            y = y + M.BAR_H + M.GAP
            out[#out + 1] = q
        else
            for _, line in ipairs(wrap(q.text, M.W - 2 * M.PAD, M.SIZE[q.style] or 16)) do
                out[#out + 1] = { kind = 'text', text = line, style = q.style, x = math.floor(M.W / 2), y = y }
                y = y + (M.LINE[q.style] or 18)
            end
        end
    end
    v.prims = out
    v.w, v.h = M.W, y + M.PAD
    return v
end

-- What changes the picture: the texts, and each bar to a whole UI unit.
function M.sig(v)
    if not v then return '' end
    local parts = { v.at }
    for _, q in ipairs(v.prims) do
        parts[#parts + 1] = q.kind == 'bar' and (q.style .. ':' .. math.floor(q.frac * M.BAR_W + 0.5)) or (q.style .. ':' .. q.text)
    end
    return table.concat(parts, '|')
end

-- env = { now(), text(code, args), render(lay), hide(), destroy() }
function M.new(env)
    local self = { enabled = true, snap = nil, seenAt = 0, acc = M.RATE, drawnSig = nil, bleedMax = 0, giveAt = nil }
    local function now() return env.now and env.now() or 0 end
    function self.setEnabled(on)
        self.enabled = on == true
        self.acc = M.RATE
        if not self.enabled and self.drawnSig ~= nil then env.hide(); self.drawnSig = nil end
    end
    -- The downed snapshot, as published (downed.lua S.snapshot()).
    function self.setSnapshot(snap)
        self.snap = type(snap) == 'table' and snap or nil
        self.seenAt = now()
        local s = self.snap and self.snap.on and self.snap.self or nil
        if type(s) ~= 'table' then self.bleedMax = 0; self.giveAt = nil
        elseif (tonumber(s.bleedMs) or 0) > self.bleedMax then self.bleedMax = tonumber(s.bleedMs) end
        self.acc = M.RATE
    end
    -- The page's give-up hold started (true) or ended (false: let go early, or it fired).
    function self.setGiveUp(on)
        if on then self.giveAt = self.giveAt or now() else self.giveAt = nil end
        self.acc = M.RATE
    end
    -- -> the view drawn (nil when nothing was done or nothing is shown)
    function self.update(dt)
        if not self.enabled then return nil end
        self.acc = self.acc + (dt or 0)
        if self.acc < M.RATE then return nil end
        self.acc = 0
        local v = M.view(self.snap, now() - self.seenAt, env.text, self.bleedMax, self.giveAt and (now() - self.giveAt) or nil)
        if v then M.layout(v) end
        local s = M.sig(v)
        if s == (self.drawnSig or '') then return v end
        if v then env.render(v) else env.hide() end
        self.drawnSig = v and s or nil
        return v
    end
    function self.destroy() if env.destroy then env.destroy() end end
    return self
end

-- The real engine environment, built lazily so the module loads (and is testable) without it.
function M.engineEnv()
    local okMp, mpapi = pcall(require, 'openmw.mp')
    if okMp and mpapi and mpapi.isSystem and mpapi.isSystem() then error('reviveui: no UI on the sim peer') end
    local ui = require('openmw.ui')
    local util = require('openmw.util')
    local white = ui.texture({ path = 'white' })
    -- The page's palette (#omw-downed / #omw-revive): parchment ink, gold, muted gold.
    local C = {
        title = util.color.rgb(0.87, 0.79, 0.62), ink = util.color.rgb(0.95, 0.93, 0.87),
        gold = util.color.rgb(0.87, 0.79, 0.62), muted = util.color.rgb(0.79, 0.65, 0.38), key = util.color.rgb(0.79, 0.65, 0.38),
        bleed = util.color.rgb(0.95, 0.93, 0.87), hold = util.color.rgb(0.87, 0.79, 0.62), giveup = util.color.rgb(0.79, 0.65, 0.38),
        track = util.color.rgb(0, 0, 0), panel = util.color.rgb(0.055, 0.043, 0.031),
    }
    local SIZE = M.SIZE
    local el = nil
    local function image(x, y, w, h, color, alpha)
        return { type = ui.TYPE.Image, props = { resource = white, color = color, alpha = alpha or 1,
            position = util.vector2(x, y), size = util.vector2(w, h) } }
    end
    local function build(lay)
        local content = { image(0, 0, lay.w, lay.h, C.panel, lay.at == 'down' and 0.78 or 0.45) }
        for _, q in ipairs(lay.prims) do
            if q.kind == 'bar' then
                content[#content + 1] = image(q.x, q.y, q.w, q.h, C.track, 0.6)
                if q.frac > 0 then content[#content + 1] = image(q.x, q.y, math.max(1, math.floor(q.w * q.frac + 0.5)), q.h, C[q.style], 1) end
            else
                content[#content + 1] = { type = ui.TYPE.Text, props = { text = q.text, position = util.vector2(q.x, q.y),
                    anchor = util.vector2(0.5, 0), textSize = SIZE[q.style] or 16, textColor = C[q.style] or C.ink,
                    textShadow = true, textShadowColor = util.color.rgb(0, 0, 0) } }
            end
        end
        return { layer = 'HUD', type = ui.TYPE.Widget,
            props = { relativePosition = util.vector2(0.5, lay.at == 'down' and M.Y_DOWN or M.Y_PROMPT), anchor = util.vector2(0.5, 0),
                size = util.vector2(lay.w, lay.h), visible = true },
            content = ui.content(content) }
    end
    return {
        render = function(lay)
            local layout = build(lay)
            if el then el.layout = layout; el:update() else el = ui.create(layout) end
        end,
        hide = function()
            if el then el.layout.props.visible = false; el:update() end
        end,
        destroy = function()
            if el then el:destroy(); el = nil end
        end,
    }
end

return M
