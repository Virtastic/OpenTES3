# A month of the live server without anybody touching it

What grows, comes to its end, runs out or fills up between two restarts and between two updates. Read on 25 December 2026 in the code of the live build
`40fbfa0f6`, its scripts and kept logs. **Nothing here was measured on the server and nothing was run.** "Reckoned" is arithmetic, "not known" is just that.
"30" and "128" are people on average, day and night. An evening with 128 is far less than that.

## Before and around 1 January

| | What | What to do |
|---|---|---|
| 1 | **The count on the pose frames** (finding 2673, OT3-3664). It ends 480 player-days after the last restart: 16 days with 30, 7 days with 68, not quite 4 with 128. Then nobody moves any more on any page. The live build has it, the first update does not mend it, the January build does | Every update is a restart. Between two restarts: at the most 250 divided by the average number of players, in days (half of the true end). For seven days that is 35 on average. More than that: one planned restart in between, in a quiet hour |
| 2 | **No hourly backup** ran on the live server at the dry run of the release. The maintainer has decided for it "right after the release" (RELEASE-2026-12-25.md, 1.1) | Ask whether the line is in. Without it a broken database on New Year's Eve means the state of the last update |
| 3 | **Three things with a last day that no file here knows:** the origin certificate between the CDN and the server, the domain, and the invite link of the Discord server | Look once, below |
| 4 | **31 December, 1 January, 2027, 29 February** | Nothing found. Times are kept as milliseconds or as `2026-12-31T23:59:59Z`, file names carry the whole year. No two-digit year, no week number, no fixed year in the server, the page or the scripts. The hourly watch goes over midnight by the full time |
| 5 | **The world's own New Year.** 30 of its days go by in a real one, so its year turns every 12 days, next in the first days of January | Nothing. It has turned several times on the live server. There are no leap years in it. The New Life festival is switched off; switched on, it would come every 12 days |

The looks for 3, read only, the first from any line:

```sh
echo | openssl s_client -connect play.opentes3.com:443 -servername play.opentes3.com 2>/dev/null | openssl x509 -noout -enddate   # what players see; the CDN renews it by itself
ssh ovh-vps 'echo | openssl s_client -connect 127.0.0.1:443 -servername play.opentes3.com 2>/dev/null | openssl x509 -noout -enddate'   # the origin certificate; nobody renews it
```

The domain: its last day and "renew by itself", at the registrar. The Discord link: opened in a window without a login, or in the server's list of invites, "expires: never".

## Everything, by how soon it hurts

"Seen" = which of the ten numbers of FULL-EVENING.md (`18e7f6bd1`) shows it.

