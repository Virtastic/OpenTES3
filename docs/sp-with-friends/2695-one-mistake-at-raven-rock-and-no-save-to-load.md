# 2695: one mistake at Raven Rock ends the East Empire Company's line, and there is no save to load

- **Where:** Bloodmoon, the East Empire Company: `CO_6`, `CO_9`, `CO_12` (Falco's side), `CO_12a` (Carnius's side). The game's own lines and scripts, not our code.
- **In the original** it is the same, but there one loads a saved game. Here there is none (as with Krish, [2212](2212-krish-is-killed-and-the-castle-stays-shut.md)).
- **What ends it:** everything after such a stage is out of reach for that character: the colony stops growing, no Factor, no estate.

| Stage | How it comes about | Why nothing follows |
|---|---|---|
| `CO_6` 100 | Uryn sees you as you follow him in the mine and speaks to you | Falco: "nothing more for you". Only `CO_6` 80 lets the colony go on (`ColonyState` 9) |
| `CO_9` 100, then 110 | the report comes after the five hours | expelled, and Falco will not take you back. Signing out in the middle did it too: mended by finding 2652 |
| `CO_12` 200 | Falco dies in the attack you guard him against. He has 500 health, his attackers are level 30 and 35: seldom | nobody is left to go on with. `ColonyTimer` waits for `CO_12` 110 |
| `CO_12a` 100 | the guards are back at their posts before your arrow | Carnius has only a reproach. `ColonyTimer` waits for `CO_12a` 50 |
| `CO_12a` 150 | you stand within 512 units of Falco while his guards are away | the same |
| `CO_10` 10 to 89 | Unel Lloran dies on the way to the roots, or later | only he goes on from there, and nobody has a line for his death. Seldom. Mended, see below |
| `CO_Estate` 10 to 39 | Aldam Berendus dies | no estate; the line itself goes on. Seldom. Mended, see below |

- **Not an end:** `CO_1` 310 (the miners died): Carnius takes you back for a payment and the line goes on. `CO_5` 200, 210 (Baro dead) and `CO_8` 100, 150 (Graring dead): Falco has the next job all the same.
- **Who:** everybody, alone too. A friend's mistake is not yours: `CO_6` 100 and `CO_12a` 150 are each one's own ([1851](1851-a-friends-mistake-was-mine-too.md)), and no one else's blow at
  Falco costs you him ([1288](1288-a-friends-kill-failed-my-quest.md)). `CO_12` 200 and `CO_12a` 100 two friends in one scene share, as they share the scene.
- **Severity:** medium for whoever it hits: a line of some twelve quests, for good. How often is not known; the live server has it.
- **What helps now:** staff. A row for each in [PLAYTEST-OPS](../PLAYTEST-OPS.md). The commands were checked against the code and the lines, never tried.
- **Decided (2026-12-25,** the coordinator, on the maintainer's word that what we recommend is carried out): a second try for `CO_12` 200 only. It is the one that is not the player's own slip: Falco falls
  in a fight others began. The other three stay as Bethesda wrote them, with staff's help for whoever asks.

## The second try

Two game hours after both attackers are dead, Falco stands at his post again and `CO_12` goes from 200 back to 100, the stage of a guard who did not fail. His own line then gives 110, and the colony goes on.
`server/src/phase/comeback.ts` is one table for him and the people of [2696](2696-the-bride-died-on-the-road.md): who, from which stage until which, after how many hours,
where they then stand, which stage is taken back. The return itself is `server/src/phase/respawndead.ts`. On by default; `[rules] secondTry = false` is the way back.

**How he falls makes no difference here:** soon after the attack began, or later than two minutes after it, he is dead for the player, his script writes 200, and he comes back as above. In the build after
this one, with finding 2539 (OT3-3407), a later death lets him rise by himself with no 200 written.

What had to be settled first, by reading:

- **Who, when friends fought together:** whoever has 200 in their own journal. A friend at 10, at 110 or not on the quest keeps their own number and their own Falco. The hours begin when both attackers are dead
  for that character; as long as one lives, nothing happens.
- **Nothing twice:** the reward hangs on Falco's one line at 100, which writes 110. The attackers are not raised, so what lay on them is found once. What Falco wore was on his first body: a later one is empty (2212).
- **One second try:** his script writes 200 only below 100. Whoever loses him again at 100 has lost him.
- **Houses and people:** the colony's timer stands still between the attack and `CO_12` 110, so nothing has been built or moved meanwhile. He comes back where the colony had put him, not to his first spot, which is
  from before the houses stood.
- **Carnius's side:** the game asks for the change of sides before this attack only. Even so nobody is pulled back who has `CO_Choice` 50, `ColonySide` 2 or has begun `CO_12a`.
- **200, and Falco lives** (he died in a friend's fight only, 1288, or the server stopped between the two steps): after a real minute the stage alone goes back. The minute is for a death that is still on its way.

**In the journal** the player reads the text of 200 first (Falco is dead) and that of 100 two hours later. Both are the game's own.

A record with a stage put back this way is left out by the repair of deaths nobody was told of (2595's list), as after every `/quest set`.

**Proof:** `server/test/falcoagain2695.test.ts`: the hours, the place, the stage and the page's word; no third try; not while an attacker lives; three friends at three stages; the switch off; the other side; the
minute; a real death of the copy at his post, soon after the attack began and later; every row of the table. Green. To be played: s2476.

## Unel Lloran and Aldam Berendus, and the rule for the next one

Decided on 25 December 2026 by the coordinator, on the same principle: **a person whose death ends a line, for whom the original has no line of its own, and whom the player did not kill, rises after two
game hours for the characters on that step.** The sentence stands at the head of `comeback.ts`; the next such person is a new row and needs no new decision.

| Who | On which steps | Without him | Where he stands then |
|---|---|---|---|
| Unel Lloran | `CO_10` 10 to 89 | nobody else speaks of the grove (40) or heals the roots (90), and Falco and Carnius wait for 90 | in the bar; at 60 he comes along again by himself, for he has no second line that sets out |
| Aldam Berendus | `CO_Estate` 10 to 39 | nobody asks where the house is to stand (40) | where `Colony_update` 70 put him, outside in Raven Rock; at 30 he comes along again |

- **No stage is taken back,** and the journal says nothing: the original has no word for it.
- **By the player's own hand he stays dead,** Falco too. The server tells it so: the player struck him in his last half minute, and either he was fighting that player, or he stood in peace. A blow that goes
  astray while he walks with the player or fights somebody else is none (the game itself forgives a companion's friend three blows).
- **What it cannot tell:** whoever strikes somebody who walks with them dead with one to three blows on purpose. That looks like a stray blow, and he rises. So does anybody killed before this build.
- **Friends:** each has their own answer. If a friend kills him, he rises for the others.
- **Aldam dead before `CO_Estate` 10** (`CO_6` has fights in the mine): he rises two hours after that step, if it was not the player.
- The switch is `[rules] secondTry` for all three.
- **The next** by the same rule are people of the first game: [2696](2696-the-bride-died-on-the-road.md).
- **Proof:** `server/test/secondtry3715.test.ts`: a beast, a stray blow, an assault on the way, a blow at him standing, the switch off, Aldam's place for friends at four stages, every step. Green. Not played.

- **Ticket:** OT3-3715. **Found by** the step table of the side quests, [side-steps-raven-rock.md](../quest-audit/side-steps-raven-rock.md). By reading only.
