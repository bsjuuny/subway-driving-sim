# Scenery assets and references

This scenery revision replaces presentation assets only. Vehicles are generic textured models,
not manufacturer-accurate Korean vehicle replicas. Station geometry is reconstructed from public
photos and the existing route, not a survey or photogrammetric scan. Existing OSM footprints and
heights remain approximate; the Caelitus facade and three-way bridge are added architectural detail.

## Vehicle meshes and PBR textures — CC0 1.0

Mint generated and published the following models under CC0. Each linked page explicitly permits
modification, commercial use and redistribution of the mesh and embedded textures. Accessed 2026-12-17.

- Sedan and taxi base: https://mint.gg/free-3d-models/realistic-modern-car
- SUV: https://mint.gg/free-3d-models/silver-crossover-suv
- Hatchback: https://mint.gg/free-3d-models/cream-hatchback-car
- Bus: https://mint.gg/free-3d-models/blue-city-bus
- Box truck: https://mint.gg/free-3d-models/white-box-truck
- License: https://creativecommons.org/publicdomain/zero/1.0/

`cars.glb` combines the five sources, scales them into metres, duplicates the sedan for a taxi,
and adds lighter index buffers. UVs, normal maps and roughness maps are preserved. The taxi roof
sign and paint variations are added by the renderer. Source meshes were about 19,000 triangles;
the high tier uses 9,000 per model, with 2,628–5,660 in the middle/low tier. Run
`python tools/import-traffic.py <source-directory>` then `node tools/optimise-traffic.mjs` to rebuild.
The old `tools/blender/cars.py` is a legacy procedural generator and is not the source of these assets.

## Passenger meshes and textures — MIT

Copyright (c) 2020 Microsoft. Full required notice: `ROCKETBOX-LICENSE.md` alongside this file.
Original library: https://github.com/microsoft/Microsoft-Rocketbox
GLB conversions obtained from:

- https://models.codelove.in/models/business-male-01/
- https://models.codelove.in/models/business-female-01/
- https://models.codelove.in/models/male-adult-01/
- https://models.codelove.in/models/female-adult-02/

Each GLB embeds the MIT license. The game bakes a relaxed arm pose, normalises height and uses the
source skin weights for its existing walk phase. Boarding, alighting, passenger routes and timing
remain unchanged. The original procedural dummy-person geometry is no longer used.

## Foliage and bark textures — CC0

Rico Cilliers / Poly Haven, Tree Small 02: https://polyhaven.com/a/tree_small_02
License: https://polyhaven.com/license
Files: `tree_leaves_diff.jpg`, `tree_leaves_alpha.jpg`, `tree_diff.jpg`, `tree_nor_gl.jpg`.
These are the 1K diffuse, opacity and bark normal textures, used on new branched tree geometry.
This is generic broadleaf foliage, not a botanical survey of the Ichon–Dongjak corridor.
Existing Poly Haven ground, masonry and track textures retain their original attribution.

## Location references — reference viewing only; photos are not bundled

- Ichon Line 4 platform (2026-07-23): https://commons.wikimedia.org/wiki/File:20260723_4호선_이촌역_승강장.jpg
- Dongjak Line 4 platform (2025-07-21): https://commons.wikimedia.org/wiki/File:20250721_4호선_동작역_승강장.jpg
- Caelitus architecture: https://www.aurum.re.kr/Bits/BuildingDoc.aspx?mm=4&num=5805&ss=1
- Caelitus builder: https://www.secc.co.kr/ko/business/portfolio/housing/123

The station photos guided the platform floor/tactile strips, fascia, Ichon wall bands and ceiling,
and Dongjak exposed pitched steel roof. Existing door coordinates and station stopping points
are preserved. Caelitus uses the existing OSM tower footprints, with curtain walls, piloti and a
branching elevated connecting bridge. Other nearby buildings gain window frames and roof details;
distant buildings remain simplified. Signs and posters include fictional dressing.

## 게임 안내방송

`pa-*.wav` 6개: 직접 작성한 게임 안내문을 이 PC에 설치된 Microsoft Heami Desktop 한국어 음성으로 합성했습니다. 실제 운영기관 방송 녹음·성우 음성을 복제하지 않았습니다. 문구는 `announcements.json`, 재생성은 `tools/generate-announcements.ps1`입니다. 기본 재생은 동봉 PCM WAV이며 네트워크 음성 서비스나 음성 인식·마이크를 사용하지 않습니다. 브라우저 합성 음성 fallback API 참고: https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis .
