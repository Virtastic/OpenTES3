#include "matrixtransform.hpp"

#include <typeinfo>

namespace NifOsg
{
    namespace
    {
        // By exact type: whatever is not known here is something, so a new kind of node is walked.
        bool onlyBareBelow(const osg::Group& group)
        {
            for (unsigned int i = 0; i < group.getNumChildren(); ++i)
            {
                const osg::Node& child = *group.getChild(i);
                if (child.getCullCallback() != nullptr)
                    return false;
                if (typeid(child) == typeid(MatrixTransform))
                {
                    if (!static_cast<const MatrixTransform&>(child).carriesNothing())
                        return false;
                }
                else if (typeid(child) != typeid(osg::Group) || !onlyBareBelow(static_cast<const osg::Group&>(child)))
                    return false;
            }
            return true;
        }
    }

    bool MatrixTransform::sSkipBare = true;

    MatrixTransform::MatrixTransform(const Nif::NiTransform& transform)
        : osg::MatrixTransform(transform.toMatrix())
        , mScale(transform.mScale)
        , mRotationScale(transform.mRotation)
    {
    }

    MatrixTransform::MatrixTransform(const MatrixTransform& copy, const osg::CopyOp& copyop)
        : osg::MatrixTransform(copy, copyop)
        , mScale(copy.mScale)
        , mRotationScale(copy.mRotationScale)
        , mCarriesNothing(copy.mCarriesNothing) // OSG copies the bound with its "computed": the answer found with it goes along
    {
    }

    bool MatrixTransform::isBare(const osg::MatrixTransform& node)
    {
        return sSkipBare && typeid(node) == typeid(MatrixTransform)
            && static_cast<const MatrixTransform&>(node).carriesNothing() && node.getCullCallback() == nullptr;
    }

    void MatrixTransform::accept(osg::NodeVisitor& nv)
    {
        if (!nv.validNodeMask(*this))
            return;
        if (nv.getVisitorType() == osg::NodeVisitor::CULL_VISITOR && isBare(*this))
            return;
        nv.pushOntoNodePath(this);
        nv.apply(*this);
        nv.popFromNodePath();
    }

    osg::BoundingSphere MatrixTransform::computeBound() const
    {
        const osg::BoundingSphere bound = osg::MatrixTransform::computeBound();
        mCarriesNothing = !bound.valid() && onlyBareBelow(*this);
        return bound;
    }

    void MatrixTransform::setScale(float scale)
    {
        // Update the decomposed scale.
        mScale = scale;

        // Rescale the node using the known components.
        for (int i = 0; i < 3; ++i)
            for (int j = 0; j < 3; ++j)
                _matrix(i, j) = mRotationScale.mValues[j][i] * mScale; // NB: column/row major difference

        _inverseDirty = true;
        dirtyBound();
    }

    void MatrixTransform::setRotation(const osg::Quat& rotation)
    {
        // First override the rotation ignoring the scale.
        _matrix.setRotate(rotation);

        for (int i = 0; i < 3; ++i)
        {
            for (int j = 0; j < 3; ++j)
            {
                // Update the current decomposed rotation and restore the known scale.
                mRotationScale.mValues[j][i] = static_cast<float>(_matrix(i, j)); // NB: column/row major difference
                _matrix(i, j) *= mScale;
            }
        }

        _inverseDirty = true;
        dirtyBound();
    }

    void MatrixTransform::setRotation(const Nif::Matrix3& rotation)
    {
        // Update the decomposed rotation.
        mRotationScale = rotation;

        // Reorient the node using the known components.
        for (int i = 0; i < 3; ++i)
            for (int j = 0; j < 3; ++j)
                _matrix(i, j) = mRotationScale.mValues[j][i] * mScale; // NB: column/row major difference

        _inverseDirty = true;
        dirtyBound();
    }

    void MatrixTransform::setTranslation(const osg::Vec3f& translation)
    {
        // The translation is independent from the rotation and scale so we can apply it directly.
        _matrix.setTrans(translation);

        _inverseDirty = true;
        dirtyBound();
    }
}
