-- OT3-269: WHAT A PLAYER'S BLOW ON AN ACTOR DOES ON THE SIM PEER (pure; no engine calls).
-- Used by companion.lua (melee, on the victim) and combat.lua (spells). See
-- server/src/phase/fork.ts for the design. Verdicts:
--   'spare' -- refused, nothing lands: a story actor the attacker holds no licence for (OT3-164).
--   'fork'  -- refused HERE, and the peer asks the server to fork the fight into the attacker's
--              own phase (ActorForkRequest); the blow is replayed onto the variant as its
--              starting health. Only ever on the ORIGINAL content actor: a variant (a runtime
--              copy, no content file) is the fight itself and takes the blow normally.
--   nil     -- an ordinary hit.
-- info = { story, licensed, content, dead } (booleans).
local forkrule = {}

function forkrule.decide(i)
    if type(i) ~= 'table' then return nil end
    if i.story and not i.licensed then return 'spare' end
    if i.dead or not i.content then return nil end
    if i.story then return 'fork' end
    return nil
end

return forkrule
