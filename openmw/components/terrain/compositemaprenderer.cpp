// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#include "compositemaprenderer.hpp"

#include <osg/FrameBufferObject>
#include <osg/RenderInfo>
#include <osg/Texture2D>

#include <algorithm>
#include <vector>

#ifdef __EMSCRIPTEN__
#include <components/debug/debuglog.hpp>
#include <components/settings/values.hpp>
#include <emscripten.h>
#include <osg/GLExtensions>
#include <osg/Image>
#include <osg/VertexArrayState>

#include <iomanip>
#include <sstream>
#include <string>
#include <vector>
#endif

#ifdef OMW_WEBGPU
// OT3-248: the opt-in WebGPU engine records a composite map's layer passes into the WebGPU texture
// the distant chunks sample (wasm-build/webgpu/osg/osg_wgpu_bridge.cpp, which defines this) instead
// of drawing them into an FBO on the hidden GL context. False when the page runs WebGL2: the GL
// code below runs unchanged. drawImplementation's time budget applies to both.
namespace Terrain::WebGpu
{
    bool compileCompositeMap(CompositeMap& compositeMap, osg::RenderInfo& renderInfo);
}
#endif

namespace Terrain
{

#ifdef __EMSCRIPTEN__
    namespace
    {
        // OT3-811: THE LAND DRAWN BLACK. s989 (b7c67860, WebGL2 on ANGLE/Mesa, Arc A750) and s992
        // (0ed264dd) drew stretches of land around Balmora pure black (0,0,0 before the fog), with the
        // rocks and trees on them lit, at the same spots on every run; the WebGPU renderer drew the
        // same land lit. Black before the fog is a diffuse texel of zero (a composite map never
        // rendered, rendered black, or holding zero mips) or zero lighting, and the logs said
        // nothing. These counters and lines say which, per composite map: published as
        // globalThis.__omwCompositeStats (s989 logs it per shot) and logged as "[terrain] composite
        // map ..." (shipped to /clientlog), once per map.
        struct CompositeStats
        {
            double mAdded = 0;
            double mCompiled = 0;
            double mSkipped = 0;
            double mFboIncomplete = 0;
            double mNoPasses = 0;
            double mChecked = 0;
            double mBlack = 0;
            double mBlackMips = 0;
            double mRetried = 0;
            double mLost = 0;
            double mDrawnUnrendered = 0;
            bool mDirty = false;
        };
        CompositeStats sStats;

        // [Terrain] web composite check (play/index.html ?terraindiag=1): read every finished map back
        // (one row of level 0 and its 1x1 top mip). Each readback stalls on the GPU, so it is off by
        // default and only the harness turns it on.
        bool compositeCheckOn()
        {
            static const bool on = Settings::terrain().mWebCompositeCheck;
            return on;
        }

        std::string chunkOf(const CompositeMap& map)
        {
            std::ostringstream os;
            os << "chunk (" << map.mCenter.x() << "," << map.mCenter.y() << ") size " << map.mSize;
            return os.str();
        }

        std::string hex(unsigned int v)
        {
            std::ostringstream os;
            os << "0x" << std::hex << v;
            return os.str();
        }

        // What each pass samples: the layer texture (file, GL object, allocated, image kept) and the
        // blendmap's size. Logged with a black map.
        std::string describePasses(const std::vector<osg::ref_ptr<osg::Drawable>>& drawables, unsigned int contextID)
        {
            std::ostringstream os;
            for (const auto& drw : drawables)
            {
                const osg::StateSet* ss = drw ? drw->getStateSet() : nullptr;
                if (!ss)
                {
                    os << " [no stateset]";
                    continue;
                }
                const auto* layer = dynamic_cast<const osg::Texture2D*>(
                    ss->getTextureAttribute(0, osg::StateAttribute::TEXTURE));
                const auto* blend = dynamic_cast<const osg::Texture2D*>(
                    ss->getTextureAttribute(1, osg::StateAttribute::TEXTURE));
                os << " [";
                if (layer)
                {
                    const osg::Image* img = layer->getImage();
                    const osg::Texture::TextureObject* to = layer->getTextureObject(contextID);
                    os << (img && !img->getFileName().empty() ? img->getFileName() : std::string("?"))
                       << " gl " << (to ? to->id() : 0) << (to && to->isAllocated() ? " alloc" : "")
                       << (img ? (img->data() ? " image" : " image-nodata") : " no-image") << " fmt "
                       << hex(img ? img->getPixelFormat() : 0) << " mips " << (img ? img->getNumMipmapLevels() : 0)
                       << " min " << hex(layer->getFilter(osg::Texture::MIN_FILTER));
                }
                else
                    os << "no layer";
                if (blend)
                {
                    const osg::Image* img = blend->getImage();
                    os << "; blend " << (img ? img->s() : 0) << "x" << (img ? img->t() : 0);
                }
                os << "]";
            }
            return os.str();
        }

