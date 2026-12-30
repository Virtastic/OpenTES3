#include <components/nif/cleanup.hpp>
#include <components/nif/controller.hpp>
#include <components/nif/data.hpp>
#include <components/nif/node.hpp>
#include <components/nif/property.hpp>

#include <gtest/gtest.h>

#include <chrono>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iostream>
#include <limits>

#include "node.hpp"

#ifdef OPENMW_HOSTTEST_OSG_MATRIX
#include <osg/Matrixf>
#endif

namespace Nif
{
    namespace
    {
        using namespace testing;

        constexpr VFS::Path::NormalizedView path("test.nif");

        // Builds a small MW-version file. Records are owned by the file, like the reader does.
        struct NifCleanupTest : Test
        {
            NIFFile mFile{ path };

            NifCleanupTest() { mFile.mVersion = NIFFile::VER_MW; }

            template <class T>
            T& add(RecordType type)
            {
                auto rec = std::make_unique<T>();
                T& ref = *rec;
                rec->mRecordType = type;
                rec->mRecordIndex = static_cast<unsigned>(mFile.mRecords.size());
                mFile.mRecords.push_back(std::move(rec));
                return ref;
            }

            void initAV(NiAVObject& obj)
            {
                Testing::init(obj);
                obj.mCollision = NiCollisionObjectPtr(nullptr);
            }

            NiNode& node(std::string name = {})
            {
                NiNode& n = add<NiNode>(RC_NiNode);
                initAV(n);
                n.mName = std::move(name);
                return n;
            }

            NiTriShapeData& data(std::vector<osg::Vec3f> verts, std::vector<unsigned short> tris)
            {
                NiTriShapeData& d = add<NiTriShapeData>(RC_NiTriShapeData);
                d.mVertices = std::move(verts);
                d.mNumVertices = static_cast<uint16_t>(d.mVertices.size());
                d.mTriangles = std::move(tris);
                d.mNumTriangles = static_cast<uint16_t>(d.mTriangles.size() / 3);
                return d;
            }

            NiTriShape& shape(NiTriShapeData* d)
            {
                NiTriShape& s = add<NiTriShape>(RC_NiTriShape);
                Testing::init(s);
                s.mCollision = NiCollisionObjectPtr(nullptr);
                s.mData = NiGeometryDataPtr(d);
                return s;
            }

            static void attach(NiNode& parent, NiAVObject& child)
            {
                parent.mChildren.emplace_back(&child);
                child.mParents.push_back(&parent);
            }

            static const std::vector<osg::Vec3f> quad()
            {
                return { { 0, 0, 0 }, { 1, 0, 0 }, { 1, 1, 0 }, { 0, 1, 0 } };
            }
        };

        TEST_F(NifCleanupTest, keepsCleanGeometryUntouched)
        {
            NiNode& root = node("root");
            NiTriShapeData& d = data(quad(), { 0, 1, 2, 0, 2, 3 });
            attach(root, shape(&d));
            mFile.mRoots.push_back(&root);

            const CleanupStats stats = cleanupFile(mFile);
            EXPECT_EQ(stats.total(), 0u);
            EXPECT_EQ(d.mTriangles, (std::vector<unsigned short>{ 0, 1, 2, 0, 2, 3 }));
            EXPECT_EQ(root.mChildren.size(), 1u);
        }

        TEST_F(NifCleanupTest, dropsDegenerateAndOutOfRangeTriangles)
        {
            NiNode& root = node("root");
            std::vector<osg::Vec3f> v = quad();
            v.push_back({ 1, 0, 0 }); // 4: same position as 1
            NiTriShapeData& d = data(v, { 0, 1, 2, /*repeat*/ 0, 0, 1, /*range*/ 0, 2, 9, /*coincident*/ 1, 4, 2, 0, 2, 3 });
            attach(root, shape(&d));
            mFile.mRoots.push_back(&root);

            const CleanupStats stats = cleanupFile(mFile);
            EXPECT_EQ(stats.mDegenerateTriangles, 3u);
            EXPECT_EQ(d.mTriangles, (std::vector<unsigned short>{ 0, 1, 2, 0, 2, 3 }));
            EXPECT_EQ(d.mNumTriangles, 2);
        }

        TEST_F(NifCleanupTest, detachesEmptyShapesAndUnnamedEmptyNodes)
        {
            NiNode& root = node("root");
            NiNode& holder = node(); // becomes empty once its only shape goes
            NiTriShapeData& bad = data(quad(), { 0, 0, 0 });
            NiTriShape& empty = shape(&bad);
            attach(holder, empty);
            attach(root, holder);
            NiTriShapeData& good = data(quad(), { 0, 1, 2 });
            attach(root, shape(&good));
            attach(root, node("AttachLight")); // named: an attach point, kept
            mFile.mRoots.push_back(&root);

            const CleanupStats stats = cleanupFile(mFile);
            EXPECT_EQ(stats.mEmptyShapes, 1u);
            EXPECT_EQ(stats.mEmptyNodes, 1u);
            ASSERT_EQ(root.mChildren.size(), 2u);
            EXPECT_EQ(root.mChildren[0]->mRecordType, RC_NiTriShape);
            EXPECT_EQ(root.mChildren[1]->mName, "AttachLight");
            EXPECT_TRUE(holder.mParents.empty());
        }

