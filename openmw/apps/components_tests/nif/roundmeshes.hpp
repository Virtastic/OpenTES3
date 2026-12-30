#ifndef OPENMW_COMPONENTS_TESTS_NIF_ROUNDMESHES_H
#define OPENMW_COMPONENTS_TESTS_NIF_ROUNDMESHES_H

// Shapes and a file for testsmoothnormals.cpp (OT3-1123) and testroundshape.cpp (OT3-2501).
#include <components/nif/data.hpp>
#include <components/nif/niffile.hpp>
#include <components/nif/node.hpp>

#include <gtest/gtest.h>

#include <cmath>
#include <memory>
#include <vector>

#include "node.hpp"

namespace Nif::RoundTest
{
    struct Mesh
    {
        std::vector<osg::Vec3f> mVertices, mNormals;
        std::vector<osg::Vec2f> mUv;
        std::vector<unsigned short> mTriangles;

        void quad(unsigned short a, unsigned short b, unsigned short c, unsigned short d)
        {
            mTriangles.insert(mTriangles.end(), { a, b, c, a, c, d });
        }
    };

    inline osg::Vec3f onCircle(double angle, float radius, float z)
    {
        return { static_cast<float>(radius * std::cos(angle)), static_cast<float>(radius * std::sin(angle)), z };
    }

    /// A closed drum: `sides` sides, a UV seam (its first column twice), a crease at both rims.
    /// `smooth`: one normal along each upright; else a normal per side.
    inline Mesh drum(int sides, float radius, float height, bool smooth = true, bool caps = true, bool uvPerSide = false)
    {
        Mesh m;
        const double step = 2 * std::acos(-1.0) / sides;
        const auto add = [&](const osg::Vec3f& v, const osg::Vec3f& n, float s, float t) {
            m.mVertices.push_back(v);
            m.mNormals.push_back(n);
            m.mUv.push_back({ s, t });
        };
        for (int i = 0; i < sides; ++i)
        {
            const auto base = static_cast<unsigned short>(m.mVertices.size());
            for (int end = 0; end < 2; ++end)
            {
                const double angle = ((i + end) % sides) * step;
                const osg::Vec3f n = onCircle(smooth ? angle : (i + 0.5) * step, 1, 0);
                const float s = uvPerSide ? static_cast<float>(end) : static_cast<float>(i + end) / sides;
                add(onCircle(angle, radius, 0), n, s, 0);
                add(onCircle(angle, radius, height), n, s, 1);
            }
            m.quad(base, static_cast<unsigned short>(base + 2), static_cast<unsigned short>(base + 3),
                static_cast<unsigned short>(base + 1));
        }
        for (int top = 0; caps && top < 2; ++top)
        {
            const auto base = static_cast<unsigned short>(m.mVertices.size());
            for (int i = 0; i < sides; ++i)
                add(onCircle(i * step, radius, top ? height : 0), { 0, 0, top ? 1.f : -1.f }, 0, 0);
            for (int i = 1; i + 1 < sides; ++i)
            {
                const auto b = static_cast<unsigned short>(base + i), c = static_cast<unsigned short>(base + i + 1);
                m.mTriangles.insert(m.mTriangles.end(), { base, top ? b : c, top ? c : b });
            }
        }
        return m;
    }