        void reportOnce(CompositeMap& map, Debug::Level level, const std::string& what)
        {
            if (map.mReported)
                return;
            map.mReported = true;
            Log(level) << "[terrain] composite map for " << chunkOf(map) << " " << what;
        }

        void publishStats()
        {
            static osg::Timer_t last = 0;
            const osg::Timer_t now = osg::Timer::instance()->tick();
            if (!sStats.mDirty || (last != 0 && osg::Timer::instance()->delta_s(last, now) < 1.0))
                return;
            last = now;
            sStats.mDirty = false;
            // Property by property: a comma outside parentheses would split the macro's argument.
            EM_ASM(
                {
                    var s = {};
                    s.added = $0;
                    s.compiled = $1;
                    s.skipped = $2;
                    s.fboIncomplete = $3;
                    s.noPasses = $4;
                    s.checked = $5;
                    s.black = $6;
                    s.blackMips = $7;
                    s.retried = $8;
                    s.lost = $9;
                    s.drawnUnrendered = $10;
                    s.at = Math.round(performance.now());
                    globalThis.__omwCompositeStats = s;
                },
                sStats.mAdded, sStats.mCompiled, sStats.mSkipped, sStats.mFboIncomplete, sStats.mNoPasses,
                sStats.mChecked, sStats.mBlack, sStats.mBlackMips, sStats.mRetried, sStats.mLost,
                sStats.mDrawnUnrendered);
        }

        // OT3-811: what the bound program's osg_ModelViewMatrix holds right before a pass draws (its
        // diagonal; identity for a composite pass). The zero matrix (GL's initial value) means the
        // State's matrices never reached this program and the pass drew nothing. Readback only.
        std::string probeModelViewUniform(osg::GLExtensions* ext)
        {
            GLint program = 0;
            glGetIntegerv(GL_CURRENT_PROGRAM, &program);
            if (program == 0 || !ext->glGetUniformLocation || !ext->glGetUniformfv)
                return "no program bound";
            const GLint loc = ext->glGetUniformLocation(static_cast<GLuint>(program), "osg_ModelViewMatrix");
            if (loc < 0)
                return "program " + std::to_string(program) + " has no osg_ModelViewMatrix";
            GLfloat m[16] = {};
            ext->glGetUniformfv(static_cast<GLuint>(program), loc, m);
            std::ostringstream os;
            os << "program " << program << " osg_ModelViewMatrix diagonal " << m[0] << "," << m[5] << "," << m[10]
               << "," << m[15];
            return os.str();
        }

        // Share of the texels of `rgba` (n texels) that are black (every channel <= 2).
        unsigned int countBlack(const unsigned char* rgba, unsigned int n)
        {
            unsigned int black = 0;
            for (unsigned int i = 0; i < n; ++i)
                if (rgba[i * 4] <= 2 && rgba[i * 4 + 1] <= 2 && rgba[i * 4 + 2] <= 2)
                    ++black;
            return black;
        }
    }
#endif

    void checkCompositeMapDrawn(CompositeMap& map, unsigned int contextID)
    {
#ifdef __EMSCRIPTEN__
        if (map.mReported)
            return;
        if (map.mSkipped)
        {
            ++sStats.mDrawnUnrendered;
            sStats.mDirty = true;
            reportOnce(map, Debug::Error,
                "is drawn but was never rendered: the renderer marked it done unused (its texture had no other owner)");
            return;
        }
        // Not finished yet: the renderer draws it before the scene this frame (setImmediate).
        if (map.mCompiled == 0 || !map.mDrawables.empty())
            return;
        const osg::Texture::TextureObject* to = map.mTexture ? map.mTexture->getTextureObject(contextID) : nullptr;
        if (!map.mRenderedTextureObject)
        {
            ++sStats.mDrawnUnrendered;
            sStats.mDirty = true;
            reportOnce(map, Debug::Error, "is drawn but nothing was ever rendered into it");
            return;
        }
        if (to != map.mRenderedTextureObject || to->id() != map.mRenderedTextureId)
        {
            ++sStats.mLost;
            sStats.mDirty = true;
            reportOnce(map, Debug::Error,
                "lost the texture it was rendered into (GL texture " + std::to_string(map.mRenderedTextureId) + " -> "
                    + std::to_string(to ? to->id() : 0) + "): the chunk samples an empty texture");
        }
#else
        (void)map;
        (void)contextID;
#endif
    }

