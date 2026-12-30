// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 1 (docs/webgpu-engine/PLAN.md): the switch ?wgen=1, and the one object that joins the parts:
// it hears the engine's hooks (components/sceneutil/wgen.hpp), runs each part at its place in the frame, and draws.
//
//   frameBegins()   the last frame is submitted. Answers of material and recording, then what came in, left or moved, then the
//                   claimed bits. After it nothing changes until the next one: a group is drawn by exactly one path.
//   chunksInView()  in the scene camera's cull, before the chunks are walked
//   viewTest()      after the walk: the groups in view, the lamps that reach them
//   sunBegins(), sunChunks(), sunWalked(), drawSun()   with ?wgenshadow=1: the sun's shadow maps (gen_sun_osg.hpp)
//   ?wglamps=cell|all: the lamps by cell (gen_lights_cluster_gpu.hpp); no hook of its own
//   ?wglampshadow=2|4: shadows of that many lamps in rooms (gen_lampshadow_gpu.hpp); no hook either
//   draw()          when our drawable's turn comes, inside the scene pass: matrices, blocks, bundles
//
// Whatever is missing or goes wrong, the claimed mask is 0 and today's path draws everything. Main thread, but chunkMade().
#include "gen_bridge.hpp"
#include "gen_frame_osg.hpp"
#include "gen_ground_osg.hpp"
#include "gen_state_osg.hpp"
#include "gen_sun_osg.hpp"
#include "gen_view_osg.hpp"
#include "gen_world_osg.hpp"

#include "../gen/gen_cull.hpp"
#include "../gen/gen_frame_gpu.hpp"
#include "../gen/gen_gpu.hpp"
#include "../gen/gen_join.hpp"
#include "../gen/gen_lampshadow_gpu.hpp"
#include "../gen/gen_lights_cluster_gpu.hpp"
#include "../gen/gen_record.hpp"
#include "../gen/world.hpp"
#include "../wg_device.hpp"

#include <apps/openmw/mwrender/vismask.hpp>
#include <components/misc/constants.hpp>
#include <components/sceneutil/lightmanager.hpp>
#include <components/sceneutil/wgen.hpp>

#include <osg/Camera>
#include <osg/Drawable>
#include <osg/Geometry>
#include <osg/observer_ptr>
#include <osgUtil/CullVisitor>
#include <osgUtil/StateGraph>

#include <emscripten/emscripten.h>

#include <algorithm>
#include <cstdio>
#include <fstream>
#include <memory>
#include <optional>
#include <unordered_map>

namespace omw::gen
{
    namespace
    {
        class Glue;
        Glue* gGlue = nullptr; // never deleted: the page ends first

        // Recording new bundles may take so long in a frame. A group waits on the old path meanwhile.
        constexpr double kRecordMs = 1.0; // a guess until the card run says recordOnceMs

        // Ours, under the scene root: no box (it would widen the range that the shadow maps are fitted to), never culled, drawn in
        // bin 0 of the scene camera and nowhere else.
        class Drawable final : public osg::Drawable
        {
        public:
            Drawable()
            {
                setName("wgen");
                setCullingActive(false);
                setUseDisplayList(false);
                setUseVertexBufferObjects(false);
                setSupportsDisplayList(false);
            }
            Drawable(const Drawable& o, const osg::CopyOp& op)
                : osg::Drawable(o, op)
            {
            }
            META_Node(OmwGen, Drawable)
            osg::BoundingBox computeBoundingBox() const override { return osg::BoundingBox(); }
            osg::BoundingSphere computeBound() const override { return osg::BoundingSphere(); }
            void drawImplementation(osg::RenderInfo&) const override {} // the bridge calls draw() in its place
        };

        class Glue final : public SceneUtil::WGen::Hooks, Materials, GroundMaterials, OmwWgpu::GenAccess::Listener
        {
        public:
            Glue(bool check, bool ground, bool sun, LampMode lamps, std::uint32_t lampShadows)
                : mCheck(check)
                , mReader(mTable)
                , mWorldOsg(mWorld, *this, MWRender::Mask_Claimed, MWRender::Mask_Object)
                , mSunWanted(sun)
                , mShadowLamps(lampShadows)
            {
                if (ground)
                    mGround.emplace(mWorld, static_cast<GroundMaterials&>(*this), unsigned(MWRender::Mask_Terrain));
                if (lamps != LampMode::Lists)
                    mMany.emplace(lamps);
            }

            // ---- SceneUtil::WGen::Hooks -----------------------------------------------------------------------------------------
            unsigned int claimedMask() const override { return taking() ? unsigned(MWRender::Mask_Claimed) : 0u; }

