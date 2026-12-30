# 2500: laid down as the line died, and there twice after the reconnect

- **What the player notices:** they drop something, the connection fails in that moment and comes back. The thing lies there twice, and both can be picked up. A quest thing that
  may not be put down is back in the pack and lies on the ground too.
- **Who:** whoever drops something in the seconds in which the line dies, and comes back on the same page. **Severity:** medium (things out of nothing), rare. After a reload it did not happen.
- **Root cause:** `openmw/files/data/scripts/mp/objects.lua`. The page lays the object down at once and gives it a name when the server answers. Without an answer it lay there without a name. The
  server had heard of it: the list of the cell brought a second object, or the record had the thing back in the pack. What has no name is picked up without asking anybody.
- **Mend:** when the page is back, the server says how far it has heard. An object of ours it has heard of and never named goes (`objects.dropUnanswered`); the cell's list or the record brings the
  one there is. What the server has not heard of stays and is said again, as before.
- **From the review:** a drop the page's own full list of unsent things had thrown away was never heard of; its object stays now, for it is the only one there is.
- **Left:** picked up again with a window open while the line is still dead: that goes another way (finding 074) and was not looked at.
- **Proof:** Lua runner, "finding 2500". Found by reading. Not played. **Needs:** an engine bake (client Lua). OT3-3293.
