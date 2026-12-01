// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1029 osg-bench: the type_info objects the bridge names for its OpenMW-only paths
// (dynamic_cast and typeid in Recorder::record, postProcessorOf). The bench links none of OpenMW, so
// none of its objects has these types: a type_info of the same mangled name (a class with a key
// function, nothing else) makes every such cast fail and every such typeid differ, as they do for
// the bench's plain osg::Geometry drawables in the engine. Their code is never reached.
namespace MWRender
{
    struct PostProcessor { virtual ~PostProcessor(); };
    PostProcessor::~PostProcessor() = default;
    struct RipplesSurface { virtual ~RipplesSurface(); };
    RipplesSurface::~RipplesSurface() = default;
    struct PingPongCanvas { virtual ~PingPongCanvas(); };
    PingPongCanvas::~PingPongCanvas() = default;
}
namespace Terrain
{
    struct TerrainDrawable { virtual ~TerrainDrawable(); };
    TerrainDrawable::~TerrainDrawable() = default;
    struct CompositeMapRenderer { virtual ~CompositeMapRenderer(); };
    CompositeMapRenderer::~CompositeMapRenderer() = default;
}
namespace NifOsg
{
    struct ParticleSystem { virtual ~ParticleSystem(); };
    ParticleSystem::~ParticleSystem() = default;
}
