-- Findings 1927 ff.: a fight over a bad line that is not only a matter of place (findings 1918, 1919).
-- The owner's inputs, 30 a second, each with the time their game ran since the last one, go over a line that loses packets
-- (what follows a lost one waits for it: one connection) to the real `strike` of avatar.lua, which works a body with
-- the engine's times of a swing. The simulator runs 20 frames a second (gamedata.ts), the owner 60. Told: the blows the owner struck, the blows the body struck, and how hard.
local M = {}
M.lines = {
  { name = 'a good line', lag = 0.02, loss = 0, hole = 0 },
  { name = '100 ms, 2 % lost', lag = 0.05, loss = 0.02, hole = 0 },
  { name = '250 ms, 2 % lost', lag = 0.125, loss = 0.02, hole = 0 },
  { name = '500 ms, 2 % lost', lag = 0.25, loss = 0.02, hole = 0 },
  { name = '250 ms, a silence of 0.8 s every 5 s', lag = 0.125, loss = 0.02, hole = 0.8 },
}
local function rng(seed) return function() seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 end end

-- One swing of character.cpp: it starts from a body at rest, winds up (no strength before MIN, all of it at MAX), is let go at
-- the release but not before MIN, strikes HIT later, and is over FOLLOW after that.
local MIN, MAX, HIT, FOLLOW = 0.15, 0.55, 0.12, 0.3
function M.body()
  local b = { state = 'ready', at = 0, blows = {} }
  function b.step(now, use)
    if b.state == 'ready' and use then b.state, b.at = 'windup', now
    elseif b.state == 'windup' and not use then
      b.state, b.strength = 'busy', math.max(0, math.min(1, (now - b.at - MIN) / (MAX - MIN)))
      b.hitAt = math.max(now, b.at + MIN) + HIT
      b.struck = nil
    end
    if b.state == 'busy' then
      if not b.struck and now >= b.hitAt then b.struck = true; b.blows[#b.blows + 1] = { at = now, strength = b.strength } end
      if now >= b.hitAt + FOLLOW then b.state = 'ready' end
    end
  end
  return b
end

function M.strike(path)
  local av = io.open(path or './openmw/files/data/scripts/mp/avatar.lua'):read('*a')
  local a = av:find('local strike = {', 1, true)
  local b = a and select(2, av:find('\nfunction strike.hold(', a, true))
  b = b and select(2, av:find('\nend\n', b, true))
  return a and b and loadstring(av:sub(a, b) .. '\nreturn strike')
end

-- o: line, every (s between presses), hold (s the button is down), secs, seed, path, simFps (20). Returns the owner's blows, the body's,
-- and how many of those went where the owner aimed at a release already past.
function M.run(o)
  local rnd, strike = rng(o.seed or 3), M.strike(o.path)()
  strike.toolInHand = function() return false end
  local mine, theirs = M.body(), M.body()
  local wire, held, holeAt = {}, 0, 3
  local FRAME, latch, seq, last, useBit = 1 / 60, false, 0, 0, false
  local nextPress, upAt, tap, simAt, stale = 1, 0, false, 0, 0
  local t = 0
  while t < o.secs + 4 do
    -- the owner
    local down = t < upAt
    if not down and t >= nextPress and t < o.secs then
      upAt = t + o.hold * (0.8 + 0.4 * rnd()); nextPress = t + o.every * (0.9 + 0.2 * rnd()); down = true
    end
    mine.step(t, down)
    latch = latch or down
    if t - last >= 1 / 30 - 1e-6 then
      seq = seq + 1
      local at = t
      if rnd() < o.line.loss then at = at + 3 / 30 + 2 * o.line.lag end
      if o.line.hole > 0 and t >= holeAt then held = math.max(held, t + o.line.hole + o.line.lag); holeAt = t + 5 end
      held = math.max(held, at + o.line.lag + 0.005 * rnd())
      wire[#wire + 1] = { arr = held, use = latch, sim = t - last }
      latch, last = false, t
    end
    -- the simulator: mpAvatarInput, then onUpdate
    while wire[1] and wire[1].arr <= t do
      local e = table.remove(wire, 1)
      useBit = e.use
      tap = tap or e.use
      strike.input(e.use, t, e.sim, 0, { yaw = 0 })
    end
    if t >= simAt - 1e-6 then
      simAt = simAt + 1 / (o.simFps or 20)
      local n = #theirs.blows
      theirs.step(t, strike.hold(tap or useBit, theirs.state, t) == true)
      tap = false
      if #theirs.blows > n and strike.aimFor and strike.aimFor(t) then stale = stale + 1 end
    end
    t = t + FRAME
  end
  return mine.blows, theirs.blows, stale
end

function M.sum(o)
  local a, b, sa, sb, soft, stale = 0, 0, 0, 0, 0, 0
  for seed = 1, 6 do
    o.seed = seed * 31
    local m, th, old = M.run(o)
    a, b, stale = a + #m, b + #th, stale + old
    for _, x in ipairs(m) do sa = sa + x.strength end
    for _, x in ipairs(th) do sb = sb + x.strength; if x.strength < 0.25 then soft = soft + 1 end end
  end
  return { mine = a, theirs = b, strengthMine = sa / a, strengthTheirs = sb / math.max(1, b), soft = soft / math.max(1, b), stale = stale }
end
-- Finding 1927. Full blows, let go when the arm is right back, 1.3 s apart; and quick clicks.
function M.checks(check)
  -- The simulator's frames: 20 is what it runs at, 60 what the engine would. At 20 a swing takes longer, and one blow in a
  -- hundred still finds two waiting after a long stall.
  for _, fps in ipairs({ 20, 60 }) do for _, line in ipairs(M.lines) do
    local l = { name = line.name .. ', ' .. fps .. ' frames' }
    local r = M.sum({ line = line, every = 1.3, hold = 0.6, secs = 120, simFps = fps })
    check('1927: ' .. l.name .. ': every full blow of the owner is struck, and as hard',
      r.theirs <= r.mine and r.theirs >= r.mine * (fps == 60 and 1 or 0.98) and r.soft == 0 and r.strengthTheirs > r.strengthMine - 0.02,
      string.format('%d of %d, strength %.2f of %.2f, %.0f %% with none', r.theirs, r.mine, r.strengthTheirs, r.strengthMine, 100 * r.soft))
    r = M.sum({ line = line, every = 0.2, hold = 0.08, secs = 120, simFps = fps })
    check('1927: control: ' .. l.name .. ': clicking fast strikes no more often than in the own game', r.theirs <= r.mine * 1.02, r.theirs .. ' of ' .. r.mine)
    r = M.sum({ line = line, every = 1.1, hold = 0.1, secs = 120, simFps = fps })
    check('1927: control: ' .. l.name .. ': a tap stays a tap', r.theirs == r.mine and r.strengthTheirs < (fps == 60 and 0.1 or 0.15), string.format('%.2f', r.strengthTheirs))
  end end
  -- On a good line a blow goes where the owner looks as it lands: whoever turns with a moving enemy strikes where that one is.
  for _, fps in ipairs({ 7, 10, 12, 15, 20, 30, 60 }) do
    local old, of = 0, 0
    for _, hold in ipairs({ 0.08, 0.25, 0.6 }) do
      local r = M.sum({ line = M.lines[1], every = 1.3, hold = hold, secs = 120, simFps = fps })
      old, of = old + r.stale, of + r.theirs
    end
    check('1927: a good line, the simulator at ' .. fps .. ' frames: no blow goes where the owner no longer looks', old == 0, old .. ' of ' .. of)
  end
  -- `sim` is the page's own word. One that says 0.6 s with every input, 30 clicks a second: each full blow still takes the
  -- body's whole wind-up on the simulator's clock.
  do
    local s, b, on = M.strike()(), M.body(), false
    s.toolInHand = function() return false end
    for i = 0, 60 * 60 do
      local t = i / 60
      if i % 2 == 0 then on = not on; s.input(on, t, 0.6, 0) end
      b.step(t, s.hold(on, b.state, t) == true)
    end
    local full, near, prev = 0, 99, nil
    for _, x in ipairs(b.blows) do if x.strength > 0.9 then full = full + 1; if prev then near = math.min(near, x.at - prev) end; prev = x.at end end
    check('1927: a page that claims long holds strikes full blows no faster than the weapon', full > 10 and near >= MAX + HIT + FOLLOW - 2 / 60,
      string.format('%d full blows in 60 s, %.2f s apart at least; the weapon takes %.2f', full, near, MAX + HIT + FOLLOW))
  end
  -- Two blows let through in one moment, each of another kind; the second waits for the first to leave the arm.
  local function two()
    local s, out = M.strike()(), {}
    s.toolInHand = function() return false end
    s.input(true, 10, 0.03, 1, { yaw = 0 }); s.input(false, 10, 0.5, 0, { yaw = 1 }); s.input(true, 10, 0.5, 2, { yaw = 2 }); s.input(false, 10, 0.5, 0, { yaw = 3 })
    return s, out
  end
  local function play(s, untilT)
    local b, kinds, was, aims, n = M.body(), {}, 'ready', {}, 0
    for t = 10, untilT, 1 / 60 do
      b.step(t, s.hold(false, b.state, t) == true)
      local aim = s.aimFor and s.aimFor(t)
      if #b.blows > n then n = #b.blows; aims[n] = aim and aim.yaw or 'now' end
      if b.state == 'windup' and was ~= 'windup' then kinds[#kinds + 1] = s.kind end
      was = b.state
    end
    aims.after = s.aimFor and s.aimFor(untilT)
    return b.blows, table.concat(kinds, ','), aims
  end
  local s = two()
  local blows, kinds, aims = play(s, 14)
  check('1927: two blows let through at once: both are struck, each of its own kind', #blows == 2 and kinds == '1,2', #blows .. ' ' .. kinds)
  check('1927: ...each where the owner aimed when they let go, and then where they look', aims[1] == 1 and aims[2] == 3 and aims.after == nil,
    tostring(aims[1]) .. ' ' .. tostring(aims[2]))
  s = two(); s.die(false)
  check('1927: a death ends the one that waits as well (finding 425)', #play(s, 14) == 0)
  s = two(); s.nxt = nil -- what mpAvatarInput does when the weapon is put away
  check('1927: ...and so does putting the weapon away: only the first', #play(s, 14) == 1)
end
return M
