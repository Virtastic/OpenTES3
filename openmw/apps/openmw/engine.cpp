// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#include "engine.hpp"
#include "webuserconfig.hpp"

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#include <osg/NodeVisitor>
#include <osg/DisplaySettings>
#include <osg/Geometry>
#include <osg/Group>
#include <osg/Geode>
#include <osg/Transform>
#include <osg/Camera>
#include <osg/Viewport>
#include <osg/Math>
#endif

#include <algorithm>
#include <cerrno>
#include <chrono>
#include <future>
#include <system_error>
#include <unordered_set>

#include <osgDB/ReaderWriter>
#include <osgDB/Registry>
#include <osgViewer/ViewerEventHandlers>

#include <SDL.h>

#include <components/debug/debuglog.hpp>
#include <components/debug/gldebug.hpp>

#include <components/misc/rng.hpp>
#include <components/misc/strings/format.hpp>

#include <components/vfs/manager.hpp>
#include <components/vfs/registerarchives.hpp>

#include <components/sdlutil/imagetosurface.hpp>
#include <components/sdlutil/sdlgraphicswindow.hpp>

#include <components/resource/resourcesystem.hpp>
#include <components/resource/scenemanager.hpp>
#include <components/resource/imagemanager.hpp>
#include <components/resource/materials.hpp>
#include <components/resource/niffilemanager.hpp>
#include <components/resource/stats.hpp>

#include <components/compiler/extensions0.hpp>

#include <components/stereo/stereomanager.hpp>

#include <components/sceneutil/glextensions.hpp>
#include <components/sceneutil/lightmanager.hpp>
#include <components/sceneutil/teststill.hpp>
#include <components/sceneutil/webclamps.hpp>
#include <components/sceneutil/wgen.hpp>
#include <components/sceneutil/workqueue.hpp>

#include <components/files/configurationmanager.hpp>
#include <components/files/conversion.hpp>

#include <components/version/version.hpp>

#include <components/l10n/manager.hpp>

#include <components/loadinglistener/asynclistener.hpp>
#include <components/loadinglistener/loadinglistener.hpp>

#include <components/misc/frameratelimiter.hpp>
#include <components/misc/hiddendraw.hpp>

#include <components/sceneutil/color.hpp>
#include <components/sceneutil/depth.hpp>
#include <components/sceneutil/screencapture.hpp>
#include <components/sceneutil/unrefqueue.hpp>
#include <components/sceneutil/util.hpp>

#include <components/settings/shadermanager.hpp>
#include <components/settings/values.hpp>

#include "mwinput/inputmanagerimp.hpp"

#include "mwgui/nullwindowmanager.hpp"
#include "mwgui/windowmanagerimp.hpp"
#ifdef OMW_TEST_HOOKS
// OT3-608: omw_debug_msgbox
#include <MyGUI_Button.h>
#include <vector>
#include "mwgui/messagebox.hpp"
#include <components/sceneutil/mwshadowtechnique.hpp> // OT3-2583: setWebMainViewHidden
#endif

#include "mwlua/luamanagerimp.hpp"
#include "mwlua/worker.hpp"
#ifdef __EMSCRIPTEN__
#include <components/lua/storage.hpp>
#endif

#include "mwscript/interpretercontext.hpp"
#include "mwscript/scriptmanagerimp.hpp"

#include "mwsound/constants.hpp"
#include "mwsound/soundmanagerimp.hpp"

#include "mwworld/class.hpp"
#include "mwworld/datetimemanager.hpp"
#include "mwworld/worldimp.hpp"
#include "mwworld/actionteleport.hpp"
#include "mwworld/globals.hpp"
#ifdef __EMSCRIPTEN__
#include "mwmechanics/actorutil.hpp"
#include "mwmechanics/drawstate.hpp"
#include "mwworld/inventorystore.hpp"
#include "mwworld/player.hpp"
#endif

#include <components/esm/util.hpp>
#include <components/esm3/loadcell.hpp>

#include "mwrender/vismask.hpp"
#include "mwrender/camera.hpp"
#include "mwrender/webrtcaps.hpp"
#include "mwrender/windowlights.hpp"
#include "mwbase/world.hpp"
#include "mwbase/environment.hpp"
#include "mwbase/mechanicsmanager.hpp"
#include "mwbase/windowmanager.hpp"
#include "mwgui/mode.hpp"

#include "mwclass/classes.hpp"

#include "mwdialogue/dialoguemanagerimp.hpp"
#include "mwdialogue/journalimp.hpp"
#include "mwdialogue/scripttest.hpp"

#include "mwmechanics/mechanicsmanagerimp.hpp"

#include "mwstate/statemanagerimp.hpp"
#include "mwmp/puppets.hpp"
#include "mwmp/teleportwait.hpp"

#include "profile.hpp"

namespace
{
    void checkSDLError(int ret)
    {
        if (ret != 0)
            Log(Debug::Error) << "SDL error: " << SDL_GetError();
    }

    void initStatsHandler(Resource::Profiler& profiler)
    {
        const osg::Vec4f textColor(1.f, 1.f, 1.f, 1.f);
        const osg::Vec4f barColor(1.f, 1.f, 1.f, 1.f);
        const float multiplier = 1000;
        const bool average = true;
        const bool averageInInverseSpace = false;
        const float maxValue = 10000;

        OMW::forEachUserStatsValue([&](const OMW::UserStats& v) {
            profiler.addUserStatsLine(v.mLabel, textColor, barColor, v.mTaken, multiplier, average,
                averageInInverseSpace, v.mBegin, v.mEnd, maxValue);
        });
        // the forEachUserStatsValue loop is "run" at compile time, hence the settings manager is not available.
        // Unconditionnally add the async physics stats, and then remove it at runtime if necessary
        if (Settings::physics().mAsyncNumThreads == 0)
            profiler.removeUserStatsLine(" -Async");
    }

    struct ScreenCaptureMessageBox
    {
        void operator()(std::string filePath) const
        {
            if (filePath.empty())
            {
                MWBase::Environment::get().getWindowManager()->scheduleMessageBox(
                    "#{OMWEngine:ScreenshotFailed}", MWGui::ShowInDialogueMode_Never);

                return;
            }

            auto l10n = MWBase::Environment::get().getL10nManager()->getContext("OMWEngine");
            std::string message = l10n->formatMessage("ScreenshotMade", { "file" }, { L10n::toUnicode(filePath) });

            MWBase::Environment::get().getWindowManager()->scheduleMessageBox(
                std::move(message), MWGui::ShowInDialogueMode_Never);
        }
    };

    struct IgnoreString
    {
        void operator()(std::string) const {}
    };

#ifdef __EMSCRIPTEN__
    // OT3-1063 finding 170 (OT3-1644): in the browser the screenshot file lands in the tab's
    // IndexedDB, out of the player's reach and on the saves' quota. Hand it to the page, which
    // offers it as a download and deletes the copy (index.html __omwScreenshot); the vanilla
    // message, when enabled, still follows. Runs on the work queue's thread: MAIN_THREAD_EM_ASM
    // runs the page code (DOM, FS) on the main thread, and the path outlives the blocking call.
    // The operation's callback receives the bare file name (screenshot000.png), not a path: join it
    // to the screenshot directory, or the page's FS.readFile resolves it against the FS cwd and
    // finds nothing (pass 110 shipped that way; review in pass 111).
    struct ScreenCaptureToPage
    {
        std::filesystem::path mDir;
        std::function<void(std::string)> mNext;
        void operator()(std::string filePath) const
        {
            if (!filePath.empty())
            {
                const std::string full = Files::pathToUnicodeString(mDir / Files::pathFromUnicodeString(filePath));
                // clang-format off
                MAIN_THREAD_EM_ASM({
                    try { if (globalThis.__omwScreenshot) globalThis.__omwScreenshot(UTF8ToString($0)); }
                    catch (e) {}
                }, full.c_str());
                // clang-format on
            }
            mNext(std::move(filePath));
        }
    };
#endif

    class IdentifyOpenGLOperation : public osg::GraphicsOperation
    {
    public:
        IdentifyOpenGLOperation()
            : GraphicsOperation("IdentifyOpenGLOperation", false)
        {
        }

        void operator()(osg::GraphicsContext* graphicsContext) override
        {
            Log(Debug::Info) << "OpenGL Vendor: " << glGetString(GL_VENDOR);
            Log(Debug::Info) << "OpenGL Renderer: " << glGetString(GL_RENDERER);
            Log(Debug::Info) << "OpenGL Version: " << glGetString(GL_VERSION);
            glGetIntegerv(GL_MAX_TEXTURE_IMAGE_UNITS, &mMaxTextureImageUnits);
#ifdef __EMSCRIPTEN__
            // OT3-2234: the shadow, depth and sky units are taken from the top. Most drivers report 16 units;
            // where one reports 32 (Linux) they were 28 to 31, past those WebGPU's kept draws follow
            // (wg_keep.hpp kUnits), and no draw of the scene was ever kept.
            mMaxTextureImageUnits = std::min(mMaxTextureImageUnits, 16);
            // Finding 1679: 0x8DFB and 0x8DFD are GL_MAX_VERTEX_UNIFORM_VECTORS and GL_MAX_FRAGMENT_UNIFORM_VECTORS.
            GLint vertexVectors = 0;
            GLint fragmentVectors = 0;
            glGetIntegerv(0x8DFB, &vertexVectors);
            glGetIntegerv(0x8DFD, &fragmentVectors);
            SceneUtil::LightManager::setLightsThatFit(
                SceneUtil::WebClamps::lightsThatFit(vertexVectors, fragmentVectors));
            // WebGL/GLES has no fixed-function pipeline. Let OSG rewrite gl_Vertex,
            // gl_*Matrix etc. in shader sources to bound attributes/uniforms.
            if (osg::State* state = graphicsContext->getState())
            {
                state->setUseModelViewAndProjectionUniforms(true);
                state->setUseVertexAttributeAliasing(true);
            }
#endif
        }

        int getMaxTextureImageUnits() const
        {
            if (mMaxTextureImageUnits == 0)
                throw std::logic_error("mMaxTextureImageUnits is not initialized");
            return mMaxTextureImageUnits;
        }

    private:
        int mMaxTextureImageUnits = 0;
    };

    void reportStats(unsigned frameNumber, osgViewer::Viewer& viewer, std::ostream& stream)
    {
        viewer.getViewerStats()->report(stream, frameNumber);
        osgViewer::Viewer::Cameras cameras;
        viewer.getCameras(cameras);
        for (osg::Camera* camera : cameras)
            camera->getStats()->report(stream, frameNumber);
    }
}

void OMW::Engine::executeLocalScripts()
{
    MWWorld::LocalScripts& localScripts = mWorld->getLocalScripts();

    const unsigned wornMarks = MWMP::ownWornMarks(); // finding 1451
    MWMP::ageOnDeathGrants(mWindowManager->isGuiMode()); // finding 2599: what MenuMode tells the scripts below
    localScripts.startIteration();
    std::pair<ESM::RefId, MWWorld::Ptr> script;
    while (localScripts.getNext(script))
    {
        // s214 diagnostics: a ref with a stored OnDeath grant says, once per grant, that its
        // local script reached this loop and what decides whether it runs.
        const ESM::RefNum traceRef
            = script.second.isInCell() ? script.second.getCellRef().getRefNum() : ESM::RefNum{};
        if (traceRef.isSet() && MWMP::onDeathTraceOnce(traceRef, 1))
            Log(Debug::Info) << "[mp] OnDeath trace: local script about to run: " << traceRef.toString()
                             << " script " << script.first << " runsHere=" << MWMP::scriptRunsHere(script.first.getRefIdString())
                             << " skipSim=" << MWMechanics::skipSimScripts(script.second)
                             << " gui=" << MWBase::Environment::get().getWindowManager()->isGuiMode();
        // OT3-95: script classes (mwmp/puppets.hpp) -- a world script runs on the peer only,
        // a client one on the client only.
        if (!MWMP::scriptRunsHere(script.first.getRefIdString()))
            continue;
        // OT3-288, sim peer only: a ref in a cell loaded only as the ring around a player (or
        // held idle), outside every player's processing range, does not run its script this
        // frame -- the same range that already freezes the actors there. False everywhere else.
        if (MWMechanics::skipSimScripts(script.second))
            continue;
        // Finding 1412, sim peer only: nor before the world's record of its cell is here.
        if (script.second.isInCell() && MWMP::awaitsRecord(script.second.getCell()))
            continue;
        // OT3-718, clients only: a bystander of a fight others fought with this actor (the
        // server's ForcedGreeting {mine:false}, mp.blockForcedGreeting) does not run its local
        // script: a yield script's beaten state is the peer's health, the same on every screen,
        // and its lines (story globals, orders, the greeting) are the fighters'.
        if (MWMP::isClient() && script.second.isInCell()
            && MWMP::fightBystanderScriptHeld(script.second.getCellRef().getRefNum()))
            continue;
        // Finding 533, clients only: an item a FRIEND wears does not run its script here. Their
        // Wraithguard cleared our wraithguardEquipped every frame, and our own Sunder and Keening
        // then hurt us as if we wore none.
        if (MWMP::isOthersItem(script.second))
            continue;
        // Finding 1451, clients only: nor one that lies about while we wear another of its kind.
        if (wornMarks != 0 && MWMP::clearsOwnWornMark(wornMarks, script.first, script.second))
            continue;
        // Finding 2907: Tarhiel's journal in a shop or a pack neither cries out nor lets him fall.
        if (MWMP::isAwayFromItsPlace(script.first, script.second))
            continue;
        // OT3-278 diagnostic, clients only: the first time a PUPPET's own local script passes
        // every gate above and is handed to the interpreter, say so (once per ref and script,
        // at most 512 lines). Settles "do quest scripts on puppeted NPCs run on a browser".
        if (MWMP::isClient() && script.second.isInCell()
            && MWMP::isPuppet(script.second.getCellRef().getRefNum()))
        {
            static std::unordered_set<std::string> seenPuppetScripts;
            std::string key = script.second.getCellRef().getRefNum().toString() + " " + script.first.getRefIdString();
            if (seenPuppetScripts.size() < 512 && seenPuppetScripts.insert(key).second)
                Log(Debug::Info) << "[mp] puppet local script runs here: " << key;
        }
        MWScript::InterpreterContext interpreterContext(&script.second.getRefData().getLocals(), script.second);
        // OT3-283: a local script run starts with no causer; an avatar's blow (OnPCHitMe set
        // since the last run) makes its player the causer for this one run.
        MWMP::ScriptRunScope runScope(script.first.getRefIdString(), 0);
        if (script.second.isInCell())
            MWMP::consumeRefCause(script.second.getCellRef().getRefNum(), MWMP::CauseTrigger::Hit);
        const bool ran = mScriptManager->run(script.first, interpreterContext);
        if (!ran && traceRef.isSet() && MWMP::onDeathTraceOnce(traceRef, 2))
            Log(Debug::Info) << "[mp] OnDeath trace: local script did not run: " << traceRef.toString() << " script "
                             << script.first << ": " << mScriptManager->lastRunFailure();
    }
}

