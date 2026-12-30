-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
-- OT3-1076: "YOU HAVE DIED." THE WAIT BEFORE A RESPAWN, ON THE CLIENT.
--
-- The server owns the clock (server/src/core/deathwait.ts): a death that ends in a respawn lies
-- for [rules] respawnDelaySeconds, and the server says how long is left with PlayerDeathWait
-- {leftMs, totalMs} at the death, on every join that resumes it and on each of our 5 s death
-- resends. The respawn itself is the server's PlayerResurrect, as before (MP_DoResurrect).
-- This module shows the wait and holds the body still meanwhile:
--   - the notice is Morrowind's own message box: the game's thick menu border, its menu
--     transparency, its fonts and colours (I.MWUI.templates, scripts/omw/mwui), with the screen
--     dimmed behind it like vanilla's death fade. "You have died." over "Returning in 42...";
--   - no movement, attacks, spells, quick keys, activation, rest, inventory or journal: the
--     engine's own control switches (Controls, Fighting, Magic, Jumping, ViewMode) are off for
--     the wait and restored as they were after it; any game window open at the death (dialogue,
--     inventory, barter, a container) is closed, and one opened during the wait closes again.
--     The page's chat hold (an Interface mode with no windows, player.lua pageHold) and the
--     system menus stay usable: chat works while dead.
-- Everything that touches the engine is injected (`env`); the rest is plain Lua and executed by
-- wasm-build/lua-tests/run.lua.
local M = {}

M.RATE = 0.2 -- the notice is redrawn at most this often, and only when its text changes
M.FADE_S = 1.5 -- the dim fades in over this long (vanilla's death fade)
M.DIM = 0.55 -- how dark the screen gets behind the box
M.W, M.H = 360, 96 -- the box, in UI units
-- The death camera's pitch (radians, > 0 looks down; openmw.camera's convention), set once when
-- the wait's Preview camera is up (player.lua downedCamera): the body lying on the ground is in
-- the frame, not below it.
M.CAM_PITCH = 0.55
-- Game windows a dead body may keep open: none. These are the system ones (the Escape menu, its
-- options, a loading screen) and the page's own chat hold (Interface with no windows).
M.KEEP = { MainMenu = true, SettingsMenu = true, Loading = true, LoadingWallpaper = true }
-- The switches held off for the wait, in the order they are restored.
M.SWITCHES = { 'Controls', 'Fighting', 'Magic', 'Jumping', 'ViewMode' }

--- May `mode` stay open while we wait? pageHold: the page's chat holds the Interface mode.
function M.modeAllowed(mode, pageHold)
    if mode == nil then return true end
    if M.KEEP[mode] then return true end
    return mode == 'Interface' and pageHold == true
end

--- Whole seconds left of a wait that ends at `untilT` (realtime), at `now`. Never below 0.
function M.secondsLeft(untilT, now)
    local s = (tonumber(untilT) or 0) - (tonumber(now) or 0)
    if s <= 0 then return 0 end
    return math.ceil(s - 1e-9)
end

--- The notice: { title, line, secs, dim } (dim: 0..M.DIM, the fade so far).
function M.view(untilT, now, startedT, T)
    local secs = M.secondsLeft(untilT, now)
    local f = M.FADE_S > 0 and math.min(1, math.max(0, ((tonumber(now) or 0) - (tonumber(startedT) or 0)) / M.FADE_S)) or 1
    return {
        title = T('cl.death.title'),
        line = secs > 0 and T('cl.death.returning', { s = secs }) or T('cl.death.returning_now'),
        secs = secs,
        dim = math.floor(f * M.DIM * 20 + 0.5) / 20, -- in steps of 0.05: a redraw per step, not per frame
    }
end

function M.sig(v)
    if not v then return '' end
    return table.concat({ v.title, v.line, tostring(v.dim) }, '|')
end

-- Finding 2261: NOBODY GETS UP WITH THE THING THAT KILLED THEM IN THEIR HAND. Keening and Sunder take 50 to 125 health a second
-- from whoever holds one without Wraithguard (ouch_keening, ouch_sunder). The original ends there and an earlier save has it
-- out of the hand. Here the respawn stood the player up with it, and they died again a second or two later, at every respawn.
M.DEADLY = { keening = true, sunder = true }
M.GUARDS = { wraithguard = true, wraithguard_jury_rig = true }
--- Is the weapon in hand one that kills its bearer, with no Wraithguard on? (record ids, nil = nothing there)
--- Vivec's Wraithguard is a right gauntlet, Yagrum's a left one: both hands are asked.
function M.deadlyInHand(weaponId, leftId, rightId)
    return M.DEADLY[string.lower(tostring(weaponId or ''))] == true
        and M.GUARDS[string.lower(tostring(leftId or ''))] ~= true
        and M.GUARDS[string.lower(tostring(rightId or ''))] ~= true
