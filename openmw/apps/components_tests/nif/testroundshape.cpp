// OT3-2501, rounder outlines: components/nif/roundshape.cpp, roundfile.cpp.
#include <components/nif/property.hpp>
#include <components/nif/roundfile.hpp>

#include <gtest/gtest.h>

#include <algorithm>
#include <cmath>
#include <map>
#include <set>

#include "roundmeshes.hpp"

namespace Nif
{
    namespace
    {
        using namespace RoundTest;

        RoundPart partOf(const Mesh& m)
        {
            RoundPart p;
            p.mVertices = &m.mVertices;
            p.mNormals = &m.mNormals;
            p.mTriangles = &m.mTriangles;
            return p;
        }

        /// Edges of the welded surface used by one triangle: the open ones.
        std::size_t openEdges(const std::vector<Mesh>& meshes, const std::vector<RoundedShape>& rounded)
        {
            std::vector<osg::Vec3f> points;
            std::map<std::pair<std::size_t, std::size_t>, int> uses;
            for (std::size_t m = 0; m < meshes.size(); ++m)
            {
                std::vector<osg::Vec3f> vertices = meshes[m].mVertices;
                for (const RoundVertex& v : rounded[m].mAdded)
                    vertices.push_back(v.mPosition);
                const auto& triangles = rounded[m].empty() ? meshes[m].mTriangles : rounded[m].mTriangles;
                std::vector<std::size_t> id;
                for (const osg::Vec3f& v : vertices)
                {
                    const auto it = std::find_if(points.begin(), points.end(),
                        [&](const osg::Vec3f& p) { return (p - v).length2() < 1e-5f; });
                    id.push_back(static_cast<std::size_t>(it - points.begin()));
                    if (it == points.end())
                        points.push_back(v);
                }
                for (std::size_t t = 0; t < triangles.size(); t += 3)
                    for (int k = 0; k < 3; ++k)
                        ++uses[std::minmax(id.at(triangles[t + k]), id.at(triangles[t + (k + 1) % 3]))];
            }
            return static_cast<std::size_t>(
                std::count_if(uses.begin(), uses.end(), [](const auto& e) { return e.second == 1; }));
        }

        TEST(NifRoundOutlineTest, aDrumOfEightSidesGetsSixteenOnItsCircle)
        {
            const Mesh m = drum(8, 10, 20);
            const RoundedShape r = roundOutlines({ partOf(m) }).at(0);
            ASSERT_FALSE(r.empty());
            // The middle of a side is at 9.24 of 10 before; the sides' middles now lie within 1.5% of the circle.
            std::set<int> directions;
            for (const RoundVertex& v : r.mAdded)
            {
                const float radius = std::hypot(v.mPosition.x(), v.mPosition.y());
                EXPECT_GT(radius, 9.85f);
                EXPECT_LE(radius, 10.f);
                directions.insert(static_cast<int>(std::lround(std::atan2(v.mPosition.y(), v.mPosition.x()) * 180 / std::acos(-1.0) + 360)) % 360);
            }
            EXPECT_EQ(directions.size(), 8u);
            // Both rims stay flat: their new points are in the plane of the lid.
            for (const RoundVertex& v : r.mAdded)
            {
                if (m.mNormals[v.mA].z() > 0.9f)
                    EXPECT_FLOAT_EQ(v.mPosition.z(), 20.f);
            }
        }

        TEST(NifRoundOutlineTest, theSurfaceStaysClosedAcrossCreasesUvSeamsAndMaterialBorders)
        {
            Mesh m = drum(10, 12, 20);
            EXPECT_EQ(openEdges({ m }, { RoundedShape{} }), 0u);
            EXPECT_EQ(openEdges({ m }, roundOutlines({ partOf(m) })), 0u);
            // The lids as a shape of their own (another texture), in a space of their own.
            Mesh side = m, lids = m;
            const std::size_t cut = 10 * 6;
            side.mTriangles.resize(cut);
            lids.mTriangles.erase(lids.mTriangles.begin(), lids.mTriangles.begin() + cut);
            Mesh lidsLocal = lids;
            RoundPart moved = partOf(lidsLocal);
            for (osg::Vec3f& v : lidsLocal.mVertices)
                v = osg::Vec3f(v.y(), -v.x(), v.z()) * 0.5f + osg::Vec3f(3, 0, 0); // undone by the transform:
            for (osg::Vec3f& n : lidsLocal.mNormals)
                n = osg::Vec3f(n.y(), -n.x(), n.z());
            moved.mRotation = { 0, -2, 0, 2, 0, 0, 0, 0, 2 };
            moved.mTranslation = { 0, -6, 0 };
            std::vector<RoundedShape> r = roundOutlines({ partOf(side), moved });
            ASSERT_FALSE(r[0].empty());
            ASSERT_FALSE(r[1].empty());
            for (RoundVertex& v : r[1].mAdded)
            {
                const osg::Vec3f l = v.mPosition;
                v.mPosition = osg::Vec3f(-2 * l.y(), 2 * l.x() - 6, 2 * l.z());
            }
            EXPECT_EQ(openEdges({ side, lids }, r), 0u);
        }