bool OMW::Engine::frame(unsigned frameNumber, float frametime)
{
    const osg::Timer_t frameStart = mViewer->getStartTick();
    const osg::Timer* const timer = osg::Timer::instance();
    osg::Stats* const stats = mViewer->getViewerStats();

    mEnvironment.setFrameDuration(frametime);

#ifdef __EMSCRIPTEN__
    // Cooperative video playback: WindowManager::playVideo returns immediately on this
    // platform (its native nested render loop would deadlock the browser main thread).
    // While a video is up, replace the game frame with the minimal video frame the native
    // loop would run — input + video decode + GUI render. Game simulation stays paused,
    // matching native playVideo semantics.
    if (mGuiWindowManager != nullptr && mGuiWindowManager->isPlayingVideo())
    {
        mGuiWindowManager->updateVideoPlayback(frametime);
        // No background audio StreamThread on the web — refill the movie-audio stream
        // inline (the normal SoundManager::update path doesn't run during videos).
        mSoundManager->pumpAudioStreams();
        mViewer->eventTraversal();
        mViewer->updateTraversal();
        mViewer->renderingTraversals();
        return true;
    }
#endif

    try
    {
        // update input
        {
            ScopedProfile<UserStatsType::Input> profile(frameStart, frameNumber, *timer, *stats);
            mInputManager->update(frametime, false);
        }

#ifdef __EMSCRIPTEN__
        // OT3-3175: here, because the click itself made the trip: scripts must see GetPCTraveling in this frame.
        if (mGuiWindowManager != nullptr)
            mGuiWindowManager->updateWaitingTrip();
        MWMP::teleportWait().frame(); // OT3-3272
#endif

        // When the window is minimized, pause the game. Currently this *has* to be here to work around a MyGUI bug.
        // If we are not currently rendering, then RenderItems will not be reused resulting in a memory leak upon
        // changing widget textures (fixed in MyGUI 3.3.2), and destroyed widgets will not be deleted (not fixed yet,
        // https://github.com/MyGUI/mygui/issues/21)
        {
            ScopedProfile<UserStatsType::Sound> profile(frameStart, frameNumber, *timer, *stats);

#ifdef __EMSCRIPTEN__
            // Emscripten's SDL port can report the canvas as hidden/minimized at startup,
            // which would pause the game forever. A hidden tab plays on (OT3-504: the page paces it,
            // the world and the socket need it); its drawing is thinned out below.
            mSoundManager->resumePlayback();
#else
            if (!mWindowManager->isWindowVisible())
            {
                mSoundManager->pausePlayback();
                return false;
            }
            else
                mSoundManager->resumePlayback();
#endif

            // sound
            if (mUseSound)
                mSoundManager->update(frametime);
        }

        {
            ScopedProfile<UserStatsType::LuaSyncUpdate> profile(frameStart, frameNumber, *timer, *stats);
            // Should be called after input manager update and before any change to the game world.
            // It applies to the game world queued changes from the previous frame.
            mLuaManager->synchronizedUpdate();
        }

        // update game state
        {
            ScopedProfile<UserStatsType::State> profile(frameStart, frameNumber, *timer, *stats);
            mStateManager->update(frametime);
        }

        bool paused = mWorld->getTimeManager()->isPaused();

        {
            ScopedProfile<UserStatsType::Script> profile(frameStart, frameNumber, *timer, *stats);

            if (mStateManager->getState() != MWBase::StateManager::State_NoGame)
            {
                if (!mWindowManager->containsMode(MWGui::GM_MainMenu) || !paused)
                {
                    if (mWorld->getScriptsEnabled())
                    {
                        // local scripts
                        executeLocalScripts();

                        // global scripts
                        mScriptManager->getGlobalScripts().run();
                    }

                    mWorld->getWorldScene().markCellAsUnchanged();
                }

                if (!paused)
                {
                    double hours = (frametime * mWorld->getTimeManager()->getGameTimeScale()) / 3600.0;
                    mWorld->advanceTime(hours, true);
                    mWorld->rechargeItems(frametime, true);
                }
            }
        }

        // update mechanics
        {
            ScopedProfile<UserStatsType::Mechanics> profile(frameStart, frameNumber, *timer, *stats);

            if (mStateManager->getState() != MWBase::StateManager::State_NoGame)
            {
                mMechanicsManager->update(frametime, paused);
            }

            if (mStateManager->getState() == MWBase::StateManager::State_Running)
            {
                MWWorld::Ptr player = mWorld->getPlayerPtr();
                if (!paused && player.getClass().getCreatureStats(player).isDead())
                    mStateManager->endGame();
            }
        }

        // update physics
        {
            ScopedProfile<UserStatsType::Physics> profile(frameStart, frameNumber, *timer, *stats);

            if (mStateManager->getState() != MWBase::StateManager::State_NoGame)
            {
                mWorld->updatePhysics(frametime, paused, frameStart, frameNumber, *stats);
            }
        }

        // update world
        {
            ScopedProfile<UserStatsType::World> profile(frameStart, frameNumber, *timer, *stats);

            if (mStateManager->getState() != MWBase::StateManager::State_NoGame)
            {
                mWorld->update(frametime, paused);
            }
        }

        // update GUI
        if (mGuiWindowManager != nullptr)
        {
            ScopedProfile<UserStatsType::Gui> profile(frameStart, frameNumber, *timer, *stats);
            mGuiWindowManager->update(frametime);
        }
    }
    catch (const std::exception& e)
    {
        Log(Debug::Error) << "Error in frame: " << e.what();
    }

#ifdef __EMSCRIPTEN__
    // Finding 2107: a movie asked for in this frame starts now, after everything the frame did beside it.
    if (mGuiWindowManager != nullptr)
        mGuiWindowManager->startWaitingVideo();
#endif

    const bool reportResource = stats->collectStats("resource");

    if (reportResource)
        stats->setAttribute(frameNumber, "UnrefQueue", static_cast<double>(mUnrefQueue->getSize()));

    mUnrefQueue->flush(*mWorkQueue);
#ifdef __EMSCRIPTEN__
    SceneUtil::leftBehind().drain(); // finding 1660: a few at a time
#endif

    if (reportResource)
    {
        stats->setAttribute(frameNumber, "FrameNumber", frameNumber);

        mResourceSystem->reportStats(frameNumber, stats);

        stats->setAttribute(frameNumber, "WorkQueue", static_cast<double>(mWorkQueue->getNumItems()));
        stats->setAttribute(frameNumber, "WorkThread", static_cast<double>(mWorkQueue->getNumActiveThreads()));

        mMechanicsManager->reportStats(frameNumber, *stats);
        mWorld->reportStats(frameNumber, *stats);
        mLuaManager->reportStats(frameNumber, *stats);

        stats->setAttribute(frameNumber, "StringRefId Count", static_cast<double>(ESM::StringRefId::totalCount()));
    }

    mStereoManager->updateSettings(Settings::camera().mNearClip, Settings::camera().mViewingDistance);

#ifdef __EMSCRIPTEN__
    // Finding 828: a frame a second in a hidden, minimised or covered window (__omwDrawHidden: all of them).
    const bool drawFrame = Misc::hiddenDraw().next(
        EM_ASM_INT({ return (document.hidden && !globalThis.__omwDrawHidden) ? 1 : 0; }) != 0, emscripten_get_now());
#else
    constexpr bool drawFrame = true;
#endif

    {
        const PhaseSplit::Scope phase(PhaseSplit::Update);
        mViewer->eventTraversal();
        mViewer->updateTraversal();
    }

    // HEADLESS: this is a full IntersectionVisitor descent of the scene graph, every frame,
    // for the sole purpose of deciding which object a crosshair is over so the GUI can draw a
    // tooltip. The sim peer has no crosshair and no GUI. Purely presentational — it has no
    // effect on AI, physics or scripts — so skipping it changes nothing about the simulation.
    static const bool sHeadless = std::getenv("OPENMW_HEADLESS") != nullptr;
#ifdef __EMSCRIPTEN__
    // ...and on the web, throttle it even when we DO have a crosshair. A tooltip does not need
    // 60Hz: at 20Hz the delay before an item name appears is under a frame of human perception,
    // and two thirds of the graph descents stop happening. The player cannot move far enough in
    // 33ms to make the answer stale.
    // Measure the cost first with ?perfstats=1: the Focus bucket already exists. If it is a
    // fraction of a millisecond, revert this -- it is only worth the asymmetry if it shows up.
    const bool skipFocusThisFrame = (frameNumber % 3 != 0);
#else
    constexpr bool skipFocusThisFrame = false;
#endif
    if (!sHeadless && !skipFocusThisFrame)
    {
        ScopedProfile<UserStatsType::Focus> profile(frameStart, frameNumber, *timer, *stats);
        mWorld->updateFocusObject();
    }

    // if there is a separate Lua thread, it starts the update now
    mLuaWorker->allowUpdate(frameStart, frameNumber, *stats);

    // H1 sim-peer spike: simulation (AI, physics, scripts) ran in updateTraversal() above;
    // drawing is this call alone. Skipping it is the entire headless saving — GL is paid
    // once at init and zero per frame. allowUpdate/finishUpdate stay paired around it.
    if (!sHeadless && drawFrame)
    {
#ifdef __EMSCRIPTEN__
        const PhaseSplit::Scope phase(PhaseSplit::Render);
#endif
        if (auto* wgen = SceneUtil::WGen::hooks()) // OT3-2587
            wgen->frameBegins();
        mViewer->renderingTraversals();
    }

    // On the web LuaManager::update runs in here: the figures below come after it (OT3-2653).
    mLuaWorker->finishUpdate(frameStart, frameNumber, *stats);

#ifdef __EMSCRIPTEN__
    // ?perfstats=1 (QA): expose the per-frame CPU phase split (Cull vs Draw traversal, ms) to JS
    // as window.__omwPhase, WITHOUT the F3 stats HUD (which itself costs ~5ms and pollutes the
    // measurement). "rest" = window.__frameMs - cull - draw (update/physics/AI/GUI/Lua). Collection
    // is enabled once (takes effect from the next frame); GPU timer queries are omitted (unreliable
    // on WebGL2). Zero cost when the flag is off.
    {
        static int s_perf = getenv("OPENMW_PERF_STATS") ? 1 : 0;
        if (s_perf)
        {
            osgViewer::Viewer::Cameras cams;
            mViewer->getCameras(cams);
            // Re-arm EVERY frame rather than latching with a static. The latch version left
            // collectStats("engine") reading FALSE and the attribute map empty: whatever it armed
            // on the first perfstats frame was not what the ScopedProfiles later wrote through, so
            // every subsystem bucket stayed 0 while cull/draw worked. Both are idempotent map
            // assignments (osg/Stats:73), so re-arming is cheaper than reasoning about which
            // object won the race.
            for (osg::Camera* c : cams)
                if (c->getStats())
                    c->getStats()->collectStats("rendering", true);
            stats->collectStats("engine", true); // ScopedProfile buckets (prefix + "_time_taken")
            double cull = 0.0, draw = 0.0, v = 0.0;
            for (osg::Camera* c : cams)
            {
                osg::Stats* cs = c->getStats();
                if (!cs)
                    continue;
                if (cs->getAttribute(frameNumber, "Cull traversal time taken", v))
                    cull += v;
                if (cs->getAttribute(frameNumber, "Draw traversal time taken", v))
                    draw += v;
            }
            // DIAGNOSTIC (?perfkeys=1): the subsystem buckets below were reading zero while cull/draw
            // read fine, from this same osg::Stats. Rather than guess at the cause a fourth time,
            // publish the frame's actual attribute keys so the names and presence can be read
            // directly from the console. Costs a string build, so it is behind its own env flag.
            if (getenv("OPENMW_PERF_KEYS"))
            {
                std::string keys;
                for (const auto& [k, val] : stats->getAttributeMap(frameNumber))
                {
                    keys += k;
                    keys += '=';
                    keys += std::to_string(val);
                    keys += '\n';
                }
                const bool engineOn = stats->collectStats("engine");
                EM_ASM({ globalThis.__omwPhaseKeys = UTF8ToString($0); globalThis.__omwPhaseEngineOn = !!$1; },
                    keys.c_str(), engineOn ? 1 : 0);
            }

            // Rest-phase subsystem breakdown (engine ScopedProfile buckets, prefix + "_time_taken").
            // lua is the sum of its two parts: LuaManager::update (in finishUpdate above) and synchronizedUpdate.
            auto sub = [&](const char* key) { double x = 0.0; stats->getAttribute(frameNumber, key, x); return x * 1000.0; };
            // clang-format off
            // NB: no comma inside the EM_ASM code block — the C preprocessor would split it as a
            // macro argument. Build the object with separate statements instead.
            EM_ASM({
                globalThis.__omwPhase = {};
                globalThis.__omwPhase.cull = $0;
                globalThis.__omwPhase.draw = $1;
                globalThis.__omwPhase.physics = $2;
                globalThis.__omwPhase.mechanics = $3;
                globalThis.__omwPhase.world = $4;
                globalThis.__omwPhase.lua = $5;
                globalThis.__omwPhase.gui = $6;
                globalThis.__omwPhase.input = $7;
                globalThis.__omwPhase.sound = $8;
                globalThis.__omwPhase.script = $9;
            },
                cull * 1000.0, draw * 1000.0, sub("physics_time_taken"), sub("mechanics_time_taken"),
                sub("world_time_taken"), (sub("lua_time_taken") + sub("luasyncupdate_time_taken")), sub("gui_time_taken"),
                sub("input_time_taken"), sub("sound_time_taken"), sub("script_time_taken"));
            // clang-format on
        }
    }
#endif

#ifndef __EMSCRIPTEN__
    if (PhaseSplit::enabled()) // finding 2032: the sim peer
    {
        static PhaseSplit::SimFrame simFrame;
        if (const std::string line = simFrame.end(); !line.empty())
            Log(Debug::Info) << "[mp] sim frame: " << line;
        if (!simFrame.stoodStill().empty()) // finding 2213
            Log(Debug::Info) << "[mp] sim stood still in one frame: " << simFrame.stoodStill();
    }
#endif

#ifdef __EMSCRIPTEN__
    // OT3-1825: the running phase totals, about once a second (the page prints the window's ms per frame).
    if (PhaseSplit::endFrame(PhaseSplit::nowSeconds()))
    {
        const PhaseSplit::Totals& t = PhaseSplit::totals();
        // clang-format off
        EM_ASM({
            var ms = {};
            ms.inp = $1; ms.snd = $2; ms.lua = $3; ms.scr = $4; ms.mech = $5; ms.phys = $6;
            ms.wrld = $7; ms.gui = $8; ms.upd = $9; ms.focus = $10; ms.rend = $11;
            var p = {};
            p.n = $0;
            p.ms = ms;
            globalThis.__omwPhases = p;
        },
            t.mFrames, t.mMs[PhaseSplit::Input], t.mMs[PhaseSplit::Sound], t.mMs[PhaseSplit::Lua],
            t.mMs[PhaseSplit::Script], t.mMs[PhaseSplit::Mechanics], t.mMs[PhaseSplit::Physics],
            t.mMs[PhaseSplit::World], t.mMs[PhaseSplit::Gui], t.mMs[PhaseSplit::Update],
            t.mMs[PhaseSplit::Focus], t.mMs[PhaseSplit::Render]);
        // clang-format on
        // OT3-3484: Lua's own parts beside them, for the page's luaParts=.
        const double(&lua)[PhaseSplit::LuaPartCount] = PhaseSplit::luaParts();
        // clang-format off
        EM_ASM({
            var ms = {};
            ms.gc = $0; ms.lists = $1; ms.inb = $2; ms.timers = $3; ms.events = $4; ms.engine = $5;
            ms.local = $6; ms.global = $7; ms.send = $8; ms.sync = $9;
            globalThis.__omwPhases.lua = ms;
        },
            lua[PhaseSplit::LuaGc], lua[PhaseSplit::LuaLists], lua[PhaseSplit::LuaInbound], lua[PhaseSplit::LuaTimers],
            lua[PhaseSplit::LuaEvents], lua[PhaseSplit::LuaEngine], lua[PhaseSplit::LuaLocal],
            lua[PhaseSplit::LuaGlobal], lua[PhaseSplit::LuaSend], PhaseSplit::luaSyncMs());
        // clang-format on
        // The page takes it with its next [telemetry] line (long=) and starts again.
        double part[PhaseSplit::PhaseCount];
        if (const double ms = PhaseSplit::takeLongFrame(part); ms > 0.0)
        {
            // clang-format off
            EM_ASM({
                if (globalThis.__omwLong && globalThis.__omwLong.t >= $0) return;
                var ms = {};
                ms.inp = $1; ms.snd = $2; ms.lua = $3; ms.scr = $4; ms.mech = $5; ms.phys = $6;
                ms.wrld = $7; ms.gui = $8; ms.upd = $9; ms.focus = $10; ms.rend = $11; ms.gc = $12;
                var f = {};
                f.t = $0;
                f.ms = ms;
                globalThis.__omwLong = f;
            },
                ms, part[PhaseSplit::Input], part[PhaseSplit::Sound], part[PhaseSplit::Lua],
                part[PhaseSplit::Script], part[PhaseSplit::Mechanics], part[PhaseSplit::Physics],
                part[PhaseSplit::World], part[PhaseSplit::Gui], part[PhaseSplit::Update],
                part[PhaseSplit::Focus], part[PhaseSplit::Render], part[PhaseSplit::Gc]);
            // clang-format on
        }
    }
#endif

#ifdef __EMSCRIPTEN__
    // OT3-2819: what the engine's memory is made of, every 10 s, for the page's [telemetry] line (census=) and the
    // grand tours: the counters of the statistics screen, whether it is on or not, and what nothing counted so far.
    static double sNextCensus = 0;
    if (const double now = emscripten_get_now(); now >= sNextCensus && mResourceSystem && mWorld && mLuaManager)
    {
        sNextCensus = now + 10000;
        osg::ref_ptr<osg::Stats> census = new osg::Stats("census", 1);
        mResourceSystem->reportStats(0, census);
        mWorld->reportStats(0, *census);
        mLuaManager->reportStats(0, *census);
        const MWWorld::WorldModel& model = mWorld->getWorldModel();
        census->setAttribute(0, "Cell Count", static_cast<double>(model.getCellCount()));
        census->setAttribute(0, "Ref Count", static_cast<double>(model.getPtrCount()));
        census->setAttribute(0, "Image Bytes", static_cast<double>(mResourceSystem->getImageManager()->getCachedBytes()));
        census->setAttribute(0, "Image Read Bytes", static_cast<double>(mResourceSystem->getImageManager()->getReadBytes()));
        census->setAttribute(0, "LeftBehind Count", static_cast<double>(SceneUtil::leftBehind().getSize()));
        std::string json = "{";
        for (const auto& [name, value] : census->getAttributeMap(0))
            json += (json.size() > 1 ? ",\"" : "\"") + name + "\":" + std::to_string(static_cast<long long>(value));
        json += '}';
        EM_ASM({ globalThis.__omwCensus = JSON.parse(UTF8ToString($0)); }, json.c_str());
    }
#endif

    return true;
}

