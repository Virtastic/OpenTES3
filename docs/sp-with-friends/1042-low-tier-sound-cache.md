# 1042: the low tier kept up to 128 MB of sounds it had already played

**Where.** The settings the page writes for the engine (`play/index.html`, `[Sound] buffer cache min` and `max`).

**What the player sees.** Nothing directly: the tab grows as more different sounds are heard, up to a limit made for a
desktop computer.

**Who.** The low tier, both renderers.

**Severity.** Low to medium.

**Cause.** The engine keeps decoded sounds for the next time they are heard, 56 to 64 MB of them. It counts 16-bit
samples. In the browser a sound is an `AudioBuffer` of 32-bit samples outside the engine's heap, so 64 MB counted is
128 MB held (OT3-1658).

**Fix.** On the low tier 16 to 24 MB counted, 32 to 48 MB held. A sound dropped from the cache is decoded again the next
time it is heard. Mid and high are unchanged.

**Proof.** `server/test/webgfxsettings.test.ts` (failed before). Page only. The doubling follows from the two sample
sizes; neither the size held in a real session nor the cost of decoding a sound again was measured.

**Left out of OT3-1654.** Its coarser far ground (composite maps of 256) changes the picture, so it stays a proposal. Its
smaller preload cache would do nothing: the page turns preloading of doors, the outdoor grid and fast travel off.
