// OT3-2211, for objectcache_test.cpp: the world model as far as object handles ask it, around the engine's own registry.
#pragma once
#include "ptrregistry.hpp"

namespace MWWorld
{
    class WorldModel
    {
    public:
        Ptr getPtr(ESM::RefNum refNum) const { return mPtrRegistry.getOrEmpty(refNum); }
        std::size_t getPtrRegistryRevision() const { return mPtrRegistry.getRevision(); }
        void registerPtr(const Ptr& ptr)
        {
            mPtrRegistry.insert(ptr);
            ptr.mRef->mWorldModel = this;
        }
        void deregisterLiveCellRef(LiveCellRefBase& ref) noexcept
        {
            mPtrRegistry.remove(ref);
            ref.mWorldModel = nullptr;
        }

    private:
        PtrRegistry mPtrRegistry;
    };

    inline LiveCellRefBase::~LiveCellRefBase()
    {
        if (mWorldModel)
            mWorldModel->deregisterLiveCellRef(*this);
    }
}
