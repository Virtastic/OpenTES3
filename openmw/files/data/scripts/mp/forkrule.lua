-- OT3-269: WHAT A PLAYER'S BLOW ON AN ACTOR DOES ON THE SIM PEER (pure; no engine calls).
-- Used by companion.lua (melee, on the victim) and combat.lua (spells). See
-- server/src/phase/fork.ts for the design. Verdicts:
--   'spare' -- refused, nothing lands: a story actor the attacker holds no licence for (OT3-164),
--              unless the server's licence says `open` (OT3-644, [phases] storyUnlicensedFork):
--              then that blow forks like a licensed one, into the attacker's own world.
--   'fork'  -- refused HERE, and the peer asks the server to fork the fight into the attacker's
--              own phase (ActorForkRequest); the blow is replayed onto the variant as its
--              starting health. Only ever on the ORIGINAL content actor: a variant (a runtime
--              copy, no content file) is the fight itself and takes the blow normally.
--   nil     -- an ordinary hit.
-- info = { story, licensed, open, content, dead, respawning, follower, party, phaseOnly (booleans), fight, friendlyHits (numbers) }.
--
-- OT3-270: every unique content actor dies per character, not only story actors. Unique = placed
-- by a content file (a levelled spawn or a summon is a runtime object: no content file) and not
-- Respawn-flagged. Of those, the ones NOT hostile by default (AI Fight below HOSTILE_FIGHT)
-- fork on a player's blow; hostile-by-default ones fight in the shared world (they aggro on
-- sight: forking on aggro would copy a whole cave per player and exhaust the phase budget) and
-- die per character at death instead (server: worldstate.ts `reset`, fork.ts sharedDeath).
-- Story actors fork on a licensed blow whatever their Fight.
local forkrule = {}

forkrule.HOSTILE_FIGHT = 80
-- OT3-551: vanilla forgives a follower this many hits from its leader (MWMechanics::friendlyHit:
-- it complains instead of fighting, and the 4th turns it). `follower` = the actor follows or
-- escorts the attacker; `friendlyHits` = that attacker's blows on it so far, this one included.
-- `party` (OT3-1063, finding 525): the attacker is not its leader but a member of the leader's party,
-- and the two are not in a duel. A companion never turns on its leader's friend: the first three
-- blows land as friendly hits, and any later one that would fork (a copy fighting the friend) is
-- withheld, so the friend can neither turn it nor kill it.
forkrule.FRIENDLY_HITS = 4

local function decideFight(i)
    if i.story and not i.licensed and not i.open then return 'spare' end
    if i.dead or not i.content then return nil end
    -- OT3-806 (s723 on 846a5381): A COPY ONLY SOME PHASES HOLD IS ALREADY THEIRS. Bloodmoon's
    -- BM_werewolf_skaal1A3 (Fight 30) stands in A's world only (A's quest enabled it: phase tags,
    -- no 'base'). A's every blow was withheld for a fork that the server refuses there (A's fact is
    -- `enabled`: not_forkable), and the refused blow was simply lost: the wolf could not die. Such a
    -- copy is the fight already, as combat.lua's OT3-787 rule says: the blow lands.
    if i.phaseOnly then return nil end
    -- OT3-551: a stray swing at one's own companion is the engine's friendly hit, not a fight.
    if i.follower and (tonumber(i.friendlyHits) or 0) < forkrule.FRIENDLY_HITS then return nil end
    if i.story then return 'fork' end
    if i.respawning then return nil end
    if (tonumber(i.fight) or 0) >= forkrule.HOSTILE_FIGHT then return nil end
    return 'fork'
end

function forkrule.decide(i)
    if type(i) ~= 'table' then return nil end
    local verdict = decideFight(i)
    if verdict == 'fork' and i.follower and i.party then return 'spare' end -- finding 525
    return verdict
end

