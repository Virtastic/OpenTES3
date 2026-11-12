-- OT3-99: nameplates over other players: "Name" and, under it, their highest faction rank title.
--
-- The global script (global.lua, MP_PlayerTitles + the puppet registry) hands the player script
-- a list of {obj = puppet GameObject, name, title}; this module projects each body's head to the
-- screen with camera.worldToViewportVector and moves a pooled text element there. Cost control
-- (the ticket's "no measurable frame-time cost with 20 players in view"): at most MAX_PLATES
-- plates, the nearest ones, refreshed at RATE Hz, elements pooled and only re-laid out when the
-- on-screen position moved, none at all when the toggle is off (the page persists the toggle
-- and sends it as the `plates:on|off` command).
--
-- Everything that touches the engine is injected (`env`), so the selection, the label text and
-- the pooling are executed by wasm-build/lua-tests/run.lua.
local M = {}

M.MAX_PLATES = 20
M.MAX_DIST = 3500 -- game units (~50 m); beyond it a name is unreadable anyway
M.RATE = 0.1
M.HEAD_Z = 120 -- above the body's origin (feet) to above the head
M.BODY_Z = 60 -- OT3-294: over a body lying on the floor

-- OT3-294: `status` ("Downed") replaces the title line while it applies.
function M.label(name, title, status)
    name = tostring(name or '?')
    if status and status ~= '' then return name .. '\n' .. tostring(status) end
    if title and title ~= '' then return name .. '\n' .. tostring(title) end
    return name
end

-- OT3-294: THE MARKER OVER A DOWNED BODY, drawn here as part of that player's plate (one
-- system, one element per body; it used to be an HTML overlay fed projected numbers at 10 Hz).
-- Text, not a ring: this toolkit's Text widget anchors to the world natively, and a ring would
-- need a custom image per step. A glyph line, a seconds countdown and a ten-step bar:
--   "+ DOWN 23 s" / "[######----]"           bleeding
--   "+ BEING REVIVED by Bob" / "[######----] paused"   someone holds them (bleed frozen)
--   "!! HELP !!" first line, pulsing, for HELP_S after a DownedHelp ping
-- Colours: parchment for a plain plate/down, gold for held or help (never red vs green).
M.BAR = 10
M.HELP_S = 6
M.STYLE = { plate = 'plate', down = 'down', held = 'held', help = 'help' }

