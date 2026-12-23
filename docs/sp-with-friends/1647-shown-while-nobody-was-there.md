# 1647: a person who hides themselves by their own script stayed hidden for whoever took their stage while the cell was empty

- **Where:** `server/src/core/worldstate.ts` (`stageEnable`).
- **What:** Constans Atrius (`CO_9`) is hidden by a script of his own until stage 10. A player who took stage 10 while his room was
  empty came in and could not speak to him: the server refused the talk (`absent_in_phase`).
- **Who:** anybody, alone or with friends, for people and objects whose own script hides them on a fresh journal and shows them at a
  stage. The tables list 149 such records, most of them in Bloodmoon; seen for Constans Atrius only. In a real page the script can still show
  them when the player walks in, which then reports it; whether every such script does was not played.
  **Severity:** medium.
- **How it was found:** the quest matrix with two strangers, played on the server without browsers (OT3-2809): `CO_9` stopped at 20
  twice, for whoever of the two took the stage first.
- **Root cause:** the server writes the enable of a stage only where the person is hidden in the shared world. For a cell without a
  document it took the answer "stands there"; with a document it asks whether their own script hides them (OT3-794). A document
  nobody changed is not stored, so a cell that everybody has left can have none, and has one again as soon as somebody walks in.
- **Fix:** the same question is asked without a document.
- **Proof:** `emptycell1647.test.ts`. Not played in a browser.
- **Needs:** a server (peer image) rebuild. **Ticket:** OT3-2917.
