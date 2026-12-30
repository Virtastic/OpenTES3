# 2592: the friend was in the door as the server ended, and the step was lost

- **Where:** `server/src/core/quests.ts` (`atDoor`, `arrived`, `onCharacterLeft`, `saveWaiting`, `loadWaiting`), `server/src/server.ts` (the stop).
- **Seen:** not in a run; found by reading what [2529](2529-steps-that-wait-are-lost-with-the-server.md) leaves out.
- **What the player sees:** two friends go through a door. The leader is through first and takes a step of the quest; the friend's page still loads the room. The server restarts in that minute. The friend comes in and does not
  have the step, and because steps must follow each other, nothing of that quest any more.
- **How to reproduce:** `slowdoor2200.test.ts`, "2592". By hand: a slow page in a door, a step inside, and a restart of the server within 60 seconds.
- **Root cause:** a step for a friend in the door waits in a list of its own (finding [2200](2200-the-word-was-said-while-they-loaded-the-room.md)), which was not in the file of 2529. An orderly stop lost it as well: it ends every
  session as if the page had closed, and whoever closes the page in the door loses what waited behind it.
- **Who:** friends, one of them with a slow page, at a restart or a crash. **Severity:** low, very rare; the quest stops for the friend.

## Fix (after 1 January)

- The list is in `waiting-steps.json` too. A stop leaves it as it is.
- The next server knows whether the friend followed only when their page has said where it is. Their 60 seconds begin again there, for a page that
  resumes in its own cell when it is up. A page that closes before that loses nothing.
- What is theirs goes in front of the steps kept for them while they were away, because it is older, and two rooms one after the other come in the order of the steps. A step the leader takes in that quest before they are back waits behind it.
- Whoever has left the party meanwhile, plays another character or does not come within 30 minutes gets nothing of it.

## Not covered

- A killed server: the last two seconds, as in 2529, and a step given in the two seconds before may be given again; one the journal has already is passed over.
- A server older than this one ignores the list (after a rollback the step is lost, as before).

## Proof

`slowdoor2200.test.ts` ("2592", six: stopped, killed, the time begins again, two rooms in a row, a page that resumes in the street, left the party). Not run, not played. Server rebuild.
