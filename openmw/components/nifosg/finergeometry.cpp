#include "finergeometry.hpp"

#include <algorithm>
#include <deque>
#include <type_traits>
#include <typeinfo>
#include <utility>
#include <vector>

#include <osg/Array>
#include <osg/BufferObject>
#include <osg/Geometry>
#include <osg/Group>
#include <osg/NodeVisitor>
#include <osg/Transform>
#include <osg/TriangleIndexFunctor>

#include <components/nif/roundmath.hpp>
#include <components/sceneutil/morphgeometry.hpp>
#include <components/sceneutil/riggeometry.hpp>

namespace NifOsg
{
    namespace
    {
        struct Found
        {
            osg::ref_ptr<osg::Geometry> mGeometry;
            osg::Group* mParent; // in this instance: the geometry has others, in the template and in other instances
            osg::Matrix mPlace;
            bool mSeeThrough; // a sheet of glow or a cut-out card is no surface to round
        };

        bool seeThrough(const osg::NodePath& path)
        {
            // The loader puts the state of a shape on the geometry or on a node above it.
            return std::any_of(path.begin(), path.end(), [](const osg::Node* node) {
                const osg::StateSet* const state = node->getStateSet();
                return state != nullptr
                    && ((state->getMode(GL_BLEND) & osg::StateAttribute::ON)
                        || state->getAttribute(osg::StateAttribute::ALPHAFUNC) != nullptr);
            });
        }

        class FindGeometries : public osg::NodeVisitor
        {
        public:
            FindGeometries()
                : osg::NodeVisitor(TRAVERSE_ALL_CHILDREN)
            {
            }

            void apply(osg::Transform& node) override
            {
                const osg::Matrix before = mPlace;
                node.computeLocalToWorldMatrix(mPlace, this);
                traverse(node);
                mPlace = before;
            }

            void apply(osg::Drawable& drawable) override
            {
                if (dynamic_cast<SceneUtil::RigGeometry*>(&drawable) || dynamic_cast<SceneUtil::MorphGeometry*>(&drawable))
                    mMoves = true;
                else if (typeid(drawable) == typeid(osg::Geometry))
                {
                    const osg::NodePath& path = getNodePath();
                    osg::Group* const parent = path.size() > 1 ? path[path.size() - 2]->asGroup() : nullptr;
                    mFound.push_back({ static_cast<osg::Geometry*>(&drawable), parent, mPlace, seeThrough(path) });
                }
            }

            osg::Matrix mPlace;
            std::vector<Found> mFound;
            bool mMoves = false;
        };

        struct Collect
        {
            std::vector<unsigned short>* mOut = nullptr;
            void operator()(unsigned a, unsigned b, unsigned c)
            {
                if (a == b || b == c || a == c)
                    return;
                for (const unsigned v : { a, b, c })
                    mOut->push_back(static_cast<unsigned short>(v));
            }
        };

        bool perVertex(const osg::Array& array)
        {
            return array.getBinding() == osg::Array::BIND_PER_VERTEX || array.getBinding() == osg::Array::BIND_UNDEFINED;
        }

        /// Whether carry() below can give new vertices their share of the array.
        bool canCarry(const osg::Array* array, std::size_t vertices)
        {
            if (array == nullptr || !perVertex(*array))
                return true; // none, or one for all
            switch (array->getType())
            {
                case osg::Array::Vec2ArrayType:
                case osg::Array::Vec3ArrayType:
                case osg::Array::Vec4ArrayType:
                case osg::Array::Vec4ubArrayType:
                    return array->getNumElements() == vertices;
                default:
                    return false;
            }
        }

        template <class Array>
        osg::ref_ptr<osg::Array> carryAs(const osg::Array& from, const std::vector<Nif::FinerVertex>& added)
        {
            const Array& source = static_cast<const Array&>(from);
            osg::ref_ptr<Array> out(new Array(source.begin(), source.end()));
            if constexpr (std::is_same_v<Array, osg::Vec4ubArray>)
            {
                for (const Nif::FinerVertex& v : added)
                {
                    osg::Vec4ub mean;
                    for (int i = 0; i < 4; ++i)
                        mean[i] = static_cast<unsigned char>(((*out)[v.mA][i] + (*out)[v.mB][i] + 1) / 2);
                    out->push_back(mean);
                }
            }
            else
                Nif::appendFinerMeans(*out, added);
            return out;
        }

