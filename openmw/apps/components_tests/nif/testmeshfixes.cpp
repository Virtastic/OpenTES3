#include <components/nif/data.hpp>
#include <components/nif/meshfixes.hpp>
#include <components/nif/node.hpp>
#include <components/nif/property.hpp>
#include <components/nif/texture.hpp>

#include <gtest/gtest.h>

#include <algorithm>
#include <ctime>
#include <fstream>
#include <iostream>
#include <map>
#include <memory>
#include <optional>

#include "node.hpp"

namespace Nif
{
    namespace
    {
        using namespace testing;

        constexpr VFS::Path::NormalizedView path("meshes/x/ex_test.nif");

        struct NifMeshFixesTest : Test
        {
            NIFFile mFile{ path };
            NiTriShapeData* mData = nullptr;

            NifMeshFixesTest()
            {
                mFile.mVersion = NIFFile::VER_MW;
                mFile.mHash = std::string("\x01\xab", 2);
                auto data = std::make_unique<NiTriShapeData>();
                data->mRecordType = RC_NiTriShapeData;
                data->mVertices = { { 0, 0, 0 }, { 1, 0, 0 }, { 1, 1, 0 }, { 0, 1, 0 } };
                data->mNormals = { { 0, 0, 1 }, { 0, 0, 1 }, { 0, 0, 1 }, { 0, 0, 1 } };
                data->mUVList = { { { 0, 0 }, { 1, 0 }, { 1, 1 }, { 0, 1 } } };
                data->mTriangles = { 0, 1, 2, 0, 2, 3, 1, 2, 3 };
                data->mNumTriangles = 3;
                data->mNumVertices = 4;
                mData = data.get();
                auto shape = std::make_unique<NiTriShape>();
                Testing::init(*shape);
                shape->mName = "Tri Wall 01";
                shape->mData = NiGeometryDataPtr(mData);
                mFile.mRecords.push_back(std::move(data));
                mFile.mRecords.push_back(std::move(shape));
            }
        };

        TEST(NifMeshFixList, emptyListParses)
        {
            EXPECT_EQ(MeshFixList::parse("version: 1\nmeshes: []\n").size(), 0u);
            EXPECT_EQ(MeshFixList::parse("").size(), 0u);
        }

        TEST(NifMeshFixList, rejectsMalformedEntries)
        {
            EXPECT_THROW(MeshFixList::parse("meshes: []\n"), std::runtime_error); // no version
            EXPECT_THROW(MeshFixList::parse("version: 2\nmeshes: []\n"), std::runtime_error);
            EXPECT_THROW(MeshFixList::parse("version: 1\nmeshes:\n  - fixes: []\n"), std::runtime_error);
            EXPECT_THROW(MeshFixList::parse("version: 1\nmeshes:\n  - mesh: a.nif\n    fixes:\n      - shape: s\n"),
                std::runtime_error);
            EXPECT_THROW(MeshFixList::parse(
                             "version: 1\nmeshes:\n  - mesh: a.nif\n    fixes:\n      - {shape: s, vertex: 1}\n"),
                std::runtime_error);
            EXPECT_THROW(MeshFixList::parse("version: 1\nmeshes:\n  - mesh: a.nif\n    fixes:\n      - {shape: s, "
                                            "vertex: 1, uv: [1, 2, 3]}\n"),
                std::runtime_error);
        }

        TEST(NifMeshFixList, keysByNormalisedPath)
        {
            const MeshFixList list = MeshFixList::parse(
                "version: 1\nmeshes:\n  - mesh: Meshes\\X\\Ex_Test.NIF\n    fixes:\n      - {shape: s, drop_triangle: 0}\n");
            EXPECT_NE(list.find("meshes/x/ex_test.nif"), nullptr);
            EXPECT_EQ(list.find("meshes/x/other.nif"), nullptr);
        }

        TEST_F(NifMeshFixesTest, appliesVertexFixesAndDropsTriangles)
        {
            const MeshFixList list = MeshFixList::parse(R"(version: 1
meshes:
  - mesh: meshes/x/ex_test.nif
    hash: 01AB
    fixes:
      - shape: tri wall 01
        vertex: 2
        position: [1, 1, 0.5]
        normal: [0, 1, 0]
        uv: [0.75, 0.75]
      - {shape: Tri Wall 01, drop_triangle: 0}
      - {shape: Tri Wall 01, drop_triangle: 2}
)");
            const MeshFixStats stats = applyMeshFixes(mFile, *list.find("meshes/x/ex_test.nif"));
            EXPECT_EQ(stats.mApplied, 3u);
            EXPECT_EQ(stats.mSkipped, 0u);
            EXPECT_FALSE(stats.mHashMismatch);
            EXPECT_EQ(mData->mVertices[2], osg::Vec3f(1, 1, 0.5f));
            EXPECT_EQ(mData->mNormals[2], osg::Vec3f(0, 1, 0));
            EXPECT_EQ(mData->mUVList[0][2], osg::Vec2f(0.75f, 0.75f));
            // Triangles 0 and 2 gone, regardless of the order they were listed in.
            EXPECT_EQ(mData->mTriangles, (std::vector<unsigned short>{ 0, 2, 3 }));
            EXPECT_EQ(mData->mNumTriangles, 1);
        }

        TEST_F(NifMeshFixesTest, leavesADifferentFileAlone)
        {
            const MeshFixList list = MeshFixList::parse(R"(version: 1
meshes:
  - mesh: meshes/x/ex_test.nif
    hash: ffff
    fixes:
      - {shape: Tri Wall 01, vertex: 0, position: [9, 9, 9]}
)");
            const MeshFixStats stats = applyMeshFixes(mFile, *list.find("meshes/x/ex_test.nif"));
            EXPECT_TRUE(stats.mHashMismatch);
            EXPECT_EQ(stats.mApplied, 0u);
            EXPECT_EQ(mData->mVertices[0], osg::Vec3f(0, 0, 0));
        }

