// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 1511: what one effect placed by an EMPTY bounding box does to the shadow view, with OSG's own boxes, spheres
// and matrices. The arithmetic of puppet.lua othersBloodPos, osg::Group::computeBound and the part of
// MWShadowTechnique::computeShadowCameraSettings that starts at the scene's edge. server/test/farthing1511.test.ts.
#include <osg/BoundingBox>
#include <osg/BoundingSphere>
#include <osg/Matrixd>

#include <components/misc/notanumber.hpp>

#include <cmath>
#include <cstdio>

int main()
{
    const osg::BoundingBox none; // what a hidden body's walk finds
    const float half = (none._max - none.center()).z();
    const float blood = none.center().z() + half * 0.4f;
    std::printf("blood %.0f usable=%d\n", blood, Misc::usable(blood));
    for (const float z : { 100.f, blood })
    {
        const osg::BoundingSphere world(osg::Vec3f(-12288, -69632, 0), 60000.f), effect(osg::Vec3f(0, 0, z), 40.f);
        osg::BoundingBox box;
        box.expandBy(world);
        box.expandBy(effect);
        osg::BoundingSphere scene(box.center(), 0.f);
        scene.expandRadiusBy(world);
        scene.expandRadiusBy(effect);

        osg::Vec3d light(0.5, 0.26, -0.8);
        light.normalize();
        osg::Vec3d side = light ^ osg::Vec3d(0, 0, 1);
        side.normalize();
        const osg::Vec3d centre(-12000, -69000, 200);
        const double middle = (osg::Vec3d(scene.center()) - centre) * light;
        const double zMin = middle - scene.radius(), zMax = osg::minimum(20000.0, middle + scene.radius());
        osg::Matrixd view;
        view.makeLookAt(centre + light * zMin, centre + light * zMax, side ^ light);
        std::printf("%s: radius %s, nothing to shadow=%d, view %s\n", z == blood ? "far" : "near",
            std::isinf(scene.radius()) ? "infinite" : "finite", zMin >= zMax,
            Misc::usableMatrix(view) ? "good" : "not a number");
    }
    return 0;
}
