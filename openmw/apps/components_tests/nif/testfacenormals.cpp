// OT3-2609, normals of buildings weighed by the size of their faces: components/nif/facenormals.cpp.
#include <components/nif/cleanup.hpp>
#include <components/nif/controller.hpp>
#include <components/nif/facenormals.hpp>

#include <gtest/gtest.h>

#include <algorithm>
#include <limits>

#include "roundmeshes.hpp"

namespace Nif
{
    namespace
    {
        using namespace RoundTest;

        struct NifFaceNormalFileTest : RoundFileFixture
        {
            NifFaceNormalFileTest() { mFile.mPath = VFS::Path::Normalized("meshes/x/ex_hlaalu_test.nif"); }
        };

        RoundPart partOf(const Mesh& m)
        {
            RoundPart p;
            p.mVertices = &m.mVertices;
            p.mNormals = &m.mNormals;
            p.mTriangles = &m.mTriangles;
            return p;
        }

        osg::Vec3f faceNormal(const Mesh& m, std::size_t triangle)
        {
            const osg::Vec3f a = m.mVertices[m.mTriangles[3 * triangle]], b = m.mVertices[m.mTriangles[3 * triangle + 1]],
                             c = m.mVertices[m.mTriangles[3 * triangle + 2]];
            osg::Vec3f n = (b - a) ^ (c - a);
            n.normalize();
            return n;
        }

        /// The same mesh with the result in it, as weighFileNormals puts it into a file.
        Mesh with(const Mesh& m, const WeighedShape& w)
        {
            Mesh out = m;
            if (w.empty())
                return out;
            for (const unsigned short v : w.mCopies)
                out.mVertices.push_back(m.mVertices[v]);
            if (!w.mCopies.empty())
                out.mTriangles = w.mTriangles;
            out.mNormals = w.mNormals;
            return out;
        }

        TEST(NifFaceNormalTest, wallsShadeFlatAndTheirChamfersTakeTheWholeTurn)
        {
            const Mesh m = chamferedPost(100, 4, 300);
            // As retail has it: every normal leans 22.5 degrees off its wall.
            EXPECT_NEAR(m.mNormals[0] * osg::Vec3f(1, 0, 0), std::cos(std::acos(-1.0) / 8), 1e-3);
            const std::vector<WeighedShape> w = weighFaceNormals({ partOf(m) });
            ASSERT_EQ(w[0].mNormals.size(), m.mNormals.size());
            EXPECT_TRUE(w[0].mCopies.empty());
            EXPECT_TRUE(w[0].mTriangles.empty());
            for (std::size_t v = 0; v < m.mVertices.size(); ++v)
            {
                const osg::Vec3f& n = w[0].mNormals[v];
                EXPECT_GT(std::max(std::abs(n.x()), std::abs(n.y())), 0.9999f) << v; // half a degree
                EXPECT_NEAR(n.length(), 1, 1e-5);
            }
        }

        TEST(NifFaceNormalTest, aRightAngleBetweenLikeFacesGetsANormalForEach)
        {
            const Mesh m = box(50, 60, 40, true); // eight vertices, one normal each
            const std::vector<WeighedShape> w = weighFaceNormals({ partOf(m) });
            EXPECT_EQ(w[0].mCopies.size(), 16u); // three faces at each corner: two more vertices
            const Mesh now = with(m, w[0]);
            ASSERT_EQ(now.mTriangles.size(), m.mTriangles.size());
            ASSERT_EQ(now.mNormals.size(), now.mVertices.size());
            for (std::size_t i = 0; i < m.mTriangles.size(); ++i)
            {
                // The same triangle in the same place, with its own normal at each corner.
                EXPECT_EQ(now.mVertices[now.mTriangles[i]], m.mVertices[m.mTriangles[i]]);
                EXPECT_GT(now.mNormals[now.mTriangles[i]] * faceNormal(m, i / 3), 0.9999f);
            }
        }