        TEST_F(NifCleanupTest, keepsBonesAndNodesWithExtraData)
        {
            NiNode& root = node("root");
            NiNode& bone = node();
            bone.mIsBone = true;
            attach(root, bone);
            mFile.mRoots.push_back(&root);

            EXPECT_EQ(cleanupFile(mFile).mEmptyNodes, 0u);
            EXPECT_EQ(root.mChildren.size(), 1u);
        }

        TEST_F(NifCleanupTest, removesNoNodesInFilesWithControllers)
        {
            NiNode& root = node("root");
            attach(root, node());
            NiKeyframeController& ctrl = add<NiKeyframeController>(RC_NiKeyframeController);
            Testing::init(static_cast<NiTimeController&>(ctrl));
            mFile.mRoots.push_back(&root);

            EXPECT_EQ(cleanupFile(mFile).mEmptyNodes, 0u);
            EXPECT_EQ(root.mChildren.size(), 1u);
        }

        TEST_F(NifCleanupTest, neverRemovesChildrenOfSwitchNodes)
        {
            NiSwitchNode& sw = add<NiSwitchNode>(RC_NiSwitchNode);
            initAV(sw);
            sw.mName = "switch";
            attach(sw, node());
            attach(sw, node());
            mFile.mRoots.push_back(&sw);

            EXPECT_EQ(cleanupFile(mFile).mEmptyNodes, 0u);
            EXPECT_EQ(sw.mChildren.size(), 2u);
        }

        TEST_F(NifCleanupTest, dropsPropertyRepeatedFromAncestor)
        {
            NiMaterialProperty& mat = add<NiMaterialProperty>(RC_NiMaterialProperty);
            mat.mController = NiTimeControllerPtr(nullptr);
            NiMaterialProperty& other = add<NiMaterialProperty>(RC_NiMaterialProperty);
            other.mController = NiTimeControllerPtr(nullptr);

            NiNode& root = node("root");
            root.mProperties.emplace_back(&mat);
            NiNode& mid = node("mid");
            mid.mProperties.emplace_back(&other); // overrides: the leaf's copy of mat is NOT redundant
            NiTriShapeData& d = data(quad(), { 0, 1, 2 });
            NiTriShape& leafA = shape(&d);
            leafA.mProperties.emplace_back(&mat);
            NiTriShape& leafB = shape(&d);
            leafB.mProperties.emplace_back(&mat);
            attach(root, leafA);
            attach(root, mid);
            attach(mid, leafB);
            mFile.mRoots.push_back(&root);

            EXPECT_EQ(cleanupFile(mFile).mRedundantProperties, 1u);
            EXPECT_TRUE(leafA.mProperties.empty());
            EXPECT_EQ(leafB.mProperties.size(), 1u);
        }

        TEST_F(NifCleanupTest, leavesNewerFormatsAlone)
        {
            mFile.mVersion = NIFFile::VER_OB;
            NiNode& root = node("root");
            NiTriShapeData& d = data(quad(), { 0, 0, 1 });
            attach(root, shape(&d));
            mFile.mRoots.push_back(&root);

            EXPECT_EQ(cleanupFile(mFile).total(), 0u);
            EXPECT_EQ(d.mTriangles.size(), 3u);
        }

        TEST_F(NifCleanupTest, isIdempotent)
        {
            NiNode& root = node("root");
            NiTriShapeData& d = data(quad(), { 0, 1, 2, 1, 1, 2 });
            attach(root, shape(&d));
            attach(root, node());
            mFile.mRoots.push_back(&root);

            EXPECT_NE(cleanupFile(mFile).total(), 0u);
            EXPECT_EQ(cleanupFile(mFile).total(), 0u);
        }

        // OT3-1015: the later copy of a triangle listed twice in the same winding goes; the back
        // face (the reverse winding) is a different triangle and stays.
        TEST_F(NifCleanupTest, dropsTheLaterCopyOfARepeatedTriangle)
        {
            NiNode& root = node("root");
            NiTriShapeData& d = data(quad(),
                { 0, 1, 2, /*copy*/ 0, 1, 2, 0, 2, 3, /*rotated copy*/ 2, 0, 1, /*back face*/ 0, 2, 1,
                    /*copy of the 2nd*/ 3, 0, 2 });
            attach(root, shape(&d));
            mFile.mRoots.push_back(&root);

            const CleanupStats stats = cleanupFile(mFile);
            EXPECT_EQ(stats.mRepeatedTriangles, 3u);
            EXPECT_EQ(stats.mDegenerateTriangles, 0u);
            EXPECT_EQ(d.mTriangles, (std::vector<unsigned short>{ 0, 1, 2, 0, 2, 3, 0, 2, 1 }));
            EXPECT_EQ(d.mNumTriangles, 3);
            EXPECT_EQ(cleanupFile(mFile).total(), 0u);
        }

