# 1503: a second line about somebody you had not met that day wiped what they thought of you before

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`noteScriptDisposition`).
- **What:** some lines change what a third person thinks of you (finding [730](730-good-word-about-somebody-absent.md)). Caius does it with the same Blades trainers at every
  report. Two such lines in one session, without meeting the trainer in between, and what the trainer thought of you before that day (a bribe,
  an insult) is gone: 35 and twice 20 made 40, not 75.
- **Why:** the page does not know what the server holds of somebody it has not met, so it sends the change itself and the server adds it. After the first
  such line it took its own change for the whole, and sent the second one as the whole.
- **Who:** everybody, alone or with friends. **Severity:** medium (prices, lessons, lines that ask for a disposition). It lasts: the record itself is overwritten.
- **Reproduce:** `wasm-build/lua-tests/run.lua` "finding 1503".
- **Fix:** it goes on sending changes until the server has said what it holds (on entering the person's room), or a talk or a `SetDisposition` has settled the whole.
- **On the live server (8093645c):** no; 730 is not live yet, and there such a change was forgotten altogether.
- **Proof:** the runner's check failed before (the whole went out: 60) and passes now. Not played. Needs an engine rebake; no server change.
