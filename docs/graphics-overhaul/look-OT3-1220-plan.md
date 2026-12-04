# OT3-1220: blood from friends' hits (plan and diff, pass 163)

**Verdict: a genuine multiplayer bug fix, not a look call.** In the single-player game you see the spray
on every landed blow: yours, a companion's, an NPC's on another NPC. In OpenTES3 a watcher sees blood
only from their own blows, so a friend's fight looks like misses (sound and flinch play, no blood). That
is a divergence multiplayer caused (AGENTS.md standing goal, OT3-1063), so the coordinator may apply it.
No new network message, no server change, no C++.

## Where blood is spawned today

- Vanilla path: `openmw/files/data-mw/scripts/omw/combat/local.lua` `spawnBloodEffect(position)` (GMST
  `Blood_Model_0..2`, the record's `Blood_Texture_n`, `SpawnVfx` global event), called from its `onHit`
  handler when `data.hitPos` is set. It runs only on the engine that applies the hit.
- Puppets (`openmw/files/data/scripts/mp/puppet.lua`): every NPC and friend you see is a puppet; the
  local onHit chain is cancelled and the holder (sim peer / owner) applies the damage. Blood is played in
  two places, both only for **our own** blow:
  1. `predictHit` (~line 439): our player's landed blow, at `attack.hitPos`.
  2. `MP_Stats` (~line 1142): the bar drop, at `lastSwingPos`, only if `recent` (our swing inside 1 s).

## Why a friend's hit shows no blood

The friend's `CombatHit` (with `hitPos`) goes from their client to the server (`server/src/core/combat.ts`
~614) and is routed **only to the victim's owner** (the peer for NPCs). The watcher gets nothing but the
holder's bar report, `MP_Stats { hp, mp, ft }`, which has no position and no cause. In `MP_Stats` the
health-drop branch plays 'Health Damage' and the flinch for any drop, but the blood is gated on
`recent and lastSwingPos`, so a drop from anyone else bleeds nothing.

## The fix (`~/opentes3-work/gfx-diffs-combined/fix-OT3-1220.diff`, puppet.lua only, +17/-1)

On a health drop that was not predicted and not from our recent swing, spawn the same spray at the body
(bounding-box centre raised 0.4 x half-height, roughly the chest), except when:
- it is the **first** `MP_Stats` this puppet received (`statsSeen`): a spawn or resync lowers the template
  health to the holder's value, which is not a blow (today that drop already plays a stray 'Health
  Damage'; the fix does not add blood to it);
- relayed **magic** arrived within 1 s (`MP_EffectFx` burst stamps `magicFxAt`) or a relayed glow is still
  live (`EffectFx.bookWanted(glowBook)` non-empty: damage over time). Vanilla puts no blood on spell damage.

`spawnBloodEffect` already honours `spawnBloodEffectsOnPlayer` only for the local player's own body, so a
friend's puppet bleeds like an NPC, as in vanilla.

## Cost

Frame and network: nothing new. One `SpawnVfx` per landed blow by others (a sub-second particle the
engine already draws for your own blows); one `getBoundingBox` call per such drop. Rebake needed
(client Lua is in `openmw.data`). Effort: the diff plus one rebake; under an hour of work.

## Risks

- Position is the body, not the exact weapon contact: fine for a 0.5 s spray (OT3-1202, blood placed on
  the body, uses the same point and can replace `othersBloodPos`).
- Ordering: if a spell's `MP_EffectFx` burst arrives **after** its bar drop, that drop bleeds once. Spell
  damage is rarer than melee, and the spray is cosmetic; a fall or a trap hit also bleeds, as in vanilla
  (vanilla plays blood for traps' hits through onHit; falls do not). Accept, or extend the window.
- Phases: a puppet you do not see gets no `MP_Stats`; nothing new.
- Trust: none; nothing is sent.

## Test

`~/opentes3-work/gfx-diffs-combined/test-OT3-1220.lua` (static, host `lua5.1 test-OT3-1220.lua <puppet.lua>`):
6 checks; on the current tree 4 fail, with the diff applied all pass, and the patched file compiles.
When the diff is applied, fold the checks into `wasm-build/lua-tests/run.lua` (beside the "puppet.lua
words the cast" checks). Proof in game: two clients, A hits an NPC, B's screen shows the spray (a
scenario screenshot, after the rebake). The diff applies with `git apply --check` on 673752847.
