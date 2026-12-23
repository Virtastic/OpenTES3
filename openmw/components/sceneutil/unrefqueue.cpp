#include "unrefqueue.hpp"

#include <components/sceneutil/workqueue.hpp>

namespace SceneUtil
{
    namespace
    {
        struct ClearVector final : SceneUtil::WorkItem
        {
            std::vector<osg::ref_ptr<osg::Referenced>> mObjects;

            explicit ClearVector(std::vector<osg::ref_ptr<osg::Referenced>>&& objects)
                : mObjects(std::move(objects))
            {
            }

            void doWork() override { mObjects.clear(); }
        };
    }

    SlowRelease<osg::ref_ptr<osg::Referenced>>& leftBehind()
    {
        // Never destroyed: the caches of other statics may still come here at the end.
        static auto* const held = new SlowRelease<osg::ref_ptr<osg::Referenced>>;
        return *held;
    }

    void UnrefQueue::flush([[maybe_unused]] SceneUtil::WorkQueue& workQueue)
    {
        if (mObjects.empty())
            return;

#ifdef __EMSCRIPTEN__
        // Finding 1660: the work queue runs on the caller here (workqueue.cpp), so the item below deleted everything
        // that had stood in the cells left behind inside this frame.
        leftBehind().add(std::move(mObjects));
        return;
#endif

        // Move only objects to keep allocated storage in mObjects
        workQueue.addWorkItem(new ClearVector(std::vector<osg::ref_ptr<osg::Referenced>>(
            std::move_iterator(mObjects.begin()), std::move_iterator(mObjects.end()))));
        mObjects.clear();
    }
}
