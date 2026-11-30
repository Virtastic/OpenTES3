#include <components/nif/cleanup.hpp>
#include <components/nif/controller.hpp>
#include <components/nif/data.hpp>
#include <components/nif/node.hpp>
#include <components/nif/property.hpp>

#include <gtest/gtest.h>

#include <chrono>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iostream>
#include <limits>

#include "node.hpp"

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
    }
}
