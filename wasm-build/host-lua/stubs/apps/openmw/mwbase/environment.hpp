// OT3-2211, for objectcache_test.cpp.
#pragma once

namespace MWWorld
{
    class WorldModel;
}

namespace MWBase
{
    class Environment
    {
    public:
        static Environment& get()
        {
            static Environment sEnvironment;
            return sEnvironment;
        }
        void setWorldModel(MWWorld::WorldModel& v) { mWorldModel = &v; }
        MWWorld::WorldModel* getWorldModel() const { return mWorldModel; }

    private:
        MWWorld::WorldModel* mWorldModel = nullptr;
    };
}
