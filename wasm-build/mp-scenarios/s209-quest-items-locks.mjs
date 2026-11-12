// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s209: A QUEST'S GIFT AND A QUEST'S LOCK ARE THE QUESTING PLAYER'S (OT3-272, phase/inventory.ts).
//
// THE PLAN, once the engine can be made to run a quest's item and lock ops from the harness:
//   1. A and B in Seyda Neen; a one-ref phase-refs.json names Fargoth (c:128964:0, ops additem /
//      removeitem at ms_fargothring:100) and a nearby chest / door (lock).
//   2. A's quest runs `"fargoth"->AddItem "<item>" 1` on A's engine -> ScriptEffect additem from
//      A -> A's invDelta fact (capture.ts). B pickpockets / opens Fargoth: the item is NOT there
//      (B's ContainerState carries no delta). A opens: it is there; A takes it once
//      (world.quest_gift_recovered); a second take of the same gift is refused.
//   3. A's quest runs `"<chest>"->Unlock` (ScriptEffect unlock -> A's lock{0} fact) on a chest the
//      content locks: A opens it; B's ContainerOpen is refused (`locked`) and the server logs
//      world.container_locked_for_viewer for B.
//
// BLOCKED: no test hook makes an engine run an MWScript item or lock op as a script (ScriptEffect
// additem/removeitem/lock/unlock comes only from the engine's script-note choke point, which Lua
// cannot reach; door:scriptlock changes the lock through Lua and is reported as a plain
// ObjectLock, which capture.ts does not turn into a fact). Missing hook: `mwscript:<ref>:<line>`
// (test builds only) that runs one MWScript line on a ref through the engine's interpreter, so
// AddItem / RemoveItem / Lock / Unlock produce their real ScriptEffect.
export default async function run(ctx) {
  ctx.log('SKIP: blocked on a missing test hook (run one MWScript line on a ref so AddItem/Lock produce a real ScriptEffect): see the header for the full plan');
}