        osg::ref_ptr<osg::Array> carry(osg::Array* from, const std::vector<Nif::FinerVertex>& added)
        {
            if (from == nullptr || !perVertex(*from))
                return from;
            osg::ref_ptr<osg::Array> out;
            switch (from->getType())
            {
                case osg::Array::Vec2ArrayType:
                    out = carryAs<osg::Vec2Array>(*from, added);
                    break;
                case osg::Array::Vec3ArrayType:
                    out = carryAs<osg::Vec3Array>(*from, added);
                    break;
                case osg::Array::Vec4ArrayType:
                    out = carryAs<osg::Vec4Array>(*from, added);
                    break;
                default:
                    out = carryAs<osg::Vec4ubArray>(*from, added);
            }
            out->setBinding(from->getBinding());
            out->setNormalize(from->getNormalize());
            return out;
        }

        struct Surface
        {
            std::vector<osg::Vec3f> mVertices, mNormals;
            std::vector<unsigned short> mTriangles;
            bool mFixed = false;
        };

        /// False where the model has to stay as it is: what cannot be read cannot hold its neighbours' edges.
        bool read(const osg::Geometry& geometry, Surface& out)
        {
            const auto* vertices = dynamic_cast<const osg::Vec3Array*>(geometry.getVertexArray());
            const auto* normals = dynamic_cast<const osg::Vec3Array*>(geometry.getNormalArray());
            if (vertices == nullptr || normals == nullptr || vertices->empty() || vertices->size() > 0xffff
                || normals->size() != vertices->size())
                return false;
            out.mVertices.assign(vertices->begin(), vertices->end());
            out.mNormals.assign(normals->begin(), normals->end());
            osg::TriangleIndexFunctor<Collect> collect;
            collect.mOut = &out.mTriangles;
            geometry.accept(collect);
            if (std::any_of(out.mTriangles.begin(), out.mTriangles.end(),
                    [&](unsigned short v) { return v >= vertices->size(); }))
                return false;

            bool carries = geometry.getNumVertexAttribArrays() == 0 && geometry.getSecondaryColorArray() == nullptr
                && geometry.getFogCoordArray() == nullptr && canCarry(geometry.getColorArray(), vertices->size());
            for (unsigned unit = 0; unit < geometry.getNumTexCoordArrays(); ++unit)
                carries = carries && canCarry(geometry.getTexCoordArray(unit), vertices->size());
            for (unsigned i = 0; i < geometry.getNumPrimitiveSets(); ++i)
                carries = carries && geometry.getPrimitiveSet(i)->getMode() >= osg::PrimitiveSet::TRIANGLES
                    && geometry.getPrimitiveSet(i)->getNumInstances() == 0;
            out.mFixed = !carries;
            return true;
        }

        osg::ref_ptr<osg::Geometry> make(const osg::Geometry& from, const Surface& surface, const Nif::FinerShape& shape)
        {
            // State, name, mask and callbacks as they are; every array and index is replaced, so that no buffer
            // object is shared with the mesh of the file.
            osg::ref_ptr<osg::Geometry> out(new osg::Geometry(from, osg::CopyOp::SHALLOW_COPY));
            osg::ref_ptr<osg::Vec3Array> vertices(
                new osg::Vec3Array(surface.mVertices.begin(), surface.mVertices.end()));
            Nif::appendFinerPositions(*vertices, shape.mAdded);
            // A buffer of its own: OSG puts a new array into the first buffer it finds among the others, which here
            // would be the one of the file's normals. Everybody's weapon would then be sent to the card again.
            vertices->setVertexBufferObject(new osg::VertexBufferObject);
            out->setVertexArray(vertices);
            osg::ref_ptr<osg::Vec3Array> normals(new osg::Vec3Array(surface.mNormals.begin(), surface.mNormals.end()));
            Nif::appendFinerNormals(*normals, shape.mAdded);
            out->setNormalArray(normals, osg::Array::BIND_PER_VERTEX);
            if (osg::Array* const colors = out->getColorArray())
                out->setColorArray(carry(colors, shape.mAdded), colors->getBinding());
            for (unsigned unit = 0; unit < out->getNumTexCoordArrays(); ++unit)
                if (osg::Array* const coordinates = out->getTexCoordArray(unit))
                    out->setTexCoordArray(unit, carry(coordinates, shape.mAdded), coordinates->getBinding());
            out->removePrimitiveSet(0, out->getNumPrimitiveSets());
            out->addPrimitiveSet(new osg::DrawElementsUShort(osg::PrimitiveSet::TRIANGLES,
                static_cast<unsigned>(shape.mTriangles.size()), shape.mTriangles.data()));
            out->dirtyBound();
            return out;
        }

