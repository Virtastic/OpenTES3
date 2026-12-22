# 035: The page took O for Social whatever the player bound: an action rebound to O never fired

| | |
|---|---|
| Category | browser input, key bindings |
| Severity | medium: a rebind in Options > Controls silently does nothing; Social is advertised as rebindable |
| Who | every player who binds O to an action (common for left-handed and ESDF layouts), or moves Social off O |
| Status | fixed, unbaked: 3a38cfe12 (branch ot3-fan-sp1063m). Engine rebake (C++, client Lua, page) |
| Ticket | OT3-1063 (pass 13, queue item "browser input: rebinding keys") |

## Where

- `play/index.html` `omwKeyRoute`: `if (is('KeyO', 'o')) return 'social'`, and the keydown handler then calls
  `stopImmediatePropagation()` (OT3-860), so SDL never sees the key.
- `openmw/apps/openmw/mwinput/bindingsmanager.cpp`: `A_Social` is a real engine action (default O), listed in
  Options > Controls for keyboard and controller, and `social.lua` says it "can be rebound there like any other
  control — not a hardcoded key".
- `openmw/extern/oics/ICSInputControlSystem_keyboard.cpp` `keyBindingDetected`: binding a key removes it from the
  control that had it.

## How to reproduce

1. Options > Controls, bind Journal (or any action) to O. The binder takes O off Social.
2. Back in the world, press O: Social opens, the Journal does not.
3. Or bind Social to P: P opens Social, and O still opens it too.

## Root cause

The page matched a fixed physical key instead of the binding. Single-player OpenMW has no page in front of SDL, so a
rebind always works there.

## Fix (3a38cfe12)

- The engine says which key is bound: `MWBase::InputManager::getActionKeyScancode`, exposed as
  `mp.actionKey('social')` (-1 on the headless peer).
- `social.lua` mirrors the binding's SDL scancode as `state.socialKey`, checked once a second and sent only when
  it changes.
- `omwKeyRoute` takes that physical key: `omwSdlKeyCode` maps the scancode to `e.code` (letters, digits, F-keys,
  keypad, punctuation, arrows, modifiers).
  - With no mirror (an older engine), the page keeps O.
  - Unbound or bound to a mouse button (0), or a key the table does not name: the page takes no key, and the
    engine's own action still raises `openSocial`.
- The character-creation toast names the bound key.

## Left as is

- Chat stays on Enter, and the trade toast's Y and N stay fixed. Chat is not an engine action.
- G and H are fixed only while downed.
- Morrowind binds none of these by default.

## Proof

- `server/test/keyroute.test.ts`:
  - Social on P: P opens Social and O reaches the game. On the old route O was still `social`.
  - Unbound: the page takes no key.
  - The scancode table.
  - The wiring from the engine to the route.
- `keyhelppage.test.ts` updated.
- Lua runner 3966/0 (the mirror: once, at most once a second, a rebind sent, unchanged not resent).
- C++ read, not compiled.
