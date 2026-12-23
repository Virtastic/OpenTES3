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
