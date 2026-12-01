# 033: A spellmaking or enchanting purchase with a friend was never played: no bot verb filled and bought those windows

| | |
|---|---|
| Category | harness gap, services, economy |
| Severity | low (coverage): the fee path and the record crossing were only read in the code (pass 10) |
| Who | the scenario suite (s1335) |
| Status | closed, unbaked: 3b69f462c (the engine step and the bot verbs, TEST_HOOKS) and 3f75bc4df (s1335's purchase legs). Engine rebake (TEST_HOOKS); s1335 unrun |
| Ticket | OT3-1063 (pass 12, queue item 2) |

## Where

`MWGui::SpellCreationDialog` and `MWGui::EnchantingDialog` take GUI input only (the effect list, the Add Effect dialog,
the item and soul pickers, the name box, Buy). The quest bot (`questbot.lua`, `mp.testDialogue`) could open them
(`service:`) but not fill or buy.

## Fix

- 3b69f462c, engine (test builds only): `mp.testDialogue("spellmake", "<effect>|<name>", magnitude)` and
  `("enchant", "<item>|<soul gem>|<effect>|<name>", magnitude)`. `EffectEditorBase::testAddKnownEffect` adds an effect
  only if the window lists it (the player's own spells' effects that allow spellmaking / enchanting: what a click can
  pick), on self (touch when it cannot be on self), 10 s, no area, through `onEffectAdded` (cost and price update as on
  the Add Effect OK); the item and soul pickers' choices (the soul's charge check kept); the name; the Buy button's own
  handler. Every refusal is the window's own message ("refused" when it stays open). The price the window showed is in
  `testDialogueState().price`. Quest bot verbs `bot:spellmake:<effect>:<magnitude>:<name>` and
  `bot:enchant:<item>:<gem>:<effect>:<magnitude>:<name>` finish when the window closes on the purchase, with `price` and
  `goldDelta`.
- 3f75bc4df, s1335: both players buy a Fire Damage spell at Estirdalin at the same moment (each pays its window's price,
  each one's purse view rises by its own price only, each spell registered under its name and not sent to the friend,
  stored gold = engines); B buys an enchantment from Galbedir with A in the hall (ring and gem used up, the new ring
  registered, B's purse view up, A's unmoved). The noise check covers the purchases.

## Open, for the run

The gem's soul is `givesoul:`'s, on B's engine only (the server never takes a soul it did not hand out). If leg 7
draws a refusal or anomaly about the gem or the new ring, check whether honest play (a soul the peer filled) would
draw it too: that would be a product finding.

## Proof

Lua runner 3958/0: the verbs' parsing, the step against the engine model (bought, refused for gold, unknown effect,
outside the window) and the engine wiring. `node --check`; scenarioimports + scenariocellcase 4/0. C++ read, not
compiled. Needs the engine bake with 3b69f462c.
