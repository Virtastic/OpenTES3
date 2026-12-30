# 2682: Svenja, killed before the hall of Thirsk, stood in the hall again after the next login

- **Where:** `openmw/apps/openmw/mwscript/statsextensions.cpp` (`OpGetDynamic`); the Bloodmoon scripts `SvenjaThirsk`, `JastalThirsk`, `JastalOutside`, `ThormoorThirsk`, `ThormoorOutside`.
- **What:** three people of Thirsk are in the game's files twice or three times: in the mead hall, before it, and Thormoor at his watch on the coast. A quest shows the one and hides the other, and the script
  of each asks `GetHealth` of the other, so that who was killed as the one does not come back as the other. A save game keeps that body. The page has no save: after a login its copy in a place that is not loaded
  comes fresh from the files and is in full health. So the script finds the other alive and shows its own.
- **What the player notices:** Svenja is killed outside (`BM_MeadHall` 110: never a chieftain, the hall stays a ruin). After the next login she stands in the hall, greets the chieftain and pays the weekly gold and
  furs from the hall's business. Bereditte Jastal and Thormoor come back in the same way, he with his reward.
- **The other way round:** a friend kills her outside while your quest needs her, and it does not count for you (finding [1180](1180-friend-lost-the-giver-my-quest-killed.md)). Your page goes on having that body
  in the place you have left, and after `BM_MeadHall` 70 the Svenja in the hall was hidden, so nobody makes you chieftain until you log in again. By reading; it needs you to be away while she stands up again.
- **Who:** everybody, alone or with friends, who has killed one of the three. **Severity:** low: it takes nothing away and stops nothing for good.
- **Live:** yes, in 40fbfa0f6, by reading.
- **How to see it:** `BM_MeadHall` 40 to 60, kill Svenja before the hall, log out, log in, walk into the hall.
- **Fix:** for somebody of the game's files in a place that is not loaded, `GetHealth` on a page goes by the character's own count of that person's deaths, which is kept and comes with the login: counted dead is 0,
  otherwise alive. Somebody in sight is asked as before.
- **Who else asks so:** `MirisaTeleport` (she stands in Thirsk while the player kills the beast in its lair: killed before a login, she was sent on to Solvjord all the same; mended with it), `torch_lever` (the same place, asked as before). The two world scripts run on the simulator, which the mend leaves alone.
- **Proof:** `server/test/farhealth2682.test.ts` (the rule, and that `GetHealth` uses it). Written, not run. Not played.
- **Needs:** engine rebake. **Ticket:** OT3-3594.
