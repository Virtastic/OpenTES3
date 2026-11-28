// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-964: host-test stubs for wasm-build/nif-hosttest/run.sh. The record virtuals live in
// node.cpp/data.cpp/property.cpp with the NIF reader; the mesh-fix tests never read a file, so
// these only provide the vtables (each throws if a test ever reaches one).
#include <components/nif/data.hpp>
#include <components/nif/node.hpp>
#include <components/nif/property.hpp>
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
    void NiGeometryData::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiTriBasedGeomData::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiTriShapeData::read(NIFStream*) { throw std::logic_error("stub"); }
    void NiAlphaProperty::read(NIFStream*) { throw std::logic_error("stub"); }
}
