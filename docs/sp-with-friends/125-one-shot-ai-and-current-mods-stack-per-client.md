# 125: one-shot ModFight / ModCurrent<stat> orders on a shared NPC stacked once per client (OT3-1589)

- **Where:** `server/src/core/scriptorders.ts` (finding 124's one-shot rule), and the client-class
  scripts that issue relative AI-setting or current-stat changes on a shared NPC.
- **What:** finding 124 deduped only `Mod<stat>` (op `mod`). Two more relative order kinds are
  one-shots of the actor gated on a client-side local:
  - `clientScript`: once the player holds `bk_clientlist`, `"Audenian Valius"->ModFight 30` under
    its `state` local. Each friend holding the list (and each relog) added +30 more to the one
    shared Audenian.
  - `PlagueOrdBasement`: `modcurrentfatigue -10000` under `knockedout` at MS_CrimsonPlague 80. A
    friend reaching 80 later knocked the ordinator out again after another friend's stage 105 had
    stood him up.
- **Audit of every other kind a client-class script sends to the shared world:**
  - `Set*` (SetFight, SetHello, SetAlarm, SetFlee, Set<stat>), AddSpell / RemoveSpell, Resurrect,
    AI packages (AiTravel / AiWander / AiFollow / AiEscort): absolute or idempotent. Repeats do no
    harm (and the 10 s window drops the immediate ones).
  - `Cast` and `StartCombat player`: player-relative, so per character by design.
  - NPC-on-NPC `StartCombat`: idempotent.
  - AddItem / RemoveItem, PositionCell, Lock / Unlock, SetDelete, kill: not orders. They are
    script effects that become the causer's phase fact (or the placer's), never applied again
    to the shared actor.
  - ModDisposition: per character (disposition is a fact), not an order.
  - Dialogue results (`@dialogue:`) with ModFight 10/20 (insults): the player's chosen line,
    repeatable in the single-player game too. Exempt from the rule.
- **Severity:** low (two retail sites).
- **Fix:** the net-sign rule of 124 now also covers `stat` op `modcurrent` and `aisetting` op `mod`,
  keyed by kind and stat or setting, for every script but dialogue results.
- **Proof:** `server/test/scriptorders.test.ts` "finding 125" fails on the old code; the file
  passes 25 of 25. New scenario `s1557` (two friends into Ashmelech one after the other: one
  Restoration order per vampire; pinned by `server/test/s1557plan.test.ts`). Unrun; needs a peer
  rebuild.