            // ---- the sun's shadow maps (gen_sun_osg.hpp); without ?wgenshadow=1 mSun is empty and all of it answers "today's path"
            unsigned int sunBegins(float offsetFactor, float offsetUnits) override
            {
                return mSun && taking() && mSun->begins(offsetFactor, offsetUnits) ? unsigned(MWRender::Mask_Claimed) : 0u;
            }
            bool sunWalks() const override { return mSun && mSun->walking(); }
            void sunChunks(const std::vector<osg::Node*>& chunks) override { mWorld.sunChunks(mWorldOsg.groupsOf(chunks)); }
            void sunWalked(const osg::Camera& camera, const osg::Polytope& inLight, unsigned int mask) override
            {
                mSun->walked(camera, inLight, mViewTest,
                    [&](std::uint32_t slot) { return mWorld.sunTakes(slot) && (kindOf(slot) & mask) != 0; });
                mWorld.sunChunks({}); // the next map's walk names its own
            }
            void drawSun(osg::RenderInfo& info)
            {
                const osg::Camera& camera = *info.getCurrentCamera();
                const auto groupAt = [this](std::uint32_t slot) { return mWorld.groupAt(slot); };
                if (!OmwWgpu::GenBridge::counting())
                    return mSun->draw(camera, groupAt);
                mSun->shapes(camera, mCountParts);
                const std::uint32_t before = mSun->counts.gpu.draws;
                mSun->draw(camera, groupAt);
                if (mSun->counts.gpu.draws != before)
                    count(camera, mCountParts, [](std::uint32_t) { return true; });
            }

            void sceneMade(osg::Group& sceneRoot) override
            {
                mLamps = dynamic_cast<SceneUtil::LightManager*>(&sceneRoot);
                mDrawable = new Drawable;
                // One of its own, empty: OSG applies the innermost StateSet of a leaf but does not push it, so what it sets stands nowhere in
                // State::getUniformMap(), where frameValues() looks. Without this it was the LightManager's: no sun on any wall (26 December).
                mDrawable->getOrCreateStateSet();
                mDrawable->setCullCallback(new Cull);
                sceneRoot.addChild(mDrawable);
                OmwWgpu::GenBridge::setDrawable(mDrawable, [](osg::RenderInfo& info) { gGlue->draw(info); });
            }

            void frameBegins() override
            {
                const double start = emscripten_get_now();
                mOutsideMs = mRecordMs = mInsideMs = 0;
                mWasOutdoors = std::exchange(mOutdoors, false);
                mOn = mFed = false;
                mWhy = nullptr;
                begin();
                mOn = !mWhy;
                mBegun = true;
                // What release() has just let go was in no recording any more.
                mGoneSeen = mTable.gone();
                mDead = false;
                mOutsideMs = emscripten_get_now() - start - mRecordMs;
            }

            void offer(osg::Node& base) override { mWorldOsg.offer(base); }
            void drop(osg::Node& base) override { mWorldOsg.drop(base); }
            void move(osg::Node& base) override { mWorldOsg.move(base); }
            void change(osg::Node& base, SceneUtil::WGen::Change) override { mWorldOsg.change(base); }
            void clear() override { mWorldOsg.clear(); }
            void reread() override
            {
                mBaseWanted = true;
                mReread = true;
            }
            void chunkMade(osg::Group& chunk, osg::Group* merged, const osg::Vec3f& origin, bool active) override
            {
                omw::gen::chunkMade(chunk, merged, origin, active);
            }

            void groundInView(osgUtil::CullVisitor&, const std::vector<osg::Group*>& places) override
            {
                if (!mGround || !mFed)
                    return;
                const double start = emscripten_get_now();
                mGround->inView(places);
                mInsideMs += emscripten_get_now() - start;
            }

            void chunksInView(osgUtil::CullVisitor&, const std::vector<osg::Node*>& chunks) override
            {
                mOutdoors = true;
                if (!mFed) // what is named here is taken in by the next begin(). Where that fails for good, it would pile up
                    return;
                const double start = emscripten_get_now();
                if (mGround)
                {
                    mKeys = mWorldOsg.groupsOf(chunks);
                    mGround->addKeys(mKeys);
                    mWorld.setChunks(mKeys,
                        [this](std::uint64_t key) { return mGround->has(key) ? mGround->read(key) : mWorldOsg.readChunk(key); });
                }
                else
                    mWorld.setChunks(mWorldOsg.groupsOf(chunks), [this](std::uint64_t key) { return mWorldOsg.readChunk(key); });
                mInsideMs += emscripten_get_now() - start;
            }