OMW::Engine::Engine(Files::ConfigurationManager& configurationManager)
    : mWindow(nullptr)
    , mEncoding(ToUTF8::WINDOWS_1252)
    , mScreenCaptureOperation(nullptr)
    , mSelectDepthFormatOperation(new SceneUtil::SelectDepthFormatOperation())
    , mSelectColorFormatOperation(new SceneUtil::Color::SelectColorFormatOperation())
    , mStereoManager(nullptr)
    , mSkipMenu(false)
    , mUseSound(true)
    , mCompileAll(false)
    , mCompileAllDialogue(false)
    , mWarningsMode(1)
    , mScriptConsoleMode(false)
    , mActivationDistanceOverride(-1)
    , mGrab(true)
    , mExportFonts(false)
    , mRandomSeed(0)
    , mNewGame(false)
    , mCfgMgr(configurationManager)
    , mGlMaxTextureImageUnits(0)
{
#if SDL_VERSION_ATLEAST(2, 24, 0)
    SDL_SetHint(SDL_HINT_MAC_OPENGL_ASYNC_DISPATCH, "1");
#endif
    SDL_SetHint(SDL_HINT_ACCELEROMETER_AS_JOYSTICK, "0"); // We use only gamepads

    Uint32 flags
        = SDL_INIT_VIDEO | SDL_INIT_NOPARACHUTE | SDL_INIT_GAMECONTROLLER | SDL_INIT_JOYSTICK | SDL_INIT_SENSOR;
    if (SDL_WasInit(flags) == 0)
    {
        SDL_SetMainReady();
        if (SDL_Init(flags) != 0)
        {
            throw std::runtime_error("Could not initialize SDL! " + std::string(SDL_GetError()));
        }
    }
}

OMW::Engine::~Engine()
{
    if (mScreenCaptureOperation != nullptr)
    {
        mScreenCaptureOperation->stop();
        mScreenCaptureOperation = nullptr;
    }
    mScreenCaptureHandler = nullptr;

    mMechanicsManager = nullptr;
    mDialogueManager = nullptr;
    mJournal = nullptr;
    mGuiWindowManager = nullptr; // the concrete view dies with the owner below
    mWindowManager = nullptr;
    mScriptManager = nullptr;
    mWorld = nullptr;
    mStereoManager = nullptr;
    mSoundManager = nullptr;
    mInputManager = nullptr;
    mStateManager = nullptr;
    mLuaWorker = nullptr;
    mLuaManager = nullptr;
    mL10nManager = nullptr;

    mScriptContext = nullptr;

    mUnrefQueue = nullptr;
#ifdef __EMSCRIPTEN__
    SceneUtil::leftBehind().clear();
#endif
    mWorkQueue = nullptr;

    mViewer = nullptr;

    mResourceSystem.reset();

    mEncoder = nullptr;

    if (mWindow)
    {
        SDL_DestroyWindow(mWindow);
        mWindow = nullptr;
    }

    SDL_Quit();

    Log(Debug::Info) << "Quitting peacefully.";
}

// Set data dir

void OMW::Engine::setDataDirs(const Files::PathContainer& dataDirs)
{
    mDataDirs = dataDirs;
    mDataDirs.insert(mDataDirs.begin(), mResDir / "vfs");
    mFileCollections = Files::Collections(mDataDirs);
}

// Add BSA archive
void OMW::Engine::addArchive(const std::string& archive)
{
    mArchives.push_back(archive);
}

// Set resource dir
void OMW::Engine::setResourceDir(const std::filesystem::path& parResDir)
{
    mResDir = parResDir;
    if (!Version::checkResourcesVersion(mResDir))
        Log(Debug::Error) << "Resources dir " << mResDir
                          << " doesn't match OpenMW binary, the game may work incorrectly.";
}

// Set start cell name
void OMW::Engine::setCell(const std::string& cellName)
{
    mCellName = cellName;
}

void OMW::Engine::addContentFile(const std::string& file)
{
    mContentFiles.push_back(file);
}

void OMW::Engine::addGroundcoverFile(const std::string& file)
{
    mGroundcoverFiles.emplace_back(file);
}

void OMW::Engine::setSkipMenu(bool skipMenu, bool newGame)
{
    mSkipMenu = skipMenu;
    mNewGame = newGame;
}

