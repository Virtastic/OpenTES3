-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
-- OT3-296: on-screen touch controls, the Lua half. The page (play/index.html, OT3-296 TOUCH
-- block) sends 'touch:<op>[:args]' through the page->Lua command bridge; player.lua hands each
-- one to T.command and calls T.tick once per frame, AFTER the builtin playercontrols script
-- (mp.omwscripts is attached after the builtins), so a value written here is what the engine
-- and movementTick (the input sent to the server) see this frame.
--
-- NO POWER THE KEYBOARD DOES NOT GIVE. Everything ends in the same places the keys end:
--   * self.controls.movement/sideMovement/run/sneak/use/yawChange/pitchChange, the fields
--     playercontrols writes from WASD/mouse (clamped to the ranges the keys produce);
--   * input.activateTrigger for Jump, ToggleWeapon, ToggleSpell, Inventory, Journal, which
--     runs the builtin handlers with every check the key press runs (movement/combat/UI
--     allowed, control switches, werewolf, chargen).
-- Activate and the game menu: the Activate trigger is Lua-only (the engine's activation runs
-- from its own action, actionmanager.cpp executeAction A_Activate), so 'touch:activate' and
-- 'touch:menu' go through deps.executeAction (mp.executeAction, OT3-505), the same entry
-- point as the keys whatever they are bound to. On an engine without that binding the page
-- presses Space / Escape instead (see the page block; it reads the 'touchActions' mirror).
-- OT3-995: a script's message box (MessageBox "..." "Ok") is answered by 'touch:msgbox:<i>' (the
-- page's answer buttons, one per button of the box, from the 'msgBox' mirror player.lua writes
-- with M.msgBoxView), through deps.answerMessageBox (mp.answerMessageBox): Back cannot close
-- such a box (InteractiveMessageBox::exit is false) and its own buttons are MyGUI on the canvas.
-- Nothing is written while a menu is open, while the game says controls are off, or while
-- the player is downed, and a stick that stops being refreshed lets go by itself.

local M = {}

M.STICK_TTL = 1.0      -- s without a 'touch:m' refresh and the stick lets go (page refreshes 4/s)
M.LOOK_RAD_PER_PX = 0.005
M.LOOK_MAX_STEP = 0.6  -- rad per frame at most, either axis (a flick, not a teleport)
M.LOOK_MAX_PX = 2000   -- per command; anything bigger is junk

local TRIGGERS = { jump = 'Jump', weapon = 'ToggleWeapon', spell = 'ToggleSpell',
    inv = 'Inventory', journal = 'Journal' }
M.TRIGGERS = TRIGGERS

M.MSGBOX_MAX_BUTTONS = 12  -- a script box with more is not a box a page row can hold anyway
M.MSGBOX_MAX_TEXT = 600
M.MSGBOX_MAX_LABEL = 80

-- OT3-995: mp.messageBox()'s answer ({ text =, buttons = {...} } or nil) as the page mirror's
-- table { t = text, b = { caption, ... } }, or nil when no box is up (or it has no buttons).
-- Captions keep the box's order (GetButtonPressed's numbering: the page sends that index back).
function M.msgBoxView(box)
    if type(box) ~= 'table' or type(box.buttons) ~= 'table' then return nil end
    local b = {}
    for i = 1, M.MSGBOX_MAX_BUTTONS do
        local c = box.buttons[i]
        if c == nil then break end
        c = tostring(c)
        if #c > M.MSGBOX_MAX_LABEL then c = c:sub(1, M.MSGBOX_MAX_LABEL) end
        b[i] = c
    end
    if #b == 0 then return nil end
    local t = type(box.text) == 'string' and box.text or ''
    if #t > M.MSGBOX_MAX_TEXT then t = t:sub(1, M.MSGBOX_MAX_TEXT) end
    return { t = t, b = b }
end

local function clamp(v, lo, hi) if v < lo then return lo elseif v > hi then return hi end return v end
local function num(s)
    local v = tonumber(s)
    if v == nil or v ~= v or v == math.huge or v == -math.huge then return nil end
    return v
end

