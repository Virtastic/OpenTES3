# 243: a conversation closed under a service window closed it through an engine error

- **Where:** `scripts/mp/player.lua` `MP_CloseDialogue` (the speaker died: a friend's kill, reported by the holder) and `scripts/mp/identity.lua` death edge (the player died in the window). Engine side: `mwlua/uibindings.cpp` `_setUiModeStack`.
- **What:** both called `I.UI.removeMode('Dialogue')`. With a service window open over the conversation (Barter, Training, Travel, SpellBuying, SpellCreation, Enchanting, MerchantRepair, Companion) the stack became `{Barter}`. The engine popped both modes and re-pushed Barter with no target: `TradeWindow::setPtr` threw, the push's catch popped it, and the log carried `Error in DelayedAction Set UI modes: Invalid argument in TradeWindow::setPtr`. The windows did end up closed, but only by way of an exception, on every such kill.
- **Repro:** A opens barter with a merchant; B kills the merchant (or a creature kills A in the window). A's console shows the error.
- **Who:** any player in a service window whose speaker a friend kills, or who dies there. Single player never sees it (the world is paused in menus).
- **Severity:** low (engine error line, close by exception; a future window whose setPtr does not throw would have stayed open on a corpse).
- **Fix (OT3-1709):** `shared.closeConversation(I.UI)` removes the modes from the top down to the Dialogue, so every stack the engine is handed is a pop. Both callers use it.
- **Proof:** Lua runner block "finding 243": the real `omw/ui.lua` against a model of `_setUiModeStack`; Barter/Training/Travel/Companion close with no error, a window under the conversation is kept, and a `(proof)` check shows the old `removeMode('Dialogue')` hit the error. Client Lua: engine rebake.
