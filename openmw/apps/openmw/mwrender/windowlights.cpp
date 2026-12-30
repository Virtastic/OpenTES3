// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#include "windowlights.hpp"

#include <algorithm>
#include <cstddef>
#include <iterator>
#include <memory>
#include <optional>

#include <osg/Array>
#include <osg/Drawable>
#include <osg/Geometry>
#include <osg/Image>
#include <osg/NodeVisitor>
#include <osg/PrimitiveSet>
#include <osg/Texture>
#include <osg/TriangleIndexFunctor>
#include <osg/Uniform>

#include <yaml-cpp/yaml.h>

#include <components/debug/debuglog.hpp>
#include <components/vfs/manager.hpp>
#include <components/vfs/pathutil.hpp>

namespace MWRender
{
    namespace Glow = SceneUtil::WindowGlow;

    namespace
    {
        std::unique_ptr<WindowLights> sWindowLights;
        constexpr VFS::Path::NormalizedView sList("windows/windowglow.yaml");

        /// "Textures\\Tx_Glass_Amber_02.dds" -> "tx_glass_amber_02"
        std::string bareName(std::string_view path)
        {
            path.remove_prefix(path.find_last_of("/\\") + 1); // npos + 1 is 0
            return Glow::lower(path.substr(0, path.rfind('.')));
        }

        struct Triangles
        {
            std::vector<unsigned int> mCorners;

            void operator()(unsigned int a, unsigned int b, unsigned int c)
            {
                if (a != b && b != c && a != c)
                    mCorners.insert(mCorners.end(), { a, b, c });
            }
        };

        /// The shape's triangles, by whether they are painted with the area of its picture. No glass: not a pane.
        struct Split
        {
            std::vector<unsigned int> mGlass, mRest;

            Split(const osg::Drawable& drawable, const Glow::Area& area)
            {
                const osg::Geometry* const shape = drawable.asGeometry();
                const auto* const at
                    = shape != nullptr ? dynamic_cast<const osg::Vec2Array*>(shape->getTexCoordArray(0)) : nullptr;
                if (at == nullptr)
                    return;
                osg::TriangleIndexFunctor<Triangles> all;
                shape->accept(all);
                for (std::size_t i = 0; i + 2 < all.mCorners.size(); i += 3)
                {
                    const auto first = all.mCorners.begin() + static_cast<std::ptrdiff_t>(i);
                    const bool glass = std::all_of(first, first + 3, [&](unsigned int corner) {
                        return corner < at->size() && area.holds((*at)[corner].x(), (*at)[corner].y());
                    });
                    std::vector<unsigned int>& to = glass ? mGlass : mRest;
                    to.insert(to.end(), first, first + 3);
                }
            }
        };

        /// The same shape with these triangles only. Its arrays stay shared: whoever changes one copies it first (optimizer.cpp).
        osg::ref_ptr<osg::Geometry> with(const osg::Geometry& shape, const std::vector<unsigned int>& corners)
        {
            osg::ref_ptr<osg::Geometry> out = new osg::Geometry(shape, osg::CopyOp::SHALLOW_COPY);
            out->removePrimitiveSet(0, out->getNumPrimitiveSets());
            // As nifloader.cpp has them; the merger joins what is of one kind.
            if (shape.getVertexArray() != nullptr && shape.getVertexArray()->getNumElements() > 0xffff)
                out->addPrimitiveSet(new osg::DrawElementsUInt(osg::PrimitiveSet::TRIANGLES, corners.begin(), corners.end()));
            else
                out->addPrimitiveSet(
                    new osg::DrawElementsUShort(osg::PrimitiveSet::TRIANGLES, corners.begin(), corners.end()));
            out->dirtyBound();
            return out;
        }
    }

    /// The panes below a node: each drawable whose own or inherited base texture is a window's, with the group it hangs in.
    class PaneVisitor : public osg::NodeVisitor
    {
    public:
        struct Found
        {
            osg::ref_ptr<osg::Group> mParent;
            osg::ref_ptr<osg::Node> mShape;
            const WindowLights::Pane* mPane;
        };

        PaneVisitor(const WindowLights& lights, std::string_view model)
            : osg::NodeVisitor(TRAVERSE_ALL_CHILDREN)
            , mLights(lights)
            , mModel(model)
        {
            setNodeMaskOverride(~0u);
        }

        void apply(osg::Node& node) override
        {
            const osg::Texture* const above = mTexture;
            take(node);
            traverse(node);
            mTexture = above;
        }

        void apply(osg::Drawable& shape) override
        {
            const osg::Texture* const above = mTexture;
            take(shape);
            const osg::NodePath& path = getNodePath();
            osg::Group* const parent = path.size() > 1 ? path[path.size() - 2]->asGroup() : nullptr;
            if (mTexture != nullptr && mTexture->getImage(0) != nullptr)
                if (const WindowLights::Pane* pane = mLights.paneOf(mTexture->getImage(0)->getFileName(), mModel))
                    if (!pane->mArea || !Split(shape, *pane->mArea).mGlass.empty())
                        mFound.push_back({ parent, &shape, pane });
            mTexture = above;
        }

        std::vector<Found> mFound;

    private:
        void take(const osg::Node& node)
        {
            if (const osg::StateSet* const state = node.getStateSet())
                if (const auto* texture
                    = dynamic_cast<const osg::Texture*>(state->getTextureAttribute(0, osg::StateAttribute::TEXTURE)))
                    mTexture = texture;
        }

        const WindowLights& mLights;
        std::string_view mModel;
        const osg::Texture* mTexture = nullptr; // a NIF's base texture is its first
    };