        struct Known
        {
            std::vector<osg::ref_ptr<osg::Geometry>> mFrom;
            std::vector<osg::ref_ptr<osg::Geometry>> mTo; // null: stays
        };

        std::vector<osg::ref_ptr<osg::Geometry>> makeAll(const std::vector<Found>& found, const Nif::FinerOptions& options)
        {
            std::vector<osg::ref_ptr<osg::Geometry>> out(found.size());
            std::vector<Surface> surfaces(found.size());
            std::vector<Nif::RoundPart> parts(found.size());
            for (std::size_t i = 0; i < found.size(); ++i)
            {
                if (!read(*found[i].mGeometry, surfaces[i]))
                    return out;
                parts[i].mVertices = &surfaces[i].mVertices;
                parts[i].mNormals = &surfaces[i].mNormals;
                parts[i].mTriangles = &surfaces[i].mTriangles;
                for (int row = 0; row < 3; ++row)
                {
                    for (int column = 0; column < 3; ++column)
                        parts[i].mRotation[3 * row + column] = found[i].mPlace(column, row);
                    parts[i].mTranslation[row] = found[i].mPlace(3, row);
                }
                // What hangs in the left hand is mirrored (SceneUtil::attach): its faces would seem to look inwards.
                parts[i].mFixed
                    = surfaces[i].mFixed || found[i].mSeeThrough || !Nif::Round::even(parts[i].mRotation);
            }
            const std::vector<Nif::FinerShape> shapes = Nif::finerShapes(parts, options);
            for (std::size_t i = 0; i < found.size(); ++i)
                if (!shapes[i].empty())
                    out[i] = make(*found[i].mGeometry, surfaces[i], shapes[i]);
            return out;
        }
    }

    osg::ref_ptr<osg::Node> showFiner(osg::ref_ptr<osg::Node> instance, const Nif::FinerOptions& options)
    {
        FindGeometries visitor;
        instance->accept(visitor);
        if (visitor.mMoves || visitor.mFound.empty())
            return instance;

        // Main thread only, like everything that changes the scene. One use, one set of options.
        static std::deque<Known> sKnown;
        const auto same = [&](const Known& known) {
            return std::equal(known.mFrom.begin(), known.mFrom.end(), visitor.mFound.begin(), visitor.mFound.end(),
                [](const osg::ref_ptr<osg::Geometry>& a, const Found& b) { return a == b.mGeometry; });
        };
        auto known = std::find_if(sKnown.begin(), sKnown.end(), same);
        if (known == sKnown.end())
        {
            Known fresh;
            for (const Found& found : visitor.mFound)
                fresh.mFrom.push_back(found.mGeometry);
            fresh.mTo = makeAll(visitor.mFound, options);
            sKnown.push_front(std::move(fresh));
            if (sKnown.size() > 8)
                sKnown.pop_back();
            known = sKnown.begin();
        }

        for (std::size_t i = 0; i < visitor.mFound.size(); ++i)
        {
            const Found& found = visitor.mFound[i];
            const osg::ref_ptr<osg::Geometry>& finer = known->mTo[i];
            if (finer == nullptr)
                continue;
            if (found.mParent != nullptr)
                found.mParent->replaceChild(found.mGeometry, finer);
            else
            {
                // The model is this geometry and nothing else, and hangs in the scene already.
                while (instance->getNumParents() > 0)
                    instance->getParent(0)->replaceChild(instance, finer);
                return finer;
            }
        }
        return instance;
    }
}
