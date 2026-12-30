// OT3-3685: what an effect sound does while its file is still on its way (soundwait.test.ts, -DSFX).
{
    using MWSound::PlayMode;
    using MWSound::Type;
    const auto play = [](SoundManager& s, const MWWorld::ConstPtr& who, const char* id, PlayMode mode = PlayMode::Normal,
                          float volume = 1.f) { return s.playSound3D(who, id, volume, 1.f, Type::Sfx, mode, 0.f); };
    {
        // Here already: at once, and the page is asked once at most, not at every step.
        SoundManager s;
        Npc a("a");
        CHECK(play(s, a.in(), "step") != nullptr);
        for (int i = 0; i < 20; ++i)
            CHECK(play(s, a.in(), "step") != nullptr);
        CHECK(s.mPlayed.size() == 21 && s.mAsked == 1);
        CHECK(play(s, a.in(), "no such sound") == nullptr);
    }
    {
        // On its way: the game goes on, a script that asks reads "playing", and it is heard once when it is here.
        SoundManager s;
        Npc a("a");
        s.mPage["step"] = s.mPage["click"] = 0;
        CHECK(play(s, a.in(), "step") == nullptr);
        CHECK(play(s, a.in(), "step", PlayMode::Normal, 0.5f) == nullptr); // the last one asked for counts
        CHECK(s.playSound("click", 1.f, 1.f) == nullptr);
        CHECK(s.getSoundPlaying(a.in(), "step") && !s.getSoundPlaying({}, "step"));
        s.updateSounds(sFrame);
        CHECK(s.mPlayed.empty());
        s.mPage.clear();
        s.updateSounds(sFrame);
        CHECK(s.mPlayed.size() == 2 && s.mFroze.empty());
        CHECK(s.mPlayed[0].mRef == &a && s.mPlayed[0].mVolume == 0.5f && s.mPlayed[1].mId == "click");
        s.updateSounds(sFrame);
        CHECK(s.mPlayed.size() == 2 && s.getSoundPlaying(a.in(), "step"));
        s.stopSound3D(a.in(), "step");
        CHECK(!s.getSoundPlaying(a.in(), "step"));
    }
    {
        // A second later nobody knows what it belonged to. A loop starts whenever it comes. One the caller holds is opened at once.
        SoundManager s;
        Npc a("a"), fire("fire"), dock("dock");
        s.mPage["blow"] = s.mPage["burning"] = s.mPage["creak"] = s.mPage["rain"] = 0;
        play(s, a.in(), "blow");
        CHECK(play(s, fire.in(), "burning", PlayMode::LoopMayComeLate) == nullptr);
        CHECK(play(s, dock.in(), "creak", PlayMode::LoopRemoveAtDistance) == nullptr);
        CHECK(s.mFroze.empty());
        CHECK(s.playSound("rain", 1.f, 1.f, Type::Sfx, PlayMode::Loop) != nullptr);
        CHECK(s.mFroze == List{ "rain" });
        s.mPlayed.clear();
        for (int i = 0; i < 30; ++i) // 1.5 s
            s.updateSounds(sFrame);
        s.mPage.clear();
        s.updateSounds(sFrame);
        CHECK(s.mPlayed.size() == 2 && s.mPlayed[0].mId == "burning" && s.mPlayed[1].mId == "creak");
    }
    {
        // A script that asks for its loop in every frame does not put it off; a fetch that failed is no sound, and no wait.
        SoundManager s;
        Npc a("a");
        s.mPage["hum"] = 0;
        for (int i = 0; i < 1300; ++i) // over a minute
        {
            play(s, a.in(), "hum", PlayMode::LoopRemoveAtDistance);
            s.updateSounds(sFrame);
        }
        CHECK(s.mPlayed.empty() && s.mFroze.empty());
        s.mPage["hum"] = 2;
        s.updateSounds(sFrame);
        CHECK(!s.mPendingSounds.contains(&a, "hum"));
        CHECK(play(s, a.in(), "hum", PlayMode::LoopRemoveAtDistance) == nullptr && s.mFroze.empty());
        s.mPage.clear();
        CHECK(play(s, a.in(), "hum", PlayMode::LoopRemoveAtDistance) != nullptr); // the next time it is asked for
    }
    {
        // Stopped, faded out, its cell gone: not heard afterwards. Who walked into the next cell keeps it.
        SoundManager s;
        Npc a("a"), door("door"), b("b"), c("c");
        for (const char* id : { "s1", "s2", "s3", "s4", "s5" })
            s.mPage[id] = 0;
        play(s, a.in(), "s1", PlayMode::LoopRemoveAtDistance);
        play(s, a.in(), "s5", PlayMode::LoopRemoveAtDistance);
        play(s, door.in(), "s2");
        play(s, b.in(), "s3");
        play(s, c.in(), "s4");
        s.stopSound3D(a.in(), "s1");
        s.fadeOutSound3D(door.in(), "s2", 0.5f);
        s.updatePtr(c.in(), c.in(&sOther));
        CHECK(s.mPendingSounds.contains(&a, "s5"));
        s.stopSound(&sCell);
        s.mPage.clear();
        s.updateSounds(sFrame);
        CHECK(s.mPlayed.size() == 1 && s.mPlayed[0].mRef == &c);
    }
    {
        // The file came between two frames and the next step is heard at once: the waiting one not after it.
        SoundManager s;
        Npc a("a");
        s.mPage["step"] = 0;
        play(s, a.in(), "step");
        s.mPage.clear();
        CHECK(play(s, a.in(), "step") != nullptr);
        s.updateSounds(sFrame);
        CHECK(s.mPlayed.size() == 1);
    }
    {
        // Two bursts at two places are two sounds, and the same sound without a place is a third.
        SoundManager s;
        s.mPage["burst"] = 0;
        for (int i = 0; i < 2; ++i)
            CHECK(s.deferSound({}, "burst", { 1.f, 1.f, Type::Sfx, PlayMode::Normal, 0.f, osg::Vec3f{} }));
        s.playSound("burst", 1.f, 1.f);
        s.mPage.clear();
        s.playSound("burst", 1.f, 1.f); // overtakes the one without a place only
        s.updateSounds(sFrame);
        CHECK(s.mPlayed.size() == 3 && !s.mPlayed[0].mAt && s.mPlayed[1].mAt && s.mPlayed[2].mAt);
    }
}