    CompositeMapRenderer::CompositeMapRenderer()
        : mTargetFrameRate(120)
        , mMinimumTimeAvailable(0.0025)
    {
        setSupportsDisplayList(false);
        setCullingActive(false);

        mFBO = new osg::FrameBufferObject;
    }

    CompositeMapRenderer::~CompositeMapRenderer() = default;

    void CompositeMapRenderer::drawImplementation(osg::RenderInfo& renderInfo) const
    {
        double dt = mTimer.time_s();
        dt = std::min(dt, 0.2);
        mTimer.setStartTick();
        double targetFrameTime = 1.0 / static_cast<double>(mTargetFrameRate);
        double conservativeTimeRatio(0.75);
        double availableTime = std::max((targetFrameTime - dt) * conservativeTimeRatio, mMinimumTimeAvailable);

        std::lock_guard<std::mutex> lock(mMutex);

#ifdef __EMSCRIPTEN__
        publishStats();
#endif

        if (mImmediateCompileSet.empty() && mCompileSet.empty())
            return;

        // OT3-1526: a map that is looked at and waits for a layer's pipeline stays among the maps this frame needs, and is
        // finished in the frame the pipeline arrives. In the timed queue below it could miss that frame: the time ran out
        // over the others, none of them waited any more, and a minimap tile kept its land black for good. What that frame
        // draws is what it would have drawn at first sight with the pipeline there; until then a map costs an empty pass.
        std::vector<osg::ref_ptr<CompositeMap>> waiting;
        while (!mImmediateCompileSet.empty())
        {
            osg::ref_ptr<CompositeMap> node = *mImmediateCompileSet.begin();
            mImmediateCompileSet.erase(node);

            mMutex.unlock();
            compile(*node, renderInfo);
            mMutex.lock();

            // OT3-811: a map compile() could not finish (its framebuffer incomplete, or a black map
            // set to render again) goes back to the queue, as the timed loop below does. Upstream
            // dropped it here, and the chunk then sampled an empty texture for as long as it lived.
            if (node->mWaits)
                waiting.push_back(node);
            else if (node->mCompiled < node->mDrawables.size())
                mCompileSet.insert(node);
        }
        mImmediateCompileSet.insert(waiting.begin(), waiting.end());

        const auto deadline = std::chrono::steady_clock::now() + std::chrono::duration<double>(availableTime);
        // OT3-811 review: a map that made no progress this pass (its framebuffer stays incomplete) waits
        // for the next frame instead of going back to the front of the set, which is ordered by pointer:
        // re-inserted, it was taken again at once and could hold the whole time budget every frame, so no
        // other map ever rendered. A map that progressed goes on as upstream's loop does.
        std::vector<osg::ref_ptr<CompositeMap>> stalled;
        while (!mCompileSet.empty() && std::chrono::steady_clock::now() < deadline)
        {
            osg::ref_ptr<CompositeMap> node = *mCompileSet.begin();
            mCompileSet.erase(node);
            const size_t before = node->mCompiled;

            mMutex.unlock();
            compile(*node, renderInfo);
            mMutex.lock();

            if (node->mCompiled < node->mDrawables.size())
            {
                // We did not compile the map fully.
                // Place it back to queue to continue work in the next time.
                if (node->mCompiled > before)
                    mCompileSet.insert(node);
                else
                    stalled.push_back(node);
            }
        }
        for (auto& node : stalled)
            mCompileSet.insert(node);
        mTimer.setStartTick();
    }

