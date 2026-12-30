// OT3-2612, the weapon in the player's own hands: components/nifosg/finergeometry.cpp.
#include <components/nifosg/finergeometry.hpp>

#include <components/sceneutil/morphgeometry.hpp>

#include <gtest/gtest.h>

#include <array>
#include <cmath>
#include <initializer_list>

#include <osg/BlendFunc>
#include <osg/BufferObject>
#include <osg/Geometry>
#include <osg/MatrixTransform>

namespace
{
    /// A haft of six sides, three rings, smooth all round, open at its ends.
    osg::ref_ptr<osg::Geometry> haft()
    {
        osg::ref_ptr<osg::Geometry> g(new osg::Geometry);
        osg::ref_ptr<osg::Vec3Array> v(new osg::Vec3Array), n(new osg::Vec3Array);
        osg::ref_ptr<osg::Vec2Array> uv(new osg::Vec2Array);
        osg::ref_ptr<osg::Vec4ubArray> color(new osg::Vec4ubArray);
        for (int ring = 0; ring < 3; ++ring)
            for (int i = 0; i < 6; ++i)
            {
                const float a = static_cast<float>(i * std::acos(-1.0) / 3);
                v->push_back({ 2 * std::cos(a), 2 * std::sin(a), 6.f * ring });
                n->push_back({ std::cos(a), std::sin(a), 0 });
                uv->push_back({ i / 6.f, ring / 2.f });
                color->push_back(osg::Vec4ub(static_cast<unsigned char>(100 * ring), 0, 0, 255));
            }
        osg::ref_ptr<osg::DrawElementsUShort> e(new osg::DrawElementsUShort(osg::PrimitiveSet::TRIANGLES));
        for (int r = 0; r < 2; ++r)
            for (int i = 0; i < 6; ++i)
            {
                const auto at = [](int ring, int side) { return static_cast<unsigned short>(6 * ring + side % 6); };
                for (const unsigned short x :
                    { at(r, i), at(r, i + 1), at(r + 1, i + 1), at(r, i), at(r + 1, i + 1), at(r + 1, i) })
                    e->push_back(x);
            }
        g->setVertexArray(v);
        g->setNormalArray(n, osg::Array::BIND_PER_VERTEX);
        g->setTexCoordArray(0, uv, osg::Array::BIND_PER_VERTEX);
        g->setColorArray(color, osg::Array::BIND_PER_VERTEX);
        g->addPrimitiveSet(e);
        g->setName("Tri Haft");
        g->getOrCreateStateSet()->setMode(GL_CULL_FACE, osg::StateAttribute::ON);
        return g;
    }

    /// A box around the origin that the file shades as if it were round: its edges get the light of real ones.
    osg::ref_ptr<osg::Geometry> softBox()
    {
        osg::ref_ptr<osg::Geometry> g(new osg::Geometry);
        osg::ref_ptr<osg::Vec3Array> v(new osg::Vec3Array), n(new osg::Vec3Array);
        for (int i = 0; i < 8; ++i)
        {
            v->push_back({ i & 1 ? 3.f : -3.f, i & 2 ? 4.f : -4.f, i & 4 ? 5.f : -5.f });
            n->push_back({ i & 1 ? 1.f : -1.f, i & 2 ? 1.f : -1.f, i & 4 ? 1.f : -1.f });
            n->back().normalize();
        }
        osg::ref_ptr<osg::DrawElementsUShort> e(new osg::DrawElementsUShort(osg::PrimitiveSet::TRIANGLES));
        for (const auto& [a, b, c, d] : std::initializer_list<std::array<unsigned short, 4>>{
                 { 0, 2, 3, 1 }, { 4, 5, 7, 6 }, { 0, 1, 5, 4 }, { 2, 6, 7, 3 }, { 0, 4, 6, 2 }, { 1, 3, 7, 5 } })
            for (const unsigned short x : { a, b, c, a, c, d })
                e->push_back(x);
        g->setVertexArray(v);
        g->setNormalArray(n, osg::Array::BIND_PER_VERTEX);
        g->addPrimitiveSet(e);
        return g;
    }

    osg::ref_ptr<osg::Group> model(osg::Drawable* drawable)
    {
        osg::ref_ptr<osg::Group> root(new osg::Group);
        osg::ref_ptr<osg::MatrixTransform> node(
            new osg::MatrixTransform(osg::Matrix::rotate(1, 0, 1, 0) * osg::Matrix::translate(5, 6, 7)));
        node->addChild(drawable);
        root->addChild(node);
        return root;
    }

