# OT3-1063 session log (after the second conversion)

Non-finding notes that reached OT3-1063 as plain comments, moved here by the standing rule of 2026-12-01 ("every
comment on OT3-1063 is an md-file comment"). The log from before the first conversion is
[archive/SESSION-LOG.md](archive/SESSION-LOG.md).

## 2026-12-01 18:49 UTC: /import-save (another agent's note, moved here by pass 31)

Posted as comment 8f0f4562-bcf8-4423-94f6-833dcbead67a, deleted once this file carried it. Kept word for word:

> **/import-save** committed on branch ot3-fan-importsave as `2270cfee1` (not yet on OpenTES3). It adds a single-player
> save import page for v1 players: they bring the .omwsave files from morrowind.virtastic.app/export-save.
>
> - **What it does:** the player picks or drops one or more files. Each goes through OmwSpSaves.importSave, and the
>   page shows per file which character and game (Morrowind or the free demo) it went to and the game files and mods
>   it needs, or why it was refused (for example, the game is running in another tab). Then a "Play now" link
>   (/?play=sp). The page says it is single player only, not Morrowind Online.
> - **Serving:** deploy/Caddyfile @importsave rewrite, static and no-cache; play/server.py the same for local dev; the
>   Dockerfile copies the page into the image.
> - **Links:** the launcher's saves window links it ("Coming from morrowind.virtastic.app?"). The CDN purge also lists
>   /import-save and /join.
> - **Tests:** server/test/importsavepage.test.ts is new; frontdoor-topology and deploy-cdnpurge were updated.
>
> Needs an engine-image rebuild; no peer rebuild.

## 2026-12-04 pass 14: leads (a) and (c) checked, no defect; (b) became finding 085

- **(a) Levitation / water walking on login.** Order traced: the Welcome's global restore teleports the player to
  the saved spot and starts the 8 s position hold (global.lua `run('position')`, `restoreTarget`, re-asserted every
  tick it is more than 25 u off); identity.applyRecord queues the stats pass 0.5 s real time later
  (`phase2At`), and the saved actives (`pendingActives`) are re-added on the NEXT tick after it (OT3-613), applied
  a frame later. The cell load sits in between, so after the load the levitation is back within about 3 frames.
  During those frames: fall damage is the owner's engine's (`[limits] clientAuthority`, default on); the fall
  height a short drop adds is cleared without damage once Levitate is on (mtphysics.cpp Sync: `stats.land(...)`
  for a flying actor, return value discarded); a drop under 400 u (fFallDamageDistanceMin) costs nothing
  anyway; the hold pulls the body back up. Water walking: the hold keeps the player within 25 u of the saved
  surface spot, well above the `isWaterWalkingCastableOnTarget` depth limit (SwimHeightScale + 1), so the
  re-added effect is not refused as invalid; OT3-820's recheck re-adds it within 5 s if anything took it off.
  Breath runs out after fHoldBreathTime (20 s). No fall, no drowning: no ticket.
- **(c) Summons after a relog in a cell of mixed quest states.** On logout the avatar body is removed
  (`retry.remove`): `Actors::removeActor` -> `ActiveSpells::unloadActor` purges the temporary effects, and the
  summon effect's removal deletes the creature (`cleanupSummonedCreature`), so no orphan is left. On login the
  restored summon effect mirrors to the new avatar (`AvatarActiveSpells resync`) and the peer summons it afresh
  with the elapsed time kept. Summons are runtime refs and shared in every phase (fork.ts), so characters at
  different quest stages in the same cell all see it, as they should (a summon is no quest state). No ticket.
- **(b)** see finding 085 (OT3-1528). A friend gets no topics or journal lines from dialogue they did not take
  part in except through party credit, which now carries the credited stage's own AddTopic topics.
- **Finding 084's harness proof** written: s1482 (`s1482-summon-through-door.mjs`), not run.

## 2026-12-04 pass 15: leads (a), (c), (d) checked, no new defect; (b) became finding 087

- **(a) Crime with a friend.** The bounty is the offender's alone: the peer's `PlayerCrime` names the avatar and
  `raiseBounty` writes that player's record only (connection.ts); a guard's Alarmed reaches only the wanted
  character's copy (finding 015, `alp`); witness crimes are kept per character (`noteWitnessCrime`) and a fine
  paid clears only the payer's (`CrimeCleared` by character, actors.cpp `hasWitnessCrimes`). Friends' companions
  as witnesses (022), stray blows on companions (018), the evidence chest (019) and fines to non-guards (052) were
  already fixed. No ticket.
- **(c) Faction expulsion per character.** Expulsion is the expelled character's doc only (quests.ts `faction`,
  "nobody else's rank moves"), the crime expulsion goes to the offender's own client (PlayerCrime `faction`),
  dialogue's PC Expelled filter reads the talker's own player, faction chat and titles drop only that member, and
  party credit gives no standing to an expelled member (086). Rejoining (PCClearExpelled) is the talker's own
  dialogue and passes the `factionCause` check. No ticket.
