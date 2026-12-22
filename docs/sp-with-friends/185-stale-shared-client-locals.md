# 185: stale peer-written client-class locals in shared cell records (OT3-1668)

- **Where:** `server/src/core/worldstate.ts` `cellStateBody` (the snapshot's `memberVars`), `server/src/core/quests.ts`
  `memberVar` (what gets filed shared), scanner `server/tools/scan-quests.mjs`.
- **What:** the shared cell record's `memberVars` hold, for client-class scripts, only what the sim peer's dummy
  run wrote: humans always file their own locals on their character (OT3-113). Live opened 2026-11-16 with
  `peerClientLocals` unset = observe (and before OT3-340 the peer named no script), so until OT3-792's drop
  default shipped (release 2026-11-28) the peer's guesses were filed shared: SayDone at once true, journal 0,
  GetButtonPressed -1, its own Random. Example from the OT3-792 run: hircine2Script `speech 11 / messageOn 1`.
  Nobody refreshes those values now (drop; and with `[sharing] scriptClasses` on the peer does not run the
  script at all), but every cell entry replays them to a character with no own value, whose engine then starts
  the script mid-state (Hircine polls a MessageBox that never opens: no Journal 85).
- **Switch check (pass 131's question):** turning scriptClasses on does not make this worse: a character reads
  the same stale value it reads today. It does not clear it either. So: not a blocker, a pre-existing defect.
- **Who:** any character visiting a cell whose client-class scripted refs the peer held during 11-16..11-28 and
  who never wrote the local themself. Depends on the live DB (not inspected; no VPS access from an agent).
- **Severity:** medium where the local is a dialogue/messagebox state (hircine2Script, quest NPCs' `state`,
  `speech`, `doOnce` that gates a Journal/AddItem); harmless for the bulk (bed_standard, signrotate, ghostfence).
- **Retail scale:** 5156 placed refs, 770 client-class (or day-counter) scripts carry locals.
- **Fix:** the scanner writes `client-local-refs.json` (cellKey -> refKey -> script). The server
  (`world.staleSharedLocal`) leaves such a ref's shared locals out of the cell snapshot whenever peer client-class
  writes are not filed (scriptClasses on, or `peerClientLocals` drop; the `observe` opt-out keeps the old path)
  and the script's census class is `client`. A character's own value still wins; world/both refs are untouched.
  Send-time filter only: nothing in the store is rewritten (a later cleanup is the coordinator's call). Needs a
  peer (tier2) rebuild for the new table; without it the filter is a no-op.
- **Proof:** `server/test/stalesharedlocal.test.ts` (3 tests, fails before). Harness proof: any Hircine/quest-NPC
  scenario on a world DB seeded with a peer value (not run: agents do not sweep).
