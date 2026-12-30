# 164: Ignatius Flaccus's bot reward read the world's kill tally (OT3-1638)

- **Where:** Mournhold, Ignatius Flaccus' House; Tribunal quest MS_BattleBots2. Script IgnatiusScript2 on `ignatius_flaccus2`.
- **What:** IgnatiusScript2 does nothing but set its own `DisabledBots` once `GetDeadCount <bot> == 1` holds for all eight bots; Ignatius's reward greeting (Journal MS_BattleBots2 20, 1000 gold) is gated on that local. The bots are phase refs, toggled and started by client-class scripts (IgnatiusBBot2Script, IgnatiusScript), and their kills are each character's tally (OT3-319). IgnatiusScript2 alone was world class, so the peer read the world's tally.
- **Effect for friends:** order dependent. If A clears the bots first, B at the same stage gets the reward greeting without fighting. Once two friends have killed the same bots the world count is 2, and `== 1` never holds again, so whoever had not latched it is stuck at the stage.
- **Severity:** medium (a quest reward leaks or a quest cannot be finished).
- **Root cause:** the scanner had no rule for a pure kill-tally script whose counted actors are the character's. Its sibling IgnatiusScript (the same checks for part 1) was already client class because it reads the player.
- **Fix:** `tools/scan-quests.mjs` `deadCountTally` (narrow grammar: if/elseif/else/endif/return, own locals set to numbers, conditions on MenuMode, its own locals or GetDeadCount) plus the `dead-tally` reason in memberGates: such a script is client class when every counted id is toggled (Enable/Disable/StartCombat) by a character's own script. Retail diff of a full scan: only `ignatiusscript2` world -> client. Tables: needs a peer rebuild.
- **Proof:** `server/test/questscan.test.ts` "finding 164" (fails on the old scanner; a twin counting actors only a world script toggles stays world). questscan 43/0, tsc clean.

## The generalisation sweep (pass 101)

Every world-class script in the retail ESMs that reads the state of a phase ref or a client-toggled object (`X->Get*`, `GetDeadCount X`):

| script | reads | verdict |
|---|---|---|
| IgnatiusScript2 | GetDeadCount of the 8 bots | **this finding** |
| SothaImperfectDoor | GetDeadCount "Imperfect" | no defect: the Imperfect is a shared world actor (not a phase ref; its own script only sets fight), so the world tally is right. **Wrong for whoever strikes him before he is awake: [2625](2625-struck-before-he-woke.md)** |
| drowned (Mournhold sewer drain) | Black Dart gang GetHealth | cosmetic only: moves the peer's corpses into the drain; no quest state |
| ResurrectHaunt (Ken's ring) | gateway_haunt GetHealth | no defect seen: an item script, resurrects the haunt on cell change |
| DruleneScript | Corky's (guar_llovyn_unique) GetCurrentAIPackage | open lead: Drulene's `corkyFollow` (gate of the "Corky" sale) needs Corky following within 1000 units; whether the peer's Corky copy carries the character's AiFollow needs a harness run before any change |
