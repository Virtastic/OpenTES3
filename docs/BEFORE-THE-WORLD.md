# What a player sees before the world

Every state between the front page and the first picture of the game: what the page says, what the
person can do, and whether there is a way on. Checked on 2026-12-23 in Chromium against a stand-in
server, and in the code; not with the live server. A number marks what was wrong before (one file
each in `docs/sp-with-friends/`). "By itself" means that nobody has to reload by hand.

| State | What the page says | What the person can do | Way on |
|---|---|---|---|
| **Front page** | | | |
| Server away, restarting or recovering | "Restarting, back in a moment" and the like | wait, or play alone | by itself (1949) |
| Maintenance | closed for work | wait | by itself (1949) |
| World full | "Full right now. You can wait in line." | press Online | by itself (1949) |
| **Sign-in (`/play`)** | | | |
| No code, wrong code, locked | which of them, and how many minutes | enter the code, sign in again | yes |
| Other provider, banned, cookies blocked | said in a sentence | link to the other sign-in; allow cookies | yes; cookies need a reload |
| No answer from the server | said so | "Try again" | yes |
| Server restarting | said so | wait | by itself, every 10 s |
| Browser too old, or a phone | said so | "Copy this link" | on another browser or computer |
| Age | "You must be 13 or older to play." | nothing: it is a statement, not a question | - |
| **Characters' page** | | | |
| Name too short or taken, server fault | a sentence, no code word (2046) | try again | yes |
| List does not load | "Could not load your characters" | "Try again" | yes |
| First character could not be made | said so | "Create character" (2049) | yes |
| Back before the first character is finished | "New character" is chosen | create it, or sign out (2070) | yes |
| Reload, or Back from the game | the same page (2045) | go on | yes |
| Play during maintenance, a restart, no room, too many tries, no answer | the right title and reason (2046) | OK, then Play | yes; a restart is tried once by itself |
| Sign-in ran out | "Your session has ended" | sign in | yes |
| **Game page** | | | |
| Old browser, no graphics, page not isolated | plain words (2047) | Back | yes |
| No WebGPU | nothing; it uses WebGL 2 | - | by itself |
| Download cut | reloads once, then "Could not download the game" | Reload | by itself once, then a button |
| Too little memory, or a stuck start | tries again | wait | by itself |
| World full | place in line | wait | by itself |
| Upload of the files | three files, checked, not kept (2059) | choose the folder, or Back (2058) | yes |
| Character opened on another computer | "opened in another tab or on another device" | "Back to your characters" | yes |
| Second tab, single player | waits for the first | close the other | by itself |
| Private window, storage blocked | goes on without storage | play | yes |

Known and left as they are:

- `/play` does not say that the world is full or closed for work, and does not test the graphics;
  the front page and the game page do.
- At 200 % browser zoom the red message on `/play` stands below the window's edge: scroll down.
- The boxes to tick at the upload speak of backup copies. The server deletes the files after the
  check (2059). The wording of the boxes is the maintainer's.