-- deps: now() -> seconds; activateTrigger(key); executeAction('activate'|'menu') -> bool, or nil
-- on an engine without mp.executeAction; answerMessageBox(index0) -> bool, or nil on an engine
-- without mp.answerMessageBox (OT3-995).
function M.new(deps)
    local T = {
        fwd = 0, side = 0, run = false, stickAt = nil,
        lookX = 0, lookY = 0,
        useHeld = false, usePressed = false, useWritten = false,
        sneak = false, sneakWritten = false,
        pending = {},
        active = false, -- anything written last frame
    }

    function T.reset()
        T.fwd, T.side, T.run, T.stickAt = 0, 0, false, nil
        T.lookX, T.lookY = 0, 0
        T.useHeld, T.usePressed = false, false
        T.pending = {}
    end

    -- arg: everything after 'touch:'. Returns true when understood.
    function T.command(arg)
        if type(arg) ~= 'string' then return false end
        local op, rest = arg:match('^(%a+):?(.*)$')
        if not op then return false end
        if op == 'm' then
            local f, s, r = rest:match('^([^:]+):([^:]+):([01])$')
            f, s = num(f), num(s)
            if not (f and s) then return false end
            T.fwd, T.side, T.run = clamp(f, -1, 1), clamp(s, -1, 1), r == '1'
            T.stickAt = (T.fwd ~= 0 or T.side ~= 0) and deps.now() or nil
            return true
        elseif op == 'l' then
            local x, y = rest:match('^([^:]+):([^:]+)$')
            x, y = num(x), num(y)
            if not (x and y) then return false end
            T.lookX = T.lookX + clamp(x, -M.LOOK_MAX_PX, M.LOOK_MAX_PX)
            T.lookY = T.lookY + clamp(y, -M.LOOK_MAX_PX, M.LOOK_MAX_PX)
            return true
        elseif op == 'use' then
            if rest == '1' then
                if not T.useHeld then T.usePressed = true end
                T.useHeld = true
            elseif rest == '0' then T.useHeld = false
            else return false end
            return true
        elseif op == 'sneak' then
            T.sneak = not T.sneak
            return true
        elseif op == 'off' then
            T.reset(); T.sneak = false
            return true
        elseif op == 'activate' or op == 'menu' then
            -- Not queued behind ctx.allowed: Back must work inside a window, and Activate in
            -- one is the engine's own "confirm" (it presses Return there, as the key does).
            if not deps.executeAction then return false end
            local ok, done = pcall(deps.executeAction, op)
            return ok and done == true
        elseif op == 'msgbox' then
            -- OT3-995: like Back, not behind ctx.allowed: the box IS the open window.
            local i = rest:match('^(%d%d?)$')
            if not i or not deps.answerMessageBox then return false end
            local ok, done = pcall(deps.answerMessageBox, tonumber(i))
            return ok and done == true
        elseif TRIGGERS[op] then
            T.pending[#T.pending + 1] = TRIGGERS[op]
            return true
        end
        return false
    end

    -- OT3-2700: nothing held, nothing waiting and nothing of ours left to undo: T.tick would write
    -- nothing whatever ctx says, so the caller need not gather it (every frame, on every desktop).
    function T.idle()
        return not (T.stickAt or T.useHeld or T.usePressed or T.sneak or T.active
            or T.useWritten or T.lookWritten or T.sneakWritten)
            and T.fwd == 0 and T.side == 0 and T.lookX == 0 and T.lookY == 0 and T.pending[1] == nil
    end

    -- ctx: { allowed = bool (no menu, controls switch on, not downed), stance = 'weapon'|'spell'|'none',
    --        ATTACK_ANY, ATTACK_NONE }. c: self.controls (or a table in tests).
    function T.tick(ctx, c)
        local now = deps.now()
        if T.stickAt and now - T.stickAt > M.STICK_TTL then T.fwd, T.side, T.run, T.stickAt = 0, 0, false, nil end
        if not ctx.allowed then
            -- A menu (or downed) eats what was pending; nothing is held through it.
            T.lookX, T.lookY, T.pending, T.usePressed = 0, 0, {}, false
            T.useHeld = false
            if T.useWritten then c.use = ctx.ATTACK_NONE; T.useWritten = false end
            if T.lookWritten then c.yawChange, c.pitchChange = 0, 0; T.lookWritten = false end
            return
        end
        for _, key in ipairs(T.pending) do pcall(deps.activateTrigger, key) end
        T.pending = {}
        local wrote = false
        local stick = T.fwd ~= 0 or T.side ~= 0
        if stick then
            c.movement, c.sideMovement, c.run = T.fwd, T.side, T.run
            wrote = true
        end
        -- No release write: playercontrols writes the keys' movement every frame before us.
        if T.lookX ~= 0 or T.lookY ~= 0 then
            local m = M.LOOK_MAX_STEP
            c.yawChange = clamp(T.lookX * M.LOOK_RAD_PER_PX, -m, m)
            c.pitchChange = clamp(T.lookY * M.LOOK_RAD_PER_PX, -m, m)
            T.lookX, T.lookY = 0, 0
            T.lookWritten = true
            wrote = true
        elseif T.lookWritten then
            -- The engine keeps a rotation change until something writes it (player.lua faceTick
            -- zeroes its own for the same reason): a stale delta would keep the view spinning.
            c.yawChange, c.pitchChange = 0, 0
            T.lookWritten = false
        end
        if T.sneak then c.sneak = true; T.sneakWritten = true; wrote = true
        elseif T.sneakWritten then c.sneak = false; T.sneakWritten = false end
        -- Use: held swings a weapon (the key held); a spell casts once per press (playercontrols:
        -- "set controls.use for exactly one frame" or it is attempted every frame).
        if ctx.stance == 'weapon' and T.useHeld then
            c.use = ctx.ATTACK_ANY; T.useWritten = true; wrote = true
        elseif ctx.stance == 'spell' and T.usePressed then
            c.use = ctx.ATTACK_ANY; T.useWritten = true; wrote = true
        elseif T.useWritten then
            c.use = ctx.ATTACK_NONE; T.useWritten = false
        end
        T.usePressed = false
        T.active = wrote
    end

    return T
end

return M