        TEST(NifRoundOutlineTest, aShapeThatMayNotChangeHoldsItsNeighboursEdges)
        {
            Mesh side = drum(8, 10, 20), lids = side;
            side.mTriangles.resize(8 * 6);
            lids.mTriangles.erase(lids.mTriangles.begin(), lids.mTriangles.begin() + 8 * 6);
            RoundPart fixed = partOf(lids);
            fixed.mFixed = true;
            const std::vector<RoundedShape> r = roundOutlines({ partOf(side), fixed });
            EXPECT_TRUE(r[1].empty());
            EXPECT_EQ(openEdges({ side, lids }, r), 0u);
        }

        TEST(NifRoundOutlineTest, openEndsStayWhereTheNextPieceMeetsThem)
        {
            const Mesh pipe = drum(8, 10, 20, true, false);
            const RoundedShape r = roundOutlines({ partOf(pipe) }).at(0);
            for (const RoundVertex& v : r.mAdded)
                EXPECT_FALSE(pipe.mVertices[v.mA].z() == pipe.mVertices[v.mB].z()); // no point on either rim
            RoundOptions open;
            open.mLockOpenEdges = false;
            EXPECT_FALSE(roundOutlines({ partOf(pipe) }, open).at(0).empty());
        }

        TEST(NifRoundOutlineTest, boxesPrismsAndChamferedPostsKeepTheirShape)
        {
            for (const Mesh& m : { box(10, 10, 10, true), box(10, 20, 30, false), drum(4, 10, 20), drum(5, 10, 20),
                     chamferedPost(20, 3, 60) })
                EXPECT_TRUE(roundOutlines({ partOf(m) }).at(0).empty());
        }

        TEST(NifRoundOutlineTest, whatIsRoundEnoughOrTooSmallToSeeGetsNoTriangles)
        {
            EXPECT_TRUE(roundOutlines({ partOf(drum(48, 10, 20)) }).at(0).empty());
            EXPECT_TRUE(roundOutlines({ partOf(drum(8, 1, 2)) }).at(0).empty()); // 0.08 units off
        }

        TEST(NifRoundOutlineTest, aSideDoesNotComeOutThroughAPlateOnIt)
        {
            const Mesh m = drum(8, 10, 20);
            // A label 0.3 units in front of the middle of the first side (which would move out by 0.67).
            const double a = std::acos(-1.0) / 8;
            const osg::Vec3f n = onCircle(a, 1, 0), along(-n.y(), n.x(), 0), middle = n * 9.54f + osg::Vec3f(0, 0, 20);
            Mesh label;
            for (float s : { -2.f, 2.f })
                for (float z : { -3.f, 3.f })
                {
                    label.mVertices.push_back(middle + along * s + osg::Vec3f(0, 0, z));
                    label.mNormals.push_back(n);
                }
            label.quad(0, 2, 3, 1);
            const std::vector<RoundedShape> r = roundOutlines({ partOf(m), partOf(label) });
            ASSERT_FALSE(r[0].empty());
            for (const RoundVertex& v : r[0].mAdded)
            {
                const osg::Vec3f p = v.mPosition - middle;
                EXPECT_FALSE(std::abs(p * along) < 2 && std::abs(p.z()) < 3 && p * n > 0) << "through the label";
            }
            EXPECT_EQ(openEdges({ m, label }, r), openEdges({ m, label }, { {}, {} }));
        }

        TEST(NifRoundOutlineTest, aShapeTakesNoVertexThatSixteenBitsCannotName)
        {
            const Mesh m = drum(8, 10, 20);
            const std::size_t added = roundOutlines({ partOf(m) }).at(0).mAdded.size();
            ASSERT_GT(added, 4u);
            // Room for all, for all but one, and for all but three (where the index after the last one is 0 again).
            for (const std::size_t vertices : { 65535 - added, 65536 - added, 65538 - added })
            {
                Mesh full = m;
                full.mVertices.resize(vertices); // no triangle uses these
                full.mNormals.resize(vertices, osg::Vec3f(0, 0, 1));
                const RoundedShape r = roundOutlines({ partOf(full) }).at(0);
                if (vertices + added > 65535)
                {
                    EXPECT_TRUE(r.empty()) << vertices;
                    continue;
                }
                EXPECT_EQ(r.mAdded.size(), added);
                EXPECT_EQ(*std::max_element(r.mTriangles.begin(), r.mTriangles.end()), 65534);
            }
        }

        TEST(NifRoundOutlineTest, aNewVertexCarriesTheMeanOfItsTwo)
        {
            const std::vector<RoundVertex> added{ { 0, 1, {} } };
            std::vector<osg::Vec2f> uv{ { 0, 0 }, { 1, 0.5f } };
            appendMeans(uv, added);
            EXPECT_EQ(uv.at(2), osg::Vec2f(0.5f, 0.25f));
            std::vector<osg::Vec3f> normals{ { 1, 0, 0 }, { 0, 1, 0 } };
            appendNormals(normals, added);
            EXPECT_NEAR(normals.at(2).x(), std::sqrt(0.5f), 1e-6f);
            EXPECT_NEAR(normals.at(2).length(), 1.f, 1e-6f);
        }