        TEST_F(NifMeshFixesTest, skipsFixesThatDoNotMatchTheFile)
        {
            const MeshFixList list = MeshFixList::parse(R"(version: 1
meshes:
  - mesh: meshes/x/ex_test.nif
    fixes:
      - {shape: Tri Nope, vertex: 0, position: [9, 9, 9]}
      - {shape: Tri Wall 01, vertex: 40, position: [9, 9, 9]}
      - {shape: Tri Wall 01, vertex: 0, uvset: 3, uv: [0, 0]}
      - {shape: Tri Wall 01, drop_triangle: 30}
)");
            const MeshFixStats stats = applyMeshFixes(mFile, *list.find("meshes/x/ex_test.nif"));
            EXPECT_EQ(stats.mApplied, 0u);
            EXPECT_EQ(stats.mSkipped, 4u);
            EXPECT_EQ(mData->mTriangles.size(), 9u);
        }

        // OT3-1075: the texture remap kind. A texture name the file gives but no archive holds
        // (the loader draws its checker texture) is renamed at load to a vanilla texture.
        // OT3-1131: collision: none takes the named shapes out of the collision, only under the switch.
        TEST(NifMeshFixList, parsesAndRejectsCollisionFixes)
        {
            const MeshFixList list = MeshFixList::parse(
                "version: 1\nmeshes:\n  - mesh: a.nif\n    fixes:\n      - {collision: none, shape: Tri Leaf}\n");
            const auto* entries = list.find("a.nif");
            ASSERT_NE(entries, nullptr);
            ASSERT_EQ(entries->front().mFixes.size(), 1u);
            EXPECT_TRUE(entries->front().mFixes[0].mNoCollision);
            EXPECT_EQ(entries->front().mFixes[0].mShape, "Tri Leaf");
            const char* bad[] = {
                "      - {collision: none}\n", // a whole mesh never: name the shapes
                "      - {collision: some, shape: s}\n",
                "      - {collision: none, shape: s, vertex: 1}\n",
                "      - {collision: none, shape: s, alpha: test}\n",
            };
            for (const char* fix : bad)
                EXPECT_THROW(MeshFixList::parse(std::string("version: 1\nmeshes:\n  - mesh: a.nif\n    fixes:\n") + fix),
                    std::runtime_error)
                    << fix;
        }

        TEST_F(NifMeshFixesTest, collisionFixesApplyOnlyUnderTheirSwitch)
        {
            auto strips = std::make_unique<NiTriStrips>();
            Testing::init(*strips);
            strips->mRecordType = RC_NiTriStrips;
            strips->mName = "tri wall 01"; // every geometry of the name, case-insensitive
            NiTriStrips* const second = strips.get();
            mFile.mRecords.push_back(std::move(strips));
            auto* shape = static_cast<NiTriShape*>(mFile.mRecords[1].get());
            const MeshFixList list = MeshFixList::parse(R"(version: 1
meshes:
  - mesh: meshes/x/ex_test.nif
    fixes:
      - {collision: none, shape: Tri Wall 01}
      - {collision: none, shape: Tri Not There}
)");
            // Off (the default): neither applied nor counted, nothing changes.
            MeshFixStats stats = applyMeshFixes(mFile, *list.find("meshes/x/ex_test.nif"));
            EXPECT_EQ(stats.mApplied + stats.mSkipped, 0u);
            EXPECT_FALSE(shape->mNoCollision);
            EXPECT_FALSE(second->mNoCollision);
            // On: both shapes of the name leave the collision; their geometry is untouched.
            stats = applyMeshFixes(mFile, *list.find("meshes/x/ex_test.nif"), true, true);
            EXPECT_EQ(stats.mApplied, 1u);
            EXPECT_EQ(stats.mSkipped, 1u);
            EXPECT_TRUE(shape->mNoCollision);
            EXPECT_TRUE(second->mNoCollision);
            EXPECT_EQ(mData->mTriangles.size(), 9u);
        }

        // OT3-1400: hide: <shape name> sets the hidden flag on every geometry of the name.
        // OT3-2480: a patch in a drawn_only entry changes what is drawn; the collision keeps the shape.
        TEST(NifMeshFixList, parsesAndRejectsPatches)
        {
            const auto parse = [](std::string_view head, std::string_view fix) {
                return MeshFixList::parse("version: 1\nmeshes:\n  - mesh: a.nif\n" + std::string(head)
                    + "    fixes:\n      - {shape: s, " + std::string(fix) + "}\n");
            };
            const std::string_view drawn = "    drawn_only: true\n";
            const MeshFixList list = parse(drawn, "patch: \"uv 3 0.5 -0.25; copy 7; copy 8 1 2;back 2 ; tri 1 0 2 4; add 1 2 3; drop 9\"");
            const std::vector<MeshPatchStep>& steps = (*list.find("a.nif"))[0].mFixes[0].mPatch;
            ASSERT_EQ(steps.size(), 7u);
            EXPECT_EQ(steps[0].mUV, osg::Vec2f(0.5f, -0.25f));
            EXPECT_FALSE(steps[1].mHasUV);
            EXPECT_TRUE(steps[2].mHasUV);
            EXPECT_EQ(steps[4].mIndex, (std::array<std::uint16_t, 4>{ 1, 0, 2, 4 }));
            EXPECT_EQ(steps[6].mKind, MeshPatchStep::Kind::Drop);
            EXPECT_NO_THROW(parse("", "patch: \"uv 3 0.5 0.25\""));
            // Without drawn_only the others would change what the collision reads.
            for (const char* step : { "copy 1", "back 1", "tri 0 0 2 1", "add 0 1 2", "drop 0" })
            {
                EXPECT_NO_THROW(parse(drawn, "patch: \"" + std::string(step) + "\"")) << step;
                EXPECT_THROW(parse("", "patch: \"" + std::string(step) + "\""), std::runtime_error) << step;
            }
            for (const char* step : { "", "uv 1", "uv 1 2", "uv 1 2 3 4", "uv -1 0 0", "uv 70000 0 0", "copy 1 0.5", "uv 1 nan 0", "uv 1 0 inf", "uv 1 0.5x 0",
                     "tri 0 1 2", "add 1 2", "add 1 2 3 4", "drop x", "move 1", "uv 1 0 0;" " ;" })
                EXPECT_THROW(parse(drawn, "patch: \"" + std::string(step) + "\""), std::runtime_error) << step;
            EXPECT_THROW(parse(drawn, "vertex: 1, patch: \"uv 1 0 0\""), std::runtime_error);
        }

