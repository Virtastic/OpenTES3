// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef OPENMW_COMPONENTS_SHADERVISITOR_H
#define OPENMW_COMPONENTS_SHADERVISITOR_H

#include <osg/NodeVisitor>
#include <osg/Program>

namespace Resource
{
    class ImageManager;
}

namespace Shader
{

    class ShaderManager;

    /// @brief Adjusts the given subgraph to render using shaders.
    class ShaderVisitor : public osg::NodeVisitor
    {
    public:
        ShaderVisitor(
            ShaderManager& shaderManager, Resource::ImageManager& imageManager, const std::string& defaultShaderPrefix);

        void setProgramTemplate(const osg::Program* programTemplate) { mProgramTemplate = programTemplate; }

        /// Set if we are allowed to modify StateSets encountered in the graph (default true).
        /// @par If set to false, then instead of modifying, the StateSet will be cloned and this new StateSet will be
        /// assigned to the node.
        /// @par This option is useful when the ShaderVisitor is run on a "live" subgraph that may have already been
        /// submitted for rendering.
        void setAllowedToModifyStateSets(bool allowed);

        /// Automatically use normal maps if a file with suitable name exists (see normal map pattern).
        void setAutoUseNormalMaps(bool use);

        void setNormalMapPattern(const std::string& pattern);
        void setNormalHeightMapPattern(const std::string& pattern);

        void setAutoUseSpecularMaps(bool use);

        void setSpecularMapPattern(const std::string& pattern);

        void setConvertAlphaTestToAlphaToCoverage(bool convert);
        void setAdjustCoverageForAlphaTest(bool adjustCoverage);

        void setSupportsNormalsRT(bool supports) { mSupportsNormalsRT = supports; }

        void setWeatherParticleOcclusion(bool value) { mWeatherParticleOcclusion = value; }

        /// OT3-1181: with PBR-lite on, a state set whose diffuse texture has a material class
        /// (materials.yaml) other than the root's default gets matF0 and matParams uniforms.
        /// `painted` off ([Shaders] pbr painted, ?painted=0) leaves M2's painted scale out.
        void setPbrLite(bool on, bool painted)
        {
            mPbrLite = on;
            mPbrPainted = painted;
        }

        /// OT3-2213: a state set whose diffuse texture is in materials.yaml's `grain` gets selfGrain = `amount`.
        void setSelfGrain(bool on, float amount)
        {
            mSelfGrain = on;
            mGrainAmount = amount;
        }

        /// OT3-1264: with PBR-lite, a state set whose diffuse texture is falling water (sceneutil/whitewater.hpp) gets
        /// whiteWater, matF0 and matParams of water.
        void setWhiteWater(bool on) { mWhiteWater = on; }

        void apply(osg::Node& node) override;

        void apply(osg::Drawable& drawable) override;
        void apply(osg::Geometry& geometry) override;

        void applyStateSet(osg::ref_ptr<osg::StateSet> stateset, osg::Node& node);

        void pushRequirements(osg::Node& node);
        void popRequirements();

    private:
        bool mAllowedToModifyStateSets;

        bool mAutoUseNormalMaps;
        std::string mNormalMapPattern;
        std::string mNormalHeightMapPattern;

        bool mAutoUseSpecularMaps;
        std::string mSpecularMapPattern;

        bool mConvertAlphaTestToAlphaToCoverage;
        bool mAdjustCoverageForAlphaTest;

        bool mSupportsNormalsRT;
        bool mWeatherParticleOcclusion = false;
        bool mPbrLite = false;
        bool mPbrPainted = true;
        bool mSelfGrain = false;
        bool mWhiteWater = false;
        float mGrainAmount = 1.f;

        ShaderManager& mShaderManager;
        Resource::ImageManager& mImageManager;

        struct ShaderRequirements
        {
            ShaderRequirements();
            ~ShaderRequirements() = default;

            // <texture stage, texture name>
            std::map<int, std::string> mTextures;

            int mColorMode;

            // Fixed-function material values (gl_FrontMaterial), fed as uniforms under GLES/WebGL
            // where there is no fixed-function pipeline.
            bool mHasMaterial = false;
            osg::Vec4f mMaterialEmission;
            osg::Vec4f mMaterialAmbient;
            osg::Vec4f mMaterialDiffuse;
            osg::Vec4f mMaterialSpecular;
            float mMaterialShininess = 0.f;

            bool mMaterialOverridden;
            bool mAlphaTestOverridden;
            bool mAlphaBlendOverridden;

            GLenum mAlphaFunc;
            float mAlphaRef;
            bool mWasBlended = false; // OT3-3651: cut out by a mesh fix, blended in the file
            bool mAlphaBlend;

            bool mBlendFuncOverridden;
            bool mAdditiveBlending;

            bool mDiffuseHeight; // true if diffuse map has height info in alpha channel
            bool mNormalHeight; // true if normal map has height info in alpha channel
            bool mReconstructNormalZ; // used for red-green normal maps (e.g. BC5)

            // -1 == no tangents required
            int mTexStageRequiringTangents;

            // OT3-924: bit N set when texture unit N carries an osg::TexMat here or upstream (a NIF
            // UVController, a NiTexturingProperty/BS UV transform). The web shader rewrite reads
            // gl_TextureMatrix[N] from the uniform osg_TextureMatrixN only for units listed in the
            // textureMatrixUniforms define, which createProgram builds from these bits.
            unsigned int mTexMatUnits = 0;

            bool mSoftParticles;

            bool mGrain = false; // OT3-2213: what selfGrain is here, set on this node or above it
            float mWhiteWater = 0.f; // OT3-1264: as mGrain, for whiteWater

            // the Node that requested these requirements
            osg::Node* mNode;
        };
        std::vector<ShaderRequirements> mRequirements;

        std::string mDefaultShaderPrefix;

        void createProgram(const ShaderRequirements& reqs);
        bool adjustGeometry(osg::Geometry& sourceGeometry, const ShaderRequirements& reqs);

        osg::ref_ptr<const osg::Program> mProgramTemplate;
    };

    class ReinstateRemovedStateVisitor : public osg::NodeVisitor
    {
    public:
        ReinstateRemovedStateVisitor(bool allowedToModifyStateSets);

        void apply(osg::Node& node) override;

    private:
        bool mAllowedToModifyStateSets;
    };

}

#endif