        // A copy on split vertices (same position, normal, colour and UVs; another index) is the
        // same triangle; one whose UVs differ draws something else and stays. -0 equals +0.
        TEST_F(NifCleanupTest, aCopyOnEqualSplitVerticesGoesButNotOneWithOtherUVs)
        {
            NiNode& root = node("root");
            std::vector<osg::Vec3f> v = quad();
            v.push_back({ -0.f, 0, 0 }); // 4: vertex 0 again, all attributes equal
            v.push_back({ 1, 0, 0 }); // 5: vertex 1 again, other UV
            NiTriShapeData& d = data(v, { 0, 1, 2, /*same*/ 4, 1, 2, /*other uv*/ 0, 5, 2, 0, 2, 3 });
            d.mNormals.assign(v.size(), osg::Vec3f(0, 0, 1));
            d.mUVList = { { { 0, 0 }, { 1, 0 }, { 1, 1 }, { 0, 1 }, { 0, 0 }, { 0.5f, 0 } } };
            attach(root, shape(&d));
            mFile.mRoots.push_back(&root);

            EXPECT_EQ(cleanupFile(mFile).mRepeatedTriangles, 1u);
            EXPECT_EQ(d.mTriangles, (std::vector<unsigned short>{ 0, 1, 2, 0, 5, 2, 0, 2, 3 }));
        }

        TEST_F(NifCleanupTest, aCopyWithAnotherNormalOrColourStays)
        {
            NiNode& root = node("root");
            std::vector<osg::Vec3f> v = quad();
            v.push_back({ 0, 0, 0 }); // 4: vertex 0, other normal
            v.push_back({ 0, 0, 0 }); // 5: vertex 0, other colour
            NiTriShapeData& d = data(v, { 0, 1, 2, 4, 1, 2, 5, 1, 2 });
            d.mNormals.assign(v.size(), osg::Vec3f(0, 0, 1));
            d.mNormals[4] = osg::Vec3f(0, 1, 0);
            d.mColors.assign(v.size(), osg::Vec4f(1, 1, 1, 1));
            d.mColors[5] = osg::Vec4f(1, 1, 1, 0.5f);
            attach(root, shape(&d));
            mFile.mRoots.push_back(&root);

            EXPECT_EQ(cleanupFile(mFile).mRepeatedTriangles, 0u);
            EXPECT_EQ(d.mTriangles.size(), 9u);
        }

        // A NaN corner equals nothing, so it is never a copy.
        TEST_F(NifCleanupTest, aTriangleWithANanCornerIsNeverACopy)
        {
            NiNode& root = node("root");
            std::vector<osg::Vec3f> v = quad();
            const float nan = std::numeric_limits<float>::quiet_NaN();
            v.push_back({ nan, 0, 0 });
            NiTriShapeData& d = data(v, { 4, 1, 2, 4, 1, 2 });
            attach(root, shape(&d));
            mFile.mRoots.push_back(&root);

            EXPECT_EQ(cleanupFile(mFile).mRepeatedTriangles, 0u);
            EXPECT_EQ(d.mTriangles.size(), 6u);
        }

        // Never in a collision subtree, a skinned shape, a shape with two parents or data two
        // shapes use; a shape with a controller only loses copies on the very same indices.
        TEST_F(NifCleanupTest, repeatedTrianglesStayWhereTheRuleDoesNotReach)
        {
            const std::vector<unsigned short> twice{ 0, 1, 2, 0, 1, 2 };
            NiNode& root = node("root");
            NiNode& collision = add<NiNode>(RC_RootCollisionNode);
            initAV(collision);
            attach(root, collision);
            NiTriShapeData& inCollision = data(quad(), twice);
            attach(collision, shape(&inCollision));

            NiTriShapeData& skinned = data(quad(), twice);
            NiTriShape& skinnedShape = shape(&skinned);
            NiSkinInstance& skin = add<NiSkinInstance>(RC_NiSkinInstance);
            Testing::init(skin);
            skinnedShape.mSkin = NiSkinInstancePtr(&skin);
            attach(root, skinnedShape);

            NiTriShapeData& twoParents = data(quad(), twice);
            NiTriShape& sharedShape = shape(&twoParents);
            NiNode& a = node("a");
            NiNode& b = node("b");
            attach(root, a);
            attach(root, b);
            attach(a, sharedShape);
            attach(b, sharedShape);

            NiTriShapeData& sharedData = data(quad(), twice);
            attach(root, shape(&sharedData));
            attach(root, shape(&sharedData));

            std::vector<osg::Vec3f> v = quad();
            v.push_back({ 0, 0, 0 }); // 4: vertex 0 again
            NiTriShapeData& morphed = data(v, { 0, 1, 2, /*split copy*/ 4, 1, 2, /*same indices*/ 1, 2, 0 });
            NiTriShape& morphedShape = shape(&morphed);
            NiKeyframeController& ctrl = add<NiKeyframeController>(RC_NiKeyframeController);
            Testing::init(static_cast<NiTimeController&>(ctrl));
            morphedShape.mController = NiTimeControllerPtr(&ctrl);
            attach(root, morphedShape);
            mFile.mRoots.push_back(&root);

            EXPECT_EQ(cleanupFile(mFile).mRepeatedTriangles, 1u);
            EXPECT_EQ(inCollision.mTriangles, twice);
            EXPECT_EQ(skinned.mTriangles, twice);
            EXPECT_EQ(twoParents.mTriangles, twice);
            EXPECT_EQ(sharedData.mTriangles, twice);
            EXPECT_EQ(morphed.mTriangles, (std::vector<unsigned short>{ 0, 1, 2, 4, 1, 2 }));
        }

