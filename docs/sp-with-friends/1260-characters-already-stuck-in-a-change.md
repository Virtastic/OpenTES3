# 1260: characters the live build had left half a vampire, or with Corprus after the cure, stayed so

| | |
|---|---|
| Area | login repair, vampirism, corprus |
| Severity | high for each of them: no play mends it. How many is unknown; the live log (400 hours) shows no vampire |
| Who | whoever closed the page in the second after a change or a cure, before the fix of finding 987 |
| Ticket | OT3-2355 |

**Where.** `server/src/core/stuckrepair.ts`, `[persist] stuckRepair` (finding 942).

**What.** Finding 987 stops new cases. The records that already hold one kept it.

**Fix.** Three more rules at the login, each only where the game's own scripts prove the damage:

| The record says | Why nothing else leads there | What is written |
|---|---|---|
| `PCVampire` -1 and any of the vampire's spells | only `Vampire_Cure_PC` writes -1, in the frame it takes all eight. Who is cured never becomes a vampire again: the clan scripts return at once | the spells go, with their points and the vampire's look. The blood disease of a new bite stays |
| `PCVampire` 1, a clan, and none of the clan's abilities | only `Vampire_<Clan>_PC` writes 1, in the frame it gives them; an ability cannot be deleted from the book | the clan's spells with their points; its blood disease goes |
| `A2_3_CorprusCure` 50 and Corprus | the line that writes 50 takes Corprus and gives immunity to it. 50 is the last stage | Corprus and its worsenings go, the three immunities come |

The stored numbers hold the points of every ability in the stored book (the page's restore relies on it), so a spell
that is put in or taken out takes its points along.

**Left alone, because the record cannot prove it.**

- Points lost by finding 989. A low skill can be a skill that was never raised, one a jail term lowered, or a lost one,
  and nothing says how much was lost. Staff steps are in `docs/PLAYTEST-OPS.md`.
- `MS_VampireCure` 50 with `PCVampire` 1: before finding 110 a friend's cure gave the same record to a vampire who may
  want to stay one. Staff steps in the same table.
- Only Vampire Touch missing: it is a spell, and its owner can delete it.
- A vampire without a clan in the record.

One case can be off by up to 15 points: if the raised numbers were stored and the spells sent one frame later were not,
the points are added twice. The record looks the same.

**Proof.** `server/test/stuckrepair942.test.ts`, "finding 1260": a stuck character and the honest ones beside each rule;
the spells, points and scripts compared with the retail files; a real login that gets the repaired record. Not played.

Needs a server rebuild only.
