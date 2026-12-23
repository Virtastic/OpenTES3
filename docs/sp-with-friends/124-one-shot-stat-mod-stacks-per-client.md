# 124: a script's one-shot Mod<stat> on a shared NPC stacked once per client (OT3-1588)

- **Where:** `server/src/core/scriptorders.ts` (relative `stat` orders, finding 065 / OT3-291), and
  the client-class scripts that issue them on their own NPC.
- **What:** these scripts gate a relative stat change on a local of the NPC:
  - `Vampire_Aundae`, `Vampire_Berne`, `Vampire_Quarra` (65 clan vampires), `irarakScript`,
    `mararaScript`, `mertaScript`: `if done == 0 ... ModRestoration 75, set done to 1`;
  - `Plague_Gedna` (Gedna Relvel, MS_CrimsonPlague 140): `ModHealth level*100`, `*400`, `*300` once;
  - the spriggans: `ModHealth 2` / `3` after each resurrect;
  - `karrodScript`: Ra'tesh's bribe (`ModStrength -40` ...) and the restore after the duel.
  With `[sharing] scriptClasses` on, each client runs its own copy, and the local is the client's.
  Every friend whose client first saw the NPC, and every relog or page reload, sent the same
  order again to the one shared actor on the sim peer. Outside the 10 s repeat window the server
  forwarded each one.
- **How to reproduce:** two friends (or one, relogging) visit a clan lair: each arrival sends
  `stat mod restoration 75` (`world.script_order` lines). The vampire's Restoration climbs by 75
  each time. Two friends at MS_CrimsonPlague 140 of different levels each add level*800 health to
  Gedna; two bribers take Karrod to Strength -80.
- **Who is affected:** anyone fighting a clan vampire, Gedna, or Karrod with friends or after a
  relog. The NPCs got harder than in the single-player game, without limit.
- **Severity:** medium.
- **Root cause:** a relative change to one shared actor is that actor's one-shot. The server
  treated it as each client's own.
- **Fix:** for each holder session, actor (or fork copy), script, stat and |value|, the server keeps
  the net sign of the relative orders it forwarded. An order goes through only while the net stays
  0 or the sign of the first order. So a bribe and its restore pair up, a later briber works
  again, and the order is never applied twice in one direction. Anything else is dropped as
  `mod_applied`. The actor's death (`actorDeath` calls `forgetActor`) clears it, and so does a new
  peer session (the holder id is part of the key).
- **Residual:** Gedna's values depend on the player's level, so two friends of different levels
  still add one boost each (once per level, never per relog). Accepted then; closed by finding 1454.
- **Proof:** `server/test/scriptorders.test.ts`, the two "finding 124" tests (vampire and Gedna
  once; Karrod's pairing). Both fail on the old code, and the file passes 24 of 24. Needs a peer
  rebuild (server code).
