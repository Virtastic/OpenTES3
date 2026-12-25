# 540: the starting clothes came back with every login after they were sold

- **Where:** `openmw/files/data/scripts/mp/global.lua` `restoreTick`, `restoregate.lua`.
- **What:** a character who had sold, dropped or given away the shirt, shoes or trousers they started
  with found them in the pack again after the next page load. They could be sold again, once per
  login, and the server logged `item.unexplained_increase` on an honest player.
- **Evidence (live, 13 days):** `common_shoes_01` +1 on two characters, 12-11 and 12-21, each in the
  first declaration after a login (about 5 s after the join), with no credit of any kind. A third
  character sold the shoes on 12-20 and declared them again.
- **Root cause:** every page boots as the content's own `player` record, whose pack is one
  `common_shirt_01`, one `common_shoes_01` and one `common_pants_01` (Morrowind.esm, Tribunal.esm).
  The restore grants what the record holds and the pack lacks, and on purpose never removes a
  surplus (the record is written behind a debounce). On a page load there is no surplus of the
  player's: what is over is the template's.
- **Who:** every returning character without all three pieces. **Severity:** medium (items from
  nowhere; small value).
- **Fix:** the pack is read on the page's first frame (`kit.bootPackTick`). The first restore of the
  page takes out what is over the record, never more than the page started with. A warm resume, a
  record with no declared pack (creation not finished) and a piece the record still wears are left
  alone.
- **Proof:** Lua runner, "finding 540" (3 behaviour checks failed first; all pass). Needs an engine
  rebake. OT3-1901.
