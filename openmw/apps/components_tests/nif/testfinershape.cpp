// OT3-2612, finer shapes for what is held, worn or alive: components/nif/finershape.cpp.
#include <components/nif/finershape.hpp>

#include <gtest/gtest.h>

#include <algorithm>
#include <cmath>
#include <map>

#include "roundmeshes.hpp"

namespace Nif
{
    namespace
    {
        using namespace RoundTest;

        const double sPi = std::acos(-1.0);

        RoundPart partOf(const Mesh& m)
        {
            RoundPart p;
            p.mVertices = &m.mVertices;
            p.mNormals = &m.mNormals;
            p.mTriangles = &m.mTriangles;
            return p;
        }

        /// Rings of `sides` points one above the other, closed round, open at both ends. The normals point straight
        /// out unless `tilt` (radians, per ring) turns them up.
        Mesh lathe(const std::vector<std::pair<float, float>>& rings, int sides, const std::vector<double>& tilt = {})
        {
            Mesh m;
            for (std::size_t r = 0; r < rings.size(); ++r)
                for (int i = 0; i < sides; ++i)
                {
                    const double angle = i * 2 * sPi / sides, up = tilt.empty() ? 0 : tilt[r];
                    m.mVertices.push_back(onCircle(angle, rings[r].first, rings[r].second));
                    osg::Vec3f n = onCircle(angle, static_cast<float>(std::cos(up)), static_cast<float>(std::sin(up)));
                    m.mNormals.push_back(n);
                    m.mUv.push_back({ static_cast<float>(i), static_cast<float>(r) });
                }
            for (std::size_t r = 0; r + 1 < rings.size(); ++r)
                for (int i = 0; i < sides; ++i)
                {
                    const auto at = [&](std::size_t ring, int side) {
                        return static_cast<unsigned short>(ring * sides + side % sides);
                    };
                    m.quad(at(r, i), at(r, i + 1), at(r + 1, i + 1), at(r + 1, i));
                }
            return m;
        }

        /// A mesh with its file's vertices first and the new ones behind them.
        Mesh finer(const Mesh& m, const FinerShape& shape)
        {
            Mesh out = m;
            if (shape.empty())
                return out;
            appendFinerPositions(out.mVertices, shape.mAdded);
            appendFinerNormals(out.mNormals, shape.mAdded);
            appendFinerMeans(out.mUv, shape.mAdded);
            out.mTriangles = shape.mTriangles;
            return out;
        }

        Mesh finer(const Mesh& m, const FinerOptions& options = {})
        {
            return finer(m, finerShapes({ partOf(m) }, options).at(0));
        }

        std::size_t openEdges(const std::vector<Mesh>& meshes)
        {
            std::vector<osg::Vec3f> points;
            std::map<std::pair<std::size_t, std::size_t>, int> uses;
            for (const Mesh& m : meshes)
            {
                std::vector<std::size_t> id;
                for (const osg::Vec3f& v : m.mVertices)
                {
                    const auto it = std::find_if(points.begin(), points.end(),
                        [&](const osg::Vec3f& p) { return (p - v).length2() < 1e-5f; });
                    id.push_back(static_cast<std::size_t>(it - points.begin()));
                    if (it == points.end())
                        points.push_back(v);
                }
                for (std::size_t t = 0; t < m.mTriangles.size(); t += 3)
                    for (int k = 0; k < 3; ++k)
                        ++uses[std::minmax(id.at(m.mTriangles[t + k]), id.at(m.mTriangles[t + (k + 1) % 3]))];
            }
            return static_cast<std::size_t>(
                std::count_if(uses.begin(), uses.end(), [](const auto& e) { return e.second == 1; }));
        }

        osg::Vec3f faceOf(const Mesh& m, std::size_t t)
        {
            const osg::Vec3f a = m.mVertices[m.mTriangles[t]], b = m.mVertices[m.mTriangles[t + 1]],
                             c = m.mVertices[m.mTriangles[t + 2]];
            osg::Vec3f n = (b - a) ^ (c - a);
            n.normalize();
            return n;
        }

        /// The nearest the surface comes to the axis at the height of `z`, over the middles of the edges there.
        double leastRadius(const Mesh& m, float z)
        {
            double least = 1e9;
            for (std::size_t t = 0; t < m.mTriangles.size(); t += 3)
                for (int k = 0; k < 3 && std::abs(faceOf(m, t).z()) < 0.9; ++k) // not across a lid
                {
                    const osg::Vec3f a = m.mVertices[m.mTriangles[t + k]], b = m.mVertices[m.mTriangles[t + (k + 1) % 3]];
                    if (std::abs(a.z() - z) < 1e-4f && std::abs(b.z() - z) < 1e-4f)
                        least = std::min<double>(least, std::hypot((a.x() + b.x()) / 2, (a.y() + b.y()) / 2));
                }
            return least;
        }

