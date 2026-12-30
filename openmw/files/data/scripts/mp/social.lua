-- Multiplayer SOCIAL hub (Phase C/E): everyone playing, friends, and presence.
-- Opened by the Social key (default 'O', rebindable in Options -> Controls under both
-- Mouse/Keyboard and Controller — it is a real engine action, MWInput::A_Social).
--
-- Built to read like the engine's own Options window (see scripts/mp/ui.lua): a large,
-- centred, fixed-footprint frame with a title, a tab strip whose selected tab is filled, its
-- content grouped into bordered panels, and a footer bar with the dismiss button — GMST font
-- colours and real spacing throughout, so it is native by resemblance, not a debug overlay.
--
-- Identity on the wire is the ACCOUNT KEY (`acct`), never the player id: ids are
-- per-session, so an id-keyed friend would vanish on every reconnect.
local core = require('openmw.core')
local util = require('openmw.util')
local async = require('openmw.async')
local input = require('openmw.input')
local mp = require('openmw.mp')
local I = require('openmw.interfaces')
local self = require('openmw.self')


local json = require('scripts.mp.json')
local guard = require('scripts.mp.guard') -- OT3-278
local socialchan = require('scripts.mp.socialchan') -- OT3-650
local l10n = require('scripts.mp.l10n') -- OT3-721

-- One-line notices go to the HTML chat feed (bottom-right, rendered by index.html from the
-- chatLog mirror that player.lua keeps), the same place join/leave and connection notices
-- land. They used to be ui.showMessage, which is MyGUI's bottom-centre message box: the same
-- kind of message popped in two corners with two looks, and outside the shared queue. The
-- feed lives in a sibling PLAYER script, and an event is the only door between the two.
-- OT3-721: `m` is a coded message (l10n.msg); player.lua renders it in the player's language.
local function notice(m)
    if type(m) == 'table' then
        self:sendEvent('MP_UiChatMessage', { channel = 'server', text = tostring(m.text), code = m.code, args = m.args })
    else
        self:sendEvent('MP_UiChatMessage', { channel = 'server', text = tostring(m) })
    end
end

-- `isOpen` is deliberately separate from `element`. Using the element slot itself as the
-- open flag (element = true) made destroy() call `element:destroy()` on a BOOLEAN, which
-- threw inside the event handler: every mirror still updated, so state assertions passed
-- while the player saw no window at all.
local isOpen = false
local element = nil
local tab = 'players' -- players | friends | chars