        // The retail cross-check: OMW_REPEATED_TRIS_DUMP is the file
        // `node server/tools/mesh-cost.mjs --data-dir <Data Files> --repeated-dump <file>` writes:
        // every retail shape the rule reaches, as the engine has it after the mesh fix list and the
        // degenerate rule, and the triangles the tool keeps. The C++ rule must keep exactly those,
        // and the time it takes over all of them is what it adds to loading every vanilla mesh once.
        TEST(NifCleanupRetail, dropRepeatedTrianglesMatchesTheToolOnEveryRetailShape)
        {
            const char* path = std::getenv("OMW_REPEATED_TRIS_DUMP");
            if (path == nullptr || *path == 0)
                GTEST_SKIP() << "OMW_REPEATED_TRIS_DUMP not set";
            std::ifstream in(path, std::ios::binary);
            ASSERT_TRUE(in) << path;
            const auto u8 = [&] { uint8_t v = 0; in.read(reinterpret_cast<char*>(&v), 1); return v; };
            const auto u32 = [&] { uint32_t v = 0; in.read(reinterpret_cast<char*>(&v), 4); return v; };
            const auto floats = [&](std::size_t n) {
                std::vector<float> v(n);
                in.read(reinterpret_cast<char*>(v.data()), static_cast<std::streamsize>(4 * n));
                return v;
            };
            const auto shorts = [&](std::size_t n) {
                std::vector<unsigned short> v(n);
                in.read(reinterpret_cast<char*>(v.data()), static_cast<std::streamsize>(2 * n));
                return v;
            };
            char magic[8];
            in.read(magic, 8);
            ASSERT_EQ(std::string(magic, 8), "OT3RTRI1");
            const uint32_t numShapes = u32();
            std::vector<NiTriShapeData> shapes(numShapes);
            std::vector<uint8_t> indicesOnly(numShapes);
            std::vector<std::vector<unsigned short>> expected(numShapes);
            std::size_t expectDropped = 0, tris = 0;
            for (uint32_t i = 0; i < numShapes; ++i)
            {
                NiTriShapeData& d = shapes[i];
                indicesOnly[i] = u8();
                const uint8_t has = u8();
                const uint32_t nv = u32(), uvSets = u32();
                const auto vec3 = [&](std::vector<osg::Vec3f>& out) {
                    const auto f = floats(3 * nv);
                    out.resize(nv);
                    for (uint32_t k = 0; k < nv; ++k)
                        out[k] = osg::Vec3f(f[3 * k], f[3 * k + 1], f[3 * k + 2]);
                };
                vec3(d.mVertices);
                if (has & 1)
                    vec3(d.mNormals);
                if (has & 2)
                {
                    const auto f = floats(4 * nv);
                    d.mColors.resize(nv);
                    for (uint32_t k = 0; k < nv; ++k)
                        d.mColors[k] = osg::Vec4f(f[4 * k], f[4 * k + 1], f[4 * k + 2], f[4 * k + 3]);
                }
                d.mUVList.resize(uvSets);
                for (auto& uv : d.mUVList)
                {
                    const auto f = floats(2 * nv);
                    uv.resize(nv);
                    for (uint32_t k = 0; k < nv; ++k)
                        uv[k] = osg::Vec2f(f[2 * k], f[2 * k + 1]);
                }
                d.mTriangles = shorts(u32());
                d.mNumTriangles = static_cast<uint16_t>(d.mTriangles.size() / 3);
                expected[i] = shorts(u32());
                tris += d.mNumTriangles;
                expectDropped += (d.mTriangles.size() - expected[i].size()) / 3;
            }
            ASSERT_TRUE(in) << "short dump";
            ASSERT_GT(numShapes, 1000u);

            std::size_t dropped = 0;
            const auto start = std::chrono::steady_clock::now();
            for (uint32_t i = 0; i < numShapes; ++i)
                dropped += dropRepeatedTriangles(shapes[i], indicesOnly[i] != 0);
            const double ms
                = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
            std::cout << "[ retail   ] " << numShapes << " shapes, " << tris << " triangles: " << dropped
                      << " repeated dropped in " << ms << " ms" << std::endl;
            EXPECT_EQ(dropped, expectDropped);
            for (uint32_t i = 0; i < numShapes; ++i)
                ASSERT_EQ(shapes[i].mTriangles, expected[i]) << "shape " << i;
        }

        // ------------------------------------------------------------------ OT3-1131: node collapse

        // A turn of `degrees` about z, then a tilt of `tilt` degrees about x (so every matrix
        // element is non-zero and rounding shows), a scale and a translation.
        NiTransform turned(float degrees, float scale, osg::Vec3f trans, float tilt = 0.f)
        {
            NiTransform t = NiTransform::getIdentity();
            const float r = degrees * 3.14159265f / 180.f, x = tilt * 3.14159265f / 180.f;
            const float z[3][3] = { { std::cos(r), -std::sin(r), 0 }, { std::sin(r), std::cos(r), 0 }, { 0, 0, 1 } };
            const float a[3][3] = { { 1, 0, 0 }, { 0, std::cos(x), -std::sin(x) }, { 0, std::sin(x), std::cos(x) } };
            for (int i = 0; i < 3; ++i)
                for (int j = 0; j < 3; ++j)
                    t.mRotation.mValues[i][j] = z[i][0] * a[0][j] + z[i][1] * a[1][j] + z[i][2] * a[2][j];
            t.mScale = scale;
            t.mTranslation = trans;
            return t;
        }

