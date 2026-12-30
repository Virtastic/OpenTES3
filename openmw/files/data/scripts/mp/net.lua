-- omw-mp/1 session driver (M0) — see server/PROTOCOL.md. Required by scripts/mp/global.lua,
-- which forwards the MP_Transport*/MP_SessionJson global events here. This module owns the
-- session state machine; the C++ NetManager only tracks connection state + what we tell it.
local core = require('openmw.core')
local mp = require('openmw.mp')

local json = require('scripts.mp.json')
local guard = require('scripts.mp.guard') -- OT3-278
-- OT3-278: one-shot events held until the server acknowledges them, replayed after a reconnect.
local outbox = require('scripts.mp.outbox')
-- OT3-302: the same read as player.lua's TEST_HOOKS gate, so the hello and the hooks agree.
local BUILD_TEST_HOOKS = (function()
    local ok, flags = pcall(require, 'scripts.mp.buildflags')
    return ok and type(flags) == 'table' and flags.testHooks == true
end)()

local PING_IDLE_SECONDS = 30

-- Reconnect backoff. Truncated exponential with FULL jitter: delay = random(0, min(cap,
-- base*2^n)). The jitter is not decoration — synchronized client retries against a slow or
-- restarting backend are a documented cascading-failure mode (SRE Workbook, Pokemon GO:
-- retry amplification produced 20x peak RPS and effectively halved GCLB capacity). Every
-- one of our clients notices a server restart within the same second, so without jitter
-- they would all redial in lockstep.
local RECONNECT_BASE_SECONDS = 1
local RECONNECT_CAP_SECONDS = 30
-- OT3-1063 finding 658: in the queue (SERVER_FULL) the wait is 4 to 8 seconds. The refusal comes after the
-- welcome, which forgets the backoff, so a waiting player redialled every 1.2 s for as long as the
-- world was busy, each time a whole login for the server that had just said it was busy.
local QUEUE_REDIAL_SECONDS = 4
local queued = false -- the last close was the queue's

local net = {
    state = 'Offline', -- Offline|Connecting|HelloSent|Authing|Joined|Reconnecting|Failed
    playerId = nil,
    flags = {}, -- SessionWelcome.flags (M5: pvp, difficulty)
    serverName = nil,
    motd = nil,
    sessionToken = nil,
    rttMs = nil,
    lastError = nil,
    -- global.lua fills these in before start():
    onStateChanged = function() end,
}

-- Auth ladder (PROTOCOL.md session flow + §M8 resume): resume -> register -> login.
-- A parked resume ticket is tried FIRST because it skips argon2 and rejoins in place; an
-- unknown/expired token answers AUTH_FAILED, which drops us onto the normal ladder.
local authMode = 'register'
local triedLogin = false
local triedResume = false
local triedTicket = false
local lastSendTime = 0 -- real time; onUpdate dt pauses with the world, pings must not
-- Receive watchdog (backlog 31). A half-open socket (NAT drop, laptop lid, a server that
-- stopped answering without a FIN) never fires onClose, so the client sits Joined with a
-- frozen world forever. Stamped on every frame; onUpdate hangs up when it goes stale and
-- onClose then reconnects because state == Joined. 75 s = 2 missed 30 s pings + slack.
local RECV_TIMEOUT_SECONDS = 75
local lastRecvAt = 0
local socketOpened = false -- OT3-1063 finding 032: this dial's socket opened (lastRecvAt is its)
-- OT3-278 LIVENESS. 75 s of a half-open socket swallowed every one-shot sent meanwhile. A
-- SessionPing goes out every PING_EVERY_SECONDS while Joined (any server answers it) and the
-- session is presumed dead after LIVENESS_SECONDS of SILENCE: each tick adds its real-time step,
-- capped at LIVENESS_STEP_MAX, and any frame received resets it. A frame that took 8 s (a cell
-- load) or a hidden tab ticking once a second or once a minute adds at most 1 s per tick, and
-- the pong it was waiting for lands before the next one -- only real silence adds up.
local PING_EVERY_SECONDS = 3
local LIVENESS_SECONDS = 12
local LIVENESS_STEP_MAX = 1
local STALL_PROBE_SECONDS = 1 -- OT3-652: see the probe in net.tick
local silence = 0
local lastTickAt = nil
local lastPingAt = 0
-- F3: the world we are currently dialling. nil = the boot URL from the environment. Set by
-- switchTo so that RECONNECTS after a world switch redial the new world, not the one the
-- player originally launched into — otherwise a dropped connection would silently teleport
-- them back to the public world.
local currentUrl = nil
local function targetUrl() return currentUrl or mp.getUrl() end
-- Character slots: which slot the NEXT auth should select. nil = server default (last
-- played). Set by the character UI right before a switch-reconnect; cleared once the
-- server confirms in Welcome so later reconnects fall back to the (now correct) default.
local desiredCharId = nil
-- The character slot chosen on the HTML pre-boot tile screen (OPENMW_MP_CHARACTER via
-- mp.getBootCharacter). Applied on the first auth; an in-game switch overrides it below.
do
    local boot = mp.getBootCharacter()
    if type(boot) == 'string' and boot ~= '' then desiredCharId = boot end
end
-- OT3-505: do player bodies block each other under these SessionWelcome flags? (absent = yes)
function net.playerBodiesCollide(flags)
    return not (type(flags) == 'table' and flags.playerCollision == false and flags.pvp ~= true)
end
function net.setCharacter(id)
    desiredCharId = (type(id) == 'string' and id ~= '') and id or nil
end
-- Exposed for global.lua (character switch redials the world we are in).
function net.currentTarget() return targetUrl() end

-- Mirrored so a test can assert WHICH world the next dial would reach. Every reconnect path
-- goes through targetUrl(), so this one value determines where a dropped player comes back
-- to; if it were still the boot URL after a switch, a hiccup would silently return them to
-- the public world mid-session.
local function mirrorTarget() mp.set('dialTarget', targetUrl()) end

