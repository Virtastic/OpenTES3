-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
-- Finding 696 (OT3-2031): THE CONTROLS A QUEST SCRIPT TOOK AND CAN NO LONGER GIVE BACK.
--
-- Almalexia's Sotha_Alma calls DisablePlayerControls when the player comes near, talks for a minute
-- and a half, then calls EnablePlayerControls and writes TR_SothaSil 70. Above all that it says
-- `if ( GetJournalIndex TR_SothaSil >= 70 ) return`: alone, only the script itself passes that stage.
-- With a friend in the room each engine runs its own copy. The first to finish writes 70, party
-- credit hands 70 to the friend, and the friend's copy returns before it gives the controls back:
-- they stood frozen while she attacked. The same if she falls (OnDeath: 100) in a late arrival's
-- speech.
-- So when the journal passes such a gate, by whatever hand, the controls come back on this engine.
-- It is the only retail script of the kind (server/test/controlhold696.test.ts reads all of them).
-- Finding 2143: THE SCRIPT STAYS BEHIND WHEN ITS PLAYER IS TAKEN AWAY. Seven scripts that take the controls belong to
-- a place (Almalexia, Azura twice, Hircine twice, the Cavern's door, the play in Mournhold): somebody who presses Follow, accepts
-- an invite, is moved by the staff or types /stuck in the middle of the speech stood elsewhere and could not move, as the
-- script that would let go runs only where they were. So an ordered move gives the controls back. The scripts that go
-- along (the werewolf's night, Hircine's ring) let go by themselves; theirs come back a few seconds early.
-- The engine is injected (`env`); wasm-build/lua-tests/run.lua executes the rest.
local M = {}

-- quest id (lower case) -> the stage from which the script returns before its EnablePlayerControls
M.GATES = { tr_sothasil = 70 }

-- env = { getControls() -> bool|nil, setControls(on), isWaiting() -> bool (the death wait), isCreating()? -> bool }
function M.new(env)
    local S = { seen = {} }
    --- The journal of this engine moved `questId` to `stage`. -> true when the controls were given back.
    function S.onStage(questId, stage)
        if type(questId) ~= 'string' or type(stage) ~= 'number' then return false end
        local q = questId:lower()
        local gate = M.GATES[q]
        if not gate then return false end
        local before = S.seen[q] or 0
        S.seen[q] = stage
        if before >= gate or stage < gate then return false end
        -- A body in the death wait gets them at its respawn (finding 695).
        if env.isWaiting() or env.getControls() ~= false then return false end
        env.setControls(true)
        return true
    end
    --- The server moved us (finding 2143). -> true when the controls were given back. The body in the death wait
    --- gets them at its respawn, and a character still in creation keeps them off until its papers are done.
    function S.onMoved()
        if env.isWaiting() or (env.isCreating and env.isCreating()) or env.getControls() ~= false then return false end
        env.setControls(true)
        return true
    end
    return S
end

return M