        struct NifCollapseTest : NifCleanupTest
        {
            template <class T>
            T& prop(RecordType type)
            {
                T& p = add<T>(type);
                p.mController = NiTimeControllerPtr(nullptr);
                p.mExtra = ExtraPtr(nullptr);
                return p;
            }

            NiTriShape& leaf()
            {
                return shape(&data(quad(), { 0, 1, 2, 0, 2, 3 }));
            }

#ifdef OPENMW_HOSTTEST_OSG_MATRIX
            // What NifBullet::BulletNifLoader::handleGeometry multiplies: the shape's transform, then
            // each parent's up to the root, with osg::Matrixf's own *= (linked from deps/src/osg).
            static osg::Matrixf collisionTransform(const NiAVObject& shape)
            {
                osg::Matrixf transform = shape.mTransform.toMatrix();
                for (const NiNode* p = shape.mParents.empty() ? nullptr : shape.mParents[0]; p != nullptr;
                     p = p->mParents.empty() ? nullptr : p->mParents[0])
                    transform *= p->mTransform.toMatrix();
                return transform;
            }
#endif
        };

        TEST_F(NifCollapseTest, aPropertyNodeOfShapesHandsThemToItsParent)
        {
            NiTexturingProperty& tex = prop<NiTexturingProperty>(RC_NiTexturingProperty);
            NiZBufferProperty& z = prop<NiZBufferProperty>(RC_NiZBufferProperty);
            NiMaterialProperty& mat = prop<NiMaterialProperty>(RC_NiMaterialProperty);
            NiMaterialProperty& own = prop<NiMaterialProperty>(RC_NiMaterialProperty);

            NiNode& root = node("root");
            NiTriShape& before = leaf();
            attach(root, before);
            NiNode& group = node("Box01"); // a name nothing looks up
            group.mProperties.emplace_back(&tex);
            group.mProperties.emplace_back(&z);
            group.mProperties.emplace_back(&mat);
            group.mTransform = turned(30.f, 1.25f, { 10.f, -4.f, 2.5f });
            NiTriShape& a = leaf();
            NiTriShape& b = leaf();
            b.mProperties.emplace_back(&own); // its own material still wins
            attach(group, a);
            attach(group, b);
            attach(root, group);
            NiTriShape& after = leaf();
            attach(root, after);
            mFile.mRoots.push_back(&root);

            EXPECT_EQ(cleanupFile(mFile).mCollapsedNodes, 1u);
            ASSERT_EQ(root.mChildren.size(), 4u);
            EXPECT_EQ(&root.mChildren[0].get(), &before);
            EXPECT_EQ(&root.mChildren[1].get(), &a);
            EXPECT_EQ(&root.mChildren[2].get(), &b);
            EXPECT_EQ(&root.mChildren[3].get(), &after);
            ASSERT_EQ(a.mProperties.size(), 3u);
            EXPECT_EQ(a.mProperties[0].getPtr(), &tex);
            EXPECT_EQ(a.mProperties[1].getPtr(), &z);
            EXPECT_EQ(a.mProperties[2].getPtr(), &mat);
            ASSERT_EQ(b.mProperties.size(), 3u);
            EXPECT_EQ(b.mProperties[2].getPtr(), &own);
            EXPECT_EQ(a.mParents, std::vector<NiNode*>{ &root });
            EXPECT_TRUE(group.mChildren.empty());
            EXPECT_EQ(a.mTransform.mScale, 1.f);
            EXPECT_NEAR(a.mTransform.mTranslation.x(), 10.f, 1e-6f);
            EXPECT_NEAR(a.mTransform.mRotation.mValues[0][0], 1.25f * std::cos(3.14159265f / 6), 1e-6f);
        }

#ifdef OPENMW_HOSTTEST_OSG_MATRIX
        // The point of multiplying in NifBullet's order: the collision of a collapsed file is the
        // same to the last bit, so the navmesh template still matches. A chain of three collapses
        // bottom up; awkward angles, scales and translations so rounding would show.
        TEST_F(NifCollapseTest, collisionTransformsStayBitIdentical)
        {
            NiNode& root = node("root");
            root.mTransform = turned(17.f, 0.9f, { 1234.567f, -89.01f, 3.3f }, 23.f);
            NiNode& outer = node("outer");
            outer.mTransform = turned(-41.3f, 1.37f, { 0.1f, 0.2f, -7.77f }, -61.f);
            NiNode& mid = node();
            mid.mTransform = turned(93.7f, 0.333f, { -5.5f, 12.25f, 0.003f }, 12.9f);
            NiNode& inner = node();
            inner.mTransform = turned(7.1f, 2.1f, { 3.f, -1.f, 9.99f }, 77.7f);
            std::vector<NiTriShape*> shapes;
            for (int i = 0; i < 3; ++i)
            {
                NiTriShape& s = leaf();
                s.mTransform = turned(11.f * (i + 1), 1.f + 0.07f * i, { 0.5f * i, -0.25f * i, 1.f / (i + 3) }, 31.f + 5.f * i);
                shapes.push_back(&s);
            }
            attach(inner, *shapes[0]);
            attach(inner, *shapes[1]);
            attach(mid, inner);
            attach(outer, mid);
            attach(outer, *shapes[2]);
            attach(root, outer);
            mFile.mRoots.push_back(&root);

            std::vector<osg::Matrixf> expected;
            for (const NiTriShape* s : shapes)
                expected.push_back(collisionTransform(*s));
            EXPECT_EQ(cleanupFile(mFile).mCollapsedNodes, 3u);
            ASSERT_EQ(root.mChildren.size(), 3u);
            for (std::size_t i = 0; i < shapes.size(); ++i)
            {
                EXPECT_EQ(shapes[i]->mParents, std::vector<NiNode*>{ &root });
                const osg::Matrixf got = collisionTransform(*shapes[i]);
                EXPECT_EQ(std::memcmp(got.ptr(), expected[i].ptr(), sizeof(float) * 16), 0) << "shape " << i;
            }
        }
#endif

