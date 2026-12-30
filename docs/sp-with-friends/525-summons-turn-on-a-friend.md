# 525: a player's summons attack a friend in the same party, minutes after one stray blow

- **Where:** the sim peer. `mwmechanics/actors.cpp` `engageCombat` and the hit-attempt clears,
  `mechanicsmanagerimp.cpp` `startCombat` / `actorAttacked`, `Npc::onHit` / `Creature::onHit`,
  `combat.cpp` `friendlyHit`; `scripts/mp/forkrule.lua`, `companion.lua`, `combat.lua`.
- **What the player sees:** A summons a ghost or a bonewalker beside B, a friend in A's party, and it
  attacks B at once, with nobody having touched it. Every later summon of A does the same.
- **Live (hotfix 13):** two evenings, two pairs of players.
  - 2026-12-20: at 13:31:07 B's iron sparksword caught A once. At 13:51, with no blow of B on A or on a
    summon logged in between, A's two new bonewalkers came up already fighting B, and B took a grave curse.
  - 2026-12-21: B's silver viperslayer caught A three times; the creature A summoned eight seconds later
    was hitting B 20 seconds after that.
- **Who:** any party in which one member summons and another has an enchanted weapon, an area spell or
  a reflected spell. **Severity:** high: it makes conjurers and their friends enemies, for as long as the
  summoner's body stays on the peer.

## Cause

1. The veto on a friend's blow (`avatar.lua`) is Lua and refuses the **blow**. The weapon's on-strike
   enchantment (Shock Damage on the sparksword, Poison on the viperslayer) is applied by the engine
   before it, and a harmful effect runs `Npc::onHit`. That stored B as the one A's body fights (the
   hit-attempt actor). Area and reflected spells take the same way in.
2. The memory should go stale when the foe stops fighting. It never did: `actorAttacked` gave a player's
   body a Combat package whenever a monster struck it, and a body whose AI is off never runs or drops
   one. B's body had been struck by a monster once, so it read as "in combat" for the rest of its life.
3. `engageCombat` starts a follower on whoever one of its allies remembers, on its first tick and with no
   line of sight needed. In single player no ally of the player can ever remember another player.

Finding 018 had also kept vanilla's 4th blow for friends: B's 4th blow on A's summon or companion turned
it on B. On 2026-12-20 a ghost turned that way too, after about 30 blows.

## Fix

- **One rule** (`mwmp/playersides.hpp`, pure): a body on one player's side (the avatar, its summons,
  followers, escorts, commanded creatures, and theirs) fights a body on another's only while the server's
  `PvpPairs` lets the first player hurt the second. That table already says no for party members outside a
  duel and for players with no consented fight, so the peer's engine now has it too (`mp.setPvpPairs`).
- It is asked wherever a fight starts (`startCombat`), is joined (the engage loop), is remembered (both
  `onHit`s and the per-frame clear) and goes on (`AiSequence::execute`: the end of a duel, or partying up,
  ends the followers' fight).
- A player's body holds no Combat package any more, as vanilla's player holds none.
- A friend's blow never turns a companion or summon, however many land. The leader's own 4th still does. On
  a unique NPC, which used to fork, a friend's 4th and later blows and harmful spells are withheld.
- **Unchanged:** the world and a player's side fight each other as in vanilla; followers join a duel and
  defend against its opponent; a follower that is fighting its own leader is on nobody's side; when
  Command runs out the creature is the world's again.

## What follows from it

- A stranger with no duel can still **hurt** another player's summon or hireling, and it will not fight back.
  Whether that damage should be refused is a separate decision.
- A story NPC that follows A cannot be killed by B while the two are in one party, even if B's own quest
  asks for it: A has to dismiss it first.
- **The same for a follower whom a line turns on the player** (read in the code, not played; low; **mended for January, below**). Two in one
  party stand by the same copy of him, the one that follows A. The line's order to fight B goes to that copy and is
  refused by the rule above, because his side is A's. B gets the quest step, but he does not attack, and B's blows on him
  are withheld. So with Hlormar, when B keeps Cloudcleaver in the talk about the axe, and with Tul at the farm, if he still
  counts as following there. Also with Aesliip, Falx Carius and Satyana's first question, but only if A has taken them along
  first and B then gives the other answer. What helps: A strikes him (the fourth blow turns him) or sends him away. When the player he follows says the
  line, he turns as in vanilla.
  Not so where he has been sent wandering first (`AiWander` before `StartCombat`): that ends his walk, whoever of the
  party says it, and he turns on B. So with Botrir, Satyana when she asks
  for the amulet, Pemenie, and Hlormar's other lines.
  (The order in which the two reach the simulator was not traced to the end.)
  **Mend (OT3-3569):** the server marks the fight as a line's (`turns`: only in a talk, only for a copy, and not for a taunt, or a
  friend could provoke A's companion and kill him), and the simulator lets
  his walk with A rest for that fight (`actors.lua` `turnOn`). He is on nobody's side then: he attacks B, and B's blows land as ordinary
  hits (read in the code, with `storyUnlicensedFork` at its default, on). Five
  seconds after the fight he walks on with A, as in vanilla, where the walk lies under the fight. Tests, **written, not run**:
  `server/test/turnedbyline3569.test.ts` and "OT3-3569" in the Lua runner. Needs the server image, simulator scripts
  included; the page needs no change. Left: a quest's fight that is given again after B was away (1378, 1379) carries no such mark,
  nor does a line said while no simulator runs, if the page's plain word that he fights came first.
- **Read in the code, not reproduced:** arrows and bolts of a body with Combat packages can only hit the
  targets of those packages (`projectile.cpp` `isValidTarget`). An avatar kept its packages, so after a
  monster had struck a player, that player's arrows on the peer could pass through anything else.
  With no packages the list is empty and every body can be hit, as for vanilla's player.

## Proof

- `playersides.test.ts` (the rule compiled with the host compiler, 9 tests), `friendlyfire.test.ts`, the
  Lua runner: failed first, pass now. The C++ is syntax-checked, not built.
- `s1717` on 0bc4bf81a (2026-12-22, WebGPU): B's enchanted blade caught A, then 60 s beside A's scamp and six blows of B on
  it, and it never turned on B. The run then failed on its own test: the hook that threw B's fireball announced no cast,
  so the server dropped both hits ("spell hit with no cast"). A player's key press announces it. The scenario now casts
  Fire Bite with the key, and asks for what findings 961 to 963 made of the rest: the swing passes A by, and the
  blows and the spell on the scamp arrive and are withheld (that version is unrun).
- `s1334` on 0bc4bf81a passed: a friend's 4th to 6th blows turned nothing. It now asks that all six are withheld (unrun).
- Needs a **peer rebuild**. The client engine shares these files, but the rule is off there.
- Ticket: OT3-1894.
