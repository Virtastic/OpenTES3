# 2320. A scene ended while the server was away, and what it showed never came

- **Where:** `server/src/core/stuckrepair.ts` (`owedByScenes`), called from `server/src/server.ts` (`endScenes`).
- **Who is affected:** anybody, alone or with friends, whose line is dead in the last seconds of one of three scenes and whose page is then loaded anew.
  After a stop of the server the line is dead for as long as the server is away; if a new version comes with it, every page is loaded anew.
- **Severity:** high for whoever it hits (Bloodmoon's main quest cannot be ended), and rare: the window is some seconds long.
- **Ticket:** OT3-3354. **Live build 8093645c:** not looked into; its pages do not keep these numbers for the next one (1162), and 1458 repairs its Hircine.

## What

While the line is dead the player's keys are held, but the scripts of the place go on. Three scenes end by themselves:

| Scene | What it does last, once | Without it |
|---|---|---|
| Huntsman's Hall: Hircine has heard the answer (`BM_WildHunt` 87 to 89) and says his last words | shows the aspect that was chosen | an empty hall, nobody to fight, and no way out of the glacier |
| Puzzle Canal: the player lets themselves drown | shows two bridges, takes the force field away | the pilgrimage's shrine cannot be reached |
| Aesliip's lair, `BM_Draugr` 70 or 90 | takes the barrier away, 2.5 seconds after somebody comes near | the barrier stays |

The script's own number is kept for the next page and says "done". That it showed or took away somebody is said to the server too, but this report is not
kept over a reload. So the next page has a script that does nothing more, and a place that looks as before.

The login repair of [1458](1458-hircine-never-asked-again.md) looks at Hircine only while his number is below 10.

## Fix

For these three scripts the server compares the number with what it knows of the place: at the login, and when a number arrives that a closed page had
left behind. If the scene is over and the server has nothing on record about whom it showed or took away, it does that for this character. Somebody who is
dead or was shown already is left alone. The log says `quest.scene_ended`.

## How the three were found

The 111 scripts of the three games that show, hide, lock, move or raise something and also count seconds or wait for a voice were played 300 times each: some random
steps, then a while in which only the journal and the script's numbers are kept, then a visit. Not in the table, because something else mends them or nothing
depends on them: the spriggans (1464), what a line of
the journal shows by itself (OT3-676), the ogrim and the golden saints of Velas Manor (the quest ends without them), smoke, steam, light.

## Proof

`server/test/hunthall1458.test.ts`: the three retail scripts are played to their end, and what the server gives is the same as what the script showed or took away; not before the end, not twice,
not for a dead aspect. Then on the real server: a stop, a new page, the kept number arrives, and the character's aspect is there (red without the mend). 56 of 56 with the
neighbouring tests, type check clean. Server only.

Played for Hircine's last words: `s2235` VERDICT 2320, red without the fix on 65b8c54f (24 December, morning) and PASS with it on the release head 36aaf16f6 (15:47 UTC,
`rc-36aaf16f/z0hirc-on.out` 61). The Puzzle Canal and Aesliip's barrier are not played.

## Not covered

An order to somebody (a walk, a mood, a spell) that a script gives on a dead line before a reload. For a walk see [2266](2266-sent-off-on-a-dead-line.md) (25 December): three
quests stop by it; the server finds them at the login and, as shipped, only says so. No quest stops by a lost mood or spell: whoever should have attacked stands calm until struck. A general cure would keep such reports in the page's store as
well; that needs the engine and is not for the week of the release.

## The release night itself, played (23 December)

Scenes begun on the server code of the live build `8093645c` (script classes off), stopped there in order or cut off by a copy
of the folder, and started on this branch (`b89f2bc65`, classes on) with the clock set forward. Real servers on both sides, two model
pages in a party, a stand-in simulator; 21 plays. Not a real page, not the real simulator, not the release image.

| begun on the live build | back after 10 minutes, or 8 hours, together | the friend after a minute, the leader 10 minutes or 10 hours later | the leader alone after 10 hours |
|---|---|---|---|
| somebody follows the leader | follows the leader at once | follows the friend, and goes on doing so when the leader comes | follows at once |
| a duel | the opponent stands calm until the script orders the fight again; then one opponent for both | the same | the same |
| an enemy a script placed | gone until the script places it again; then one, not two | the same | the same |
| somebody brought in, somebody taken away, somebody killed in their own story | unchanged | unchanged | unchanged |

An order to walk was given on the live build too, but that build kept no trace of it: it begins when the script gives it again.
After a cut-off only the first column's 10 minutes and the friend first with 10 minutes were played: the same results.

The test gave the orders a second time itself, as a page does whose scripts start with an empty memory. That a real page does so for each
script is by reading. By reading too: of the enemies whose death a quest asks for, a script or a line places ten. Ranes Ienith is
repaired at the login (481), the five assassins can come at a later sleep, and Drarel Andus's script waits for a frame longer than 60 seconds, so it
practically never places him. The three animals of Rerlas Mon were not followed up. Five fights that one line begins (1379) stay calm
until the player strikes first (OT3-3413, after Christmas). No quest was found that the release stops.
Not played: a rest or a jail term in progress, a lent death.
