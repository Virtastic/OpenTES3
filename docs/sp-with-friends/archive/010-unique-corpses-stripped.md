# 010: Named NPCs' corpses drop nothing: Almalexia's Hopesfire and Vivec's Muatra are lost

| | |
|---|---|
| Category | gameplay (loot); world state (per-character kills) |
| Severity | medium: a few famous artifacts that single player hands the killer are unobtainable |
| Who | everyone, solo or with friends, with `[economy] noDrop = true` (the default) |
| Status | **decided 2026-12-02 (delegated): option 2, the story-kill exemption** (OT3-1103; DECISIONS-V2) |
| Ticket | OT3-1063 |

## Where

- `server/src/core/worldstate.ts` actor death: with `noDrop` on, a death of an actor in
  `uniqueActors` relays `ActorStripLoot` (reason `unique`), and the canonical corpse keeps only
  quest items.
- `server/src/core/content-table.ts` `DEFAULT_UNIQUE_ACTORS`. The generated content table has no
  `uniqueActors`, so the 19 hand-listed ids apply:
  - the gods and Dagoth Ur;
  - Caius, Divayth Fyr, Yagrum Bagarn, Mehra Milo, Crassius Curio, Trebonius, Hasphat, Sharn,
    Nibani Maesa, Sul-Matuul, Wulf, Azura, Gilvas Barelo and King Helseth.

## What

The rule was written for a world that resets: "a named NPC is an infinite loot faucet". In v2,
story kills are per character (story-kills.json licenses a character's kill, and the death is that
character's fact), so a character kills Almalexia once in their own world. The strip still removes
everything that is not a generated quest item. Checked against a generated content table:
- `hopesfire` (Almalexia's blade, the loot of TR_SothaSil's end) is neither a quest item nor a
  reward artifact, so it is stripped;
- `muatra` (Vivec's spear) is stripped;
- Trebonius' staff survives only because it is a quest item.

A player who kills Almalexia, as Tribunal's story requires, gets nothing from her.

## Options (for the maintainer)

1. Keep the rule, and accept that these weapons do not exist in v2.
2. Exempt a **story kill**: when the death is a licensed, per-character story death (the
   killer's own phase), the corpse is that character's own copy, so loot it per character like a
   quest corpse (OT3-82) instead of stripping it. The faucet stays shut, because each character
   can kill the actor only once.
3. Add the artifacts these actors carry (Hopesfire, Muatra, ...) to `rewardArtifacts`: they bind
   to the looter (no trade or drop) and are kept by the strip.

## Proof

Read from the code, with a generated content table (`~/opentes3-work/tmp/close1/tables`):
`hopesfire` and `muatra` are not in `questItems` or `rewardArtifacts`. A run should confirm it:
kill Almalexia in s718 and open her corpse.
