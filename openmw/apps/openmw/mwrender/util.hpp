#ifndef OPENMW_MWRENDER_UTIL_H
#define OPENMW_MWRENDER_UTIL_H

#include <components/vfs/pathutil.hpp>

#include <osg/NodeCallback>

namespace osg
{
    class Node;
    class StateSet;
}

namespace Shader
{
    class ShaderManager;
}

namespace Resource
{
    class ResourceSystem;
}

namespace MWRender
{
    // Overrides the texture of nodes in the mesh that had the same NiTexturingProperty as the first NiTexturingProperty
    // of the .NIF file's root node, if it had a NiTexturingProperty. Used for applying "particle textures" to magic
    // effects.
    void overrideFirstRootTexture(
        VFS::Path::NormalizedView texture, Resource::ResourceSystem* resourceSystem, osg::Node& node);

    void overrideTexture(VFS::Path::NormalizedView texture, Resource::ResourceSystem* resourceSystem, osg::Node& node);

    // For a camera that is not under the engine's root group (the local map, the inventory and race figures: they hang from
    // the post-processor above it). The root binds the sky every scene shader samples; without it these draws have
    // nothing on that unit. The sky has no weight there, so nothing looks different, but WebGPU counts each such draw as
    // one that misses a texture (finding 1352).
    void bindNoSky(osg::StateSet& stateset, Shader::ShaderManager& shaderManager);

    // Node callback to entirely skip the traversal.
    class NoTraverseCallback : public osg::NodeCallback
    {
    public:
        void operator()(osg::Node* node, osg::NodeVisitor* nv) override
        {
            // no traverse()
        }
    };

    bool shouldAddMSAAIntermediateTarget();

    /// OT3-964: whether alpha-tested shapes are drawn with alpha-to-coverage. Desktop: whenever
    /// the MSAA intermediate targets are on. Web (WebGL2 engine): never. The scene renders single-sample under
    /// post-processing there (PostProcessor::createObjectsForFrame; the Options antialiasing
    /// drives supersampling instead), and on a single-sample target the GL skips the coverage
    /// step while the A2C shader (alpha.glsl) no longer discards, so every cut-out texel --
    /// leaves, tapestry fringes, the mesh fix list's alpha entries -- would draw solid.
    bool shouldConvertAlphaTestToAlphaToCoverage();
}

#endif
