# 396: a credited friend lacked the speaker local their quest needs; the 395 sweep judged (OT3-1783)

- **Where:** `server/tools/scan-quests.mjs` (`speakerCreditLocals`, `SPEAKER_CREDIT_LOCALS`), phase-quests.json
  `creditLocals`; the server path is finding 395's (`name@refKey`, `quests.ts creditWants`), unchanged.
- **What:** a friend party-credited a stage whose dialogue result also set the speaker's own local that another script
  reads kept that local at 0. HT_Monopoly: CountMonopolyVotes counts each councillor's `mageMonopolyVote`, so the
  friend's journal said "you have my support" and the vote never counted for them. HR_Stronghold: the wives'
  `agreedWife` (StrongholdWifeTeleport, Viras Guls). BM_Smugglers 93: Gualtierus Spurius's `fightmod` (smugScript
  sets fight 30 on the smugglers after the deal); without it the smugglers stayed hostile to the friend.
- **Who:** partied friends in those three quests. **Severity:** medium (vote / wives stuck; smugglers fight the friend).
- **Fix:** the scanner credits these three locals with their stage as `name@<speaker refKey>` (retail: ht_monopoly
  31-34, hr_stronghold 231/232, bm_smugglers 93 `fightmod@c:18044:2`). A judged allowlist, not a rule: the same shape
  carries contracts and fights (below).
- **Proof:** `server/test/speakercredit396.test.ts` (failed first: no export), plus the retail scan output above;
  bodystatecredit394 and questcredit pass; tsc ok; Lua runner complete. Peer (tier2) rebuild for the tables; no engine
  rebake, no server code change.

## The 23 rows (finding 395's sweep), decided

| rows | local | decision | why |
|---|---|---|---|
| ht_monopoly 31, 32, 33, 34 | councillor `magemonopolyvote` | **copy** | the party's persuasion is the friend's quest fact; CountMonopolyVotes needs it |
| hr_stronghold 231, 232 | wife `agreedwife` | **copy** | the wife agreed to the stronghold line the friend was credited; Viras Guls' check needs it |
| bm_smugglers 93 | Spurius `fightmod` | **copy** | the deal calms the smugglers (setfight 30); not copying leaves them hostile to a friend who was credited the deal |
| merc_calvus 1, 11 | `contract_calvus` | not copy | a paid mercenary contract (Companion, AiFollow, 30-day timer) is the payer's; copying hires him for the friend |
| tr_champion 20 | Helseth `fightday` | not copy | the duel day; barAssScript starts the assassins' attack from it |
| bm_wildhunt 62, 64, 65, 66 | Heart-Fang `fangtalk` | not copy | 2 = ForceGreeting, 3/4 = BecomeWerewolf + StartCombat Player: a fight's state; the chest's own gate (fangtalk 0) stays the friend's |
| bm_bearhunt1 45, 60, 70, 80 | tracker `state` | not copy | scene driver (AiTravel, SetHealth 0, PlaceAtPC werewolves); the tracker already moves on GetJournalIndex 45/60 itself; readers only play a sound |
| ms_adulterer 1, 20, 110 | Taren `walkstate` | not copy | the walk scene (AiTravel, ForceSneak; Velyna's walk starts on 2); rows 1/20 are script-driven scene state, 110 sets AiFollow |
| tr_bamz 50 | watcher `fight_state` | not copy | the centurion/fabricant fight (readers SetHealth 0 on cell change, world-class: run on the peer anyway) |
| bm_frostgiant1 1 | Krish `opendoor` | not copy | spurious row: krishScript's `Journal BM_FrostGiant1 80` is commented out; opendoor follows his own trollsdead check and ForceGreeting |