local roster = {} -- everyone in the world: {id, name}
local trade, tradeSeq = nil, 0 -- OT3-177
local tripOf = nil -- acct whose place is to be read ahead once a party frame says where it is
local mailSeq, mailUnseenSaid = 0, -1 -- OT3-650
local friends = {} -- {acct, name, online, playerId, cellKey}
local blocked = {} -- {acct, name}: who I have blocked, so the panel can offer unblock
local muted = {} -- {acct, name}: who I have muted, so the panel can offer unmute
local requests = {} -- acct -> name (incoming friend requests)
local invites = {} -- acct -> {name=} (world invites: come stand next to me)
local invitesSaid = {} -- acct -> true once toasted; forgotten when the invite leaves the snapshot
local party = { id = 0, leader = '', members = {} } -- OT3-106: the server's PartyState, verbatim
local partyInvites = {} -- acct -> name (pending party invites)
local partyInvitesSaid = {} -- same as invitesSaid
-- OT3-650: the fellowship (socialchan.fellowship of the server's FellowshipState).
local fellowship = socialchan.fellowship(nil)
local fellowshipInvitesSaid = {} -- fellowship id -> true once toasted
local factionChannels = {} -- OT3-650: socialchan.factionChannels of the server's FactionChannels
local finderSeq = 0 -- OT3-73: bumped per PartyFinder so the overlay sees a fresh nudge
local followSeq = 0 -- OT3-79: bumped per follow prompt
local lastFollow = nil -- finding 461: the prompt whose card is up
-- OT3-1063 finding 461: refusals that pass. The server keeps the offer (social.ts partyFollow), so its card
-- comes back: the page takes a card away as soon as it is clicked.
local FOLLOW_LATER = { in_combat = true, not_allowed = true, cannot_afford = true }
local inspectSeq = 0 -- OT3-450: bumped per inspect answer
local requestsSaid = {} -- same, for friend requests (the snapshot is their only cross-world path)
local presence = 'friends'
-- Availability (Online/Offline) — a SEPARATE axis from presence (which is "who sees my
-- location"). Offline hides you from everyone; the world is the same one. Echoed back by
-- the server on SetAvailability so the toggle reflects the real state.
local availability = 'online'
-- OT3-67: Novice channel. mentor = 'on'|'off'|'revoked'; novice = may use the channel.
local mentor, novice = 'off', false
local status = ''
local draft = ''
local myName = nil

-- Friend requests THIS CLIENT has just sent, keyed by lowercased display name.
--
-- The row already renders 'Request sent' -- but only once the SERVER roster comes back saying
-- reqOut, which is a round trip away. Until then the button still read 'add friend', so
-- clicking it appeared to do nothing and inviting the same person twice was the natural
-- response. Recording the click locally flips the row immediately; the server's own reqOut
-- takes over when it arrives, and the two agree.
local sentFriendReq = {}

-- Character slots. nil = not asked yet; the list comes from the global script's cache of
-- Welcome/CharacterResult (MP_Characters). Switching is a reconnect with the selection.
local characters = nil
local activeCharId = ''
local charDraft = ''
-- Report flow: pick a target from a row, then type the reason. Kept as window state
-- rather than a modal so the player can still see who is who while writing it.
local reportTarget = nil
local reportName = nil
local reportDraft = ''
-- There is no scroll container in this UI API, so a long list would simply run off the
-- bottom of the screen. The world is designed for ~100 concurrent players, so the Players
-- tab WILL exceed the screen — cap it and say how many are hidden rather than rendering a
-- window taller than the display and pretending it is fine.
local MAX_ROWS = 12

local PRESENCE_MODES = { 'public', 'friends', 'private' }
-- WHAT THE PLAYER IS TOLD WHEN A SOCIAL ACTION IS REFUSED.
--
-- Every social op answers with a `SocialResult` carrying a protocol code — `blocked`,
-- `private`. Those are wire identifiers, and they used to be shown to the player verbatim,
-- which is the difference between a game telling you what happened and a game leaking its
-- own internals at you.
-- OT3-721: the sentences are message codes in the string table (scripts/mp/strings.lua, from
-- server/src/l10n/en.json): cl.social.fail.<code>, cl.social.fail.<Op>.<code> (an op's own
-- wording wins), cl.social.ok.<Op>. Listed here so an unknown code is told as one, not as a
-- missing sentence.
local SOCIAL_FAIL = {}
for _, code in ipairs({ 'no_such_player', 'blocked', 'already_friends', 'self', 'too_many_requests',
    'no_request', 'not_online', 'private', 'revoked', 'too_low', 'not_leader',
    'party_full', 'in_party', 'not_in_party', 'cannot_afford', 'disabled', 'not_allowed',
    'layer_full', 'in_fellowship', 'not_in_fellowship', 'fellowship_full', 'bad_name',
    'name_taken', 'not_friends', 'cooldown', 'in_combat', 'jailed', 'no_teleport' }) do
    SOCIAL_FAIL[code] = 'cl.social.fail.' .. code
end

local SOCIAL_FAIL_BY_OP = {
    PartyAccept = { in_party = 'cl.social.fail.PartyAccept.in_party' },
    PartyLeave = { not_in_party = 'cl.social.fail.PartyLeave.not_in_party' },
    FellowshipLeave = { not_in_fellowship = 'cl.social.fail.FellowshipLeave.not_in_fellowship' },
    FellowshipInvite = {
        not_leader = 'cl.social.fail.FellowshipInvite.not_leader',
        not_in_fellowship = 'cl.social.fail.FellowshipInvite.not_in_fellowship',
        in_fellowship = 'cl.social.fail.FellowshipInvite.in_fellowship',
    },
    FellowshipKick = { not_leader = 'cl.social.fail.FellowshipKick.not_leader' },
    FellowshipLead = { not_leader = 'cl.social.fail.FellowshipLead.not_leader' },
    FellowshipDisband = {
        not_leader = 'cl.social.fail.FellowshipDisband.not_leader',
        not_in_fellowship = 'cl.social.fail.FellowshipDisband.not_in_fellowship',
    },
    FellowshipAccept = { in_fellowship = 'cl.social.fail.FellowshipAccept.in_fellowship' },
    PartyFollow = {
        no_request = 'cl.social.fail.PartyFollow.no_request',
        not_online = 'cl.social.fail.PartyFollow.not_online',
        not_allowed = 'cl.social.fail.PartyFollow.not_allowed',
        cannot_afford = 'cl.social.fail.PartyFollow.cannot_afford',
        in_combat = 'cl.social.fail.PartyFollow.in_combat',
        jailed = 'cl.social.fail.PartyFollow.jailed',
        no_teleport = 'cl.social.fail.PartyFollow.no_teleport',
        disabled = 'cl.social.fail.PartyFollow.disabled',
    },
    SummonRequest = {
        not_in_party = 'cl.social.fail.SummonRequest.not_in_party',
        cooldown = 'cl.social.fail.SummonRequest.cooldown',
        in_combat = 'cl.social.fail.SummonRequest.in_combat',
        jailed = 'cl.social.fail.SummonRequest.jailed',
        no_teleport = 'cl.social.fail.SummonRequest.no_teleport',
        disabled = 'cl.social.fail.SummonRequest.disabled',
    },
    -- OT3-927: ReportPlayer's own refusals (social.ts: the reporter's budget, an empty reason).
    ReportPlayer = {
        too_soon = 'cl.social.fail.ReportPlayer.too_soon',
        no_reason = 'cl.social.fail.ReportPlayer.no_reason',
    },
    InspectPlayer = {
        not_allowed = 'cl.social.fail.InspectPlayer.not_allowed',
        too_many_requests = 'cl.social.fail.InspectPlayer.too_many_requests',
    },
}

local SOCIAL_OK = {}
for _, op in ipairs({ 'InviteSend', 'InviteAccept', 'InviteDecline', 'FriendAccept', 'FriendDecline', 'FriendRemove', 'BlockAdd', 'WorldKick',
    'BlockRemove', 'MuteAdd', 'MuteRemove', 'ReportPlayer', 'MentorOptIn', 'PartyInvite',
    'PartyAccept', 'PartyDecline', 'PartyLeave', 'PartyKick', 'PartyLead', 'PartySync',
    'SetLfg', 'PartyFollowDecline', 'SummonRequest', 'FellowshipCreate',
    'FellowshipInvite', 'FellowshipAccept', 'FellowshipDecline', 'FellowshipLeave',
    'FellowshipKick', 'FellowshipLead', 'FellowshipDisband' }) do
    SOCIAL_OK[op] = 'cl.social.ok.' .. op
end

local SOCIAL_SILENT = {}

-- FriendRequest answers 'sent' or 'accepted' — a request that crosses one already waiting the
-- other way completes on the spot, and saying "request sent" there would be wrong.
-- Returns a coded message (l10n.msg): .text is the English.
local function socialText(op, ok, detail)
    if ok then
        if op == 'FriendRequest' then
            return l10n.msg(detail == 'accepted' and 'cl.social.ok.FriendRequest.accepted' or 'cl.social.ok.FriendRequest.sent')
        end
        return l10n.msg(SOCIAL_OK[op] or 'cl.social.ok.done')
    end
    local byOp = SOCIAL_FAIL_BY_OP[op]
    local code = (byOp and byOp[detail]) or SOCIAL_FAIL[detail]
    if code then return l10n.msg(code) end
    return l10n.msg('cl.social.unknown', { op = tostring(op), detail = tostring(detail or '?') })
end

-- OT3-650: MailResult {op, ok, detail} in English. op is the wire op without 'Mail'. A refusal
-- naming an item ('not_held:<id>', 'bound:<id>') says which.
-- OT3-721: message codes cl.mail.fail.<code> / cl.mail.ok.<Op> (the English is in the string table).
local MAIL_FAIL = {}
for _, code in ipairs({ 'disabled', 'not_ready', 'busy', 'bad_payload', 'too_long', 'too_many_items', 'empty', 'no_such_player', 'self', 'rate', 'mailbox_full', 'contained', 'failed', 'no_such_mail', 'has_items' }) do
    MAIL_FAIL[code] = 'cl.mail.fail.' .. code
end
local MAIL_OK = {}
for _, op in ipairs({ 'Send', 'Collect', 'Return', 'Delete' }) do MAIL_OK[op] = 'cl.mail.ok.' .. op end
-- Returns a coded message (l10n.msg): .text is the English.
local function mailText(op, ok, detail)
    if ok then return l10n.msg(MAIL_OK[op] or 'cl.social.ok.done') end
    local d = tostring(detail or '')
    local held = d:match('^not_held:(.+)$')
    if held then return l10n.msg('cl.mail.not_held', { item = held }) end
    local bound = d:match('^bound:(.+)$')
    if bound then return l10n.msg('cl.mail.bound', { item = bound }) end
    if MAIL_FAIL[d] then return l10n.msg(MAIL_FAIL[d]) end
    return l10n.msg('cl.mail.unknown', { detail = d })
end

-- OT3-928: why a trade ended or was refused, in words. TradeEnd {ok = false, why} carries a code
-- (trade.ts fail/cancel, server.ts onDown 'downed', connection.ts 'left'/'moved'), and it was shown
-- as it came: "Trade ended: too_far". An item reason ('not_held:<id>', 'bound:<id>') names the
-- item (nameOf: id -> name); a code nobody listed still reads as a sentence.
local TRADE_END = {}
for _, code in ipairs({ 'cancelled', 'downed', 'left', 'moved', 'too_far', 'busy', 'cooldown',
    'no_such_player', 'no_request', 'no_trade', 'bad_offer', 'contained' }) do
    TRADE_END[code] = 'cl.trade.end.' .. code
end
-- OT3-941: open = an offer refused inside a trade that stays open (the swap did not happen, the
-- card stays up): its own words where "ended" would be wrong.
-- Returns a coded message (l10n.msg): .text is the English.
local function tradeEndText(why, nameOf, open)
    local d = tostring(why or 'cancelled')
    local name = function(id) return (nameOf and nameOf(id)) or id end
    local held = d:match('^not_held:(.+)$')
    if held then return l10n.msg(open and 'cl.trade.refused.not_held' or 'cl.trade.end.not_held', { item = name(held) }) end
    if open and d == 'contained' then return l10n.msg('cl.trade.refused.contained') end
    local bound = d:match('^bound:(.+)$')
    if bound then return l10n.msg('cl.trade.end.bound', { item = name(bound) }) end
    return l10n.msg(TRADE_END[d] or 'cl.trade.end.other')
end

local function send(op, body)
    body = body or {}
    body.op = op
    core.sendGlobalEvent('mpSocial', body)
end

-- The MyGUI window is gone; the overlay renders. Kept as a no-op so the handlers below
-- read the same as when they redrew a window.
local render = function() end

-- What the trade card and the letter form can give from: {id, name, n}, one row per ITEM. The engine keeps
-- the dagger in hand (or a worn-down one) as a stack of its own; as two rows with one id, an offer of 1 stood
-- in both and Lock sent their sum (finding 1102). Read-only: the server checks against the stored pack.
local function packRows()
    local rows, byId = {}, {}
    pcall(function()
        for _, item in ipairs(require('openmw.types').Actor.inventory(self):getAll()) do
            local key, n = tostring(item.recordId):lower(), item.count or 1
            if byId[key] then
                byId[key].n = byId[key].n + n
            else
                local ok, rec = pcall(function() return item.type.record(item) end)
                byId[key] = { id = item.recordId, name = ok and rec and rec.name or item.recordId, n = n }
                rows[#rows + 1] = byId[key]
            end
        end
    end)
    return rows
end
-- end packRows

-- The Social hub is now presented by the HTML overlay (index.html), not MyGUI. This script
-- is the BRIDGE: it maintains social state from server events and MIRRORS it to JS via
-- mirror() (window.omw.state.friends/presenceMode/availability/blocked/muted/...); the overlay reads
-- that and sends ops back as commands (social:/where:/avail:/...) parsed in
-- player.lua's dispatch. render() is a deliberate no-op so the old MyGUI window (and its
-- tab builders, kept below but never called) never draws. The O key raises an openSocial
-- signal the overlay polls; the overlay drives the cursor via uimode: commands.
local function mirror()
    mp.set('friends', json.encode(friends))
    mp.set('blocked', json.encode(blocked))
    mp.set('muted', json.encode(muted))
    mp.set('presenceMode', presence)
    mp.set('availability', availability)
    mp.set('mentor', mentor)
    mp.set('novice', novice and 'true' or 'false')
    local reqs, invs = {}, {}
    for acct, name in pairs(requests) do reqs[#reqs + 1] = { acct = acct, name = name } end
    for acct, inv in pairs(invites) do invs[#invs + 1] = { acct = acct, name = inv.name } end
    mp.set('friendRequests', json.encode(reqs))
    mp.set('invites', json.encode(invs))
    local pinv = {}
    for acct, name in pairs(partyInvites) do pinv[#pinv + 1] = { acct = acct, name = name } end
    mp.set('partyInvites', json.encode(pinv))
    mp.set('party', json.encode(party))
    mp.set('fellowship', json.encode(fellowship)) -- OT3-650
    mp.set('factionChannels', json.encode(factionChannels)) -- OT3-650
end

-- Raise the openSocial signal the HTML overlay polls. (isOpen/toggle semantics are gone with
-- the MyGUI window; the overlay owns open/close.)
local socialOpenSeq = 0
local function toggle()
    socialOpenSeq = socialOpenSeq + 1
    mp.set('openSocial', tostring(socialOpenSeq)) -- testSet takes strings only
end

-- The Social hub used to also register a settings PAGE under Options -> Scripts (carrying a
-- duplicate privacy control). That was removed: privacy now lives inside the hub itself, and
-- a half-empty "Social" entry buried in the Scripts list only fragmented the feature. The hub
-- is the one place for all of it, opened by the rebindable Social key or from wherever else.

-- The Social key. It is a real engine input action (MWInput::A_Social, default 'O') so it
-- shows up in Options -> Controls under BOTH Mouse/Keyboard and Controller and can be
-- rebound there like any other control — not a hardcoded key. C++ forwards every action
-- press to onInputAction below; input.ACTION.Social is that action's id.
local SOCIAL_ACTION = input.ACTION and input.ACTION.Social

-- OT3-1063 (finding 035): the page takes the Social key before SDL does (OT3-860), so it must take
-- the key the player bound, not a hard O. Rebinding O to another action in Options > Controls
-- unbinds Social (the binder moves a key to its new action), and the page went on swallowing O:
-- that action never fired. The binding's SDL scancode is mirrored as 'socialKey' (0 = unbound or a
-- mouse button: the page takes no key and the engine's own action raises openSocial), checked once
-- a second and sent only when it changes. Nothing is sent on an engine without mp.actionKey: the
-- page then keeps O.
local function mirrorSocialKey(state, now, readKey, set)
    if now < (state.nextCheck or 0) then return end
    state.nextCheck = now + 1
    local ok, code = pcall(readKey)
    if not ok or type(code) ~= 'number' or code < 0 then return end
    local v = tostring(math.floor(code))
    if v ~= state.sent then
        state.sent = v
        set('socialKey', v)
    end
end
local socialKeyState = {}
local function readSocialKey()
    if mp.actionKey == nil then return nil end
    return mp.actionKey('social')
end

-- OT3-91: skill gain while partied (Morrowind has no kill XP, so skill use IS the progression).
-- Keep PARTY_SKILL_GAIN equal to server/src/core/helperrewards.ts. pcall: the interface is
-- absent on a body without the skill scripts, and a throw here must not stop the Social window.
local PARTY_SKILL_GAIN = 1.15
pcall(function()
    if I.SkillProgression and I.SkillProgression.addSkillUsedHandler then
        -- OT3-278: guard.hook: a throw here (a party state or a gain that is not what it
        -- should be) stopped the builtin's hook loop, and the skill use counted for nothing.
        I.SkillProgression.addSkillUsedHandler(guard.hook('social.skillUsed', function(_, params)
            if party.id ~= 0 and #(party.members or {}) >= 2 and params and params.skillGain then
                params.skillGain = params.skillGain * PARTY_SKILL_GAIN
            end
        end))
    end
end)

-- OT3-278: every engine and event handler runs guarded (guard.lua): a malformed body is logged
-- as "[mp] handler <name> failed" (rate-limited) and the call returns nil, never a throw.
return guard.script({
    engineHandlers = {
        onFrame = function()
            mirrorSocialKey(socialKeyState, core.getRealTime(), readSocialKey, mp.set)
        end,
        onInputAction = function(id)
            if SOCIAL_ACTION == nil or id ~= SOCIAL_ACTION then return end
            -- Raise the openSocial signal; the HTML overlay toggles itself open/closed.
            toggle()
        end,
    },
    eventHandlers = {
        -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
        -- Test-only: the harness cannot press F (no SDL key injection), so the window has
        -- to be openable another way for any automated UI check to exist.
        MP_SocialUiOpen = function()
            if not isOpen then toggle() end
        end,
        -- @testhook end
        MP_Roster = function(data)
            roster = data.players or {}
            render()
        end,
        MP_FriendList = function(data)
            friends = data.friends or {}
            blocked = data.blocked or {}
            muted = data.muted or {}
            mentor = tostring(data.mentor or 'off')
            novice = data.novice == true
            -- Finding 1101: the settings the server keeps (absent from an older server: ours stay).
            presence = data.presence or presence
            availability = data.availability or availability
            -- REBUILT FROM THE SNAPSHOT, not merged into it. The live FriendRequestReceived
            -- only fires when the sender is in this world, so a request from a friend sitting
            -- in their own game arrives ONLY here. The server's list is authoritative, which
            -- also means a request accepted or withdrawn elsewhere disappears from this panel.
            requests = {}
            for _, r in ipairs(data.requests or {}) do
                if r.acct then requests[r.acct] = r.name or r.acct end
            end
            -- Same story for invites, and the same reason: InviteReceived only fires when the
            -- inviter is in THIS world, and the server drains stored ones at join. A friend in
            -- their own game inviting you while you sit in yours produced nothing at all until
            -- you next reconnected. The snapshot is the delivery path that crosses worlds.
            invites = {}
            for _, iv in ipairs(data.invites or {}) do
                if iv.acct then invites[iv.acct] = { name = iv.name or iv.acct } end
            end
            for acct in pairs(invitesSaid) do
                if not invites[acct] then invitesSaid[acct] = nil end -- a fresh invite later toasts again
            end
            -- Finding 1100: party invites too. They were only ever added (by their event), so one that ran
            -- out kept its card and the friend's next invite was taken for it and not said.
            -- nil: a server from before the field; what the events brought stays.
            if data.partyInvites ~= nil then
                partyInvites = {}
                for _, iv in ipairs(data.partyInvites) do
                    if iv.acct then partyInvites[iv.acct] = iv.name or iv.acct end
                end
                for acct in pairs(partyInvitesSaid) do
                    if not partyInvites[acct] then partyInvitesSaid[acct] = nil end
                end
                for acct, name in pairs(partyInvites) do
                    if not partyInvitesSaid[acct] then
                        partyInvitesSaid[acct] = true
                        notice(l10n.msg('cl.party.invite', { name = tostring(name) }))
                    end
                end
            end
            -- Drop any pending request from someone who is now a friend. Clearing it only in
            -- the accept handler left the same person listed as BOTH a friend and a pending
            -- request whenever the accept happened another way — from a second session, or
            -- via the mutual-request path where the server completes the friendship without
            -- this client pressing anything.
            for _, f in ipairs(friends) do
                requests[f.acct] = nil
            end
            -- SAY WHAT IS NEW. A request or invite from someone in ANOTHER world reaches this
            -- client only through this snapshot, and a silent rebuild meant the card sat in
            -- a closed panel unseen (backlog 275). Once per acct, like the live events.
            for acct, name in pairs(requests) do
                if not requestsSaid[acct] then
                    requestsSaid[acct] = true
                    notice(l10n.msg('cl.social.friend_request', { name = tostring(name) }))
                end
            end
            for acct in pairs(requestsSaid) do
                if not requests[acct] then requestsSaid[acct] = nil end
            end
            for acct, iv in pairs(invites) do
                if not invitesSaid[acct] then
                    invitesSaid[acct] = true
                    notice(l10n.msg('cl.social.invite', { name = tostring(iv.name) }))
                end
            end
            -- INVITES ARE NOT CLEARED HERE, and used to be. A pending friend REQUEST from
            -- somebody who is already a friend is stale, which is what this loop is for. An
            -- invite from a friend is the ordinary case — being friends is what lets them
            -- invite you at all — so dropping it deleted the live ones. The panel showed the
            -- card from MP_InviteReceived and then lost it on the very next snapshot, which
            -- the presence heartbeat sends every ten seconds. "Come and play with me" was
            -- readable for under ten seconds, in the same world, and nobody could say why.
            -- An invite ends when it is accepted, declined, blocked or expires; the server
            -- decides that and the snapshot reflects it.
            mirror()
            render()
        end,
        MP_FriendRequestReceived = function(data)
            if data.fromAcct then
                requests[data.fromAcct] = data.fromName or data.fromAcct
                if not requestsSaid[data.fromAcct] then
                    requestsSaid[data.fromAcct] = true
                    notice(l10n.msg('cl.social.friend_request', { name = tostring(requests[data.fromAcct]) }))
                end
                mirror()
                render()
            end
        end,
        MP_InviteReceived = function(data)
            if data.fromAcct then
                -- Said once per invite: the server re-delivers a standing invite on every
                -- join inside its two minutes, and a reconnect or a world switch toasted it
                -- again each time.
                invites[data.fromAcct] = { name = data.fromName or data.fromAcct }
                if not invitesSaid[data.fromAcct] then
                    invitesSaid[data.fromAcct] = true
                    notice(l10n.msg('cl.social.invite', { name = tostring(invites[data.fromAcct].name) }))
                end
                mirror()
                render()
            end
        end,
        -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
        -- Test-only: the harness has no way to click a tab button.
        MP_SocialTab = function(data)
            local which = tostring(data.tab or '')
            if which == 'players' or which == 'friends' or which == 'chars' then
                tab = which
                if which == 'chars' and characters == nil then
                    core.sendGlobalEvent('mpChars', {})
                end
                if not isOpen then toggle() else render() end
            end
        end,
        -- @testhook end
        -- Character slots: the account's slot list (asked for, or pushed after a create).
        MP_Characters = function(data)
            characters = data.characters or {}
            activeCharId = tostring(data.active or '')
            if data.ok == true then status = l10n.msg('cl.chars.created')
            elseif data.ok == false then
                status = data.error == 'full' and l10n.msg('cl.chars.full')
                    or type(data.reason) == 'string' and data.reason
                    or data.error == 'badname' and l10n.msg('cl.chars.badname')
                    or l10n.msg('cl.chars.failed')
            end
            render()
        end,
        MP_ProfileResult = function(data)
            status = data.ok and l10n.msg('cl.profile.saved') or l10n.msg('cl.profile.not_saved', { error = tostring(data.error or 'error') })
            render()
        end,
        MP_PresenceUpdate = function(data)
            for _, f in ipairs(friends) do
                if f.acct == data.acct then
                    f.online = data.online == true
                    if not f.online then f.cellKey = nil end
                    f.playerId = data.playerId
                end
            end
            mirror()
            render()
        end,
        -- OT3-76: the heartbeat no longer rebroadcasts the whole player list. The server sends a delta of
        -- who joined, left or moved to the friends and party mates of whoever changed: each change is
        -- the same row a FriendList carries, applied to the friend row and the party member in place.
        MP_PresenceDelta = function(data)
            for _, c in ipairs(data.changes or {}) do
                if type(c) ~= 'table' then c = {} end -- OT3-278: a malformed change matches nobody
                for _, f in ipairs(friends) do
                    if f.acct == c.acct then
                        f.online = c.online == true
                        f.playerId = c.playerId
                        f.cellKey = c.cellKey
                    end
                end
                for _, m in ipairs(party.members or {}) do
                    if m.acct == c.acct then
                        m.online = c.online == true
                        m.playerId = c.playerId
                    end
                end
            end
            mirror()
            render()
        end,
        -- Every refused action reports why. An action that silently does nothing is
        -- indistinguishable from a broken server.
        -- Why the world clock did not move. `[rules] timeSkip` refuses a Rest or Wait.
        -- Without this the bed simply does nothing and the player tries again.
        MP_WorldTimeRefused = function(data)
            -- The server already phrases this as a sentence ("time does not skip in this
            -- world", "you cannot pass time here"), so pass it through
            -- rather than re-deriving it from a code that does not exist. A lookup table here
            -- would silently stop matching the day someone adds a reason.
            -- OT3-721: a coded reason (reasonCode) is rendered in the player's language by
            -- cl.time.refused ("{reason}."), its text capitalised; an older server's is plain.
            local reason = data.reasonCode and l10n.render({ code = data.reasonCode, args = data.reasonArgs, text = data.reason })
                or tostring(data.reason or '')
            if reason == '' then reason = l10n.text('cl.time.cannot_pass') end
            reason = reason:sub(1, 1):upper() .. reason:sub(2)
            status = l10n.msg('cl.time.refused', { reason = reason })
            notice(status)
            render()
        end,
        -- The swing was real and the server threw it away, because the cell it landed in is not
        -- being simulated right now (the peer is restarting, or has not picked the cell up yet).
        -- Without this the attack just does nothing, which reads as a broken game rather than a
        -- momentary one.
        -- OT3-1063 (finding 201): no chat notice either way (handover / unsimulated is machinery,
        -- and the HUD stays vanilla); the refusal is logged on the client and by the server.
        MP_CombatRefused = function(data)
            print('[mp] combat refused: ' .. tostring(data.reason or ''))
        end,
        -- OT3-106: the whole party view, pushed on every change and on join.
        MP_PartyState = function(data)
            party = { id = data.id or 0, leader = data.leader or '', youLead = data.youLead == true,
                members = data.members or {}, phase = data.phase }
            if party.id ~= 0 then partyInvites, partyInvitesSaid = {}, {} end -- in a party: other invites are moot
            if party.id == 0 then mp.set('partyFrame', '[]') end -- left or disbanded: frame and compass go
            mirror()
        end,
        -- OT3-650: the fellowship view, pushed on join, after every change and when a mate
        -- comes or goes. Rebuilt from the snapshot (the server is authoritative). A pending
        -- invite is said once, in the feed, as the party's are.
        MP_FellowshipState = function(data)
            fellowship = socialchan.fellowship(data)
            local pending = {}
            for _, iv in ipairs(fellowship.invites) do
                pending[iv.id] = true
                if not fellowshipInvitesSaid[iv.id] and fellowship.id == 0 then
                    fellowshipInvitesSaid[iv.id] = true
                    notice(l10n.msg('cl.fellowship.invite', { from = tostring(iv.fromName), name = tostring(iv.name) }))
                end
            end
            for id in pairs(fellowshipInvitesSaid) do
                if not pending[id] then fellowshipInvitesSaid[id] = nil end
            end
            mirror()
        end,
        -- OT3-650: the faction channels this character may use, from its own faction standing
        -- on the server (joined, ranked, expelled). Named from our game data.
        MP_FactionChannels = function(data)
            local records = nil
            pcall(function() records = core.factions.records end)
            factionChannels = socialchan.factionChannels(type(data) == 'table' and data.channels or nil, records)
            mirror()
        end,
        MP_FellowshipInviteReceived = function(data)
            local id = type(data) == 'table' and tonumber(data.id) or nil
            if id and not fellowshipInvitesSaid[id] then
                fellowshipInvitesSaid[id] = true
                notice(l10n.msg('cl.fellowship.invite', { from = tostring(data.fromName or '?'), name = tostring(data.name or '?') }))
            end
        end,
        -- OT3-114/OT3-120: the low-rate (2 s) frame of the OTHER members' bars, cell and position.
        -- Mirrored verbatim; the page draws the party frame and the compass from it.
        MP_PartyUpdate = function(data)
            mp.set('partyFrame', json.encode(data.members or {}))
            -- OT3-1697: the page fetches the place behind a Follow card while the player reads it. The frame's cell
            -- can be a step ahead of its position: such a frame is let pass, the next is 2 s away.
            for _, m in ipairs(tripOf and mp.prefetchPlace and data.members or {}) do
                if m.acct == tripOf and m.cell and tonumber(m.x) and tonumber(m.y) then
                    local key = tostring(m.cell)
                    local outside = key:match('^%-?%d+,%-?%d+$') ~= nil
                    if not outside or key == math.floor(m.x / 8192) .. ',' .. math.floor(m.y / 8192) then
                        tripOf = nil
                        pcall(mp.prefetchPlace, outside and '' or key, m.x, m.y, tonumber(m.z) or 0)
                    end
                    break
                end
            end
        end,
        -- OT3-73: who is looking for a group. nudge = we just left the census office.
        -- OT3-79: the party leader took a strider/boat/guide from here.
        MP_PartyFollowPrompt = function(data)
            followSeq = followSeq + 1
            tripOf = data.leaderAcct
            lastFollow = {
                seq = followSeq, acct = data.leaderAcct, name = data.leaderName, fare = data.fare or 0,
                summon = data.summon == true, -- OT3-450: they asked us to come to them
            }
            mp.set('partyFollow', json.encode(lastFollow))
            if data.summon == true then
                notice(l10n.msg('cl.party.summon_ask', { name = tostring(data.leaderName) }))
            else
                notice(l10n.msg('cl.party.follow_ask', { name = tostring(data.leaderName) }))
            end
        end,
        -- OT3-450: what the server let us see of another character: level, race, class, gear.
        MP_InspectResult = function(data)
            inspectSeq = inspectSeq + 1
            local gear = {}
            for _, g in ipairs(data.gear or {}) do gear[#gear + 1] = tostring(g) end
            mp.set('inspect', json.encode({ seq = inspectSeq, name = data.name, level = data.level or 1,
                race = data.race or '', class = data.class or '', gear = gear }))
            local who = ''
            for _, part in ipairs({ tostring(data.race or ''), tostring(data.class or '') }) do
                if part ~= '' then who = who .. ' ' .. part end
            end
            local args = { name = tostring(data.name or '?'), level = tostring(data.level or 1), who = who,
                gear = table.concat(gear, ', ') }
            notice(l10n.msg(#gear > 0 and 'cl.social.inspect_gear' or 'cl.social.inspect', args))
        end,
        MP_PartyFinder = function(data)
            finderSeq = finderSeq + 1
            mp.set('partyFinder', json.encode({
                seq = finderSeq, nudge = data.nudge == true, lfg = data.lfg == true,
                players = data.players or {},
            }))
            -- OT3-1063 (finding 201): the nudge is mirrored (partyFinder.nudge) for the O panel,
            -- never said in chat: an unprompted notice on a vanilla HUD.
        end,
        MP_PartyInviteReceived = function(data)
            if data.fromAcct then
                -- fresh: none stood when it was sent, so it is news even beside the last one's card (finding 1100).
                local new = data.fresh == true or not partyInvitesSaid[data.fromAcct]
                partyInvites[data.fromAcct] = data.fromName or data.fromAcct
                partyInvitesSaid[data.fromAcct] = true
                if new then notice(l10n.msg('cl.party.invite', { name = tostring(partyInvites[data.fromAcct]) })) end
                mirror()
            end
        end,
        -- OT3-177: one trade at a time, mirrored whole to the page's trade card.
        MP_TradeAsk = function(data)
            tradeSeq = tradeSeq + 1
            trade = { seq = tradeSeq, phase = 'ask', from = data.fromName }
            mp.set('trade', json.encode(trade))
            notice(l10n.msg('cl.trade.ask', { name = tostring(data.fromName) }))
        end,
        MP_TradeState = function(data)
            tradeSeq = tradeSeq + 1
            trade = { seq = tradeSeq, phase = 'open', with = data.with, mine = data.mine or {},
                theirs = data.theirs or {}, myStage = data.myStage or 0, theirStage = data.theirStage or 0, inv = packRows() }
            mp.set('trade', json.encode(trade))
        end,
        MP_TradeEnd = function(data)
            -- OT3-928: an item reason is named from the pack the trade card listed, else its record.
            local inv = type(trade) == 'table' and trade.inv or nil
            local function nameOf(id)
                local want = tostring(id):lower()
                for _, i in ipairs(inv or {}) do
                    if tostring(i.id):lower() == want and i.name and i.name ~= '' then return i.name end
                end
                local ok, types = pcall(require, 'openmw.types')
                if not ok or type(types) ~= 'table' then return nil end
                for _, t in ipairs({ 'Miscellaneous', 'Weapon', 'Armor', 'Clothing', 'Book', 'Ingredient', 'Potion',
                    'Light', 'Lockpick', 'Probe', 'Repair', 'Apparatus' }) do
                    local okr, rec = pcall(function() return types[t].record(tostring(id)) end)
                    if okr and rec and rec.name and rec.name ~= '' then return rec.name end
                end
                return nil
            end
            -- OT3-941: a refused offer in a trade that stays open is told, and the card stays.
            if data.open == true and data.ok ~= true then
                notice(tradeEndText(data.why, nameOf, true))
                return
            end
            tradeSeq = tradeSeq + 1
            trade = { seq = tradeSeq, phase = 'end', ok = data.ok == true, why = data.why }
            mp.set('trade', json.encode(trade))
            notice(data.ok == true and l10n.msg('cl.trade.complete') or tradeEndText(data.why, nameOf))
        end,
        -- OT3-650: the whole mailbox, mirrored to the page's Mail tab with what we could attach
        -- (read-only: the server checks every attachment against the persisted pack).
        MP_MailBox = function(data)
            mailSeq = mailSeq + 1
            local unseen = tonumber(data.unseen) or 0
            mp.set('mail', json.encode({ seq = mailSeq, unseen = unseen, mails = data.mails or {}, inv = packRows() }))
            if unseen > 0 and unseen ~= mailUnseenSaid then
                notice(unseen == 1 and l10n.msg('cl.mail.waiting_one') or l10n.msg('cl.mail.waiting', { n = unseen }))
            end
            mailUnseenSaid = unseen
        end,
        MP_MailResult = function(data)
            local m = mailText(tostring(data.op or ''), data.ok == true, data.said or data.detail)
            notice(m)
            mailSeq = mailSeq + 1
            -- OT3-721: the page's line is rendered here; the code rides along.
            mp.set('mailResult', json.encode({ seq = mailSeq, op = data.op, ok = data.ok == true, detail = data.detail,
                text = l10n.render(m), code = m.code, args = m.args }))
        end,
        MP_SocialNotice = function(data)
            status = l10n.msg('cl.social.changed', { kind = tostring(data.kind or 'notice') })
            notice(status)
            mirror()
            render()
        end,
        MP_SocialResult = function(data)
            if data.op == 'PresenceMode' and data.ok == true then
                presence = tostring(data.detail)
                status = l10n.msg('cl.social.visibility', { mode = presence })
            elseif data.op == 'SetAvailability' and data.ok == true then
                availability = tostring(data.detail)
                status = l10n.msg(availability == 'offline' and 'cl.social.offline' or 'cl.social.online')
            elseif SOCIAL_SILENT[data.op] then
                -- Machinery, not a player action. Never narrated, success or failure.
            else
                status = socialText(data.op, data.ok == true, tostring(data.detail or ''))
            end
            -- OK and refused alike reach the feed (#32): "Invitation sent." lived only in the
            -- panel's status line, so a player who closed the panel never saw whether it went.
            -- A declined card goes (the server echoes the inviter's acct as the detail).
            if data.op == 'PartyDecline' and data.ok == true then
                partyInvites[tostring(data.detail)], partyInvitesSaid[tostring(data.detail)] = nil, nil
            end
            if not SOCIAL_SILENT[data.op] then notice(status) end
            -- OT3-927: the page's status line shows the SAME sentence, rendered here in the
            -- player's language (its own English table missed most codes and said "Op: code").
            mp.set('socialResult', json.encode({ op = data.op, ok = data.ok, detail = data.detail,
                text = (not SOCIAL_SILENT[data.op]) and l10n.render(status) or nil }))
            if data.op == 'PartyFollow' and data.ok ~= true and lastFollow and FOLLOW_LATER[data.detail] then
                followSeq = followSeq + 1
                lastFollow.seq, lastFollow.again = followSeq, true
                mp.set('partyFollow', json.encode(lastFollow))
            end
            mirror()
            render()
        end,
    },
})