-- OT3-1063 (finding 018): WHOSE FRIENDLY HIT. Vanilla forgives a follower its leader's first three
-- blows (MWMechanics::friendlyHit); nobody else is a leader in single player. With friends, the
-- other members of the leader's PARTY fight beside the same companion, and one stray swing of theirs
-- forked it (a copy fighting them, its death permanent for the whole party: a quest companion lost)
-- or, where nothing forks, made it an assault and a fight. A party member's blow is a friendly hit as
-- the leader's own is, counted per attacker (a friend's blows never use up the leader's grace, so a
-- friend can never make it turn on its leader). Finding 525: nor on them; the 4th and later of that
-- member's blows are withheld (decide, `party`).
-- `leaders`: the player ids of the avatars the actor follows or escorts; `attacker`: the striking
-- player; `parties`: {[player id string] = party id} (PvpPairs pt). Returns 'leader', 'party' or nil.
function forkrule.friendlyBy(leaders, attacker, parties)
    local a = tonumber(attacker)
    if a == nil or type(leaders) ~= 'table' then return nil end
    for _, l in pairs(leaders) do
        if tonumber(l) == a then return 'leader' end
    end
    -- Keyed as avatars.lua keys them: a wire id with '%.0f'. A storage read (section:get) is a
    -- read-only USERDATA in this engine, not a table (s1334 on 68b76f61): indexable all the same.
    local indexable = type(parties) == 'table' or type(parties) == 'userdata'
    local party = indexable and parties[string.format('%.0f', a)] or nil
    if party == nil then return nil end
    for _, l in pairs(leaders) do
        if tonumber(l) ~= nil and parties[string.format('%.0f', tonumber(l))] == party then return 'party' end
    end
    return nil
end

-- OT3-1063 (finding 018's run, s1334): THE PARTY TABLE AS A PLAIN TABLE. avatars.lua keeps
-- PvpPairs pt in the mpStory section; section:get hands a table back as a read-only USERDATA here
-- (type() is 'userdata', pairs() is not promised), so friendlyBy's type check took the parties for
-- absent and a friend's first blow on a party member's companion forked it. getCopy is a table.
function forkrule.partiesFrom(section)
    if section == nil then return {} end
    local ok, t = pcall(function() return section:getCopy('parties') end)
    if ok and type(t) == 'table' then return t end
    ok, t = pcall(function() return section:get('parties') end)
    return (ok and type(t) == 'table') and t or {}
end

-- OT3-1063 (finding 022): THE CLIENT'S OWN PARTY TABLE. A theft or a pickpocket is judged on the
-- thief's own client (the engine's commitCrime with getPlayer()), where a party member's companion is
-- a copy following that friend's puppet: in single player your companion never reports you, but here
-- the friend's companion was a witness like any townsperson. The engine's party rule needs the
-- party of each member there too; PvpPairs pt goes to the sim peers only, but the client's own
-- PartyState lists its members (with playerId when online), and that is all a client's crime needs.
-- {[player id string] = party id}, keyed as avatars.lua keys pt; empty when not in a party.
function forkrule.partyTableOf(state)
    local out = {}
    if type(state) ~= 'table' then return out end
    local party = tonumber(state.id)
    if party == nil or party <= 0 or type(state.members) ~= 'table' then return out end
    for _, m in ipairs(state.members) do
        local pid = type(m) == 'table' and tonumber(m.playerId) or nil
        if pid ~= nil and pid > 0 then out[string.format('%.0f', pid)] = party end
    end
    return out
end

-- OT3-553: does an actor siding with a forked victim (its follower or escort, or the NPC it
-- follows) join the fork to come to its aid? Exactly when a blow of the same player on it would
-- fork: a content actor, alive, not Respawn-flagged, peaceful by default, or a story actor the
-- player is licensed for (an unlicensed one stays out, as it is spared their blows). A hostile-
-- by-default one already fights in the shared world. No friendly-hit grace: nobody struck it.
function forkrule.siderJoins(i)
    if type(i) ~= 'table' then return false end
    local j = {}
    for k, v in pairs(i) do j[k] = v end
    j.follower, j.friendlyHits, j.party = nil, nil, nil
    return forkrule.decide(j) == 'fork'
end

-- The engine facts about `obj` the verdict needs beyond the licence (types = openmw.types).
function forkrule.actorInfo(obj, types)
    local info = { content = false, dead = false, respawning = false, fight = 0 }
    local okc, cf = pcall(function() return obj.contentFile end)
    info.content = okc and cf ~= nil and cf ~= ''
    local okd, dead = pcall(function() return types.Actor.isDead(obj) end)
    info.dead = okd and dead == true
    local okr, resp = pcall(function() return obj.type.record(obj).isRespawning end)
    info.respawning = okr and resp == true
    local okf, fight = pcall(function() return types.Actor.stats.ai.fight(obj).modified end)
    info.fight = (okf and tonumber(fight)) or 0
    -- OT3-806: tagged for some phases and not for the shared one ('base', peertags.ts BASE_PHASE).
    local okm, mpapi = pcall(require, 'openmw.mp')
    if okm and mpapi and mpapi.refPhases then
        local okt, tags = pcall(mpapi.refPhases, obj)
        if okt and type(tags) == 'table' and #tags > 0 then
            local base = false
            for _, k in ipairs(tags) do if k == 'base' then base = true end end
            info.phaseOnly = not base
        end
    end
    return info
end

return forkrule
