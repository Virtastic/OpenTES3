# 644: with script classes on, Tarhiel never falls

- **Where:** `server/tools/script-class-overrides.json`; the refusal is `worldstate.ts` `enabled()` (`world.enabled_peer_only`).
- **What:** `fallingScript` (on Tarhiel's journal, cell -3,-8) shows `agronian guy` when the player is within 2000 units and
  takes his platform away two seconds later. It reads the player, so the scanner made it client class.
  - Script classes off (live today): every engine runs every script, the sim peer's own copy shows him and he falls (027).
  - Script classes on (DECISIONS-V2, finding 061, after a proof run): the peer does not run it. The server refuses the
    client's Enable, because the peer holds the cell and he is no phase ref.
- **Result:** once the switch is on, nobody sees the wizard fall outside Seyda Neen, or finds his body and his scrolls.
- **Who:** everybody. **Severity:** medium, and not live yet.
- **Fix (OT3-2033):** the override gives the script the class `both`, which is what happens today. A phase ref would not do:
  the platform is one shared static, and `Fall` is not an effect the server passes on.
- **Proof:** `server/test/shownactors.test.ts` on the retail masters: every actor that a client-class script shows must be a
  phase ref. It named him before the override. Two more are explained in the test (Raven Rock's spriggans are OT3-2007's).
  Retail table diff: this one script, client -> both. Not played. Peer image rebuild (tables).
- **Also:** `test/questaudit.ts` handed `scan()` an overrides object where it takes a file path, which silently meant "no
  overrides". It now uses the default file. Its 249 pinned plans still pass.