| What | Grows by | When it hurts | What players notice | Guard | Seen |
|---|---|---|---|---|---|
| Count on the pose frames, 32 bits | 1/480 of it for each player and day | 16 days with 30, not quite 4 with 128 | everybody stands still | none on live; the January build goes on over the end and warns from the half on | **no**, only `docker ps` and the rule. OT3-3756 |
| Copies of characters for `/restore` (`players.db`) | one a player every ten minutes, 29 KB now, 100 KB for a long game. Seven days: 0.9 GB with 30, 3.7 with 128; later 3 and 13 | full size after seven days: 1 January for this release | longer restarts; backups and updates that refuse. OT3-3754 (not in the 1 January release) | seven days, thinned out all the time | 10, late |
| Made potions, enchantments, spells | one for each different one | an account's thousandth: the clean-up then reads the whole database while nobody is served. Reckoned 2 to 3 s with 30, 7 to 12 s with 128, more with long games. Rare in the first week | the world stands still for that long, at most every ten minutes for each such player. OT3-3753 | 1,000 an account, 50,000 in all | 2, only while it happens |
| The server's disk | 6.5 to 8.5 GB on the first day, about 12 GB in a week with 100, 17 with 256 (RELEASE-2026-12-25.md 1.1). Others write there too | not known: 20 GB were free on 23 December | saves fail | each of ours has its limit, see below | 10 |
| Copies made by an update, eight pairs kept | each about a quarter of the database (a guess) | with the 3.7 GB of 128 people about 1 GB each, 8 in all | an update that refuses after the game was stopped. OT3-3755 | eight; the check before an update counts the images only | 10 |
| Hourly archives, if switched on | under 0.3 GB each | | | 12 kept; refuses when twice the databases are not free | backup age, in the watch |
| Files of writes not yet folded in (`-wal`) | up to 4 MB between two looks, every 30 s | not found. A reader that never ends would let one grow; there is none in the code | | tried again every 30 s, a failure is in the log | 10 |
| Machine's journal; saved logs; `server.log`; the simulator's log | | | | 4 GB; 3 GB or 14 days; 8 MB, five of each; 64 MB | 10 |
| The simulator's path maps (`navmesh.db`) | as places are visited | | | 1 GB | 10 |
| The simulator's memory | not known over days with many people. 0.6 to 0.8 GB after five minutes with 128; game and simulator together 1.3 GB on 23 December, two weeks after a restart with few players | not known | everybody but the players stands still for seconds | 6 GB for the whole container; then the simulator is most likely what is ended, and it starts again | **no**, only 5 afterwards. OT3-3756 |
| The server's own memory | lists by player, room and thing; the 20 looked at grow by a few bytes for each character, or are emptied as people leave | not in a month | | most have a limit | no |
| Trades | 60 MB a month with 30, 280 with 128 (reckoned with ten an hour played) | years. OT3-3757 | | **none** | no |
| Staff commands | up to 24 KB for each | never | | **none** | no |
| Painted maps, facts of a quest, what each character took | with each character, not with time | not in a month | | a limit for each character | no |
| Kept for a time, then deleted: sign-ins 90 days, chat and reports 14, erased names 90, invites, mutes, mail, tickets 15 minutes | | never | | the clean-up runs while the world runs (finding 670) | |
| Bans | by hand | never | | an end can be set, one year at most | |
| Number of an area, 24 bits where a private world is meant | at most 95 in six minutes with 200 bots | two years at that rate without a restart | private people and creatures stand still | begins at 0 with each start | no |
| Numbers of things and spawns, 32 bits | taken 128 at a time | not in years | | refused at the end, not doubled | |
| Number of a player, 16 bits | one a login | never | | comes round, skips those in use | |
| The simulator's own count of its messages, 32 bits | a few hundred to a few thousand a second: weeks to months | never: the server does not compare it | | | |
| Days the world has run | 30 a day, about 1,360 now | in three years, where a script keeps it in 16 bits | | | |
| Sign-in on the page 24 h, pushed on by use; dashboard 4 h; Google's and Discord's keys fetched anew each hour | | a tab left open for more than a day may have to sign in again | the sign-in page | | |
| Files at the CDN | those with a build in their name for a year, the others asked for each time | never: a new build has new names | | | |

## What is missing, and in which order

Tickets, no code yet:

1. **OT3-3756, finding 2814: say it in the watch.** One line in `night-watch.sh`: days up, pose count used, memory, size of the databases, last day of the certificate.
   Only scripts. The one worth having before 1 January.
2. **OT3-3753, finding 2811: the clean-up of made things** out of the thread that serves everybody.
3. **OT3-3754, finding 2812 (not in the 1 January release): fewer copies.** All of the last day, then one an hour: 3.5 times less. It makes 2 and 4 smaller as well.
4. **OT3-3755, finding 2813: the check before an update counts the databases.**
5. **OT3-3757, finding 2815: trades** have no end. How long to keep them is the **MAINTAINER**'s to say.

## Not looked at, or not to be had by reading

- The live machine itself: free disk today, the average number of players since the release, what the other services write.
- How fast the clean-up of 2811 really reads: 300 to 500 MB a second is assumed. A made-up database of 1 GB would show it in a minute.
- The simulator's memory over days with many people and many places. A page open for days: only an hour was looked at, elsewhere.
