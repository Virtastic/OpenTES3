#include "ref.hpp"

#include <components/interpreter/runtime.hpp>

#include "../mwbase/environment.hpp"
#include "../mwbase/world.hpp"

#include "../mwmechanics/actorutil.hpp"
#include "../mwmechanics/aisequence.hpp"
#include "../mwmechanics/creaturestats.hpp"
#include "../mwmp/phases.hpp"
#include "../mwmp/puppets.hpp"
#include "../mwworld/class.hpp"
#include "../mwworld/worldmodel.hpp"

#include "interpretercontext.hpp"

namespace
{
    // OT3-562: ON THE SIM PEER an explicit `"X"->` names a record id, and a forked X has two
    // bodies with that id: the shared original and a phase's private copy (variants.lua), where
    // that phase's fight with X happens. The cell search returned whichever it met first, so a
    // script reading X for the player fighting it ("X"->GetHealth, GetAttacked, GetTarget) saw
    // the untouched original, and one reading X for anyone else could see a stranger's fight.
    // A read made for a player the copy is registered to (the running script's causer: the
    // fighter, the striker, the escorted) gets that copy; every other read gets the original.
    // Clients and singleplayer have no registered copies: unchanged.
    // The two gaps left by that (closed by the copies' and avatars' phase tags,
    // MWMP::variantInPhaseOf): a phase member the copy is not registered to (a party member who
    // never struck X) reads its phase's copy through its avatar's tag (OT3-207); and a script
    // run with NO causer (a copy's own every-frame local script naming itself by id, a
    // phase-tagged object's script) reads in the phase of the object it runs on. A shared
    // (untagged) object's causer-less script still reads the original.
    // Finding 297: member variables of a named object ("heart_akulakhan".countHits, read and
    // written through InterpreterContext::getMemberLocals) resolve the same way.
    MWWorld::Ptr readerOf(Interpreter::Runtime& runtime)
    {
        return static_cast<MWScript::InterpreterContext&>(runtime.getContext()).getReference(false);
    }
}

MWWorld::Ptr MWScript::phaseView(const MWWorld::Ptr& found, const MWWorld::Ptr& reader, bool followFight)
{
    if (found.isEmpty() || !MWMP::hasVariants() || !MWMP::isSimPeer())
        return found;
    const ESM::RefNum foundRef = found.getCellRef().getRefNum();
    ESM::RefNum original = MWMP::variantOriginal(foundRef);
    if (!original.isSet())
        original = foundRef;
    const int causer = MWMP::currentCauser();
    ESM::RefNum want = MWMP::variantForPlayer(original, causer);
    if (!want.isSet() && causer > 0)
    {
        const MWWorld::Ptr body = MWMechanics::causerAvatar();
        if (!body.isEmpty())
            want = MWMP::variantInPhaseOf(original, body.getCellRef().getRefNum());
    }
    else if (!want.isSet())
    {
        if (!reader.isEmpty() && reader.getCell() != nullptr)
            want = MWMP::variantInPhaseOf(original, reader.getCellRef().getRefNum());
        // Finding 297: a SHARED actor's own script (dagoth_ur_2's DagothUrCreature2 reading
        // "heart_akulakhan".countHits) has no causer and no phase tag, so it read the untouched
        // original while its fighter's blows counted on their copy. It reads in the phase of the
        // player avatar it is fighting; with no avatar target, the original as before.
        // Finding 298: reads only (followFight), and only while the reader lives: a write or an
        // "X"-> action from a shared script (a dead thug's OnDeath "set dilborn.thugDead") is a
        // shared event and lands on the original, never on one fighter's transient fork copy.
        if (followFight && !want.isSet() && !reader.isEmpty() && reader.getCell() != nullptr
            && reader.getClass().isActor() && !reader.getClass().getCreatureStats(reader).isDead())
        {
            MWWorld::Ptr target;
            if (reader.getClass().getCreatureStats(reader).getAiSequence().getCombatTarget(target)
                && !target.isEmpty() && MWMP::avatarPlayer(target.getCellRef().getRefNum()) > 0)
                want = MWMP::variantInPhaseOf(original, target.getCellRef().getRefNum());
        }
    }
    if (!want.isSet())
        want = original;
    if (want == foundRef)
        return found;
    const MWWorld::Ptr view = MWBase::Environment::get().getWorldModel()->getPtr(want);
    return view.isEmpty() ? found : view;
}

MWWorld::Ptr MWScript::ExplicitRef::operator()(Interpreter::Runtime& runtime, bool required, bool activeOnly) const
{
    ESM::RefId id = ESM::RefId::stringRefId(runtime.getStringLiteral(runtime[0].mInteger));
    runtime.pop();

    // OT3-341: ON THE SIM PEER an explicit `player->` (AddSpell, BecomeWerewolf, ModCurrentHealth,
    // GetItemCount ...) named its idle dummy. While a WORLD-class script runs there (only the peer
    // runs it) and it runs for a known player, it means that player's body (avatar). With no
    // causer, or no avatar of theirs loaded, it is the dummy as before. Clients, singleplayer and
    // every other script class are unchanged.
    if (id == "Player" && MWMP::worldScriptRunning())
    {
        const MWWorld::Ptr body = MWMechanics::causerAvatar();
        if (!body.isEmpty())
            return body;
    }

    if (required)
        return phaseView(MWBase::Environment::get().getWorld()->getPtr(id, activeOnly), readerOf(runtime), false);
    else
        return phaseView(MWBase::Environment::get().getWorld()->searchPtr(id, activeOnly), readerOf(runtime), false);
}

MWWorld::Ptr MWScript::ImplicitRef::operator()(Interpreter::Runtime& runtime, bool required, bool activeOnly) const
{
    MWScript::InterpreterContext& context = static_cast<MWScript::InterpreterContext&>(runtime.getContext());

    return context.getReference(required);
}
