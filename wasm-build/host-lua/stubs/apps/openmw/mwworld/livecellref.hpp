// OT3-2211, for objectcache_test.cpp: an object with its number, which leaves the registry when it goes.
#pragma once
#include <stdexcept>
#include <string>
#include <string_view>

#include <components/esm3/cellref.hpp>

namespace MWWorld
{
    class Class;
    class RefData;
    class WorldModel;

    class CellRef
    {
    public:
        CellRef() = default;
        explicit CellRef(const ESM::CellRef& ref)
            : mRefNum(ref.mRefNum)
        {
        }
        ESM::RefNum getRefNum() const { return mRefNum; }
        void setRefNum(ESM::RefNum v) { mRefNum = v; }
        ESM::RefNum getOrAssignRefNum(ESM::RefNum& last)
        {
            if (!mRefNum.isSet())
            {
                ++last.mIndex;
                mRefNum = last;
            }
            return mRefNum;
        }
        struct RefId
        {
            std::string toDebugString() const { return "thing"; }
        };
        RefId getRefId() const { return {}; }

    private:
        ESM::RefNum mRefNum;
    };

    struct LiveCellRefBase
    {
        CellRef mRef;
        WorldModel* mWorldModel = nullptr;

        LiveCellRefBase() = default;
        LiveCellRefBase(const LiveCellRefBase&) = delete;
        ~LiveCellRefBase();
        unsigned int getType() const { return 0; }
        std::string_view getTypeDescription() const { return "thing"; }
        bool isDeleted() const { return false; }
        template <class T>
        static T* dynamicCast(LiveCellRefBase*);
    };
}
