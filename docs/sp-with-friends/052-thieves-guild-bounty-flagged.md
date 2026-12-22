# 052: A bounty cleared by the Thieves Guild or a quest giver was counted as a cheat (and refused under enforce)

| | |
|---|---|
| Category | anti-cheat false positive, crime, quests |
| Severity | low-medium: today (`[rules] fineGuardCheck = "observe"`, the default) each honest payment is a warn line and an anomaly counted against the player's account; once the check moves to `enforce` (PLAYTEST-OPS: "when guards resolve reliably") the payment is refused: the player pays the fixer and keeps the bounty, and the guards go on hunting them |
| Who | every character who clears a bounty through the Thieves Guild's "price on your head" or finishes one of five quests whose reward clears it |
| Status | fixed, unbaked (b6312bdef). Peer (the scanner runs at image build) |
| Ticket | OT3-1063 (pass 21, from queue item 2: "bounty paid by one friend for another") |

## Where

- `server/src/core/quests.ts` `crime()`: a bounty DROP stands only out of a conversation (the dialogue lock, or within
  10 s of it) and, by `fineGuardCheck`, only with a known guard (`isGuard`: the guards that arrested someone, plus
  `contentGuard`, OT3-780). Anything else logs `quest.crime_drop_nonguard` and notes the anomaly; under `enforce` it is
  refused (`quest.crime_drop_refused`, the client is sent its old bounty back).
- `server/tools/scan-quests.mjs` `guardRefs`: `guard-refs.json`, the content table behind `contentGuard`, listed placed
  NPCs of class Guard only.

## What

Morrowind lowers the bounty in dialogue with people who are not guards:

| Who | Where | Topic | Result |
|---|---|---|---|
| Phane Rielle, Arantamo, Rissinia, Tongue-Toad | Thieves Guild fixers | price on your head | `RemoveItem Gold_001 CrimeGoldDiscount`, `SetPCCrimeLevel 0`, `PayFineThief` |
| Habasi | Balmora, South Wall | South Wall (TG_BalmoraDefenses) | `SetPCCrimeLevel 0`, `PayFineThief` |
| Aengoth | Balmora | Darts of Judgement (TG_DartsJudgement 105) | `SetPCCrimeLevel 0`, `PayFineThief` |
| Big Helende | Sadrith Mora | Felen Maryon's staff (TG_EbonyStaff) | `SetPCCrimeLevel 0`, `PayFineThief` |
| Ahnassi | Pelagiad | share a care (Romance_Ahnassi 45) | `SetPCCrimeLevel 0` |
| Larrius Varro | Balmora | work (town_balmora 30/35) | `SetPCCrimeLevel 0` |

None of them is class Guard, so each of these drops was a "fine paid to a non-guard".

## How to reproduce (read from the code; s654 is the guard's version)

1. Steal something in sight of a witness (a bounty), join the Thieves Guild, and ask Arantamo (Vivec, Foreign Quarter)
   about "price on your head"; choose "Thanks. I'll pay it.".
2. Server log: `quest.crime_drop_nonguard {npc: <Arantamo's ref>}`, and the account's anomaly count rises
   (`/admin` anomalies). With `fineGuardCheck = "enforce"`: `quest.crime_drop_refused`, the bounty comes back, the
   guards still arrest.

## Root cause

The rule "only a guard takes a fine" is not vanilla's rule: vanilla lets any dialogue result clear the crime level,
and Bethesda gave that power to nine named NPCs beside the guards. The content table knew only the guards.

## Fix (b6312bdef)

The scanner lists every NPC whose dialogue can lower the bounty, from the data itself:

- an info LOWERS the bounty when its result (comments stripped) calls `PayFine`, `PayFineThief`, `GoToJail` or
  `SetPCCrimeLevel 0`; `SetPCCrimeLevel` to anything else is a raise (Tribunal's Torasa Aram: 10,000 and up) and stays
  the client's own claim;
- its speakers are the info's own filter: the actor (ONAM), or every NPC of the class (CNAM) and faction (FNAM) it
  names; an info with no speaker filter is a reply in a conversation the topic's named speakers lead ("price on your
  head"'s "Smart thinking... I'll take care of everything." is Choice 1 of the fixers' own line), so it takes the
  topic's named actors.

`guard-refs.json` lists their placed refs beside the guards'. On the retail data: 82 guard NPCs plus the 9 above, 391
refs to 400. `core/quests.ts` is unchanged: `contentGuard` reads the table.

## Proof

`server/test/questscan.test.ts` "finding 052": a synthetic TES3 file with a guard, a fixer whose "price on your head"
reply has no speaker filter, Habasi's reward, Torasa Aram's raise, a trader whose result only mentions `PayFine` in a
comment and a Thieves Guild member with no such line; the scanner's `guard-refs.json` must name the guard, the fixer
and Habasi and nobody else. It fails on the old scanner (only the guard). questscan, redteam-client (the OT3-780
tests), contentreach, ownwater, tablesstamp, stashchests, confiscate and refsouls pass.

## The queue's other questions in this area (no defect)

- **A friend pays another's bounty.** Not a vanilla path: the guard's dialogue takes the speaking player's own gold
  for the speaking player's own `PCCrimeLevel`, and the server's bounty is per character (`doc.bounty`, OT3-51). B
  talking to a guard while A is wanted is B's conversation: A's record does not move. Giving A the gold (a trade) and
  A paying is the way, as in a single-player game.
- **Jail.** The guard's "Go to jail" choice (`GotoJail`) clears the bounty at once, while the dialogue is still open
  (`World::goToJail`'s first call: "reset bounty and forget the crime now"), with a guard. No defect.
- **The Imperial Cult's first contracts** (Synnolian Tunifus's Gathering Marshmerrow, Iulus Truptor's alms
  collections) are journal-gated per donor (`IC10_<donor>`, `IC8_<donor>`): each character collects from every donor
  once, as alone. No shared per-NPC local decides it. No defect.
- **A friend goes down (or you do) while you are in a merchant's Barter window.** A friend's down does not touch your
  window. Your own down closes it: `player.lua` `deadGuardTick` removes every item window while the player cannot
  handle items (dead or downed), before an offer; an offer is one exchange (finding 040 covers a tab closed just after
  one). The world does not pause in a menu, by decision (`busy.ts`, OT3-580: a menu never shields from NPCs). No defect.
- **Levitation or water walking that runs out mid-air, in a party.** Your engine drops you and you claim your own
  fall damage (`avatars.lua`: a placed avatar's falls are its owner's to claim); your friends' copies of you carry
  Levitate, Slowfall and Water Walking (`VISIBLE_EFFECT`) and drop them on your removal report, an expiry included; the
  movement envelope's vertical bound (25,000 u/s, `connection.ts`) is far above any fall. No defect (read, not played).
- **Taking from a friend's bed or chest in their stronghold.** Containers and placed items are per character (OT3-82,
  OT3-165); a party member who has not built that stronghold is shown the owner's copy read-only while the owner is
  online (`strongholds.ts` guest view: every take and put refused `guest`), and the closets are rank-2 faction stashes
  (OT3-716). A friend cannot empty your chest; resting in a bed is local. Bloodmoon's Factor's Estate in Raven Rock is
  not one of the three strongholds, so a visiting friend sees their own copy of it (no guest view, no theft either).
  No defect.