        /// A long blade with this profile, shaded round, as retail has them.
        Mesh blade(const std::vector<osg::Vec2f>& profile)
        {
            Mesh m;
            const auto sides = static_cast<unsigned short>(profile.size());
            for (const float z : { 0.f, 10.f, 20.f })
                for (const osg::Vec2f& p : profile)
                {
                    m.mVertices.push_back({ p.x(), p.y(), z });
                    osg::Vec3f n(p.y() == 0 ? p.x() : p.x() * 0.2f, p.y() * 2, 0);
                    n.normalize();
                    m.mNormals.push_back(n);
                    m.mUv.push_back({ 0, 0 });
                }
            const auto at = [&](int ring, int side) { return static_cast<unsigned short>(sides * ring + side % sides); };
            for (int r = 0; r < 2; ++r)
                for (int i = 0; i < sides; ++i)
                    m.quad(at(r, i), at(r, i + 1), at(r + 1, i + 1), at(r + 1, i));
            return m;
        }

        /// The worst a corner's normal agrees with its face, over the faces that look mostly along y (or all).
        double worstLight(const Mesh& m, bool flats)
        {
            double worst = 1;
            for (std::size_t t = 0; t < m.mTriangles.size(); t += 3)
                if (const osg::Vec3f face = faceOf(m, t); !flats || std::abs(face.y()) > 0.95f)
                    for (int k = 0; k < 3; ++k)
                        worst = std::min<double>(worst, m.mNormals[m.mTriangles[t + k]] * face);
            return worst;
        }

        TEST(NifFinerShapeTest, aSleeveOfEightSidesComesNearItsCircle)
        {
            const Mesh m = lathe({ { 10, 0 }, { 10, 8 }, { 10, 16 } }, 8);
            EXPECT_NEAR(leastRadius(m, 8), 9.24, 0.01);
            EXPECT_GT(leastRadius(finer(m), 8), 9.75);
            FinerOptions twice;
            twice.mLevels = 2;
            twice.mMinOffset = 0.01;
            EXPECT_GT(leastRadius(finer(m, twice), 8), 9.87);
        }

        TEST(NifFinerShapeTest, theFilesVerticesComeFirstAndANewOneOnlyNamesEarlierOnes)
        {
            const Mesh m = lathe({ { 10, 0 }, { 10, 8 }, { 10, 16 } }, 8);
            FinerOptions twice;
            twice.mLevels = 2;
            twice.mMinOffset = 0.01;
            const FinerShape shape = finerShapes({ partOf(m) }, twice).at(0);
            ASSERT_FALSE(shape.empty());
            bool onNew = false;
            for (std::size_t i = 0; i < shape.mAdded.size(); ++i)
            {
                EXPECT_LT(shape.mAdded[i].mA, m.mVertices.size() + i);
                EXPECT_LT(shape.mAdded[i].mB, m.mVertices.size() + i);
                onNew = onNew || shape.mAdded[i].mB >= m.mVertices.size();
            }
            EXPECT_TRUE(onNew);
            EXPECT_LT(*std::max_element(shape.mTriangles.begin(), shape.mTriangles.end()),
                m.mVertices.size() + shape.mAdded.size());
        }

        TEST(NifFinerShapeTest, withoutTheOffsetsItIsTheOldSurfaceExactly)
        {
            const Mesh m = lathe({ { 10, 0 }, { 10, 8 }, { 10, 16 } }, 8);
            FinerShape shape = finerShapes({ partOf(m) }).at(0);
            for (FinerVertex& v : shape.mAdded)
                v.mOffset = {};
            const Mesh flat = finer(m, shape);
            // Every new corner lies on a side of the old eight: none is further out than they are.
            for (std::size_t i = m.mVertices.size(); i < flat.mVertices.size(); ++i)
            {
                const osg::Vec3f& v = flat.mVertices[i];
                const double side = 2 * sPi / 8, angle = std::atan2(v.y(), v.x());
                const double off = angle - (std::floor(angle / side) + 0.5) * side;
                EXPECT_NEAR(std::hypot(v.x(), v.y()) * std::cos(off), 10 * std::cos(side / 2), 1e-4);
            }
        }