    inline Mesh box(float x, float y, float z, bool softNormals)
    {
        Mesh m;
        for (int i = 0; i < 8; ++i)
        {
            m.mVertices.push_back({ i & 1 ? x : -x, i & 2 ? y : -y, i & 4 ? z : -z });
            m.mNormals.push_back(m.mVertices.back());
            m.mNormals.back() = osg::Vec3f(i & 1 ? 1.f : -1.f, i & 2 ? 1.f : -1.f, i & 4 ? 1.f : -1.f);
            m.mNormals.back().normalize();
            m.mUv.push_back({ 0, 0 });
        }
        m.quad(0, 2, 3, 1);
        m.quad(4, 5, 7, 6);
        m.quad(0, 1, 5, 4);
        m.quad(2, 6, 7, 3);
        m.quad(0, 4, 6, 2);
        m.quad(1, 3, 7, 5);
        if (softNormals)
            return m;
        Mesh hard;
        for (std::size_t i = 0; i < m.mTriangles.size(); i += 3)
        {
            const osg::Vec3f a = m.mVertices[m.mTriangles[i]], b = m.mVertices[m.mTriangles[i + 1]],
                             c = m.mVertices[m.mTriangles[i + 2]];
            osg::Vec3f n = (b - a) ^ (c - a);
            n.normalize();
            for (const osg::Vec3f& v : { a, b, c })
            {
                hard.mTriangles.push_back(static_cast<unsigned short>(hard.mVertices.size()));
                hard.mVertices.push_back(v);
                hard.mNormals.push_back(n);
                hard.mUv.push_back({ 0, 0 });
            }
        }
        return hard;
    }

    /// A post of four wide sides with narrow 45 degree chamfers between, shaded softly all round.
    inline Mesh chamferedPost(float half, float chamfer, float height)
    {
        Mesh m;
        const float in = half - chamfer;
        const osg::Vec2f ring[8] = { { half, -in }, { half, in }, { in, half }, { -in, half }, { -half, in },
            { -half, -in }, { -in, -half }, { in, -half } };
        for (const osg::Vec2f& p : ring)
            for (float z : { 0.f, height / 2, height }) // a ring in the middle: the open ends never move
            {
                m.mVertices.push_back({ p.x(), p.y(), z });
                // Halfway between the wide side's normal and the chamfer's, as a modelling tool smooths it.
                const double a = std::atan2(p.y(), p.x());
                const double eighth = std::acos(-1.0) / 4;
                const double wide = std::round(a / (2 * eighth)) * 2 * eighth;
                const double turn = a > wide ? eighth / 2 : -eighth / 2;
                m.mNormals.push_back(onCircle(wide + turn, 1, 0));
                m.mUv.push_back({ 0, 0 });
            }
        for (unsigned short i = 0; i < 8; ++i)
        {
            const auto a = static_cast<unsigned short>(3 * i), b = static_cast<unsigned short>(3 * ((i + 1) % 8));
            for (unsigned short r = 0; r < 2; ++r)
                m.quad(static_cast<unsigned short>(a + r), static_cast<unsigned short>(b + r),
                    static_cast<unsigned short>(b + r + 1), static_cast<unsigned short>(a + r + 1));
        }
        return m;
    }

    struct RoundFileFixture : ::testing::Test
    {
        NIFFile mFile{ VFS::Path::NormalizedView("meshes/o/contain_test_urn.nif") };

        RoundFileFixture() { mFile.mVersion = NIFFile::VER_MW; }

        template <class T>
        T& add(RecordType type)
        {
            auto record = std::make_unique<T>();
            T& ref = *record;
            record->mRecordType = type;
            record->mRecordIndex = static_cast<unsigned>(mFile.mRecords.size());
            mFile.mRecords.push_back(std::move(record));
            return ref;
        }

        NiNode& node(RecordType type = RC_NiNode)
        {
            NiNode& n = add<NiNode>(type);
            ::Nif::Testing::init(n);
            n.mCollision = NiCollisionObjectPtr(nullptr);
            return n;
        }

        NiTriShape& shape(const Mesh& m, NiNode& parent)
        {
            NiTriShapeData& d = add<NiTriShapeData>(RC_NiTriShapeData);
            d.mVertices = m.mVertices;
            d.mNormals = m.mNormals;
            d.mUVList = { m.mUv };
            d.mTriangles = m.mTriangles;
            NiTriShape& s = add<NiTriShape>(RC_NiTriShape);
            ::Nif::Testing::init(s);
            s.mCollision = NiCollisionObjectPtr(nullptr);
            s.mData = NiGeometryDataPtr(&d);
            parent.mChildren.emplace_back(&s);
            s.mParents.push_back(&parent);
            return s;
        }

        static NiTriShapeData& dataOf(NiTriShape& s) { return static_cast<NiTriShapeData&>(s.mData.get()); }
    };
}

#endif
