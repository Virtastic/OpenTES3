// OT3-3685: inside the test's SoundManager: the sound effects, with a pool and an output of the least kind.
struct Pool
{
    SoundManager* mManager;
    std::map<std::string, SoundBuffer> mBuffers;
    SoundBuffer* load(const std::string& id)
    {
        if (id == "no such sound")
            return nullptr;
        SoundBuffer& b = mBuffers[id];
        b.mId = id;
        if (!b.mLoaded && mManager->pageHas(VFS::Path::Normalized(id)) != 1)
            mManager->mFroze.push_back(id);
        b.mLoaded = true;
        return &b;
    }
    SoundBuffer* lookup(const std::string& id) const
    {
        const auto it = mBuffers.find(id);
        return it == mBuffers.end() || !it->second.mLoaded ? nullptr : const_cast<SoundBuffer*>(&it->second);
    }
};
Pool mSoundBuffers{ this, {} };
struct Played
{
    const MWWorld::LiveCellRefBase* mRef;
    std::string mId;
    float mVolume;
    bool mAt; // a place, not a thing
};
std::vector<Played> mPlayed;
int mAsked = 0; // questions to the page
int pageHasEffect(const std::string& id)
{
    if (mSoundBuffers.lookup(id) || id == "no such sound")
        return 1;
    ++mAsked;
    return pageHas(VFS::Path::Normalized(id));
}
bool remove3DSoundAtDistance(PlayMode, const MWWorld::ConstPtr&) const { return false; }
Stream* start(const MWWorld::ConstPtr& ptr, SoundBuffer* sfx, float volume)
{
    mPlayed.push_back({ ptr.mRef, sfx->mId, volume, false });
    const StreamPtr s = std::make_shared<Stream>(Stream{ sfx->mId });
    Listed& list = mActiveSounds[ptr.mRef];
    list.mCell = ptr.mCell;
    list.mList.emplace_back(s, sfx);
    return s.get();
}
Stream* playSound(SoundBuffer* sfx, float volume, float, Type, PlayMode, float) { return start({}, sfx, volume); }
Stream* playSound3D(const MWWorld::ConstPtr& ptr, SoundBuffer* sfx, float volume, float, Type, PlayMode, float)
{
    return start(ptr, sfx, volume);
}
Stream* playSound(const std::string& soundId, float volume, float pitch, Type type = Type::Sfx,
    PlayMode mode = PlayMode::Normal, float offset = 0);
Stream* playSound3D(const MWWorld::ConstPtr& ptr, const std::string& soundId, float volume, float pitch,
    Type type = Type::Sfx, PlayMode mode = PlayMode::Normal, float offset = 0);
Stream* playSound3D(const osg::Vec3f&, const std::string& soundId, float volume, float, Type, PlayMode, float)
{
    mPlayed.push_back({ nullptr, soundId, volume, true });
    return nullptr;
}
bool deferSound(const MWWorld::ConstPtr& ptr, const std::string& soundId, const SoundAsk& ask);
void stopSound(SoundBuffer* sfx, const MWWorld::ConstPtr& ptr);
bool getSoundPlaying(const MWWorld::ConstPtr& ptr, const std::string& soundId) const;
void stopSound3D(const MWWorld::ConstPtr& ptr, const std::string& soundId);
void fadeOutSound3D(const MWWorld::ConstPtr& ptr, const std::string& soundId, float duration);