    void CompositeMapRenderer::compile(CompositeMap& compositeMap, osg::RenderInfo& renderInfo) const
    {
        compositeMap.mWaits = false;
        // if there are no more external references we can assume the texture is no longer required
        if (compositeMap.mTexture->referenceCount() <= 1)
        {
            compositeMap.mCompiled = compositeMap.mDrawables.size();
#ifdef __EMSCRIPTEN__
            compositeMap.mSkipped = true;
            ++sStats.mSkipped;
            sStats.mDirty = true;
#endif
            return;
        }

#ifdef OMW_WEBGPU
        if (WebGpu::compileCompositeMap(compositeMap, renderInfo))
        {
            compositeMap.mWaits = compositeMap.mCompiled < compositeMap.mDrawables.size();
            compositeMap.mReported = true; // the WebGPU texture: none of the GL checks below apply
            return;
        }
#endif

        osg::Timer timer;
        osg::State& state = *renderInfo.getState();
        osg::GLExtensions* ext = state.get<osg::GLExtensions>();

        if (!mFBO)
            return;

        if (!ext->isFrameBufferObjectSupported)
            return;

        osg::FrameBufferAttachment attach(compositeMap.mTexture);
        mFBO->setAttachment(osg::Camera::COLOR_BUFFER, attach);
        mFBO->apply(state, osg::FrameBufferObject::DRAW_FRAMEBUFFER);

        GLenum status = ext->glCheckFramebufferStatus(GL_FRAMEBUFFER_EXT);

        if (status != GL_FRAMEBUFFER_COMPLETE_EXT)
        {
            GLuint fboId = state.getGraphicsContext() ? state.getGraphicsContext()->getDefaultFboId() : 0;
            ext->glBindFramebuffer(GL_FRAMEBUFFER_EXT, fboId);
            OSG_ALWAYS << "Error attaching FBO" << std::endl;
#ifdef __EMSCRIPTEN__
            ++sStats.mFboIncomplete;
            sStats.mDirty = true;
            reportOnce(compositeMap, Debug::Error,
                "could not be rendered: its framebuffer is incomplete (status " + hex(status) + "); queued again");
#endif
            return;
        }

        // inform State that Texture attribute has changed due to compiling of FBO texture
        // should OSG be doing this on its own?
        state.haveAppliedTextureAttribute(state.getActiveTextureUnit(), osg::StateAttribute::TEXTURE);

#ifdef __EMSCRIPTEN__
        // With the readback on, a map is rendered once more if it reads black, so its passes are kept
        // until it has been read.
        const bool check = compositeCheckOn();
        if (compositeMap.mCompiled == 0 && compositeMap.mDrawables.empty())
        {
            ++sStats.mNoPasses;
            sStats.mDirty = true;
            reportOnce(compositeMap, Debug::Error, "has no layer passes: it stays black");
        }
#else
        const bool check = false;
#endif

        for (size_t i = compositeMap.mCompiled; i < compositeMap.mDrawables.size(); ++i)
        {
            osg::Drawable* drw = compositeMap.mDrawables[i];
            osg::StateSet* stateset = drw->getStateSet();

            if (stateset)
                renderInfo.getState()->pushStateSet(stateset);

            renderInfo.getState()->apply();

#ifdef __EMSCRIPTEN__
            // OT3-811 ROOT CAUSE, PART 2 (the VAO fix below alone did not cure it: s992 on 73ca34a1,
            // engine with 8b7f24ac, still drew the composite chunks black on WebGL2, WebGPU lit).
            // terrain_composite.vert is `gl_Position = gl_ModelViewMatrix * gl_Vertex`. On the web
            // there are no fixed-function matrices: the shader manager rewrites gl_ModelViewMatrix to
            // `uniform mat4 osg_ModelViewMatrix` and State feeds it (setUseModelViewAndProjectionUniforms,
            // engine.cpp). That uniform is a PER-PROGRAM value, and OSG pushes the State's matrices
            // into the bound program only in RenderLeaf::render, after state.apply()
            // (applyModelViewAndProjectionUniformsIfRequired). These passes are drawn here, outside
            // any RenderLeaf, and terrain_composite is never drawn by one, so its osg_ModelViewMatrix
            // stayed at GL's initial value, the ZERO matrix: every vertex at (0,0,0,0), no triangle
            // rasterised, the zero-initialised RTT black, GL error 0x0 (s989 on 1d7e11cf: 58 of 58
            // maps read black, one-pass maps with no blendmap too). Every composite chunk (one cell
            // out and beyond, chunk size >= 2^[Terrain] composite map level) sampled black; the fog
            // from 12288 hides most of it, so it showed as black land only between about one cell
            // out and the fog, wherever the view reaches over the hills (Balmora). On desktop the
            // matrices are GL state shared by every program, so upstream never needed the call.
            // The State's modelview here is this renderer's leaf's: identity (the composite camera is
            // ABSOLUTE_RF with identity view and projection, world.cpp), which the passes' clip-space
            // quads expect, exactly what desktop's glLoadMatrix gives them.
            if (state.getUseModelViewAndProjectionUniforms())
                state.applyModelViewAndProjectionUniformsIfRequired();
            if (check && i == 0) // the map's first pass (a resumed map is not probed)
                compositeMap.mModelViewProbe = probeModelViewUniform(ext);
#endif

            glViewport(0, 0, compositeMap.mTexture->getTextureWidth(), compositeMap.mTexture->getTextureHeight());
#ifdef __EMSCRIPTEN__
            // OT3-811 ROOT CAUSE, PART 1: EVERY COMPOSITE MAP RENDERED BLACK ON WEBGL2 (s989 on 1d7e11cf:
            // 58 rendered, 58 read black, in Seyda Neen, Balmora and Vivec alike; a one-pass map with
            // no blendmap too, GL error 0x0). The web build forces vertex array objects on
            // (osg-emscripten.patch, State: _forceVertexArrayObject, as WebGL2 has no client arrays).
            // With VAOs on, Geometry::drawImplementation does not bind a VAO of its own: it sets its
            // arrays into the CURRENT VertexArrayState, and only while that VAS still says
            // getRequiresSetArrays(). Upstream calls drawImplementation here, inside this renderer's
            // own Drawable::draw, so the current VAS is the renderer's, and draw() clears its
            // requiresSetArrays (data variance not DYNAMIC) after the renderer's first draw, which
            // has nothing queued (the main menu). From then on every pass drew with the renderer's
            // VAO, which never received a vertex or texcoord array: no vertices, no fragments, and
            // the zero-initialised RTT stayed black. Drawable::draw is what a RenderLeaf calls: it gives each pass its own
            // VAS/VAO (created on first use, released with the pass) with its arrays set. Desktop
            // runs without VAOs, where both calls draw the same way, so it keeps upstream's call.
            drw->draw(renderInfo);
#else
            drw->drawImplementation(renderInfo);
#endif

            if (stateset)
                renderInfo.getState()->popStateSet();

            ++compositeMap.mCompiled;

            if (!check)
                compositeMap.mDrawables[i] = nullptr;
        }
#ifdef __EMSCRIPTEN__
        // Each pass's draw() left its own VAO bound (and a released pass's VAO is deleted later):
        // bind the renderer's again, as OSG's record of the current VAS expects.
        if (osg::VertexArrayState* vas = state.getCurrentVertexArrayState())
            state.bindVertexArrayObject(vas);
#endif
        const bool complete = compositeMap.mCompiled == compositeMap.mDrawables.size();

#ifdef __EMSCRIPTEN__
        const unsigned int contextID = state.getContextID();
        if (complete)
        {
            ++sStats.mCompiled;
            sStats.mDirty = true;
            if (const osg::Texture::TextureObject* to = compositeMap.mTexture->getTextureObject(contextID))
            {
                compositeMap.mRenderedTextureObject = to;
                compositeMap.mRenderedTextureId = to->id();
            }
        }
        // OT3-811 readback: one row through the middle of level 0, while the map's framebuffer is
        // still the one drawn into. A map whose passes drew nothing (or drew black) reads black here.
        bool renderAgain = false;
        bool level0Black = false;
        if (complete && check && compositeMap.mRenderedTextureId != 0)
        {
            ++sStats.mChecked;
            sStats.mDirty = true;
            const GLenum errBefore = glGetError(); // anything the passes raised
            const int width = compositeMap.mTexture->getTextureWidth();
            const int height = compositeMap.mTexture->getTextureHeight();
            std::vector<unsigned char> row(static_cast<size_t>(std::max(width, 1)) * 4, 0);
            ext->glBindFramebuffer(GL_READ_FRAMEBUFFER_EXT, mFBO->getHandle(contextID));
            glReadPixels(0, height / 2, width, 1, GL_RGBA, GL_UNSIGNED_BYTE, row.data());
            const GLenum errAfter = glGetError();
            const unsigned int black = countBlack(row.data(), static_cast<unsigned int>(width));
            if (width > 0 && black * 10 >= static_cast<unsigned int>(width) * 9)
            {
                ++sStats.mBlack;
                level0Black = true;
                renderAgain = compositeMap.mRetries == 0;
                Log(Debug::Error) << "[terrain] composite map for " << chunkOf(compositeMap) << " drew black"
                                  << (compositeMap.mRetries ? " again on its second render (kept)" : "") << ": " << black
                                  << "/" << width << " texels of its middle row, " << compositeMap.mDrawables.size()
                                  << " passes, GL texture " << compositeMap.mRenderedTextureId << ", GL error "
                                  << hex(errBefore) << " after the passes, " << hex(errAfter) << " after the read"
                                  << ", first pass " << compositeMap.mModelViewProbe
                                  << (renderAgain ? "; rendering it once more" : "") << ". Passes:"
                                  << describePasses(compositeMap.mDrawables, contextID);
            }
            else if (compositeMap.mRetries)
                Log(Debug::Error) << "[terrain] composite map for " << chunkOf(compositeMap)
                                  << " read fine on its second render: the first one was a transient fault";
            else
            {
                // One positive line per session: the proof the next run looks for (every map read
                // black before OT3-811 part 2; the first one checked says what the program held).
                static bool firstFineLogged = false;
                if (!firstFineLogged)
                {
                    firstFineLogged = true;
                    Log(Debug::Info) << "[terrain] composite map for " << chunkOf(compositeMap) << " read fine ("
                                     << (width - static_cast<int>(black)) << "/" << width
                                     << " texels of its middle row lit), first pass " << compositeMap.mModelViewProbe;
                }
            }
        }
        if (renderAgain)
        {
            // Draw it again next frame (drawImplementation puts it back in the queue); the second read
            // is logged either way and kept. Tells a transient state problem from a content one.
            ++sStats.mRetried;
            ++compositeMap.mRetries;
            compositeMap.mCompiled = 0;
            compositeMap.mRenderedTextureObject = nullptr;
            compositeMap.mRenderedTextureId = 0;
        }
        else if (complete)
            compositeMap.mDrawables = std::vector<osg::ref_ptr<osg::Drawable>>();
#else
        if (complete)
            compositeMap.mDrawables = std::vector<osg::ref_ptr<osg::Drawable>>();
#endif

        state.haveAppliedAttribute(osg::StateAttribute::VIEWPORT);

        GLuint fboId = state.getGraphicsContext() ? state.getGraphicsContext()->getDefaultFboId() : 0;
        ext->glBindFramebuffer(GL_FRAMEBUFFER_EXT, fboId);

#ifdef __EMSCRIPTEN__
        // OT3-917: THE DISTANT LAND WENT DARK IN SQUARE CHUNKS. The composite map's min filter is
        // mipmapped (applyFilterSettings: "texture mipmap = linear"), and WebGL2 has no texture
        // storage in OSG's eyes (GLES 3.0, no GL_ARB_texture_storage), so the RTT is a MUTABLE
        // texture. FrameBufferObject::apply then runs createRequiredTexturesAndApplyGenerateMipMap
        // when the attachment is set above, i.e. BEFORE the passes draw: it builds levels 1..N
        // from the empty (zero-initialised) level 0. The passes only ever write level 0, so every
        // minified sample of a composite-mapped chunk (chunk size >= 1 cell: the distant ring, and
        // any chunk seen at a grazing angle) blended toward black, and the land darkened at the
        // composite chunks' square edges. On desktop the RTT is immutable with one level (texture
        // storage), so it never sampled a mip and upstream never saw this. Rebuild the mip chain
        // from the finished level 0, outside the FBO.
        if (complete && !renderAgain
            && compositeMap.mTexture->getFilter(osg::Texture::MIN_FILTER) != osg::Texture::LINEAR
            && compositeMap.mTexture->getFilter(osg::Texture::MIN_FILTER) != osg::Texture::NEAREST
            && ext->glGenerateMipmap)
        {
            // As osgUtil::RenderStage does for a camera attachment with mipmap generation.
            state.setActiveTextureUnit(0);
            state.applyTextureAttribute(0, compositeMap.mTexture.get());
            ext->glGenerateMipmap(GL_TEXTURE_2D);

            // OT3-811 readback of the 1x1 top mip (the map's average): a map whose level 0 read fine
            // but whose mips are black shows black land only from a distance. If so, generate the
            // chain once more with the texture bound by hand (OSG's lazy bind is bypassed) and say
            // whether that cured it. Only over a level 0 that read fine: a map kept black after its
            // second render has black mips of course, and was logged as "drew black again" (1d7e11cf
            // logged both, and called that level 0 fine).
            if (check && compositeMap.mRenderedTextureId != 0 && !level0Black)
            {
                int top = 0;
                for (int s = std::max(compositeMap.mTexture->getTextureWidth(), compositeMap.mTexture->getTextureHeight());
                     s > 1; s >>= 1)
                    ++top;
                static GLuint probe = 0;
                if (!probe)
                    ext->glGenFramebuffers(1, &probe);
                const auto readTop = [&]() {
                    unsigned char px[4] = { 0, 0, 0, 0 };
                    ext->glBindFramebuffer(GL_READ_FRAMEBUFFER_EXT, probe);
                    ext->glFramebufferTexture2D(GL_READ_FRAMEBUFFER_EXT, GL_COLOR_ATTACHMENT0_EXT, GL_TEXTURE_2D,
                        compositeMap.mRenderedTextureId, top);
                    glReadPixels(0, 0, 1, 1, GL_RGBA, GL_UNSIGNED_BYTE, px);
                    ext->glFramebufferTexture2D(GL_READ_FRAMEBUFFER_EXT, GL_COLOR_ATTACHMENT0_EXT, GL_TEXTURE_2D, 0, 0);
                    ext->glBindFramebuffer(GL_READ_FRAMEBUFFER_EXT, fboId);
                    return countBlack(px, 1) == 1;
                };
                if (readTop())
                {
                    ++sStats.mBlackMips;
                    sStats.mDirty = true;
                    glActiveTexture(GL_TEXTURE0);
                    glBindTexture(GL_TEXTURE_2D, compositeMap.mRenderedTextureId);
                    ext->glGenerateMipmap(GL_TEXTURE_2D);
                    const GLenum err = glGetError();
                    const bool still = readTop();
                    // The raw bind above is not in OSG's record of unit 0: make it apply its own again.
                    state.setActiveTextureUnit(0);
                    state.haveAppliedTextureAttribute(0, osg::StateAttribute::TEXTURE);
                    reportOnce(compositeMap, Debug::Error,
                        std::string("has black mips (level ") + std::to_string(top)
                            + " averages black) over a level 0 that read fine; generated again with the texture bound by hand: "
                            + (still ? "still black" : "fixed") + ", GL error " + hex(err));
                }
            }
        }
#endif
    }

