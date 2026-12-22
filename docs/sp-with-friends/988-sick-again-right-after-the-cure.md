# 988: a disease caught again right after its cure stayed on the body that fights

| | |
|---|---|
| Area | diseases, combat on the sim peer |
| Severity | medium: the sheet shows a healthy player whose body fights drained, with nothing left to cure |
| Who | whoever drinks a cure in the middle of a fight with the sick animal and is bitten again within 5 seconds |
| Ticket | OT3-2290 |

**Where.** `server/src/core/playerstate.ts` `handleAvatarEffectsBatch`.

**What.** The sim peer rolls the contact, gives the disease to the player's body there and reports it once. For 5
seconds after a cure the server drops such a report, because it can be one from before the cure (OT3-300). A new catch
in that time was dropped as well. The body on the peer kept the disease and its drain. The player's own sheet, the
record and the "you have been infected" message had nothing.

**How to reproduce.** Fight a blighted rat, get infected, drink Cure Blight Disease with the rat still biting, get
infected again within 5 seconds.

**Fix.** A dropped report sends the cure to the body again, so body and sheet agree: healthy. The next bite can infect
as usual. For a report that really is from before the cure, the second cure changes nothing.

**Proof.** `server/test/curecauses.test.ts`, "finding 988 wire": failed before, passes after. It also shows that the
old rule holds: the player is not given the disease back. Not run in a browser.

Needs a server rebuild.