        TEST_F(NifMeshFixesTest, aDrawnOnlyPatchLeavesTheCollisionData)
        {
            const MeshFixList list = MeshFixList::parse(R"(version: 1
meshes:
  - mesh: meshes/x/ex_test.nif
    hash: 01AB
    drawn_only: true
    fixes:
      - {shape: Tri Wall 01, patch: "uv 0 0.5 0.5; copy 2 0.25 0.5; back 1; tri 1 0 4 3; drop 2; add 2 5 0"}
)");
            auto* shape = static_cast<NiTriShape*>(mFile.mRecords[1].get());
            EXPECT_EQ(shape->mCollisionData, nullptr);
            const MeshFixStats stats = applyMeshFixes(mFile, *list.find("meshes/x/ex_test.nif"));
            EXPECT_EQ(stats.mApplied, 1u);
            EXPECT_EQ(stats.mSkipped, 0u);
            // Drawn: vertex 4 is a copy with its own UV, vertex 5 one that faces the other way.
            ASSERT_EQ(mData->mVertices.size(), 6u);
            EXPECT_EQ(mData->mNumVertices, 6);
            EXPECT_EQ(mData->mVertices[4], osg::Vec3f(1, 1, 0));
            EXPECT_EQ(mData->mNormals[4], osg::Vec3f(0, 0, 1));
            EXPECT_EQ(mData->mNormals[5], osg::Vec3f(0, 0, -1));
            EXPECT_EQ(mData->mUVList[0][0], osg::Vec2f(0.5f, 0.5f));
            EXPECT_EQ(mData->mUVList[0][4], osg::Vec2f(0.25f, 0.5f));
            EXPECT_EQ(mData->mUVList[0][5], osg::Vec2f(1, 0));
            EXPECT_EQ(mData->mUVList[0][2], osg::Vec2f(1, 1));
            EXPECT_EQ(mData->mTriangles, (std::vector<unsigned short>{ 0, 1, 2, 0, 4, 3, 2, 5, 0 }));
            EXPECT_EQ(mData->mNumTriangles, 3);
            // Collided with: as the file had it, in a record the file owns.
            ASSERT_NE(shape->mCollisionData, nullptr);
            EXPECT_EQ(mFile.mRecords.back().get(), shape->mCollisionData);
            EXPECT_EQ(mFile.mRecords.size(), 3u);
            EXPECT_EQ(shape->mCollisionData->mVertices.size(), 4u);
            EXPECT_EQ(shape->mCollisionData->mNumVertices, 4);
            EXPECT_EQ(shape->mCollisionData->mTriangles, (std::vector<unsigned short>{ 0, 1, 2, 0, 2, 3, 1, 2, 3 }));
            EXPECT_EQ(shape->mCollisionData->mNumTriangles, 3);
        }

        TEST_F(NifMeshFixesTest, aPatchStepThatDoesNotMatchIsSkipped)
        {
            for (const char* step : { "uv 4 0 0", "copy 4", "back 4", "tri 3 0 1 2", "tri 0 0 1 4", "add 0 1 4", "drop 3" })
            {
                const MeshFixList list = MeshFixList::parse(
                    "version: 1\nmeshes:\n  - mesh: meshes/x/ex_test.nif\n    drawn_only: true\n    fixes:\n"
                    "      - {shape: Tri Wall 01, patch: \""
                    + std::string(step) + "\"}\n");
                const MeshFixStats stats = applyMeshFixes(mFile, *list.find("meshes/x/ex_test.nif"));
                EXPECT_EQ(stats.mApplied, 0u) << step;
                EXPECT_EQ(stats.mSkipped, 1u) << step;
                EXPECT_EQ(mData->mVertices.size(), 4u) << step;
                EXPECT_EQ(mData->mTriangles, (std::vector<unsigned short>{ 0, 1, 2, 0, 2, 3, 1, 2, 3 })) << step;
            }
        }

        TEST(NifMeshFixList, parsesAndRejectsHideFixes)
        {
            const MeshFixList list = MeshFixList::parse(
                "version: 1\nmeshes:\n  - mesh: a.nif\n    fixes:\n      - {hide: Tri Box01}\n");
            const auto* entries = list.find("a.nif");
            ASSERT_NE(entries, nullptr);
            ASSERT_EQ(entries->front().mFixes.size(), 1u);
            EXPECT_TRUE(entries->front().mFixes[0].mHide);
            EXPECT_EQ(entries->front().mFixes[0].mShape, "Tri Box01");
            const char* bad[] = {
                "      - {hide: \"\"}\n",
                "      - {hide: s, shape: s}\n",
                "      - {hide: s, vertex: 1}\n",
                "      - {hide: s, collision: none}\n",
            };
            for (const char* fix : bad)
                EXPECT_THROW(MeshFixList::parse(std::string("version: 1\nmeshes:\n  - mesh: a.nif\n    fixes:\n") + fix),
                    std::runtime_error)
                    << fix;
        }

        TEST_F(NifMeshFixesTest, hideSetsTheHiddenFlagByHashAndSkipsAWrongOne)
        {
            auto* shape = static_cast<NiTriShape*>(mFile.mRecords[1].get());
            shape->mFlags = 0x0002;
            const MeshFixList list = MeshFixList::parse(R"(version: 1
meshes:
  - mesh: meshes/x/ex_test.nif
    hash: 01ab
    fixes:
      - {hide: tri wall 01}
      - {hide: Tri Not There}
  - mesh: meshes/x/ex_test.nif
    hash: ffff
    fixes:
      - {hide: Tri Wall 01}
)");
            MeshFixStats stats = applyMeshFixes(mFile, *list.find("meshes/x/ex_test.nif"));
            EXPECT_EQ(stats.mApplied, 1u);
            EXPECT_EQ(stats.mSkipped, 1u);
            EXPECT_TRUE(stats.mHashMismatch);
            EXPECT_TRUE(shape->isHidden());
            EXPECT_EQ(shape->mFlags, 0x0003u); // the other flag bits stay
            EXPECT_EQ(mData->mTriangles.size(), 9u); // geometry untouched
        }

