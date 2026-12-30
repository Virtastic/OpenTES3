# 3846: After a relog a quest's script still ran without its NPC: the engine dropped the name

| | |
|---|---|
| Ticket | OT3-1063 |
| Where | `mwmp/luabindings.cpp` `mp.startGlobalScript` |
| Who | everyone, alone too, who logs out or loses the server between the line that starts such a script and its end |
| Severity | high for the Tribunal main quest: Karrod's duel (TR_Champion 70) does not begin by itself after a relog; seven smaller scripts beside it |
| Status | fixed, unbaked (engine) |

## What

Finding 469 made the record keep the NPC a script was started on, and hand it back at the join. s1748 played it for the
first time on 28 December 2026: `Execution of script "karrodMovement" failed: no implicit reference`, and Karrod stood still.
The record and the message to the page both held the King.

## Root cause

`mp.startGlobalScript(id, nil, nil, "king hlaalu helseth")`. The third parameter was a `sol::optional<sol::object>`. For a nil,
sol takes such a parameter (an optional object, table or function) as not given and does not step over it, so the fourth
parameter reads the nil and the name is dropped. An optional number, truth value, string or engine type does step over it.
A small program with our sol and Lua 5.4 shows both. The Lua tests stand in for the binding and could not see it.

## Fix

The parameter is a plain `sol::object`. `mp.resurrect` had the same shape (nobody calls it with a nil and options) and was
changed too.

## Proof

- Lua runner: no binding has a parameter behind an optional object, table or function (red before).
- s1748 on the next build.
