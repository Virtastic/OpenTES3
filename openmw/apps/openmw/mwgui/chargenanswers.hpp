// Created by Virtastic (https://virtastic.app) for OpenTES3, 2026.
#ifndef MWGUI_CHARGENANSWERS_H
#define MWGUI_CHARGENANSWERS_H

#include <algorithm>
#include <array>
#include <charconv>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

// Finding 1213 (OT3-2365): the answers of a character creation, as the page keeps them over a reload.
// No engine types, so server/test/creationanswers1213.test.ts compiles it with the host compiler.
namespace MWGui
{
    inline constexpr char sAnswerSeparator = '\x1f';

    inline std::vector<std::string> splitAnswer(std::string_view kept)
    {
        std::vector<std::string> out;
        while (true)
        {
            const std::size_t at = kept.find(sAnswerSeparator);
            out.emplace_back(kept.substr(0, at));
            if (at == std::string_view::npos)
                return out;
            kept.remove_prefix(at + 1);
        }
    }

    /// A class the player made: numbers are the game's own attribute and skill indices.
    struct OwnClass
    {
        std::string mName, mDescription;
        int mSpecialization = 0;
        std::array<int, 2> mAttributes{};
        std::array<int, 5> mMajor{}, mMinor{};
    };

    inline std::string writeOwnClass(const OwnClass& value)
    {
        std::string out = "own";
        const auto text = [&](std::string part) {
            std::erase(part, sAnswerSeparator);
            out += sAnswerSeparator + part;
        };
        text(std::to_string(value.mSpecialization));
        for (const int v : value.mAttributes)
            text(std::to_string(v));
        for (const int v : value.mMajor)
            text(std::to_string(v));
        for (const int v : value.mMinor)
            text(std::to_string(v));
        text(value.mName);
        text(value.mDescription);
        return out;
    }

    /// False, and \a out untouched, for anything the class window could not have made itself.
    inline bool readOwnClass(std::string_view kept, OwnClass& out)
    {
        const std::vector<std::string> parts = splitAnswer(kept);
        if (parts.size() != 16 || parts[0] != "own")
            return false;
        std::array<int, 13> n{};
        for (std::size_t i = 0; i < n.size(); ++i)
        {
            const std::string& part = parts[i + 1];
            const auto [end, error] = std::from_chars(part.data(), part.data() + part.size(), n[i]);
            const int limit = i == 0 ? 3 : i < 3 ? 8 : 27; // specializations, attributes, skills
            if (error != std::errc() || end != part.data() + part.size() || n[i] < 0 || n[i] >= limit)
                return false;
        }
        std::array<int, 10> skills{};
        std::copy(n.begin() + 3, n.end(), skills.begin());
        std::sort(skills.begin(), skills.end());
        if (n[1] == n[2] || std::adjacent_find(skills.begin(), skills.end()) != skills.end())
            return false;
        OwnClass value;
        value.mSpecialization = n[0];
        value.mAttributes = { n[1], n[2] };
        std::copy(n.begin() + 3, n.begin() + 8, value.mMajor.begin());
        std::copy(n.begin() + 8, n.end(), value.mMinor.begin());
        value.mName = parts[14];
        value.mDescription = parts[15];
        out = std::move(value);
        return true;
    }
}

#endif
