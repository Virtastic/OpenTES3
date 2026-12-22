#ifndef OPENMW_MWRENDER_INSTANCEDIVISOR_H
#define OPENMW_MWRENDER_INSTANCEDIVISOR_H

#include <osg/Drawable>
#include <osg/GLExtensions>
#include <osg/State>
#include <osg/VertexArrayState>
#include <osg/VertexAttribDivisor>

// Finding 1351: a mesh drawn in instances where every mesh has a vertex array object of its own, as the web forces
// (osg-emscripten.patch). The divisor is part of that object, and OSG applies a stateset before Drawable::draw binds
// it: osg::VertexAttribDivisor set the step on the mesh drawn before, and this one stepped its instances a vertex at
// a time. So the object gets it once, when it is made; the attribute stays in the stateset for the WebGPU renderer,
// which reads it there, and does nothing in GL.
namespace MWRender
{
    class InstanceDivisor : public osg::VertexAttribDivisor
    {
    public:
        InstanceDivisor(unsigned int index, unsigned int divisor)
            : osg::VertexAttribDivisor(index, divisor)
        {
        }
        InstanceDivisor(const InstanceDivisor& other, const osg::CopyOp& copyop = osg::CopyOp::SHALLOW_COPY)
            : osg::VertexAttribDivisor(other, copyop)
        {
        }

        // OSG goes back to a cloneType() after the last mesh that has the attribute: that must do nothing too.
        osg::Object* cloneType() const override { return new InstanceDivisor(getIndex(), 0); }
        osg::Object* clone(const osg::CopyOp& copyop) const override { return new InstanceDivisor(*this, copyop); }
        void apply(osg::State&) const override {}
    };

    // aOffset (6) and aRotation (7): one step an instance.
    struct InstancedVertexArray : public osg::Drawable::CreateVertexArrayStateCallback
    {
        osg::VertexArrayState* createVertexArrayStateImplementation(
            osg::RenderInfo& renderInfo, const osg::Drawable* drawable) const override
        {
            osg::VertexArrayState* vas = drawable->createVertexArrayStateImplementation(renderInfo);
            osg::State& state = *renderInfo.getState();
            state.bindVertexArrayObject(vas); // the caller binds it next
            if (const auto* gl = state.get<osg::GLExtensions>(); gl->glVertexAttribDivisor)
            {
                gl->glVertexAttribDivisor(6, 1);
                gl->glVertexAttribDivisor(7, 1);
            }
            return vas;
        }
    };
}

#endif
