# Quest audit: friends on opposite sides (OT3-2240, OT3-2283, OT3-2334; OT3-1063)

2026-12-22. The other audits asked whether friends on the *same* step can play together. This one asks about a party whose
members stand on opposite sides. Ids and stage numbers only.

**This is an audit, not a played run.** No pair was played in a browser. Three scenarios are written and have never run. Decisions B and C are on OT3-2380.

| word | meaning |
|---|---|
| rule | the server's own rule, asked over the tables of the retail files (`server/test/questaudit-sides.test.ts`) |
| wire | the real server with two to four test clients and a stand-in for the sim peer (`sides1180.test.ts`) |
| read | code and scripts read, nothing run |

## How the pairs were found

From the retail files: whom a quest wants dead (`story-kills.json`), and at which stages each person moves a quest on by
speaking (`story-talk.json`). 98 people are killed for one quest and speak in another. The largest groups: main quest and
main quest 18, side quests 8, main quest and side quests 6, Fighters Guild and Thieves Guild 5, Mages Guild and main quest 5,
Solstheim 5, Tribunal 5, Mages Guild and Telvanni 4, Raven Rock 4. A further scan for people a quest needs alive without a line
(escorts, guards) found no pair across two quests.

## What a party member gets, whichever side they are on

| | answer | evidence |
|---|---|---|
| What they see | the world of the party's anchor (the leader, or whom the leader synced to), strongholds excepted (624) | read |
| Journal, topics, bounty, disposition, faction rank, expulsion | their own | read |
| Loot, taken items, containers, freed slaves | their own | read |
| Credit for a stage | only on the same quest, one step behind (471-473, 495-505); an opposite quest gets none | read; unchanged |
| Whom they may fight | whoever stands in the world they see; the first blow opens a private fight for the party present | read |
| Who is dead for them | whoever they struck; whoever a friend on their quest killed; not somebody their own story still needs | fixed 1180, 1181 |

## The pairs

