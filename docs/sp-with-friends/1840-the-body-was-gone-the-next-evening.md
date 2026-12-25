# 1840: who came back the next evening found no body, and the one thing there is one of was gone for them

- **Where:** `server/src/core/worldstate.ts` (`bodyLies`, `bodyRow`, `farBodiesOf`), `server/tools/quest-items.mjs` (`loneItems`), `server/src/server.ts`.
- **What:** the body of somebody a character has killed for good lies there for six hours (findings 1140 and 1720). That is seven days of the
  world's clock, but only one evening away from it. Whoever fell to the next enemy, was called away or simply forgot came back to an
  empty floor. The man stays dead for them, so there is no second try.
- **A quest item is not lost this way.** What a quest asks for and the dead carried by their own record is handed to every killer after three
  minutes, or at the next login (counted: 157 carriers). What went with the body is the rest: the Daedric Crescent,
  the spear and the amulets of Hircine's aspects, the only key of a chest, and a quest's thing that somebody had *handed* to the dead.
  Counted in the retail files: 333 things that one placed person carries and nobody else, no chest, no shelf and no levelled list has; with keys, quest items and quest rewards 576.
- **How to reproduce:** kill Lord Dregas Volar, die or log out before looking at him, come back the next day.
- **Who:** everybody, alone or with friends. **Severity:** medium (rare, but for ever).
- **Live:** worse in the build of 2026-12-09: there the body goes at the next visit to the place (read; findings 1140 and 1720 are not in it).
- **In the original** the clock stands while nobody plays. A body goes after three days there, too, unless the files say that it stays for good
  (149 placed people and creatures, Dregas Volar one of them).
- **Fix:** a killer's copy of a body that still has such a thing on it lies there for 14 days (until it is taken: finding 1845). Everything else goes
  after six hours as before. Each killer has their own time: one who has taken the thing does not see the body the next day, a friend who has
  not does. The body goes at a visit to the place, never under the hands of somebody who has it open.
- **Somebody who stays away for more than 14 days:** findings 1844 and 1845.
- **Proof:** `server/test/bossbody1720.test.ts`, two cases (the first fails on the code before); `questitems.test.ts` for the list. Not played in a browser.
  Server rebuild and tables. With older tables only the named artifacts, the keys and the quest items wait.
- **Ticket:** OT3-2968.
