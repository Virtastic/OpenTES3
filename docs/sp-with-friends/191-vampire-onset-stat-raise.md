# 191: vampirism's onset is flagged as eleven implausible stat raises

- **Where:** `server/src/core/playerstate.ts` (handleNumberMap's STAT_IMPLAUSIBLE_STEP signal), `progresscheck.ts` (attr_no_level).
- **What:** three game days after Porphyric Hemophilia the global script `Vampire_<clan>_PC` adds "Vampire Attributes"
  (+20 Strength, Willpower, Speed) and "Vampire Skills" (+30 on eight skills). The engine applies an ability to the
  BASE (finding 063), so the next PlayerAttributes / PlayerSkills declare one-step raises of 20 and 30, over the
  15-point signal. Each was `noteGain('stat_raise')`: the refusal surface (`/flags`), an account anomaly and a warn
  log, eleven per honest new vampire; the three attributes also counted `attr_no_level` (no dialogue, quest,
  activation or level-up behind them).
- **Reproduce:** catch Porphyric Hemophilia from a clan vampire, wait three days; read `/flags` for the account.
- **Who:** every player who becomes a vampire (three clans). **Severity:** low (observe signal, but it marks an
  honest account and buries real cheats in noise).
- **Root cause:** the server never treated a learned ability as a cause. The stats reach the server a frame before
  the spellbook (the add goes through global's `mpSpellbookOut`), so even a cause check at declaration time misses it.
- **Fix (OT3-1681, server only):** a big raise is held `ABILITY_RAISE_MS` (10 s). A fresh spellbook add of an ability
  (SPEL type 1) whose effects fortify that attribute (any Fortify Skill ability, for skills: the content table keeps
  only the effect's attribute byte) explains it, counted as `stat_raise_ability`, and clears the matching pending
  `attr_no_level`. An ability learned first explains raises within the window. What is still held after the window
  (judged on every state event) or at logout is noted exactly as before.
- **Proof:** `server/test/abilityraise191.test.ts` (both orders explained; Luck +30 beside a vampire ability and a
  plain spell still noted). Fails before (the export and the behaviour). Other observe-mode checks swept in pass 142:
  see SESSION-LOG.
- **Harness scenario (written, unrun):** `s1599-vampire-onset-raises-unflagged.mjs`: in Arrille's Tradehouse, StartScript Vampire_Aundae_PC (mwscript: seam for the three days); base Strength rises past 15; after the 10 s ability window no `state.implausible_gain` stat_raise/attr_no_level names A. Plan test `server/test/s1599plan.test.ts` (verdicts + the onset's AddSpell lines, both abilities).
