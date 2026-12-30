// Added by Virtastic (https://virtastic.app) for OpenTES3, 2026.
// See WASM_ADAPTATIONS.md at the repository root for details.
#include "netmanager.hpp"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstring>
#include <utility>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

#include <components/debug/debuglog.hpp>

#include "../mwlua/luaevents.hpp"
#include "inbounddecode.hpp"
#include "stride.hpp"

namespace MWMP
{
    namespace
    {
        // Finding 734: is a movie up (WindowManager::playVideo, the browser's cooperative playback)?
        bool movieUp()
        {
#ifdef __EMSCRIPTEN__
            return EM_ASM_INT({ return Module.__omwVideo === 1 ? 1 : 0; }) != 0;
#else
            return false;
#endif
        }

        template <typename T>
        T readLE(const uint8_t* p)
        {
            T v = 0;
            for (size_t i = 0; i < sizeof(T); ++i)
                v |= static_cast<T>(p[i]) << (8 * i);
            return v;
        }

        template <typename T>
        void appendLE(std::string& out, T v)
        {
            for (size_t i = 0; i < sizeof(T); ++i)
                out.push_back(static_cast<char>((v >> (8 * i)) & 0xff));
        }

        void appendF32(std::string& out, float v)
        {
            uint32_t bits;
            std::memcpy(&bits, &v, sizeof(bits));
            appendLE<uint32_t>(out, bits);
        }

        constexpr double sPi = 3.14159265358979323846;

        constexpr uint16_t sTypeEvent = 0x0002; // PROTOCOL.md binary type registry
        constexpr uint16_t sTypePlayerMove = 0x0100;
        constexpr uint16_t sTypePlayerMoveBatch = 0x0101;
        constexpr uint16_t sTypeActorMoveBatch = 0x0200;
        constexpr uint16_t sTypePlayerInput = 0x0102; // Phase 3: C->S intent; S->peer with u16 id prefix
        constexpr uint16_t sTypePlayerStateBatch = 0x0103; // Phase 3: S->C authoritative self pose
        constexpr uint16_t sTypeAvatarMoveBatch = 0x0105; // Phase 3: peer->S authoritative avatar poses
        constexpr size_t sMovePayload = 20; // f32 x,y,z + u16 yaw + u8 pitch,flags,animVel,counter
        constexpr size_t sInputPayload = 12; // u32 seq + i8 move,side + u16 yaw + u8 pitch,flags + u16 rsvd

        // Pose bytes 17-19 (PROTOCOL.md): u8 counter whose bit0 says bytes 18-19 carry a u16 SAMPLE
        // TIME (the sender's ms clock mod 65536). Unstamped = all three zero, which is what every
        // build before this wrote and what every decoder before this ignores.
        constexpr uint8_t sPoseStamped = 0x01;

        // Append the shared 20-byte pose payload (PlayerMove/ActorMoveBatch identical layout).
        // stamp < 0: no sample time. stride < 0: none (OT3-3165, stride.hpp; it takes the place of animVel).
        void appendPose(std::string& frame, float x, float y, float z, float yaw, float pitch,
            uint8_t flags, float animVel, int32_t stamp = -1, float stride = -1.f)
        {
            double yawNorm = std::fmod(static_cast<double>(yaw), 2.0 * sPi);
            if (yawNorm < 0)
                yawNorm += 2.0 * sPi;
            const uint16_t yawQ = static_cast<uint16_t>(std::lround(yawNorm / (2.0 * sPi) * 65536.0) & 0xffff);
            const double pitchC = std::clamp(static_cast<double>(pitch), -sPi / 2.0, sPi / 2.0);
            const uint8_t pitchQ = static_cast<uint8_t>(std::lround((pitchC + sPi / 2.0) / sPi * 255.0));
            const bool strides = stamp >= 0 && stride >= 0.f;
            const uint8_t velQ
                = strides ? strideByte(stride) : static_cast<uint8_t>(std::clamp(std::lround(animVel * 127.5), 0L, 255L));
            appendF32(frame, x);
            appendF32(frame, y);
            appendF32(frame, z);
            appendLE<uint16_t>(frame, yawQ);
            frame.push_back(static_cast<char>(pitchQ));
            frame.push_back(static_cast<char>(flags));
            frame.push_back(static_cast<char>(velQ));
            if (stamp < 0)
            {
                frame.push_back('\0'); // counter: no sample time
                frame.push_back('\0'); // bytes 18-19 zero (payload is exactly 20)
                frame.push_back('\0');
                return;
            }
            frame.push_back(static_cast<char>(sPoseStamped | (strides ? strideCounter(stride) : 0)));
            appendLE<uint16_t>(frame, static_cast<uint16_t>(stamp & 0xffff));
        }

