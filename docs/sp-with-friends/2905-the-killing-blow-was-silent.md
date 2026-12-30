# 2905: the blow that killed made no sound and drew no blood

- **Where:** `scripts/mp/puppet.lua` (`MP_Stats`, `MP_Kill`, now `friend.wound`), `actors.lua` (`MP_ActorDeath`), `variants.lua` (`broadcast`),
  `server/src/core/worldstate.ts` (`variantDeath`, `actorDeath`).
- **What:** a player on a slow laptop said on 25 December: no blood and no sound on the foe when I hit, but the health bar goes down.
- **Root cause, proven:** the simulator tells a death before the bars (OT3-672, so that nobody's page reads the death before it knows whose it is).
  The page put the bar at 0 on the death; the report that followed took nothing away any more, and a blow is heard and bleeds by what the bar loses.
  A private copy (what a player without a party fights when they strike an animal or somebody peaceful) sends no bars after its death at all.
  A foe that dies in one or two blows, as rats and crabs do, was so silent altogether.
- **Second, smaller:** the first report about a body that comes more than a second after our own swing (a slow line, a slow page) was heard but did not
  bleed, although it names the contact point.
- **What was looked at and is whole:** the blows that do not kill. In the logs of the played test builds every one of 437 such blows was heard.
  Nothing else lowers an enemy's health on the page. So a silent blow that did not kill stays without a cause; the measurement that would tell is s2491's part 290502.
- **Who:** everybody, since OT3-672. **Severity:** high (every fight). Live 927852c2e has it.
- **Fix (OT3-3824):** a death remembers for two seconds that the bar fell with it, and the report that follows counts as the blow. A copy's death carries the blow
  itself (`hit`, `arm`, bounded by the server as in a bar report). Bars first, death first or both twice: played once. A body that lay dead already stays silent.
- **Left:** a copy that dies of a spell or of poison makes no wound sound at its last breath (nothing names a blow); the spell has its own.
- **Proof:** Lua runner "finding 2905" (red before: no thud, no blood), `phasevariants.test.ts` (red before), `s2491plan.test.ts`. s2491 unrun.
- **Needs:** engine (client Lua); the private copies also the simulator and server image. An old simulator with a new page mends the shared enemies.

## 26 December: the first blow at a peaceful person was heard and did not bleed

Seen in the play of the second January build (s2491, part 290503; no party, one wound of 13 without a place). The blow that opens a private fight is
kept from the person everybody shares, and the copy stands up with it taken off its health. The place it struck stayed behind on the blow, so the
copy's first report said "wounded" and not where. The place now goes along (`companion.lua`, `combat.lua` onForkHit, `variants.openedAt`) and is told
with the copy's first report, once, within ten seconds. A blow that kills lands on the copy itself and always had its place. Lua runner, red before.
**Not played since.** Browser and simulator Lua: both images.
