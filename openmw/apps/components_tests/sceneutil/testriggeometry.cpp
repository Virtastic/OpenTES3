#include <components/sceneutil/riggeometry.hpp>
#include <components/sceneutil/skeleton.hpp>

#include <osg/Geometry>
#include <osg/MatrixTransform>

#include <gtest/gtest.h>

// OT3-1408. After the tests of OpenMW !5930 (psi29a).
namespace
{
    osg::ref_ptr<SceneUtil::RigGeometry> makeRig(const osg::Matrixf& invBindMatrix)
    {
        osg::ref_ptr<osg::Vec3Array> vertices = new osg::Vec3Array;
        vertices->push_back(osg::Vec3f(1, 0, 0));
        osg::ref_ptr<osg::Geometry> source = new osg::Geometry;
        source->setVertexArray(vertices);
        source->setStateSet(new osg::StateSet);

        osg::ref_ptr<SceneUtil::RigGeometry> rig = new SceneUtil::RigGeometry;
        rig->setSourceGeometry(source);
        rig->setBoneInfo({ { .mName = "Bone", .mBoundSphere = {}, .mInvBindMatrix = invBindMatrix } });
        rig->setInfluences({ { { 0, 1.f } } });
        return rig;
    }

    osg::Vec3f vertexOf(const osg::Geometry& geometry)
    {
        return static_cast<const osg::Vec3Array&>(*geometry.getVertexArray())[0];
    }

    TEST(RigGeometryCreatePosedCopyTest, shouldStandAsTheBonesDoAndLeaveTheSourceAlone)
    {
        osg::ref_ptr<SceneUtil::Skeleton> skeleton = new SceneUtil::Skeleton;
        osg::ref_ptr<osg::MatrixTransform> parent = new osg::MatrixTransform(osg::Matrixf::translate(0, 0, 10));
        osg::ref_ptr<osg::MatrixTransform> bone = new osg::MatrixTransform(osg::Matrixf::translate(0, 5, 0));
        bone->setName("bone");
        parent->addChild(bone);
        skeleton->addChild(parent);
        const osg::ref_ptr<SceneUtil::RigGeometry> rig = makeRig(osg::Matrixf::translate(2, 0, 0));
        skeleton->addChild(rig);

        const osg::ref_ptr<osg::Geometry> posed = rig->createPosedCopy({ skeleton, rig });

        ASSERT_NE(posed, nullptr);
        EXPECT_EQ(vertexOf(*posed), osg::Vec3f(3, 5, 10));
        EXPECT_EQ(vertexOf(*rig->getSourceGeometry()), osg::Vec3f(1, 0, 0));
        EXPECT_EQ(posed->getStateSet(), rig->getSourceGeometry()->getStateSet());
    }

    TEST(RigGeometryCreatePosedCopyTest, shouldUndoTheNodesAboveIt)
    {
        osg::ref_ptr<SceneUtil::Skeleton> skeleton = new SceneUtil::Skeleton;
        osg::ref_ptr<osg::MatrixTransform> bone = new osg::MatrixTransform(osg::Matrixf::translate(0, 5, 0));
        bone->setName("bone");
        skeleton->addChild(bone);
        osg::ref_ptr<osg::MatrixTransform> between = new osg::MatrixTransform(osg::Matrixf::translate(100, 0, 0));
        between->setName("between");
        skeleton->addChild(between);
        const osg::ref_ptr<SceneUtil::RigGeometry> rig = makeRig(osg::Matrixf());
        between->addChild(rig);

        const osg::ref_ptr<osg::Geometry> posed = rig->createPosedCopy({ skeleton, between, rig });

        ASSERT_NE(posed, nullptr);
        EXPECT_EQ(vertexOf(*posed), osg::Vec3f(-99, 5, 0)); // drawn below `between`: at 1, 5, 0
    }

    TEST(RigGeometryCreatePosedCopyTest, shouldGiveNothingWithoutASkeleton)
    {
        const osg::ref_ptr<SceneUtil::RigGeometry> rig = makeRig(osg::Matrixf());

        EXPECT_EQ(rig->createPosedCopy({ rig }), nullptr);
    }
}