        TEST(NifFinerShapeTest, openEdgesStayWhereTheNextPieceMeetsThem)
        {
            const Mesh m = lathe({ { 10, 0 }, { 10, 8 }, { 10, 16 } }, 8);
            const Mesh f = finer(m);
            EXPECT_EQ(openEdges({ f }), openEdges({ m }));
            EXPECT_NEAR(leastRadius(f, 0), 9.24, 0.01);
            EXPECT_NEAR(leastRadius(f, 16), 9.24, 0.01);
        }

        TEST(NifFinerShapeTest, itStaysClosedAcrossUvSeamsHardRimsAndPartsInTheirOwnSpace)
        {
            const Mesh m = drum(10, 12, 20);
            ASSERT_EQ(openEdges({ m }), 0u);
            const Mesh f = finer(m);
            EXPECT_GT(f.mTriangles.size(), m.mTriangles.size());
            EXPECT_EQ(openEdges({ f }), 0u);
            Mesh side = m, lids = m;
            side.mTriangles.resize(60);
            lids.mTriangles.erase(lids.mTriangles.begin(), lids.mTriangles.begin() + 60);
            Mesh own = lids;
            for (osg::Vec3f& v : own.mVertices)
                v = osg::Vec3f(v.y(), -v.x(), v.z()) * 0.5f + osg::Vec3f(3, 0, 0);
            for (osg::Vec3f& n : own.mNormals)
                n = osg::Vec3f(n.y(), -n.x(), n.z());
            RoundPart moved = partOf(own);
            moved.mRotation = { 0, -2, 0, 2, 0, 0, 0, 0, 2 };
            moved.mTranslation = { 0, -6, 0 };
            const std::vector<FinerShape> r = finerShapes({ partOf(side), moved });
            ASSERT_FALSE(r[0].empty());
            ASSERT_FALSE(r[1].empty());
            Mesh back = finer(own, r[1]);
            for (osg::Vec3f& v : back.mVertices)
                v = osg::Vec3f(-2 * v.y(), 2 * v.x() - 6, 2 * v.z());
            EXPECT_EQ(openEdges({ finer(side, r[0]), back }), 0u);
        }

        TEST(NifFinerShapeTest, aPartThatMayNotChangeHoldsItsNeighboursEdges)
        {
            Mesh side = drum(8, 10, 20), lids = side;
            side.mTriangles.resize(48);
            lids.mTriangles.erase(lids.mTriangles.begin(), lids.mTriangles.begin() + 48);
            RoundPart fixed = partOf(lids);
            fixed.mFixed = true;
            const std::vector<FinerShape> r = finerShapes({ partOf(side), fixed });
            EXPECT_TRUE(r[1].empty());
            EXPECT_EQ(openEdges({ finer(side, r[0]), lids }), 0u);
        }

        TEST(NifFinerShapeTest, aBoxAndASpikeKeepTheirShapeHoweverTheyAreShaded)
        {
            for (const bool soft : { false, true })
            {
                const Mesh m = box(5, 6, 7, soft);
                EXPECT_TRUE(finerShapes({ partOf(m) }).at(0).empty()) << soft;
            }
            // Four sides to one point, its normals leaning up as a modelling tool smooths them.
            Mesh spike = lathe({ { 3, 0 }, { 0.01f, 20 } }, 4, { 0.15, sPi / 2 });
            EXPECT_TRUE(finerShapes({ partOf(spike) }).at(0).empty());
        }

        TEST(NifFinerShapeTest, aSquarePostShadedRoundDoesNotSwellBetweenItsEdges)
        {
            const Mesh m = lathe({ { 2, 0 }, { 2, 10 }, { 2, 20 } }, 4);
            EXPECT_TRUE(finerShapes({ partOf(m) }).at(0).empty());
        }

        TEST(NifFinerShapeTest, aHollowIsLeftFlatOnWhatIsWornOverABody)
        {
            // The sleeve seen from inside: its normals and its sides turned.
            Mesh m = lathe({ { 10, 0 }, { 10, 8 }, { 10, 16 } }, 8);
            for (osg::Vec3f& n : m.mNormals)
                n = -n;
            for (std::size_t t = 0; t < m.mTriangles.size(); t += 3)
                std::swap(m.mTriangles[t], m.mTriangles[t + 1]);
            FinerOptions worn;
            worn.mOutwardOnly = true;
            EXPECT_FALSE(finerShapes({ partOf(m) }).at(0).empty());
            EXPECT_TRUE(finerShapes({ partOf(m) }, worn).at(0).empty());
        }

