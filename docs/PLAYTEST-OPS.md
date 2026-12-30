# Tonight, on one page: somebody reports X, do Y

Dashboard, page **Players**. Lines in `this type` go into "Anything else" (bottom right), without a slash; a name with a space in double quotes.
The answer appears under "Output", on top. Every press is in **Audit**. Each line was pressed on a test server or has a test; none in the real game.
**(now)** = only until the Christmas release is live. **(new)** = only after it.

| Somebody says | Do |
|---|---|
| "I am stuck" (wall, closed room, under the floor) | `send <name> @respawn stuck`, or `send <name> <friend> stuck`. They stay in the game. Did not arrive, or loads for ever: `unstick <name> stuck` sends them away, and they come back at the respawn point |
| "I am dead and do not get up" | `respawn <name>`. Lies there and friends are near: `downed revive <name>` |
| "My quest thing is gone" | `inventory <name>`, then `restoreitem <name> <thing> 1 live lost`. Theirs only |
| "My quest does not go on" | `quest <name>` first and write the stage down. Then `quest set <name> <quest> <stage> live`. It changes their journal, nobody else's. No idea which stage: leave it and note it |
| "Somebody is dead or gone who should be there" | `facts <name>`: gone for them alone, `facts <name> clear "<cell>" <ref> -- why`. Gone for everybody: `refstate "<cell>" <ref>` |
| "Korst is not in the Skaal village" (after the siege) | **(now)** into the Shaman's Hut and out again, then he stands outside; the same after each login. After the release a login mends it (2467) |
| "He insults, blocks, follows us" | **Reports**: **(new)** place and the chat before it, find, take, close. **(now)** `reports` shows them, `triage <number> close` closes. More chat: `chatlog <name> 60`. Then, one after the other: **mute**, **kick**, **ban** |
| "He is back with another account" | `logins <name>`: accounts from the same address. Ban that one too. IP-ban also shuts out the whole household |
| "The world is full" | They wait in line with a number, and come in by themselves. More room: `live maxPlayers <n>`, until the next restart |
| "It says the world is busy, for ages" | **(new)** `live` shows who waits, where and how long. `live admitMaxWaitMin 15` ends it: "When a limit bites", first line |
| "It lags" | **Map**: `sim/real` 0.9 or more is good. Under it: `live maxPlayers <those here now>`. Nobody is sent away, newcomers wait. Then docs/RELEASE-2026-12-25.md 5.7 |
| Somebody stands about for hours | Leave them; nobody is sent away for it. Is the world full: **kick**, they can come back |
| Everybody must know something | **Broadcasts & maintenance**, Send to everyone. It stands in everybody's chat |
| "What happened to me at nine?" | **(new)** **Logs**, "the world", the name, Enter. **(now)** the page shows only the front door; the world's log is on the server: `ssh ovh-vps`, then `sudo grep <name> /opt/opentes3-mp/data/worlds/vvardenfell/logs/server.log` |

**The live desk until the release** (all mended in it):
- The red **ban** button does nothing. Type `ban <name> 1d <reason>` (`1h`, `7d`, `perm`).
- **Unban** only on the Players page, card "Bans", with the account's name. The button on the Accounts page says it worked and it did not.
- **Your sign-in name is told to the player.** With **kick** and **mute** give a reason and it is not: `kick <name> <reason>`, `mute <name> 30 <reason>`.
  With `send`, `unstick`, `restoreitem`, `quest set`, `handle` and `restart ... cancel` it goes out whatever you type; the last tells everybody.

**What the player sees.** Kick: "The server ended your session." and your reason. Ban: that they are banned, and your reason. Mute: one line with the reason;
after that they still see their own lines and nobody else does. A reason is shown as you typed it.

**Their party** keeps its shape. Whoever is kicked, banned or moved is shown as away and is in it again when they come back; a leader too.

| Wrong press | Way back |
|---|---|
| kick, unstick | none needed, they sign in again |
| mute, ban | unmute; Bans, Unban. Both also hold over a restart of the server |
| `send` | `send` them back to a friend |
| `quest set` | `quest set` with the stage you wrote down |
| `restoreitem`, `give` | `takeitem <name> <thing> 1 mistake` (sends them away once) |
| `live maxPlayers` | the same with the old number |
| `restart 5 -- why` | `restart cancel`, as long as it counts |
| `facts ... clear`, Reset a cell, respawn here, `restore`, erase an account | **none. Not tonight, unless you are sure** |

# Playtest incident card (staff)

Written for the 2026-11-16 mixed-progress party session (PLAYTEST.md section 14). It came out
of a dry run of each incident against the code (OT3-159).

