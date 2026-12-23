# 2095: we both have the order to kill him, but I still need him, and my friend strikes

**Open. A decision for the maintainer (with decision C on OT3-2380). Ticket OT3-3198, Backlog.** No code before the release.

- **Where:** `storyGoesOnWith` in `server/src/core/content-table.ts` (finding [1180](1180-friend-lost-the-giver-my-quest-killed.md)): two friends on the quest that wants the death share it.
- **What:** the rule asks whether the friend is on the killing quest. It does not ask whether the dead is needed in another quest of theirs. Morag Tong writ for Baladas, both
  friends have it; one of them is of House Telvanni and must still win Baladas for the council (HT_BaladasAlly) and ask him three questions (HT_SpyBaladas). The other strikes, and he is dead for both.
- **In the original:** one player with both quests can do the same to themselves, but by their own hand and at the time they choose.

## The count (rule asked over the tables of the retail files, nothing played)

463 people are killed for some quest. 214 of them also move a quest on by speaking, 92 of those in another quest than the one that kills them.

| the friend | is the person lost to them? |
|---|---|
| is not on the killing quest, and needs the person in another | no: 0 of 2,755 combinations of person, stage and stage |
| is on the killing quest too, and needs the person in another | **yes, in 297 combinations of person, killing quest and other quest (79 people)** |
| is on the killing quest at another stage | kept where the table says the death is too early for them; Toralf's six were wrong ([2094](2094-toralf-dead-before-i-armed-them.md)); see also [2096](2096-dead-one-step-too-late.md) |

297 is an upper bound: the tables do not know that a character has one House, so the pairs of two Houses in it cannot happen.

| who sees the death | |
|---|---|
| a friend beside the killer (same or next cell, at the keyboard) | as in the table above |
| a friend elsewhere in the world | keeps the person |
| a stranger, also beside the killer | keeps the person |
| a death that no player fought (a guard, a fall) | is nobody's own: the rule is not asked (read) |

## The bad ones, by how likely an ordinary party is to do it

| | dead | the shared order | what the friend can still lose |
|---|---|---|---|
| 1 | Eydis Fire-Eye, Lorbumol gro-Aglakh | FG_KillCronies, from Percius | every errand of theirs not yet finished: 9 and 6 quests of the Fighters Guild |
| 2 | Baladas Demnevanni, Mistress Therana, Dram Bero | Morag Tong writs | House Telvanni: Baladas for the council; Therana's clothes; the Hortator's votes. House Hlaalu: Dram Bero's support |
| 3 | Habasi, Big Helende, Aengoth | FG_KillBosses, from Sjoring | the Thieves Guild, for who is in both guilds |
| 4 | Aryon, Neloth, Dratha, Therana, Gothren | MG_KillTelvanni | House Telvanni, nearly all of it, for who is in both; Trebonius's order is optional |
| 5 | Trebonius Artorius | MG_Guildmaster, the duel | MG_SpyCatch and MG_Dwarves, when both have been challenged |

For 1 the loss is pay and errands; Percius and others still have work. 2 and 4 can close a House's line for good.

**Shops and trainers.** 61 of the 463 trade, train or repair. For 22 of them a friend beside the killer who has no quest with them loses them with the death: small traders and trainers of the camps, three
Morag Tong targets, the Camonna Tong men of Balmora, and a few more. Nobody who sells travel is among them. Others sell and teach the same; left as it is.

## The cure, if it is wanted

In the branch that shares a death on the same quest: keep the person when another quest **the friend has begun** still has a line of theirs, and let party credit bring the friend the killing quest's stage as it does
today. The price: the friend sees somebody alive whom the party has killed, and for a writ, whose script asks for the friend's own `OnDeath`, has to strike them later. Test: the table's rows 1 to 5 through
`storyGoesOnWith`, and that Sjoring stays dead for both guilds. It changes the rule itself, so it is no work for the last days before a release.