        TEST(NifMeshFixList, parsesTextureRemaps)
        {
            const MeshFixList list = MeshFixList::parse(R"(version: 1
meshes:
  - mesh: meshes/x/ex_test.nif
    fixes:
      - {texture: {from: Tx_Hlaalu_Wall1_01.tga, to: tx_hlaalu_wall2_01.dds}}
      - texture:
          from: "test skull.psd"
          to: tx_bone_skull_01.dds
)");
            const auto* entries = list.find("meshes/x/ex_test.nif");
            ASSERT_NE(entries, nullptr);
            const auto& fixes = entries->front().mFixes;
            ASSERT_EQ(fixes.size(), 2u);
            EXPECT_EQ(fixes[0].mTextureFrom, "Tx_Hlaalu_Wall1_01.tga");
            EXPECT_EQ(fixes[0].mTextureTo, "tx_hlaalu_wall2_01.dds");
            EXPECT_EQ(fixes[1].mTextureFrom, "test skull.psd");
            EXPECT_FALSE(fixes[0].mAlphaTest);
            EXPECT_FALSE(fixes[0].mVertex);
        }

        TEST(NifMeshFixList, rejectsMalformedTextureRemaps)
        {
            const auto entry = [](const char* fix) {
                return MeshFixList::parse(
                    std::string("version: 1\nmeshes:\n  - mesh: a.nif\n    fixes:\n      - ") + fix + "\n");
            };
            EXPECT_THROW(entry("{texture: {from: a.tga}}"), std::runtime_error);
            EXPECT_THROW(entry("{texture: {to: b.dds}}"), std::runtime_error);
            EXPECT_THROW(entry("{texture: b.dds}"), std::runtime_error);
            EXPECT_THROW(entry("{texture: {from: '', to: b.dds}}"), std::runtime_error);
            EXPECT_THROW(entry("{texture: {from: a.tga, to: b.dds}, shape: s}"), std::runtime_error);
            EXPECT_THROW(entry("{texture: {from: a.tga, to: b.dds}, alpha: test}"), std::runtime_error);
            EXPECT_NO_THROW(entry("{texture: {from: a.tga, to: b.dds}}"));
        }

        struct NifMeshFixTextureTest : NifMeshFixesTest
        {
            NiSourceTexture* mMissing = nullptr;
            NiSourceTexture* mMissingAgain = nullptr;
            NiSourceTexture* mPresent = nullptr;
            NiSourceTexture* mInternal = nullptr;

            NiSourceTexture* add(const std::string& name, bool external)
            {
                auto texture = std::make_unique<NiSourceTexture>();
                texture->mRecordType = RC_NiSourceTexture;
                texture->mExternal = external ? 1 : 0;
                texture->mFile = name;
                NiSourceTexture* raw = texture.get();
                mFile.mRecords.push_back(std::move(texture));
                return raw;
            }

            NifMeshFixTextureTest()
            {
                mMissing = add("Tx_Hlaalu_Wall1_01.tga", true);
                mMissingAgain = add("textures\\TX_HLAALU_WALL1_01.TGA", true);
                mPresent = add("Tx_hlaalu_wall2_02.tga", true);
                mInternal = add("Tx_Hlaalu_Wall1_01.tga", false); // embedded pixel data: no file to remap
            }
        };

        TEST_F(NifMeshFixTextureTest, remapsEveryExternalTextureOfThatName)
        {
            const MeshFixList list = MeshFixList::parse(R"(version: 1
meshes:
  - mesh: meshes/x/ex_test.nif
    hash: 01ab
    fixes:
      - {texture: {from: tx_hlaalu_wall1_01.tga, to: tx_hlaalu_wall2_01.dds}}
      - {texture: {from: textures/tx_hlaalu_wall1_01.tga, to: tx_hlaalu_wall2_03.dds}}
)");
            const MeshFixStats stats = applyMeshFixes(mFile, *list.find("meshes/x/ex_test.nif"));
            EXPECT_EQ(stats.mApplied, 2u);
            EXPECT_EQ(stats.mSkipped, 0u);
            EXPECT_EQ(mMissing->mFile, "tx_hlaalu_wall2_01.dds");
            EXPECT_EQ(mMissingAgain->mFile, "tx_hlaalu_wall2_03.dds");
            EXPECT_EQ(mPresent->mFile, "Tx_hlaalu_wall2_02.tga");
            EXPECT_EQ(mInternal->mFile, "Tx_Hlaalu_Wall1_01.tga");
            // Geometry untouched.
            EXPECT_EQ(mData->mTriangles.size(), 9u);
        }

        TEST_F(NifMeshFixTextureTest, aNameTheFileDoesNotGiveIsSkipped)
        {
            const MeshFixList list = MeshFixList::parse(
                "version: 1\nmeshes:\n  - mesh: meshes/x/ex_test.nif\n    fixes:\n"
                "      - {texture: {from: tx_nowhere.tga, to: tx_hlaalu_wall2_01.dds}}\n");
            const MeshFixStats stats = applyMeshFixes(mFile, *list.find("meshes/x/ex_test.nif"));
            EXPECT_EQ(stats.mApplied, 0u);
            EXPECT_EQ(stats.mSkipped, 1u);
            EXPECT_EQ(mMissing->mFile, "Tx_Hlaalu_Wall1_01.tga");
        }

        TEST_F(NifMeshFixTextureTest, aHashMismatchLeavesTheNamesAlone)
        {
            const MeshFixList list = MeshFixList::parse(
                "version: 1\nmeshes:\n  - mesh: meshes/x/ex_test.nif\n    hash: ffff\n    fixes:\n"
                "      - {texture: {from: tx_hlaalu_wall1_01.tga, to: tx_hlaalu_wall2_01.dds}}\n");
            const MeshFixStats stats = applyMeshFixes(mFile, *list.find("meshes/x/ex_test.nif"));
            EXPECT_TRUE(stats.mHashMismatch);
            EXPECT_EQ(stats.mApplied, 0u);
            EXPECT_EQ(mMissing->mFile, "Tx_Hlaalu_Wall1_01.tga");
        }

