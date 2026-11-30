#include <components/nif/data.hpp>
#include <components/nif/meshfixes.hpp>
#include <components/nif/node.hpp>
#include <components/nif/property.hpp>

#include <gtest/gtest.h>

#include <chrono>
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
            makeAlphaTested(property, 128);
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
        // (std::call_once) on the first NIF load; this times that parse of the shipped list (both
        // generated blocks: ~110 meshes, ~400 entries) and holds it under 50 ms even in an -O1
        // host build. Applying an entry costs only the meshes it names, as each one loads.
        TEST(NifMeshFixList, shippedListLoadsCheaply)
        {
            std::ifstream in(OPENMW_MESHFIXES_YAML);
            ASSERT_TRUE(in.good()) << OPENMW_MESHFIXES_YAML;
            const std::string text((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
            constexpr int runs = 20;
            std::size_t meshes = 0;
            const auto start = std::chrono::steady_clock::now();
            for (int i = 0; i < runs; ++i)
                meshes = MeshFixList::parse(text).size();
            const double ms
                = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count() / runs;
            std::cout << "[ shipped  ] " << meshes << " meshes, " << text.size() << " bytes, parsed in " << ms
                      << " ms\n";
            EXPECT_GE(meshes, 100u);
            EXPECT_LT(ms, 50.0);
            // A hand fix and an alpha fix of the shipped list, found by their normalised paths.
            EXPECT_NE(MeshFixList::parse(text).find("meshes/i/in_prison_ship.nif"), nullptr);
            EXPECT_NE(MeshFixList::parse(text).find("meshes/o/flora_chokeweed_01.nif"), nullptr);
        }
    }
}