        // OT3-764: the same clock (and unit base) as core.getRealTime() * 1000.
        double steadyNowMs()
        {
            return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now().time_since_epoch())
                .count();
        }

        // A session JSON frame that is a SessionPong (a short object, "t" first or not).
        bool isSessionPong(const uint8_t* data, size_t size)
        {
            static constexpr std::string_view sTag = "\"SessionPong\"";
            if (size > 512)
                return false;
            const std::string_view text(reinterpret_cast<const char*>(data), size);
            return text.find(sTag) != std::string_view::npos;
        }

        // The sample time for a pose built this frame: a monotonic ms clock, mod 65536 on the wire.
        int32_t poseStampNow()
        {
            const auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(
                std::chrono::steady_clock::now().time_since_epoch())
                                .count();
            return static_cast<int32_t>(ms & 0xffff);
        }
    }

    NetManager& NetManager::instance()
    {
        static NetManager manager;
        return manager;
    }

    bool NetManager::connect(const std::string& url)
    {
        // A server-initiated close leaves the dead handle behind (deleting it inside the WS
        // close callback is unsafe); reap it here so Lua can reconnect (register->login flow).
        if (mSocket.isConnected() && !mSocket.isOpen() && mSocketDead)
            mSocket.close(1000, "reconnect");
        if (mSocket.isConnected())
            return false;
        mSocketDead = false;
        mSocket.setCallbacks({
            [this] { mOpenPending = true; },
            [this](const uint8_t* data, size_t size, bool isText) { onMessage(data, size, isText); },
            [this] {
                const bool fresh = !mSocketDead;
                onClose(0, "websocket error");
                mCloseFromError = fresh; // the close callback that follows carries the real code
            },
            [this](uint16_t code, std::string reason, bool) { onClose(code, std::move(reason)); },
        });
        // PROTOCOL.md names the subprotocol "omw-mp/2", but '/' is not a valid RFC 6455
        // subprotocol token and browsers refuse to construct the WebSocket. The server
        // accepts "omw-mp.2" as the canonical wire form (SUBPROTOCOL in server/src).
        if (!mSocket.open(url, "omw-mp.2"))
            return false;
        mState = State::Connecting;
        mSeq = 0;
        // The server's broadcast counter restarts with the world process; a stale-drop
        // watermark carried across a reconnect refused every pose as old for hours.
        mLastMoveSeqIn = 0;
        mPongArrivals.clear(); // OT3-764: an old socket's pongs time nothing on this one
        mCloseCode = 0;
        mCloseReason.clear();
        mCloseFromError = false;
        return true;
    }

    void NetManager::disconnect()
    {
        // OUR OWN HANG-UP STILL REPORTS A CLOSE. The browser socket is deleted inside
        // WebSocket::close and its onclose never fires, so Lua never heard about a disconnect
        // it asked for itself: the receive watchdog (net.lua, 'nothing received for N s --
        // hanging up to reconnect') hung up every frame for the rest of the session and never
        // redialled (s170 fresh60: 116..120 s, one line per frame), and a world switch's
        // closingForSwitch flag was never consumed, so it swallowed the next real drop. Report
        // the close here, once; a native transport's later callback is ignored (onClose).
        const bool reportClose = mSocket.isConnected() && !mSocketDead;
        if (mSocket.isConnected())
            mSocket.close(1000, "client disconnect");
        mState = State::Offline;
        mOutbound.clear();
        if (reportClose)
            onClose(1000, "client disconnect");
    }

    void NetManager::setSessionState(std::string_view name)
    {
        if (name == "Offline")
            mState = State::Offline;
        else if (name == "Connecting")
            mState = State::Connecting;
        else if (name == "HelloSent")
            mState = State::HelloSent;
        else if (name == "Authing")
            mState = State::Authing;
        else if (name == "Joined")
            mState = State::Joined;
        else if (name == "Failed")
            mState = State::Failed;
        else
            Log(Debug::Warning) << "[mp] unknown session state '" << name << "'";
    }

    std::string_view NetManager::stateName() const
    {
        switch (mState)
        {
            case State::Offline:
                return "Offline";
            case State::Connecting:
                return "Connecting";
            case State::HelloSent:
                return "HelloSent";
            case State::Authing:
                return "Authing";
            case State::Joined:
                return "Joined";
            case State::Failed:
                return "Failed";
        }
        return "Offline";
    }

    bool NetManager::sendEvent(std::string_view name, const std::string& lserBody)
    {
        if (!mSocket.isConnected())
            return false;
        if (name.empty() || name.size() > 255)
        {
            Log(Debug::Error) << "[mp] bad event name length " << name.size();
            return false;
        }
        std::string frame;
        frame.reserve(6 + 1 + name.size() + lserBody.size());
        appendLE<uint16_t>(frame, sTypeEvent);
        appendLE<uint32_t>(frame, ++mSeq);
        frame.push_back(static_cast<char>(name.size()));
        frame.append(name);
        frame.append(lserBody);
        mOutbound.push_back({ false, std::move(frame) });
        return true;
    }

    bool NetManager::sendMove(float x, float y, float z, float yaw, float pitch, uint8_t flags, float animVel)
    {
        if (!mSocket.isConnected())
            return false;
        std::string frame;
        frame.reserve(6 + sMovePayload);
        appendLE<uint16_t>(frame, sTypePlayerMove);
        appendLE<uint32_t>(frame, ++mSeq);
        appendPose(frame, x, y, z, yaw, pitch, flags, animVel);
        mOutbound.push_back({ false, std::move(frame) });
        return true;
    }

    bool NetManager::sendInput(
        uint32_t seq, float move, float side, float yaw, float pitch, uint8_t flags, uint16_t simMs)
    {
        if (!mSocket.isConnected())
            return false;
        double yawNorm = std::fmod(static_cast<double>(yaw), 2.0 * sPi);
        if (yawNorm < 0)
            yawNorm += 2.0 * sPi;
        const uint16_t yawQ = static_cast<uint16_t>(std::lround(yawNorm / (2.0 * sPi) * 65536.0) & 0xffff);
        const double pitchC = std::clamp(static_cast<double>(pitch), -sPi / 2.0, sPi / 2.0);
        const uint8_t pitchQ = static_cast<uint8_t>(std::lround((pitchC + sPi / 2.0) / sPi * 255.0));
        const auto axisQ = [](float v) {
            return static_cast<int8_t>(std::clamp(std::lround(v * 127.f), -127L, 127L));
        };
        std::string frame;
        frame.reserve(6 + sInputPayload);
        appendLE<uint16_t>(frame, sTypePlayerInput);
        appendLE<uint32_t>(frame, ++mSeq);
        appendLE<uint32_t>(frame, seq);
        frame.push_back(static_cast<char>(axisQ(move)));
        frame.push_back(static_cast<char>(axisQ(side)));
        appendLE<uint16_t>(frame, yawQ);
        frame.push_back(static_cast<char>(pitchQ));
        frame.push_back(static_cast<char>(flags));
        // Bytes 10-11: the ms this input's owner actually SIMULATED since the previous one (0 = an
        // older client: the peer holds the input by wall clock as before). avatar.lua moves the
        // avatar for exactly this long, so a hitch costs the same movement on both sides.
        appendLE<uint16_t>(frame, simMs);
        mOutbound.push_back({ false, std::move(frame) });
        return true;
    }

    bool NetManager::sendAvatarMoveBatch(const std::vector<AvatarMoveEntry>& entries)
    {
        // 0x0105: [u8 count] + count x (u16 id + u32 lastInputSeq + 20-byte pose).
        if (!mSocket.isConnected() || entries.empty())
            return false;
        std::string frame;
        frame.reserve(6 + 1 + entries.size() * (6 + sMovePayload));
        appendLE<uint16_t>(frame, sTypeAvatarMoveBatch);
        appendLE<uint32_t>(frame, ++mSeq);
        frame.push_back(static_cast<char>(std::min<size_t>(entries.size(), 255)));
        size_t n = 0;
        for (const AvatarMoveEntry& e : entries)
        {
            if (n++ >= 255)
                break;
            appendLE<uint16_t>(frame, e.mId);
            appendLE<uint32_t>(frame, e.mLastInputSeq);
            appendPose(frame, e.mX, e.mY, e.mZ, e.mYaw, e.mPitch, e.mFlags, e.mAnimVel);
        }
        mOutbound.push_back({ false, std::move(frame) });
        return true;
    }

    bool NetManager::sendActorMoveBatch(uint32_t epoch, const std::vector<ActorMoveEntry>& entries)
    {
        // PROTOCOL.md 0x0200: [u32 epoch][u8 count] + count x (8-byte ref + 20-byte pose).
        // The server infers the cell from the holder and validates epoch/holder, so no
        // cellKey travels. Empty batches are skipped (nothing to relay).
        if (!mSocket.isConnected() || entries.empty())
            return false;
        std::string frame;
        frame.reserve(6 + 5 + entries.size() * (8 + sMovePayload));
        appendLE<uint16_t>(frame, sTypeActorMoveBatch);
        appendLE<uint32_t>(frame, ++mSeq);
        appendLE<uint32_t>(frame, epoch);
        frame.push_back(static_cast<char>(std::min<size_t>(entries.size(), 255)));
        // Every entry was sampled this frame (actors.lua broadcastCell builds and sends in one
        // pass), so one stamp serves the batch. Receivers interpolate on it (interp.lua).
        const int32_t stamp = poseStampNow();
        size_t n = 0;
        for (const ActorMoveEntry& e : entries)
        {
            if (n++ >= 255)
                break; // u8 count cap; actors.lua broadcastCell chunks a bigger cell into several batches (#271)
            appendLE<uint32_t>(frame, e.mIndex);
            appendLE<int32_t>(frame, e.mContentFile);
            appendPose(frame, e.mX, e.mY, e.mZ, e.mYaw, e.mPitch, e.mFlags, e.mAnimVel, stamp, e.mStride);
        }
        mOutbound.push_back({ false, std::move(frame) });
        return true;
    }

    bool NetManager::sendJson(const std::string& json)
    {
        if (!mSocket.isConnected())
            return false;
        mOutbound.push_back({ true, json });
        // Session tier is rare and deadline-sensitive (the server drops us if Hello takes
        // >10 s): flush NOW instead of waiting for the frame pump — world-loading stalls
        // (tens of seconds on a cold boot) must not eat the Hello window. Drains the whole
        // queue, so cross-tier ordering is preserved.
        flushOutbound();
        return true;
    }

    void NetManager::onMessage(const uint8_t* data, size_t size, bool isText)
    {
        if (isText && isSessionPong(data, size))
        {
            // OT3-764: stamp the round trip's end here, not on the Lua frame that handles it.
            const double now = steadyNowMs();
            if (mPongArrivals.size() >= 8)
                mPongArrivals.pop_front();
            mPongArrivals.push_back({ now, mLastPumpMs > 0 ? std::max(0.0, now - mLastPumpMs) : 0.0 });
        }
        if (mInboundBytes + size > sInboundCap)
        {
            // Over the cap (a throttled background tab that stopped pumping): shed only the
            // lossy tiers, which the next frame corrects. Events and session JSON are state
            // and are queued regardless -- dropping one would need a resync the client
            // cannot know to ask for.
            const uint16_t type = (!isText && size >= 6) ? readLE<uint16_t>(data) : 0;
            if (type == sTypePlayerMoveBatch || type == sTypeActorMoveBatch || type == sTypePlayerStateBatch)
            {
                ++mStats.mDroppedInbound;
                return;
            }
        }
        mInbound.push_back({ isText, std::string(reinterpret_cast<const char*>(data), size) });
        mInboundBytes += size;
        mStats.mBytesIn += size;
        ++mStats.mMsgsIn;
    }

    void NetManager::onClose(uint16_t code, std::string reason)
    {
        // ONE CLOSE PER SOCKET: an error callback is followed by the close callback, and a
        // self-initiated disconnect reports itself before any transport callback (above).
        if (mSocketDead)
        {
            // OT3-1063 finding 032: the error callback reported this socket's close as code 0;
            // the close callback right behind it (same task in the browser, same poll natively,
            // so before Lua reads it) knows the code. Only the code and reason change: the close
            // was already reported once.
            if (mCloseFromError)
            {
                mCloseFromError = false;
                mCloseCode = code;
                mCloseReason = std::move(reason);
            }
            return;
        }
        mSocketDead = true;
        mClosePending = true;
        mCloseCode = code;
        mCloseReason = std::move(reason);
        if (mState != State::Failed)
            mState = State::Offline;
        mOutbound.clear();
    }

    void NetManager::pumpInboundToLua(MWLua::LuaEvents& events)
    {
        // Native transport (H2): drain the reader thread's event queue and fire the
        // socket callbacks HERE, on the main thread, before this frame's inbound pump —
        // reproducing the emscripten contract that callbacks never interleave with a
        // frame. No-op in the browser.
        mSocket.poll();
        mLastPumpMs = steadyNowMs(); // OT3-764: a callback after this waited at most (now - this)

        if (mOpenPending)
        {
            mOpenPending = false;
            events.addGlobalEvent({ "MP_TransportOpen", {} });
        }
#ifdef __EMSCRIPTEN__
        // Finding 1518. An ordinary frame has a handful of messages; this many came in while the page stood still.
        if (mInbound.size() > sBacklog)
        {
            PoseBacklog backlog;
            for (auto it = mInbound.rbegin(); it != mInbound.rend(); ++it)
                mStats.mOldPoses += backlog.trim(it->mIsText, it->mData);
            mInboundBytes = 0; // drained below, all of it
        }
#endif
        while (!mInbound.empty())
        {
            Inbound msg = std::move(mInbound.front());
            mInbound.pop_front();
            mInboundBytes -= std::min(mInboundBytes, msg.mData.size());
            // OT3-745: the decode lives in inbounddecode.cpp (no engine dependencies, fuzzed by
            // apps/mwmp_fuzz); this loop only queues what it returns.
            InboundEvent ev;
            switch (decodeInbound(msg.mIsText, msg.mData, mLastMoveSeqIn, ev))
            {
                case InboundResult::Event:
                    events.addGlobalEvent({ std::move(ev.mName), std::move(ev.mBody) });
                    break;
                case InboundResult::Malformed:
                    ++mStats.mMalformed;
                    break;
                case InboundResult::Stale:
                    break;
            }
        }
        if (mClosePending)
        {
            mClosePending = false;
            events.addGlobalEvent({ "MP_TransportClose", {} });
        }
    }

    bool NetManager::takePongArrival(double& arrivalMs, double& waitMs)
    {
        if (mPongArrivals.empty())
            return false;
        arrivalMs = mPongArrivals.front().mArrivalMs;
        waitMs = mPongArrivals.front().mWaitMs;
        mPongArrivals.pop_front();
        return true;
    }

    void NetManager::movieStarted(std::string_view name)
    {
        if (!mSocket.isOpen() || !movieUp())
            return;
        std::string json = "{\"t\":\"MovieStart\",\"video\":\"";
        for (const char c : name.substr(0, 64)) // a file name: nothing in it needs escaping, and nothing else goes out
            if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '.' || c == '-')
                json += c;
        json += "\"}";
        if (mSocket.sendText(json))
        {
            mStats.mBytesOut += json.size();
            ++mStats.mMsgsOut;
        }
    }

    void NetManager::flushOutbound()
    {
        if (!mSocket.isOpen())
            return; // keep frames queued until the socket opens (or clear on close)
        // Finding 734: NOTHING OF THE FRAME THAT STARTED A MOVIE LEAVES BEFORE THE MOVIE IS OVER. A script
        // plays it and does the rest in the same frame: the journal, the item, "I have done this". No Lua runs
        // while it plays, and the stage goes out a frame after it is set, so a tab closed during the movie had
        // told the server the script was done and not the stage it had set. Now it told nothing: the
        // character is back before it and the scene plays again.
        if (!mOutbound.empty() && movieUp())
            return;
        while (!mOutbound.empty())
        {
            Outbound& frame = mOutbound.front();
            bool ok = frame.mIsText ? mSocket.sendText(frame.mData)
                                    : mSocket.sendBinary(frame.mData.data(), frame.mData.size());
            if (ok)
            {
                mStats.mBytesOut += frame.mData.size();
                ++mStats.mMsgsOut;
            }
            mOutbound.pop_front();
        }
    }
}