-- While set (real time), connection failures keep retrying instead of turning terminal:
-- covers the window where a freshly created world is still booting. Cleared on Joined.
local switchDeadline = nil
-- Bounds the wait for a travel ticket, so a wedged world cannot strand a world switch.
-- True from the moment a world switch is requested until we ARRIVE somewhere. Kept because a
-- switch must authenticate with its travel ticket, never with a resume token belonging to the
-- world we are leaving.
local switching = false
-- The next close is OURS. dialNow hangs up the old world before dialling the new one, and
-- onClose cannot otherwise tell that close apart from a real drop: it only sees state ==
-- 'Joined' and reports "connection lost", which is what greeted players creating a character
-- (creating one opens a private world, which is a switch). Scoped to a single close rather
-- than keyed on `switching`, because `switching` stays true until we ARRIVE — so a new
-- connection that fails on the way must still be reported.
local closingForSwitch = false
local reconnectAttempt = 0 -- reset on a successful Joined
-- Have we EVER been in the world on this page? A drop after joining is worth retrying
-- indefinitely (the character is in there, and the resume ticket rejoins in place). A server
-- that was never reachable is a different situation: retrying it silently forever leaves the
-- player staring at a boot screen with no explanation, which is the failure s90 exists to
-- catch. Retry a few times, then say so.
local everJoined = false
local UNREACHABLE_ATTEMPTS = 3
local SYSTEM_GIVE_UP_ATTEMPTS = 30 -- a headless peer, after joining: see the quit below
-- Monotonic and NEVER reset, unlike reconnectAttempt. A test that watches for a transient
-- ("state left Joined") races the redial, which on localhost can complete between polls;
-- a counter that only ever grows cannot be missed.
local reconnectTotal = 0
local reconnectAt = nil -- real time to redial at, nil = not scheduled
-- Sticky for the whole reconnect CYCLE, not just the waiting phase. The visible state
-- oscillates Reconnecting -> Connecting -> (closed) -> Reconnecting on every failed dial,
-- so keying "should I retry?" off the state alone gives up after exactly one attempt.
local reconnecting = false
-- OT3-278: a session handler that threw while joining (HelloOk, Welcome) left the client in
-- Authing for good: no pcall around dispatch, and the receive watchdog runs only when Joined.
-- It now fails CLOSED: the error is shown (lastError CLIENT_ERROR), the socket is closed and
-- redialled on the backoff, SETUP_TRIES times, then Failed.
local setupFailures, SETUP_TRIES = 0, 3
local redialAfterSetupError = false
-- OT3-619: A HELLO THAT LEFT LATE BECAUSE THIS CLIENT STALLED IS REDIALLED, NOT FAILED. The
-- socket opens at once, but the hello is sent from net.onOpen, which runs on a game frame. One
-- streamed read may block a frame for up to 70 s (streamfs.js: by design, "survivable" once
-- the game runs), and the frames right after the first one are where a new game reads its first
-- sounds. The server hangs up a socket that has not said hello in limits.helloTimeoutMs (45 s),
-- so such a stall between the dial and the hello ended the join for good: the hello went into a
-- closed socket, BAD_PROTO "SessionHello not received in time" set Failed, and the page showed
-- "Can't join multiplayer" over a server that was fine (s590, sweep 6: Connecting 16:40:16.8,
-- a 70 s read of boat_waves.wav, HelloSent 16:41:27.07, Failed 16:41:27.10; the server had hung
-- up at 16:41:01.8). Nothing was wrong with the credential, which the server never saw. So a
-- close before the hello was answered, on a socket whose hello left more than
-- HELLO_LATE_SECONDS after its dial, dials again at once, LATE_HELLO_REDIALS times before it
-- is a failure. A hello that left in time is treated exactly as before.
local HELLO_LATE_SECONDS = 30
local LATE_HELLO_REDIALS = 2
local dialedAt = nil -- real time of the last successful mp.connect
local helloLateBy = nil -- seconds this socket's hello left after its dial, when over the limit
local lateHelloRedials = 0 -- reset on Joined
-- OT3-3844: A DIAL THAT HANGS IS NOT WAITED OUT. On a line that is down nothing answers a dial, and what the
-- browser sends again it sends after 1, 2, 4, 8, 16 s: a line that came back was noticed up to 37 s later. A
-- second dial BESIDE the first is no help: a browser opens one socket at a time to an address (RFC 6455, 4.1;
-- tried in Chromium and Firefox) and holds the second back until the first is done with. So the first is hung
-- up and a new one takes its place. That is safe: it did not open, or its hello was not answered, so neither
-- token nor ticket was sent and the server took nobody over for it. Once the credential is out (Authing) the
-- answer is waited for. The wait is 8 s (a far player's worst round trip is 1.4 s, a dial takes four or five)
-- and grows with every dial that hung, for a line or a server that is only slow; each is up to a quarter
-- longer by lot, so that everybody dropped by one restart does not dial in step.
local HUNG_FIRST_SECONDS, HUNG_GROWTH, HUNG_CAP_SECONDS = 8, 1.5, 20
local HUNG_REDIAL_SECONDS = 2 -- the pause before the next, by lot: the time already waited was the backoff
local hungDials = 0 -- in a row, reset by a welcome
local dialWaited, dialLimit = 0, nil -- seconds of ticks on this socket without an answer, and how many it gets
local closingHung = false -- the next close is ours, of a dial that hung
-- Every dial goes through here, so the hello's lateness is measured from the right socket.
local function dial()
    if not mp.connect(targetUrl()) then return false end
    dialedAt = core.getRealTime()
    dialWaited = 0
    dialLimit = math.min(HUNG_CAP_SECONDS, HUNG_FIRST_SECONDS * HUNG_GROWTH ^ hungDials) * (1 + math.random() / 4)
    helloLateBy = nil
    socketOpened = false
    return true
end

-- Set by global.lua, the same way objects.init takes a noticeFn: this module cannot reach the
-- player script itself, and on the headless sim peer there is no player to tell, so an unset
-- hook is a no-op rather than something every call site has to guard.
net.noticeFn = nil
local function say(text)
    if net.noticeFn then pcall(net.noticeFn, text) end
end
outbox.noticeFn = say -- OT3-278: an outbox that had to drop events says so

local function setState(s)
    if net.state == s then return end
    if net.state == 'Joined' then net.heardBefore = lastRecvAt end -- finding 1441
    if s ~= 'Joined' then outbox.onLost() end -- one-shots wait in the outbox, not in a dead socket
    net.state = s
    mp._setState(s)
    mp.set('state', s)
    net.onStateChanged(s)
end

local function nowMs()
    return math.floor(core.getRealTime() * 1000)
end

local function send(msg)
    mp.sendJson(json.encode(msg))
    lastSendTime = core.getRealTime()
end

-- Session-tier sends initiated OUTSIDE this file (character create, profile setup — UI
-- flows that global.lua relays). Only meaningful once authed; silently dropped otherwise
-- so a stray click during a reconnect cannot corrupt the auth handshake.
function net.sendSession(msg)
    if net.state ~= 'Joined' and net.state ~= 'ProfileNeeded' then return false end
    send(msg)
    return true
end

local function buildManifest()
    -- core.contentFiles.list (mwlua/corebindings.cpp initContentFilesBindings) exposes NAMES
    -- only — file sizes are not reachable from Lua, so M0 sends size=0 and the server's
    -- `names` content policy must compare name+order only.
    -- Backlog 299: hashes the PAGE knew (a locker boot has each plugin's sha256 in its
    -- manifest), keyed by lowercase name. Absent for every other boot; the server's `strict`
    -- refuses an unhashed client and `names` ignores the field, so nothing else changes.
    local hashes = {}
    local raw = mp.getContentHashes() or ''
    for name, sha in string.gmatch(raw, '([^=;]+)=([0-9a-f]+)') do hashes[name] = sha end
    -- OT3-278 (editions): sizes the page knew (own-files boot), as "size:<lowercase name>=<bytes>"
    -- in the same string; 0 (unknown) otherwise, which the server never compares.
    local manifest = {}
    for i, name in ipairs(core.contentFiles.list) do
        local lower = string.lower(name)
        manifest[i] = { name = name, size = tonumber(hashes['size:' .. lower] or '') or 0, idx = i - 1, sha256 = hashes[string.lower(name)] }
    end
    return manifest
end

-- Schedule the next redial. Called only for connection LOSS, never for the auth ladder:
-- ladder retries are bounded (one attempt each) and deliberately immediate.
local function scheduleReconnect()
    reconnecting = true
    mp.set('reconnecting', 'true')
    reconnectAttempt = reconnectAttempt + 1
    reconnectTotal = reconnectTotal + 1
    mp.set('reconnectTotal', string.format('%d', reconnectTotal))
    local ceiling = math.min(RECONNECT_CAP_SECONDS, RECONNECT_BASE_SECONDS * 2 ^ (reconnectAttempt - 1))
    local delay = math.random() * ceiling -- full jitter across [0, ceiling)
    -- Finding 1258: never longer either: the server takes a player it has not heard of for 20 s for gone,
    -- and a refusal before the first welcome leaves the backoff growing to 30 s.
    if queued then delay = QUEUE_REDIAL_SECONDS * (1 + math.random()) end
    queued = false
    reconnectAt = core.getRealTime() + delay
    net.nextRetrySeconds = delay
    mp.set('reconnectAttempt', string.format('%d', reconnectAttempt))
    mp.set('nextRetrySeconds', string.format('%.2f', delay))
    setState('Reconnecting')
    print(string.format('[mp] connection lost — reconnecting in %.1fs (attempt %d)', delay, reconnectAttempt))
    -- OT3-1034: NOTHING IN CHAT. The drop is the page's to show (play/index.html, the loading
    -- screen, and only once a redial has taken longer than NET_QUIET_MS): a chat line per drop
    -- and per rejoin was the spam the maintainer asked to have gone (2026-12-01).
end