void OMW::Engine::createWindow()
{
    const int screen = Settings::video().mScreen;
#ifdef __EMSCRIPTEN__
    // The harness owns the canvas size (dpr + pixel budget, window.__renderW/H). Ignore any
    // persisted [Video] resolution: on web the only resolution dial is the SCENE render scale
    // ([Video] internal render scale, applied by the post-processor), and a small resolution
    // persisted by the pre-scale scheme must not shrink the canvas — that would blur the GUI.
    // clang-format off
    const int width = EM_ASM_INT({
        return Math.max(320, Math.round(globalThis.__renderW || ((globalThis.innerWidth || 1280) * (globalThis.devicePixelRatio || 1))));
    });
    const int height = EM_ASM_INT({
        return Math.max(240, Math.round(globalThis.__renderH || ((globalThis.innerHeight || 720) * (globalThis.devicePixelRatio || 1))));
    });
    // clang-format on
    Settings::video().mResolutionX.set(width);
    Settings::video().mResolutionY.set(height);
#else
    const int width = Settings::video().mResolutionX;
    const int height = Settings::video().mResolutionY;
#endif
    const Settings::WindowMode windowMode = Settings::video().mWindowMode;
    const bool windowBorder = Settings::video().mWindowBorder;
    const SDLUtil::VSyncMode vsync = Settings::video().mVsyncMode;
    unsigned antialiasing = static_cast<unsigned>(Settings::video().mAntialiasing);

    int posX = SDL_WINDOWPOS_CENTERED_DISPLAY(screen);
    int posY = SDL_WINDOWPOS_CENTERED_DISPLAY(screen);

    if (windowMode == Settings::WindowMode::Fullscreen || windowMode == Settings::WindowMode::WindowedFullscreen)
    {
        posX = SDL_WINDOWPOS_UNDEFINED_DISPLAY(screen);
        posY = SDL_WINDOWPOS_UNDEFINED_DISPLAY(screen);
    }

    Uint32 flags = SDL_WINDOW_OPENGL | SDL_WINDOW_SHOWN | SDL_WINDOW_RESIZABLE | SDL_WINDOW_ALLOW_HIGHDPI;
#ifdef __EMSCRIPTEN__
    // The page owns the canvas size: width/height above, and every later omw_set_resolution, are device
    // pixels already capped to its budget (play/index.html omwRenderSize). With RESIZABLE, SDL's backend
    // sizes the canvas from the CSS box itself, past that cap; with ALLOW_HIGHDPI, SDL_SetWindowSize
    // multiplies the page's device pixels by devicePixelRatio again (live: 2667x1500 became 8001x4500),
    // and the drawable size it reports is window x ratio, not the canvas the page clamped (OT3-1799).
    flags &= ~static_cast<Uint32>(SDL_WINDOW_RESIZABLE | SDL_WINDOW_ALLOW_HIGHDPI);
#endif
    if (windowMode == Settings::WindowMode::Fullscreen)
        flags |= SDL_WINDOW_FULLSCREEN;
    else if (windowMode == Settings::WindowMode::WindowedFullscreen)
        flags |= SDL_WINDOW_FULLSCREEN_DESKTOP;

    // Allows for Windows snapping features to properly work in borderless window
    SDL_SetHint("SDL_BORDERLESS_WINDOWED_STYLE", "1");
    SDL_SetHint("SDL_BORDERLESS_RESIZABLE_STYLE", "1");

    if (!windowBorder)
        flags |= SDL_WINDOW_BORDERLESS;

    SDL_SetHint(SDL_HINT_VIDEO_MINIMIZE_ON_FOCUS_LOSS, Settings::video().mMinimizeOnFocusLoss ? "1" : "0");

    checkSDLError(SDL_GL_SetAttribute(SDL_GL_RED_SIZE, 8));
    checkSDLError(SDL_GL_SetAttribute(SDL_GL_GREEN_SIZE, 8));
    checkSDLError(SDL_GL_SetAttribute(SDL_GL_BLUE_SIZE, 8));
    checkSDLError(SDL_GL_SetAttribute(SDL_GL_ALPHA_SIZE, 0));
    checkSDLError(SDL_GL_SetAttribute(SDL_GL_DEPTH_SIZE, 24));
    if (Debug::shouldDebugOpenGL())
        checkSDLError(SDL_GL_SetAttribute(SDL_GL_CONTEXT_FLAGS, SDL_GL_CONTEXT_DEBUG_FLAG));

    if (antialiasing > 0)
    {
        checkSDLError(SDL_GL_SetAttribute(SDL_GL_MULTISAMPLEBUFFERS, 1));
        checkSDLError(SDL_GL_SetAttribute(SDL_GL_MULTISAMPLESAMPLES, antialiasing));
    }

    // H1 sim-peer spike (Phase H): create the window HIDDEN and never render (frame()
    // skips renderingTraversals). A real GL context is still created so RenderingManager
    // constructs normally — the saving is per-frame, not at init. On a displayless Linux
    // box this becomes SDL_VIDEODRIVER=offscreen instead of a hidden window.
    if (std::getenv("OPENMW_HEADLESS") != nullptr)
        flags |= SDL_WINDOW_HIDDEN;

    osg::ref_ptr<SDLUtil::GraphicsWindowSDL2> graphicsWindow;
    while (!graphicsWindow || !graphicsWindow->valid())
    {
        while (!mWindow)
        {
            mWindow = SDL_CreateWindow("OpenMW", posX, posY, width, height, flags);
            if (!mWindow)
            {
                // Try with a lower AA
                if (antialiasing > 0)
                {
                    Log(Debug::Warning) << "Warning: " << antialiasing << "x antialiasing not supported, trying "
                                        << antialiasing / 2;
                    antialiasing /= 2;
                    Settings::video().mAntialiasing.set(antialiasing);
                    checkSDLError(SDL_GL_SetAttribute(SDL_GL_MULTISAMPLESAMPLES, antialiasing));
                    continue;
                }
                else
                {
                    std::stringstream error;
                    error << "Failed to create SDL window: " << SDL_GetError();
                    throw std::runtime_error(error.str());
                }
            }
        }

        // Since we use physical resolution internally, we have to create the window with scaled resolution,
        // but we can't get the scale before the window exists, so instead we have to resize aftewards.
        int w, h;
        SDL_GetWindowSize(mWindow, &w, &h);
        int dw, dh;
        SDL_GL_GetDrawableSize(mWindow, &dw, &dh);
        if (dw != w || dh != h)
        {
            // width / (dw/w) == width * w / dw. Computed in floating point and rounded: as integer
            // division, (dw/w) truncates a fractional device-pixel ratio (Windows 125%/150%, browser
            // zoom) to 1, so the window was never scaled down and the drawable stayed oversized —
            // and truncates to 0 when the drawable is smaller than the window, dividing by zero.
            const int sw = dw > 0 ? static_cast<int>(static_cast<double>(width) * w / dw + 0.5) : width;
            const int sh = dh > 0 ? static_cast<int>(static_cast<double>(height) * h / dh + 0.5) : height;
            SDL_SetWindowSize(mWindow, sw, sh);
        }

#ifndef __EMSCRIPTEN__
        // No OS window title bar in the browser (canvas only), and the PNG readerwriter isn't
        // built — skip the window icon load entirely (it would just log "no png readerwriter").
        setWindowIcon();
#endif

        osg::ref_ptr<osg::GraphicsContext::Traits> traits = new osg::GraphicsContext::Traits;
        SDL_GetWindowPosition(mWindow, &traits->x, &traits->y);
        SDL_GL_GetDrawableSize(mWindow, &traits->width, &traits->height);
        traits->windowName = SDL_GetWindowTitle(mWindow);
        traits->windowDecoration = !(SDL_GetWindowFlags(mWindow) & SDL_WINDOW_BORDERLESS);
        traits->screenNum = SDL_GetWindowDisplayIndex(mWindow);
        traits->vsync = 0;
        traits->inheritedWindowData = new SDLUtil::GraphicsWindowSDL2::WindowData(mWindow);

        graphicsWindow = new SDLUtil::GraphicsWindowSDL2(traits, vsync);
        if (!graphicsWindow->valid())
            throw std::runtime_error("Failed to create GraphicsContext");

        if (traits->samples < antialiasing)
        {
            Log(Debug::Warning) << "Warning: Framebuffer MSAA level is only " << traits->samples << "x instead of "
                                << antialiasing << "x. Trying " << antialiasing / 2 << "x instead.";
            graphicsWindow->closeImplementation();
            SDL_DestroyWindow(mWindow);
            mWindow = nullptr;
            antialiasing /= 2;
            Settings::video().mAntialiasing.set(antialiasing);
            checkSDLError(SDL_GL_SetAttribute(SDL_GL_MULTISAMPLESAMPLES, antialiasing));
            continue;
        }

        if (traits->red < 8)
            Log(Debug::Warning) << "Warning: Framebuffer only has a " << traits->red << " bit red channel.";
        if (traits->green < 8)
            Log(Debug::Warning) << "Warning: Framebuffer only has a " << traits->green << " bit green channel.";
        if (traits->blue < 8)
            Log(Debug::Warning) << "Warning: Framebuffer only has a " << traits->blue << " bit blue channel.";
        if (traits->depth < 24)
            Log(Debug::Warning) << "Warning: Framebuffer only has " << traits->depth << " bits of depth precision.";

        traits->alpha = 0; // set to 0 to stop ScreenCaptureHandler reading the alpha channel
    }

    osg::ref_ptr<osg::Camera> camera = mViewer->getCamera();
    camera->setGraphicsContext(graphicsWindow);
    camera->setViewport(0, 0, graphicsWindow->getTraits()->width, graphicsWindow->getTraits()->height);

    osg::ref_ptr<SceneUtil::OperationSequence> realizeOperations = new SceneUtil::OperationSequence(false);
    mViewer->setRealizeOperation(realizeOperations);
    osg::ref_ptr<IdentifyOpenGLOperation> identifyOp = new IdentifyOpenGLOperation();
    realizeOperations->add(identifyOp);
    realizeOperations->add(new SceneUtil::GetGLExtensionsOperation());

    if (Debug::shouldDebugOpenGL())
        realizeOperations->add(new Debug::EnableGLDebugOperation());

    realizeOperations->add(mSelectDepthFormatOperation);
    realizeOperations->add(mSelectColorFormatOperation);

    if (Stereo::getStereo())
    {
        Stereo::Settings settings;

        settings.mMultiview = Settings::stereo().mMultiview;
        settings.mAllowDisplayListsForMultiview = Settings::stereo().mAllowDisplayListsForMultiview;
        settings.mSharedShadowMaps = Settings::stereo().mSharedShadowMaps;

        if (Settings::stereo().mUseCustomView)
        {
            const osg::Vec3 leftEyeOffset(Settings::stereoView().mLeftEyeOffsetX,
                Settings::stereoView().mLeftEyeOffsetY, Settings::stereoView().mLeftEyeOffsetZ);

            const osg::Quat leftEyeOrientation(Settings::stereoView().mLeftEyeOrientationX,
                Settings::stereoView().mLeftEyeOrientationY, Settings::stereoView().mLeftEyeOrientationZ,
                Settings::stereoView().mLeftEyeOrientationW);

            const osg::Vec3 rightEyeOffset(Settings::stereoView().mRightEyeOffsetX,
                Settings::stereoView().mRightEyeOffsetY, Settings::stereoView().mRightEyeOffsetZ);

            const osg::Quat rightEyeOrientation(Settings::stereoView().mRightEyeOrientationX,
                Settings::stereoView().mRightEyeOrientationY, Settings::stereoView().mRightEyeOrientationZ,
                Settings::stereoView().mRightEyeOrientationW);

            settings.mCustomView = Stereo::CustomView{
                .mLeft = Stereo::View{
                    .pose = Stereo::Pose{
                        .position = leftEyeOffset,
                        .orientation = leftEyeOrientation,
                    },
                    .fov = Stereo::FieldOfView{
                        .angleLeft = Settings::stereoView().mLeftEyeFovLeft,
                        .angleRight = Settings::stereoView().mLeftEyeFovRight,
                        .angleUp = Settings::stereoView().mLeftEyeFovUp,
                        .angleDown = Settings::stereoView().mLeftEyeFovDown,
                    },
                },
                .mRight = Stereo::View{
                    .pose = Stereo::Pose{
                        .position = rightEyeOffset,
                        .orientation = rightEyeOrientation,
                    },
                    .fov = Stereo::FieldOfView{
                        .angleLeft = Settings::stereoView().mRightEyeFovLeft,
                        .angleRight = Settings::stereoView().mRightEyeFovRight,
                        .angleUp = Settings::stereoView().mRightEyeFovUp,
                        .angleDown = Settings::stereoView().mRightEyeFovDown,
                    },
                },
            };
        }

        if (Settings::stereo().mUseCustomEyeResolution)
            settings.mEyeResolution
                = osg::Vec2i(Settings::stereoView().mEyeResolutionX, Settings::stereoView().mEyeResolutionY);

        realizeOperations->add(new Stereo::InitializeStereoOperation(settings));
    }

    mViewer->realize();
    mGlMaxTextureImageUnits = identifyOp->getMaxTextureImageUnits();

    mViewer->getEventQueue()->getCurrentEventState()->setWindowRectangle(
        0, 0, graphicsWindow->getTraits()->width, graphicsWindow->getTraits()->height);
}

void OMW::Engine::setWindowIcon()
{
    std::ifstream windowIconStream;
    const auto windowIcon = mResDir / "openmw.png";
    windowIconStream.open(windowIcon, std::ios_base::in | std::ios_base::binary);
    if (windowIconStream.fail())
        Log(Debug::Error) << "Error: Failed to open " << windowIcon;
    osgDB::ReaderWriter* reader = osgDB::Registry::instance()->getReaderWriterForExtension("png");
    if (!reader)
    {
        Log(Debug::Error) << "Error: Failed to read window icon, no png readerwriter found";
        return;
    }
    osgDB::ReaderWriter::ReadResult result = reader->readImage(windowIconStream);
    if (!result.success())
        Log(Debug::Error) << "Error: Failed to read " << windowIcon << ": " << result.message() << " code "
                          << result.status();
    else
    {
        osg::ref_ptr<osg::Image> image = result.getImage();
        auto surface = SDLUtil::imageToSurface(image, true);
        SDL_SetWindowIcon(mWindow, surface.get());
    }
}

