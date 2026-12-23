# A fight as one picture: swing, hit, blood, fall, body, and what a friend sees

> **Rebuild (pass 328): stays.** Movements, blood and falls are not replaced by the new engine; only how particles are drawn is.

OT3-1065, pass 355, 2026-12-23, notes only. The last of the three gaps named in pass 353.
**How sure.** *Read*: from the code. *Data*: read out of the game's own files. **No picture of a fight on a current build has been looked at.** s2228 (one fights, the other watches) will make the first ones.

## In short

- **One clear, small fault, new: a friend's or an NPC's weapon is drawn back only part of the way, stops, and then jumps into the blow** (OT3-3323). One word in the client's script. The coordinator is putting it into the engine build of tonight (17:50 UTC); unproven until s194 or s2228 has run.
- **The order of things is right by now.** Most of what made fights look wrong was mended on 22 and 23 December and is not live yet: kind and speed of the blow, falls, blocks, armour sounds, punches.
- **What stays different from the original is the wait.** Sound, blood and flinch follow your own blow only when the simulator has answered. An older comment in the code says 100 to 300 ms; nobody has measured it since.
- **Nothing here differs by tier**, except how blood and sparks glow, and shadows.

## 1. Second by second

| moment | on your own screen | on a friend's screen | the original | verdict |
|---|---|---|---|---|
| **Wind-up** | `start` to `max attack`, held there; the engine's own | `start` to **`min attack`**, held there | as your own screen | **fault**, section 2 |
| **Blow** | starts farther in, the weaker the blow | always from the beginning | as your own screen | small, section 3 |
| **Recovery** | small, middle or large by strength | **always small** | by strength | small, section 3 |
| **Pace, kind of blow** | the weapon's | the same (findings 1973, 570) | - | in order |
| **The hit is felt** | after the simulator's answer | with the same report | at once | the wait, section 4 |
| **Blood** | where your weapon met the body | at the simulator's contact point | spray at the body | section 5 |
| **Flinch, knocked down, block** | as the simulator says (1977, 1978) | the same | - | in order |
| **You are hit** | red flash (430), stagger (573) | your figure flinches | - | in order. No blood on the own body, as upstream |
| **Fall** | the same fall on every screen (1975) | the same | one of several, at random | in order |
| **Body** | lies where the simulator has it | the same | - | in order; how a body lies on a slope was not looked at |

Creatures play their whole bite when it begins, on every screen; that is as the simulator does it.

## 2. The arm that stops too early (OT3-3323, P1 because it is cheap)

`puppet.lua`, `showSwing`: the wind-up stops at `min attack`, the blow begins at `max attack`. The engine (`character.cpp`, `AttackWindUp`) winds up to `max attack`. What lies between is never shown on a copy; the arm jumps over it in one frame.

| weapon | wind-up in the file | shown | jumped over |
|---|---|---|---|
| one hand: chop / slash / thrust | 0.40 / 0.47 / 0.27 s | 0.13 / 0.33 / 0.13 | **0.27** / 0.14 / 0.14 |
| two hands: chop / slash / thrust | 0.53 / 0.47 / 0.47 | 0.20 / 0.20 / 0.27 | **0.33** / 0.27 / 0.20 |
| staff, spear | 0.27 | 0.13 | 0.14 |
| bare hands: chop / slash / thrust | 0.33 / 0.33 / 0.20 | 0.13 / 0.20 / 0.07 | 0.20 / 0.13 / 0.13 |
| bow | 1.33 | 0.93 | **0.40**: the bow is never seen fully drawn before the shot |
| thrown | 0.20 | 0.13 | 0.07 |
| crossbow | 0.20 | 0.20 | none |

Data: text keys of `xbase_anim.kf`, at weapon speed 1; a faster weapon shortens all of it. How far the hand jumps was not worked out.

**Mend:** the wind-up's stop key becomes `max attack`, and the same key in `probeSwing`, or s194 can no longer tell a blow that never leaves the wind-up. Five expectations in the Lua runner name the old key. No sound or arrow key lies between the two; the archer's lean stays right. **Cost:** none. **Risk:** small. **Needs:** engine bake. **Live has it too** (8093645c).

## 3. Strength, without sending anything (P2, after section 2)

Finding 1973 left the recovery small because the pose does not say how long the button was held. **Once the copy winds up all the way, it knows by itself:** both edges of the button arrive with about the same delay, so the copy's own place in the wind-up at the release is the strength.

- `strength = clamp((now - min attack) / (max attack - min attack), 0, 1)`, as `calculateWindUp`.
- The blow then starts at `(1 - strength)` of the way to `min hit`, and the recovery is small under 0.33, middle under 0.66, else large, as in `character.cpp`.
- **Not the same in one case:** the engine sets the strength to 0 on a miss, and a copy does not know of the miss in time. It would show a large recovery after a strong miss.
- A click shorter than the wind-up's first part stays as it is: the whole swing at once.

**Cost:** none. **Risk:** small; uneven pose times shift the strength a little. **Needs:** client Lua, engine bake; a check in the Lua runner for each of the three recoveries.

## 4. The wait after your own blow (P2, a decision and not a mend)

The simulator rolls the hit, so the page shows no hit until it has answered. Finding 2101 took out up to a quarter of a second of waiting in the report; the trip there and back stays.

- **`[rules] hitPrediction` is not the way.** It is off because the page's roll is not the roll that counts: at a beginner's 5 to 30% chance most predicted hits were never real (OT3-1093).
- **What could be shown at once without a lie:** nothing new. The swish already plays at the release, and it is true for hit and miss alike.
- **First measure it:** the time from release to flinch on the striker's page, in s2228 or s1580. Only above about 200 ms is it worth more thought.

## 5. Blood (nothing new; what is still open)

Live since hotfix 13: blood sits on the body and not in the air (OT3-1202), and friends see it (OT3-1220). Details: [`archive/effects-blood-hit-splats.md`](archive/effects-blood-hit-splats.md).

| what | tiers | improvement | cost | needs | priority |
|---|---|---|---|---|---|
| **The spray always flies the same way**, whichever side the blow came from | all | turn it toward the attacker (OT3-1210). What the original does was not found | none | engine bake; small on the wire if friends shall see it | P2 |
| **Sparks from Dwemer machines are dull** | mid, high | let them glow (OT3-1226) | none | rebake | P3 |
| **Blood leaves nothing behind** | all | short-lived drops on the ground (OT3-1233), a plan, off | one draw | engine bake; **the maintainer's look call**, the original has none | P3 |

## 6. Ranked, and what to look at first

1. **OT3-3323**: being made for tonight's build; then its proof, s194 or s2228.
2. **Strength on copies** (section 3), after it.
3. **Direction of the spray** (OT3-1210).
4. **Measure the wait** (section 4).
5. **Softer changes between movements** (`?animblend=1`, OT3-2571): helps every row of section 1 at once, but must not hide the jump of section 2, which it would only smear.

**In the pictures of s2228 look at:** the friend's arm before the blow; whether blood sits on the body; whether both screens show the same fall and the body in the same place.
