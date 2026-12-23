# 1720: four minutes after the kill, a quest's enemy stood up again for the others and his things were lost to his killers

- **Where:** `server/src/core/worldstate.ts` (`liveDeaths`, `keepKillersBody`; new `bodyUnread`), `server/src/persist/cellstore.ts`.
- **What:** somebody a quest needs who attacks on sight is fought in the shared world. So that nobody's quest waits, he stands again for
  everybody else two hours of the game's time later, which is four minutes. Whoever killed him keeps him dead for good. But what was on the
  body went with the shared death: from then on his killers could not open it, and at their next visit no body lay there. Since he is dead
  for them for ever, there is no second try. The items on the quest item list are paid; everything else was lost.
- **How to reproduce:** kill Lord Dregas Volar and stay away from the body for four minutes (a fight in the next room, a death and
  the way back, a reload, a trip to sell). The Daedric Crescent is gone.
- **Who:** everybody, alone or with friends. Counted in the retail files: 396 such people and creatures are placed, 271 of them in 111 interiors.
  Among them: Dregas Volar (Daedric Crescent), Sorkvild (Masque of Clavicus Vile), the ash vampires (their amulets and rings), Gordol
  in Ashalmawia, Siri and Volrina Quarra in Druscashti, Marara (her ring), Severa Magia, Hircine's aspects.
  **Severity:** high (rare for who loots at once; for who does not, lost for good).
- **Live:** the build of 2026-12-09 (8093645c) has the same rule (read). Not looked for in the log: the refused open is a `phase.refused` line.
- **Root cause:** finding 785 let the killers open the shared body only while the shared death stands, and 069, 780 and 1140 keep the body for its
  killers only when the fight was private or the actor was a quest's own.
- **Fix:** when the shared death is forgotten, what each killer has left on the body becomes their own, as after a private fight: it lies where he
  fell, at every visit, for six hours. The next one's kill leaves it alone. Quest items that were paid are not on it. A body nobody had
  looked at is read by the simulator first; when it does not hold the place yet, he waits up to ten seconds for it. It is the same step as
  finding 1470's, where he stands up at once for somebody whose quest needs him: one body each, once.
- **Lured out of his home cell and killed elsewhere:** findings 1468 and 1723.
- **Not covered:** The body goes after six hours, with what its killer had put on it (not while something is on it that there is one of: findings 1840 and 1845). When the simulator is
  away for longer than those ten seconds, a body nobody had looked at is lost as before. A death from before this build has no list of
  killers: at the first visit after the change he stands up as ever, stays dead for his killer, and the body with what was left on it is gone, as
  it would have been on the old one. Only what a player had put on it is kept (finding 1721). The deaths of ordinary enemies keep their rule (12 to 72 hours of the game's time): they come back for their killer too.
- **Proof:** `server/test/bossbody1720.test.ts`, six cases: what is left, the return, the next one's kill, the paid quest item, a server
  restart, a body nobody had looked at (all six fail on the code before it), and
  a death stored by the version before; `wantedrise1470.test.ts`, last case, with findings 1470
  and 1721 together. Not played in a browser. Server rebuild only.
- **Ticket:** OT3-2816.
