# 065: A quest script's Set/Mod<Attribute> or <Skill> on a shared NPC changed only the player's puppet

| | |
|---|---|
| Category | sim peer, quests (Tribunal, Bloodmoon, vampire clans), script orders |
| Severity | medium once the script-class table is on (finding 061's decision): a bribe paid to weaken Karrod only half works, Raven Rock's Falco keeps his full Agility against Baslod |
| Who | every character on TR_Champion who bribed Ra'tesh (karrodBribe), every character on CO_12a (Carnius's side), VA_VampCurse (Mastrius), and the vampire clans' members (ModRestoration 75) |
| Status | fixed, unbaked (2e6a322ae: engine + peer, C++ and client Lua; server TS) |
| Ticket | OT3-1063 (pass 28, queue item 3: the Karrod and throne-room fights) |

## Where

- `openmw/apps/openmw/mwscript/statsextensions.cpp` `OpSetAttribute`, `OpModAttribute`, `OpSetSkill`, `OpModSkill`:
  applied to whatever actor the script names. On a client, a shared NPC is an AI-off puppet of the sim peer's actor.
  The dynamic stats (`orderDynamic`), spells (`noteSpellOrder`), AI settings and combat were ORDERED to the holder
  (OT3-291); the attributes and skills were not.
- `server/src/core/scriptorders.ts` `orderArgsOk('stat')`: only health, magicka and fatigue.
- `openmw/files/data/scripts/mp/companion.lua` `MP_ScriptOrderSelf` (kind `stat`): dynamic stats only.

## What goes wrong

With `[sharing] scriptClasses = true` a client-class script runs on its character's client only. Scanned in the three
retail masters on 2026-12-01 (every SCPT with a `Set/Mod<Attribute|Skill>` on something other than the player; class
from the image's script-classes.json):

| script | class | what it does | on the peer, before the fix |
|---|---|---|---|
| `karrodScript` (Karrod, Tribunal) | client | Ra'tesh's bribe (karrodBribe 1): ModShortBlade/Block/MediumArmor -20, ModStrength -40, ModSpeed -30, ModHealth -100, RemoveSpell "regenerate [ability]"; all back after the duel | the health and the spell were ordered; Strength, Speed and the three skills stayed at full: the player paid Ra'tesh for a Karrod who still hits and moves at full strength |
| `ColonyAssassin` (Bloodmoon) | client | at CO_12a 20, `"Falco Galenus"->setagility 5`, `setwillpower 40`, then Baslod attacks Falco | Falco fought Baslod at his full Agility and Willpower: the assassination the quest sets up can fail the other way |
| `mastriusScript` (Mastrius, VA_VampCurse) | client | the curse: Strength -100, Agility -60, Speed -70 ... and nine skills; at 90 the cured values (SetStrength 120 ...) | the peer's Mastrius never cursed, never cured |
| `irarakScript`, `mararaScript`, `mertaScript`, `Vampire_Aundae/_Berne/_Quarra` | client | AddSpell the clan's vampire spells, ModRestoration 75 | the spells ordered, the Restoration not |
| `ashvampire` | client | Dagoth Ur's -5s | the server's own weakening (OT3-900), unchanged |

The client's script read its own puppet's lowered stats back (`GetStrength`), so nothing on the player's screen said
so; only the peer's actor, the one that fights, was untouched.

## How to reproduce

1. `[sharing] scriptClasses = true`. A character at TR_Champion 20 (Helseth's "fight my champion") who pays Ra'tesh.
2. On the sim peer, Karrod's Strength and Speed stay at the record's values (`attrof` on the peer, or the duel's
   damage); on the client's puppet they read 40 and 30 lower.

## Root cause

OT3-291's order set was written from the AI and the dynamic stats a quest script touches; the base attributes and
skills were left out, so they took the puppet path: applied locally, never sent.

## Fix

- `statsextensions.cpp`: `orderBaseStat` notes a `stat` ORDER (`set:<id>` / `mod:<id>`, the Lua stat id, lowercased
  `serializeText`) whenever `ordersPuppet` holds, for the four opcodes; the change is still applied locally so the
  script's own reads stay right (as AddSpell is).
- `scriptorders.ts`: `stat` orders accept the 8 attributes and 27 skills, `set` 0..1000 or `mod` within +-1000,
  integers; dynamic stats unchanged. OT3-902's story-conflict rule applies to them as to every self kind (a fighter
  of the shared actor whose story disagrees on a global the script reads drops the order).
- `shared.lua` `baseStatOrder` and `companion.lua`: the holder sets or moves the actor's base (never below 0).

## Decision (2026-12-01, delegated)

An attribute or skill write from a character's quest script reaches the shared actor, as its health, spells and AI
settings already do. The alternative (fork the NPC for the character first) is OT3-358's rule for combat orders and
already covers the fight itself; a weakening applied before any fight is the script's setup, and a friend whose own
story disagrees is protected by OT3-902. Recorded in DECISIONS-V2.

## Proof

Lua runner "finding 065" (8 checks: Karrod's -40, a skill, Falco's SetAgility 5, the floor at 0, dynamic stats and bad
values left alone, companion.lua's branch, the four opcodes in statsextensions.cpp) and `server/test/scriptorders.test.ts`
(the bounds; `mod strength` was refused before). Both fail on the old code. Runner 4071 passed, 0 failed. Needs an
engine rebake (C++, client Lua) and the peer (server TS, the scripts). Scenario s1343 (written, not run) plays the
bribe and the duel.

## Release 8 proof (s1343 failed): the seventh order was rated away, and the scenario miscounted

On 63759b64 A's bribe sent seven stat orders on Karrod in one frame; the server forwarded six and dropped the seventh
(`world.script_order_dropped why=rate`: `MAX_PER_REF_KIND_PER_MIN` = 6 per ref and KIND), so Karrod kept his Fatigue,
and the duel's restore (seven more inside the minute) would have lost all of its orders. The peer logged the six as
one line plus a folded `"times":5` event, which s1343 counted as 2. **Fix:** a `stat` order is rated per ref and STAT
(`scriptorders.ts`, the per-character 60 a minute stands), and s1343 counts a folded `simpeer.output` event `times`
times. `scriptorders.test.ts` "finding 065 (s1343)" sends the bribe and the restore (14 orders, all forwarded; one stat
past its own bound is still refused); it fails on the old code. Peer image (server TS).
