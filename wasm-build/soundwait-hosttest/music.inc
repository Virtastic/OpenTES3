    // OT3-1657. The playlist script asks isMusicPlaying every frame and starts another track whenever it says no.
    using MWSound::MusicType;
    const auto play = [](SoundManager& s, const char* f) { s.streamMusic(f, MusicType::Normal, 0.5f); };
    const auto pass = [](SoundManager& s, float seconds) {
        for (float t = 0.f; t < seconds; t += sFrame)
        {
            CHECK(s.isMusicPlaying());
            s.updateMusic(sFrame);
        }
    };
    {
        // The files are here: the old track fades out, then the new one starts, as ever.
        SoundManager s;
        play(s, "explore.mp3");
        CHECK(s.mStarted == List{ "explore.mp3" });
        play(s, "battle.mp3");
        CHECK(s.mMusic->mFile == "explore.mp3" && s.mMusic->mFadingOut);
        pass(s, 0.7f);
        CHECK(s.mMusic->mFile == "battle.mp3");
    }
    {
        // A fight begins and its track is on the network: what plays goes on, however long it takes, and fades when
        // the track is here. It has ended by then: the new one starts at once.
        SoundManager s;
        play(s, "explore.mp3");
        s.mPage["battle.mp3"] = 0;
        play(s, "battle.mp3");
        pass(s, 20.f);
        CHECK(s.mMusic && s.mMusic->mFile == "explore.mp3" && !s.mMusic->mFadingOut && s.mStarted.size() == 1);
        s.mPage.clear();
        pass(s, 0.1f);
        CHECK(s.mMusic->mFile == "explore.mp3" && s.mMusic->mFadingOut && s.mMusic->mFade < 0.5f);
        pass(s, 0.6f);
        CHECK((s.mStarted == List{ "explore.mp3", "battle.mp3" }) && s.mMusic->mFile == "battle.mp3");

        s.mPage["next.mp3"] = 0;
        play(s, "next.mp3");
        s.mMusic->mPlaying = false;
        pass(s, 1.f);
        CHECK(!s.mMusic && s.mStarted.size() == 2);
        s.mPage.clear();
        pass(s, 0.05f);
        CHECK(s.mMusic && s.mMusic->mFile == "next.mp3" && s.mFroze.empty());
    }
    {
        // The fight is over before its track came: the next one takes its place, the late one never plays. The other
        // way round too: over within the fade, with the track after it still to come.
        SoundManager s;
        play(s, "explore.mp3");
        s.mPage["battle.mp3"] = 0;
        play(s, "battle.mp3");
        pass(s, 0.2f);
        play(s, "explore2.mp3");
        s.mPage.clear();
        pass(s, 2.f);
        CHECK((s.mStarted == List{ "explore.mp3", "explore2.mp3" }));
        play(s, "battle.mp3");
        pass(s, 0.2f);
        s.mPage["explore3.mp3"] = 0;
        play(s, "explore3.mp3");
        pass(s, 2.f);
        CHECK(s.mStarted.size() == 2);
        s.mPage.clear();
        pass(s, 0.1f);
        CHECK(s.mStarted.back() == "explore3.mp3" && s.mStarted.size() == 3 && s.mFroze.empty());
    }
    {
        // stopMusic (a loaded game, no playlist left) forgets the one that waits.
        SoundManager s;
        s.mPage["battle.mp3"] = 0;
        play(s, "battle.mp3");
        s.stopMusic();
        CHECK(!s.isMusicPlaying());
        s.mPage.clear();
        s.updateMusic(sFrame);
        CHECK(s.mStarted.empty());
    }
    {
        // Here when the fade began, gone from memory when it ends: it waits then, the game does not.
        SoundManager s;
        play(s, "explore.mp3");
        play(s, "battle.mp3");
        s.mPage["battle.mp3"] = 0;
        pass(s, 1.f);
        CHECK(!s.mMusic && s.mFroze.empty());
        s.mPage.clear();
        pass(s, 0.05f);
        CHECK(s.mMusic && s.mMusic->mFile == "battle.mp3");
    }
    {
        // A track that cannot be fetched is skipped, never waited for, and what plays goes on; a script's music keeps
        // its rank while it waits, and gives it back.
        SoundManager s;
        play(s, "explore.mp3");
        s.mPage["script.mp3"] = 0;
        s.streamMusic("script.mp3", MusicType::MWScript, 0.5f);
        pass(s, 0.1f);
        play(s, "battle.mp3"); // "Can not interrupt scripted music by built-in playlists"
        s.mPage["script.mp3"] = 2;
        pass(s, 0.1f);
        CHECK(s.mMusic->mFile == "explore.mp3" && !s.mMusic->mFadingOut && s.mMusicType == MusicType::Normal);
        play(s, "battle.mp3");
        pass(s, 1.f);
        CHECK(s.mMusic->mFile == "battle.mp3" && s.mFroze.empty());
        s.mMusic->mPlaying = false;
        s.updateMusic(sFrame);
        play(s, "script.mp3");
        CHECK(!s.isMusicPlaying() && s.mFroze.empty()); // the playlist goes on to its next track
    }
