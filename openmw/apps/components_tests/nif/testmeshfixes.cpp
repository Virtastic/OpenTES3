#include <components/nif/data.hpp>
#include <components/nif/meshfixes.hpp>
#include <components/nif/node.hpp>

#include <gtest/gtest.h>

#include <fstream>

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
    }
}
