# 621: a promotion of several ranks in one conversation was marked implausible, and a friend got one rank of it

- **Where:** `server/src/core/quests.ts` (`faction`, `creditStanding`), `server/tools/scan-quests.mjs`.
- **What:** some conversations raise the rank more than once. Vedam Dren makes the player Hlaalu Grandmaster with two
  steps (HH_WinCamonna 100 and 110). Aryon makes the player Telvanni Archmagister with two or three (HT_Archmagister 10,
  and his lines after the Hortator vote or Gothren's death). Also FG_KillHardHeart 100 and MG_Guildmaster 100 (two each),
  CO_13 70 (nine) and CO_13a 60 (ten). The game's client reports the whole rise as one change.
- **For the player:** the server allowed one step per change. It kept the rank but marked it unverified, so the name plate
  went on showing the old rank as the title, for good, and the account collected an anomaly. With `factionCheck = "enforce"` the
  rank itself was cut to one step.
- **For a friend:** party credit handed on one rank however many the stage gives, and the giver never offers it again.
- **Reproduce:** as a Hlaalu of rank 8, win Vedam Dren's support. The rank is Grandmaster, the title is not.
- **Who:** every player who reaches the head of Hlaalu or Telvanni, or the four other promotions above.
- **Severity:** medium.
- **Fix:** the content table lists the most ranks one conversation gives per faction (`factionSteps`: Hlaalu 2, Telvanni 3,
  Fighters Guild 2, Mages Guild 2, East Empire Company 10), and the check allows that many. A mark set earlier goes with the
  next faction change. The quest table names a faction once per rank, and party credit gives them all, up to the last rank.
- **Proof:** `server/test/factioncheck.test.ts` (3 new) and `server/test/questcredit.test.ts` (1 new), all failing before the
  fix. Tables built from the retail data change in the seven stages above and nowhere else. Not played yet. Needs a peer image rebuild
  (tables and server), no engine rebake.
- **Ticket:** OT3-1958.