    /// With SceneUtil::CopyOp's flags: nodes are copied, an osg::Geometry is not. (That class itself needs osgParticle
    /// and osgAnimation, which the host test does not have.)
    osg::ref_ptr<osg::Node> instanceOf(const osg::Group& root)
    {
        return static_cast<osg::Node*>(root.clone(osg::CopyOp(osg::CopyOp::DEEP_COPY_NODES
            | osg::CopyOp::DEEP_COPY_CALLBACKS | osg::CopyOp::DEEP_COPY_USERDATA)));
    }

    osg::Geometry* geometryIn(osg::Node& root)
    {
        return root.asGroup()->getChild(0)->asGroup()->getChild(0)->asGeometry();
    }

    Nif::FinerOptions inHand()
    {
        return *Nif::finerWeaponInHand("meshes/w/w_mace.nif");
    }

    TEST(NifOsgFinerGeometryTest, onlyThisInstanceChangesNotItsTemplateNorAnotherOne)
    {
        const osg::ref_ptr<osg::Geometry> file = haft();
        const osg::ref_ptr<osg::Group> root = model(file);
        const osg::ref_ptr<osg::Node> mine = instanceOf(*root), other = instanceOf(*root);
        ASSERT_EQ(geometryIn(*mine), file.get()); // shared, as in the game
        EXPECT_EQ(NifOsg::showFiner(mine, inHand()), mine);
        osg::Geometry* const finer = geometryIn(*mine);
        ASSERT_NE(finer, file.get());
        EXPECT_EQ(geometryIn(*other), file.get());
        EXPECT_EQ(geometryIn(*root), file.get());
        EXPECT_EQ(file->getVertexArray()->getNumElements(), 18u);
        EXPECT_EQ(finer->getStateSet(), file->getStateSet());
        EXPECT_EQ(finer->getName(), "Tri Haft");
    }

    TEST(NifOsgFinerGeometryTest, everyArrayGrowsTogetherAndTheFilesVerticesComeFirst)
    {
        const osg::ref_ptr<osg::Geometry> file = haft();
        const osg::ref_ptr<osg::Node> mine = instanceOf(*model(file));
        NifOsg::showFiner(mine, inHand());
        const osg::Geometry& finer = *geometryIn(*mine);
        const auto& v = static_cast<const osg::Vec3Array&>(*finer.getVertexArray());
        const auto& old = static_cast<const osg::Vec3Array&>(*file->getVertexArray());
        ASSERT_GT(v.size(), old.size());
        for (std::size_t i = 0; i < old.size(); ++i)
            EXPECT_EQ(v[i], old[i]);
        // the middle ring's new points are out on the circle, not on the flat side at 1.73
        double least = 9;
        for (std::size_t i = old.size(); i < v.size(); ++i)
            if (std::abs(v[i].z() - 6) < 0.01)
                least = std::min<double>(least, std::hypot(v[i].x(), v[i].y()));
        EXPECT_GT(least, 1.9);
        for (const osg::Array* const array :
            { finer.getNormalArray(), finer.getColorArray(), finer.getTexCoordArray(0) })
        {
            EXPECT_EQ(array->getNumElements(), v.size());
            EXPECT_EQ(array->getBinding(), osg::Array::BIND_PER_VERTEX);
        }
        for (const osg::Vec4ub& c : static_cast<const osg::Vec4ubArray&>(*finer.getColorArray()))
            EXPECT_EQ(c[3], 255);
        ASSERT_EQ(finer.getNumPrimitiveSets(), 1u);
        const osg::PrimitiveSet& set = *finer.getPrimitiveSet(0);
        EXPECT_GT(set.getNumIndices(), 72u);
        for (unsigned i = 0; i < set.getNumIndices(); ++i)
            EXPECT_LT(set.index(i), v.size());
        // nothing of the file's goes to the graphics card a second time under another name
        EXPECT_NE(finer.getTexCoordArray(0), file->getTexCoordArray(0));
        EXPECT_NE(finer.getPrimitiveSet(0), file->getPrimitiveSet(0));
    }

    TEST(NifOsgFinerGeometryTest, theFilesOwnBufferIsNotTouched)
    {
        const osg::ref_ptr<osg::Geometry> file = haft();
        const osg::VertexBufferObject* const buffer = file->getVertexArray()->getVertexBufferObject();
        const osg::ElementBufferObject* const indices = file->getPrimitiveSet(0)->getDrawElements()->getElementBufferObject();
        ASSERT_NE(buffer, nullptr);
        ASSERT_NE(indices, nullptr);
        const unsigned arrays = buffer->getNumBufferData(), sets = indices->getNumBufferData();
        const osg::ref_ptr<osg::Node> mine = instanceOf(*model(file));
        NifOsg::showFiner(mine, inHand());
        osg::Geometry& finer = *geometryIn(*mine);
        ASSERT_NE(&finer, file.get());
        // one buffer for all of the finer mesh, and not the one that everybody else's weapon is drawn from
        const osg::VertexBufferObject* const own = finer.getVertexArray()->getVertexBufferObject();
        ASSERT_NE(own, nullptr);
        EXPECT_NE(own, buffer);
        for (const osg::Array* const array :
            { finer.getNormalArray(), finer.getColorArray(), finer.getTexCoordArray(0) })
            EXPECT_EQ(array->getVertexBufferObject(), own);
        EXPECT_NE(finer.getPrimitiveSet(0)->getDrawElements()->getElementBufferObject(), indices);
        EXPECT_EQ(buffer->getNumBufferData(), arrays);
        EXPECT_EQ(indices->getNumBufferData(), sets);
    }