            SceneUtil::WGen::DepthRange viewTest(osgUtil::CullVisitor& cv, bool) override
            {
                SceneUtil::WGen::DepthRange range;
                mInView = GroupsInView();
                mParts.clear();
                if (!taking() || !mLamps)
                    return range;
                const double start = emscripten_get_now();
                mView = viewOf(cv);
                const unsigned mask = cv.getTraversalMask(); // kinds that this camera does not show
                mViewTest.test(
                    mView, [&](std::uint32_t slot) { return mWorld.takes(slot) && (kindOf(slot) & mask) != 0; },
                    mInView, &mParts);
                lampsInReach(cv, *mLamps, mLampsNow);
                mLights.set(mView.worldToView, mLampsNow);
                if (mShadows)
                {
                    mShadows->pick(mLampsNow, mView.worldToView, (start - std::exchange(mPickedAt, start)) / 1000, !mOutdoors);
                    mLights.shadowSlots([this](std::int32_t light) { return mShadows->slotOf(light); });
                }
                if (mLights.dropped() && !mSaidLamps)
                {
                    mSaidLamps = true;
                    std::printf("[gpu] wgen: %zu lamps more than %u in reach: the farthest are left out\n", mLights.dropped(),
                        unsigned(kMaxLights));
                }
                if (mMany)
                    mMany->lists(mWorld, mLights.reach(), mLists);
                else
                    mWorld.lights(mLights.reach(), mLists);
                mStore.lists(mLists);
                range.mNear = mInView.nearDepth;
                range.mFar = mInView.farDepth;
                mInsideMs += emscripten_get_now() - start;
                return range;
            }

            // Our drawable is met by the scene camera's cull: what stands above it is what stands above every shape of the scene.
            void met(osgUtil::CullVisitor& cv)
            {
                if (!mBaseWanted)
                    return;
                mBase.clear();
                for (const osgUtil::StateGraph* g = cv.getCurrentStateGraph(); g; g = g->_parent)
                    if (g->getStateSet())
                        mBase.emplace_back(g->getStateSet());
                std::reverse(mBase.begin(), mBase.end());
                mBaseWanted = false;
                mBaseNew = true;
            }

            void draw(osg::RenderInfo& info)
            {
                OmwWgpu::GenAccess* scene = OmwWgpu::Scene::instance().gen();
                if (!mStarted || !scene)
                    return;
                WGPURenderPassEncoder pass = scene->takePass();
                if (!pass)
                    return;
                const double start = emscripten_get_now();
                osg::State& state = *info.getState();
                mCamera = info.getCurrentCamera();

                PassMapViews views;
                passMaps(state, *scene, views);
                PassMaps maps;
                std::copy(std::begin(views.view), std::end(views.view), maps.view);
                std::copy(std::begin(views.smp), std::end(views.smp), maps.smp);
                const void* mapIds[3] = {}; // kPassMapNames
                for (int i = 0; i < 3; ++i)
                {
                    const OmwWgpu::TextureSource* source = OmwWgpu::GenBridge::stateTexture(state, kPassMapNames[i]);
                    mapIds[i] = source ? source->id : nullptr;
                }
                mHaveMaps = true;
                // The bundles name the maps of the last picture. Other ones now (shadows on or off, another size): the old ones live until
                // the submit, so this picture is drawn with them, and step() records for the new ones. The old path has left the groups
                // out already: without them the houses would be missing for a picture. Only a map that is destroyed would cost the frame.
                const bool mapsDead = !mMaps.seen(maps, mapIds);
                if (!taking() || mDead || mapsDead)
                {
                    if (taking())
                        ++mSkipped;
                    mInView = GroupsInView();
                    mParts.clear();
                }
                if (!mInView.slots.empty())
                {
                    frameValues(state, scene->mainPass().conv, mValues);
                    mFrame.blocks(mValues.block, mValues.block2);
                    mFrame.lights(mLights);
                    if (mMany)
                        mMany->write(mView, mLights);
                    if (mShadows)
                        mShadows->write(mView.worldToView);
                    mFrame.groups(mStore, mStore.matrices(mView.worldToView, mInView.slots));
                    if (!mValues.missing.empty() && !mSaidMissing)
                    {
                        mSaidMissing = true;
                        std::printf("[gpu] wgen: nothing above the scene sets: %s\n", mValues.missing.c_str());
                    }
                }
                mDraws->run(pass, scene->mainPass(), mInView, mParts);
                scene->givePass();
                if (OmwWgpu::GenBridge::counting())
                    count(*mCamera, mParts, [this](std::uint32_t slot) { return mDraws->ran(slot); });
                mDrawnSince = true;
                mInsideMs += emscripten_get_now() - start;
                report();
            }

