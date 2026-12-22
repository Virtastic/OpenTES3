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
| Camonna Tong / those who deal with it | Orvas Dren | fixed 1180 | tables only, not a named test row |
| Twin Lamps / slavers | Im-Kilaya, Ilmeni Dren | fixed 1180, 1181 | rule |
| Freed slaves / their guard | the slaves | fine: per character (641, 651, 941) | read |
| Temple / Imperial Cult | no shared victim; the Temple and the vampire clans share Raxle Berne | fixed 1180 | rule |
| Ashlanders / Houses, main quest | the camps' ashkhans and wise women | fixed 1180 | rule (Sonummu Zabamat by name) |
| Raven Rock: Falco / Carnius | Falco Galenus, Carnius Magius | fixed 1180 | rule |
| Raven Rock: the colony itself | buildings and settlers of co_choice, co_estate | decision B (the leader's colony); co_estate's last stages not judged | read |
| Werewolf / human, Castle Karstaag | Krish | fixed 1180, 1181: the human keeps him | rule; unrun s1885 |
| Werewolf / human, the hunts | the hunters count only for whose script placed them, whoever strikes (636, 637); the spirit bear for both, if each has it in their own world (631) and is far enough (else 1181) | fine | rule (the bear); wire (`bloodmoon-hunttogether.test.ts`: who placed them decides, not the quest) |
| Friends on one quest, one a step behind | Draramu Hloran, Velyna Seran, Erna, Uncle Sweetshare, 43 in all | fixed 1181 | rule, wire |
| One finished with the opposite ending (killed, spared or gave the item elsewhere) | anybody dead or gone in the leader's world | decision B | read |
| Killed without an order | Caius, Fargoth, Vivec and other speakers, two friends on one quest | decision C | wire (the present rule) |
| Vivec | he carries Wraithguard | not judged | - |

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
- **The hunt with a wolf and a human:** no defect found; the bear by the rule, the hunters by the test of 637. No scenario.
