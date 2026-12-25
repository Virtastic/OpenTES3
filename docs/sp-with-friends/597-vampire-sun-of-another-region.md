# 597: a vampire burned under the weather of the place where the sim peer's own player is parked

| | |
|---|---|
| Area | vampires, weather, combat on the sim peer |
| Severity | medium: the damage is wrong by a factor of two, either way, for as long as the vampire is outdoors by day |
| Who | every vampire outdoors by day in a region other than the peer's own, or whose region's weather the peer has rolled again |
| Ticket | OT3-2076 |

**Where.** `openmw/apps/openmw/mwmechanics/spelleffects.cpp` (SunDamage),
`openmw/apps/openmw/mwworld/weather.cpp getSunVisibility`.

**What.** The vampires' ability takes 5 health a second in the retail data. When the weather hides the sun (rain,
overcast, ash, blight, snow) the game halves it (`fMagicSunBlockedMult` 0.5). In single player "the weather" is the
sky over the player. Here the damage is dealt on the sim peer, to the player's avatar, and the peer asked for the sky
over its own player, which is parked in one place and is nobody. A vampire who waits for an ash storm to cross the
Ashlands could burn at the full rate, and one under a clear sky at half.

**How to reproduce.** Two vampires outdoors by day in two regions, rain over one and a clear sky over the other: both
lose health at the same rate. s1846 plays this.

**Root cause.** `getSunVisibility()` has no place in it. The peer does hold the weather of every region: the server
sends each `WorldWeather` to everyone, the peer included, and replays them when it joins. But the engine forgets its
regions' weathers on a timer and rolls new ones, so they cannot be read back later either.

**Fix.** The weather manager remembers the last weather each region was given (`mToldWeather`), and
`getSunVisibilityIn(region)` answers from it, or from the current sky for a region that was given none. SunDamage uses
the region of the body that burns. For the engine's own player nothing changes. During a change of weather the peer
uses the new weather from its start, where single player blends the two for some seconds.

**Proof.** Two source checks in the Lua runner failed before and pass after; the C++ syntax gate is clean. The effect
itself is from reading the code: no engine was run, and s1846 is written and unrun. The live log of the last nine days
shows no vampire.

Needs a peer rebuild. The engine image shares the code but its players see no change.