        TEST_F(NifCollapseTest, aChildWithAnotherRecordOfANodeLevelPropertyKeepsTheNode)
        {
            NiTexturingProperty& tex = prop<NiTexturingProperty>(RC_NiTexturingProperty);
            NiTexturingProperty& other = prop<NiTexturingProperty>(RC_NiTexturingProperty);
            NiNode& root = node("root");
            NiNode& group = node();
            group.mProperties.emplace_back(&tex);
            NiTriShape& a = leaf();
            a.mProperties.emplace_back(&other); // osg would combine the two texture state sets unit by unit
            attach(group, a);
            attach(root, group);
            mFile.mRoots.push_back(&root);

            EXPECT_EQ(cleanupFile(mFile).mCollapsedNodes, 0u);
            EXPECT_EQ(&root.mChildren[0].get(), &group);
        }

        TEST_F(NifCollapseTest, nodesTheEngineLooksUpOrThatHoldNodesStay)
        {
            NiNode& root = node("root");
            const char* kept[] = { "AttachLight", "Bip01 Spine", "Bounding Box", "Tri Bip01 x", "ARROWBONE" };
            for (const char* name : kept)
            {
                NiNode& n = node(name);
                attach(n, leaf());
                attach(root, n);
            }
            NiNode& holder = node();
            NiNode& hidden = node();
            hidden.mFlags = 1; // hidden: its subtree is never drawn
            attach(hidden, leaf());
            attach(holder, hidden);
            attach(root, holder);
            mFile.mRoots.push_back(&root);

            EXPECT_EQ(cleanupFile(mFile).mCollapsedNodes, 0u);
            EXPECT_EQ(root.mChildren.size(), 6u);
        }

        TEST_F(NifCollapseTest, nothingCollapsesUnderTheSwitchOrInFilesWithControllersOrInCollision)
        {
            {
                NiNode& root = node("root");
                NiNode& n = node();
                attach(n, leaf());
                attach(root, n);
                mFile.mRoots.push_back(&root);
                CleanupOptions off;
                off.mCollapseNodes = false;
                EXPECT_EQ(cleanupFile(mFile, off).mCollapsedNodes, 0u);
                EXPECT_EQ(&root.mChildren[0].get(), &n);
                EXPECT_EQ(cleanupFile(mFile).mCollapsedNodes, 1u); // the same file, switch on
            }
            {
                NIFFile file{ path };
                file.mVersion = NIFFile::VER_MW;
                std::swap(mFile.mRecords, file.mRecords);
                mFile.mRoots.clear();
                NiNode& root = node("root");
                NiNode& rcn = add<NiNode>(RC_RootCollisionNode);
                initAV(rcn);
                NiNode& n = node();
                attach(n, leaf());
                attach(rcn, n);
                attach(root, rcn);
                mFile.mRoots.push_back(&root);
                EXPECT_EQ(cleanupFile(mFile).mCollapsedNodes, 0u);
                EXPECT_EQ(&rcn.mChildren[0].get(), &n);

                NiNode& m = node();
                attach(m, leaf());
                attach(root, m);
                NiKeyframeController& ctrl = add<NiKeyframeController>(RC_NiKeyframeController);
                Testing::init(static_cast<NiTimeController&>(ctrl));
                EXPECT_EQ(cleanupFile(mFile).mCollapsedNodes, 0u);
            }
        }

        TEST_F(NifCollapseTest, aShapeTwoNodesHoldStaysWhereItIs)
        {
            NiNode& root = node("root");
            NiNode& a = node();
            NiNode& b = node();
            NiTriShape& shared = leaf();
            attach(a, shared);
            attach(b, shared);
            attach(root, a);
            attach(root, b);
            mFile.mRoots.push_back(&root);

            EXPECT_EQ(cleanupFile(mFile).mCollapsedNodes, 0u);
            EXPECT_EQ(shared.mParents.size(), 2u);
        }

        // ------------------------------------------------------------------ OT3-1131: geometry repair

