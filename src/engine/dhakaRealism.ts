import * as THREE from 'three';

/**
 * Shared live sun direction uniform (low, from the front-left by default)
 * used by foliage and skin Subsurface Scattering shaders.
 */
export const SHARED_SUN_DIR_UNIFORM = {
  value: new THREE.Vector3(-0.68, 0.36, -0.64).normalize(),
};

/**
 * Deterministic 2D hash & smooth value noise for tileable / non-repeating procedural PBR maps.
 */
function hash2D(ix: number, iy: number, seed: number): number {
  let n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function tileableValueNoise(
  u: number,
  v: number,
  period: number,
  seed: number
): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  // Quintic smoothstep for zero grid artifacts
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);

  const ix0 = ((x0 % period) + period) % period;
  const iy0 = ((y0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;

  const a = hash2D(ix0, iy0, seed);
  const b = hash2D(ix1, iy0, seed);
  const c = hash2D(ix0, iy1, seed);
  const d = hash2D(ix1, iy1, seed);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/**
 * Three-scale layered procedural noise:
 * 1) Large soft patches
 * 2) Medium stains
 * 3) Fine grain
 */
function threeScaleNoise(u: number, v: number, seed: number): {
  macro: number;
  medium: number;
  fine: number;
  combined: number;
} {
  const macro =
    tileableValueNoise(u, v, 3, seed) * 0.65 +
    tileableValueNoise(u + 0.37, v + 0.19, 5, seed + 11) * 0.35;
  const medium =
    tileableValueNoise(u, v, 11, seed + 23) * 0.6 +
    tileableValueNoise(u + 0.13, v + 0.41, 19, seed + 37) * 0.4;
  const fine =
    tileableValueNoise(u, v, 47, seed + 53) * 0.55 +
    tileableValueNoise(u + 0.29, v + 0.67, 97, seed + 71) * 0.45;

  const combined = macro * 0.48 + medium * 0.34 + fine * 0.18;
  return { macro, medium, fine, combined };
}

/**
 * Computes a tangent-space normal map from a scalar height buffer using a 3x3 Sobel filter.
 */
function heightFieldToNormalTexture(
  heights: Float32Array,
  size: number,
  strength: number,
  repeatX = 1,
  repeatY = 1
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);

  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heights[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = tr + 2 * r + br - (tl + 2 * l + bl);
      const dy = bl + 2 * b + br - (tl + 2 * t + tr);

      let nx = -dx * strength;
      let ny = -dy * strength;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export interface ProceduralPBRSet {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

const pbrCache = new Map<string, ProceduralPBRSet>();

/**
 * Generates a 3-scale procedural noise PBR set (Albedo, Normal, Roughness)
 * for concrete, rough plaster walls (with vertical water streaks), asphalt, grass, tyres, or metals.
 */
export function getProceduralPBRSet(
  kind:
    | 'concrete'
    | 'wall_plaster'
    | 'asphalt'
    | 'car_paint'
    | 'gold_metal'
    | 'tyre_rubber'
    | 'grass',
  baseHex = '#cbd5e1',
  repeatX = 1,
  repeatY = 1
): ProceduralPBRSet {
  const key = `${kind}_${baseHex}_${repeatX}_${repeatY}`;
  if (pbrCache.has(key)) return pbrCache.get(key)!;

  const size = 256;
  const albedoData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);

  const baseColor = new THREE.Color(baseHex);
  const baseR = baseColor.r * 255;
  const baseG = baseColor.g * 255;
  const baseB = baseColor.b * 255;

  // Deterministic crack/pit seeds for concrete
  const crackLines: Array<{
    x0: number;
    y0: number;
    angle: number;
    len: number;
  }> = [];
  if (kind === 'concrete' || kind === 'asphalt') {
    for (let c = 0; c < 14; c++) {
      crackLines.push({
        x0: hash2D(c, 1, 901),
        y0: hash2D(c, 2, 902),
        angle: hash2D(c, 3, 903) * Math.PI * 2,
        len: 0.14 + hash2D(c, 4, 904) * 0.24,
      });
    }
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n = threeScaleNoise(u, v, kind.length * 37 + 17);
      const idx = (y * size + x) * 4;

      // Subtle color shift (±8% max so surfaces feel natural, not noisy)
      let shade = 1.0 + (n.macro - 0.5) * 0.14 + (n.medium - 0.5) * 0.1 + (n.fine - 0.5) * 0.06;
      let height = n.medium * 0.35 + n.fine * 0.65;
      let roughness = 0.85;

      if (kind === 'concrete') {
        // Hairline cracks & air pits: darker AND lower than surrounding surface
        let crackMask = 0;
        for (let c = 0; c < crackLines.length; c++) {
          const cl = crackLines[c];
          const dx = u - cl.x0;
          const dy = v - cl.y0;
          const proj = dx * Math.cos(cl.angle) + dy * Math.sin(cl.angle);
          if (proj >= 0 && proj <= cl.len) {
            const perp =
              Math.abs(-dx * Math.sin(cl.angle) + dy * Math.cos(cl.angle)) +
              (tileableValueNoise(u, v, 31, 400 + c) - 0.5) * 0.014;
            if (perp < 0.0045) {
              crackMask = Math.max(crackMask, 1.0 - perp / 0.0045);
            }
          }
        }
        // Small pits
        const pitNoise = tileableValueNoise(u, v, 64, 811);
        const pitMask = pitNoise > 0.86 ? (pitNoise - 0.86) / 0.14 : 0;

        height -= crackMask * 0.55 + pitMask * 0.32;
        shade -= crackMask * 0.28 + pitMask * 0.14;

        // Very rough (0.88-0.98), slightly smoother (0.58-0.68) where worn
        const wornPatch = THREE.MathUtils.smoothstep(n.macro, 0.56, 0.82);
        roughness = THREE.MathUtils.lerp(0.93, 0.62, wornPatch) + (n.fine - 0.5) * 0.06;
      } else if (kind === 'wall_plaster') {
        // Rough plaster trowel texture + vertical water streaks below top edges
        const streakCol = tileableValueNoise(u, 0.1, 24, 307);
        const streakColFine = tileableValueNoise(u, 0.2, 61, 319);
        const edgeDecay = Math.exp(-v * 2.8); // Stronger below top roof/cornice edge
        const midLedgeDecay = v > 0.48 ? Math.exp(-(v - 0.48) * 4.2) * 0.65 : 0;
        const streakStrength =
          THREE.MathUtils.smoothstep(streakCol * 0.7 + streakColFine * 0.3, 0.46, 0.85) *
          Math.max(edgeDecay, midLedgeDecay);

        shade -= streakStrength * 0.19;
        height = n.fine * 0.55 + n.medium * 0.45 - streakStrength * 0.08;
        roughness = 0.84 + (n.medium - 0.5) * 0.12 - streakStrength * 0.14;
      } else if (kind === 'asphalt') {
        const trackWear = THREE.MathUtils.smoothstep(n.macro, 0.5, 0.85);
        roughness = THREE.MathUtils.lerp(0.9, 0.56, trackWear) + (n.fine - 0.5) * 0.08;
        height = n.fine * 0.7 + n.medium * 0.3;
      } else if (kind === 'car_paint') {
        // Subtle metallic flake & clearcoat micro-variation
        shade = 1.0 + (n.macro - 0.5) * 0.04 + (n.fine - 0.5) * 0.025;
        roughness = 0.15 + n.medium * 0.09 + n.fine * 0.04;
        height = n.fine * 0.08;
      } else if (kind === 'gold_metal') {
        // Polished gold with ultra-fine brushed grain
        const brush = tileableValueNoise(u * 0.2, v, 80, 505);
        shade = 1.0 + (brush - 0.5) * 0.06;
        roughness = 0.11 + brush * 0.08 + n.fine * 0.03;
        height = brush * 0.06;
      } else if (kind === 'tyre_rubber') {
        // Matte rubber with subtle tread & sidewall grain
        const tread = Math.sin(v * Math.PI * 32) * 0.5 + 0.5;
        shade = 0.94 + (n.medium - 0.5) * 0.08 + (n.fine - 0.5) * 0.06;
        roughness = 0.84 + (n.medium - 0.5) * 0.08 + tread * 0.05;
        height = tread * 0.35 + n.fine * 0.45;
      } else if (kind === 'grass') {
        // Soft natural lawn patches (clover/dry-blade variation)
        shade = 1.0 + (n.macro - 0.5) * 0.18 + (n.medium - 0.5) * 0.12 + (n.fine - 0.5) * 0.08;
        roughness = 0.88 + (n.medium - 0.5) * 0.08;
        height = n.fine * 0.65 + n.medium * 0.35;
      }

      heights[y * size + x] = height;

      albedoData[idx] = THREE.MathUtils.clamp(Math.round(baseR * shade), 0, 255);
      albedoData[idx + 1] = THREE.MathUtils.clamp(Math.round(baseG * shade), 0, 255);
      albedoData[idx + 2] = THREE.MathUtils.clamp(Math.round(baseB * shade), 0, 255);
      albedoData[idx + 3] = 255;

      const rByte = THREE.MathUtils.clamp(Math.round(roughness * 255), 0, 255);
      roughData[idx] = rByte;
      roughData[idx + 1] = rByte;
      roughData[idx + 2] = rByte;
      roughData[idx + 3] = 255;
    }
  }

  const map = new THREE.DataTexture(albedoData, size, size, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = 8;
  map.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repeatX, repeatY);
  roughnessMap.anisotropy = 8;
  roughnessMap.needsUpdate = true;

  const normalStrength =
    kind === 'concrete'
      ? 2.2
      : kind === 'wall_plaster'
      ? 1.65
      : kind === 'tyre_rubber'
      ? 1.5
      : kind === 'asphalt'
      ? 1.4
      : kind === 'grass'
      ? 1.1
      : 0.25;

  const normalMap = heightFieldToNormalTexture(
    heights,
    size,
    normalStrength,
    repeatX,
    repeatY
  );

  const result = { map, normalMap, roughnessMap };
  pbrCache.set(key, result);
  return result;
}

/**
 * Tight, crisp contact Ambient Occlusion texture for directly under vehicles.
 * Darkens strictly under the chassis & wheels without creating a wide grey halo.
 */
let vehicleAoTex: THREE.CanvasTexture | null = null;
export function getVehicleContactAOTexture(): THREE.CanvasTexture {
  if (vehicleAoTex) return vehicleAoTex;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 256, 512);

  // Tight under-chassis dark contact core (fast exponential falloff at footprint edge)
  const core = ctx.createRadialGradient(128, 256, 36, 128, 256, 124);
  core.addColorStop(0, 'rgba(3, 5, 10, 0.88)');
  core.addColorStop(0.62, 'rgba(3, 5, 10, 0.65)');
  core.addColorStop(0.86, 'rgba(3, 5, 10, 0.22)');
  core.addColorStop(1, 'rgba(3, 5, 10, 0.0)');

  ctx.save();
  ctx.scale(0.88, 1.85);
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, 290, 280);
  ctx.restore();

  // Extra tight wheel contact darkening at the 4 tire patches
  const wheelSpots = [
    [52, 118],
    [204, 118],
    [52, 394],
    [204, 394],
  ];
  for (const [wx, wy] of wheelSpots) {
    const wg = ctx.createRadialGradient(wx, wy, 4, wx, wy, 36);
    wg.addColorStop(0, 'rgba(0, 0, 0, 0.92)');
    wg.addColorStop(0.6, 'rgba(0, 0, 0, 0.45)');
    wg.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.arc(wx, wy, 36, 0, Math.PI * 2);
    ctx.fill();
  }

  vehicleAoTex = new THREE.CanvasTexture(canvas);
  vehicleAoTex.needsUpdate = true;
  return vehicleAoTex;
}