**Where commands go.** Admin dashboard, **Players** page, "Anything else": type the line as shown, without the slash. There
is no chat command path: `/x` typed in game chat is plain chat. The same line also works as
`POST /admin/api/command {"line":"/list"}` with a dashboard session. A name or cell with
spaces goes in double quotes (`"Seyda Neen, Arrille's Tradehouse"`). A dashboard
**moderator** runs at rank 2 (rank 1 when their account's in-game rank is lower). The
**owner** runs at rank 3. Every command writes one row to the **Audit** page
(`GET /admin/api/audit`), refusals included. The reply tells you what changed. Staff cannot
act on someone of equal or higher rank.

**Config.** Before the session, the deployed config.toml passes
`check-config.mjs --profile playtest` with no ERROR (server/README.md "Configuration for the
playtest"; `deploy/config.playtest.example.toml`), and the boot log's `config.profile_check`
line lists only the warnings you accepted.

**Marks.** **T** = covered by a test (most are in `server/test/staff-drill.test.ts`). **R** =
checked by reading the code only. Drill check 2026-11-13 (OT3-323): every **T** row's command has a
server test that runs it; `/facts … clearquest` was the one without, now in factadmin.test.ts.

## Find people first

| Need | Command | Check after |
|---|---|---|
| Who is online, where, with whom | `/list`: id, name, (account charKey), rank, cell, `party: …`, `DOWNED`, `fork <id>`, `SIM PEER` | Use the **name** or **charKey** in every command below. **T** |
| Map, region, mute state per player | Dashboard Overview (`GET /admin/api/overview`): players with cell, region, pos, muted, anomalies; `sim` | **R** |

Somebody cannot get in: [What a player sees before the world](BEFORE-THE-WORLD.md) lists every
message up to the first picture of the game, and what the person can do.

Too dark, too loud, too slow, or an option that does nothing: [The Options menu in the browser](OPTIONS-MENU.md).

## Incidents

| # | Incident | Command / route (rank) | What it does | Check after | |
|---|---|---|---|---|---|
| 1 | Stuck in world, still connected | `/send <player> @respawn [reason]` or `/send <player> <otherPlayer>` (1) | Live teleport, no disconnect. The client loads the cell itself, so this works when the cell is unsimulated or the peer is down. | The player says they arrived. If not, use the next row. | **T** |
| 1 | Endless loading, broken cell, client wedged | `/unstick <player\|account\|charKey> <reason>` (1) | Disconnects them (if online) and moves the **saved** position to the respawn point (`[rules] respawn*`). Works offline and during an outage. | They rejoin at the respawn point. | **T** (existing) |
| 1 | Staff go to them | `/tpto <player>` (1). Works only with your own character in the world, not from the dashboard alone. | | | **R** |
| 2 | Look at one character's quest | `/quest <player>` (journal), `/quest <player> fargoth` (filter), `/quest <player> globals` (story globals) (0 for yourself, 1 for others). Online only. | Read only. | | **T** |
| 2 | Look at a character's world facts | `/facts <player\|charKey>`, or dashboard Players → World facts (`GET /admin/api/facts?who=`) (1). Online or offline. | Facts per cell, ref, kind and quest stage, and whose world they are viewing (party). | | **T** (factadmin.test.ts) |
| 2 | One fact is wrong (NPC gone or dead only for them) | `/facts <player> clear "<cellKey>" <refKey> -- <reason>`; whole cell: `clearcell "<cellKey>"`; everything: `clearall`; one quest's facts: `clearquest <questId>` (1) | Live: the player's screen changes at once, with no disconnect. Party followers who see this character's world change with it. A follower's **own** facts change only their own world. | The reply lists removed, kept and failed. A fact that another reached quest also produces is **kept**. | **T** (factadmin.test.ts, each sub-command including clearquest) |
| 2 | Stage skipped or wrong, **player online** | `/quest set <player> <questId> <index> live` (or `… <index> effects live`) (1) | **No disconnect.** Writes the journal, then sends `JournalEntry` with `regress` so their client sets the stage (up or down) and does not send the old one back. Spawn cooldowns and later-stage facts are cleared as below. A player still loading is disconnected instead (the reply says so); an offline one is edited on disk. | The player sees the stage now. Party members are not credited. | **T** (staff-drill.test.ts) |
| 2 | Stage skipped or wrong, encounter never spawned | `/quest set <player> <questId> <index> [effects]` / `/quest clear <player> <questId>` (1) | **Disconnects** the player and edits the journal on disk. Clears their spawn cooldowns and the quest's later-stage facts. `effects` also applies the world changes of stages up to `index`. | The player rejoins and sees the new journal. Party members see nothing until then. | **T** (offline-staff, quest-effects) |
| 2 | Undo a whole character to before the break | `/restore <player> <minutesAgo> <reason>` (2) | Disconnects them and restores a snapshot. Facts come back with the snapshot. | The reply gives the snapshot time. | **T** (restore.test.ts) |
| 3 | Quest NPC dead or disabled for **everyone** | `/refstate "<cellKey>" <refKey>` (1) | Shows the shared death (unique: back in 2 h; open-world: 72 h, sooner in a busy cell (`[respawn]`, OT3-641); or stays dead) and shared disable, and the last 5 writes: who sent each (usually the sim peer) and the killer. Kept in memory since this process started. | Older history: logs with `text=<refKey>` (row 10). | **T** |
| 3 | Clear it | `/refstate "<cellKey>" <refKey> clear -- <reason>` (2) | Drops the shared death and disable (a script's stored *enable* stays). Live `ObjectEnabled` to everyone in range **except** players whose own fact governs that ref. | The NPC stands for the others **and on the sim peer**: the peer holding the cell is sent the same `ObjectEnabled` with `revive` and resurrects its own copy in place (it is simulated again; its revive is then relayed as `ActorRevive`). No cell reset needed. The whole-cell hammer is `resetCell` (owner, dashboard action). | **T** (staff-drill.test.ts; Lua runner OT3-323) |
| 4 | Private fight never ends, player is a ghost to others, original looks dead to them | `/forks` or `/forks <player\|cellKey>` (1), then `/forks end <id> -- <reason>` (1) | Retires the fork's live copies on the peer and clears the `forked` facts live. A copy that already died stays dead for the members, as at a normal end. | `/list` no longer shows `fork <id>`. Log `phase.fork_staff_end`. | **T** |
| 4 | Escorted NPC stuck, lost or following the wrong way (a private escort) | `/forks` lists it as `<id> ESCORT <refKey> (home <cell>) @<cell> …` (also by its home cell), then `/forks end <id> -- <reason>` (NPC back at its own place for the members) or `/forks end <id> here -- <reason>` (it stays where the server last placed it) (1) | Retires the escort copy on the peer and rewrites the members' fact live. This ends the follow for good, and 28 retail speakers have at least one start whose dialogue never orders it again (finding 414 lists them): for those, or a stuck quest stage, use row 2. An escort merely left behind needs no staff: it waits and follows again when its player is back beside it (log `phase.escort_resumed`). | `/list` no longer shows `fork <id>`. Log `phase.escort_staff_end`. | **T** (escort.test.ts, staff-drill.test.ts) |
| 5 | Stuck downed | `/downed` (list, including parked downs of offline characters and owed respawns), then `/downed revive <player>` (1) | Stands them up where they lie, with the normal HP fraction and protection window, and no helper reward. | Log `downed.revived` with method `staff`. | **T** |
| 5 | Dead and never respawns, or should respawn instead | `/respawn <player\|charKey> [reason]` (1) | Downed on: ends a live down (as if they gave up), drops a parked down or owed respawn, then respawns. Downed off: the plain respawn. Offline with a parked down: dropped, and the next login is ordinary. | The player is at the respawn point. | **T** |
| 5 | Keeps dying on respawn | `/downed unprotect <player>` lifts protection early (rarely what you want). `/send <player> @respawn` gets them away from the killer. Check `/refstate` on the killer. | | | **T** |
| 6 | What do they have | `/inventory <player\|charKey> [text]` (1) | Saved inventory record (online: as of the last client sync) and their item-source tally. Online, also the sim peer's last report on the live avatar with its age: `peer bars N s ago: health …`, and `(peer: xN)` beside a stack the peer counts differently, `(peer only: xN)` for one the record lacks. The peer reports only stateful stacks (weapons, armour, enchanted items, soul gems), so plain items have no peer figure. No new peer query is made. Worst characters for the whole server: `GET /admin/api/itemsources`. | A peer figure that differs and stays for a minute: the avatar and the record disagree (report it). | **T** (staff-inventory-peer.test.ts) |
| 6 | Lost item | `/restoreitem <player> <recordId> <count> live <reason>` (2): **no disconnect**, handed over like `/give` and ledgered as a restore. Without `live` (or with the player offline or loading) it edits the saved doc and disconnects an online player. | Ledgered either way; the live one credits item sources as `staff`. | `/inventory` after their next sync. | **T** (staff-drill.test.ts) |
| 6 | Duplicated item | `/takeitem <player> <recordId> <count\|all> <reason>` (2) | Disconnects, removes from the saved doc, ledgers it. There is no live take: the client has no server-sent remove (it would need a new client handler and an engine rebake). | The reply gives the count removed. "holds no …" means nothing changed. | **T** |
| 6 | Somebody counts as dead in one player's story and should not, or the other way round | `/deathcount <player> <recordId> <0-100> <reason>` (2) | Disconnects them once if they are in the game (they load the page anew and sign in; the new count holds from then on), sets the count in the saved doc. Lines and quests that ask for the count go by it; `/quest set` and `/facts` do not change it. The mark that keeps the person away is separate: `/facts <player>` shows it, `clear` takes it off. Look at `/facts` and at the quest first: a count of 1 or more together with the mark can play the death scene at the next visit, and that can write the stage. | The reply and the audit give the old count: write it down, it is the way back. | not tried live |
| 7 | Chat abuse | `/mute <account> <minutes\|perm> [reason]`, `/unmute <account>` (1). `/chatlog <player> [minutes]` (1) for evidence. | | | **T** (existing) |
| 7 | Remove from session | `/kick <player> [reason]` (1). `/ban <account> [30m\|12h\|7d\|perm] <reason>` (2) bans the **account** (OAuth sign-ins map to their account). `/ipban <player\|ip> …` (2) only when `[limits] trustedProxies` is set behind the proxy. `/logins <account>` (2) lists alts. | | | **T** (existing) |
| 7 | Duel or PvP harassment | `/pvpoff <player> [reason]` (1) | Ends their duel and drops their PvP flag, which stays off for 5 min. In the arena pit players can hurt each other without a duel only while `[rules] pvp` is on (it ships off), and never whom a quest has sent there: then `/send` them out. | | **T** |
| 7 | Offensive **handle** (the name over their head and in chat) | `/handle <player\|account> <NewHandle> -- <reason>` or `/handle <player\|account> @reset -- <reason>` (1) | **No disconnect.** Same rules as the player's own change (3-20 letters and digits, reserved words, unique). Everyone sees the new name now. `@reset` picks `Wanderer<5 digits>`. The player cannot change their handle for `[admin] handleLockDays` (default 30). The old handle is held so nobody else can take it. | The reply says how many live sessions were renamed. Audit has old and new. | **T** (staff-handle.test.ts) |
| 7 | Offensive **character** name | `/rename <player> <new name> -- <reason>` (1) | Renames the **character** and disconnects the player. Others see the new name when they rejoin. | | **T** (existing) |
| 7 | Reports | `/reports [n]`, `/triage <#> claim\|close\|open` (1), dashboard Reports page | | | **T** (existing) |
| 7 | Player cannot drop items or use containers ("while a moderator reviews it") | `/quarantine` lists held accounts; `/quarantine lift <account>` (1) ends one now; `/flags <account> [clear]` (1) shows the evidence (clear also lifts it). | A quarantine starts on an anomaly with no honest path (a level jump of two or more), is stored in moderation.db, survives a restart and lifts itself after a day. The player is told when it is lifted. | `/quarantine` no longer lists them. Overview `players[].quarantinedUntil` is null. | **T** (quarantine.test.ts) |
| 8 | Sim peer state | Overview `sim: {state, unsimulatedSec, reason, kind, nextRetrySec}`, `simRegions`. Logs: `sim.state`, `simpeer.cells_unsimulated`. | Recovery is automatic (server/README.md "When the sim peer dies"). Players see "The world's simulation is restarting". | | **R** |
| 8 | Force a peer restart | `POST /admin/api/peers/rolling-restart` (owner) | One region at a time. | Log has the outcome. | **R** |
| 8 | Restart the world process, with a warning | `/restart 5 -- <reason>` (owner; 0.5-120 min). `/restart status`, `/restart cancel`. Refused while something cannot be saved, with the number (OT3-3767, with January's update); `/restart 5 force -- <reason>` loses it. | Broadcasts now and at 10/5/3/2/1 min, 30 s and 10 s ("you will be reconnected automatically"). Joins are refused in the last 30 s with the retryable SHUTDOWN, so joiners redial. Then the SIGTERM path: disconnect SHUTDOWN (resume tickets and downs parked), stores flushed, `resume.json` and `downed.json` written, exit 0. **What brings the world back:** standalone, Docker's `restart: unless-stopped`; under a gateway, the world process exits and the gateway starts it again on the next dial (the clients' redial is that dial). Clients rejoin in place; a down survives as a down. Duels are lost. | Players are back in place. Log `server.restart_requested` with the reason. | **T** (staff-restart.test.ts) |
| 8 | Restart now, no countdown | `POST /admin/api/restart` (owner) | The same SIGTERM path without the warning. | | **R** |
| 8 | Maintenance | `POST /admin/api/maintenance {"on":true,"message":"…"}` (owner) | Disconnects everyone and refuses joins until `{"on":false}`. The message stands on the screen of everybody who is waiting, also of who was inside (finding 2831, with January's update; before that they read "The server is restarting"). They come back in by themselves. | | **R** |
| 9 | Broadcast | Dashboard broadcast action (`POST /admin/api/action {"kind":"broadcast","detail":"…"}`) (moderator), or `/motd <text>` (2, also sets the MOTD) | | | **R** |
| 9 | Cap players, close registration, probation, mid-session | `/live` (show), `/live maxPlayers 40`, `/live registration closed`, `/live probationHours 0` (owner). Downed: the next row. | In memory until the next restart, so save it in Settings too. maxPlayers: players already in stay. Probation: each player's next login. Registration: sign-up inside the game connection. A gateway front door uses its own config. | | **T** |
| 9 | `[rules] downed` on/off mid-session | `/live rules.downed off` / `/live rules.downed on` (owner) | **Off:** every downed player is stood up where they lie (as `/downed revive`: usual HP and protection window). Parked downs of offline characters and owed respawns are dropped, so their next login is ordinary. Later deaths are plain respawns. **On:** only when downed was on at boot **and** every player in the world joined while it was on. A client that joined while it was off has no revive screen, so the reply names those players: they rejoin first, or you restart. Nobody is downed by the switch; it applies from the next death. Also save it in Settings, or the restart puts config.toml's value back. | The reply lists who was stood up. Log `downed.resolved_all`. | **T** (staff-drill.test.ts) |
| 10 | Logs for a bug report | Dashboard Logs, "the world", a name, Enter (from the Christmas release; finding 2112), or `GET /admin/api/world/logs?since=2026-11-16T18:00Z&until=2026-11-16T18:30Z&text=<charKey or name or cell>[&filter=phase.]` (owner). Without `/world` it is the front door's log, in which no player is named by the game. By hand: `ssh ovh-vps`, `sudo grep <name> /opt/opentes3-mp/data/worlds/vvardenfell/logs/server.log` | Reads the current file and all 5 rotations (about 40 MB), up to 20 000 lines, the newest, for at most 10 seconds. | | **T** |
| 10 | Snapshot / backup now | `GET /admin/api/export` (owner): tar of the data dir, checkpointed | | Keep it with the session notes. | **R** |
| 10 | Per-character state | `/inventory`, `/facts`, `/quest … globals` per character in the bug list. A full doc: the export above (`players.db`). | | | **R** |

## Characters stuck since before the Christmas release (finding 942)

The server repairs what a record proves, at the player's next login (`players.stuck_repair` in the log names the findings:
465, 466, 467, 469, 470, 481, 497, 640, 642, 987, 1432, 1457, 1458, 1459, 1550, 1551, 1553, 1850, 2292, and from January 2464, 2545, 2547), and shows hidden freed slaves again (941). Ask the player to log in once
first. The cases below look the same as healthy play in the record, so they need the player's own account of what happened.
Look first (`/quest <player> <questId>`, `/facts <player>`), then act. `/quest set` without `live` disconnects the player. A
`/restore` reaches back 7 days, and takes back everything since. All rows are **R**: stages and commands checked, not played.

| What the player says (finding) | What to do |
|---|---|
| Caius took the package and never asked (436) | `/restoreitem <player> bk_a1_1_caiuspackage 1 live <reason>`: he takes it and asks again |
| Aldam Berendus never builds the Factor's Estate, CO_Estate 40 (467, 2547; `players.stuck_unproved` in the log names the character at each login) | `/quest set <player> CO_Estate 20`, then ask him about the estate: he follows, and asks again at the site. Not 30: he asks only beside one of the three torches, and only his line at 20 has him follow |
| Cured by a friend's ritual on paper, still a werewolf, BM_WolfGiver 110 (467) | `/quest set <player> BM_WolfGiver 105`, then the altar again |
| Calvus will not hire on, Merc_Calvus 11 and never hired (467) | `/quest clear <player> Merc_Calvus` |
| "It is already done" and no reward, after a friend's hand-in (504) | `/quest set <player> <questId> <the stage before>` and do the hand-in, or `/restoreitem` for the one item |
| Failed by a friend: the vow of silence, TT_SanctusShrine 70 (501); an escort or patient who died (505); somebody else's ending (473); seen by Jeanne with the bone, EB_Bone 50, 55 or 70, or the wrong lie to Arnsa Thendas, MS_EstateSale 25 (2294) | `/quest set <player> <questId> <the stage before>` (the vow: 10; the bone: 20, or 40 when it was in the chest; the lie: 20) |
| A quest giver is gone from the road after a friend's escort (496); a boss or guard is dead only for them and still needed (484, 693) | `/facts <player> clear "<cellKey>" <refKey> -- <reason>` |
| The orders, armor or miner of a House quest never reached the NPC (622) | `/quest set <player> HH_DisguisedArmor 10 effects`, `/quest set <player> HH_Stronghold 150 effects` |
| The hunters are dead and the hunt does not end (636, 637, 1459; the first login after the release mends characters from before, 2125) | `/quest set <player> BM_Ceremony2 50` or `/quest set <player> BM_BearHunt2 30` |
| Out of the Clockwork City or Hircine's maze with the quest open (692) | `/send <player> <a player or staff character who is inside>` |
| Werewolves attack beside Korst Wind-Eye though the siege is over, BM_SkaalAttack 30 to 50 (2469; two friends, one of them missed part of the fight; new cases too, until the build with OT3-3465 is live: from then on the next login puts it right) | no command. They come back in the party of the friend who fought, that friend leading and close by: then no wolves stand there. Or they kill them. Whoever dies there wakes up in the last temple town they visited (else at a shrine, else on the same spot) |
| Krish is dead and Castle Karstaag shut, BM_FrostGiant1 30 to 85 (2212): he is back after two game hours; only if he is not | `/quest set <player> BM_FrostGiant1 90 live`, then the report to Korst Wind-Eye |
| A werewolf has killed Krish and all the trolls of Castle Karstaag, and BM_FrostGiant2 stays at 50 (2742; Krish died before Dulk had spoken) | `/quest set <player> BM_FrostGiant2 70 live`; the dream comes with the next change. With the build that has OT3-3705: no command, Krish is back in the caverns two game hours after the login, and is to be killed once more |
| The Good Beast is dead, BM_Beasts 105, and the Beast Stone never answers (2694) | nothing to set: they sign out and in, then stand by any of the six stones. It counts as done |
| Urvel Dulni says only goodbye at the shrine, TR_ShrineDead 50, all five Profane dead (2464; from before the release) | from January the login sends him on again: log in, go to him, wait a minute. Before that: talk to him once and wait a minute; if he stays, `/quest set <player> TR_ShrineDead 60 live`, then the report to Gavas Drin |
| Rigmor stands still after "feed him to the wolves", BM_Trial 105, and Tharsten says only goodbye (2464; from before the release) | from January the login sends him on again: log in and go to him. If he stays: `/quest set <player> BM_Trial 100 live` (it becomes exile; the helmet is theirs already), then Tharsten again. Never below 100: the verdict would give a second helmet |
| Sinnammu Mirpal is not in her yurt in the Ahemmusa camp, B2_AhemmusaSafe 50, and MG_WiseWoman (Mages Guild) still needs her (2467; from before the release) | `/facts <player>` first. Only if she stands there as `moved to ald daedroth, inner shrine`: `/facts <player> clear "ahemmusa camp, wise woman's yurt" c:131035:0 -- <reason>`. If a second line names her under the shrine, the same with `"ald daedroth, inner shrine"`. Then a new login: she is at home. The main quest does not need her any more. Command tried with a test client, not played |
| The people of Shishi or Odirniran attack on sight (620) | have the line that calmed them said again; staff cannot set a calm |
| Caius waits for notes the player never got (A1_2_AntabolisInformant 15, A1_4_MuzgobInformant 20, A1_7HuleeyaInformant 50), or Vivec's oath is in the journal and there is no Wraithguard (B8_MeetVivec 50), or another step in the table of finding 2747 stands still: a friend credited before 4 December (2747) | first a new login: with `[rules] oldStepThings` it lies in the pack then. If not: `/restoreitem <player> <thing> 1 live <reason>`, with `bk_a1_2_antabolistocosades`, `bk_a1_4_sharnsnotes`, `bk_a1_7_huleeyainformant`, `wraithguard` or the thing named in that table. The login leaves one case to you: TR_Blade 80 to 99 with the plain blade in the pack. Give `nerevarblade_01_flame`, and have them hand over `nerevarblade_01` |
| A friend lacks a kill the leader has (631) | they still have the actor in their own world: party off, kill it there |
| Things handed to Calvus or the bear are gone (740); made gear lost after a dropped connection (554) | `/restoreitem <player> <recordId> <count> live <reason>` |
| Skills or attributes dropped after they became a vampire or were cured (989) | `/restore` to before the logout, within 7 days. Else search the log for `state.stat_deferred` with their name: the last line before the logout holds the numbers they had. Give back only the difference, once: `/console <player> Player->ModMysticism 35` (a base stops at 100). They stay in the game two minutes: the record takes big rises slowly |
| Cured by Molag Bal in the journal, MS_VampireCure 50, and still a vampire (110, 987) | first a new login. No change: `/quest set <player> MS_VampireCure 40`, then activate Molag Bal's statue in Bal Ur again |
| A companion died before the release, with everything they had been given (743, 1142) | the record does not say who gave what, so go by the player's own list. `/facts <player>`: the companion must stand there as `dead`. Then `/restoreitem <player> <recordId> <count> live <reason>` for each thing. Do not clear the `dead` fact for this: the companion would live again |
| Still a wolf after the Ring of Hircine (594); half the health since then (595); a stat above 110 cut (360) | `/restore` to before it, within 7 days. After that nothing puts it back |
| The colony moved past an open job (468); a creature merchant was led away (881) | no command. Write it down for the maintainer |
| **The four rows for Raven Rock below (2695)** | **untried:** nobody has given these commands in the game yet. Look at the journal and at the person afterwards. `live` is needed so that the player is not disconnected; somebody who is still loading is disconnected all the same, and somebody who is away finds it at the next login |
| Raven Rock, Uryn Maren saw them and Falco has "nothing more", CO_6 100 (2695) | `/quest set <player> CO_6 50 live`, then ask Uryn for his explanation, and on as usual |
| Raven Rock, the report came too late, CO_9 100 or 110 (2695, 2652) | `/quest set <player> CO_9 50 live`. If they were expelled, they first ask Falco to take them back (5000 gold), then about the report |
| Raven Rock, Falco died in the attack, CO_12 200 (2695). With `[rules] secondTry` (on by default) he is back two game hours after both attackers are dead, and the stage is 100; only if he is not **NOBODY HAS DONE THIS FOR A PLAYER YET.** | `/facts <player>`: Falco stands there as `dead`; `/facts <player> clear "<cellKey>" <refKey> -- <reason>`, then `/quest set <player> CO_12 100 live`. Any attacker left is killed, then Falco is asked about the attack |
| Raven Rock, Unel Lloran (CO_10 10 to 89) or Aldam Berendus (CO_Estate 10 to 39) is dead (2695). With `[rules] secondTry` he is back two game hours later, unless the player killed him on purpose (`quest.own_hand` in the log) **NOBODY HAS DONE THIS FOR A PLAYER YET.** | `/facts <player>`: he stands there as `dead`; `/facts <player> clear "<cellKey>" <refKey> -- <reason>`. No stage is changed |
| Raven Rock, seen by Falco or too late with the arrow, CO_12a 100 or 150 (2695) | `/quest set <player> CO_12a 40 effects live`, then the report to Carnius. `effects` is needed: it is what has Falco dead |
| Falura Llervu (B3_ZainabBride 20 to 46, the main quest), Nartise Arobar (HR_ArobarKidnap 10 to 69) or Frelene Acques (HR_Stronghold 130 to 143) is dead for the player (2696). With `[rules] secondTry` she is back two game hours later, also for a death from before this build, unless the player killed her on purpose (`quest.own_hand` in the log). Only if she is not. **NOBODY HAS DONE THIS FOR A PLAYER YET;** a server test does it (bride2696.test.ts) | `/facts <player>`: she stands there as `dead`, perhaps in two cells; for each `/facts <player> clear "<cellKey>" <refKey> -- <reason>`. **Now she is not dead, but hidden, and no command shows her** (`/quest set … effects` does not): the player has to hear the line again that shows her. Falura: note the stage, `/quest set <player> b3_zainabbride 5 live`; the player asks Ashkhan Kaushad about "Nerevarine" to the end; then `/quest set <player> b3_zainabbride <the stage noted> live`. Nartise: the player greets Miner Arobar in Ald-ruhn; the stage stays. Frelene: the player asks Percius Mercius about "hire guards"; at 141 then `/quest set <player> hr_stronghold 130 live`, or she does not come along again. `/facts <player>` now says `enabled`. If the player had killed her on purpose, the record remembers it after the clearing as well: should she die once more where they are not there to see it, she does not rise |

## Quests that stop with `[sharing] scriptClasses` off (OT3-2531)

With the switch off the server refuses to let a quest script raise the dead. Two quests stop:
- the spriggans' grove at Raven Rock (`CO_10`, both sides) stays at 10 or 20;
- the Rite of the Wolf Giver (`BM_WolfGiver`) stays at 110, and the werewolf is not cured.

In some other quests a companion does not come along or two people do not fight each other, but the quest can still end; `CO_8`, `CO_12`, `CO_12a` and
`HR_CowardDisgrace` then need the player to strike somebody. Quest by quest: [script-orders.md](quest-audit/script-orders.md).
People whom a script sends walking do walk with the switch off (Uryn Maren, Rolf Long-Tooth, Urvel Dulni, Taren Andoren). An earlier version of this
card said the opposite. All of this is from tests on the server and from reading, not played with the switch off.

## Checks: observe or enforce for the 2026-11-16 playtest (OT3-389)

Decided under OT3-313: an honest tester refused, snapped back or kicked costs more than a cheat
getting through, so every check that judges an OUTCOME the client reports (items, gold, stages,
cures, factions, casts, moves) runs in **observe**: it counts and logs, and the action goes
through. The guards that refuse only an action that cannot be honest (a sale of an item the
server's copy of the pack does not hold, a purse change with no merchant conversation) stay
on as they ship. `deploy/config.playtest.example.toml` sets or lists every row; change one
only after the session data below says so.

| Check (config key) | Playtest | Observe means | Count to read | Enforce when |
|---|---|---|---|---|
| Quest stages vs build tables (`[sharing] questEffectCheck`) | observe | stage stored, counted | `omwmp_quest_effect_checks_total{result=~"unexpected_.*"}` | zero unexpected from honest testers over a session |
| Kill effects from bystanders (`[sharing] killEffectCheck`) | observe (OT3-313) | stage kept, counted | `omwmp_kill_effect_bystander_total` | party/co-fighter rules confirmed by testers |
| Item sources (`[limits] itemSourceCheck`) | observe (no enforce mode) | counted per source | `omwmp_item_increase_total{result="unexplained"}`, `/admin/api/itemsources` | the transfer-path part is the row below |
| Items declared back after a trade give, drop or put (`[economy] redeclareCheck`, OT3-513) | observe (default) | the gain lands (paid from the inventory budget), counted; log `item.redeclared` | `omwmp_item_redeclared_total{mode,basis}`, `omwmp_item_redeclared_items_total` | zero honest redeclares in a session: any count with `basis` other than `none` is a likely false positive to read first; enforce refuses the gain outright and flags the account (maintainer decision, DECISIONS OT3-421) |
| Cures with no cause (`[limits] cureCheck`) | observe (OT3-313) | cure applied, counted | `omwmp_cure_refused_total`, `omwmp_refused_total` | no unexplained cures from honest testers (the honest causes the server matches, one test each: `server/test/curecauses.test.ts`, OT3-328) |
| A new character's stats past what race, class and sign give (`[limits] chargenCeilingCheck`, OT3-9/OT3-654) | observe | stored as declared, counted; log `state.implausible_gain` kind `chargen_over` | `omwmp_implausible_gains_total{kind="chargen_over"}` | zero counted for honest new characters in a session (a custom class or a birthsign the content table misreads would show here first); enforce clamps to the ceiling |
| Faction rank/reputation/expulsion (`[limits] factionCheck`) | observe | stored, counted; title capped at the last verified rank | `omwmp_faction_checks_total` | zero false flags on promotions in the session |
| Spell casting: unpaid and rate (`[limits] castCheck`) | observe (no enforce mode) | counted, one log line per player per 10 s | `omwmp_cast_check_total{kind}` | needs a server magicka bar first (OT3-385 follow-up) |
| Same-cell jump over 1024 u (`[limits] sameCellJump`) | observe (default enforce) | counted, never snapped back | `omwmp_refused_total{check="same_cell_jump"}` | no honest jumps counted (trapdoors, Icarian Flight) |
| Cell change to a cell the origin has no door to (`[limits] doorLinkCheck`, door-links.json) | observe | counted, never refused | `omwmp_refused_total{check="door_link"}` | no honest door, travel or script teleport counted |
| Region holder says a weather its region never rolls (`[limits] regionWeatherCheck`, weather-regions.json; OT3-582) | observe | counted, relayed | `omwmp_protocol_errors_total{kind="region_weather_implausible"}` | no honest holder counted (an expired personal override is the known edge) |
| Reach for content refs (`[limits] reachCheck`) | observe | counted past 800 u | `omwmp_wire_checks_total{check="reach"}` | a build with finding 901 is live (a purchase from a merchant's far crate, OT3-1860, no longer counts; the live build 8093645c still counts it), then no honest reaches past 3000 u |
| Fine paid outside an arrest (`[rules] fineGuardCheck`) | observe | counted, logged | log `quest.crime_drop_nonguard` | guards resolve reliably |
| NPC position claims (`[limits] positionClaimCheck`) | observe (OT3-421) | a claim with no cause is counted and applied | `omwmp_wire_checks_total{check="position"}` | after a playtest whose counters show no false refusals |
| Pickpocket detection rolled by the peer (`[limits] pickpocketCheck`, OT3-386) | observe | take goes through, verdict counted; log `world.pickpocket_tally` per character (takes vs expected successes) | `omwmp_pickpocket_checks_total{result}` | a session's tallies show honest thieves near their expected count; a repeat quest-item pickpocket (`quest_repeat_refused`) is refused in every mode |
| A dropped or placed item's soul, wear and charge vs the dropper's record (no key, OT3-965) | observe (no enforce mode) | the world object holds what the server's record of that stack holds (`server/src/core/dropstate.ts`): a soul only if a stack of the record holds it or the player just picked it up, wear the record's unless the claim is higher (a repair), charge the claim's, all clamped to the record's maximum; with no record to judge by (no doc, or the peer not reporting the avatar's states) the bounded claim stands as before. A claimed soul the record does not hold is dropped from the placement, counted on the account (anomaly `drop_soul_forged`, never a quarantine) and logged `object.drop_soul_forged` | `omwmp_drop_states_total{result="forged_soul"}` (also `record`, `picked`, `claim`) | not a refusal, nothing to move: any `forged_soul` count names a modified client (no honest client names a soul the peer did not fill) or a soul path the record misses (a gem taken from a container keeps no soul on the record) |
| Item states declared while the peer's avatar report is stale (no key, OT3-968) | observe (no enforce mode) | the record keeps its state per stack (`server/src/core/stalestates.ts`; stacks paired by state, not position): a claim that makes an item worse (wear, a cast, a soul spent) lands; a condition rise needs a repair tool use or a smith's repair window with gold gone; a charge rise past the natural recharge since the record's last word (1/s, 20x vanilla, plus 120 s per rested/waited hour) needs a filled gem used up; a new soul needs a pickup credit; a stack the peer changed after the client's snapshot keeps the record's. Nothing is refused or sent back; a peer report that arrives late still merges as before; log `state.item_state_stale_unbelieved` (30 s throttle) | `opentes3_item_state_stale_total{result=~"kept_.*"}` (once per distinct claim; anomalies `item_state_stale_soul/condition/charge`), `{result=~"repair|recharge|natural|picked"}` for raises taken on a cause | (the record already keeps its value; an enforce step would be telling the client) zero `kept_*` from honest testers in a session; a `kept_charge` from a modded recharge GMST or time scale is the likely false positive |
| Item-state raises declared while the peer reports the avatar, and at a drop (no key, OT3-973) | observe (no enforce mode) | the fresh-report merge judges a client claim only where it differs from the record (the peer's last word, which merges as reported): spending charge and an `own` tool's wear land; a condition or charge raise needs the same cause as the stale path (a hammer use, a smith's window with gold gone, a filled gem used up, the natural recharge since the client's last declaration), else the record's (charge clipped to record + natural); wear on other stacks and the soul stay the peer's (uncounted); a drop's raise needs a smith or the natural recharge (a hammer repair or gem recharge not yet declared places the record's figure). A client's `own` tag holds only for a Lockpick/Probe/Repair/Light record (content table `ownKinds`), as the table's kind (`opentes3_item_restore_unexplained_total{kind="own_kind_mismatch"}`). Log `state.item_state_raise_unbelieved` (30 s throttle), `object.drop_state_raise_unbelieved` | `opentes3_item_state_raise_total{result=~"kept_.*"}` (once per distinct claim, shared with the stale path; anomalies `item_state_raise_condition/charge`), `{result=~"drop_kept_.*"}` (anomalies `drop_state_raise_condition/charge`), `{result=~"repair|recharge|natural|picked"}` | zero `kept_*`/`drop_kept_*` from honest testers in a session; a fast repair-then-drop (inside the 2 s diff) or a modded recharge rate are the likely false positives |
| A stack declared away and back (no key, OT3-991) | observe (no enforce mode) | the states of stacks that left the pack (a declaration that left them out; a server-executed drop, put or sale, without the soul: that stack still holds it in the world or a container) are parked 120 s per character in memory (`server/src/core/leftstates.ts`). A stack the pack's count grows by with no server-seen source is judged against the parked state it most plausibly is, by the stale rule (worse stands, a raise needs a cause), not as a new item; the parked state is spent. A take, a pickup, a trade receive and a refused put write the record first, so they keep their own states; gold leaving the pack in the same declaration (a barter buy) judges the gained stack as new; a take a declaration overtook (OT3-886) restores the stack it was to pristine and lays the take's row states on it, the parked state parked again | `opentes3_item_state_raise_total` / `opentes3_item_state_stale_total` `{result="parked"}` for stacks judged against a parked state, and their `kept_*` (shared with the paths above); debug log `state.item_state_parked_back` | (the record already keeps its value) zero `kept_*` from honest testers in a session; a fresh copy of a record just sold or dropped, obtained in a way the server does not see and with no gold leaving (a script grant), is the likely false positive |
| Merchant purse changes (`[economy] merchantGoldCheck`) | enforce (default) | (enforce: needs the merchant conversation) | `omwmp_merchant_gold_refused_total` | already on |
| Unheld/unknown puts into shared stock (`[economy] refuseUnownedPuts`) | on (default) | (refused; a private chest only counts) | `omwmp_unowned_puts_total{row}` | already on |
| Trades by contained accounts (`[economy] containTrade`) | on (default) | (contained accounts cannot hand items over) | log `contain.trade_refused` | already on |

Hit damage stays capped by `[limits] maxHitDamage`; skill and attribute claims are shape-checked
only. Both are recorded as follow-ups under OT3-389.

## Every check that can mark, refuse or disconnect, and the honest scene closest to it (OT3-3080, 2026-12-23)

For the release with script classes on and up to 256 people. A **mark** is a line on the account's page for staff; nothing happens by itself, except after
`level_jump` (quarantine for a day). Scenes are counted from the scripts, dialogue and placements of the three game files unless it says "played" (on a real
server without an engine) or "estimate". Where nothing else is said the count is per player, so friends on the same screen and a crowd change nothing.
"The page" is our own client: where it holds itself back below the limit, only a modified one gets there.

### 1. What refuses and can cost something

| Check | Limit | What a refusal costs | The closest honest scene |
|---|---|---|---|
| Merchant's purse (`merchantGoldCheck`, enforce) | 30 a minute; only in a talk with them; a fall only for a sale | nothing to the player: the merchant keeps the money. Mark (not for the rate) | one per closed window: selling one thing at a time, about 15 to 20 a minute (estimate). Played 2026-12-23: 100 players at one merchant, three sales, three purchases and three fees each: no mark, nobody thrown out, nothing refused but what was sold out |
| Selling or handing over what the server does not see in the pack (`refuseUnownedPuts`) | none | the sale; the thing comes back. Mark | a reward sold in the same talk. Played, one player and four: sold every time, while a sword nobody had was refused. The page tells the server of a gain within a quarter of a second (read). A chest of one's own only counts |
| Trade, drop and shared chest of an account in quarantine (`containTrade`) | only after a level jump of two or more | the trade | none: no retail script changes the player's level, and a rest gives one |
| More in the pack than the server can explain | 40,000 gold, 9,000 of one thing, 250 new kinds at once, all full again after a minute | nothing: the rest is held and paid later. Mark for much more | the museum of Mournhold, 30,000 for one artifact (the server knows those sales, finding 193); 20 of one thing |
| What a script orders an actor (classes on) | 6 a minute per actor and kind, 30 for walks; 60 a minute in all, spells 120 | the order: an actor who does not greet, walk or calm down. Log only | **over it until finding 1760**: a follower's `SetHello` (7 of 6), Ashmelech (60 of 60, and one more); both played for 75 s, one player and four. Next: the 28 orders at Ald Daedroth, once |
| Private worlds at one place (`[phases]`) | 24 a cell, 12 of them for who only misses somebody | a quest enemy who stands still, until somebody leaves. Log `phase.capped` | **until finding 1763** also the quest person and the quest item. Counted: 9 of 256 players wait in Seyda Neen if 40 of 100 have killed townspeople; quests alone 23 of 256 in Thirsk, nobody at 100 |
| First open of a container while the simulator is silent | 100 of one thing, 50,000 gold | the stock is cut, the purse lost, for everybody. Mark | **over it until finding 1762**: 19 records, up to 500 arrows |
| Moving a person / sending one on a walk without a talk (`ActorAI`) | 5 / 12 a minute | a person stands in the wrong place | seven at once in Raven Rock, mended in finding 1758, table there |
| "This one follows me" without a talk | 16 followers | the follower. Mark | the horker of `BM_Water`, mended in finding 1759 |
| Actors a script places | 10 a minute, 10 at once | the enemy or helper | 4 to 5 at once (the assassins, the wild hunt), 6 for all lines of Rerlas Mon |
| Things put on the ground | 120 a minute; 100 an account and 500 all together in a cell, then the oldest goes | the oldest thing | crowd of 100 in one place: five things each |
| Far doors and people switched by a script | 128 cells a session; 256 switched off, then 12 a minute. Mark for the second | a quest person who does not appear | Bloodmoon's start: 37 in 17 cells. All page scripts and dialogue together: 95 cells |
| Bounty lowered (`crime_drop`) | only in a talk or an arrest | the bounty stands. Mark | the Thieves Guild's people, seen as a talk (`crime_drop_nonguard` is a mark only) |
| Confiscated goods | 64 messages a minute, 128 stacks each | the evidence chest lacks some | one message an arrest (finding 1536) |
| Cell changes | 8 new rooms in 10 s | a moment: it is taken as soon as there is room. Mark. More than 30 refused in a minute: disconnected | a chain of doors with cached rooms, about one in two seconds (estimate) |
| Speed of a move | 12,000 units a second, 25,000 up or down | a step back. Mark for three in 10 s | Icarian Flight, 8,000 (measured 2026-10-20) |
| Attributes and skills | 15 at once, then one in 2 s | nothing: the rest follows | the Bittercup, +20 (known to the server, finding 192) |
| Reputation | 10 in 10 s | nothing: the rest follows. Mark past it | the end of the main quest, exactly 10 |
| Level | one in 10 s | nothing: it is said again. Mark | two rests in a row with 20 increases in store |
| Effects on oneself | 8 a second, 128 at once; strength 4,000 in 10 s | the effect on the body that fights. Mark | three scrolls of Icarian Flight, 3,000 |
| Hits, casts and spell hits | 8 a second, 20 at once; 64 targets of one cast count once | the blow. No mark | 22 people in the arena of Rotheran, the fullest room |
| Disposition changed by a script | 20 a minute | the change | ten vampires of Ashmelech, once each |

### 2. What only marks or counts

| Mark | Limit | The closest honest scene |
|---|---|---|
| `unowned_drop` | placing what one does not hold | **over it until finding 1761**: the light rings of four Bloodmoon quests; with friends one mark for each |
| `quest_event_rate` | a script's memory 20 a second, 200 at once; doors by script 4, talks 2 a second (over it the message is lost) | Old Mournhold, Forgotten Sewer with the water up: 54 values change every second on nine crates, 14 more on the mines. The page sends 20 a second, 30 at once: never over it (played: 20 a second for 75 s, one player and four: no mark). Everything else that page has to say waits up to about 3 s behind them (read, not played) |
| `far_travel` | 6 a minute | silt striders and a Recall, outdoors to outdoors only: about 4 (estimate) |
| `new_account_sales` | 50,000 gold of sales in the first day | selling to Creeper through a dozen rests; a note, nothing is refused |
| `barter_over_value`, `merchant_gold_delta`, unpaid fee | a price no haggle without magic gives; a fee the pack never paid | a strongly fortified Mercantile |
| `object_reach`, `ref_cell`, `actor_ref`, `not_owner` | reach | `reachCheck` observes; finding 1860 |
| `faction_*`, item states, cures, `trade_short`, `death_unconfirmed`, `doc_size` | see the table above | nothing counted closer than the findings named there |

### 3. What ends a connection

| Reason | Limit | The closest honest scene |
|---|---|---|
| Messages (`msgsPerSec`) | 60 a second, 300 at once, and then for 3 s. Moves are left out, not counted | the page holds itself to 20 a second for what it must not lose, 20 for what scripts did, 10 for spell hits, 4 for shots. All of them full at once come to 54 |
| Bytes (`bytesPerSec`) | 65,536 a second, 262,144 at once | a pack of 500 stacks, told twice a second while things are used up: 100 KB. The page spaces them since finding 2671; for an older page `131072` and `524288` are enough for 600 stacks |
| Reads too slowly (`BACKLOG`) | the outgoing buffer is full | a crowd makes more to read: only a running game can show it. Not looked at here |
| Unreadable message, or an error of the server on one message | the first one | none known. A connection comes back by itself |
| Same address | 8 connections; 5 sign-ins by password a minute, tickets apart | more than eight people in one household or café: the ninth is refused |
| Idle (`afkKickMin`) | off by default; `30` minutes from the Christmas opening on (decided 2026-12-23) | somebody who leaves the game open and does nothing for half an hour. They sign in again and take their place in line if the world is full |

## When a limit bites (2026-12-23)

One line for each limit that a full world can reach. "Log" is the event's name in the world's log; `deploy/ops/night-watch.sh` counts most of them once a
minute ("limits: 2 phase.fork_capped, 1 RATE"). How near a full night comes is counted or read from the code, not played, unless it says so.

| Log | Limit, and how near | What it means for the one too many | Do |
|---|---|---|---|
| `sim.busy_refused` (once a minute), `sim.valve_waits` (**name, place**), `sim.valve_in` (how long) | 72 simulated cells, or speed under 0.9. **Reached on any full evening:** a player alone outdoors is 9 cells, so eight lonely places fill it | whoever comes back to a character where nobody stands waits before the world, "The world is busy right now", and dials again every 4 to 8 s. Nothing is lost. Who goes where somebody stands, a new character, staff, and for fifteen minutes after a restart whoever was inside before it (`sim.valve_back`, finding 2155): always in. People inside are never sent away, so it can last for hours (finding 2152) | `live` shows who waits, where and how long. Speed 0.95 or more: `live admitCells 100`. To end long waits at any speed: `live admitMaxWaitMin 15` (then one every 30 s comes in). Both until the next restart. `live admitCells 72`, `live admitMaxWaitMin 0` undo it. With several simulators (`[simPeer.cluster]`, not used here) `admitCells` changes only who is let in, not how places are shared out |
| `world.minute` (`waiting`) | `maxPlayers`: 128 (maintainer, 2026-12-24) | a number in line, let in by themselves in the order they came; a dropped player's place is kept for two minutes, after a restart for fifteen (finding 2780: a full world then lets nobody new in for so long, unless somebody signs out) | nothing, or `live maxPlayers <n>` |
| `sim.joins_held` | only with `holdJoinsSimReal` or `holdJoinsLoopMs` on | newcomers get a number in line | nothing: it opens by itself |
| `phase.capped` | 24 private worlds in a cell (12 for "somebody is dead for me", 18 for "my quest person stands here", 24 for fights and escorts). Seyda Neen with 256 people there and 40 of 100 killers: 9 wait; 100 people: 1. Balmora: nobody | their screen does not change. Somebody dead for them can be bumped into; a quest **enemy** only for them stands still. Ends when somebody leaves or logs out (about a second) | `phases` shows who waits. Ask them to wait or come back later. Not while they are in a fight |
| `phase.capped` with `regionPhases` near 240 | 240 private worlds in all (160 / 200 / 240 by the same three kinds). Counted: 256 people spread over the world hold 21 on a first evening, 42 with long stories | the same | the same |
| `phase.fork_capped` (`cell_full`, `budget`) | 16 private copies of people in a cell, fights and quest people together. Counted at most: 14 in Raven Rock if all 256 stand there with long stories; 2 to 5 on a first evening | the first blow on a townsperson does nothing, "Too many stories are unfolding here; try again shortly." The person is untouched, nothing is on their record | nothing: free as soon as one of the sixteen fights is over |
| `phase.escort_capped` | the same 24 and 16 | "come with me" does not start, or waits; tried again by itself when a place is free | nothing |
| `phase.variant_refused`, `relocated` | the same 16 | a quest person moved for them alone stands still and does not answer until a place is free (finding 2154) | ask them to wait, or to come back when it is emptier |
| `phase.facts_full` | 2048 cells a character; 256 and more things in a cell. The whole game fills 1,050 | **a quest step is lost** | must not happen. Note the name and the line, call the **MAINTAINER** |
| `world.cell_map_full`, `memberVars` | 2000 script values in a place. The fullest place of the game has 336 of its own; the rest are creatures | the next new value there is not kept: after a restart of the simulator that script begins from its start. Creatures that are gone make room by themselves (`world.cell_vars_swept`, finding 2153) | note the place. If a quest there stops: `quest <name>` |
| `world.cell_vars_trimmed`, `world.cell_state_trimmed` | the same 2000; 60,000 parts in what is sent of a place | what does not fit is missing for whoever enters: loose things first | note the place; cleaning it up helps |
| `quest.char_member_vars_full`, `quest.script_vars_full` | 4000 script values and 64 running scripts of one character. The whole game has 4,279 and 58, if every single one were set | the next new value of theirs is not kept over a login | note the name; call the **MAINTAINER** |
| `world.litter_expired` | 100 dropped things an account and 500 in all in a cell. 100 people in one place: five things each | **one dropped thing goes**, first from whoever has the most there: the cheapest of theirs, the oldest of those (finding 2361). The owner is told if it was theirs by their own drop; outdoors only: in a room nothing goes, and the hundred-and-first is refused and stays in the pack (`world.room_full_for`, finding 2676) | tell people to use a chest or their own house. `restoreitem` if it was a quest thing |
| `world.room_filling` (`things`, `people`, `most`: the three accounts with the most there), `world.room_full_for` (who was refused) | a room takes 100 things of one account by hand and 1,200 in all; the first line comes at 900 and at every further hundred, once each until the room is under 900 again or the server starts anew. **Never a stronghold, the estate or the Skaal house:** they have no such limit, so a room named here is nobody's own | at 100 of their own, or 1,200 in all, the drop stays in the pack. Nothing that lies there goes | see "A room is filling up" below |
| `world.cell_record_large` | said once a run for a place whose record is over 1,000,000 characters. 2000 things are some 600,000 | nothing yet. The record is read and written whole, so a much larger one slows the server for everybody | note the place and the number of `things`; with `[rules] homeThingsApart` on it is the homes that can get there |
| `world.cell_full`, `object.place_rate` | 2000 things in a cell (with `[rules] homeThingsApart`, in a home: 2000 in each owner's, and 2000 of each account); 120 drops a minute a player | the drop is refused and stays in the pack, with a line that says why | nothing |
| `world.container_full` | 512 different things in one chest or at one merchant | the thing stays in the pack; a sale is not paid. Merchants throw out what players sold after one to two game days | another merchant |
| `object.actor_spawn_refused` | 10 creatures a script places in a minute, a player | the enemy or helper does not come | come back to the place; else note the quest |
| `world.script_order_dropped`, `rate` | see the table above | an actor does not do what a script says | note script and name |
| `quest.dropped`, `rate` | 20 script values a second, 200 at once; 4 door scripts, 2 talks a second | that one is lost; our page stays under it | the same name again and again: a modified page, look at the account |
| `conn.disconnect`, `RATE` (`conn.byte_budget_exceeded`, `conn.cell_load_flood`) | 60 messages a second for 3 s; 64 KB a second, 256 KB at once; 30 refused rooms in a minute | thrown out with "The game sent too much at once"; reload brings them back where they were | one name now and then: nothing. Many names in one minute: the server stood still, look at the speed |
| `net.pose_count` (`used`: 1/16 to 16/16, `upDays`; a warning from 8/16 on) | the number on the pose frames has 32 bits, and every restart begins it afresh. About 100 a second for each player online | with a page or simulator built before finding 2673, **nobody moves any more on any page** once it has come round, until each connects anew | see "Restart in time" below |
| `conn.disconnect`, `BACKLOG` | 1 MB waiting for one player | their line or tab is too slow; comes back by itself | nothing |
| `conn.ip_cap_refused` | 8 connections from one address | the ninth person of a household waits and is let in when one leaves | `[limits] maxConnsPerIp`, needs a restart |
| `conn.auth_failed`, `RATE` | 5 sign-ins with a password a minute from one address; with Google or Discord 60 | "wait" and try again | nothing |
| `auth.invite_locked` | 20 invite codes an hour for the whole server, right ones too (only with `requireInvite`) | cannot make an account until the hour moves on | open sign-up, or let them wait |
| `chat.rate_limited` | 5 lines a second, 20 at once | told so; the line is not sent | nothing |
| `conn.move_refused` | 12,000 units a second | a step back | the same name all the time: look at the account |
| `records.dropped` | 1,000 self-made things an account, 50,000 in all; unused ones make room | the new potion or enchantment is refused | note the name |

**A room is filling up** (`world.room_filling`, finding 2676). In this order:

1. Ask the accounts in `most` to clear up, and say it in the chat of that room. Nobody has more than a hundred there by hand, so it takes several. There is time from 900 to 1,200.
2. Pick things up by hand. In such a room anybody may, staff too; give it back to its owner, or put it into a chest there.
3. Reset a cell (dashboard, owner) is the last way, for a public room only, with nobody in it and its people told beforehand. It takes **everything** that lies about there, whoever
   it belongs to (chests keep what players put into them), and nothing gives it back but a restored backup; the dead and moved of that room stand as at the beginning. **Never for a stronghold, the estate or the Skaal house:** the
   button does not ask whose it is, and there it takes a player's whole home apart.

There is no command yet that clears only what is worth nothing, or only one account's things.

**Restart in time** (finding 2673; until every page and the simulator have it). Restart the world at the latest after **250 days divided by the players online on average, day and night**: 8 days at 30, 2 days at 128, 25 days at 10. That is half of what the count holds.
To see it: `docker ps` ("Up ... days"; the world is never older than its container), and `docker logs opentes3-mp 2>&1 | grep net.pose_count | tail -1` once the server has the line. Every deploy counts as a restart.

Trades have no limit a crowd shares: 12 different things in one trade, three people who ask the same person at once, the fourth is told so.

## Metrics to save at the end (`GET /metrics`, bearer `[metrics] token`; or `GET /admin/api/metrics`)

| Metric | Trouble when |
|---|---|
| `omwmp_world_simulated` / `omwmp_world_unsimulated_seconds` / `omwmp_region_unsimulated_seconds` | simulated 0 for more than 120 s (joins refused), any outage over 10 min |
| `omwmp_simpeer_crashed_total`, `omwmp_simpeer_disabled` | more than 1 crash in the session; disabled = 1 |
| `omwmp_peer_frame_interval_ms` (p99), `omwmp_peer_sim_real_ratio` | p99 > 100 ms (peer behind; its pace is 50 ms, OT3-587); ratio well under 1 |
| `omwmp_item_increase_total{result="unexplained"}` vs `explained` | a steady stream from ONE character (`/admin/api/itemsources`); a sprinkle across everyone is missing coverage |
| `omwmp_item_redeclared_total{mode,basis}` (OT3-513) | any count: a cheat's redeclare (`basis="none"`, log `item.redeclared` names the character) or, with another basis, an honest source the server cannot see -- the data for moving `[economy] redeclareCheck` to enforce |
| `omwmp_phase_captures_total{result="unattributed"}` vs `captured` | unattributed growing with quest activity: effects landing in the shared world (incident 3) |
| `omwmp_quest_effect_checks_total{result=~"unexpected_.*"}` | any steady growth: clients claiming stages the tables do not allow |
| `omwmp_phase_cells_over_alert`, `omwmp_phase_capped_total`, `omwmp_phase_max_per_cell` | over_alert > 0; capped growing (players refused their own world). Staff: `/phases` lists who is capped right now; logs `phase.capped`, `phase.cell_over_alert`, `phase.fork_capped` (OT3-400) |
| `omwmp_phase_fork_capped_total{why}` | growing: players' blows on town NPCs withheld ("too many stories unfolding here"); `why` says budget vs variant cap |
| `omwmp_phase_forks_total{result}` | `staff_end` > 0 or `stale` growing: forks not ending by themselves |
| `omwmp_disconnects_total`, `omwmp_pong_timeout_drops_total` | a jump that matches a peer restart or lag |
| `omwmp_backpressure_dropped_total`, `omwmp_lossy_coalesced_total`, `omwmp_outbound_buffered_bytes` | drops (really lost poses) or coalesced (superseded poses) growing: a client or the box cannot keep up |
| `omwmp_persist_flush_failed_total` | anything > 0: characters are not being saved |
| `omwmp_event_loop_delay_max_seconds` | > 0.1 s again and again |
| Blows, talk and doors answered seconds late while the line above is small | messages wait to be (un)compressed, ten at a time for the whole server (finding 1950; bots, from about 200 players on, never seen live). `[limits] compressMessages = false` and a restart of the server: nothing is compressed any more, to or from players; each player gets 1 to 2 % more bytes. The maintainer has decided on off for the Christmas release (docs/RELEASE-2026-12-25.md), so look first whether the line is in the live file |

## While saves fail (finding 2834)

What cannot be written is kept in the server's memory, also of those who have left, and is written by itself once it works again (every 45 s).
**Only a server that stops loses it,** and then all of it. So, in this order:

1. **Broadcast:** "Please stay in the game and do nothing important for some minutes. We are looking after the server." Whoever leaves cannot come back
   until saving works again (finding 2835; from January's update on they can), and an open page is a second copy of the quest steps and rewards the server has not saved.
2. **No newcomers:** `live maxPlayers <those here now>`. Nobody inside is sent away. (On a full disk new sign-ins fail by themselves.)
3. **Read why, and make room:** RELEASE-2026-12-25, section 5.7, "Failed saves" and "Make room". A reason other than "disk is full": call the maintainer first.
4. Two minutes without a new failure: `live maxPlayers 128`, and a broadcast that all is well.

**Never a restart, a deploy or a rollback, and no maintenance mode.** (From January's update on, the restart command and the dashboard's button refuse it
and say how many characters it would lose; `docker stop` and a deploy do not ask. The number can be up to 50 seconds behind, for a failure is
known only once a write was tried: look at the log too, and give a restart a countdown of a minute or more, which asks again at its end.) Maintenance by itself loses nothing, but it closes the pages that hold the
second copy, and a restart must not follow it. Leave the databases alone: a second program on them can be the reason why nothing is saved.

## Did a start stand still? (finding 1393)

The page watches its own start (`play/index.html` BOOTWATCH; log event `client.log`, metric
`opentes3_client_boot_stuck_total{stage,act}`):

`[boot] worker replaced why=error try=1 at=1s workers=7/8 failed=0 replaced=1`
`[boot] stuck stage=workers act=again secs=45 workers=7/8 failed=1 replaced=3 at=60s deps=2 waiting=loading-workers,ld-paint online=1 cores=8 memGb=8`

- `replaced`: one engine worker did not come up and was made again; the player noticed nothing.
- `again`: nothing moved any more and the page started again by itself, once in ten minutes. `button`: the second time, the
  player got the panel.
- `stage`: `workers`, `files`, `compile` or `download`; `waiting` names the start conditions still open.
- `button` growing: people cannot get in. Look at `stage` first. `?bootwatch=0` switches the watch off for one page.

## Was the tab closed, or killed? (finding 1211)

A page says once, at its next start, how each of its runs ended, online and in single player
(`play/index.html` LASTRUN; log event `client.log`, metric `omwmp_client_last_runs_total{end,doing,hidden}`):

`[boot] last run end=killed doing=world hidden=0 ran=1840s ago=12s blockMs=3494 fps=41 usedMb=640 jsMb=455 gpuMb=930 renderer=webgpu tier=high online=1 crossings=22 cell=... engine=... tab=same`

| `end` | what happened |
|---|---|
| `exit` | Exit in the game's menu |
| `gpu` | the page reloaded itself after losing the graphics card |
| `page` | another reload or way out of the page's own: an update, a renderer change, a retry, the button of an error panel |
| `player` | the tab was closed, reloaded or sent elsewhere by the player |
| `discarded` | the browser put a hidden tab out of memory (Chrome and Edge say so) |
| `killed` | the page never got to say anything: out of memory, "page unresponsive" and closed, a crash of the browser or the graphics driver, or the computer switched off. `hidden=1`: mostly a phone or a sleeping tab |

- `doing`: `start` (before the first frame), `loading` (the loading screen is up), `menu` (no cell entered yet), `crossing` (within 10 s
  after a cell change), `world`, `stopped` (an error panel was up).
- `blockMs`: the longest time the page stood still in its last 5 to 10 s. The numbers are at most 5 s old when the page ends; a
  stand-still the page never came out of is not in them.
- **Hung or sudden?** Online, take the `conn.close` of the same place at the time `now - ago`: `silentMs` over about 5000 means the page had
  stopped before it went (unresponsive), a few ms means it went from full speed (memory, a crash).
- Chrome and Edge also say why themselves (finding 1212), within a minute or so, also when the player never comes back:
  `[crash] reason=oom hidden=0 ago=66s browser=Chrome/159`, metric `omwmp_client_crash_reports_total{reason,hidden}`. `oom`: the tab ran out of
  memory; `unresponsive`: it hung and was closed; `crash`: anything else. No memory figures: those are in the `last run` line.
- **What the next start does with it (OT3-3641):** after a `killed` run with the game or its loading screen up, or one that was refused memory, it keeps
  fewer game files in memory and begins with a smaller engine memory: 384 MB and 1.5 GB become 192 and 1 GB, after a second time 96 and 512.
  The picture stays. The `[tier]` line then ends with `killstep=1` or `2`, and the telemetry's `fx=` names `killstep`. Back up one step after three
  runs of 20 minutes' play that ended well, or after a week; longer after every further kill. `?killstep=0`, or `[fx] off = ["killstep"]`, turns it off.
  While the loading screen is up the cache has room for the content files whatever the step (up to 192 MB), so a tab killed while loading is
  helped by the engine memory alone. At 96 MB a file is read in parts of 512 KB, as on a computer with 4 GB.
- Not told by the `last run` line: a player who never comes back, private windows, a browser whose storage was cleared, `?clientlog=0`.

## A page that stands still (finding 1765)

`[freeze] warn: nothing drawn for 15 s page=held read=12s retries=1 frames=8123 cells=22 online=1 renderer=webgpu tier=low engine=...`,
once in a page's life, posted by its file worker while the page itself does nothing (log event `client.log`, same `session` as the page's
other lines).

- `page=held`: the page's main thread is stuck. `page=alive`: it runs, but no frame is finished.
- `read`: how long it has waited for a piece of a game file, 0 when it waits for none. `retries`: failed requests since the start.
- `cells=0`: still in the menu. `frames`: how many were drawn before.
- The page came back if the same session writes more lines; the next `[telemetry]` has the length in `long=`.

## Which file did the game stand still for? (finding 1769)

Every `[telemetry]` line (online, each 5 s) names the times in its window that the game stood still for a file for 0.3 s or more in one frame:

`stops=2/1830:place74,1240,3,0,net,textures/tx_rock.dds;cell2,590,11,1,dev,sound/cr/rat/moan.wav`

- `2/1830`: two stops, 1,830 ms together. Then the three longest, each as moment and seconds, ms, reads, asked for early, where from, file.
- Moment: `start` = the first two minutes after the loading screen; `cell` = up to 10 s after a cell load began; `place` = later than that.
- Asked for early: `1` = the page had named the piece before (it was on its way, or already put out of memory again), `0` = nobody had named it.
- `net` = the read had to ask the line; `dev` = the piece was on the device, so the disk or the file worker was slow, not the line.
- File: the longest read of the stop, by its place in the game's own data. An archive's own name: its directory had not been read yet.
  `own`: a file of the player's own disk, never named. A stop with many short reads names only one of them.

A page that is left writes `[sfs] last stops=...` for its last window, and these sums (single player too):
`[sfs] waits part=start n=41 s=63.2 archive=33/52.1 content=0/0.0 sound=2/0.4 video=0/0.0 other=6/10.7 net=30/60.1`

- `part=start`: up to the first picture; `screen`: from there until the loading screen goes; `play`: all after it. `left=1`: the player left
  before the loading screen went. Each kind is reads/seconds. `net` is the share that asked the line, not a kind of its own.
- Metrics: `opentes3_client_file_stop_seconds{when,file,asked,from}` (kinds of file only, at most three stops a window) and
  `opentes3_client_file_wait_seconds_total{part,kind}`.

The server keeps 2,000 characters of a line, and the `[telemetry]` line of a bad window has about 3,000 (OT3-3534). What is needed of every window stands
first (the marks, cell, census, card, people), then what explains a bad one (`crossN=` to `still=`), then `stops=` and `sfsWaited=`. The looks (`fx=`, `fam=`)
come after them and may be cut short: read them in a shorter line of the same session. `npcPath`, `puppetDrift`, `wsRx` and `raw` are missing from such lines.

`sfsWaited=` on the same line has every wait of the window, however short, by kind of file (OT3-2210): `sfsWaited=voice:3/410,mesh:12/340,net:4/600`
is reads/ms. What lies in an archive counts as what it is (`archive` itself: its directory had not been read yet); `net` is the share that asked the
line, not a kind of its own. No names. Use it for a ranking: `[sfs] slow read` ends after 30 lines a page. The sum can be a little below `sfsStallMs`:
a question the file worker did not answer is only in that one. All players' seconds by kind, from a log on standard input:

```
grep -o ' sfsWaited=[^ "]*' | sed 's/^[^=]*=//' | tr ',' '\n' | awk -F'[:/]' '{n[$1]+=$2; ms[$1]+=$3} END{for(k in n) printf "%8.1f s %7d x %s\n",ms[k]/1000,n[k],k}' | sort -rn
```

The files that cost players the most, from a log on standard input (seconds, stops, moment, asked early, net or dev, file):

```
grep -o ' stops=[^ "]*' | sed 's/^[^:]*://' | tr ';' '\n' | awk -F, '{w=$1; sub(/[0-9]+$/,"",w); k=w" asked="$4" "$5" "$6; n[k]++; ms[k]+=$2}
  END{for(k in n) printf "%7.1f s %4d x %s\n",ms[k]/1000,n[k],k}' | sort -rn | head -40
```

## What was a stop of a second or more? (finding 1980)

A `[telemetry]` line whose 5 s window holds a gap of 1 s or more between two pictures has, for the longest one:

`still=4800/eng:12,timer:4700,worker:260,ui=none>Interface,focus=1>0,in=Escape:180,by=event-listener:guard:4650,pause:4600`

- `eng`: the longest frame of the engine in it, ms. Near the length of the stop: it was the engine, and `long=` and `stops=` say which part.
- `timer`: how long the page's own 100 ms timer stood inside the stop. Near the length: the page was held. About 100: the page was free and the
  browser drew nothing (a covered or dragged window, a busy graphics card). **Builds without OT3-3713 (the Christmas release too) can give a small
  number for a page that was held:** the stop is told one line late and the timer's stand is lost, and the file worker's with it. There a large
  `timer` or `worker` is true, a small one says nothing; go by `eng`. The same builds may count the engine's start as a stop of 3 to 6 s in the first
  line of a session (`ui=none>`, `eng` far below the length); the `[boot]` line has it, `runtimeInit` to `firstFrame`.
- `worker`: how long the clock of the file worker stood in the window. About 250: only the page was held. Near the length: the computer slept or was
  starved, or the whole browser stood. A large `worker` is proof, a small one is not, in new builds either: its clock beats every 250 ms, and a line
  written right after the stop can come before the worker has told its own.
- `ui`, `focus`: the game's open window and whether the page had the focus, before the stop and when the line was written.
- `in`: the last input before it and how many ms earlier. Only Escape, Tab, Enter, Space and the F keys by name, else `key` or `mouse`.
- `by`: Chromium's own word for it, kind, function and ms; `extension` for a browser extension, `browser` when no script ran. `pause`: ms in a
  dialog of the browser or a blocking request. Firefox has none of this.

`gpuWait=7`: the longest wait for one frame of the graphics card in the window, in whole seconds from 2 on. At 20 the page takes the card for hung (finding
1319), at 60 while shaders are being made. The longest honest one decides whether 20 can be lowered.

## Why is anybody on WebGL2? (finding 1397)

Every page start and every step down from WebGPU writes one line: log event `client.log`, metric
`omwmp_client_renderer_total{what,to,why}`; `deploy/mp-health.py` prints the table with the browser family (`fam`).

- `[renderer] boot to=webgl2 why=no-adapter fam=firefox`: what a page started on. `to="webgpu"` is the rest of the players.
- `[renderer] step to=webgpu why=gpu-stuck fam=chrome-desktop`: a fault while playing. `to`: `webgpu` started anew, `lighter`
  in place, `webgl2` for this visit, `panel` the page waits for the player (four reloads in ten minutes).

| `why` at a start on WebGL2 | what it means |
|---|---|
| `setting`, `url` | the player's own choice |
| `default`, `disabled-by-server` | the server does not offer WebGPU to this browser, or has it switched off |
| `no-navigator-gpu` | the browser has no WebGPU |
| `no-adapter`, `no-device`, `request-*`, `missing-*`, `software-adapter` | the browser has it, this card or driver does not |
| `failed-this-tab:<fault>` | the fault came again within 30 minutes, for a lost device after a start with lighter graphics too; WebGPU again at a page load 30 minutes later |
| `failed-this-browser:<fault>` | remembered for 14 days or until the next engine version |

A page counts at every start. The faults and their order: `docs/sp-with-friends/1311-one-refused-pipeline-was-webgl2.md`.

## `/admin` two-factor (OT3-638)

`/admin` answers from the internet behind the owner sign-in (DECISIONS-V2, OT3-535 decision 1), so
each owner and moderator adds an authenticator app (TOTP: RFC 6238, SHA-1, six digits, 30 s).
`<PEER>` and `<DATA_DIR>` as in the next section. Marks: **T** = `server/test/admin-totp.test.ts`;
**N** = the command line as written was not run by the author (it needs the container).

**Turn it on (each owner and moderator, once).**

1. Sign in at `/admin`, **My security**, **Set up two-factor**. Scan the QR code, or type the
   key, or paste the `otpauth://` address into the app. The key is shown this once. **T**
2. Type the app's current code and **Confirm**. Nothing is switched on before a code matched. **T**
3. Save the eight recovery codes the page then shows (a password manager, or paper). Each signs
   in once in place of the six-digit code. They are shown this once; the server keeps hashes. **T**
4. When every owner and moderator has done 1-3: set `[admin] requireTotp = true` in
   `<DATA_DIR>/config.toml` and restart the container (a restart of the live site needs the
   maintainer's go-ahead). The boot line `config.profile_check` lists `admin.totp` under
   `warnings` while an owner still has no authenticator. **T** for the rule.

**What it does.**

| | `requireTotp = false` (default) | `requireTotp = true` |
|---|---|---|
| An account that enrolled | password + code (or a recovery code) | the same |
| An account that did not | password alone | **cannot sign in** |
| Single sign-on to `/admin` | a viewer's session only (H6) | none |
| "Turn it off" on My security | asks for the password | refused; "Set it up again" replaces it |

- A code works once: the time step of the last accepted code, and every earlier one, is refused
  ("That code was already used"). The server accepts one step (30 s) of clock drift either way. **T**
- Wrong codes are counted only after the password matched: **5 per account** and **10 per
  address** in 30 minutes, then `Too many wrong codes` (429) for that account or address, a
  correct code included. Recovery codes are behind the same count. The per-address sign-in
  budget (`[limits] loginPerMinPerIp`) still applies first. **T**
- Log events: `admin.totp_enrolled`, `admin.totp_disabled`, `admin.login_totp_failed`
  (`why: bad|replay`), `admin.login_totp_locked`, `admin.login_recovery_code` (`left: n`),
  `admin.login_totp_not_enrolled`. Five `admin.login_totp_failed` for one account mean somebody
  has that account's password: change it (Accounts page, or `--admin-reset` below).
- The secrets are in `<DATA_DIR>/admin-totp.json` (mode 0600, the server's user), not in
  `accounts.db`. No route returns them after enrolment, and `GET /admin/api/export` leaves the
  file out. The hourly backup archive and the deploy's data backup include it (both owner-only),
  so a restore keeps every enrolment. `requireTotp` is not on the Settings page: it changes in
  `config.toml` only.

**Lost phone.** Sign in with the password and a **recovery code**, then My security, **Set it up
again** (asks for the password; new key, new recovery codes, the old ones stop working).

**Lost phone and no recovery code** (needs a shell on the box, which is the proof of ownership):

| Step | Command | Check after | |
|---|---|---|---|
| 1 | Only if `requireTotp = true`: set it `false` in `<DATA_DIR>/config.toml` and restart the container. Otherwise the account has no second factor after step 2 and is refused. | Boot line `config.profile_check`. | **N** |
| 2 | One account: `docker exec -u app <PEER> node dist/server.mjs --shared /data --admin-totp-reset <account name>`. Every account at once: `sudo rm <DATA_DIR>/admin-totp.json`. Both work on the running server (the file is read at each sign-in). | Prints `two-factor cleared for "<name>". The password is unchanged.` Exit 1 = that account had none. | tool path **T**, line **N** |
| 3 | Sign in with the password alone, My security, **Set up two-factor**, save the new recovery codes. | The badge reads **on**. | **T** |
| 4 | If you changed it in step 1: `requireTotp = true` again, restart. | | **N** |

Password lost as well: `docker exec -u app <PEER> node dist/server.mjs --shared /data --admin-reset <account name>`
clears the password **and** the second factor and prints a temporary password (**N**). `-u app`
matters: a file written as root is unreadable to the server, and an unreadable
`admin-totp.json` refuses every enrolled sign-in (503, log `admin.totp_store_failed`) rather
than falling back to the password. The store hands a file it writes as root to the data dir's
owner, but keep the `-u`.

## Backups and restore (OT3-397)

`<PEER>` is the gateway+peer container, `<PEER_TAG>` its image, `<DATA_DIR>` the host directory
mounted at `/data`, `<REMOTE>` your off-box target (an rclone remote, for example). The tools
are in the image at `/app/tools`. Credentials for `<REMOTE>` live in your own rclone/aws
config, never in the repo.

Marks: **T** = `server/test/backuprestore.test.ts` and `backupsqlite.test.ts` run this tool on a
scratch data dir. **N** = the command line as written here was not run by the author (it needs
docker or the off-box target).

| When | Command | Check after | |
|---|---|---|---|
| Every hour (host cron, minute 7) | `docker exec <PEER> node tools/backup-sqlite.mjs --data /data --ship 'rclone copy {} <REMOTE>'` | Prints `backup ok: <n> dbs -> … , shipped`. Exit nonzero = no good backup this hour. The server keeps running: each database is copied with `VACUUM INTO` and integrity-checked; the other files are copied as they are. Archives land in `<DATA_DIR>/backups/` (newest 48 kept). | tool **T**, line **N** |
| One hour before the session, and once a day | `docker exec <PEER> node tools/backup-sqlite.mjs --verify-ship 'rclone lsf <REMOTE>' --max-age-hours 2` | `verify-ship ok: newest of <n> off-box archive(s) is from …`. Exit 1 = the newest archive off the box is older than 2 h, or none is listed, or the listing failed: fix the ship before testers arrive. It reads archive names only. | tool **T**, line **N** |
| Just before the session opens, and right after it ends | The hourly line, run by hand | Keep the second one with the session notes. | **N** |
| Once before 2026-11-16, then weekly | Fetch the newest archive back into an empty directory (`rclone copy <REMOTE>/<archive> <SCRATCH>/`), then `docker run --rm -v <SCRATCH>:/drill --entrypoint node <PEER_TAG> tools/restore-sqlite.mjs --archive /drill/<archive> --data /drill` | `archive ok: <n> dbs, <m> files`. No `--apply`: it unpacks, integrity-checks every database and restores nothing. `<n>` is the same as in that hour's `backup ok` line. A full boot on the archive, from a checkout (`npm ci` in `server/` once): `server/scripts/restore-drill.sh --from <archive>` prints `gateway layout: shared stores at the root, world(s): vvardenfell` and `restore-drill PASS`; it boots the world without game data or a sim peer (OT3-657). A boot with the peer, on a restored copy: `docker run --rm --network none --memory=4g --user <uid> -v <restored>:/data -v <Data Files>:/data/gamedata:ro -v <tables>:/tables:ro -e OMW_PHASE_TABLES=/tables <PEER_TAG>`, until `"event":"simpeer.ready"` (not `simpeer.ready_to_spawn`, which is written before the simulator is started). | tool **T**, line **N** |

Any time, from the dashboard: `GET /admin/api/export` (incident row 10) is a tar of the data dir
for the session notes. It is not shipped anywhere and not checked by the lines above.

The server also reports the age of the last good local backup as `omwmp_backup_age_seconds`
(alerts `BackupStale` / `BackupNeverRan` at 2 h, `deploy/monitoring/RUNBOOK.md`). That gauge
says nothing about the ship; `--verify-ship` does.

### Restore

Only the owner, and only after deciding that everything since the archive may be lost
(characters, items, chat). To undo one character, use `/restore` (incident row 2) instead.

1. Broadcast a warning (incident row 9), then stop the container: `docker compose stop` in the
   peer directory. **N**
2. Check the archive, changing nothing:
   `docker run --rm -v <DATA_DIR>:/data --entrypoint node <PEER_TAG> tools/restore-sqlite.mjs --archive /data/backups/<archive> --data /data` **N**
3. Restore: the same line plus `--apply`. It moves everything now in the data dir (databases
   with their `-wal`/`-shm` files) into `<DATA_DIR>/pre-restore-<time>/`, then moves the
   archive's files in. `gamedata/`, `backups/` and `backup-status.json` stay where they are.
   Prints `restore ok: … the previous data (<k> entries) is in /data/pre-restore-<time>`.
   Nothing is deleted. **T** for the tool, **N** for the docker line.
   With an image older than the Christmas release 2026 (the `:prev` image after a rollback too) the databases then belong to
   root and the server cannot open them (finding 1815): `sudo chown -R 1001:1001 <DATA_DIR>/*.db <DATA_DIR>/*.sqlite <DATA_DIR>/worlds <DATA_DIR>/logs`.
4. Start the container (`docker compose up -d`), sign in, check one known character. **N**
5. Wrong archive: stop again, move the restored files out of `<DATA_DIR>` and the contents of
   `pre-restore-<time>/` back, start. Delete `pre-restore-<time>/` by hand once the restored
   server has run a session; backups skip it. **N**

Do not untar an archive over a data dir that still has files in it: an old `-wal` file would
sit next to a restored database, and files made after the backup would stay.

A refused archive (`restore FAIL: …`, exit 1) leaves the data dir as it was. The tool refuses
an archive with a database that fails `integrity_check`, with no database, with a link in it,
or that does not unpack.

**Uptime from outside.** `deploy/monitoring/probes/` already probes `https://<PUBLIC_HOST>/` and
`/worlds` once a minute from a box outside the host (`deploy/monitoring/README.md` "Outside
probes"); `ProbeDown` pages after two failures. It needs that box set up once. **N**
