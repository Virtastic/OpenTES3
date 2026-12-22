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

**Proof.** `server/test/deathposes690.test.ts`: failed before, passes after. It enters the cavern with and without the
death through a real server, and checks the poses against Morrowind.esm (placement and the script's own numbers). The
turn matches past s963 runs, whose log reads "A 90 -> 135". phasefacts and phasecapture tests pass. The relog itself has
not been played in a harness.
