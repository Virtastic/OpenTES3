-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-294: DOWNED, NOT DEAD -- the client half (PROTOCOL.md "Downed and hold-to-revive").
-- The server owns every timer, the range check and completion (server/src/core/downed.ts);
-- this module only keeps what the server last said, animates nothing itself (the page does,
-- from the numbers in the snapshot) and turns the player's input into intent:
--   ReviveStart {id} / ReviveCancel {} / DownedGiveUp {} / DownedHelp {}.
--
-- One instance lives in player.lua. It holds three things:
--   self    -- the LOCAL player's down (bleed-out, who is reviving us, the reason a hold ended)
--   others  -- every other downed player the server told us about (marker, prompt, party frame)
--   revive  -- the hold WE are doing on someone (pending until the server's ReviveState says
--              it started; the ring runs from that moment, not from the key press)
-- Nothing happens without the session flag (`flags.downed`): global.lua forwards the events
-- only when it is present and stamps it on each one (data.flag), and every entry point here
-- checks it, so a world with `[rules] downed = false` behaves exactly as before.
--
-- Pure: every engine touch (clock, wire, sound, page) is injected, so wasm-build/lua-tests/run.lua
-- executes the state machine directly.
local shared = require('scripts.mp.shared') -- finding 104: cellsVisible
local l10n = require('scripts.mp.l10n') -- OT3-721: the *_TEXT tables hold message codes
local M = {}

M.HELP_BURST = 2      -- = server HELP_BURST (core/downed.ts)
M.HELP_EVERY = 5      -- seconds per token, = HELP_EVERY_MS
M.RANGE_SLACK = 24    -- units past flags.downed.range before WE let go (the server re-checks anyway)
M.FACING_COS = 0.77   -- ~40 degrees either side of where the camera looks
M.MSG_SECONDS = 4

-- Why a hold on US ended, in plain words (ReviveState without byId).
M.CANCEL_TEXT = {
    released = 'cl.downed.cancel.released',
    too_far = 'cl.downed.cancel.too_far',
    reviver_down = 'cl.downed.cancel.reviver_down',
    reviver_moved_cell = 'cl.downed.cancel.reviver_moved_cell',
    reviver_left = 'cl.downed.cancel.reviver_left',
    busy = 'cl.downed.cancel.busy',
    replaced = 'cl.downed.cancel.replaced',
}
-- Why OUR ReviveStart was refused (ReviveResult).
M.REFUSE_TEXT = {
    too_far = 'cl.downed.refuse.too_far',
    busy = 'cl.downed.refuse.busy',
    already = 'cl.downed.refuse.already',
    not_downed = 'cl.downed.refuse.not_downed',
    not_allowed = 'cl.downed.refuse.not_allowed',
    self = 'cl.downed.refuse.self',
    not_facing = 'cl.downed.refuse.not_facing',
    cooldown = 'cl.downed.refuse.cooldown', -- OT3-322
}
M.END_TEXT = {
    bleedout = 'cl.downed.end.bleedout',
    giveup = 'cl.downed.end.giveup',
    wipe = 'cl.downed.end.wipe',
}
-- Why WE let go (tick causes): only the ones worth saying.
-- Why the page's Hold-to-revive button let go (S.pageRelease); anything else reads 'released'.
M.PAGE_CAUSES = { released = true, left = true, pointercancel = true, hidden = true, blur = true }
M.LETGO_TEXT = {
    too_far = 'cl.downed.letgo.too_far',
    menu = 'cl.downed.letgo.menu',
    combat = 'cl.downed.letgo.combat',
    knocked = 'cl.downed.letgo.knocked',
    down = nil,
}

local function num(v, d)
    v = tonumber(v)
    if v == nil or v ~= v then return d end
    return v
end

-- OT3-721: a message code and the name its {name} takes -> {code, args}; nil code -> nil.
local function fmt(code, name)
    if not code then return nil end
    return { code = code, args = { name = name } }
end