            // ?wgen=check: today's path is about to draw this shape.
            void check(const osg::Camera& camera, const osg::Geometry& shape, const OmwWgpu::DrawInputs& in, const OmwWgpu::GlDrawState& gl,
                const std::string& vertexHash16, const std::string& fragmentHash16)
            {
                if (!mStarted || camera.getName() != Constants::SceneCamera)
                    return;
                if (const std::uint64_t key = reinterpret_cast<std::uintptr_t>(&shape); mGround && mGround->has(key))
                {
                    const Group* piece = mWorld.groupOf(key);
                    if (!piece)
                        return; // it stays old
                    const MaterialHandle h = mReader.pick(*piece, in);
                    if (h.slot == kNone && !std::exchange(mSaidPass, true))
                        std::printf("[gpu] wgen: check: a pass of the ground that the new path does not have\n");
                    if (h.slot == kNone || !mReader.check(h, *mGpu, in, gl, vertexHash16, fragmentHash16))
                        ++mDiffer;
                    ++mCompared;
                    return;
                }
                const auto it = mChecked.find(&shape);
                if (it == mChecked.end())
                    return;
                Checked& c = it->second;
                if (!c.shape.valid()) // the shape that was read is gone, and this one, which was never read, got its address
                {
                    ++mReused;
                    return;
                }
                if (c.several || !mTable.get(c.material))
                    return;
                if (!mReader.check(c.material, *mGpu, in, gl, vertexHash16, fragmentHash16))
                {
                    ++mDiffer;
                    if (!std::exchange(c.said, true) && mNamed < 40)
                    {
                        ++mNamed;
                        std::string above;
                        const osg::Node* n = &shape;
                        for (int i = 0; i < 8 && n->getNumParents() != 0; ++i)
                            above += (above.empty() ? "" : " < ") + ((n = n->getParent(0))->getName().empty() ? std::string("-") : n->getName());
                        std::printf("[gpu] wgen: check: a shape that differs: \"%s\" under %s, %u parents, shader %s %s\n", shape.getName().c_str(),
                            above.c_str(), shape.getNumParents(), vertexHash16.c_str(), fragmentHash16.c_str());
                    }
                }
                ++mCompared; // __omwWgen has the numbers, StateReader::check the reasons in the log
            }

            // ---- GenAccess::Listener: at any time in the frame; noted, and answered in the next frameBegins() ---------------------
            void textureGone(const void* id) override
            {
                mGpu->textureGone(id);
                // Outside an open frame a texture is destroyed at once, not after the submit. If a material names it, a recording may.
                const std::uint64_t gone = mTable.gone();
                const bool inFrame = OmwWgpu::Scene::instance().inFrame();
                if (!inFrame)
                    mDead = mDead || gone != mGoneSeen;
                mMaps.gone(id, inFrame);
                mGoneSeen = gone;
            }
            void passMapsGone() override { mMaps.destroyed(); }
            void geometryGone(const void* id) override
            {
                if (!mFed && ++mGoneUnheard > 4096) // nobody asks (begin() fails): names are not kept, everything is asked again then
                {
                    mAnswers.again();
                    if (mSun)
                        mSun->again();
                    return;
                }
                mAnswers.meshGone(reinterpret_cast<std::uint64_t>(id));
                if (mSun)
                    mSun->meshGone(reinterpret_cast<std::uint64_t>(id));
            }
            void buffersMoved() override { mAnswers.again(); }
            // A material holds its samplers by value (MapRef::sampler), so its bind group alone would be made with the old ones again.
            void samplersChanged() override
            {
                mGpu->samplersChanged();
                reread();
            }
            void submitted() override { mBegun = false; }

        private:
            // Loading screens, message boxes, films and screenshots are pictures without a frameBegins(). What went in the picture before
            // is destroyed by then and nobody has told the recorder, so the old path draws them whole.
            bool taking() const { return mOn && mBegun; }

            struct Cull : osg::DrawableCullCallback
            {
                bool cull(osg::NodeVisitor* nv, osg::Drawable*, osg::RenderInfo*) const override // true: leave it out
                {
                    osgUtil::CullVisitor* cv = nv->asCullVisitor();
                    const osg::Camera* camera = cv ? cv->getCurrentCamera() : nullptr;
                    if (!camera || camera->getName() != Constants::SceneCamera)
                        return true;
                    gGlue->met(*cv);
                    return false;
                }
            };

            // The kind of a claimed group, whatever its node carries now.
            unsigned kindOf(std::uint32_t slot) const
            {
                const unsigned ground = mGround ? mGround->kindOf(slot) : 0;
                return ground ? ground : mWorldOsg.parentMask(slot);
            }

