/**
 * @license
 * Copyright 2013 The Emscripten Authors
 * SPDX-License-Identifier: MIT
 *
 * OT3-1502 (AU1): the Web Audio listener update walks only the playing sources, once a frame.
 * Linked with --js-library by wasm-build/link-openmw.sh; patches emscripten 6.0.1's $AL
 * (src/lib/libopenal.js) at startup and replaces the no-op alcProcessContext.
 *
 * Stock: every listener setter (alListenerfv POSITION, VELOCITY, ORIENTATION; alSpeedOfSound;
 * alDopplerFactor) ends AL.updateListenerSpace with `for (i in ctx.sources)
 * AL.updateSourceSpace(...)`, so OpenALOutput::updateListener's three calls a frame walk all 256
 * sources three times, moving the PannerNodes of silent sources too: 0.4-0.9 ms a frame in the
 * Dec 1 profiles (perf-webaudio-listener-fanout.md).
 *
 * Here:
 *  - AL.updateListenerSpace sets the listener's own AudioParams (the stock function, run against
 *    a context view with no sources) and marks the context dirty.
 *  - alcProcessContext, which OpenALOutput::finishUpdate calls once per SoundManager::update after
 *    the listener calls, walks the context's playing sources once when it is dirty.
 *  - AL.setSourceState keeps ctx.omwPlaying (a Set) equal to the sources whose state is
 *    AL_PLAYING (4114). On a transition to playing it first runs AL.updateSourceSpace, so a source
 *    that was idle while the listener moved is placed (and its Doppler shift computed) against the
 *    current listener before its audio is scheduled. Every stock state change, including the
 *    stop at the end of a buffer queue (updateSourceTime) and alDeleteSources, goes through
 *    AL.setSourceState.
 * A stopped or paused source's panner is not moved while it is silent; nothing can be heard from
 * it until it plays, and then it is placed first. Playing sources, looping ambients included, end
 * every frame in the same state as stock.
 *
 * Runtime switch (read once from location.search): ?alglue=0 is stock behaviour (full walk in
 * every listener setter, alcProcessContext a no-op). Build-time rollback: OMW_AL_GLUE=0 in
 * link-openmw.sh leaves this file out. Pinned to emscripten 6.0.1's AL member names; if one is
 * missing at startup the patch is skipped and `[audio] AL glue not applied` is logged, and
 * link-openmw.sh fails the link if the patch marker is absent from openmw.js.
 */

addToLibrary({
  $omwAlGlue__deps: ['$AL'],
  $omwAlGlue__postset: 'omwAlGlue.install();',
  $omwAlGlue: {
    on: false,
    view: { audioCtx: null, listener: null, sources: {} },
    install() {
      var q = (typeof location != 'undefined' && location.search) || '';
      var m = /[?&]alglue=([^&]*)/.exec(q);
      if (m && m[1] == '0') return;
      if (typeof AL.updateListenerSpace != 'function' || typeof AL.setSourceState != 'function' ||
          typeof AL.updateSourceSpace != 'function') {
        err('[audio] AL glue not applied');
        return;
      }
      var stockListenerSpace = AL.updateListenerSpace;
      var stockSetSourceState = AL.setSourceState;
      AL.omwStockUpdateListenerSpace = stockListenerSpace;
      AL.updateListenerSpace = (ctx) => {
        // The listener half of the stock function: run it on a view of the context with no sources.
        var v = omwAlGlue.view;
        v.audioCtx = ctx.audioCtx;
        v.listener = ctx.listener;
        stockListenerSpace(v);
        ctx.omwDirty = true;
      };
      AL.setSourceState = (src, state) => {
        if (state === 4114 /*AL_PLAYING*/) AL.updateSourceSpace(src);
        stockSetSourceState(src, state);
        var ctx = src.context;
        var playing = ctx.omwPlaying || (ctx.omwPlaying = new Set());
        if (src.state === 4114) playing.add(src); else playing.delete(src);
      };
      omwAlGlue.on = true;
    },
  },

  alcProcessContext__deps: ['$omwAlGlue'],
  alcProcessContext__proxy: 'sync',
  alcProcessContext__sig: 'vp',
  alcProcessContext: (contextId) => {
    if (!omwAlGlue.on) return;
    var ctx = AL.contexts[contextId];
    if (!ctx || !ctx.omwDirty) return;
    ctx.omwDirty = false;
    // A source can stop inside the walk (updateSourceRate -> scheduleSourceAudio ->
    // updateSourceTime -> setSourceState(STOPPED)); deleting from a Set during for-of is safe.
    if (ctx.omwPlaying) for (var src of ctx.omwPlaying) AL.updateSourceSpace(src);
  },
});
