// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_SPEAKERDEFINES_H
#define OPENMW_MWMP_SPEAKERDEFINES_H

// OT3-1088: THE SPEAKER'S WORDS IN A TOPIC ENTRY REPLAYED AT LOGIN, pure (no engine headers), so
// the host compiler tests it (server/test/speakerdefines.test.ts).
//
// In single player a Topics-tab entry is written while the speaker stands there: "%Name",
// "%Race", "%Class", "%Faction", "%Rank" and "%NextPCRank" are filled from that NPC
// (Interpreter::fixDefinesDialog with the actor's InterpreterContext) and the text is saved as
// written. Here the server keeps only (topic, info, speaker's name) and the client rebuilds the
// entry at every login (Journal::addTopicEntry, OT3-505) with no actor: every such escape threw
// "no implicit reference" (live 2026-12-01: six errors per login, one per entry) and stayed in
// the text as written. OT3-505 put the stored name back for %Name afterwards; the 105 topic
// responses of the masters that name the speaker's faction, rank, class or race ("I'm %Rank rank
// in %Faction", "I am %name, %class and a member of the Mages Guild", the Legion's "You are now a
// %NextPCRank") still read "%Faction" in a relogged player's journal.
//
// fillSpeakerDefines fills those six from facts the caller takes from the speaker's NPC record
// (and the player's rank in the speaker's faction for %NextPCRank), case-insensitively, before
// the engine's own pass fills the player's and the globals'. A fact left empty leaves its escape
// for that pass, as before. %PC... escapes are never touched: after the '%' they start with "pc"
// (%PCName, %PCRank), except %PCNextRank, which the engine reads from the speaker as well.
#include <cctype>
#include <cstddef>
#include <string>
#include <string_view>
#include <utility>

namespace MWMP
{
    struct SpeakerFacts
    {
        std::string name;
        std::string race;
        std::string cls;
        std::string faction;
        std::string rank;
        std::string nextPcRank;
    };

    inline std::string fillSpeakerDefines(std::string_view text, const SpeakerFacts& facts)
    {
        // Longest first: %nextpcrank before %rank would not matter (different letters after
        // '%'), but %pcnextrank must be tried before anything %pc... is skipped.
        const std::pair<std::string_view, const std::string*> tokens[] = {
            { "nextpcrank", &facts.nextPcRank },
            { "pcnextrank", &facts.nextPcRank },
            { "faction", &facts.faction },
            { "class", &facts.cls },
            { "race", &facts.race },
            { "rank", &facts.rank },
            { "name", &facts.name },
        };
        const auto startsWithCi = [](std::string_view s, std::size_t at, std::string_view word) {
            if (s.size() - at < word.size())
                return false;
            for (std::size_t k = 0; k < word.size(); ++k)
                if (std::tolower(static_cast<unsigned char>(s[at + k])) != word[k])
                    return false;
            return true;
        };
        std::string out;
        out.reserve(text.size());
        for (std::size_t i = 0; i < text.size();)
        {
            if (text[i] == '%')
            {
                bool done = false;
                for (const auto& [word, value] : tokens)
                {
                    if (!value->empty() && startsWithCi(text, i + 1, word))
                    {
                        out += *value;
                        i += 1 + word.size();
                        done = true;
                        break;
                    }
                }
                if (done)
                    continue;
            }
            out += text[i];
            ++i;
        }
        return out;
    }
}

#endif
