// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1291: host test of the REAL WeatherManager::updateWeatherTime (server/test/weatherexpiry1291.test.ts
// cuts it out of mwworld/weather.cpp and the rolled set out of mwmp/puppets.cpp) over the few types it touches.
#include <algorithm>
#include <iostream>
#include <map>
#include <string>
#include <vector>

namespace ESM { using RefId = std::string; }
constexpr int invalidWeatherID = -1;
struct RegionWeather
{
    int weather = invalidWeatherID;
    void setWeather(int id) { weather = id; }
};

static bool sClient = false;
namespace MWMP
{
    bool isClient() { return sClient; }
#include "rolled.inc"
}

struct WeatherManager
{
    float mWeatherUpdateTime = 20, mTimePassed = 0, mHoursBetweenWeatherChanges = 20;
    std::map<ESM::RefId, RegionWeather> mRegions;
    std::map<ESM::RefId, int> mToldWeather;
    bool updateWeatherTime();
};
#include "expiry.inc"

static int failures = 0;
static void check(const char* what, bool ok)
{
    std::cout << (ok ? "ok   " : "FAIL ") << what << '\n';
    failures += ok ? 0 : 1;
}

static WeatherManager sky()
{
    WeatherManager m;
    m.mRegions = { { "bitter coast", { 4 } }, { "ascadian isles", { 1 } }, { "sheogorad", { 2 } } };
    m.mToldWeather = { { "bitter coast", 4 }, { "ascadian isles", 1 } };
    m.mTimePassed = 24; // a day's rest
    return m;
}

int main()
{
    {
        sClient = true;
        MWMP::setRolledRegions({});
        WeatherManager m = sky();
        m.updateWeatherTime();
        check("a rest keeps the weather the world gave the region", m.mRegions["bitter coast"].weather == 4 && m.mRegions["ascadian isles"].weather == 1);
        check("a region nobody told us about still rolls here", m.mRegions["sheogorad"].weather == invalidWeatherID);
        check("the next change is counted from now", m.mWeatherUpdateTime == 16 && m.mTimePassed == 0);
        check("nothing expires before its time", !m.updateWeatherTime());
    }
    {
        sClient = true;
        MWMP::setRolledRegions({ "bitter coast" }); // we hold it, or our character's own ModRegion does
        WeatherManager m = sky();
        check("the holder's region expires", m.updateWeatherTime() && m.mRegions["bitter coast"].weather == invalidWeatherID);
        check("and the other one does not", m.mRegions["ascadian isles"].weather == 1);
    }
    {
        sClient = false; // single player and the simulator: the original's rule
        MWMP::setRolledRegions({});
        WeatherManager m = sky();
        m.updateWeatherTime();
        check("without a server every region expires, a script's ChangeWeather too",
            std::all_of(m.mRegions.begin(), m.mRegions.end(), [](const auto& r) { return r.second.weather == invalidWeatherID; }));
    }
    std::cout << failures << " failure(s)\n";
    return failures ? 1 : 0;
}