/**
 * Injects tight world-space ground-contact Ambient Occlusion (0.0m - 0.45m above ground)
 * into building/wall materials so walls sit solidly on the sidewalk without a grey halo.
 */
export function applyWallGroundContactAO(mat: THREE.MeshStandardMaterial) {
  if (mat.userData.__hasGroundAO) return;
  mat.userData.__hasGroundAO = true;
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () =>
    (prevKey ? prevKey() : '') + '_dhaka_wall_ao';
  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vAoWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vAoWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vAoWorldPos;`
      )
      .replace(
        '#include <dithering_fragment>',
        `// Tight contact AO where walls meet the ground (0m - 0.45m)
        float groundContactAO = mix(0.46, 1.0, smoothstep(0.02, 0.48, max(0.0, vAoWorldPos.y)));
        gl_FragColor.rgb *= groundContactAO;
        #include <dithering_fragment>`
      );
  };
  mat.needsUpdate = true;
}

/**
 * Injects thin-foliage Subsurface Scattering (backlit translucency) so leaves & grass
 * glow warm-green when sunlight passes through them.
 */
export function applyFoliageSSS(
  mat: THREE.MeshStandardMaterial,
  sunDirUniform: { value: THREE.Vector3 },
  sssColorHex = '#a3e635',
  intensity = 0.65
) {
  if (mat.userData.__hasFoliageSSS) return;
  mat.userData.__hasFoliageSSS = true;
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () =>
    (prevKey ? prevKey() : '') + `_dhaka_foliage_sss_${sssColorHex}`;
  const sssCol = new THREE.Color(sssColorHex);
  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);
    shader.uniforms.uSssSunDir = sunDirUniform;
    shader.uniforms.uSssColor = { value: sssCol };
    shader.uniforms.uSssIntensity = { value: intensity };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vSssWorldPos;
        varying vec3 vSssWorldNormal;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vSssWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vSssWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSssSunDir;
        uniform vec3 uSssColor;
        uniform float uSssIntensity;
        varying vec3 vSssWorldPos;
        varying vec3 vSssWorldNormal;`
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 viewDirW = normalize(cameraPosition - vSssWorldPos);
        vec3 halfBack = normalize(uSssSunDir + vSssWorldNormal * 0.45);
        float backScatter = pow(clamp(dot(viewDirW, -halfBack), 0.0, 1.0), 2.8);
        float wrapRim = clamp(dot(vSssWorldNormal, uSssSunDir) * 0.5 + 0.5, 0.0, 1.0);
        gl_FragColor.rgb += uSssColor * (backScatter * 0.85 + wrapRim * 0.15) * uSssIntensity * diffuseColor.rgb;
        #include <dithering_fragment>`
      );
  };
  mat.needsUpdate = true;
}