            // OT3-2583, ?wgcount=1 only: what was just drawn, for the table of today's draws (gen/wg_count.hpp). A shape that is not on the
            // card was not drawn (it is in `missing`).
            template <class Ran>
            void count(const osg::Camera& camera, const std::vector<PartInView>& parts, Ran&& ran)
            {
                OmwWgpu::GenAccess& scene = *OmwWgpu::Scene::instance().gen();
                mCounted.clear();
                for (const PartInView& p : parts)
                {
                    const Group* group = ran(p.slot) ? mWorld.groupAt(p.slot) : nullptr;
                    if (!group || p.part >= group->parts.size())
                        continue;
                    const Mesh& mesh = group->parts[p.part].mesh;
                    const MaterialDesc* material = mTable.get(group->parts[p.part].material);
                    OmwWgpu::GenAccess::MeshPlace at;
                    if (!material
                        || scene.mesh(reinterpret_cast<const void*>(static_cast<std::uintptr_t>(mesh.geometryId)), mesh.geometryVersion,
                               reinterpret_cast<const void*>(static_cast<std::uintptr_t>(mesh.primitiveId)), mesh.primitiveVersion, at)
                            != OmwWgpu::GenAccess::Has::Yes)
                        continue;
                    omw::wg::count::Fresh f;
                    f.mask = kindOf(p.slot);
                    f.paged = mWorld.paged(p.slot);
                    f.near = (group->flags & Group_Near) != 0;
                    f.surface = material->state & (kStateBlendFirst | kStateBlendAdd) ? omw::wg::count::Surface::Blended
                        : surfaceOf(material->state) == Surface::CutOut               ? omw::wg::count::Surface::Cutout
                                                                                      : omw::wg::count::Surface::Solid;
                    f.mode = at.topology == OmwWgpu::Topology::TriangleList ? 4 // as GL numbers them
                        : at.topology == OmwWgpu::Topology::TriangleStrip   ? 5
                                                                            : 0;
                    f.vertices = at.indexCount;
                    mCounted.push_back(f);
                }
                OmwWgpu::GenBridge::countFresh(camera, mCounted);
            }

            // ---- GroundMaterials
            MaterialHandle acquireGround(
                const std::vector<const osg::StateSet*>& chain, const osg::Geometry& shape, bool& later) override
            {
                StateReader::Answer why = StateReader::Answer::Never;
                const MaterialHandle h = mReader.acquireGround(chain, shape, &why);
                later = later || why == StateReader::Answer::NotYet;
                return h;
            }
            std::uint64_t stateOf(MaterialHandle h) const override
            {
                const MaterialDesc* d = mTable.get(h);
                return d ? d->state : 0;
            }

            // ---- Materials
            MaterialHandle acquire(
                const std::vector<const osg::StateSet*>& chain, const osg::Geometry& shape, bool& later) override
            {
                StateReader::Answer why = StateReader::Answer::Never;
                const MaterialHandle h = mReader.acquire(chain, shape, &why);
                later = why == StateReader::Answer::NotYet;
                if (mCheck && h.slot != kNone)
                {
                    // Copies of a model may share the shape and differ in what stands above it: then nobody knows whose draw it is.
                    Checked& c = mChecked[&shape];
                    if (!c.shape.valid() || !mTable.get(c.material))
                        c = Checked{ h, false, false, &shape };
                    else if (!(c.material == h))
                        c.several = true;
                }
                return h;
            }

            bool start()
            {
                if (mStarted)
                    return true;
                if (!omw::wg::device() || !OmwWgpu::Scene::instance().ready())
                    return false;
                OmwWgpu::GenAccess* scene = OmwWgpu::Scene::instance().gen(true);
                if (!scene || !mFrame.ready())
                    return false;
                LampOptions lamps;
                lamps.cells = mMany.has_value();
                if (mShadowLamps)
                {
                    mShadows.emplace(*scene, mShadowLamps);
                    lamps.shadows = [this] { return mShadows->layout(); };
                }
                mGpu.emplace(*scene, mTable, std::move(lamps));
                mDraws.emplace(*mGpu);
                scene->listen(this);
                if (mSunWanted)
                {
                    SurfaceGroups surfaces;
                    surfaces.layout = [this] { return mGpu->surfaceLayout(); };
                    surfaces.group = [this](MaterialHandle h) { return mGpu->surfaceGroup(h); };
                    surfaces.desc = [this](MaterialHandle h) { return mTable.get(h); };
                    mSun.emplace(*scene, std::move(surfaces));
                    OmwWgpu::GenBridge::setStage([](const osg::Camera& camera) { return gGlue->mSun->wants(camera); },
                        [](osg::RenderInfo& info) { gGlue->drawSun(info); });
                }
                std::string stamp;
                std::ifstream("/resources/shaders/wgsl/content.hash") >> stamp;
                fetchPack(*mGpu, stamp);
                if (mGround)
                    fetchPack(*mGpu, stamp, Surface::Ground);
                if (cutoutsTaken())
                    fetchPack(*mGpu, stamp, Surface::CutOut);
                mStarted = true;
                std::printf("[gpu] wgen: on (docs/webgpu-engine): solid statics are drawn by the new path as they become ready\n");
                return true;
            }

            void no(const char* why)
            {
                if (!mWhy)
                    mWhy = why;
            }

