# 1302: a trade or a friend's pickup wiped the stolen mark of what I took a moment before

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (`applyStolen`, now `moveStolen` for `MP_SelfStolen`).
- **What happened:** I drop a stolen spoon for a friend and take a bowl from the shelf. The friend picks the spoon up, the server moves
  its mark to them and sends me my whole list. If my bowl was not reported yet (the client looks once a second), its mark is gone:
  the bowl is clean. The other way round, goods a guard had just taken from me got their marks back.
- **Who:** two thieves who hand each other goods; a trade or a letter during a theft. **Severity:** low.
- **Cause:** the list from the server replaced the engine's list whole, whatever had changed here since the last report.
- **Fix (OT3-2432):** the client keeps the list both sides last agreed on. What changed since then is put on top of the
  server's list, and the next poll reports it.
- **Left open:** a report already on its way when the server moves a mark still overwrites that move on the server, for as
  long as one trip takes. It needs a number on both messages; not worth it for a mark that only costs the holder.
- **Proof:** `wasm-build/lua-tests/run.lua`, block "finding 1301", the three checks marked 1302. No scenario has run. Engine rebake.