        TEST(NifFaceNormalTest, aShapeTakesNoVertexThatSixteenBitsCannotName)
        {
            const Mesh m = box(50, 60, 40, true); // wants 16 more
            for (const std::size_t vertices : { 65519u, 65520u, 65530u })
            {
                Mesh full = m;
                full.mVertices.resize(vertices); // no triangle uses these
                full.mNormals.resize(vertices, osg::Vec3f(0, 0, 1));
                const WeighedShape w = weighFaceNormals({ partOf(full) })[0];
                if (vertices > 65519)
                {
                    EXPECT_TRUE(w.empty()) << vertices;
                    continue;
                }
                EXPECT_EQ(w.mNormals.size(), 65535u);
                ASSERT_FALSE(w.mTriangles.empty());
                EXPECT_EQ(*std::max_element(w.mTriangles.begin(), w.mTriangles.end()), 65534);
            }
        }

        TEST(NifFaceNormalTest, roundThingsStayRound)
        {
            for (const int sides : { 6, 8, 12, 24 })
            {
                const Mesh m = drum(sides, 40, 100, true, false);
                const Mesh now = with(m, weighFaceNormals({ partOf(m) })[0]);
                EXPECT_EQ(now.mTriangles, m.mTriangles) << sides;
                for (std::size_t v = 0; v < m.mNormals.size(); ++v)
                    EXPECT_GT(now.mNormals[v] * m.mNormals[v], 0.9999f) << sides;
            }
        }

        TEST(NifFaceNormalTest, whatIsSplitOrMadeByHandStays)
        {
            Mesh hard = box(50, 60, 40, false);
            EXPECT_TRUE(weighFaceNormals({ partOf(hard) })[0].empty());
            // Normals no mean of the faces gives: all straight up, as on a cloth or a leaf.
            Mesh up = chamferedPost(100, 4, 300);
            std::fill(up.mNormals.begin(), up.mNormals.end(), osg::Vec3f(0, 0, 1));
            EXPECT_TRUE(weighFaceNormals({ partOf(up) })[0].empty());
        }

        TEST(NifFaceNormalTest, aSeamBetweenTwoShapesShadesAlike)
        {
            // The post with its walls in one shape and its chamfers in another, each in a space of its own.
            const Mesh post = chamferedPost(100, 4, 300);
            Mesh walls = post, strips = post;
            walls.mTriangles.clear();
            strips.mTriangles.clear();
            for (std::size_t i = 0; i < post.mTriangles.size(); i += 12)
            {
                Mesh& to = i / 12 % 2 == 0 ? walls : strips;
                to.mTriangles.insert(to.mTriangles.end(), post.mTriangles.begin() + i, post.mTriangles.begin() + i + 12);
            }
            RoundPart a = partOf(walls), b = partOf(strips);
            b.mRotation = { 0, -2, 0, 2, 0, 0, 0, 0, 2 }; // a quarter turn, twice the size
            b.mTranslation = { 10, 20, 30 };
            for (std::size_t v = 0; v < strips.mVertices.size(); ++v)
            {
                const osg::Vec3f p = (post.mVertices[v] - osg::Vec3f(10, 20, 30)) / 2;
                const osg::Vec3f n = post.mNormals[v];
                strips.mVertices[v] = { p.y(), -p.x(), p.z() };
                strips.mNormals[v] = { n.y(), -n.x(), n.z() };
            }
            const std::vector<WeighedShape> w = weighFaceNormals({ a, b });
            ASSERT_FALSE(w[0].empty());
            ASSERT_FALSE(w[1].empty());
            for (std::size_t v = 0; v < post.mVertices.size(); ++v)
            {
                const osg::Vec3f& s = w[1].mNormals[v];
                EXPECT_GT(osg::Vec3f(-s.y(), s.x(), s.z()) * w[0].mNormals[v], 0.9999f) << v;
            }
        }

        TEST(NifFaceNormalTest, aFixedPartAndWhatMeetsItKeepTheirNormals)
        {
            const Mesh m = chamferedPost(100, 4, 300);
            RoundPart p = partOf(m);
            p.mFixed = true;
            for (const WeighedShape& w : weighFaceNormals({ p, partOf(m) }))
                EXPECT_TRUE(w.empty());
        }

        TEST(NifFaceNormalTest, brokenInputComesBackAsItWas)
        {
            Mesh m = chamferedPost(100, 4, 300);
            m.mTriangles.insert(m.mTriangles.end(), { 0, 0, 1, 2, 3, 900 }); // no area; past the end
            m.mVertices[5].x() = std::numeric_limits<float>::quiet_NaN();
            m.mNormals[6] = osg::Vec3f();
            const WeighedShape w = weighFaceNormals({ partOf(m) })[0];
            ASSERT_FALSE(w.empty());
            EXPECT_EQ(w.mNormals[6], osg::Vec3f());
            for (std::size_t v = 0; v < w.mNormals.size(); ++v)
                EXPECT_TRUE(w.mNormals[v].length() < 1.001f) << v;
            EXPECT_TRUE(weighFaceNormals({}).empty());
        }

