# 748: the calendar runs on while a player is logged out

- **Where:** the world's clock (`server/src/core/worldtime.ts`) and every retail script or dialogue line that reads it.
- **What:** the server's clock runs whether anyone is there or not, at 30 game hours to a real hour. Eight hours of
  sleep are 10 days in the game, a day away is 30. In the original no day passes while the game is off.
- **Whose clock stands still today:** nobody's. A character has a clock of its own only ahead of the world: the hours
  it has rested or waited (DECISIONS-V2 OT3-1096). Logged out, that lead is kept and the world's calendar runs on under
  it. The clock stops only while the server process is down.
- **Who:** everybody. **Severity:** medium.

## What a player can lose in one night

Checked against all 95 scripts of the three ESMs that name `DaysPassed`, `GameHour`, `Day`, `Month` or `Year`, and
every dialogue condition and result that names them or a script's own day count.

| What | Read from | One night (8 to 11 h: 10 to 14 days) |
|---|---|---|
| Calvus Horatius' 30-day contract (250 gold) | `Contract_Calvus`: over when the month is another and the day is later than the day of hiring | A third to a half of it. After about 25 hours (31 days) from hiring it is over, played or not. What he carries stays with him: he says himself that after the contract nothing can be put in or taken out. His own answer to "contract" shows too many days left, because it counts one per login |
| A rented bed: 19 inns on Vvardenfell, Hession's room in Mournhold, Raven Rock | the publican's script: over on the next `Day` | The room (10 gold or so). Online it lasts at most 48 minutes anyway |
| "Race Against the Clock" (`CO_9`, five hours to bring Carnius the report) | `ColonyReportTimer`: compares `GameHour` only, and 600 seconds of play | Can fail (Falco ends it at 110), or gain time, by the hour the player comes back at |
| Corprus (main quest, from Dagoth Gares to the cure) | the engine: worse every 24 game hours | 10 to 14 worsenings at once at login, each lowering attributes. The cure gives them back |

## What counts days but costs nothing

Most scripts add **one** when the day is another than the last they saw, so a night counts as one day, not as ten.

| Kind | Which |
|---|---|
| "Come back tomorrow" (a night away helps) | Caius' orders, Nibani Maesa, Kaye, Iulus Truptor, Synnolian Tunifus, Yagrum Bagarn, Ahnassi, Narisa Adus, Frald; the smiths Bols Indalen, Brynjolfr, Hidar, Aenar; Eddie's amulet and ring; the blade in Tribunal; Eraldil and Glathel's move to the Hlaalu shop; Svenja's mead hall profit (weekly) |
| Building | the three strongholds (4 steps each), Boethiah's shrine, all Raven Rock timers, the Bloodmoon tree |
| Quest scenes that wait for a day | Karrod's duel and the assassins after it (`FightDay`), Gaenor, the matchmaker, the warlords, the Fabricant attack |
| Expulsion from the Mages Guild | the ring's script counts it down faster over a long absence |
| Vampirism and lycanthropy, three days from the bite | one day per login: a night away does not turn anybody |
| Only the hour matters | Fargoth's lookout, the Sleepers, Taren Andoren, the Holamayan and Incarnate doors, the Raven Rock workers, torches, werewolf nights and hunger, the vampire hunter Ano, the hunt with Rolf, greetings |

Server timers on the same clock: a dead NPC's body and what lies on it (72 h, two and a half real hours), a merchant's
gold (24 h) and stock (72 h), plants (30 days). These are the world's, for everybody in it, and mostly help who was
away. Companion packs and pack animals are out of them (findings 740 and 900).

## The rule

Not decided: it is the maintainer's. Prepared as one commit on the branch `ot3-fan-b2-offlinedays`, not merged:
`[rules] offlineDays = "own"` takes the whole days a character was logged out off its own calendar.

- **What it changes:** Calvus' 30 days are 24 hours of play, a room is not lost to the calendar date, Corprus stands
  still. The hour stays the world's, so nobody sees noon while a friend sees night.
- **What it costs:** "come back tomorrow" is no longer done by logging out; the player waits a day, as in the original
  (T works for that). Two friends' calendars differ by weeks. A power used just before logging out is still used up at
  the next login until 24 of the character's own hours have passed.
- **What it does not cover:** the hour itself, so the five hours of `CO_9` can still run out, and up to a day passes per
  absence.
- **Plants and merchants' gold** still count the days away, so nobody finds the world less restocked than now.

- **Proof:** read from the ESMs and the code; the table is not played. OT3-2383.
