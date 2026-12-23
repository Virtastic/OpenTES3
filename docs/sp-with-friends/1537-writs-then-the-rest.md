# 1537: Morag Tong writs shown at an arrest, then the fine for the rest: refused

- **Where:** `server/src/core/quests.ts` `crime`.
- **What the player notices:** a member of the Morag Tong is arrested with writs in the bag and more on their head than the writs cover (the
  executed one, and a blow on the guard or a theft besides). They present the writs, the guard takes them and asks for the rest, they read that
  and pay. The gold and the stolen goods are gone, and the rest of the bounty is back: wanted, without the writs. The same when they choose jail.
- **Who:** Morag Tong members with a writ kill that was seen and any other crime. **Severity:** medium (rare, but it takes gold and freedom).
- **Root cause:** "Present Writs" (Greeting 0, Guard, `BILL_MT_redeem_writs`) lowers the bounty to what the writs leave, and a second choice pays
  that. The server ended the arrest at the first lowering of any size. The arrest window has no lock, so what came more than ten seconds after the
  arrest was a bounty lowered out of nothing, and refused.
- **Fix:** the arrest is over when the whole bounty is. The same for the conversation the server keeps over a dropped line (1440).
- **Proof:** `server/test/writsthenfine1537.test.ts` on the real server: writs, twenty seconds of reading, the fine; and the same with the line dead
  in between. Both fail without the fix. It also checks that a paid arrest does not pay the next bounty.
- **Status:** fixed (OT3-2877), server only. The live server (8093645c) has the fault.
