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

-- OT3-504 (presence #4): the name line carries the level and the friend cue when the server
-- sent them for this viewer ([presence] plateLevel decides who may see a level; the friend cue
-- reaches only the friend). Text, so the cue is not colour-only.
function M.nameLine(name, level, friend)
    local s = tostring(name or '?')
    local l = tonumber(level)
    if l and l >= 1 then s = s .. ' - Lv ' .. math.floor(l) end
    if friend then s = s .. ' (friend)' end
    return s
end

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
M.STYLE = { plate = 'plate', down = 'down', held = 'held', help = 'help', party = 'party', friend = 'friend' }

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

-- OT3-278: the server's presence marks (PlayerBusyMarks: [{id, mark}]) as plate status text.
-- A downed status wins; '…' for a player in a window, '(away)' for a hidden tab, '(AFK)'.
M.MARK_TEXT = { busy = '...', away = '(away)', afk = '(AFK)' }
function M.mergeStatus(downed, marks)
    local out = {}
    for _, m in ipairs(marks or {}) do
        if type(m) == 'table' and type(m.id) == 'number' and M.MARK_TEXT[m.mark] then out[m.id] = M.MARK_TEXT[m.mark] end
    end
    for id, st in pairs(downed or {}) do out[id] = st end
    return out
end

-- OT3-450: CHAT BUBBLES. A line another player said (any channel this viewer received except
-- whispers and server notices) shows over their plate for BUBBLE_S: quoted, at most BUBBLE_MAX
-- characters, wrapped at BUBBLE_WRAP. Part of the plate, so stealth, occlusion, distance and the
-- plates toggle govern it too; no plate in view (out of range, own body) = no bubble.
M.BUBBLE_S = 8
M.BUBBLE_MAX = 90
M.BUBBLE_WRAP = 32

-- The first n bytes of s, never ending inside a UTF-8 character (a cut one draws as garbage).
local function cut(s, n)
    if #s <= n then return s end
    local i = n
    while i > 0 do
        local b = s:byte(i + 1)
        if not b or b < 128 or b >= 192 then break end -- s[i+1] starts a character: cut before it
        i = i - 1
    end
    return s:sub(1, i)
end
M.cut = cut

function M.bubbleText(text, emote)
    local t = tostring(text or ''):gsub('%s+', ' '):gsub('^ ', ''):gsub(' $', '')
    if t == '' then return nil end
    if #t > M.BUBBLE_MAX then t = cut(t, M.BUBBLE_MAX - 3):gsub(' [^ ]*$', '') .. '...' end
    local lines, cur = {}, ''
    for word in t:gmatch('%S+') do
        while #word > M.BUBBLE_WRAP do -- one long token: cut it
            if cur ~= '' then lines[#lines + 1] = cur; cur = '' end
            local head = cut(word, M.BUBBLE_WRAP)
            if head == '' then head = word:sub(1, M.BUBBLE_WRAP) end -- not UTF-8 at all: bytes
            lines[#lines + 1] = head
            word = word:sub(#head + 1)
        end
        if cur == '' then cur = word
        elseif #cur + 1 + #word <= M.BUBBLE_WRAP then cur = cur .. ' ' .. word
        else lines[#lines + 1] = cur; cur = word end
    end
    if cur ~= '' then lines[#lines + 1] = cur end
    local body = table.concat(lines, '\n')
    if emote then return '*' .. body .. '*' end
    return '"' .. body .. '"'
end

-- Which chat lines get a bubble: data = the ChatMessage body (channel, fromId, text, emote).
function M.bubbleFor(data)
    if type(data) ~= 'table' or type(data.fromId) ~= 'number' then return nil end
    local ch = tostring(data.channel or 'say')
    if ch == 'whisper' or ch == 'server' then return nil end
    return M.bubbleText(data.text, data.emote == true)
end

-- plates: array of {id, name, title, pos = {x,y,z}, rank}; cam = {x,y,z}. The first MAX_PLATES within
-- MAX_DIST: one's own people first (rank: RANK_*, none = everybody else), then the nearest.
-- Finding 1705: inSight(plate) -> bool, asked only when there are more people than plates: the
-- ones out of the picture come last. The nearest 20 of a crowd stood mostly behind and beside the
-- camera, held every plate and drew nothing, and the people in front had no names.
M.RANK_DOWN, M.RANK_PARTY, M.RANK_FRIEND, M.RANK_OTHER = 1, 2, 3, 4
function M.select(plates, cam, maxN, maxDist, inSight)
    maxN, maxDist = maxN or M.MAX_PLATES, maxDist or M.MAX_DIST
    local out = {}
    for _, p in ipairs(plates or {}) do
        local dx, dy, dz = p.pos.x - cam.x, p.pos.y - cam.y, p.pos.z - cam.z
        local d = math.sqrt(dx * dx + dy * dy + dz * dz)
        if d <= maxDist then out[#out + 1] = { plate = p, dist = d, rank = p.rank or M.RANK_OTHER } end
    end
    if inSight and #out > maxN then
        for _, o in ipairs(out) do if not inSight(o.plate) then o.rank = o.rank + M.RANK_OTHER end end
    end
    table.sort(out, function(a, b)
        if a.rank ~= b.rank then return a.rank < b.rank end
        return a.dist < b.dist
    end)
    local sel = {}
    for i = 1, math.min(maxN, #out) do sel[i] = out[i].plate end
    return sel
end

-- OT3-278 (presence F1): WHO MAY SEE A PLATE. The viewer learns another player's stealth from
-- the effects already mirrored onto their puppet (avatars.lua VISIBLE_EFFECT: invisibility and
-- chameleon travel so the engine can fade the body) and their sneak from the pose flag
-- (bit 1, the posture). Nothing new travels: the plate reads exactly what the body shows.
--   * Invisibility, or Chameleon >= CHAM_HIDE: no plate, except for a party member (dimmed).
--   * Chameleon below that: the plate fades with the body (alpha 1 - cham/100, never below .25).
--   * Sneaking: no plate beyond SNEAK_DIST, except for a party member.
-- A duel opponent is not a party member: a duel is exactly where invisibility must work.
-- A downed marker is never hidden (it is a call for help, and a downed body is not sneaking).
M.CHAM_HIDE = 75
M.SNEAK_DIST = 500
M.PARTY_STEALTH_ALPHA = 0.35

-- -> alpha in [0, 1]; 0 = no plate. s = {invis, cham, sneak}, party = bool, dist = units.
function M.stealthAlpha(s, party, dist)
    if not s then return 1 end
    local cham = tonumber(s.cham) or 0
    local hidden = (tonumber(s.invis) or 0) > 0 or cham >= M.CHAM_HIDE
    if hidden then return party and M.PARTY_STEALTH_ALPHA or 0 end
    if s.sneak and not party and (dist or 0) > M.SNEAK_DIST then return 0 end
    if cham > 0 then return math.max(0.25, 1 - cham / 100) end
    return 1
end

-- OT3-278 (presence F2): OCCLUSION. A plate whose head is behind world geometry, a door or the
-- terrain (a ray from the camera, env.occluded) fades out instead of showing through the wall.
-- The ray is throttled: at most OCC_PER_FRAME plates are tested a frame, round robin, and none
-- more often than OCC_EVERY seconds -- 20 plates cost 2 rays a frame. A plate with no answer yet
-- shows (the old behaviour); the fade runs FADE_PER_S of alpha per second either way.
M.OCC_PER_FRAME = 2
M.OCC_EVERY = 0.25
M.FADE_PER_S = 4
-- The last part of the range fades with distance instead of popping at MAX_DIST.
M.FAR_FADE = 0.8

local function distAlpha(d)
    local start = M.MAX_DIST * M.FAR_FADE
    if d <= start then return 1 end
    return math.max(0, 1 - (d - start) / (M.MAX_DIST - start))
end

-- OT3-278 (presence F4): party cues from the party frame the client already receives
-- (PartyUpdate: hp = {current, base}, busy = in a menu or dialogue). -> "[#####---]" or nil.
M.HP_BAR = 8
function M.hpBar(hp)
    if type(hp) ~= 'table' then return nil end
    local c, b = tonumber(hp[1]), tonumber(hp[2])
    if not c or not b or b <= 0 then return nil end
    local n = math.max(0, math.min(M.HP_BAR, math.ceil(math.max(0, c) / b * M.HP_BAR)))
    return '[' .. string.rep('|', n) .. string.rep('.', M.HP_BAR - n) .. ']'
end
function M.partyLabel(name, title, status, member)
    local base = M.label(name, title, status)
    if not member then return base end
    local extra = {}
    local bar = M.hpBar(member.hp)
    if bar then extra[#extra + 1] = bar end
    if member.busy then extra[#extra + 1] = '(busy)' end
    if #extra == 0 then return base end
    return base .. '\n' .. table.concat(extra, ' ')
end

-- OT3-3644: what stays of a plate while the game's own label names that player: how they are (a party member's health bar and
-- "(busy)", the status line), or nil. Name, level, "(friend)" and title go: they are the plate the label stands in for.
function M.besideLabel(status, member)
    local s = (status and status ~= '') and tostring(status) or nil
    if not member then return s end
    local more = M.partyLabel('', nil, nil, member):sub(2) -- without the empty name's line
    if more == '' then return s end
    return s and (s .. '\n' .. more) or more
end

-- OT3-976: PLATES OF PLAYERS STANDING TOGETHER. Each plate is drawn at its own head, so two or
-- three players within a few metres put their plates on one screen spot and the texts pile into
-- one unreadable jumble. After projection, the plates are laid out in the selection's order (one's
-- own people, then the nearest first: finding 1705): a plate keeps its spot unless its box overlaps a plate already
-- placed, and then it moves up to sit just above that plate (again until it is clear). At most
-- STACK_MAX lifts: a plate that would need more is not drawn this frame (the farthest of a crowd
-- go first). Plates that do not overlap are drawn exactly where they were before.
-- Boxes are ESTIMATED in UI units (Lua has no font metrics; the engine element is a 16-point
-- multiline Text anchored at its bottom centre): PLATE_EM of the text size per character of the
-- longest line, PLATE_LINE per line.
M.PLATE_SIZE = 16
M.PLATE_EM = 0.55
M.PLATE_LINE = 18
M.STACK_GAP = 2
M.STACK_MAX = 3
-- A very near player (camera to head under NEAR_DIST, e.g. one standing in the first-person
-- view) has a plate across the middle of the screen: it fades towards NEAR_ALPHA by NEAR_MIN.
-- A downed marker never fades (it is a call for help).
M.NEAR_DIST = 120
M.NEAR_MIN = 50
M.NEAR_ALPHA = 0.35

-- OT3-3644: ONE NAME, NOT TWO. While the game's own boxed label names a player (the crosshair is on them, within reach), the
-- plate under it says the same name again, so it fades out. Nobody else's plate moves: a hidden one keeps its place in the
-- stack. How they are and what they say stays, without the name: the countdown over a downed player, a party member's health,
-- the status line, a chat line. Level, title and "(friend)" go with the name. LABEL_HOLD: the plate stays away
-- this long after the label went, so it does not flicker while the crosshair runs along somebody's edge.
M.LABEL_HOLD = 0.4

local function ulen(s) return select(2, tostring(s):gsub('[^\128-\191]', '')) end

-- -> w, h of a plate's text box in UI units.
function M.plateBox(text)
    local lines, widest = 0, 0
    for line in (tostring(text or '') .. '\n'):gmatch('([^\n]*)\n') do
        lines = lines + 1
        widest = math.max(widest, ulen(line))
    end
    return widest * M.PLATE_SIZE * M.PLATE_EM, math.max(1, lines) * M.PLATE_LINE
end

-- -> the alpha factor for a plate dist units from the camera (1 beyond NEAR_DIST).
function M.nearAlpha(dist)
    if not dist or dist >= M.NEAR_DIST then return 1 end
    local f = math.max(0, math.min(1, (dist - M.NEAR_MIN) / (M.NEAR_DIST - M.NEAR_MIN)))
    return M.NEAR_ALPHA + (1 - M.NEAR_ALPHA) * f
end

-- OT3-1040: the stacking itself, on parallel arrays the caller owns and reuses every frame, so
-- the per-frame layout allocates nothing (update() runs it 60 times a second over up to 20
-- plates; s871 on 88b3e8a1 timed the plates at 1.5 ms a frame). X[i] = false: plate i is not
-- drawn. Writes OSY[i] (the bottom to draw at, or false when the stack is full) and OL[i]
-- (lifts) for i = 1..n; P = { x0, x1, y0, y1 } scratch arrays of the plates already placed.
local function stack(n, X, Y, W, H, OSY, OL, P)
    local px0, px1, py0, py1 = P.x0, P.x1, P.y0, P.y1
    local np = 0
    for i = 1, n do
        local sx = X[i]
        if not sx then OSY[i] = false; OL[i] = 0
        else
            local hw, h = W[i] / 2, H[i]
            local x0, x1 = sx - hw, sx + hw
            local bottom, lifts = Y[i], 0
            local moved = true
            while moved and lifts <= M.STACK_MAX do
                moved = false
                for k = 1, np do
                    if x0 < px1[k] and px0[k] < x1 and bottom - h < py1[k] and py0[k] < bottom then
                        bottom = py0[k] - M.STACK_GAP
                        lifts = lifts + 1
                        moved = true
                        break
                    end
                end
            end
            if lifts > M.STACK_MAX then OSY[i] = false; OL[i] = lifts
            else
                np = np + 1
                px0[np], px1[np], py0[np], py1[np] = x0, x1, bottom - h, bottom
                OSY[i], OL[i] = bottom, lifts
            end
        end
    end
end

-- Sized up front for `size` plates, so a crowd that stacks differently from one frame to the
-- next never grows an array mid-game.
local function scratch(size)
    local s = { X = {}, Y = {}, W = {}, H = {}, OSY = {}, OL = {}, P = { x0 = {}, x1 = {}, y0 = {}, y1 = {} } }
    for i = 1, size or 0 do
        s.X[i], s.Y[i], s.W[i], s.H[i], s.OSY[i], s.OL[i] = false, 0, 0, 0, false, 0
        s.P.x0[i], s.P.x1[i], s.P.y0[i], s.P.y1[i] = 0, 0, 0, 0
    end
    return s
end

-- items: { {sx, sy (the plate's bottom centre), w, h} | false } in distance order, nearest
-- first (false = not drawn). -> { {sy, lifts} | false } per item: the bottom to draw at, or
-- false when the stack is full. Only ever moves a plate up; a plate clear of the others keeps
-- its sy exactly. (The table form, for callers and tests; update() uses stack() directly.)
function M.deoverlap(items)
    local s = scratch()
    local n = #items
    for i = 1, n do
        local it = items[i]
        if it then s.X[i], s.Y[i], s.W[i], s.H[i] = it.sx, it.sy, it.w, it.h else s.X[i] = false end
    end
    stack(n, s.X, s.Y, s.W, s.H, s.OSY, s.OL, s.P)
    local out = {}
    for i = 1, n do out[i] = s.OSY[i] and { sy = s.OSY[i], lifts = s.OL[i] } or false end
    return out
end

-- env = { cameraPos() -> {x,y,z}, project(x,y,z) -> sx, sy | nil (behind the camera),
--         create() -> element{show(text,x,y,style,alpha), hide(), destroy()}, posOf(obj) -> {x,y,z} | nil,
--         optional: liveOf(obj) -> bool (OT3-1066: an enabled body in the viewer's own space),
--         onScreen(x,y,z) -> bool (finding 1705: in the picture, or just beside it),
--         cellKey() -> the viewer's server cell key (OT3-1066: downed markers in our space only),
--         optional: labelled() -> the id of whom the game's own label names now | nil, idOf(obj) -> id (OT3-3644),
--         optional: stealthOf(obj) -> {invis, cham} | nil, occluded(cam, pos) -> bool | nil, now() }
-- Plates in the list may carry `sneak = true` (global.lua, from the pose flag).
function M.new(env)
    local self = { enabled = true, list = {}, pool = {}, acc = 0, status = {}, markers = {}, party = {},
        sel = {}, drawn = {}, occNext = 1, bubbles = {},
        -- OT3-1040: per-frame work, mirrored with the cost: frames updated, plate boxes measured
        -- (only when a plate's text changed) and elements re-laid out (only when one moved).
        work = { frames = 0, boxes = 0, shows = 0 } }
    local function now() return env.now and env.now() or 0 end
    -- OT3-1040: the frame's scratch, reused every frame (update() allocates nothing of its own:
    -- garbage made 60 times a second is paid for by GC steps inside the frame that makes it).
    local S = scratch(M.MAX_PLATES)
    local occPos = { x = 0, y = 0, z = 0 }
    local spare = {} -- slot -> the drawn-record table of a hidden element, reused when it shows again

    -- OT3-450: a chat line from player `data.fromId` (player.lua, every ChatMessage received).
    function self.say(data)
        local txt = M.bubbleFor(data)
        if not txt then return end
        self.bubbles[data.fromId] = { text = txt, at = now() }
        self.acc = M.RATE -- show it on the next update
    end

    -- OT3-294: id -> status line (downed players), set by player.lua.
    function self.setStatus(map) self.status = map or {} end

    -- OT3-278: id -> {hp = {c, b}, busy} for the members of our party (player.lua, PartyUpdate).
    function self.setParty(map) self.party = map or {}; self.acc = M.RATE end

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
                    x = o.x, y = o.y, z = o.z, cellKey = o.cellKey } -- OT3-1066: drawn only in that space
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

    local function forget(i)
        local c = self.drawn[i]
        if c then spare[i] = c end
        self.drawn[i] = false
    end

    function self.hideAll()
        for i, e in ipairs(self.pool) do e.hide(); forget(i) end
    end

    local inSight = env.onScreen and function(p) return env.onScreen(p.pos.x, p.pos.y, p.pos.z) end or nil -- finding 1705

    -- THE SLOW HALF (RATE Hz): who gets a plate, its text, style and stealth alpha.
    local function refresh(cam)
        local t = now()
        local live, seen = {}, {}
        for _, p in ipairs(self.list) do
            -- OT3-278: a plate with no id (seen[nil] threw) blanked EVERY plate, every refresh.
            local pos = (type(p) == 'table' and p.id ~= nil) and env.posOf(p.obj) or nil
            -- OT3-1066: a body that is not a live one in the viewer's own space gets no plate:
            -- disabled (a refused remove leaves the old body disabled), or in another cell or
            -- worldspace (its coordinates mean nothing here: an interior's are local).
            if pos and env.liveOf and not env.liveOf(p.obj) then pos = nil end
            local mk = self.markers[p.id]
            if pos and (self.enabled or mk) then
                seen[p.id] = true
                -- A body lying down: the marker sits lower than a standing head. OT3-1066: so does
                -- a DEAD one's name. A corpse lies a whole minute now (OT3-1076's wait) and its
                -- plate stayed at head height, 120 u over the origin of a body flat on the ground:
                -- a name in the air over nobody (s1300's 30 s frame from B: A's name hung over the
                -- water, high above A's body lying on the shore).
                local low = mk or (env.deadOf and env.deadOf(p.obj) == true)
                local dz = low and M.BODY_Z or M.HEAD_Z
                live[#live + 1] = { id = p.id, obj = p.obj, name = p.name, title = p.title, status = self.status[p.id], marker = mk,
                    sneak = p.sneak == true, dz = dz, level = p.level, friend = p.friend == true,
                    rank = mk and M.RANK_DOWN or self.party[p.id] and M.RANK_PARTY or p.friend == true and M.RANK_FRIEND or nil,
                    pos = { x = pos.x, y = pos.y, z = pos.z + dz } }
            end
        end
        -- A downed player whose body we do not puppet (out of the plate list): where the server says they fell.
        -- OT3-1066: only when they fell in OUR space. A party member is told of every down
        -- (server downed.ts audience), and a marker stays while we change cell: its x/y/z in
        -- another interior (or outdoors while we are in one) is a spot in ours where nobody lies.
        local here = env.cellKey and env.cellKey() or nil
        for id, mk in pairs(self.markers) do
            if not seen[id] and mk.x and (not env.cellKey or M.sameSpaceKey(here, mk.cellKey)) then
                live[#live + 1] = { id = id, name = mk.name, marker = mk, rank = M.RANK_DOWN, pos = { x = mk.x, y = mk.y, z = (mk.z or 0) + M.BODY_Z } }
            end
        end
        for id, b in pairs(self.bubbles) do
            if t - b.at >= M.BUBBLE_S or t < b.at then self.bubbles[id] = nil end
        end
        local sel = M.select(live, cam, nil, nil, inSight)
        local prev = {}
        for _, s in ipairs(self.sel) do prev[s.id] = s end
        local out = {}
        for i, p in ipairs(sel) do
            local member = self.party[p.id]
            local s = prev[p.id] or { id = p.id, alpha = nil }
            s.obj, s.dz, s.fixed = p.obj, p.dz, (p.obj == nil) and p.pos or nil
            s.oid = p.obj and env.idOf and env.idOf(p.obj) or nil
            s.nameless = nil -- what stays of the plate beside the game's label
            if p.marker then
                local txt, style = M.markerText(p.marker, t)
                s.text, s.style, s.want = tostring(p.name or p.marker.name or 'Someone') .. '\n' .. txt, style, 1
                s.nameless = txt
            else
                s.text = M.partyLabel(M.nameLine(p.name, p.level, p.friend), p.title, p.status, member)
                s.nameless = M.besideLabel(p.status, member)
                local b = self.bubbles[p.id]
                if b and t - b.at >= 0 and t - b.at < M.BUBBLE_S then
                    s.text = b.text .. '\n' .. s.text
                    s.nameless = s.nameless and (b.text .. '\n' .. s.nameless) or b.text
                end
                s.style = member and M.STYLE.party or (p.friend and M.STYLE.friend) or M.STYLE.plate
                local dx, dy, dz = p.pos.x - cam.x, p.pos.y - cam.y, p.pos.z - cam.z
                local st = env.stealthOf and p.obj and env.stealthOf(p.obj) or nil
                if st or p.sneak then st = st or {}; st.sneak = p.sneak end
                s.want = M.stealthAlpha(st, member ~= nil, math.sqrt(dx * dx + dy * dy + dz * dz))
            end
            out[i] = s
        end
        self.sel = out
    end

    -- Every frame: re-project the selected plates (cheap: <= MAX_PLATES projections), test a
    -- couple for occlusion, step the fades, and touch an element only when something changed.
    -- OT3-1040: and allocate nothing doing it. A plate's box (plateBox: string scans of its
    -- text) is measured when its text changes, not every frame; positions, boxes and the stack
    -- live in the reused scratch S; a drawn record is updated in place. env.beginFrame (when
    -- given) runs once before the projections, so per-frame engine state (the GUI scale) is
    -- read once a frame, not once a plate.
    function self.update(dt)
        if not self.enabled and next(self.markers) == nil then return 0 end
        dt = dt or 0
        local cam = env.cameraPos()
        if not cam then self.hideAll(); return 0 end
        if env.beginFrame then env.beginFrame() end
        self.acc = self.acc + dt
        if self.acc >= M.RATE then
            self.acc = 0
            refresh(cam)
        end
        local work = self.work
        work.frames = work.frames + 1
        local t = now()
        local sel = self.sel
        local n = #sel
        -- Occlusion, round robin over the selection.
        if env.occluded and n > 0 then
            local tested = 0
            for _ = 1, n do
                if tested >= M.OCC_PER_FRAME then break end
                if self.occNext > n then self.occNext = 1 end
                local s = sel[self.occNext]
                self.occNext = self.occNext + 1
                if not s.occAt or t - s.occAt >= M.OCC_EVERY or t < s.occAt then
                    local pos = s.fixed or (s.obj and env.posOf(s.obj))
                    if pos then
                        occPos.x, occPos.y, occPos.z = pos.x, pos.y, pos.z + (s.fixed and 0 or s.dz)
                        s.occluded = env.occluded(cam, occPos) == true
                        s.occAt = t
                        tested = tested + 1
                    end
                end
            end
        end
        local shown = 0
        local step = M.FADE_PER_S * math.max(dt, 0)
        local X, Y, W, H, OSY = S.X, S.Y, S.W, S.H, S.OSY
        local down, held, help = M.STYLE.down, M.STYLE.held, M.STYLE.help
        local label = env.labelled and env.labelled() or nil
        -- Pass 1: project and fade every plate; the boxes of those that will be drawn.
        for i = 1, n do
            local s = sel[i]
            local px, py, pz
            local f = s.fixed
            -- OT3-2701: behind a wall and faded out: its target is 0 until the sight test above says
            -- otherwise, so nothing is drawn wherever it is.
            local unseen = s.occluded and s.alpha == 0 and s.style ~= down and s.style ~= held and s.style ~= help
            if unseen then px = nil
            elseif f then px, py, pz = f.x, f.y, f.z
            elseif s.obj then
                local p = env.posOf(s.obj)
                if p then px, py, pz = p.x, p.y, p.z + s.dz end
            end
            local sx, sy
            local target = 0
            if px then
                sx, sy = env.project(px, py, pz)
                local dx, dy, dz = px - cam.x, py - cam.y, pz - cam.z
                local d = math.sqrt(dx * dx + dy * dy + dz * dz)
                local marker = s.style == down or s.style == held or s.style == help
                target = (s.want or 1) * distAlpha(d) * (marker and 1 or M.nearAlpha(d)) -- OT3-976
                if s.occluded and not marker then target = 0 end
            end
            -- OT3-3644: `named` = the game's label names them, or did a moment ago.
            if label and s.oid == label then s.labelAt = t end
            local named = s.labelAt ~= nil and t >= s.labelAt and t - s.labelAt < M.LABEL_HOLD
            local keep = named and target > 0.01 -- its place in the stack
            s.out = s.text
            if named and s.nameless then s.out, s.bare = s.nameless, true
            elseif named then
                target = 0
                if s.bare then s.alpha = 0 end -- the chat line is over: the name does not come back to fade out
            else s.bare = false end
            -- A new plate starts at its target (no fade-in from nothing on first sight); a
            -- change of target fades.
            if s.alpha == nil then s.alpha = target
            elseif s.alpha < target then s.alpha = math.min(target, s.alpha + step)
            elseif s.alpha > target then s.alpha = math.max(target, s.alpha - step) end
            s.sx = sx
            if sx and (keep or s.alpha > 0.01) then
                if s.boxText ~= s.text then -- OT3-1040: measured once per text, not per frame
                    s.bw, s.bh = M.plateBox(s.text)
                    s.boxText = s.text
                    work.boxes = work.boxes + 1
                end
                X[i], Y[i], W[i], H[i] = sx, sy, s.bw, s.bh
            else
                X[i] = false
            end
        end
        -- Pass 2 (OT3-976): plates that share a screen spot stack up, nearest at its own spot.
        stack(n, X, Y, W, H, OSY, S.OL, S.P)
        for i = 1, n do
            local s = sel[i]
            local e = self.pool[i]
            if not e then
                e = env.create(); self.pool[i] = e
                spare[i] = { sx = 0, sy = 0, alpha = 0, text = '', style = '' } -- the slot's drawn record, made once
            end
            local sx, sy = s.sx, OSY[i]
            -- What element i last drew lives on the ELEMENT: the sort can hand slot i to
            -- another body at the next refresh.
            local c = self.drawn[i]
            if sx and sy and s.alpha > 0.01 then
                if not c or math.abs(sx - c.sx) >= 0.5 or math.abs(sy - c.sy) >= 0.5
                    or c.text ~= s.out or c.style ~= s.style or math.abs(c.alpha - s.alpha) >= 0.02 then
                    e.show(s.out, sx, sy, s.style, s.alpha)
                    work.shows = work.shows + 1
                    if not c then
                        c = spare[i] or {}
                        spare[i] = false -- false, not nil: the key stays, no rehash next time
                        self.drawn[i] = c
                    end
                    c.sx, c.sy, c.alpha, c.text, c.style = sx, sy, s.alpha, s.out, s.style
                end
                shown = shown + 1
            elseif c ~= false then
                e.hide()
                forget(i)
            end
        end
        for i = n + 1, #self.pool do
            if self.drawn[i] ~= false then self.pool[i].hide(); forget(i) end
        end
        return shown
    end

    -- OT3-99: what is on screen now, for the harness and the frame-cost check: the text of every
    -- plate drawn (name, then title / party bars / status lines), in slot order.
    function self.shownTexts()
        local out = {}
        for i = 1, #self.pool do
            local c = self.drawn[i]
            if c and c.text then out[#out + 1] = c.text end
        end
        return out
    end

    -- OT3-99: the frame cost of the plates, measured by the caller around update() (real seconds)
    -- and mirrored once a second: platesOn, platesShown, platesSelected, platesTexts (JSON) and platesCostMs, the
    -- mean ms per frame over that second; OT3-1040: platesBoxesPerFrame and platesShowsPerFrame. `set(k, v)` is mp.set (strings only), `encode` json.
    function self.mirror(costS, t, set, encode)
        self.costAcc = (self.costAcc or 0) + math.max(0, costS or 0)
        self.costFrames = (self.costFrames or 0) + 1
        if self.mirAt and t - self.mirAt < 1 and t >= self.mirAt then return false end
        local ms = self.costFrames > 0 and self.costAcc * 1000 / self.costFrames or 0
        self.mirAt, self.costAcc, self.costFrames = t, 0, 0
        -- OT3-1040: the work behind the cost, per frame over that second (timing-free, so s871
        -- can judge it on a loaded machine): boxes measured and elements re-laid out.
        local w = self.work
        local fr = math.max(1, w.frames)
        local boxes, shows = w.boxes / fr, w.shows / fr
        w.frames, w.boxes, w.shows = 0, 0, 0
        local texts = self.shownTexts()
        set('platesOn', tostring(self.enabled == true))
        set('platesShown', tostring(#texts))
        set('platesSelected', tostring(self.enabled and #self.sel or 0)) -- in range and worked on each frame
        set('platesTexts', encode(texts))
        set('platesCostMs', string.format('%.3f', ms))
        set('platesBoxesPerFrame', string.format('%.3f', boxes))
        set('platesShowsPerFrame', string.format('%.3f', shows))
        return true
    end

    function self.destroy()
        for _, e in ipairs(self.pool) do e.destroy() end
        self.pool, self.drawn = {}, {}
    end

    return self
end

-- OT3-1066: IS A POINT IN FRONT OF THE CAMERA? camera.worldToViewportVector cannot say: its z is
-- the DISTANCE from the camera (camerabindings.cpp sets vpCoords.z = |pos - camera|), never
-- negative, and its x/y come through osg's perspective divide, which for a point BEHIND the
-- camera (clip w < 0) mirrors it through the screen centre. The old `v.z <= 0` test therefore
-- never culled anything: every player behind the viewer within MAX_DIST had a plate drawn at
-- that mirrored spot in front, where nobody stands. Depth along the view direction decides
-- instead; points closer than NEAR_PLANE (inside the near clip plane) are not drawn either.
--
-- OT3-1066 (release 2 proof, fb7ea79e): the first fix took the view direction from
-- camera.viewportToWorldVector(centre). That binding returns inverse(view) * (0,0,-1) MINUS
-- camera.getPosition(): a point ONE unit ahead of the view matrix's eye, less a position that is
-- only the same eye when the two agree. In first person they do not, by design: updateCamera
-- re-reads the head bone after the animation for the view (camera.cpp "It is a hack ... becomes
-- different from mPosition"), while getPosition is Camera::update's mPosition; and the eye sits
-- ~70 000 u from the origin in float. Against a 1-unit vector, any gap of a unit or more turns the
-- "direction" round. The depth now comes from the very matrix worldToViewportVector projects
-- with (camera.getViewTransform: mViewMatrix), as the point's eye-space z (OSG eye space looks
-- down -z): in front iff z_eye < -NEAR_PLANE. One source for the cull and the projection.
M.NEAR_PLANE = 1
-- Finding 1705: how far past the edge of the screen still counts as in the picture (a share of it).
M.EDGE = 0.1
--- In front of the camera, from the point's eye-space z (the view transform applied to it).
function M.inFrontEye(zEye)
    zEye = tonumber(zEye)
    if not zEye then return true end -- no view transform: the old behaviour
    return zEye < -M.NEAR_PLANE
end
--- The view direction (unit) from the camera's yaw and pitch as openmw.camera gives them (the
--- objects' convention: yaw 0 = +y, clockwise toward +x; pitch > 0 looks down): camera.cpp
--- getOrient applied to +y. The fallback when the view transform cannot be read.
function M.forwardOf(yaw, pitch)
    yaw, pitch = tonumber(yaw) or 0, tonumber(pitch) or 0
    local cp = math.cos(pitch)
    return { x = math.sin(yaw) * cp, y = math.cos(yaw) * cp, z = -math.sin(pitch) }
end
-- cam = {x,y,z} the camera position, fwd = {x,y,z} the view direction (any length > 0).
function M.inFront(cam, fwd, x, y, z)
    if not (cam and fwd) then return true end -- no view direction known: the old behaviour
    local fx, fy, fz = fwd.x, fwd.y, fwd.z
    local len = math.sqrt(fx * fx + fy * fy + fz * fz)
    if not (len > 0) then return true end
    local depth = ((x - cam.x) * fx + (y - cam.y) * fy + (z - cam.z) * fz) / len
    return depth > M.NEAR_PLANE
end

-- OT3-1066: do two server cell keys ("x,y" outdoors, the lowercased name indoors) name the same
-- space -- one interior, or the exterior (whose coordinates are world-wide)? Unknown = no.
local function isExteriorKey(k) return k:match('^%-?%d+,%-?%d+$') ~= nil end
function M.sameSpaceKey(a, b)
    if type(a) ~= 'string' or type(b) ~= 'string' or a == '' or b == '' then return false end
    a, b = string.lower(a), string.lower(b)
    if a == b then return true end
    return isExteriorKey(a) and isExteriorKey(b)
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
    local function hudSize() return ui.layers[ui.layers.indexOf('HUD')].size end
    local hudW, hudH = math.huge, math.huge -- the HUD in UI units (finding 1705: onScreen)
    local function uiScale()
        local okS, scr = pcall(ui.screenSize)
        local okL, sz = pcall(hudSize)
        if okL and sz and sz.x and sz.y then hudW, hudH = sz.x, sz.y end
        if okS and okL and scr and sz and sz.x and sz.x > 0 and scr.x > 0 then return scr.x / sz.x, scr.y / sz.y end
        return 1, 1
    end
    -- OT3-1040: read once a frame (beginFrame), not once a projection: it is two engine calls,
    -- a layer search and two vectors, and update() projects up to MAX_PLATES heads a frame.
    local kx, ky = uiScale()
    -- OT3-1066: the view, read once a frame with the GUI scale (beginFrame): the view transform
    -- worldToViewportVector projects with (see M.inFrontEye). Without one, the camera's position
    -- and its yaw/pitch (M.forwardOf), never viewportToWorldVector (not a clean direction).
    local viewT, camP, camF = nil, nil, nil
    local function viewFrame()
        local okT, T = pcall(camera.getViewTransform)
        viewT = okT and T or nil
        if viewT then camP, camF = nil, nil; return end
        local okP, p = pcall(camera.getPosition)
        local okY, yaw = pcall(camera.getYaw)
        local okI, pitch = pcall(camera.getPitch)
        camP = okP and p or nil
        camF = (okY and okI) and M.forwardOf(yaw, pitch) or nil
    end
    viewFrame()
    local function eyeZ(v) return (viewT * v).z end
    -- obj.position behind a pcall without a new closure per call (posOf runs per plate per frame).
    -- OT3-1066: count 0 = removed (a despawned body: valid, still with its last position) or a
    -- teleport in flight (the position is the old spot): no plate either way.
    local function positionOf(obj) if obj:isValid() and obj.count ~= 0 then return obj.position end end
    -- OT3-1066: the slow half's (RATE Hz) check that a body is one to plate: enabled, and in the
    -- viewer's own space (the same interior, or the same exterior worldspace: Cell:isInSameSpace).
    local okSelf, me = pcall(require, 'openmw.self')
    local function liveCheck(obj)
        if not obj:isValid() or obj.enabled == false then return false end
        local c = me.cell
        return c ~= nil and c:isInSameSpace(obj) == true
    end
    local function idOf(obj) return obj.id end
    local COLORS = {
        plate = util.color.rgb(0.95, 0.88, 0.7), down = util.color.rgb(0.96, 0.93, 0.85),
        held = util.color.rgb(0.91, 0.78, 0.42), help = util.color.rgb(0.91, 0.78, 0.42),
        -- OT3-278: a party member, pale blue (distinct from parchment and gold by lightness too).
        party = util.color.rgb(0.62, 0.82, 1.0),
        -- OT3-504: a friend outside the party, pale lavender (the "(friend)" text carries it too).
        friend = util.color.rgb(0.84, 0.76, 1.0),
    }
    local okT, types = pcall(require, 'openmw.types')
    local okN, nearby = pcall(require, 'openmw.nearby')
    -- Geometry that hides a head: statics, doors, the terrain. Actors are not in it (a body in
    -- front of a friend does not hide their name). The constants are distinct bits; Lua 5.1
    -- has no bitwise or, and a sum of distinct bits is the same number.
    local occMask = nil
    if okN and nearby and nearby.COLLISION_TYPE and nearby.castRay then
        local ct = nearby.COLLISION_TYPE
        occMask = (ct.World or 0) + (ct.Door or 0) + (ct.HeightMap or 0)
    end
    local function magnitude(fx, id)
        local ok, e = pcall(function() return fx:getEffect(id) end)
        return ok and e and tonumber(e.magnitude) or 0
    end
    local function project(x, y, z)
        -- OT3-1066: behind the camera = no plate (v.z is a distance, never <= 0): the point's
        -- depth in the projection's own view transform (M.inFrontEye), else M.inFront.
        local p = util.vector3(x, y, z)
        if viewT then
            local okZ, ze = pcall(eyeZ, p)
            if okZ and not M.inFrontEye(ze) then return nil end
        elseif not M.inFront(camP, camF, x, y, z) then return nil end
        local ok, v = pcall(camera.worldToViewportVector, p)
        if not ok or not v then return nil end
        return v.x / kx, v.y / ky
    end
    return {
        now = function() return okCore and core.getRealTime() or 0 end,
        beginFrame = function() kx, ky = uiScale(); viewFrame() end,
        cameraPos = function()
            local ok, p = pcall(camera.getPosition)
            return ok and p or nil
        end,
        posOf = function(obj)
            local ok, p = pcall(positionOf, obj)
            return ok and p or nil
        end,
        -- OT3-3644: an engine without mp.labelled, or with the switch off ([Game] web one name): every plate as before.
        labelled = okMp and mpapi and mpapi.labelled and function()
            local ok, id = pcall(mpapi.labelled)
            return ok and id or nil
        end or nil,
        idOf = function(obj)
            local ok, id = pcall(idOf, obj)
            return ok and id or nil
        end,
        -- OT3-1066: the viewer's cell as a server cell key (shared.cellKeyOf), for the downed markers.
        cellKey = okSelf and me and function()
            local ok, key = pcall(function()
                local c = me.cell
                if not c then return nil end
                if c.isExterior then return c.gridX .. ',' .. c.gridY end
                return string.lower(c.name)
            end)
            return ok and key or nil
        end or nil,
        -- OT3-1066: a dead body (types.Actor.isDead, as the puppets mirror reads it): its name lies low.
        deadOf = okT and function(obj)
            local ok, dead = pcall(function() return types.Actor.isDead(obj) end)
            return ok and dead == true
        end or nil,
        liveOf = okSelf and me and function(obj)
            local ok, live = pcall(liveCheck, obj)
            return ok and live == true
        end or nil,
        -- The effects mirrored onto the puppet (avatars.lua VISIBLE_EFFECT): what the body shows.
        stealthOf = okT and function(obj)
            local ok, fx = pcall(function() return types.Actor.activeEffects(obj) end)
            if not ok or not fx then return nil end
            return { invis = magnitude(fx, 'invisibility'), cham = magnitude(fx, 'chameleon') }
        end or nil,
        -- Hit something solid well short of the head (the last 32 u are the body's own
        -- surroundings: a doorframe it stands in does not hide it).
        occluded = occMask and function(cam, pos)
            local ok, hit = pcall(function()
                local from, to = util.vector3(cam.x, cam.y, cam.z), util.vector3(pos.x, pos.y, pos.z)
                local r = nearby.castRay(from, to, { collisionType = occMask })
                if not (r and r.hit and r.hitPos) then return false end
                return (to - r.hitPos):length() > 32
            end)
            return ok and hit or nil
        end or nil,
        onScreen = function(x, y, z)
            local sx, sy = project(x, y, z)
            if not sx then return false end
            local mx, my = hudW * M.EDGE, hudH * M.EDGE
            return sx > -mx and sx < hudW + mx and sy > -my and sy < hudH + my
        end,
        project = project,
        create = function()
            local el = ui.create({
                layer = 'HUD',
                type = ui.TYPE.Text,
                props = { text = '', visible = false, textSize = 16, textColor = util.color.rgb(0.95, 0.88, 0.7),
                    textShadow = true, textShadowColor = util.color.rgb(0, 0, 0), multiline = true,
                    relativePosition = util.vector2(0, 0), anchor = util.vector2(0.5, 1) },
            })
            return {
                show = function(text, x, y, style, alpha)
                    el.layout.props.text = text
                    el.layout.props.alpha = alpha or 1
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