-- ------------------------------------------------------------------ SSO dead-end rescue
-- An SSO user holds exactly ONE credential: a single-use login ticket minted by the page.
-- Every rung below the ticket — register, login — is the PASSWORD ladder, and an SSO server
-- refuses that unconditionally. Falling to it can never succeed; it just converts a
-- recoverable situation (a spent ticket, a reaped world that forgot our resume token) into
-- the terminal "AUTH FAILED" modal. Observed in production doing exactly that: switch to
-- public, world idles out and is reaped, switch back — the revived world knows no resume
-- token, the boot ticket is long spent, and the ladder dead-ends at "this server uses
-- single sign-on" while a perfectly good locker session sits in the page one call away.
--
-- The page can ALWAYS mint a fresh ticket (its locker token outlives any world process), so
-- the right move is to ask it: publish a rescue request; index.html's watcher mints a
-- ticket and reboots this page into the same world — the exact machinery a manual world
-- switch already uses, so nothing new can leak. If the page does not act (headless harness,
-- no locker session, rescue budget exhausted), net.tick turns it into the old terminal
-- failure after a bounded wait, so nothing hangs forever.
local rescueDeadline = nil
-- OT3-503: set by SessionRedirect (below) while the page reboots us into another layer. If it
-- never does (no page, no sign-in), net.tick fails visibly instead of waiting forever.
local redirectDeadline = nil
local function ssoUser()
    local pass = mp.getPassword() or ''
    -- A configured password means the password ladder is REAL (dev flags, self-hosted,
    -- harness); only its absence marks an SSO user. System peers have their own gate.
    return (pass == nil or pass == '') and not mp.isSystem()
end
--
-- OT3-1063 finding 1259: BEFORE THE FIRST JOIN NO RELOAD IS NEEDED ('here'). Nothing of a world is in memory
-- yet, only the ticket is too old: the download took longer than its 15 minutes, or the wait in line did. The
-- page puts a new one where mp.getLoginTicket reads it, and net.tick dials with it. A ticket that new and still
-- refused is a real refusal. After a join, the middle of creation included, the page reboots us as before.
local rescueHere = false
local freshTicketAt = nil
local function askPageForFreshTicket(why)
    if rescueDeadline then return false end -- already asked once this page; let it fail
    local now = core.getRealTime()
    if freshTicketAt and now - freshTicketAt < 60 then return false end
    rescueHere = not everJoined
    rescueDeadline = now + (rescueHere and 40 or 10)
    print('[mp] auth dead-end (' .. why .. ') — asking the page for a fresh ticket')
    -- The stamp makes every ask observably distinct; the target spares the page a guess.
    mp.set('needFreshTicket', string.format('%d|%s|%s%s', nowMs(), targetUrl(), why, rescueHere and '|here' or ''))
    setState('Reconnecting') -- honest UI label; the page reboot normally lands within ~1s
    return true
end

function net.start()
    mirrorTarget()
    triedLogin = false
    triedResume = false
    triedTicket = false
    authMode = 'register'
    -- The FIRST dial gets the same still-booting grace a world switch gets: the launcher just
    -- asked the gateway to create-or-wake this world, and with cached game data the engine can
    -- reach the dial before the world process listens. A refused socket inside this window
    -- keeps retrying instead of dead-ending at UNREACHABLE. 45 s, not the switch's 60: the
    -- last redial inside the window can carry up to the 30 s jittered cap, and s90's budget
    -- (a server that is really down must SAY so) has to hold that plus the boot.
    if switchDeadline == nil then switchDeadline = core.getRealTime() + 45 end
    -- M8: the ticket survives a PAGE RELOAD (mp.setResumeToken -> localStorage), which is
    -- the case §M8 is really about — a reloaded tab rejoins in place instead of re-authing.
    local token = mp.getResumeToken() or ''
    -- Character slots: an explicit switch must NEVER resume — resume pins the character
    -- the old session was playing, which is exactly the one we are leaving. Fall through
    -- to ticket/login, which carry the characterId selection.
    -- A resume token belongs to the world that issued it: it lives in THAT process's memory,
    -- so presenting it to the world we are switching to is always refused. Skipping it here
    -- keeps the switch on the ticket it was given, instead of spending an attempt to learn
    -- what we already know.
    if desiredCharId == nil and not switching
        and type(token) == 'string' and token ~= '' then
        authMode = 'resume'
        net.resumeToken = token
    end
    -- An SSO ticket outranks the password ladder but NOT a parked resume ticket: resuming
    -- rejoins in place and costs the server nothing, whereas redeeming burns the one-use
    -- ticket. Both are tried before falling back to register/login.
    -- A travel ticket minted for THIS hop outranks the boot-time env ticket, which is
    -- single-use and was spent on the first join. Re-reading the env here would overwrite
    -- the fresh credential with the dead one and refuse every world switch.
    local ticket = net.loginTicket
    if not ticket or ticket == '' then
        ticket = mp.getLoginTicket() or ''
    end
    if authMode ~= 'resume' and type(ticket) == 'string' and ticket ~= '' then
        authMode = 'ticket'
        net.loginTicket = ticket
    end
    net.lastError = nil
    net.lastErrorDetail = nil
    if dial() then
        setState('Connecting')
    else
        net.lastError = 'connect failed'
        setState('Failed')
    end
end

