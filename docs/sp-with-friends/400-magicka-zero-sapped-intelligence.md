# 400: a magicka maximum of 0 from a drained or damaged Intelligence was refused

- **Where:** `server/src/core/playerstate.ts` handleStatsDynamic `newBase`.
- **What:** live 2026-12-13 02:14-02:15 UTC: one new character got `state.implausible_gain base_step
  mp 20 -> 0` four times, 11 s apart (the refusal tells the client, which resends).
- **Reproduce:** a character with low Intelligence drinks Skooma (Drain Intelligence) or takes a
  Damage Intelligence that reaches 0. The owner's engine recalculates magicka to 0.
- **Who:** low-Intelligence characters (warriors), Skooma users, cursed players. **Severity:** medium
  (refusal spam; the avatar keeps the wrong maximum while the effect lasts).
- **Root cause:** `v.b < 1` is refused, and only lycanthropy (OT3-797) was excused.
- **Fix (OT3-1796):** mp base 0 is accepted when the stored `intelligence_damage` covers
  Intelligence, or when an active effect is Drain, Damage or Absorb Attribute (17/22/85) on
  Intelligence (attribute 1, through `cureCheck.effectsOf`). It logs `state.magicka_sapped`. A bare 0
  is still refused, and so is a drain on another attribute. Lowering one's own maximum gains nothing.
- **Proof:** `avatarstats.test.ts` "finding 400" x3 (the two acceptance tests failed first). Needs a
  server image rebuild.
