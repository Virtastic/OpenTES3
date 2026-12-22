# 792: something just received in a trade could not be offered to the next person

**Where:** player trades. `server/src/core/trade.ts` (`offer`, `unsettled`). Came with finding 652 (f8340339f, OT3-1915),
which is not live yet. Plane OT3-2401.

**What a player sees.** They get a sword from one friend and offer it to another right away: "You do not have that many
iron longsword to offer." The sword is in their pack. With "Lock offer" the table was then locked without it.

**Who is affected:** anyone who trades with two people in quick succession, while the first partner's game is slow to
answer: a moment as a rule, 20 seconds at most. Low. Nothing was lost or doubled.

**Cause.** Since finding 652 what a trade handed over stays in both packs until both games have said that they carried it
out, because it may still have to go back. An offer of it in that time was refused as if they did not hold it.

**Fix.** Such an offer waits for the answer, and the lock pressed after it waits behind it. Then it comes onto the table;
if the first trade was undone, it is refused, and nothing is locked. It is still never on the table before the answer. A
new offer or a cancel takes the waiting one back. An offer of more than they have is refused at once, as before.
If the first partner's game never answers, the offer is refused with the ordinary message when the lock ends, 20 seconds
after that trade; offered again, it is taken. If either had already accepted what was on the table, that no longer counts once a changed offer waits.

A drop, a sale or a letter with such an item in that time is still refused, as finding 652 wants it.

**Proof.** `server/test/tradeshort652.test.ts`, "finding 792": the events in a fixed order, no waiting; five of the six
failed before. `trade-integrity.test.ts` (1,000 trades), which had found it by chance in half of its runs, is unchanged;
with the fix ten runs of that seed and one each of 1, 4242 and 20261222 pass under load. `trade.test.ts`: its stand-in for
the game now names the trade it answers, as the client does; without that no trade was ever settled there.

**What the trade window shows meanwhile:** nothing of the wait: "Set offer" does not react, "Lock offer" is greyed out, the
column says "choosing". Not changed; the maintainer's or the coordinator's call.

**Needs:** a server rebuild (peer image). No engine rebake.