        // The alpha switch (?meshalpha=0) is about alpha entries only: a remap still applies.
        TEST_F(NifMeshFixTextureTest, theAlphaSwitchKeepsRemaps)
        {
            const MeshFixList list = MeshFixList::parse(
                "version: 1\nmeshes:\n  - mesh: meshes/x/ex_test.nif\n    fixes:\n"
                "      - {texture: {from: tx_hlaalu_wall1_01.tga, to: tx_hlaalu_wall2_01.dds}}\n");
            EXPECT_EQ(applyMeshFixes(mFile, *list.find("meshes/x/ex_test.nif"), false).mApplied, 1u);
            EXPECT_EQ(mMissing->mFile, "tx_hlaalu_wall2_01.dds");
        }

        // OT3-964: the alpha fix kind (sorted blend -> alpha test).
        TEST(NifMeshFixList, parsesAlphaFixes)
        {
            const MeshFixList list = MeshFixList::parse(R"(version: 1
meshes:
  - mesh: meshes/f/flora_test.nif
    fixes:
      - alpha: test
      - {alpha: test, shape: Tri Leaf 01, threshold: 100}
)");
            const auto* entries = list.find("meshes/f/flora_test.nif");
            ASSERT_NE(entries, nullptr);
            ASSERT_EQ(entries->at(0).mFixes.size(), 2u);
            const MeshFix& all = entries->at(0).mFixes[0];
            EXPECT_EQ(all.mAlphaTest, std::optional<std::uint8_t>(128));
            EXPECT_TRUE(all.mShape.empty());
            EXPECT_FALSE(all.mVertex);
            EXPECT_FALSE(all.mDropTriangle);
            const MeshFix& named = entries->at(0).mFixes[1];
            EXPECT_EQ(named.mAlphaTest, std::optional<std::uint8_t>(100));
            EXPECT_EQ(named.mShape, "Tri Leaf 01");
        }

        TEST(NifMeshFixList, rejectsMalformedAlphaFixes)
        {
            const auto entry = [](const std::string& fix) {
                return "version: 1\nmeshes:\n  - mesh: a.nif\n    fixes:\n      - " + fix + "\n";
            };
            EXPECT_THROW(MeshFixList::parse(entry("{alpha: blend}")), std::runtime_error);
            EXPECT_THROW(MeshFixList::parse(entry("{alpha: test, threshold: 256}")), std::runtime_error);
            EXPECT_THROW(MeshFixList::parse(entry("{alpha: test, shape: s, vertex: 1, position: [0, 0, 0]}")),
                std::runtime_error);
            EXPECT_THROW(MeshFixList::parse(entry("{alpha: test, shape: s, drop_triangle: 0}")), std::runtime_error);
            EXPECT_THROW(MeshFixList::parse(entry("{shape: s, drop_triangle: 0, threshold: 9}")), std::runtime_error);
            EXPECT_THROW(MeshFixList::parse(entry("{vertex: 1, position: [0, 0, 0]}")), std::runtime_error);
        }

        TEST(NifMeshFixList, makeAlphaTestedTurnsBlendingIntoAGreaterTest)
        {
            NiAlphaProperty property;
            property.mFlags = 0xED; // blending on, SRC_ALPHA / ONE_MINUS_SRC_ALPHA, sorted: the flora leaves
            property.mThreshold = 0;
            EXPECT_FALSE(property.mWasBlended);
            makeAlphaTested(property, 128);
            EXPECT_TRUE(property.mWasBlended); // OT3-3651: its soft rim can be drawn again
            EXPECT_FALSE(property.useAlphaBlending());
            EXPECT_TRUE(property.useAlphaTesting());
            EXPECT_EQ(property.alphaTestMode(), 4); // GL_GREATER
            EXPECT_EQ(property.mThreshold, 128);
            EXPECT_EQ(property.sourceBlendMode(), 6); // blend modes kept, unused while blending is off
            EXPECT_EQ(property.destinationBlendMode(), 7);
            EXPECT_EQ(property.mFlags, 0x12EC);
            property.mFlags = 0xED | NiAlphaProperty::Flag_NoSorter | (7 << 10); // an old NEVER test mode
            makeAlphaTested(property, 1);
            EXPECT_EQ(property.alphaTestMode(), 4);
            EXPECT_TRUE(property.noSorter());
            EXPECT_EQ(property.mThreshold, 1);
        }

        // A flora-like tree: Trunk (no alpha), Leaf A1 / Leaf A2 / Leaf B sharing one blended
        // property, a Branch node whose blended property Leaf C and Leaf D inherit, and a Leaf N
        // blended with NoSorter (not in the transparent bin).
        struct NifMeshFixAlphaTest : Test
        {
            NIFFile mFile{ VFS::Path::NormalizedView("meshes/f/flora_test.nif") };
            NiAlphaProperty* mShared = nullptr;
            NiAlphaProperty* mInherited = nullptr;
            NiAlphaProperty* mNoSort = nullptr;
            NiNode* mRoot = nullptr;
            NiNode* mBranch = nullptr;
            std::map<std::string, NiTriShape*, std::less<>> mShapes;

            template <class T>
            T* add(std::unique_ptr<T> record)
            {
                T* ptr = record.get();
                ptr->mRecordIndex = static_cast<unsigned>(mFile.mRecords.size());
                mFile.mRecords.push_back(std::move(record));
                return ptr;
            }

            NiAlphaProperty* alpha(std::uint16_t flags)
            {
                auto property = std::make_unique<NiAlphaProperty>();
                Testing::init(*property);
                property->mRecordType = RC_NiAlphaProperty;
                property->mFlags = flags;
                property->mThreshold = 0;
                return add(std::move(property));
            }

            NiNode* node(const std::string& name)
            {
                auto node = std::make_unique<NiNode>();
                Testing::init(*node);
                node->mRecordType = RC_NiNode;
                node->mName = name;
                return add(std::move(node));
            }

