#include "ref.hpp"

#include <components/interpreter/runtime.hpp>

#include "../mwbase/environment.hpp"
#include "../mwbase/world.hpp"

#include "../mwmechanics/actorutil.hpp"
#include "../mwmp/puppets.hpp"

#include "interpretercontext.hpp"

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
        return MWBase::Environment::get().getWorld()->getPtr(id, activeOnly);
    else
        return MWBase::Environment::get().getWorld()->searchPtr(id, activeOnly);
}

MWWorld::Ptr MWScript::ImplicitRef::operator()(Interpreter::Runtime& runtime, bool required, bool activeOnly) const
{
    MWScript::InterpreterContext& context = static_cast<MWScript::InterpreterContext&>(runtime.getContext());

    return context.getReference(required);
}
