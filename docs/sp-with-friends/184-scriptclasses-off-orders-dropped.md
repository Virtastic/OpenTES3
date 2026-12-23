# 184: with `[sharing] scriptClasses` off (live), a client script's orders to peer NPCs are dropped

- **Where:** `server/src/server.ts:476` (`world.acceptScriptOrders = config.sharing.scriptClasses === true`),
  `server/src/core/worldstate.ts` (the `!this.acceptScriptOrders` branch of the ScriptEffect handler, which
  refuses every order except a dialogue-result fight (finding 055) and a content calm (finding 056)), and the
  client side: the engine only turns a puppet effect into an order (`mwmp/puppets.hpp ordersPuppet`) for a
  script the class table names client class, and with the switch off the client gets no table at all
  (`scriptClasses: () => config.sharing.scriptClasses ? ... : undefined`, server.ts:1818).
- **What:** with the switch off every engine runs every script. The sim peer's copy runs against its dummy
  (`GetJournalIndex` 0, `GetPCCell` where the dummy is parked, `SayDone` true at once, quests.ts OT3-340);
  the character's client runs the same script with the real answers, but its `StartCombat`, `AiTravel`,
  `AiFollow`, `Cast`/`ExplodeSpell`, `SetFight`, `SetHealth`, `AddSpell`, `Resurrect`, `BecomeWerewolf`,
  `Drop` or `AddItem` lands on its own AI-off puppet, is overwritten by the holder's stream and never reaches
  the actor that matters. So any such line behind a journal (or other per-character) gate does not happen in
  the shared world on live.
- **Evidence:** hotfix 12 triage, proof `16cdd7c5`: s1581 (Fargoth's ExplodeSpell from `matchmakefons`) never
  cast with the switch off (OT3-1538, fixed by b66130755: the scenario turns it on). s1481 leg 7 is the same
  path (fixed here). Static count over the retail load order (`scan-quests.mjs` classes + a line scan of each
  client-class script for an order-kind op on an NPC/creature, not `player`; script and output in
  `~/opentes3-work/scriptclasses/k2.mjs`, `impact.tsv`): **212 of 911 client-class scripts** carry such a line;
  **172 of them read the journal**. By kind: combat 103, AI setting 99, AI package 84, stat 45, spell 16,
  werewolf 12, resurrect 9, additem 5, cast 3, drop 3. This is an upper bound: a line whose gate the peer's
  dummy also satisfies (a `< N` journal branch, a `GetDistance` that the dummy's park passes) still runs there.
- **Quest-relevant examples (journal-gated, the peer's dummy at index 0 never reaches the line):**
  - Bloodmoon East Empire Company / Raven Rock: `colonyassassin` (finding 061: the attack on Falco,
    CO_12a stuck at 20), `colonytimer`, `colonyalfbrand`/`audmund`/`bryngrim`/`ormvard`/`valgeir`/`graring`
    (the Nord colonists' fights), `colonyspriggan1/4`, `gaminscript`/`gidarscript`/`sabinusscript`.
  - Bloodmoon Skaal / werewolf: `skaalwere1..6script`, `wereskaalscript`, `ritualtransform`,
    `heartfanghuntscript`, `wildwerescript`, `wereceremonyscript` (BecomeWerewolf on the shared actor),
    `trackerscript`, `rigmorscript`, `karstaagtrollscript`, `giantscript`, `treesprigscript`.
  - Tribunal: `karrodscript`/`karrodmovement`/`karrodfightstopscript` (Karrod's duel), `almascript`,
    `sotha_alma`, `helsethscript`, `barassscript` (the Hels assassins), `battlebot1/2script`,
    `gaenorscript`, `gavisscript` (the casts), `plague_gedna`, `plagueathelyn`, `dravilscript`.
  - Morrowind: the escorts' own follow scripts (`devalfollow`, `huleeyafollow`, `madurafollow`,
    `mathisfollow`, `mirpalfollow`, `tarvynfollow`, `sondaalefollow`, `vedeleafollow`, `ulynefollow`,
    `tenyeminwefollow`, `teresarothanscript` ...: their re-follow / wait lines), the Morag Tong writs
    (`bill_mt_writguril`/`mavon`/`oran`/`therana`/`baladas`: the targets' and guards' fight lines), the
    Fighters Guild (`bill_fg_hrelvesuu`, `bill_fg_larienna_macrina`), `vivecarenascript`, `alvisteriscript`,
    `prisonsafe`, `racistsafe`, `corprusbeastsafe`, the vampire clans' `vampire_aundae/berne/quarra`,
    `ashvampire` and `endgame` (both covered off-mode by `peerClientScripts` + the server, OT3-900/901).
- **Who:** every player on live (`scriptClasses` unset = off), alone or with friends. **Severity:** high in
  aggregate (quest NPCs that should attack, follow, cast or change stance do not), low to medium per script;
  many of these quests still complete through dialogue results, OnDeath and the kill path, which do not need
  orders. Not measured in a harness yet: the 061 proof run (`~/opentes3-work/scriptclasses-proof.sh`) is the
  measurement.
- **Off-mode patches that exist:** dialogue-result fights (055) and calms (056), `peerClientScripts`
  (`strong*`, `dagothdoordetector`, `endgame`, `ashvampire`, `dreamerworkerscript`), the kill effects
  (OT3-292). Nothing else carries a client script's NPC line to the peer.
- **Root cause and fix:** the order path (OT3-291, findings 053-056, 061, 176, 177, 183) was built for the
  class table and is switched off with it. The fix is the decided one: turn `scriptClasses` on in production
  after the 061 proof run passes (see [scriptclasses-live.md](scriptclasses-live.md), section "Pass 130").
  Accepting orders with the table off is not a fix: the client would still not know which scripts are client
  class, so it could not tell an order from the peer's own copy's effect (every engine would order).
- **This pass's code:** s1481 runs with the switch on and waits for both clients' class table (its leg 7 cast
  is such an order); `server/test/s1481plan.test.ts` fails before, passes after.
- **Corrected 2026-12-23:** a script's `AiTravel` does arrive with the switch off, and so does its `StartCombat Player`. Every script, one row each,
  and which quests stop: [script-orders.md](../quest-audit/script-orders.md).