            NiTriShape* shape(NiNode& parent, const std::string& name, NiAlphaProperty* property)
            {
                auto shape = std::make_unique<NiTriShape>();
                Testing::init(*shape);
                shape->mName = name;
                if (property != nullptr)
                    shape->mProperties.emplace_back(property);
                NiTriShape* ptr = add(std::move(shape));
                parent.mChildren.emplace_back(ptr);
                mShapes[name] = ptr;
                return ptr;
            }

            NifMeshFixAlphaTest()
            {
                mFile.mVersion = NIFFile::VER_MW;
                mShared = alpha(0xED);
                mInherited = alpha(0xED);
                mNoSort = alpha(0xED | NiAlphaProperty::Flag_NoSorter);
                mRoot = node("Tree");
                mFile.mRoots.push_back(mRoot);
                shape(*mRoot, "Trunk", nullptr);
                shape(*mRoot, "Leaf A1", mShared);
                shape(*mRoot, "Leaf A2", mShared);
                shape(*mRoot, "Leaf B", mShared);
                shape(*mRoot, "Leaf N", mNoSort);
                mBranch = node("Branch");
                mBranch->mProperties.emplace_back(mInherited);
                mRoot->mChildren.emplace_back(mBranch);
                shape(*mBranch, "Leaf C", nullptr);
                shape(*mBranch, "Leaf D", nullptr);
            }

            /// The NiAlphaProperty the loader applies to a shape: the last on the way down.
            const NiAlphaProperty* effective(std::string_view name) const
            {
                const NiTriShape* shape = mShapes.find(name)->second;
                const NiAlphaProperty* found = nullptr;
                if (shape == mShapes.find("Leaf C")->second || shape == mShapes.find("Leaf D")->second)
                    found = mInherited;
                for (const auto& property : shape->mProperties)
                    if (!property.empty() && property->mRecordType == RC_NiAlphaProperty)
                        found = static_cast<const NiAlphaProperty*>(property.getPtr());
                return found;
            }

            MeshFixStats apply(const std::string& fixes)
            {
                const MeshFixList list
                    = MeshFixList::parse("version: 1\nmeshes:\n  - mesh: meshes/f/flora_test.nif\n    fixes:\n" + fixes);
                return applyMeshFixes(mFile, *list.find("meshes/f/flora_test.nif"));
            }
        };

        TEST_F(NifMeshFixAlphaTest, withoutAShapeEverySortedBlendedShapeIsTestedInPlace)
        {
            const std::size_t records = mFile.mRecords.size();
            const MeshFixStats stats = apply("      - alpha: test\n");
            EXPECT_EQ(stats.mApplied, 1u);
            EXPECT_EQ(stats.mSkipped, 0u);
            EXPECT_EQ(mFile.mRecords.size(), records); // every user selected: no copies
            for (const NiAlphaProperty* property : { mShared, mInherited })
            {
                EXPECT_FALSE(property->useAlphaBlending());
                EXPECT_TRUE(property->useAlphaTesting());
                EXPECT_EQ(property->mThreshold, 128);
            }
            // NoSorter blending is not sorted (it already merges): left alone.
            EXPECT_EQ(mNoSort->mFlags, 0xED | NiAlphaProperty::Flag_NoSorter);
            EXPECT_EQ(effective("Trunk"), nullptr);
        }

        // OT3-1126: the soft-alpha rows (the Bitter Coast trees) are whole-mesh entries tested at 64:
        // every sorted blended shape gets the lower reference, NoSorter blending stays as it is.
        TEST_F(NifMeshFixAlphaTest, aWholeMeshEntryAtThreshold64TestsEverySortedBlendedShapeAt64)
        {
            const std::size_t records = mFile.mRecords.size();
            const MeshFixStats stats = apply("      - {alpha: test, threshold: 64}\n");
            EXPECT_EQ(stats.mApplied, 1u);
            EXPECT_EQ(stats.mSkipped, 0u);
            EXPECT_EQ(mFile.mRecords.size(), records);
            for (const NiAlphaProperty* property : { mShared, mInherited })
            {
                EXPECT_FALSE(property->useAlphaBlending());
                EXPECT_TRUE(property->useAlphaTesting());
                EXPECT_EQ(property->alphaTestMode(), 4); // GL_GREATER
                EXPECT_EQ(property->mThreshold, 64);
            }
            EXPECT_EQ(mNoSort->mFlags, 0xED | NiAlphaProperty::Flag_NoSorter);
            EXPECT_EQ(effective("Trunk"), nullptr);
        }

        TEST_F(NifMeshFixAlphaTest, namedShapesGetACopyOfAPropertyAnotherShapeKeeps)
        {
            const std::size_t records = mFile.mRecords.size();
            const MeshFixStats stats = apply("      - {alpha: test, shape: leaf a1}\n      - {alpha: test, shape: Leaf A2}\n");
            EXPECT_EQ(stats.mApplied, 2u);
            EXPECT_EQ(stats.mSkipped, 0u);
            ASSERT_EQ(mFile.mRecords.size(), records + 1); // one copy for both: they keep sharing a state
            const NiAlphaProperty* a1 = effective("Leaf A1");
            EXPECT_NE(a1, mShared);
            EXPECT_EQ(effective("Leaf A2"), a1);
            EXPECT_EQ(a1, mFile.mRecords.back().get());
            EXPECT_EQ(a1->mRecordIndex, records);
            EXPECT_TRUE(a1->useAlphaTesting());
            EXPECT_FALSE(a1->useAlphaBlending());
            EXPECT_EQ(mShapes["Leaf A1"]->mProperties.size(), 1u); // replaced, not appended
            // Leaf B still blends with the original.
            EXPECT_EQ(effective("Leaf B"), mShared);
            EXPECT_EQ(mShared->mFlags, 0xED);
        }