            void begin()
            {
                if (!omw::wg::device() || !mFrame.ready())
                    return no("no device");
                if (!start())
                    return no("not started");
                if (OmwWgpu::Scene::instance().inFrame()) // no swap came: what the last frame recorded is not submitted yet
                    return no("a frame is still open");
                mTable.endFrame();
                if (mBaseNew)
                {
                    std::vector<const osg::StateSet*> base;
                    for (const auto& set : mBase)
                        base.push_back(set);
                    mReader.setBase(base);
                    mBaseNew = false;
                    mBaseSet = true;
                    if (std::exchange(mReread, false))
                    {
                        mWorldOsg.reread();
                        if (mGround)
                            mGround->reread();
                    }
                }
                if (!mBaseSet || !mHaveMaps)
                    return no("no frame yet");
                if (mMany && !mMany->ready())
                    return no("no buffer for the lamps");
                if (mShadows && !mShadows->group())
                    return no("no maps for the lamps yet");

                // Another scene pass than in the last frame: the old path draws until everything is recorded for the new one.
                OmwWgpu::PostSceneConfig pass;
                const bool known = OmwWgpu::GenBridge::passSettings(mCamera, 0, pass);
                pass.width = pass.height = 0; // a bundle does not name it, and an adaptive render scale moves it often
                if (known != mPassKnown || (known && !(pass == mPass)))
                {
                    mPassKnown = known;
                    mPass = pass;
                    mHold = true;
                    mDrawnSince = false;
                }

                if (mGpu->beginFrame())
                    mAnswers.again();
                mFrame.room(mStore.size());
                if (mCheck)
                    no("?wgen=check"); // today's path draws everything, and is asked what with
                mGoneUnheard = 0;
                mAnswers.refresh(mTable, *mGpu, mTold);
                mDraws->material(mTold);
                mJoined.tell(JoinedAnswers::Material, mTold);

                const double start = emscripten_get_now();
                FrameBuffers buffers;
                buffers.frame = mFrame.frame;
                buffers.frame2 = mFrame.frame2;
                buffers.groups = mFrame.matrices;
                buffers.lights = mFrame.lightColumns;
                buffers.groupLights = mFrame.lists;
                if (mMany)
                    buffers.cells = mMany->buffer();
                mPassGroup = mGpu->passGroup(mMaps.maps());
                mTold.clear();
                mDraws->paged(mWasOutdoors);
                mDraws->step(mGpu->frameGroup(buffers), mPassGroup, kRecordMs, mTold, mShadows ? mShadows->group() : nullptr);
                mRecordMs = emscripten_get_now() - start;
                mJoined.tell(JoinedAnswers::Recording, mTold);
                if (mSun)
                {
                    mSun->ask(mTable, mTold);
                    mJoined.tell(JoinedAnswers::Depth, mTold);
                }
                mJoined.take(mTold);
                mWorld.answers(mTold);

                mWorldOsg.feed();
                if (mGround)
                    mGround->feed();
                const WorldFrame frame = mWorld.beginFrame([this](std::uint64_t key) {
                    return mGround && mGround->has(key) ? mGround->look(key) : mWorldOsg.look(key); },
                    World::kChecksPerFrame, emscripten_get_now() / 1000);
                mFed = true;
                // Each of the two passes over the keys of the other.
                mWorldOsg.write(frame.masks);
                if (mGround)
                    for (const MaskWrite& w : frame.masks)
                        mGround->write(w);
                hand(frame.changes);
                if (mSun)
                    mSun->claimed(mWorld);
                if (mShadows) // here no frame is open (above), and what stands in the world is what this picture shows
                    mShadows->draw(mTable, mViewTest, // in rooms only, and the street that is kept for the way out may lie at the same numbers
                        [this](std::uint32_t slot) { return mWorld.paged(slot) ? nullptr : mWorld.groupAt(slot); });
                mWorldOsg.release(frame.released);
                if (mGround)
                    for (const std::uint64_t key : frame.released)
                        mGround->release(key);
                for (const MaterialHandle& h : frame.unused)
                    mTable.release(h);
                for (const GaveBack& g : frame.gaveBack)
                    if (mSaidBack < 20)
                    {
                        ++mSaidBack;
                        std::printf("[gpu] wgen: a hook is missing: a group had changed (why=%d)\n", int(g.why));
                    }

                // One picture is enough: run() has seen the new pass in it, and step() above has taken every group back that was
                // recorded for the old one. They return one by one.
                if (mHold && mDrawnSince)
                    mHold = false;
                if (mHold)
                    no("the scene pass has changed");
                if (!mMaps.begins()) // destroyed since the last draw(): the next one sees the new ones, and the old path makes this picture
                    no("a map of the pass is gone");
                if (!EM_ASM_INT({ return globalThis.__omwWgenShow === false ? 0 : 1; }))
                    no("__omwWgenShow = false");
            }

