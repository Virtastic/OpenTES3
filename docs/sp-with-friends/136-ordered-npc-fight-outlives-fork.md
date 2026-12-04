# 136: A quest's NPC-on-NPC fight went on with the shared originals after the orderer forked them

| | |
|---|---|
| Ticket | OT3-1603 (child of OT3-1063) |
| Where | server `core/worldstate.ts` `standDownOrderedFight` (called from the fork's `onForked`, `server.ts`), `core/killeffects.ts` `orderedFightOf`; peer `scripts/mp/scriptorders.lua` (combat, `args.standDown`) |
| Who | every player in sight of the target NPC while another character's quest script fights it with NPCs it set on it (ColonyAssassin, Therana/Ra'Zahr, the other finding 054 scripts), once that character strikes the attackers |
| Severity | medium: the shared target (Falco Galenus) was knocked out twice in every world by attackers those worlds hide, and the original attacker's death became a shared death row that nobody owned |
| Status | fixed, unbaked (server + peer Lua; OT3-1603) |

## What

This was seen in s1341 on bada13b8. B's ColonyAssassin (CO_12) ordered the original Capiton Popillius and Cimber Valerius to fight Falco Galenus; finding 054 covers how such an order works. B's first blow on each forked it into B's phase, and B killed the copies. The originals stayed in combat with the shared Falco and landed 31 blows on him in about a minute. `quest.onknockout_grant` shows him knocked out twice. A's world hides the attackers (ColonyAssassinItems' Disable is A's fact), so A, standing in the colony, saw Falco fight empty air and fall. Falco then killed the original Capiton (`world.kill`, `ondeath_grant` to nobody). Nobody owned that death because the copy's death, which has the same refKey, had already cleared the ordered-fight note in `KillEffects.noteKill`.

## Fix

- `KillEffects.orderedFightOf(refKey)` returns the ordered target and the live orderers.
- When a fork happens, the server checks whether the forking character is the only live orderer of that fight. If so, it sends the holder `ScriptOrder {kind: combat, args: {on: false, standDown: <target>}, by, script: '@fork'}`. The holder takes the original out of its fight with the target, and the target out of its fight with the original. No other fight of either actor is touched. If another character's order is still live, the fight goes on and `actor.ordered_fight_kept` is logged.
- The fight carries on in the orderer's phase, on their copy.

## Proof

- Lua runner: 4269/0. The new checks cover the stand-down and a target that is out of reach.
- `phasefork.test.ts`, "finding 136 wired": a fork by the orderer sends the stand-down to the original, and a second orderer keeps the fight going.
- `killeffects.test.ts`: `orderedFightOf`.
- s1341 is the scenario that shows it. It needs the peer rebuild and the engine rebake.
