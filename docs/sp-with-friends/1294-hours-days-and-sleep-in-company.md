# 1294: every quest that waits for an hour, a day or a sleep, for a player in company

The other half of finding 748's table. 748 asks what the calendar does to a character who is **logged out**, for the 95
scripts that read it; this asks what it does to one who is **online**: alone, in a party, and beside a friend whose clock
stands at another hour.

- **The design (DECISIONS-V2 OT3-1096):** a rest, a wait, a trip, training or a jail term moves only that character's own clock:
  `GameHour`, `Day`, `Month`, `DaysPassed`. The sky everybody sees stays on the world's hour. So two friends side by side can
  have noon and midnight on their clocks under one sky. Party members' clocks are not tied together, except on a journey a
  member makes with the leader (finding 082).
- **How it was checked:** the scripts and dialogue of the three ESMs, the class each script has in the phase tables (`client`:
  it runs for one character, on their own clock; `world`: once, on the world's), and the rules of party credit. **Read, not
  played**, apart from the scenarios named.

## By the hour

| Quest or script | Wants | Alone | Party, clocks apart |
|---|---|---|---|
| `lookoutScript` (MS_Lookout, Fargoth's ring) | 22 to 4 | rest until then | there is one Fargoth: he walks when the first of them has night |
| `sleeperScript` (the three Sleepers) | 18 to 6 | s1107 | each is spoken to on their own night |
| `CavernIncarnateDoor`, `HolamayanCover` | dawn and dusk | rest until then (finding 128) | each opens it at their own hour |
| `rolfScript` (BM_BearHunt1, the Ristaag) | done before morning | as in the original | **was wrong: one's morning failed the other's hunt, finding 1290** |
| `ColonyReportTimer` (CO_9) | five hours, or ten minutes of play | as in the original | **was wrong, finding 1290** |
| `barAssScript` (TR_Assassins 85) | 20 to 4, a day later | rest until then | the first one's night starts it, and the stage is credited to a friend beside them |
| `ColonyOrmvard`, `Alfbrand`, `Audmund`, `Bryngrim`, `Valgeir` (CO_13a) | 20 to 22 | rest until then | each sees them from their own evening on |
| `anoScript` (VA_VampHunter) | the hour he dies | as in the original | the ending is each vampire's own (rule 6) |
| `werechangeScript`, `werehungerScript`, `hircineringScript` | 21 to 6 | s1841 | each turns on their own night, under the shared sky |
| `werewolf_connor`, `Werewolfwilderness` | 21 to 6 | the **world's** night | shared creatures, by design (finding 128) |
| `tarenEnableScript` (MS_Adulterer) | `> 22` and `< 4` at once | can never be true, in the original either | the same |
| Greetings ("Good evening") | the hour | own clock | own clock: "Good evening" can be said under a noon sky |

## By the day

| Quest or script | Party, clocks apart |
|---|---|
| Strongholds, Raven Rock's timers, Eddie's amulet and ring, Gaenor, the matchmaker, the warlords, the estate | each character's own timer (finding 468; `clock` in the phase tables) |
| CO_Estate 50 | the timer's last step waits behind its own counter, which the scanner does not follow: a friend is credited "should be complete" before their own days are over; their timer still finishes the building. Looks only |
| "Come back tomorrow": Caius, Nibani, Kaye, Iulus, Synnolian, Yagrum, Bols Indalen, Brynjolfr, Aenar, Hidar, Svenja, Narisa, Frald | each their own day (`[sharing] personalDayCounters`, OT3-777) |
| Karrod's duel (`karrodMovement`) | each their own day; never credited (finding 467) |
| Rented beds | the room is the one character's; over on their next day. **Was wrong for a friend beside a leader: finding 1567**; the second one to rent: 1568 |

## By sleeping

| Script | Party |
|---|---|
| `Sleepers` (A1_Dreams), `wildHuntStartScript`, `vampDreamScript`, `VampireCheck` | the sleeper's own, never credited (finding 108) |
| `dbAttackScript` (Tribunal) | the sleeper's own assassin (166, 167, s458) |
| `pillowScript`, `totemScript` | the one who holds it |

## What a rest gives, once

| | Checked against |
|---|---|
| Health, magicka, fatigue, level-up; companions' health | s150, s453, 591, s1842 |
| Effects and diseases running out; recharge | 076, 720; the client reports them as ended |
| A merchant's gold | the character's own 24 hours (`worldstate.ts`) |
| Merchants' stock, beds of others, bodies, respawns | the world's clock (OT3-420, 640, 641); an enemy that came back is seen by whoever rested (882) |
| Plants | own clock (099) |
| Weather | **was wrong, finding 1291** |
| Being woken | the peer sends the creature, private to the sleeper (OT3-505, s345) |

- **Interruptions:** a rest takes under a second once begun, so a drop, an invitation or a talk cannot fall into the middle of it
  in practice; an answer lost on the way is held and asked again (198, 199). Enemies: findings 1292 and 1293.
- **Not checked:** a level-up window open while an enemy attacks.
- **Looked at again on 2026-12-23** (pass 211): one sleeps thirty days or goes to jail for them while the other, leader or friend, leads somebody, has a
  private fight and talks: the world's hour, the other's record, the walk, the fight and the talk stay as they were, and the fight can be won
  (`server/test/companyrest1294.test.ts`, real server, model pages). Read only: no line of dialogue files a day that a friend could be
  given (Helseth's duel is not handed on, 396); every counted day of a stage goes with the stage (`clock`); a creature that wakes a sleeper is
  seen by whoever shares their world, who can help (774); used powers, recharging, Corprus and vampirism run on the page of the one who has them.
- **Ticket:** OT3-1063.