end

-- Finding 2806: THE SAME FOR WHAT THEY WEAR. The Whitewalker burns its wearer with frost for as long as it is on, the Mantle of Woe
-- wherever the sun is; Light of Day and the Darksun Shield take 5 to 7 health a second from a vampire (their own scripts). A respawn
-- clears spells and poison, never what a worn thing does: they died again at every respawn until they thought of the inventory.
M.HARM = { firedamage = true, frostdamage = true, shockdamage = true, poison = true, damagehealth = true, sundamage = true }
M.HARM_VAMPIRE = { lightofdayscript = true, darksunscript = true }
--- The slots of `worn` (slot -> thing) to take off. recordOf(thing) -> its record; enchantOf(id) -> the enchantment;
--- constant: the enchantment type that works while worn.
function M.harmfulWorn(worn, recordOf, enchantOf, constant, vampire)
    local out = {}
    for slot, thing in pairs(worn) do
        local rec = recordOf(thing)
        local ench = rec and rec.enchant and rec.enchant ~= '' and enchantOf(rec.enchant) or nil
        local bad = vampire and rec and M.HARM_VAMPIRE[string.lower(tostring(rec.mwscript or ''))] == true
        if ench and ench.type == constant then
            for _, e in pairs(ench.effects or {}) do bad = bad or M.HARM[string.lower(tostring(e.id))] == true end
        end
        if bad then out[#out + 1] = slot end
    end
    return out
end

-- env = { now(), text(code, args), render(view), hide(),
--         getSwitch(name) -> bool|nil, setSwitch(name, on), closeMode(mode), mirror(state)?,
--         layDown()? (a resumed wait: the body, if standing, dies again) }
function M.new(env)
    local S = { waiting = false, untilT = 0, totalS = 0, startedT = 0, acc = M.RATE, drawnSig = nil, held = nil }
    local function now() return env.now and env.now() or 0 end

    -- The engine's switches off for the wait. What each was is kept, and given back at the end
    -- (a switch only chargen turns off stays off), but for Controls: see unlock. Re-asserted every tick: an mwscript
    -- EnablePlayerControls during the wait does not hand the body back.
    local function lock()
        if not S.held then
            S.held = {}
            for _, k in ipairs(M.SWITCHES) do
                local was = env.getSwitch and env.getSwitch(k)
                S.held[k] = was ~= false -- unknown reads as on
            end
        end
        for _, k in ipairs(M.SWITCHES) do
            if not env.getSwitch or env.getSwitch(k) ~= false then env.setSwitch(k, false) end
        end
    end
    local function unlock()
        if not S.held then return end
        -- Finding 695: Controls always come back on. A quest script that had them off at the death
        -- (Hircine's ring turning them, a werewolf's change, Almalexia's speech) let go during the
        -- wait, where lock() overrode it, or its room is no longer loaded: put back "off", nobody
        -- turned them on again and the respawned player stood frozen until a reload. Vanilla never
        -- meets this: a death ends the game.
        for _, k in ipairs(M.SWITCHES) do env.setSwitch(k, k == 'Controls' or S.held[k] ~= false) end
        S.held = nil
    end
    local function mirror()
        if env.mirror then
            env.mirror({ waiting = S.waiting, left = S.waiting and M.secondsLeft(S.untilT, now()) or 0, total = S.totalS,
                locked = S.held ~= nil })
        end
    end

    function S.isWaiting() return S.waiting end
    function S.secondsLeft() return S.waiting and M.secondsLeft(S.untilT, now()) or 0 end

    --- PlayerDeathWait {leftMs, totalMs}: the server's clock. A repeat (the 5 s resend's answer,
    --- a rejoin) moves the end to the server's word; the fade only starts once.
    function S.onWait(data)
        if type(data) ~= 'table' then return end
        local left = tonumber(data.leftMs)
        if not left then return end
        local t = now()
        -- A wait this session took over from the record (a relog, a reload: the server's first
        -- word, `resume`): the join restored the stored corpse standing at a sliver of health
        -- (identity.lua NEVER RESTORE A CORPSE), so the minute showed "You have died." over a
        -- body on its feet (s1300's relog frame). It lies down again. Its death edge is no new
        -- death: the server answers it as the wait's resend (deathwait.ts onDeathReport).
        if data.resume == true and not S.waiting and env.layDown then env.layDown() end
        if not S.waiting then S.startedT = t end
        S.waiting = true
        S.untilT = t + math.max(0, left) / 1000
        S.totalS = math.max(0, (tonumber(data.totalMs) or left) / 1000)
        S.acc = M.RATE
        lock()
        mirror()
    end

    --- Up again (MP_DoResurrect: the respawn, or a party heal): the notice closes, the body is ours.
    function S.onResurrect()
        if not S.waiting and not S.held and S.drawnSig == nil then return end
        S.waiting = false
        unlock()
        if S.drawnSig ~= nil then env.hide(); S.drawnSig = nil end
        mirror()
    end

    --- The session ended (MP_SessionReset): nothing of the wait is ours any more. The next join's
    --- PlayerDeathWait brings it back with the time left.
    S.reset = S.onResurrect

    --- Every frame. ctx = { mode = the UI mode or nil, pageHold = bool }.
    --- -> the view drawn this tick (nil when nothing was drawn)
    function S.update(dt, ctx)
        if not S.waiting then return nil end
        ctx = ctx or {}
        lock()
        if not M.modeAllowed(ctx.mode, ctx.pageHold) and env.closeMode then env.closeMode(ctx.mode) end
        S.acc = S.acc + (dt or 0)
        if S.acc < M.RATE then return nil end
        S.acc = 0
        local v = M.view(S.untilT, now(), S.startedT, env.text)
        local sig = M.sig(v)
        if sig ~= S.drawnSig then
            env.render(v)
            S.drawnSig = sig
            mirror()
            return v
        end
        return nil
    end

    function S.destroy() if env.destroy then env.destroy() end end
    return S
end

-- The real engine environment: Morrowind's message box, built lazily so the module loads (and
-- is testable) without it. One element on the HUD layer: the dim over the whole screen, the box
-- in its middle with the game's thick border (boxTransparentThick: the menu transparency setting,
-- as every vanilla message box), the header in the header colour and the line in the normal one.
function M.engineEnv()
    local okMp, mpapi = pcall(require, 'openmw.mp')
    if okMp and mpapi and mpapi.isSystem and mpapi.isSystem() then error('deathwait: no UI on the sim peer') end
    local ui = require('openmw.ui')
    local util = require('openmw.util')
    local I = require('openmw.interfaces')
    local white = ui.texture({ path = 'white' })
    local T = I.MWUI and I.MWUI.templates or nil
    local el = nil
    local function text(s, header)
        local tpl = T and (header and T.textHeader or T.textNormal) or nil
        return { template = tpl, type = ui.TYPE.Text,
            props = { text = s, anchor = util.vector2(0.5, 0.5),
                relativePosition = util.vector2(0.5, header and 0.32 or 0.7),
                textShadow = true, textShadowColor = util.color.rgb(0, 0, 0),
                textColor = (not tpl) and (header and util.color.rgb(0.87, 0.79, 0.62) or util.color.rgb(0.79, 0.65, 0.38)) or nil } }
    end
    local function build(v)
        local inner = { type = ui.TYPE.Widget, props = { size = util.vector2(M.W, M.H) },
            content = ui.content({ text(v.title, true), text(v.line, false) }) }
        local box
        if T and T.boxTransparentThick then
            box = { template = T.boxTransparentThick, props = { relativePosition = util.vector2(0.5, 0.42), anchor = util.vector2(0.5, 0.5) },
                content = ui.content({ inner }) }
        else -- no MWUI: the same box drawn plainly
            box = { type = ui.TYPE.Widget, props = { relativePosition = util.vector2(0.5, 0.42), anchor = util.vector2(0.5, 0.5),
                size = util.vector2(M.W, M.H) }, content = ui.content({
                    { type = ui.TYPE.Image, props = { resource = white, color = util.color.rgb(0, 0, 0), alpha = 0.75, relativeSize = util.vector2(1, 1) } },
                    inner }) }
        end
        return { layer = 'HUD', type = ui.TYPE.Widget,
            props = { relativeSize = util.vector2(1, 1), visible = true },
            content = ui.content({
                { type = ui.TYPE.Image, props = { resource = white, color = util.color.rgb(0, 0, 0), alpha = v.dim or 0, relativeSize = util.vector2(1, 1) } },
                box,
            }) }
    end
    return {
        render = function(v)
            local layout = build(v)
            if el then el.layout = layout; el:update() else el = ui.create(layout) end
        end,
        hide = function()
            if el then el:destroy(); el = nil end
        end,
        destroy = function()
            if el then el:destroy(); el = nil end
        end,
    }
end

return M