-- deps = { now() -> seconds, send(name, body), sound(kind), publish(snapshotTable) }
function M.new(deps)
    local S = {
        flag = nil, me = nil,
        self = nil,          -- { bleedMs, at, downs, held = {byId, holdMs, at} | nil }
        others = {},         -- id -> { id, bleedMs, at, cellKey, x, y, z, held = {byId, holdMs, at}, helpAt }
        revive = nil,        -- { id, state = 'pending'|'holding', holdMs, at, pressedAt }
        protectUntil = 0,
        help = { tokens = M.HELP_BURST, at = nil },
        names = {},          -- id -> the body's name (player.lua, from the puppets)
        evNames = {},        -- id -> the name the server put on an event (wins: out of view too)
        mode = 'hold',
        prompt = nil,
        msg = nil, msgSeq = 0,
        ping = nil, pingSeq = 0,
        dirty = false, -- nothing is mirrored to the page until the feature speaks
    }

    local function now() return deps.now() end
    -- The server's name on the event, then the body's, then "Someone".
    local function nameOf(id)
        local n = S.evNames[id]
        if type(n) == 'string' and n ~= '' then return n end
        n = S.names[id]
        if n and n ~= '' then return n end
        return l10n.text('cl.who.someone')
    end
    -- OT3-721: `m` is a message code, or {code, args}; the text is rendered in the player's
    -- language, and the code rides along for the page.
    local function say(m, args)
        if not m or m == '' then return end
        if type(m) == 'string' then m = { code = m, args = args } end
        S.msgSeq = S.msgSeq + 1
        S.msg = { seq = S.msgSeq, text = l10n.text(m.code, m.args), code = m.code, args = m.args, at = now() }
        S.dirty = true
    end
    local function sound(kind) if deps.sound then pcall(deps.sound, kind) end end
    local function send(name, body) deps.send(name, body or {}) end
    local function isMe(id) return S.me ~= nil and id == S.me end
    local function on() return S.flag ~= nil end

    -- Every forwarded event carries the session flag and our own id (global.lua).
    local function take(d)
        if type(d) ~= 'table' then return false end
        if type(d.flag) == 'table' then S.flag = d.flag elseif d.flag == nil then return false end
        if type(d.me) == 'number' then S.me = d.me end
        if type(d.id) == 'number' and type(d.name) == 'string' and d.name ~= '' then S.evNames[d.id] = d.name end
        if type(d.byId) == 'number' and type(d.byName) == 'string' and d.byName ~= '' then S.evNames[d.byId] = d.byName end
        return type(d.id) == 'number'
    end

    -- cause: why WE let go (cancelCause, 'toggle', 'replaced'); it rides on ReviveCancel so the
    -- server log says it (OT3-278: s204's cancel came 1 ms after the start and read 'released').
    local function stopRevive(sendCancel, cause)
        if not S.revive then return end
        if sendCancel then send('ReviveCancel', { cause = cause }) end
        if sendCancel and S.mode == 'toggle' then S.toggleCancelAt = now() end
        if S.revive.state == 'holding' then sound('loop_stop') end
        S.revive = nil
        S.dirty = true
    end

    function S.setNames(map)
        for id, n in pairs(map or {}) do S.names[id] = n end
    end
    function S.setMode(mode)
        S.mode = (mode == 'toggle') and 'toggle' or 'hold'
        S.dirty = true
    end
    function S.isOn() return on() end
    function S.isDowned() return S.self ~= nil end
    function S.reviving() return S.revive ~= nil end

    -- A new session: nothing the old one said is true any more; the server re-syncs on join.
    function S.reset()
        S.flag, S.self, S.others, S.revive, S.prompt = nil, nil, {}, nil, nil
        S.evNames = {}
        S.protectUntil = 0
        S.pageHeld, S.pageCause = false, nil
        S.dirty = true
    end

    -- PlayerDowned {id, name, bleedMs, bleedTotalMs, downs, cellKey, x, y, z, resumed?} (bleedMs =
    -- remaining NOW; bleedTotalMs = this down's full bleed, the ring's fixed size; resumed = the
    -- same down taken up after our connection dropped: the session reset cleared it, this brings
    -- the overlay, ring and camera back with the time away already gone -- no second 'down' sting)
    function S.onDowned(d)
        if not take(d) then return end
        local bleed = math.max(0, num(d.bleedMs, 0))
        local total = tonumber(d.bleedTotalMs)
        total = (total and total > 0) and math.max(total, bleed) or nil
        if isMe(d.id) then
            local fresh = S.self == nil
            S.self = { bleedMs = bleed, total = total, at = now(), downs = num(d.downs, 1), held = nil }
            S.protectUntil = 0
            stopRevive(false) -- going down ends our own hold (the server cancels it too)
            if fresh and d.resumed == true then say('cl.downed.still_down')
            elseif fresh then sound('down') end
        else
            local o = S.others[d.id] or {}
            o.id, o.bleedMs, o.at = d.id, bleed, now()
            o.total = total or o.total
            o.cellKey, o.x, o.y, o.z = d.cellKey, num(d.x, 0), num(d.y, 0), num(d.z, 0)
            o.held = nil
            if not S.others[d.id] then sound('other_down') end
            S.others[d.id] = o
        end
        S.dirty = true
    end

    -- When the hold began, on our clock: holdLeftMs (what is left on the server's clock at
    -- send time) puts a late joiner's ring in step; without it (an older server) the ring
    -- runs from arrival.
    local function holdAt(d, holdMs)
        local left = tonumber(d.holdLeftMs)
        if not left or left ~= left then return now() end
        return now() - (holdMs - math.max(0, math.min(holdMs, left))) / 1000
    end

    -- ReviveState {id, byId?, byName?, holdMs?, holdLeftMs?, bleedMs, reason?}
    function S.onReviveState(d)
        if not take(d) then return end
        local bleed = math.max(0, num(d.bleedMs, 0))
        local by = type(d.byId) == 'number' and d.byId or nil
        local holdMs = math.max(1, num(d.holdMs, 5000))
        if isMe(d.id) then
            -- The server says we are down: we are, whatever we thought.
            S.self = S.self or { downs = 1 }
            S.self.bleedMs, S.self.at = bleed, now()
            if by then
                S.self.held = { byId = by, holdMs = holdMs, at = holdAt(d, holdMs) }
                say('cl.downed.reviving_you', { name = nameOf(by) })
            else
                local was = S.self.held
                S.self.held = nil
                if was then say(fmt(M.CANCEL_TEXT[d.reason or ''] or M.CANCEL_TEXT.replaced, nameOf(was.byId))) end
            end
        else
            local o = S.others[d.id]
            if not o then
                -- A ReviveState for someone we never saw go down: the server says they are.
                o = { id = d.id, cellKey = nil, x = 0, y = 0, z = 0, unplaced = true }
                S.others[d.id] = o
            end
            o.bleedMs, o.at = bleed, now()
            o.held = by and { byId = by, holdMs = holdMs, at = holdAt(d, holdMs) } or nil
            local r = S.revive
            if r and r.id == d.id then
                if by and isMe(by) then
                    if r.state ~= 'holding' then sound('loop_start') end
                    r.state, r.holdMs, r.at = 'holding', holdMs, holdAt(d, holdMs)
                elseif by then
                    stopRevive(false) -- someone else got there first
                    say(fmt(M.REFUSE_TEXT.already, nameOf(d.id)))
                else
                    local cause = d.reason
                    stopRevive(false)
                    if cause and cause ~= 'released' and cause ~= 'replaced' then
                        say(cause == 'too_far' and 'cl.downed.letgo.too_far' or 'cl.downed.letgo.menu')
                    end
                end
            end
        end
        S.dirty = true
    end

    -- PlayerRevived {id, name, byId, byName, method, protectMs, reward?} (reward: the helper gold,
    -- on the reviver's copy only, when it was granted)
    function S.onRevived(d)
        if not take(d) then return end
        if isMe(d.id) then
            S.self = nil
            S.protectUntil = now() + math.max(0, num(d.protectMs, 0)) / 1000
            sound('complete')
            say(d.method == 'spell' and 'cl.downed.healed_you' or 'cl.downed.revived_you', { name = nameOf(d.byId) })
        else
            S.others[d.id] = nil
            if S.revive and S.revive.id == d.id then stopRevive(false) end
            if isMe(d.byId) then
                sound('complete')
                local gold = tonumber(d.reward)
                if gold and gold > 0 and gold < math.huge then say('cl.downed.you_revived_gold', { name = nameOf(d.id), gold = string.format('%d', math.floor(gold)) })
                else say('cl.downed.you_revived', { name = nameOf(d.id) }) end
            end
        end
        S.dirty = true
    end

    -- PlayerDownedEnd {id, reason}
    function S.onDownedEnd(d)
        if not take(d) then return end
        if isMe(d.id) then
            S.self = nil
            if d.reason == 'bleedout' or d.reason == 'wipe' then sound('bleedout') end
            say(M.END_TEXT[d.reason or ''])
        else
            S.others[d.id] = nil
            if S.revive and S.revive.id == d.id then stopRevive(false) end
        end
        S.dirty = true
    end

    -- DownedHelp {id, name, cellKey, x, y, z} (never to the sender)
    function S.onHelp(d)
        if not take(d) or isMe(d.id) then return end
        local o = S.others[d.id]
        if o then
            o.helpAt = now()
            if d.cellKey then o.cellKey, o.x, o.y, o.z = d.cellKey, num(d.x, o.x), num(d.y, o.y), num(d.z, o.z); o.unplaced = nil end
        end
        S.pingSeq = S.pingSeq + 1
        S.ping = { seq = S.pingSeq, id = d.id, name = nameOf(d.id) }
        sound('help')
        say('cl.downed.calls_for_help', { name = nameOf(d.id) })
    end

    -- ReviveResult {ok: false, id, reason} -- to us only
    function S.onResult(d)
        if not on() or type(d) ~= 'table' or d.ok == true then return end
        if S.revive and (d.id == nil or d.id == 0 or d.id == S.revive.id) then stopRevive(false) end
        say(fmt(M.REFUSE_TEXT[d.reason or ''] or 'cl.downed.refuse.other', nameOf(d.id)))
    end

    -- PlayerResurrect (via MP_DoResurrect): ANY resurrect means we are up -- the server's word.
    function S.onResurrect(d)
        local was = S.self ~= nil
        S.self = nil
        if type(d) == 'table' and d.standUp and num(d.protectMs, 0) > 0 then
            S.protectUntil = now() + num(d.protectMs, 0) / 1000
        end
        if was or S.protectUntil > 0 then S.dirty = true end
    end

    -- The Activate key went down on a player's body (global.lua: MP_PuppetActivated {id}).
    -- Returns what it did: 'start' | 'cancel' | nil (not ours to handle -- today's behaviour).
    function S.activate(id, pressedAt)
        if not on() or type(id) ~= 'number' or isMe(id) then return nil end
        local o = S.others[id]
        if not o then return nil end
        if S.self then say(fmt(M.REFUSE_TEXT.not_allowed, nameOf(id))); return nil end
        -- Toggle: the same press can arrive twice (the key edge and the activation event).
        if S.mode == 'toggle' and S.toggleCancelAt and now() - S.toggleCancelAt < 0.4 then return 'cancel' end
        local r = S.revive
        if r and r.id == id then
            -- The same press seen twice (the key edge started it from the prompt, then the
            -- engine's activation event): not a second press.
            if S.mode == 'toggle' and now() - (r.pressedAt or 0) < 0.25 then return nil end
            if S.mode == 'toggle' then stopRevive(true, 'toggle'); return 'cancel' end
            return nil -- a repeat press while holding (the server ignores it too)
        end
        if o.held and not isMe(o.held.byId) then
            say(fmt(M.REFUSE_TEXT.already, nameOf(id)))
            return nil
        end
        if r then stopRevive(true, 'replaced') end
        S.pageCause = nil -- an old button release is not why THIS hold ends
        S.revive = { id = id, state = 'pending', holdMs = num(S.flag.holdMs, 5000), at = nil, pressedAt = pressedAt or now() }
        -- s221: our yaw at the press (the prompt's own facing), so a stale pose never refuses it.
        send('ReviveStart', { id = id, yaw = type(S.lastYaw) == 'number' and S.lastYaw or nil })
        S.dirty = true
        return 'start'
    end

    -- Toggle mode: a second press anywhere (not only on the body) lets go.
    -- The key edge also STARTS a hold on the prompted body: the prompt is our own geometry
    -- (range + facing), while the engine's activation needs its focus ray to land on the body,
    -- and on a body lying on the ground it often does not (s204, 2026-11-12: the prompt showed,
    -- Space was held 5.6 s, and no ReviveStart ever reached the server).
    function S.activatePressed()
        if S.revive and S.mode == 'toggle' and now() - (S.revive.pressedAt or 0) > 0.25 then
            stopRevive(true, 'toggle')
            return 'cancel'
        end
        if not S.revive and S.prompt and not S.self then return S.activate(S.prompt.id) end
        return nil
    end

    -- OT3-294 touch: the page's "Hold to revive" button (pointer events: touch, mouse, pen).
    -- A press is the same edge as the Activate key (so the two never start twice: a second
    -- edge while holding is a repeat, in toggle mode inside 0.25 s the same press); while the
    -- button is held it counts as Activate held (hold mode). The release carries WHY the page
    -- let go ('released', 'left', 'pointercancel', 'hidden', 'blur'), sent as the ReviveCancel
    -- cause. In toggle mode a plain release is nothing; losing the page (hidden, blur) still stops.
    function S.pagePress()
        S.pageHeld, S.pageCause = true, nil
        return S.activatePressed()
    end
    function S.pageRelease(cause)
        if not M.PAGE_CAUSES[cause] then cause = 'released' end
        S.pageHeld, S.pageCause = false, cause
        if S.revive and S.mode == 'toggle' and (cause == 'hidden' or cause == 'blur') then
            stopRevive(true, cause)
            return 'cancel'
        end
        return nil
    end

    local function dist(o, pos)
        local dx, dy, dz = o.x - pos.x, o.y - pos.y, o.z - pos.z
        return math.sqrt(dx * dx + dy * dy + dz * dz)
    end
    S.dist = dist

    -- Why our hold must end this frame, or nil. ctx = { activateHeld, pos = {x,y,z}, cellKey,
    -- uiMode, combat (weapon/spell drawn or attacking), knocked, dead }. Looking away is NOT
    -- a cause: the server checks range only, and so do we.
    function S.cancelCause(ctx)
        local r = S.revive
        if not r then return nil end
        local o = S.others[r.id]
        if not o then return 'gone' end
        if ctx.dead or S.self then return 'down' end
        if S.mode == 'hold' and not ctx.activateHeld and not S.pageHeld then return S.pageCause or 'released' end
        if ctx.uiMode ~= nil then return 'menu' end
        if ctx.combat then return 'combat' end
        if ctx.knocked then return 'knocked' end
        if ctx.pos and not o.unplaced then
            -- Finding 104: a body just across an exterior border is in our space (the server's
            -- inRange takes it); only an interior or a far cell is too far.
            if o.cellKey and ctx.cellKey and not shared.cellsVisible(o.cellKey, ctx.cellKey) then return 'too_far' end
            if dist(o, ctx.pos) > num(S.flag.range, 150) + M.RANGE_SLACK then return 'too_far' end
        end
        return nil
    end

    -- The prompt: the nearest downed player in range, in front of the camera, nobody else
    -- holding them. ctx = { pos, yaw, cellKey }. Returns {id, name} or nil.
    -- Not in a menu: a hold started there is cancelled ('menu') on the frame it starts, so the
    -- prompt must not promise one (and the Activate key edge, which starts from the prompt,
    -- then starts nothing either).
    function S.pickPrompt(ctx)
        if type(ctx.yaw) == 'number' then S.lastYaw = ctx.yaw end
        if not on() or S.self or S.revive or not ctx.pos or ctx.uiMode ~= nil then return nil end
        local best, bestD = nil, nil
        local range = num(S.flag.range, 150)
        for id, o in pairs(S.others) do
            if not o.unplaced and not o.held and (not o.cellKey or not ctx.cellKey or shared.cellsVisible(o.cellKey, ctx.cellKey)) then
                local d = dist(o, ctx.pos)
                if d <= range then
                    local dx, dy = o.x - ctx.pos.x, o.y - ctx.pos.y
                    local h = math.sqrt(dx * dx + dy * dy)
                    -- Standing on top of the body counts as looking at it.
                    local facing = h < 40 or ((dx * math.sin(ctx.yaw or 0) + dy * math.cos(ctx.yaw or 0)) / h) >= M.FACING_COS
                    if facing and (not bestD or d < bestD) then best, bestD = id, d end
                end
            end
        end
        return best and { id = best, name = nameOf(best) } or nil
    end

    -- One frame. Returns the cancel cause it acted on (tests read it).
    function S.tick(ctx)
        local cause = S.cancelCause(ctx)
        if cause then
            stopRevive(cause ~= 'gone', cause)
            say(M.LETGO_TEXT[cause])
        end
        local p = S.pickPrompt(ctx)
        local key = p and (p.id .. ':' .. p.name) or nil
        local was = S.prompt and (S.prompt.id .. ':' .. S.prompt.name) or nil
        if key ~= was then S.prompt = p; S.dirty = true end
        if S.protectUntil > 0 and now() >= S.protectUntil then S.protectUntil = 0; S.dirty = true end
        if S.msg and now() - S.msg.at > M.MSG_SECONDS then S.msg = nil; S.dirty = true end
        return cause
    end

    -- The give-up hold completed on the page (client-timed 2 s).
    function S.giveUp()
        if not on() or not S.self then return false end
        send('DownedGiveUp', {})
        return true
    end

    -- Help: mirrors the server's bucket (2, one back per 5 s) so the button shows the cooldown.
    function S.helpReadyIn()
        local h = S.help
        if h.at == nil then return 0 end
        local tokens = math.min(M.HELP_BURST, h.tokens + (now() - h.at) / M.HELP_EVERY)
        if tokens >= 1 then return 0 end
        return (1 - tokens) * M.HELP_EVERY
    end
    function S.callHelp()
        if not on() or not S.self then return false end
        local h, t = S.help, now()
        h.tokens = math.min(M.HELP_BURST, h.tokens + (h.at and (t - h.at) / M.HELP_EVERY or 0))
        h.at = t
        if h.tokens < 1 then S.dirty = true; return false end
        h.tokens = h.tokens - 1
        send('DownedHelp', {})
        S.dirty = true
        return true
    end

    local function heldView(held, t)
        if not held then return nil end
        return { by = nameOf(held.byId), byMe = isMe(held.byId) or nil, holdMs = held.holdMs,
            elapsedMs = math.floor((t - held.at) * 1000) }
    end
    local function bleedLeft(e, t)
        if e.held then return e.bleedMs end
        return math.max(0, e.bleedMs - math.floor((t - (e.at or t)) * 1000))
    end

    -- What the page draws (play/index.html, the OT3-294 block). Times are "as of now"; the page
    -- animates from the moment it sees a new seq.
    function S.snapshot()
        local t = now()
        local out = { on = on(), mode = S.mode, me = S.me }
        if not on() then return out end
        if S.self then
            out.self = { bleedMs = bleedLeft(S.self, t), bleedTotalMs = S.self.total, paused = S.self.held ~= nil, downs = S.self.downs,
                held = heldView(S.self.held, t), helpReadyMs = math.floor(S.helpReadyIn() * 1000) }
        end
        if S.protectUntil > t then out.protectMs = math.floor((S.protectUntil - t) * 1000) end
        local list = {}
        for id, o in pairs(S.others) do
            list[#list + 1] = { id = id, name = nameOf(id), bleedMs = bleedLeft(o, t), bleedTotalMs = o.total, paused = o.held ~= nil,
                held = heldView(o.held, t), cellKey = o.cellKey, x = o.x, y = o.y, z = o.z,
                helpAgoMs = o.helpAt and math.floor((t - o.helpAt) * 1000) or nil }
        end
        table.sort(list, function(a, b) return a.id < b.id end)
        out.others = list
        if S.revive then
            out.revive = { id = S.revive.id, name = nameOf(S.revive.id), state = S.revive.state, holdMs = S.revive.holdMs,
                elapsedMs = S.revive.at and math.floor((t - S.revive.at) * 1000) or 0 }
        end
        out.prompt = S.prompt
        out.msg = S.msg and { seq = S.msg.seq, text = S.msg.text } or nil
        out.ping = S.ping
        return out
    end

    -- Publish on change only (a page call per state change, not per frame).
    -- OT3-278: cleared once PUBLISHED, not before: a publish that threw lost the change until
    -- the next one. Kept for a retry on the next flush, three times at most.
    function S.flush()
        if not S.dirty then return false end
        if deps.publish then
            local ok = pcall(function() deps.publish(S.snapshot()) end)
            if not ok then
                S.flushFails = (S.flushFails or 0) + 1
                if S.flushFails < 3 then return false end
            end
        end
        S.dirty, S.flushFails = false, 0
        return true
    end

    return S
end

-- OT3-532: THE PEER SAYS WE ARE ALIVE, SO WE STAND UP. This engine's dead flag is a latch: a bar
-- write below 1 sets it (CreatureStats::setDynamic) and only a resurrect clears it, so a bar
-- report of 9 written into a dead body changes the number and leaves the corpse. The resurrect
-- used to come only from a PlayerResurrect, and any hp 0 that landed after it (a report taken
-- before the peer stood the body up, a refill racing the stand-up) killed us again with no second
-- resurrect coming: s221 lay dead for ~6 s after a real revive with the peer reporting hp 9, until
-- the server's second death refusal stood it up. The peer owns the bars; its living report while
-- we lie dead is the server's own verdict (playerstate.ts refuses that death), so we stand up on
-- it -- except while the server says we are DOWN: the peer then holds the body at 0 and a living
-- report is a body it has not laid down yet (avatar.lua holdDowned), not a revive.
-- Pure, like the rest of this file: player.lua resurrects, writes the bar and rebases the tracker.
-- NOT ON THE FIRST LIVING REPORT (review of OT3-532): the server's own rule (playerstate.ts
-- PlayerDeath) waits out the first death it cannot confirm, because the peer's 0 may simply be
-- late, and stands the player up only on the second refusal within 15 s. Here the same: the first
-- living report while we lie dead opens the wait, and only a later one, at least STANDUP_CONFIRM_S
-- after it and within STANDUP_WINDOW_S, stands us up. A report in between that is not a living one
-- (the peer's late 0, our own revive, a down) closes the wait, so a local death the peer is about
-- to confirm is not resurrected and killed again (a double death edge and a replayed animation).
M.STANDUP_REASSERT_S = 2
M.STANDUP_CONFIRM_S = 1
M.STANDUP_WINDOW_S = 15
function M.newStandUp()
    local L = { pending = nil, since = nil }
    -- One peer bar report. dead: the engine holds us dead; hp: the peer's current health;
    -- downed: the server says we are down. True = stand up now (mp.resurrect).
    function L.report(dead, hp, downed, now)
        hp = tonumber(hp)
        now = num(now, 0)
        if dead ~= true then L.pending, L.since = nil, nil; return false end -- alive: the report's own write rules
        if hp == nil or hp ~= hp or hp < 1 or downed == true then L.pending, L.since = nil, nil; return false end
        if L.since == nil or now - L.since > M.STANDUP_WINDOW_S then
            L.since = now -- the first: wait (the peer's 0 may be late)
            return false
        end
        if now - L.since < M.STANDUP_CONFIRM_S then return false end
        L.pending = { hp = hp, untilT = now + M.STANDUP_REASSERT_S }
        return true -- every such report: a resurrect of a living body is a no-op (MechanicsManager)
    end
    -- Per frame, once the resurrect has run: the peer's bar to write again, or nil. The resurrect
    -- refills to the base, and when another bar write was queued earlier in the same frame the
    -- refill lands AFTER the report's write; the first living frame puts the peer's value back.
    function L.tick(dead, cur, now)
        local p = L.pending
        if not p then return nil end
        if num(now, 0) > p.untilT then L.pending = nil; return nil end
        if dead == true then return nil end
        L.pending = nil
        if tonumber(cur) and math.abs(cur - p.hp) < 0.5 then return nil end
        return p.hp
    end
    function L.isPending() return L.pending ~= nil end
    return L
end

-- The marker over each downed body is the engine UI's (nameplates.lua markerText), not here.
return M