            void hand(const WorldChanges& changes)
            {
                if (changes.empty())
                    return;
                if (changes.everythingLeft)
                    mAnswers.everythingLeft();
                for (const GroupHandle& h : changes.left)
                    mAnswers.left(h);
                for (const WorldChanges::Enter& e : changes.entered)
                    mAnswers.enter(e.handle, e.group);
                mJoined.apply(changes);
                mDraws->apply(changes);
                mViewTest.apply(changes);
                mStore.apply(changes);
                if (mMany)
                    mMany->apply(changes);
                if (mShadows)
                    mShadows->apply(changes, mTable);
                if (mSun)
                    mSun->apply(changes);
            }

            void report()
            {
                const Draws::Counts& c = mDraws->counts();
                std::uint32_t pieces = 0;
                if (mGround)
                    for (const std::uint32_t slot : mInView.slots)
                        pieces += mGround->kindOf(slot) != 0;
                EM_ASM(
                    {
                        var w = globalThis.__omwWgen || (globalThis.__omwWgen = {});
                        w.on = !!$0;
                        w.why = $1 ? UTF8ToString($1) : "";
                        w.draws = w.instances = $2;
                        w.tris = $3;
                        w.cullMs = $4;
                        w.encodeMs = $5;
                        w.insideMs = $6;
                        w.groups = $7;
                        w.missing = $8;
                        w.skipped = $9;
                        w.ground = $13; // pieces of land among the groups
                        w.known = $14; // groups of the scene, in view or not; indoors with the street that is kept
                        w.claimed = $15;
                        if ($10) { // ?wgen=check: shapes the new path has a material for, today's draws of them, and how many differ
                            w.shapes = $10;
                            w.compared = $11;
                            w.differ = $12;
                        }
                    },
                    mOn ? 1 : 0, mWhy, c.draws, double(c.triangles), mOutsideMs, mRecordMs, mInsideMs, c.ran, c.missing, mSkipped,
                    unsigned(mChecked.size()), double(mCompared), double(mDiffer), pieces, unsigned(mWorld.known()), unsigned(mWorld.claimedGroups()));
                if (mCheck) // draws of shapes that got the address of one that is gone: not compared, and not counted as good
                    EM_ASM({ globalThis.__omwWgen.reused = $0; }, double(mReused));
                if (mMany)
                    EM_ASM(
                        {
                            var w = globalThis.__omwWgen;
                            w.lamps = {};
                            w.lamps.reach = $0; // lamps in reach
                            w.lamps.entries = $1; // names of lamps in all cells
                            w.lamps.whole = !!$2; // they did not fit: every pixel goes through all
                        },
                        unsigned(mLights.reach().size()), mMany->cells().entries(), mMany->cells().isWhole() ? 1 : 0);
                if (mShadows)
                    EM_ASM(
                        {
                            var w = globalThis.__omwWgen;
                            w.lampShadows = {};
                            w.lampShadows.maps = $0; // drawn since the start: it stands still while nothing moves
                            w.lampShadows.draws = $1;
                            w.lampShadows.waiting = $2; // shapes that are not on the card yet, in the maps of now
                            w.lampShadows.never = $3; // shapes left out for good
                        },
                        double(mShadows->counts().maps), double(mShadows->counts().draws),
                        mShadows->counts().waiting, mShadows->counts().never);
                if (!mSun)
                    return;
                const SunMaps::Counts& s = mSun->counts;
                EM_ASM(
                    {
                        var w = globalThis.__omwWgen;
                        w.insideMs += $0;
                        w.sun = {};
                        w.sun.ms = $0;
                        w.sun.maps = $1; // drawn by the new path, as far as claimed groups go
                        w.sun.old = $2; // left whole to today's path in this frame
                        w.sun.groups = $3;
                        w.sun.draws = $4;
                        w.sun.tris = $5;
                        w.sun.missing = $6;
                    },
                    s.ms, s.maps, s.old, s.groups, s.gpu.draws, double(s.gpu.triangles), s.gpu.missing);
            }

            // ?wgen=check
            struct Checked
            {
                MaterialHandle material;
                bool several = false, said = false;
                osg::observer_ptr<const osg::Geometry> shape; // an address alone may belong to another shape by now
            };
            const bool mCheck;
            std::unordered_map<const osg::Geometry*, Checked> mChecked; // grows with what was ever claimed: for a check, not for play
            std::uint64_t mCompared = 0, mDiffer = 0, mReused = 0;
            int mNamed = 0;

            // The parts. The order matters: whoever is told of materials comes after them.
            MaterialTable mTable;
            StateReader mReader;
            World mWorld;
            WorldOsg mWorldOsg;
            std::optional<GroundOsg> mGround; // ?wgenground=1
            std::optional<ManyLamps> mMany; // ?wglamps=
            GroupAnswers mAnswers;
            JoinedAnswers mJoined;
            ViewTest mViewTest;
            GroupStore mStore;
            FrameLights mLights;
            FrameGpu mFrame;
            std::optional<Gpu> mGpu;
            std::optional<Draws> mDraws;
            const bool mSunWanted; // ?wgenshadow=1
            std::optional<SunMaps> mSun;
            const std::uint32_t mShadowLamps; // ?wglampshadow=
            std::optional<LampShadows> mShadows;
            double mPickedAt = 0;
            bool mOutdoors = false, mWasOutdoors = true; // this camera walks land in this frame, and did in the last one
            bool mFed = false; // the last begin() came as far as the world: what is named now is heard in the next
            std::uint32_t mGoneUnheard = 0;