        TEST(NifFinerShapeTest, aRimShadedRoundDoesNotRipple)
        {
            // A straight strip whose border normals lean 25 degrees along it: a lip was smoothed into the sheet.
            Mesh m;
            for (int row = 0; row < 3; ++row)
                for (int i = 0; i < 4; ++i)
                {
                    m.mVertices.push_back({ 10.f * i, 10.f * row, 0 });
                    const double lean = i == 0 ? -0.43 : i == 3 ? 0.43 : 0.02 * i;
                    m.mNormals.push_back(
                        { static_cast<float>(std::sin(lean)), 0, static_cast<float>(std::cos(lean)) });
                    m.mUv.push_back({ 0, 0 });
                }
            for (unsigned short row = 0; row < 2; ++row)
                for (unsigned short i = 0; i < 3; ++i)
                {
                    const auto a = static_cast<unsigned short>(4 * row + i);
                    m.quad(a, static_cast<unsigned short>(a + 1), static_cast<unsigned short>(a + 5),
                        static_cast<unsigned short>(a + 4));
                }
            EXPECT_TRUE(finerShapes({ partOf(m) }).at(0).empty());
        }

        TEST(NifFinerShapeTest, aHaftBetweenTwoKnobsStaysStraight)
        {
            // Its ends' normals lean towards each other: over 40 units that small tilt would pinch it to nothing.
            const Mesh m = lathe({ { 2.5f, -1 }, { 1.5f, 0 }, { 1.5f, 40 }, { 2.5f, 41 } }, 6, { 0, 0.3, -0.3, 0 });
            const Mesh f = finer(m);
            for (std::size_t i = m.mVertices.size(); i < f.mVertices.size(); ++i)
                EXPECT_GT(std::hypot(f.mVertices[i].x(), f.mVertices[i].y()), 1.25);
            EXPECT_GT(f.mTriangles.size(), m.mTriangles.size());
        }

        TEST(NifFinerShapeTest, whatLiesOnARoundSideStaysOnIt)
        {
            Mesh m = lathe({ { 10, 0 }, { 10, 8 }, { 10, 16 } }, 8);
            // A buckle over the middle of one side, 0.2 out: the side would come 0.57 out.
            const osg::Vec3f out = onCircle(sPi / 8, 1, 0), across = onCircle(sPi / 8 + sPi / 2, 1, 0);
            Mesh buckle;
            for (const auto& [x, z] : { std::pair(-1.f, 6.f), std::pair(1.f, 6.f), std::pair(1.f, 10.f), std::pair(-1.f, 10.f) })
            {
                buckle.mVertices.push_back(out * 9.44f + across * x + osg::Vec3f(0, 0, z));
                buckle.mNormals.push_back(out);
                buckle.mUv.push_back({ 0, 0 });
            }
            buckle.quad(0, 1, 2, 3);
            const std::vector<FinerShape> r = finerShapes({ partOf(m), partOf(buckle) });
            ASSERT_FALSE(r[0].empty()); // the other sides
            const Mesh f = finer(m, r[0]);
            for (std::size_t i = m.mVertices.size(); i < f.mVertices.size(); ++i)
            {
                const osg::Vec3f& v = f.mVertices[i];
                if (std::abs(v * across) < 1 && v * out > 0 && v.z() > 6 && v.z() < 10)
                {
                    EXPECT_LT(v * out, 9.44f) << i;
                }
            }
        }

        TEST(NifFinerShapeTest, theLineOfAHardRimBendsUnlessItIsMeantToBeAngular)
        {
            const Mesh m = drum(10, 12, 20);
            EXPECT_GT(leastRadius(finer(m), 20), 11.8);
            FinerOptions angular;
            angular.mStraightLines = true;
            EXPECT_NEAR(leastRadius(finer(m, angular), 20), 12 * std::cos(sPi / 10), 0.01);
        }

        TEST(NifFinerShapeTest, aBladeShadedRoundGetsRealEdgesAndKeepsItsOutline)
        {
            FinerOptions weapon;
            weapon.mHardEdge = 85;
            const Mesh m = blade({ { 2.5f, 0 }, { 0, 0.5f }, { -2.5f, 0 }, { 0, -0.5f } });
            const FinerShape shape = finerShapes({ partOf(m) }, weapon).at(0);
            ASSERT_FALSE(shape.empty());
            for (const FinerVertex& v : shape.mAdded)
            {
                EXPECT_EQ(v.mA, v.mB);
                EXPECT_EQ(v.mOffset, osg::Vec3f());
                EXPECT_NEAR(v.mNormal.length(), 1, 1e-5);
            }
            EXPECT_EQ(shape.mTriangles.size(), m.mTriangles.size());
            EXPECT_LT(worstLight(m, false), 0.3); // the cut was lit from the side
            EXPECT_GT(worstLight(finer(m, shape), false), 0.97); // the ridge in the middle stays soft
        }