-- m = {bleedMs (as of `at`), total, paused, by, at, helpAt}; now in seconds. -> text, style
function M.markerText(m, now)
    local left = m.bleedMs or 0
    if not m.paused then left = left - math.floor(((now or 0) - (m.at or now or 0)) * 1000) end
    left = math.max(0, left)
    local total = (m.total and m.total > 0) and math.max(m.total, left) or math.max(left, 1)
    local n = math.max(0, math.min(M.BAR, math.ceil(left / total * M.BAR)))
    local bar = '[' .. string.rep('#', n) .. string.rep('-', M.BAR - n) .. ']'
    local secs = math.ceil(left / 1000)
    local help = m.helpAt and (now - m.helpAt) < M.HELP_S
    local lines = {}
    if help then
        -- the pulse: the first line swaps every half second (no colour-only cue)
        lines[#lines + 1] = (math.floor((now - m.helpAt) * 2) % 2 == 0) and '!! HELP !!' or 'HELP'
    end
    if m.paused then
        lines[#lines + 1] = '+ BEING REVIVED' .. ((m.by and m.by ~= '') and (' by ' .. m.by) or '')
        lines[#lines + 1] = bar .. ' paused'
    else
        lines[#lines + 1] = '+ DOWN ' .. secs .. ' s'
        lines[#lines + 1] = bar
    end
    return table.concat(lines, '\n'), (help or m.paused) and (help and M.STYLE.help or M.STYLE.held) or M.STYLE.down
end

-- plates: array of {id, name, title, pos = {x,y,z}}; cam = {x,y,z}. Nearest MAX_PLATES within MAX_DIST.
function M.select(plates, cam, maxN, maxDist)
    maxN, maxDist = maxN or M.MAX_PLATES, maxDist or M.MAX_DIST
    local out = {}
    for _, p in ipairs(plates or {}) do
        local dx, dy, dz = p.pos.x - cam.x, p.pos.y - cam.y, p.pos.z - cam.z
        local d = math.sqrt(dx * dx + dy * dy + dz * dz)
        if d <= maxDist then out[#out + 1] = { plate = p, dist = d } end
    end
    table.sort(out, function(a, b) return a.dist < b.dist end)
    local sel = {}
    for i = 1, math.min(maxN, #out) do sel[i] = out[i].plate end
    return sel
end

-- env = { cameraPos() -> {x,y,z}, project(x,y,z) -> sx, sy | nil (behind the camera),
--         create() -> element{show(text,x,y), hide(), destroy()}, posOf(obj) -> {x,y,z} | nil }
function M.new(env)
    local self = { enabled = true, list = {}, pool = {}, acc = 0, status = {}, markers = {} }
    local function now() return env.now and env.now() or 0 end

    -- OT3-294: id -> status line (downed players), set by player.lua.
    function self.setStatus(map) self.status = map or {} end

    -- OT3-294: the downed players (downed.lua snapshot().others, published on change). Each
    -- keeps its server position for a body we do not puppet; the countdown runs from `at`.
    function self.setMarkers(others, by)
        local t = now()
        local m = {}
        for _, o in ipairs(others or {}) do
            if type(o.id) == 'number' and o.cellKey ~= nil then
                m[o.id] = { name = o.name, bleedMs = o.bleedMs, total = o.bleedTotalMs, paused = o.paused == true,
                    by = o.held and o.held.by or nil, at = t,
                    helpAt = o.helpAgoMs and (t - o.helpAgoMs / 1000) or nil,
                    x = o.x, y = o.y, z = o.z }
            end
        end
        self.markers = m
        self.acc = M.RATE -- redraw on the next update
    end

    function self.setEnabled(on)
        self.enabled = on == true
        if not self.enabled then self.hideAll() end
    end

    function self.setPlates(list) self.list = list or {} end

    function self.hideAll()
        for _, e in ipairs(self.pool) do e.hide() end
    end

    -- Plates off (the page toggle) still draws the downed markers: they are not decoration.
    function self.update(dt)
        if not self.enabled and next(self.markers) == nil then return 0 end
        self.acc = self.acc + (dt or 0)
        if self.acc < M.RATE then return 0 end
        self.acc = 0
        local cam = env.cameraPos()
        if not cam then self.hideAll(); return 0 end
        local t = now()
        local live, seen = {}, {}
        for _, p in ipairs(self.list) do
            local pos = env.posOf(p.obj)
            local mk = self.markers[p.id]
            if pos and (self.enabled or mk) then
                seen[p.id] = true
                -- A body lying down: the marker sits lower than a standing head.
                live[#live + 1] = { id = p.id, name = p.name, title = p.title, status = self.status[p.id], marker = mk,
                    pos = { x = pos.x, y = pos.y, z = pos.z + (mk and M.BODY_Z or M.HEAD_Z) } }
            end
        end
        -- A downed player whose body we do not puppet (out of the plate list): where the server says they fell.
        for id, mk in pairs(self.markers) do
            if not seen[id] and mk.x then
                live[#live + 1] = { id = id, name = mk.name, marker = mk, pos = { x = mk.x, y = mk.y, z = (mk.z or 0) + M.BODY_Z } }
            end
        end
        local sel = M.select(live, cam)
        local shown = 0
        for i, p in ipairs(sel) do
            local sx, sy = env.project(p.pos.x, p.pos.y, p.pos.z)
            local e = self.pool[i]
            if not e then e = env.create(); self.pool[i] = e end
            if sx then
                if p.marker then
                    local txt, style = M.markerText(p.marker, t)
                    e.show(tostring(p.name or p.marker.name or 'Someone') .. '\n' .. txt, sx, sy, style)
                else
                    e.show(M.label(p.name, p.title, p.status), sx, sy, M.STYLE.plate)
                end
                shown = shown + 1
            else e.hide() end
        end
        for i = #sel + 1, #self.pool do self.pool[i].hide() end
        return shown
    end

    function self.destroy()
        for _, e in ipairs(self.pool) do e.destroy() end
        self.pool = {}
    end

    return self
end

-- The real engine environment, built lazily so the module loads (and is testable) without it.
function M.engineEnv()
    -- OT3-278: the headless sim peer builds no UI at all (both callers in player.lua already
    -- check mp.isSystem(); this is the backstop for any new one). Callers pcall this.
    local okMp, mpapi = pcall(require, 'openmw.mp')
    if okMp and mpapi and mpapi.isSystem and mpapi.isSystem() then error('nameplates: no UI on the sim peer') end
    local ui = require('openmw.ui')
    local util = require('openmw.util')
    local camera = require('openmw.camera')
    local okCore, core = pcall(require, 'openmw.core')
    -- UI SCALE. worldToViewportVector answers in screen pixels; HUD positions are in UI units,
    -- which the engine's GUI scale stretches. pixels / (screen px per UI unit) = UI units.
    local function uiScale()
        local okS, scr = pcall(ui.screenSize)
        local okL, sz = pcall(function() return ui.layers[ui.layers.indexOf('HUD')].size end)
        if okS and okL and scr and sz and sz.x and sz.x > 0 and scr.x > 0 then return scr.x / sz.x, scr.y / sz.y end
        return 1, 1
    end
    local COLORS = {
        plate = util.color.rgb(0.95, 0.88, 0.7), down = util.color.rgb(0.96, 0.93, 0.85),
        held = util.color.rgb(0.91, 0.78, 0.42), help = util.color.rgb(0.91, 0.78, 0.42),
    }
    return {
        now = function() return okCore and core.getRealTime() or 0 end,
        cameraPos = function()
            local ok, p = pcall(camera.getPosition)
            return ok and p or nil
        end,
        posOf = function(obj)
            local ok, p = pcall(function() if obj:isValid() then return obj.position end end)
            return ok and p or nil
        end,
        project = function(x, y, z)
            local ok, v = pcall(camera.worldToViewportVector, util.vector3(x, y, z))
            if not ok or not v or v.z <= 0 then return nil end
            local kx, ky = uiScale()
            return v.x / kx, v.y / ky
        end,
        create = function()
            local el = ui.create({
                layer = 'HUD',
                type = ui.TYPE.Text,
                props = { text = '', visible = false, textSize = 16, textColor = util.color.rgb(0.95, 0.88, 0.7),
                    textShadow = true, textShadowColor = util.color.rgb(0, 0, 0), multiline = true,
                    relativePosition = util.vector2(0, 0), anchor = util.vector2(0.5, 1) },
            })
            return {
                show = function(text, x, y, style)
                    el.layout.props.text = text
                    el.layout.props.textColor = COLORS[style or 'plate'] or COLORS.plate
                    el.layout.props.position = util.vector2(x, y)
                    el.layout.props.visible = true
                    el:update()
                end,
                hide = function()
                    if el.layout.props.visible then el.layout.props.visible = false; el:update() end
                end,
                destroy = function() el:destroy() end,
            }
        end,
    }
end

return M
