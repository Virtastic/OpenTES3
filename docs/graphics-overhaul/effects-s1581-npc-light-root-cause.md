# s1581 light leg: a Target spell the caster never receives (OT3-1538, pass 242)

**Verdict: a measurement fault in the scenario, not a replication bug.** Read from the proof log
`~/opentes3-work/logs/proof13b.out` (hotfix 13, fails the same on hotfix 12), the retail ESM and the engine source.
No run, no engine change.

## What the run shows

- `invis` passes on both watchers: Fargoth's puppet row reads `inv 1, alpha 0.05`, and `expired` reads `inv 0,
  alpha 1`. So the peer's own effect on a peer-held NPC **does** reach both clients' MagicEffects and draw: the
  holder's ActorEffects relay (`actors.lua` MP_ActorEffects, `ACTOR_VISIBLE_EFFECT` includes `light`) and the
  b756c7363 NPC-puppet seam in `spelleffects.cpp` both work.
- `light` fails on both: `light 0`. The server log shows the order arriving (`world.script_order kind=cast`) and
  the peer taking it (`script order cast on fargoth by player 2`), exactly like the invisibility order that worked.

## Root cause

Retail `Morrowind.esm` SPEL records (parsed from `play/mwdata`):

| id | ENAM | range |
|---|---|---|
| `invisibility` | Invisibility, 30 s | **Self** (0) |
| `light` | Light 20, area 30, 30 s | **Target** (2) |

No retail spell in Morrowind, Tribunal or Bloodmoon carries Light on Self. The scenario's header says
"Light 20, self, 30 s"; that is wrong.

`ExplodeSpell` on an actor (`miscextensions.cpp` OpExplodeSpell) becomes `noteCastOrder` on a client puppet, then
on the peer an `AiCast(self, spell, manual)`. The cast goes through `CastSpell::cast`: `inflict(caster, RT_Self)`
applies nothing for a Target-only spell, and `launchMagicBolt()` fires the bolt forward from Fargoth. A caster's
own bolt never hits him, and the area explosion lands wherever the bolt stops (usually far, or nowhere), so
Fargoth never has Light **on the peer**. The watchers report the peer's state accurately: 0.

## Fix plan (scenario only, no rebake)

1. **Put Light on the NPC on the peer, not through a cast.** Add a peer-side test order (the same
   `mpTestRunScript` path the cast uses, TEST_HOOKS peer) that runs global Lua
   `types.Actor.activeSpells(fargoth):add({ id = 'light', effects = { 0 } })`; `activeSpells:add` applies the
   listed effect indexes without the range check, as `actors.lua:1080` already does for relayed effects. The
   ActorEffects relay then carries it like any other visible effect.
   Alternative without a new hook: have watcher B cast the retail `light` at Fargoth. That tests a different path
   (the player-hit relay, s1545's family), so keep it only as a second leg if wanted.
2. **Discriminator first.** Before judging the watchers, read the peer's own `MagicEffects` light magnitude for
   Fargoth (one peer log line, `[npcfx] peer light=N`). Peer 0 = the setup failed (measurement); peer > 0 and
   watcher 0 = a real replication bug. Same rule as s1546's pairX leg (855ce02b8).
3. **Static pin.** `server/test/s1581plan.test.ts`: assert each spell the scenario orders through ExplodeSpell is
   Self-range (a table in the scenario, `SPELL_RANGE = { invisibility: 'self' }`), and that the light leg no
   longer uses ExplodeSpell. Fails on today's scenario.
4. Fix the header comment (`light` is Target, area 30).

Effort ~1 h; proof is one 1-lane GPU run of s1581 (~15 min) with a TEST_HOOKS peer. Risk to players: none (test
code only). OT3-1538's NPC case is already proven by the `invis`/`expired` legs on hotfix 13.