/**
 * Injects realistic dermal Subsurface Scattering (wrap diffuse + warm scatter radius)
 * for character skin materials.
 */
export function applySkinSSS(
  mat: THREE.MeshStandardMaterial,
  sunDirUniform: { value: THREE.Vector3 }
) {
  if (mat.userData.__hasSkinSSS) return;
  mat.userData.__hasSkinSSS = true;
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () =>
    (prevKey ? prevKey() : '') + '_dhaka_skin_sss';
  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);
    shader.uniforms.uSkinSunDir = sunDirUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vSkinWorldNormal;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vSkinWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSkinSunDir;
        varying vec3 vSkinWorldNormal;`
      )
      .replace(
        '#include <dithering_fragment>',
        `float nDotL = dot(normalize(vSkinWorldNormal), normalize(uSkinSunDir));
        float skinWrap = smoothstep(-0.38, 0.35, nDotL) * (1.0 - smoothstep(0.0, 0.65, nDotL));
        gl_FragColor.rgb += vec3(0.88, 0.34, 0.20) * skinWrap * 0.18;
        #include <dithering_fragment>`
      );
  };
  mat.needsUpdate = true;
}

/**
 * Generates an HDRI-style equirectangular sky texture with broken afternoon clouds,
 * warm low front-left sun glow, cool blue zenith, and urban horizon scatter.
 */
