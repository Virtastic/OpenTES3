# 1738: on a German keyboard the key labelled Y did not accept a trade, the key labelled Z did

- **Where:** `play/index.html`, `omwKeyRoute`, and the release of the give-up key.
- **What:** the notes say "Y: accept, N: decline", "Hold G to give up" and "press H to call for help". The page went by
  the position of the key on a US keyboard. On German, Swiss, Austrian and Czech keyboards the key at that
  position is labelled Z; on Dvorak all four letters are elsewhere.
- **What the player sees:** Y does nothing and the request runs out; Z accepts a trade nobody meant to accept.
- **Who:** players with those keyboards. **Severity:** medium.
- **Fix (OT3-2802, page):** the printed letter counts. Where the keyboard gives no Latin letter (Cyrillic, Greek) the
  position still does. Keys the player can bind (Social, movement) go by position as before, because the
  options show them that way.
- **Proof:** `server/test/keyroute.test.ts`.