| sides | who is between them | verdict | evidence |
|---|---|---|---|
| Fighters Guild / Thieves Guild | Aengoth, Big Helende, Habasi, Stacey; Percius, Sjoring, Eydis, Hrundi | fixed 1180 | rule, wire; unrun s1883 |
| Both guilds want Sjoring dead | Sjoring | fine: dead for both once he has nothing left to say | rule |
| Mages Guild / Telvanni | Aryon, Therana, Neloth, Dratha, Gothren; Trebonius | fixed 1180 | rule (Aryon, Therana, Trebonius by name) |
| Morag Tong writs / Houses, main quest | Baladas, Dram Bero, Larrius Varro, Toris Saren, Therana | fixed 1180 | rule |
| Morag Tong / Dark Brotherhood | nobody: the Brotherhood cannot be joined, its people are only targets | fine | read |
| Redoran / Telvanni / Hlaalu, orders against each other | Brerama Selas, Faves Andas, Milyn Faram, Remasa Othril, Neminda, Odral Helvi | fixed 1180 | rule |
| A Hortator's duel / the House's own line | Bolvyn Venim, the councillors | fixed 1180; a friend also after his death shares it | rule |
| Strongholds | the visitor's view | fixed earlier (624) | read |
| Camonna Tong / those who deal with it | Orvas Dren | fixed 1180 | rule (four rows by name) |
| Twin Lamps / slavers | Im-Kilaya, Ilmeni Dren | fixed 1180, 1181 | rule |
| Freed slaves / their guard | the slaves | fine: per character (641, 651, 941) | read |
| Temple / Imperial Cult | no shared victim; the Temple and the vampire clans share Raxle Berne | fixed 1180 | rule |
| Ashlanders / Houses, main quest | the camps' ashkhans and wise women | fixed 1180 | rule (Sonummu Zabamat by name) |
| Raven Rock: Falco / Carnius | Falco Galenus, Carnius Magius, Graring | fixed 1180, 1288 | rule; model (`careerdrops.test.ts`) |
| Raven Rock: the colony itself | buildings and settlers of co_choice, co_estate | decision B (the leader's colony); co_estate: fine, each has their own estate and colony state (467) | read; unrun s1460 |
| Werewolf / human, Castle Karstaag | Krish | fixed 1180, 1181: the human keeps him | rule; unrun s1885 |
| Werewolf / human, the hunts | the hunters count only for whose script placed them, whoever strikes (636, 637); the spirit bear for both, if each has it in their own world (631) and is far enough (else 1181) | fine | rule (the bear); wire (`bloodmoon-hunttogether.test.ts`: who placed them decides, not the quest) |
| Werewolf / human, the bear to Hircine | the spirit bear and the frost giant count for both; each one's aspect of Hircine for them alone (066) | fine; a friend who chose another aspect meets it without the leader beside them (decision B) | wire (`bloodmoon-wolfandhuman.test.ts`, either one leading) |
| Friends on one quest, one a step behind | Draramu Hloran, Velyna Seran, Erna, Uncle Sweetshare, 43 in all | fixed 1181 | rule, wire |
| One finished with the opposite ending (killed, spared or gave the item elsewhere) | anybody dead or gone in the leader's world | decision B | read |
| Killed without an order | Caius, Fargoth, Vivec and other speakers, two friends on one quest | decision C | wire (the present rule) |
| Main quest: one kills Vivec, the other needs him | Vivec, who carries Wraithguard | fine: on one main quest both lose him and both are given what he carried, so both can take the back path (CX_BackPath); a friend on neither keeps him | wire (`sides1182.test.ts`) |

## Moved, hidden, freed or made hostile

The same question for people who live but are no longer where a friend needs them. From the retail files, people who speak in a quest:

| what a quest does to them | people | who gets it in a party | verdict |
|---|---|---|---|
| sent away, and changed again at a later stage of the same quest | 26 | the quest's player and friends at the same step | fixed 1182, 1183 (twelve people by name) |
| hidden, moved or killed by a quest's stage or script, and speak in another quest | 48 | the same; a friend not on that quest gets nothing | fine in their own world; beside the leader: decision B |
| told to follow (escorts, bought and freed slaves) | 65 people and creatures | friends on the walk; a guest gets the NPC back (496) | fixed 1184 |
| set fighting by a line or script | 84 people and creatures | a private copy for the party present (358, 625, 189); if they die in it, 1180 and 1181 decide | fine |
| hidden or moved with no stage the tables can name | disable 66, move 3 | only the player whose script it is | fine |

Evidence: the first and third row by the rule and on the wire, the others read. Against the earlier findings: 566 (what a quest gave them goes along), 708 and 709
(a gift or a placing, then a walk), 763 (placed within a cell) and 767 (after a short disconnect) are about one player's own NPC being whole; none
of them chose *which friends* get the change, and none is touched.

**Characters who lost somebody before these fixes.** What the login repair (942) could prove, proposed only:

| record | proof | repair |
|---|---|---|
| hidden, and every stage that hides them lies ahead of the character's journal (1183) | no way of playing hides them so early, if no script without a stage hides them too | drop the fact |
| hidden by TG_LootAldruhnMG with that quest at 100 (1182) | the line of 100 shows all nine again | drop the fact |
| Mehra Milo in the holding cells with A2_4_MiloGone at 20 or later (1182, or 20 credited before 466) | a healthy record has Mehra in Holamayan from the first cell change after 20 (script MoveMehra, `server/test/mehrarecord.test.ts`). In the cells is right only at exactly 20 while `movemehra` is among the running scripts. Little is lost: the main quest goes on without them | move the fact to Holamayan (1207, 372, -592) |
| dead (1180, 1181), or lost on a friend's walk (1184) | none: the bystander's record is the same as the killer's, tally included | staff, on request |

*Recommendation:* the first two as new rules, in `report` first; after Christmas.

## Friends who change parties in the middle of a quest

Whose people, doors and bodies somebody sees after leaving a party, joining another, coming back or losing the leader:

| what | rule | verdict |
|---|---|---|
| people hidden, brought in or dead; one's own record | the world of the party one stands in now; the record never changes | fine for leaving, kicks, a new leader and a new sync |
| the same, when the leader logs out | one's own world again | fixed 1187 |
| doors a quest or a rent locks and opens | the same | fixed 1185 |
| an escort under way | who went their own way is out of it: home for a guest, waiting where they parted for a friend with the quest | fixed 1186 |
| a friend who fell behind but is still in the party | keeps the walk | fine |
| the body of somebody a friend's quest killed (1180) | gone from the bystander's record once they leave the place, whichever party they are in by then | fine |

Proof: `partyswitch.test.ts` (random orders of joining, leaving, kicking, leading, syncing, walking and logging out), `partyswitch-walk.test.ts`,
`sides1180.test.ts`. The screens are models; none of it was seen in a browser.

## Decisions for the maintainer (nothing changed)

**B. The leader's world hides whom the follower needs.** Beside the leader a follower sees the leader's world (OT3-273). If the leader
killed or removed somebody, the follower does not see them there, though they live in the follower's own world. From the tables:
98 people killed for another quest, 57 more removed by a stage of another quest, 112 by a later stage of the same one. Nothing
is lost: the follower meets them again when the leader is elsewhere, or when the party syncs to the follower in the Stories panel.
*Recommendation:* do for these what 624 did for strongholds. In an interior, a follower whose own story needs somebody
the anchor's world lacks stands in their own world. Not before Christmas: it changes who sees whom.

**C. A murder no quest asked for.** Two friends are on one quest that needs an NPC, one murders the NPC, the other only stands by:
both lose the NPC, as before 1180. *Recommendation:* spare the bystander when no script or line in the game reads that death. That
needs a new column in the tables: some deaths count in ways they do not list (Gothren's is polled by a script). Not before Christmas.

## The open points from Bloodmoon

- **Nerile Andaren** outside the shared fight of 638: checked, no defect. The scripts `plaguehallrat1a` and `plaguenerile` are
  attached to nothing in the retail files.
- **Ingmar's duel after a reload:** it did write 40; fixed 639. Scenario s1884, unrun.
- **BM_FrostGiant2:** scenario s1885, unrun.
- **The hunt with a wolf and a human:** no defect found, from the bear to Hircine (`bloodmoon-wolfandhuman.test.ts`). No scenario: the wire test
  shows it. Not covered: the engines' own part (Falx Carius and Tharsten Heart-Fang greet a wolf and a human differently), which was only read.
