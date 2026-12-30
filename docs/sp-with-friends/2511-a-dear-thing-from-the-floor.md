# 2511: a dear thing from the floor was counted as the one sold before

- **Where:** `server/tools/scan-quests.mjs` (`dearRefs`), `server/src/core/content-table.ts`, `server/src/core/worldstate.ts` (`creditContentPickup`).
- **What the player notices:** nothing today: the check only watches. Set to refuse (`[economy] redeclareCheck = "enforce"`), somebody who sells, drops or
  puts away a dear thing and picks another of its kind up from the world within the hour would not keep it, and would be marked.
- **Who:** everybody who sells what they find. **Severity:** low (a count that is wrong; it stands in the way of the switch).
- **Which things:** those the content files lay out loose and that are worth more than 500 gold together: weapons, armour, gems, artifacts on their stands.
  Not concerned: what a player drops or enchants, what a script puts down and what lies in a chest or on a body. The server made or holds those itself
  and knows the way back.
- **Root cause:** [2066](2066-another-one-of-what-was-sold.md) lets a pickup explain a gain, up to 500 gold on the page's word and without that limit when the
  server knows what lay there. It knew that only of the things a quest touches (`phase-refs.json`). The scan reads every placed thing with its record,
  but wrote down only where the others lie (`ref-positions.json`), to keep that table small.
- **Fix (OT3-2184):** the scan writes a small table of the dear ones, record and number (`dear-refs.json`), and the server asks it. A pickup is certain for as many as
  the server knows to lie there; for more than that the bound of 2066 holds. The value of a record is read by one function for both table tools.
- **Not covered:** a thing that a script puts straight into the pack within an hour after another of its kind was sold is counted as before. The switch stays on "observe".
- **Proof:** `server/test/dearpickup2511.test.ts` (a real server under enforce, the scan on a small file, and a count of what lies about in the game itself). Not run yet, not played.
- **Needs:** the server image with new tables (the image build makes them). With old tables the dear things are judged as before; one thing differs: of a
  pile of quest things only one is certain then, where the whole pile was (the old table names the thing, not the number); the rest falls under the bound of 2066. An image whose build left the table out is refused before a deploy (`verify-images.sh`). **Related:** 156, 157, 2066, OT3-513.
