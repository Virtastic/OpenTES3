# 1784: a draugr's or an ice troll's blow struck twice

- **Where:** `openmw/apps/openmw/mwmechanics/character.cpp` (`handleTextKey`). **Ticket:** OT3-3044.
- **Who:** everybody who fights draugr, the draugr lord or ice trolls on Solstheim, alone or with friends. Counted in the retail files: of 89
  creature models these three have attack animations without a "hit" key; 11 creature records use them. The build of 2026-12-09 has the same code.
- **How it should be:** the simulator gives the blow. The page's copy of the creature only shows the swing.
- **What went wrong:** a swing lands on the animation's "hit" key, and the engine then asks whether it had made that swing ready itself. A copy never
  has, so nothing happens. An animation without a "hit" key lands on its "start" key, and there nothing was asked. The copy carries the
  creature's fight (`MP_ActorAI` puts the Combat package on it), so it had a victim: the player of this page.
- **What the player had of it:** health taken a second time, until the simulator's next report put it right; the armour skill used twice; a second
  chance to be knocked down, on this page only. With little health left the page could lay the character down dead while the simulator had them
  alive: the server refuses that death, counts it against the account (`death_unconfirmed`) and stands them up at the second report, 5 s later.
- **How often:** not known. A copy judges its first swing only and keeps that verdict and that victim: after a hit each later swing in reach hits, after a
  miss none does.
- **Fix:** a copy's swing without a "hit" key strikes nobody, like the others.
- **Found while asking** whether a disease can pass twice in one shared fight. It cannot: these creatures carry none, and every other copy never lands a blow.
- **Proof:** Lua runner (a check on the engine's source that failed before), the syntax gate in both modes, and the count above. Read, not seen in a game:
  s1885 prints `VERDICT 1784` at its first ice troll (PASS on 65b8c54f, 24 December: four blows of the simulator, 66.1 health, none by the page itself; `n0twice-on.out` line 72;
  again on the release build e3469d9b, 15:06 UTC: four blows, 51.4 health, none by the page; `z0peace-on.out` line 77).
- **Needs:** engine rebake.
