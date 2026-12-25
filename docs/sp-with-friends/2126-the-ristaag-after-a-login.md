# 2126: whoever signed in again during the Ristaag stood in a hunt that led nowhere

- **Where:** `server/src/core/stuckrepair.ts`, `content-table.ts` (`FORGETFUL`).
- **What:** BM_BearHunt1, the hunt for the spirit bear with the Skaal. One script on a marker (`trackerScript`) leads it scene by scene by its own `state`: the three walk, Sattir dies, two walk, Grerid dies,
  the werewolves come, the bear. With script classes off, as on live, nobody filed that state. A new page begins at 0: the script sends all three and waits until each has arrived,
  and one of them is dead by then. Later scenes also ask for a stage that is past.
- **How to reproduce:** live settings, sign in again at any stage from 30 to 70.
- **Who:** everybody who was in this hunt when the release signs them out. **Severity:** high: main quest.
- **Fix (OT3-3239):** the script is always named for filing. For a record without its state the state follows from the journal: 20 from stage 30, 50 from 50, 60 from 60 (the three werewolves come again and are
  counted from none), 90 from 70. The script then goes on by itself.
- **Proof:** `server/test/oldhunts2125.test.ts` plays the script from each of the seven stages: it never ends with the record as it was, and ends after the login. A second login changes nothing. Not played.
- **Needs:** server rebuild only. In the live build 8093645c: yes.

## With a friend: the own script a scene behind the journal (OT3-3506, 25 December)

- **What:** `trackerScript` goes from its scene 20 to the second walk at stage 45 exactly, and from 50 to the third at 60 exactly. A friend's step can carry the journal past them. While the friends stay
  together the friend's steps carry both; when they part, the one behind waits. The rule above only knew a state of 0.
- **How bad, by reading the scripts and Korst's lines:** at 50 and 55 the hunt stands still: 55 needs the script to be at 50. In the morning `rolfScript` writes 105 (the hunt is lost), and Korst goes on
  with Castle Karstaag from there. From 60 on it is not stuck: the Spirit Bear is there from 60, its death writes 75, and Korst takes the heart at 75 to 80. What is missing is the third walk and the werewolves.
- **Fix:** the same login rule also lifts a state behind the journal: below 20 from stage 30 on, below 50 from 50, below 60 from 70. Alone the script never stands like that. A record can: the journal is filed at once,
  the script's state some seconds later, and a page can die in between. The rule then puts the character where they really were. `statereset` counts while the hunters
  wait for the player. Not for a character who is on the werewolves' side too (`BM_BearHunt2` 10 or later).
- **Left as it is:** without a new login nothing changes. The page leads the script and files its state, so a word from the server in the middle of a scene could meet the page's own.
- **Proof:** `server/test/oldhunts2125.test.ts` plays the retail script: 16 records that never end it and do after the login; every frame of thirteen hunts alone, walks and waits included, is left alone; so are
  friends in the same scene and the other side. Not played in a browser.