        TEST(NifFinerShapeTest, theFlatOfABladeEndsAtASteepBevel)
        {
            FinerOptions weapon;
            weapon.mHardEdge = 85;
            const Mesh m = blade(
                { { 2.25f, 0 }, { 2, 0.5f }, { -2, 0.5f }, { -2.25f, 0 }, { -2, -0.5f }, { 2, -0.5f } });
            EXPECT_LT(worstLight(m, true), 0.95);
            const Mesh f = finer(m, weapon);
            EXPECT_GT(worstLight(f, true), 0.999);
            for (const osg::Vec3f& v : f.mVertices)
                EXPECT_LE(std::abs(v.y()), 0.5f); // and does not swell
        }

        TEST(NifFinerShapeTest, aRoundHaftIsNoBlade)
        {
            FinerOptions weapon;
            weapon.mHardEdge = 85;
            const Mesh m = lathe({ { 2, 0 }, { 2, 10 }, { 2, 20 } }, 6);
            const FinerShape shape = finerShapes({ partOf(m) }, weapon).at(0);
            EXPECT_FALSE(shape.empty());
            for (const FinerVertex& v : shape.mAdded)
                EXPECT_NE(v.mA, v.mB);
        }

        TEST(NifFinerShapeTest, aHaftOfFourSidesBendsInTheHandAndASlabDoesNot)
        {
            FinerOptions hand;
            hand.mPostTilt = 47;
            const Mesh haft = lathe({ { 2, 0 }, { 2, 10 }, { 2, 20 } }, 4);
            EXPECT_TRUE(finerShapes({ partOf(haft) }).at(0).empty());
            EXPECT_GT(leastRadius(finer(haft, hand), 10), 1.6);
            Mesh slab = haft; // four times as wide as it is thick, its corners' normals still halfway
            const auto turn = [](osg::Vec3f& v) {
                v = osg::Vec3f((v.x() - v.y()) * 0.7071068f, (v.x() + v.y()) * 0.7071068f, v.z());
            };
            for (std::size_t i = 0; i < slab.mVertices.size(); ++i)
            {
                turn(slab.mVertices[i]);
                turn(slab.mNormals[i]);
                slab.mVertices[i].x() *= 4;
            }
            EXPECT_TRUE(finerShapes({ partOf(slab) }, hand).at(0).empty());
        }

        TEST(NifFinerShapeTest, aMeshTooBigForItsLimitOrBrokenStaysAsItIs)
        {
            Mesh m = lathe({ { 10, 0 }, { 10, 8 }, { 10, 16 } }, 8);
            FinerOptions small;
            small.mMaxVertices = m.mVertices.size() + 2;
            EXPECT_TRUE(finerShapes({ partOf(m) }, small).at(0).empty());
            const std::size_t good = m.mTriangles.size();
            m.mTriangles.insert(m.mTriangles.end(), { 0, 0, 1, 3, 500, 4 });
            m.mVertices[23].z() = std::nanf("");
            const FinerShape shape = finerShapes({ partOf(m) }).at(0);
            ASSERT_FALSE(shape.empty());
            // The two bad triangles go out as they came.
            const std::vector<unsigned short> tail(shape.mTriangles.end() - 6, shape.mTriangles.end());
            EXPECT_EQ(tail, (std::vector<unsigned short>{ 0, 0, 1, 3, 500, 4 }));
            EXPECT_GT(shape.mTriangles.size(), good);
            EXPECT_TRUE(finerShapes({}).empty());
        }

        TEST(NifFinerShapeTest, onlyAWeaponIsAWeaponInHand)
        {
            ASSERT_TRUE(finerWeaponInHand("meshes/w/w_iron_longsword.nif"));
            EXPECT_EQ(finerWeaponInHand("meshes/w/w_iron_longsword.nif")->mLevels, 2);
            EXPECT_FALSE(finerWeaponInHand("meshes/m/pick_apprentice_01.nif"));
            EXPECT_FALSE(finerWeaponInHand("meshes/a/a_steel_helmet.nif"));
        }
    }
}