            osg::ref_ptr<osg::Drawable> mDrawable;
            SceneUtil::LightManager* mLamps = nullptr;
            const osg::Camera* mCamera = nullptr;
            std::vector<osg::ref_ptr<const osg::StateSet>> mBase;
            bool mBaseWanted = true, mBaseNew = false, mBaseSet = false, mReread = false;
            bool mStarted = false, mOn = false, mHaveMaps = false;
            bool mBegun = false; // frameBegins() has run for the picture that is being made
            bool mDead = false; // a texture that a recording may name is destroyed already
            std::uint64_t mGoneSeen = 0; // MaterialTable::gone()
            bool mHold = false, mDrawnSince = false, mPassKnown = false;
            OmwWgpu::PostSceneConfig mPass;
            KeptMaps mMaps; // of the last draw(): step() records with them
            WGPUBindGroup mPassGroup = nullptr;
            const char* mWhy = "not started";

            View mView;
            GroupsInView mInView;
            std::vector<PartInView> mParts;
            std::vector<PartInView> mCountParts; // ?wgcount=1
            std::vector<omw::wg::count::Fresh> mCounted;
            std::vector<LightNow> mLampsNow;
            std::vector<GroupLightsWrite> mLists;
            std::vector<Answer> mTold;
            std::vector<std::uint64_t> mKeys;
            FrameValues mValues;

            // cullMs and encodeMs are what lies outside OSG's cull and draw (GATE-STEP1.md); insideMs is in those already.
            double mOutsideMs = 0, mRecordMs = 0, mInsideMs = 0;
            std::uint32_t mSkipped = 0;
            int mSaidBack = 0;
            bool mSaidLamps = false, mSaidMissing = false, mSaidPass = false;
        };
    }

    void installGlue()
    {
        const int wanted = EM_ASM_INT({
            var m = /[?&]wgen=(1|check)(&|#|$)/.exec(typeof location !== "undefined" ? location.search : "");
            if (m && m[1] === "check")
                globalThis.__omwWgpuKeep = false; // a draw kept from an earlier frame reads nothing again
            return m ? (m[1] === "1" ? 1 : 2) : 0;
        });
        if (!wanted)
            return;
        // OT3-2602: a switch of its own, so that the ground can be measured alone.
        const bool ground
            = EM_ASM_INT({ return typeof location !== "undefined" && /[?&]wgenground=1(&|#|$)/.test(location.search) ? 1 : 0; });
        // OT3-2576: the sun's shadow maps too. A switch of its own, so that the ceiling can be measured with and without.
        const bool sun
            = EM_ASM_INT({ return typeof location !== "undefined" && /[?&]wgenshadow=1(&|#|$)/.test(location.search) ? 1 : 0; });
        // OT3-2591: the lamps by cell. "all" also ends the cut at 32 lamps a group, which is another picture.
        const int lamps = EM_ASM_INT({
            var m = /[?&]wglamps=(cell|all)(&|#|$)/.exec(typeof location !== "undefined" ? location.search : "");
            return m ? (m[1] === "cell" ? 1 : 2) : 0;
        });
        // OT3-2576: 2 is meant for mid, 4 for high.
        const int shadows = EM_ASM_INT({
            var m = /[?&]wglampshadow=([24])(&|#|$)/.exec(typeof location !== "undefined" ? location.search : "");
            return m ? Number(m[1]) : 0;
        });
        // OT3-2589: leaves, fences and other cut-outs. Told before the first chunk is made.
        takeCutouts(EM_ASM_INT({ return typeof location !== "undefined" && /[?&]wgencut=1(&|#|$)/.test(location.search) ? 1 : 0; }) != 0);
        gGlue = new Glue(wanted == 2, ground, sun, lamps == 1 ? LampMode::ByCell : lamps == 2 ? LampMode::All : LampMode::Lists,
            unsigned(shadows));
        if (wanted == 2)
            OmwWgpu::GenBridge::setDrawCheck([](const osg::Camera& camera, const osg::Geometry& shape, const OmwWgpu::DrawInputs& in,
                const OmwWgpu::GlDrawState& gl, const std::string& vertexHash16, const std::string& fragmentHash16) {
                gGlue->check(camera, shape, in, gl, vertexHash16, fragmentHash16);
            });
        SceneUtil::WGen::setHooks(gGlue);
    }
}
