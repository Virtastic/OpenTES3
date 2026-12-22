# 665: a skeleton cut off mid-read left everyone on it without a body

- **Where:** `openmw/apps/openmw/mwrender/animation.cpp`, `getModelInstance`.
- **What:** a model whose read fails is drawn as the error marker and loaded again the next time it is
  needed. Skeletons are also kept in a second map of the animation code, which kept the marker too, for the
  whole session.
- **What the player sees:** after one lost read of, say, `xbase_anim.nif`, every man on that skeleton is an
  error marker, in every cell, until the page is reloaded.
- **Live:** not seen. No read failed after the boot in 13 days (2026-12-10..22).
- **Reproduce:** by reading; `server/test/skeletoncache.test.ts` checks the source.
- **Who:** a player whose connection drops for more than the 48 seconds a read is retried. **Severity:** medium.
- **Fix:** the map keeps a skeleton only if no read failed while it was built, the rule the other caches follow.
- **Proof:** the test failed first; it reads the source, it does not run the engine. Needs an engine rebake.
  OT3-1995.
