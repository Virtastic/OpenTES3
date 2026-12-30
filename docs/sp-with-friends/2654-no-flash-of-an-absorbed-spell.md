# 2654: nobody online sees that a spell was absorbed or reflected

- **Where:** `openmw/apps/openmw/mwmechanics/spelleffects.cpp` (`absorbSpell`, `VFX_Absorb`), `activespells.cpp` (`VFX_Reflect`).
- **Seen:** not in a run; read.
- **What the original does:** a body that absorbs a spell, or throws it back, flashes at that moment. So one sees why a spell did nothing, or why one is burning oneself.
- **What happens here:** the simulator rolls both and adds the flash to its own body, which nobody sees. No page is told. A trap that takes the player is rolled on their own page and does flash.
- **What it costs:** looks only. The magicka gained, and the harm that comes back, arrive with the bars.
- **Who:** the one struck, the caster and everybody beside them, alone too; live has it. **Severity:** low.
- **Mended (OT3-3607, commit 5f290eacd; not played),** by the message of OT3-3667. The way it was planned: the simulator notes the body and which of the two it was, beside `MWMP::noteResisted` (finding 1373); not for the caster alone, as that is, but for
  everybody who sees the body, with the burst of a spell (findings 537, 538); `effectfx.lua` adds the same effect there. Several effects of one spell are one flash. Needs engine, simulator and server.
