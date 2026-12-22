# House quest audit: what is known on 2026-12-22 (handover to q-houses)

**Continued in [houses.md](houses.md):** one row per quest, and the answers to the points below. Kept as the record of the
handover.

Hlaalu 31 plans, Redoran 39, Telvanni 32. Ids and stage numbers only; the retail text stays out of the repo.

**How far this went.** Every plan passes the eight rules of `server/test/guildhouseplans.test.ts` (generated from the
retail data). Every plan's list of steps was read once. Scripts and dialogue were read only for the quests named below.
No house quest was played for this audit, and there are no per-plan verdicts yet.

`OMW_MWDATA=<Data Files> node server/tools/quest-audit.mjs plans --quests '^h[hrt]_'` prints the plans; the same tool
prints kills, items, followers, stages, scripts and dialogue lines.

## Fixed, not played

| Finding | House quests | What was wrong |
|---|---|---|
| 480 (engine) | HT_MineCure 70, HH_Stronghold 140 | A player's cure on the queen stayed on the server's copy; the quest script reads the player's copy. |
| 482 (server) | HR_BillCollect 90 to 100 | The gold the target's own death script adds to the body was lost. |
| 483 (server) | every kill of an actor with AI Fight 80 or more | The body stayed down for the next player waiting beside it. |
| 484 (peer image) | HR_LostBanner 100 | All four shields are needed; one left on a body was gone for good. |

## Ends already proven by passing scenarios (last seen in the sweep of bada13b8)

s1180 (Redoran and Hlaalu arena ends), s1181 (Telvanni), s1182 (Hlaalu), s1183 (one Redoran stronghold), s1184 (rival
stronghold lords), s1185 (one Great House each; it also failed 3 of 15 logged runs). `docs/FULLGAME-COVERAGE.md` still
says "never run" for these ends: it is stale.

## Checked by reading, no defect found

- HH_ReplaceDocs: the chest script runs on the player's client (finding 129) and the real deed is a quest item.
- HH_TheExterminator: the cure path is dead in the retail game too (its script is attached to nothing); the kills work.
- Every NPC a house quest sends after the player gets a copy per player. The generic slaves do not: a slave follows one
  owner for the whole world. HR_CalderaCorrupt and HR_CalderaDisrupt use one of them, and need the talk or the kill, not the follow.
- A freed slave's Disable is refused by the server, so slaves stay free-able for everyone (HH_TwinLamps1's counter).

## Not settled: needs a run or a closer reading

- HH_TwinLamps1 50 to 70: three hunters start a fight with the escorted slave from the player's client script. Whether
  they attack the player's copy of the slave, and only that one, was not checked.
- Duels that stop at a health threshold: HR_BillCollect (75), HH_BeroSupport 70 (70), HR_HonorChallenge 70 (50). Whether
  the threshold is met in the player's private fight was only read, not tested.
- HT_DahrkMezalf 100: a centurion enters the player's service on a cell change, after the quest ends.
- Middles with no scenario at all: HR billcollect, clearsarethi, findgiladren, finddalobar, koalcave, ransommandas,
  sixthhousebase, foundershelm, oldflame, taxcollector, shishireport, morvaynmanor; HH escortmerchant, twinlamps1,
  twinlamps3, bankfraud, odirniran, ebonydelivery, rentcollector, replacedocs, retaliation; HT monopoly, minecure,
  spybaladas, baladasally, slaverebellion, eddieamulet, eddiering, dwemerlaw.
- No scenario plays the queen cure of finding 480 (HT_MineCure is the best one to write).
- First contracts belong to the gp-quests agent: HH_IndEsp1, HR_MudcrabNest, HT_Muck.
