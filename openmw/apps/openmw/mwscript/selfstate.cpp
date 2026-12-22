// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#include "selfstate.hpp"

#include <map>
#include <stdexcept>
#include <utility>
#include <vector>

#include <components/compiler/opcodes.hpp>
#include <components/interpreter/context.hpp>
#include <components/interpreter/installopcodes.hpp>
#include <components/interpreter/interpreter.hpp>
#include <components/interpreter/opcodes.hpp>
#include <components/interpreter/program.hpp>
#include <components/interpreter/runtime.hpp>
#include <components/misc/strings/algorithm.hpp>
#include <components/misc/strings/lower.hpp>

namespace MWScript
{
    namespace
    {
        [[noreturn]] void unknown(const char* what)
        {
            throw std::runtime_error(what);
        }

        class DryContext final : public Interpreter::Context
        {
        public:
            DryContext(const SelfStateFacts& facts, bool hidden)
                : mFacts(facts)
                , mHidden(hidden)
            {
            }

            const SelfStateFacts& mFacts;
            bool mHidden;

            // A loop has to read something to end: no script of an object needs this many reads.
            void step() const
            {
                if (++mSteps > 2000)
                    unknown("too long");
            }

            ESM::RefId getTarget() const override { return {}; }
            int getLocalShort(int index) const override { return static_cast<int>(local('s', index)); }
            int getLocalLong(int index) const override { return static_cast<int>(local('l', index)); }
            float getLocalFloat(int index) const override { return local('f', index); }
            void setLocalShort(int index, int value) override { mLocals[{ 's', index }] = static_cast<float>(value); }
            void setLocalLong(int index, int value) override { mLocals[{ 'l', index }] = static_cast<float>(value); }
            void setLocalFloat(int index, float value) override { mLocals[{ 'f', index }] = value; }
            void messageBox(std::string_view, const std::vector<std::string>&) override {}
            void report(const std::string&) override {}
            int getGlobalShort(std::string_view name) const override { return static_cast<int>(global(name)); }
            int getGlobalLong(std::string_view name) const override { return static_cast<int>(global(name)); }
            float getGlobalFloat(std::string_view name) const override { return global(name); }
            void setGlobalShort(std::string_view name, int value) override { set(name, static_cast<float>(value)); }
            void setGlobalLong(std::string_view name, int value) override { set(name, static_cast<float>(value)); }
            void setGlobalFloat(std::string_view name, float value) override { set(name, value); }
            std::vector<std::string> getGlobals() const override { return {}; }
            char getGlobalType(std::string_view) const override { unknown("global type"); }
            std::string getActionBinding(std::string_view) const override { return {}; }
            std::string_view getActorName() const override { return {}; }
            std::string_view getNPCRace() const override { return {}; }
            std::string_view getNPCClass() const override { return {}; }
            std::string_view getNPCFaction() const override { return {}; }
            std::string_view getNPCRank() const override { return {}; }
            std::string_view getPCName() const override { return {}; }
            std::string_view getPCRace() const override { return {}; }
            std::string_view getPCClass() const override { return {}; }
            std::string_view getPCRank() const override { return {}; }
            std::string_view getPCNextRank() const override { return {}; }
            int getPCBounty() const override { unknown("bounty"); }
            std::string_view getCurrentCellName() const override { return {}; }
            int getMemberShort(ESM::RefId, std::string_view, bool) const override { unknown("another's variable"); }
            int getMemberLong(ESM::RefId, std::string_view, bool) const override { unknown("another's variable"); }
            float getMemberFloat(ESM::RefId, std::string_view, bool) const override { unknown("another's variable"); }
            void setMemberShort(ESM::RefId, std::string_view, int, bool) override {}
            void setMemberLong(ESM::RefId, std::string_view, int, bool) override {}
            void setMemberFloat(ESM::RefId, std::string_view, float, bool) override {}

        private:
            float local(char type, int index) const
            {
                step();
                const auto it = mLocals.find({ type, index });
                return it == mLocals.end() ? 0.f : it->second;
            }

            float global(std::string_view name) const
            {
                step();
                const auto it = mWritten.find(Misc::StringUtils::lowerCase(name));
                return it == mWritten.end() ? mFacts.mGlobal(name) : it->second;
            }