void OMW::Engine::prepareEngine()
{
    mStateManager = std::make_unique<MWState::StateManager>(mCfgMgr.getUserDataPath() / "saves", mContentFiles);
    mEnvironment.setStateManager(*mStateManager);

    const bool stereoEnabled = Settings::stereo().mStereoEnabled || osg::DisplaySettings::instance().get()->getStereo();
    mStereoManager = std::make_unique<Stereo::Manager>(
        mViewer, stereoEnabled, Settings::camera().mNearClip, Settings::camera().mViewingDistance);

    osg::ref_ptr<osg::Group> rootNode(new osg::Group);
    mViewer->setSceneData(rootNode);

    createWindow();

    mVFS = std::make_unique<VFS::Manager>();

    VFS::registerArchives(mVFS.get(), mFileCollections, mArchives, true, &mEncoder.get()->getStatelessEncoder());

    mResourceSystem = std::make_unique<Resource::ResourceSystem>(
        mVFS.get(), Settings::cells().mCacheExpiryDelay, &mEncoder.get()->getStatelessEncoder());
    mResourceSystem->getSceneManager()->getShaderManager().setMaxTextureUnits(mGlMaxTextureImageUnits);
    mResourceSystem->getSceneManager()->setUnRefImageDataAfterApply(
        false); // keep to Off for now to allow better state sharing
    mResourceSystem->getSceneManager()->setFilterSettings(Settings::general().mTextureMagFilter,
        Settings::general().mTextureMinFilter, Settings::general().mTextureMipmap,
        static_cast<float>(Settings::general().mAnisotropy));
    // OT3-1070: before the first texture loads; pointless when nothing samples mips.
    Resource::ImageManager::setBuildMissingMips(
        Settings::general().mBuildMissingMipmaps && Settings::general().mTextureMipmap.get() != "none");
    // OT3-210: before anything parses a NIF, so rendering and collision see the same tree.
    Resource::NifFileManager::setMeshCleanup(Settings::models().mMeshCleanup);
    // OT3-964: the fix list's alpha entries (visual only; the fix list runs under the cleanup switch).
    Resource::NifFileManager::setMeshFixAlpha(Settings::models().mMeshFixAlpha);
    // OT3-1131: the fix list's collision entries (changes collision: the server decides it).
    Resource::NifFileManager::setMeshFixCollision(Settings::models().mMeshFixCollision);
    // OT3-1190: the fix list's hair entries (visual only).
    Resource::NifFileManager::setMeshFixHair(Settings::models().mMeshFixHair);
    // OT3-1274: waterfalls gather speed as they fall (visual only).
    Resource::NifFileManager::setMeshFallSpeed(Settings::models().mMeshFallSpeed);
    // OT3-1131: shapes under separate parents merge (collision bit-identical either way).
    Resource::NifFileManager::setMeshMergeNodes(Settings::models().mMeshMergeNodes);
    // OT3-1131: broken geometry repaired (collision the same either way).
    Resource::NifFileManager::setMeshRepair(Settings::models().mMeshRepair);
    // OT3-1131: foliage normals on flora leaf clumps (visual only; off by default).
    Resource::NifFileManager::setMeshFoliageNormals(Settings::models().mMeshFoliageNormals);
    // The next three only change what is drawn. The server's simulator draws nothing and walks on the same meshes, so
    // it takes them as the file has them, whatever its settings say.
    const bool drawn = std::getenv("OPENMW_HEADLESS") == nullptr;
    // OT3-1123: round sides modelled with a normal each shade smoothly (visual only; off by default).
    Resource::NifFileManager::setMeshSmoothNormals(drawn && Settings::models().mMeshSmoothNormals);
    // OT3-2609: walls of buildings shade flat, their bevels catch the light (off by default).
    Resource::NifFileManager::setMeshFaceNormals(drawn && Settings::models().mMeshFaceNormals);
    // OT3-2501: rounder outlines near the camera (render only; off by default).
    mResourceSystem->getSceneManager()->setRoundOutlines(drawn && Settings::models().mMeshRoundOutlines);
    // OT3-211: shares the cleanup switch (it runs after it); visual only.
    mResourceSystem->getSceneManager()->setTextureAtlas(
        Settings::models().mMeshCleanup && Settings::models().mTextureAtlas);
#ifdef __EMSCRIPTEN__
    // OT3-1653: the WebGPU bridge asks for these once a file texture is on the GPU (?wgunref=1).
    Resource::uploadedImageHooks().mRelease
        = [images = mResourceSystem->getImageManager()](
              osg::Image& image, int uploads) { return images->releaseUploaded(image, uploads); };
    Resource::uploadedImageHooks().mReload = [images = mResourceSystem->getImageManager()](const osg::Image& image) {
        return images->getImage(VFS::Path::Normalized(image.getFileName()));
    };
#endif
    mEnvironment.setResourceSystem(*mResourceSystem);

    // OT3-1199: read materials/materials.yaml here, on the main thread, before any loader thread
    // exists. sharedMaterials() is a std::call_once over a VFS read; first reached from a WorkQueue
    // thread (PBR-lite, generated maps), a main-thread caller would spin on the once flag while the
    // loader's VFS read waits on the main thread (wasm threads): a boot hang. One exists() check
    // when the file is absent, so it is warmed whatever the PBR / generated-map switches say.
    Resource::sharedMaterials(mVFS.get(),
        Settings::shaders().mWebNewRelief ? "materials/materials.yaml" : "materials/materials-old.yaml",
        Settings::shaders().mWebAgedIron);
    if (Settings::shaders().mWebWindowLight)
    {
        MWRender::WindowLights::load(*mVFS); // OT3-1245: here for the same reason
        if (const MWRender::WindowLights* const lights = MWRender::WindowLights::get())
            mResourceSystem->getSceneManager()->setAtlasKeeps([lights](std::string_view texture, std::string_view model) {
                return lights->isPane(texture, model);
            });
    }

    mWorkQueue = new SceneUtil::WorkQueue(Settings::cells().mPreloadNumThreads);
    mUnrefQueue = std::make_unique<SceneUtil::UnrefQueue>();

    mScreenCaptureOperation = new SceneUtil::AsyncScreenCaptureOperation(mWorkQueue,
        new SceneUtil::WriteScreenshotToFileOperation(mCfgMgr.getScreenshotPath(),
            Settings::general().mScreenshotFormat,
#ifdef __EMSCRIPTEN__
            std::function<void(std::string)>(ScreenCaptureToPage{ mCfgMgr.getScreenshotPath(),
#endif
                Settings::general().mNotifyOnSavedScreenshot
                    ? std::function<void(std::string)>(ScreenCaptureMessageBox{})
                    : std::function<void(std::string)>(IgnoreString{})
#ifdef __EMSCRIPTEN__
                    })
#endif
                ));

    mScreenCaptureHandler = new osgViewer::ScreenCaptureHandler(mScreenCaptureOperation);

    mViewer->addEventHandler(mScreenCaptureHandler);

    mL10nManager = std::make_unique<L10n::Manager>(mVFS.get());
    mL10nManager->setPreferredLocales(Settings::general().mPreferredLocales, Settings::general().mGmstOverridesL10n);
    mEnvironment.setL10nManager(*mL10nManager);

    mLuaManager = std::make_unique<MWLua::LuaManager>(mVFS.get(), mResDir / "lua_libs");
    mEnvironment.setLuaManager(*mLuaManager);

    // Create input and UI first to set up a bootstrapping environment for
    // showing a loading screen and keeping the window responsive while doing so

    const auto keybinderUser = mCfgMgr.getUserConfigPath() / "input_v3.xml";
    bool keybinderUserExists = std::filesystem::exists(keybinderUser);
    if (!keybinderUserExists)
    {
        const auto input2 = (mCfgMgr.getUserConfigPath() / "input_v2.xml");
        if (std::filesystem::exists(input2))
        {
            keybinderUserExists = std::filesystem::copy_file(input2, keybinderUser);
            Log(Debug::Info) << "Loading keybindings file: " << keybinderUser;
        }
    }
    else
        Log(Debug::Info) << "Loading keybindings file: " << keybinderUser;

    const auto userdefault = mCfgMgr.getUserConfigPath() / "gamecontrollerdb.txt";
    const auto localdefault = mCfgMgr.getLocalPath() / "gamecontrollerdb.txt";

    std::filesystem::path userGameControllerdb;
    if (std::filesystem::exists(userdefault))
        userGameControllerdb = userdefault;

    std::filesystem::path gameControllerdb;
    if (std::filesystem::exists(localdefault))
        gameControllerdb = localdefault;
    else if (!mCfgMgr.getGlobalPath().empty())
    {
        const auto globaldefault = mCfgMgr.getGlobalPath() / "gamecontrollerdb.txt";
        if (std::filesystem::exists(globaldefault))
            gameControllerdb = globaldefault;
    }
    // else if it doesn't exist, pass in an empty path

    // gui needs our shaders path before everything else
    mResourceSystem->getSceneManager()->setShaderPath(mResDir / "shaders");

    osg::GLExtensions& exts = SceneUtil::getGLExtensions();

#if OSG_VERSION_LESS_THAN(3, 6, 6)
    // hack fix for https://github.com/openscenegraph/OpenSceneGraph/issues/1028
    if (!osg::isGLExtensionSupported(exts.contextID, "NV_framebuffer_multisample_coverage"))
        exts.glRenderbufferStorageMultisampleCoverageNV = nullptr;
#endif

    osg::ref_ptr<osg::Group> guiRoot = new osg::Group;
    guiRoot->setName("GUI Root");
    guiRoot->setNodeMask(MWRender::Mask_GUI);
    mStereoManager->disableStereoForNode(guiRoot);
    rootNode->addChild(guiRoot);

    // E2 (MP): a headless sim peer takes the null implementation — no MyGUI init, no
    // font/skin/layout loading, no initUI(). Single-player risk: none; the real
    // WindowManager is constructed exactly as before on every non-headless run.
    if (std::getenv("OPENMW_HEADLESS") != nullptr)
    {
        mWindowManager = std::make_unique<MWGui::NullWindowManager>();
        mGuiWindowManager = nullptr;
    }
    else
    {
        auto guiWindowManager = std::make_unique<MWGui::WindowManager>(mWindow, mViewer, guiRoot,
            mResourceSystem.get(), mWorkQueue.get(), mCfgMgr.getLogPath(), mScriptConsoleMode,
            mTranslationDataStorage, mEncoding, mExportFonts, Version::getOpenmwVersionDescription(), mCfgMgr);
        mGuiWindowManager = guiWindowManager.get();
        mWindowManager = std::move(guiWindowManager);
    }
    mEnvironment.setWindowManager(*mWindowManager);

    mInputManager = std::make_unique<MWInput::InputManager>(mWindow, mViewer, mScreenCaptureHandler, keybinderUser,
        keybinderUserExists, userGameControllerdb, gameControllerdb, mGrab);
    mEnvironment.setInputManager(*mInputManager);

    // Create sound system
    mSoundManager = std::make_unique<MWSound::SoundManager>(mVFS.get(), mUseSound);
    mEnvironment.setSoundManager(*mSoundManager);

    // Create the world
    mWorld = std::make_unique<MWWorld::World>(
        mResourceSystem.get(), mActivationDistanceOverride, mCellName, mCfgMgr.getUserDataPath());
    mEnvironment.setWorld(*mWorld);
    mEnvironment.setWorldModel(mWorld->getWorldModel());
    mEnvironment.setESMStore(mWorld->getStore());

    const MWWorld::Store<ESM::GameSetting>* gmst = &mWorld->getStore().get<ESM::GameSetting>();
    mL10nManager->setGmstLoader([gmst, misses = std::set<std::string, Misc::StringUtils::CiComp>()](
                                    std::string_view gmstName) mutable -> const std::string* {
        const ESM::GameSetting* res = gmst->search(gmstName);
        if (res && res->mValue.getType() == ESM::VT_String)
            return &res->mValue.getString();
        if (misses.emplace(gmstName).second)
            Log(Debug::Error) << "GMST " << gmstName << " not found";
        return nullptr;
    });

    if (mGuiWindowManager != nullptr)
        mGuiWindowManager->setStore(mWorld->getStore());

    // Load translation data
    mTranslationDataStorage.setEncoder(mEncoder.get());
    for (auto& mContentFile : mContentFiles)
        mTranslationDataStorage.loadTranslationData(mFileCollections, mContentFile);

    Compiler::registerExtensions(mExtensions);

    // Create script system
    mScriptContext = std::make_unique<MWScript::CompilerContext>(MWScript::CompilerContext::Type_Full);
    mScriptContext->setExtensions(&mExtensions);

    mScriptManager = std::make_unique<MWScript::ScriptManager>(mWorld->getStore(), *mScriptContext, mWarningsMode);
    mEnvironment.setScriptManager(*mScriptManager);

    // Create game mechanics system
    mMechanicsManager = std::make_unique<MWMechanics::MechanicsManager>();
    mEnvironment.setMechanicsManager(*mMechanicsManager);

    // Create dialog system
    mJournal = std::make_unique<MWDialogue::Journal>();
    mEnvironment.setJournal(*mJournal);

    mDialogueManager = std::make_unique<MWDialogue::DialogueManager>(mExtensions, mTranslationDataStorage);
    mEnvironment.setDialogueManager(*mDialogueManager);

    mLuaManager->loadPermanentStorage(mCfgMgr.getUserConfigPath());
    mLuaManager->initPreLoad();

    Loading::Listener* listener = MWBase::Environment::get().getWindowManager()->getLoadingScreen();
    Loading::AsyncListener asyncListener(*listener);

#ifndef __EMSCRIPTEN__
    // Finding 2110: not in the browser. No frame is drawn before the second logo takes its place, so it was only read.
    if (!mSkipMenu)
    {
        std::string_view logo = Fallback::Map::getString("Movies_Company_Logo");
        if (!logo.empty())
            mWindowManager->playVideo(logo, true);
    }
#endif

    listener->loadingOn();
#ifdef __EMSCRIPTEN__
    // No background-thread data loading on the web: spinning the main thread on a
    // std::async future deadlocks/stalls against worker->main GL proxying. Load
    // synchronously on the main thread instead (blocks during load, then proceeds).
    mWorld->loadData(mFileCollections, mContentFiles, mGroundcoverFiles, mEncoder.get(), &asyncListener);
#else
    auto dataLoading = std::async(std::launch::async,
        [&] { mWorld->loadData(mFileCollections, mContentFiles, mGroundcoverFiles, mEncoder.get(), &asyncListener); });
    {
        using namespace std::chrono_literals;
        while (dataLoading.wait_for(50ms) != std::future_status::ready)
            asyncListener.update();
        dataLoading.get();
    }
#endif
    listener->loadingOff();

    mWorld->init(mMaxRecastLogLevel, mViewer, std::move(rootNode), mWorkQueue.get(), *mUnrefQueue);
    mEnvironment.setWorldScene(mWorld->getWorldScene());
    mWorld->setupPlayer();
    mWorld->setRandomSeed(mRandomSeed);
    if (mGuiWindowManager != nullptr)
        mGuiWindowManager->initUI();
    mLuaManager->initPostLoad();

    // scripts
#ifdef __EMSCRIPTEN__
    // F27, first slice. MWScript is lexed and parsed at RUNTIME, lazily, the first time each
    // script executes (scriptmanagerimp.cpp:39 pulls mScriptText out of the store, wraps it in an
    // istringstream and runs the full Compiler::Scanner). GOTY ships ~2000 of them, so the normal
    // experience is: play, trip a script, pay for a lexer -- unpredictably, on the main thread,
    // during play.
    //
    // The real fix is to bake bytecode offline and drop components/compiler (5,005 lines) out of
    // the wasm entirely. That needs a serialisation format for mParser.getProgram() plus the
    // locals table, and a loader; it is the rest of F27.
    //
    // This is the part that is one line: compile them all up front instead. It does not remove the
    // work, it MOVES it -- out of unpredictable mid-play stalls and into the loading screen, where
    // a stall is free and the player is already waiting. That is the same trade every other Phase 2
    // bake makes, just paid at boot rather than at build time, and it is a strict improvement on
    // paying it at a random moment while walking through Balmora.
    //
    // MEASURED, and left OFF because of what the number said. Booting with retail data and
    // window.__omwBoot (F24), comparing post-runtime boot work (firstFrame - runtimeInit, because
    // the wasm compile itself varies by seconds between runs depending on the HTTP cache):
    //
    //     lazy          4505 - 362  = 4143ms      "compiled 1206 of 1207 scripts"
    //     compile-all   7733 - 2078 = 5655ms      => ~1.5s added to boot
    //
    // 1.5s is too much to spend on a loading screen for a game whose whole delivery pitch is a
    // URL -- F24 exists because time-to-playable is the number this product is judged on. So this
    // does not move the work to a better place, it moves it to the worst place.
    //
    // What the measurement actually establishes is that the REST of F27 is worth doing: 1.5s of
    // lexing and parsing, for a result that is identical on every machine and every run, is
    // exactly the thing an offline bake deletes rather than relocates. Serialise
    // mParser.getProgram() plus the locals table, ship it, drop components/compiler (5,005 lines)
    // out of the wasm, and the 1.5s goes to zero instead of moving.
    //
    // OPENMW_COMPILE_ALL=1 opts in, for anyone who would rather take the boot cost than the
    // mid-play stalls until that lands.
    if (std::getenv("OPENMW_COMPILE_ALL") != nullptr)
        mCompileAll = true;
#endif
    if (mCompileAll)
    {
        std::pair<int, int> result = mScriptManager->compileAll();
        if (result.first)
            Log(Debug::Info) << "compiled " << result.second << " of " << result.first << " scripts ("
                             << 100 * static_cast<double>(result.second) / result.first << "%)";
    }
    if (mCompileAllDialogue)
    {
        std::pair<int, int> result = MWDialogue::ScriptTest::compileAll(&mExtensions, mWarningsMode);
        if (result.first)
            Log(Debug::Info) << "compiled " << result.second << " of " << result.first << " dialogue scripts ("
                             << 100 * static_cast<double>(result.second) / result.first << "%)";
    }

    // starts a separate lua thread if "lua num threads" > 0
    mLuaWorker = std::make_unique<MWLua::Worker>(*mLuaManager);
}

