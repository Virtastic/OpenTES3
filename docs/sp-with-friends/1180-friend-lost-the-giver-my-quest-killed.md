# 1180: a friend who only stood by lost the quest giver my quest had me kill

- **Where:** server `src/core/worldstate.ts` (`variantDeath`), `src/core/killeffects.ts` (`owns`, `spared`),
  `src/core/content-table.ts` (`storyGoesOnWith`), `src/phase/fork.ts`, `src/phase/respawndead.ts`; the scanner's new
  table `story-talk.json` (`tools/scan-quests.mjs` `storyTalk`).
- **What:** a kill in a party belongs to everybody who is there. That is right for friends on one quest and wrong for
  friends on opposite sides. One works for the Fighters Guild and is sent to kill the three bosses of the Thieves Guild;
  the other is in the Thieves Guild and only stands beside them. The bosses were dead for the other as well, for good, with
  the kill in their count and the OnDeath run on their game: every quest those three still had for them was lost.
- **How to reproduce:** two friends in a party, A at FG_KillBosses 10, B at TG_Diamonds 10. A kills Habasi, B strikes no
  blow. B comes back later: no Habasi.
- **Who:** parties whose members joined different factions, or are at different places in one. Over the retail files 98
  people are killed for one quest and still speak in another: the Thieves Guild bosses, Percius, Sjoring, Eydis, the
  Telvanni councillors, Baladas, Bero, Varro, the councillors of a Hortator's duel, Trebonius, Falco and Carnius,
  Yngling, Ilmeni Dren, Im-Kilaya. **Severity:** high: a questline lost by standing beside a friend.
- **Root cause:** who was there owned the death (OT3-269, OT3-319). Nobody asked whether their own story needed the dead.
- **Fix (OT3-2240):** a member is *spared* the death when all of this holds:
  - they struck no blow and did not begin the fight;
  - the dead still has a line that moves a quest of theirs on, begun or not (`story-talk.json`; at a later step
    too since [1181](1181-friend-a-step-behind-lost-the-quarry.md));
  - no quest of theirs under way wants this death. It does when a fighter is on that same quest. On another quest it does only
    if the dead had nothing left to say to them in it: a stage written by somebody's death is as often the failure
    (Krish, a pilgrim on the road) as the goal. A friend spared by mistake can still kill them; one who takes the death by mistake
    has lost the quest;
  - a quest of a fighter asked for the kill. A kill no quest asked for stays shared, as before, between friends who are
    on one quest with the dead, and between friends on any quest together when the body carries a quest item.

  Who is spared sees the NPC die and lie there: no count, no OnDeath, no credit, no quest loot. They hold the death only for as
  long as they stay in or beside that cell, because the party may be standing in their world; then the NPC is alive for
  them again. In a shared fight (an enemy by nature, Fight 80 or more) the death is simply not theirs. Party credit for stages is untouched.
- **Proof:** `sides1180.test.ts`, eight cases on the real server with two to four clients (the first two failed before);
  `questaudit-sides.test.ts` holds 26 named pairs of the retail files to the rule, that friends on one quest still
  share all its kills, that somebody both sides want dead is dead for both, and Krish of Castle Karstaag; `questscan.test.ts` "story talk".
  Not seen on a real peer yet.
- **Limits:** who strikes a blow owns the kill, whatever they stood to lose, as in the original. While the party stands in the
  spared friend's world (they lead), the killer sees the NPC alive there again after they have left once; in the killer's
  own world they stay dead. Characters who lost somebody this way before the fix keep that (staff can reset the ref).
- **Later:** whom the spared friend still has to talk to stood up again within seconds, before the killer as well, if the friend led; now after two
  game hours ([2450](2450-a-friend-killed-the-one-you-must-talk-to.md)).
- **Ships with:** a peer image build (server and tables). No engine rebake. Without the new table the server shares as before.
