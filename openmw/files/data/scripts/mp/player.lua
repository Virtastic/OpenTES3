-- Multiplayer PLAYER script: chat window + input, harness command poll (M0), and the
-- own-pose sampler (M1) that feeds PlayerMove/PlayerCellChange to the server.
-- Enter opens the chat window (the page's key handler; mouse is freed via the Interface UI
-- mode); type, Enter sends. Incoming messages also pop as screen messages so chat is
-- visible without the window open.
local core = require('openmw.core')
local ui = require('openmw.ui')
local util = require('openmw.util')
local async = require('openmw.async')
local input = require('openmw.input')
local types = require('openmw.types')
local mp = require('openmw.mp')
local pagevis = require('scripts.mp.pagevis') -- OT3-1063 finding 028
local visState = pagevis.new()
local I = require('openmw.interfaces')
local self = require('openmw.self')
local nearby = require('openmw.nearby')

local json = require('scripts.mp.json')
local identity = require('scripts.mp.identity')
local restoregate = require('scripts.mp.restoregate') -- OT3-278 (state F9)
local shared = require('scripts.mp.shared')
local guard = require('scripts.mp.guard') -- OT3-278
local nameplates = require('scripts.mp.nameplates')
local l10n = require('scripts.mp.l10n') -- OT3-721: message codes, rendered here
-- OT3-714: sleep:<hours> rests one hour per frame with GetPCSleep held (scripts/mp/sleephook.lua)
local sleepHook = require('scripts.mp.sleephook').new({
    mp = mp,
    bank = function(gains) identity.bankGain(gains) end,
    report = function(text) mp.set('slept', text) end,
    isDead = function()
        local ok, dead = pcall(function() return types.Actor.isDead(self) end)
        return ok and dead == true
    end,
})
local plates = nil -- OT3-99: built on first use (needs the engine camera and ui)
local platesParty = {} -- OT3-278: playerId -> {hp, busy} of our party members (PartyUpdate)
local platesOn = true -- the page persists the toggle and re-sends it as plates:on|off at boot
local partyUi = nil -- OT3-296: party frame, compass and revive HUD in the engine GUI (built below; on unless hud:<what>:off)
-- ==== OT3-273 PARTY WORLD: BEGIN -- whose story we are in (scripts/mp/partyworld.lua) ====
-- One table for the page, folded from PhaseShift and PartyState.phase; mirrored as partyWorld
-- (the page's party-frame line, toast and Stories panel) and phaseShift (the scenario harness).
local partyworld = require('scripts.mp.partyworld')
local pwState = partyworld.new()
local function pwMyStage(id)
    local q = types.Player.quests(self)[id]
    return q and q.stage or 0
end
local function pwMirror(shift)
    mp.set('partyWorld', json.encode(pwState))
    if partyUi then partyUi.setWorld(pwState) end -- OT3-296
    if shift then mp.set('phaseShift', json.encode(partyworld.shiftView(pwState))) end
end
local function pwOnShift(data)
    partyworld.fromShift(pwState, data, core.getRealTime(), nil, pwMyStage)
    pwMirror(true)
end
local function pwOnPartyState(data)
    partyworld.fromPartyState(pwState, data, nil, pwMyStage)
    -- OT3-278: left or disbanded -> no party plates (the frame itself is social.lua's).
    if type(data) == 'table' and (data.id or 0) == 0 then
        platesParty = {}
        if plates then plates.setParty(platesParty) end
        if partyUi then partyUi.setMembers({}) end -- OT3-296
        if partyUi and partyUi.map then partyUi.map.clear() end -- OT3-744
    end
    pwMirror(false)
end
local function pwOnRefused(data)
    if partyworld.refused(pwState, data.target) then pwMirror(false) end
end
-- ==== OT3-273 PARTY WORLD: END ====

local HISTORY_MAX = 8

-- Chat is presented by the HTML overlay (index.html), not MyGUI. This script is the BRIDGE:
-- it keeps a rolling log of recent messages mirrored to JS (window.omw.state.chatLog + a bumped
-- chatSeq the overlay polls). No chat key here (OT3-159: T is Rest): the page opens chat on Enter.
-- Outgoing lines come back from the overlay as 'chatx:<channel>:<to>:<text>' commands, parsed
-- in dispatch. Raw fields are mirrored (channel/from/to/text) so the HTML formats/colours.
local CHAT_LOG_MAX = 50 -- = server CHAT_REPLAY_LINES (server/src/core/chat.ts)
local chatHistory = {}
local chatSeq = 0
local chatSeenAt = 0 -- when the newest kept line was said (server ms)

local function pushMessage(data)
    -- Finding 1105: the server sends its last lines again on every join. After a redial this log still
    -- holds them, and the whole conversation stood in the chat twice.
    local at = tonumber(data.at)
    if at then
        if data.replay == true and at <= chatSeenAt then return end
        chatSeenAt = math.max(chatSeenAt, at)
    end
    chatHistory[#chatHistory + 1] = {
        channel = tostring(data.channel or 'say'),
        from = data.from and tostring(data.from) or nil,
        to = data.to and tostring(data.to) or nil,
        text = tostring(data.text or ''),
        emote = data.emote == true or nil, -- OT3-103: "* Name waves." action line
        -- OT3-650: a faction channel line names its faction and the speaker's rank (1-based).
        faction = type(data.faction) == 'string' and data.faction or nil,
        rank = tonumber(data.rank),
        refused = type(data.line) == 'string' and data.line or nil, -- finding 1111: our own line, not delivered
        at = at, replay = data.replay == true or nil, -- the page keeps lines over a reload and needs the same test
    }
    if #chatHistory > CHAT_LOG_MAX then table.remove(chatHistory, 1) end
    chatSeq = chatSeq + 1
    mp.set('chatLog', json.encode(chatHistory))
    -- testSet is (string, string) ONLY — a number here THROWS, and a throwing handler
    -- disables its whole subsystem (this exact line killed chat + T until s99 caught it).
    mp.set('chatSeq', tostring(chatSeq))
    -- lastChatLine keeps its long-standing contract: the FORMATTED line as shown, carrying
    -- the sender's attribution (s03-chat asserts on it). The HTML overlay renders from
    -- chatLog's structured fields instead; this mirror is the harness's (s03, s81, s92).
    local ch = tostring(data.channel or 'say')
    local line
    if ch == 'server' then
        line = '* ' .. tostring(data.text or '')
    elseif (data.from == nil or data.from == '') and not (ch == 'whisper' and data.to and data.to ~= '') and data.emote ~= true then
        -- OT3-980: the server's own notice on a channel (party: "<name> is down") has no sender;
        -- it read "?: <name> is down". Shown as a notice, as the page's feed does.
        line = '* ' .. tostring(data.text or '')
    elseif data.emote == true then
        line = '* ' .. tostring(data.from or '?') .. ' ' .. tostring(data.text or '')
    elseif ch == 'whisper' and data.to and data.to ~= '' then
        line = '-> ' .. tostring(data.to) .. ': ' .. tostring(data.text or '')
    else
        line = tostring(data.from or '?') .. ': ' .. tostring(data.text or '')
    end
    mp.set('lastChatLine', line)
end


-- --- M1: own-pose sampler -> PlayerMove (0x0100) + PlayerCellChange ---------------------
-- ~15 Hz real-time while moving, plus edge-triggered sends on jump and on stop. Kept well
-- under the server's 40 msg/s movement budget.
local SEND_INTERVAL = 1 / 15
-- 10 Hz test-surface mirror. At 2 Hz a scenario's "truth" was a straight line between samples half
-- a second apart: it cut every corner and start and read a friend's puppet up to ~40 u and
-- several hundred ms further behind than it was (s172 #168). One page call per 100 ms is nothing.
local POSE_MIRROR_INTERVAL = 0.1
-- The pose mirror's cam: { mode = 'FirstPerson'|'ThirdPerson'|'Vanity'|'Preview'|'Static',
-- yaw, pitch } in the body's convention (camerabindings.cpp returns -mYaw/-mPitch), nil where
-- there is no camera (the headless peer). OT3-955..958: s990 checks it before every shot.
local CAM_MODE_NAMES = { 'FirstPerson', 'ThirdPerson', 'Vanity', 'Preview', 'Static' }
local camModeOf = nil
local function poseCamMirror()
    local okC, camera = pcall(require, 'openmw.camera')
    if not okC or not camera then return nil end
    local ok, v = pcall(function()
        if not camModeOf then
            camModeOf = {}
            for _, n in ipairs(CAM_MODE_NAMES) do
                local okM, m = pcall(function() return camera.MODE[n] end)
                if okM and m ~= nil then camModeOf[m] = n end
            end
        end
        local m = camera.getMode()
        local out = { mode = camModeOf[m] or tostring(m), yaw = camera.getYaw(), pitch = camera.getPitch() }
        -- OT3-1063 (finding 017): WHERE the camera draws from, and how far behind it really sits
        -- (the third-person distance after the obstacle cast). A frame half covered by a wall
        -- beside the camera could only be guessed at from mode and pitch.
        local okPos, at = pcall(function() return camera.getPosition() end)
        if okPos and at then out.x, out.y, out.z = at.x, at.y, at.z end
        local okD, dist = pcall(function() return camera.getThirdPersonDistance() end)
        if okD and type(dist) == 'number' then out.dist = dist end
        return out
    end)
    return ok and v or nil
end

local lastSend = 0
local lastSentPose = nil
local useLatches = { pose = false, flinch = shared.newFlinch(self) } -- the attack control on the last frame (movementTick)
local wasMoving = false
local forceUseUntil = 0 -- harness: attack:<ms> holds the use bit without a real keypress
local jumpQueued = false
local prevJumpCtl = false
local prevUseCtl = false
local lastCellKey = nil
local knockedUntil = 0 -- backlog 73: the peer's avatar is on the floor; hold our body still
local lastPoseMirror = 0
-- Every GUI mode that can pay an NPC out of its purse. Verified against the engine rather
-- than guessed: these are exactly the call sites of setGoldPool that a player can reach --
-- tradewindow, trainingwindow, travelwindow, spellbuyingwindow, spellcreationdialog,
-- enchanting and merchantrepair. Barter alone was covered for a while, which left the other
-- six paying into a per-client purse that never empties.
local liveContainerOpen = false -- a pickpocket window is up (Container mode on a live actor)
local arrestDialoguePending = false -- the next Dialogue mode is MP_PlayerArrest's: no lock request (343); OT3-278: the real time it was set, or false
local dialogueWith = nil -- the id of the NPC the Dialogue window is on (finding 563)
local dialogueGuard = false -- ...and whether that is a guard (finding 1305)
local function isGuard(npc)
    local ok, yes = pcall(function()
        return types.NPC.objectIsInstance(npc) and string.lower(tostring(types.NPC.record(npc).class)) == 'guard'
    end)
    return ok and yes == true
end
-- OT3-105 / OT3-278: ANY window in which the player cannot act counts as busy: every engine UI
-- mode (inventory, map, journal, books included), the page's input-taking overlays (they hold
-- the Interface mode), and a script's button box (no UI mode; item 5). Busy is not immunity:
-- the server ends it while we are in a fight or moving (server/src/core/busy.ts). The claim is
-- RENEWED every BUSY_RENEW_S while it lasts; the server lets an unrenewed claim lapse.
local uiBusy = false
-- OT3-278: the page pushed Interface for an overlay (uimode:on). Its edges are transparent to the
-- dialogue/barter lock logic: an overlay over a conversation must not release the NPC lock or
-- close the barter session (and the return edge must not reopen it).
local pageHold = false
local uiBusySentAt = -1e9
local BUSY_RENEW_S = 20
local GOLD_SERVICE_MODES = {
    Barter = true, Training = true, Travel = true, SpellBuying = true,
    SpellCreation = true, Enchanting = true, MerchantRepair = true,
    -- COMPANION SHARE is the same shape: a live actor's inventory, open in a window, moved
    -- both ways, reconciled once on close. Without it what you handed your follower existed
    -- on your screen only; the peer's copy -- the one that fights -- carried none of it.
    Companion = true,
}

local barterTarget = nil -- harness 'barter:open' / 'svc:open': the NPC whose purse is mirrored
-- The service windows the harness may open on an NPC (svc:open:<Mode>); the UI mode names.
-- OT3-1063: Companion too (svc:open:Companion:<recordId>): the companion share a scenario hands
-- items through (share:give:/share:take: below).
local SERVICE_MODES = { Barter = true, Training = true, Travel = true, SpellCreation = true, Enchanting = true, Companion = true }
local walkCmd = nil -- harness 'walk:<dx>,<dy>,<ms>' injection
local jumpFrames = 0 -- harness 'jump': frames left holding the jump control (an edge the input sender cannot miss)
-- harness 'use:<ms>' -- wait, that name is taken by the inventory hook; this is 'press:<ms>':
-- the use key held on THIS engine (attack from a drawn weapon, or a cast from the spell
-- stance), through the same control the mouse button drives. attack:<ms> only forwards the
-- use bit to the peer (the avatar swings); it never presses anything here, so no scenario
-- had ever driven a real client-side cast (s147/s148).
local pressUntil = 0
local pendingTestEquip = nil -- harness 'equip:<id>:<slot>': equip once the grant lands

local function cellKey() return shared.cellKeyOf(self.cell) end
-- OT3-296: the engine-GUI party frame and compass. The state is fed always (cheap: a few table writes per
-- event); the widgets are built only on the first draw (they are on by default: the page's HTML
-- versions are gone), and never on the sim peer.
do
    local partyui = require('scripts.mp.partyui')
    local penv = nil
    local function pose()
        local p = self.position
        return { x = p.x, y = p.y, yaw = self.rotation:getYaw() }
    end
    local function engine()
        if not penv and not mp.isSystem() then penv = partyui.engineEnv(cellKey, pose) end
        return penv
    end
    partyUi = partyui.newHud({
        now = function() return core.getRealTime() end,
        cellKey = function() return cellKey() end,
        pose = pose,
        text = function(code, args) return l10n.text(code, args) end, -- OT3-944: the frame's words
        -- hudPartyDrawn / hudCompassDrawn / hudReviveDrawn: the texts the engine HUD draws, on
        -- change only (s873 reads them; '[]' = hidden).
        render = function(lay) local e = engine(); if e then e.render(lay) end; mp.set('hudPartyDrawn', json.encode(partyui.texts(lay.prims))) end,
        hide = function() if penv then penv.hide() end; mp.set('hudPartyDrawn', '[]') end,
        -- hudCompassBox (OT3-996): the strip's box, so the page's top-centre notes stay below it.
        renderCompass = function(marks) local e = engine(); if e then e.renderCompass(marks) end; mp.set('hudCompassDrawn', json.encode(partyui.texts(marks)))
            mp.set('hudCompassBox', json.encode(partyui.compassBox(marks))) end,
        hideCompass = function() if penv then penv.hideCompass() end; mp.set('hudCompassDrawn', '[]'); mp.set('hudCompassBox', '') end,
        destroy = function() if penv then penv.destroy() end end,
    }, (function() -- OT3-296 part 1: the revive HUD, off until hud:revive:on
        local reviveui = require('scripts.mp.reviveui')
        local renv = nil
        local function rengine()
            if not renv and not mp.isSystem() then renv = reviveui.engineEnv() end
            return renv
        end
        return reviveui.new({
            now = function() return core.getRealTime() end,
            text = function(code, args) return l10n.text(code, args) end,
            render = function(lay) local e = rengine(); if e then e.render(lay) end; mp.set('hudReviveDrawn', json.encode(partyui.texts(lay.prims))) end,
            hide = function() if renv then renv.hide() end; mp.set('hudReviveDrawn', '[]') end,
            destroy = function() if renv then renv.destroy() end end,
        })
    end)())
    -- OT3-744: party members on the map window, the minimap and the world map (partymap.lua), fed
    -- from PartyUpdate below. Not on the sim peer: no map, no party. partymapMarkers / partymapDrawn
    -- mirror the names handed over and what each view drew, on change (s880 reads them).
    if not mp.isSystem() then
        local partymap = require('scripts.mp.partymap')
        local lastNames, lastDrawn = nil, nil
        partyUi.map = partymap.new({
            apply = function(list) mp.setPartyMarkers(list) end,
            drawn = function(view) return mp.partyMarkersDrawn(view) end,
            mirror = function(names, drawn)
                local n, d = json.encode(names), json.encode(drawn)
                if n ~= lastNames then lastNames = n; mp.set('partymapMarkers', n) end
                if d ~= lastDrawn then lastDrawn = d; mp.set('partymapDrawn', d) end
            end,
        })
    end
end
-- OT3-79: a Travel window (strider, boat, guide, gondola) is open or just closed. The next
-- cell change or jump is the trip; it is reported so the party can be offered to follow.
local travelWatch = nil -- { cell, gold, until_ }
local function goldCount() return types.Actor.inventory(self):countOf('gold_001') end

-- True while the use control means nothing: a menu is open, or (OT3-1063 finding 425) we are dead. The
-- death wait switches Fighting off, playercontrols.lua then stops writing controls.use, and a button
-- down at the death read as held for the whole minute.
local function uiModeOpen()
    local open = false
    pcall(function() open = I.UI.getMode() ~= nil end)
    if not open then pcall(function() open = types.Actor.isDead(self) == true end) end
    return open
end

local function poseFlags()
    local flags = 0
    if self.controls.run then flags = flags + 1 end -- bit0
    if self.controls.sneak then flags = flags + 2 end -- bit1
    if jumpQueued then flags = flags + 4 end -- bit2 jump-edge
    -- bit3 is USE, as the puppet reads it (puppet.lua showSwing) and as the peer's avatar
    -- stream sets it. It carried inAir here, which nothing read: in degraded mode every
    -- landing played a phantom chop on every other screen (backlog 136).
    -- ...and never from a menu (finding 381): the fallback poses showed a phantom swing.
    -- Bits 6-7 with it: which attack (finding 570; 1 chop, 2 slash, 3 thrust), as the engine picks it at the
    -- press and keeps it, so a turn under a held button changes nothing and costs no pose.
    if shared.useBit(self.controls.use, uiModeOpen(), core.getRealTime() < forceUseUntil) then
        useLatches.kind = useLatches.kind or shared.pressKind(self, types, mp)
        flags = flags + 8 + 64 * useLatches.kind
    else
        useLatches.kind = nil
    end
    local stance = types.Actor.getStance(self)
    if stance == types.Actor.STANCE.Weapon then flags = flags + 16 end -- bit4
    if stance == types.Actor.STANCE.Spell then flags = flags + 32 end -- bit5
    -- INPUT DIAGNOSTIC. "Player cannot attack" was reported from live play while every combat
    -- test stayed green, because the harness drives a synthetic Hit event and had no way to
    -- press a mouse button. Mirroring the stance lets a scenario prove that REAL input reaches
    -- the engine at all: readying a weapon must change this.
    mp.set('stance', stance == types.Actor.STANCE.Weapon and 'weapon'
        or (stance == types.Actor.STANCE.Spell and 'spell' or 'nothing'))
    return flags
end

local function sendPose(now)
    local pos = self.position
    local yaw = self.rotation:getYaw()
    local walkSpeed = types.Actor.getWalkSpeed(self)
    local animVel = walkSpeed > 0 and (types.Actor.getCurrentSpeed(self) / walkSpeed) or 0
    local flags = poseFlags()
    if jumpQueued and mp.jumpSpeed then -- finding 577: how high our copies are to jump
        local okJ, v = pcall(mp.jumpSpeed)
        if okJ then animVel = shared.hopCode(v) end
    end
    local pose = {
        x = pos.x,
        y = pos.y,
        z = pos.z,
        yaw = yaw,
        pitch = self.rotation:getPitch(),
        flags = flags,
        animVel = animVel,
    }
    mp.sendMove(pose)
    jumpQueued = false
    -- OT3-997: the walk report's poses-sent count (isolated: nothing here may stop a pose going out)
    pcall(function() local wr = require('scripts.mp.walkreport'); wr.poses = wr.poses + 1 end)
    lastSend = now
    lastSentPose = pose
end

-- Phase 3: the input tier. ~30 Hz of raw intent (self.controls + facing) to the server,
-- which forwards it to the peer; the peer's avatar produces the authoritative pose. The
-- local engine KEEPS simulating — input latency stays zero — and MP_SelfState below
-- reconciles the difference. Sequence numbers are what tie the two together.
local inputSeq = 0
local lastInputSend = 0
local jumpLatched = false -- a jump edge seen between two input frames (inputTick)
local useLatched = false -- finding 428: and an attack press
local INPUT_EVERY = 1 / 30
-- WHERE WE STOOD WHEN EACH INPUT LEFT. The peer's pose acknowledges lastInputSeq, i.e. it is
-- one RTT old; compared with where we stand NOW every stop, jump and doorway rubber-banded
-- by RTT x speed on a real link (invisible on the LAN harness, #197). Reconciliation
-- compares the sample with where we were at that seq instead. ~2 s at 30 Hz.
local POS_RING_N = 64
local posRing = {} -- [seq % POS_RING_N] = {seq, x, y, z, cx, cy, cz}
-- EVERY CORRECTION ALREADY SENT, summed. A ring entry is where we stood when its input left;
-- a correction applied after that moved us, and the entry did not know. With several samples
-- in flight at once (the round trip is 150-300 ms at ~15 samples/s) each one measured the
-- SAME gap again and corrected it again: 3-6 x the gain, an overshoot, a smaller swing back --
-- ringing that read as constant rubber-banding. Each entry records the total at the time it
-- was taken, and posAt adds whatever has been corrected since.
local corrX, corrY, corrZ = 0, 0, 0
local corrPath = 0 -- every correction's length, summed: the rubber band as one number (s191)
local airSince = nil
local rubberSaidAt = 0
local HOP_S = 1.5
-- The total as of the START of this frame: an entry recorded later in the frame (inputTick
-- runs after selfReconcileTick) was taken before this frame's correction lands, since the
-- engine applies it at the end of the frame.
local frameCorrX, frameCorrY, frameCorrZ = 0, 0, 0
local function posAt(seq)
    seq = tonumber(seq)
    if seq == nil then return nil end
    local r = posRing[seq % POS_RING_N]
    if r and r.seq == seq then
        return { x = r.x + (corrX - r.cx), y = r.y + (corrY - r.cy), z = r.z + (corrZ - r.cz), air = r.air }
    end
    return nil -- older than the ring (a long stall): the caller uses the current position
end

local tookControlsSaid = false -- once per session: the rejoin position hold lets go
-- THE TIME THIS BODY WAS ACTUALLY SIMULATED since the last input left. The engine caps a frame at
-- 200 ms of simulated time, so a hitch (a cell load, a GC pause, a busy tab) moves the player
-- less than the wall clock says -- while the avatar on the peer kept walking the whole hitch,
-- and the next correction yanked the player forward. Each input carries this (ms, u16) and the
-- avatar moves for exactly that long (avatar.lua budget): the same movement on both sides.
-- The CURRENT frame's time is not in it: ring[seq] is recorded before this frame's physics, so
-- this frame belongs to the next input (the one whose controls it runs under).
local simAcc, simFrameDt = 0, 0
local function inputTick(now)
    -- The PEER's own dummy player has no avatar and the server drops its input
    -- (playerInputDropped{from_peer}); 30 Hz of frames for the bin.
    if mp.isSystem() then
        -- AND IT CANNOT DIE (#430). It stands where a player stands (global.lua MP_SimAnchors
        -- place), so a drowning player drowned it and a creature on that player bit it; its
        -- PlayerDeath then respawned it at the harness's sea cell, where slaughterfish killed
        -- it every 30 s for the rest of the run. God mode is player-only in the engine: the
        -- avatars and the NPCs it simulates are untouched.
        pcall(function()
            local dbg = require('openmw.debug')
            if not dbg.isGodMode() then dbg.toggleGodMode() end
        end)
        -- AND NOTHING WALKS INTO IT. It stands 200 u beside a real player on every cell change,
        -- where no client can see it, and its capsule held back the avatars walking there: the
        -- owner was rubber-banded against something that was not on their screen. Re-asserted
        -- every tick (the engine ignores a no-op) because a cell change can rebuild the body.
        mp.setSelfCollisionBody(false)
        simAcc = 0
        return
    end
    if not tookControlsSaid then
        local c = self.controls
        if (c.movement or 0) ~= 0 or (c.sideMovement or 0) ~= 0 or c.jump or (c.use and c.use ~= 0) then
            tookControlsSaid = true
            core.sendGlobalEvent('mpPlayerTookControls', {})
        end
    end
    -- A JUMP IS ONE FRAME. playercontrols.lua sets controls.jump for the frame the key went
    -- down and clears it at the end of that frame; this sender runs every other frame at
    -- 60 fps, so half of all real jumps never reached the avatar -- the owner rose, the
    -- avatar did not, and reconciliation dragged the owner back down mid-air. Latch the
    -- edge until it has ridden an input frame.
    -- ...BUT ONLY A JUMP THAT HAPPENS. The engine ignores a jump in mid-air, and a player mashing
    -- the key between rocks sent every press; the avatar, landing a moment later than us, took a
    -- press we had ignored as a jump we never made (s191: due 4 in 10, fired mid-air or late).
    if self.controls.jump then
        local okg, onGround = pcall(types.Actor.isOnGround, self)
        local okw, swimming = pcall(types.Actor.isSwimming, self)
        if not okg or onGround or (okw and swimming) then jumpLatched = true end
    end
    -- OT3-1063 finding 428: AN ATTACK PRESS TOO. A click shorter than the send interval (a trackpad or
    -- touch tap) swung here and often fell between two input frames, so the avatar never swung.
    if (self.controls.use or 0) ~= 0 and types.Actor.getStance(self) == types.Actor.STANCE.Weapon and not uiModeOpen() then useLatched = true end
    if now - lastInputSend < INPUT_EVERY then return end
    lastInputSend = now
    inputSeq = inputSeq + 1
    local p = self.position
    -- A HOP, not any time off the ground: levitation and a long fall are corrected as ever.
    local okg, grounded = pcall(types.Actor.isOnGround, self)
    local okw, swimming = pcall(types.Actor.isSwimming, self)
    local air = okg and not grounded and not (okw and swimming)
    airSince = air and (airSince or now) or nil
    posRing[inputSeq % POS_RING_N] = { seq = inputSeq, x = p.x, y = p.y, z = p.z,
        cx = frameCorrX, cy = frameCorrY, cz = frameCorrZ,
        air = air and now - airSince < HOP_S }
    local c = self.controls
    local flags = 0
    if c.run then flags = flags + 1 end
    if c.sneak then flags = flags + 2 end
    if c.jump or jumpLatched then flags = flags + 4 end
    jumpLatched = false
    -- A MENU HOLDS NOTHING. playercontrols leaves controls.use set when a menu opens with the
    -- key down (backlog 263), so the avatar stayed wound up for the whole menu. The harness's
    -- forced press is not a key and is kept.
    local inMenu = uiModeOpen()
    if useLatched or shared.useBit(c.use, inMenu, now < forceUseUntil) then
        flags = flags + 8
        -- Finding 429: bits 6-7, the attack this press is. The avatar's blow is the real one, and without
        -- this the peer's engine picked chop, slash or thrust at random (a spear did half its damage).
        flags = flags + 64 * shared.pressKind(self, types, mp)
    end
    useLatched = false
    -- THE STANCE RIDES THE INPUT, or the avatar never swings. The engine only starts an attack
    -- from UpperBodyState::WeaponEquipped (mwmechanics/character.cpp), and nothing on the peer
    -- ever drew the avatar's weapon: the use bit arrived at a body standing at ease and did
    -- nothing, while combat.lua had already cancelled the local swing as the peer's job. Same
    -- bits as poseFlags (4 weapon, 5 spell); bits 4-5 of the input byte were reserved unused.
    local stance = types.Actor.getStance(self)
    if stance == types.Actor.STANCE.Weapon then flags = flags + 16 end
    if stance == types.Actor.STANCE.Spell then flags = flags + 32 end
    do
        mp.sendInput({
            seq = inputSeq,
            move = c.movement or 0,
            side = c.sideMovement or 0,
            yaw = self.rotation:getYaw(),
            pitch = self.rotation:getPitch(),
            flags = flags,
            simMs = math.max(1, math.min(65535, math.floor((simAcc - simFrameDt) * 1000 + 0.5))),
        })
        simAcc = simFrameDt
    end
end

-- Phase 3 reconciliation: predict + smooth blend, NEVER interp.lua's delayed buffer — the
-- local player must not inherit RENDER_DELAY (75 ms of input lag on the one thing built to
-- keep it at zero). The NEWEST authoritative sample is compared against where we stand:
--   small divergence  -> a capped mp.correctSelf offset, resolved by the next physics step
--   past the hard threshold -> one snap through the global teleport path (cooldown below)
local SNAP_DIST = 256
local CORRECT_CAP = 48 -- = maxCorrectPerCall in mwmp/luabindings.cpp
local CORRECT_GAIN = 0.25 -- fraction of the divergence per FRAME that has a fresh sample
-- BELOW THIS THE TWO BODIES AGREE. The peer's avatar and our own run different physics steps over
-- slightly different frame times, so a few units apart is the normal state, not an error -- and
-- correcting every sample down to 1 unit nudged the player all the time ("slightly rubber-bandy",
-- players, 1.5.0). 5 u is ~7 cm; anything larger is still pulled in.
local CORRECT_DEADZONE = 5
local latestSelf = nil -- newest authoritative self pose, consumed by selfReconcileTick
local lastSnapAt = 0
local SNAP_COOLDOWN_S = 2.0
-- OUR OWN TELEPORT, BY INPUT SEQUENCE. A state batch already in flight when we jumped still
-- carries the place we left; reconciling against it dragged us straight back (16539 units,
-- s122: teleport, back to the spawn 3 s later, forward again, every time). The batch says
-- which input its pose accounts for, so a sample from before the jump is recognisable and
-- ignored; the avatar's poses after it has followed us carry a newer sequence.
local teleportSeq = nil
local lastOwnPos = nil -- teleport (single-frame jump) detector; see PlayerCellChange below
local selfScriptMove = nil -- OT3-349: the last script move of us (mp.takeSelfScriptMove), with `at`
local selfTeleport = nil -- findings 025, 1881: the engine's last teleport of us (mp.takeSelfTeleport), with `at`
-- WHERE WE ANNOUNCED WE WENT, and until when a sample from anywhere else is stale. The input
-- sequence alone cannot tell: a sample the peer produced BEFORE it applied our teleport still
-- acknowledges inputs we sent after it, so it passed as fresh, sat 900 units from us, and
-- reconciliation snapped us straight back to the old spot (s151: a same-cell teleport was
-- undone on the client while the avatar arrived at the destination alone). Bounded, so a
-- peer that never follows cannot leave us uncorrected forever.
local teleportTo = nil -- {x, y, z, until_}
local TELEPORT_GRACE_S = 4

local lastAppliedSelfSeq = nil
local function onSelfState(e)
    -- OT3-278: all three, not only x: a pose without y or z threw in the reconcile arithmetic.
    if not e or type(e.x) ~= 'number' or type(e.y) ~= 'number' or type(e.z) ~= 'number' then return end
    if teleportSeq ~= nil and (tonumber(e.lastInputSeq) or 0) <= teleportSeq then return end
    -- NO NEW INFORMATION, NO CORRECTION. The server re-broadcasts the avatar's last pose at
    -- 15 Hz for 2 s whether or not the peer produced a new one, so while the peer stalls (a
    -- cold cell load for anyone on the world) every moving player was pulled back toward a
    -- frozen sample at up to 720 units/s -- running in place -- and then snapped on resume.
    -- A sample that acknowledges no input we have not already been corrected for is the
    -- same sample; skip it.
    local seq = tonumber(e.lastInputSeq)
    if seq ~= nil and lastAppliedSelfSeq ~= nil and seq <= lastAppliedSelfSeq then return end
    if seq ~= nil then lastAppliedSelfSeq = seq end
    if teleportTo ~= nil then
        local tx, ty, tz = e.x - teleportTo.x, e.y - teleportTo.y, e.z - teleportTo.z
        if tx * tx + ty * ty + tz * tz <= SNAP_DIST * SNAP_DIST then
            teleportTo = nil -- the avatar arrived; corrections mean something again
        elseif core.getRealTime() < teleportTo.until_ then
            return -- the peer has not moved the avatar yet: this sample describes the old place
        else
            teleportTo = nil
        end
    end
    -- BEFORE THE DETECTOR HAS SEEN THE JUMP. A far teleport loads a new region, and the
    -- engine stalls for seconds with the player already standing at the destination and no
    -- onUpdate running -- so the cell change is not yet announced, the server keeps
    -- streaming the old place, and those samples are delivered (events land before
    -- onUpdate) the moment the stall ends. lastOwnPos is still the pre-stall spot: if we are
    -- now far from it we have jumped, and a sample near where we were is from before the
    -- jump. (s122: the 3-second drag back to the spawn, 3/3 alone, that the sequence gate
    -- alone still let through.)
    if lastOwnPos ~= nil then
        local here = self.position
        if (here - lastOwnPos):length2() > 512 * 512 then
            local ox, oy, oz = e.x - lastOwnPos.x, e.y - lastOwnPos.y, e.z - lastOwnPos.z
            if ox * ox + oy * oy + oz * oz < SNAP_DIST * SNAP_DIST then
                teleportSeq = math.max(teleportSeq or 0, inputSeq)
                mp.set('selfStale', string.format('%.0f,%.0f,%.0f seq=%s', e.x, e.y, e.z, tostring(e.lastInputSeq)))
                return
            end
        end
    end
    -- LATEST WINS, APPLIED ONCE PER FRAME (selfReconcileTick). The correction used to run
    -- here, per SAMPLE: the peer streams the same pose every pass, the server fans each one
    -- out, and on a slow client (a big scene, a low-end machine, a loading hitch) a dozen
    -- identical samples landed between two physics steps. Each added CORRECT_GAIN of the
    -- SAME divergence to the accumulated physics offset, so the effective gain was 3x, 5x,
    -- 10x -- an overshoot past the avatar, a larger correction back, and a growing
    -- oscillation that ran the player hundreds of units away until the hard snap caught it
    -- (measured: 26 -> 46 -> 81 -> 300 units after one sword swing, then a 303-unit snap).
    latestSelf = e
end

-- THE AVATAR CATCHES UP; THE PLAYER IS NOT DRAGGED BACK. The avatar replays our inputs, and on
-- some ground it cannot follow (a ledge its jump falls short of, a rock lip it catches on) while
-- we walk on: the peer's body stands at the obstacle and every SELF SNAP put us back beside it,
-- again and again (prod 2026-10-22, Addamasartus: five 270-340 u snaps to one spot in 17 s, and
-- every swing out of reach). Within CATCHUP_MAX of the avatar, on the ground, with nothing solid
-- between the two at head height, we declare our own position instead -- the same-cell move the
-- jump detector sends for a teleport, which the server already takes unexplained under 1024 u
-- (connection.ts SAME_CELL_JUMP) and the peer applies to the avatar. Once per CATCHUP_COOLDOWN_S:
-- if the gap is still there after one, the snap below runs as before. (Chosen with the user,
-- 2026-10-22: the avatar moves up to the player within a checked distance.)
local CATCHUP_MAX, CATCHUP_COOLDOWN_S = 400, 2.0
local lastCatchUpAt = -math.huge
local function tryCatchUp(e, dist, now)
    if e.refused then return false end -- the WoW model's correction: the server means it (global.lua)
    if dist > CATCHUP_MAX or now - lastCatchUpAt < CATCHUP_COOLDOWN_S then return false end
    local okg, grounded = pcall(types.Actor.isOnGround, self)
    local okw, swimming = pcall(types.Actor.isSwimming, self)
    if not (okg and grounded) or (okw and swimming) then return false end
    local here, key = self.position, cellKey()
    if not key then return false end
    local clear = false
    pcall(function()
        local up = util.vector3(0, 0, 100)
        local hit = nearby.castRay(util.vector3(e.x, e.y, e.z) + up, here + up,
            { collisionType = nearby.COLLISION_TYPE.World + nearby.COLLISION_TYPE.HeightMap, ignore = self })
        clear = not (hit and hit.hit)
    end)
    if not clear then return false end
    lastCatchUpAt = now
    print(string.format('[mp] AVATAR CATCH-UP %.0f units: avatar (%.0f,%.0f,%.0f) -> us (%.0f,%.0f,%.0f)',
        dist, e.x, e.y, e.z, here.x, here.y, here.z))
    mp.set('selfCatchUp', string.format('%.0f,%.0f,%.0f d=%.0f', here.x, here.y, here.z, dist))
    -- As the jump detector does: samples up to here describe the avatar's old spot, and the
    -- grace keeps them from pulling us back while the peer moves the body.
    teleportSeq = inputSeq
    teleportTo = { x = here.x, y = here.y, z = here.z, until_ = now + TELEPORT_GRACE_S }
    latestSelf = nil
    mp.sendEvent('PlayerCellChange', { cellKey = key, x = here.x, y = here.y, z = here.z })
    return true
end

local function selfReconcileTick()
    local e = latestSelf
    if not e then return end
    latestSelf = nil
    -- the position the sample is answering, not where we are now (posRing, #197)
    local pos = posAt(e.lastInputSeq) or self.position
    local dx, dy, dz = e.x - pos.x, e.y - pos.y, e.z - pos.z
    local dist = math.sqrt(dx * dx + dy * dy + dz * dz)
    mp.set('selfDivergence', string.format('%.1f', dist))
    mp.set('selfFlags', tostring(e.flags or 0)) -- bit 3 = the avatar is attacking (s67)
    if dist < CORRECT_DEADZONE then return end
    -- NOT AGAINST A MOMENT IN THE AIR. Our jump and the avatar's are two physics runs of the same
    -- arc, a frame or two apart, and mid-arc they disagree by tens of units that the landing
    -- settles by itself; correcting every sample of it tugged the player back and forth through
    -- every hop ("jumping rock to rock we are rubberbanding", prod 2026-10-16; s191 p95 60-77 u).
    -- Once both stand again the samples are compared as usual, so an avatar that really fell off
    -- the rock still brings us down with it, and the hard snap below is never skipped.
    if pos.air and dist <= SNAP_DIST then return end
    -- WHERE A REAL RUBBER BAND HAPPENS (shipped by clientlog). Prod 2026-10-17/18: 2-4% of
    -- windows in long sessions pulled 50-200 u on ordinary frames, no stall, no snap -- an NPC
    -- body in the avatar's path, a door, a ledge? One line per 2 s at most says which.
    if dist > 64 and core.getRealTime() - rubberSaidAt >= 2 then
        rubberSaidAt = core.getRealTime()
        local okg, grounded = pcall(types.Actor.isOnGround, self)
        print(string.format('[mp] rubber: d=%.0f me=%.0f,%.0f,%.0f avatar=%.0f,%.0f,%.0f cell=%s ground=%s seq=%s',
            dist, pos.x, pos.y, pos.z, e.x, e.y, e.z, tostring(self.cell and (self.cell.isExterior and (self.cell.gridX .. ',' .. self.cell.gridY) or self.cell.name)),
            tostring(okg and grounded), tostring(e.lastInputSeq)))
    end
    if dist > SNAP_DIST then
        local now = core.getRealTime()
        if tryCatchUp(e, dist, now) then return end
        if now - lastSnapAt >= SNAP_COOLDOWN_S then
            lastSnapAt = now
            print(string.format('[mp] SELF SNAP %.0f units -> (%.0f,%.0f,%.0f) seq=%s',
                dist, e.x, e.y, e.z, tostring(e.lastInputSeq)))
            mp.set('selfSnap', string.format('%.0f,%.0f,%.0f d=%.0f', e.x, e.y, e.z, dist))
            -- The hard snap rides the same global teleport machinery invites use; a
            -- flapping link cannot strobe the player thanks to the cooldown.
            core.sendGlobalEvent('mpSelfSnap', { x = e.x, y = e.y, z = e.z })
        end
        return
    end
    do
        -- The engine caps the per-call offset (it is load-bearing: an uncapped correction
        -- pushes through geometry before physics gets a say); the gain keeps the approach
        -- smooth over several frames instead of a visible yank. The same cap is applied here
        -- so the running total (posAt) records what actually moved us.
        local cx, cy, cz = dx * CORRECT_GAIN, dy * CORRECT_GAIN, dz * CORRECT_GAIN
        local len = math.sqrt(cx * cx + cy * cy + cz * cz)
        if len > CORRECT_CAP then
            local k = CORRECT_CAP / len
            cx, cy, cz = cx * k, cy * k, cz * k
        end
        mp.correctSelf(cx, cy, cz)
        corrX, corrY, corrZ = corrX + cx, corrY + cy, corrZ + cz
        corrPath = corrPath + math.sqrt(cx * cx + cy * cy + cz * cz)
        mp.set('selfCorrPath', string.format('%.0f', corrPath)) -- how far we have been pulled, in all
    end
end

-- The UI mode, mirrored ON CHANGE (it used to be written only on a key press, so a dialogue
-- the engine opened by itself -- an arrest, s126 -- was invisible to the scenarios).
local lastUiModeSaid = nil
local lastMsgBoxSaid = nil
local msgBoxView = require('scripts.mp.touch').msgBoxView
local menuHides = require('scripts.mp.partyui').menuHides
local function uiModeMirrorTick()
    pcall(function() -- finding 2584
        if shared.holdForPage(I.UI, ui._isInteractiveMessageBoxActive and ui._isInteractiveMessageBoxActive()) then pageHold = true end
    end)
    if mp.status().state ~= 'Joined' then return end -- the rest is said again from scratch once we are back (MP_SessionReset)
    local ok, mode = pcall(function()
        local m = I.UI.getMode()
        -- A tutorial popup has no UI mode: report one so the page leaves Enter to the engine.
        if m == nil and ui._isInteractiveMessageBoxActive and ui._isInteractiveMessageBoxActive() then m = 'MessageBox' end
        return tostring(m or 'none')
    end)
    if ok and mode ~= lastUiModeSaid then
        lastUiModeSaid = mode
        mp.set('uiMode', mode)
    end
    -- OT3-995: a script's message box and its buttons, for the page's touch answer buttons (Back
    -- cannot close one; its own buttons are on the canvas). Over any mode: a box can come up over
    -- a conversation. '' = none; written on change only.
    if mp.messageBox then
        local okB, box = pcall(mp.messageBox)
        local view = okB and msgBoxView(box) or nil
        local said = view and json.encode(view) or ''
        if said ~= lastMsgBoxSaid then
            lastMsgBoxSaid = said
            mp.set('msgBox', said)
        end
    end
    if not ok then return end
    -- OT3-296: the party frame and the compass hide under a game window, as the page's HTML ones
    -- did (the page's own overlays -- pageHold -- leave them up); the revive HUD stays. setMenu
    -- acts on an edge only; hudMenu mirrors it ('hidden' / 'shown') for the scenarios.
    if partyUi and partyUi.setMenu(menuHides(mode, pageHold)) then
        mp.set('hudMenu', partyUi.frame.menu and 'hidden' or 'shown')
    end
    local busyNow = mode ~= 'none'
    local t = core.getRealTime()
    if busyNow ~= uiBusy or (busyNow and t - uiBusySentAt >= BUSY_RENEW_S) then
        uiBusy = busyNow
        uiBusySentAt = t
        core.sendGlobalEvent('mpUiBusy', { busy = busyNow })
    end
end

-- OT3-278: NO ITEMS WHILE DEAD, DOWNED OR PARALYSED. Vanilla never needed this (the inventory
-- paused the world); online the window stays usable under a corpse, and the inventory window's
-- use/equip path (mwgui/inventorywindow.cpp useItem) has no dead/paralysed check and does not
-- pass through I.ItemUsage. So the windows that handle items are closed while that lasts (a
-- page overlay's Interface hold is left alone: chat and Social stay usable while downed). The
-- server refuses take/loot/container ops from a downed player (connection.ts DOWNED_ITEM_EVENTS).
local ITEM_MODES = {
    Interface = true, Container = true, Barter = true, Companion = true, Alchemy = true,
    Repair = true, Recharge = true, Enchanting = true, QuickKeysMenu = true, Inventory = true,
}
local function cannotHandleItems()
    local okD, dead = pcall(function() return types.Actor.isDead(self) end)
    if okD and dead then return true end
    local okP, para = pcall(function() return types.Actor.activeEffects(self):getEffect(core.magic.EFFECT_TYPE.Paralyze).magnitude > 0 end)
    return okP and para == true
end
-- OT3-278: the engine's GUI scale (render px per GUI unit = resolution / a UI layer's size) for
-- the page's overlay layout contract (index.html omwHudLayout). Once a second, on change only.
local guiScaleAt, guiScaleSaid = -1e9, nil
local function guiScaleTick()
    local t = core.getRealTime()
    if t - guiScaleAt < 1 then return end
    guiScaleAt = t
    local ok, s = pcall(function()
        local res, layer = ui.screenSize(), ui.layers[1]
        if not layer or not layer.size or layer.size.x <= 0 then return nil end
        return string.format('%.3f', res.x / layer.size.x)
    end)
    if ok and s and s ~= guiScaleSaid then guiScaleSaid = s; mp.set('guiScale', s) end
end

local function deadGuardTick()
    local ok, mode = pcall(function() return I.UI.getMode() end)
    if not ok or mode == nil or not ITEM_MODES[mode] then return end
    if mode == 'Interface' and pageHold then return end
    if cannotHandleItems() then pcall(function() I.UI.removeMode(mode) end) end
end

local bootQuiet = require('scripts.mp.bootquiet') -- finding 402: holdAnnounce
local joinedSince = nil -- finding 402: when this session became Joined (the announce hold's clock)
local announceHeldSaid = false
local function placePending()
    local ok, v = pcall(function() return require('openmw.storage').globalSection('mpSession'):get('placePending') end)
    return ok and v == true
end
local function movementTick()
    useLatches.flinch.tick()
    -- OT3-1063 finding 028: a session (re)joined in a background tab is told so.
    if pagevis.tick(visState, mp.status().state == 'Joined') then mp.sendEvent('ClientVisibility', { hidden = true }) end
    if mp.status().state ~= 'Joined' then
        lastCellKey = nil -- rejoin resends PlayerCellChange (required to become visible)
        joinedSince = nil; announceHeldSaid = false
        simAcc = 0 -- time spent unjoined is not movement the avatar owes
        identity.reset() -- and the identity diffs re-upload
        guard.step('movementTick.uiModeMirrorTick', uiModeMirrorTick) -- finding 2584: the hold only: the line drops while the card or the chat is up
        return
    end
    local now = core.getRealTime()
    -- OUR OWN TELEPORT FIRST. The frame after a teleport lands, the sample in hand still
    -- describes the old place; reconciling to it before the jump detector below has run
    -- snapped the player straight back (and the detector then announced the old spot). Seen
    -- with every same-cell teleport: the client stayed put while its avatar went.
    if lastOwnPos ~= nil and (self.position - lastOwnPos):length2() > SNAP_DIST * SNAP_DIST then latestSelf = nil end
    -- Backlog 73: knockdown is not relayed by the engine, so while the peer reports the avatar
    -- knocked down (MP_SelfStats.kd) the owner kept walking and reconciliation rubber-banded
    -- them back. Zero the controls before the intent goes out: nobody walks lying down.
    if now < knockedUntil then
        self.controls.movement = 0
        self.controls.sideMovement = 0
        self.controls.jump = false
    end
    frameCorrX, frameCorrY, frameCorrZ = corrX, corrY, corrZ -- before this frame's correction
    -- OT3-278: each runs isolated (guard.step): a throw in identity.tick skipped the
    -- PlayerCellChange and the pose below, and one before equipRetryTick left `restoring` set.
    guard.step('movementTick.selfReconcileTick', selfReconcileTick) -- Phase 3: one correction per frame toward the newest peer pose
    guard.step('movementTick.inputTick', inputTick, now) -- Phase 3: raw intent to the peer, beside the pose stream
    guard.step('movementTick.identity.tick', identity.tick, now) -- M2: appearance/equipment/stats/inventory diff broadcasts
    guard.step('movementTick.identity.equipRetryTick', identity.equipRetryTick, now)
    guard.step('movementTick.uiModeMirrorTick', uiModeMirrorTick)
    guard.step('movementTick.deadGuardTick', deadGuardTick) -- OT3-278
    guard.step('movementTick.guiScaleTick', guiScaleTick)

    -- PlayerCellChange: immediately once Joined (before it we are invisible and receive no
    -- batches), then on every cell change -- AND on any single-frame position jump. A jump
    -- is a teleport (respawn in the same cell, a scripted move, console): the peer's avatar
    -- follows this event and the server opens the reconciliation grace window on it, so a
    -- teleport that stays inside the cell must announce too or the avatar keeps streaming
    -- the old spot and reconciliation drags the player straight back (s22: the respawned
    -- player could never walk away from their own corpse). 512 units/frame is far beyond
    -- any legitimate movement speed.
    local key = cellKey()
    local pos = self.position
    -- 256 (SNAP_DIST), not 512: a hop between them was silently undone -- the peer never
    -- followed, and the next samples snapped the player back. No legitimate movement covers
    -- 256 units in one frame (a fall at 1500 u/s is 75 at 20 fps, 150 at 10).
    local jumped = lastOwnPos ~= nil and (pos - lastOwnPos):length2() > SNAP_DIST * SNAP_DIST
    lastOwnPos = pos
    -- OT3-349: a quest script's Position / PositionCell on us inside one cell (telvosteleport,
    -- gnisiswarpdoor) is a jump the server saw no cause for. The engine keeps the latest script
    -- move of the player; drained every frame, named on the jump it explains.
    if mp.takeSelfScriptMove then
        local okM, m = pcall(mp.takeSelfScriptMove)
        if okM and type(m) == 'table' then
            m.at = now; selfScriptMove = m
            -- OT3-722: the post-login restore hold (global.lua) lets go of a script's move.
            core.sendGlobalEvent('mpPlayerScriptMoved', { cellKey = m.cellKey, x = m.x, y = m.y, z = m.z, script = m.script })
        end
    end
    -- Finding 025: a Recall / Intervention of us (the engine leaves the followers behind). Finding 1881: or a load door.
    if mp.takeSelfTeleport then
        local okL, l = pcall(mp.takeSelfTeleport)
        if okL and type(l) == 'table' then l.at = now; selfTeleport = l end
    end
    local hop = not jumped and key == lastCellKey and shared.doorHop(selfTeleport, key, pos.x, pos.y, pos.z, now) or nil
    if hop then jumped = true end
    -- NEVER ANNOUNCE THE ORIGIN. The engine reports (0,0,0) for a frame or two before the
    -- player is actually placed in the world, and the join-time cell change is sent the
    -- instant we are Joined -- so a player who then STANDS STILL leaves the server holding
    -- (0,0,0) as their position forever, because only movement updates it.
    --
    -- That is not cosmetic: the server hands a late-joining SIM PEER each player's stored
    -- position, and on the peer a PlayerCellChange TELEPORTS that player's avatar. A watcher
    -- who never moved was therefore teleported to the middle of the world when a peer
    -- restarted, and the avatar streams authoritative poses from there. Waiting a frame for
    -- a real position costs nothing; the cell change is re-sent on the next tick.
    local atOrigin = pos.x == 0 and pos.y == 0 and pos.z == 0
    -- OT3-1063 (finding 402): NOR THE DEFAULT START. A returning character is Joined while still
    -- standing at the game's default start (cell 0,0), seconds before the record's teleport home
    -- (global.lua restoreTick/restorePositionTick). Announced, the server saved cell 0,0 as their
    -- spot, anchored the peer there and showed them to everyone in it. Nothing about this
    -- session (cell, pose) goes out until the placement is done (global.lua placeDone), bounded.
    joinedSince = joinedSince or now
    if lastCellKey == nil and bootQuiet.holdAnnounce({ placePending = placePending(), joinedFor = now - joinedSince, system = mp.isSystem() }) then
        if not announceHeldSaid then announceHeldSaid = true; print('[mp] cell announcement held until the restore places us') end
        return
    end
    if key and not atOrigin and (key ~= lastCellKey or jumped) then
        local first = lastCellKey == nil -- finding 1441: the peer's body of us may still stand where the line died
        lastCellKey = key
        teleportSeq = inputSeq -- every state sample up to here describes the old place
        if jumped or first then
            teleportTo = { x = pos.x, y = pos.y, z = pos.z, until_ = now + TELEPORT_GRACE_S }
            latestSelf = nil -- the sample already in hand describes the old place: reconciling to it undoes the teleport
        end
        local scriptCause = jumped and shared.scriptJumpCause(selfScriptMove, key, pos.x, pos.y, pos.z, now) or nil
        if scriptCause then selfScriptMove = nil end
        local alone = shared.loneJump(selfTeleport, key, pos.x, pos.y, pos.z, now) or nil
        local light = alone and selfTeleport.light or nil -- OT3-2696: by an Intervention
        if not alone and not selfTeleport and not hop and not scriptCause and shared.flungUp(types, self, mp) then alone = true end -- finding 2810
        if alone or selfTeleport and selfTeleport.carries then selfTeleport = nil end
        mp.sendEvent('PlayerCellChange', { cellKey = key, x = pos.x, y = pos.y, z = pos.z, script = scriptCause, alone = alone, door = hop, light = light })
        core.sendGlobalEvent('mpCellTold', { cellKey = key }) -- finding 2522
        if travelWatch and (not travelWatch.until_ or now < travelWatch.until_) then
            -- Finding 152: only a trip the window SOLD (gold left, no script or lone jump).
            local drop = travelWatch.gold - goldCount()
            if shared.tripBought(drop, scriptCause, alone) then
                -- OT3-1063 (finding 038): per head -- the drop paid for our followers too.
                local fare = shared.perHeadFare(drop, travelWatch.followers)
                local hours = shared.travelHours(travelWatch.from, pos, travelWatch.exterior, core.getGMST('fTravelTimeMult'))
                core.sendGlobalEvent('mpSocial', { op = 'PartyTravel', state = travelWatch.cell, value = fare, hours = hours })
            end
            travelWatch = nil
        end
    end
    if travelWatch and travelWatch.until_ and now >= travelWatch.until_ then travelWatch = nil end

    -- Jump edge: send the same frame the jump control rises.
    local jumpCtl = self.controls.jump
    -- OT3-1063 finding 432: AND THE FRAME AN ATTACK STARTS. Friends see our swing from this bit, and a quick
    -- click between two poses never showed: the enemy lost health with nobody swinging at it.
    local useCtl = (self.controls.use or 0) ~= 0 and not uiModeOpen()
    if jumpCtl and not prevJumpCtl and shared.leavesGround(types, self, mp) then
        jumpQueued = true
        sendPose(now)
    elseif useCtl and not useLatches.pose then
        sendPose(now)
    elseif now - lastSend >= SEND_INTERVAL then
        local pos = self.position
        local yaw = self.rotation:getYaw()
        local moving = shared.poseChanged({ x = pos.x, y = pos.y, z = pos.z, yaw = yaw, pitch = self.rotation:getPitch(),
            flags = poseFlags() }, lastSentPose, function() return shared.aimsAlongLook(types, self) end)
        if moving or wasMoving then -- 'wasMoving and not moving' = the stop-edge send
            sendPose(now)
        end
        wasMoving = moving
    end
    useLatches.pose = useCtl
    prevJumpCtl = jumpCtl

    -- A CAST YOU CAN SEE (backlog 131): the use press in the spell stance is the cast. The
    -- server relays CombatCast to the cell and every observer's puppet plays MP_CastFx.
    local useCtl = (self.controls.use or 0) ~= 0
    if useCtl and not prevUseCtl and types.Actor.getStance(self) == types.Actor.STANCE.Spell then
        -- OT3-1063 (sp-with-friends 004): ...and the selected ENCHANTED ITEM or scroll, when no
        -- spell is selected. Only a spell was said, so a Recall ring or a scroll of Divine
        -- Intervention left no cast trace and its same-cell teleport was refused as a cheat.
        local cast = shared.pressedCast(function() return types.Actor.getSelectedSpell(self) end,
            function() return types.Actor.getSelectedEnchantedItem(self) end)
        if cast then core.sendGlobalEvent('mpCombatCast', cast) end
    end
    prevUseCtl = useCtl

    if now - lastPoseMirror >= POSE_MIRROR_INTERVAL then
        lastPoseMirror = now
        local p = self.position
        -- yaw: OT3-120, the party compass turns the bearing to a member by where we face.
        local okY, yaw = pcall(function() return self.rotation:getYaw() end)
        -- pitch and cam: OT3-955..958 (s990), a look A/B shot is a pose read back, not a
        -- command trusted: the body's pitch and what the camera really draws from (its mode
        -- and yaw/pitch; the idle vanity orbit turned the same named view by up to 180 deg).
        local okP, pitch = pcall(function() return self.rotation:getPitch() end)
        mp.set('pose', json.encode({ x = p.x, y = p.y, z = p.z, yaw = okY and yaw or nil,
            pitch = okP and pitch or nil, cam = poseCamMirror() }))
    end
end

-- Harness walk injection: overrides the omw input controls for the duration so the two
-- writers can't fight over self.controls (I.Controls.overrideMovementControls).
-- One frame of rotation control toward faceCmd (the face: hook), then hands the controls
-- back unless a walk is still running. Two frames: the first turns, the second zeroes the
-- change so a stale delta cannot keep spinning the player.
local faceCmd = nil
local faceApplied = false
local function faceTick()
    if not faceCmd then return end
    if not faceApplied then
        I.Controls.overrideMovementControls(true)
        local curYaw, curPitch = self.rotation:getYaw(), self.rotation:getPitch()
        local dyaw = faceCmd.yaw - curYaw
        while dyaw > math.pi do dyaw = dyaw - 2 * math.pi end
        while dyaw < -math.pi do dyaw = dyaw + 2 * math.pi end
        self.controls.yawChange = dyaw
        self.controls.pitchChange = faceCmd.pitch - curPitch
        faceApplied = true
        return
    end
    self.controls.yawChange = 0
    self.controls.pitchChange = 0
    if not walkCmd then I.Controls.overrideMovementControls(false) end
    faceCmd = nil
    faceApplied = false
end

local function pressTick()
    if pressUntil == 0 then return end
    if core.getRealTime() < pressUntil then
        self.controls.use = 1
    else
        self.controls.use = 0
        I.Controls.overrideCombatControls(false)
        pressUntil = 0
    end
end

local function walkTick()
    pressTick()
    if jumpFrames > 0 then
        jumpFrames = jumpFrames - 1
        self.controls.jump = jumpFrames > 0
        if jumpFrames == 0 and not walkCmd then I.Controls.overrideMovementControls(false) end
        if not walkCmd then return end
    end
    if not walkCmd then return end
    -- OT3-997: each frame of the walk, as the engine runs it (simFrameDt is 0 while paused).
    -- Isolated: the report must never cost the walk its controls.
    local okW, wr = pcall(require, 'scripts.mp.walkreport')
    if okW then
        local okM, mode = pcall(function() return I.UI.getMode() end)
        local okP, paused = pcall(core.isWorldPaused)
        pcall(wr.frame, simFrameDt, okM and mode or nil, okP and paused == true)
    end
    if core.getRealTime() >= walkCmd.stopAt then
        if okW then pcall(wr.stop, core.getRealTime()) end -- the report goes out at the end of this frame (walkReportTick)
        self.controls.movement = 0
        self.controls.sideMovement = 0
        -- Every posture bit off in the SAME frame as the stop: the stop is an edge-triggered
        -- input send, and it carries whatever the controls say right now (s145).
        self.controls.run = false
        self.controls.sneak = false
        self.controls.jump = false
        I.Controls.overrideMovementControls(false)
        walkCmd = nil
        return
    end
    self.controls.movement = walkCmd.dy
    self.controls.sideMovement = walkCmd.dx
    self.controls.run = walkCmd.run
    self.controls.sneak = walkCmd.sneak
end

-- HARNESS ONLY. Mirrors the merchant's purse so a scenario can assert on it. Polled rather
-- than pushed because the interesting moment is AFTER the server's canonical figure has been
-- applied back with setBarterGold, which happens on a network handler the scenario cannot see.
local nextBarterMirror = 0
local function barterMirrorTick()
    if not (barterTarget and barterTarget:isValid()) then return end
    local now = core.getRealTime()
    if now < nextBarterMirror then return end
    nextBarterMirror = now + 0.25
    local okg, g = pcall(function() return types.Actor.getBarterGold(barterTarget) end)
    if okg and type(g) == 'number' then mp.set('barterGold', tostring(math.floor(g))) end
end

local function testEquipTick()
    if not pendingTestEquip then return end
    local now = core.getRealTime()
    for _, item in ipairs(types.Actor.inventory(self):getAll()) do
        if item.recordId == pendingTestEquip.id then
            -- MERGE, do not replace: setEquipment takes the whole table, so equipping the
            -- arrows (slot 18) used to unequip the bow (slot 16) a moment after it was set.
            local eq = {}
            pcall(function() for slot, it in pairs(types.Actor.getEquipment(self)) do eq[slot] = it end end)
            eq[pendingTestEquip.slot] = pendingTestEquip.id
            types.Actor.setEquipment(self, eq)
            pendingTestEquip = nil
            return
        end
    end
    if now > pendingTestEquip.until_ then
        print('[mp] test equip timed out waiting for ' .. pendingTestEquip.id)
        pendingTestEquip = nil
    end
end

-- OT3-294: DOWNED, NOT DEAD. The client state lives in scripts/mp/downed.lua (pure, tested);
-- this is its wiring. The server owns the timers: what we keep is what it last said, mirrored
-- to the page as one JSON value (`downed`, the same window.omw.state bridge chat and the party
-- frame use) whenever it changes. The engine's own dead state still blocks movement, attack,
-- magic, items and the inventory while we are down; the page draws the overlay.
-- Existing game sounds only, through openmw.ambient (UI-level, no position).
local DOWNED_SOUNDS = {
    down = 'Health Damage', other_down = 'Health Damage', complete = 'restoration hit',
    bleedout = 'Spell Failure Restoration', help = 'mysticism hit', loop = 'restoration cast',
}
local downedUi -- part 3 state, below
local downedState = require('scripts.mp.downed').new({
    now = function() return core.getRealTime() end,
    send = function(name, body) mp.sendEvent(name, body) end,
    sound = function(kind)
        local okA, ambient = pcall(require, 'openmw.ambient')
        if not okA or not ambient then return end
        if kind == 'loop_start' then pcall(ambient.playSound, DOWNED_SOUNDS.loop, { loop = true, volume = 0.6 })
        elseif kind == 'loop_stop' then pcall(ambient.stopSound, DOWNED_SOUNDS.loop)
        elseif DOWNED_SOUNDS[kind] then pcall(ambient.playSound, DOWNED_SOUNDS[kind]) end
    end,
    publish = function(snap)
        mp.set('downed', json.encode(snap))
        -- OT3-294 part 3: the nameplate of a downed player reads "Downed".
        local st = {}
        for _, o in ipairs(snap.others or {}) do st[o.id] = o.held and 'Downed - being revived' or 'Downed' end
        downedUi.status = st
        downedUi.others = snap.others or {}
        if partyUi then partyUi.setDowned(downedUi.others); partyUi.setRevive(snap) end -- OT3-296 (parts 2-3; part 1: the revive HUD)
        -- The marker over each downed body: drawn by the engine UI as part of that player's
        -- nameplate (nameplates.lua markerText), anchored to the world there.
        if not plates and next(downedUi.others) and not mp.isSystem() then
            local ok, env = pcall(nameplates.engineEnv)
            if ok then plates = nameplates.new(env); plates.setEnabled(platesOn) end
        end
        if plates then plates.setStatus(nameplates.mergeStatus(st, downedUi.marks)); plates.setMarkers(downedUi.others) end
    end,
})
-- Part 3 state: the bodies in view (for the marker), the reviver's control override, the
-- Activate edge (toggle mode), the marker mirror's last value and cadence.
downedUi = { status = {}, others = {}, overridden = false, activateWas = false }
local downedJoined = false
-- OT3-294: THE DOWNED PLAYER LOOKS AROUND. The engine's death camera is third person
-- (worldimp.cpp useDeathCamera, from the death animation) and third person follows the body's
-- facing (camera.cpp rotateCameraToTrackingPtr), which a corpse never turns: the view froze.
-- Preview mode is the engine's free orbit (mousemanager.cpp: the look goes to
-- World::vanityRotateCamera, not to the body), so it is set while the server says we are down,
-- held there if the death animation's camera lands after us, with I.Camera's mode control off
-- (TogglePOV / vanity cannot take it back); on the stand-up the view we had while alive comes back.
-- OT3-1076: the same orbit over the body while a death is waited out (downedUi.death below).
local function downedCamera(dead)
    local okC, camera = pcall(require, 'openmw.camera')
    if not okC or not camera then return end
    local down = downedState.isDowned() or (downedUi.death ~= nil and downedUi.death.isWaiting())
    local okM, mode = pcall(camera.getMode)
    if not okM then return end
    -- Finding 2262: the view key between the death and the stand-up is a wish for the view after it.
    local okK, key = pcall(function() return input.getBooleanActionValue('TogglePOV') and not I.UI.getMode() end)
    if okK and key and not downedUi.camKey and (down or dead or downedUi.camOn or downedUi.camBack) then
        downedUi.camAlive = (downedUi.camAlive or camera.MODE.FirstPerson) == camera.MODE.FirstPerson and camera.MODE.ThirdPerson or camera.MODE.FirstPerson
        if downedUi.camBack then downedUi.camBack = downedUi.camAlive end
    end
    downedUi.camKey = okK and key
    if not down and not dead and not downedUi.camOn and not downedUi.camBack and (mode == camera.MODE.FirstPerson or mode == camera.MODE.ThirdPerson) then
        downedUi.camAlive = mode -- what to give back on the stand-up (the death camera is always 3rd)
    end
    if down then
        if not downedUi.camOn then
            downedUi.camOn = true
            downedUi.camBack = nil -- down again before the view was back
            downedUi.camPitched = false
            pcall(I.Camera.disableModeControl, 'mpdowned')
        end
        if mode ~= camera.MODE.Preview then pcall(camera.setMode, camera.MODE.Preview)
        elseif not downedUi.camPitched and downedUi.death ~= nil and downedUi.death.isWaiting() then
            -- OT3-1076: the camera stays ON the body. Preview orbits the head bone at the pitch
            -- the death left it (s1300 on fb7ea79e: 0.00, level), so once the body lay down it was
            -- below the frame for the whole minute: 30 s and 59 s showed only the shore. Tilted
            -- down once, on entry (Preview does not follow the body's rotation, so it holds; the
            -- mouse can still orbit it: Looking is not one of the held switches).
            downedUi.camPitched = true
            pcall(camera.setPitch, require('scripts.mp.deathwait').CAM_PITCH)
        end
    elseif downedUi.camOn then
        downedUi.camOn = false
        -- OT3-1076: level again before the mode goes back (the 3rd-person camera hands its pitch
        -- to the body: the respawned player would look at their feet).
        if downedUi.camPitched then downedUi.camPitched = false; pcall(camera.setPitch, 0) end
        -- Finding 2262: 1st person queues past the stand-up, and any other mode set meanwhile ends the queue. Camera.lua's slow turn
        -- around somebody who touched nothing for 30 s of the wait did, and then went on from the death camera's 3rd person. So its
        -- mode control stays off until the view is back. Nobody seen alive yet: the engine begins in 1st person.
        downedUi.camBack, downedUi.camBackTill = downedUi.camAlive or camera.MODE.FirstPerson, core.getRealTime() + 10
        pcall(camera.setMode, downedUi.camBack)
    elseif downedUi.camBack and not dead then
        -- Static or Vanity: something else has taken the view since, and keeps it.
        -- Not while the view key is down: Camera.lua would take the rest of that press for one of its own and turn the view back.
        if (mode == downedUi.camBack and not downedUi.camKey) or mode == camera.MODE.Static or mode == camera.MODE.Vanity or core.getRealTime() > downedUi.camBackTill then
            if mode == camera.MODE.Preview then pcall(camera.setMode, camera.MODE.ThirdPerson) end
            downedUi.camBack = nil
            pcall(I.Camera.enableModeControl, 'mpdowned')
        else
            pcall(camera.setMode, downedUi.camBack)
        end
    end
end
-- OT3-1076: "You have died." The wait before the respawn (scripts/mp/deathwait.lua): the server's
-- PlayerDeathWait starts it, MP_DoResurrect ends it. Morrowind's own message box over a dimmed
-- screen, the body's controls held off, game windows closed; chat (the page's hold) stays.
-- Mirrors deathWait (the state) and deathWaitDrawn (the texts on screen) for the scenarios (s1300).
-- On downedUi, not a new top-level local (player.lua is near Lua 5.4's 200-local limit).
downedUi.death = (function()
    local deathwait = require('scripts.mp.deathwait')
    local denv = nil
    local function dengine()
        if not denv and not mp.isSystem() then denv = deathwait.engineEnv() end
        return denv
    end
    local P = types.Player
    return deathwait.new({
        now = function() return core.getRealTime() end,
        text = function(code, args) return l10n.text(code, args) end,
        render = function(v)
            local e = dengine(); if e then e.render(v) end
            pcall(mp.set, 'deathWaitDrawn', json.encode({ title = v.title, line = v.line, secs = v.secs }))
        end,
        hide = function() if denv then denv.hide() end; pcall(mp.set, 'deathWaitDrawn', '') end,
        getSwitch = function(k)
            local ok, v = pcall(P.getControlSwitch, self, P.CONTROL_SWITCH[k])
            if ok then return v end
            return nil
        end,
        setSwitch = function(k, on) pcall(P.setControlSwitch, self, P.CONTROL_SWITCH[k], on) end,
        closeMode = function(mode) pcall(function() I.UI.removeMode(mode) end) end,
        -- OT3-1076: a resumed wait finds the body the join stood up at a sliver: it lies down again.
        layDown = function()
            pcall(function()
                if not types.Actor.isDead(self) then types.Actor.stats.dynamic.health(self).current = 0 end
            end)
        end,
        mirror = function(st) pcall(mp.set, 'deathWait', json.encode(st)) end,
        destroy = function() if denv then denv.destroy() end end,
    })
end)()
-- Finding 696: Almalexia's speech cut short by a friend's stage gives the controls back
-- (scripts/mp/controlhold.lua; asked by onQuestUpdate below).
downedUi.controlHold = require('scripts.mp.controlhold').new({
    getControls = function() return types.Player.getControlSwitch(self, types.Player.CONTROL_SWITCH.Controls) end,
    setControls = function(on) types.Player.setControlSwitch(self, types.Player.CONTROL_SWITCH.Controls, on) end,
    isWaiting = function() return downedUi.death.isWaiting() end,
    isCreating = function() return not types.Player.isCharGenFinished(self) end, -- finding 2143
})
-- OT3-296: on-screen touch controls (scripts/mp/touch.lua). The page sends touch:<op>; the
-- tick runs after playercontrols (mp.omwscripts is attached after the builtins) and before
-- movementTick, so the input sent to the server carries it like a key press.
local touchState = require('scripts.mp.touch').new({
    now = function() return core.getRealTime() end,
    activateTrigger = function(key) input.activateTrigger(key) end,
    -- OT3-505: nil on an engine baked before the binding; the page then keeps pressing keys.
    executeAction = mp.executeAction and function(op) return mp.executeAction(op) end or nil,
    -- OT3-995: nil on an engine without it; the page then answers a box with OK (Activate).
    answerMessageBox = mp.answerMessageBox and function(i) return mp.answerMessageBox(i) end or nil,
})
if mp.executeAction then pcall(mp.set, 'touchActions', '1') end
local function touchTick()
    if touchState.idle() then return end -- OT3-2700
    local okM, mode = pcall(function() return I.UI.getMode() end)
    local okC, ctl = pcall(types.Player.getControlSwitch, self, types.Player.CONTROL_SWITCH.Controls)
    local allowed = okM and mode == nil and not core.isWorldPaused() and okC and ctl == true
        and not downedState.isDowned()
    local okS, st = pcall(types.Actor.getStance, self)
    local S = types.Actor.STANCE
    touchState.tick({
        allowed = allowed,
        stance = okS and (st == S.Weapon and 'weapon' or st == S.Spell and 'spell') or 'none',
        ATTACK_ANY = self.ATTACK_TYPE.Any, ATTACK_NONE = self.ATTACK_TYPE.NoAttack,
    }, self.controls)
end
-- OT3-532: the stand-up on the peer's word (downed.lua newStandUp): MP_SelfStats resurrects,
-- this puts the peer's bar back on the first living frame if the resurrect's refill landed last.
local standUp = require('scripts.mp.downed').newStandUp()
local function standUpTick()
    if not standUp.isPending() then return end
    local okd, dead = pcall(types.Actor.isDead, self)
    local okh, cur = pcall(function() return types.Actor.stats.dynamic.health(self).current end)
    local hp = standUp.tick(okd and dead == true, okh and cur or nil, core.getRealTime())
    if hp then
        identity.rebaseBars()
        types.Actor.stats.dynamic.health(self).current = hp
    end
end
local function downedTick()
    local joined = mp.status().state == 'Joined'
    -- A new session forgets the old one's downs; the server re-sends what is true on join.
    if joined ~= downedJoined then downedJoined = joined; if not joined then downedState.reset() end end
    if not downedState.isOn() then
        if downedUi.overridden then downedUi.overridden = false; pcall(I.Controls.overrideCombatControls, false) end
        -- Finding 2262: every frame, or the view of the living is never noted and everybody stands up in 3rd person.
        if not mp.isSystem() then
            local okD, dead = pcall(types.Actor.isDead, self)
            downedCamera(okD and dead == true)
        end
        downedState.flush()
        return
    end
    local okD, dead = pcall(types.Actor.isDead, self)
    local pos = self.position
    local okY, yaw = pcall(function() return self.rotation:getYaw() end)
    -- Activate is a TRIGGER in this engine (omw/input/actionbindings.lua registers it with
    -- registerTrigger), not an action: getBooleanActionValue('Activate') throws "unknown key",
    -- which read as "let go" on the first frame of every hold. The raw engine action is what
    -- says the key is down (inputbindings.cpp isActionPressed).
    local okA, held = pcall(function() return input.isActionPressed(input.ACTION.Activate) end)
    held = okA and held == true
    local now = core.getRealTime()
    -- Toggle mode: a second press anywhere lets go (the module ignores the press that started it).
    if held and not downedUi.activateWas then downedState.activatePressed() end
    downedUi.activateWas = held
    local okS, stance = pcall(types.Actor.getStance, self)
    local okM, uiMode = pcall(function() return I.UI.getMode() end)
    local dctx = {
        dead = okD and dead == true,
        pos = pos and { x = pos.x, y = pos.y, z = pos.z } or nil,
        yaw = okY and yaw or 0,
        cellKey = cellKey(),
        activateHeld = held,
        uiMode = okM and uiMode or nil,
        -- DRAWING a weapon or spell (a stance change since the hold began -- one already out is
        -- fine), or swinging, lets go. The override below blocks the keys; this catches the rest.
        combat = (okS and stance ~= downedUi.stance0 and stance ~= types.Actor.STANCE.Nothing) or ((self.controls.use or 0) ~= 0),
        knocked = now < knockedUntil,
    }
    local cause = downedState.tick(dctx)
    -- OT3-278: every hold we end says why, with what this frame saw (the server logs the same
    -- cause as clientCause on downed.revive_cancel).
    if cause then
        print(string.format('[mp] downed: our hold ended: %s (held=%s uiMode=%s stance=%s/%s use=%s knocked=%s)',
            cause, tostring(held), tostring(dctx.uiMode), tostring(okS and stance), tostring(downedUi.stance0),
            tostring(self.controls.use), tostring(dctx.knocked)))
    end
    downedCamera(okD and dead == true)
    -- While we hold: no attack or cast, and walking speed at most.
    local reviving = downedState.reviving()
    if not reviving and okS then downedUi.stance0 = stance end
    if reviving ~= downedUi.overridden then
        downedUi.overridden = reviving
        pcall(I.Controls.overrideCombatControls, reviving)
    end
    if reviving then self.controls.run = false end
    downedState.flush()
end

-- One command from the page. Everything the overlays and the harness can ask for is a
-- string matched here; the caller acks each one back to the page (see pollCommands).
-- OT3-6: a release build answers only what the page itself sends. Everything else here is a
-- harness hook (give:, setlevel, quest:, killnpc: ...) that anyone with devtools could push, so
-- it runs only when the bake wrote scripts/mp/buildflags.lua (link-openmw.sh, OMW_TEST_HOOKS=1).
local TEST_HOOKS = (function()
    local ok, flags = pcall(require, 'scripts.mp.buildflags')
    return ok and type(flags) == 'table' and flags.testHooks == true
end)()
local PAGE_COMMANDS = { vis = true, leaving = true, chatx = true,
    pause = true, profile = true, social = true, uimode = true, where = true, plates = true,
    downed = true, revive = true, -- OT3-294
    touch = true, -- OT3-296: on-screen controls; only what the keys do (touch.lua)
    lang = true, -- OT3-721: the page's language for coded messages (l10n.lua)
    stuck = true, -- OT3-647: the player's own /stuck
    hud = true } -- OT3-296: party frame and compass in the engine GUI (partyui.lua)

-- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
-- OT3-404: the quest bot. 'bot:...' commands talk to an NPC, pick topics and choices and use the
-- service windows through the windows' own click handlers (scripts/mp/questbot.lua).
local questbot = require('scripts.mp.questbot').new({ mp = mp, core = core, types = types,
    nearby = nearby, self = self, I = I, json = json })
-- OT3-252 (s1010): 'pp:...' turns post-processing techniques on and off live, through the calls the
-- in-game post-processor HUD makes (scripts/mp/pptoggle.lua); mirrors ppResult and ppChain.
local pptoggle = require('scripts.mp.pptoggle').new({ mp = mp, json = json,
    pp = (function() local okP, p = pcall(require, 'openmw.postprocessing'); return okP and p or nil end)() })
-- @testhook end

local function dispatch(cmd)
    if type(cmd) ~= 'string' then return end
    if not TEST_HOOKS and not PAGE_COMMANDS[cmd:match('^[^:]*')] then return end
    -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
    local botCmd = cmd:match('^bot:(.+)$') -- OT3-404
    if botCmd then questbot.command(botCmd); return end
    local ppCmd = cmd:match('^pp:(.+)$') -- OT3-252
    if ppCmd then pptoggle.command(ppCmd); return end
    -- OT3-1008: 'vdpin:<units>|max|off' holds the dynamic view distance (viewdist.lua) for a
    -- renderer A/B (s989), or frees it again.
    local vdPin = cmd:match('^vdpin:(%w+)$')
    if vdPin then
        self:sendEvent('mpViewDistPin', { vd = tonumber(vdPin), max = vdPin == 'max', off = vdPin == 'off' })
        return
    end
    -- @testhook end
    -- OT3-294: the overlay's give-up hold (timed on the page, 2 s) and its Help button.
    local touchArg = cmd:match('^touch:(.*)$') -- OT3-296
    if touchArg then touchState.command(touchArg); return end
    -- OT3-647: /stuck in chat, or Social > Settings > Stuck?. Only the ask: the server refuses or
    -- times the hold, moves us (AdminTeleport) and says what happened on the server channel.
    if cmd == 'stuck' then pcall(function() mp.sendEvent('StuckRequest', {}) end); return end
    if cmd == 'downed:giveup' then downedState.giveUp(); return end
    if cmd == 'downed:help' then downedState.callHelp(); return end
    -- OT3-294: Settings > Revive: hold (default) or toggle, persisted by the page.
    -- OT3-294 touch: the page's Hold-to-revive button (before the mode match: 'press' is no mode).
    if cmd == 'revive:press' then downedState.pagePress(); return end
    local pageLetGo = cmd:match('^revive:release:(%a+)$')
    if pageLetGo then downedState.pageRelease(pageLetGo); return end
    local reviveMode = cmd:match('^revive:(%a+)$')
    if reviveMode then downedState.setMode(reviveMode); return end
    do
        -- Phase C: 'social:<Op>:<arg>'. The arg is a display NAME for FriendRequest and
        -- BlockAdd (what a player types) and an ACCOUNT KEY for everything else, matching
        -- the server contract.
        local sop, sarg = cmd:match('^social:([%a]+):(.*)$')
        if sop then
            -- OT3-450: the Players tab inspects by name, party and friend rows by acct.
            local inspectByName = sop == 'InspectName'
            if inspectByName then sop = 'InspectPlayer' end
            -- BY NAME, for everything that targets a PERSON. The panel only knows display
            -- names — the account key is the login identifier and is deliberately not on the
            -- wire — so it used to send a GUESS (the lowercased handle) for these, which stops
            -- being a real key the moment someone's handle differs from their login name. The
            -- server resolves names against its roster and the shared account index.
            local byName = (sop == 'FriendRequest' or sop == 'BlockAdd' or sop == 'FriendAccept'
                or sop == 'MuteAdd' or sop == 'ReportPlayer' or sop == 'WorldKick'
                or sop == 'PartyInvite' or sop == 'TradeRequest' or sop == 'TradeAccept'
                -- OT3-650: a fellowship's NAME for create, a person's for invite.
                or sop == 'FellowshipCreate' or sop == 'FellowshipInvite'
                or sop == 'DuelRequest' or inspectByName)
            -- The arg does NOT always belong in name/acct. PresenceMode reads `mode` and
            -- SetAvailability reads `state` on the server, so routing their argument into
            -- `acct` meant the server saw an empty value and refused with no_such_player --
            -- silently, because SocialResult is not surfaced. The privacy control had
            -- therefore never worked. Route by what each op actually reads.
            local FIELD = { PresenceMode = 'mode', SetAvailability = 'state', MentorOptIn = 'state', SetLfg = 'state', TradeOffer = 'payload', PvpFlag = 'state',
                MailCollect = 'id', MailReturn = 'id', MailDelete = 'id', -- OT3-650 mail
                FellowshipAccept = 'id', FellowshipDecline = 'id' } -- OT3-650: an invite is the fellowship's id
            local field = FIELD[sop]
            local body = { op = sop }
            if field then body[field] = sarg
            elseif byName then body.name = sarg
            else body.acct = sarg end
            -- ReportPlayer carries a reason after the name: 'social:ReportPlayer:<name>:<why>'.
            -- The name cannot contain ':' (validUsername), the reason may.
            if sop == 'ReportPlayer' then
                local n, why = sarg:match('^([^:]*):(.*)$')
                if n then body.name = n; body.reason = why end
            end
            -- OT3-650: 'social:MailSend:<character name>:<JSON letter>'. A character name has no ':'.
            if sop == 'MailSend' then
                local n, letter = sarg:match('^([^:]*):(.*)$')
                body.name = n or ''; body.payload = letter or ''; body.acct = nil
            end
            core.sendGlobalEvent('mpSocial', body)
        end

        -- The page's tab went to the background or came back (index.html visibilitychange):
        -- the server holds our pose streams to the newest frame and stands the avatar still.
        -- OT3-721: the page chose a language: coded lines from now on render in it.
        local lang = cmd:match('^lang:(%a+)$')
        if lang then l10n.setLang(lang); mp.set('lang', l10n.lang) end

        -- OT3-1063 finding 028: kept, and sent only to a Joined session (pagevis.lua); each new
        -- session is told a hidden tab in movementTick.
        local vis = cmd:match('^vis:(%a+)$')
        if vis then
            local tell = pagevis.said(visState, vis == 'hidden', mp.status().state == 'Joined')
            if tell ~= nil then mp.sendEvent('ClientVisibility', { hidden = tell }) end
        end
        -- Finding 1906: the loading screen is gone. A server that protects nobody meanwhile makes nothing of it.
        if cmd == 'picture' and mp.status().state == 'Joined' then
            mp.sendEvent('UiBusy', { busy = false, kind = 'loading' })
        end

        local uiWhich = cmd:match('^openui:(%a+)$')
        if uiWhich then core.sendGlobalEvent('mpOpenUi', { which = uiWhich }) end

        -- Test hook: switch the Social hub's tab. The harness cannot click, so without this
        -- the Worlds tab could only ever be verified by reading state, never by looking at
        -- what a player would actually see.
        local socialTab = cmd:match('^socialtab:(%a+)$')
        if socialTab then core.sendGlobalEvent('mpSocialTab', { tab = socialTab }) end

        -- Test hook: create a world through the same uplink the Worlds tab's button uses.
        -- The harness cannot type into the name field, so without this the create path
        -- could only be tested at the protocol level, never as the player experiences it.
        -- Test hook: press the Worlds tab's "join" button for a world by id. The harness
        -- cannot click, and the join path (disconnect + redial a different world) is the
        -- one thing about the tab a player would notice most if it were broken.
        -- Test hook: drop the transport without killing the server, so the AUTOMATIC redial
        -- can be observed. s92 kills the server instead; here the world must stay up,
        -- because the question is WHICH world the client comes back to.
        if cmd == 'netdrop' then core.sendGlobalEvent('mpNetDrop', {}) end

        -- Test hook for the multiplayer console gate. Goes through the engine's own
        -- executeAction(A_Console) — the same entry point the keybind uses — then mirrors
        -- what the ENGINE says about console state, so the assertion is on real state and
        -- not on how a screenshot looks.
        if cmd == 'console:request' then
            -- pcall BOTH halves: s49 read 'undefined' because requestConsole threw and the
            -- handler died before the mirror was written -- which reads exactly like a dead
            -- command channel. Whatever fails, the mirror now says something diagnosable.
            local ok, err = pcall(mp.requestConsole)
            if not ok then print('[mp] console request failed: ' .. tostring(err)) end
            local okOpen, open = pcall(mp.isConsoleOpen)
            mp.set('consoleOpen', okOpen and tostring(open) or ('error:' .. tostring(open)))
        end

        -- Character slot test hooks: the same uplinks the Characters tab uses.
        local ccName = cmd:match('^charcreate:(.+)$')
        if ccName then core.sendGlobalEvent('mpCharCreate', { name = ccName }) end
        local csId = cmd:match('^charswitch:(%w+)$')
        if csId then core.sendGlobalEvent('mpCharSwitch', { id = csId }) end
        -- leaving: the page's Exit button. A deliberate departure, said now (server
        -- onPlayerLeaving) rather than after the crash grace. Finding 404: through the global
        -- context, which sends the outbox's held one-shots first (net.leaving), then mirrors
        -- leaving=sent for the page to navigate on.
        if cmd == 'leaving' then core.sendGlobalEvent('mpLeaving', {}) end
        if cmd == 'chars' then core.sendGlobalEvent('mpChars', {}) end
        local text = cmd:match('^chat:(.*)$')
        if text and text ~= '' then
            core.sendGlobalEvent('mpChatSend', { text = text })
        end

        -- HTML overlays drive these through the same command channel. 'chatx:<channel>:<to>:
        -- <text>' carries the chat channel selector + whisper target; text is greedy (may
        -- contain colons). Empty `to` for non-whisper channels.
        local cxCh, cxTo, cxText = cmd:match('^chatx:([%a]+):([^:]*):(.*)$')
        if cxCh and cxText ~= '' then
            core.sendGlobalEvent('mpChatSend', { text = cxText, channel = cxCh, to = cxTo })
        end
        -- A freshly minted login ticket, handed down by the page before a rejoin. Not a
        -- secret the client did not already hold: it is minted from the same SSO session.
        local tkt = cmd:match('^mpticket:(.+)$')
        if tkt then core.sendGlobalEvent('mpSetTicket', { ticket = tkt }) end
        -- Online/Offline (the Social hub).
        local whereMode = cmd:match('^where:(%a+)$')
        if whereMode then core.sendGlobalEvent('mpWhere', { mode = whereMode }) end
        -- Availability toggle.
        local availState = cmd:match('^avail:(%a+)$')
        if availState then core.sendGlobalEvent('mpSocial', { op = 'SetAvailability', state = availState }) end
        -- Onboarding: pick the public handle. 'profile:<email>:<username>' — email first
        -- because a username can never contain ':' (validUsername) while an email can't
        -- either, and the email is echoed back from what the server already told us.
        local pEmail, pUser = cmd:match('^profile:([^:]*):(.+)$')
        if pUser then
            core.sendGlobalEvent('mpProfileSetup', { email = pEmail, username = pUser })
        end

        -- Cursor handshake for the HTML overlays: when the overlay opens it asks the engine to
        -- enter Interface mode (frees the mouse cursor + suspends game input, no pause); on
        -- close it restores. This is what lets clicking/typing in the HTML panel not also drive
        -- the game behind it.
        -- HARNESS ONLY. Opens a real barter window on the nearest living NPC so a scenario
        -- can exercise the SHARED PURSE end to end -- the one fix nothing else can reach,
        -- because a merchant's gold only moves through a GUI a bot has no other way to open.
        -- Nearest-NPC rather than a hardcoded id so the scenario does not depend on which
        -- cell the harness happens to start in.
        -- svc:open:<Mode>[:<recordId>] generalises it (backlog 34): Training, Travel,
        -- SpellCreation and Enchanting are the same service-window shape and each has its
        -- own shared-purse / skill / spell path a bot can only reach through the GUI.
        -- barter:open[:<recordId>] and barter:close stay as aliases of the Barter mode.
        -- <recordId> names the NPC instead of taking the nearest (the one a dlg: lock was
        -- taken on).
        local svcMode, wantMerchant
        if cmd == 'barter:open' then svcMode = 'Barter'
        else
            wantMerchant = cmd:match('^barter:open:(.+)$')
            if wantMerchant then svcMode = 'Barter'
            else
                svcMode, wantMerchant = cmd:match('^svc:open:(%a+):?(.*)$')
                if wantMerchant == '' then wantMerchant = nil end
            end
        end
        if svcMode and not SERVICE_MODES[svcMode] then
            mp.set('barterGold', 'bad-mode:' .. svcMode)
            svcMode = nil
        end
        if svcMode then
            local best, bestD2 = nil, nil
            -- nearby.actors, NOT cell:getAll(). getAll is a GLOBAL-script API; a player script
            -- is local and does not have it, so this read `attempt to call a nil value (method
            -- 'getAll')` -- and because it ran inside onFrame it took the whole handler down
            -- with it, which in OpenMW means player.lua's onFrame stops for the rest of the
            -- session. One unavailable method silently disabled the client's entire per-frame
            -- multiplayer subsystem, which is exactly the failure mode the Lua tests exist for.
            --
            -- nearby.actors is the local-script equivalent and is strictly better here anyway:
            -- it spans the LOADED cells rather than only the one the player stands in, so a
            -- merchant one cell over is still found.
            for _, obj in ipairs(nearby.actors) do
                -- OT3-2375 (s2033): a creature too when it is NAMED (Rerlas Mon's pack rat has a share).
                if (types.NPC.objectIsInstance(obj) or (wantMerchant and types.Creature.objectIsInstance(obj)))
                    and not types.Player.objectIsInstance(obj)
                    and (not wantMerchant or obj.recordId == wantMerchant) then
                    local okd, dead = pcall(function() return types.Actor.isDead(obj) end)
                    if okd and not dead then
                        local d2 = (obj.position - self.position):length2()
                        if not bestD2 or d2 < bestD2 then best, bestD2 = obj, d2 end
                    end
                end
            end
            if best then
                barterTarget = best
                pcall(function() I.UI.addMode(svcMode, { target = best }) end)
            else
                mp.set('barterGold', 'no-npc') -- say so rather than time out silently
            end
        end
        local closeMode = cmd == 'barter:close' and 'Barter' or cmd:match('^svc:close:(%a+)$')
        if closeMode then
            pcall(function() I.UI.removeMode(closeMode) end)
        end
        -- barter:sell:<recordId> / barter:buy:<recordId>: one item moves between the pack and
        -- the barterTarget's inventory and the merchant's purse moves by its value -- what the
        -- trade window does, on a bot that cannot click it. Global context, like give:/chest:,
        -- because a local script cannot touch another actor's inventory. The live container
        -- watch armed by barter:open reports the stock change; the purse delta goes on close.
        -- barter:buypaid:<recordId> also takes the price out of the pack (global.lua mpTestBarter).
        local tradeDir, tradeId = cmd:match('^barter:(sell):(.+)$')
        if not tradeDir then tradeDir, tradeId = cmd:match('^barter:(buy):(.+)$') end
        if not tradeDir then tradeDir, tradeId = cmd:match('^barter:(buypaid):(.+)$') end
        -- OT3-1063: share:give:<recordId> / share:take:<recordId>: one item between the pack and the
        -- companion of an open Companion window (svc:open:Companion:<recordId>); no purse moves.
        local shareDir, shareId = cmd:match('^share:(give):(.+)$')
        if not shareDir then shareDir, shareId = cmd:match('^share:(take):(.+)$') end
        if shareDir then tradeDir, tradeId = (shareDir == 'give') and 'sell' or 'buy', shareId end
        if tradeDir then
            if barterTarget and barterTarget:isValid() then
                core.sendGlobalEvent('mpTestBarter', { merchant = barterTarget, id = tradeId, sell = tradeDir == 'sell', pay = tradeDir == 'buypaid',
                    share = shareDir ~= nil })
            else
                print('[mp] barter:' .. tradeDir .. ': no barter window open (barter:open first)')
            end
        end

        -- HARNESS ONLY. Learns a dialogue topic and mirrors what this player knows, so a
        -- scenario can prove the whole path -- local discovery, relay, remote apply -- without
        -- retail dialogue. Topics are just record ids, so unlike companions or merchants this
        -- one feature IS testable against the demo content.
        -- LEARN IT THE WAY THE DIFF SEES IT. 'topic:' below calls addTopic, which marks a
        -- topic known but is invisible to journal(player).topics -- the collection the sync
        -- diffs -- so a scenario using it can never observe its own input (s75 measures
        -- exactly that). This one marks the topic locally learned so the real diff -> send ->
        -- relay -> apply path runs end to end.
        local diffTopic = cmd:match('^learntopic:(.+)$')
        if diffTopic then core.sendGlobalEvent('mpTestLearnTopic', { id = diffTopic }) end
        -- OPEN A UI MODE (ui:Map, ui:Inventory, ...). Added for the minimap investigation and
        -- kept because it is generally useful: the HUD minimap and the full Map WINDOW read
        -- the SAME per-cell texture through two different widgets, so opening the window is
        -- the cheapest way to tell a broken RENDER from a broken HUD widget. If the window
        -- draws the cell and the HUD panel does not, the texture has content and the fault is
        -- in the small widget; if both are blank, nothing is being drawn at all.
        local uiMode = cmd:match('^ui:(%a+)$')
        if uiMode then pcall(function() I.UI.addMode(uiMode) end) end
        local platesCmd = cmd:match('^plates:(%a+)$')
        if platesCmd then
            platesOn = platesCmd ~= 'off'
            if plates then plates.setEnabled(platesOn) end
        end
        -- OT3-296: in-play HUD pieces drawn by the engine GUI, on by default; 'hud:party|compass|revive:on|off'
        -- switches one (a QA switch: the page no longer has a setting for them).
        -- 'hud:giveup:on|off' is not a piece: the page's give-up hold started / ended, which the
        -- engine downed panel draws as a bar (reviveui.setGiveUp; mirrored as hud_giveup).
        local hudWhat, hudOn = cmd:match('^hud:(%a+):(%a+)$')
        if hudWhat and partyUi and partyUi.setEnabled(hudWhat, hudOn == 'on') then
            mp.set('hud_' .. hudWhat, hudOn == 'on' and 'on' or 'off') -- the scenarios read it back
        end
        local learnTopic = cmd:match('^topic:(.+)$')
        if learnTopic then
            -- SAY WHEN IT FAILS. addTopic looks the id up in the ESM store and THROWS if there
            -- is no such dialogue record -- a topic is a record, not just a string. Swallowing
            -- that made a scenario look like a broken sync when the topic simply did not exist
            -- in the loaded content.
            local ok, err = pcall(function() types.Player.addTopic(self, learnTopic) end)
            if not ok then print('[mp] addTopic ' .. tostring(learnTopic) .. ' failed: ' .. tostring(err)) end
        end
        if cmd == 'topics' then
            local names = {}
            pcall(function()
                for id in pairs(types.Player.journal(self).topics) do names[#names + 1] = id end
            end)
            table.sort(names)
            mp.set('topics', table.concat(names, ','))
        end

        local ui_mode = cmd:match('^uimode:(%a+)$')
        -- ADD, never SET (481). I.UI.setMode only QUEUES the engine push (uibindings.cpp
        -- _setUiModeStack is a delayed action) and leaves I.UI's own stack mirror to the
        -- engine's callback a frame later, so an 'off' drained in the SAME frame (T then Escape
        -- between two frames -- routine at browser frame rates, every time in the harness)
        -- found no 'Interface' in the mirror, removed nothing, queued nothing, and the engine
        -- sat in Interface with no overlay up: no movement, and the live "Escape twice" report.
        -- addMode records the mode in the mirror at once, so the off always finds it.
        if ui_mode == 'on' then pageHold = true; I.UI.addMode('Interface', { windows = {} })
        elseif ui_mode == 'off' then I.UI.removeMode('Interface') end
        if ui_mode == 'on' or ui_mode == 'off' then shared.pageUp = ui_mode == 'on' end -- finding 2584
        -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
        -- OT3-744 (s880): the map window alone, in the Interface mode that uimode:off removes.
        if ui_mode == 'map' then I.UI.addMode('Interface', { windows = { 'Map' } }) end
        -- OT3-2104 (s1786): maptile:<x>,<y>: the world map's picture of that cell ('' = not painted).
        local mapTileX, mapTileY = cmd:match('^maptile:(%-?%d+),(%-?%d+)$')
        if mapTileX then
            mp.set('mapTile', mapTileX .. ',' .. mapTileY .. '=' .. (mp.getWorldMapTile(tonumber(mapTileX), tonumber(mapTileY)) or ''))
        end
        -- @testhook end
        -- NO-OP ON PURPOSE. This used to try to stop the world behind the pre-chargen intro
        -- modal, first through UI modes (which never took effect: omw/ui.lua only recomputes
        -- the pause when the mode stack CHANGES, and uimode:on has already entered Interface
        -- mode by the time this arrives) and then through the 'Pause'/'Unpause' global events,
        -- which DID take effect — and that is the problem.
        --
        -- A real pause stops executeLocalScripts (engine.cpp:311), and the opening is driven
        -- entirely by Morrowind.esm's own mwscripts: the engine writes chargenstate exactly
        -- once (worldimp.cpp:336-342) and every decrement toward -1 is done by those scripts.
        -- Pausing therefore freezes character creation itself, and world-paused is also the
        -- first gate in playercontrols.lua's controlsAllowed(), so the player cannot move.
        --
        -- It is also unsafe as built: two independent callers share the tag 'mpintro' — the
        -- intro tour (index.html) and restoreHold's position-restore freeze — and restoreHold
        -- acts only on CHANGE while being polled solely from the loading screen's finish(),
        -- which stops polling once awaitRestore() returns false. Either caller's pause:off
        -- clears the other's pause, and a stopped poll leaves it set forever.
        --
        -- Accepted and dropped rather than left half-working. If the intro genuinely needs the
        -- world held, it needs its own tag per caller and a release that cannot be skipped —
        -- a design pass, not another retry. uimode:on already blocks movement via
        -- I.UI.getMode(), which is what the modal actually needs.
        local pause_mode = cmd:match('^pause:(%a+)$')
        if pause_mode == 'on' or pause_mode == 'off' then
            -- ponytail: accepted and ignored so callers do not error; delete the callers too
            -- if the intro stops asking for it.
        end
        if cmd == 'cam:3p' then -- visual scenarios: put own avatar in frame
            local camera = require('openmw.camera')
            camera.setMode(camera.MODE.ThirdPerson)
        end
        -- M2 test hooks. equip:<recordId>:<slot> grants (via global) then equips; sethp:<n>
        -- drives the death path (0 = die); applyrace:<race>:<head>:<hair> exercises the
        -- chargen rebuild for the identity scenarios.
        local grantId, grantSlot = cmd:match('^equip:([^:]+):(%d+)$')
        if grantId then
            core.sendGlobalEvent('mpGrantItem', { id = grantId })
            pendingTestEquip = { id = grantId, slot = tonumber(grantSlot), until_ = core.getRealTime() + 5 }
        end
        -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
        -- cam:round:<degrees>:<units>: the camera beside one's own body, 0 behind it, 180 before its face (s2005, OT3-1190).
        do
            local turn, far = cmd:match('^cam:round:(-?%d+):(%d+)$')
            if turn then
                local camera, view = require('openmw.camera'), require('openmw.interfaces').Camera
                view.disableModeControl('camround')
                view.disableStandingPreview('camround')
                view.setBaseThirdPersonDistance(tonumber(far))
                camera.setMode(camera.MODE.Preview)
                camera.setYaw(self.rotation:getYaw() + math.rad(tonumber(turn)))
                camera.setPitch(0)
            end
        end
        -- bars: health, magicka and fatigue on THIS engine, in hundredths, a running Fortify in `c` (s2085: the
        -- mirrors selfStats/selfFt/selfMagicka are the peer's word, and whole numbers).
        if cmd == 'bars' then
            local ok, v = pcall(function()
                local d, out = types.Actor.stats.dynamic, { t = core.getSimulationTime() } -- t: moves while the game runs (s2209)
                for k, f in pairs({ hp = d.health, mp = d.magicka, ft = d.fatigue }) do
                    out[k] = { c = math.floor(f(self).current * 100 + 0.5) / 100, b = math.floor(f(self).base * 100 + 0.5) / 100 }
                end
                return json.encode(out)
            end)
            mp.set('bars', ok and v or ('err:' .. tostring(v)))
        end
        -- unequip:<slot>: take off what a slot holds, the rest stays on (OT3-1085, s1313: the same
        -- character fights with its fists, then with a dagger, then with its fists again).
        local unSlot = cmd:match('^unequip:(%d+)$')
        if unSlot then
            local eq = {}
            pcall(function() for slot, it in pairs(types.Actor.getEquipment(self)) do eq[slot] = it end end)
            eq[tonumber(unSlot)] = nil
            pcall(types.Actor.setEquipment, self, eq)
        end
        -- @testhook end
        -- give:<recordId> puts one in the pack without equipping it; use:<recordId> uses it
        -- the way the inventory click does (drink a potion, read a scroll, light a torch).
        local giveId = cmd:match('^give:(.+)$')
        if giveId then core.sendGlobalEvent('mpGrantItem', { id = giveId }) end
        -- givecond:<recordId>:<n>: one ALREADY WORN, as a looted or picked-up item arrives. setcond:
        -- on a stack the server already holds a state for is a client-side LOWERING, which the
        -- Phase 4D one-writer rule ignores (wear is the peer's) -- the avatar's next report puts
        -- the old figure back (s428). A new stack's first state is the client's.
        local gcId, gcN = cmd:match('^givecond:(.+):([%d.]+)$')
        if gcId then core.sendGlobalEvent('mpGrantItem', { id = gcId, condition = tonumber(gcN) }) end
        local useId = cmd:match('^use:(.+)$')
        if useId then
            local item = types.Actor.inventory(self):find(useId)
            if item then core.sendGlobalEvent('UseItem', { object = item, actor = self })
            else print('[mp] use: not in the pack: ' .. useId) end
        end
        -- selectench:<recordId>: pick an enchanted item (a scroll) in the magic menu, so the
        -- next use in the spell stance casts it -- the player's own path to reading a scroll.
        local enchId = cmd:match('^selectench:(.+)$')
        if enchId then
            local item = types.Actor.inventory(self):find(enchId)
            if item then types.Actor.setSelectedEnchantedItem(self, item)
            else print('[mp] selectench: not in the pack: ' .. enchId) end
        end
        -- selected: what the use key would cast right now (the magic menu's selection).
        -- body: the engine's own view of our body -- swimming, on the ground, z, health.
        if cmd == 'body' then
            local ok, v = pcall(function()
                local swim = types.Actor.isSwimming and tostring(types.Actor.isSwimming(self)) or '?'
                local d = mp.drownState() or {}
                return string.format('swim=%s ground=%s z=%.0f hp=%.1f submerged=%s breath=%s god=%s wb=%s', swim,
                    tostring(types.Actor.isOnGround(self)), self.position.z, types.Actor.stats.dynamic.health(self).current,
                    tostring(d.submerged), tostring(d.breath), tostring(d.godmode), tostring(d.waterBreathing))
            end)
            mp.set('body', ok and v or ('err:' .. tostring(v)))
        end
        -- whoami: what character creation made of us -- name, race, class, birthsign (s176).
        if cmd == 'whoami' then
            local ok, v = pcall(function()
                local rec = types.NPC.record(self)
                local okb, sign = pcall(function() return types.Player.getBirthSign(self) end)
                return json.encode({ name = rec.name, race = rec.race, class = rec.class,
                    sign = okb and tostring(sign or '') or '' })
            end)
            mp.set('whoami', ok and v or ('err:' .. tostring(v)))
        end
        -- actives: the ids of our active spells right now (did the cast take?).
        if cmd == 'actives' then
            local ids = {}
            pcall(function() for _, sp in pairs(types.Actor.activeSpells(self)) do ids[#ids + 1] = tostring(sp.id) end end)
            table.sort(ids)
            mp.set('actives', table.concat(ids, ','))
        end
        -- countof:<record>: how many of it this body carries (OT3-300: s138 compares the owner's
        -- quiver with the avatar's and the record's after N shots).
        local countRec = cmd:match('^countof:(.+)$')
        if countRec then
            local ok, n = pcall(function() return types.Actor.inventory(self):countOf(countRec) end)
            mp.set('countOf', countRec .. '=' .. tostring(ok and n or -1))
        end
        if cmd == 'selected' then
            local ok, v = pcall(function()
                local ei = types.Actor.getSelectedEnchantedItem(self)
                if ei then return 'item:' .. tostring(ei.recordId) end
                local sp = types.Actor.getSelectedSpell(self)
                return sp and ('spell:' .. tostring(sp.id)) or 'none'
            end)
            mp.set('selected', ok and v or ('err:' .. tostring(v)))
        end
        if cmd == 'equiptest' then -- demo content has no items; global creates one
            core.sendGlobalEvent('mpTestItem', {})
        end
        local hp = cmd:match('^sethp:(-?[%d.]+)$')
        if hp then
            types.Actor.stats.dynamic.health(self).current = tonumber(hp)
        end
        -- setmp:<n>: what a cast (lower) or a restore-magicka potion (higher) does to the
        -- local bar; the avatar never casts, so this is the only writer of magicka (s113).
        local mpv = cmd:match('^setmp:(-?[%d.]+)$')
        if mpv then
            types.Actor.stats.dynamic.magicka(self).current = tonumber(mpv)
        end
        -- setskill:<id>:<n> / skillof:<id>: what training or use does to a skill's base, and a
        -- read of it (s132: a guest's progress comes home with them).
        -- setlevel:<n>: the character's level (a leveled-list scaling and progression probe).
        local lvl = cmd:match('^setlevel:(%d+)$')
        if lvl then pcall(function() types.Actor.stats.level(self).current = tonumber(lvl) end) end
        -- levelof: read it back (s153: the level must survive a second relog, backlog 404).
        if cmd == 'levelof' then
            local ok, v = pcall(function() return types.Actor.stats.level(self).current end)
            mp.set('levelOf', tostring(ok and v or -1))
        end
        -- OT3-776 (s936): the level bar. levelprog: 'p=<progress>;strength=<n>;combat=<n>;counts=<1|0>'
        -- (counts: Long Blade is a major or minor skill of the class, so its rise is counted).
        -- skillprog:<id>:<0..1>: a skill's progress toward its next point, so one real blow
        -- raises it. setclass:<id>: a stock class, the way character creation applies one.
        if cmd == 'levelprog' then
            local ok, s = pcall(function()
                local lv = types.Actor.stats.level(self)
                local cls = types.NPC.classes.record(types.NPC.record(self).class)
                local counts = 0
                for _, l in ipairs({ cls.majorSkills, cls.minorSkills }) do
                    for _, id in ipairs(l) do if id == 'longblade' then counts = 1 end end
                end
                return 'p=' .. tostring(lv.progress) .. ';strength=' .. tostring(lv.skillIncreasesForAttribute.strength)
                    .. ';combat=' .. tostring(lv.skillIncreasesForSpecialization.combat) .. ';counts=' .. counts
            end)
            mp.set('levelProg', ok and s or ('error=' .. tostring(s)))
        end
        local spId, spVal = cmd:match('^skillprog:([%w_]+):([%d.]+)$')
        if spId then
            pcall(function() types.NPC.stats.skills[spId](self).progress = math.min(tonumber(spVal), 0.999) end)
        end
        local clsId = cmd:match('^setclass:([%w_ ]+)$')
        if clsId then pcall(mp.applyChargen, { class = clsId }) end
        -- worldflags: this engine's teleporting and levitation switches, 'tele=1;lev=0' ('?' =
        -- unreadable), for s700 (OT3-651: Mournhold's rule is the player's in Mournhold only).
        if cmd == 'worldflags' then
            local function flag(fn)
                local ok, v = pcall(fn, self)
                return ok and (v and '1' or '0') or '?'
            end
            mp.set('worldFlags', 'tele=' .. flag(types.Player.isTeleportingEnabled) .. ';lev=' .. flag(types.Player.isLevitationEnabled))
        end
        local skId, skVal = cmd:match('^setskill:([%w_]+):(%d+)$')
        if skId then
            pcall(function() types.NPC.stats.skills[skId](self).base = tonumber(skVal) end)
        end
        local skRead = cmd:match('^skillof:([%w_]+)$')
        if skRead then
            local ok, v = pcall(function() return types.NPC.stats.skills[skRead](self).base end)
            mp.set('skillOf', tostring(ok and v or -1))
        end
        -- attrof:<id>: base/damage/modifier of an attribute. damageattr:<id>:<n>: what a Damage
        -- Attribute effect leaves behind once it has run (s159: it must survive a relog).
        local atRead = cmd:match('^attrof:([%w_]+)$')
        if atRead then
            local ok, v = pcall(function()
                local st = types.Actor.stats.attributes[atRead](self)
                return string.format('%g/%g/%g', st.base or 0, st.damage or 0, st.modifier or 0)
            end)
            mp.set('attrOf', ok and v or ('err:' .. tostring(v)))
        end
        -- setattr:<id>:<n>: what a level-up or a trainer does to an attribute's base (OT3-620:
        -- s446's endgame character climbs to it in steps the server's stat budget allows).
        local saId, saVal = cmd:match('^setattr:([%w_]+):(%d+)$')
        if saId then
            pcall(function() types.Actor.stats.attributes[saId](self).base = tonumber(saVal) end)
        end
        local dmgId, dmgN = cmd:match('^damageattr:([%w_]+):(%d+)$')
        if dmgId then
            pcall(function() types.Actor.stats.attributes[dmgId](self).damage = tonumber(dmgN) end)
        end
        -- sethpbase:<n>: what a level-up does to the maximum (s121).
        local hpb = cmd:match('^sethpbase:(-?[%d.]+)$')
        if hpb then
            types.Actor.stats.dynamic.health(self).base = tonumber(hpb)
        end
        -- setmpbase:<n>: the magicka maximum (an Intelligence gain). setmp: alone cannot fund a
        -- minted spell while the peer rules: the claim is capped at the base (~40 on a fresh
        -- character) and the avatar's bar comes back at 4 Hz, under the #391 cost of a 100x60
        -- self spell (s147/s156 in #105: "did not take", three presses).
        local mpb = cmd:match('^setmpbase:(-?[%d.]+)$')
        if mpb then
            types.Actor.stats.dynamic.magicka(self).base = tonumber(mpb)
        end
        local race, head, hair = cmd:match('^applyrace:([^:]+):([^:]+):([^:]*)$')
        if race then
            mp.applyChargen({ race = race, head = head, hair = hair, isMale = true })
        end
        -- M3 test hooks (world objects; all resolved in the GLOBAL script).
        local dropId = cmd:match('^drop:(.+)$')
        if dropId then core.sendGlobalEvent('mpDropItem', { id = dropId }) end
        -- setcond:<id>:<n> / itemstate:<id>: an item's own state (wear, charge, soul) -- what a
        -- drop must carry (s160). itemData is writable from the global script only.
        local condId, condN = cmd:match('^setcond:(.+):([%d.]+)$')
        if condId then core.sendGlobalEvent('mpSetItemCondition', { id = condId, condition = tonumber(condN) }) end
        -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
        -- OT3-439 (s466): an enchantment's charge and a gem's soul, as setcond:/givecond: do wear.
        -- setcharge:<id>:<n> / setsoul:<id>:<creatureId> write the FIRST stack of the record;
        -- givecharge:<id>:<n> / givesoul:<id>:<creatureId> grant one already in that state (a new
        -- stack's first state is the client's claim). The server takes a client's charge (the
        -- client alone casts from items) but never a soul it did not hand out itself (the peer
        -- fills gems; core/playerstate.ts): a soul set here stays on this engine.
        -- global.lua answers each set in the itemStateSet mirror (ok:/none:/fail:<id>).
        local chargeId, chargeN = cmd:match('^setcharge:(.+):([%d.]+)$')
        if chargeId then core.sendGlobalEvent('mpSetItemState', { id = chargeId, charge = tonumber(chargeN) }) end
        local soulId, soulOf = cmd:match('^setsoul:(.+):([^:]+)$')
        if soulId then core.sendGlobalEvent('mpSetItemState', { id = soulId, soul = soulOf }) end
        local gchId, gchN = cmd:match('^givecharge:(.+):([%d.]+)$')
        if gchId then core.sendGlobalEvent('mpGrantItem', { id = gchId, charge = tonumber(gchN) }) end
        local gsId, gsOf = cmd:match('^givesoul:(.+):([^:]+)$')
        if gsId then core.sendGlobalEvent('mpGrantItem', { id = gsId, soul = gsOf }) end
        -- contstates:<where>:<recordId> (OT3-972/975, s1030): every stack of a record inside a
        -- container or an actor ON THIS ENGINE, with its own state, in itemstates:'s form. <where>:
        -- 'chest' (the chest chest:spawn / chest:adopt / chest:open last named), a net id, or
        -- npc:<recordId> (the nearest content actor of that record: a merchant's stock). A read
        -- only; global.lua answers it in the contStates mirror.
        local csWhere, csId = cmd:match('^contstates:(npc:[^:]+):(.+)$')
        if not csWhere then csWhere, csId = cmd:match('^contstates:([^:]+):(.+)$') end
        if csWhere then core.sendGlobalEvent('mpTestContStates', { where = csWhere, id = csId }) end
        -- s2190 (findings 1523, 1524): several of one kind in the pack, told apart by condition.
        -- wearone:<id>:<n>: the one whose condition is nearest to n goes into the right hand, as a click on it does.
        -- wornis: what the right hand holds, '<id>/<condition>' or 'none', in the wornIs mirror.
        -- mendone:<id>:<n>:<to>:<tool>: one use of the tool brings that one to `to` (global.lua mpTestMend).
        do
            local woId, woN = cmd:match('^wearone:(.+):([%d.]+)$')
            if woId then
                local okW, errW = pcall(function()
                    local pick, off
                    for _, it in ipairs(types.Actor.inventory(self):findAll(woId)) do
                        local d = math.abs((types.Item.itemData(it).condition or 0) - tonumber(woN))
                        if not off or d < off then pick, off = it, d end
                    end
                    local eq = {}
                    for slot, it in pairs(types.Actor.getEquipment(self)) do eq[slot] = it end
                    eq[16] = pick
                    types.Actor.setEquipment(self, eq)
                end)
                if not okW then print('[mp] wearone: ' .. tostring(errW)) end
            end
            if cmd == 'wornis' then
                local okW, w = pcall(function()
                    local it = types.Actor.getEquipment(self)[16]
                    return it and (it.recordId .. '/' .. tostring(types.Item.itemData(it).condition)) or 'none'
                end)
                mp.set('wornIs', okW and w or ('err:' .. tostring(w)))
            end
            local meId, meN, meTo, meTool = cmd:match('^mendone:([^:]+):([%d.]+):([%d.]+):([^:]+)$')
            if meId then core.sendGlobalEvent('mpTestMend', { id = meId, from = tonumber(meN), to = tonumber(meTo), tool = meTool }) end
            -- rechargeone:<id>:<to>:<gem> (s2206): one filled gem brings the item's charge to `to`; Azura's Star is emptied, any other is gone.
            local reId, reTo, reGem = cmd:match('^rechargeone:([^:]+):([%d.]+):([^:]+)$')
            if reId then core.sendGlobalEvent('mpTestRecharge', { id = reId, to = tonumber(reTo), gem = reGem }) end
        end
        -- @testhook end
        -- itemstate: the first stack; itemstates: every stack of the record, `;`-joined with
        -- its count first (s163: does a spent lockpick stay spent; #234: did a split land).
        local allStates, stateId = cmd:match('^itemstate(s?):(.+)$')
        if stateId then
            local out = {}
            pcall(function()
                for _, item in ipairs(types.Actor.inventory(self):getAll()) do
                    if item.recordId == stateId then
                        local d = types.Item.itemData(item)
                        local one = string.format('%s/%s/%s', tostring(d and d.condition), tostring(d and d.enchantmentCharge), tostring(d and d.soul))
                        if allStates == 's' then one = tostring(item.count) .. 'x' .. one end
                        out[#out + 1] = one
                        if allStates ~= 's' then break end
                    end
                end
            end)
            mp.set(allStates == 's' and 'itemStates' or 'itemState', #out > 0 and table.concat(out, ';') or 'none')
        end
        local takeNet = cmd:match('^takenet:(%d+)$')
        if takeNet then core.sendGlobalEvent('mpTakeNet', { netId = tonumber(takeNet) }) end
        if cmd == 'chest:spawn' then core.sendGlobalEvent('mpSpawnChest', {}) end
        local spawnRec = cmd:match('^scriptspawn:(.+)$') -- OT3-278 (test builds: global hook)
        if spawnRec then core.sendGlobalEvent('mpTestScriptSpawn', { recordId = spawnRec }) end
        -- chest:adopt:<recordId>: the nearest content container of that record becomes the chest
        -- chest:open / chest:put / chesttake work on (OT3-179, s690: a rented room's stash).
        local adoptRec = cmd:match('^chest:adopt:(.+)$')
        if adoptRec then core.sendGlobalEvent('mpTestAdoptChest', { id = adoptRec }) end
        -- chest:pick: the adopted chest's lock opens the way a lockpick or an Open spell opens it
        -- (no script, nothing sent here): chest:open first, so the activation's lock watch reports
        -- it as the character's own hand unlock (OT3-1619: mwscript:<chest>:Unlock is a quest
        -- fact of the runner's world, which a party follower shares by design).
        if cmd == 'chest:pick' then core.sendGlobalEvent('mpTestChestPick', {}) end
        -- chest:locked: mirror whether the adopted chest is locked on THIS engine (chestLocked).
        -- OT3-1619 (s1564): what finding 150 broke is the follower's own engine showing the
        -- anchor's pick; the server serves an ordinary chest's contents whatever its lock.
        if cmd == 'chest:locked' then core.sendGlobalEvent('mpTestChestLocked', {}) end
        local openNet = cmd:match('^chest:open:?(%d*)$')
        if openNet then core.sendGlobalEvent('mpChestOpen', { netId = tonumber(openNet) }) end
        local putId = cmd:match('^chest:put:(.+)$')
        if putId then core.sendGlobalEvent('mpChestPut', { id = putId }) end
        -- netId FIRST (may be empty = "my own chest"): record ids can contain colons
        -- (dynamic records are named like "Generated:0x0").
        local takeChestNet, takeId = cmd:match('^chesttake:(%d*):(.+)$')
        if takeId then
            core.sendGlobalEvent('mpChestTake', { id = takeId, netId = tonumber(takeChestNet) })
        end
        -- OT3-2475 (s2140): ghosttest:<ghost|real|cham>:<x>,<y>,<z>,<yaw>:<record>, ghosttest:clear, and
        -- ghosttest:look:<0|1> for the old and the new look of a ghost.
        local gtKind, gtX, gtY, gtZ, gtYaw, gtRec = cmd:match('^ghosttest:(%a+):([%d.-]+),([%d.-]+),([%d.-]+),([%d.-]+):(.+)$')
        if gtKind then
            core.sendGlobalEvent('mpTestGhost', { kind = gtKind, record = gtRec,
                x = tonumber(gtX), y = tonumber(gtY), z = tonumber(gtZ), yaw = tonumber(gtYaw) })
        end
        if cmd == 'ghosttest:clear' then core.sendGlobalEvent('mpTestGhost', { kind = 'clear' }) end
        local gtLook = cmd:match('^ghosttest:look:([01])$')
        if gtLook then core.sendGlobalEvent('mpTestGhost', { look = gtLook == '1' }) end
        -- M5: hit a player (hitp:<playerId>:<dmg>) or an NPC (hitn:<recordId>:<dmg>).
        local hitPid, hitPdmg = cmd:match('^hitp:(%d+):([%d.]+)$')
        if hitPid then
            core.sendGlobalEvent('mpTestHit', { playerId = tonumber(hitPid), damage = tonumber(hitPdmg) })
        end
        local hitRec, hitNdmg = cmd:match('^hitn:(.+):([%d.]+)$')
        if hitRec then
            core.sendGlobalEvent('mpTestHit', { record = hitRec, damage = tonumber(hitNdmg) })
        end
        -- OT3-1163 (s1320): hitnet:<netId>:<dmg> -- a blow at ONE named runtime actor, dead or
        -- alive here: what a player whose screen kept a corpse standing sends.
        local hitNet, hitNetDmg = cmd:match('^hitnet:(%d+):([%d.]+)$')
        if hitNet then
            core.sendGlobalEvent('mpTestHit', { net = tonumber(hitNet), damage = tonumber(hitNetDmg) })
        end
        -- UNARMED variant. Morrowind's hand-to-hand damages FATIGUE, not health, and the engine
        -- fills only one of the two -- so without a way to send this shape no scenario could
        -- reproduce the server dropping every unarmed swing. Separate command rather than an
        -- argument on hitn: record ids may contain colons, so the existing pattern cannot take
        -- another field on the end without becoming ambiguous.
        local hitFatRec, hitFatDmg = cmd:match('^hitnfat:(.+):([%d.]+)$')
        if hitFatRec then
            core.sendGlobalEvent('mpTestHit',
                { record = hitFatRec, damage = tonumber(hitFatDmg), channel = 'fatigue' })
        end
        -- M5: CAST a damaging spell at an NPC (castat:<recordId>:<magnitude>). Distinct from
        -- hitn: that is the melee path; this one goes through spelleffects.cpp.
        -- OT3-1538 (s1581): castspellat:<spellId>:<recordId> -- the same magic path with a NAMED
        -- shared spell (retail `light`, a Target spell its caster never receives), so the peer
        -- applies it to the NPC it holds (combat.lua MP_CombatSpellHit).
        local csSpell, csRec = cmd:match('^castspellat:([^:]+):(.+)$')
        if csSpell then
            core.sendGlobalEvent('mpTestCastAt', { record = csRec, spell = csSpell })
        end
        local castRec, castMag = cmd:match('^castat:(.+):([%d.]+)$')
        if castRec then
            core.sendGlobalEvent('mpTestCastAt', { record = castRec, magnitude = tonumber(castMag) })
        end
        -- castp:<playerId>:<magnitude>: the same magic path at another PLAYER's puppet (s116).
        local castPid, castPMag = cmd:match('^castp:(%d+):([%d.]+)$')
        if castPid then
            core.sendGlobalEvent('mpTestCastAt', { playerId = tonumber(castPid), magnitude = tonumber(castPMag) })
        end        -- healp:<playerId>: a helper HEALS a friend -- a beneficial Restore Health at their
        -- puppet. Crosses the PvP veto (help, not harm) and lands on the owner's avatar.
        local healPid = cmd:match('^healp:(%d+)$')
        if healPid then
            core.sendGlobalEvent('mpTestCastAt', { playerId = tonumber(healPid), beneficial = true })
        end

        -- selfcast:<spellId>: what casting a spell on yourself does locally -- an active spell
        -- on the player's own body (a summon, a buff). The avatar receives it through
        -- PlayerActiveSpells and the peer acts on it (s115).
        local selfSpell = cmd:match('^selfcast:(.+)$')
        if selfSpell then core.sendGlobalEvent('mpTestSelfCast', { id = selfSpell }) end
        -- learnspell:<spellId>: know it and select it, so the use key in the spell stance
        -- casts it through the engine's own path (a real cast carries an activeSpellId, which
        -- the effect mirror needs; the selfcast hook above bypasses that and never reaches the
        -- avatar -- fine for a local effect, wrong for proving the mirror).
        -- mintspell:<effect>:<magnitude>:<seconds>: a self spell of one effect at its price, learned
        -- and selected (see global.lua mpMintSpell); the id lands in the 'mintedSpell' mirror.
        local mEff, mMag, mDur = cmd:match('^mintspell:([%w_]+):(%d+):(%d+)$')
        if mEff then
            core.sendGlobalEvent('mpMintSpell', { effect = mEff, magnitude = tonumber(mMag), duration = tonumber(mDur) })
        end
        local learnId = cmd:match('^learnspell:(.+)$')
        if learnId then
            pcall(function()
                types.Actor.spells(self):add(learnId)
                types.Actor.setSelectedSpell(self, learnId)
            end)
        end
        -- dispel:<spellId>: end one of our own active spells (levitation off mid-air = a fall
        -- the engine measures, unlike a teleport; s147).
        local dispelId = cmd:match('^dispel:(.+)$')
        if dispelId then
            -- By RECORD: an active spell is keyed by a generated instance id, so remove(recordId)
            -- silently did nothing and the player kept flying after the "dispel" (s147).
            pcall(function()
                local spells = types.Actor.activeSpells(self)
                for _, sp in pairs(spells) do
                    if sp.id == dispelId and sp.activeSpellId then spells:remove(sp.activeSpellId) end
                end
            end)
        end
        local killNpc = cmd:match('^killnpc:(.+)$')
        if killNpc then core.sendGlobalEvent('mpKillNpc', { id = killNpc }) end
        -- setenabled:<recordId>:<0|1>: a dialogue result's Disable/Enable on our copy (s206).
        local enRec, enOn = cmd:match('^setenabled:(.+):([01])$')
        if enRec then core.sendGlobalEvent('mpTestSetEnabled', { id = enRec, on = enOn == '1' }) end
        -- activate:<recordId>: the hand's Activate on the nearest content object of that record
        -- (a lever, a crank, a chest), through the engine's own activation (s211).
        -- OT3-1629 (s1567): dispose: presses the open loot window's Dispose of Corpse (test builds).
        if cmd == 'dispose' then core.sendGlobalEvent('mpTestDisposeCorpse', {}) end
        local actRec = cmd:match('^activate:(.+)$')
        if actRec then core.sendGlobalEvent('mpTestActivate', { id = actRec }) end
        -- objpose:<recordId>: publish objPose for the nearest ref of that record (s225, OT3-307).
        local poseRec = cmd:match('^objpose:(.+)$')
        if poseRec then core.sendGlobalEvent('mpTestObjPose', { id = poseRec }) end
        -- mwscript:<recordId>:<line>: one MWScript line on the nearest content ref of that
        -- record, run as that ref's dialogue result would run it (s209). The record id holds no
        -- ':'; the line may.
        local msRec, msLine = cmd:match('^mwscript:([^:]+):(.+)$')
        if msRec then core.sendGlobalEvent('mpTestRunScript', { id = msRec, line = msLine }) end
        -- OT3-1578: mwscriptas:<scriptId>:<recordId>:<line>: the same line run as that script (a
        -- client-class script's Cast on a puppet is an order for the holder: s1481 leg 7).
        local asScript, asRec, asLine = cmd:match('^mwscriptas:([^:]+):([^:]+):(.+)$')
        if asScript then core.sendGlobalEvent('mpTestRunScript', { id = asRec, line = asLine, scope = asScript }) end
        -- OT3-469 (s780): the quick keys and map notes a relog must keep, set through the same
        -- engine bindings the restore uses. quickkey:<1-9>:<item|spell|magicitem|none>[:<id>]
        -- assigns one key (the other eight as the engine holds them); mapnote:<text> adds a
        -- custom map note at the player's spot in this cell; uiprobe mirrors both, as the engine
        -- reads them now (window.omw.state.quickKeys / mapNotes, JSON). The bindings queue their
        -- write to the end of the frame: probe a frame or more later.
        local qkSlot, qkKind, qkId = cmd:match('^quickkey:([1-9]):(%a+):?(.*)$')
        if qkSlot then
            local kinds = { item = 0, spell = 1, magicitem = 2, none = 3 }
            local t = kinds[qkKind]
            if not (t and mp.getQuickKeys and mp.setQuickKeys) or (t ~= 3 and qkId == '') then
                print('[mp] quickkey: refused ' .. cmd .. (mp.setQuickKeys and '' or ' (no binding)'))
            else
                local keys = identity.quickKeyList(mp.getQuickKeys())
                keys[tonumber(qkSlot)] = t == 3 and { type = 3 } or { type = t, id = qkId }
                mp.setQuickKeys(keys)
                print('[mp] quickkey: ' .. qkSlot .. ' = ' .. qkKind .. ' ' .. qkId)
            end
        end
        local noteText = cmd:match('^mapnote:(.+)$')
        if noteText then
            if not (mp.getMapNotes and mp.setMapNotes) then print('[mp] mapnote: no binding')
            else
                local notes = identity.mapNoteList(mp.getMapNotes())
                local p = self.position
                notes[#notes + 1] = { cell = tostring(self.cell.id), x = p.x, y = p.y, note = noteText }
                mp.setMapNotes(notes)
                print('[mp] mapnote: ' .. noteText .. ' in ' .. tostring(self.cell.id))
            end
        end
        if cmd == 'uiprobe' then
            mp.set('quickKeys', json.encode(mp.getQuickKeys and identity.quickKeyList(mp.getQuickKeys()) or {}))
            mp.set('mapNotes', json.encode(mp.getMapNotes and identity.mapNoteList(mp.getMapNotes()) or {}))
        end
        -- gscript:<script id>[:<nonce>]: publish a global script's running flag and locals, the
        -- nonce echoed so a read knows its own answer (OT3-614, s427).
        local gsId, gsNonce = cmd:match('^gscript:([^:]+):?(.*)$')
        if gsId then core.sendGlobalEvent('mpTestGlobalScript', { id = gsId, nonce = gsNonce }) end
        -- lscript:<recordId>[:<nonce>]: publish the local script state of the nearest content ref
        -- of that record (OT3-619, s590's failure reports).
        local lsId, lsNonce = cmd:match('^lscript:([^:]+):?(.*)$')
        if lsId then core.sendGlobalEvent('mpTestLocalScript', { id = lsId, nonce = lsNonce }) end
        if cmd == 'door:toggle' then core.sendGlobalEvent('mpDoorToggle', {}) end
        -- door:enter: walk through the nearest LOAD door, the way a player does (s117).
        if cmd == 'door:enter' then core.sendGlobalEvent('mpDoorEnter', {}) end
        local lockLevel = cmd:match('^door:lock:(%d+)$')
        if lockLevel then core.sendGlobalEvent('mpDoorLock', { level = tonumber(lockLevel) }) end
        if cmd == 'door:unlock' then core.sendGlobalEvent('mpDoorUnlock', {}) end
        -- door:scriptlock:<n> / door:scriptunlock: the object changes with nothing sent, as a
        -- quest script's Lock/Unlock does; the cell poll must carry it (s158).
        local scriptLock = cmd:match('^door:scriptlock:(%d+)$')
        if scriptLock then core.sendGlobalEvent('mpDoorLock', { level = tonumber(scriptLock), silent = true }) end
        if cmd == 'door:scriptunlock' then core.sendGlobalEvent('mpDoorUnlock', { silent = true }) end
        -- countname:<display name>: count by the record's NAME. A record minted in another
        -- world arrives here under a different local id (M7 maps server ids per world), so
        -- counting by id across a world switch asks for something that does not exist (s127).
        local countName = cmd:match('^countname:(.+)$')
        if countName then
            local n = 0
            pcall(function()
                for _, item in ipairs(types.Actor.inventory(self):getAll()) do
                    local okn, name = pcall(function() return item.type.record(item).name end)
                    if okn and name == countName then n = n + item.count end
                end
            end)
            mp.set('countName', tostring(n))
        end
        -- loot:<corpseRecord>:<itemId>: what the game window's take does -- the corpse is
        -- activated (the watch arms), then the item moves into our pack LOCALLY and the diff
        -- reports it, unlike chesttake/takenet which ask the server directly (s913).
        local lootRec, lootItem = cmd:match('^loot:([^:]+):(.+)$')
        if lootRec then core.sendGlobalEvent('mpTestLoot', { record = lootRec, item = lootItem }) end
        -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
        -- count:* (s2380): every record in the pack and how many, in the packAll mirror.
        if cmd == 'count:*' then
            local all = {}
            pcall(function()
                for _, item in ipairs(types.Actor.inventory(self):getAll()) do all[item.recordId] = (all[item.recordId] or 0) + item.count end
            end)
            mp.set('packAll', json.encode(all))
            return
        end
        -- @testhook end
        local countId = cmd:match('^count:(.+)$')
        if countId then
            local ok, n = pcall(function()
                return types.Actor.inventory(self):countOf(countId)
            end)
            mp.set('count', tostring(ok and n or -1))
        end
        -- M7/M8 hooks (all resolved in the GLOBAL script).
        local restHours = cmd:match('^rest:([%d.]+)$')
        if restHours then core.sendGlobalEvent('mpTestRest', { hours = tonumber(restHours) }) end
        -- sleep:<hours>: the real thing (the wait dialog's loop: heal + advance, per hour),
        -- not the clock-only rest above. OT3-714: one hour per frame with GetPCSleep held, so
        -- the scripts that act on a sleeping player run (sleephook.lua); `slept` is mirrored
        -- when the sleep ENDS (the hours slept: fewer when a WakeUpPC cut it short), -1 when
        -- the binding is missing. Each hour's raise is BANKED, never measured (backlog 460).
        local sleepHours = cmd:match('^sleep:(%d+)$')
        if sleepHours then sleepHook.start(tonumber(sleepHours)) end
        -- The engine's rest verdict (bit 4 = enemies nearby): does a fight the peer runs
        -- against us count as one on THIS screen? -1 when the binding is missing.
        if cmd == 'canrest' then
            local ok, v = pcall(function() return mp.canRest() or -1 end)
            mp.set('canRest', tostring(ok and v or -1))
        end
        local recName = cmd:match('^mkrec:(.+)$')
        if recName then core.sendGlobalEvent('mpTestRecord', { name = recName }) end
        local localRec = cmd:match('^mklocal:(.+)$')
        if localRec then
            core.sendGlobalEvent('mpTestRecord', { name = localRec, noRegister = true })
        end
        local spellName = cmd:match('^mkspell:(.+)$')
        if spellName then core.sendGlobalEvent('mpTestSpell', { name = spellName }) end
        local enchName = cmd:match('^mkench:(.+)$')
        if enchName then core.sendGlobalEvent('mpTestEnchanted', { name = enchName }) end
        local weatherIdx = cmd:match('^weather:(%d+)$')
        if weatherIdx then core.sendGlobalEvent('mpTestWeather', { index = tonumber(weatherIdx) }) end
        -- M6 quest-layer hooks (all resolved in the GLOBAL script).
        local questId, questStage = cmd:match('^quest:(.+):(%d+)$')
        if questId then
            core.sendGlobalEvent('mpTestQuest', { id = questId, stage = tonumber(questStage) })
        end
        local gvarName, gvarValue = cmd:match('^gvar:([^:]+):(-?[%d.]+)$')
        if gvarName then
            core.sendGlobalEvent('mpTestGlobal', { name = gvarName, value = tonumber(gvarValue) })
        end
        -- snapto:<x>,<y>,<z> — put the player somewhere specific in the CURRENT cell. Some
        -- behaviour can only be tested at conversational distance: a guard's pursuit needs the
        -- engine's own line-of-sight and awareness checks to pass, and those fail at the range
        -- two NPCs happen to spawn apart, so the test has to close the gap itself.
        -- onGround: the z a scenario hard-codes is a guess, and a guess UNDER the terrain
        -- (s170's SPOT z=512 sits 360 u below the LAND surface at 872) drops the body
        -- through the heightfield to the sea, where it swims at z=-121 for the rest of the
        -- run (fresh14/fresh15, backlog 482). Native OpenMW falls exactly the same way; the
        -- engine's own fix is the teleport's onGround option, which lifts a position to the
        -- LAND height and traces it down onto whatever stands there. tpz: and the
        -- reconciliation snap stay free: one measures a fall on purpose, the other places a
        -- physics-ruled pose that may be levitating.
        local snX, snY, snZ = cmd:match('^snapto:(-?[%d.]+),(-?[%d.]+),(-?[%d.]+)$')
        if snX then
            core.sendGlobalEvent('mpSelfSnap',
                { x = tonumber(snX), y = tonumber(snY), z = tonumber(snZ), onGround = true })
        end
        -- takeowned: pick up the nearest item in this cell that BELONGS to someone -- a theft,
        -- through the same activation the hand uses, with the owner in the room (s125).
        if cmd == 'takeowned' then core.sendGlobalEvent('mpTestTakeOwned', {}) end
        -- takeref:<recordId> | takeref:* | takeref:#<objectId>: pick up a placed CONTENT item
        -- (Fargoth's ring, a quest note) through the same activation the hand uses -- the
        -- ObjectTakeRequest path OT3-165 makes per character. '*' = the nearest carriable
        -- content item, unowned first; '#<id>' = exactly that object (s201).
        local takeRefArg = cmd:match('^takeref:(.+)$')
        if takeRefArg then core.sendGlobalEvent('mpTestTakeRef', { arg = takeRefArg }) end
        local bountyN = cmd:match('^bounty:(%d+)$')
        if bountyN then core.sendGlobalEvent('mpTestBounty', { n = tonumber(bountyN) }) end
        -- jail: what the guard's "Go to jail" choice does (mp.goToJail = World::goToJail).
        if cmd == 'jail' then
            mp.goToJail()
        end
        local facId, facRank = cmd:match('^faction:([^:]+):(%d+)$')
        if facId then
            core.sendGlobalEvent('mpTestFaction', { id = facId, rank = tonumber(facRank) })
        end
        -- factionexpel:<id>: what PCExpell does (a crime against a member): OT3-650's s841.
        local facExpel = cmd:match('^factionexpel:([^:]+)$')
        if facExpel then core.sendGlobalEvent('mpTestFaction', { id = facExpel, expel = true }) end
        local mvRec, mvName, mvVal = cmd:match('^mvar:([^:]+):([^:]+):(-?[%d.]+)$')
        if mvRec then
            core.sendGlobalEvent('mpTestMemberVar',
                { id = mvRec, name = mvName, value = tonumber(mvVal) })
        end
        -- follow:<recordId>: what a recruiting dialogue result ("AIFollow player") does on the
        -- recruiting player's own client -- stacks Follow on the local copy of the NPC. The
        -- companion chain (companion.lua -> ActorAI claim -> holder) takes it from there (s114).
        local followRec = cmd:match('^follow:(.+)$')
        if followRec then core.sendGlobalEvent('mpTestFollow', { id = followRec }) end
        -- escort:<record>:x,y,z / travel:<record>:x,y,z: the other two dialogue results
        -- ("AIEscort player 0 x y z", "AITravel x y z") stacked on the local copy (s123, s124).
        local escRec, ex, ey, ez = cmd:match('^escort:(.+):(-?[%d.]+),(-?[%d.]+),(-?[%d.]+)$')
        if escRec then core.sendGlobalEvent('mpTestFollow', { id = escRec, escort = { x = tonumber(ex), y = tonumber(ey), z = tonumber(ez) } }) end
        local trvRec, tx, ty, tz = cmd:match('^travel:(.+):(-?[%d.]+),(-?[%d.]+),(-?[%d.]+)$')
        if trvRec then core.sendGlobalEvent('mpTestFollow', { id = trvRec, travel = { x = tonumber(tx), y = tonumber(ty), z = tonumber(tz) } }) end
        local probeRec = cmd:match('^followprobe:(.+)$')
        if probeRec then core.sendGlobalEvent('mpTestFollow', { id = probeRec, probe = true }) end
        if cmd == 'dlg:release' then
            core.sendGlobalEvent('mpDialogueClosed', {})
        else
            local dlgId = cmd:match('^dlg:(.+)$')
            if dlgId then core.sendGlobalEvent('mpTestDialogue', { id = dlgId }) end
        end
        -- Harness: teleport self vertically (tpz:<dz>). Rides the same mpSelfSnap global
        -- hop reconciliation's hard snap uses, so it exercises the true self-teleport path:
        -- the jump detector announces it, the avatar follows, and (for a positive dz) the
        -- avatar FALLS on the peer -- which is what s60-avatar-bars measures.
        -- Harness: hold the attack (use) bit for <ms> so the peer's avatar swings (s67).
        local atkMs = cmd:match('^attack:(%d+)$')
        if atkMs then forceUseUntil = core.getRealTime() + tonumber(atkMs) / 1000 end
        -- Harness: draw the weapon (the stance rides the input, so the avatar draws too) and
        -- face a point -- an archer's shot on the peer is aimed by the avatar's yaw and pitch,
        -- which are ours. The camera FOLLOWS the player's rotation (camera.cpp
        -- rotateCameraToTrackingPtr), not the reverse, so this goes through the rotation
        -- controls the mouse would drive; applied by faceTick under the movement override.
        -- Angles as the engine's own aim (pathfinding.hpp getZAngleToDir / getXAngleToDir).
        if cmd == 'stance:weapon' then pcall(function() types.Actor.setStance(self, types.Actor.STANCE.Weapon) end) end
        if cmd == 'stance:spell' then pcall(function() types.Actor.setStance(self, types.Actor.STANCE.Spell) end) end
        if cmd == 'stance:none' then pcall(function() types.Actor.setStance(self, types.Actor.STANCE.Nothing) end) end
        local fx, fy, fz = cmd:match('^face:(-?[%d.]+),(-?[%d.]+),(-?[%d.]+)$')
        if fx then
            local p = self.position
            local dx, dy, dz = tonumber(fx) - p.x, tonumber(fy) - p.y, tonumber(fz) - (p.z + 100) -- the arrow leaves the hand, not the eye
            local len = math.sqrt(dx * dx + dy * dy + dz * dz)
            -- atan2(dx, dy) written out: math.atan(y, x) is two-argument only in Lua 5.4 (the
            -- browser); LuaJIT (the peer) silently drops the second argument.
            local yaw = (dy > 0 and math.atan(dx / dy)) or (dy < 0 and math.atan(dx / dy) + (dx >= 0 and math.pi or -math.pi))
                or (dx > 0 and math.pi / 2) or (dx < 0 and -math.pi / 2) or 0
            faceCmd = { yaw = yaw, pitch = len > 0 and -math.asin(dz / len) or 0 }
        end
        local tdz = cmd:match('^tpz:(-?[%d.]+)$')
        if tdz then
            local pos = self.position
            core.sendGlobalEvent('mpSelfSnap', { x = pos.x, y = pos.y, z = pos.z + tonumber(tdz) })
        end
        -- walk:<dx>,<dy>,<ms>[:run|:sneak] -- the optional mode is what a friend's puppet is
        -- expected to show (s145); jump queues one jump edge on the next frame.
        local dx, dy, ms, mode = cmd:match('^walk:(-?[%d.]+),(-?[%d.]+),(%d+):?(%a*)$') -- mode: run | sneak (a levitating body climbs by LOOKING up and walking: face: then walk:)
        if dx then
            walkCmd = {
                dx = tonumber(dx),
                dy = tonumber(dy),
                run = mode == 'run',
                sneak = mode == 'sneak',
                stopAt = core.getRealTime() + tonumber(ms) / 1000,
            }
            -- OT3-997: followed frame by frame and reported (walkReport) when it ends.
            pcall(function() require('scripts.mp.walkreport').begin(core.getRealTime(), self.position,
                { dx = tonumber(dx), dy = tonumber(dy), ms = tonumber(ms) }) end)
            I.Controls.overrideMovementControls(true)
        end
        local pressMs = cmd:match('^press:(%d+)$')
        if pressMs then
            pressUntil = core.getRealTime() + tonumber(pressMs) / 1000
            I.Controls.overrideCombatControls(true)
        end
        if cmd == 'jump' then
            jumpFrames = 4 -- held ~3 frames, released on the 4th
            I.Controls.overrideMovementControls(true)
        end
        -- Test hook (backlog 256): spend a level on three attributes, the level-up dialog's
        -- OK button without the dialog (mp.applyLevelup over MWMechanics::applyLevelup).
        local levelAttrs = cmd:match('^levelup:(.+)$')
        if levelAttrs then
            local attrs = {}
            for a in levelAttrs:gmatch('[^,]+') do attrs[#attrs + 1] = a end
            mp.applyLevelup(attrs)
        end
    end
end

-- THE PAGE'S COMMANDS, EVERY FRAME, EVERY ONE ACKED. The page queues {id, text}; the engine
-- hands the whole queue over at once, so a burst never overwrites itself, and each command
-- is run under pcall and answered with an 'ack' event carrying its id -- a throwing handler
-- reports itself instead of silently killing every command after it in the same frame.
local function pollCommands()
    -- THE PAGE BRIDGE IS OPTIONAL, AND THIS RUNS FIRST. mp.pollCommands is a browser binding;
    -- a headless engine has no page, and an engine built before the bridge existed has no
    -- binding at all. Unguarded, that threw on the very first frame -- and because this call
    -- is the first line of onFrame, it took walkTick, testEquipTick, barterMirrorTick AND
    -- movementTick down with it for the entire session, at 20 errors a second. A sim peer in
    -- that state answers the wire but never reports itself, so it never takes a cell and
    -- nothing drives the NPCs, which reads as "authority is broken" and is nothing of the
    -- kind. An optional convenience must not be able to stop a player reporting movement.
    local raw = mp.pollCommands()
    if type(raw) ~= 'string' or raw == '' then return end
    local okDecode, list = pcall(json.decode, raw)
    if not okDecode or type(list) ~= 'table' then return end
    for _, c in ipairs(list) do
        local okRun, err = pcall(dispatch, c.text)
        if not okRun then print('[mp] command failed: ' .. tostring(c.text) .. ': ' .. tostring(err)) end
        mp.emit('ack', json.encode({ id = c.id, ok = okRun, detail = okRun and '' or tostring(err) }))
    end
end

-- Multiplayer never pauses the LOCAL world when a menu is open. Pausing only your own client
-- would freeze your view while the server-authoritative sim and every other player keep
-- moving — and we want one uniform feel in every world, so the pause menu, the
-- Social hub, inventory, dialogue, the map, etc. all leave the world running. This flips the
-- default in scripts/omw/ui.lua (every mode pauses) off for all modes. The modePause table it
-- writes is per-session and not persisted, so we re-apply on every init and load. Only the MP
-- content loads this script, so the offline demo/single-player still pauses as normal.
local function disableMenuPause()
    for _, mode in pairs(I.UI.MODE) do
        I.UI.setPauseOnMode(mode, false)
    end
end

-- OT3-447 (combat #9): A WEAPON SKILL GROWS FROM THE AVATAR'S HIT. This engine's swing hits an
-- AI-off puppet and is cancelled (puppet.lua onHitIntercept); the peer's avatar swings for real
-- and its successful hit comes back as MP_SelfSkillUse (avatar.lua, `mpForwarded`). The local
-- roll's own successful-hit use is dropped, so the skill follows the blow that landed, once.
local WEAPON_SKILL_HIT = { shortblade = true, longblade = true, bluntweapon = true, axe = true, spear = true,
    marksman = true, handtohand = true }
local function weaponUseGate(skillid, params)
    if mp.isSystem() or not WEAPON_SKILL_HIT[skillid] then return end
    if type(params) == 'table' and (params.useType or 0) == 0 and params.mpForwarded ~= true then return false end
end
pcall(function()
    if I.SkillProgression and I.SkillProgression.addSkillUsedHandler then
        I.SkillProgression.addSkillUsedHandler(guard.hook('player.weaponUseGate', weaponUseGate))
    end
end)

local script = {
    engineHandlers = {
        onInit = disableMenuPause,
        onLoad = disableMenuPause,
        -- M6: the ONLY quest-layer signal that is player-context-only. Forward it to the
        -- global hub (scripts/mp/quests.lua), which owns the journal cache + echo guard.
        onQuestUpdate = function(questId, stage)
            if not mp.isSystem() then pcall(downedUi.controlHold.onStage, questId, stage) end -- finding 696
            identity.lookAtPackNow() -- finding 1382
            -- OT3-283: read NOW, inside the script run that wrote the journal (the global
            -- event lands next frame, after the run's causer has ended). 0 off the peer.
            local okBy, by = pcall(function() return mp.currentCauser and mp.currentCauser() or 0 end)
            core.sendGlobalEvent('mpQuestUpdate', { questId = questId, stage = stage,
                by = (okBy and type(by) == 'number' and by > 0) and by or nil })
        end,
        -- (An IIFE for the counter: no new top-level local.)
        onKeyPress = (function()
            local keyCount = 0
            return function(key)
                -- INPUT DIAGNOSTIC. "Player cannot attack" / "escape must be pressed twice" were
                -- reported from live play, and s64-real-input shows keys reaching the PAGE and no
                -- engine action firing. This mirror answers the next question: does the ENGINE
                -- deliver key events to scripts at all? If it does, input arrives and something
                -- downstream (control switches, GUI mode) is swallowing it; if it does not, the
                -- break is between the browser and SDL.
                mp.set('lastKey', tostring(key.symbol or key.code or '?'))
                -- OT3-326: and HOW MANY: a count the harness can hold still across a chat with an
                -- input method (s991: a romaji W, A, S or T that reached the game while composing).
                keyCount = keyCount + 1
                mp.set('keyCount', tostring(keyCount))
                mp.set('uiMode', tostring(I.UI.getMode() or 'none'))
                -- OT3-159: no chat key here. T is Rest/Wait (A_Rest) and must reach the game; the
                -- page opens chat on Enter itself, before the engine sees the key.
            end
        end)(),
        -- OT3-278: each step runs isolated (as global.lua's tickStep): one that throws every
        -- frame must not take movementTick -- cell changes, poses, input -- down with it. A
        -- failure is logged per step at most once per 5 s. (An IIFE: no new top-level local.)
        onFrame = (function()
            local function step(name, fn)
                local ok, err = pcall(fn)
                if not ok then guard.log('onFrame step', name, err) end -- '[mp] onFrame step <name> failed'
            end
            -- OT3-943: our own interior's water, as THIS game shows it (a lever we pulled moved
            -- it), said to the server for our avatar on the peer (ownwater.lua). Only once the
            -- server has our cell (lastCellKey), never on the peer.
            local ownwater = require('scripts.mp.ownwater')
            -- OT3-997: A WALK THAT WENT NOWHERE SAYS WHY. When a harness walk's controls are
            -- released, the engine's own position (not the pose mirror) and what could hold the
            -- body this frame go out as walkReport (walkreport.lua names the verdict); handle.walk
            -- prints it with its failure. s198 on 4a2a73a7 failed six walks with nothing on record.
            local walkreport = require('scripts.mp.walkreport')
            local function walkReportTick()
                if not walkreport.due() then return end
                local now = core.getRealTime()
                local A = types.Actor
                local function try(fn) local ok, v = pcall(fn); if ok then return v end return nil end
                local okM, mode = pcall(function() return I.UI.getMode() end)
                local pos = self.position
                local near = nil
                pcall(function()
                    for _, o in ipairs(nearby.actors) do
                        if o.id ~= self.id then
                            local ddx, ddy = o.position.x - pos.x, o.position.y - pos.y
                            local d = math.sqrt(ddx * ddx + ddy * ddy)
                            if math.abs(o.position.z - pos.z) < 200 and (not near or d < near.d) then
                                near = { d = math.floor(d * 10 + 0.5) / 10, dx = math.floor(ddx * 10 + 0.5) / 10,
                                    dy = math.floor(ddy * 10 + 0.5) / 10, id = tostring(o.recordId) }
                            end
                        end
                    end
                end)
                local rep = walkreport.finish(now, pos, {
                    ui = okM and mode or nil,
                    worldPaused = try(core.isWorldPaused) == true,
                    pageHold = pageHold,
                    yaw = try(function() return self.rotation:getYaw() end),
                    holds = {
                        dead = try(function() return A.isDead(self) end) == true or nil,
                        downed = try(function() return downedState.isDowned() end) == true or nil,
                        paralyzed = try(function() return A.activeEffects(self):getEffect('paralyze').magnitude > 0 end) == true or nil,
                        knocked = (now < knockedUntil or try(function() return mp.isKnockedDown(self) end) == true) or nil,
                        enc = try(function() return math.floor(A.getEncumbrance(self) + 0.5) end),
                        cap = try(function() return math.floor(A.getCapacity(self) + 0.5) end),
                        controls = try(function() return types.Player.getControlSwitch(self, types.Player.CONTROL_SWITCH.Controls) end),
                        ground = try(function() return A.isOnGround(self) end),
                        fatigue = try(function() return math.floor(A.stats.dynamic.fatigue(self).current + 0.5) end),
                    },
                    near = near,
                    mirrorAge = now - lastPoseMirror,
                })
                if rep then mp.set('walkReport', json.encode(rep)) end
            end
            -- OT3-1076: the death wait's notice, lock and window guard, and the orbit over the body.
            -- Real time, not the frame's dt: the countdown runs in a menu too (the Escape menu).
            local deathWaitAt = core.getRealTime()
            local function deathWaitTick()
                local t = core.getRealTime()
                local rdt = t - deathWaitAt
                deathWaitAt = t
                local dw = downedUi.death
                if not dw or not dw.isWaiting() then return end
                local okM, mode = pcall(function() return I.UI.getMode() end)
                pcall(dw.update, rdt, { mode = okM and mode or nil, pageHold = pageHold })
                pcall(downedCamera, true)
            end
            local function ownWaterTick()
                if mp.isSystem() then return end
                local key = cellKey()
                if not key or key ~= lastCellKey then return end
                local c = self.cell
                local body = ownwater.tick(core.getRealTime(), key,
                    { exterior = c.isExterior, hasWater = c.hasWater, level = c.waterLevel })
                if body then
                    pcall(mp.sendEvent, 'CellWater', body)
                    pcall(mp.set, 'ownWater', string.format('%s|%.0f', body.cellKey, body.level)) -- the harness reads it (s943)
                end
            end
            return function(dt) -- runs while paused too — the harness must not stall in menus
                if plates then -- OT3-99 (plates off: only the OT3-294 downed markers); timed for the frame-cost check
                    local t0 = core.getRealTime()
                    pcall(plates.update, dt)
                    local t1 = core.getRealTime()
                    pcall(plates.mirror, t1 - t0, t1, function(k, v) mp.set(k, v) end, json.encode)
                end
                if partyUi and not partyUi.mirrored then -- OT3-296: each piece's switch as it starts (on), for the scenarios
                    partyUi.mirrored = true
                    for _, w in ipairs({ 'party', 'compass', 'revive' }) do
                        local piece = ({ party = partyUi.frame, compass = partyUi.compass, revive = partyUi.revive })[w]
                        pcall(mp.set, 'hud_' .. w, piece and piece.enabled and 'on' or 'off')
                    end
                end
                if partyUi and partyUi.active() then step('partyUi', function() partyUi.update(dt) end) end -- OT3-296
                if partyUi and partyUi.map then step('partyMap', function() partyUi.map.update(core.getRealTime()) end) end -- OT3-744
                simAcc = simAcc + (dt or 0) -- 0 while paused: a menu simulates nothing
                simFrameDt = dt or 0
                step('pollCommands', pollCommands)
                step('sleepHook', sleepHook.tick) -- OT3-714: one hour of the sleep: hook per frame
                -- OT3-278 (state F9): the restore gate, isolated like every other step
                step('restoreGate', function() restoregate.tick(core.getRealTime(), identity.phase2Runs()) end)
                step('faceTick', faceTick)
                step('walkTick', walkTick)
                step('testEquipTick', testEquipTick)
                step('barterMirrorTick', barterMirrorTick)
                -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
                step('questbotTick', questbot.tick) -- OT3-404
                -- @testhook end
                step('touchTick', touchTick) -- OT3-296: after the commands, before the input is sent
                step('movementTick', movementTick)
                step('walkReportTick', walkReportTick) -- OT3-997: after the pose mirror, so mirrorAge is this frame's
                step('ownWaterTick', ownWaterTick) -- OT3-943: after the cell change is sent
                step('downedTick', downedTick) -- OT3-294
                step('standUpTick', standUpTick) -- OT3-532
                step('deathWaitTick', deathWaitTick) -- OT3-1076
            end
        end)(),
    },
    eventHandlers = {
        -- Finding 082: a member who followed the leader's strider or boat spends the trip's hours
        -- as the Travel window spent them for the leader (travelwindow.cpp: rest(hours, true) and
        -- advanceTime(hours)). The clock's jump reaches the server as our rest (world.lua), and
        -- what the rest healed is banked into the claim, as the sleep: hook's hours are.
        MP_TravelRest = function(data)
            local hours = math.max(0, math.min(math.floor(tonumber(data and data.hours) or 0), 24))
            if hours <= 0 or not mp.restHours then return end
            local ok, healed = pcall(mp.restHours, hours, true)
            if ok and type(healed) == 'table' then identity.bankGain(healed) end
        end,
        -- OT3-278: COMBAT VOICES COME FROM THE HOLDER. The peer's engine runs the real AI, which
        -- rolls iVoiceAttackOdds per swing and picks the line (DialogueManager::say) -- to a
        -- headless engine. It tells Lua which info it picked (luamanagerimp onDialogueResponse);
        -- the peer relays exactly that line as ActorSay, so every viewer hears the same shout.
        DialogueResponse = function(data)
            -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
            pcall(questbot.onResponse, data) -- OT3-404: which INFO answered the bot's click
            -- @testhook end
            -- finding 436: a menu this line opened or answered (cutmenu.lua)
            if type(data) == 'table' and (data.type == 'greeting' or data.type == 'topic') and not mp.isSystem() then
                local okA, npc = pcall(function() return data.actor.recordId end)
                if okA and npc then
                    core.sendGlobalEvent('mpDialogueLine', { npc = npc, kind = data.type, record = data.recordId, info = data.infoId })
                end
            end
            if not (type(data) == 'table' and data.type == 'voice') then return end
            local rec = type(data.recordId) == 'string' and data.recordId:lower() or ''
            -- OT3-510: our OWN witness's "Thief!" is not read here: the engine notes the
            -- witnessed theft itself ('theftseen', avatars.lua), since say() skips a witness
            -- already speaking and the raise went untagged.
            if not mp.isSystem() then return end
            -- 'thief', 'intruder': a witness the peer told to shout at an avatar (actors.lua MP_CrimeShout)
            if rec ~= 'attack' and rec ~= 'hit' and rec ~= 'flee' and rec ~= 'thief' and rec ~= 'intruder' then return end
            pcall(function()
                for _, info in ipairs(core.dialogue.voice.records[rec].infos) do
                    if info.id == data.infoId then
                        if info.sound then
                            core.sendGlobalEvent('mpVoiceNote', { actor = data.actor, file = info.sound, text = info.text, rec = rec })
                        end
                        return
                    end
                end
            end)
        end,
        -- OT3-294: DOWNED IS NOT DEAD. The engine holds a downed body dead, and when its death
        -- animation ends (~5 s) it fires Died, which the builtin music script answers with the
        -- death music (data-mw scripts/omw/music/music.lua). mp.omwscripts is attached after
        -- the builtins, so this handler runs first; false stops the event there. A real death
        -- (no PlayerDowned about us) still plays it.
        Died = function()
            if downedState.isDowned() then return false end
        end,
        -- OT3-273: whose story we are in. MP_PartyState is ALSO handled by social.lua (the
        -- party mirror); neither returns false, so both run.
        MP_PhaseShift = pwOnShift,
        MP_PartyState = pwOnPartyState,
        -- OT3-278: the party frame (2 s, OTHER members: playerId, hp {cur, base}, busy) colours
        -- their plates and gives them a health bar. social.lua mirrors the same event to the page.
        MP_PartyUpdate = function(data)
            local m = {}
            for _, r in ipairs(type(data) == 'table' and data.members or {}) do
                if type(r) == 'table' and type(r.playerId) == 'number' then m[r.playerId] = { hp = r.hp, busy = r.busy == true } end
            end
            platesParty = m
            if plates then plates.setParty(m) end
            if partyUi then partyUi.setMembers(type(data) == 'table' and data.members or {}) end -- OT3-296
            if partyUi and partyUi.map then partyUi.map.set(type(data) == 'table' and data.members or {}) end -- OT3-744
        end,
        MP_PhaseRefused = pwOnRefused,
        -- Phase 3: our authoritative pose from the peer (own entry of PlayerStateBatch).
        MP_SelfState = onSelfState,
        -- Phase 4A: our authoritative bars, as the peer simulated them (NPC swings, falls,
        -- spells all land on the avatar). Current values only -- base stats still travel
        -- through the progression path. identity.lua's own dynamic broadcast keeps running
        -- as the degraded-mode fallback; the server ignores it while these are fresh.
        -- Phase 4D: peer-reported item states are applied in global.lua (MP_SelfItemStates:
        -- split() and itemData writes are global-context); this is the test-hook echo.
        MP_SelfItemStatesApplied = function(data)
            mp.set('selfItemStates', tostring(data and data.any == true))
            if data and type(data.seq) == 'number' then identity.statesSeen = data.seq end -- OT3-278
            -- Finding 1532: what broke on the body that fights comes off here too, all of it in one go.
            if data and type(data.broken) == 'table' then
                local worn, off = types.Actor.getEquipment(self), false
                for slot, item in pairs(worn) do
                    for _, b in pairs(data.broken) do if item == b then worn[slot] = nil; off = true end end
                end
                if off then types.Actor.setEquipment(self, worn) end
            end
        end,
        MP_PackRedeclare = function(data) identity.packChanged(data and data.seq) end, -- finding 1118 (global.lua MP_TradeApply)
        -- Arrest (global.lua MP_PlayerArrest): the guard that reached our avatar, resolved
        -- to our copy of it. UI modes are player-script-only, hence the hop.
        MP_SelfAbsorb = function(data) identity.applyAbsorb(data) end, -- OT3-1063 finding 264
        MP_PeerEffect = function(data)
            if data then identity.applyPeerEffect(data) end -- OT3-712: mark and apply together
        end,
        -- Finding 1893: a spell somebody laid on us flashes and sounds, as playEffects does for one of this engine's own.
        MP_SelfLanded = function(data)
            local fx = require('scripts.mp.effectfx')
            for _, e in ipairs(type(data) == 'table' and type(data.fx) == 'table' and data.fx or {}) do
                if type(e.id) == 'string' then
                    fx.landOnUs(core, types, self, e, function(id, told) return not mp.flashDue or mp.flashDue(self, id, told) end)
                    fx.landedOnUs[e.id] = (fx.landedOnUs[e.id] or 0) + 1
                end
            end
            mp.set('selfLanded', json.encode(fx.landedOnUs)) -- s2212 counts them
        end,
        -- OT3-3607: by the simulator's word (combat.lua MP_PlayerFlash): we took a spell in, threw it back, or ours came back to us.
        MP_BodyFlash = function(data)
            require('scripts.mp.effectfx').toldOnUs(core, types, self, data, function(id, told) return not mp.flashDue or mp.flashDue(self, id, told) end)
            -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
            print(string.format('[mp] OT3-3667 light %s %s on us', tostring(data and data.k), tostring(data and data.fx and data.fx[1])))
            -- @testhook end
        end,
        -- Finding 804: the server moves us (a Follow, an invite, a staff move, a respawn).
        MP_OrderedMove = function()
            pcall(shared.closeOwnedWindows, I.UI, true)
            pcall(downedUi.controlHold.onMoved) -- finding 2143: the script that held them stays behind
        end,
        MP_OpenDialogue = function(data)
            local target = data and data.target
            local okv, valid = pcall(function() return target and target:isValid() end)
            if not (okv and valid) then return end
            -- Finding 563: a guard we are already talking to has his say on the screen. For a bounty
            -- of 1000 or more the peer's guard "reaches" us again every 8 s, and each time he started
            -- his speech over while the player was still reading it.
            -- Finding 1305: nor does another guard take the window from him: two of them beside one wanted
            -- player took turns at it, and the answer was gone from under the hand. The first one's window
            -- settles it for both (paid, jailed, or a fight every guard on the way joins).
            if dialogueWith ~= nil and (dialogueWith == target.id or dialogueGuard) and I.UI.getMode() == 'Dialogue' then return end
            pcall(shared.closeOwnedWindows, I.UI)
            -- An arrest is not a conversation to arbitrate (backlog 343): the lock request
            -- the UiModeChanged below would send could be DENIED (two players on one guard)
            -- and close the arrest window. Consumed by the mode change it opens.
            -- OT3-278: reset if the window did not open, and good for 5 s only: left
            -- set, the next ForceGreeting was taken for an arrest and its results dropped.
            arrestDialoguePending = core.getRealTime()
            local okM = pcall(function() I.UI.addMode('Dialogue', { target = target }) end)
            if not okM then arrestDialoguePending = false end
        end,
        MP_ResyncActive = function() identity.resyncActive() end,
        MP_ForgetDeclared = function(data) identity.forgetDeclared(data and data.kind) end,
        MP_DeclareNow = function(data) identity.declarePackNow(data and data.held) end, -- finding 913
        MP_SelfName = function(data) identity.applyServerName(data) end, -- OT3-988
        MP_ForgetSpells = function(data) identity.forgetSpells(data and data.ids) end,
        MP_BodyNow = function(d) identity.bodyNow() identity.lookAtPackNow(type(d) == 'table' and d.took == true) end, -- findings 987, 2667
        MP_SpellMinted = function(data)
            pcall(function()
                types.Actor.spells(self):add(data.id)
                types.Actor.setSelectedSpell(self, data.id)
            end)
            mp.set('mintedSpell', tostring(data.id))
        end,
        MP_SelfStats = function(data)
            -- OT3-278: every bar checked. '%.0f' of a missing c/b threw and lost the report.
            if not data or type(data.hp) ~= 'table' or type(data.hp.c) ~= 'number' then return end
            local function bar(t) return type(t) == 'table' and type(t.c) == 'number' and t or nil end
            local hpB, mpB, ftB = data.hp, bar(data.mp), bar(data.ft)
            -- Scenario mirror: proves the PEER-authoritative bars actually flowed (a local
            -- fall would drop hp too; only this marker distinguishes the sources).
            mp.set('selfStats', string.format('%.0f/%.0f', hpB.c, tonumber(hpB.b) or 0))
            if ftB then mp.set('selfFt', string.format('%.0f/%.0f', ftB.c, tonumber(ftB.b) or 0)) end
            if mpB then mp.set('selfMagicka', string.format('%.0f/%.0f', mpB.c, tonumber(mpB.b) or 0)) end
            pcall(function() mp.set('blows', identity.noteBlows(hpB.c, types.Actor.stats.dynamic.health(self).current)) end)
            identity.notePeerBars(hpB.c, mpB and mpB.c, ftB and ftB.c,
                { hp = tonumber(hpB.b), mp = mpB and tonumber(mpB.b), ft = ftB and tonumber(ftB.b) })
            -- #314: kills the avatar made as a werewolf happened on the peer; the owner's own
            -- NpcStats (PcWerewolfKills dialogue) only learns of them here. Raise-only.
            if type(data.wk) == 'number' then
                pcall(function()
                    if data.wk > types.NPC.getWerewolfKills(self) then types.NPC.setWerewolfKills(self, data.wk) end
                end)
            end
            -- Backlog 73: reports come at 4 Hz; hold a little past the next one.
            -- Finding 1925: ...and a report that no longer says it lets go at once.
            knockedUntil = data.kd == true and core.getRealTime() + 0.5 or 0
            -- Backlog 312: the block happened on the peer; this is its sound.
            if type(data.blk) == 'string' then pcall(core.sound.playSound3d, data.blk, self) end
            if type(data.blk) == 'string' then pcall(useLatches.flinch.block) end -- finding 575: and the shield goes up
            if type(data.cry) == 'string' then pcall(shared.cryOut, core, self, data.cry) end -- finding 2675
            if type(data.arm) == 'string' then pcall(core.sound.playSound3d, data.arm, self) end -- finding 2781
            -- Finding 1373: so was the resistance rolled; the original's own words for it.
            if data.rs == 'self' or data.rs == 'both' then pcall(function() ui.showMessage(core.getGMST('sMagicPCResisted')) end) end
            if data.rs == 'target' or data.rs == 'both' then pcall(function() ui.showMessage(core.getGMST('sMagicTargetResisted')) end) end
            pcall(function()
                local d = types.Actor.stats.dynamic
                -- The blow landed on the peer, so this engine never ran its hit chain: the
                -- drop in the bar is the only sign, and it was silent (backlog 130).
                -- Finding 430: and so is the red flash of a blow (npc.cpp onHit shows it to its own player only).
                if identity.hpFell and data.hp.c < d.health(self).current then
                    core.sound.playSound3d('Health Damage', self)
                    pcall(mp.hitFlash)
                    -- Finding 573: and the stagger, which third person showed nothing of. Looks only: the
                    -- feet are never held (finding 427). A knockdown and a death are the engine's own.
                    if data.hp.c > 0 and data.kd ~= true then pcall(useLatches.flinch.play) end
                end
                -- HARNESS DIAGNOSTIC (s22 #178): the engine holds this body dead while the peer's
                -- bar is above zero -- the latch the write below cannot clear.
                local okd, isDead = pcall(types.Actor.isDead, self)
                if okd and isDead == true and data.hp.c >= 1 then
                    print(string.format('[mp] self is dead-latched while the peer reports hp=%.1f/%.1f', data.hp.c, tonumber(data.hp.b) or 0))
                end
                -- OT3-532: ...and now it can: the peer's living bar, confirmed like the server's
                -- death refusal (downed.lua newStandUp), stands us up (not while the server says we are down). Queued BEFORE the write below, so the resurrect's
                -- refill normally lands first; standUpTick covers the frame where it does not.
                -- OT3-1076: nor while the server has us waiting out a death: only its PlayerResurrect
                -- (the respawn, a party heal) ends that. A peer body built alive meanwhile (a relog
                -- seeded at a sliver: s1300 on d302fd67) stood the corpse up under the notice.
                local waitingDeath = downedUi.death ~= nil and downedUi.death.isWaiting()
                if standUp.report(okd and isDead == true, data.hp.c, downedState.isDowned() or waitingDeath, core.getRealTime()) then
                    identity.rebaseBars()
                    mp.resurrect()
                    print(string.format('[mp] stood up on the peer\'s word: hp=%.1f/%.1f', data.hp.c, tonumber(data.hp.b) or 0))
                end
                -- OT3-1031: a script loss this engine showed and claimed is not put back by a
                -- report the avatar sent before it got the claim (identity.heldBar). Never while
                -- the engine holds us dead: the stand-up above needs the peer's bar as it is.
                -- A corpse waiting out its death keeps an empty bar (no living sliver under the notice).
                local hpNow = d.health(self).current
                d.health(self).current = (okd and isDead == true) and (waitingDeath and 0 or data.hp.c)
                    or identity.shownBar('hp', identity.heldBar('hp', data.hp.c, hpNow, core.getRealTime()), hpNow, core.getRealTime())
                identity.wroteBar(d.health(self).current)
                if mpB then d.magicka(self).current = identity.shownBar('mp', mpB.c, d.magicka(self).current, core.getRealTime()) end -- finding 1924
                if ftB then d.fatigue(self).current = ftB.c end
            end)
        end,
        -- Backlog 307: the avatar's armour took a hit, or blocked, on the peer. This is the
        -- only engine with our SkillProgression, so the use is counted here.
        MP_SelfSkillUse = function(data)
            if not (data and data.skill and I.SkillProgression) then return end
            pcall(I.SkillProgression.skillUsed, data.skill, { useType = data.useType or 0, mpForwarded = true })
        end,
        -- OT3-322: the server refused a fall of attribute damage it saw no cause for (curecheck.ts);
        -- put the damage back so the sheet shows what the world holds.
        MP_SelfAttrDamage = function(data)
            if type(data) ~= 'table' or type(data.damage) ~= 'table' then return end
            for attr, v in pairs(data.damage) do
                local st = type(attr) == 'string' and types.Actor.stats.attributes[attr]
                if st and type(v) == 'number' and v >= 0 then pcall(function() st(self).damage = v end) end
            end
        end,
        MP_SelfRaise = function(data) identity.selfRaise(data) end, -- finding 736
        MP_UiChatMessage = function(data)
            l10n.localize(data) -- OT3-721: a coded line in the player's language (text stays the fallback)
            pushMessage(data)
            -- OT3-450: a bubble over the speaker's plate (nameplates.lua bubbleFor decides which).
            if plates and type(data) == 'table' then pcall(plates.say, data) end
        end,
        -- M2 rejoin restore: global.lua forwards SessionWelcome.playerRecord here (after
        -- granting the inventory and teleporting us to record.position).
        -- OT3-278 (state F9): MWScript held until the restore set is applied (restoregate.lua).
        MP_ScriptGate = function(data)
            if type(data) ~= 'table' or mp.isSystem() then return end
            if data.on == true then restoregate.close(core.getRealTime(), 'welcome with record')
            elseif data.done == true then restoregate.note('server', core.getRealTime()) end
        end,
        MP_ApplyRecord = function(record)
            identity.applyRecord(record)
        end,
        MP_SelfTalkedTo = function(data) identity.applyTalkedTo(data.list) end, -- backlog 230
        MP_TalkNotCounted = function(data) identity.talkNotCounted(data.list) end, -- finding 2272
        MP_SelfStolen = function(data) identity.moveStolen(data.list) end, -- OT3-505 (a trade moved marks), finding 1302
        MP_StolenUndo = function(data) identity.unmarkStolen(data) end, -- finding 1301 (a refused take)
        -- Chargen finished on a BRAND NEW character (global.lua watches chargenstate hit -1).
        -- There is no record to restore for one of these, so this is the only signal that the
        -- player has stopped being the engine's template and its stats are worth persisting.
        MP_ChargenDone = function()
            identity.markBaselineReady()
        end,
        -- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
        -- Test hook: dynamic record created by global.lua (equiptest) — equip as a helmet.
        MP_TestItem = function(data)
            pendingTestEquip = { id = data.id, slot = 0, until_ = core.getRealTime() + 5 }
        end,
        -- @testhook end
        -- The NPC we are talking to died, or someone else holds the conversation we were
        -- forced into: shut the window (quests.lua releases the lock).
        MP_CloseDialogue = function(data)
            if data and data.with and data.with ~= dialogueWith then return end -- finding 2373: somebody else died
            -- Finding 2374: pardoned: a guard's window, or an arrest that is only just opening.
            if data and data.guard and not arrestDialoguePending and not (dialogueWith and dialogueGuard) then return end
            pcall(shared.closeConversation, I.UI) -- finding 243: and the service window over it
        end,
        -- OT3-307: a world script's MessageBox ("This door is blocked.") the sim peer ran for us.
        MP_ScriptMessage = function(data)
            if type(data.text) == 'string' and data.text ~= '' then
                pcall(ui.showMessage, data.text)
                mp.set('scriptMessage', data.text) -- the page mirror (s225 reads it)
            end
        end,
        -- M2 respawn: global.lua already teleported us; revive + optionally top up stats.
        MP_DoResurrect = function(data)
            -- A refused death: stand up at the peer's health. Baseline first, so the per-frame
            -- tracker does not claim the resurrect's refill as a heal (identity.notePeerBars).
            local hp = data and data.standUp and tonumber(data.hp)
            if hp then identity.notePeerBars(hp) end
            -- OT3-175 follow-up (s631): the resurrect, the refill and the weakened half are not
            -- heals or spends of ours; they land at the end of this frame, so the tracker skips two
            -- measurements before it takes a new baseline (identity.rebaseBars).
            identity.rebaseBars(2)
            identity.newLife(data and data.life) -- finding 2601
            mp.resurrect()
            if hp then types.Actor.stats.dynamic.health(self).current = hp end
            -- OT3-294: a hold revive stands us up tired (fatigueFraction of base) and protected.
            if data and data.standUp and tonumber(data.fatigueFraction) then
                pcall(function()
                    local f = types.Actor.stats.dynamic.fatigue(self)
                    f.current = math.max(0, math.floor(f.base * tonumber(data.fatigueFraction)))
                end)
            end
            downedState.onResurrect(data)
            downedState.flush()
            pcall(downedUi.death.onResurrect) -- OT3-1076: up again: the notice closes, the controls come back
            if data and data.restoreHp then
                pcall(function() -- finding 2261: it goes back into the pack
                    local worn, S, off = types.Actor.getEquipment(self), types.Actor.EQUIPMENT_SLOT, false
                    local function id(slot) return worn[slot] and worn[slot].recordId end
                    if require('scripts.mp.deathwait').deadlyInHand(id(S.CarriedRight), id(S.LeftGauntlet), id(S.RightGauntlet)) then
                        worn[S.CarriedRight] = nil
                        off = true
                    end
                    pcall(function() -- finding 2806: and what burns whoever wears it
                        local magic = require('openmw.core').magic
                        local vampire = types.Actor.activeEffects(self):getEffect('vampirism')
                        for _, slot in ipairs(require('scripts.mp.deathwait').harmfulWorn(worn, function(o) return o.type.record(o) end,
                            function(ench) return magic.enchantments.records[ench] end, magic.ENCHANTMENT_TYPE.ConstantEffect,
                            vampire ~= nil and (vampire.magnitude or 0) > 0)) do
                            worn[slot], off = nil, true
                        end
                    end)
                    if off then types.Actor.setEquipment(self, worn) end
                end)
                local d = types.Actor.stats.dynamic
                d.health(self).current = d.health(self).base
                d.magicka(self).current = d.magicka(self).base
                d.fatigue(self).current = d.fatigue(self).base
                -- OT3-175: a repeat death within minutes comes back at half.
                if data.weakened then
                    for _, s in ipairs({ d.health(self), d.magicka(self), d.fatigue(self) }) do
                        s.current = math.max(1, math.floor(s.base / 2))
                    end
                end
            end
        end,
        -- OT3-294: downed and hold-to-revive, forwarded by global.lua only with flags.downed.
        MP_PlayerDowned = function(data) downedState.onDowned(data); downedState.flush() end,
        -- OT3-1076: the server's death wait {leftMs, totalMs} (global.lua forwards it).
        MP_PlayerDeathWait = function(data) if not mp.isSystem() then downedUi.death.onWait(data) end end,
        -- OT3-278: we left Joined (drop, world switch). Every window whose server state is gone
        -- closes (barter, container, dialogue, services, the page's Interface hold), held
        -- controls are released, the page's trade card and prompts are cleared, and the busy
        -- claim is re-sent from scratch once we are back. The resume state applies after.
        MP_SessionReset = function()
            pcall(function() shared.closeSessionWindows(I.UI) end) -- finding 555: not creation, jail or a rest
            pageHold, uiBusy, uiBusySentAt, lastUiModeSaid = false, false, -1e9, nil
            -- OT3-1435: the next Joined arms a new restore hold (global.lua restoreTarget); the
            -- player's first move after it must release that one too, not only the first session's.
            tookControlsSaid = false
            restoregate.reset(core.getRealTime()) -- integration: a gate of the dead session never stays shut
            liveContainerOpen, barterTarget = false, nil
            pcall(function()
                self.controls.movement, self.controls.sideMovement = 0, 0
                self.controls.jump, self.controls.use = false, 0
            end)
            forceUseUntil, walkCmd, jumpQueued = 0, nil, false
            pcall(function() require('scripts.mp.walkreport').stop(core.getRealTime()) end) -- OT3-997: reported as it stood
            mp.set('trade', '{"seq":0,"phase":"end"}')
            mp.set('partyFrame', '[]')
            if partyUi then partyUi.setMembers({}) end -- OT3-296
            if partyUi and partyUi.map then partyUi.map.clear() end -- OT3-744
            mp.set('sessionReset', tostring(core.getRealTime()))
            downedUi.marks = {}
            if plates then plates.setStatus(nameplates.mergeStatus(downedUi.status, {})) end
            pcall(downedUi.death.reset) -- OT3-1076: the next join's PlayerDeathWait brings a running wait back
        end,
        -- OT3-278: who is in a window / away / AFK (server busy.ts), drawn on their plate.
        MP_PlayerBusyMarks = function(data)
            downedUi.marks = type(data.marks) == 'table' and data.marks or {}
            if plates then plates.setStatus(nameplates.mergeStatus(downedUi.status, downedUi.marks)) end
        end,
        MP_ReviveState = function(data) downedState.onReviveState(data); downedState.flush() end,
        MP_PlayerRevived = function(data) downedState.onRevived(data); downedState.flush() end,
        MP_PlayerDownedEnd = function(data) downedState.onDownedEnd(data); downedState.flush() end,
        MP_DownedHelp = function(data) downedState.onHelp(data); downedState.flush() end,
        MP_ReviveResult = function(data) downedState.onResult(data); downedState.flush() end,
        -- OT3-99: bodies to plate, from global.lua pushNameplates (re-sent when they change).
        MP_Nameplates = function(data)
            -- OT3-294: the downed events carry ids only; the bodies in view carry the names.
            local names = {}
            for _, p in ipairs(data.plates or {}) do if type(p.id) == 'number' then names[p.id] = p.name end end
            downedState.setNames(names)
            if mp.isSystem() then return end -- headless: no engine UI (see global.lua pushNameplates)
            if not plates then
                local ok, env = pcall(nameplates.engineEnv)
                if not ok then return end
                plates = nameplates.new(env)
                plates.setEnabled(platesOn)
            end
            plates.setPlates(data.plates)
            plates.setParty(platesParty)
            plates.setStatus(nameplates.mergeStatus(downedUi.status, downedUi.marks))
            plates.setMarkers(downedUi.others)
        end,
        -- OT3-294 part 3: Activate went down on a player's body (global.lua, flag-gated). On a
        -- downed player it starts (or, in toggle mode, ends) a hold; otherwise nothing, as before.
        MP_PuppetActivated = function(data)
            downedState.activate(data.id)
            downedState.flush()
            if not (downedState.others or {})[data.id] then -- finding 578: not down: what is behind them?
                pcall(shared.pressBehind, { self = self, core = core, util = util, async = async, nearby = nearby,
                    camera = require('openmw.camera') }, data.bodies)
            end
        end,
        UiModeChanged = function(data)
            core.sendGlobalEvent('mpItemSourceMode', { mode = data.newMode, arg = data.arg }) -- OT3-314
            local talkedTo = dialogueWith -- finding 2142: whom we talked to until now
            if data.newMode == 'Dialogue' and data.arg then dialogueWith = data.arg.id; dialogueGuard = isGuard(data.arg); mp.set('talkWith', tostring(dialogueWith)) -- findings 563, 1305
            elseif data.newMode ~= 'Dialogue' and not GOLD_SERVICE_MODES[data.newMode or ''] then dialogueWith = nil end
            -- OT3-1435: A CONVERSATION IS THE PLAYER'S OWN ACT. The post-login restore hold
            -- (global.lua restorePositionTick, 8 s) let go only on a movement key or a script's
            -- move; a guide's Travel service is neither, so a trip bought in those seconds was
            -- teleported straight back to the login spot, fare paid (s1243 on hbada13b8: A
            -- Caldera -> Balmora -> Caldera in 56 ms, 7 s after the rejoin). The engine's late
            -- placement never opens a dialogue: talking ends the hold like a key does.
            if not tookControlsSaid and (data.newMode == 'Dialogue' or data.newMode == 'Travel') then
                tookControlsSaid = true
                core.sendGlobalEvent('mpPlayerTookControls', {})
            end
            -- OT3-105/278: the busy claim follows the UI mode mirror (uiModeMirrorTick, renewed).
            if pageHold and (data.newMode == 'Interface' or data.oldMode == 'Interface') then
                if data.oldMode == 'Interface' then pageHold = false end
                -- Finding 2911: a talk somebody opens over the page's overlay is a talk (only a window that opens names an owner).
                if not (data.newMode == 'Dialogue' and data.arg) then return end
            end
            -- M6: leaving the dialogue window releases the NPC's conversation lock
            -- (PROTOCOL.md §M6: "released on close, cell change, or disconnect").
            -- A service window opened FROM the dialogue (Dialogue -> Barter -> Dialogue) is still
            -- the same conversation: releasing on the Dialogue->Barter edge let a second player
            -- open the merchant mid-trade and lost the bribe/admire made after the trade.
            local function talking(m) return m == 'Dialogue' or GOLD_SERVICE_MODES[m] ~= nil end
            -- OT3-79: watch for the trip a Travel window buys (closes with the teleport).
            if data.newMode == 'Travel' then
                -- finding 038: the followers the window counted in its prices, read as it opens.
                local okF, nF = pcall(function() return mp.travelFollowers and mp.travelFollowers() end)
                -- Finding 082: where the trip starts and whether from an exterior (hours are spent).
            local here = cellKey()
            travelWatch = { cell = here, gold = goldCount(), followers = (okF and type(nF) == 'number') and nF or 0,
                from = { x = self.position.x, y = self.position.y },
                exterior = type(here) == 'string' and string.match(here, '^%-?%d+,%-?%d+$') ~= nil }
            elseif data.oldMode == 'Travel' and travelWatch then
                travelWatch.until_ = core.getRealTime() + 3
            end
            -- ...and so does a pickpocket's Container window, which the lock opened too: no
            -- other edge released it, and the NPC stayed "talking to" the thief for everyone
            -- until they left the cell. A chest's close finds no lock: a no-op.
            if (talking(data.oldMode) or data.oldMode == 'Container') and not talking(data.newMode) then
                core.sendGlobalEvent('mpDialogueClosed', {})
            end
            -- A window that opened with no activation behind it (a script's ForceGreeting, a
            -- guard's arrest): the global script takes the lock after the fact, or the results
            -- of this conversation are dropped as nobody's (backlog 226). A normal click
            -- already holds it; quests.lua tells the two apart.
            -- Finding 2142: ...or that opened over a talk or a trade with SOMEBODY ELSE. Only a script opens one there
            -- (a guard's arrest closes ours first); coming back from a trade names nobody. The old talk is
            -- let go, as that person stands now, and the new one is asked for: its results were dropped as nobody's.
            local another = data.newMode == 'Dialogue' and data.arg and talking(data.oldMode)
                and talkedTo ~= nil and talkedTo ~= data.arg.id
            local pocket = data.newMode == 'Dialogue' and data.arg and data.oldMode == 'Container' -- a pocket's lock ends too
            if another or pocket then core.sendGlobalEvent('mpDialogueClosed', {}) end
            if data.newMode == 'Dialogue' and (another or not talking(data.oldMode)) and data.arg then
                local arrest = arrestDialoguePending ~= false and core.getRealTime() - arrestDialoguePending < 5
                arrestDialoguePending = false
                -- OT3-765: a talking creature's ForceGreeting (Dagoth Ur, Vivec) too: its window
                -- is proof it has dialogue.
                local okNpc, isNpc = pcall(function()
                    return types.NPC.objectIsInstance(data.arg)
                        or (types.Creature ~= nil and types.Creature.objectIsInstance(data.arg))
                end)
                if okNpc and isNpc and not arrest then core.sendGlobalEvent('mpDialogueForced', { target = data.arg }) end
            end
            -- The window a granted lock asked for has opened (1.7.1): a Dialogue, or the
            -- Container a pickpocket's activation opens. Without one the lock is released.
            if (data.newMode == 'Dialogue' or data.newMode == 'Container') and data.arg then
                core.sendGlobalEvent('mpLockWindowOpened', { target = data.arg })
            end
            -- PAID SERVICES. `arg` is the actor the window belongs to (pushGuiMode passes it
            -- through uiModeChanged for every mode), which is the NPC the server has to
            -- arbitrate. Barter is the only one that moves STOCK, but all seven pay the NPC
            -- out of one field -- getBarterGold -- so all seven have to be watched or the
            -- purse forks per client again through whichever window is not covered.
            -- PICKPOCKETING is the Container window opened on a LIVE actor (a dead one is loot,
            -- synced by the activation path). Same shape again: what the thief lifted must
            -- leave the NPC on every engine, or the mark still has it for everyone else and a
            -- second thief lifts the same ring. The detection roll stays the thief's client's.
            local function liveActorArg(mode, arg)
                if mode ~= 'Container' or not arg then return false end
                local ok, live = pcall(function()
                    return types.Actor.objectIsInstance(arg) and not types.Actor.isDead(arg)
                end)
                return ok and live == true
            end
            local openedLive = (GOLD_SERVICE_MODES[data.newMode] and data.arg)
                or liveActorArg(data.newMode, data.arg)
            local closedLive = (GOLD_SERVICE_MODES[data.oldMode] and not GOLD_SERVICE_MODES[data.newMode])
                or (data.oldMode == 'Container' and data.newMode ~= 'Container' and liveContainerOpen)
            if openedLive then
                liveContainerOpen = liveActorArg(data.newMode, data.arg)
                core.sendGlobalEvent('mpBarterOpen', { merchant = data.arg, mode = data.newMode }) -- OT3-314: BarterDone only for Barter
            elseif closedLive then
                liveContainerOpen = false
                core.sendGlobalEvent('mpBarterClose', {})
            end
        end,
    },
}

-- A server event with no body is an empty one (as in global.lua): a handler that throws goes
-- silent for the rest of the session. run.lua calls each MP_ handler here with none. OT3-278:
-- every engine and event handler runs guarded ("[mp] handler <name> failed", rate-limited).
return guard.script(script, { mpBody = true })
