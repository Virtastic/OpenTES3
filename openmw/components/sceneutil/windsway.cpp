// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#include "windsway.hpp"

#include <algorithm>
#include <limits>
#include <map>

#include <osg/Array>
#include <osg/Geometry>
#include <osg/NodeVisitor>
#include <osg/Transform>

#include "windswayrules.hpp"

namespace SceneUtil
{
    namespace
    {
        class CollectShapes : public osg::NodeVisitor
        {
        public:
            CollectShapes()
                : osg::NodeVisitor(TRAVERSE_ALL_CHILDREN)
            {
            }

            void apply(osg::Geometry& geometry) override
            {
                const auto* vertices = dynamic_cast<const osg::Vec3Array*>(geometry.getVertexArray());
                const auto* uvs = dynamic_cast<const osg::Vec2Array*>(geometry.getTexCoordArray(0));
                if (vertices == nullptr || uvs == nullptr || uvs->size() != vertices->size() || vertices->empty())
                    return;
                const osg::Matrix toModel = osg::computeLocalToWorld(getNodePath());
                if (!mShapes.emplace(&geometry, toModel).second)
                    return; // the same shape under two parents: one weight, from the first
                for (const osg::Vec3f& v : *vertices)
                {
                    const float z = static_cast<float>((osg::Vec3d(v) * toModel).z());
                    mFoot = std::min(mFoot, z);
                    mTop = std::max(mTop, z);
                }
            }

            std::map<osg::Geometry*, osg::Matrix> mShapes;
            float mFoot = std::numeric_limits<float>::max();
            float mTop = std::numeric_limits<float>::lowest();
        };
    }

    bool addWindSway(osg::Node& model, std::string_view path)
    {
        if (WindSway::amplitude(path, 1.f) <= 0.f)
            return false;
        CollectShapes shapes;
        model.accept(shapes);
        const float height = shapes.mTop - shapes.mFoot;
        const float amplitude = WindSway::amplitude(path, height);
        if (shapes.mShapes.empty() || amplitude <= 0.f)
            return false;
        for (const auto& [geometry, toModel] : shapes.mShapes)
        {
            const auto& vertices = static_cast<const osg::Vec3Array&>(*geometry->getVertexArray());
            const auto& uvs = static_cast<const osg::Vec2Array&>(*geometry->getTexCoordArray(0));
            osg::ref_ptr<osg::Vec3Array> swaying = new osg::Vec3Array(static_cast<unsigned>(uvs.size()));
            for (std::size_t i = 0; i < uvs.size(); ++i)
            {
                const float z = static_cast<float>((osg::Vec3d(vertices[i]) * toModel).z());
                (*swaying)[i]
                    = osg::Vec3f(uvs[i].x(), uvs[i].y(), amplitude * WindSway::weight(z - shapes.mFoot, height));
            }
            geometry->setTexCoordArray(0, swaying, osg::Array::BIND_PER_VERTEX);
        }
        return true;
    }
}
