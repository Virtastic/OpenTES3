# Single player with friends: defect index (OT3-1063)

The living log of every defect found by the OT3-1063 standing agents: problems that multiplayer
or the browser cause in a game that Morrowind made for one player on a desktop.

Read [STANDING-INSTRUCTIONS.md](STANDING-INSTRUCTIONS.md) first.

Hashes up to 5f3ccd565 are on branch ot3-fan-sp1063c, rebased onto OpenTES3 40625670e on 2026-12-01; later ones up to
cf0b4af8a on ot3-fan-sp1063d (built on it; cherry-picked into OpenTES3 by d302fd67a); from ffa9d5179 on, on
ot3-fan-sp1063e (built on OpenTES3 d302fd67a); from 28dd573f7 on, on ot3-fan-sp1063f (built on it); from ece2369a6 on, on
ot3-fan-sp1063g (built on it); from b07924353 on, on ot3-fan-sp1063h (built on OpenTES3 542e57063); from a9a287e53 on, on ot3-fan-sp1063i (built on OpenTES3 0b1ef2a77); from e0a2ba654 on, on ot3-fan-sp1063j (built on it); from 5bf6bb279 on, on ot3-fan-sp1063k (built on it); from b35ea7186 on, on ot3-fan-sp1063l (built on it); from 3a38cfe12 on, on ot3-fan-sp1063m (built on it); from 4722b4181 on, on ot3-fan-sp1063n (built on it); from a86caa850 on, on ot3-fan-sp1063o (built on it); from 7c7af08b4 on, on ot3-fan-sp1063p (built on it); from 44e03bfb6 on, on ot3-fan-sp1063q (built on it); from ceca56834 on, on ot3-fan-sp1063r (built on it). Pass 20 rebased that line (044-049) onto OpenTES3 960783932 as ot3-fan-sp1063t, which re-made each commit: 7c7af08b4 = 6312e1e3b, 44e03bfb6 = 4efdce0e5, f6f26f82b = ecb0db16a, 4bdb5682d = b4eb2b501, f1923991a = 8d4ca1420, ceca56834 = 48cfb5e12, 92c3f9285 = 378c9f689, 97457de56 = b8f330d66 (the old hashes stay on ot3-fan-sp1063s); from b2340e435 on, on ot3-fan-sp1063t.

