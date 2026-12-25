# 2081: new key bindings were lost when the page was reloaded with Options still open

- **Where:** `settingswindow.cpp` `onClose`; `engine.cpp` `omw_save_settings`, which the page calls every 15 seconds and when it
  is left.
- **What:** Options writes the bindings only when it closes. The page's own flush was made for exactly this case, but it wrote the
  settings and the mods' storage and not the bindings. A player who changed keys and then reloaded, closed the tab or lost it with
  Options still open kept the new volume and lost the new keys.
- **Who:** the player only, online and in single player. **Severity:** low.
- **Fix (OT3-3173):** the flush writes the bindings as well while Options is open. Not while the box waits for a key: the file is
  then written with the next flush, or when Options closes.
- **Proof:** `server/test/bindingssaved2081.test.ts` reads the engine's code; the syntax gate passes. Not played.