    TEST(NifOsgFinerGeometryTest, takenOutAgainItIsTheSameMesh)
    {
        const osg::ref_ptr<osg::Group> root = model(haft());
        const osg::ref_ptr<osg::Node> first = instanceOf(*root), second = instanceOf(*root);
        NifOsg::showFiner(first, inHand());
        NifOsg::showFiner(second, inHand());
        EXPECT_EQ(geometryIn(*first), geometryIn(*second));
    }

    TEST(NifOsgFinerGeometryTest, aModelThatIsOneGeometryIsReplacedWhereItHangs)
    {
        const osg::ref_ptr<osg::Group> hand(new osg::Group);
        const osg::ref_ptr<osg::Node> weapon = haft();
        hand->addChild(weapon);
        const osg::ref_ptr<osg::Node> now = NifOsg::showFiner(weapon, inHand());
        EXPECT_NE(now, weapon);
        ASSERT_EQ(hand->getNumChildren(), 1u);
        EXPECT_EQ(hand->getChild(0), now.get());
        EXPECT_EQ(weapon->getNumParents(), 0u);
    }

    TEST(NifOsgFinerGeometryTest, aSheetOfGlowAndABowThatBendsStayAsTheyAre)
    {
        const osg::ref_ptr<osg::Geometry> glow = haft();
        const osg::ref_ptr<osg::Group> root = model(glow);
        // on the node above it, where the loader puts it
        root->getChild(0)->getOrCreateStateSet()->setAttributeAndModes(new osg::BlendFunc, osg::StateAttribute::ON);
        const osg::ref_ptr<osg::Node> mine = instanceOf(*root);
        NifOsg::showFiner(mine, inHand());
        EXPECT_EQ(geometryIn(*mine), glow.get());

        const osg::ref_ptr<osg::Geometry> grip = haft();
        const osg::ref_ptr<osg::Group> bow = model(grip);
        bow->addChild(new SceneUtil::MorphGeometry);
        NifOsg::showFiner(bow, inHand());
        EXPECT_EQ(geometryIn(*bow), grip.get());
    }

    TEST(NifOsgFinerGeometryTest, whatHangsMirroredInTheLeftHandStaysAsItIs)
    {
        for (const float side : { 1.f, -1.f })
        {
            const osg::ref_ptr<osg::Geometry> file = softBox();
            osg::ref_ptr<osg::MatrixTransform> hand(new osg::MatrixTransform(osg::Matrix::scale(side, 1, 1)));
            hand->addChild(file);
            osg::ref_ptr<osg::Group> root(new osg::Group);
            root->addChild(hand);
            NifOsg::showFiner(root, inHand());
            const osg::Geometry& now = *geometryIn(*root);
            if (side < 0)
            {
                EXPECT_EQ(&now, file.get());
                continue;
            }
            ASSERT_NE(&now, file.get()); // or the box would prove nothing
            const auto& v = static_cast<const osg::Vec3Array&>(*now.getVertexArray());
            const auto& n = static_cast<const osg::Vec3Array&>(*now.getNormalArray());
            ASSERT_EQ(n.size(), v.size());
            for (std::size_t i = 0; i < v.size(); ++i)
                EXPECT_GT(n[i] * v[i], 0) << i; // outwards
        }
    }

    TEST(NifOsgFinerGeometryTest, whatItCannotReadStaysAsItIs)
    {
        const osg::ref_ptr<osg::Geometry> bare = haft(), tangents = haft();
        bare->setNormalArray(nullptr);
        tangents->setVertexAttribArray(6, new osg::Vec4Array(18), osg::Array::BIND_PER_VERTEX);
        for (const osg::ref_ptr<osg::Geometry>& g : { bare, tangents })
        {
            const osg::ref_ptr<osg::Node> mine = instanceOf(*model(g));
            NifOsg::showFiner(mine, inHand());
            EXPECT_EQ(geometryIn(*mine), g.get());
        }
        osg::ref_ptr<osg::Node> empty(new osg::Group);
        EXPECT_EQ(NifOsg::showFiner(empty, inHand()), empty);
    }
}