**2026-12-01: converted to tickets** (the maintainer's "convert now"). Every finding up to 010 is
its own Plane ticket, a child of OT3-1063, with the finding file's full content in its
description. The files are kept in [archive/](archive/), and the summaries the agents posted on
OT3-1063 before the conversion are in [archive/SESSION-LOG.md](archive/SESSION-LOG.md). From here
on, a new finding gets a new file here (`<nnn>-<slug>.md`, numbering on from 011), its line below,
and one "📎 <filename>" comment on OT3-1063, until the maintainer says to convert again.

## Converted findings

| # | Finding | Ticket | Severity | State |
|---|---|---|---|---|
| 001 | A werewolf who waits several hours dies from its hunger | OT3-1031 (already a ticket) | high | Awaiting Bake/Sweep (2d0ee0fe, engine) |
| 002 | "Come back tomorrow" ignores a character's rest (personalDayCounters was off) | OT3-1095 | high | Awaiting Bake/Sweep (bc7d4850, peer) |
| 003 | Waiting or resting cannot bring the night: time-of-day quest steps need real-time waits | OT3-1096 | high | Backlog, DECISION |
| 004 | A Recall ring or a scroll of Intervention that lands in the same cell is refused as a cheat | OT3-1097 | medium | Awaiting Bake/Sweep (03980e14, engine) |
| 005 | Telekinesis on a dropped or spawned item is refused as unreachable, and the player is flagged | OT3-1098 | medium | Awaiting Bake/Sweep (1d32c16c, peer) |
| 006 | Traps do nothing: a sprung trap's spell never reaches the body that fights | OT3-1099 | high | Awaiting Bake/Sweep (18db0853, peer) |
| 007 | The last scroll's bolt does no damage | OT3-1100 | medium | Awaiting Bake/Sweep (166c7293, peer) |
| 008 | The journal's Topics tab keeps only the last 2,000 responses across a relog | OT3-1101 | low | Backlog |
| 009 | A new account cannot sell to merchants or drop anything for its first 24 hours | OT3-1102 | high | Backlog, DECISION |
| 010 | Named NPCs' corpses drop nothing: Hopesfire and Muatra are lost | OT3-1103 | medium | Backlog, DECISION |

## The coordinator's live-log tickets of 2026-12-01 (children of OT3-1063)

| Ticket | Finding | Priority | State |
|---|---|---|---|
| OT3-1082 | Client creature drift, p90 95 u | high | Awaiting Bake/Sweep (6f48b119e: a creature copy moves at its gait's average, the kwama forager's leap; engine + peer). Proof on d302fd67: s171 PASS on a kwama forager, lag-tolerant p90 3 u (limit 64), but n=1 moving sample: one more pass wanted |
| OT3-1083 | A blow on a guard between his arrival and the arrest dialogue is a fresh assault (+40) and a fight | high | Awaiting Bake/Sweep (2c268a715, peer) |
| OT3-1084 | The respawn teleport is refused and retried on every death | medium | Awaiting Bake/Sweep (f0ac397e7, engine + peer) |
| OT3-1085 | The harness seams skill to 100, so a real character's hit chance is never tested | high | Awaiting Bake/Sweep (02abb6b2e: s1313 and the roll's inputs logged, engine + peer) |
| OT3-1086 | Combat outcomes are invisible in production logs: add counters | medium | Awaiting Bake/Sweep (2a9cbee9a: combat.summary per player per minute, peer) |
| OT3-1087 | Clients echo ObjectEnabled for peer spawns (object.not_owner noise) | low | Awaiting Bake/Sweep (already fixed by eacc43c4a, OT3-987, which was not in the 17eabffd build that logged it; live since 40625670) |
| OT3-1088 | A replayed Topics-tab entry left the speaker's escapes raw (%Faction, %Rank, ...) and logged "no implicit reference" | low | Awaiting Bake/Sweep (b0ad101e0, engine) |
| OT3-1089 | Arrival stalls of 2-5 s in Seyda Neen | high | Awaiting Bake/Sweep (a0e631e64, engine: levelled creatures named; the rest open on the ticket) |
| OT3-1090 | chargen_over Speed false positive (the birthsign's abilities), and the hp base_step at creation's edge | medium | Awaiting Bake/Sweep (a76576c97 on OpenTES3; the hp half e252a805e; peer) |
| OT3-1091 | fallingScript and lookoutScript parse warnings; a missing bone in first-person animation | low | Awaiting Bake/Sweep (436c29b05: vanilla-equivalent, logged at debug; the bones are the ?nomw demo's, peer) |

## New findings (since the conversion)

| # | Finding | Category | Severity | Status | File |
|---|---|---|---|---|---|
| 011 | After a relog, a quest journal entry's %Name names the player instead of the speaker | persistence, UI, quests | low | fixed, unbaked (30b4d73cf: engine + peer) | [011](011-journal-name-is-player-after-relog.md) |
| 012 | A friend's spell lands unseen on a third player's screen: no hit burst, explosion or shield glow | multiplayer visuals, magic | medium | fixed, unbaked (f5728f3ca: bolt contact, engine; 450b60157: relayed bursts and glows, engine + peer) | [012](012-friends-spells-land-unseen.md) |
| 013 | A friend who cast in another cell walks into view without it: solid, unlit, falling, unshielded | multiplayer visuals, magic, movement | medium | fixed, unbaked (cf0b4af8a: engine + peer) | [013](013-friend-cast-out-of-view-shows-nothing.md) |
| 014 | A follower just through a door is "streamed in another cell": talking to it or hitting it is refused | anti-cheat false positive, followers | low-medium | fixed, unbaked (ffa9d5179: peer) | [014](014-follower-through-door-refused.md) |
| 015 | A guard chasing one player arrests their friend: "You violated the law", then jail or resist | crime and witnesses, dialogue | high | fixed, live in release 3c (d8385e390 = fcc77ebee); s126 PASS on h68b76f61 after its scenario fix 1d2552e88 | [015](015-guard-arrests-the-bystander.md) |
| 016 | Every Propylon trip is counted as a door-link miss | anti-cheat false positive, travel | low (high if enforced) | fixed, unbaked (146c77acc: peer) | [016](016-propylon-counted-as-door-miss.md) |
| 017 | In s1300's frames a blurred wall covers the right third of the third-person view at the Seyda Neen spawn | camera, harness spawn, content collision | low (harness frames; vanilla behaviour) | investigated: the stone base of the house over Arrille's, beside the harness's ?start and respawn point, not a tree and not multiplayer; diagnostic c8160ad99 (engine rebake: the pose mirror gives the camera's position); proposal for s1300's owner | [017](017-camera-beside-the-stone-base.md) |
| 018 | A friend's stray blow on your companion is an assault: it fights them, forks, and can die for the whole party | combat, followers, crime | high | fixed, live in release 3c (14bac4e45 = 9b113f50f, plus the run's fix 1052f30ef: the peer read its party table as userdata); s1334 PASS with those peer scripts | [018](018-friend-hits-your-companion.md) |
| 019 | Goods confiscated in Seyda Neen can never be taken back; a picked evidence chest stays open for every later arrest | crime and jail, containers, persistence | medium | fixed, unbaked (ece2369a6: engine + peer). Jail with two players checked: a friend cannot loot the goods, the friend's clock and skills do not move, the release spot is right | [019](019-evidence-chest-out-of-reach.md) |
| 020 | An escort's copy just through a door is "streamed in another cell": talking to it or hitting it is refused | anti-cheat false positive, escorts and phases | low-medium | fixed, unbaked (93eb4d162: peer) | [020](020-escort-copy-through-door-refused.md) |
| 021 | One character's probe or sprung trap takes the trap away for everyone, for good | lockpicking and traps, per-character world | medium | fixed, unbaked (ebf057185: peer); applies decision OT3-420 (hand unlocks per character) to traps; `[economy] handUnlocksShared` keeps them shared | [021](021-trap-disarmed-for-everyone.md) |
| 022 | A friend's companion is a witness against you: it reports your assault or murder and turns on you | crime and witnesses, followers, parties | medium | fixed: peer side live in release 3c (b07924353 = 0937d2ea3); the client theft and pickpocket half unbaked (1cada8bc1: engine) | [022](022-friends-companion-reports-you.md) |
| 023 | A new account's sale to a merchant is refused with "That cannot be moved directly.": a live player retried five times | economy, new accounts, messages | medium | fixed, unbaked (ed4ba8f96: engine + page); the rule itself is OT3-1102 (DECISION) | [023](023-new-account-sale-refused-unexplained.md) |
| 024 | Every relog of a custom-class character is logged as an appearance tamper (live, each join) | anti-cheat false positive, persistence | low | fixed, unbaked (78c2aeb7d: peer) | [024](024-custom-class-tamper-on-relog.md) |
| 025 | Recall and Intervention carry your followers and escorts with you (vanilla leaves them): an escort can be teleported to its goal | followers, magic, vanilla rules | low-medium | OPEN, DECISION (proposed fix in the file) | [025](025-followers-carried-by-recall.md) |
| 026 | Edge anti-aliasing never runs: every live client fails to parse edgeaa.omwfx at line 1 ("unexpected token </>": the fx lexer knew no comment outside a shader body) | graphics, live log | medium | fixed, unbaked (e0a2ba654: engine) | [026](026-edge-aa-never-runs.md) |
| 027 | Tarhiel ("agronian guy") is put back on his platform in the sky after his scripted fall, and falls a second time (place-heal judged a body still falling or just landed) | sim peer, vanilla scripted events, live log | medium | fixed, unbaked (5bf6bb279: engine) | [027](027-tarhiel-put-back-in-the-sky.md) |
| 028 | A tab in the background is shown running on the spot after a reconnect: the new session never hears it is hidden | sessions, multiplayer visuals, browser, live log | low-medium | fixed, unbaked (83346416c: engine) | [028](028-hidden-tab-unknown-after-redial.md) |
| 029 | A client's engine errors were logged at info: the broken anti-aliasing (026) reached no warn/error scan | observability, live log | medium (operations) | fixed, unbaked (cb7dfc804: peer) | [029](029-engine-errors-logged-at-info.md) |
| 030 | A sale refused whole leaves a coin and a -1 purse op, refused and noted as a merchant_gold_refused anomaly against the honest player | economy, anti-cheat false positive, new accounts | low-medium | fixed, unbaked (6d9126dd7: engine); s1336 plays it | [030](030-refused-sale-leaves-a-coin.md) |
| 031 | Every recurring line of the release 3c live log, classified: findings, fixes (4d9bba675: the peer's per-second equip-push line) and documented harmless lines | live log read | n/a | done (pass 11) | [031](031-live-log-read-release-3c.md) |
| 032 | A dropped session left no reason: the server logged only its own closes (7 of 10 live leaves unexplained), and the client lost the close code behind the error callback | observability, sessions, live log | medium (operations) | fixed, unbaked (b35ea7186: peer + engine) | [032](032-every-close-says-how.md) |
| 033 | A spellmaking or enchanting purchase with a friend was never played: no bot verb filled and bought those windows | harness gap, services, economy | low (coverage) | closed, unbaked (3b69f462c: engine TEST_HOOKS; 3f75bc4df: s1335's purchase legs, unrun) | [033](033-spellmaking-enchanting-purchase-unplayed.md) |
| 034 | The release 4 live log, read: one new recurring client line (the ?nomw demo's missing intro video), made a known quirk | live log read | n/a | done (pass 12; ee0c87f4e: peer); re-read in pass 13: nothing new, two boot lines classified; pass 15: nothing new (old tabs reload, network drops, a phone refused) | [034](034-live-log-read-release-4.md) |
| 035 | The page took O for Social whatever the player bound: an action rebound to O never fired | browser input, key bindings | medium | fixed, unbaked (3a38cfe12: engine) | [035](035-social-key-ignores-rebinding.md) |
| 036 | A friend's kill of a lair vampire moved the watching vampire's clan-war count (VampKills): the character-global branch skipped the bystander check | per-character world, kill effects, vampirism | low-medium | fixed, unbaked (c8614072c: peer) | [036](036-friends-kill-moves-vampkills.md) |
| 037 | One character's Heart (or anyone's Dagoth Ur kill) killed Akulakhan's dreamer workers for everyone (the peer ran dreamerWorkerScript) | sim peer, endgame | low | fixed, unbaked (f28b1f69f: peer; a live config that lists peerClientScripts needs the new name) | [037](037-dreamer-workers-die-for-everyone.md) |
| 038 | A party member following the leader's strider paid for the leader's companions too | economy, parties, travel | medium | fixed, unbaked (6dd7ae4b5: engine) | [038](038-party-travel-fare-counts-leaders-followers.md) |
| 039 | A second level-up seconds after the first was refused (level_rate), and a third quarantined the account (level_jump) | progression, anti-cheat false positive | high | fixed, unbaked (d02b98770: peer) | [039](039-quick-second-levelup-refused.md) |
| 040 | Closing the tab just after a barter offer or after paying a trainer leaves the trade half-recorded | persistence, economy, browser | low-medium | fixed, unbaked (fees e89eaa52f: engine; barter 4722b4181: peer) | [040](040-tab-closed-mid-barter-or-after-training.md) |
| 041 | A long-time crafter's new potion, enchantment or spell was refused at the per-account record quota (dead records counted) and lost at relog | anti-cheat false positive, crafting, persistence | medium | fixed, unbaked (c50e49da0: peer) | [041](041-crafter-record-quota-never-frees.md) |
| 042 | Bouncing through one door could trip the 8-loads-per-10-s cap, and the refused door left the client in the wrong room (server and peer in the old one) | anti-cheat false positive, doors, sessions | medium | fixed, unbaked (a86caa850: peer) | [042](042-door-bouncing-trips-cell-load-cap.md) |
| 043 | A reputation rise of more than 10 refused the whole level message (level, skill-increase count), and in one message kept refusing it until relog | anti-cheat false positive, progression, persistence | medium | fixed, unbaked (0062ca5de: peer) | [043](043-reputation-surplus-refused-the-level.md) |
| 044 | A follower's inventory row stayed in the cell where it was first shared: back there (after a relog or not) it carried that old list again, a dupe or a loss; the same for an outdoor trader over a border | followers, persistence, economy | medium | fixed, unbaked (7c7af08b4: peer). Pass 16 also checked alchemy with a friend's ingredients, quest rewards twice and the three provisional characters: no defect (in the file) | [044](044-follower-inventory-row-stays-behind.md) |
| 045 | The street's old actor snapshot still named a follower that went indoors: the street's next grant (a friend passing, coming back out, a restart) teleported it inside the house to street coordinates | followers, actor authority, persistence | medium | fixed, unbaked (44e03bfb6: peer). Its open note (a companion away from home over a peer restart) is 048 | [045](045-follower-pulled-back-by-old-snapshot.md) |
| 046 | A follower's script locals stayed filed in the cell it left: that cell's next state wound its script back, and the character's own locals were not restored after a relog | followers, scripts, persistence | medium | fixed, unbaked (f6f26f82b: peer) | [046](046-follower-script-locals-stay-behind.md) |
| 047 | An NPC a script revealed on the street and hid indoors came back: the street's enable row re-enabled it | scripts, quests, persistence | low-medium | fixed, unbaked (4bdb5682d: peer). Pass 17's other per-cell checks: no defect (in the file). Scenario s1337 (f1923991a, engine test hooks) covers 044-046, not run | [047](047-npc-hidden-indoors-reenabled.md) |
| 048 | A companion away from its home cell was back on its spot at home after every deploy (alive if it died away), and a friend who arrived after it crossed saw it frozen at home and nothing where it was | followers, actor authority, persistence, deploys | medium | fixed, unbaked (ceca56834: engine + peer). Scenario s1338 (92c3f9285) plays the peer restart and the late friend, not run | [048](048-companion-away-from-home-after-restart.md) |
| 049 | A friend who was elsewhere when a companion walked back home kept its copy indoors: missing on the street, frozen in the house, until a relog | followers, actor authority, multiplayer visuals | low-medium | fixed, unbaked (97457de56: engine + peer). s1338 plays it since pass 20 (e392f0525, not run); the two leads (the map cap, exterior neighbours) read: no defect | [049](049-companion-copy-stuck-away.md) |
| 050 | A spell made at a spellmaker never reached the peer's body of its maker ("did not take after 5 adds" per crafted spell, every join); s1335's enchantment was refused for gold, its own setup | sim peer, avatars, crafting, harness | low | fixed, unbaked (b2340e435: engine + peer); s1335 leg 7 rewritten (b07d7fae8, scenario only) | [050](050-made-spell-never-on-the-avatar.md) |
| 051 | A soul the player trapped was never announced: no "Soul captured" (the creature dies on the peer, the caster is the avatar) | magic, sim peer, messages | low-medium | fixed, unbaked (0b2346b78: engine). Soul Trap end to end has no scenario yet | [051](051-soul-captured-never-said.md) |
