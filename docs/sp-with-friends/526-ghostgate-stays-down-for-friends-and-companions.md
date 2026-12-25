# 526: the Ghostgate rose only for whoever pressed the switch; a companion could not pass

- **Where:** `server/tools/script-class-overrides.json`; the retail scripts `GG_OpenGate1` and `GG_OpenGate2` on the four
  switches of the Ghostgate's two portcullises (cells 2,4 and 2,5).
- **What:** the scripts keep "the gate is moving" in `GG_Gate1_State` / `GG_Gate2_State`. A global no quest reads, but the
  scanner takes every global that is not the world's for a character's story, and lets the character's own client run the
  script. The gate rose on the presser's screen alone. A friend saw them walk through the bars and had to press the switch
  too. On the sim peer, which walks every NPC, it never rose: a companion, a pack animal or an escort was left at the gate.
- **Reproduce:** two players at the Ghostgate, one presses the switch.
- **Who:** everybody who goes to Red Mountain with a friend or a companion (the main quest's only road by foot).
  **Severity:** medium.
- **Fix:** the two scripts are world class, as the Dwemer crank doors are: the peer raises the gate for everybody, and
  brings it down after 21 s as in the game.
- **Seen on the screen:** the gate goes up in two steps (after about 2 and 3.5 s), not smoothly, like everything the peer's
  scripts move (OT3-307).
- **The scan:** of all retail scripts that move or turn an object (`SetPos`, `Move`, `MoveWorld`, `Rotate`, `SetAtStart`), only
  these need the peer and did not have it. What can carry somebody is little:
  - the slab over Shishi's trapdoor (world class; riders are carried down, and at the bottom they stand over the trapdoor);
  - the plate in Gedna Relvel's tomb and the triolith in Gnisis (30 and 40 units, the character's own);
  - nine floating crates in Mournhold's Forgotten Sewer (the character's own water; `SetPos` carries no rider, there or in
    single player).
  They move on the engine of who sees them move, or are world class; none of them hurts anybody. A late arrival is told the
  last pose the peer's scripts left (OT3-307), so no lift stands in the wrong place for them.
- **Not changed:** the lever doors of the Clockwork City open by an animation on the puller's own screen (finding 178), so a
  companion on foot stays behind a shut one.
- **Proof:** `server/test/ghostgates526.test.ts` on the retail files, failed before. Scenario s2043, unrun.
- **Needs:** peer rebuild (tables); `[sharing] scriptClasses = true`, as the config template has it. OT3-2362.
- **Later:** the server saved the scripts' "the gate is moving" for the next sim peer, so a restart of the simulator while a gate was up left its
  switches dead for everybody: [2626](2626-the-ghostgate-after-a-restart.md) (OT3-3555).