#ifdef __EMSCRIPTEN__
// A hidden/backgrounded browser tab throttles setTimeout (and freezes requestAnimationFrame),
// which stalls the emscripten main loop. Expose a pump so JS can drive frames from a
// MessageChannel (which is NOT throttled in hidden tabs), keeping the game running/interactive.
namespace
{
    void (*g_emTick)(void*) = nullptr;
    void* g_emArg = nullptr;
    // The mods' Lua storage (player_storage.bin, global_storage.bin: their settings and their own
    // state, such as "first-run screen already shown") was written only when the engine quits --
    // never, in a browser -- or when the Options window closes. Anything a mod stored outside
    // Options was lost at every reload. The page's periodic and lifecycle flush (omw_save_settings)
    // now writes it too when it changed, between frames only: a frame's Lua update may be running.
    bool g_inTick = false; // a frame is under way
    bool g_storageSaveAsked = false; // asked during a frame: written at its end
    void (*g_saveLuaStorage)() = nullptr;
    void (*g_saveBindings)() = nullptr; // finding 2081: the key bindings, while Options is open
}
extern "C" EMSCRIPTEN_KEEPALIVE void omw_pump_frame()
{
    // Re-entrancy guard: a long frame can spin the browser event loop (e.g. via a proxied
    // main-thread call), which dispatches a queued MessageChannel message and would call this
    // again mid-frame — recursively re-locking OpenMW's non-recursive mutexes → pthread deadlock.
    bool& inTick = g_inTick;
    if (inTick)
        return;
    if (g_emTick && g_emArg)
    {
        // Exception-safe: if a frame throws (C++ or a foreign/JS exception unwinding out of a
        // JS library call), the guard MUST reset — the JS pump swallows the exception and keeps
        // calling, so a stuck inTick=true turns every later pump into an instant no-op: the
        // header keeps counting "60fps" of 0ms skips while the game is permanently frozen.
        // Catch here (the engine's cooperative video branch runs outside Engine::frame's own
        // try/catch), log the cause, and let the next frame carry on.
        inTick = true;
        try
        {
            g_emTick(g_emArg);
        }
        catch (const std::exception& e)
        {
            printf("omw_pump_frame: frame threw: %s\n", e.what());
        }
        catch (...)
        {
            printf("omw_pump_frame: frame threw a non-C++ (likely JS) exception\n");
        }
        inTick = false;
    }
}

// Flush user settings to the persistent config (called from index.html's pagehide/hidden
// lifecycle handlers). Without this, changing settings and refreshing the page loses them:
// the Options window only saves on CLOSE, and even then the async IDBFS sync needs a beat.
extern "C" EMSCRIPTEN_KEEPALIVE void omw_save_settings()
{
    try
    {
        Settings::Manager::saveUser(OMW::webUserConfigDir() / "settings.cfg"); // OT3-769
    }
    catch (const std::exception& e)
    {
        printf("omw_save_settings: %s\n", e.what());
    }
    if (g_saveLuaStorage)
    {
        if (g_inTick)
            g_storageSaveAsked = true;
        else
            g_saveLuaStorage();
    }
    if (g_saveBindings && !g_inTick)
        g_saveBindings();
}

// Finding 1086 (single player): the page calls this before it reloads for a lost graphics card. 1 = the game
// was saved. Never during a frame: the state is half stepped then.
extern "C" EMSCRIPTEN_KEEPALIVE int omw_rescue_save()
{
    if (g_inTick || g_emTick == nullptr)
        return 0;
    try
    {
        return MWBase::Environment::get().getStateManager()->rescueSave() ? 1 : 0;
    }
    catch (const std::exception& e)
    {
        printf("omw_rescue_save: %s\n", e.what());
        return 0;
    }
}

// Finding 2790 (single player): the tab has been hidden for a while, no frame runs. 1 = the game was saved.
extern "C" EMSCRIPTEN_KEEPALIVE int omw_away_save()
{
    if (g_inTick || g_emTick == nullptr)
        return 0;
    try
    {
        return MWBase::Environment::get().getStateManager()->awaySave() ? 1 : 0;
    }
    catch (const std::exception& e)
    {
        printf("omw_away_save: %s\n", e.what());
        return 0;
    }
}

// Change the render resolution at runtime (Options -> Video Apply, and the harness's debounced
// browser-window-resize handler). Goes through SDL so the canvas drawing buffer resizes and
// SDL_WINDOWEVENT_SIZE_CHANGED fires -> OpenMW::windowResized() resizes viewport/FBOs/GUI —
// exactly the desktop window-resize path.
extern "C" EMSCRIPTEN_KEEPALIVE void omw_set_resolution(int w, int h)
{
    if (w < 320 || h < 240 || w > 16384 || h > 16384)
        return;
    SDL_Window* window = SDL_GL_GetCurrentWindow();
    if (window)
    {
        int oldW = 0, oldH = 0;
        SDL_GetWindowSize(window, &oldW, &oldH);
        SDL_SetWindowSize(window, w, h);
        // Finding 1517: the same pixels on a screen of another scaling (or a browser zoom) are another number of
        // pixels per CSS pixel. SDL tells nothing for a size that stays; the GUI scale is made in windowResized().
        if (oldW == w && oldH == h)
        {
            SDL_Event event{};
            event.type = SDL_WINDOWEVENT;
            event.window.windowID = SDL_GetWindowID(window);
            event.window.event = SDL_WINDOWEVENT_SIZE_CHANGED;
            event.window.data1 = w;
            event.window.data2 = h;
            SDL_PushEvent(&event);
        }
    }
    // Keep the [Video] resolution setting in sync with the actual drawing-buffer size so the
    // Options resolution list highlights the real current size. On emscripten the normal
    // SDL_WINDOWEVENT_SIZE_CHANGED -> WindowManager::windowResized() -> mResolutionX/Y.set() path
    // is unreliable (SDL_SetWindowSize doesn't always dispatch it), which left the setting stale
    // after a browser-window resize -> list/highlight mismatch. Setting it directly is idempotent
    // with windowResized() when that does fire.
    Settings::video().mResolutionX.set(w);
    Settings::video().mResolutionY.set(h);
}

// Scene render-scale bridge (QA/harness; the Options resolution tiers set the same setting from
// C++). Renders the 3D scene at `s` × the canvas resolution via the post-processor chain; the
// canvas and GUI stay native. Dispatches the change immediately (mirrors SettingsWindow::apply()).
extern "C" EMSCRIPTEN_KEEPALIVE void omw_set_render_scale(float s)
{
    if (!(s >= 0.2f && s <= 1.f))
        return;
    Settings::video().mInternalRenderScale.set(s);
    // Only valid once the game is running (like omw_debug_look); boot-time seeding goes through
    // the ?rs= settings layer instead.
    MWBase::Environment::get().getWorld()->processChangedSettings(Settings::Manager::getPendingChanges());
    Settings::Manager::resetPendingChanges();
}

// OT3-1822 (W5): the engine's part of a graphics step down (mwrender/webrtcaps.hpp). Called by the
// page before main() for a boot that starts lower, and between frames when a render target failed.
extern "C" EMSCRIPTEN_KEEPALIVE void omw_set_rt_caps(float sceneScale, int waterHalved, int noScreenEffects)
{
    if (MWRender::WebRtCaps::set(sceneScale, waterHalved != 0, noScreenEffects != 0) && MWRender::WebRtCaps::sApply)
        MWRender::WebRtCaps::sApply();
}

// OT3-1127: the scene drawn at `scale` of its size while the graphics card is the limit (mwrender/webrtcaps.hpp). The page
// calls it once a second, after a frame: nothing is done while nothing changes. 0 where the player picked a resolution
// in Options (native is a choice too): their size stands, and one that was lowered before comes back.
extern "C" EMSCRIPTEN_KEEPALIVE int omw_set_load_scale(float scale, int cardLimit)
{
    const bool picked = Settings::Manager::isUserSetting("internal render scale", "Video");
    MWRender::WebRtCaps::sCardLimit = cardLimit != 0 && !picked;
    if (MWRender::WebRtCaps::setLoad(picked ? 1.f : scale) && MWRender::WebRtCaps::sApplyScale)
        MWRender::WebRtCaps::sApplyScale();
    return picked ? 0 : 1;
}

// OS-clipboard -> SDL bridge: the harness's document 'paste' listener pushes the real browser
// clipboard text here so the in-game Ctrl+V (which reads SDL's internal clipboard) sees it.
extern "C" EMSCRIPTEN_KEEPALIVE void omw_set_clipboard(const char* text)
{
    if (text)
        SDL_SetClipboardText(text);
}

// A side button of the mouse (SDL_BUTTON_X1, SDL_BUTTON_X2). SDL's emscripten backend drops them, so the
// page hands them over (index.html SIDEBUTTONS); as an SDL event they take the way of every other button:
// bound in Options, saved, seen by Lua. A release is only passed for a button that is down.
extern "C" EMSCRIPTEN_KEEPALIVE void omw_mouse_button(int button, int down)
{
    static bool held[2] = { false, false };
    if (button != SDL_BUTTON_X1 && button != SDL_BUTTON_X2)
        return;
    bool& isHeld = held[button - SDL_BUTTON_X1];
    if (isHeld == (down != 0))
        return;
    isHeld = down != 0;
    SDL_Event event{};
    event.type = isHeld ? SDL_MOUSEBUTTONDOWN : SDL_MOUSEBUTTONUP;
    event.button.state = isHeld ? SDL_PRESSED : SDL_RELEASED;
    event.button.button = static_cast<Uint8>(button);
    event.button.clicks = 1;
    SDL_GetMouseState(&event.button.x, &event.button.y);
    SDL_PushEvent(&event);
}

// OT3-13: the omw_debug_* exports (teleport, give a weapon, set the hour ...) are QA hooks. A
// release bake leaves them out so devtools cannot call them; TEST_HOOKS=1 bakes compile them in.
#ifdef OMW_TEST_HOOKS
// Debug: point the camera (yaw/pitch in degrees) so we can verify object rendering without mouse-look.
extern "C" EMSCRIPTEN_KEEPALIVE void omw_debug_look(float yawDeg, float pitchDeg)
{
    auto world = MWBase::Environment::get().getWorld();
    MWRender::Camera* cam = world->getCamera();
    if (cam)
    {
        cam->setYaw(osg::DegreesToRadians(yawDeg), true);
        cam->setPitch(osg::DegreesToRadians(pitchDeg), true);
    }
}

// Debug: teleport the player to an absolute world position (within the loaded worldspace).
extern "C" EMSCRIPTEN_KEEPALIVE void omw_debug_teleport(float x, float y, float z)
{
    auto world = MWBase::Environment::get().getWorld();
    MWWorld::Ptr p = world->getPlayerPtr();
    if (!p.isEmpty())
        world->moveObject(p, osg::Vec3f(x, y, z), true, true);
}

