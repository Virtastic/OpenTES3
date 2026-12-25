# 245: a cast or a heal on a fortified bar was capped at the base

- **Where:** `server/src/core/playerstate.ts` (`raise` / `spend` / `changeOf` in the client's
  bar claim), `openmw/files/data/scripts/mp/avatars.lua` `avatarStatsTick`.
- **What:** a Fortify Magicka, Health or Fatigue (the player's own potion, or a friend's spell put
  on the avatar by the peer) lifts the bar above its base on both the owner's engine and the
  avatar. The server capped every claim at the BASE:
  - a cast from a fortified pool (100 of base 50, costs 10) was stored as 50 and sent to the
    avatar as `g = 0`, so the avatar paid nothing and the next report put the doc back at 100:
    casting was free for as long as the Fortify lasted;
  - a potion between the base and the fortified maximum (90 of 150, base 100, +30) healed +10.
- **Reproduce:** friend casts Fortify Magicka on you; cast spells and watch the bar refill on the
  next peer report. Or take damage under Fortify Health and drink a potion.
- **Who:** anyone under a Fortify of a bar (own or a friend's). Single player in the shared world too.
- **Severity:** medium (an unpaid cast is also an exploit; a heal lost in combat can kill).
- **Not a finding (checked, part of this hunt):** two friends cannot share one conversation (the
  dialogue lock is one at a time per NPC); topics and journal from an answer stay the speaker's,
  except the deliberate party quest credit (quests.ts, finding 085 topics). A friend's Fortify
  Skill/Attribute is a MODIFIER: `snapProgression` declares `.base` only, so it never counts toward
  level progress and is never declared back as a raise.
- **Root cause:** the server knew only `{c, b}`; the fortified maximum lived on the engines.
- **Fix:** the peer reports each bar's modified maximum `m`; the server caps claims at it (the
  peer's word, never the client's, and only while the base is unchanged). `avatarstats.test.ts`
  (fails before: the cast came out 50, not 90). Server + peer Lua: peer image rebuild and engine
  rebake. OT3-1723.
