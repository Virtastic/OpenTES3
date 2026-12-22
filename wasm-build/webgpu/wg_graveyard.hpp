// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OMW_WEBGPU_WG_GRAVEYARD_HPP
#define OMW_WEBGPU_WG_GRAVEYARD_HPP

// WHEN A GPU OBJECT'S MEMORY MAY GO (finding 1041), pure (no webgpu.h), so the host compiler tests it
// (test/graveyard_test.cpp).
//
// Releasing a WebGPU handle drops only our reference: the browser frees the memory when its garbage
// collector next finds the object, and the collector does not count GPU memory, so that may be never.
// Destroying it frees the memory now. But a command recorded this frame may still name the object, and
// a submit that names a destroyed one is refused whole: the frame is lost. So while a frame is open the
// object waits here until its commands are on the queue.
#include <cstddef>
#include <vector>

namespace omw::wg
{
    template <class Handle, class Destroy>
    class Graveyard
    {
    public:
        void drop(Handle h, bool frameOpen)
        {
            if (!h)
                return;
            if (frameOpen)
                mWaiting.push_back(h);
            else
                Destroy()(h);
        }

        /// The frame's commands are on the queue.
        void submitted()
        {
            for (Handle h : mWaiting)
                Destroy()(h);
            mWaiting.clear();
        }

        std::size_t waiting() const { return mWaiting.size(); }

    private:
        std::vector<Handle> mWaiting;
    };
}

#endif