    void WindowLights::load(const VFS::Manager& vfs)
    {
        if (!vfs.exists(sList))
        {
            Log(Debug::Warning) << "No " << sList.value() << ": windows stay dark at night";
            return;
        }
        try
        {
            Files::IStreamPtr stream = vfs.get(sList);
            const YAML::Node root
                = YAML::Load(std::string((std::istreambuf_iterator<char>(*stream)), std::istreambuf_iterator<char>()));
            auto lights = std::make_unique<WindowLights>();
            for (const YAML::Node& entry : root["panes"])
            {
                Pane pane;
                pane.mTexture = Glow::lower(entry["texture"].as<std::string>());
                pane.mGlow = entry["glow"].as<float>(0.f);
                pane.mFloor = entry["floor"].as<float>(0.f);
                pane.mGain = entry["gain"].as<float>(0.f);
                pane.mOnly = Glow::lower(entry["only"].as<std::string>(std::string()));
                if (const YAML::Node area = entry["area"])
                    pane.mArea = Glow::Area{ area[0].as<float>(), area[1].as<float>(), area[2].as<float>(), area[3].as<float>() };
                lights->mPanes.push_back(std::move(pane));
            }
            for (const YAML::Node& house : root["empty"])
                lights->mEmpty.insert(house.as<std::string>());
            for (const YAML::Node& house : root["late"])
                lights->mLate.insert(house.as<std::string>());
            sWindowLights = std::move(lights);
        }
        catch (const std::exception& e)
        {
            Log(Debug::Error) << sList.value() << " ignored, windows stay dark at night: " << e.what();
        }
    }

    WindowLights* WindowLights::get()
    {
        return sWindowLights.get();
    }

    const WindowLights::Pane* WindowLights::paneOf(std::string_view texture, std::string_view model) const
    {
        const std::string name = bareName(texture);
        for (const Pane& pane : mPanes)
            if (pane.mGlow > 0.f && pane.mTexture == name && model.find(pane.mOnly) != std::string_view::npos)
                return &pane;
        return nullptr;
    }

    bool WindowLights::hasPanes(std::string_view model, osg::Node& node)
    {
        {
            const std::lock_guard<std::mutex> lock(mMutex);
            if (const auto known = mModels.find(model); known != mModels.end())
                return known->second;
        }
        PaneVisitor visitor(*this, model);
        node.accept(visitor);
        const std::lock_guard<std::mutex> lock(mMutex);
        return mModels.emplace(model, !visitor.mFound.empty()).first->second;
    }

    void WindowLights::Lamp::show(double hour)
    {
        const float light = mPane->mGlow * Glow::litAt(mLit, hour);
        if (light == mShown)
            return; // the uniform's count stays, and what is drawn of it is kept
        mShown = light;
        mUniform->set(osg::Vec3f(light, mPane->mFloor, mPane->mGain));
    }

    void WindowLights::light(osg::Group& copy, std::string_view model, const osg::Vec3f& position,
        const std::vector<Glow::Door>& doors)
    {
        const Glow::Door* const door = Glow::nearestDoor(doors, position.x(), position.y(), position.z());
        if (door == nullptr)
            return;
        const std::string house = Glow::houseOf(door->mTo);
        if (mEmpty.contains(house))
            return;
        const std::string key = Glow::keyOf(position.x(), position.y(), position.z());
        const std::optional<Glow::Lit> lit
            = Glow::hours(house, key, Glow::farFrom(*door, position.x(), position.y(), position.z()),
                Glow::openLate(house) || mLate.contains(house));
        if (!lit)
            return;

        PaneVisitor visitor(*this, model);
        copy.accept(visitor);
        for (const PaneVisitor::Found& found : visitor.mFound)
        {
            if (found.mParent == nullptr)
                continue;
            osg::ref_ptr<osg::StateSet> state;
            {
                const std::lock_guard<std::mutex> lock(mMutex);
                Lamp& lamp = mLamps[house + '|' + key + '|' + found.mPane->mTexture];
                if (lamp.mStateSet == nullptr)
                {
                    lamp.mLit = *lit;
                    lamp.mPane = found.mPane;
                    lamp.mUniform = new osg::Uniform("windowGlow", osg::Vec3f());
                    lamp.mUniform->setDataVariance(osg::Object::DYNAMIC);
                    lamp.mStateSet = new osg::StateSet;
                    lamp.mStateSet->addUniform(lamp.mUniform);
                    lamp.show(mHour);
                }
                state = lamp.mStateSet; // taken under the lock: update() forgets a lamp nobody else holds
            }
            osg::ref_ptr<osg::Group> lampGroup = new osg::Group;
            lampGroup->setStateSet(state);
            if (found.mPane->mArea)
            {
                const Split split(*found.mShape->asDrawable(), *found.mPane->mArea);
                const osg::Geometry& shape = *found.mShape->asGeometry();
                lampGroup->addChild(with(shape, split.mGlass));
                if (!split.mRest.empty())
                    found.mParent->addChild(with(shape, split.mRest));
            }
            else
                lampGroup->addChild(found.mShape);
            found.mParent->replaceChild(found.mShape, lampGroup);
        }
    }

    void WindowLights::update(double hour)
    {
        const std::lock_guard<std::mutex> lock(mMutex);
        mHour = hour;
        for (auto it = mLamps.begin(); it != mLamps.end();)
        {
            if (it->second.mStateSet->referenceCount() == 1)
                it = mLamps.erase(it);
            else
                (it++)->second.show(hour);
        }
    }
}