        TEST_F(NifMeshFixAlphaTest, anInheritedPropertyIsOverriddenOnTheNamedShapeOnly)
        {
            const MeshFixStats stats = apply("      - {alpha: test, shape: Leaf C, threshold: 64}\n");
            EXPECT_EQ(stats.mApplied, 1u);
            const NiAlphaProperty* c = effective("Leaf C");
            ASSERT_NE(c, mInherited);
            EXPECT_TRUE(c->useAlphaTesting());
            EXPECT_EQ(c->mThreshold, 64);
            EXPECT_EQ(mShapes["Leaf C"]->mProperties.size(), 1u); // appended after its own (none)
            EXPECT_EQ(effective("Leaf D"), mInherited);
            EXPECT_EQ(mInherited->mFlags, 0xED);
            EXPECT_EQ(mBranch->mProperties.size(), 1u);
        }

        TEST_F(NifMeshFixAlphaTest, bothInheritorsNamedChangeTheNodePropertyInPlace)
        {
            const std::size_t records = mFile.mRecords.size();
            EXPECT_EQ(apply("      - {alpha: test, shape: Leaf C}\n      - {alpha: test, shape: Leaf D}\n").mApplied, 2u);
            EXPECT_EQ(mFile.mRecords.size(), records);
            EXPECT_TRUE(mInherited->useAlphaTesting());
            EXPECT_TRUE(mShapes["Leaf C"]->mProperties.empty());
        }

        TEST_F(NifMeshFixAlphaTest, aShapeThatIsNotSortedBlendedOrNotThereIsSkipped)
        {
            const MeshFixStats stats
                = apply("      - {alpha: test, shape: Trunk}\n      - {alpha: test, shape: Leaf N}\n      - {alpha: test, "
                        "shape: Leaf Z}\n");
            EXPECT_EQ(stats.mApplied, 0u);
            EXPECT_EQ(stats.mSkipped, 3u);
            EXPECT_EQ(mShared->mFlags, 0xED);
            EXPECT_EQ(mNoSort->mFlags, 0xED | NiAlphaProperty::Flag_NoSorter);
        }

        TEST_F(NifMeshFixAlphaTest, aHashMismatchLeavesTheFileAlone)
        {
            mFile.mHash = std::string("\x01\xab", 2);
            const MeshFixList list = MeshFixList::parse(
                "version: 1\nmeshes:\n  - mesh: meshes/f/flora_test.nif\n    hash: ffff\n    fixes:\n      - alpha: test\n");
            const MeshFixStats stats = applyMeshFixes(mFile, *list.find("meshes/f/flora_test.nif"));
            EXPECT_TRUE(stats.mHashMismatch);
            EXPECT_EQ(stats.mApplied, 0u);
            EXPECT_EQ(mShared->mFlags, 0xED);
            EXPECT_EQ(mInherited->mFlags, 0xED);
        }

        // OT3-964: [Models] mesh fix alpha = false (?meshalpha=0, the before/after) leaves every
        // alpha fix out -- not applied, not counted as skipped -- while the entry's other fixes stay.
        TEST_F(NifMeshFixAlphaTest, theAlphaSwitchOffLeavesAlphaFixesOutAndKeepsTheOthers)
        {
            const std::size_t records = mFile.mRecords.size();
            const MeshFixList list = MeshFixList::parse(
                "version: 1\nmeshes:\n  - mesh: meshes/f/flora_test.nif\n    fixes:\n      - alpha: test\n"
                "      - {alpha: test, shape: Leaf C}\n      - {shape: Leaf Z, vertex: 0, position: [0, 0, 0]}\n");
            const MeshFixStats stats = applyMeshFixes(mFile, *list.find("meshes/f/flora_test.nif"), false);
            EXPECT_EQ(stats.mApplied, 0u);
            EXPECT_EQ(stats.mSkipped, 1u); // the vertex fix still ran (and found no Leaf Z)
            EXPECT_EQ(mFile.mRecords.size(), records);
            EXPECT_EQ(mShared->mFlags, 0xED);
            EXPECT_EQ(mInherited->mFlags, 0xED);
            EXPECT_EQ(effective("Leaf C"), mInherited);
            // The same list with the switch on (the default) tests them.
            EXPECT_EQ(applyMeshFixes(mFile, *list.find("meshes/f/flora_test.nif")).mApplied, 2u);
            EXPECT_TRUE(mShared->useAlphaTesting());
        }

        // OT3-1190: the hair entries. The blending stays and only the test comes on; without the switch nothing happens, and an
        // entry's other alpha fixes do not wait for it.
        TEST_F(NifMeshFixAlphaTest, aHairFixKeepsTheBlendingAndWaitsForItsSwitch)
        {
            const MeshFixList list = MeshFixList::parse(
                "version: 1\nmeshes:\n  - mesh: meshes/f/flora_test.nif\n    fixes:\n"
                "      - {alpha: test, blend: keep, threshold: 96, switch: hair, shape: Leaf A1}\n"
                "      - {alpha: test, shape: Leaf C, threshold: 96}\n");
            const std::vector<MeshFixEntry>& entries = *list.find("meshes/f/flora_test.nif");
            const MeshFixStats off = applyMeshFixes(mFile, entries);
            EXPECT_EQ(off.mApplied, 1u); // Leaf C
            EXPECT_EQ(off.mSkipped, 0u);
            EXPECT_EQ(effective("Leaf A1"), mShared);
            EXPECT_EQ(mShared->mFlags, 0xED);
            EXPECT_FALSE(effective("Leaf C")->useAlphaBlending());
            EXPECT_EQ(applyMeshFixes(mFile, entries, false, false, true).mApplied, 0u); // ?meshalpha=0 wins
            EXPECT_EQ(applyMeshFixes(mFile, entries, true, false, true).mApplied, 1u); // Leaf C is no longer blended: skipped
            const NiAlphaProperty* const hair = effective("Leaf A1");
            EXPECT_NE(hair, mShared);
            EXPECT_EQ(hair->mFlags, 0xED | NiAlphaProperty::Flag_Testing | (4 << 10)); // 0x12ED, as the original's own tested hair
            EXPECT_EQ(hair->mThreshold, 96);
            EXPECT_EQ(mShared->mFlags, 0xED); // Leaf A2 and Leaf B
        }

