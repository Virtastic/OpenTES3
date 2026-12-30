#ifndef OPENMW_COMPONENTS_NIFOSG_MATRIXTRANSFORM_H
#define OPENMW_COMPONENTS_NIFOSG_MATRIXTRANSFORM_H

#include <components/nif/niftypes.hpp>

#include <osg/MatrixTransform>

namespace NifOsg
{

    class MatrixTransform : public osg::MatrixTransform
    {
    public:
        MatrixTransform() = default;
        MatrixTransform(const Nif::NiTransform& transform);
        MatrixTransform(const MatrixTransform& copy, const osg::CopyOp& copyop);

        // META_Node, but for accept(), which stands below.
        META_Object(NifOsg, MatrixTransform)

        /// OT3-2646: a camera does not walk a bone that carries nothing. OSG tests a node against the picture by its bound,
        /// and a node with nothing to draw below it has none, so every finger cost a matrix product and an inverse for
        /// every camera. Any other visitor (update, picking, searches by name, bone matrices) sees all bones as before.
        void accept(osg::NodeVisitor& nv) override;

        /// The answer of carriesNothing() is found here: OSG asks for the bound again after anything was attached or taken
        /// off below this node, however deep, so it is never older than what hangs there.
        osg::BoundingSphere computeBound() const override;

        /// Nothing but plain bones and plain groups below, none with a cull callback. A drawable (also an empty or a hidden
        /// one), a particle emitter or updater, a lamp, a switch: anything else at all counts as something. A cull callback set
        /// on a node BELOW a bare bone after the bound was found is not noticed (OSG throws no bound away for it) until
        /// something is attached, taken off or moved there; nobody does that today. Who does: call dirtyBound() on that node.
        bool carriesNothing() const { return !getBound().valid() && mCarriesNothing; }

        /// Shaders / "web skip bare bones"; ?barebones=0 walks them again, to compare.
        static void setSkipBare(bool skip) { sSkipBare = skip; }

        /// Whether a walk that only looks for things to draw may leave this node out, for visitors of another type.
        static bool isBare(const osg::MatrixTransform& node);

        // Hack: account for Transform differences between OSG and NIFs.
        // OSG uses a 4x4 matrix, NIF's use a 3x3 rotationScale, float scale, and vec3 position.
        // Decomposing the original components from the 4x4 matrix isn't possible, which causes
        // problems when a KeyframeController wants to change only one of these components. So
        // we store the scale and rotation components separately here.
        float mScale{ 0.f };
        Nif::Matrix3 mRotationScale;

        // Utility methods to transform the node and keep these components up-to-date.
        // The matrix's components should not be overridden manually or using preMult/postMult
        // unless you're sure you know what you are doing.
        void setScale(float scale);
        void setRotation(const osg::Quat& rotation);
        void setRotation(const Nif::Matrix3& rotation);
        void setTranslation(const osg::Vec3f& translation);

    private:
        mutable bool mCarriesNothing = false;
        static bool sSkipBare;
    };

}

#endif
