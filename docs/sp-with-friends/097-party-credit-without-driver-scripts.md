# 097: Party credit never started the quest-driver scripts (the Hortator and Nerevarine titles, strongholds)

- **Where:** `server/tools/scan-quests.mjs` (`parseScript` endif handling; phase-quests.json `scripts`),
  `server/src/phase/effectcheck.ts` (`stageScripts`), `server/src/core/quests.ts` (`creditParty`).
- **Question (pass 24):** what happens to the Hortator and Nerevarine titles for friends who are at different points in the main quest?
- **What vanilla assumes:** the one player who takes the Moon-and-Star from Azura's hand runs MoonAndStar. It writes
  A2_6_Incarnate 50, joins the Nerevarine faction, adds the six councilor/Hortator topics, and starts **All_Hortator** and
  **All_Nerevarine**. Those global scripts poll the journal and write B8_All_Hortator 50 once B5, B6 and B7 are at 50, and
  B8_All_Nerevarine 50 once B1 to B4 are. Saryoni, Danso Indules and the seventh trial all gate on those two stages.
- **What happened with friends:** a friend standing in the cavern was credited A2_6_Incarnate 50, the faction (088) and the
  topics (085), but the scripts ran on the picker's engine only. The friend's titles were never counted automatically: the
  journal never said "named Hortator". Nibani's "X hortator" and "X nerevarine" lines also write the stages (a fallback),
  so the main quest was not hard-blocked. Worse, the scanner had lost MoonAndStar's AddTopics, so the credited friend had
  no "Redoran Hortator" topics until A2_6 60.
- **Same gap, harder:** HR/HH/HT_Stronghold 50/90/170/270 start the build timers (Strong_Build_Start_R and the others), which
  count the days and write the next stage. A member credited the stage beside a House friend never had them: their
  stronghold was never built and the quest stuck. Also TR_Blade 60's BladeFixScript, the Colony timers, Fast Eddie's,
  Holmar's and the job-hunt cell checks: 17 retail quests.
- **Root cause 2 (scanner):** every statement after a nested `if ... endif` started a new block with no stage. MoonAndStar's
  StartScripts and AddTopics follow its GetPCRank ifs, so the tables credited A2_6_Incarnate 50 with no topics, no
  scripts and no ghost Enables. Colony_Update 50 lost its ColonyState 20.
- **Severity:** medium (the titles: a missing automatic step, with the dialogue fallback). High for a credited stronghold (stuck).
- **Fix (OT3-1551):** after `endif` the enclosing arm's block goes on. On retail this changes only A2_6_Incarnate 50 (6
  topics, the ghost enables), Colony_Update 50 (ColonyState 20) and 7 stages' effect attribution. Items, standing and choices
  are unchanged. The scanner lists per stage the quest-driver scripts EVERY writer starts (`scripts`). A driver is a
  client-class script whose every line is a declaration, set, if/else, return, Journal, AddTopic, MessageBox or StopScript.
  No script that moves the player, fights, teleports or hands out items qualifies. Party credit starts them on the member's
  engine (`ClientScriptStart`) and keeps them on the character (`doc.scripts`, backlog 219), so a relog resumes them.
- **Proof:** `server/test/questscan.test.ts` "finding 097: ..." and `server/test/questcredit.test.ts` "party credit starts
  the quest-driver scripts..." (fail on the old code). Needs a peer rebuild (phase tables). No engine change: the client's
  `MP_ClientScriptStart` handler already exists (OT3-292).
- **Read, no other defect:** a title itself is never credited to a member who did not earn it. B5_RedoranHort, B6 and B7 have
  no stage below 50, so party credit cannot move anyone onto them. Each friend gathers their own votes; a councilor's vote
  stage can be credited, as any stage can. Greetings ("Hail, Hortator") filter on the speaker's own journal. B8_Failed_Nerevarine
  (a wise woman's or ashkhan's OnDeath) belongs to the killer alone (066, OT3-292).
