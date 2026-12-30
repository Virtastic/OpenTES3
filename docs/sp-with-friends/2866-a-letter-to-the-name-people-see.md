# 2866: a letter found only a character's own name, which nobody else is ever shown

- **Where:** `server/src/core/mail.ts`, `accounts.ts` (`letterTo`), the letter form.
- **What:** over heads, in chat, in the Players list and in the friends list a player goes by the public name of the account. The letter form
  asked for the "character name", which only the owner sees. A letter to the name everybody reads was "No character by that name", or, when a
  stranger's character happens to bear that name, went to the stranger, goods and all.
- **Who:** everybody who writes a letter, where letters are on (`[mail] enabled`, off unless set). **Severity:** high.
- **Fix (OT3-3805):** the public name first: it stands for the character that player is in the world with, else the one they played last. A
  character's own name is asked only when no player is called that. The form says "player name".
- **Proof:** `letterto2866.test.ts`, green. Not played.
- **After the second reader (OT3-3805, its own commit):** a letter that came back said "Returned to you" with the reader's character name. It
  says the name everybody reads, looked up when the box is opened, so letters from before do too; `mail.test.ts` (`OT3-3805`), red before.
- **After the second look (OT3-3805, one more commit):** a character's own name finds only the characters of who writes, so one can still write to
  another character of one's own; for everybody else it is answered as a name nobody has, as a friend request does. An account without a public
  name is found by the name it goes by. `letterto2866.test.ts`, red before. s845 writes to the name people read now; not run.
- **Still open:** whispers between two layers of the world ask in the old order (`server.ts`, `whisperAccount`); layers are off.
- **Ships with:** the server image; the words with the engine image.