- **(d) Merchants and trainers.** Purses are per character by default (`[economy] merchantPurse = "character"`,
  refilled on that character's clock); one-of stock is shared with the OT3-640 restock timer; training and
  service fees are paired by feepair.ts. Nothing new.
- **(b)** see finding 087 (OT3-1533): the quest-giver's dialogue after a credited stage filters on globals the
  stage's result sets; credit now carries them. The "quest finished" flag itself is fine: the client applies the
  credited stage with the engine's own `addEntry`, which sets Finished from the INFO.

## 2026-12-04 pass 16: the rest of a credited stage's result script, class by class

Census of retail INFO results that write a Journal (stages per command): ModDisposition 1035, AddItem 1171,
ModPCFacRep 558, RemoveItem 634, ModReputation 211, StartScript 127, AddTopic 83, SetFight/ModFight 160,
StartCombat 70, ref Enable/Disable 100, AddSpell 48, AiFollow/AiWander/AiFollowCell/AiTravel ~150,
SetDisposition 45, PCRaiseRank 30, SetPCCrimeLevel 11, PositionCell 9, PayFineThief 8, PCJoinFaction 7,
PCExpell 7, ModFactionReaction 7.

- **World changes on shared refs** (Enable/Disable, PositionCell, AI orders, SetFight, StartCombat on refs,
  StartScript's effects): phase facts. partyphase.ts sharers write an effect to every eligible co-present member
  whose journal is staged or one step from it, which is exactly the credited member at the moment of the write.
  Nothing new.
- **Items and gold** (AddItem/RemoveItem): never credited by decision (inventory is client-declared; a replayed
  additem is a duplication path; quests.ts note above creditEligible). A quest item handed to the talker stays the
  party's to pass on by hand. Accepted, not a defect.
- **Speaker disposition, player reputation (ModReputation), PCExpell, crime level / PayFineThief, spells
  (Sanguine skills, disease cures)**: the talker's own reward or cost; a member missing them is never stuck (no
  dialogue filter path blocks progress). Expulsion not copied is in the member's favour, as 086's "least any
  writer gives". Left out.
- **PCJoinFaction**: finding 088 (OT3-1534).
- **ModFactionReaction**: already per character (OT3-278 F7), the talker's.

## 2026-12-04 pass 17: open hunt away from party credit

Checked, no defect: skill books read by two characters (per character: `mp.usedIds` -> PlayerBooksRead,
OT3-16); torches burning down (a light's condition is the player's own wear, `own`, #233); a
backgrounded tab (finding 028, pagevis.lua); two sessions of one account (SUPERSEDED, presence
rows); rest with enemies near (puppets carry MP_ActorAI) and the sleep ambush (OT3-505, the
peer spawns it). Found: finding 089, a single-player save that the store refused was lost silently.
Not looked at yet: a reload mid-dialogue, high RTT during container transfers, one-shot scripted
objects activated by a friend.

## 2026-12-04 pass 18: reload mid-dialogue, high RTT, one-shot scripted objects

- **(a) Reload mid-dialogue or mid-barter.** Barter: nothing moves until the offer is accepted, and the
  half-settled trade after it is finding 040 (fixed). Fees and gold paid are declared at once (040).
  Found: finding 090, an item a topic takes (RemoveItem) waited for the 2 s beat while its reward and
  stage went out at once, so a reload kept both.
- **(b) High RTT during container transfers and barter.** Read, not measured. Takes and puts are ops the
  server answers (refused ones are refunded by the client); a declaration overtaking a put or take is
  findings 080/081; a re-pick before the spawn ack is 074; the barter purse waits for every item op's
  answer (settleBarter, up to BARTER_SETTLE_S). No new gap found by reading; a latency harness run
  (netem 300-800 ms on s461-type trades) is still owed.
- **(c) One-shot scripted objects activated by a friend.** A human's write of an object's local is filed
  on that character (OT3-113, quests.ts memberVar) and replayed to them alone, so a scripted chest's
  `done`, a puzzle box's state, a shrine's choice are per character: each friend gets the one-time item
  or blessing once, as in their own single-player game. The world change a lever makes (Enable/Disable,
  a gate's position) is a phase fact, shared by friends in the same phase (partyphase). Shrine blessings
  are sourced per activation (blessings.ts, OT3-945). No defect.

Pass 19 (2026-12-04): party map markers (partymap.lua, partymarkers.cpp: interior names
compared case-blind, exteriors by grid) read, no defect; torches on a friend's puppet (s148) and
werewolf form relay already covered. Mark/Recall across relogs: the facing was dropped (finding 091,
OT3-1537).

## 2026-12-04 pass 20: enchanting and spellmaking, a friend's home, companions after their quest

- **(a) Enchanting and spellmaking.** Found: finding 092, a spellmaker's fee went out at once and the spell it bought
  a 1 s diff after its record's ack, so a reload in between kept the payment and lost the spell. Enchanting at an
  enchanter: the fee's declaration carries the whole pack and the new item is credited at its ack (folded at logout);
  self-enchanting loses nothing a single-player game would keep. Made spells and items are per character (only the
  maker's book and pack). No other defect.
- **(b) A friend's home.** Containers are per character (OT3-82, OT3-165): taking from a friend's home takes from your
  own copy of it, judged theft by the ESM owner as in single player, once per character; nothing a friend owns moves.
  The three House strongholds have the OT3-198 guest view (the owner's copy, read only). Other player homes (Raven
  Rock's house, the quest homes) have no guest view: a friend sees their own vanilla copy, not your trophies. A
  product question (extending OT3-198's list), not a defect; noted on OT3-1063.
- **(c) Companions after their quest.** Read only against findings 044-049 (inventory row, old snapshot, locals,
  restart, stuck copy): no new gap found by reading; not played. Still owed: a companion following across a relog
  while the friend stands next to it.

## 2026-12-04 pass 21: the expansions' choices with friends

- **Raven Rock (Falco or Carnius).** Found: finding 093 (OT3-1543), party credit made or flipped the choice.
- **The Dark Brotherhood attacks after resting.** Per character (OT3-542 private sleeper attackers, 064's notes): no defect.
- **Hircine or the Skaal (BM_WolfGiver 110/120).** A member who finished keeps their ending (093's rule); an undecided
  member can still be credited the friend's ending, since nothing in the tables tells the two apart. Open lead.
- **Great Houses.** Joins are per character (doc factions); 088's credited joins name only the Blades, the Ashlanders
  and the Nerevarine, never a House. No defect found by reading. Not read this pass: the museum, Solstheim frost.

## 2026-12-04 pass 22: choices beyond globals, the museum, Solstheim weather

- **Choice endings (lead a from pass 21).** Found and fixed: finding 094 (OT3-1544). Dialogue Choice answers grouped
  per question from the retail data; BM_WolfGiver turned out not to be a choice (110 goes on to 120). Audit in the file.
- **The Mournhold museum (Torasa Aram).** Read only: the sale/donation state is Torasa's local (`iceblade` etc., a
  dialogue result's own local per character, OT3-113), `MuseumDonations` a per-character global, and the display's
  Enable a character's own fact (capture). Each character sells their own copy. No defect found; not played.
- **Solstheim weather.** Vanilla Bloodmoon has no frost damage. Script weather (ModRegion/ChangeWeather) is already
  the character's own sky (OT3-278, `server/src/core/weather.ts`). No defect found by reading.

## 2026-12-04 pass 23: the promotion gap, items with party credit

- **(a) A1_V_VivecInformants 50 -> 55.** No writer of 55 exists in any retail ESM: a dead stage (59 such
  finished-flagged stages, all unreachable). The promotion is 50's PCRaiseRank (086). Unchained live ending pairs
  are reached by the member's own dialogue; nothing lost. Details in finding 095's file.
- **(b) Main quest with two friends.** Found and fixed: finding 095 (OT3-1545), party credit dropped the stage's
  items (Wraithguard at B8_MeetVivec 50). The Tribunal ending (s718, Sotha_Alma, TribEnd) and Dagoth Ur's end
  (037) read: already covered. Not done: the Hortator/Nerevarine titles at different points beyond item credit.

## 2026-12-04 pass 24: auditing 095's item credit; the Hortator and Nerevarine titles

- **095 audit.** Found and fixed: finding 096 (OT3-1550). A line writing two stages gave two copies, a regressed journal
  gave the item again, and speaker-local-gated lines replayed (HT_DwemerLaw, HR_CalderaCorrupt). Credit is once per stage
  per character, journal-gated and global-gated lines close, and unique artifacts are bound per character. Open lead: an
  AdminGive lost to a socket drop in the instant after credit is not repaid.
- **Titles with friends at different points.** Found and fixed: finding 097 (OT3-1551). All_Hortator/All_Nerevarine and
  the stronghold timers never started for a credited member, and the scanner lost statements after a nested if. Titles
  themselves are never credited (B5/B6/B7 have no stage below 50). Not played: s1106/s492 cover the solo path; a credited-
  friend scenario is owed.

## 2026-12-04 pass 25: 097's owed scenario; the credit-then-drop lead

- **Scenario owed by pass 24.** s1547 (3479d3869, OT3-1551) plays B, in A's party, credited HR_Stronghold 50 by A's payment:
  the build timer is sent to B and stored, and only B's rests write 55 and Stronghold 1. s1547plan.test.ts pins it on retail. Not run.
- **Lead from pass 24 (an AdminGive lost to a socket drop).** Real: finding 098 (OT3-1552). The give is owed until a declaration
  shows it and is folded into the doc at logout. Other AdminGive users (helper gold, staff /give live) take the same path only
  if routed through creditItem. Helper gold still carries the same small window (low value, not quest-blocking): noted, not changed.

## 2026-12-04 pass 26: away from party credit (clocks, levelled lists, corprus, diseases)

- **Per-character time.** Found and fixed: finding 099 (plant regrowth on the world clock). Vanilla has no NPC
  schedules or shop hours; merchant purses already restock on the personal clock (purseOf); shared stock and
  corpse respawn stay on the world clock by design (shared rows). Night door locks: none in vanilla. Not played.
- **Levelled lists.** Already an accepted limit (KNOWN-LIMITS OT3-663: lowest level in the cell; loot is the
  first opener's roll). No new finding.
- **Diseases and corprus.** Read only: catches land on the avatar and are relayed (avatars.lua), cures need a
  cause (curecheck, OT3-322), puppets apply their own spells without hit effects (puppet.lua). Corprus's quest is
  per-character journal. No defect found by reading; not played. Open lead: fDispDiseaseMod on peer-run dialogue.

## 2026-12-04 pass 27: fDispDiseaseMod on the peer; other per-character clocks

- **(a) Disease and disposition.** No defect, by reading. Dialogue, barter and persuasion run on the
  player's own engine (`getDerivedDisposition` with the real player: its own disease). The peer uses
  disposition toward a player only for the fight term (`combat.cpp getFightTerm`, toward the avatar,
  OT3-145), and the avatar carries the owner's spellbook, diseases included (avatars.lua). Not played.
- **(b) Clocks beyond plants.** Found and fixed: finding 100 (OT3-1554), journal dates on the world
  calendar. Already per character: merchant purses (purseOf), day counters (WaitOneDay, smiths: OT3-777
  personalDayCounters), client-class GameHour/DaysPassed scripts (rent, faction and Morag Tong timers,
  vampirism incubation run on the client clock, OT3-1096), recharge (076), plants (099). Shared by
  design: fixed stock, corpse/unique respawn, cell resets. Vanilla has no bounty decay. Trainer limits
  are per level, not timed. Not played.

## 2026-12-04 pass 28: the browser and network layer (restart resume, low fps, suspended tab)

- **(1) A restart during a deploy.** Found and fixed: finding 101 (OT3-1555). The engine-watch reload dropped the
  outbox replay, the last diffs and a barter window open across the restart. Graceful SIGTERM, resume.json, the oseq in
  the doc and two-sided trades read clean.
- **(2) Two players at different frame rates.** No defect by reading. The envelope is measured over a window and damage
  is the peer's. Not played. A scenario with a 10 fps client would settle it.
- **(3) A suspended tab mid-fight.** No defect by reading (see 101's last section). Open lead: a frozen tab whose socket
  still answers pongs never times out, so its body stays in the fight with no input. That is vanilla-like (the body can
  die), but nobody has measured it.

## 2026-12-04 pass 29: the frozen tab; the 10 fps scenario

- **(a) A tab frozen by the browser in a fight.** No defect, by decision. Chrome freezes only a HIDDEN page, and the page
  sends `vis:hidden` on the visibilitychange before any freeze (pagevis.lua, finding 028), so the server already holds
  it as a hidden tab. A hidden tab is never shielded from NPCs (OT3-535 decision 4, busy.ts): its body stays in the fight
  and a death is taken even when not driving (playerstate.ts). A freeze changes nothing in that. Treating it like a
  sleep (combat linger) would end with the body leaving after lingerMs, so freezing a tab would become an escape from a
  fight. A visible page whose JS hangs (a long load stall) is lag, the same as a slow machine. Not changed.
- **(b) The 10 fps scenario.** s1548 (OT3-1557) throttles B to about 10 fps by CDP. B's blows alone must hurt a peer
  creature, both friends then kill it, and with real checks on no refusal or move counter moves. Not run.

## 2026-12-04 pass 30: SP mods online, imported saves, chargen together, browser locale

- **(1) Single-player mods online.** No defect by reading. Player mods mount only when `__omwSpSource` is set, and that is never set online (`!__omwMPEnabled`). Single player has its own storage subtree (spsaves.js rewriteCfg), and the `src=local` path is single player only. Online uses only the operator's mwdata-mods.json, and content is checked against the server's (BAD_CONTENT).
- **(2) Imported saves.** No defect: import-save writes only to single player's store, and online has no client save path.
- **(3) Two characters in creation at once.** Found and fixed: finding 102 (OT3-1558), the same name taken twice. The chargen cells are already a private view per character (OT3-278); the escort, loot and toggles were read clean.
- **(4) Browser locale.** No defect. l10n.js changes page text only. Client JS/Lua parse nothing in a locale-dependent way: there is no toLocale*/localeCompare on the wire. The world always runs the server's English data, even for French or German owners (editions.ts), so cell names matched by name hold.

## 2026-12-04 pass 31: player-to-player interaction, PvP, death, chat

- **Trade and duel.** Found and fixed: finding 103 (OT3-1559), same-cellKey "standing together" across an exterior border.
  The swap itself (states, stolen marks, binding, holds, away grace) read clean.
- **Whisper by a friend row's name.** No defect: rows carry the handle, and a live session's name IS the handle
  (connection.ts renameLive), so findByName resolves it (checked with a test, not kept).
- **PvP from friends.** No defect by reading: relayed harmful spells (Frenzy, Paralyze, area damage) pass the pvp plugin
  (party = no friendly fire); native blows, summons and on-strike enchantments go through the peer's PvpPairs table
  (avatar.lua pvp.allows/sweep). Lead, unchecked: pvp.sweep drops EVERY active spell a refused player put on a body, a
  beneficial one included; only native casts on the peer body reach it, so likely nothing in practice.
- **Death with a friend near.** No defect by reading: every item is kept (respawn.ts), no corpse to loot; a party member
  can revive (downed.ts).

## 2026-12-04 pass 32: same cell as a proxy for "together" (after finding 103)

Every server and client place that compares cells between players was read.
- **Already right (cellsVisible / partyNear: the same cell or a neighbouring exterior):** party credit (quests.ts
  creditEligible), party phase view and follow (partyphase.ts), fact sharers, fork sharers (server.ts defaultForkSharers),
  escort `near`, combat reach (combat.ts), the server's revive range (downed.ts inRange), say/whisper/stats fan-out
  (interest.near), helper gold (through creditParty), downed markers (partyui/nameplates, across exteriors).
- **Found and fixed:** finding 104 (OT3-1560), the revive prompt and hold in downed.lua; finding 105 (OT3-1561), the loot
  binding's party window in server.ts.
- **Left as is:** worldstate.ts noteKillers/killerHere (a killer standing by holds a corpse's respawn) is same-cell; a killer
  just across the border lets the cell's 72 h respawn run, which is vanilla's rule for a player who left. No player harm.
- **Pass 31's lead (pvp.sweep drops helpful spells):** cannot happen. The avatar never casts (avatar.lua: the owner's
  client casts and forwards the hit), so the only effects with a player caster on a peer body are on-strike enchantments
  and summons' blows, and a refused blow is vetoed anyway. Closed.

## 2026-12-04 pass 33: same-cell proximity in the rest of the client Lua; s1551

Every client-Lua compare of the player's cell against another player's or a shared object's was read.
- **Already right:** nameplates (sameSpaceKey: any two exteriors), puppet visibility and plates (global.lua
  visibleFrom), downed markers and the "apart" tag (partyui M.near), party map (draws every member), duel/trade prompts
  (server-decided, finding 103), chat/say (server interest.near), escort/follow (server partyNear), carry landing
  (carryStillOnSpot: the leader's exact landing spot, so same cell by construction).
- **Found and fixed:** finding 106 (OT3-1562), the compass strip's standing-friend mark; finding 107 (OT3-1563), the
  summon door carry's cell scan.
- **s1551** (OT3-1564; s1550 is reserved by a graphics draft): A in -2,-9 and B in -1,-9 at Seyda Neen's border: duel,
  down, revive across it; party loot of a notable item (operator content-table makes random_pos notable) with B
  across the border, the window names both; trade of it across the border; B's compass draws A. Not run.

## 2026-12-04 pass 34: open hunt (books, travel, shrines, story deaths)

- **Books and notes with quest scripts:** classed per script (053, the GetPC/OnPC rule), and a borrowed object writes
  nothing (067). bookPilgrimsPath, SnowPrinceBook, OddfridFind, rignoteScript and HrothmundAxe were read: each is a
  client-class OnActivate with its own local. No defect.
- **Transport:** the strider, boat and guide trips are 038/082. Dialogue PositionCell trips (Asciene Rane to
  Mournhold) offer no party follow, but vanilla carries nobody either and each friend can take the trip. No defect.
- **Shrines:** blessing-refs (OT3-945) covers every activator script that casts at the player, including the
  Gnisis shrine, Hrothmund's axe (a 180 s spell) and the standing stones. AddSpell from an activator
  (secretsAnimunculi, shrineGnisisRealMask) is explained by the `activate` cause. No defect.
- **Story NPCs dead in one friend's world:** forks and the 2 h reset for storied shared deaths (fork.ts,
  worldstate.ts). A follower sees the anchor's world, so one who killed X can talk to X while partied. This is
  by design (P11), works in the player's favour, and was left as is.
- **Sleep-only stages:** found finding 108 (OT3-1565).

## 2026-12-04 pass 35: player-trait stages, stage spells

- **Stage spells:** found finding 109 (OT3-1566). Party credit gave a member the stage but not the spells that its line adds or removes, so the corprus cure was lost.
- **Player-trait stages (lead for the next pass):** werechangescript/werechange2script (BM_Ceremony2 10/100,
  BM_BearHunt2 10/100, BM_FrostGiant2 10/100, BM_WildHunt 25 plus its Mortrag Glacier teleport), lycanthropycure
  (BM_Lycanthropycure 20) and vampiremolag/cattlescript/anoscript (MS_VampireCure 30/50, VA_VampHunter 60/70/110,
  VA_VampCountess 70, VA_VampAmulet 50) write their stage only behind a PCWerewolf/PCVampire gate: an early return
  or an enclosing if. A member must already hold the quest to be credited, which in practice means a fellow
  vampire or werewolf. Even so, BM_Lycanthropycure 20 credited to a werewolf friend closes their own scroll (`< 20`)
  without curing them (PCWerewolf is a CHARACTER_GLOBAL and is not credited). MS_VampireCure 50 does the same with
  Molag Bal's `== 40` cure. The fix: skip these the way dreams (108) are skipped, driven by a gate-aware
  parse (a GetRace test must not count, because DA_Malacath writes 10 in both race arms). Not fixed yet.

## 2026-12-04 pass 36: body-state stages

- **Body-state stages:** fixed pass 35's lead as finding 110 (OT3-1567): a gate-aware parse (enclosing arms, earlier
  arms testing the ordinary state, early returns, INFO PCVampire/PCWerewolf filters) lists 46 retail stages whose
  every write needs the writer to be a vampire or werewolf; party credit skips them. DA_Malacath (race arms) and
  BM_SkaalAttack 100 (ordinary state) stay credited.

## 2026-12-04 pass 37: hired companions, endings, stages that move the writer

- **(a) Companions scaled to the hirer's level:** no retail script sets a companion's level or stats from the player
  (only dbAttackScript and totemScript read player->GetLevel; the hirelings and Calvus/Larienna/the packrat set none).
  Retail companions have fixed records. No defect.
- **(b) Endings for a credited friend:** C3_DestroyDagoth 20/50 (EndGame on the peer, AzuraEnd per character: no
  teleport, ring per character), TR_SothaSil 100/110 (TribEnd, Mazed Band from 100), BM_WildHunt 92 (key_hircine3 paid
  per character as quest loot) and 100 (Mortrag gate works at >= 92). No strand. Note: DagothUrCreature2's
  DisableTeleporting runs only on the peer, which keeps world flags (miscextensions.cpp), so clients can teleport out
  of the chamber; more permissive than vanilla, no harm.
- **(c) Stages written with a teleport of the writer:** found finding 111 (OT3-1568): TR_SothaSil 20 credited stranded
  the friend outside the Clockwork City. Fixed with `journey` (every writer runs Player->PositionCell, directly or by
  StartScript).

## Pass 38 (2026-12-04): creditParty consolidation audit

- Wrote [party-credit-rules.md](party-credit-rules.md): 10 refusals and 9 pass-ons with their findings and retail counts.
- **Skipped stage then later stage:** found finding 112 (OT3-1569) under 'any'; 'adjacent' (default) already safe.
- **Rewards of a skipped stage:** correctly not handed (the member's own line gives them). No defect.
- **Chains across a skipped stage, mixed-writer lines (12 in retail), alternative arms:** checked, no strand.

## Pass 39 (2026-12-04): party credit in play (s1552, OT3-1571)

- Wrote harness scenario s1552 (`wasm-build/mp-scenarios/s1552-party-credit-journey-and-delivery.mjs`, plan test
  `server/test/s1552plan.test.ts`): in a party, B credited EB_Express 20 must get Llaalam's letter and the topic
  (085, 095); A's Almalexia send (TR_SothaSil 20, journey) must leave B at 10 in the High Chapel with helper gold,
  and B then takes the line themselves (111). Unrun at commit time; needs the peer rebuild with 03e91c463.

## Pass 40 (2026-12-04): open hunt (merchants, temple services, Ordinator armour, owned containers)

- **(1) Merchant gold and unique stock.** Purses are per character (pass 15). Every merchant-sold quest item
  (14 in retail, e.g. sottilde's code book, silver staff of shaming) is in questItems, so a shared merchant row
  never loses it. No defect there. Found finding 113 (OT3-1572) instead: purchases from the merchant's owned
  crates and shelf items were never reported.
- **(2) Temple/Imperial Cult donations.** Dialogue results (RemoveItem gold, ModPCFacRep) run on the talker's
  client; the faction rise passes factionCause (talking). No defect by reading.
- **(3) Ordinator armour.** `WearingOrdinatorUni` is set by OrdinatorUniform's OnPCEquip on the wearer's client and
  stored on their character; the greeting (SetFight 100, StartCombat player) fights only the talker (a hostile
  line never becomes a shared order, 056). A friend is not attacked. No defect.
- **(4) Owned containers.** Containers are per-character views (OT3-82); a friend loots their own copy. No defect.

## Pass 41 (2026-12-04): finding 113's gaps, its proof scenario

- **(a) Shelf refusal refund:** found and fixed as finding 114 (OT3-1573).
- **(a) Neighbouring loaded cells:** an ESM scan finds 0 merchant-owned items in another exterior cell within 2 cells
  of the merchant (interiors load one cell). No defect.
- **(b) Proof scenario:** s1553 (OT3-1574): Arrille's crate (`iron tanto`) and floor (`silver staff`) purchases
  survive a relog and are not offered again. Not run yet; needs an engine rebake.

## Pass 42 (2026-12-04): items moved with no window (lead c of pass 41)

ESM scan of every SCPT text and INFO result in Morrowind/Tribunal/Bloodmoon (comment lines skipped), phase
tables rebuilt from retail with `server/tools/build-tables.sh`.

- **(1) Scripted AddItem/RemoveItem on NPCs and containers:** 34 distinct `<ref>->AddItem/RemoveItem` targets
  that are not the player (aryonScript's Hortator robe crate, lookoutScript's Fargoth stump, Brallion's ring,
  Karrod's blade pieces, the clawfang chest, Warlord_aScript, Kolfinna's wergild, ...). Every one is in
  phase-refs.json with that op (the only miss, hircine1Script's key_hircine2, is a commented-out line), so the
  op becomes the causer's `invDelta` fact (OT3-272), reported by the OT3-72 script-op path (also into an open
  watch, OT3-778). The Fargoth stump's empty first open is not canonical (worldstate.ts). No defect.
- **(2) Bought houses and keys changing ownership:** retail has no SetOwner; ownership changes through the
  ref's owner global (`Rent_*` beds, `OwnershipHHCS` for the Caldera mine). Those are story globals, stored per
  character (quests.ts, phase-quests.json), and theft is judged on the thief's own client against its own
  globals. A friend who has not rented the room or bought the mine still steals, as in their own game. No defect.
- **(3) NPCs picking up items:** the engine never does it; the scripted cases are RemoveItem on the player
  (Sadri's thief, dialogue hand-ins: finding 090, OT3-314 gains) or on an NPC (covered by (1)). Pickpocketing is
  pickpocket.lua. No defect.
- **(4) PlaceItem/PlaceAtPC/PlaceAtMe of non-actors:** 35 retail calls. All place an activator effect
  (`bm_wereeffect*`, `sprigganup`, `wildwerewolf`, `sotha alma appear effect`, `trapprojectile`) or one of four
  unnamed effect rings (`glenmoril_ring_bm`, `hroldar_ring`, `ulfgar_ring`, `ritual_ring`, CLOT) whose own script
  casts a magnitude-1 visual spell, disables itself on its first frame and SetDeletes 3 s later. No carriable
  item is ever placed by a retail script, so no duplication or loss path. The effects are shared placements
  (a friend nearby sees them), which is cosmetic. No defect.

Lead for the next pass: whether a placed effect ring's server row outlives its SetDelete (the ScriptEffect is
counted, the placed row is not removed), so a later visitor's engine builds it again and replays its visual.
Cosmetic at worst; check `doc.placed` handling of a net ref's setdelete.

## Pass 43 (2026-12-04): pass 42's ring lead, and the review backlog

- **Pass 42's lead was real: finding 115** (OT3-1575, 87ed3b6a8, server only). A script-placed effect
  ring's placement stayed in `doc.placed` after its SetDelete (the ScriptEffect was only counted), so
  every later visitor and the placer after a relog rebuilt it and replayed its visual. The placer's
  (or the peer's) setdelete now removes the row; a friend's report of it is ignored.
- **Review backlog** (every finding still open, parked or not reproduced; the many "fixed, unbaked"
  rows only wait for the bake and are not listed):

| # | state | what is known now | evidence that closes it | cheap scenario? |
|---|---|---|---|---|
| 070 invisible enemy | NOT REPRODUCED | OT3-1453's two fixes (the owed OT3-816 restore after a fork dropped behind a load screen; relayed ActorEffects full sets, spells dropped on detach) cover the two plausible causes found; s1481 extended (frames, fork checks, ghost, 6c, Invisibility/Chameleon magnitude) is written | s1481 passing twice on images with both OT3-1453 fixes, WebGL2 and WebGPU; then a live week with no report | exists (s1481, run after the gate). Gap: no leg gives the enemy a peer-side spell effect |
| 073 book lead | not resolved | most loose-book takes are credited; 060 was live for the misses; every read path sound; left: a silent `gone`/phase refusal whose undo lands after a declaration, or a take beside a container loot | one client log of a miss (`[mp] native take refused` / loot lines) or a clean run of the live shape | **written: s1554** (OT3-1576, 31b3d2cc7), needs no rebake: most valuable, the only open lead with no scenario |
| 053 the six Mouths | fixed, unbaked (OT3-1577, pass 44) | scanner: a death-gated self-disable is client class and its ref phase-relevant | a councillor kill on retail with tables on, then the Council House | no (a councillor kill is a long scenario) |
| 049 / 067 / 068 / 069 / 053 / 113-114 | fixed, scenario not run | s1338, s1344, s1345, s1340, s1553 are written | one run each on the next bake | exist |
| 114 neighbour-cell gap | accepted | 0 retail cases | none needed | no |
| 115 old rows | cleaned lazily | rows written before the fix go when their placer's engine replays the ring | none needed (cosmetic) | no |

## Pass 44 (2026-12-04)

- **053 the six Mouths (OT3-1577), fixed, unbaked.** `scan-quests.mjs` `deathGatedSelfDisable`: a script made only of
  CellChanged / GetDeadCount conditions, its own locals and a bare Disable/SetDelete reads the player (`dead-count`):
  client class, and its object is a phase ref (the disable listed unattributed, so enforce does not refuse it). Retail
  diff: exactly the six Mouth scripts world -> client; arara uvulas, felisa ulessen and mallam ryon become phase refs
  (galos, raven, enar already were); no other table changes. The killer's own engine reads its own tally and hides the
  Mouth as that character's fact. It also closes the opposite case with the class table off (live): the killer's
  client Disable of a non-phase ref went to the shared world. questscan.test.ts fails on the old scanner. Peer rebuild.
- **070's gap (OT3-1578): s1481 leg 7.** No hook could put a spell on a peer-held NPC (mp.testRunResult runs as a
  dialogue result, which ordersPuppet never orders). Added a TEST_HOOKS-only scope argument and `mwscriptas:`;
  leg 7 orders tanisie verethi to ExplodeSpell "invisibility" as client-class `matchmakefons`, checks both clients see
  it, then A leaves 45 s and both must see her drawn normally. Engine rebake; not run.

## Pass 45 (2026-12-04): audit of finding 053's class

- Every world-class attached retail script that Disables/Enables/SetDeletes was checked against what gates it
  (GetDeadCount, globals, journal, object locals and their writers). Besides the six Mouths (OT3-1577) one more
  member: **finding 116** (OT3-1579), IlnoriScript and TherdonScript (MS_JobHunt), gated by a `change` local only
  the character's dialogue-started CellCheck writes. Scanner widened (`memberGatedSelfToggle`/`memberGates`);
  retail diff is exactly those two scripts. Left world with reasons: Therdon2Script (cross-cell `therdon.change`
  needs a cross-cell member replay; lead for the next pass) and highPocketsScript (MS_HolyElf: RemoveItem + OnDeath).
  Journal-gated toggles were already client class; global-gated ones are unreferenced.

## Pass 46 (2026-12-04): pass 45's leads

- (a) **finding 117** (OT3-1580): Therdon2Script read Therdon's `change` across cells. A character's own
  object locals read by a client script from another object (new table member-reads.json, 62 retail
  refs) now come with the full PhaseView at login; the client loads the store and sets them (engine
  getLocalScript configures never-active refs). Therdon2Script then moved to client (cross-object gate).
- (b) **finding 118** (OT3-1581): highPocketsScript decided client: its Disable gate is the character's
  (HolmarCellCheck), so one ending sent High Pockets away for all friends; its RemoveItem (own pack,
  phase item fact) and OnDeath (granted to killers) are per character too.
- Retail scan diff for both: exactly therdon2script and highpocketsscript world -> client.
- Not run: needs engine rebake + peer rebuild; the C++ change was not compiled (no docker).

## Pass 47 (2026-12-04)

- **s1555** (OT3-1582): the two-client relog scenario pass 46 asked for. A plays MS_JobHunt by real
  dialogue (Ilnori's "become an adventurer", Therdon's "drink away" chain), B beside A never talks;
  hall, tavern, then A relogs in the hall (finding 117's login restore). Plan test s1555plan.test.ts.
  Not run (needs the rebake with 116-117).
- **Audit of member-reads.json** (62 refs): for each cross-object local a client script reads, who
  writes it. One defect: **finding 119** (OT3-1583), the Dome of Serlyn fabricant machine, whose
  lever 2 script ran on the peer while lever 1's read its door; sotha_machine2 overridden to client.
  Every other writer is client class or a dialogue result (list in 119).
- Lead for the next pass: sotha_machine1 places a fabricant (PlaceItemCell) on every client in the
  Dome; with two friends there, check that each sees the right number (private QuestSpawn per
  runner, or doubled).

## Pass 48 (2026-12-04): pass 47's lead (fabricants with two friends)

- Not doubled on screen. Each friend's sotha_machine1 asks for its own private fabricant, shown only
  to their own world.
- **Finding 120** (OT3-1584): on the peer those private spawns met every avatar (an untagged or
  shared phase key), so friends fought fabricants they could not see. A party follower's spawn was
  shown to nobody. Fix: own:<world> tags on the spawn and on that world's avatars (AvatarOwn).
- Audit of all 70 retail placement sites in client/both scripts:
  - actors: covered by 120;
  - activators (projectile mine, were and spriggan effects): never reported, so they stay local;
  - effect rings: a possible doubled one-off visual, cosmetic.
- Not run: needs an engine rebake (peer Lua) and a peer rebuild.
- Lead for the next pass: a scenario with two clients in the Dome. B is never damaged by A's
  fabricant, and each sees one fabricant per cycle.

## Pass 49 (2026-12-04): review of 120 against private fights and forks, and the Dome scenario

- **Finding 121** (OT3-1585): two regressions from 120, both fixed with tests.
  - In a phased cell the own:<world> tag held the private spawn's poses back, so its owner saw it
    frozen.
  - A private spawn's summon was shown to nobody.
- fork.ts, variants.ts and ghosts.ts: no conflict (reasons in 121).
- s1556 is new: two friends in the Dome of Serlyn. B is never hit by A's fabricant, and each world
  gets one fabricant per cycle. Not run.
- Hotfix 9 proof list because of 120 and 121:
  - private spawns: s345, s458, s712, s725, s1556;
  - private fights and forks: s207, s560, s592, s639, s653, s660, s761, s1345;
  - summon and avatar phase tags: s107, s718, s723, s728.

## Pass 50 (2026-12-04): stability pass after passes 46-49

- **Pinned snapshot** (`server/` only, `ci/capped.sh 8 -- npm test`): 5210 tests, 3730 passed,
  0 failed, 1480 skipped (no play/, wasm-build/, or retail data there).
- **Lua runner:** 4234 passed, 0 failed.
- **Full worktree with retail data:** 29 failures, in two root causes.
  - **Finding 122** (OT3-1586): 28 page-cut tests threw ReferenceError.
  - **Finding 123** (OT3-1587): every logout wrote `inventory: []`.
- **mp-scenarios lint and plan tests** (scenariocellcase, scenarioimports, every *plan.test.ts,
  privatespawn, questscan, sothamachine), with retail data: 250 of 250 pass.
- Lead: run the worktree suite (with play/ and mwdata) at least once per pass. The snapshot alone
  hides every test that reads the page.

## Pass 51 (2026-12-04): open hunt (Arena, Thirsk, books, one-shot NPC scripts)

- **Vivec Arena:** the duels are s496/s1180. HR_CowardDisgrace (Rothis against Brethas, with no
  player fighting) is client-class. Its stage 70 only runs for characters at stage 10 or later who
  share the phase. No defect found.
- **Thirsk mead hall:** every chieftain and rubble toggle is a client-class journal gate, so it is
  per character (finding 053's rule). No defect found.
- **Books that teach spells:** these were covered in pass 34.
- **Found finding 124** (OT3-1588): relative stat orders from one-shot NPC scripts stacked once per
  client.
- Lead: a scenario where two friends enter a clan lair (for example Aundae's) one after the other.
  The peer should log only one `stat restoration` order for each vampire.

## Pass 52 (2026-12-04): which other one-shot orders stack per client

- Audited every order kind and script effect a client-class script sends to the shared world
  (list in 125). Only relative ones stack: **finding 125** (OT3-1589) widens 124's rule to
  ModCurrent<stat> and ModFight/ModAlarm/ModFlee/ModHello; dialogue results stay per line.
- s1557 is new: A then B boot into Ashmelech; one Restoration order per vampire. Not run.

## Pass 53 (2026-12-04): jail, bounty and the rest clock

- Jail time reaches the server as a rest from the client's jump detector, onto the prisoner's own
  offset: a friend's clock never moves. Skill loss is client-local, per character. `m7.ts jail()` is
  dead code (no `reason = 'jail'` sender), harmless.
- A term over 30 days was dropped by the detector's per-request cap: **finding 126** (OT3-1590).
- Weather overrides were already per character (OT3-278); not re-audited.

## Pass 54 (2026-12-04): hour-dependent world scripts, two wanted friends, the dead jail timer

- **(c) The dead jail timer is removed:** **finding 127** (OT3-1591). It was not harmless: a
  hand-made 'jail' request moved the sender's own clock past `[rules] timeSkip`.
- **(a) Hour-dependent behaviour.** Vanilla AI packages have no hour schedules (AiWander's
  time-of-day field is unused). Only these non-client scripts read GameHour: the Holamayan cover
  (**finding 128**, OT3-1592, now client class), the wilderness werewolves (shared, world night,
  matches the sky) and unattached test or torch scripts. Client-class GameHour scripts already
  follow the own clock (OT3-1096).
- **(b) Two wanted friends and a guard.** No new defect, by reading. Each greeting is on the
  talker's own engine, with its own bounty (%PCCrimeLevel). Paying clears only the payer, as in
  vanilla. Finding 015's fix keeps the guard's Alarmed flag per player, so one friend's arrest
  never drags the other in. Not played.
- Lead: s1096-style scenario for Holamayan (A waits to 07:00, the cover opens for A only).

## Pass 55 (2026-12-04): the Holamayan scenario, and the clock audit widened to the calendar

- **s1558** written for finding 128 (OT3-1592): A waits to 07:00 by the Holamayan cover, which opens on A's
  engine only; B's stays shut at the world's 09:00; A goes in. Plan test s1558plan.test.ts. Not run.
- Audit of every non-client script that reads GameHour, Day, Month, Year or DaysPassed (scanner classes,
  retail masters): the day counters are client by personalDayCounters (OT3-777); the rest are unattached,
  dead, or the werewolves (world night, as designed). The other overrides read no clock. No new defect
  (details in 128).

## Pass 56 (2026-12-04): world-class scripts that read per-character state

- Listed the 149 world-class scripts on placed objects (retail) and grepped them for GetItemCount,
  GetDistance, GetDetected, disease, CellChanged and GetDeadCount. The disease scripts, the
  fight scripts (NPC against NPC), replenishammo and barenAlenScript (an NPC's own shared
  inventory) are world effects, as designed.
- **Finding 129** (OT3-1593): landDeedChest and sirilonweChest count a per-character container on the peer.
- **Finding 130** (OT3-1594, open, not fixed): a client-class script's write to an object local in another cell
  (12 retail scripts, listed on the ticket) is never filed. It is lost at relog, and an older own value replays
  over it (MG_ReturnBook: the StealBook dialogue files Edwinna's bookInBox 0). Lead for the next pass: build
  the member-writes.json fix the ticket describes.

## Pass 57 (2026-12-04): finding 130 fixed

- **Finding 130** (OT3-1594): member-writes.json (12 retail rows), the server accepts exactly those
  cross-cell writes for the writer's character, the client watches the targets from the writer cell,
  the login restore covers them, and a replay never undoes a value this session wrote. This completes
  finding 129's MG_ReturnBook chest ending (by reasoning, in the finding's doc). Needs peer rebuild and
  engine rebake. Lead for the next pass: a scenario for MG_ReturnBook (s1559+), and the
  dialogue-started global scripts (TherdonCellCheck) that write object locals out of reach.

## Pass 58 (2026-12-04): dialogue-started global scripts' cross-cell writes

- **Finding 131** (OT3-1595): member-writes rows keyed `script:<id>` (15 retail rows: TherdonCellCheck,
  HolmarCellCheck, VelasCellCheck, ...), honoured while the script runs for the character or just
  stopped; the client watches them while the global runs. Needs peer rebuild and engine rebake.
- Lead (b), the MG_ReturnBook scenario, not written this pass (next pass: s1559+).


## Pass 59 (2026-12-04): the MG_ReturnBook scenario, and the full suite after findings 116-131

- **s1559** written for findings 129/130 (OT3-1593, OT3-1594): A steals the book from Sirilonwe's chest
  and puts it back; Edwinna's bookInBox reads 1 on A's engine, 0 on B's; the chest ending (INFO
  9005325072360828695, MG_ReturnBook 100) comes for A only, B gets "Like I said"; A keeps it over a relog.
  Plan test s1559plan.test.ts (retail ids and dialogue order). Not run (needs the peer rebuild and rebake).
- Full server suite with play/mwdata present: 5238 tests, 5215 pass, 0 fail, 23 skipped. Lua runner
  4251 passed, 0 failed. No new finding.

## Pass 60 (2026-12-04): open hunt (rank-gated services, guild beds and chests, strongholds, homes, powers)

- **(1) Rank-gated dialogue and services after a friend's promotion.** No defect by reading: dialogue
  filters (PCRank, PCExpelled) and the service price/disposition run on each friend's own engine
  against its own factions (doc.factions, restored by quests.restoreStanding); party credit's
  promotion path is findings 086/088. A friend's promotion changes nothing on the other's screen.
- **(2) Guild beds and faction storage chests.** No defect: ownership (faction + rank) is judged by
  the thief's own engine against its own rank, containers are per character (OT3-82/165), as pass 20.
- **(3) Stronghold guards and servants.** Not re-read beyond pass 20/24: enabled by the stronghold
  stages per character (phase tables, finding 097 for party credit). No new lead.
- **(4) Quest homes and keys.** Covered by pass 20 (b) and pass 42 (2); no new defect.
- **Found: finding 132** (OT3-1596): used greater powers were not in the record, so every relog
  recharged them (and a character switch in one tab inherited the last one's). Fixed: engine
  getter/setter, PlayerPowers, doc.powers, restore at join. Needs the engine rebake.

## Pass 61 (2026-12-04): audit of the save-game-only class (finding 132's class)

What a vanilla save keeps for the player (ESM::Player, NpcStats/CreatureStats, ESMStore dynamic
records, per-cell fog) against the server's character doc and the join restore:

| state | in the doc / restored? |
|---|---|
| used greater powers | yes since finding 132 (`powers`) |
| active effects | yes (`actives`, restoreActives) |
| journal, topics, topic log | yes (`journal`, `journalLog`, `topics`, `topicLog`) |
| world-map exploration, local-map fog | yes (`explored`; the fog of an explored cell starts clear, world.lua) |
| mark | yes (`mark`) |
| bounty; crime ids and witnesses | `bounty`; crime ids per witness live in mwmp/puppets.cpp (avatarPaidCrimeId), not the client save |
| custom spells, potions, enchantments | yes (records.db, RecordsSync) |
| spellbook, selected spell/item | yes (`spells`, `spellSrc`, `selection`) |
| level progress, attribute/specialization increases, skill progress | yes (`stats.levelProgress`, `stats.skillProgress`) |
| reputation, werewolf kills, PCKnownWerewolf | yes (`stats.reputation`, `stats.werewolfKills`, `kw`) |
| werewolf form and saved human stats | form yes (`appearance.isWerewolf`); current OpenMW keeps the human values as bases under werewolf modifiers, so the declared bases are the human ones and the restore's setWerewolf lays the modifiers again |
| stolen-item flags | yes (`stolen`) |
| item condition, charge, soul, torch burn time | yes (`itemStates`, lights as `own` condition) |
| equipped items incl. torch | yes (`equipment`) |
| **item pushed aside by a bound item (mPreviousItems)** | **no: finding 133 (OT3-1597), fixed** |
| quick keys, map notes | yes (`quickKeys`, `mapNotes`) |
| books read (skill books) | yes (`usedBooks`) |
| factions, expulsion, reactions | yes (`factions`, `factionReactions`) |
| Corprus worsenings (ActiveSpellParams mWorsenings/mNextWorsening) | no, low: a relog resets the count, so the Fortify Strength/Endurance share of the worsenings goes (the attribute damage stays, it is declared as damage) and the next worsening is a day after the login. Only during A2_2 to A2_3; not fixed in this pass, noted |
| draw state, auto-move, drowning timer, last known exterior position | no, cosmetic or seconds-long; vanilla-visible only as a sheathed weapon after a relog. Left |

- **Found: finding 133** (OT3-1597). Server only; boundequip.test.ts fails on the old code.

## Pass 62 (2026-12-04): the Corprus lead from pass 61, and a relog scenario for 132/133

- **Found: finding 134** (OT3-1598): the Corprus worsenings (count and next time) were not in the
  record, so a relog lost the Fortify share of each and restarted the clock. Fixed: engine
  get/setCorprusState, PlayerCorprus, doc.corprus, restore once the disease is applied. Needs the
  engine rebake.
- **s1560** (OT3-1599) written for findings 132 and 133: see the scenario header. Not run (needs the rebake).

## Pass 63 (2026-12-04): the escort freeze (OT3-1449) and the drowning timer

- **OT3-1449 (s123 escort freeze): a harness defect, not a game one.** Every peer stall line
  (OT3-894 diagnostics) in sweeps 0ed264dd, 2cdbf4ea and bada13b8 reads the same: path built by
  the navmesh, nav=success, move forward at full speed, no hold, no scripted animation, and
  `ahead: Generated:0x10 at 36-75 u (avatar)` -- A's own avatar, dead ahead on the guide's line.
  s123 strode A after the guide by max(540, gap-40) along A->guide, so a gap of 460-580 u
  overshot the guide by up to 80 u and dropped A in its road, where it stood still for the rest
  of the 150 s. A real player walks and does not teleport in front of the guide. Fixed in the
  scenario: A lands 200 u to one side of the guide's line to the destination, 520+ u from the
  last stand (the avatar's jump threshold) and within a waiting guide's range. Side note, not
  fixed: the guide's evasion (ObstacleCheck, move (-1,1)) did not free it from an avatar that
  overlapped it (36 u); vanilla has the same solver, and a player who stands still in a guide's
  path in single player blocks it too.
- **Drowning timer on relog** (pass 61's cosmetic list): a relog underwater comes back with full
  breath. Judged not worth an engine field: a relog costs 15-20 s of loading, about the whole
  vanilla breath (fHoldBreathTime 20), and surfacing is always cheaper. Left, noted.

## Pass 64 (2026-12-04): hotfix 8 sweep leads (OT3-1602, OT3-1435)

- **s1341 "rf-b sees falco galenus" (OT3-1602): scenario.** B's hitn: blows forked each Imperial
  onto B; Cimber Valerius's last dire viperarrow (40 + poison) landed 0.4 s after his variant died
  and killed a fresh 40-hp B (`player.death` id 3, respawn to the Fort Frostmoth shrine), so the
  wait for Falco ran in the wrong cell. The "actor authority REVOKED" lines are the teardown, after
  the failure. Fixed: B is toughened before the fight, and a player death in it fails by name.
- **s1310 step 2 (OT3-1602): scenario.** clearSpawns left a mudcrab spawn ("A's probe row never
  became it; left") nearer B than the placed crab; B's hitn: went to it (peer: CombatHit net=12,
  ref -1:110 turned on B) and the placed crab never heard of B. REVOKED again only the teardown.
  Fixed: each player kills any spawn that is its nearest mudcrab row by net id (hitnet:) first.
- **s1243 return ride (OT3-1435): product, finding 135.** The 8 s post-login restore hold dragged
  the guide's trip back (Caldera -> Balmora -> Caldera in 56 ms). Fixed in client Lua; unbaked.
- Side note, not fixed: the base Capiton and Cimber (not B's forks) went on fighting Falco on the
  peer for a minute after B's forks died (ColonyAssassin's order is on the base actors). B's
  CO_12 still reached 100 (GetDeadCount in B's phase). Not seen to harm the quest; noted.

## Pass 65 (2026-12-04): hotfix 8 flaky leads, and pass 64's Falco note

- **s1263 (OT3-1602), scenario.** Both failures came from Farvyn's guards, who join him at the confession and outlive him. Vala's glass stormsword and Dreynis's blooms killed a 395-hp A. The first time, A died after the relog and the respawn to Vivec undid the move back to the shrine. The second time (WebGPU), A died while privateKillProof was still waiting, because that check did not know phase.phase_copy_death. Fix: the guards are killed with Farvyn, and the proof accepts phase_copy_death naming the striker (the server log line now carries the names).
- **s451 (OT3-1602), scenario.** The quiet-spot check counted only blows that landed. A kwama forager missed A five times in the window, then knocked B's revive. Every swing now counts.
- **s446 (OT3-1602), undetermined.** B died on its first Sunder swing. Only 300 of Dagoth Ur's damage is logged against B's 635 hp, so the log does not explain the death. destroyHeart's failure now reports the Wraithguard global, B's bars and the last blows on avatars.
- **Pass 64's Falco note: product, finding 136 (OT3-1603).** Fixed (server + peer Lua). Unbaked.

## Pass 66 (2026-12-04): random container stock in scenarios

- **s1030 leg 2 (OT3-1605), scenario.** The census barrel `chargen barrel fatigue` lists `ring_keley` and the levelled list `random_pos`, which can roll a `misc_soulgem_petty`. When it did, the barrel already held an empty petty gem, and leg 2's row checks (one gem, then two) never agreed. Leg 2 now reads the barrel before it puts anything. A takes a seeded gem as the leg's empty gem, and is given one only when the barrel rolled none. The world.db row checks are judged net of a baseline read after that (`netRows`). Test: `s1030plan.test.ts`. Harness-only, no rebake. Not a game defect, so no numbered finding.
- **Hunt: other scenarios that open containers with random stock.** I read the ESM records for every container a scenario opens. s1559 (`de_p_chest_02_sirilonwe`) has fixed books and no levelled list. s690 and s770 (`de_p_chest_02_empty`) are empty. s31, s175, s426, s431 and s463 use `chest:spawn`, a chest with no ESM stock. s170 and s198 put the player's own items into corpses and count those items. None of them assumes fixed contents that a random list can break.

## Pass 67 (2026-12-04): levelled container rolls, player puppets, s1030 leg 4b

- **s1030 leg 4b (OT3-1606), scenario.** The peer's avatar report overtook A's declaration of the forged 150, and the server put the record's charge back onto A's engine. The cheat was refused, but kept_charge never counted. Leg 4b now accepts either shape (`rechargeRefused`). Commit 23326addc.
- **Lead 3: looting or pickpocketing a friend's body. No defect.** `quests.onNpcActivate` refuses every activation of a player puppet, so no dialogue, pickpocket or loot window opens on it. A downed friend's body only starts the revive hold (OT3-294).
- **Lead 1: one container, two friends.** Each character gets its own copy of the shared roll. That is the design (OT3-82), and there is no dupe beyond single player per character. **Finding 137 (OT3-1607):** organic and respawning containers (98 retail plant records, about 24k placements) never re-roll. A view expires back to the frozen shared roll. Logged, with a fix plan. Not fixed in this pass.
- **Lead 2: levelled creatures.** Already covered by OT3-663/664 (reroll at the lowest level, and the loot row dropped on respawn, worldstate liveDeaths). Nothing worse was found.

## Pass 68 (2026-12-04): finding 137 fixed

- **Finding 137 (OT3-1607), fixed.** Each character's copy of a plant is now rolled from the record's levelled entries at the character's level, on the first open and again after each 30-day regrowth, as vanilla rolls a plant at each regrowth. The scanner writes `organic-loot.json` (123 records, 49 lists, 23,959 refs in the retail three). The shared row stays the peer's roll. Tests: `organic-roll.test.ts` and `questscan.test.ts` "finding 137", which fail on the old code. Needs the peer image (tables) rebuilt.

## Pass 69 (2026-12-04): s1561 for finding 137; finding 138

- **s1561 (OT3-1607):** two friends harvest flora_bc_mushroom_03 (random_russula) in Seyda Neen. Each one's view is their own roll (the new `container.organic_roll` server line), and the shared row never moves. After a 722 h personal rest only the rester's copy rolls again. Unrun.
- **Hunt, other levelled containers:** there are no placed levelled items in retail; every respawning levelled container is a plant (137); chests and corpses roll once, as in single player. **Finding 138 (OT3-1608), fixed:** a merchant's restocking levelled entries came back as the first opener's roll (fixed stock) instead of being re-rolled at each restock.

## Pass 70 (2026-12-04): stability pass after findings 116-138

- **Tables are deterministic.** `build-tables.sh` run twice on the retail three: all 27 table files are byte-identical; only `tables-stamp.json`'s `builtAt` differs (by design). A relative Data Files dir made the build fail (content-list.txt held relative paths, read again from the out dir): fixed, **OT3-1609** (tooling, no rebake).
- **Lead from the hotfix 9 proof (s1553): the crate take "sent twice".** Not a client double send and not a dupe. The client sent one take (one `[mp] loot: take` line). The crate had no row yet, so the server parked the take behind its seed ask (`parkOnSeed`) and replayed it when the seed landed (`replayParkedOp`); the reach check (`docAndRef`) ran, and logged `object.content_out_of_reach`, once at arrival and once at the replay. The take executes once; the in-flight ledger (`takeSent`/`takeDone`) and a put's debit/credit-back balance across the park and the replay. The only cost is a doubled reach metric/log line for parked ops. What s1553 actually failed on: the client said `1 crate and 0 shelf purchases` (the silver staff was not counted as a shelf purchase), not the doubled line.

## Pass 71 (2026-12-04): mock-vs-engine divergences in the Lua runner

- **Finding 140 (OT3-1610), fixed.** Same class as 139: the book window's Take keeps the RefNum (ActionTake -> addNewStack, registerPtr), so the watched book stays valid at count 1 inside the pack; pollBookReads waited for count 0 and never reported a first-copy take. The runner's mock zeroed the count. Likely closes finding 073's book lead (s1554 will show it).
- **Checked, consistent with the engine:** `enabled = x` is delayed (objects.lua OT3-612 already handles it); a non-player teleport zeroes count until the frame ends (retry.lua, variants.lua, ghosts.lua handle it); remove()/split() change counts at once (frameworld.lua).
- **Divergences noted, no player-visible bug found:** a removed world object stays `isValid()` at count 0 (deleteObject keeps the ref registered), so `retry.remove` on an already-deleted object retries once a second until the cell unloads (only a bounded leak); frameworld's moveInto always adds a NEW object, while the engine keeps the moved object's id when it does not stack (reconcile.lua's header says otherwise). No reconcile path reads a moved object after the frame, so nothing relies on it.


## Pass 72 (2026-12-04): mock audit, part 2

- **Finding 141 (OT3-1612), fixed.** Pass 71's divergence (a): retry.tick now ends a remove after two refusals at count 0 a second apart (count 0 alone is ambiguous: a teleport in flight reads 0 for one frame). The retry body mock now keeps a removed object valid at count 0. Divergence (b): frameworld's moveInto now lands a non-stacking move as the same object (count back, parentContainer), a stacking one grows the held stack; reconcile.lua's header corrected. No test relied on the old moveInto (4282/0 with the mock change alone).
- **Finding 142 (OT3-1613), fixed.** companion.lua took an escort's destination from the ACTIVE AI package; AiCombat stacks on top of the Escort, so an escort in a fight was reported as following nobody, and the escorting client then dismissed it for good. The runner's AI mocks had no package stack.
- **Checked, consistent with the engine:** death latch (CreatureStats::setDynamic health < 1 sets mDead, only resurrect clears it; player.lua/avatar.lua/downed.lua already resurrect before writing the bar); AI startPackage stacks at once (AiSequence::stack); a self script's stat writes are cached until the frame ends.
- **Not audited yet:** equipment after a trade (InventoryStore unequip on remove) against the ActorEquip mocks; disable (enabled=false) on actors mid-AI; variant escorts (escort.ts) on the nil follow report.

## Pass 73 (2026-12-04): pass 72's open list

- **Finding 143 (OT3-1614), fixed (server).** Forked escorts (escort.ts variants) hit finding 142 as well, and worse: the escorting client's fight-time dismissal went to `variantFollowClaim`, which ended the escort (`orderOnEscorted`) and left the copy at rest mid-road. The variant now keeps its player foe, and a dismissal while it fights someone else is ignored. This is server-only, so it also covers bakes from before 142.
- **s1562 (OT3-1613), unrun:** an escort fights the Seyda Neen shore mudcrab, with two players watching. It fails by name on the peer's `-> nil` report, on A's dismissal, or if B never sees the guide arrive. Plan test: `s1562plan.test.ts`.
- **Equipment after a trade: no defect found.** InventoryStore::add autoEquips armour and clothing on non-player NPCs, and InventoryStore::remove of an equipped item re-runs autoEquip for them. Vanilla does both, and the player is never auto-equipped. Lead, not checked: when an armour sale reaches only the seller's puppet of a merchant and not the peer's merchant, only the seller may see the merchant wearing it. This is cosmetic.
- **An actor disabled while its AI runs: no defect found.** A disabled actor's local scripts stop, so companion.lua sends no false `nil`. Its follow claim then lapses through the server's claim expiry (`followStale`), not through a dismissal. Not traced further.

## Pass 74 (2026-12-04): Dagoth Ur's fall (OT3-1611)

- **Finding 144 (OT3-1611), fixed (engine and peer).** In s963 on 2cdbf4ea and on f694ab05 (try 1), the peer's Dagoth Ur died of a fall into Akulakhan's lava with nobody hitting him. The cause is `AiPackage::pathTo`: its last straight leg toward a target off the navmesh (A's avatar at the Heart) ignores the ground. The new `mwmp/ledgeguard.hpp` cuts a walker's straight legs at the first drop deeper than 300 u. Test: `ledgeguard.test.ts`, 2/0 on the fix and 0/2 on the old code. Vanilla check: EndGame needs only `HeartDestroyed` and a door detector, not his death, so the ending itself was never lost, only the fight.
- **s963:** the keep-alive now refills below 85%, checked every 400 ms, instead of on a 2 s tick. This is a scenario-only change.
- **Lead, not checked:** AiCombat's own close-range moves (strafing, backing off) do not go through `pathTo`, so a melee actor could still back off an edge. Nothing in the logs shows it happening.

## Pass 75 (2026-12-04): review of finding 144's cliff guard (OT3-1611)

- **Finding 145 (OT3-1611), fixed (engine and peer, 1d715630b).** I read a5075a1f7 before it was baked and found three problems. (1) The end of a cut leg counted as an arrival, so `pathTo` returned true there. That finished an AiTravel, AiEscort or AiPursue at the brink of the cliff. `mLegCut` now holds the walker at the edge facing its destination, and it replans. (2) The straight fallback was clamped again on every reaction tick, up to 64 rays each time. It is now clamped only when the plan is rebuilt. (3) The in-sight straight leg and AiCombat's side-step dodge had no cliff check. Both have one now; the dodge uses the back-up probe on each side. Test: `ledgeguard.test.ts` 5/0, and 1/4 on a5075a1f7.
- **Leftover, not fixed in that pass:** the probe started 200 u above the last ground, so in a multi-storey interior an upper floor less than 200 u overhead could read as ground.

## Pass 76 (2026-12-04): finding 145's leftover; s1563

- **Fixed (engine and peer, OT3-1611):** the ledge probe now starts 96 u above the last ground (the walker's height band), plus at most the leg's own climb in that sample. An upper floor overhead is no longer read as ground. Host checks 22/0, and 2 of them fail on the old header.
- **s1563 (unrun):** an escort is recruited on Balmora's east bank and led over the Odai bridge and up the west bank's stairs to the upper town. It fails if the escort stands still for 30 s away from its destination, does not cross, does not climb, is reported as following nobody, or is dismissed. Plan test: `s1563plan.test.ts`.

## Pass 77 (2026-12-04): s1556 on the hotfix 9 proof (f694ab05)

- **Finding 146 (OT3-1615), fixed (engine).** s1556 failed both tries with no fabricant ask from either friend: PlaceItemCell (sotha_machine1) and PlaceItem (werestatue1/2script) built the actor locally on the client instead of asking the holder like PlaceAt. Now routed through the "spawn" note. Test: `placeitemactor.test.ts` 2/0, 1/1 on the old code. The scenario was right; it needs the engine rebake.

## Pass 78 (2026-12-04): s1557 and the rest of the hotfix 9 proof (f694ab05)

- **Finding 147 (OT3-1616), fixed (engine).** s1557 saw 0 of 10 vampires ordered, and nothing from Vampire_Aundae reached the server. The spell and base-stat orders need the puppet mark, which comes seconds after the cell's first frame, and the vampires' `done == 0` setup runs on that frame. The peer's vampires never had their kit. A change made before the mark is now kept and ordered at the mark (deferredorders.hpp). s1557 also booted into the lair before the join; it now boots in 2,19 and walks in. deferredorders.test.ts 2/0 (1/1 on the old code), s1557plan.test.ts 4/0 with the retail masters.
- **Other proof failures, not yet explained:** s1552 (both tries: B does not know the topic "delivery for llaalam dredil" after the credited 20, finding 085) and s1545 (A covers 0 px in B's frame, the fade family of s1546). s1559 failed once and passed on the retry (FLAKY).

## Pass 79 (2026-12-04): s1552, s1545 and s1559 on the hotfix 9 proof (f694ab05)

No new product finding; two scenario defects fixed, one flake left as a lead.

- **s1552 (OT3-1528, ae83495a7), scenario.** (1) "B does not know delivery for llaalam dredil" came from the scenario's own topic list: the `topics` command lists `journal(player).topics`, the topics ASKED about (s75), where an AddTopic unlock never appears, the talker's or a credited one. The server did credit the stage (`quest.party_credit_item` for B; the lane tables carry `eb_express.topics 20`). The run now reads `topicsApplied` as well (s428's receipt), and party credit logs `quest.party_credit_topics`, so the next run can tell "never sent" from "sent, not applied". Finding 085's fix is not disproved. (2) The hard failure, "sees almalexia" for 120 s: almaScript disables Almalexia while TR_MazedBand < 90, and the run never seamed that, so the peer disabled her as the chapel loaded. Both are now seamed to 90 before the move. s1552plan.test.ts 6/0.
- **s1545 (OT3-1538, 8c2033e0b), scenario.** Every frame of B's view showed the first-join tour modal ("You are in the world") over the middle of the screen, where A stands, so the mask measured the modal: 0 px, then 26 px. Not a fade defect. s1545 and s1546 now close the tour (`dismissTour`) before any frame.
- **s1559 FLAKY (lead, not fixed).** Try 1: "the server never committed the steal from A's view of the chest". The server log has one `container_seed_ask` (answered: no `container_seed_timeout`), then no container op of A's at all, and A's book at 59 s is `item.unexplained_increase`. So A's native take either never produced a ContainerOpRequest or was lost without a refusal. The first `chest:open` happens while the chest is still locked (before the `Unlock`), and the reopen keeps that watch (OT3-611). No client log of the failing try survives, so the race is not named. Next step: dump A's `[mp]` container lines on that timeout.

## Pass 80 (2026-12-04): s1559's flake lead; locks, keys and traps with two friends

- **s1559 lead checked (003d8fd31): not a stale watch.** A locked first open arms a watch (the server refuses it and sends no state); the reopen keeps it (OT3-611); the reopen's ContainerState rebases it; the take is still sent, whether the holder's seed matches the local roll or not (new Lua runner check). The server's `locked` refusal of an op was the only silent one; it now logs `world.container_op_locked`. s1559 also dumps A's `[mp]` container lines when the steal is not committed. The flake is still a lead.
- **Finding 148 (OT3-1617), fixed (client Lua, engine rebake).** A key unlock made before the 1 s lock poll had read the lock was never sent.
- **Read and no defect found:** a hand unlock (pick or key) and a trap disarm or spring are per character (OT3-381, finding 021). B stays locked and trapped, as in B's own game. Lead, not checked: a Lock spell from A changes the shared row and clears B's own hand unlock of that ref (`lock()` deletes `doc.unlocked[ref]`), so B finds a chest B opened locked again. Lead, cosmetic: a door A opened by hand swings only on A's screen (privateSwing), so B sees A walk through a shut door.

## Pass 81 (2026-12-04): pass 80's lock and door leads

- **Lead 1, Lock spell (OT3-1618, finding 149).** A friend's Lock never reaches the shared row (mayAlter refuses a human relock of content), so B's own unlock is safe; that is now asserted. The real defect was on the caster's side: their own unlock survived their own relock. Fixed (server).
- **Lead 2, door swing.** By design: relaying the swing to B would open a door that is locked for B. A visual-only swing needs engine work. Documented in 149.

## Pass 82 (2026-12-04): doors and load doors in the per-character world

- **Retail door scan** (scripts, dialogue results, door-attached scripts): every placed scripted door is a phase ref; no SetPos on doors. Details in 150.
- **Finding 150 (OT3-1619):** a party follower's cell body used the anchor's own rows (unlocks, takes, disarms) while the server judged the follower by theirs, and the anchor's lock fact beat the follower's own pick. Fixed (server).
- **Lead:** a follower's swing of a door locked only by the shared row (no content-table entry) is stored and relayed; harmless today, as the swing of a locked door needs the lock open on the swinger's engine.

## Pass 83 (2026-12-04): the hotfix 10 suite blockers; s1564

- **interiorrooms.test.ts (OT3-875), test defect.** OT3-1611 (1d715630b) added a third AiCombat ray (the side-step cliff probe), correctly room-filtered; the test pinned the count at 2. It now asserts that every AiCombat ray passes the actor.
- **restoredrill.test.ts (OT3-1620), drill race.** startServer answers /healthz before it logs `server.start`, the line `check_opened` greps; under a full-suite load the grep ran first. `boot` now waits for both.
- **s1564 (unrun, OT3-1619):** B follows A; A picks and empties Arrille's chest_small_01_gold_10; B's open gets no state, B's own pick opens it with all 10 gold, and it stays open and empty for B after B leaves and comes back.

## Pass 87 (2026-12-04): the hotfix 10 suite gate; rest and training

- **Suite gate** on the hotfix 10 snapshot of aa6169515: 5285 tests, 3771 pass, 1 fail, 1513 skipped. The one failure was mopbroken.test.ts (OT3-1621, 4af9ae17a): its retail counts read openmw/files/data/meshfixes/meshfixes.yaml, absent from a server-only copy (2437 repaired inverted normals instead of 2436). It now skips there. Test only.
- **Rest and training hunt:** nothing found.
- **Note, not a defect:** the cure check sees a plain Wait reported the same way as a rest (no bed); the hours it allows are the same, so no honest player is flagged.

## Pass 88 (2026-12-04): travel with a friend, werewolves, rest interruptions

- **Finding 151 (OT3-1622), fixed (server).** A party follow accepted after the leader had moved on landed the member wherever the leader went next, for the first trip's fare. The member now lands at the trip's end unless the leader is still in that cell.
- **Read, no defect:** a rest interruption's creature is spawned by the holder (waitdialog.cpp asks the peer); a witnessed werewolf transformation sets that character's own PCKnownWerewolf and bounty (OT3-348), and the peer's NPCs read the avatar's flag.

## Pass 89 (2026-12-04): s1565; rest with two friends; the Propylon Chambers

- **s1565 (unrun, OT3-1622):** A takes the strider, B is asked and waits, A walks through the nearest load door; B's yes lands B at the trip's end, not in A's new cell. Plan test `s1565plan.test.ts` 2/0.
- **Rest and wait with two friends, read, no defect:** a rest or wait moves only the rester's own offset (m7.ts personalRest, TimeOffset to the rester alone); the friend's clock and sky do not move. The peer's scripts that read GameHour were audited in finding 128.
- **Finding 152 (OT3-1623), fixed (client Lua, rebake):** the travel watch's 3 s tail turned an unbought Travel window plus a Recall, door or Propylon into a free party follow.
- **Propylons, read, no other defect:** index checks are per character, indices are per-character takes and loot, and no follow is offered through a chamber (details in 152).

## Pass 90 (2026-12-04): enchanting and spellmaking, flora, bounty and jail with friends

- **Finding 153 (OT3-1624), fixed (server):** a "Go to jail" taken out of a guard's arrest released the prisoner at the town's PrisonMarker, in the same exterior cell (all seven retail markers are outdoors), more than 5 s after the arrest's only stamp. It was refused as an unexplained same-cell teleport. An accepted bounty drop now explains one such jump within 30 s.
- **Read, no defect:**
  - Enchanting and spellmaking services: every one of the seven purse-paying modes is watched, and fees are paired with the payer's gold (OT3-668). Made records are minted per account (mp_spell_N, finding 050), and crafted items are explained as crafted. Soul-gem and Azura's Star emptying is believed as a recharge cause.
  - Flora: each character gets their own rolled copy of a plant (finding 137), regrowth after 30 days on their own clock (099, vanilla iMonthsToRespawn), and the Organic flag comes from the content (OT3-585).
  - Bounty: per character. Every retail script or dialogue lowering of PCCrimeLevel is spoken by a guard or a scanned fixer (BILL_MT_redeem_writs is started only from Guard-class infos; TGDiscountScript is commented out). Jail skill changes are at most a few points (Sneak and Security up), well inside the stat bucket, and falls are always accepted.

## Pass 91 (2026-12-04): s1566; the void reset; the jail release into another cell; the teleport audit

- **s1566 (unrun, OT3-1624):** proves 153. A guard pursues a player wanted for 2000 who waits 1200 u or more from Seyda Neen's PrisonMarker; the arrest window is read 8 s and "Go to Jail." taken; under sameCellJump enforce the release draws no refusal and no same_cell_jump sample.
- **Finding 154 (OT3-1625), fixed (server):** a fall into the void in an interior (the engine's lone reset onto a door destination into the cell) was refused as an unexplained same-cell teleport. A lone upward jump onto an entry of that interior (`server/src/core/interior-entries.json`, 1310 retail interiors, from `tools/interior-entries.mjs`) is explained, 6 a minute.
- **Finding 155 (OT3-1626), fixed (server):** 153's cross-cell twin: a release at a PrisonMarker in another cell after an arrest window read over 60 s was a door-link miss.
- **Audit of the honest teleports** against sameCellJump and doorLinkCheck: casts (Recall, Intervention), scrolls, quick keys, levitation, chargen, boats and striders, Propylons, the endgame, fixPosition. No other gap.
- **Peer image:** `interior-entries.json` sits in `server/src`, which the tier2 Dockerfile copies whole, and esbuild bundles it; no test reads it from outside `server/`. The build is unaffected.

## Pass 92 (2026-12-04): the observe-mode trust checks against honest paths

- **Finding 156 (OT3-1627), fixed (server):** an honest buy of an id given, dropped or put away within the hour was a redeclare. The merchant purse rise now explains the bought units.
- **Read, no defect:**
  - Encumbrance: the server has no weight check, so Feather, Burden and Fortify Strength cannot misfire.
  - Fortify Attribute/Skill, werewolf form: the client declares base values only (identity.lua), and the engine applies them as modifiers.
  - Level-up x5 multipliers: +5 to three attributes and +1 Luck fit the 15-point stat bucket and the 15-point implausible step, as do two quick level-ups (finding 039).
  - Skill books read by two friends at once: the skill bucket and the progress check are per player, and the engine's read flag is per player.
  - Fence and Thieves Guild sales: ordinary merchant barter, judged by the purse checks (OT3-585, OT3-668).
  - Alchemy batch brewing: brewed records are generated or minted ids (`crafted`), well inside the 9000 stack budget. Lead: a brew of a potion id that was given away within the hour is also counted as a redeclare (basis client_credit, observe). The fix needs the ingredients' fall paired with the brew; it is not done.

## Pass 93 (2026-12-04): brewing after a give; respawning creatures and corpses with friends

- **Finding 157 (OT3-1628), fixed (server):** pass 92's lead. A re-brew of a potion given away within the hour (the engine reuses the matching record) was a redeclare. The ingredients that left the pack now explain the brewed units.
- **Finding 158 (OT3-1629), fixed (engine + client Lua, rebake):** Dispose of Corpse deleted the client's copy of a shared actor for the session, so its respawn was invisible to the disposer.
- **Read, no defect:**
  - Corpse loot: one shared death row and a per-character looted copy (DECISIONS OT3-420, finding 069); a friend's loot of the same corpse is their own copy. The row and every copy go when the death is forgotten (liveDeaths), so a respawned actor never stands up with a looter's leftovers.
  - Respawn: on the shared world clock, paced by traffic (OT3-641), never on top of a killer still in the cell; levelled spawns re-rolled by the holder (OT3-664). Rest moves only the rester's own clock, so a friend's rest does not respawn a dungeon.

## Pass 94 (2026-12-04): the hotfix 10 proof run (4af9ae17): s1545, s1551, s1553; s1567

- s1545 (friend fade): a scenario defect. `Player->Cast "<spell>" Player` only selects the spell on the player (OpCast), so no frame ever had an effect. A now casts minted Chameleon and Invisibility spells, and B's puppet must carry each one before its frame. The mask is now A's box only, because the swaying tree tops put a solid A at 0.726.
- s1551 (Seyda border): a scenario defect. At y -70600 the border is the shore of the bay, with LAND below the water line, so A drifted in the water. The spots moved to dry ground at y -69250, checked against the ESM's LAND.
- s1553 (barter crate): a real defect, finding 159 (OT3-1630). The server row written on cell entry was wiped by the Barter window's first resolve().
- s1567: written for finding 158 (dispose of a corpse, then the respawn), with a TEST_HOOKS button hook. Unrun.

## Pass 95 (2026-12-04): s1555's relog step on 4af9ae17 (finding 117 again)

- **Finding 117 (OT3-1580), third fix (client Lua, rebake):** the pre-restore hold stopped the report of Therdon2Script's pre-Welcome Disable, but the engine kept Therdon2 disabled. A's own disable and enable had cancelled out (no fact), so the cell state named him neither way and nothing put him back. A dropped toggle is now undone on the engine unless a network apply already set the ref.

## Pass 96 (2026-12-04): s1564 and s1481 v7 on 4af9ae17

- **Finding 160 (OT3-1633), fixed (client Lua, rebake):** s1564's take was never sent because the seam's moveInto out of an unresolved chest was undone by the engine's delayed resolve(). This is also s1559's flake lead. Product side: a delta applied to a chest nobody here had opened (and on the peer) was undone the same way.
- **s1481 v7 (OT3-1578), not resolved:** no ScriptEffect reached the server in the whole run (zero world.script_effect or script_order lines), so the cast order died on A's engine or in its note queue. The class (matchmakefons = client), the scope plumbing and the puppet flag all check out by reading. The leg now reports A's mpTestRunResult, Dialogue error and script note lines when it fails.

## Pass 97 (2026-12-04): sweep of finding 160's class (unresolved stores)

- **Finding 161 (OT3-1634), fixed (client Lua, rebake):** applyInvDeltas removed from unopened (unresolved) chests without resolving them. Every other remove/moveInto checked: actors are not affected (resolve acts only on containers), adds resolve first in the engine, and the peer has no C++ container apply.

## Pass 98 (2026-12-04): s1568 for the lazily filled container class; summons, bound items, Solstheim

- **s1568 (OT3-1635), written, unrun:** findings 159-161 end to end with two friends in Arrille's Tradehouse (a friend's take from a sack B never opened, a quest's removal from an unopened cupboard across A's relog, a crate sale across a relog and for the friend). Plan test `server/test/s1568plan.test.ts` checks the refs against Morrowind.esm.
- **Read, no defect (summons and bound items):**
  - A summon is its summoner's hand on every body (avatar.lua pvp.ownerOf via mp.summonerOf): its blows on a friend are vetoed unless the pair may fight. A party friend's stray blow on it is a friendly hit (finding 018's engine rule: the summon sides with its summoner's avatar). Summons follow through doors (084, 107), take their summoner's phases only for world summoners (OT3-805), and an expired summon (count 0) is pruned (OT3-751).
  - A conjured bound item never reaches a doc (identity.lua, playerstate isConjuredBound), so a trade or mail offer of one is refused not_held; the engine refuses to drop it or put it in a container; a relog keeps the item under it (133).
- **Read, no defect (Solstheim):** every Thirsk mead-hall toggle (thirskbuilder, thirskdudes, thirskrubble, meadscript, meadhallhead, svenjaoutside, thirskrepair with its two planks c:19354/19355, thirskfixed, thormoorthirsk) and the Skaal village's attack refs (greathall werewolves, Tharsten, Rigmor's doors) are client-class, journal-read and phase refs in a fresh scan, so each character sees their own Thirsk and their own village. MeadScript's `StopScript MeadScript` from a local script is a vanilla no-op on every engine alike.

## Pass 99 (2026-12-04): the Tribunal fabricant attack, Raven Rock's construction stages

- **Found and fixed: finding 162 (OT3-1636).** Baro's ship mirrored a phase ref on the peer (above).
- **Read, no defect (Raven Rock stages):** every colony_*/colonyfactor*/colonyserv* toggle (houses, constructions, trees, smithy, trader, dock, torches, Veresa, the mine door) is client class on ColonyState/ColonyService: each friend sees their own stage's buildings.
- **Read, no defect (TR_MHAttack, Plaza Brindisi Dorom):** TribFabAttackCheck and the fab_attack_* scripts (creatures, rubble, statues, fountain sound, guards' lines) are client class, the 8 attackers phase refs, the start day a running global script's local (kept per character, OT3-278). The GetDeadCount >= 4 gates are the party's tally (OT3-319). Open lead: two friends NOT in a party splitting the 4+4 kills each stay under 4 (by design of OT3-319, not filed).

## Pass 100 (2026-12-04): pass 99's TR_MHAttack lead

- **Finding 163 (OT3-1637), fixed (server).** Pass 99's open lead is real: the fabricants are phase copies, but two unpartied friends with the same facts share one phase. A kill was every witness's `dead` fact while the tally (OT3-319) was the killer's, so a split stranded both. The copy's death now goes to the kill's owners only. Test fails on the old code.
- Not done (time-box): generalising finding 162 to other world-classed scripts reading a per-character ref (GetDisabled/GetDeadCount/GetItemCount) via a scanner pass. Next pass.

## Pass 101 (2026-12-04): finding 162 generalised; s1569 for finding 163

- **Finding 164 (OT3-1638), fixed (tables, peer rebuild):** a scan of every world-class retail script reading a phase ref's state found IgnatiusScript2 (MS_BattleBots2) tallying the character's bots on the world count. The other hits (SothaImperfectDoor, drowned, ResurrectHaunt) are no defect; DruleneScript (Corky's follow gate) is an open lead for a harness run (table in the finding file).
- **s1569, written, unrun:** finding 163 end to end (two unpartied friends split TR_MHAttack's fabricants in Plaza Brindisi Dorom).

## Pass 102 (2026-12-04): pass 101's DruleneScript lead; dialogue filters

- **Finding 165 (OT3-1639), fixed (tables, peer rebuild):** druleneScript read the original Corky on the peer, never the character's follower copy. The scanner's followWatch rule makes it client class (retail diff: that script only). Low severity: in vanilla, Drulene's "He's doing fine" line shadows the offer too, so no scenario.
- **Read, no defect:** dialogue filters on per-character refs run on each client against that character's own state. The server judges no INFO filter for credit.

## Pass 103 (2026-12-04): cliff guard observability; s1570

- **No new finding.** The cliff guard's missing give-up (doc 145, still open) is now visible live: a peer walker standing > 20 s at a cut leg logs `cliff stand on peer` (rate limited to one per walker a minute), counted as `opentes3_cliff_stands_total` (81c714abb). Host C++ driver 33/0, ledgeguard + cliffstands 8/0, tsc clean. Needs an engine rebake.
- **s1570, written, unrun:** AiTravel along Ebonheart's south brink (a real terrain cliff from LAND 1,-13) arrives both ways without a stall, a fall or a stand line.

## Pass 104 (2026-12-04): faction first contracts with two friends (Morag Tong, Fighters Guild, Thieves Guild, Legion, Great Houses)

- **No new finding.** Read against the retail tables (story-kills, phase-quests) and the kill-credit code (killeffects.ts, worldstate.ts actorDeath, phase/fork.ts sharedDeath).
- **Writ target killed by a friend without the writ (MT_WritOran and the 15 other writs, FG bounties):** not a story actor (DEFAULT_STORY_ACTORS), so A may kill it. A townsperson (Fight < 80) forks on the first blow: the death is private to A. A hostile one dies in the shared world as a `reset` death: A keeps a `dead` fact and a tally of 1 (A's own later writ reads "already dead" through bill_mt_writ*, as in vanilla); B's tally is untouched and the body stands again for B after about four real minutes (UNIQUE_RESET_HOURS, held while a fighter is in the cell). B's quest is not broken.
- **Rewards:** writ and bounty pay-outs are dialogue results on each client: per character.
- **FG_RatHunt split by two unpartied friends:** each keeps only their own kills; the friend's kills stand again after the reset, so neither is stranded for good (unlike finding 163's phase copies). Partied friends share the tally (OT3-90).
- **Licence scan:** every story-kills actor with no stage below its kill index (the B1-B8 kill lists, the hortator councillors, tr_dbattack's assassins) is either not an operator story actor (no licence needed) or one by design (crassius curio, nibani maesa, sul-matuul: OT3-164). No defect.
- Open lead, not filed: crassius curio is unhurtable for everyone (an operator story actor whose only kill stages, b6_*hort 5, are the quests' first stages), so the vanilla Hlaalu hortator route of killing a councillor is closed for him. That is a product call on OT3-164, not a friends defect.

## Pass 105 (2026-12-04): a friend kills the bounty target; the Dark Brotherhood attacks with two friends

- **s1571 written (unrun):** B (no contract) kills Dura gra-Bol (FG_OrcBounty, AIDT fight 30: a townsperson,
  so B's first blow forks her; a shared death would be a 2 h `reset`); A's tally stays 0, A finds her
  standing, kills her and Eydis pays (INFO 1315817146980114093: journal >= 10, Dead >= 1). node --check only.
- **Finding 166 (OT3-1640):** TR_DBAttack 10 was party-credited (writer: db_assassinScript OnDeath, not the
  GetPCSleep script). Fixed in sleepStages. The rest of the DB review: no defect (see 166).

## Pass 106 (2026-12-04): pass 105's dart leftover; pickup stages on private items

- **Finding 167 (OT3-1641), fixed (tables, peer rebuild):** TR_DBAttack 20 stayed party-credited because its
  second writer, dbdartScript, is dead code (unreferenced); sleepStages now ignores writers nothing runs.
  Retail diff: only tr_dbattack 20 joins `dreams`.
- **Hunt, no other defect:** no other retail stage is written by a pickup of an item carried only by
  script-spawned actors. Not covered (time-box): items in own:<world> loot containers.

## Pass 107 (2026-12-04): pickup stages on per-character container copies; Ashlander camps and Sixth House

- **Pass 106's lead, no defect.** Retail scan (scan-quests `load` on play/mwdata): every journal-writing script that
  is attached to an item held by a container, or that tests GetItemCount on such an item. The real pickup writers
  are DrothDagger (MS_EstateSale 30, `com_chest_02_thendas1`), hircinekeyScript (BM_WildHunt 50,
  `com_chest_01_hircine`), totemScript/totemchestScript (BM_Ceremony1 30, `chest_clawfang_unique`),
  lycanthropycure (already a `body` stage, finding 110) and vamppapersScript (MS_VampireCure 10, OnActivate on a
  placed book). Each is gated only on the writer's own journal (`< N` / `== N-10`) or a story global that credit
  copies (finding 087: Droth_var), and every container is a per-character copy (DECISIONS OT3-82), so a credited
  friend still finds their own item and nothing later needs the pickup to run again. Party credit moving a friend
  to "I found it" is the ordinary co-op share, not a strand. The rest of the hits are shrines, cauldrons and
  donation checks (common items, not pickups).
- **Ashlander camps, read, no defect.** B1-B4's "kill" stages (sulMatuulNoLore, NibaniMaesa, UrshilakuKill and the
  other camps' twins: B*_Kill 1, B8_Failed_Nerevarine 1) are OnDeath writers; creditParty never starts a quest
  a member does not have, so a friend's murder never fails a member's trial (097 already notes B8 is the
  killer's). B2_AhemmusaSafe 40 (mirpalfollow: Sinnammu Mirpal reaches Ald Daedroth) is a follower-package
  stage on the character's own follower copy. All_Nerevarine (B8_All_Nerevarine 50) is client-run and reads
  the character's own four journals.
- **Sixth House, read, no defect.** dreamer_talkerEnable (the street dreamers) is client-class and enables per
  character at A2_2_6thHouse == 50 exactly (vanilla's own gate: a character past 50 before the cell loads
  never sees them, as in single player). sleeperScript is client-class (reads the player); A1_SleepersAwake 3
  is already a dream stage (108).
- **Not covered (time-box):** the Ashlander camps' per-character disposition after a friend's crime in camp
  (a shared NPC's disposition vs each character's), and Zainab's B3 bride escort (Falura Llervu's cage key).

## Pass 108 (2026-12-04): pass 107's leftovers (Ashlander camp crimes, Zainab's bride) and crime witnesses between friends

- **Ashlander camp, a friend's crime, no defect.** Ashlanders are ordinary witnesses on the peer: an avatar's
  crime goes through mechanicsmanagerimp.cpp's avatar branch (OT3-504), so the disposition change is kept toward
  the criminal only (MWMP::noteWitnessCrime / witnessCrimeDisposition, read by getDerivedDisposition), the extra
  Fight is a per-avatar grudge (MWMP::addAvatarGrudge), never the shared NPC's base Fight, and the remembered
  crime id is per character (paying settles only that character's). A friend who did nothing keeps the camp's
  normal disposition and is not attacked. An assault forks the NPC for the attacker and their sharers
  (fork.ts, OT3-540); a murder is the killer's (097, B8_Failed_Nerevarine).
- **B3 Zainab bride (Falura Llervu), no defect.** Savile Imayn's results AddItem the cage key and addtopic
  (per character); the cage is a hand unlock (per character, OT3-420). FaluraScript is a client-run follow
  watcher (GetCurrentAiPackage / GetAIPackageDone / GetPCCell "Zainab Camp, Ashkhan's Yurt" -> Journal 47 and
  AiWander): the follow order forks Falura for the escorting character (escort.ts) and the AiWander converts
  the escort to an at-rest `moved` fact there, so a friend still finds her in the cage and buys their own.
  "Falura Llervu"->Disable is only the debug "for Ken" script.
- **Crime witnesses between friends, no defect.** A steals in a shop with B beside: the theft is judged on
  A's client; the witness's fight is claimed to the holder naming A only (actors.noteCrimeCombat, `combat = me`),
  the "Thief!" shout is about A (OT3-510), the bounty is A's (crime-law F7), the shopkeeper's disposition change
  is toward A only (OT3-504), and a guard chasing A never arrests B (015). A forked or moved copy of the witness
  is the original ref on A's client (variants live only on the peer), so the claim's address holds.
- Notes only; next finding 168.

## Pass 109 (2026-12-04): the browser half, GPU loss and leaving the page

- **Finding 168 (OT3-1642), fixed.** A lost WebGL context or WebGPU device reloaded the page without setting
  `__omwAllowLeave`, so the page's own "Leave site?" guard asked first; Cancel stranded the player on a dead
  canvas. `window.__omwGpuReload` now marks the reload deliberate and waits up to 5 s for the save flush.
- **Read, no defect:** a hidden tab (the server's `vis:` keeps the client idle-not-gone, busy.ts bounds it, the
  frame pump takes over from rAF); a reload or Back mid-barter (finding 040 settles it), mid-trade (OT3-953
  suspends it) and mid-dialogue (dialogue locks are released on disconnect); chat and page dialogs take focus
  only on the player's own action.
- Next finding 169.

## Pass 110 (2026-12-04): browser half: save/load, console, keys, screenshots, audio

- **Finding 169 (OT3-1643), fixed:** online save, load, New Game and the death load prompt were open
  during a reconnect window (the guards read the socket's Joined state).
- **Finding 170 (OT3-1644), fixed:** the screenshot key wrote into IndexedDB; now a download.
- **Read, no defect:** the console is refused for the whole online session at its one opener
  (actionmanager.cpp, `OPENMW_MP_URL`; closing still works), and the Lua console rides it. The page
  swallows F5, Ctrl+R, Ctrl+S and Tab (capture listener, preventDefault only, so the engine still sees
  them: F5 is the quick-save key); Ctrl+W/tab close meets the beforeunload guard; the first Esc in a
  pointer lock is the browser's (hint shown; Keyboard Lock in fullscreen). Rebinding goes through
  the engine's own bindings (035 covered the one page key). Audio: every AudioContext is tracked and
  resumed on the first gesture and by a 2-min pump after interaction; a context made later is resumed
  by the next gesture or pointer lock.
- Next finding 171.

## Pass 111

- Review of pass 110 (OT3-1644): the screenshot hook got a bare file name, so it did nothing (the
  older screencapture.cpp block made the download and never unlinked). Full path now, one download
  path; emasm-args scans MAIN_THREAD_(ASYNC_)EM_ASM. Threading checked (sync proxy to the browser
  main thread; main-thread waits run the proxy queue). Finding 170 updated.
- Finding 172 (OT3-1646): mid-MessageBox locals of asking activators were filed. Read with no other
  defect: passage/ice wall/power box re-ask on activation. Propylon indices and guild teleport pads
  use no MessageBox menu. Shrines left to finding 171's agent.

## Pass 112

- 171 against 172: retail has 48 SCPT records that poll GetButtonPressed (84 calls). 171's scanner
  found 45; the misses were cavein_script (value set before the box), MessageTest and playScript
  (elseif wait). Finding 173 (OT3-1647) closes the gap: 48/48.
- 171's open item, the 6 s window: finding 174 (OT3-1648), cavein_script's countdown. The watch now
  stays open while the script moves (cap 60 s).
- s1572 (OT3-1645): the Fort Frostmoth altar after a slow answer plus a relog, and after a relog over
  an open box. Unrun.
- Next finding 175.

## Pass 113

- Plane: OT3-1645 was in Backlog; moved to Awaiting Bake/Sweep. OT3-1640..1648 otherwise there.
- s1572's ref checked in Bloodmoon.esm: refnum 12421 in the Frostmoth shrine is Furn_imp_altar_cure_01;
  :2 is the scan index, :3 the live rekey. Comment fixed.
- Finding 174's doc states the scriptClasses modes (server default off; template and DECISIONS-V2 on;
  live value for the coordinator to confirm).
- Finding 175 (OT3-1650): CellChanged re-arm locals were filed and replayed. Activator timer sweep in
  the 175 doc: nothing else outlives 174's 60 s cap.
- Next finding 176.

## Pass 114

- scriptClasses on live: decision note [scriptclasses-live.md](scriptclasses-live.md). Live runs off (the config
  check's WARN in every deploy log); 061's proof run never ran; only the self-switching sc scenarios and s1341 passed
  with it on. Recommendation: turn it on in the deploy that carries 171-175, after 061's run on those images.
- s1573 (finding 175: the Gnisis secret shrine sinks after a relog) and s1574 (172/173/174: a Bamz-Amschend cave-in
  asks after a relog over an open box, takes one satchel, stays spent). Unrun; s1573plan.test.ts 4/4 on retail.
- No new finding. Next finding 176.

## Pass 115

- 061's proof run prepared for the coordinator (after the hotfix 11 bake): `~/opentes3-work/scriptclasses-proof.txt`
  (061's list + s1572-s1574; s170/s241 via run-fresh-install) and `~/opentes3-work/scriptclasses-proof.sh <sha>`
  (pinned sweep worktree, HARNESS_SCRIPT_CLASSES=1, 1 lane, no retry, GPU intel, logs `logs/sc-proof-<sha>.out`).
  `bash -n` only; not run.
- The 150 'both' scripts checked for double effects with the table on: 122 unreferenced (dead content, no record, start
  or name anywhere) + 28 ambient (sounds, banner). None can run twice. Notes in scriptclasses-live.md. No finding.
- Next finding 176.

## Pass 116

- Solstheim early game (the maintainer is at Fort Frostmoth), read against a fresh scan of the retail load order:
  - **BM_Smugglers (Carius).** The companion pick is two speakers' questions in "assist you" (Saenus Lusius answer 1
    -> 30 + LuciusChosen, Gaea Artoria answer 3 -> 35 + ArtoriaChosen), so choicesAndChains never grouped 30/35. A
    scanner change that merges one topic's same-filter questions from different speakers was tried: it adds exactly
    BM_Smugglers [30, 35] and MV_MissingCompanion [30, 31, 35, 36] and nothing else. Reverted: neither stage is
    finishing, and 094's rule credits an open (non-ending) answer to an undecided member on purpose (the
    MV_InnocentAshlanders 30 case in questcredit.test.ts); a member who picked 35 is never moved (30 < 35). Policy,
    not a defect. Stage 100's ArtoriaChosen/LuciusChosen 2 are the companions' own greeting scripts, not the writer's,
    so they are never passed on. cariusgoneScript's doOnce and the Falx Carius disable are the character's own.
  - **Raven Rock (CO_*).** ColonyNordEquip (CO_13a 25) reads the five Nords' `*equip` locals: all in member-reads.json
    (cell -20,17), replayed by 117's path. ColonyEstateTimer / ColonyReportTimer are client-class global timers on the
    character's own days. Already covered by 056/061/087/093.
- No new finding. Next finding 176.

## Pass 117

- **Test-hook compile check (lesson of 48cfd86a1, fixed in 4c0a90046).** `~/opentes3-work/bin/syn-hooks.sh <tree> <file>...`
  (outside the repo, beside syn.sh; its includes are kept in `~/opentes3-work/syn-inc/`: the emscripten stub, the
  emdawn webgpu headers and SDL 2.30.9's public headers). It runs host `g++ -fsyntax-only` on each file twice, without
  and with `-DOMW_TEST_HOOKS`; a `.hpp` is compiled alone (a unit that includes only that header), which is what catches
  an inline body using a type the header only forward-declares. No docker, no build lock. Checked: 48cfd86a1's
  container.hpp fails exactly as the bake did (`container.hpp:37:78: invalid use of incomplete type 'const class
  MWWorld::Class'`); every header under openmw/apps/openmw with an `OMW_TEST_HOOKS` block passes both ways on the
  current head.
  - **Agent brief note:** an agent that touches engine C++ runs
    `~/opentes3-work/bin/syn-hooks.sh <worktree> <every .cpp/.hpp it changed>` before committing, and every line must
    read `ok`. A test-hook body goes in the `.cpp`, never inline in the header.
- Solstheim, pass 116's open items, read against the retail scripts:
  - **Skaal village (BM_SkaalAttack).** skaalwere1-6Script's WerewolfDead tally and wereskaalScript's
    GetDeadCount/Player->AddSpell are the kill-counter and death-state cases already handled (036, 054, 110, 163, and
    worldstate's OT3-1430 path); the werewolves' journal-gated Disable is effectcheck's base-state case (116). No defect.
  - **Thirsk (BM_MeadHall, BM_Trial).** ThirskRubble, ThirskBuilder, thirskdudes and meadhallhead are journal-gated
    Enable/Disable on the reader's own journal (116's member-gated path). No defect found on reading.
  - **Gandrung Caverns (BM_Smugglers).** smugScript's OnDeath `smugDead + 1` and smugdeadScript's `smugDead >= 5 ->
    BM_Smugglers 97` are the 036/163 tally (the killer's OnDeath write counts; witnesses are credited by 163);
    smugcheckScript's GetDistance stage is the reader's own. The smugglers' containers are ordinary per-character loot.
    Not run in a harness this pass.
- No new finding. Next finding 176.

## Pass 118

- **Latent compile breaks.** syn-hooks.sh over all 31 engine .cpp/.hpp changed on OpenTES3 since 2026-12-03 (test
  files aside), with and without OMW_TEST_HOOKS: all ok. engine.cpp / statemanagerimp.cpp needed an ICU stub and
  mwscriptbindings.cpp / mwmp/luabindings.cpp the sol3 include: both now in syn-hooks.sh (`syn-inc/stub/unicode`,
  `-I openmw/extern/sol3`).
- **Bloodmoon's Hunt with friends.** Hircine's hall, the aspect choice and kill (066, 171), Carius/Heart-Fang OnDeath
  (066's rule), Mortrag gates and keys (earlier passes), Karstaag's trolls and krishcount/trollsdead (the 036/163
  tally), bloodmoonScript's moon (per character): no new defect. **New: 176** (OT3-1652): NPC BecomeWerewolf from
  client-class scripts never reaches the peer. Not fixed this pass (time-box); plan in the file.
- Next finding 177.

## Pass 119

- **Fixed 176** (OT3-1652): BecomeWerewolf / UndoWerewolf from a client-class script on a peer NPC is now a
  `werewolf` script order (engine note, objects.lua, server scriptorders.ts once per change, holder mp.setWerewolf).
  Tests: scriptorders.test.ts, Lua runner (4352/0), syn-hooks ok. Scenario s1575 written, unrun. Needs an engine
  rebake (C++ + client Lua) and a peer rebuild (peer C++ binding + server).
- Next finding 177.

## Pass 120

- **176 follow-up** (OT3-1652): the werewolf form now rides the actor stream. The holder's equipment beat
  (actors.lua) sends `ww` on ActorEquip (true while a wolf, false once after; in the equip fingerprint, so a turn
  sends at once and catchUpCell re-sends it to a newcomer); the server relays only a boolean `ww`; a puppet calls
  types.NPC.setWerewolf only on a change, before the slots. Tests: actor.test.ts (non-boolean ww dropped: fails
  before), Lua runner (4359/0, MP_ActorEquip ww checks). s1575 adds a late-joining friend C. Lua + server only: an
  engine rebake (client Lua) and a peer rebuild (server) carry it; no C++.
- Next finding 177.

## Pass 121

- **Audit of actor-mutating script ops on peer NPCs** (generalising 176): table in 177's file. Forwarded: items,
  AI, combat, AI settings, stats, spells, cast, resurrect, werewolf, moves/poses, enable/lock, disposition. Not
  forwarded and used by retail client-class scripts on NPCs: Drop (fixed), SetScale (spriggans) and
  ForceSneak/ForceRun (Fargoth, Baslod, Uryn): cosmetic, each client runs them itself, left.
- **New and fixed: 177** (OT3-1659): a freed slave's Drop of its bracers is a `drop` order; holder `mp.dropItem`.
  Tests: scriptorders.test.ts (fails before), Lua runner 4363/0, syn-hooks ok. Needs engine rebake + peer rebuild.
- Next finding 178.

## Pass 122 (2026-12-04)

- **s1576 written (unrun)** for 177 (OT3-1659): S'Vandra (Hlormaren, Dome; ESM: slaveScript, slave_bracer_right
  only), A frees her (mvar slaveStatus 3), drop order forwarded, both see the bracer, B takes it, gone for A.
- Plane: OT3-1652 and OT3-1659 already "Awaiting Bake/Sweep".
- **Audit, the other direction** (world-class script effects that stay on the peer): table in 178's file. Sound,
  Say, MessageBox, enable/lock/position, actor state: relayed. Not relayed: PlayGroup/LoopGroup and member writes.
- **New and fixed: 178** (OT3-1660): the Sotha Sil lever-doors and the Dome light/steam scripts are client class.
  Test sothalevers.test.ts (fails before), tsc 0. Needs a peer rebuild (tables).
- Next finding 179.

## Pass 123 (2026-12-04)

- **s1577 written (unrun)** for 178 (OT3-1660): act_sotha_lever1a (Outer Flooded Halls) opens act_sotha_pre_door1
  on the puller's engine; the Dome red light (sothalightScript) goes out with machine door 1 open.
- **Generalised 178 with the scanner:** every world-class script with PlayGroup/LoopGroup or another object's
  member write. **New and fixed: 179** (OT3-1661): frelenecelldoor, hircinechestscript, bill_gts_cursed_chest,
  bardoor1script fed client-class readers; now client class. drowned/sprigganeffect cosmetic, left.
  Test peermemberwrites.test.ts (retail, fails before), tsc 0. Needs a peer rebuild (tables).
- Next finding 180.

## Pass 124 (2026-12-04)

- **Risk review of 178/179** (17 scripts moved from world to client class): does any of them do something that
  ran once on the peer and would now run once per friend? Verdicts, all **safe**:
  | script | does besides the fix | verdict |
  |---|---|---|
  | sothalever1-6, 8-11 | PlayGroup on itself and its door, its own `state`/`move`, the door's `.state` | safe: per-engine view; no item, journal, spawn |
  | sothalightscript | Enable/Disable of the red/green light activators by machine door state | safe: idempotent, reported as the character's fact (party: the anchor's world, partyphase.ts) |
  | sothasteam1/2script | Enable/Disable + PlayGroup of itself | safe: same |
  | frelenecelldoor | per-frame copy of GetLocked into Frelene's doorLocked | safe: pure local |
  | hircinechestscript | Heart-Fang's fangtalk 1, Activate (opens the chest) | safe: the chest's loot stays the server's container path; the AddItem/BecomeWerewolf are in heartfanghuntScript, already client class and unchanged |
  | bill_gts_cursed_chest | MessageBox, corpses Disable, guardians Enable + getimBoy, its doOnce, Activate | safe: Enable of placed refs (no PlaceAtPC, nothing spawned twice); a second friend's Enable of a standing guardian changes nothing and is not reported; a dead one stays dead (dead outranks enabled) |
  | bardoor1script | its door1open, the assassin activator's doorcheck, Activate | safe: doorcheck only makes barAssScript (client) wait |
  No AddItem, Journal, StartScript, PlaceAtPC/PlaceItem, Kill, SetHealth, StartCombat or player stat op in any.
  Note, not a defect: the levers' doors stay shut on the peer, so peer NPCs cannot path through a door a player
  opened (same as the OT3-943 levers; the Clockwork City machines are not behind them).
- No new finding. Guard test `server/test/movedclient-sideeffects.test.ts` (retail): the 17 stay client class
  and carry no per-friend-duplicating op. tsc: clean for it; 2 errors already on the branch in puppet-mirror-effects.test.ts (OT3-1538, line 56: string | undefined).
- Next finding 180.

## Pass 125 (2026-12-04): one-shot activator locals across a relog; Mournhold side quests

- **Pass 124's open item, verdict no defect.** A client-class activator's doOnce is the character's own:
  the activation watch (quests.lua onActivate, 6 s, extended while moving: finding 174) and the own-cell
  watches (armOwnCellWatches, every client-class scripted ref in the cell) relay it, the server files it
  (storeCharMemberVar) and every cell entry replays it, as a vanilla save keeps locals. Only menu-wait values
  are kept out (finding 171/172), and the scanner's menuLocals never takes a doOnce (menuwaits.test.ts).
  bill_gts_cursed_chest sets doOnce in the OnActivate frame (MessageBox with no buttons: not a menu wait), so
  after a relog the chest opens normally and never raises the guardians again; the guardians' getimBoy is
  covered by the own-cell watch (BILL_GTs_Skeletal_Guardians is client class).
- **Museum of Artifacts:** Torasa Aram's 33 locals and the 32 display scripts (Museum*) are all client class
  (reads-player); each display reads that character's own Torasa local. No finding in the time-box.
- **Finding 180 (OT3-1663), fixed (engine):** fab_cent_fight_watch's PlaceItem of the LEVC
  `in_dwe_all_tribunal` (Hearthfire Hall) was placed locally: isActor() is false for a levelled list.
  holderActorRecord rolls it and routes the creature. placeitemactor.test.ts 4/4, syn-hooks ok.
- Not done (next pass): Great Bazaar merchant stock per character, Dorom/Plaza Brindisi fights
  (MatchMake*, SadriFight, karrod*), Godsreach houses; peer-side `cellChanged` in the world-class
  fab_cent_attack/fab_cent_fight_die (they read the watcher's per-character fight_state).
- Next finding 181.

## Pass 126 (2026-12-04)

- **OT3-1663** (finding 180, 1568b44d8) moved to Awaiting Bake/Sweep.
- **Tests fail small (OT3-1063 hygiene):** `assert.match` / `assert.doesNotMatch` print the whole input on a
  miss; 396 server tests matched whole C++/Lua sources with them (ledgeguard.test.ts dumped aipackage.cpp).
  New `server/test/srcassert.ts` (`srcMatch`, `srcNoMatch`): size, the longest matching pattern prefix and one
  160-char excerpt at the first mismatch / forbidden match. Every call in server/test was rewritten to it;
  `srcassert.test.ts` proves a miss on an 800 KB input gives a message under 1000 chars with the right line.
- **Finding 181 (low, verdict only):** fab_cent_attack / fab_cent_fight_die (peer) read the client-class
  watcher's fight_state, always 0 on the peer: the kill-on-return never fires. Recommended: leave as is.
- Not done (next pass): Great Bazaar per-character stock, Plaza Brindisi Dorom fights (MatchMake*,
  SadriFight, karrod*), Godsreach houses; the audit lead of 181 (world scripts reading client-class locals).
- Next finding 182.

## Pass 127 (2026-12-04): world scripts reading client-class locals

- **Finding 181's lead, done:** retail has four world-class scripts that read a local of an object carrying a
  client-class script: the fab_cent trio (181, leave) and weatherpowerscript.
- **Finding 182 (OT3-1664), fixed (tables):** weatherpowerscript is client class; guard test in
  peermemberwrites.test.ts.
- Not done (next pass): Great Bazaar per-character stock, Plaza Brindisi Dorom fights (MatchMake*,
  SadriFight, karrod*), Godsreach houses.
- Next finding 183.

## Pass 128 (2026-12-04): Mournhold carried items

- **Finding 183 (OT3-1665), open, verdict only:** SadriFight (client class) arms Golena Sadri with 50 arrows on
  the clients only; the peer's fighting copy keeps 1. Retail audit: the only such site.
- **Read, no defect:** Great Bazaar stock (shared by decision), MatchMaker suitors (per-character moves),
  Karrod duel (s714). See 183's doc.
- Not done (next pass): Godsreach houses; a fix for 183 if wanted.
- Next finding 184.

## Pass 129 (2026-12-04): Golena's arrows, Godsreach houses

- **Finding 183 (OT3-1665), fixed:** a client-class AddItem of a weapon/ammo on a living puppet is also an
  `arm` order; the holder's `mp.armItem` tops the peer actor up to the count, never above. Needs an engine
  rebake and a peer rebuild.
- **Read, no defect: Godsreach and the Mournhold manors** (scripts on refs in `Mournhold, Godsreach` and the
  House/Manor cells, classes from a fresh scan-quests run): enoScript, DrothCopy, Alen_note (journal-gated
  enable/disable: per-character `disabled` facts), DrothGeon, SalasDead, WarlordOren, velnyaWalkScript's
  OnDeath (client OnDeath journal on a peer actor, the kill-credit path), SadriDoor / SadriTadera (OnActivate
  journal, per character), GavisScript (client class: the summons' Enable/Disable and the door Lock are
  per-character ref facts, the MS_Summoner fight runs on the peer's enabled creatures for that phase),
  velnyaWalkScript reading `"taren andoren".walkstate` (both client class: same engine, no split),
  ThendasTravel (world class, walking only). Ignatius, Thrud and High Pockets already have findings
  (119, 130, 118).
- Next finding 184.

## Pass 132 (2026-12-04): finding 185's scenario, Solstheim faction quests

- **s1578 (unrun, OT3-1668):** finding 185's harness proof. hircine2Script's pre-OT3-792 dummy locals (speech 11,
  messageon 1) are seeded in the Huntsman's Hall's shared `world.db` row before anyone enters (the cell is read
  lazily), `[sharing] scriptClasses` on; a fresh character's engine must not read speech 11, Hircine's box must come
  (85), and the row stays (send-time filter). Plan test `s1578plan.test.ts` (fails before).
- **Read, no defect: Bloodmoon faction quests** (retail scripts dumped from the ESMs, classes from a fresh scan):
  - Raven Rock (East Empire Company): ColonyMineBoulder1/2 (ColonySide + CO_8/CO_8a gated Disable), ColonyRoot1/
    RootTimer (CO_10), ColonyConstans (CO_9 / CO_12a Enable, its `enabled` latch is a client-class local: 185's
    filter keeps a pre-11-28 shared copy out), ColonyRugTrap (OnStanding cast and the cross-ref
    `"Constans Atrius".rugtrap` write, both client class: the writer's own record), ColonyShipwreck, ColonyEquipBag,
    ColonyStalhrim: all client class on phase refs, journal or story-global gated, so per character.
  - Thirsk (BM_MeadHall, BM_Trial): ThirskCorpse's `SetHealth 0` on the old chieftains at BM_Trial >= 100 is a
    captured script kill (OT3-799 path: the reader's own `dead` fact); UdyrfrykteDead's OnDeath journal 40 is the
    client OnDeath-on-a-peer-actor kill-credit path; ThirskSvenjaDeath / ThirskUdyrfrykte are unreferenced in retail.
  - The Skaal's Rite of the Wolf Giver is s1463/s1465 and findings 071/176; the spriggans (ColonySpriggan1-4) are
    124/175/177.
- No new finding. Next finding 186.

## Pass 133 (2026-12-04): the main quest's middle with friends (B5-B8: the Hortator votes, the Nerevarine trials, Saryoni, Vivec)

- **Read, no defect** (retail scripts and INFOs dumped from the ESMs; classes, story kills and refs from a fresh scan):
  - **Hortator counting:** All_Hortator / All_Nerevarine are global, client class, started per character by
    MoonAndStar at A2_6_Incarnate 50 (finding 097 for friends at different points). CountTelvanniHortator (client,
    started by the Telvanni greetings) counts each councillor by `GetDeadCount` or the character's own B7_*Hort 50:
    the tally is the fighter's own (OT3-319), and its HortatorVotes global has no world writer, so it is a story
    global per character. TelvanniDead / RedoranMurdered are written only by client-class OnDeath scripts (aryonScript,
    telvanniCouncilor, redoranCouncilor, bolvynScript, athynSarethiScript): the killer's (and a forked party's) own
    values; party credit of an increment counts from the member's own value (finding 087).
  - **A councillor killed by one friend:** Gothren, Aryon, Dratha, Neloth, Therana, Dram Bero and the Redoran
    councillors are not operator story actors and have AI Fight < 80, so the first blow forks them: the death, the
    tally and the vote are the killer's (and partied fighters'); the other friend's councillor still stands and can
    still be persuaded. Crassius Curio stays unhurtable (OT3-164 product call, pass 104's open lead).
  - **Bolvyn Venim's duel (B5_VenimHort 30 -> 50):** vivecArenaScript is client class; its PositionCell is the
    duellist's `moved` fact (relocate copy), its StartCombat an order to that copy; the B5 50 OnDeath arm is gated on
    the killer's GetPCCell "Vivec, Arena Pit". Arena duels are s496/s1180 (pass 51).
  - **Nerevarine trials (B1-B4):** the kill-fails (UrshilakuKill, AhemmusaKill, ZainabKill, WarLoverKill, NibaniMaesa,
    sulMatuulNoLore) are OnDeath journal writes through the kill-effect rule (pass 104/937's read); Sinnammu Mirpal's
    and Falura Llervu's follows are per-character escorts (OT3-271), MoveSinnammu's PositionCell is a `moved` fact,
    Falura's startup Disable and her Enable are phase refs; Nibani's localdaysPassed is finding 002's per-character day.
  - **Saryoni and Vivec:** Danso's B8_MeetVivec 5, Saryoni's keys (player->AddItem, a per-character gift), his
    `dead "Ordinator_High_Fane"` reproach (the character's own tally), Vivec's Wraithguard (findings 095/098 for a
    party), the High Fane ordinators' `high_fane_alert` (unreferenced in retail: never runs, as in vanilla).
  - Note, not filed: Danso's `"ordinator_high fane"->setFight 30 / setDisposition 50` lands on one shared
    ordinator for everyone (vanilla also touches only the first ref); it only lowers hostility, so no player harm.
- No new finding. Next finding 186.

## Pass 134 (2026-12-04): live log after hotfix 12 (engine c6d9db11e26a, 21:35 UTC)

- Read the live server log (last hour, read-only, event names only). One player session since the restart; no
  `phase.refused`, `*_refused`, `quest.dropped` or `unexplained_*` events, and no new event names.
- The five warn lines are all expected: `config.profile_check` (admin.allow, admin.totp, sharing.script_classes:
  scriptClasses still off, finding 184), `sim.state` off->starting at boot, and the deploy gate's own probes
  (`conn.auth_failed` register of an existing account, `auth.sso_failed` unknown_provider).
- No new finding. Next finding 186.

## Pass 135 (2026-12-04): the endgame with friends (citadels, the Heart with two friends, Azura, the cure, Vivec)

- Read EndGame, LorkhanHeart, DagothDoorDetector, AzuraEnd (Tribunal's adds `A1_SleepersAwake 50`), ringAzuraScript,
  DagothUrCreature1/2, Dagoth_doors, DagothTaunt_1-7 and Divayth Fyr's potion result against fresh tables.
- **One friend strikes the Heart:** the other's quest does not end. HeartDestroyed is a story global; the heart's
  re-entry Disable is per character (a human toggle in a peer-held cell is refused, OT3-166; the peer's copy is
  dropped, peerClientLocals "drop"). Blight cloud, the seven ash vampires, dagoth_ur_2, Azura's spirit and ring are
  phase refs at c3_destroydagoth:20/50. Dagoth_doors (world, Rotate/SetAngle) is relayed as a pose. No defect.
- **Divayth Fyr's cure:** covered by 109 and 134 (the Casts on the player are bonuses on top of RemoveSpell). No defect.
- **Found 186 (low, open):** EndGame's PlayGroup Death1 on Akulakhan and the bridge is never kept per character; a
  relog brings both back whole. Sotha Sil's lever-doors checked for the same shape: consistent after a relog.

## Pass 136 (2026-12-04): what the desktop save keeps that the browser re-derives

- Audited the classes the vanilla save holds beyond our persistence: script positions/rotations, scale, animations,
  lights, sound loops, doors, water, item conditions, locals of non-watched objects (see finding 187's audit list).
- **Found and fixed 187 (medium):** relative Move/Rotate scripts' done-state locals were filed while the pose is
  lost (Shishi skull platform, Holamayan cover, 13 bar doors). Next finding 188.

## Pass 137 (2026-12-04): Tribunal's main quest second half with friends

- Read against fresh tables: Sotha_Alma (almalexia_warrior, story kill TR_SothaSil 100, phase ref), TribEnd, almaScript
  (High Chapel Almalexia: phase ref at TR_SothaSil 70; her TR_MazedBand < 90 Disable is unattributed in the tables but
  runs per client, so per character), fab_attack_disable, helsethScript, karrodScript, karrodfightstopScript.
- **Almalexia shared?** In the dome she is a phase ref; A's kill credits A only (s718, 163, killEffectCheck); her fight
  on the shared copy is OT3-787, her SetFight/SetHealth lines dropped with scriptClasses off is 184. No new defect.
- **The temple after her death:** per character (phase ref at 70), and TribEnd's Azura per character. No defect.
- **Helseth / King's guard:** found **188 (low, open)**: the duel's Alarm 0 / Fight 0 on the shared guards and king.
  Karrod's bribe and duel are 065, 124 and s714. Next finding 189.

## Pass 138 (2026-12-04): finding 188 fixed (OT3-1673)

- The coordinator chose option (a). A story script's calming SetAlarm/SetFight on a shared actor nobody fights is
  the reporter's private view (scriptorders 'private', worldstate privateAiOrder; holder beats rewritten for them
  only; restore, logout and death end it). Tests in scriptorders.test.ts; scenario s1596 (unrun). Next finding 189.

## Pass 139 (2026-12-04): finding 188's class, the other kinds of order that change a shared actor

Retail client-class scripts were scanned (scan-quests tables plus SCPT text) for each order kind that changes a
shared actor:
- **AI packages:** follow/escort to the player are claimed per owner (OT3-118/119, 271). Travel to another exterior
  cell on a phase-relevant NPC is a moved fact (OT3-357). A same-cell walk on the shared original (lookoutScript
  walks Fargoth; trackerScript walks Sattir, Grerid and Rolf) is shared by design and waits while another
  character is talking to the NPC (OT3-357). No new defect.
- **StartCombat / StopCombat:** StartCombat Player forks a story NPC (OT3-358). StopCombat ends only the reporter's
  fight and the NPC fights (064). NPC-on-NPC fights are 054/136. No new defect.
- **Stat orders:** sending them to the shared actor is DECIDED (065). The modifiers are applied once (124/125). A
  lethal change is the kill path's (OT3-286, never an order). dreamerworkerscript is 037. No new defect.
- **Enable/Disable:** a human toggle in a peer-held cell is refused (OT3-166), so it is per character. No defect.
- **AI settings, the raise direction:** found **189 (open, decision)**: a story Fight raise on a shared actor is
  forwarded, so the actor attacks every avatar. The arena challenge orders SetFight 100 before its StartCombat fork.
  Next finding 190.

## Pass 140 (2026-12-04): finding 189 fixed; scriptClasses go/no-go checklist

- **Finding 189 (OT3-1675), fixed** in `07d7e0229`: a client script's SetFight raise (>= 70, above the shared value)
  on a shared, unforked actor is dropped when the script also sends StartCombat (`content-table.ts combatScripts`;
  vivecArenaScript on Trebonius/Venim/Vatinius/Garding): the StartCombat fork carries the hostility. Unpaired raises
  (Vampire_* 110) stay shared (accepted). Test in scriptorders.test.ts; scenario s1597 (unrun). Server only.
- **Readiness review** for the switch after hotfix 13: checklist at the top of `scriptclasses-live.md`. 171-175 and
  185 are in the hotfix 13 bake (`8093645c3`); 188 (`4f56d9a9a`) and 189 (`07d7e0229`) are not, so the switch waits
  for the next peer image plus the proof list (s1596/s1597 included). No new defect. Next finding 190.

## Pass 141 (2026-12-04): guild promotion chains past the first contract

- Posted the scriptClasses go/no-go summary on OT3-1667 and OT3-1063.
- **Shared guild masters killed by a friend's quest:** Trebonius (MG_Guildmaster 100), Sjoring Hard-Heart
  (FG_/TG_KillHardHeart 100), Eydis/Lorbumol (FG_KillCronies), Hrundi (TG_Hostage) and Bolvyn Venim
  (HR_Archmaster) are all in story-kills.json. A licensed fight forks into the killer's phase (OT3-269), and
  every other unique non-hostile NPC dies per character (OT3-270), so a friend's chain keeps its master.
  The rank checks are per character (OT3-51). The OnDeath scripts are client class, granted to the death's
  owners (OT3-292). No defect there.
- **Found and fixed 190 (OT3-1680):** the OnDeath double PCRaiseRank in sjoringScript and enoHlaaluScript was
  flagged multi_step + no_cause. The character's own kill is now the cause, and it allows two steps. Next finding 191.


## Pass 142 (2026-12-04): observe-mode stat/progression checks against honest retail script paths

Scanned every SCPT and INFO result in the three ESMs for player stat, level, spell, faction, reputation and bounty writes.
- Factions: only kill-gated (190) and journal-backed scripts raise rank; `expelledMG` (PCClearExpelled) is attached to nothing.
- Attributes/skills: dialogue rewards are 1-5 points (inside the bucket and the 15-point signal). Vampirism's onset: finding 191, fixed. Bittercup: finding 192, open.
- Level: no retail SetLevel on the player.
- Spells: the uncaused AddSpell paths (vampire onset, werewolf rings/change, Corprus on Dagoth Gares' death) only count `spell_add{result=uncaused}` (metric + info log, no anomaly); corprus is covered by OT3-616. Not a player-visible false positive; left as is.
- Reputation: ModReputation is journal-backed or the guild-master kill; the window budget holds/pays it (finding 043).
- Bounty: every lowering is a guard or scanned fixer (052); unchanged.

## Pass 143 (2026-12-04): finding 192 fixed

- **Fixed 192 (OT3-1682):** stat-raise-refs.json (scan-quests statRaiseRefs) + core/statraises.ts: activating the
  Bittercup explains one +20 attribute step. Retail scan: no other object script raises a stat past 15. Next finding 193.

## Pass 144 (2026-12-04): observe-mode inventory and magic checks against big retail rewards

- Scanned every SCPT and INFO result for player AddItem counts. Gold over the 20,000 signal: only Torasa Aram's
  museum (15 x 30,000, plus 27,500/24,000/21,000). **Found and fixed 193 (OT3-1686)**: dialogue-sales.json + core/dialoguesales.ts.
- No defect: item stacks (no retail grant near 9,000), breadth (no grant near 250 ids), the active-spell magnitude
  budget (retail effects priced at a nominal 50: Icarian Flight costs 50). Next finding 194.

## Pass 145 (2026-12-04): giving things to friends

- Quest items and reward artifacts: binding.ts refuses to trade them, drop them, or put them in a shared row (by
  design, OT3-178/445). Scanned the 375 bound ids for scripts that need them dropped, planted or held in a world
  container: none. Brallion's ring (TG_SS_GreedySlaver) is stolen, not planted. The Totem of Claw and Fang goes into
  the character's own chest copy, which is allowed. No defect.
- Soul gems and wear/charge: per-stack states move with the trade (economy fix 3). Player-made records are replayed
  to every viewer (recordschema.ts). Nothing new.
- **Found and fixed 194 (OT3-1687):** moveStolen multiplied the stolen marks across owners. Next finding 195.

## Pass 146 (2026-12-04): skill books read by friends, and finding 194's sibling paths

- **Skill books, no defect.** A content book in the world is a separate copy for each character. A take is recorded
  for the character who takes it (OT3-600), so if one friend takes the book, the other still finds their own copy.
  Reading a book runs natively, from the floor or from the pack. The engine's used-ids set is per engine, so per
  character. It reaches the server as `PlayerBooksRead` and is stored in `doc.usedBooks` (OT3-16), then restored
  with `mp.markUsed` at join. A friend's read never counts for the other character, and each character gets the
  vanilla +1 once. A shared (dropped) book read off the floor is not a take (pollBookReads only reports a pack
  gain). The skill-up is +1 against a per-key bucket of 15 (OT3-278), so it is never flagged.
- **Item state in trade and mail:** `moveStates` counts `n` down from the head of the bucket, so condition, charge,
  soul and `own` cannot multiply. The quest-item binding window in `handedOver` is copied per id and is bounded by
  time and party, so nothing is gained. Both sides offering the same id in one trade can move a mark back
  (`moveStolen(ab.to, …)`), but the net counts stay correct because the registry works per id. No defect.
- **Found 195 (OT3-1689, open):** a drop followed by a friend's pick-up moves no stolen marks. The fix needs client
  Lua, the server and a rebake. The ticket has the plan. Next finding 196.

## Pass 150 (2026-12-09): finding 195 fixed, and the two proof-13 failures (186, 187)

- **Finding 195 fixed (OT3-1689, d6b8e91ef):** a dropped stack carries the dropper's stolen marks
  (`PlacedObject.stolen`); another character's accepted take moves them (count-bounded `moveStolen`), and both engines
  are told through `TradeApply.stolen`. The dropper re-taking their own drop is a no-op. Server only, no rebake.
  `stolendrop.test.ts`; scenario s1603 written, unrun.
- **186 (OT3-1669), s1579 failed in proof 13:** after the relog the client logged no `stageanim` line at all. A relog
  boots into Akulakhan's Chamber before `MP_JournalSync`, so `onObjectActive` read stage 0 and never looked again.
  Fix 292c49eac: the listed objects are rechecked right after the journal sync. Engine rebake.
- **187 (OT3-1671), s1595 failed in proof 13:** the second lowering moved 1 unit. `Shishi_door`'s `timer` was still
  filed and came back above 5. Fix 1845f211f: an expression-set local in a pose-only script is never filed (`'*'`).
  Peer rebuild. Next finding 196.

## Pass 151 (2026-12-09): the three other proof-13 failures (also failing on live): all scenario-wrong

No new finding (next is still 196). Each was read from the scenario, the fix it covers and the run's server log
(`sweep-8093645c/wasm-build/harness-out/*-server.log`).
- **s1568 (OT3-1635), 'arrille offered B the iron tanto A bought':** a merchant's crates and owned shelves are per
  character (DECISIONS-V2 OT3-640, OT3-82/165); only the merchant's own pack is a shared shop. B keeping its tanto is
  right. Scenario now asserts it (6feb36595). `s1568plan.test.ts` +1.
- **s1569 (OT3-1637), 'no standing verm after the 2+2 split':** no player blow landed on a fabricant; the plaza guards
  killed them, every `phase.phase_copy_death` named both characters and every `ondeath_grant` credited both (a death no
  human fought is every witness's). Dead facts and tallies agree: not finding 163. Scenario fights what still stands
  and judges TR_MHAttack 30 per friend (087bedd6a). `s1569plan.test.ts` +1.
- **s1580 (OT3-1220), 'east blows: blood on B 0/3':** A's first blow forked the guar into A's own phase
  (`guar: blow ... withheld, fight forks`, `phase.fork` members 1); unpartied B kept the original at 38 hp, so no bar
  drop and no blood on B: per-character fights by design (`defaultForkSharers`: attacker + party). A and B now party
  before the blows. Left open: C (the late joiner) is not in the party, so its "first MP_Stats is a resync" negative
  now watches the untouched original; inviting C (a 3-member `partyUp`) is the follow-up if the run shows it matters.
  `s1580plan.test.ts` +1.
All three: scenario only, no engine rebake, no peer rebuild; the next harness run of s1568/s1569/s1580 is the proof.

## Pass 152 (2026-12-09): s1580's late joiner, and fight forks with friends

- **s1580 (OT3-1220):** C is invited into the party (three members) before its join watch, so it shares
  A's fight copy. `partyUp` takes the party's final size. `s1580plan.test.ts` +1. Scenario only.
- **Fight forks hunted.** B beside A's fork sees and trades with the untouched original (the fork is
  A's own world; by design). A copy's death credits members only (dead + tally), a quest NPC killed
  in A's fork stays alive for B (B's quest unaffected). Partying mid-fight: **found 196 (OT3-1690,
  fixed)** a joiner following the anchor into the fork got the tally but no dead fact. The reverse
  order (the forked player follows the other's anchor) drops the fight (documented disengage);
  noted in 196 as design. Next finding 197.


## Pass 153 (2026-12-09): s1604 for 196, and quest kills through a fork

- **s1604 (OT3-1690), written, unrun:** A forks a Seyda Neen townsperson, B parties up mid-fight and
  helps, the party splits: the townsperson stays dead for B, tally 1. `s1604plan.test.ts` (ESM lookups).
- **Found 197 (OT3-1691, fixed):** a mid-fight joiner was refused the copy's OnDeath (finding 066 read
  the anchor's `forked` fact as "not B's world"), so an OnDeath-journal kill (Morag Tong writs) left
  the target dead for B (196) with the writ stranded. `ownWorldAgrees` reads `forked` as no fact.
  Server only. Quest loot already reaches the joiner through 196's onDead. The reverse order (the
  forked player follows the other) drops the fight; the target stands for both, no strand.
  Next finding 198.

## Pass 154 (2026-12-09): s1605 for 197, and the other fork paths to OnDeath

- **s1605 (OT3-1691), written, unrun (a9503015b):** B holds MT_WritGalasa 10, A forks Galasa Uvayn
  (Fight 30, BILL_MT_WritGalasa) unpartied, B parties up mid-fight and helps, A kills: B reads 80/90,
  no `quest.ondeath_not_own_world` for B, A stays at none; kept after the split and a relog.
  `s1605plan.test.ts` (the OnDeath lines, the cell, Fight, the 10/80 entries from Morrowind.esm).
- **Audited, no finding:** (a) A alone kills the target in A's fork while unpartied B holds the writ:
  `variantDeath` takes witnesses only from viewers in the copy's phase, so B is neither witness nor
  owner, gets no OnDeath and no fact; the original stands for B and the writ stays open. (b) B's summon
  or companion lands the killing blow: B unpartied cannot reach A's fork (the summon lives in B's
  world); B partied is an owner through `sharesKill` (party + `creditEligible`) whatever landed the
  blow, the copy's `killerPlayerId` being the holder, and 197's fix grants the OnDeath. Next finding 198.

## Pass 155 (2026-12-09): resting, waiting and time with friends

- **Finding 198 (OT3-1694, fixed, client Lua):** a jail term over 30 days goes out in parts (126) and each
  answer dropped all in-flight hours, so the calendar snapped back between answers. Lua runner test.
- **Read, no defect:** time globals: no retail script writes GameHour/Day/Month/DaysPassed (only locals of
  the same name); non-client calendar readers are the day counters (OT3-777) and the werewolves (world night).
  Rent scripts (pub_*, hessionscript) and stronghold build timers are client class on the character's clock.
  Disease scripts are world-class AddSpell carriers (catch, not progression). The rest interruption spawn
  is gated (localSpawnsEnabled). Rest fastForwardAi (AiTravel jump) does not reach the peer's NPCs: an
  accepted divergence, not logged. Next finding 199.

## Pass 156 (2026-12-09): the rest round trip

- **s1606 (OT3-1694):** finding 198's proof, a 40-day jail term sampled every 200 ms. Unrun.
- **Finding 199 (OT3-1695, fixed, client Lua):** pass 155's leftover: the heartbeat between a rest and its
  answer dropped the in-flight hours; now held (released by the answer, a refusal, a shared-rest echo, or
  30 s). Lua runner test. Next finding 200.

## Pass 157 (2026-12-09): progression and magic between friends (range 260-269)

- **Finding 260 (OT3-1708, fixed, peer Lua + server):** a friend's touch cure of a disease landed on the avatar only
  (spells lost on the avatar were never reported). Server test + Lua runner test.
- **Read, no defect:** mind/teleport/soultrap/telekinesis/open/lock are refused on players (combat.ts and combat.lua,
  same table); harmful effects stripped with PvP off; level progress and per-attribute multipliers persist
  (identity.lua snapProgression); Fortify/Restore from a friend reach the owner through AvatarEffectsBatch; Cure
  Poison/Paralysis removals reach the owner (owner-record removal path); Soul Trap fills the caster's gem (051);
  Telekinesis reach (005).
- **Leftovers, not logged yet:** (a) a friend's instance of a spell record the owner already has active is skipped
  by avatarEffectsTick (`known[sp.id]`) until the owner's own instance ends; (b) Absorb Attribute/Skill on a peer NPC
  fortifies the caster's avatar, never the owner; (c) the server drops a whole cast at a player when one claimed
  effect is never-on-players, while the sender strips only harmful effects. Next finding 261.

## Pass 158 (2026-12-09): pass 157's leftovers (range 261-269)

- **Finding 261 (OT3-1715, fixed, peer Lua):** leftover (a): the engine stacks the same record from another caster
  (activespells.cpp addToSpells); avatarEffectsTick now tells the owner's copy by caster (reconcile.ownerInstance).
  Lua runner test.
- **Finding 262 (OT3-1717, fixed, engine C++):** leftover (b): the puppet seam keeps the caster's half of Absorb
  Attribute/Skill on the local player (MWMP::keepsAbsorbGain), the roll stored so the expiry takes it back. Server
  source test.
- **Finding 263 (OT3-1721, fixed, client Lua):** leftover (c): the sender leaves out effects that never land on the
  target kind (combat.landableEffects), so the server no longer drops the friendly rest. Lua runner test.
- **Scenario s1607 (OT3-1708, unrun):** finding 260 end to end: A's real Cure Common Disease Other on B; B's record
  drops ataxia and keeps it dropped across B's relog. Next finding 264.

## 2026-12-09 (hunter sp1063-12092323)

- **Finding 264 (OT3-1725, fixed, engine + client Lua + peer + server):** finding 262's caveats closed at the root:
  the caster's Absorb gain now comes from the peer's instance (combat.absorbReport -> SelfAbsorb ->
  identity.applyAbsorb); the seam's local gain is gone. Absorb Health/Magicka/Fatigue covered too.

## 2026-12-09 (hunter sp1063-12092330)

- **Finding 265 (OT3-1728, fixed, client Lua):** Absorb Health/Magicka/Fatigue paid twice: the peer's engine
  already pays the avatar (SelfStats carries it); 264's owner-side `dyn` add was claimed back as a gain and
  added to the avatar again. applyAbsorb no longer writes bars. Anti-cheat review: no check judges a
  peer-reported rise; the restore budget no longer sees Absorb. Scenario s1608 (unrun).
- **Pass 159 leftovers, checked, no finding:** (a) the cures: Molag Bal's MS_VampireCure writes Journal 50 then
  StartScript Vampire_Cure_PC (RemoveSpell of the eight vampire spells, PCVampire/VampClan -1, both character
  globals); the journal write is a `quest` cure cause (curecheck ANY_SPELL, 20 s), so spellRemovable lets the
  protected abilities go; per-character crediting of BM_Lycanthropycure 20 / MS_VampireCure 30/50 is finding 110.
  The werewolf side (HircineRingScript UndoWerewolf + RemoveSpell werewolf gifts) is covered by
  transformationRemoval (OT3-328). (b) Vampire sun damage: the peer's engine burns the avatar on the shared sky
  (m7.ts offsetBody keeps the sky whole-day under the default), SelfStats carries it; the owner's own local burn
  is a lower claim the server ignores (hp raise takes max(0, d)), so it is not taken twice. Unproven live.

## 2026-12-09 (hunter sp1063-12092336, WebGPU default)

- **Finding 266 (OT3-1730, fixed, page only):** the ripples' WGSL compute reads a storage texture
  (`readonly_and_readwrite_storage_textures`); the probe never checked WGSL language features, so a
  browser without it would reload onto WebGL2 mid-game at the first water. Probe now refuses with
  `missing-wgsl:`. renderer-select test. Rest of the WebGPU hunt (invisibility, night eye, light
  spells, maps, screenshots, glare, GL context loss): no gap found; list in the finding file.

## 2026-12-09 (hunter sp1063-12092340, WebGPU default)

- **Finding 267 (OT3-1734, fixed, page only):** any WebGPU device loss under the policy default was remembered
  for 14 days. Now only a hang by name, a loss within 120 s of start, or a second loss in the window; hidden
  tabs never count. renderer-select test.
- **Probe vs bake requirements, checked:** features, limits (none requested) and WGSL features all covered
  (266 was the only gap); float32-filterable left as an open question in finding 267's file.

## Pass (2026-12-09): the new-player journey with a friend

- **Two new characters at once (ship, dock, office):** no new defect. The ship and office are each character's private copy (isChargenCell); the dock guard's and escort's locals never cross (quests.ts in-chargen skip, worldstate authorityEnter); the dock barrel (`chargen barrel fatigue`, Fargoth's `ring_keley`) is per character (OT3-82 shared roll, per-character copy); same-name races are 102.
- **Seyda Neen stage 1 by the tables:** Caius's package and directions (`a1_1_findspymaster:1`, info:duties) and Fargoth's ring (`ms_fargothring`, lookoutscript / info:ring) are all `character: true` player-targeted effects: per character, as wanted.
- **Finding 268 (OT3-1735):** a returning character found the chargen rooms fully restocked every session (31 gold + random gold, pick, dagger, silverware). Fixed in chargenseal.lua (engine rebake). Lua runner 4459/0.

## 2026-12-09 (hunter sp1063-12092349c)

- **Scenario s1609 (OT3-1735, unrun):** finding 268 end to end: a finished character's office looted across a relog, the evidence chest kept, a brand-new character's full stock.
- **Finding 269 (OT3-1737, fixed, client Lua):** 268's strip took Key_SN_Warehouse; keys are now kept. Lua runner.
- **Death of a Taxman walked per character:** journal, tax record, Foryn's ring, Socucius's 500, Thavere's potions all per character. **Finding 290 (OT3-1738, open):** the corpse's 200 gold is shared (gold is never a quest item). Two friends leaving the office: no new defect. Next finding 291.

## 2026-12-10 (hunter sp1063-12092355d)

- **Finding 290 (OT3-1738), resolved as not a defect:** asked to make a quest body's gold per character. It already is: every corpse and chest is looted from the character's own copy (worldstate.ts containerView, OT3-82); questItems only keep an item on a shared (merchant or peer) row. No server or engine change. New `server/test/questgold.test.ts` (two characters each take Processus's 200 and the tax record; the first's repeat is refused; a merchant row stays first-come) and scenario s1610 (unrun, two clients at the real born corpse). Next finding 291.

## 2026-12-10 (hunter sp1063-12100000): the early main quest with a friend

- **No new finding (no test failed, nothing logged; 291 is still free).** Checked against the retail masters:
  the A1_2/A1_4 items (misc_dwrv_ark_cube00, misc_skull_llevule) are generated quest items with one placed
  loose copy each, taken per character (worldstate.ts take, OT3-165; the summed cap is a memory guard only,
  OT3-278); Dwemer_box's `doOnce` is client class (reads the journal) and a human's write is filed on that
  character alone (quests.ts memberVar, OT3-113), so a friend's own box still writes A1_2 7; Arkngthand and
  the Andrano tomb carry no scripts of their own; the Sleepers dreams are finding 108; the chargen-room strip
  (268/269) touches no quest item a finished character still needs; a strider trip with a friend is the
  party-follow path (038, 082, 151, 152).

## Pass (2026-12-10): proof 13b FAIL/FLAKY triage

Read every FAIL/FLAKY of `~/opentes3-work/logs/proof13b.out` (8093645c, the newest harness log) and its server tail.

| scenario | verdict | where |
|---|---|---|
| s1575 | scenario fault: the siege wolves killed both bots (player.death x2 per try); try 1's C boot also hit a gateway 502 (load) | **finding 291 (OT3-1739), fixed in the scenario** |
| s1546, s1581 | fade/light: graphics side | docs/graphics-overhaul (effects-s1581-npc-light-root-cause.md) |
| s1568, s1569, s1580 | scenario faults already fixed after proof 13b, unrun | finding 159, 163; s1580plan |
| s1579 | finding 186 (OT3-1669) | logged |
| s1595 | finding 187 (OT3-1671) | logged |
| s1564 FLAKY | finding 160 (OT3-1633) | logged |
| s1570 FLAKY | open, not enough evidence: try 1's walker "vilamon" stood 30 s mid-causeway (11723,-100713,1332) on the first, non-brink leg with no cliff yield/stand line on the peer; try 2 (maline masolaude) walked all three legs. The a1 server log holds no peer AI lines for the walk. Watch the next run; not ticketed. | - |

- **Finding 291 (OT3-1739), scenario fault, fixed:** keepFull on A, B, C, A paused only for the claw window, noDeath checks. s1575plan.test.ts (failed first). No rebake, no peer rebuild.

## Pass (2026-12-10): s1570 FLAKY triaged, finding 292

- **s1570 try 1 (proof 13b):** real, not timing. vilamon stood 63 u from `imperial templar_ebon` (ESM 11662,-100693) on the causeway, wedged against the parapet. **Finding 292 (OT3-1740), fixed:** the peer turns on `NPCs avoid collisions` + `give way`; avatars and puppets are never steered. peeravoid.test.ts (failed first). Peer rebuild needed; no client-Lua change.
- **Hunt, puppets as obstacles:** before 292 an AFK friend's avatar in a road blocked a peer walker the same way (only ObstacleCheck side-steps). Now walkers steer round avatars; avatars themselves are not steered.

## Pass (2026-12-10): finding 292's side effects, s1680

- **Finding 293 (OT3-1741), fixed:** avoidance considered actors of other phases (variant twins, other phases' avatars); now phasesMeet + roomsMeet first. peeravoid.test.ts (failed first). Peer rebuild.
- **Audited, no defect:** exact-spot travel (getTimeToDestination cap), guards and merchants (stationary, never steered), interiors, cost (sleep skip, grid > 32, LOS only on a predicted hit).
- **s1680 (unrun):** an escort walker passes the causeway templar in route time; a friend's AFK avatar in a doorway does not block a follower.

## Pass (2026-12-10): combat with friends against shared peer NPCs, finding 294

- **Finding 294 (OT3-1742), fixed:** a stuck arrow is now the shooter's alone (PeerArrowStuck -> the shooter's corpse copy). arrowstuck.test.ts (failed first). Engine rebake + peer rebuild.
- **Audited, no defect:** double-team kill credit (hitters), AoE on a friend with PvP off (veto), knockdown/knockout mirrored, fleeing NPC position (peer-streamed).

## Pass (2026-12-10): finding 294's limit, s1681, missed and enchanted projectiles

- **Finding 295 (OT3-1766), fixed:** held stuck arrows are saved in the cell doc (stuckArrows), so a restart keeps them. arrowstuck.test.ts (failed first). Peer rebuild.
- **s1681 (unrun):** A shoots a scrib dead; B's copy has none of A's arrows; A's gives back what the server logged stuck.
- **Audited, no defect:** missed projectiles vanish (no world item to share), enchanted arrows cast once on the peer and are never stored, thrown weapons share 294's path.

## Consolidated (2026-12-10): today's parallel multiplayer hunt, findings 300-393

Summarised from INDEX.md (no new claims; see each finding's file):
- **Parties (300-302):** stale invites from non-leaders (300), a re-invited anchor silently re-anchored (301), a summon/group travel pulling a member out of a conversation or arrest (302). Peer rebuild.
- **Sessions and reconnect (310-314):** resume spent the per-IP password budget (310), a kicked session held a trade (311), Levitate/Water Breathing lost at logout (312), warm-resume rubber-band (313), a refused cell change saved a mismatched cell/position (314).
- **Text sanitising (320-322):** mail, reports, custom class names stripped of bidi/zero-width/control characters.
- **Strongholds and cell reset (330-331):** shelf trophies takeable and capped away (330), a cell reset dropped restock and plant rolls (331).
- **Phase budget and escorts (340-342):** idle slots and region waiters (340, 341), an escort copy left in the old phase after a stage write (342).
- **Server scale (350-351):** per-player rate buckets leaked (350), relay accounting cost (351).
- **Stats (360-362):** base stats past 110 clamped (360), a refused level-up quarantined the next one (361), soul-gem recharge not a defect (362).
- **Death and downed (370-371):** death did not end a trade (370), a mid-air downed revive spot (371).
- **Puppets (380-382):** flying/swimming copies stuck to the floor (380), phantom swings with a menu open (381), knockdown not shown to friends (382).
- **Trade and mail (390-393):** gold past the declarable cap (390), erased sender's mail lost (391), consumed-at-trade duplication (392), worn copy given instead of the spare (393).

## Pass (2026-12-10): dying during a scripted quest scene, finding 296

- **Finding 296 (OT3-1777), fixed:** a partied escort's leader died and respawned far away; the copy kept following them and the friend beside it had a frozen escort, never abandoned. Now a member beside the copy takes it on after 15 s of the leader's absence. escort.test.ts (failed first). Server only (peer image); no rebake.
- **Audited, no defect:** a ForceGreeting sequence (cariushuntScript: client locals survive the respawn, the greeting re-fires on return; the stage was written when it opened) and a quest fight / ambush (the fork is dropped after the respawn, the actor stands whole again for that character; the friend's world untouched). No scenario written (s1682/s1700-s1709 left free).

## Pass (2026-12-13): noise on loading in, finding 400

- **Finding 400 (OT3-1791), fixed:** a returning character stands at the default start (cell 0,0) until the restore teleport; nobody holds that cell, so this client ran its actors' AI and the fight there played behind the loading screen. The default start's actors now have AI off until the player leaves it (bootquiet.lua). Engine rebake. Ruled out: queued relays (the server relays ActorSay/ActorAI live only, and puppets of an unloaded cell drop them), puppet first-stats sounds (only actors the peer holds, not the default start), the prison ship (chargen only).

## Pass (2026-12-10): pass 174's Heart lead, finding 297

- **Finding 297 (OT3-1778), real, fixed (engine and peer).** Member-variable reads of a named object (`"heart_akulakhan".countHits`) went through `getMemberLocals` -> `World::getPtr(id)` with no `phaseView`, and the shared dagoth_ur_2's causer-less script read the original Heart (countHits 0) while A's blows counted on A's fork: Fire Shield kept after the Heart fell. Member reads now go through `phaseView`, and a shared actor's causer-less read follows the avatar it fights. Lua runner test; s1700 written, unrun.

- 2026-12-10, audit of finding 297 (on top of cherry-picked e8fbb6775): every retail member-variable reference classified (shared fighting actor / forked actor / causer-run object or global). Reads following the fighter are right; writes and "X"-> actions are not: finding 298 (OT3-1779) limits the fight branch to member reads by a living reader.

- 2026-12-10, pass 176's open choice verified (on top of cherry-picked e8fbb6775, e9727ce59): every retail `set X.var` / `"X"->` aimed at an actor was scanned and classed (per-frame recompute, fight order, one-shot); a causer's write lost with a retired fork copy strands no quest (only the Mournhold museum curator's artifact line): finding 299 (OT3-1780), not a defect, no code. Scenario s1701 (unrun) written for finding 298: a shared thug killed by A during A's Dilborn fork counts on the original Dilborn (world.db memberVars and B's lscript:).

## Pass (2026-12-10): Tribunal and Bloodmoon main lines for two friends, finding 394

- Read against retail: TribEnd (Azura, weather personal per OT3-278), almaScript/Sotha_Alma (OnDeath 100 per 066/163
  rules), Plague_Gedna (ModHealth one-shot, 124), Skaal siege / Hunt (covered by 036/110/163/176), water puzzles (ownwater).
- **New: 394** (OT3-1781): an activator's own stage local (Sotha Sil's body `state`, the power box `PowerOn`) was not
  credited with its stage; fixed in the scanner. Next finding 395.

## Pass (2026-12-10): finding 394's limit, the class sweep, s1702

- **New: 395** (OT3-1782): 394's credit copied any same-named `state` the writer set in the 5 s window; the scanner now
  names the ref (`state@c:14127:1`, `poweron@c:24742:1`) and the server mirrors only that ref's write.
- Sweep of the class (stage writer sets its own local another script reads): the 2 activator rows are in the table; 23
  stage rows (mostly dialogue-result speaker locals: HT_Monopoly votes, HR_Stronghold wives, BM_WildHunt fangTalk, ...)
  are not, listed in 395's doc for triage. Scenario s1702 (unrun) for 394/395. Next finding 396; scenario s1703.

## Pass (2026-12-10): finding 395's 23 rows judged, finding 396

Read every retail writer and reader in 395's list. Copy: ht_monopoly 31-34 mageMonopolyVote, hr_stronghold 231/232
agreedWife, bm_smugglers 93 fightmod (scanner `speakerCreditLocals`, `name@refKey`). Not copy: mercenary contract,
duel day, Heart-Fang's fight, the bear-hunt tracker, Taren's walk, the Bamz fight; Krish's row is spurious (commented
Journal). Test speakercredit396.test.ts; peer rebuild only. OT3-1783.

## 2026-12-10: the Great House questlines past the second contract with friends (finding 397)

- **Stronghold stages:** build timers, Strong1-3 walls, builders, wives' teleport, the Shurdan mine (kwama,
  miners' hiredMiner), the HR_Stronghold prison rescue: all client class per character (scanner run on retail);
  no defect. Guest view: found and fixed finding 397 (OT3-1784), a guest's own drop stranded.
- **House war:** Banden Indarys / Raynasa Rethan enable on GetPCRank (reads-player, client class), their deaths
  are story kills of HH_DestroyIndarysManor / HT_AttackIndarys / HR_AttackRethan / HT_AttackRethan: per character.
- **Council and Hortator votes:** CountTelvanniHortator and the B5-B7 councillors already audited (passes 24, 133);
  nothing new. Not done: an end-to-end scenario of a friend visiting another's stronghold at stage 3.


## 2026-12-10: s1703 and the minor-faction pass (no new finding)

- s1703 (OT3-1785, unrun): A at Indarys stage 3, B at stage 1, C with no stronghold, all in A's party.
  B is a co-builder (has HR_Stronghold, so not a guest: not_yours on A's trophy), C is the guest (397).
- Audited, no defect: the Temple shrines' casts (every `Cast ... Player` in a shrine/altar script,
  including the Gnisis mask, the secret shrine's `"ac_shrine_gnisis"->Cast` and Assarnibibi, is in
  blessing-refs.json); shrinePuzzleCanal_m (world class, MessageBox only, relayed to the causer);
  the Imperial Cult alms donors (per-character journal rows), On-Wan (dialogue only, nothing moves);
  the Erabenimsun / Urshilaku / Zainab story kills (story-kills.json rows; Falura is s1401);
  FreedSlavesCounter is a per-character global.

## 2026-12-10: the "player" faction and crime functions on the sim peer (no new finding)

Systemic audit of every retail script calling GetPCRank, GetPCFacRep, Set/ModPCFacRep, PCRaiseRank,
PCLowerRank, PCJoinFaction, PCExpell(ed), PCClearExpelled, Get/Set/ModPCCrimeLevel, PayFine(Thief)
(scanner run on the retail ESMs, script-classes.json): 56 scripts. 52 are **client** class
(why reads-player: `isPlayerFunc`'s `(get|set|mod|on)?pc..` pattern plus PLAYER_FUNCS' payfine,
payfinethief), so with `[sharing] scriptClasses` on the peer never runs them and they read the causer's
own client: the 20 BILL_MT_Writ* / Writ* OnDeath seen-or-unseen checks, BILL_MT_redeem_writs and
_calc_legit_kills, the 19 Temple / Daedric shrines (GetPCRank Temple, ModPCFacRep), the guild bosses'
OnDeath promotions (enoHlaaluScript, sjoringScript, Trebonius, Varus Vantinius, Bolvyn), Banden
Indarys / Raynasa Rethan / Reynel Uvirith, Menhir Telnaga, MoonAndStar, MaduraFollow, expelledMG,
colonyTimer, ShishiOdirniranFights. The other 4 (menhirTelUvirith, shrineVivecHumility,
shrineVivecMystery, TGDiscountScript) are unreferenced (`both`, never run; TGDiscount is commented out,
pass 90). No retail script outside the client class uses GetDisposition or SameFaction either (only
the unreferenced huleeya_disposition_check). The engine's own peer reads already go to the avatar, not
the stand-in: getDerivedDisposition(actor, avatar) (combat.cpp getFightTerm backlog 145, the witness in
commitCrime), the avatar's bounty (MWMP::avatarBounty), its faction ranks (mp.setAvatarFactions from the
character doc) and the crime/expel bookkeeping (recordCrime -> PlayerCrime on the owner's client).
Noted, not logged (no failing test): on the peer PlayerCrime (avatarArrestTick) leaves after the same
frame's ActorDeath (actors.tick), so a writ killer's client may apply the murder bounty in the same
Lua pass as its OnDeath grant; the writ's 80/90 text depends on that order. Next finding 398.

## 2026-12-10: peer same-frame send order (finding 398)

Finding 398 (OT3-1786): PlayerCrime now leaves before ActorDeath (avatarCrimeTick ahead of
actors.tick, after avatarMurderTick). The server relays both synchronously (connection.ts
PlayerCrime, worldstate relayActor), so peer send order is client receive order.
Order audit of the peer's onUpdate (global.lua), events a client may read in the same pass:
- PeerMurder -> PlayerCrime -> ActorDeath: correct now (OT3-451, 398).
- ActorDeath before the bars (ActorStatsDynamic): correct (OT3-672). The corpse's loot is the
  client's own copy (#297), not a later event, so OnDeath inventory reads are not stale.
- quests.tick (GlobalScriptVars, TopicsLearned, FactionReactions) runs after actors.tick: a peer
  script's global write in the death frame reaches the client after ActorDeath. Retail OnDeath
  blocks write their globals on the client that runs OnDeath (client-class), so no retail read
  found stale; noted, not logged (no failing case).
- Journal/dialogue results and level-up/stat changes are client-side (the player's own engine),
  not peer events: no peer ordering involved.
Next finding 399.

## 2026-12-13: pass 185, s1704 and an open-world systems audit

Scenario s1704 (unrun, OT3-1786, 0c852f9f4) for finding 398: a witnessed writ kill reads
MT_WritSaren 80, never 90.
Audit, no failing test, nothing logged:
- Rest "enemies nearby" with a friend in combat: a puppet holds the peer's Combat package only
  against the player it fights (actors.lua MP_ActorAI resolves `combat` by player id; a foe that
  is another actor gets a Combat on that actor), so getEnemiesNearby refuses A's rest only when A
  is fought, as in vanilla. Fast travel has no enemies check in vanilla.
- Levelled spawns: decided rule, the lowest avatar level in the spawn's cell (OT3-97/598/663,
  actors.cpp nearestAvatarLevel): a high-level friend never raises a low-level player's spawns.
- Detect Animal/Key/Enchantment: lists the client's own cell copies; containers the character
  touched are resolved from the server's rows on entry (findings 159/160), untouched ones read the
  record (vanilla). A werewolf's Detect Animal shows friends' bodies as NPCs (the vanilla NPC rule).
- NPC sleep schedules and shop hours: vanilla has none (scripted cases run per character).
Next finding 399.

## Pass (2026-12-13): live server log triage (hotfix 13, 72 h), findings 399-400

- **Top warn/error events (count):** client.log 345 (WebGPU texture-size errors and xminescrib bone warnings: a client/asset matter, handled by the WebGPU agents), auth.sso_failed 43 (invite_required: expected while signup is invite-only), actor.dropped 29 (stale peer epoch snapshots in 3 bursts at one moment: expected), item.unexplained_increase 8 (**finding 399**), state.implausible_gain 4 (**finding 401**). Also: death_unconfirmed 2 (followed by a confirmed death: expected), item.redeclared 2 (observe), quest.dropped 1, sim.busy_refused 1.
- **Finding 399 (OT3-1795), fixed:** the first brew of a new record now has a `minted` credit from the ack. itemsource.test.ts (failed first).
- **Finding 401 (OT3-1796), fixed:** a magicka maximum of 0 under a sapped Intelligence is accepted. avatarstats.test.ts (failed first).

## Pass (2026-12-13): a returning character's window at the default start, finding 402

- **Housekeeping:** the magicka finding (OT3-1796) renumbered 400 -> 401 (400 is OT3-1791's).
- **Finding 402 (OT3-1797), fixed:** the join-time PlayerCellChange announced cell 0,0 before the restore teleport; the server saved it as the spot, anchored the peer and showed a ghost there. The announcement now waits for the placement (mpSession.placePending, bounded 30 s). Lua runner (failed first). Engine rebake.
- **Ruled out in that window:** MWScript (the restore gate holds it until the record applies, OT3-278); the default start's AI (finding 400); journal/crime from 0,0 (no script runs, AI off).

## Pass 187 (2026-12-13): the boot window at the default start, finding 403

- **Finding 403 (OT3-1798), fixed:** bootquiet's deadline counted from boot, so a slow join released the 0,0 world before the record; and the template's death edge was not gated on baselineReady (sent as PlayerDeath, refused as death_unconfirmed). Deadline from Joined + 300 s pre-join ceiling; death step gated. Lua runner (failed first). Engine rebake.
- **Ruled out:** pickups/containers at 0,0 (refused: no cellKey before placement), levelled spawns at 0,0 (local only, no snapshot asked), falls (terrain snap), reconnect (placePending re-armed, clocks reset, baseline reset).
Next finding 404.
- **Scenario s1705 (unrun, OT3-1797)** for finding 402: A saved at -2,-7 relogs (first server cell_change = -2,-7, never 0,0), closes the tab right after Joined, rejoins at -2,-7.
- 2026-12-10, audit of finding 297 (on top of cherry-picked e8fbb6775): every retail member-variable reference classified (shared fighting actor / forked actor / causer-run object or global). Reads following the fighter are right; writes and "X"-> actions are not: finding 298 (OT3-1779) limits the fight branch to member reads by a living reader.

- 2026-12-10, pass 176's open choice verified (on top of cherry-picked e8fbb6775, e9727ce59): every retail `set X.var` / `"X"->` aimed at an actor was scanned and classed (per-frame recompute, fight order, one-shot); a causer's write lost with a retired fork copy strands no quest (only the Mournhold museum curator's artifact line): finding 299 (OT3-1780), not a defect, no code. Scenario s1701 (unrun) written for finding 298: a shared thug killed by A during A's Dilborn fork counts on the original Dilborn (world.db memberVars and B's lscript:).

## Pass (2026-12-10): Tribunal and Bloodmoon main lines for two friends, finding 394

- Read against retail: TribEnd (Azura, weather personal per OT3-278), almaScript/Sotha_Alma (OnDeath 100 per 066/163
  rules), Plague_Gedna (ModHealth one-shot, 124), Skaal siege / Hunt (covered by 036/110/163/176), water puzzles (ownwater).
- **New: 394** (OT3-1781): an activator's own stage local (Sotha Sil's body `state`, the power box `PowerOn`) was not
  credited with its stage; fixed in the scanner. Next finding 395.

## Pass (2026-12-10): finding 394's limit, the class sweep, s1702

- **New: 395** (OT3-1782): 394's credit copied any same-named `state` the writer set in the 5 s window; the scanner now
  names the ref (`state@c:14127:1`, `poweron@c:24742:1`) and the server mirrors only that ref's write.
- Sweep of the class (stage writer sets its own local another script reads): the 2 activator rows are in the table; 23
  stage rows (mostly dialogue-result speaker locals: HT_Monopoly votes, HR_Stronghold wives, BM_WildHunt fangTalk, ...)
  are not, listed in 395's doc for triage. Scenario s1702 (unrun) for 394/395. Next finding 396; scenario s1703.

## Pass (2026-12-10): finding 395's 23 rows judged, finding 396

Read every retail writer and reader in 395's list. Copy: ht_monopoly 31-34 mageMonopolyVote, hr_stronghold 231/232
agreedWife, bm_smugglers 93 fightmod (scanner `speakerCreditLocals`, `name@refKey`). Not copy: mercenary contract,
duel day, Heart-Fang's fight, the bear-hunt tracker, Taren's walk, the Bamz fight; Krish's row is spurious (commented
Journal). Test speakercredit396.test.ts; peer rebuild only. OT3-1783.

## 2026-12-10: the Great House questlines past the second contract with friends (finding 397)

- **Stronghold stages:** build timers, Strong1-3 walls, builders, wives' teleport, the Shurdan mine (kwama,
  miners' hiredMiner), the HR_Stronghold prison rescue: all client class per character (scanner run on retail);
  no defect. Guest view: found and fixed finding 397 (OT3-1784), a guest's own drop stranded.
- **House war:** Banden Indarys / Raynasa Rethan enable on GetPCRank (reads-player, client class), their deaths
  are story kills of HH_DestroyIndarysManor / HT_AttackIndarys / HR_AttackRethan / HT_AttackRethan: per character.
- **Council and Hortator votes:** CountTelvanniHortator and the B5-B7 councillors already audited (passes 24, 133);
  nothing new. Not done: an end-to-end scenario of a friend visiting another's stronghold at stage 3.


## 2026-12-10: s1703 and the minor-faction pass (no new finding)

- s1703 (OT3-1785, unrun): A at Indarys stage 3, B at stage 1, C with no stronghold, all in A's party.
  B is a co-builder (has HR_Stronghold, so not a guest: not_yours on A's trophy), C is the guest (397).
- Audited, no defect: the Temple shrines' casts (every `Cast ... Player` in a shrine/altar script,
  including the Gnisis mask, the secret shrine's `"ac_shrine_gnisis"->Cast` and Assarnibibi, is in
  blessing-refs.json); shrinePuzzleCanal_m (world class, MessageBox only, relayed to the causer);
  the Imperial Cult alms donors (per-character journal rows), On-Wan (dialogue only, nothing moves);
  the Erabenimsun / Urshilaku / Zainab story kills (story-kills.json rows; Falura is s1401);
  FreedSlavesCounter is a per-character global.

## 2026-12-10: the "player" faction and crime functions on the sim peer (no new finding)

Systemic audit of every retail script calling GetPCRank, GetPCFacRep, Set/ModPCFacRep, PCRaiseRank,
PCLowerRank, PCJoinFaction, PCExpell(ed), PCClearExpelled, Get/Set/ModPCCrimeLevel, PayFine(Thief)
(scanner run on the retail ESMs, script-classes.json): 56 scripts. 52 are **client** class
(why reads-player: `isPlayerFunc`'s `(get|set|mod|on)?pc..` pattern plus PLAYER_FUNCS' payfine,
payfinethief), so with `[sharing] scriptClasses` on the peer never runs them and they read the causer's
own client: the 20 BILL_MT_Writ* / Writ* OnDeath seen-or-unseen checks, BILL_MT_redeem_writs and
_calc_legit_kills, the 19 Temple / Daedric shrines (GetPCRank Temple, ModPCFacRep), the guild bosses'
OnDeath promotions (enoHlaaluScript, sjoringScript, Trebonius, Varus Vantinius, Bolvyn), Banden
Indarys / Raynasa Rethan / Reynel Uvirith, Menhir Telnaga, MoonAndStar, MaduraFollow, expelledMG,
colonyTimer, ShishiOdirniranFights. The other 4 (menhirTelUvirith, shrineVivecHumility,
shrineVivecMystery, TGDiscountScript) are unreferenced (`both`, never run; TGDiscount is commented out,
pass 90). No retail script outside the client class uses GetDisposition or SameFaction either (only
the unreferenced huleeya_disposition_check). The engine's own peer reads already go to the avatar, not
the stand-in: getDerivedDisposition(actor, avatar) (combat.cpp getFightTerm backlog 145, the witness in
commitCrime), the avatar's bounty (MWMP::avatarBounty), its faction ranks (mp.setAvatarFactions from the
character doc) and the crime/expel bookkeeping (recordCrime -> PlayerCrime on the owner's client).
Noted, not logged (no failing test): on the peer PlayerCrime (avatarArrestTick) leaves after the same
frame's ActorDeath (actors.tick), so a writ killer's client may apply the murder bounty in the same
Lua pass as its OnDeath grant; the writ's 80/90 text depends on that order. Next finding 398.

## 2026-12-10: peer same-frame send order (finding 398)

Finding 398 (OT3-1786): PlayerCrime now leaves before ActorDeath (avatarCrimeTick ahead of
actors.tick, after avatarMurderTick). The server relays both synchronously (connection.ts
PlayerCrime, worldstate relayActor), so peer send order is client receive order.
Order audit of the peer's onUpdate (global.lua), events a client may read in the same pass:
- PeerMurder -> PlayerCrime -> ActorDeath: correct now (OT3-451, 398).
- ActorDeath before the bars (ActorStatsDynamic): correct (OT3-672). The corpse's loot is the
  client's own copy (#297), not a later event, so OnDeath inventory reads are not stale.
- quests.tick (GlobalScriptVars, TopicsLearned, FactionReactions) runs after actors.tick: a peer
  script's global write in the death frame reaches the client after ActorDeath. Retail OnDeath
  blocks write their globals on the client that runs OnDeath (client-class), so no retail read
  found stale; noted, not logged (no failing case).
- Journal/dialogue results and level-up/stat changes are client-side (the player's own engine),
  not peer events: no peer ordering involved.
Next finding 399.

## 2026-12-13: pass 185, s1704 and an open-world systems audit

Scenario s1704 (unrun, OT3-1786, 0c852f9f4) for finding 398: a witnessed writ kill reads
MT_WritSaren 80, never 90.
Audit, no failing test, nothing logged:
- Rest "enemies nearby" with a friend in combat: a puppet holds the peer's Combat package only
  against the player it fights (actors.lua MP_ActorAI resolves `combat` by player id; a foe that
  is another actor gets a Combat on that actor), so getEnemiesNearby refuses A's rest only when A
  is fought, as in vanilla. Fast travel has no enemies check in vanilla.
- Levelled spawns: decided rule, the lowest avatar level in the spawn's cell (OT3-97/598/663,
  actors.cpp nearestAvatarLevel): a high-level friend never raises a low-level player's spawns.
- Detect Animal/Key/Enchantment: lists the client's own cell copies; containers the character
  touched are resolved from the server's rows on entry (findings 159/160), untouched ones read the
  record (vanilla). A werewolf's Detect Animal shows friends' bodies as NPCs (the vanilla NPC rule).
- NPC sleep schedules and shop hours: vanilla has none (scripted cases run per character).
Next finding 399.

## Pass (2026-12-13): live server log triage (hotfix 13, 72 h), findings 399-400

- **Top warn/error events (count):** client.log 345 (WebGPU texture-size errors and xminescrib bone warnings: a client/asset matter, handled by the WebGPU agents), auth.sso_failed 43 (invite_required: expected while signup is invite-only), actor.dropped 29 (stale peer epoch snapshots in 3 bursts at one moment: expected), item.unexplained_increase 8 (**finding 399**), state.implausible_gain 4 (**finding 400**). Also: death_unconfirmed 2 (followed by a confirmed death: expected), item.redeclared 2 (observe), quest.dropped 1, sim.busy_refused 1.
- **Finding 399 (OT3-1795), fixed:** the first brew of a new record now has a `minted` credit from the ack. itemsource.test.ts (failed first).
- **Finding 401 (OT3-1796), fixed:** a magicka maximum of 0 under a sapped Intelligence is accepted. avatarstats.test.ts (failed first).

## Pass (2026-12-13): logout and session end, finding 404

- **Checked, no defect:** trades (OT3-953 suspend/resume), barters (040), jail (the bounty drop and release come within about 1.5 s, since MP never pauses), the combat-logout linger, escorts (the 120 s grace, a rebind on relog), drop debits, pickup credit at logout, levitation and water breathing (312), a cell change refused at logout (314), the default start announced (402).
- **Finding 404 (OT3-1802), fixed:** Exit and world switch now drain the outbox before PlayerLeaving. Lua runner (failed first: 30 of 70).
Next finding 405.

## Pass (2026-12-13): the close-the-tab path, finding 405, s1706

- **Finding 405 (OT3-1803), fixed:** the outbox's un-acknowledged one-shots died with the tab (close, crash, mobile kill, dead link then close). The durable tail is written through to localStorage per character and the next page's first Welcome replays what the server's ack shows it never applied (stale tails and other characters excluded). Lua runner (failed first). Engine rebake.
- Ruled out: flushing from pagehide (WebSocket cannot be beaconed); server side of an abrupt close (events applied on arrival, oseq persisted).
- Scenario s1706 (unrun) for finding 404: 39 stages plus A1_1_FindSpymaster 1, in-game Exit at once, relog: every stage is there.
- Also: picked the pending list; the INDEX on OpenTES3 carried a duplicate 398 row and the pre-renumber 400 magicka row, removed. SESSION-LOG has some duplicated pass headings from keep-both merges (left as is).
## Pass (2026-12-10): pass 174's Heart lead, finding 297

- **Finding 297 (OT3-1778), real, fixed (engine and peer).** Member-variable reads of a named object (`"heart_akulakhan".countHits`) went through `getMemberLocals` -> `World::getPtr(id)` with no `phaseView`, and the shared dagoth_ur_2's causer-less script read the original Heart (countHits 0) while A's blows counted on A's fork: Fire Shield kept after the Heart fell. Member reads now go through `phaseView`, and a shared actor's causer-less read follows the avatar it fights. Lua runner test; s1700 written, unrun.

- 2026-12-10, audit of finding 297 (on top of cherry-picked e8fbb6775): every retail member-variable reference classified (shared fighting actor / forked actor / causer-run object or global). Reads following the fighter are right; writes and "X"-> actions are not: finding 298 (OT3-1779) limits the fight branch to member reads by a living reader.

- 2026-12-10, pass 176's open choice verified (on top of cherry-picked e8fbb6775, e9727ce59): every retail `set X.var` / `"X"->` aimed at an actor was scanned and classed (per-frame recompute, fight order, one-shot); a causer's write lost with a retired fork copy strands no quest (only the Mournhold museum curator's artifact line): finding 299 (OT3-1780), not a defect, no code. Scenario s1701 (unrun) written for finding 298: a shared thug killed by A during A's Dilborn fork counts on the original Dilborn (world.db memberVars and B's lscript:).

## Pass (2026-12-10): Tribunal and Bloodmoon main lines for two friends, finding 394

- Read against retail: TribEnd (Azura, weather personal per OT3-278), almaScript/Sotha_Alma (OnDeath 100 per 066/163
  rules), Plague_Gedna (ModHealth one-shot, 124), Skaal siege / Hunt (covered by 036/110/163/176), water puzzles (ownwater).
- **New: 394** (OT3-1781): an activator's own stage local (Sotha Sil's body `state`, the power box `PowerOn`) was not
  credited with its stage; fixed in the scanner. Next finding 395.

## Pass (2026-12-10): finding 394's limit, the class sweep, s1702

- **New: 395** (OT3-1782): 394's credit copied any same-named `state` the writer set in the 5 s window; the scanner now
  names the ref (`state@c:14127:1`, `poweron@c:24742:1`) and the server mirrors only that ref's write.
- Sweep of the class (stage writer sets its own local another script reads): the 2 activator rows are in the table; 23
  stage rows (mostly dialogue-result speaker locals: HT_Monopoly votes, HR_Stronghold wives, BM_WildHunt fangTalk, ...)
  are not, listed in 395's doc for triage. Scenario s1702 (unrun) for 394/395. Next finding 396; scenario s1703.

## Pass (2026-12-10): finding 395's 23 rows judged, finding 396

Read every retail writer and reader in 395's list. Copy: ht_monopoly 31-34 mageMonopolyVote, hr_stronghold 231/232
agreedWife, bm_smugglers 93 fightmod (scanner `speakerCreditLocals`, `name@refKey`). Not copy: mercenary contract,
duel day, Heart-Fang's fight, the bear-hunt tracker, Taren's walk, the Bamz fight; Krish's row is spurious (commented
Journal). Test speakercredit396.test.ts; peer rebuild only. OT3-1783.

## 2026-12-10: the Great House questlines past the second contract with friends (finding 397)

- **Stronghold stages:** build timers, Strong1-3 walls, builders, wives' teleport, the Shurdan mine (kwama,
  miners' hiredMiner), the HR_Stronghold prison rescue: all client class per character (scanner run on retail);
  no defect. Guest view: found and fixed finding 397 (OT3-1784), a guest's own drop stranded.
- **House war:** Banden Indarys / Raynasa Rethan enable on GetPCRank (reads-player, client class), their deaths
  are story kills of HH_DestroyIndarysManor / HT_AttackIndarys / HR_AttackRethan / HT_AttackRethan: per character.
- **Council and Hortator votes:** CountTelvanniHortator and the B5-B7 councillors already audited (passes 24, 133);
  nothing new. Not done: an end-to-end scenario of a friend visiting another's stronghold at stage 3.


## 2026-12-10: s1703 and the minor-faction pass (no new finding)

- s1703 (OT3-1785, unrun): A at Indarys stage 3, B at stage 1, C with no stronghold, all in A's party.
  B is a co-builder (has HR_Stronghold, so not a guest: not_yours on A's trophy), C is the guest (397).
- Audited, no defect: the Temple shrines' casts (every `Cast ... Player` in a shrine/altar script,
  including the Gnisis mask, the secret shrine's `"ac_shrine_gnisis"->Cast` and Assarnibibi, is in
  blessing-refs.json); shrinePuzzleCanal_m (world class, MessageBox only, relayed to the causer);
  the Imperial Cult alms donors (per-character journal rows), On-Wan (dialogue only, nothing moves);
  the Erabenimsun / Urshilaku / Zainab story kills (story-kills.json rows; Falura is s1401);
  FreedSlavesCounter is a per-character global.

## 2026-12-10: the "player" faction and crime functions on the sim peer (no new finding)

Systemic audit of every retail script calling GetPCRank, GetPCFacRep, Set/ModPCFacRep, PCRaiseRank,
PCLowerRank, PCJoinFaction, PCExpell(ed), PCClearExpelled, Get/Set/ModPCCrimeLevel, PayFine(Thief)
(scanner run on the retail ESMs, script-classes.json): 56 scripts. 52 are **client** class
(why reads-player: `isPlayerFunc`'s `(get|set|mod|on)?pc..` pattern plus PLAYER_FUNCS' payfine,
payfinethief), so with `[sharing] scriptClasses` on the peer never runs them and they read the causer's
own client: the 20 BILL_MT_Writ* / Writ* OnDeath seen-or-unseen checks, BILL_MT_redeem_writs and
_calc_legit_kills, the 19 Temple / Daedric shrines (GetPCRank Temple, ModPCFacRep), the guild bosses'
OnDeath promotions (enoHlaaluScript, sjoringScript, Trebonius, Varus Vantinius, Bolvyn), Banden
Indarys / Raynasa Rethan / Reynel Uvirith, Menhir Telnaga, MoonAndStar, MaduraFollow, expelledMG,
colonyTimer, ShishiOdirniranFights. The other 4 (menhirTelUvirith, shrineVivecHumility,
shrineVivecMystery, TGDiscountScript) are unreferenced (`both`, never run; TGDiscount is commented out,
pass 90). No retail script outside the client class uses GetDisposition or SameFaction either (only
the unreferenced huleeya_disposition_check). The engine's own peer reads already go to the avatar, not
the stand-in: getDerivedDisposition(actor, avatar) (combat.cpp getFightTerm backlog 145, the witness in
commitCrime), the avatar's bounty (MWMP::avatarBounty), its faction ranks (mp.setAvatarFactions from the
character doc) and the crime/expel bookkeeping (recordCrime -> PlayerCrime on the owner's client).
Noted, not logged (no failing test): on the peer PlayerCrime (avatarArrestTick) leaves after the same
frame's ActorDeath (actors.tick), so a writ killer's client may apply the murder bounty in the same
Lua pass as its OnDeath grant; the writ's 80/90 text depends on that order. Next finding 398.

## 2026-12-10: peer same-frame send order (finding 398)

Finding 398 (OT3-1786): PlayerCrime now leaves before ActorDeath (avatarCrimeTick ahead of
actors.tick, after avatarMurderTick). The server relays both synchronously (connection.ts
PlayerCrime, worldstate relayActor), so peer send order is client receive order.
Order audit of the peer's onUpdate (global.lua), events a client may read in the same pass:
- PeerMurder -> PlayerCrime -> ActorDeath: correct now (OT3-451, 398).
- ActorDeath before the bars (ActorStatsDynamic): correct (OT3-672). The corpse's loot is the
  client's own copy (#297), not a later event, so OnDeath inventory reads are not stale.
- quests.tick (GlobalScriptVars, TopicsLearned, FactionReactions) runs after actors.tick: a peer
  script's global write in the death frame reaches the client after ActorDeath. Retail OnDeath
  blocks write their globals on the client that runs OnDeath (client-class), so no retail read
  found stale; noted, not logged (no failing case).
- Journal/dialogue results and level-up/stat changes are client-side (the player's own engine),
  not peer events: no peer ordering involved.
Next finding 399.

## 2026-12-13: pass 185, s1704 and an open-world systems audit

Scenario s1704 (unrun, OT3-1786, 0c852f9f4) for finding 398: a witnessed writ kill reads
MT_WritSaren 80, never 90.
Audit, no failing test, nothing logged:
- Rest "enemies nearby" with a friend in combat: a puppet holds the peer's Combat package only
  against the player it fights (actors.lua MP_ActorAI resolves `combat` by player id; a foe that
  is another actor gets a Combat on that actor), so getEnemiesNearby refuses A's rest only when A
  is fought, as in vanilla. Fast travel has no enemies check in vanilla.
- Levelled spawns: decided rule, the lowest avatar level in the spawn's cell (OT3-97/598/663,
  actors.cpp nearestAvatarLevel): a high-level friend never raises a low-level player's spawns.
- Detect Animal/Key/Enchantment: lists the client's own cell copies; containers the character
  touched are resolved from the server's rows on entry (findings 159/160), untouched ones read the
  record (vanilla). A werewolf's Detect Animal shows friends' bodies as NPCs (the vanilla NPC rule).
- NPC sleep schedules and shop hours: vanilla has none (scripted cases run per character).
Next finding 399.

## Pass (2026-12-13): live server log triage (hotfix 13, 72 h), findings 399-400

- **Top warn/error events (count):** client.log 345 (WebGPU texture-size errors and xminescrib bone warnings: a client/asset matter, handled by the WebGPU agents), auth.sso_failed 43 (invite_required: expected while signup is invite-only), actor.dropped 29 (stale peer epoch snapshots in 3 bursts at one moment: expected), item.unexplained_increase 8 (**finding 399**), state.implausible_gain 4 (**finding 400**). Also: death_unconfirmed 2 (followed by a confirmed death: expected), item.redeclared 2 (observe), quest.dropped 1, sim.busy_refused 1.
- **Finding 399 (OT3-1795), fixed:** the first brew of a new record now has a `minted` credit from the ack. itemsource.test.ts (failed first).
- **Finding 401 (OT3-1796), fixed:** a magicka maximum of 0 under a sapped Intelligence is accepted. avatarstats.test.ts (failed first).

## 2026-12-13 pass: multi-tab / multi-device

- s1707 written for finding 405 (unrun): mute the socket, write five stages, reload, assert each once (engine + server journalLog).
- Audited one character in two tabs/devices: server is newcomer-wins (SUPERSEDED, resume ticket revoked), oseq dedup is
  per character, so no double writes server side. Client: the 405 journal key is per origin, shared by tabs -> finding 406
  (OT3-1804), fixed with a signed, claimed slot and onEnded for SUPERSEDED/KICKED/BANNED.
- Not yet checked: a dead-link tab A that reconnects after B joined (it would supersede B: ping-pong); item duplication
  across the supersede boundary (A's in-flight ItemGain vs B's restore) -- next pass.
## Pass (2026-12-13): two tabs and the hand-over, findings 407-408

- **Finding 407 (OT3-1805), fixed:** a superseded resume token is answered SUPERSEDED (was AUTH_FAILED, which led to a fresh-ticket login kicking the newer tab); a Failed client never redials from onClose. supersededresume.test.ts, Lua runner (failed first).
- **Finding 408 (OT3-1806), fixed:** the newest Welcome owns the character's stored outbox; an older tab stops writing it. Lua runner (failed first).
- **Checked, no defect:** server dedup across sessions (per-character oseq in the shared doc cache; the old session closes synchronously before the new Welcome's ack); resume-over-live cannot target the newer tab (the superseded session's token leaves `sessions` at cleanup).
Next finding 409.
## Pass (2026-12-10): pass 174's Heart lead, finding 297

- **Finding 297 (OT3-1778), real, fixed (engine and peer).** Member-variable reads of a named object (`"heart_akulakhan".countHits`) went through `getMemberLocals` -> `World::getPtr(id)` with no `phaseView`, and the shared dagoth_ur_2's causer-less script read the original Heart (countHits 0) while A's blows counted on A's fork: Fire Shield kept after the Heart fell. Member reads now go through `phaseView`, and a shared actor's causer-less read follows the avatar it fights. Lua runner test; s1700 written, unrun.

- 2026-12-10, audit of finding 297 (on top of cherry-picked e8fbb6775): every retail member-variable reference classified (shared fighting actor / forked actor / causer-run object or global). Reads following the fighter are right; writes and "X"-> actions are not: finding 298 (OT3-1779) limits the fight branch to member reads by a living reader.

- 2026-12-10, pass 176's open choice verified (on top of cherry-picked e8fbb6775, e9727ce59): every retail `set X.var` / `"X"->` aimed at an actor was scanned and classed (per-frame recompute, fight order, one-shot); a causer's write lost with a retired fork copy strands no quest (only the Mournhold museum curator's artifact line): finding 299 (OT3-1780), not a defect, no code. Scenario s1701 (unrun) written for finding 298: a shared thug killed by A during A's Dilborn fork counts on the original Dilborn (world.db memberVars and B's lscript:).

## Pass (2026-12-10): Tribunal and Bloodmoon main lines for two friends, finding 394

- Read against retail: TribEnd (Azura, weather personal per OT3-278), almaScript/Sotha_Alma (OnDeath 100 per 066/163
  rules), Plague_Gedna (ModHealth one-shot, 124), Skaal siege / Hunt (covered by 036/110/163/176), water puzzles (ownwater).
- **New: 394** (OT3-1781): an activator's own stage local (Sotha Sil's body `state`, the power box `PowerOn`) was not
  credited with its stage; fixed in the scanner. Next finding 395.

## Pass (2026-12-10): finding 394's limit, the class sweep, s1702

- **New: 395** (OT3-1782): 394's credit copied any same-named `state` the writer set in the 5 s window; the scanner now
  names the ref (`state@c:14127:1`, `poweron@c:24742:1`) and the server mirrors only that ref's write.
- Sweep of the class (stage writer sets its own local another script reads): the 2 activator rows are in the table; 23
  stage rows (mostly dialogue-result speaker locals: HT_Monopoly votes, HR_Stronghold wives, BM_WildHunt fangTalk, ...)
  are not, listed in 395's doc for triage. Scenario s1702 (unrun) for 394/395. Next finding 396; scenario s1703.

## Pass (2026-12-10): finding 395's 23 rows judged, finding 396

Read every retail writer and reader in 395's list. Copy: ht_monopoly 31-34 mageMonopolyVote, hr_stronghold 231/232
agreedWife, bm_smugglers 93 fightmod (scanner `speakerCreditLocals`, `name@refKey`). Not copy: mercenary contract,
duel day, Heart-Fang's fight, the bear-hunt tracker, Taren's walk, the Bamz fight; Krish's row is spurious (commented
Journal). Test speakercredit396.test.ts; peer rebuild only. OT3-1783.

## 2026-12-10: the Great House questlines past the second contract with friends (finding 397)

- **Stronghold stages:** build timers, Strong1-3 walls, builders, wives' teleport, the Shurdan mine (kwama,
  miners' hiredMiner), the HR_Stronghold prison rescue: all client class per character (scanner run on retail);
  no defect. Guest view: found and fixed finding 397 (OT3-1784), a guest's own drop stranded.
- **House war:** Banden Indarys / Raynasa Rethan enable on GetPCRank (reads-player, client class), their deaths
  are story kills of HH_DestroyIndarysManor / HT_AttackIndarys / HR_AttackRethan / HT_AttackRethan: per character.
- **Council and Hortator votes:** CountTelvanniHortator and the B5-B7 councillors already audited (passes 24, 133);
  nothing new. Not done: an end-to-end scenario of a friend visiting another's stronghold at stage 3.


## 2026-12-10: s1703 and the minor-faction pass (no new finding)

- s1703 (OT3-1785, unrun): A at Indarys stage 3, B at stage 1, C with no stronghold, all in A's party.
  B is a co-builder (has HR_Stronghold, so not a guest: not_yours on A's trophy), C is the guest (397).
- Audited, no defect: the Temple shrines' casts (every `Cast ... Player` in a shrine/altar script,
  including the Gnisis mask, the secret shrine's `"ac_shrine_gnisis"->Cast` and Assarnibibi, is in
  blessing-refs.json); shrinePuzzleCanal_m (world class, MessageBox only, relayed to the causer);
  the Imperial Cult alms donors (per-character journal rows), On-Wan (dialogue only, nothing moves);
  the Erabenimsun / Urshilaku / Zainab story kills (story-kills.json rows; Falura is s1401);
  FreedSlavesCounter is a per-character global.

## 2026-12-10: the "player" faction and crime functions on the sim peer (no new finding)

Systemic audit of every retail script calling GetPCRank, GetPCFacRep, Set/ModPCFacRep, PCRaiseRank,
PCLowerRank, PCJoinFaction, PCExpell(ed), PCClearExpelled, Get/Set/ModPCCrimeLevel, PayFine(Thief)
(scanner run on the retail ESMs, script-classes.json): 56 scripts. 52 are **client** class
(why reads-player: `isPlayerFunc`'s `(get|set|mod|on)?pc..` pattern plus PLAYER_FUNCS' payfine,
payfinethief), so with `[sharing] scriptClasses` on the peer never runs them and they read the causer's
own client: the 20 BILL_MT_Writ* / Writ* OnDeath seen-or-unseen checks, BILL_MT_redeem_writs and
_calc_legit_kills, the 19 Temple / Daedric shrines (GetPCRank Temple, ModPCFacRep), the guild bosses'
OnDeath promotions (enoHlaaluScript, sjoringScript, Trebonius, Varus Vantinius, Bolvyn), Banden
Indarys / Raynasa Rethan / Reynel Uvirith, Menhir Telnaga, MoonAndStar, MaduraFollow, expelledMG,
colonyTimer, ShishiOdirniranFights. The other 4 (menhirTelUvirith, shrineVivecHumility,
shrineVivecMystery, TGDiscountScript) are unreferenced (`both`, never run; TGDiscount is commented out,
pass 90). No retail script outside the client class uses GetDisposition or SameFaction either (only
the unreferenced huleeya_disposition_check). The engine's own peer reads already go to the avatar, not
the stand-in: getDerivedDisposition(actor, avatar) (combat.cpp getFightTerm backlog 145, the witness in
commitCrime), the avatar's bounty (MWMP::avatarBounty), its faction ranks (mp.setAvatarFactions from the
character doc) and the crime/expel bookkeeping (recordCrime -> PlayerCrime on the owner's client).
Noted, not logged (no failing test): on the peer PlayerCrime (avatarArrestTick) leaves after the same
frame's ActorDeath (actors.tick), so a writ killer's client may apply the murder bounty in the same
Lua pass as its OnDeath grant; the writ's 80/90 text depends on that order. Next finding 398.

## 2026-12-10: peer same-frame send order (finding 398)

Finding 398 (OT3-1786): PlayerCrime now leaves before ActorDeath (avatarCrimeTick ahead of
actors.tick, after avatarMurderTick). The server relays both synchronously (connection.ts
PlayerCrime, worldstate relayActor), so peer send order is client receive order.
Order audit of the peer's onUpdate (global.lua), events a client may read in the same pass:
- PeerMurder -> PlayerCrime -> ActorDeath: correct now (OT3-451, 398).
- ActorDeath before the bars (ActorStatsDynamic): correct (OT3-672). The corpse's loot is the
  client's own copy (#297), not a later event, so OnDeath inventory reads are not stale.
- quests.tick (GlobalScriptVars, TopicsLearned, FactionReactions) runs after actors.tick: a peer
  script's global write in the death frame reaches the client after ActorDeath. Retail OnDeath
  blocks write their globals on the client that runs OnDeath (client-class), so no retail read
  found stale; noted, not logged (no failing case).
- Journal/dialogue results and level-up/stat changes are client-side (the player's own engine),
  not peer events: no peer ordering involved.
Next finding 399.

## 2026-12-13: pass 185, s1704 and an open-world systems audit

Scenario s1704 (unrun, OT3-1786, 0c852f9f4) for finding 398: a witnessed writ kill reads
MT_WritSaren 80, never 90.
Audit, no failing test, nothing logged:
- Rest "enemies nearby" with a friend in combat: a puppet holds the peer's Combat package only
  against the player it fights (actors.lua MP_ActorAI resolves `combat` by player id; a foe that
  is another actor gets a Combat on that actor), so getEnemiesNearby refuses A's rest only when A
  is fought, as in vanilla. Fast travel has no enemies check in vanilla.
- Levelled spawns: decided rule, the lowest avatar level in the spawn's cell (OT3-97/598/663,
  actors.cpp nearestAvatarLevel): a high-level friend never raises a low-level player's spawns.
- Detect Animal/Key/Enchantment: lists the client's own cell copies; containers the character
  touched are resolved from the server's rows on entry (findings 159/160), untouched ones read the
  record (vanilla). A werewolf's Detect Animal shows friends' bodies as NPCs (the vanilla NPC rule).
- NPC sleep schedules and shop hours: vanilla has none (scripted cases run per character).
Next finding 399.

## Pass (2026-12-13): live server log triage (hotfix 13, 72 h), findings 399-400

- **Top warn/error events (count):** client.log 345 (WebGPU texture-size errors and xminescrib bone warnings: a client/asset matter, handled by the WebGPU agents), auth.sso_failed 43 (invite_required: expected while signup is invite-only), actor.dropped 29 (stale peer epoch snapshots in 3 bursts at one moment: expected), item.unexplained_increase 8 (**finding 399**), state.implausible_gain 4 (**finding 400**). Also: death_unconfirmed 2 (followed by a confirmed death: expected), item.redeclared 2 (observe), quest.dropped 1, sim.busy_refused 1.
- **Finding 399 (OT3-1795), fixed:** the first brew of a new record now has a `minted` credit from the ack. itemsource.test.ts (failed first).
- **Finding 401 (OT3-1796), fixed:** a magicka maximum of 0 under a sapped Intelligence is accepted. avatarstats.test.ts (failed first).

## 2026-12-13 pass: the server restart seen by players, finding 409; 408 reworked on 406

- **Finding 408 (OT3-1806), redone on 406's design (d710da25c):** an emptied outbox slot had no tab signature, so an older tab wrote its stale tail into it. An empty tail is now stored signed. Lua runner (failed first).
- **Finding 409 (OT3-1807), fixed:** WorldClock.stop() did not save, so every graceful restart lost up to 60 s of game time. clockshutdown.test.ts (failed first).
- **Audited, no failing test:** close() order: disconnects park resume tickets, downs, departures, refusals and dropped talks. The stores flush after every writer is quiesced, with a bounded 10 s drain. cellStore.close awaits the global write. Trades have no escrow: they are suspended in memory and lost on restart, and the items never left the packs. Escorts end on restart by design (escort.ts RESTART). simPeers.stopAll SIGKILLs the peer, so NPC poses the peer had not reported since its last snapshot are lost. That is inherent to the snapshot cadence.
- Not yet checked: the client's SHUTDOWN redial timing and the loading overlay; the re-join placement of a player who was mid-door at shutdown.
Next finding 410.

## 2026-12-13 pass: pass 193's open restart items, finding 410

- **Finding 410 (OT3-1808), fixed:** close() now asks every sim peer for a fresh snapshot (SimFreeze) of its held cells, with a 1.5 s deadline, before SIGKILLing it. shutdownfreeze.test.ts (failed first).
- **Audited, no failing test:** SHUTDOWN is a transient disconnect on the client (net.lua TRANSIENT_DISCONNECT): it sets serverRestarting, which puts the page's loading screen up at once (no chat line, HUD unchanged; a plain drop waits NET_QUIET_MS = 5 s); input is paused, the redial backs off 1 s doubling to a 30 s full-jitter cap, so a rejoin lands within ~0-30 s of the server coming back. Resume tickets are saved across a graceful restart (resume.save/load, window 300 s), so the rejoin is in place; past the window an SSO player gets one page reboot with a fresh ticket. Mid-door: the ticket keeps the last declared cell and pose, so the player lands on one side of the door, never between. Mid-dialogue: the cut talk is saved (OT3-557) and its replay admitted.
Next finding 411.

## 2026-12-13 pass: character progression with friends, finding 411

- **Finding 411 (OT3-1809), fixed:** a character switch in one tab kept the last character's read skill books and level progress; the record now replaces both (mp.setUsedIds, applyUsedBooks, applyLevelProgress). Lua runner (failed first).
- **Audited, no failing test:** skill books per character, weapon/armour skill uses from the peer's blow, the stat-raise bucket for trainers/books/level-ups, level-up and reputation rules, powers once a day per character, service fees and spell purchases, crafted quotas. Open: Cast-on-Strike Enchant use against a peer NPC (C++).
Next finding 412.

## Pass (2026-12-13): magic with friends, finding 412

- **Pass 195's open question settled:** a Cast-on-Strike effect on a peer NPC lands once, on the peer (spelleffects.cpp never forwards WhenStrikes). Charge and the Enchant use did not: **finding 412 (OT3-1810), fixed** -- they follow the avatar's landed blow now. avatarskilluse.test.ts, Lua runner (failed first).
Next finding 413.

## Pass (2026-12-13): magic with friends (continued), finding 413

- **Finding 413 (OT3-1811), fixed:** Calm/Demoralize on the actor fighting a party friend now lands (combat.lua mindRefusal). Lua runner (failed first).
- **Audited, no failing test:** the never-tables (no mind/teleport/soul trap on avatars; no Command/Frenzy Humanoid or teleports on actors: OT3-169 design); summons (finding 084/107/121, the summoner's hand rule in avatar.lua); Recall/party follow (151/152); friendly cures/buffs (260-265).
- Not yet checked: area harmful spells catching a friend under the PvP veto vs vanilla; Divine/Almsivi Intervention with a party follow offer.
Next finding 414.

## Pass (2026-12-13): area spells, Interventions and magic edges with friends (pass 413's open items), no new finding

- **Area harmful spell catching a party friend, PvP off: audited, no failing test.** The caster's client never lets harm reach a player: combat.lua onPuppetSpellHit keeps only the beneficial effects under the PvP veto (duels excepted), and combat.ts resolveOwner vetoes harm again server-side. No crime: canCommitCrimeAgainst exempts player bodies (avatars on the peer, player puppets on a client), so no assault, bounty or witness report. Strangers are PLAYER_PHASE on a client and explodeSpell checks phasesMeet, so a blast does not even reach them. The party stays intact. A party member's companion caught in the blast gets vanilla's friendly-hit grace per attacker (finding 018: spelleffects.cpp onHit -> friendlyHit, forkrule.friendlyBy), and turns only on the 4th harmful effect, as it would on its leader. This differs from vanilla only in that the friend's own body takes no damage, which is what PvP off means.
- **Divine/Almsivi Intervention and Recall with a friend in the cell: audited, no failing test.** Only the caster teleports. The interventions and Recall are in both never-tables, so they cannot be cast on a friend or an actor. Followers and escorts stay behind, as in vanilla (finding 025: loneJump/`alone`, carriesFollowers). The party is offered no free follow (finding 152: tripBought false for a lone jump). A friend left beside an escort takes over its lead after LEAD_AWAY_MS (finding 296). If nobody comes back within ESCORT_GRACE_MS (120 s), the escort ends where the copy stands. Vanilla keeps the AiEscort package instead, and the NPC resumes when the player returns.
- **Open, not proven:** whether every retail escort re-issues its order when spoken to again after that abandonment. PLAYTEST-OPS row 4 already says "not checked". An ESM scan found 62 NPCs whose dialogue results AiEscort/AiFollow the player. 7 re-issue from a Greeting; most of the rest use a topic such as "travel together". Whether that topic still passes its filters after the start stage needs a per-NPC filter judgement (dialogue-filter.mjs answer() with the post-start journal). That is the next pass's first item.
- **Magic edges: audited, no failing test.** The player puppet seam (spelleffects.cpp) returns before applyProtections, so a friend's Reflect or Spell Absorption is rolled once, on the owner's engine, against the forwarded beneficial effects (vanilla: absorption eats a heal and gives magicka). A reflection comes back flagged ignoreReflect (backlog 254). Absorb and Drain are harmful, so the PvP veto drops them between friends. Dispel is not Harmful in its record, so it crosses the veto onto a PARTY friend only (strangers are phased out), like a Dispel on a vanilla companion. It also cures a friend's poison or paralysis, so it stays allowed.
Next finding 414.

## Pass 199 (2026-12-22): escort restart after abandonment, finding 414

- **Finding 414 (OT3-1816), fixed:** an escort left behind for 120 s, by a logout or by a restart ended for good. It now waits (PlayerDoc.escortWaits) and follows again when its character is back. escortwait.test.ts (failed first).
- **Per-NPC check:** 66 speakers order a follow of the player; 38 can always order it again, 28 have at least one start that cannot (list and limits in the finding). All the NPCs ordered are phase-relevant except Rerlas's rats, which are restartable.
- Not yet checked: the resumed copy on a real peer (no harness scenario; s1708 is free for it).
Next finding 415.

## Pass 200 (2026-12-22): finding 414's open items, then the least covered single-player systems; findings 415-419

- **Finding 415 (OT3-1824), fixed:** a staff quest reset now also drops an escort's saved wait in its home cell. factadmin.test.ts (failed first).
- **s1708 (OT3-1816), written, unrun:** two players, an escort is left behind, waits, and follows again.
- **Finding 416 (OT3-1855), fixed:** the Exit sends the script notes still behind the 20/s meter; a flood of notes is named in the server log. Lua runner (failed first). Needs finding 435.
- **Finding 417 (OT3-1861), fixed:** the Mages Guild supply chest (and 356 placed plants, 13 merchants) kept the content file's spelling in the server's rolls. The chest refilled itself while it was looted and nothing was recorded, or items vanished, or takes were refused. Live on 2026-12-20 and -21. organic-roll.test.ts and the Lua runner (failed first). s1709 written, unrun.
- **Finding 418 (OT3-1880), fixed:** curing a sapped Intelligence at a Temple altar was refused by the magicka restore budget. Live on 2026-12-17. avatarstats.test.ts (failed first).
- **Finding 419 (OT3-1885), fixed:** each item granted from Lua queued a useless script note. With 417's loop this fits the late story notes of 2026-12-21, the source finding 435 left open. Lua runner (failed first).
- **Scenarios s1630 and s1682, corrected, unrun:** they looked for a record name in a `c:N:N` key and could not pass.
- **Read only, no defect found:** the repair of maximum fatigue and magicka at login (a worn or innate Fortify is taken off the saved maximum and the engine puts it back); a refused sale of a quest item (the merchant takes the gold back); the causes accepted for repair, recharge and Disintegrate; the speed limits for Icarian Flight, which has a test. Nine days of live logs hold no movement refusal.
- **By design, worth a decision:** quest items cannot be dropped, and that includes the Addamasartus slave key. One player tried four times (2026-12-20).
- **Open, not proven:** common_shoes_01 +1 with no source 15 s after a login (2026-12-21). A refused sale's returned item is logged as `item.unexplained_increase`: the refused drop has a `returned` credit, the refused put has none (observe only).
- Not reached: alchemy apparatus quality, Slowfall, prison and vampirism beside a friend (earlier passes cover the last two alone), Tribunal/Bloodmoon arrivals.
Findings 415-419 are used; 420-464 were handed to other agents on this date.

## Pass 208 (2026-12-23): between a script on one engine and a record on the server; findings 1443 (second half), 1442 (second half), 1447, 1448, 1449

All by reading, over the scripts of the three ESMs and the script-classes table. "Page" = runs on the player's page with script classes on.

| Seam | Retail scripts | Result |
|---|---|---|
| OnPCAdd / OnPCDrop / OnPCRepair | 3 / 0 / 0 | bound to the player or right for a friend as well |
| Pick-up by OnActivate, thing laid down for a friend | about 75 item scripts | cursed shrine things: 1447. Notes and books: each character's own first time |
| OnPCEquip | 30, all page | 533 holds. Lead, rare: a Bal Molagmer glove or the Council helm lying on the ground writes 0 to the wearer's global |
| World script that swallows an activation (the fake ash mask) | `noPickUp` | forwarded to the simulator, nothing picked up |
| GetDetected / GetLOS / StartCombat by name | 2 on the simulator that matter | 1449 (open). On the page there is one body per name |
| SayDone | 24, all page | 920 and OT3-682/786 hold, also with the sound suspended |
| PlaceAtPC | 15 (4 unused) | 1447; the others are the player's own spawns (120, 704) |
| ExplodeSpell from a thing | 5 | 1448 |
| Cast from an activator on the player | about 45, page or both | on one's own page. What a friend beside a proximity mine sees was not checked |
| Rented rooms, day counters | 62 readers of the clock | 748, 815, 1185, 1294 hold |

## Pass 209 (2026-12-23): what a script does once and remembers, against what a login brings back; findings 1450 to 1454

By reading, over all 1207 scripts of the three masters; what looked wrong was then shown with a test. None of it has been played.

| What a script does once | Result |
|---|---|
| Plays a group (bridges, cave-ins, the Heart) | 1450. The levers of the Clockwork City start shut and open at the next pull or two. The ice wall in the Halls of Penumbra stands again: looks only |
| Says "worn / not worn" every frame | 1451 |
| Moves or turns something | 187, 817, 818, 819 hold; the plague rocks set their place every frame |
| Moves the room's water | 1452; the cranks and trapdoors of the Forgotten Sewer shut nobody in |
| Shows or hides something elsewhere | 21 scripts name a thing that no phase table knows: character creation, steam and lamps, trees, Nchuleftingth's wall (819), the maze's statues (887) and `startup`: nothing on a quest's way is lost |
| Locks or unlocks | kept as the character's own fact |
| `SetFight 100` without `StartCombat` | 1453; Almalexia, the Talos traitors, Giras's brothers. The Imperfect is left as it is |
| Adds to somebody else's numbers | 1454; the others are 124, 125 and OT3-900 |
| Switches teleporting, levitation or the controls off | DECISIONS OT3-651, findings 695, 696 and 808 hold |
| Changes a region's weather | kept (OT3-278) |
| Puts a thing down | four rings that are only a flash of light; people and creatures: 146, 180, 481 |
| A mine or a trapped rug beside a friend | no fault: each page has its own mine, which goes off at 300 units; my blast on a friend is refused without a mark against anybody |

Reloads in the middle of a trade, a training, a made spell, a level-up, a trip, a death or a message box all have findings already (040, 092,
135, 243, 556, 738, 913, 1270) and were not played again. Not looked at: the same table with script classes off beyond what 818, 1390 and 1391 say.

## Pass 210 (2026-12-23): script classes off, the background tab, and limits that lose progress without a word; findings 1455 to 1457

Read and counted in the files of the three masters; what looked wrong was then shown with a test. None of it has been played.

| Looked at | Result |
|---|---|
| Classes off: 173 page scripts on placed objects that start again from zero at a login and are not filed | about 45 read in full: nearly all find their place again from the journal or a death, or only greet once more |
| Of these, the 22 that hide their object while a memory is empty | 1457 (Taren Andoren); the other 21 are kept or put themselves right |
| Classes on: who gets one of the 32 places a page files | 1455 |
| Background tab: a quest scene, an escort, a fight, a speech that holds the controls | no new fault. A worker keeps the page going, poses are held and sent on return, "arrived" and the end of a speech hold (703, 920, OT3-682, 1090) |
| Limits: cells with a character's own changes (512) | 1456 |
| Limits: what people and scripts remember | enough: at most about 3,040 values against 4,000; 59 global scripts with variables against 64 |
| Limits: script orders a minute, for a stage that sets a crowd fighting | enough: 14 fighters in the fullest cell against 60 |
| Limits: a trade of more than 32 kinds of item | the report is cut, but it only explains where items came from (observe); the items and the gold go their own way |
| Things that assume one player | compared with the index only: sleep, jail, disease, vampires, training, trips, companions, soul gems all have findings. Nothing new was read there |

Low, not fixed: beyond 500 people whose opinion of a character changed, the oldest opinion is forgotten; beyond 256 kinds of stolen goods, some
marks of theft (in the thief's favour). With classes off the centurion of Baladas follows again after each login. A page files only its own cell, so a
script that acts just across an outdoor border is not filed until the player crosses it.

## Pass 211 (2026-12-23): things that assume one player, the login with script classes off, and characters left stuck; findings 1458, 1459, 1550 to 1564

Read in the scripts of the three masters and in our code; faults were then shown with a test. None of it has been played.

| Looked at | Result |
|---|---|
| Classes off: the page scripts pass 210 had not read (all 173 now read, and a machine search over their memory) | 1458 (Hircine's question), 1459 (the bear hunt's trackers) |
| Scripts a stage starts, lost before 466 and 1156 were fixed | 1550 (22 more), 1551 (the werewolf's dreams) |
| Enemies a quest counts, shared out in a party | 1552 (classes off only), 1553 (who is short already), 1554 and 1555 (gone before the script read the death) |
| What a quest line does to somebody else, when the page closes on it | 1556 (Mehra Milo's prison, Korst Wind-Eye's lake: 52 acts) |
| The player's own place and the errand's object, when the page closes on the line | 1557 (Clockwork City, Hircine's maze), 1558 (five errands) |
| Killing a merchant, trainer or guide others need | no fault: 1072 placed service people, none stands up again by the data; a peaceful person's death is private to who struck them |
| Levelled chests, restocking, rest and wait, jail, disease, vampires, training, trips, soul gems, doors and traps, bounty | compared with the index and the scripts that touch them: each has findings; nothing new. Not played again |
| Two friends, one of whom reloads or crashes in the middle | 1560 (the friend misses a quest step), 1561 (the leader's own page goes with it). Read and found covered: escorts (210, 741, 745, 1442, 1600), private fights (569, 771), the fall and the helping hand, trips (806), the talk (its lock goes with the session) |
| The server restarts once with everybody in the middle | 1562 (the first friend back goes on alone), 1563 (the lead goes to whoever has loaded first), 1564 (both after a crash); escorts, private fights and things placed for one player read, nothing found; the walks and the messages told once are with others |
| A friend whose page reloads against one who stays beside the leader | nothing: 9285 runs of one step, two, three or a whole quest, each three ways (there, away, away with the leader gone too), end in the same record and the same messages. `latecredit1560.test.ts` keeps the short form. A step more than five minutes after the friend's page went is not kept (the rule of 1560) |
| Two friends play each of the 756 planned quests: one leads, turns about, one misses a step (`questrows.test.ts` with ROWS=. ROWS_STAND=1, retail lines, the server's credit) | 706 clean. 27 the replay cannot play for one alone, so it says nothing of friends there. The other 23 were read: the plan asks for a line the friend no longer needs, or the person was dead before the friend asked, as for one player. In four (FG_DeseleDebt, MG_PayDues, HR_TaxCollector, IC9_Argonian_Alms) the gold went to whoever talked, and a friend who hands in for themselves brings their own: the rule "never gold" |
| Stuck for good before a fix, and no way back in the record | 436, 472, 484/1286, 594, 989, 1123, 1130, 1162, 1272, 1456, 1459's wrong count, 1491, `krishcount`: staff only, with the player's own account |

Low, not fixed: with classes off `fab_cent_fight_watch` places its creatures again at each login. `clientscript` (Audenian Valius) is a carried
item's script, whose memory is kept since 594.
