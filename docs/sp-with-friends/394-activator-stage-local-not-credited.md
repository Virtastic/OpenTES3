# 394: a friend credited Sotha Sil's body stage never saw Almalexia appear (OT3-1781)

- **Where:** `server/tools/scan-quests.mjs` (`activatorCreditLocals`, phase-quests.json `creditLocals`); the
  server mirror is finding 096's (`quests.ts` `creditLocals` / `mirrorLocal`), unchanged.
- **What:** Sotha_SothaSil (on `in_sotha_sil00`) writes `Journal TR_SothaSil 50` and `set state to 1` on activation.
  Sotha_Alma keeps `almalexia_warrior` disabled while `"in_sotha_sil00".state == 0`. Locals are per character
  (OT3-113). A partied friend at 20 is credited 50 (adjacent) when A finds the body, but their own `state` stays 0:
  their Almalexia never appears, they never get her scene or the fight (only the party death credit moves them to 100).
- **Same shape:** powerboxScript's `PowerOn` with TR_ShowPower 90 (the Dwemer Coherer in the weather machine's
  power box): a credited friend's tr_weathlev1 levers say "cannot be used until the machine is powered on".
- **Repro:** A and B partied, both in the Clockwork City at TR_SothaSil 20; A activates Sotha Sil's body; both walk to
  Almalexia's spot. B sees nothing.
- **Severity:** medium (Tribunal's final scene and boss missing for a friend; recoverable only by re-activating the body).
- **Fix:** the scanner adds to `creditLocals` an activator's own local that its OnActivate stage writer sets
  (stage effect `set`, client class, `onActivate`) and that another client script reads as `"<object>".<local>`.
  Retail result: exactly `tr_sothasil 50 [state]` and `tr_showpower 90 [poweron]`. Party credit then mirrors the
  writer's write (5 s window, by name, as 096).
- **Proof:** `server/test/bodystatecredit394.test.ts` (fails before: no export); questcredit and related 57/0; tsc ok;
  retail table diff checked. Needs a peer (tier2) rebuild for the tables; no engine rebake. Scenario: not written.
