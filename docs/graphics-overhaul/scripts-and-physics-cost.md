# What scripts and physics cost in a town full of players (OT3-2211, OT3-2212, OT3-2536, OT3-2537)

2026-12-22, step 5 of [`roadmap-after-christmas.md`](roadmap-after-christmas.md). **Measured on the host, not in a browser:** native code, one thread, the thread's own CPU time, on a
busy machine (the least of five runs, old and new taking turns). A browser is slower, so read the shares, not the milliseconds.

## The largest costs

| # | cost | how large | who pays | state |
|---|---|---|---|---|
| 1 | **Sweeping a body along its way** (Bullet `convexSweepTest`): each body is pushed forward, up a step and down again, against every triangle nearby | about half of a physics step in a brawl, nearly all of it on a calm street | browser and sim peer | 8 to 25% less on a calm street; the sweeps themselves stay |
| 2 | **Sight rays**: each pair that asked is asked again at the next step | 42% of a step when each body looks at eight others | the same; most on the sim peer | the ray stops at the first wall (F): 31% of a smaller step |
| 3 | **Copies of friends who stand still** ran their whole script every frame | about 690 Lua instructions and 1.2 kB of garbage each; 50 friends: 34,000 and 60 kB a frame | browser | **about 46 instructions** (OT3-2536) |
| 4 | **Garbage per moving copy and per pose** | 1.7 kB a frame per walking copy; 113 kB per batch with 200 players | browser | 1.0 kB, and 33 kB (OT3-2537) |
| 5 | **A new handle at every read of an object or cell** | 119 bytes and about 0.4 microseconds each, half of it cleaning up | browser and sim peer | none kept twice (OT3-2211) |

What grows with players: 1 and 2 with everyone near, 3 and 4 with everyone in view. The player's own script does not grow (read, not measured). Not measured here: `mechanics`
(0.95 ms of the 31.4 ms noon street) and drawing.

## Physics, before and after

One step, in milliseconds. `replay.cpp` in `wasm-build/host-physics` runs the engine's own `mwphysics` on real retail cells.

| place, 20 NPCs | players | looks per body | before | after | |
|---|---|---|---|---|---|
| Balmora, calm street | 5 | 0 | 4.87 | 3.65 | -25% |
| | 20 | 0 | 9.06 | 7.78 | -14% |
| | 60 | 0 | 17.1 | 15.8 | -8% |
| Balmora, brawl | 5 | 8 | 9.40 | 6.01 | -36% |
| | 20 | 8 | 15.1 | 11.2 | -26% |
| | 60 | 8 | 30.7 | 23.6 | -23% |
| Vivec, brawl | 20 | 8 | 10.6 | 6.7 | -37% |
| Ghostgate, brawl | 60 | 8 | 34.0 | 22.8 | -33% |

"Looks" is how many others each body asks about seeing in every step; eight is on the high side. Most of the gain is step F, the sight rays.
Everybody stands within a few steps of a few doors, so this is a crowd, not 60 people spread over a town.

**Indoors the gain is small or none.** Six rooms held at once, as the sim peer holds them, single runs and not the least of five: 13.7 and 14.6 ms with 20 players, 29.3 and 29.3 with 60 (the script does not say which is old).

**The same result:** every position of every body in every frame, every look and every hit is the same **to the last bit** as before, after each of the seven changes: Balmora, Vivec, Seyda Neen,
Ghostgate and six rooms held at once, with 20 and 60 players, about 15 million numbers a time; and the rooms and Balmora again as the sim peer, where rooms are kept apart. Walks, jumps,
falls, slopes, stairs, water, doors, shots, quest phases and players passing through each other are in it. **Not in it:** the browser's float arithmetic and its physics worker, spells, and creatures.

Live, the engine picks how many steps a frame gets by what a step costs (`mtphysics.cpp`, `calculateStepConfig`), so a slow machine may now get more and shorter steps. That is wanted, but
it means positions in a live game are not the same bit for bit.

## Upstream's Lua change: two things had to be tightened

Upstream hands out one kept handle per object (!5506). Its rule for reuse was too loose for us: all objects **without an id** would have shared one handle, and a caller that knew a newer place than the registry got the
old one. Ours reuses a handle only when it would answer exactly as the new one. `wasm-build/host-lua/objectcache_test.cpp`: 1.75 million answers, none different; with upstream's rule 55,191 are.

The only thing a script can still notice is a table keyed by the handle itself. All table keys in our scripts and OpenMW's were listed: two did that, and both were bugs (OT3-2543: a trade could take the worn copy).

## What is left

- **Sight rays, again:** a pair is tested at every step for as long as somebody asks. Asking every few steps would save most of what is left of row 2, but changes when an NPC notices somebody: a design call, not a port.
- **Sweeps:** a body that stands still on still ground is swept like one that walks. Skipping it is the largest saving left, and the riskiest (doors, lifts, water, being pushed).
- **The global script** makes about 4 to 13 kB of garbage a frame (10 to 200 players), mostly from its guard around each part.

## Branches

| branch | what | when |
|---|---|---|
| `ot3-fan-b6-lua` | OT3-2536, OT3-2537, OT3-2543 | **on `ot3-fan-hf15scen` for Christmas**: scripts only, same behaviour shown |
| `ot3-fan-b6-uplua` | OT3-2211 | after Christmas, on top of OT3-2543: it touches every script. It was picked once by accident (`a81db68c5`) and taken out by `b2810b18f`: **bring it back by reverting `b2810b18f`** |
| `ot3-fan-b6-lightsim` | OT3-2212, seven steps, each can be taken out alone | after Christmas, with a playtest: `phases=` in the browser, s1770 with 30 bots on the sim peer |
