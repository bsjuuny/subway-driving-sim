// Presentation-only finishes. No simulation state or control transforms belong here.
// Object-space grain also works on the train meshes that have no authored UVs.
export function surfaceFinish(material, kind = 'paint') {
  if (!material.isMeshStandardMaterial) return material;
  const prior = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  const steel = kind === 'steel', stone = kind === 'stone';
  material.onBeforeCompile = (shader, renderer) => {
    prior.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFinishPosition;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinishPosition = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vFinishPosition;
        float finishNoise(vec3 p) { return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453); }
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float finishGrain = finishNoise(floor(vFinishPosition * ${stone ? '110.0' : '1800.0'}));
        float finishBrush = finishNoise(vec3(floor(vFinishPosition.y * 1600.0), 0.0, 0.0));
        diffuseColor.rgb *= ${steel ? '0.96 + 0.04 * finishBrush' : stone ? '0.92 + 0.08 * finishGrain' : '0.97 + 0.03 * finishGrain'};
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (finishGrain - 0.5) * 0.06, 0.08, 1.0);
      `);
  };
  material.customProgramCacheKey = () => key + '/finish-v1/' + kind;
  return material;
}

const STATION = {
  s_wall: [0xc4cec9, .62, 0], s_platform: [0x8e9695, .55, .02],
  s_edge: [0x999d96, .82, 0], s_yellow: [0xd2b660, .75, 0],
  s_column: [0xbac8c7, .54, .08], s_ceiling: [0x88979c, .65, .18],
  s_trough: [0x354249, .68, .25], s_doorframe: [0xaebbbd, .4, .65],
  s_header: [0x253c47, .56, .22], s_line4: [0x337d9c, .5, .15],
  s_seam: [0x465759, .8, 0], s_trackway: [0x535a59, .95, 0],
  t_concrete: [0x858e8b, .96, 0], t_floor: [0x59625e, .97, 0],
  t_slab: [0x737d77, .92, 0], t_sleeper: [0x858c83, .92, 0],
  t_rail: [0x817a6e, .4, .8], t_tray: [0x727f7f, .6, .55],
  t_pipe: [0x80534a, .72, .2], t_fixture: [0xa6b2ad, .6, .15],
};
export function stationFinish(material) {
  const values = STATION[material.name];
  if (!values) return material;
  material.color.setHex(values[0]); material.roughness = values[1]; material.metalness = values[2];
  return surfaceFinish(material, values[2] > .4 ? 'steel' : 'stone');
}

export function trainFinish(material) {
  if (['body', 'door', 'pole', 'steel', 'cabtrim'].includes(material.name)) return surfaceFinish(material, 'steel');
  if (['cab', 'cabdesk', 'cabseat', 'interior', 'floor', 'rubber', 'under', 'stripe'].includes(material.name)) return surfaceFinish(material);
  return material;
}