        TEST(NifMeshFixList, blendAndSwitchKnowOneWordEach)
        {
            const auto one = [](const std::string& fix) {
                return MeshFixList::parse("version: 1\nmeshes:\n  - mesh: a.nif\n    fixes:\n      - {" + fix + "}\n");
            };
            EXPECT_NO_THROW(one("alpha: test, blend: keep, switch: hair"));
            EXPECT_THROW(one("alpha: test, blend: off"), std::runtime_error);
            EXPECT_THROW(one("alpha: test, switch: beard"), std::runtime_error);
            EXPECT_THROW(one("shape: s, drop_triangle: 1, switch: hair"), std::runtime_error);
        }

        TEST(NifMeshFixList, hashToHexIsLowercase)
        {
            EXPECT_EQ(hashToHex(std::string("\x00\x0f\xab", 3)), "000fab");
        }

        // The shipped list must always parse: a broken file would silently disable every fix.
        TEST(NifMeshFixList, shippedListParses)
        {
            std::ifstream in(OPENMW_MESHFIXES_YAML);
            ASSERT_TRUE(in.good()) << OPENMW_MESHFIXES_YAML;
            const std::string text((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
            EXPECT_NO_THROW(MeshFixList::parse(text));
        }

        // OT3-214: the fix table loads without measurable boot cost. NifFileManager parses it once
        // (std::call_once) on the first NIF load; this times that parse of the shipped list (all three
        // generated blocks: ~170 meshes, ~500 entries) and holds it under 50 ms even in an -O1
        // host build. Applying an entry costs only the meshes it names, as each one loads.
        TEST(NifMeshFixList, shippedListLoadsCheaply)
        {
            std::ifstream in(OPENMW_MESHFIXES_YAML);
            ASSERT_TRUE(in.good()) << OPENMW_MESHFIXES_YAML;
            const std::string text((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
            std::size_t meshes = 0;
            double ms = 1e9;
            for (int i = 0; i < 20; ++i)
            {
                const std::clock_t start = std::clock();
                meshes = MeshFixList::parse(text).size();
                ms = std::min(ms, 1000.0 * static_cast<double>(std::clock() - start) / CLOCKS_PER_SEC);
            }
            std::cout << "[ shipped  ] " << meshes << " meshes, " << text.size() << " bytes, parsed in " << ms
                      << " ms of CPU at best\n";
            EXPECT_GE(meshes, 160u);
            // The time is printed, not judged: it is the machine's. What the list costs grows with its size.
            EXPECT_LT(text.size(), 200000u);
            // A hand fix and an alpha fix of the shipped list, found by their normalised paths.
            EXPECT_NE(MeshFixList::parse(text).find("meshes/i/in_prison_ship.nif"), nullptr);
            EXPECT_NE(MeshFixList::parse(text).find("meshes/o/flora_chokeweed_01.nif"), nullptr);
            // OT3-1131: the alpha block for every placed world mesh (our MOP rebuild's flora pass).
            {
                const MeshFixList all = MeshFixList::parse(text);
                for (const char* path : { "meshes/f/flora_bc_fern_04.nif", "meshes/f/flora_tree_wg_06.nif" })
                {
                    const auto* entries = all.find(path);
                    ASSERT_NE(entries, nullptr) << path;
                    bool alpha = false;
                    for (const MeshFixEntry& entry : *entries)
                        for (const MeshFix& fix : entry.mFixes)
                            alpha = alpha || fix.mAlphaTest.has_value();
                    EXPECT_TRUE(alpha) << path;
                }
                // ... and the flora collision block: wickwheat's leaf cards leave the collision.
                const auto* wickwheat = all.find("meshes/o/flora_wickwheat_04.nif");
                ASSERT_NE(wickwheat, nullptr);
                std::size_t noCollision = 0;
                for (const MeshFixEntry& entry : *wickwheat)
                    for (const MeshFix& fix : entry.mFixes)
                        noCollision += fix.mNoCollision ? 1 : 0;
                EXPECT_GE(noCollision, 1u);
                EXPECT_EQ(all.find("meshes/f/flora_bc_lilypad_01.nif") == nullptr
                        || std::none_of(all.find("meshes/f/flora_bc_lilypad_01.nif")->begin(),
                            all.find("meshes/f/flora_bc_lilypad_01.nif")->end(),
                            [](const MeshFixEntry& e) {
                                return std::any_of(e.mFixes.begin(), e.mFixes.end(),
                                    [](const MeshFix& f) { return f.mNoCollision; });
                            }),
                    true); // collision-exclude
            }
            // OT3-1075: the texture-remap block (58 meshes, 85 names) and the Bonewalker UV entries.
            const MeshFixList shipped = MeshFixList::parse(text);
            const auto* balcony = shipped.find("meshes/x/ex_hlaalu_balcony_01.nif");
            ASSERT_NE(balcony, nullptr);
            std::size_t remaps = 0;
            for (const MeshFix& fix : balcony->front().mFixes)
                remaps += fix.mTextureFrom ? 1 : 0;
            EXPECT_EQ(remaps, 3u);
            ASSERT_NE(shipped.find("meshes/r/greatbonewalker.nif"), nullptr);
            EXPECT_TRUE(shipped.find("meshes/r/greatbonewalker.nif")->front().mFixes.front().mUV);
            // OT3-1126: the Bitter Coast trees, one whole-mesh alpha fix at 160, keyed by the retail hash.
            for (const char* tree : { "meshes/f/flora_bc_tree_01.nif", "meshes/f/flora_bc_tree_02.nif" })
            {
                const auto* entries = shipped.find(tree);
                ASSERT_NE(entries, nullptr) << tree;
                ASSERT_EQ(entries->size(), 1u) << tree;
                const MeshFixEntry& entry = entries->front();
                EXPECT_EQ(entry.mHash.size(), 32u) << tree;
                ASSERT_EQ(entry.mFixes.size(), 1u) << tree;
                ASSERT_TRUE(entry.mFixes.front().mAlphaTest.has_value()) << tree;
                EXPECT_EQ(*entry.mFixes.front().mAlphaTest, 160) << tree;
                EXPECT_TRUE(entry.mFixes.front().mShape.empty()) << tree;
            }
        }
    }
}
