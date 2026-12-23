# 1534: a fine paid after more than two minutes in the arrest window was refused

- **Where:** `server/src/core/quests.ts` `crime`, `noteArrest`, `isDialogueHolder`; `core/busy.ts`; `core/lawtalk.ts`.
- **What the player notices:** a guard arrests them. They read the three choices, ask their friend what to do, look something up, and pay after
  more than two minutes. The gold is gone and the stolen goods are gone, and the same bounty is back on their head: the next guard asks for the
  gold again. If they chose jail, the term was served and they are still wanted. If they resisted, the guard stood there.
- **Who:** everybody who is arrested and takes longer than 120 s, alone or with friends. **Severity:** high for the one it hits.
- **How to reproduce:** steal in front of a guard, let him reach you, leave the window open for three minutes, pay.
- **Root cause:** a bounty may only fall out of a conversation or an arrest. A conversation has a lock on the server that stands while its window
  is open. The arrest window has none (two players may stand before one guard) and says nothing when it closes, so the server gave every arrest
  a fixed 120 s. The engine had taken gold and goods by the time the server said no.
- **Fix:** an arrest stands as long as its window does. The page already says every 20 s that a window is open (`UiBusy`), so the server knows
  since when one has been open without a break: open since the arrest means the same window. Without that word the 120 s stay. The same rule
  now decides whether resisting starts the fight, whether a party teleport may pull the player away, and whether a fine paid on a dead line
  counts at the next login (1440).
- **Not changed:** a window closed for more than 120 s pays nothing, and nothing pays without an arrest or a conversation.
- **Proof:** `server/test/longarrest1534.test.ts` on the real server with the clock moved three minutes on. Three of its four tests fail without the fix; the
  fourth (window closed long ago: refused) passes on both.
- **Status:** fixed (OT3-2864), server only. The live server (8093645c) has the fault.