// Debug: start dialogue with the nearest NPC (same as pointing at it and pressing Activate).
// Returns the number of NPCs found in range (0 = none nearby).
extern "C" EMSCRIPTEN_KEEPALIVE int omw_debug_activate()
{
    auto world = MWBase::Environment::get().getWorld();
    MWWorld::Ptr player = world->getPlayerPtr();
    if (player.isEmpty())
        return -1;
    const float* pp = player.getRefData().getPosition().pos;
    osg::Vec3f pos(pp[0], pp[1], pp[2]);
    std::vector<MWWorld::Ptr> actors;
    MWBase::Environment::get().getMechanicsManager()->getActorsInRange(pos, 8000.f, actors);
    MWWorld::Ptr target;
    float best = std::numeric_limits<float>::max();
    int npcCount = 0;
    for (MWWorld::Ptr& a : actors)
    {
        if (a == player || !a.getClass().isNpc())
            continue;
        npcCount++;
        const float* ap = a.getRefData().getPosition().pos;
        float d = (osg::Vec3f(ap[0], ap[1], ap[2]) - pos).length2();
        if (d < best)
        {
            best = d;
            target = a;
        }
    }
    if (!target.isEmpty())
        MWBase::Environment::get().getWindowManager()->pushGuiMode(MWGui::GM_Dialogue, target);
    return npcCount;
}

// Debug: set the in-game hour (0-24) — e.g. 12 = noon. For verifying time-of-day rendering.
extern "C" EMSCRIPTEN_KEEPALIVE void omw_debug_sethour(float hour)
{
    // Same path the vanilla console/scripts use: set the GameHour global.
    MWBase::Environment::get().getWorld()->setGlobalFloat(MWWorld::Globals::sGameHour, hour);
}

// OT3-1108: hide (1) or show (0) every actor and the player in the main view, for the A/B that
// measures the actors' share of a frame's draws (s990, look-ab.mjs "OT3-1108 actors": the same
// view with and without them; play/index.html ?noactors=1 calls it every frame, since a menu
// restores the cull mask it saved). It clears Mask_Actor | Mask_Player in the window manager's
// cull mask, as RenderingManager::toggleRenderMode(Render_Scene) does for the world. The shadow cameras
// take that mask over, so the actors cast no shadow either (read, 2026-12-22); omw_debug_hide_mask can keep it.
// Returns the cull mask now in force.
extern "C" EMSCRIPTEN_KEEPALIVE unsigned int omw_debug_hide_actors(int hide)
{
    MWBase::WindowManager* wm = MWBase::Environment::get().getWindowManager();
    if (wm == nullptr)
        return 0;
    const unsigned int actors = MWRender::Mask_Actor | MWRender::Mask_Player;
    unsigned int mask = wm->getCullMask();
    const unsigned int want = hide ? (mask & ~actors) : (mask | actors);
    if (want != mask)
        wm->setCullMask(want);
    return want;
}

// OT3-2583: hide the kinds of `hide` (MWRender::VisMask bits; 0 = none): what a kind costs is the frame with it less
// the frame without. The first call that no longer names a kind shows it again.
//   everywhere 0  in the main view alone. The sun's maps still draw them and keep their range (mwshadowtechnique.cpp).
//                 Needs a scene drawn with shadows: without them nothing is hidden.
//   everywhere 1  also in the sun's maps, which take the main view's cull mask over. Their range is kept too.
// The water's passes have masks of their own. Returns the cull mask now in force.
extern "C" EMSCRIPTEN_KEEPALIVE unsigned int omw_debug_hide_mask(unsigned int hide, int everywhere)
{
    static unsigned int sHidden = 0;
    MWBase::WindowManager* wm = MWBase::Environment::get().getWindowManager();
    if (wm == nullptr)
        return 0;
    SceneUtil::setWebMainViewHidden(hide);
    const unsigned int hideAll = everywhere != 0 ? hide : 0;
    const unsigned int mask = wm->getCullMask();
    const unsigned int shown = mask | sHidden;
    sHidden = shown & hideAll;
    if ((shown & ~hideAll) != mask)
        wm->setCullMask(shown & ~hideAll);
    return shown & ~hideAll;
}

// OT3-1193: rain, lightning, waves and rings held still, the same in every run (sceneutil/teststill.hpp), so that
// s1000 and s1001 can compare the two renderers there. 1 holds, 0 lets go, less only asks.
// Returns 0: not held; 1: on its way; 2: nothing moves any more.
extern "C" EMSCRIPTEN_KEEPALIVE int omw_debug_still(int on)
{
    if (on >= 0)
        SceneUtil::TestStill::clock().ask(on != 0);
    return SceneUtil::TestStill::clock().state();
}

// Debug: teleport the player to an exterior cell (like the console "COE x y"). Triggers a full
// exterior worldspace load — used to repro/validate the navmesh cell-load path from JS.
extern "C" EMSCRIPTEN_KEEPALIVE void omw_debug_coe(int x, int y)
{
    MWBase::World* world = MWBase::Environment::get().getWorld();
    MWWorld::Ptr player = world->getPlayerPtr();
    if (player.isEmpty())
        return;
    ESM::Position pos;
    const osg::Vec2f posFromIndex
        = ESM::indexToPosition(ESM::ExteriorCellLocation(x, y, ESM::Cell::sDefaultWorldspaceId), true);
    pos.pos[0] = posFromIndex.x();
    pos.pos[1] = posFromIndex.y();
    pos.pos[2] = 0;
    pos.rot[0] = pos.rot[1] = pos.rot[2] = 0;
    MWWorld::ActionTeleport(ESM::RefId::esm3ExteriorCell(x, y), pos, false).execute(player);
    player = world->getPlayerPtr();
    world->adjustPosition(player, false);
}

// Debug: give the player a fresh weapon, equip it, and draw it. Reproduces/validates the
// gear-equip path — a cache-miss weapon mesh loaded on the main thread — that used to freeze
// the browser (WorkQueue worker/main contention). Returns 1 on success, 0/-1 on failure.
extern "C" EMSCRIPTEN_KEEPALIVE int omw_debug_giveweapon()
{
    MWBase::World* world = MWBase::Environment::get().getWorld();
    MWWorld::Ptr player = world->getPlayerPtr();
    if (player.isEmpty())
        return -1;
    MWWorld::InventoryStore& store = player.getClass().getInventoryStore(player);
    // Qualify: InventoryStore::add(ConstPtr,…) name-hides the RefId convenience overload.
    MWWorld::ContainerStoreIterator it
        = store.MWWorld::ContainerStore::add(ESM::RefId::stringRefId("iron dagger"), 1, false);
    if (it == store.end())
        return 0;
    store.equip(MWWorld::InventoryStore::Slot_CarriedRight, it);
    world->getPlayer().setDrawState(MWMechanics::DrawState::Weapon);
    return 1;
}

// OT3-608: the interactive message box on screen (a load's "mods differ" prompt, a script's
// MessageBox), for a boot with no mp Lua to ask through: single player. OT3-626's
// mp.testDialogue "msgbox" is the same thing for multiplayer. Returns -1 when no unanswered box
// is up, else its number of buttons. press >= 0 first clicks that button (0 = the first) through
// its own click event, which is what a mouse click on it fires; -2 when there is no such button.
// press < 0 only reads. Ints only: a raw wasm64 export cannot take or return a pointer from JS.
extern "C" EMSCRIPTEN_KEEPALIVE int omw_debug_msgbox(int press)
{
    MWBase::WindowManager* base = &*MWBase::Environment::get().getWindowManager();
    MWGui::WindowManager* wm = static_cast<MWGui::WindowManager*>(base);
    MWGui::MessageBoxManager* boxes = wm->testMessageBoxManager();
    const MWGui::InteractiveMessageBox* box = boxes != nullptr ? boxes->getInteractiveMessageBox() : nullptr;
    if (box == nullptr || box->mMarkedToDelete)
        return -1;
    const std::vector<MyGUI::Button*>& buttons = box->testButtons();
    const int count = static_cast<int>(buttons.size());
    if (press >= 0)
    {
        if (press >= count)
            return -2;
        MyGUI::Button* button = buttons[static_cast<size_t>(press)];
        button->eventMouseButtonClick(button);
    }
    return count;
}
#endif // OMW_TEST_HOOKS

#if defined(OMW_TEST_HOOKS) && defined(OMW_WEBGPU)
namespace MWRender::WebGpu
{
    void setCounting(bool on); // wasm-build/webgpu/osg/osg_wgpu_bridge.cpp
}
// OT3-2583: count a frame's draws by pass and kind (?wgcount=1) from now on (1) or no longer (0) without a new page, so
// one boot can take the times first and then say what was drawn. The first globalThis.__omwWgCount may hold half a frame.
extern "C" EMSCRIPTEN_KEEPALIVE void omw_debug_wgcount(int on)
{
    MWRender::WebGpu::setCounting(on != 0);
}
#endif
#endif

