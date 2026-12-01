# 043: A reputation rise of more than 10 refused the whole level message, and could keep refusing it until relog

| | |
|---|---|
| Category | anti-cheat false positive, progression, persistence |
| Severity | medium when it happens: level-ups and the count of skill increases go unsaved; a relog resets them, while the +5s (saved apart) stay |
| Who | a player whose declared reputation rises by more than 10 within 10 s, in particular one PlayerLevel declaration carrying more than 10 at once. Honest paths: a session that resumes after a dropped socket (the client keeps playing and declares what it earned offline in one message), several quest rewards close together (the Heart's EndGame +10 plus any other reward, main-quest +5s), and a PlayerLevel kept back by another refusal while rewards accrued |
| Status | fixed, unbaked (0062ca5de). Peer (server TS) |
| Ticket | OT3-1063 (pass 15, queue item 2) |

## Where

- `server/src/core/playerstate.ts` `handleLevel`: reputation rides on `PlayerLevel` (backlog 223). A rise over
  `REP_RAISE_PER_WINDOW` (10) per `LEVEL_STEP_MS` (#369) returned `no('raise_rate')` for the **whole** message: the level,
  `levelProgress` (the count of skill increases) and `skillProgress` were dropped with it.
- `identity.lua`: `PlayerLevel` is sent on any change of level, reputation or the level extras. A refusal is retried
  3 times (`MAX_FORGETS`), about 1 s apart, all inside the same window.

## What happened

- **A surplus spread over several messages heals.** A +5, +5, +1 spread over a few seconds refuses the message
  carrying the +1 and its retries. The next skill increase after the window resends it, and that send is accepted.
- **A surplus in one message never heals.** The rise is measured against the stored reputation, which never moved, so
  every later `PlayerLevel` carried the same rise of more than 10 and was refused, in every window. Nothing more was
  saved for the session: no level-up and no count of skill increases. The relog restored the stored reputation, level
  and count (`identity.lua` restores `stats.reputation`). The attribute +5s had been saved by `PlayerAttributes`, so
  they stayed. That is the same loss as finding 039, and the next level-up could be declared as a jump (`level_jump`
  quarantines).

Vanilla's largest single grant is `ModReputation 10` (EndGame, in Morrowind.esm and Bloodmoon.esm); there are six of
+5, seven of +4, four of +3 and fifteen of +2. In normal play, rewards arrive one per message (`identity.tick` runs
in `onFrame`, so it also runs during dialogue). The one-message case is the resumed session, or any stall of
`PlayerLevel` while rewards accrue.

## Answer to the queue question

Yes, hold back only the reputation. The other fields have their own checks: the level has its step rules, and the
counts have bounds and `progressCheck`. A refused reputation gave them no reason to be dropped. This is the same lesson
as OT3-278 F3 for inventory: refuse the key, not the map, and pay out the surplus as the budget refills, so nothing is
left out of step for good.

## Fix

`handleLevel` now judges the reputation after the level checks, so a refused level step spends none of the window.
- **Over the window:** the window's remaining room lands (the stored reputation rises by at most 10 per 10 s, as before)
  and the declared value waits in `Player.repHeld`. The rest of the message (level, counts, skill progress) is judged and
  stored as usual. The `reputation_raise` gain is still noted.
- **Payout:** `settleHeldReputation` pays out what has refilled. It runs on every later state event of the player (as
  `settleHeldInventory` does) and at the logout flush.
- **Superseded:** a later declaration inside the budget clears the hold.

## Proof

`server/test/reputationhold.test.ts`:
- **One message +12, with a skill increase.** The count lands and the reputation is 10.
- **The next declaration with the same +12.** It is accepted (the count moves) and the reputation stays bounded at 10.
- **After the window refills.** The logout flush stores 12.
- **Old code.** The test fails at the first step.
- **Without the logout payout.** It fails at the last step.

adversarial, avatarstate, combat, declaredstate, inputauthority, levelprogress-mp, levelquickstep, persistence,
quarantine, stall and redteam-client pass (redteam-client's #369 test now expects the +11 to land as +10 instead of a refusal), and tsc is clean.
