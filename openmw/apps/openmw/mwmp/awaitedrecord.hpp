#ifndef GAME_MWMP_AWAITEDRECORD_H
#define GAME_MWMP_AWAITEDRECORD_H

#include <algorithm>
#include <chrono>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace MWMP
{
    // OT3-1063 finding 1412, sim peer only: A CELL WHOSE RECORD IS STILL ON ITS WAY.
    //
    // The peer loads a cell as the game files have it. What the world remembers of it (who is hidden,
    // what is locked, what each script remembers) comes from the server a moment later. Until then the
    // cell's scripts wait, as a client's do at login (restoregate.lua): run at once they began at zero,
    // and what they did was filed over what the world remembered.
    //
    // The peer's Lua takes the names of the cells loaded, asks for each record, and says when one is
    // applied. No record is worth a world that stands still: a cell asked for waits sAskedLimit at
    // most, one never asked for sUnaskedLimit.
    template <class Cell, class Clock = std::chrono::steady_clock>
    class AwaitedRecords
    {
    public:
        using Time = typename Clock::time_point;
        static constexpr std::chrono::seconds sAskedLimit{ 10 };
        static constexpr std::chrono::seconds sUnaskedLimit{ 60 };

        void loaded(const Cell& cell, std::string key, Time now)
        {
            gone(cell);
            mCells.push_back({ cell, std::move(key), now + sUnaskedLimit, false });
        }

        void gone(const Cell& cell)
        {
            std::erase_if(mCells, [&](const Entry& e) { return e.mCell == cell; });
        }

        /// The cells loaded since the last call: their records are asked for now.
        std::vector<std::string> take(Time now)
        {
            std::vector<std::string> out;
            for (Entry& e : mCells)
            {
                if (e.mAsked)
                    continue;
                e.mAsked = true;
                e.mUntil = std::min(e.mUntil, now + sAskedLimit);
                out.push_back(e.mKey);
            }
            return out;
        }

        /// The record of `key` is applied. One that came before the cell was loaded says nothing here.
        void arrived(std::string_view key)
        {
            std::erase_if(mCells, [&](const Entry& e) { return e.mKey == key; });
        }

        bool waits(const Cell& cell, Time now)
        {
            if (mCells.empty())
                return false;
            const auto it = std::find_if(mCells.begin(), mCells.end(), [&](const Entry& e) { return e.mCell == cell; });
            if (it == mCells.end())
                return false;
            if (now < it->mUntil)
                return true;
            mCells.erase(it);
            return false;
        }

    private:
        struct Entry
        {
            Cell mCell;
            std::string mKey;
            Time mUntil;
            bool mAsked;
        };
        std::vector<Entry> mCells;
    };
}

#endif
