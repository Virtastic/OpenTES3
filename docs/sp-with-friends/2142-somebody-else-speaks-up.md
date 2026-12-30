# 2142: somebody spoke up while you talked or traded with somebody else, and what they agreed with you was lost

- **Where:** `scripts/mp/player.lua` (`UiModeChanged`), `openmw/apps/openmw/mwgui/windowmanagerimp.cpp` (`pushGuiMode`); the list in
  `mwgui/ownedwindows.hpp`. Plane OT3-3260.
- **What the player sees:** you lead a pilgrim to a shrine and trade with somebody there while the pilgrim walks the last steps. The pilgrim's talk
  opens over your trade. Two things go wrong:
  1. what comes of that talk is dropped: the person does not follow, does not leave, does not turn on you, and what they think of you is not kept.
     The journal's stage itself does count;
  2. you say goodbye and your trade is there again. What you buy or sell in it now is not recorded: it is gone, or back, at the next login. The same with
     training, spells, repair, a chest or a companion's pack.
- **How to reproduce:** stand in a talk or a trade when a script says `ForceGreeting` for somebody else.
- **Who:** everybody online, alone or with friends. **Severity:** medium: it needs the right moment, but nothing tells the player.
- **Root cause:** 98 scripts of the game let somebody speak up. 43 of them look first whether a window is open; 55 do not, as the original's world
  stands still behind a window and nobody arrives. Online it goes on (OT3-483).
  For 1, the page told the server of a new speaker only when no talk was open before; the server still held the first one as the person you talk to. For 2, a window
  that comes back from under another one names no owner, and the page opens a trade session only for one that does. Finding
  [563](563-arrest-over-an-open-window.md) mended this for a guard's arrest only.
- **Fix:** the page lets go of the first person, tells the server how they stand at that moment, and asks for the new speaker. The windows that belong to the first person or
  to a chest end when the second one speaks, as at an arrest; goods laid out in a trade go back. The map, the pack and the journal stay under it. The same person speaking
  up again changes nothing. Single player is as before.
- **What stays:**
  - the player's talk with the first person is over and has to be begun again. That is so too when the new speaker is refused because another player holds them;
  - what a bribe or an admire changes for good is not settled with the first person: the engine adds it to the second one at their "Goodbye"
    (`DialogueManager` keeps `mPermanentDispositionChange` over a change of speaker). The engine did so before; now the server records it as well;
  - a training ended while its bar runs, about a twentieth of a second: the two hours do not pass and the bar stays on the screen until the next training. An
    arrest (563) has the same gap. Both are mended on ot3-january with [2503](2503-what-was-paid-for-is-lost-as-somebody-speaks-up.md) (OT3-3275).
- **Proof:** Lua runner, "finding 2142": the real handler (failed before for the talk, the trade, the pocket and the arrest); `speaksup2142.test.ts`: the engine's list
  compiled and compared with the arrest's, the wiring, the count. C++ syntax gate. Not played.
- **Needs:** an engine rebake. The live build 8093645c has the fault (read).
