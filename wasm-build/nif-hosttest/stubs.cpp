// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-964: host-test stubs for wasm-build/nif-hosttest/run.sh. The record virtuals live in
// node.cpp/data.cpp/property.cpp with the NIF reader; the mesh-fix tests never read a file, so
// these only provide the vtables (each throws if a test ever reaches one). OT3-1015 adds the ones
// the cleanup pass and its test need (cleanup.cpp casts to controllers, effects and particles).
#include <components/nif/base.hpp>
#include <components/nif/controller.hpp>
#include <components/nif/data.hpp>
#include <components/nif/effect.hpp>
#include <components/nif/node.hpp>
#include <components/nif/property.hpp>
#include <components/nif/texture.hpp>
#include <stdexcept>
namespace Nif
{
    void NiObjectNET::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiObjectNET::post(Reader&) { throw std::logic_error("stub"); }
    void NiAVObject::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiAVObject::post(Reader&) { throw std::logic_error("stub"); }
    void NiNode::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiNode::post(Reader&) { throw std::logic_error("stub"); }
    void NiGeometry::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiGeometry::post(Reader&) { throw std::logic_error("stub"); }
    std::unique_ptr<btCollisionShape> NiTriShape::getCollisionShape() const { throw std::logic_error("stub"); }
    std::unique_ptr<btCollisionShape> NiTriStrips::getCollisionShape() const { throw std::logic_error("stub"); } // OT3-1131
    void NiGeometryData::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiTriBasedGeomData::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiTriShapeData::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiAlphaProperty::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiMaterialProperty::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiSwitchNode::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiDynamicEffect::read(NIFStream*) { throw std::logic_error("stub"); }
    std::unique_ptr<btCollisionShape> NiParticles::getCollisionShape() const { throw std::logic_error("stub"); }
    void NiTimeController::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiTimeController::post(Reader&) { throw std::logic_error("stub"); }
    void NiInterpController::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiSingleInterpController::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiSingleInterpController::post(Reader&) { throw std::logic_error("stub"); }
    void NiKeyframeController::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiKeyframeController::post(Reader&) { throw std::logic_error("stub"); }
    void NiSkinInstance::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiSkinInstance::post(Reader&) { throw std::logic_error("stub"); }
    // OT3-1075: the texture remap test builds NiSourceTexture records.
    void NiSourceTexture::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiSourceTexture::post(Reader&) { throw std::logic_error("stub"); }
    // OT3-1131: the node-collapse test hangs texturing and z-buffer properties on nodes.
    void NiTexturingProperty::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiTexturingProperty::post(Reader&) { throw std::logic_error("stub"); }
    void NiZBufferProperty::read(NIFStream*) { throw std::logic_error("stub"); }
}
