# 1719: a laptop opened again after more than five minutes threw its player out on the other computer

- **Where:** `server/src/core/resume.ts`, `server/src/net/connection.ts` (`SessionResume`). The rest of finding 407.
- **What:** the character is in the world on a laptop; the lid is closed; the player goes on at another computer. When
  the laptop wakes up, the game there dials again by itself. Since finding 407 the server answers "this character was
  opened elsewhere", but it remembered that only for the 5 minutes of the way back. After that the laptop was told that
  its token is unknown, fetched a new ticket from its page, reloaded and logged in: the player was thrown out where
  they were playing, by a computer nobody had touched. The same for a browser that opens yesterday's tabs again.
- **How to reproduce:** play in A, cut A's network, open the character in B, wait 5 minutes, give A its network back.
- **Who:** everybody who plays on two computers and leaves the game open on one. **Severity:** high (thrown out in
  the middle of a fight, for no reason they can see). Not counted live.
- **Root cause:** a forgotten token and a replaced one got the same answer.
- **Fix (OT3-2922):** for 7 days the server remembers which character an old token stood for (a hash of the token, in
  memory, 20,000 at most) and when that character was last opened by a login. A token older than that login is
  answered SUPERSEDED while the character is in the world: "This character was opened in another tab or on another
  device … go back to your characters". If nobody plays it any more, the laptop comes back by itself as before. A
  second try on a token whose answer was lost on the way is not mistaken for another device.
- **Not covered:** a restart of the server in between forgets it.
- **Proof:** `supersededresume.test.ts` against a real server (fails without the change).
- **Ships with:** the server image. The live build 8093645c has it, and without 407 also within the 5 minutes.