    void CompositeMapRenderer::setMinimumTimeAvailableForCompile(double time)
    {
        mMinimumTimeAvailable = time;
    }

    void CompositeMapRenderer::setTargetFrameRate(float framerate)
    {
        mTargetFrameRate = framerate;
    }

    void CompositeMapRenderer::addCompositeMap(CompositeMap* compositeMap, bool immediate)
    {
        std::lock_guard<std::mutex> lock(mMutex);
#ifdef __EMSCRIPTEN__
        ++sStats.mAdded;
        sStats.mDirty = true;
#endif
        if (immediate)
            mImmediateCompileSet.insert(compositeMap);
        else
            mCompileSet.insert(compositeMap);
    }

    void CompositeMapRenderer::setImmediate(CompositeMap* compositeMap)
    {
        std::lock_guard<std::mutex> lock(mMutex);
        CompileSet::iterator found = mCompileSet.find(compositeMap);
        if (found == mCompileSet.end())
            return;
        else
        {
            mImmediateCompileSet.insert(compositeMap);
            mCompileSet.erase(found);
        }
    }

    size_t CompositeMapRenderer::getCompileSetSize() const
    {
        std::lock_guard<std::mutex> lock(mMutex);
        return mCompileSet.size();
    }

    CompositeMap::CompositeMap()
        : mCompiled(0)
    {
    }

    CompositeMap::~CompositeMap() {}

}
