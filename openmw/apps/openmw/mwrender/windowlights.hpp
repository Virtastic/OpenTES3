// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWRENDER_WINDOWLIGHTS_H
#define OPENMW_MWRENDER_WINDOWLIGHTS_H

#include <map>
#include <mutex>
#include <optional>
#include <set>
#include <string>
#include <string_view>
#include <vector>

#include <osg/Group>
#include <osg/StateSet>
#include <osg/Vec3f>
#include <osg/ref_ptr>

#include <components/sceneutil/windowglow.hpp>

namespace VFS
{
    class Manager;
}

namespace MWRender
{
    /// OT3-1245 ([Shaders] web window light): the panes of lived-in houses are lit from inside after dark. The rules are
    /// SceneUtil::WindowGlow's, the textures and the names of the empty houses windows/windowglow.yaml's. Each window that is
    /// ever lit has a uniform of its own, windowGlow (objects.frag), set above its panes and shared by every copy of it, near
    /// and far. No light falls on anything else.
    class WindowLights
    {
    public:
        /// A window texture: light = mGlow * clamp(mFloor + mGain * brightness of the texture, 0, 1).
        struct Pane
        {
            std::string mTexture;
            float mGlow = 0.f; // 0: never lit, a ruin's
            float mFloor = 0.f;
            float mGain = 0.f;
            std::string mOnly; // only on models with this in their name
            // The asset pack's houses have glass, walls and roof in one picture: only what is painted with this part of it is glass.
            std::optional<SceneUtil::WindowGlow::Area> mArea;
        };

        /// Reads the list, once, on the main thread before any loading thread exists (as Resource::sharedMaterials).
        static void load(const VFS::Manager& vfs);

        /// Null while the look is off or its list is missing.
        static WindowLights* get();

        /// Is this texture, on this model, a pane that can be lit? Any thread.
        bool isPane(std::string_view texture, std::string_view model) const { return paneOf(texture, model) != nullptr; }

        /// Has this model a pane that can be lit? Remembered by the model's name.
        bool hasPanes(std::string_view model, osg::Node& node);

        /// Puts the lamp of the window at `position` above the panes of this copy of the model. Its nodes must be the copy's own;
        /// drawables and state sets may be shared, they are not touched. Any thread.
        void light(osg::Group& copy, std::string_view model, const osg::Vec3f& position,
            const std::vector<SceneUtil::WindowGlow::Door>& doors);

        /// Every frame: the lamps by the hour of the sky. Main thread.
        void update(double hour);

    private:
        struct Lamp
        {
            SceneUtil::WindowGlow::Lit mLit;
            const Pane* mPane = nullptr;
            osg::ref_ptr<osg::StateSet> mStateSet;
            osg::ref_ptr<osg::Uniform> mUniform;
            float mShown = -1.f;

            void show(double hour);
        };

        const Pane* paneOf(std::string_view texture, std::string_view model) const;

        std::vector<Pane> mPanes; // these three never change after load()
        std::set<std::string, std::less<>> mEmpty;
        std::set<std::string, std::less<>> mLate;

        // Held for a lookup only, never while a file is read: the main thread waits for it every frame.
        std::mutex mMutex;
        std::map<std::string, bool, std::less<>> mModels;
        std::map<std::string, Lamp> mLamps;
        double mHour = 12;

        friend class PaneVisitor;
    };
}

#endif