        struct NifRepairTest : NifCollapseTest
        {
            // root -> [RootCollisionNode -> a box shape, render shape]: the render shape feeds no collision.
            NiNode& renderOnlyRoot()
            {
                NiNode& root = node("root");
                NiNode& rcn = add<NiNode>(RC_RootCollisionNode);
                initAV(rcn);
                attach(rcn, leaf());
                attach(root, rcn);
                mFile.mRoots.push_back(&root);
                return root;
            }

            NiTriShapeData& withNormals(NiTriShapeData& d, osg::Vec3f n)
            {
                d.mNormals.assign(d.mVertices.size(), n);
                return d;
            }

            CleanupOptions repairOnly() const
            {
                CleanupOptions o;
                o.mCollapseNodes = false;
                return o;
            }
        };

        TEST_F(NifRepairTest, anInvertedNormalBecomesTheMeanOfItsFacesButNotOnAlphaShapes)
        {
            NiNode& root = node("root");
            NiTriShapeData& d = withNormals(data(quad(), { 0, 1, 2, 0, 2, 3 }), { 0, 0, 1 });
            d.mNormals[2] = { 0.f, 0.6f, -0.8f }; // away from both faces (+z)
            attach(root, shape(&d));
            NiTriShapeData& leafData = withNormals(data(quad(), { 0, 1, 2, 0, 2, 3 }), { 0, 0, 1 });
            leafData.mNormals[2] = { 0.f, 0.f, -1.f };
            NiTriShape& card = shape(&leafData);
            NiAlphaProperty& alpha = prop<NiAlphaProperty>(RC_NiAlphaProperty);
            alpha.mFlags = 0x200; // tested: a foliage card's normals may point away on purpose
            card.mProperties.emplace_back(&alpha);
            attach(root, card);
            mFile.mRoots.push_back(&root);

            EXPECT_EQ(cleanupFile(mFile, repairOnly()).mRepairedNormals, 1u);
            EXPECT_EQ(d.mNormals[2], osg::Vec3f(0, 0, 1));
            EXPECT_EQ(d.mNormals[0], osg::Vec3f(0, 0, 1));
            EXPECT_EQ(leafData.mNormals[2], osg::Vec3f(0, 0, -1));
        }

        TEST_F(NifRepairTest, aSliverGoesOnlyFromAShapeTheCollisionDoesNotRead)
        {
            // Triangle 1 has three distinct corners on one line.
            const std::vector<osg::Vec3f> v{ { 0, 0, 0 }, { 1, 0, 0 }, { 1, 1, 0 }, { 2, 0, 0 } };
            {
                NiNode& root = renderOnlyRoot();
                NiTriShapeData& d = data(v, { 0, 1, 2, 0, 1, 3 });
                attach(root, shape(&d));
                EXPECT_EQ(cleanupFile(mFile, repairOnly()).mSliverTriangles, 1u);
                EXPECT_EQ(d.mTriangles, (std::vector<unsigned short>{ 0, 1, 2 }));
                EXPECT_EQ(d.mNumTriangles, 1);
            }
            {
                NIFFile file{ path };
                std::swap(mFile.mRecords, file.mRecords);
                mFile.mRoots.clear();
                NiNode& root = node("root"); // no collision node: this shape is the collision
                NiTriShapeData& d = data(v, { 0, 1, 2, 0, 1, 3 });
                attach(root, shape(&d));
                mFile.mRoots.push_back(&root);
                EXPECT_EQ(cleanupFile(mFile, repairOnly()).mSliverTriangles, 0u);
                EXPECT_EQ(d.mTriangles.size(), 6u);
            }
        }

        TEST_F(NifRepairTest, aNormalThatIsNoNumberBecomesTheMeanOfItsFaces)
        {
            // OT3-2480, always on: such a normal draws black through any fog.
            const float nan = std::numeric_limits<float>::quiet_NaN();
            NiTriShapeData& d = withNormals(data(quad(), { 0, 1, 2, 0, 2, 3 }), { 0, 0, 1 });
            const osg::Vec3f good = d.mNormals[1];
            d.mNormals[0] = osg::Vec3f(nan, nan, nan);
            d.mNormals[2] = osg::Vec3f(0, std::numeric_limits<float>::infinity(), 0);
            root().mChildren = NiAVObjectList{ NiAVObjectPtr(&shape(d)) };
            CleanupOptions off;
            off.mRepairGeometry = false;
            EXPECT_EQ(cleanupFile(mFile, off).mRepairedNormals, 2u);
            for (const std::size_t i : { 0u, 2u })
                EXPECT_NEAR(std::abs(d.mNormals[i].z()), 1.f, 1e-5f);
            EXPECT_EQ(d.mNormals[1], good);
        }

