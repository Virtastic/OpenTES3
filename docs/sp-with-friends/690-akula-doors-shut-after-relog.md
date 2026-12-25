# 690: the doors Dagoth Ur opens as he dies were shut again after a relog

**Where:** `server/src/phase/deathposes.ts` (new), `server/src/phase/facts.ts` (`applyViewerFacts`). Plane OT3-1972.

**What a player sees.** They beat Dagoth Ur's first form in the Facility Cavern and the two big doors behind him swing
open. They stop for the night. The next day Dagoth Ur is gone, the doors are shut, and nothing opens them: the Heart of
Lorkhan cannot be reached. The same for a party member who was dead or elsewhere at the moment he fell.

**Who is affected:** everybody who leaves the game between the first fight and the Heart, and party members who were not
in the room. High: the main quest stops there.

**Cause.** `DagothUrCreature1`'s OnDeath turns `akula door a` and `akula door b` by 45 degrees over 4.5 seconds. Nothing
else does: the crank that could (`in_dwrv_crank_akula10`) is not placed in the game. The desktop save keeps the doors'
new pose. Here only the engine that saw him die had it. A new session starts from the game files, the character's `dead`
fact hides Dagoth Ur, and his script never runs again. OT3-1445 made the swing itself work; this is what came after it.

**Fix.** A character who holds his death is told the two doors' open poses each time they enter the cavern. It is not sent
while he dies, because the engines in the room play the swing. Every retail script that turns or moves another object by
name was read: this is the only one that leaves it so for good.

**The first mend (e20d9786f, 22 December) never took effect in the running game.** Its table named Dagoth Ur and the doors
`c:258093:0`, `c:270745:0` and `c:270746:0`, as the scanner of the game's files counts them. The running game loads
`builtin.omwscripts` first and Morrowind.esm second, and there he is `c:258093:1`, as every server log of s963 says. The
number was never found and nobody was told a pose. The test was green because it used the same 0. Found on 24 December by
reading the tests against the logs. The table now holds the objects' numbers alone, and the doors are of the dead man's own
file (`deathPosesOf`). It is the only place in the server or the page's scripts with this slip: the scanner's tables are
translated when the content list arrives.

**Who is stuck already** is helped: his death is on their record as before, and with the mend the doors stand open the next
time they come in. The live build of 4 December has no mend at all.

**Proof.** `server/test/deathposes690.test.ts`, on a real server with the keys of the running game's content list: a character
whose record holds the death from before, after a restart and a new login; the whole way of a private fight, his death, his
script taking him away and a relog; somebody whose Dagoth Ur stands keeps the doors shut; a mod's object of the same number
turns nothing. Red without the mend, except the last. The poses are checked against Morrowind.esm (placement and the
script's own numbers), and the turn matches past s963 runs, whose log reads "A 90 -> 135". The relog, and
that the page lays the pose on the doors, is step 2 of s2031 (VERDICT 690). **Played: PASS** on e3469d9b, 24 December, 15:18 UTC: A after a relog, and B, who was elsewhere,
beside A (`rc-e3469d9b/z0ends-on.out` 77, 80, 134).

**Rare, not covered:** if another of the same private fight's enemies still stands when his script ends, the live build may
have kept him as sent away and not as dead; only read. Staff can put such a player into Akulakhan's Chamber.

**Needs:** the peer image (server only).