        TEST(NifFaceNormalTest, buildingsOnly)
        {
            for (const char* yes : { "meshes/x/ex_hlaalu_b_01.nif", "meshes/i/in_redoran_hut_01.nif",
                     "meshes/d/in_hlaalu_door.nif", "meshes/x/ex_de_docks_center.nif", "meshes/i/in_dwrv_corr2_00.nif" })
                EXPECT_TRUE(isBuilding(yes)) << yes;
            for (const char* no : { "meshes/x/terrain_rock_ma_54.nif", "meshes/i/in_moldcave2_s_04.nif",
                     "meshes/f/flora_tree_ai_06.nif", "meshes/x/ex_t_root_03.nif", "meshes/x/ex_v_sign_fq_01.nif",
                     "meshes/i/in_velothismall_column_01.nif", "meshes/b/b_n_nord_m_head_01.nif", "ex_wall.nif", "" })
                EXPECT_FALSE(isBuilding(no)) << no;
        }

        TEST_F(NifFaceNormalFileTest, isASwitchOfTheCleanupPassOffByDefaultAndMovesNothing)
        {
            NiNode& root = node();
            mFile.mRoots.push_back(&root);
            Mesh m = box(50, 60, 40, true);
            for (std::size_t v = 0; v < m.mUv.size(); ++v)
                m.mUv[v] = osg::Vec2f(static_cast<float>(v), 1);
            NiTriShape& s = shape(m, root);
            NiTriShapeData& data = dataOf(s);
            data.mNumVertices = 8;
            for (int v = 0; v < 8; ++v)
                data.mColors.push_back(osg::Vec4f(static_cast<float>(v), 0, 0, 1));
            EXPECT_EQ(cleanupFile(mFile).mWeighedShapes, 0u);
            EXPECT_EQ(data.mNormals, m.mNormals);
            CleanupOptions on;
            on.mFaceNormals = true;
            EXPECT_EQ(cleanupFile(mFile, on).mWeighedShapes, 1u);
            ASSERT_EQ(data.mVertices.size(), 24u);
            EXPECT_EQ(data.mNumVertices, 24);
            EXPECT_EQ(data.mNormals.size(), 24u);
            ASSERT_EQ(data.mColors.size(), 24u);
            ASSERT_EQ(data.mUVList[0].size(), 24u);
            ASSERT_EQ(data.mTriangles.size(), m.mTriangles.size());
            for (std::size_t i = 0; i < m.mTriangles.size(); ++i)
            {
                const unsigned short was = m.mTriangles[i], is = data.mTriangles[i];
                EXPECT_EQ(data.mVertices[is], m.mVertices[was]);
                EXPECT_EQ(data.mUVList[0][is], m.mUv[was]);
                EXPECT_EQ(data.mColors[is].x(), static_cast<float>(was));
            }
            // Again: nothing is left to do.
            EXPECT_EQ(cleanupFile(mFile, on).mWeighedShapes, 0u);
        }

        TEST_F(NifFaceNormalFileTest, whatMovesOrIsNoBuildingIsNotTouched)
        {
            NiNode& root = node();
            mFile.mRoots.push_back(&root);
            const Mesh m = chamferedPost(100, 4, 300);
            NiTriShape& s = shape(m, root);
            mFile.mPath = VFS::Path::Normalized("meshes/x/terrain_rock_ma_54.nif");
            EXPECT_EQ(weighFileNormals(mFile), 0u);
            mFile.mPath = VFS::Path::Normalized("meshes/x/ex_hlaalu_test.nif");
            add<NiKeyframeController>(RC_NiKeyframeController);
            EXPECT_EQ(weighFileNormals(mFile), 0u);
            mFile.mRecords.pop_back();
            EXPECT_EQ(weighFileNormals(mFile), 1u);
            EXPECT_NE(dataOf(s).mNormals, m.mNormals);
        }
    }
}
