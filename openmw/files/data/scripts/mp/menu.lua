-- Multiplayer MENU script (M0): minimal connection-status visibility before a game starts.
-- The session itself only runs in-game (global.lua); here we just tell the player MP is armed.
local mp = require('openmw.mp')
local guard = require('scripts.mp.guard') -- OT3-278

-- OT3-278: every engine and event handler runs guarded (guard.lua): a malformed body is logged
-- as "[mp] handler <name> failed" (rate-limited) and the call returns nil, never a throw.
return guard.script({
    engineHandlers = {
        onInit = function()
            if mp.isEnabled() then
                print('[mp] multiplayer enabled — will connect to ' .. mp.getUrl()
                    .. ' as "' .. mp.getName() .. '" when a game starts')
            end
        end,
    },
})
