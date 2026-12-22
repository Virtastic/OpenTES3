#ifndef GAME_MWBASE_SCRIPTMANAGER_H
#define GAME_MWBASE_SCRIPTMANAGER_H

#include <map>
#include <string_view>

#include <components/esm/refid.hpp>

namespace Interpreter
{
    class Context;
}

namespace Compiler
{
    class Extensions;
    class Locals;
}

namespace MWScript
{
    class GlobalScripts;
}

namespace MWBase
{
    /// \brief Interface for script manager (implemented in MWScript)
    class ScriptManager
    {
        ScriptManager(const ScriptManager&);
        ///< not implemented

        ScriptManager& operator=(const ScriptManager&);
        ///< not implemented

    public:
        ScriptManager() {}

        virtual ~ScriptManager() {}

        virtual void clear() = 0;

        virtual bool run(const ESM::RefId& name, Interpreter::Context& interpreterContext) = 0;
        ///< Run the script with the given name (compile first, if not compiled yet)

        virtual bool compile(const ESM::RefId& name) = 0;
        ///< Compile script with the given namen
        /// \return Success?

        virtual std::pair<int, int> compileAll() = 0;
        ///< Compile all scripts
        /// \return count, success

        virtual const Compiler::Locals& getLocals(const ESM::RefId& name) = 0;
        ///< Return locals for script \a name.

        virtual MWScript::GlobalScripts& getGlobalScripts() = 0;

        virtual std::map<ESM::RefId, bool> getSelfStates() = 0;
        ///< OT3-2064: for each script of an activator or door that hides or shows its own object: whether it
        /// is hidden for the player's globals and journal now. Runs none of them on the world.

        virtual const Compiler::Extensions& getExtensions() const = 0;
    };
}

#endif