        TEST(NifRoundKindTest, whichMeshesMayBecomeRounder)
        {
            for (const char* yes : { "meshes/o/contain_barrel_01.nif", "meshes/m/misc_com_bottle_01.nif",
                     "meshes/i/in_velothismall_column_01.nif", "meshes/f/flora_emp_parasol_01.nif",
                     "meshes/a/a_iron_helm_01.nif", "meshes/x/ex_de_railing_01.nif" })
                EXPECT_TRUE(mayRound(yes)) << yes;
            for (const char* no : { "meshes/f/terrain_rock_bc_01.nif", "meshes/i/in_hlaalu_hall_corner_01.nif",
                     "meshes/d/in_impsmall_door_01.nif", "meshes/b/b_n_nord_m_head_01.nif", "meshes/base_anim.nif",
                     "meshes/o/contain_dwrv_barrel00.nif", "meshes/x/ex_dae_pillar_01.nif", "meshes/a/a_glass_helmet.nif",
                     "meshes/r/mudcrab.nif", "meshes/mod/x/ex_post.nif", "x.nif" })
                EXPECT_FALSE(mayRound(no)) << no;
        }

        struct NifRoundFileTest : RoundFileFixture
        {
        };

        TEST_F(NifRoundFileTest, theFileCollisionReadsIsNotChanged)
        {
            NiNode& root = node();
            mFile.mRoots.push_back(&root);
            const Mesh m = drum(8, 10, 20);
            NiTriShape& s = shape(m, root);
            const RoundedFile r = roundFile(mFile);
            ASSERT_EQ(r.count(&s), 1u);
            EXPECT_EQ(addedVertices(r), r.at(&s).mAdded.size());
            EXPECT_EQ(dataOf(s).mVertices, m.mVertices);
            EXPECT_EQ(dataOf(s).mNormals, m.mNormals);
            EXPECT_EQ(dataOf(s).mTriangles, m.mTriangles);
        }

        TEST_F(NifRoundFileTest, collisionShapesStayAsTheyAre)
        {
            NiNode& collision = node(RC_RootCollisionNode);
            NiNode& root = node();
            mFile.mRoots.push_back(&root);
            root.mChildren.emplace_back(&collision);
            shape(drum(8, 10, 20), collision);
            EXPECT_TRUE(roundFile(mFile).empty());
        }

        TEST_F(NifRoundFileTest, hiddenShapesStayAsTheyAre)
        {
            NiNode& root = node();
            mFile.mRoots.push_back(&root);
            shape(drum(8, 10, 20), root).mFlags |= NiAVObject::Flag_Hidden;
            EXPECT_TRUE(roundFile(mFile).empty());
        }

        TEST_F(NifRoundFileTest, leafCardsStayAndTheRestOfTheFileIsRounded)
        {
            NiNode& root = node();
            mFile.mRoots.push_back(&root);
            NiAlphaProperty& alpha = add<NiAlphaProperty>(RC_NiAlphaProperty);
            alpha.mFlags = NiAlphaProperty::Flag_Testing;
            shape(drum(8, 10, 20), root).mProperties.emplace_back(&alpha);
            EXPECT_TRUE(roundFile(mFile).empty());
            NiTriShape& solid = shape(drum(8, 30, 20), root);
            const RoundedFile r = roundFile(mFile);
            EXPECT_EQ(r.size(), 1u);
            EXPECT_EQ(r.count(&solid), 1u);
        }

        TEST_F(NifRoundFileTest, dataTwoShapesUseStaysAsItIs)
        {
            NiNode& root = node();
            mFile.mRoots.push_back(&root);
            NiTriShape& first = shape(drum(8, 10, 20), root);
            NiTriShape& second = shape(drum(8, 10, 20), root);
            second.mData = NiGeometryDataPtr(&dataOf(first));
            second.mTransform.mTranslation = osg::Vec3f(100, 0, 0);
            EXPECT_TRUE(roundFile(mFile).empty());
        }

        TEST_F(NifRoundFileTest, whatMovesAndOtherKindsStayAsTheyAre)
        {
            NiNode& root = node();
            mFile.mRoots.push_back(&root);
            shape(drum(8, 10, 20), root);
            ASSERT_FALSE(roundFile(mFile).empty());
            mFile.mPath = VFS::Path::Normalized("meshes/f/terrain_rock_bc_01.nif");
            EXPECT_TRUE(roundFile(mFile).empty());
            mFile.mPath = VFS::Path::Normalized("meshes/o/contain_test_urn.nif");
            add<NiSkinInstance>(RC_NiSkinInstance);
            EXPECT_TRUE(roundFile(mFile).empty());
        }
    }
}