// Initialise and enter main loop.
void OMW::Engine::go()
{
    assert(!mContentFiles.empty());

    Log(Debug::Info) << "OSG version: " << osgGetVersion();
    SDL_version sdlVersion;
    SDL_GetVersion(&sdlVersion);
    Log(Debug::Info) << "SDL version: " << (int)sdlVersion.major << "." << (int)sdlVersion.minor << "."
                     << (int)sdlVersion.patch;

    Misc::Rng::init(mRandomSeed);

    Settings::ShaderManager::get().load(mCfgMgr.getUserConfigPath() / "shaders.yaml");

    MWClass::registerClasses();

    // Create encoder
    mEncoder = std::make_unique<ToUTF8::Utf8Encoder>(mEncoding);

    // Setup viewer
    mViewer = new osgViewer::Viewer;
    mViewer->setReleaseContextAtEndOfFrameHint(false);
#ifdef __EMSCRIPTEN__
    // OSG defaults to DrawThreadPerContext, running draw + GL-object compilation on a
    // separate thread from the GL context. Under emscripten that proxies GL calls to a
    // null GL thread and aborts. Force everything onto the single GL thread.
    mViewer->setThreadingModel(osgViewer::ViewerBase::SingleThreaded);

    // F48 -- MEASURED AND CLOSED 2026-08-28. Nothing to do here; the call that used to sit on
    // this line was a no-op, and the interesting result is why.
    //
    // The finding said OSG force-enables VAO *support* but never sets the per-drawable flag, so
    // State.cpp's test
    //     _forceVertexArrayObject || (_isVertexArrayObjectSupported && drawable->_useVertexArrayObject)
    // was false for every draw. The proposed fix was DisplaySettings::VERTEX_ARRAY_OBJECT, which
    // sets _forceVertexBufferObject and _forceVertexArrayObject. But osg-emscripten.patch ALREADY
    // sets both, unconditionally, in State::State() under `#elif defined(__EMSCRIPTEN__)`. The
    // hint was assigning flags that were already true.
    //
    // A/B in Balmora (Chrome, RTX 4080, ~726 draws/frame), behind ?forcevao=1 so both arms ran the
    // same binary: every counter came back identical to one decimal place -- total 4385.3,
    // bindVertexArray 501.4, vertexAttribPointer 237.4, enableVertexAttribArray 236.5. Not close;
    // the same. That is the signature of a flag that was already set.
    //
    // A follow-up measurement corrected a wrong reading of those numbers, recorded here because it
    // was nearly written up as a new finding. The 501 binds/frame against only 237
    // vertexAttribPointer looked like "VAOs bound but re-specified anyway = pure overhead". It is
    // the opposite. osg::Drawable::draw sets `vas->setRequiresSetArrays(getDataVariance()==DYNAMIC)`
    // after each draw, and Geometry::drawImplementation early-returns on !getRequiresSetArrays() --
    // so a STATIC drawable specifies its attributes once and every later frame is bind-and-draw.
    // A cold drawable issues 3-5 attrib pointers; measured steady state is 0.64 per bind, i.e.
    // roughly 80-85% of bound drawables are skipping re-specification. The binds are what BUY that
    // skip. VAO reuse is working as designed.
    //
    // Remaining headroom here is small and bounded: attribute calls are 501 of 4385 GL calls per
    // frame (~11%), and only the share belonging to genuinely-static geometry is recoverable. Worth
    // a look only after the uniform traffic (43%) is dealt with.
    // The `null function` this path used to trap on was real: OSG was configured
    // OPENGL_PROFILE=GLES2 against a WebGL2/ES3 target, so isVAOSupported could never resolve
    // honestly. build-osg.sh now says GLES2+GLES3 (F50) and OSG_GLES3_FEATURES is 1.
#endif

    // Do not try to outsmart the OS thread scheduler (see bug #4785).
    mViewer->setUseConfigureAffinity(false);

    mEnvironment.setFrameRateLimit(Settings::video().mFramerateLimit);

    prepareEngine();

#ifdef _WIN32
    const auto* statsFile = _wgetenv(L"OPENMW_OSG_STATS_FILE");
#else
    const auto* statsFile = std::getenv("OPENMW_OSG_STATS_FILE");
#endif

    std::filesystem::path path;
    if (statsFile != nullptr)
        path = statsFile;

    std::ofstream stats;
    if (!path.empty())
    {
        stats.open(path, std::ios_base::out);
        if (stats.is_open())
        {
            Log(Debug::Info) << "OSG stats will be written to: " << path;
            // E1: the per-manager resource cache report (cachestats.cpp: Node/SceneManager,
            // Nif, BulletShape, Keyframe, Image ...) is written only while
            // collectStats("resource") is armed, which nothing but the in-game stats
            // overlay ever does -- a headless peer with a stats file got 47k Viewer/Camera
            // frame lines and not one resource attribute. Asking for the file IS asking for
            // the report: arm it here, for every build, the moment the file opens. (A first
            // attempt armed it inside the ?perfstats QA block -- wasm-only and off by
            // default -- which the native peer never executes.)
            mViewer->getViewerStats()->collectStats("resource", true);
            mViewer->getViewerStats()->collectStats("engine", true);
        }
        else
            Log(Debug::Warning) << "Failed to open file to write OSG stats \"" << path
                                << "\": " << std::generic_category().message(errno);
    }

    // Setup profiler
    osg::ref_ptr<Resource::Profiler> statsHandler = new Resource::Profiler(stats.is_open(), *mVFS);

    initStatsHandler(*statsHandler);

    mViewer->addEventHandler(statsHandler);

    osg::ref_ptr<Resource::StatsHandler> resourcesHandler = new Resource::StatsHandler(stats.is_open(), *mVFS);
    mViewer->addEventHandler(resourcesHandler);

    if (stats.is_open())
        Resource::collectStatistics(*mViewer);

    // Start the game
    if (!mSaveGameFile.empty())
    {
        mStateManager->loadGame(mSaveGameFile);
    }
    else if (!mSkipMenu)
    {
        // start in main menu
        mWindowManager->pushGuiMode(MWGui::GM_MainMenu);

        if (mVFS->exists(MWSound::titleMusic))
            mSoundManager->streamMusic(MWSound::titleMusic, MWSound::MusicType::Normal);
        else
            Log(Debug::Warning) << "Title music not found";

        std::string_view logo = Fallback::Map::getString("Movies_Morrowind_Logo");
        if (!logo.empty())
            mWindowManager->playVideo(logo, /*allowSkipping*/ true, /*overrideSounds*/ false);
    }
    else
    {
        mStateManager->newGame(!mNewGame);
#ifdef __EMSCRIPTEN__
        // The example-suite starts at midnight, so the freshly-loaded world is pitch black.
        // Jump to mid-morning so the world is immediately lit and visible on boot. (chargen is
        // auto-confirmed in charactercreation.cpp; together this drops the player straight into
        // a visible, playable daytime world without any throttle-dependent GUI interaction.)
        // Gated to the example suite only (OPENMW_EXAMPLE_SUITE set by the harness for ?nomw):
        // retail Morrowind must keep its authored start time — 1:1 behavior.
        if (getenv("OPENMW_EXAMPLE_SUITE") != nullptr
            && mStateManager->getState() == MWState::StateManager::State_Running)
        {
            mWorld->advanceTime(10.0);
        }
#endif
    }

    if (!mStartupScript.empty() && mStateManager->getState() == MWState::StateManager::State_Running)
    {
        mWindowManager->executeInConsole(mStartupScript);
    }

    // Start the main rendering loop
    MWWorld::DateTimeManager& timeManager = *mWorld->getTimeManager();
    Misc::FrameRateLimiter frameRateLimiter = Misc::makeFrameRateLimiter(mEnvironment.getFrameRateLimit());
    const std::chrono::steady_clock::duration maxSimulationInterval(std::chrono::milliseconds(200));

#ifdef __EMSCRIPTEN__
    // A browser owns the event loop and we must never block the main thread, or no
    // rendered frame is ever presented to the compositor. Drive one simulation frame
    // per requestAnimationFrame tick via emscripten_set_main_loop and yield back.
    struct EmscriptenLoop
    {
        OMW::Engine* engine;
        MWWorld::DateTimeManager* timeManager;
        Misc::FrameRateLimiter* frameRateLimiter;
        std::chrono::steady_clock::duration maxSimulationInterval;

        static void tick(void* arg)
        {
            auto& ctx = *static_cast<EmscriptenLoop*>(arg);
            OMW::Engine* self = ctx.engine;
            MWWorld::DateTimeManager& timeManager = *ctx.timeManager;
            if (self->mViewer->done() || self->mStateManager->hasQuitRequest())
            {
                // Browser-correct quit: a silently-cancelled loop leaves a frozen tab. Sync the
                // IDBFS state and hand the page a clear end-of-session overlay (__omwOnQuit).
                // clang-format off
                EM_ASM({
                    try { if (globalThis.__omwSyncfs) globalThis.__omwSyncfs(); else if (typeof FS !== 'undefined' && FS.syncfs) FS.syncfs(false, function(){}); } catch(e){}
                    try { Module.__omwRunning = 0; } catch(e){}
                    try { if (globalThis.__omwOnQuit) globalThis.__omwOnQuit(); } catch(e){}
                });
                // clang-format on
                g_emTick = nullptr; // stop future pump ticks
                emscripten_cancel_main_loop();
                return;
            }
            // Expose "a game is in progress" to the harness: drives the unsaved-progress
            // tab-close guard (registered only while running, to stay bfcache-friendly).
            {
                static int lastRunning = -1;
                const int running = self->mStateManager->getState() == MWBase::StateManager::State_Running ? 1 : 0;
                if (running != lastRunning)
                {
                    lastRunning = running;
                    EM_ASM({ Module.__omwRunning = $0; }, running);
                }
            }
            const double dt = std::chrono::duration_cast<std::chrono::duration<double>>(
                                  std::min(ctx.frameRateLimiter->getLastFrameDuration(), ctx.maxSimulationInterval))
                                  .count()
                * timeManager.getSimulationTimeScale();
#ifdef OMW_TEST_HOOKS
            self->mViewer->advance(SceneUtil::TestStill::clock().frame(timeManager.getRenderingSimulationTime())); // OT3-1193
#else
            self->mViewer->advance(timeManager.getRenderingSimulationTime());
#endif
            const unsigned frameNumber = self->mViewer->getFrameStamp()->getFrameNumber();
            // Finding 2109: a tick of a movie is no time of the game. The desktop stops inside playVideo, and its clock with it.
            const bool movie = self->mGuiWindowManager != nullptr && self->mGuiWindowManager->isPlayingVideo();
            if (!self->frame(frameNumber, static_cast<float>(dt)))
                return;
            if (g_storageSaveAsked && g_saveLuaStorage)
                g_saveLuaStorage(); // asked during this frame; its Lua update is over
            timeManager.updateIsPaused();
            if (!timeManager.isPaused() && !movie)
            {
                timeManager.setSimulationTime(timeManager.getSimulationTime() + dt);
                timeManager.setRenderingSimulationTime(timeManager.getRenderingSimulationTime() + dt);
            }
            ctx.frameRateLimiter->limit();

        }
    };
    // Heap-allocated: emscripten_set_main_loop with simulate_infinite_loop unwinds this
    // stack frame, so the context must outlive go().
    auto* loop = new EmscriptenLoop{ this, &timeManager,
        new Misc::FrameRateLimiter(Misc::makeFrameRateLimiter(mEnvironment.getFrameRateLimit())),
        maxSimulationInterval };
    g_emTick = &EmscriptenLoop::tick;
    g_emArg = loop;
    // The mods' Lua storage, written when it changed since the last write (or the load).
    // OT3-521: single player only. /userdata/config is one directory per browser, shared by every
    // account that plays online in it and by single player; the online world's state lives on the
    // server, and online the storage holds only the player's own option sections, which the
    // Options window still saves when it closes, as before. An online boot (OPENMW_MP_URL, set by
    // index.html only for ?mp=) never writes it from this timer.
    if (std::getenv("OPENMW_MP_URL") == nullptr)
    {
        static OMW::Engine* engine = this;
        static unsigned long long saved = LuaUtil::LuaStorage::sChanges.load();
        g_saveLuaStorage = [] {
            g_storageSaveAsked = false;
            const unsigned long long now = LuaUtil::LuaStorage::sChanges.load();
            if (now == saved || !engine->mLuaManager)
                return;
            // A heavily modded game's storage can be several MB (map mods cache there): written only
            // while a menu is open or the page is hidden (the player away, or closing the tab),
            // never in play, where a frame would carry the write.
            const bool hidden = EM_ASM_INT({ return document.visibilityState === 'hidden' ? 1 : 0; }) != 0;
            MWBase::WindowManager* windows = MWBase::Environment::get().getWindowManager();
            if (!hidden && !(windows && windows->isGuiMode()))
                return;
            try
            {
                // The web config dir the engine loaded it from (OT3-769: the single player game's
                // own store offline), as omw_save_settings and the Options window's deferred save
                // use (settingswindow.cpp: the ConfigurationManager read outside a frame was seen
                // returning garbage).
                engine->mLuaManager->savePermanentStorage(OMW::webUserConfigDir());
                saved = now;
            }
            catch (const std::exception& e)
            {
                printf("Lua storage not saved: %s\n", e.what());
            }
        };
    }
    // Finding 2081: the bindings were written only when Options closes, so a page reloaded or closed with Options
    // still open lost them. Written here while it is open, but never while it waits for the key of an action.
    static OMW::Engine* bindingsOf = this;
    g_saveBindings = [] {
        MWBase::WindowManager* windows = MWBase::Environment::get().getWindowManager();
        if (windows && windows->isSettingsWindowVisible() && bindingsOf->mInputManager
            && !bindingsOf->mInputManager->isChoosingBinding())
            bindingsOf->mInputManager->saveBindings();
    };
    // SINGLE frame driver: the MessageChannel pump in index.html calls omw_pump_frame()
    // (-> this tick). The pump paces itself with requestAnimationFrame while the tab is
    // visible (vsync-aligned) and free-runs unthrottled when hidden. We deliberately do NOT
    // also register emscripten_set_main_loop — the dual-driver setup ticked the engine twice
    // per vsync (rAF loop + pump), wasting CPU and jittering pacing. go() simply returns;
    // main() exits; the runtime stays alive (EXIT_RUNTIME=0) and the engine object is leaked
    // in main() so the pump can keep ticking it.
    return;
#else
    // E3 (MP): FIXED simulation timestep, HEADLESS ONLY. The wall-clock dt makes physics
    // adaptively non-deterministic under load by design (calculateStepConfig abandons the
    // fixed step on overrun), so AI and movement resolution silently degrade when the host
    // is busy — the "some NPCs behave differently under load" class of bug, which on an
    // authoritative peer becomes everyone's bug at once. The peer is paced by its own
    // framerate limit (settings.cfg, 20 fps), so a fixed dt of 1/limit keeps game time
    // honest while making each tick simulate the same amount.
    //
    // MUST stay headless-only: a fixed dt in single-player makes game time run slow on a
    // struggling machine — the 200 ms hitch clamp exists precisely to prevent that. This
    // buys CONSISTENCY, not replay determinism (Misc::Rng stays process-global).
    //
    // CATCH-UP (backlog 115): a fixed 1/limit per tick made the peer's clock LOAD-DEPENDENT --
    // a tick that took 80 ms still advanced game time 50 ms, so under load the peer fell
    // behind wall-clock and every duration-based assert compared two clocks. The dt is now
    // the real elapsed time whenever a tick overran the budget, capped at 250 ms so a stall
    // (cell load, GC) does not teleport the simulation; a tick within budget keeps the fixed
    // step, so the common case is unchanged.
    static const bool headlessFixedDt = std::getenv("OPENMW_HEADLESS") != nullptr;
    const double fixedDt = 1.0 / std::max(1.0f, Settings::video().mFramerateLimit.get());
    constexpr double headlessMaxDt = 0.25;
    while (!mViewer->done() && !mStateManager->hasQuitRequest())
    {
        const double realDt = std::chrono::duration_cast<std::chrono::duration<double>>(
            frameRateLimiter.getLastFrameDuration()).count();
        const double dt = (headlessFixedDt
                              ? std::min(std::max(realDt, fixedDt), headlessMaxDt)
                              : std::min(realDt,
                                    std::chrono::duration_cast<std::chrono::duration<double>>(maxSimulationInterval).count()))
            * timeManager.getSimulationTimeScale();

        mViewer->advance(timeManager.getRenderingSimulationTime());

        const unsigned frameNumber = mViewer->getFrameStamp()->getFrameNumber();

        if (!frame(frameNumber, static_cast<float>(dt)))
        {
            std::this_thread::sleep_for(std::chrono::milliseconds(5));
            continue;
        }
        timeManager.updateIsPaused();
        if (!timeManager.isPaused())
        {
            timeManager.setSimulationTime(timeManager.getSimulationTime() + dt);
            timeManager.setRenderingSimulationTime(timeManager.getRenderingSimulationTime() + dt);
        }

        if (stats)
        {
            // The delay is required because rendering happens in parallel to the main thread and stats from there is
            // available with delay.
            constexpr unsigned statsReportDelay = 3;
            if (frameNumber >= statsReportDelay)
            {
                // Viewer frame number can be different from frameNumber because of loading screens which render new
                // frames inside a simulation frame.
                const unsigned currentFrameNumber = mViewer->getFrameStamp()->getFrameNumber();
                for (unsigned i = frameNumber; i <= currentFrameNumber; ++i)
                    reportStats(i - statsReportDelay, *mViewer, stats);
            }
        }

        frameRateLimiter.limit();
    }

    mLuaWorker->join();
#endif

    // Save user settings
    Settings::Manager::saveUser(mCfgMgr.getUserConfigPath() / "settings.cfg");
    Settings::ShaderManager::get().save();
    mLuaManager->savePermanentStorage(mCfgMgr.getUserConfigPath());
}

void OMW::Engine::setCompileAll(bool all)
{
    mCompileAll = all;
}

void OMW::Engine::setCompileAllDialogue(bool all)
{
    mCompileAllDialogue = all;
}

void OMW::Engine::setSoundUsage(bool soundUsage)
{
    mUseSound = soundUsage;
}

void OMW::Engine::setEncoding(const ToUTF8::FromType& encoding)
{
    mEncoding = encoding;
}

void OMW::Engine::setScriptConsoleMode(bool enabled)
{
    mScriptConsoleMode = enabled;
}

void OMW::Engine::setStartupScript(const std::filesystem::path& path)
{
    mStartupScript = path;
}

void OMW::Engine::setActivationDistanceOverride(int distance)
{
    mActivationDistanceOverride = distance;
}

void OMW::Engine::setWarningsMode(int mode)
{
    mWarningsMode = mode;
}

void OMW::Engine::enableFontExport(bool exportFonts)
{
    mExportFonts = exportFonts;
}

void OMW::Engine::setSaveGameFile(const std::filesystem::path& savegame)
{
    mSaveGameFile = savegame;
}

void OMW::Engine::setRandomSeed(unsigned int seed)
{
    mRandomSeed = seed;
}
