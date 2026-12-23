-- @testhook begin (blanked out of release bakes: wasm-build/strip-testhooks.awk)
-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-404: THE QUEST BOT. A harness scenario plays a quest through REAL dialogue: it starts the
-- conversation with Activate, reads the topics the NPC offers, picks one by id, reads which INFO
-- answered, picks a choice, says goodbye, and uses a service window (barter, training, travel).
-- Every step runs the handler the window's own widget calls on a click (mp.testDialogue,
-- mwmp/luabindings.cpp, test builds only), so the journal, the items, the gold and the NPC's
-- disposition change through the game's own paths and the multiplayer sync sees what it sees
-- in play. Nothing here sets a stage, moves an item or opens a window by itself.
--
-- The whole file is one test-hook region: a release bake ships it empty and player.lua's
-- `require` of it is stripped too. Page commands (player.lua dispatch, test builds):
--   bot:talk:<npc record id>          Activate the NPC (must be within TALK_RANGE) -> Dialogue
--   bot:topics                        the topics offered now
--   bot:topic:<topic id>              ask about a topic that is offered
--   bot:choice:<n>                    answer a choice menu (n = the choice's value in the script)
--   bot:bye                           the Goodbye button (or the goodbye line)
--   bot:service:<Mode>                the service row: Barter, Travel, Training, SpellBuying,
--                                     SpellCreation, Enchanting, MerchantRepair
--   bot:barter:buy:<item id>[:<n>]    click n of the merchant's item into the offer
--   bot:barter:sell:<item id>[:<n>]   click n of our item into the offer
--   bot:barter:offer                  the Offer button at the price shown (bot:barter:accept too)
--   bot:train:<skill id>              the training window's row for that skill
--   bot:spellmake:<effect>:<magnitude>:<name>
--                                     OT3-1063: in the SpellCreation window, one effect the window
--                                     lists (self, or touch when it cannot be on self; 10 s), the
--                                     name, then Buy. Reports price (what the window asked) and goldDelta
--   bot:spellmake:<effect>:<least>-<most>x<seconds>:<name>   the same with a range and a duration (findings 1690, 1691)
--   bot:enchant:<item id>:<gem id>:<effect>:<magnitude>:<name>
--                                     OT3-1063: in the Enchanting window, the item and a soul gem of
--                                     ours holding a soul, one effect, the name, then Buy
--   bot:travel:<n | cell name>        the travel window's nth row, or the row of that name
--   bot:disp:<npc record id>          the NPC's disposition toward us
--   bot:close                         drop every window (a scenario's cleanup)
--   bot:msgbox                        the script message box on screen: msgbox, msgboxText,
--                                     msgboxButtons (OT3-626)
--   bot:msgbox:<n>                    press its button n (0 = the first: GetButtonPressed's
--                                     numbering), the button's own click handler
--   bot:brew:<id>|<id>[|<id>]         one potion of these ingredients: the Alchemy window (opened here
--                                     when it is not), its list and its Create button (finding 913)
--   bot:persuade                      in a conversation: opens the Persuasion box
--   bot:question                      question = is a box that asks about a window up (Persuasion,
--                                     "how many?", yes / no: finding 914)
--   bot:take                          the Take button of the scroll or book open to read
--                                     (OT3-619): the button's own click handler
-- One command at a time. Each ends with ONE report in window.omw.state.bot (JSON):
--   { seq, cmd, ok, result, info, responses = [{type, topic, info, actor}], topics, choices,
--     inChoice, goodbye, mode, gold, goldDelta, purse, disposition, ... }
-- `seq` goes up by one per finished command; `info` is the id of the last INFO that answered.
-- window.omw.state.botDialogue mirrors what the windows offer whenever it changes.
local M = {}

M.TALK_RANGE = 220 -- a little over the hand's reach (iMaxActivateDist 192)

local SERVICE_GMST = { Barter = 'sBarter', Travel = 'sTravel', Training = 'sServiceTrainingTitle',
    SpellBuying = 'sSpells', SpellCreation = 'sSpellmakingMenuTitle', Enchanting = 'sEnchanting',
    MerchantRepair = 'sRepair' }
-- servicesOffered keys that are not a kind of goods (the rest make the Barter row).
local NOT_GOODS = { Spells = true, Spellmaking = true, Enchanting = true, Training = true, Repair = true, Travel = true }
local SERVICE_FLAG = { SpellBuying = 'Spells', SpellCreation = 'Spellmaking', Enchanting = 'Enchanting',
    Training = 'Training', MerchantRepair = 'Repair', Travel = 'Travel' }
M.SERVICE_GMST = SERVICE_GMST

--- One page command (without its 'bot:' prefix) -> a table, or nil and why.
function M.parse(text)
    if type(text) ~= 'string' then return nil, 'bad-command' end
    if text == 'topics' or text == 'bye' or text == 'close' then return { kind = text } end
    if text == 'msgbox' then return { kind = 'msgbox' } end
    if text == 'take' or text == 'persuade' or text == 'question' then return { kind = text } end
    local herbs = text:match('^brew:(.+)$')
    if herbs then
        if not herbs:find('|', 1, true) then return nil, 'bad-command' end -- one ingredient makes nothing
        return { kind = 'brew', arg = herbs:lower() }
    end
    local button = text:match('^msgbox:(%d+)$')
    if button then return { kind = 'msgbox', n = tonumber(button) } end
    if text == 'barter:offer' or text == 'barter:accept' then return { kind = 'offer' } end
    local npc = text:match('^talk:(.+)$')
    if npc then return { kind = 'talk', npc = npc:lower() } end
    local topic = text:match('^topic:(.+)$')
    if topic then return { kind = 'topic', id = topic:lower() } end
    local n = text:match('^choice:(%-?%d+)$')
    if n then return { kind = 'choice', n = tonumber(n) } end
    local mode = text:match('^service:(%a+)$')
    if mode then
        if not SERVICE_GMST[mode] then return nil, 'bad-service' end
        return { kind = 'service', mode = mode }
    end
    -- The count is the LAST field: a generated record id holds ':' itself.
    local dir, rest = text:match('^barter:(buy):(.+)$')
    if not dir then dir, rest = text:match('^barter:(sell):(.+)$') end
    if dir then
        local item, count = rest:match('^(.+):(%d+)$')
        if not item then item, count = rest, '1' end
        if tonumber(count) < 1 then return nil, 'bad-count' end
        return { kind = 'trade', sell = dir == 'sell', item = item:lower(), n = tonumber(count) }
    end
    -- OT3-1063: the name is the last field and may hold spaces; '|' is the engine's separator.
    local reff, least, most, secs, rname = text:match('^spellmake:([%w_]+):(%d+)%-(%d+)x(%d+):(.+)$')
    if reff then
        if rname:find('|', 1, true) then return nil, 'bad-name' end
        return { kind = 'make', op = 'spellmake', mode = 'SpellCreation', arg = reff .. '|' .. rname .. '|' .. least .. '|' .. secs,
            n = tonumber(most) }
    end
    local eff, mag, sname = text:match('^spellmake:([%w_]+):(%d+):(.+)$')
    if eff then
        if sname:find('|', 1, true) then return nil, 'bad-name' end
        return { kind = 'make', op = 'spellmake', mode = 'SpellCreation', arg = eff .. '|' .. sname, n = tonumber(mag) }
    end
    local item, gem, eeff, emag, ename = text:match('^enchant:([^:|]+):([^:|]+):([%w_]+):(%d+):(.+)$')
    if item then
        if ename:find('|', 1, true) then return nil, 'bad-name' end
        return { kind = 'make', op = 'enchant', mode = 'Enchanting', n = tonumber(emag),
            arg = item:lower() .. '|' .. gem:lower() .. '|' .. eeff .. '|' .. ename }
    end
    -- OT3-1063 (finding 220, s1640): buy one spell in the open Spells window by its record id.
    local spell = text:match('^spellbuy:(.+)$')
    if spell then return { kind = 'spellbuy', spell = spell:lower() } end
    local skill = text:match('^train:([%w_]+)$')
    if skill then return { kind = 'train', skill = skill:lower() } end
    local dest = text:match('^travel:(.+)$')
    if dest then
        if dest:match('^%d+$') then return { kind = 'travel', n = tonumber(dest) } end
        return { kind = 'travel', name = dest }
    end
    local who = text:match('^disp:(.+)$')
    if who then return { kind = 'disp', npc = who:lower() } end
    return nil, 'bad-command'
end

--- env: { mp, core, types, nearby, self, I, json, face = function(position) end }
function M.new(env)
    local mp, core, types, nearby, self, I, json = env.mp, env.core, env.types, env.nearby, env.self, env.I, env.json
    local bot = { seq = 0, responses = {}, armed = false, pending = nil, cpp = nil, snap = nil,
        snapSeq = -1, lastMirror = nil, target = nil, nextSync = 0 }

    local function gold()
        local ok, n = pcall(function() return types.Actor.inventory(self):countOf('gold_001') end)
        return ok and n or -1
    end
    local function uiMode()
        local ok, m = pcall(function() return I.UI.getMode() end)
        return ok and m or nil
    end
    local function lowerList(list)
        local out = {}
        for i, v in ipairs(list or {}) do out[i] = tostring(v):lower() end
        return out
    end
    local function copyList(list)
        local out = {}
        for i, v in ipairs(list or {}) do out[i] = v end
        return out
    end
    local function destinations(list)
        local out = {}
        for i, v in ipairs(list or {}) do
            local price, name = tostring(v):match('^(%-?%d+):(.*)$')
            out[i] = { name = name or tostring(v), price = tonumber(price) or -1 }
        end
        return out
    end
    -- The nearest living body of the record, by the 3D distance the Activate is measured with.
    -- `seen`: how many bodies of it stand here, and the nearest dead one's distance (OT3-870: a
    -- "too-far" whose page-side approach read near says which body this side measured).
    local function findNpc(recordId)
        local best, bestD = nil, nil
        local seen = { bodies = 0, deadD = nil }
        for _, obj in ipairs(nearby.actors) do
            if obj.recordId == recordId and obj ~= self then
                seen.bodies = seen.bodies + 1
                local okd, dead = pcall(function() return types.Actor.isDead(obj) end)
                local d = (obj.position - self.position):length()
                if okd and not dead then
                    if not bestD or d < bestD then best, bestD = obj, d end
                elseif not seen.deadD or d < seen.deadD then
                    seen.deadD = d
                end
            end
        end
        return best, bestD, seen
    end
    local function at(v)
        return { x = math.floor(v.x + 0.5), y = math.floor(v.y + 0.5), z = math.floor(v.z + 0.5) }
    end

    -- What the windows offer now, for the page (only when it changed).
    local function mirror()
        local s = bot.snap or {}
        local npc = ''
        pcall(function() npc = bot.target and bot.target.recordId or '' end)
        local text = json.encode({ open = s.dialogue == true, npc = npc,
            mode = uiMode() or 'none', topics = lowerList(s.topics), choices = copyList(s.choices),
            inChoice = s.inChoice == true, goodbye = s.goodbye == true, barter = s.barter == true,
            balance = s.balance or 0, destinations = destinations(s.destinations),
            trainings = lowerList(s.trainings) })
        if text ~= bot.lastMirror then
            bot.lastMirror = text
            mp.set('botDialogue', text)
        end
    end

    local function finish(p, ok, result, extra)
        local s = bot.snap or {}
        bot.seq = bot.seq + 1
        local said = {}
        for i = p.respFrom + 1, #bot.responses do said[#said + 1] = bot.responses[i] end
        local last = said[#said]
        local g = gold()
        local rep = { seq = bot.seq, cmd = p.cmd, ok = ok == true, result = tostring(result or (ok and 'ok' or 'failed')),
            info = last and last.info or '', responses = said, topics = lowerList(s.topics),
            choices = copyList(s.choices), inChoice = s.inChoice == true, goodbye = s.goodbye == true,
            mode = uiMode() or 'none', gold = g, goldDelta = g - p.gold0,
            msgbox = s.msgbox == true, msgboxText = tostring(s.msgboxText or ''), msgboxButtons = copyList(s.msgboxButtons) }
        -- The NPC's side, as this client sees it: its purse and what it thinks of us.
        pcall(function()
            if bot.target and bot.target:isValid() then
                rep.purse = math.floor(types.Actor.getBarterGold(bot.target))
                rep.disposition = types.NPC.getDisposition(bot.target, self)
            end
        end)
        for k, v in pairs(extra or {}) do rep[k] = v end
        bot.pending = nil
        bot.cpp = nil
        mp.set('bot', json.encode(rep))
        if not ok then print('[mp] bot: ' .. tostring(p.cmd) .. ' failed: ' .. rep.result) end
    end

    -- Ask the engine for one window step; the answer is the next state it publishes.
    local function cppCall(op, arg, n)
        local st = mp.testDialogueState()
        bot.cpp = { op = op, seq0 = type(st) == 'table' and st.seq or 0, done = false, result = nil }
        mp.testDialogue(op, arg or '', n or 0)
    end
    -- true once the step has answered 'ok'; finishes the command on any other answer.
    local function cppOk(p)
        local c = bot.cpp
        if not (c and c.done) then p.waiting = 'the engine to run ' .. tostring(c and c.op); return false end
        if c.result ~= 'ok' then finish(p, false, c.result); return false end
        return true
    end

    local steps = {}

    function steps.talk(p, now)
        if p.phase == nil then
            local npc, d, seen = findNpc(p.npc)
            if not npc then return finish(p, false, 'no-npc') end
            if d > M.TALK_RANGE then
                return finish(p, false, 'too-far:' .. tostring(math.floor(d)), { distance = math.floor(d),
                    npcAt = at(npc.position), meAt = at(self.position), bodies = seen.bodies,
                    deadNearer = seen.deadD ~= nil and seen.deadD < d or nil })
            end
            if uiMode() ~= nil then return finish(p, false, 'window-open:' .. tostring(uiMode())) end
            bot.target = npc
            if env.face then pcall(env.face, npc.position) end
            -- The hand's Activate, through the engine's activation and every handler on it
            -- (global.lua mpTestDialogue -> obj:activateBy(player)): quests.lua asks the server
            -- for the conversation and the window opens on the grant, as in play.
            core.sendGlobalEvent('mpTestDialogue', { id = p.npc, obj = npc }) -- the NPC measured above (s717)
            p.phase = 'opening'
            p.waiting = 'the Dialogue window (activation -> conversation grant -> greeting)'
        elseif p.phase == 'opening' then
            if uiMode() == 'Dialogue' then
                cppCall('sync')
                p.phase = 'greeted'
                p.settle = now + 0.5 -- the greeting's DialogueResponse arrives as an event
            end
        elseif p.phase == 'greeted' then
            if not cppOk(p) then return end
            if now < p.settle then return end
            if uiMode() ~= 'Dialogue' then return finish(p, false, 'closed-again') end
            finish(p, true, 'ok', { npc = p.npc })
        end
    end

    function steps.topics(p)
        if p.phase == nil then
            if uiMode() ~= 'Dialogue' then return finish(p, false, 'no-dialogue') end
            cppCall('sync')
            p.phase = 'read'
        elseif cppOk(p) then
            finish(p, true, 'ok')
        end
    end

    -- A topic or a choice: the step, then the INFO that answered (a DialogueResponse event).
    local function ask(p, now, op, arg, n)
        if p.phase == nil then
            if uiMode() ~= 'Dialogue' then return finish(p, false, 'no-dialogue') end
            cppCall(op, arg, n)
            p.phase = 'asked'
        elseif p.phase == 'asked' then
            if not cppOk(p) then return end
            p.phase = 'answer'
            p.settle = now + 2
            p.waiting = 'the answering INFO (DialogueResponse)'
        elseif p.phase == 'answer' then
            if #bot.responses > p.respFrom then
                if not p.resync then p.resync = true; cppCall('sync'); return end
                if cppOk(p) then finish(p, true, 'ok') end
            elseif now >= p.settle then
                finish(p, false, 'no-response')
            end
        end
    end
    function steps.topic(p, now) return ask(p, now, 'select', p.id, 0) end
    function steps.choice(p, now) return ask(p, now, 'choice', '', p.n) end

    function steps.bye(p)
        if p.phase == nil then
            if uiMode() ~= 'Dialogue' then return finish(p, false, 'no-dialogue') end
            cppCall('bye')
            p.phase = 'leaving'
        elseif p.phase == 'leaving' then
            if not cppOk(p) then return end
            p.phase = 'left'
            p.waiting = 'the Dialogue window to close'
        elseif uiMode() == nil then
            bot.target = nil
            finish(p, true, 'ok')
        end
    end

    local function offers(mode)
        local ok, so = pcall(function() return bot.target.type.record(bot.target).servicesOffered end)
        if not ok or so == nil then return true end -- cannot tell: let the window decide
        local flag = SERVICE_FLAG[mode]
        if flag then return so[flag] == true end
        local goods = false
        pcall(function() for k, v in pairs(so) do if v == true and not NOT_GOODS[k] then goods = true end end end)
        return goods
    end

    function steps.service(p)
        if p.phase == nil then
            if uiMode() ~= 'Dialogue' then return finish(p, false, 'no-dialogue') end
            if not (bot.target and bot.target:isValid()) then return finish(p, false, 'no-npc') end
            if not offers(p.mode) then return finish(p, false, 'not-offered') end
            local caption = core.getGMST(SERVICE_GMST[p.mode])
            if type(caption) ~= 'string' or caption == '' then return finish(p, false, 'no-gmst') end
            cppCall('service', caption, 0)
            p.phase = 'asked'
        elseif p.phase == 'asked' then
            if not cppOk(p) then return end
            p.phase = 'opening'
            p.waiting = 'the ' .. p.mode .. ' window (a refusal answers in the dialogue instead)'
        elseif uiMode() == p.mode then
            if not p.resync then p.resync = true; cppCall('sync'); return end
            if cppOk(p) then finish(p, true, 'ok', { balance = (bot.snap or {}).balance or 0 }) end
        elseif #bot.responses > p.respFrom then
            finish(p, false, 'refused')
        end
    end

    function steps.trade(p, now)
        if p.phase == nil then
            if uiMode() ~= 'Barter' then return finish(p, false, 'no-barter') end
            p.balance0 = (bot.snap or {}).balance or 0
            cppCall(p.sell and 'sell' or 'buy', p.item, p.n)
            p.phase = 'clicked'
        elseif p.phase == 'clicked' then
            if not cppOk(p) then return end
            p.phase = 'priced'
            p.settle = now + 1.5
            cppCall('sync')
        elseif cppOk(p) then
            local balance = (bot.snap or {}).balance or 0
            if balance ~= p.balance0 then
                -- balance: what the Offer button would settle now (negative = we pay).
                finish(p, true, 'ok', { balance = balance, price = balance - p.balance0 })
            elseif now >= p.settle then
                finish(p, false, 'not-accepted') -- the merchant does not deal in it, or it is worthless
            else
                cppCall('sync')
            end
        end
    end

    function steps.offer(p, now)
        if p.phase == nil then
            if uiMode() ~= 'Barter' then return finish(p, false, 'no-barter') end
            p.offered = (bot.snap or {}).balance or 0
            cppCall('offer')
            p.phase = 'offered'
        elseif p.phase == 'offered' then
            if not cppOk(p) then return end
            p.phase = 'closing'
            p.waiting = 'the Barter window to close on the trade'
        elseif uiMode() ~= 'Barter' then
            finish(p, true, 'ok', { offered = p.offered })
        end
    end

    function steps.train(p, now)
        local function base()
            local ok, v = pcall(function() return types.NPC.stats.skills[p.skill](self).base end)
            return ok and v or -1
        end
        if p.phase == nil then
            if uiMode() ~= 'Training' then return finish(p, false, 'no-training') end
            local ok, name = pcall(function() return core.stats.Skill.records[p.skill].name end)
            if not ok or type(name) ~= 'string' then return finish(p, false, 'no-skill') end
            p.skill0 = base()
            cppCall('train', name, 0)
            p.phase = 'clicked'
        elseif p.phase == 'clicked' then
            if not cppOk(p) then return end
            p.phase = 'training'
            p.settle = now + 3
            p.waiting = 'the skill to rise'
        elseif base() > p.skill0 then
            finish(p, true, 'ok', { skill = p.skill, from = p.skill0, to = base() })
        elseif now >= p.settle then
            finish(p, false, 'not-trained', { skill = p.skill, from = p.skill0, to = base() }) -- the window's own refusal (cap, gold)
        end
    end

    -- OT3-1063: fill the Spellmaking or Enchanting window and press Buy (the engine's 'spellmake' /
    -- 'enchant' step: the window's own handlers). Done when the window closed on the purchase; a
    -- refusal is the window's own (gold, a name, the points), answered 'refused'.
    function steps.make(p)
        if p.phase == nil then
            if uiMode() ~= p.mode then return finish(p, false, 'no-' .. p.mode:lower()) end
            cppCall(p.op, p.arg, p.n)
            p.phase = 'bought'
        elseif p.phase == 'bought' then
            if not cppOk(p) then return end
            p.price = (bot.snap or {}).price or 0
            p.phase = 'closing'
            p.waiting = 'the ' .. p.mode .. ' window to close on the purchase'
        elseif uiMode() ~= p.mode then
            finish(p, true, 'ok', { price = p.price })
        end
    end

    function steps.spellbuy(p, now)
        local function known()
            local ok, has = pcall(function() return types.Actor.spells(self)[p.spell] ~= nil end)
            return ok and has == true
        end
        if p.phase == nil then
            if uiMode() ~= 'SpellBuying' then return finish(p, false, 'no-spells') end
            if known() then return finish(p, false, 'known') end
            p.gold0 = gold()
            cppCall('spellbuy', p.spell, 0)
            p.phase = 'clicked'
        elseif p.phase == 'clicked' then
            if not cppOk(p) then return end
            p.price = (bot.snap or {}).price or 0
            p.phase = 'buying'
            p.settle = now + 3
            p.waiting = 'the spell in the spellbook'
        elseif known() then
            finish(p, true, 'ok', { spell = p.spell, price = p.gold0 - gold(), mode = uiMode() })
        elseif now >= p.settle then
            finish(p, false, 'not-bought', { spell = p.spell })
        end
    end

    function steps.travel(p, now)
        local function here()
            local ok, v = pcall(function() return (self.cell.name ~= '' and self.cell.name) or self.cell.id end)
            return ok and tostring(v) or '?'
        end
        if p.phase == nil then
            if uiMode() ~= 'Travel' then return finish(p, false, 'no-travel') end
            p.cell0, p.pos0 = here(), self.position
            cppCall('travel', p.name or '', p.n or 0)
            p.phase = 'clicked'
        elseif p.phase == 'clicked' then
            if not cppOk(p) then return end
            p.phase = 'moving'
            p.waiting = 'the trip (the window closes and the player is somewhere else)'
        elseif uiMode() == nil and (here() ~= p.cell0 or (self.position - p.pos0):length() > 1000) then
            bot.target = nil
            finish(p, true, 'ok', { from = p.cell0, cell = here() })
        end
    end

    -- OT3-626: a script's message box (MessageBox "..." "Yes" "No"). It pushes no UI mode, so it
    -- is read and answered whatever window is (or is not) open. Without n: what it shows. With n:
    -- press that button, then report the box that is up a moment later (the script's next
    -- question, or none) -- the script reads the press with GetButtonPressed on its next run.
    function steps.msgbox(p, now)
        if p.phase == nil then
            if p.n == nil then cppCall('sync') else cppCall('msgbox', '', p.n) end
            p.phase = 'asked'
        elseif p.phase == 'asked' then
            if not cppOk(p) then return end
            if p.n == nil then return finish(p, true, 'ok') end
            p.phase = 'settling'
            p.settle = now + 1
            p.waiting = 'the script to read the press'
        elseif p.phase == 'settling' then
            if now < p.settle then return end
            p.phase = 'reread'
            cppCall('sync')
        elseif cppOk(p) then
            finish(p, true, 'ok', { button = p.n })
        end
    end

    -- OT3-619: the Take button of the scroll or book that is open to read (uiMode Scroll or
    -- Book). The engine presses the button's own click event, which runs its ActionTake and
    -- closes the window; an engine without the step answers 'bad-op', a window with no Take
    -- button (the scroll is already ours, or the inventory is not allowed yet) 'no-take-button'.
    function steps.take(p)
        if p.phase == nil then
            cppCall('take')
            p.phase = 'asked'
        elseif cppOk(p) then
            finish(p, true, 'ok')
        end
    end

    -- Finding 913: one potion through the Alchemy window. Alchemy skill 100 makes the brew certain.
    function steps.brew(p)
        if p.phase == nil then
            if uiMode() ~= 'Alchemy' then
                if uiMode() ~= nil then return finish(p, false, 'window-open:' .. tostring(uiMode())) end
                pcall(function() I.UI.setMode('Alchemy') end)
            end
            p.phase = 'opening'
            p.waiting = 'the Alchemy window'
        elseif p.phase == 'opening' then
            if uiMode() ~= 'Alchemy' then return end
            cppCall('brew', p.arg)
            p.phase = 'brewed'
        elseif cppOk(p) then
            finish(p, true, 'ok')
        end
    end

    -- Finding 914: the Persuasion box of the open conversation, and whether such a box is up.
    function steps.persuade(p)
        if p.phase == nil then
            if uiMode() ~= 'Dialogue' then return finish(p, false, 'no-dialogue') end
            cppCall('service', core.getGMST('sPersuasion'), 0)
            p.phase = 'asked'
        elseif cppOk(p) then
            local up = (bot.snap or {}).question == true
            finish(p, up, up and 'ok' or 'no-box', { question = up })
        end
    end

    function steps.question(p)
        if p.phase == nil then
            cppCall('sync')
            p.phase = 'asked'
        elseif cppOk(p) then
            finish(p, true, 'ok', { question = (bot.snap or {}).question == true })
        end
    end

    function steps.disp(p)
        local npc = findNpc(p.npc)
        if not npc then return finish(p, false, 'no-npc') end
        local ok, v = pcall(function() return types.NPC.getDisposition(npc, self) end)
        if not ok then return finish(p, false, 'error:' .. tostring(v)) end
        -- The purse of THIS NPC, window or not: finish() reports bot.target's, and bye/close
        -- drop the target, so a disp: after the window closed had no purse (s1336, release 5:
        -- "undefined !== 800"; purseOf() in _dialogue.mjs promises any window).
        local okp, purse = pcall(function() return math.floor(types.Actor.getBarterGold(npc)) end)
        finish(p, true, 'ok', { npc = p.npc, disposition = v, purse = okp and purse or nil })
    end

    function steps.close(p)
        if p.phase == nil then
            p.phase = 'closing'
            pcall(function() I.UI.setMode() end)
        elseif uiMode() == nil then
            bot.target = nil
            finish(p, true, 'ok')
        end
    end

    local TIMEOUT = { talk = 20, travel = 30, train = 12 }

    local api = {}

    --- A 'bot:...' page command, without the prefix.
    function api.command(text)
        bot.armed = true
        local now = core.getRealTime()
        local cmd, why = M.parse(text)
        local p = { cmd = 'bot:' .. tostring(text), gold0 = gold(), respFrom = #bot.responses }
        if bot.pending then
            -- This one is refused; the running command goes on and reports under its own name.
            bot.seq = bot.seq + 1
            mp.set('bot', json.encode({ seq = bot.seq, cmd = p.cmd, ok = false,
                result = 'busy:' .. tostring(bot.pending.cmd), info = '', responses = {} }))
            return
        end
        if not cmd then return finish(p, false, why) end
        if type(mp.testDialogue) ~= 'function' or type(mp.testDialogueState) ~= 'function'
            or type(mp.testDialogueState()) ~= 'table' then
            return finish(p, false, 'no-binding') -- an engine built without mp.testDialogue (TEST_HOOKS=1, OT3-404)
        end
        for k, v in pairs(cmd) do p[k] = v end
        p.step = steps[cmd.kind]
        p.deadline = now + (TIMEOUT[cmd.kind] or 8)
        bot.pending = p
        -- A fresh window for the answers: only what this command hears counts as its response.
        if #bot.responses > 200 then bot.responses = {}; p.respFrom = 0 end
    end

    --- Every frame (player.lua onFrame).
    function api.tick()
        if not bot.armed then return end
        local now = core.getRealTime()
        local st = mp.testDialogueState()
        if type(st) == 'table' and st.seq ~= bot.snapSeq then
            bot.snapSeq = st.seq
            bot.snap = st
            local c = bot.cpp
            if c and not c.done and st.seq > c.seq0 and st.op == c.op then c.done = true; c.result = st.result end
        end
        local p = bot.pending
        if p then
            local ok, err = pcall(p.step, p, now)
            if not ok then
                if bot.pending == p then finish(p, false, 'error:' .. tostring(err)) end
            elseif bot.pending == p and now > p.deadline then
                finish(p, false, 'timeout:' .. tostring(p.waiting or p.phase or 'start'))
            end
        end
        mirror()
        -- Keep the picture fresh while a window is up and no step is waiting for its own answer.
        local c = bot.cpp
        if not (c and not c.done) and uiMode() ~= nil and now >= bot.nextSync then
            bot.nextSync = now + 0.25
            if type(mp.testDialogue) == 'function' then mp.testDialogue('sync', '', 0) end
        end
    end

    --- The engine's DialogueResponse event: which INFO just answered (every type).
    function api.onResponse(data)
        if not bot.armed or type(data) ~= 'table' then return end
        local actor = ''
        pcall(function() actor = data.actor and data.actor.recordId or '' end)
        bot.responses[#bot.responses + 1] = { type = tostring(data.type or ''),
            topic = tostring(data.recordId or ''):lower(), info = tostring(data.infoId or ''), actor = actor }
    end

    api._state = bot
    return api
end

return M
-- @testhook end