        TEST_F(NifRepairTest, aHairlineSeamIsWeldedOntoTheLowerVertexAndOnlyThat)
        {
            NiNode& root = renderOnlyRoot();
            // Two quads side by side, modelled apart: the right one's left edge (4, 7) sits 0.004 u
            // off the left one's right edge (1, 2). A third quad's edge (8, 11) is 0.02 u off: apart.
            const std::vector<osg::Vec3f> v{ { 0, 0, 0 }, { 1, 0, 0 }, { 1, 1, 0 }, { 0, 1, 0 }, //
                { 1.004f, 0, 0 }, { 2, 0, 0 }, { 2, 1, 0 }, { 1.004f, 1, 0 }, //
                { 2.02f, 0, 0 }, { 3, 0, 0 }, { 3, 1, 0 }, { 2.02f, 1, 0 } };
            NiTriShapeData& d = data(v, { 0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11 });
            attach(root, shape(&d));

            EXPECT_EQ(cleanupFile(mFile, repairOnly()).mWeldedVertices, 2u);
            EXPECT_EQ(d.mVertices[4], d.mVertices[1]);
            EXPECT_EQ(d.mVertices[7], d.mVertices[2]);
            EXPECT_EQ(d.mVertices[1], osg::Vec3f(1, 0, 0));
            EXPECT_EQ(d.mVertices[8], osg::Vec3f(2.02f, 0, 0));
            EXPECT_EQ(d.mVertices[5], osg::Vec3f(2, 0, 0));
        }

        TEST_F(NifRepairTest, nothingIsRepairedUnderTheSwitchOff)
        {
            NiNode& root = renderOnlyRoot();
            NiTriShapeData& d = withNormals(data(quad(), { 0, 1, 2, 0, 2, 3 }), { 0, 0, 1 });
            d.mNormals[2] = { 0, 0, -1 };
            attach(root, shape(&d));
            CleanupOptions off;
            off.mRepairGeometry = false;
            EXPECT_EQ(cleanupFile(mFile, off).mRepairedNormals, 0u);
            EXPECT_EQ(d.mNormals[2], osg::Vec3f(0, 0, -1));
        }

        // ------------------------------------------------------------------ OT3-1131: foliage normals

        struct NifFoliageTest : NifRepairTest
        {
            // Cards (quads in the xz plane, facing -y) whose corners start at the given x offsets.
            NiTriShapeData& cards(std::vector<float> xs, float z = 0)
            {
                std::vector<osg::Vec3f> v;
                std::vector<unsigned short> t;
                for (float x : xs)
                {
                    const auto b = static_cast<unsigned short>(v.size());
                    v.insert(v.end(), { { x, 0, z }, { x + 2, 0, z }, { x + 2, 0, z + 2 }, { x, 0, z + 2 } });
                    t.insert(t.end(), { b, static_cast<unsigned short>(b + 1), static_cast<unsigned short>(b + 2), b,
                                          static_cast<unsigned short>(b + 2), static_cast<unsigned short>(b + 3) });
                }
                return withNormals(data(v, t), { 0, -1, 0 });
            }

            NiTriShape& leafShape(NiTriShapeData& d, bool alpha = true)
            {
                NiTriShape& s = shape(&d);
                if (alpha)
                {
                    NiAlphaProperty& a = prop<NiAlphaProperty>(RC_NiAlphaProperty);
                    a.mFlags = 0x200;
                    s.mProperties.emplace_back(&a);
                }
                return s;
            }

            CleanupOptions foliageOn() const
            {
                CleanupOptions o = repairOnly();
                o.mFoliageNormals = true;
                return o;
            }
        };

        TEST_F(NifFoliageTest, theCardsOfOneLeafClumpShadeAsARoundedCanopy)
        {
            mFile.mPath = VFS::Path::Normalized("meshes/f/flora_test_tree.nif");
            NiNode& root = node("root");
            NiTriShapeData& clump = cards({ 0, 1, 2 }); // overlapping cards: one clump, box x 0..4, z 0..2
            attach(root, leafShape(clump));
            NiTriShapeData& opaque = cards({ 0, 1, 2 });
            attach(root, leafShape(opaque, false));
            NiTriShapeData& apart = cards({ 0, 1, 100 }); // a card far from the others: two clumps
            attach(root, leafShape(apart));
            NiTriShapeData& two = cards({ 0, 1 }); // fewer than three cards
            attach(root, leafShape(two));
            mFile.mRoots.push_back(&root);

            EXPECT_EQ(cleanupFile(mFile, repairOnly()).mFoliageShapes, 0u); // off by default
            EXPECT_EQ(clump.mNormals[0], osg::Vec3f(0, -1, 0));
            EXPECT_EQ(cleanupFile(mFile, foliageOn()).mFoliageShapes, 1u);
            // Vertex 0 at (0, 0, 0), the box centre (2, 0, 1): the normal points from the centre to it.
            const osg::Vec3f want = osg::Vec3f(-2, 0, -1) / std::sqrt(5.f);
            EXPECT_NEAR(clump.mNormals[0].x(), want.x(), 1e-6f);
            EXPECT_NEAR(clump.mNormals[0].z(), want.z(), 1e-6f);
            EXPECT_EQ(opaque.mNormals[0], osg::Vec3f(0, -1, 0));
            EXPECT_EQ(apart.mNormals[0], osg::Vec3f(0, -1, 0));
            EXPECT_EQ(two.mNormals[0], osg::Vec3f(0, -1, 0));
        }

        TEST_F(NifFoliageTest, onlyFloraModelsGetFoliageNormals)
        {
            mFile.mPath = VFS::Path::Normalized("meshes/x/ex_banner.nif");
            NiNode& root = node("root");
            NiTriShapeData& clump = cards({ 0, 1, 2 });
            attach(root, leafShape(clump));
            mFile.mRoots.push_back(&root);
            EXPECT_EQ(cleanupFile(mFile, foliageOn()).mFoliageShapes, 0u);
        }
    }
}