-- F3: move this session to another world. Deliberately resets the reconnect backoff and the
-- auth ladder: arriving at a new world is a fresh connection attempt, and carrying an
-- exponential delay (or a spent resume token) over from the old one would make the first
-- join look broken.
-- CHANGING WORLD RELOADS THE ENGINE. It does not redial.
--
-- A socket redial reuses the running engine, and the Morrowind world in memory is never
-- reloaded — so everything the previous world put into it stays: objects on the ground,
-- journal entries, mwscript globals, faction rank, crime level, revealed map, disabled refs,
-- custom records, puppet scripts with AI still switched off. Each reset() below clears its
-- OWN bookkeeping and undoes none of that, and the client has no complete list of what to
-- undo — an item dropped in one world was then re-reported to the next as a fresh drop and
-- written into its database for real.
--
-- So the page reboots into the destination instead, exactly the way the launcher boots a
-- world in the first place. Nothing survives a reload, so no list has to be complete. The
-- cost is a real load, which is honest: you ARE going somewhere else.
--
-- Reconnects are untouched — those go through dialNow and are a socket event, not a world
-- change.
-- OT3-1063 finding 404: A DELIBERATE DEPARTURE (the page's Exit, a world switch). The one-shots
-- the outbox still holds behind its pace go first, then PlayerLeaving: the server ends the
-- session on it, so anything after it was lost, and the page drops the outbox with the tab.
-- `leaving` = 'sent' tells the page it may navigate.
function net.leaving()
    if net.state == 'Joined' then
        if net.beforeLeaving then pcall(net.beforeLeaving) end -- finding 416: the metered script notes (avatars.lua)
        pcall(outbox.drain)
        pcall(function() mp.sendEvent('PlayerLeaving', {}) end)
    end
    pcall(mp.set, 'leaving', 'sent')
end

function net.switchTo(url)
    mp.set('publicStage', 'switchTo:' .. tostring(url))
    if type(url) ~= 'string' or url == '' then return false end
    -- ON PURPOSE. Leaving is deliberate: say so now, so the server lets go of us at once
    -- rather than after the crash grace. Best effort; the socket is about to go either way.
    net.leaving()
    -- The page owns navigation; Lua cannot reload itself. It mints a fresh login ticket and
    -- rebuilds the boot fragment for `url`.
    mp.set('switchTo', url)
    return true
end

function net.dialNow(url)
    if type(url) ~= 'string' or url == '' then return false end
    switching = true
    currentUrl = url
    mirrorTarget()
    reconnectAttempt = 0
    reconnectAt = nil
    reconnecting = false
    -- Party travel / world join: the destination is often STILL BOOTING when we dial (the
    -- gateway answers create before the world process listens). A refused socket inside
    -- this window must keep retrying rather than dead-ending at Failed — that is the
    -- normal arrival experience, not an error.
    switchDeadline = core.getRealTime() + 60
    -- We are about to hang up on purpose; the close this causes is not a loss.
    closingForSwitch = true
    mp.disconnect()
    net.start()
    return true
end

function net.onOpen()
    lastRecvAt = core.getRealTime()
    socketOpened = true
    dialWaited = 0 -- OT3-3844: the hello gets as long as the dial had
    silence = 0
    -- OT3-619: how long after the dial this hello leaves (see HELLO_LATE_SECONDS).
    local late = dialedAt and (core.getRealTime() - dialedAt) or 0
    helloLateBy = late > HELLO_LATE_SECONDS and late or nil
    send({
        t = 'SessionHello',
        proto = 3, -- the 2026-09-15 wire (2 = mp912026 overhaul: input tier, Solo/Party)
        engineHash = mp.getEngineHash(),
        lserVersion = 0,
        manifest = buildManifest(),
        -- Phase H: a headless simulation peer (OPENMW_MP_SYSTEM=1) is infrastructure, not a
        -- participant, so it asks the server to keep it out of the player list, the count,
        -- and maxPlayers. mp.isSystem() is false for every normal client.
        system = mp.isSystem(),
        -- We run a real engine, so we can hold cell actor authority. The server refuses to
        -- hand a cell to anything that does not claim this: authority is otherwise elected
        -- on network fitness, and a protocol-only client (a bot, a load tool) is a
        -- near-perfect RTT candidate that simulates nothing, freezing every NPC in the cell
        -- for everyone in it.
        simulatesActors = true,
        -- OT3-302: an honesty flag, not security. A bake with the page-command test hooks
        -- (link-openmw.sh writes scripts/mp/buildflags.lua only under OMW_TEST_HOOKS=1) says
        -- so, and a world that is not a harness world refuses it. Absent otherwise: json.lua
        -- drops a nil field, so a release hello keeps its exact old shape.
        testHooks = BUILD_TEST_HOOKS or nil,
        -- OT3-278: this client keeps an outbox (stamps one-shots with `oseq`, replays them).
        -- A sim peer does not: it is on the server's own host and holds no character.
        outbox = (not mp.isSystem()) and 1 or nil,
        -- Finding 2501: the engine under this page can turn a werewolf back unseen; the server ends no night without it.
        quietTurn = (not mp.isSystem()) and mp.quietWolfTurn ~= nil or nil,
    })
    setState('HelloSent')
end

-- OT3-1063 finding 032: EVERY CLOSE SAYS ITS CODE. The client said "Reconnecting" with no word of
-- why: a browser freezing a background tab, the edge ending an idle socket and the server's own
-- hang-up all read the same in the client log. The engine keeps the close's code and reason
-- (mp.status(), netmanager.cpp: an error's placeholder 0 is replaced by the close behind it).
function net.closeLine(st, state, silence)
    local code = type(st) == 'table' and tonumber(st.closeCode) or nil
    local reason = type(st) == 'table' and type(st.closeReason) == 'string' and st.closeReason or ''
    reason = reason:sub(1, 123):gsub('%c', ' ')
    return string.format('[mp] socket closed: code %s%s in %s, %s',
        code and tostring(math.floor(code)) or '?', reason ~= '' and (' (' .. reason .. ')') or '',
        tostring(state), silence and string.format('last frame %.1f s before', math.max(0, silence)) or 'nothing received yet')
end

function net.onClose()
    print(net.closeLine(mp.status(), net.state, socketOpened and (core.getRealTime() - lastRecvAt) or nil))
    -- OT3-503: the page is rebooting us into the layer we were redirected to; no redial here.
    if redirectDeadline then return end
    -- Our own hang-up, one line above in dialNow. Say nothing and schedule nothing: net.start()
    -- is already dialling the new world and will drive the state from here. Consumed on use, so
    -- only THIS close is excused.
    local hung = closingHung
    closingHung = false
    if closingForSwitch then
        closingForSwitch = false
        return
    end
    -- OT3-1063 finding 407: a verdict already landed (SessionDisconnect set Failed: SUPERSEDED,
    -- KICKED, BANNED...). The reconnect branch below fired anyway whenever an earlier drop had
    -- latched `reconnecting`, so a tab superseded while its link was dead redialled for ever (and
    -- before the server said SUPERSEDED on a resume, fetched a fresh ticket and kicked the newer
    -- tab back). Failed is terminal: the close behind it changes nothing.
    if net.state == 'Failed' then return end
    -- OT3-3844: ours, of a dial that hung. The same credential again (it was never sent), and nothing below: no
    -- rung of the ladder was tried, and the failures that raise the backoff are the refused dials.
    if hung then
        hungDials = hungDials + 1
        net.lastError, net.lastErrorDetail = nil, nil
        reconnectTotal = reconnectTotal + 1
        mp.set('reconnectTotal', string.format('%d', reconnectTotal))
        mp.set('hungDials', string.format('%d', hungDials))
        net.nextRetrySeconds = math.random() * HUNG_REDIAL_SECONDS
        reconnectAt = core.getRealTime() + net.nextRetrySeconds
        mp.set('nextRetrySeconds', string.format('%.2f', net.nextRetrySeconds))
        setState('Reconnecting')
        return
    end
    -- OT3-278: our own hang-up after a join step threw (net.onJson): redial on the backoff, on
    -- the token the Welcome may already have handed us.
    if redialAfterSetupError then
        redialAfterSetupError = false
        if net.resumeToken then authMode = 'resume'; triedResume = false end
        scheduleReconnect()
        return
    end
    -- OT3-619: the server hung up before it answered a hello that left late (see
    -- HELLO_LATE_SECONDS). That is our own stall, not a refusal: dial again now, on the same
    -- credential (the server never read it). First join, world switch or reconnect alike; once
    -- the redials are spent the close is handled below exactly as before.
    if helloLateBy and (net.state == 'HelloSent' or net.state == 'Connecting')
        and (net.lastError == nil or net.lastError == 'BAD_PROTO') and lateHelloRedials < LATE_HELLO_REDIALS then
        lateHelloRedials = lateHelloRedials + 1
        print(string.format('[mp] the hello left %.0f s after the dial (this client stalled) and the server had hung up (%s) -- dialling again (%d of %d)',
            helloLateBy, tostring(net.lastErrorDetail or net.lastError or 'closed'), lateHelloRedials, LATE_HELLO_REDIALS))
        mp.set('lateHelloRedials', string.format('%d', lateHelloRedials))
        local wasError, wasDetail = net.lastError, net.lastErrorDetail
        net.lastError = nil
        net.lastErrorDetail = nil
        if dial() then
            setState('Connecting')
            return
        end
        net.lastError, net.lastErrorDetail = wasError, wasDetail -- the dial was refused outright: fail as before
    end
    -- PROTOCOL.md has no in-band "account already exists" reply: a failed SessionRegister is a
    -- SessionDisconnect(AUTH_FAILED) + close. Implement register-then-login-on-exists as one
    -- reconnect with SessionLoginRequest instead.
    -- SSO ONLY: a login ticket is the only credential a real user has. If it fails (spent or
    -- expired), we do NOT fall back to a password login — password auth for users is disabled
    -- as an attack surface, and the SSO server refuses it anyway. Let it fall through to the
    -- Failed state, which surfaces "sign in again" and stops. No password ladder for SSO.
    if net.lastError == 'AUTH_FAILED' and authMode == 'resume' and not triedResume then
        -- Expired/unknown resume token: forget it. A parked resume token outranks a fresh SSO
        -- ticket on the happy path (it rejoins in place for free), but when it FAILS we must
        -- fall back to the ticket — the user's real credential — NOT to the password ladder.
        -- Otherwise a stale token in localStorage dead-ends every SSO login at "wrong server
        -- password" (the password path is disabled for users anyway). Only if there is no
        -- ticket do we drop to register/login.
        triedResume = true
        net.resumeToken = nil
        mp.setResumeToken('')
        net.lastError = nil
        -- The TRAVEL ticket (minted for this hop by the world we just left) outranks the
        -- boot-time env ticket, which is single-use and was spent on the first join. Reading
        -- the env here is what made every world switch fail: resume was refused by a world
        -- that had never seen us, and the fallback then presented the dead credential.
        local ticket = net.loginTicket
        if not ticket or ticket == '' then
            ticket = mp.getLoginTicket() or ''
        end
        if type(ticket) == 'string' and ticket ~= '' then
            authMode = 'ticket'
            net.loginTicket = ticket
        elseif ssoUser() then
            -- No ticket left and no password exists for this user: every remaining rung is
            -- the password ladder the server refuses. Ask the page instead of dead-ending.
            if askPageForFreshTicket('resume refused, no ticket in hand') then return end
            authMode = 'register' -- rescue already pending/spent; let it fail visibly
        else
            authMode = 'register'
        end
        if dial() then
            setState('Connecting')
            return
        end
    end
    if net.lastError == 'AUTH_FAILED' and authMode == 'register' and not triedLogin then
        -- An SSO user's register was refused ("this server uses single sign-on") — login
        -- would get the identical refusal. The only credential that can work is a fresh
        -- ticket, and only the page can mint one.
        if ssoUser() then
            if askPageForFreshTicket('register refused by SSO server') then
                net.lastError = nil
                return
            end
        else
            triedLogin = true
            authMode = 'login'
            net.lastError = nil
            if dial() then
                setState('Connecting')
                return
            end
        end
    end
    -- Connection LOST after we were in the world (server restart, wifi hop, CF recycling a
    -- long-lived socket). Previously this dead-ended at "reload the page to retry"; now we
    -- redial ourselves, and because the resume ticket is still parked the rejoin is in place
    -- (M8) — a blip should be invisible rather than a re-login.
    -- ...but NOT for a terminal credential failure. AUTH_FAILED means the credential is
    -- wrong, and no amount of redialling makes a wrong credential right. `reconnecting`
    -- latches after ANY earlier redial (a rate-limit blip is enough), and once latched this
    -- branch swallowed every later AUTH_FAILED — so a wrong password retried silently and
    -- forever instead of saying "sign in again". The auth ladder above has already tried the
    -- alternatives by the time we get here.
    if net.lastError == 'AUTH_FAILED' then
        -- Last stop before the terminal modal. For an SSO user this covers the spent or
        -- expired ticket (the world we dialed was slower than the ticket's life, or a
        -- reconnect re-presented one already redeemed): a fresh ticket fixes exactly this,
        -- so ask for one — once. A second AUTH_FAILED after a fresh ticket is a real
        -- refusal (ban, wrong account) and must surface.
        if ssoUser() and askPageForFreshTicket('credential refused: ' .. tostring(net.lastErrorDetail or net.lastError)) then
            net.lastError = nil
            return
        end
        net.lastErrorDetail = net.lastErrorDetail or 'sign in again'
        mp.set('lastError', tostring(net.lastError) .. ' ' .. tostring(net.lastErrorDetail))
        setState('Failed')
        return
    end
    -- ...but not inside the still-booting grace (switchDeadline): this ran BEFORE the
    -- switchDeadline branch below, so the first dial's 60 s grace was never honoured -- three
    -- refused sockets (~7 s) dead-ended at UNREACHABLE while the world process was still
    -- coming up (backlog 407).
    if not everJoined and reconnectAttempt >= UNREACHABLE_ATTEMPTS
        and not (switchDeadline and core.getRealTime() < switchDeadline) then
        net.lastError = net.lastError or 'UNREACHABLE'
        net.lastErrorDetail = net.lastErrorDetail or 'could not reach the server'
        mp.set('lastError', tostring(net.lastError) .. ' ' .. tostring(net.lastErrorDetail))
        setState('Failed')
        return
    end
    -- A SIM PEER whose world is gone has nothing to redial for. A human's client redials
    -- forever because the character is in there; a headless peer that once joined and then
    -- lost its server for 30 backoffs (5-10 minutes with the jittered 30 s cap) is an orphan of a world
    -- that was SIGKILLed out from under it, and it sat at ~360 MB redialling until the box
    -- was restarted. Quit and let the process end.
    if everJoined and mp.isSystem() and reconnectAttempt >= SYSTEM_GIVE_UP_ATTEMPTS then
        print(string.format('[mp] system peer: server gone for %d redials — quitting', reconnectAttempt))
        core.quit()
        return
    end
    -- `reconnecting` alone is not "was in the world": scheduleReconnect latches it inside the
    -- pre-join boot grace too, so the SECOND refused dial of a world still booting landed here,
    -- asked the page for a fresh ticket and stopped dialling -- 10 s later the player read
    -- "sign-in was refused" over a world that was simply not up yet. Before the first join a
    -- refused dial keeps retrying on the switchDeadline branch below.
    if net.state == 'Joined' or (reconnecting and everJoined) then
        if net.resumeToken or (mp.getResumeToken() ~= '') then
            authMode = 'resume'
            triedResume = false
            net.resumeToken = net.resumeToken or mp.getResumeToken()
        elseif ssoUser() then
            -- Dropped from the world with no resume token to rejoin on (the world process
            -- died and took it along, or none was ever parked). For an SSO user "login" is
            -- a guaranteed refusal — the reconnect would dial forever presenting a
            -- credential class the server rejects on principle. A fresh ticket is a clean
            -- rejoin instead.
            if askPageForFreshTicket('dropped without a resume token') then return end
            authMode = 'login' -- rescue spent; fail visibly rather than silently
            triedLogin = true
        else
            authMode = 'login' -- we had an account; register would just answer AUTH_FAILED
            triedLogin = true
        end
        net.lastError = nil
        scheduleReconnect()
        return
    end
    if net.state ~= 'Failed' then
        if net.state == 'Offline' then
            -- Clean close after joining (server restart, network drop): global.lua turns
            -- this into a "connection lost" notice via its wasJoined flag.
            setState('Offline')
        elseif switchDeadline and core.getRealTime() < switchDeadline then
            -- Mid-switch and the destination is not answering yet — it is booting. Keep
            -- dialling on the normal backoff until the deadline; only then is it a failure.
            scheduleReconnect()
            return
        else
            -- Closed before ever joining (server down/unreachable, refused upgrade):
            -- a real player must see a failure, not silence.
            net.lastError = net.lastError or 'UNREACHABLE'
            net.lastErrorDetail = net.lastErrorDetail or 'could not reach the server'
            mp.set('lastError', tostring(net.lastError) .. ' ' .. tostring(net.lastErrorDetail))
            setState('Failed')
        end
    end
end

local dispatch = {}

dispatch.SessionHelloOk = function(msg)
    net.serverName = msg.serverName
    mp.set('serverName', tostring(msg.serverName or ''))
    -- §M8: SessionResume is sent in HELLO_OK — AFTER SessionHello — so engine and content
    -- policy are enforced for a resume exactly as for a login.
    local auth
    if authMode == 'resume' then
        auth = { t = 'SessionResume', token = net.resumeToken }
    elseif authMode == 'ticket' then
        -- Phase B SSO. The ticket is single-use and ~60s-lived, so it is redeemed on this
        -- page load or not at all; onClose drops us to the password ladder rather than
        -- retrying a ticket that can no longer work.
        auth = { t = 'SessionLoginTicket', ticket = net.loginTicket }
    else
        auth = {
            t = (authMode == 'register') and 'SessionRegister' or 'SessionLoginRequest',
            account = mp.getName(),
            password = mp.getPassword(),
        }
    end
    -- THE SIM PEER'S SHARED SECRET. The server gates a SYSTEM peer on msg.serverPassword —
    -- a field distinct from the user password above — and this client never sent it, so the
    -- check compared '' against the configured secret and refused every peer with "wrong
    -- server password". The peer booted, loaded the world, failed auth and sat there: server
    -- authoritative NPC simulation was never actually running. Only a system peer sends this;
    -- a real user has no server password and is never checked against one.
    if mp.isSystem() then
        auth.serverPassword = mp.getPassword()
    end
    -- Character slots: an explicit selection rides every auth rung except resume (resume
    -- pins the character server-side; overriding it would swap personas mid-reconnect).
    -- Re-read the boot character HERE, not only at module load. The auth arrived at the
    -- server without a characterId while the fragment plainly carried one, so the world fell
    -- back to minting its own character and the wrong-world guard refused it. Whether the
    -- module-load env read raced or the state was lost, the fix is the same: ask again at the
    -- moment the answer matters.
    -- LOCAL, and that is the whole point. This used to assign to desiredCharId itself, which
    -- is module state the resume decision reads ("nil = nothing explicit was chosen, so a
    -- parked resume token may be used"). Setting it here left it non-nil forever after the
    -- first auth, so every later reconnect SKIPPED resume, fell through to a login ticket
    -- already spent at Welcome, and was refused — the endless "connection lost, reconnecting"
    -- on a connection the server still held open. An explicit switch (net.setCharacter) must
    -- still block resume; a passive fallback must only label the message being built.
    local charForAuth = desiredCharId
    if charForAuth == nil then
        -- The SESSION's confirmed character outranks the boot fragment: the fragment names
        -- the character the PAGE was opened with, which is wrong once the session has
        -- switched slots.
        if type(net.characterId) == 'string' and net.characterId ~= '' then
            charForAuth = net.characterId
        else
            local boot = mp.getBootCharacter()
            if type(boot) == 'string' and boot ~= '' then charForAuth = boot end
        end
    end
    if charForAuth and auth.t ~= 'SessionResume' then
        auth.characterId = charForAuth
    end
    send(auth)
    mp.set('authMode', authMode)
    setState('Authing')
end

dispatch.SessionWelcome = function(msg)
    net.playerId = msg.playerId
    net.sessionToken = msg.sessionToken
    -- Tokens are single use: a resumed session gets a fresh one, so always overwrite.
    if type(msg.sessionToken) == 'string' then
        mp.setResumeToken(msg.sessionToken)
    end
    -- ...and the copy in memory too. onClose redials with `net.resumeToken or <stored>`, so the
    -- token that got us HERE (the boot's stored one, or the one the last drop resumed with)
    -- outranked the fresh one: every SECOND drop of a page presented a spent token, was refused
    -- "resume token expired or unknown", fell to the spent boot ticket and a full page reboot.
    -- Prod 2026-10-14/16/18: the first resume of each page worked, the second never did.
    net.resumeToken = (type(msg.sessionToken) == 'string' and msg.sessionToken ~= '') and msg.sessionToken or nil
    net.authPath = authMode
    mp.set('authPath', authMode)
    net.motd = msg.motd
    -- M2: non-null playerRecord = stored snapshot to restore (json.null when fresh).
    net.playerRecord = (type(msg.playerRecord) == 'table' and msg.playerRecord ~= json.null)
        and msg.playerRecord or nil
    -- M5: server rules the client must honour locally (PvP gating, difficulty).
    net.flags = (type(msg.flags) == 'table' and msg.flags ~= json.null) and msg.flags or {}
    mp.set('pvp', tostring(net.flags.pvp == true))
    -- OT3-289: puppet.lua (a LOCAL script) reads the hit-prediction switch from here; absent = off
    -- (OT3-1093: the local roll is not the one that lands).
    pcall(function()
        require('openmw.storage').globalSection('mpCombat'):set('hitPrediction', net.flags.hitPrediction == true)
    end)
    -- OT3-3667: a blade's flash comes by the simulator's word; an older server says none, and our own dice go on showing it.
    if mp.setStrikesTold then pcall(mp.setStrikesTold, net.flags.flashes == true) end
    -- OT3-88: the server's difficulty is the one combat scales with, on this side and the peer's
    -- (whichever rules the body). The engine prefers it over the local slider from here on.
    if type(net.flags.difficulty) == 'number' then pcall(mp.setDifficulty, net.flags.difficulty) end
    -- OT3-505: players do not block players on the SIM PEER either. The same rule the client
    -- applies to a stranger's puppet (ghosts.lua bodyKey), world-wide: bodies pass only when
    -- the server says so and world pvp is off. The engine applies it to avatar bodies only
    -- (movement; blows and bolts still land), so on a client it changes nothing.
    if mp.setPlayerCollision then pcall(mp.setPlayerCollision, net.playerBodiesCollide(net.flags)) end
    -- Which movement model this world runs (the WoW model: the client owns its position), so a
    -- scenario asserts the right thing: under it there is no reconcile stream to wait for.
    mp.set('clientAuthority', tostring(net.flags.clientAuthority == true))
    -- OT3-450: the page offers inspect/summon only where [social] allows them (absent: an older
    -- server, which has neither).
    mp.set('inspectMode', type(net.flags.inspect) == 'string' and net.flags.inspect or 'off')
    mp.set('summonFriend', tostring(net.flags.summon == true))
    mp.set('playerId', tostring(msg.playerId))
    -- Character slots + onboarding profile: the account's slot list, which one this
    -- session plays, and whether the server demands a completed profile before Ready.
    switchDeadline = nil -- arrived: a later drop is a normal reconnect, not a boot wait
    switching = false    -- arrived: a later drop IS a normal reconnect, so resume applies again
    -- The ticket that got us in is now SPENT. Holding it would make the next reconnect retry
    -- a dead credential; a plain reconnect resumes, and a world switch mints a fresh one.
    net.loginTicket = nil
    -- ARRIVED: the ladder is spent only for THIS session. Its rungs were reset in net.start()
    -- alone, so the second outage of a page (a restart rejoined through login, then a crash)
    -- found triedLogin still set: register was refused ("account already exists"), login was
    -- never tried, and the player sat in Failed (s178). The next loss climbs a fresh ladder.
    triedLogin = false
    triedResume = false
    triedTicket = false
    net.characters =(type(msg.characters) == 'table' and msg.characters ~= json.null) and msg.characters or {}
    net.characterId = tostring(msg.characterId or '')
    if mp.setOwnCharacter and not mp.isSystem() then pcall(mp.setOwnCharacter, net.characterId) end -- finding 1131
    net.profile = (type(msg.profile) == 'table' and msg.profile ~= json.null) and msg.profile or {}
    desiredCharId = nil -- confirmed (or refused before we got here); default is right now
    -- OT3-278: the callback and the mirrors are not the join: one that throws (json.null in a
    -- slot list) must not stop SessionReady below.
    if net.onCharacters then
        local okC, errC = pcall(net.onCharacters)
        if not okC then guard.log('handler', 'session.onCharacters', errC) end
    end
    -- OT3-278: what the server has applied; nil from an older server (the outbox stays off).
    outbox.onWelcome(type(net.flags.oseq) == 'number' and net.flags.oseq or nil, net.characterId, msg.sessionToken)
    outbox.storedBook(net.playerRecord) -- finding 987: here, before a replay's Ack empties the tail
    mp.set('characterId', net.characterId)
    mp.set('characterCount', tostring(#net.characters))
    pcall(function() mp.set('characters', json.encode(net.characters)) end)
    mp.set('profileRequired', tostring(net.profile.required == true))
    -- SSO already captured the email; the picker only has to ask for a handle, and it needs
    -- the address to send back with it (ProfileSetup takes both).
    mp.set('profileEmail', tostring(net.profile.email or ''))
    mp.set('profileUsername', tostring(net.profile.username or ''))
    -- Back in the world: forget the backoff so the NEXT outage starts from 1s again rather
    -- than inheriting a 30s ceiling from an earlier bad patch. OT3-1034: and say nothing in
    -- chat about it (the page takes its screen down, if it ever put one up).
    lateHelloRedials = 0 -- OT3-619
    hungDials = 0 -- OT3-3844
    reconnectAttempt = 0
    reconnectAt = nil
    reconnecting = false
    mp.set('reconnectAttempt', '0')
    mp.set('reconnecting', 'false')
    if net.profile.required == true then
        -- The server will refuse Ready until email + username are set. Hold here; the
        -- profile UI submits ProfileSetup and the ok reply below sends Ready for us.
        setState('ProfileNeeded')
        if net.onProfileNeeded then net.onProfileNeeded() end
        return
    end
    send({ t = 'SessionReady' })
    everJoined = true
    setupFailures = 0
    if net.lastError == 'CLIENT_ERROR' then net.lastError, net.lastErrorDetail = nil, nil end
    setState('Joined')
    silence = 0
    -- Behind Ready on the same socket: the server is in the world when these arrive.
    outbox.onReady()
end

-- Onboarding: answer to ProfileSetup. On success while we were holding at ProfileNeeded,
-- complete the join. Failures surface to the UI via the callback.
local profileSeq = 0
dispatch.ProfileResult = function(msg)
    net.profileResult = msg
    mp.set('profileOk', tostring(msg.ok == true))
    mp.set('profileError', tostring(msg.error or ''))
    profileSeq = profileSeq + 1
    mp.set('profileSeq', tostring(profileSeq))
    if net.onProfileResult then net.onProfileResult(msg) end
    if msg.ok == true and net.state == 'ProfileNeeded' then
        net.profile.required = false
        send({ t = 'SessionReady' })
        setState('Joined')
        silence = 0
        outbox.onReady()
    end
end

-- Character slots: answer to CharacterCreate — carries the refreshed slot list.
dispatch.CharacterResult = function(msg)
    if type(msg.characters) == 'table' and msg.characters ~= json.null then
        net.characters = msg.characters
        mp.set('characterCount', tostring(#net.characters))
        mp.set('characters', json.encode(net.characters))
    end
    mp.set('charCreateOk', tostring(msg.ok == true))
    if net.onCharacters then net.onCharacters(msg) end
end

-- OT3-278: every one-shot up to msg.seq is applied (cumulative; batched by the server).
dispatch.Ack = function(msg)
    outbox.ack(msg.seq)
end

-- OT3-764: THE ROUND TRIP ENDS WHEN THE PONG ARRIVES, NOT WHEN A FRAME GETS TO IT. This handler
-- runs on the frame after the pong landed, so timing it here added a frame or two (40-105 ms on
-- a loaded machine, seconds in a hitch) to every sample. The engine stamps each SessionPong in
-- the socket's own message callback (mp.takePongArrival, the core.getRealTime clock) with
-- waitMs, the most that callback can have been held behind a busy main thread. A sample whose
-- wait is over PONG_LONG_WAIT_MS (a long frame, a hidden tab with no frames) says more about the
-- frame than the link and is dropped -- unless frames are that long every time (PONG_LATE_RUN in
-- a row), where a slightly high number beats none; a wait of PONG_HIDDEN_WAIT_MS or more (the
-- tab was hidden, a multi-second hitch) is never used. Without the stamp (a stubbed engine) the
-- frame gap since the last tick stands in for waitMs and the handler's own clock for arrival.
local PONG_LONG_WAIT_MS = 50
local PONG_HIDDEN_WAIT_MS = 1000
local PONG_LATE_RUN = 3
local pongLateRun = 0
dispatch.SessionPong = function(msg)
    local arrival = mp.takePongArrival() -- taken for every pong, so the queue stays in step
    local sentMs = tonumber(msg.clientTime)
    if not sentMs then return end
    local endMs, waitMs
    if type(arrival) == 'table' and tonumber(arrival.arrivalMs) then
        endMs, waitMs = tonumber(arrival.arrivalMs), tonumber(arrival.waitMs) or 0
    else
        local now = core.getRealTime()
        endMs = now * 1000
        waitMs = lastTickAt and math.max(0, now - lastTickAt) * 1000 or 0
    end
    if waitMs > PONG_LONG_WAIT_MS then
        pongLateRun = pongLateRun + 1
        if waitMs >= PONG_HIDDEN_WAIT_MS or pongLateRun < PONG_LATE_RUN then
            net.pongsDropped = (net.pongsDropped or 0) + 1
            return
        end
    else
        pongLateRun = 0
    end
    net.rttMs = math.max(0, math.floor(endMs - sentMs + 0.5))
    net.rttSeq = (net.rttSeq or 0) + 1 -- counts the samples taken (OT3-764's tests read it)
    mp.set('rttMs', tostring(net.rttMs))
    -- Finding 1525: the server's clock now: what it said, half the way back, and the wait since the pong arrived.
    local at = tonumber(msg.serverTime)
    if at and mp.setServerClock then pcall(mp.setServerClock, at + net.rttMs / 2 + math.max(0, core.getRealTime() * 1000 - endMs)) end
end

-- Disconnect codes that describe the SERVER's situation rather than a verdict on this client.
-- The world is coming back in seconds, so the honest response is to wait for it, not to eject
-- the player into a terminal modal they can only escape by reloading.
--
-- Everything else stays terminal, deliberately: BANNED and KICKED are decisions a moderator
-- made and must not be re-litigated by an auto-retry; SUPERSEDED means this character is open
-- somewhere else and reconnecting would have the two sessions fight; RATE means the client was
-- dropped for flooding, and hammering the door is precisely the wrong reply; BAD_ENGINE /
-- BAD_CONTENT / BAD_PROTO will refuse identically every time.
-- IP_CAP: too many sockets from this address RIGHT NOW -- which, for a player, is almost
-- always their own previous socket still draining after a wifi blip, gone in seconds. A
-- terminal modal for that would strand the exact person a reconnect exists for.
-- BACKLOG: the server's outbound buffer overflowed because this tab stopped reading (a
-- background tab the browser throttled or discarded). A resume ticket is parked for it, so
-- the returning tab rejoins in place instead of being told it flooded.
local TRANSIENT_DISCONNECT = { SHUTDOWN = true, SERVER_FULL = true, IP_CAP = true, BACKLOG = true }

-- OT3-503 (layers, off by default on the server): THIS CHARACTER PLAYS IN ANOTHER LAYER. The
-- world names it (`/w/<layer>`, same origin) and closes with REDIRECT. A layer is another copy of
-- the world, so the page REBOOTS into it with a fresh ticket (the same path a character switch
-- takes: nothing of this layer's world survives into the next), rather than redialling this
-- engine. Real time while the page has been asked and has not rebooted us yet (the local is
-- declared with rescueDeadline above, since net.onClose reads it).
dispatch.SessionRedirect = function(msg)
    local path = msg.wsPath
    -- Only a /w/<id> path on this origin: never a host, never a pattern character.
    if type(path) ~= 'string' or not string.match(path, '^/w/[%w_%-]+$') then
        print('[mp] ignoring a malformed redirect: ' .. tostring(path))
        return
    end
    local url, n = string.gsub(targetUrl(), '/w/[^/?#]*', path, 1)
    if n ~= 1 then
        print('[mp] cannot follow a redirect to ' .. path .. ': this session was not dialled through /w/')
        return
    end
    redirectDeadline = core.getRealTime() + 15
    currentUrl = url
    mirrorTarget()
    print('[mp] this character plays in another layer of the world: moving to ' .. path)
    mp.set('layerRedirect', string.format('%d|%s', nowMs(), url)) -- %d: nowMs is math.floor
    setState('Reconnecting')
end

dispatch.SessionDisconnect = function(msg)
    -- OT3-503: the close that follows a followed redirect is the move itself, not a failure. A
    -- redirect this client could not follow falls through to Failed (the code is shown).
    if msg.code == 'REDIRECT' and redirectDeadline then return end
    -- OT3-619: BAD_PROTO on a socket whose hello left late is the server's hello window, not a
    -- verdict on this client. NOT Failed here: the page reads the state once a second and ends
    -- the session on Failed. The close that follows decides (net.onClose): a redial, the
    -- reconnect ladder after a join, or Failed with this code once the redials are spent.
    if msg.code == 'BAD_PROTO' and helloLateBy and net.state ~= 'Joined' then
        net.lastError = msg.code
        net.lastErrorDetail = msg.detail
        print('[mp] server disconnect: BAD_PROTO (' .. tostring(msg.detail) .. ') after a late hello')
        return
    end
    net.lastError = msg.code
    net.lastErrorDetail = msg.detail
    print('[mp] server disconnect: ' .. tostring(msg.code) .. ' (' .. tostring(msg.detail) .. ')')
    mp.set('lastError', tostring(msg.code) .. ' ' .. tostring(msg.detail or ''))
    -- A RESTART IS NOT A FAILURE. SHUTDOWN used to land here and set Failed, so every deploy —
    -- and every rolling restart, the very thing meant to avoid an outage — threw all its players
    -- into the fatal modal. Leaving the state alone lets onClose fall through to the ordinary
    -- reconnect ladder, which backs off, redials, and rejoins in place if its resume token
    -- survived (or through a fresh ticket if the world forgot it, which a restart guarantees).
    if TRANSIENT_DISCONNECT[msg.code] then
        queued = msg.code == 'SERVER_FULL' -- finding 658
        mp.set('worldQueue', queued and tostring(msg.detail or '') or '') -- finding 1258: the server's words, on the page
        mp.set('serverRestarting', '1')
        -- OT3-278: the world is UP but nothing simulates it (its sim peer is being recovered).
        -- Not "unreachable": keep redialling past the first-dial grace for as long as the server
        -- keeps saying so, and get in by ourselves once it is simulated again.
        mp.set('serverRecovering', msg.recovering == true and '1' or '')
        if (msg.recovering == true or queued) and not everJoined then
            switchDeadline = core.getRealTime() + 60
        end
        return
    end
    -- OT3-1063 finding 406: a session the server ended for good stores no outbox tail: another tab
    -- holds the character (SUPERSEDED), or a moderator ended it.
    if msg.code == 'SUPERSEDED' or msg.code == 'KICKED' or msg.code == 'BANNED' then pcall(outbox.onEnded) end
    if msg.code ~= 'AUTH_FAILED' then
        setState('Failed')
    end
end

function net.onJson(str)
    lastRecvAt = core.getRealTime()
    silence = 0
    local ok, msg = pcall(json.decode, str)
    if not ok or type(msg) ~= 'table' or type(msg.t) ~= 'string' then
        print('[mp] bad session frame: ' .. tostring(msg))
        return
    end
    local handler = dispatch[msg.t]
    if handler then
        -- OT3-278: isolated; a join step that threw fails closed (see setupFailures).
        local okH, errH = pcall(handler, msg)
        if not okH then
            guard.log('handler', 'session.' .. msg.t, errH)
            if (msg.t == 'SessionWelcome' or msg.t == 'SessionHelloOk')
                and net.state ~= 'Joined' and net.state ~= 'ProfileNeeded' then
                setupFailures = setupFailures + 1
                net.lastError = 'CLIENT_ERROR'
                net.lastErrorDetail = 'joining failed: ' .. tostring(errH)
                mp.set('lastError', 'CLIENT_ERROR ' .. net.lastErrorDetail)
                if setupFailures < SETUP_TRIES then
                    redialAfterSetupError = true
                else
                    setState('Failed')
                end
                pcall(mp.disconnect)
            end
        end
    else
        print('[mp] unhandled session message: ' .. msg.t)
    end
end

function net.tick()
    -- NOT gated on Joined any more: the reconnect scheduler has to run precisely when we are
    -- NOT connected. Real time throughout — onUpdate dt pauses with the world, and a paused
    -- tab must still redial.
    local now = core.getRealTime()
    local step = lastTickAt and math.max(0, now - lastTickAt) or 0
    lastTickAt = now
    -- The page was asked for a fresh ticket and has not rebooted us. Headless clients, a
    -- lapsed locker session, or an exhausted rescue budget all land here: surface the old
    -- terminal failure instead of waiting on a rescue that is not coming.
    if rescueDeadline and rescueHere then
        local ticket = mp.getLoginTicket() or ''
        if ticket ~= '' and ticket ~= net.loginTicket then
            print('[mp] a fresh ticket from the page: dialling with it')
            rescueDeadline = nil
            freshTicketAt = now
            net.loginTicket = ticket
            authMode = 'ticket'
            net.lastError = nil
            net.lastErrorDetail = nil
            if dial() then setState('Connecting') else scheduleReconnect() end
            return
        end
    end
    if rescueDeadline and now >= rescueDeadline then
        rescueDeadline = nil
        if net.state ~= 'Joined' then
            net.lastError = 'AUTH_FAILED'
            net.lastErrorDetail = 'sign in again'
            mp.set('lastError', 'AUTH_FAILED sign in again')
            setState('Failed')
            return
        end
    end
    if redirectDeadline and now >= redirectDeadline then
        redirectDeadline = nil
        net.lastError = 'REDIRECT'
        net.lastErrorDetail = 'could not move to another layer of the world'
        mp.set('lastError', 'REDIRECT ' .. net.lastErrorDetail)
        setState('Failed')
        return
    end
    if redirectDeadline then return end
    if reconnectAt and now >= reconnectAt then
        reconnectAt = nil
        if dial() then
            setState('Connecting')
        else
            scheduleReconnect() -- dial refused outright; back off and try again
        end
        return
    end
    -- OT3-3844: on the way back only. Before the first join the gateway holds a dial while the world starts, and
    -- the count of failures there ends in "could not reach the server". In ticks of at most a second, as the
    -- silence below: a frame that took a minute is no minute of waiting. An open and an answer that arrived
    -- since the last frame were handled before this. The simulator's dial blocks and never hangs here.
    if reconnecting and everJoined and not closingHung and not mp.isSystem()
        and (net.state == 'Connecting' or net.state == 'HelloSent') then
        dialWaited = dialWaited + math.min(step, LIVENESS_STEP_MAX)
        if dialLimit and dialWaited > dialLimit then
            print(string.format('[mp] no answer to this dial for %.0f s (%s) -- hanging it up and dialling again', dialWaited, net.state))
            closingHung = true
            mp.disconnect() -- reports a close (netmanager.cpp), which net.onClose turns into the next dial
        end
        return
    end
    if net.state ~= 'Joined' then return end
    if now - lastRecvAt > RECV_TIMEOUT_SECONDS then
        print(string.format('[mp] nothing received for %d s — hanging up to reconnect', math.floor(now - lastRecvAt)))
        mp.disconnect() -- onClose sees state == Joined and schedules the redial
        return
    end
    silence = silence + math.min(step, LIVENESS_STEP_MAX)
    mp.set('silence', string.format('%.1f', silence))
    if silence > LIVENESS_SECONDS then
        print(string.format('[mp] no answer for %.0f s of play -- connection presumed lost, reconnecting', silence))
        silence = 0
        outbox.onLost()
        mp.disconnect() -- onClose sees state == Joined: "Connection lost", then the redial
        return
    end
    outbox.tick(now)
    -- OT3-652: a STALL PROBE. Silence is reset by session frames only, which on a quiet link are
    -- the 3 s pongs, so 2-3 s of it was normal and could not tell a stall. After STALL_PROBE_SECONDS
    -- without one, a ping goes out each second: a healthy link answers within its round trip, so
    -- `silence` (mirrored for the harness) measures a real stall. OT3-1036: no player sees it any
    -- more (the top-right indicator is gone); the round trip and the silence stay in omw.state.
    if now - lastSendTime >= PING_IDLE_SECONDS or now - lastPingAt >= PING_EVERY_SECONDS
        or (silence >= STALL_PROBE_SECONDS and now - lastPingAt >= STALL_PROBE_SECONDS) then
        lastPingAt = now
        send({ t = 'SessionPing', clientTime = nowMs() })
    end
end

net.outbox = outbox -- OT3-278: global.lua reaches it here (no new top-level local there)

return net