            // A write is seen by the rest of this run only.
            void set(std::string_view name, float value) { mWritten[Misc::StringUtils::lowerCase(name)] = value; }

            mutable int mSteps = 0;
            std::map<std::pair<char, int>, float> mLocals;
            std::map<std::string, float> mWritten;
        };

        DryContext& contextOf(Interpreter::Runtime& runtime)
        {
            return static_cast<DryContext&>(runtime.getContext());
        }

        class OpSetHidden final : public Interpreter::Opcode0
        {
            const bool mHidden;

        public:
            explicit OpSetHidden(bool hidden)
                : mHidden(hidden)
            {
            }
            void execute(Interpreter::Runtime& runtime) override { contextOf(runtime).mHidden = mHidden; }
        };

        class OpGetHidden final : public Interpreter::Opcode0
        {
            void execute(Interpreter::Runtime& runtime) override
            {
                contextOf(runtime).step();
                runtime.push(static_cast<Interpreter::Type_Integer>(contextOf(runtime).mHidden));
            }
        };

        class OpJournalIndex final : public Interpreter::Opcode0
        {
            void execute(Interpreter::Runtime& runtime) override
            {
                contextOf(runtime).step();
                const std::string_view quest = runtime.getStringLiteral(runtime[0].mInteger);
                runtime.pop();
                runtime.push(static_cast<Interpreter::Type_Integer>(contextOf(runtime).mFacts.mJournalIndex(quest)));
            }
        };

        /// Something that happens to another object, or only near the player: its arguments, and a 0 for a question.
        class OpNothing final : public Interpreter::Opcode0
        {
            const int mArguments;
            const bool mAnswers;

        public:
            OpNothing(int arguments, bool answers)
                : mArguments(arguments)
                , mAnswers(answers)
            {
            }
            void execute(Interpreter::Runtime& runtime) override
            {
                contextOf(runtime).step();
                for (int i = 0; i < mArguments; ++i)
                    runtime.pop();
                if (mAnswers)
                    runtime.push(static_cast<Interpreter::Type_Integer>(0));
            }
        };

        Interpreter::Interpreter& dryInterpreter()
        {
            static Interpreter::Interpreter interpreter;
            static const bool installed = [] {
                Interpreter::installOpcodes(interpreter);
                interpreter.installSegment5<OpSetHidden>(Compiler::Misc::opcodeEnable, false);
                interpreter.installSegment5<OpSetHidden>(Compiler::Misc::opcodeDisable, true);
                interpreter.installSegment5<OpGetHidden>(Compiler::Misc::opcodeGetDisabled);
                interpreter.installSegment5<OpJournalIndex>(Compiler::Dialogue::opcodeGetJournalIndex);
                interpreter.installSegment5<OpNothing>(Compiler::Misc::opcodeEnableExplicit, 1, false);
                interpreter.installSegment5<OpNothing>(Compiler::Misc::opcodeDisableExplicit, 1, false);
                interpreter.installSegment5<OpNothing>(Compiler::Misc::opcodeOnActivate, 0, true);
                interpreter.installSegment5<OpNothing>(Compiler::Misc::opcodeMenuMode, 0, true);
                interpreter.installSegment5<OpNothing>(Compiler::Cell::opcodeCellChanged, 0, true);
                interpreter.installSegment5<OpNothing>(Compiler::Sound::opcodeStopSound, 1, false);
                return true;
            }();
            static_cast<void>(installed);
            return interpreter;
        }
    }

    SelfState judgeSelfState(const Interpreter::Program& program, const SelfStateFacts& facts, std::string* why)
    {
        bool ends[2] = { false, true };
        try
        {
            for (bool& hidden : ends)
            {
                DryContext context(facts, hidden);
                dryInterpreter().run(program, context);
                hidden = context.mHidden;
            }
        }
        catch (const std::exception& e)
        {
            if (why != nullptr)
                *why = e.what();
            return SelfState::Unsettled;
        }
        if (ends[0] != ends[1])
            return SelfState::Unsettled;
        return ends[0] ? SelfState::Hidden : SelfState::Shown;
    }

    bool mayHideItself(std::string_view scriptText)
    {
        return Misc::StringUtils::lowerCase(scriptText).find("disable") != std::string::npos;
    }
}
