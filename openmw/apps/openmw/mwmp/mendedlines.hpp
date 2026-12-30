// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_MENDEDLINES_H
#define OPENMW_MWMP_MENDEDLINES_H

// OT3-3483 (finding 2581): A LINE OF THE GAME THAT CANNOT BE READ AS IT STANDS.
//
// Velanda Omani asks for the forged land deed back and offers two answers. The first closes with an apostrophe where
// a quotation mark belongs, so the compiler drops the whole result and no answer appears. The result is put right in
// memory when the content is loaded: this one line, word for word, and nobody's files. A plugin that has mended or
// changed it is left alone. No other result or script of the three masters has an open quotation mark.
//
// Pure: compiled with the host c++ by server/test/velandadeed2581.test.ts.

#include <string_view>

namespace MWMP
{
    inline constexpr std::string_view sMendedTopic = "forged land deed";

    /** What the result script of line `info` under sMendedTopic should say; empty: it is right as it is. */
    inline std::string_view mendedResult(std::string_view info, std::string_view script)
    {
        if (info == "2535878202473527910" && script == "Choice \"Give her the land deed' 1 \"Keep the land deed\" 2")
            return "Choice \"Give her the land deed\" 1 \"Keep the land deed\" 2";
        return {};
    }
}

#endif
