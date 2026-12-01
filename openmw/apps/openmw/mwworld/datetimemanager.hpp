#ifndef GAME_MWWORLD_DATETIMEMANAGER_H
#define GAME_MWWORLD_DATETIMEMANAGER_H

#include <set>
#include <string_view>

#include "globalvariablename.hpp"

namespace ESM
{
    struct EpochTimeStamp;
}

namespace MWWorld
{
    class Globals;
    class TimeStamp;
    class World;

    class DateTimeManager
    {
    public:
        // Game time.
        // Note that game time generally goes faster than the simulation time.
        std::string_view getMonthName(int month = -1) const; // -1: current month
        TimeStamp getTimeStamp() const;

        // OT3-1096: THE SKY RUNS BEHIND THE CHARACTER'S CLOCK. In the shared world a Rest or a Wait
        // moves only the resting character's clock (the globals GameHour, Day, Month, Year and
        // DaysPassed every script and dialogue filter reads, and the TimeStamp above), while the
        // sun, the moons, the sky colours and the torches stay on the world's clock, which is the
        // one every other player sees and the sim peer burns a vampire by. The lag is how many
        // hours the drawn sky is behind the clock (>= 0; 0 = they agree, single player and the
        // peer). Set by the mp Lua (scripts/mp/world.lua, mp.setSkyLagHours) from the server's
        // TimeOffset {clock, sky}.
        TimeStamp getSkyTimeStamp() const;
        double getSkyLagHours() const { return mSkyLagHours; }
        void setSkyLagHours(double hours);
        ESM::EpochTimeStamp getEpochTimeStamp() const;
        double getGameTime() const { return (static_cast<double>(mDaysPassed) * 24 + mGameHour) * 3600.0; }
        float getGameTimeScale() const { return mGameTimeScale; }
        void setGameTimeScale(float scale); // game time to simulation time ratio

        // Rendering simulation time (summary simulation time of rendering frames since application start).
        double getRenderingSimulationTime() const { return mRenderingSimulationTime; }
        void setRenderingSimulationTime(double t) { mRenderingSimulationTime = t; }

        // World simulation time (the number of seconds passed from the beginning of the game).
        double getSimulationTime() const { return mSimulationTime; }
        void setSimulationTime(double t) { mSimulationTime = t; }
        float getSimulationTimeScale() const { return mSimulationTimeScale; }
        void setSimulationTimeScale(float scale); // simulation time to real time ratio

        // Whether the game is paused in the current frame.
        bool isPaused() const { return mPaused; }

        // Pauses the game starting from the next frame until `unpause` is called with the same tag.
        void pause(std::string_view tag) { mPausedTags.emplace(tag); }
        void unpause(std::string_view tag);
        const std::set<std::string, std::less<>>& getPausedTags() const { return mPausedTags; }

        // Updates mPaused; should be called once a frame.
        void updateIsPaused();

    private:
        friend class World;
        void setup(Globals& globalVariables);
        void updateGlobalInt(GlobalVariableName name, int value);
        void updateGlobalFloat(GlobalVariableName name, float value);
        void advanceTime(double hours, Globals& globalVariables);

        void setHour(double hour);
        void setDay(int day);
        void setMonth(int month);

        int mDaysPassed = 0;
        int mDay = 0;
        int mMonth = 0;
        int mYear = 0;
        float mGameHour = 0.f;
        float mGameTimeScale = 0.f;
        float mSimulationTimeScale = 1.0;
        double mRenderingSimulationTime = 0.0;
        double mSimulationTime = 0.0;
        double mSkyLagHours = 0.0; // OT3-1096
        bool mPaused = false;
        std::set<std::string, std::less<>> mPausedTags;
    };
}

#endif