export function createAfternoonCloudsHDRITexture(
  sunDir: THREE.Vector3
): THREE.CanvasTexture {
  const width = 512;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(width, height);
  const data = img.data;

  const sDir = sunDir.clone().normalize();
  const dir = new THREE.Vector3();

  for (let y = 0; y < height; y++) {
    const v = y / height; // 0 = zenith, 0.5 = horizon, 1 = nadir
    const phi = v * Math.PI;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);

    for (let x = 0; x < width; x++) {
      const u = x / width;
      const theta = u * Math.PI * 2;

      dir.set(sinPhi * Math.cos(theta), cosPhi, sinPhi * Math.sin(theta));
      const sunDot = Math.max(0, dir.dot(sDir));

      let r = 0;
      let g = 0;
      let b = 0;

      if (dir.y >= -0.02) {
        // Sky dome: cool cobalt zenith -> warm afternoon pale cyan/gold horizon
        const elev = THREE.MathUtils.clamp(dir.y, 0, 1);
        const horizonMix = Math.pow(1.0 - elev, 2.6);

        r = THREE.MathUtils.lerp(56, 226, horizonMix);
        g = THREE.MathUtils.lerp(116, 208, horizonMix);
        b = THREE.MathUtils.lerp(202, 188, horizonMix);

        // Warm Mie sun halo & crisp solar disc
        const halo = Math.pow(sunDot, 7.0);
        const corona = Math.pow(sunDot, 90.0);
        r += halo * 95 + corona * 255;
        g += halo * 62 + corona * 220;
        b += halo * 22 + corona * 150;

        // Broken afternoon cumulus clouds (mapped smoothly above horizon)
        if (elev > 0.03) {
          const cu = u * 1.0;
          const cv = elev * 1.4;
          const c1 = tileableValueNoise(cu, cv, 6, 101);
          const c2 = tileableValueNoise(cu + 0.21, cv + 0.13, 13, 211);
          const c3 = tileableValueNoise(cu + 0.53, cv + 0.41, 27, 313);
          const cloudField = c1 * 0.55 + c2 * 0.3 + c3 * 0.15;

          const cloudMask = THREE.MathUtils.smoothstep(cloudField, 0.52, 0.76) *
            THREE.MathUtils.smoothstep(elev, 0.03, 0.16);

          if (cloudMask > 0.001) {
            // Cloud self-shadowing: warm sunlit silver/gold edges, cool blue-grey undersides
            const litEdge = THREE.MathUtils.clamp(0.45 + sunDot * 0.65 + (c2 - 0.5) * 0.4, 0, 1);
            const cloudR = THREE.MathUtils.lerp(148, 255, litEdge);
            const cloudG = THREE.MathUtils.lerp(164, 244, litEdge);
            const cloudB = THREE.MathUtils.lerp(190, 224, litEdge);

            r = THREE.MathUtils.lerp(r, cloudR, cloudMask * 0.92);
            g = THREE.MathUtils.lerp(g, cloudG, cloudMask * 0.92);
            b = THREE.MathUtils.lerp(b, cloudB, cloudMask * 0.92);
          }
        }
      } else {
        // Warm-slate urban ground bounce for lower hemisphere reflections
        const groundT = THREE.MathUtils.clamp(-dir.y, 0, 1);
        r = THREE.MathUtils.lerp(140, 48, groundT);
        g = THREE.MathUtils.lerp(132, 52, groundT);
        b = THREE.MathUtils.lerp(122, 60, groundT);
      }

      const idx = (y * width + x) * 4;
      data[idx] = THREE.MathUtils.clamp(Math.round(r), 0, 255);
      data[idx + 1] = THREE.MathUtils.clamp(Math.round(g), 0, 255);
      data[idx + 2] = THREE.MathUtils.clamp(Math.round(b), 0, 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an organic, non-spherical dust puff texture with wispy edges
 * (avoids visible round balls and hard edges).
 */
let softDustTex: THREE.CanvasTexture | null = null;
export function getSoftDustPuffTexture(): THREE.CanvasTexture {
  if (softDustTex) return softDustTex;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x / size) * 2 - 1;
      const ny = (y / size) * 2 - 1;
      const dist = Math.hypot(nx, ny);

      // Irregular multi-octave noise breaks up circular symmetry completely
      const n = threeScaleNoise(x / size, y / size, 773);
      const warpedDist = dist + (n.macro - 0.5) * 0.42 + (n.medium - 0.5) * 0.25;
      const alpha = Math.pow(Math.max(0, 1.0 - THREE.MathUtils.smoothstep(warpedDist, 0.05, 0.92)), 1.85);

      const idx = (y * size + x) * 4;
      const lum = Math.round(212 + n.fine * 32);
      data[idx] = lum;
      data[idx + 1] = Math.round(lum * 0.95);
      data[idx + 2] = Math.round(lum * 0.86);
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  softDustTex = new THREE.CanvasTexture(canvas);
  softDustTex.colorSpace = THREE.SRGBColorSpace;
  softDustTex.needsUpdate = true;
  return softDustTex;
}

/**
 * Combined 180-degree shutter Motion Blur + Film-style Color Grade Post-Processing Shader:
 * - Streaks near ground & wheels while keeping the centered car sharp
 * - Gentle contrast curve (clean whites, uncrushed blacks)
 * - Warm highlights, slightly cool shadows
 * - Light vignette and fine animated film grain
 */
export const CinematicMotionGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uSpeedNorm: { value: 0 }, // 0..1 based on vehicle speed
    uFocusCenter: { value: new THREE.Vector2(0.5, 0.48) },
    uShutterBlur: { value: 0.5 }, // 180-degree shutter factor
    uGrainAmount: { value: 0.022 },
    uVignetteAmount: { value: 0.24 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uSpeedNorm;
    uniform vec2 uFocusCenter;
    uniform float uShutterBlur;
    uniform float uGrainAmount;
    uniform float uVignetteAmount;
    varying vec2 vUv;

    float rand(vec2 co) {
      return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec3 col = vec3(0.0);
      if (uSpeedNorm > 0.08) {
        vec2 toEdge = vUv - uFocusCenter;
        float radialDist = length(toEdge * vec2(1.0, 1.35));
        float groundBias = smoothstep(0.56, 0.08, vUv.y);
        float blurMask = smoothstep(0.14, 0.48, radialDist) * (0.55 + 0.65 * groundBias);
        float blurStrength = clamp(uSpeedNorm, 0.0, 1.0) * uShutterBlur * 0.026 * blurMask;
        if (blurStrength > 0.0008) {
          vec2 dir = normalize(toEdge + vec2(0.0001)) * blurStrength;
          const int SAMPLES = 5;
          for (int i = 0; i < SAMPLES; i++) {
            float t = (float(i) / float(SAMPLES - 1)) - 0.5;
            vec2 sampleUv = clamp(vUv + dir * t, vec2(0.001), vec2(0.999));
            col += texture2D(tDiffuse, sampleUv).rgb;
          }
          col /= float(SAMPLES);
        } else {
          col = texture2D(tDiffuse, vUv).rgb;
        }
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      // 1) Gentle filmic contrast S-curve (clean whites, lifted blacks so nothing crushes)
      col = max(col, vec3(0.0));
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 lifted = col * 0.96 + vec3(0.014);
      vec3 sCurve = lifted * lifted * (3.0 - 2.0 * lifted);
      col = mix(lifted, sCurve, 0.36);

      // 2) Split toning: warm highlights, slightly cool shadows
      float hiMask = smoothstep(0.45, 0.92, luma);
      float shMask = 1.0 - smoothstep(0.04, 0.42, luma);
      col += hiMask * vec3(0.032, 0.016, -0.012);
      col += shMask * vec3(-0.014, 0.004, 0.026);

      // Preserve clean whites
      col = min(col, vec3(1.0));

      // 3) Light film vignette
      float vigDist = distance(vUv, vec2(0.5));
      float vig = 1.0 - smoothstep(0.42, 0.98, vigDist) * uVignetteAmount;
      col *= vig;

      // 4) Fine animated film grain
      float grain = (rand(vUv * 850.0 + fract(uTime * 17.3)) - 0.5) * uGrainAmount;
      col = clamp(col + grain, 0.0, 1.0);

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};
