// OT3-1123, smooth normals round the sides of round things: components/nif/smoothnormals.cpp.
#include <components/nif/cleanup.hpp>
#include <components/nif/smoothnormals.hpp>

#include <gtest/gtest.h>

#include "roundmeshes.hpp"

namespace Nif
{
    namespace
    {
        using namespace RoundTest;

        struct NifSmoothFileTest : RoundFileFixture
        {
        };

        TEST(NifSmoothNormalTest, aDrumWithANormalPerSideShadesRoundAndItsRimStaysSharp)
        {
            Mesh m = drum(8, 10, 20, false);
            const std::vector<osg::Vec3f> before = m.mNormals;
            // Seven of the eight uprights: the eighth is the UV seam (0 beside 1).
            EXPECT_EQ(smoothRoundNormals(m.mVertices, m.mNormals, &m.mUv, m.mTriangles), 28u);
            for (std::size_t v = 0; v < 32; ++v)
            {
                osg::Vec3f out(m.mVertices[v].x(), m.mVertices[v].y(), 0);
                out.normalize();
                const bool seam = m.mVertices[v].x() > 9.99f;
                EXPECT_NEAR(m.mNormals[v] * out, seam ? before[v] * out : 1.f, 1e-5f);
                EXPECT_FLOAT_EQ(m.mNormals[v].z(), 0); // the lid does not leak in
            }
            for (std::size_t v = 32; v < m.mNormals.size(); ++v)
                EXPECT_EQ(m.mNormals[v], before[v]);
        }

        TEST(NifSmoothNormalTest, seamsBoxesPrismsAndChamfersStayHard)
        {
            Mesh post = chamferedPost(20, 3, 60);
            // The same post with a normal per side: every triangle its own vertices.
            Mesh hard;
            for (std::size_t i = 0; i < post.mTriangles.size(); i += 3)
            {
                const osg::Vec3f a = post.mVertices[post.mTriangles[i]], b = post.mVertices[post.mTriangles[i + 1]],
                                 c = post.mVertices[post.mTriangles[i + 2]];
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
            for (Mesh m : { drum(8, 10, 20, false, true, true), box(10, 10, 10, false), drum(6, 10, 20, false), hard })
                EXPECT_EQ(smoothRoundNormals(m.mVertices, m.mNormals, &m.mUv, m.mTriangles), 0u);
        }

        TEST(NifSmoothNormalTest, oneFoldBetweenTwoFlatSidesIsAnEdgeNotARoundThing)
        {
            Mesh m;
            const float s = std::sin(0.25f), c = std::cos(0.25f);
            for (float side : { -1.f, 1.f })
            {
                const auto base = static_cast<unsigned short>(m.mVertices.size());
                for (const osg::Vec3f& v : { osg::Vec3f(0, 0, 0), osg::Vec3f(side * 10 * c, 0, -10 * s),
                         osg::Vec3f(side * 10 * c, 20, -10 * s), osg::Vec3f(0, 20, 0) })
                {
                    m.mVertices.push_back(v);
                    m.mNormals.push_back({ side * s, 0, c });
                    m.mUv.push_back({ 0, 0 });
                }
                const auto at = [&](int i) { return static_cast<unsigned short>(base + (side > 0 ? i : 3 - i)); };
                m.quad(at(0), at(1), at(2), at(3));
            }
            EXPECT_EQ(smoothRoundNormals(m.mVertices, m.mNormals, &m.mUv, m.mTriangles), 0u);
        }

        TEST(NifSmoothNormalTest, whatIsSmoothAlreadyIsNotTouched)
        {
            Mesh m = drum(12, 10, 20);
            EXPECT_EQ(smoothRoundNormals(m.mVertices, m.mNormals, &m.mUv, m.mTriangles), 0u);
        }

        TEST_F(NifSmoothFileTest, smoothNormalsAreASwitchOfTheCleanupPassOffByDefault)
        {
            NiNode& root = node();
            mFile.mRoots.push_back(&root);
            const Mesh m = drum(8, 10, 20, false);
            NiTriShape& s = shape(m, root);
            EXPECT_EQ(cleanupFile(mFile).mSmoothedShapes, 0u);
            EXPECT_EQ(dataOf(s).mNormals, m.mNormals);
            CleanupOptions on;
            on.mSmoothNormals = true;
            EXPECT_EQ(cleanupFile(mFile, on).mSmoothedShapes, 1u);
            EXPECT_NE(dataOf(s).mNormals, m.mNormals);
            EXPECT_EQ(dataOf(s).mVertices, m.mVertices);
            EXPECT_EQ(dataOf(s).mTriangles, m.mTriangles);
        }

        TEST_F(NifSmoothFileTest, hardStylesKeepTheirFacets)
        {
            mFile.mPath = VFS::Path::Normalized("meshes/i/in_dwrv_column_01.nif");
            NiNode& root = node();
            mFile.mRoots.push_back(&root);
            shape(drum(8, 10, 20, false), root);
            EXPECT_TRUE(isHardStyle(mFile.mPath.value()));
            EXPECT_FALSE(isHardStyle("meshes/f/furn_clothbolt_01.nif"));
            EXPECT_EQ(smoothFileNormals(mFile), 0u);
            mFile.mPath = VFS::Path::Normalized("meshes/i/in_c_plain_room_side.nif");
            EXPECT_EQ(smoothFileNormals(mFile), 1u);
        }
    }
}
