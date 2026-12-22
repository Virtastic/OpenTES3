# 979: a refused blow between players was in the log under the wrong name

**Where:** `server/src/plugins/builtin/pvp.ts`. Plane OT3-2435.

**What happens.** When the server refuses a blow or a spell between two players it writes a line named `pvp.blocked`, with the reason. No
such line was ever in the log. Players notice nothing. Whoever looks into a complaint about friendly fire or an unwanted fight does: a
search for refused blows finds none, and the refusals look like ordinary hits.

**Cause.** The line carries a field called `event`, for the kind of hit. A field replaces the line's own value of the same name, so
the line was called `CombatHit` or `CombatSpellHit`.

**Fix.** The field is called `name`, as in the line for a dropped hit.

**Proof.** `server/test/friendlymatrix.test.ts`, "finding 979", failed first. No other call in `server/src` passes a field `event` to the server's log.

**Severity:** low. **Needs** a server rebuild.
