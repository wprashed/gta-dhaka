import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { NPCRole, ToolWeaponId, VehicleType } from '../types/game';
import {
  BANGLA_FONT,
  createBanglaNumberPlateTexture,
  createBanglaSignTexture,
  createBrtcSideDecalTexture,
  createCngBodyTexture,
  createLungiPatternTexture,
  createNeonSignTexture,
  createRickshawArtTexture,
  fitTextToWidth,
  loadRealTexture,
  SANS_FONT,
} from './dhakaTextures';
import { resolveAssetUrl } from '../utils/assets';
import { useGameStore } from '../store/useGameStore';
import {
  applySkinSSS,
  getProceduralPBRSet,
  getVehicleContactAOTexture,
  SHARED_SUN_DIR_UNIFORM,
} from './dhakaRealism';

const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath(resolveAssetUrl('/draco/'));
const gltfLoader = new GLTFLoader();
gltfLoader.setDRACOLoader(dracoLoader);

type ModelKey =
  | 'rpm_male'
  | 'readyplayerme1'
  | 'hvgirl'
  | 'michelle'
  | 'soldier'
  | 'cesium_man'
  | 'truck'
  | 'car_concept'
  | 'ferrari'
  | 'bike_gltf';

const MODEL_PATHS: Record<ModelKey, string> = {
  rpm_male: '/models/rpm_male.glb',
  readyplayerme1: '/models/readyplayerme1.glb',
  hvgirl: '/models/HVGirl.glb',
  michelle: '/models/Michelle.glb',
  soldier: '/models/Soldier.glb',
  cesium_man: '/models/CesiumMan.glb',
  truck: '/models/CesiumMilkTruck.glb',
  car_concept: '/models/CarConcept.glb',
  ferrari: '/models/ferrari.glb',
  bike_gltf: '/models/bike.gltf',
};

const cachedGltf = new Map<ModelKey, GLTF>();
const pendingCallbacks = new Map<ModelKey, Array<(gltf: GLTF) => void>>();
const loadingFlags = new Set<ModelKey>();

export function ensureModelLoaded(key: ModelKey, cb: (gltf: GLTF) => void) {
  if (cachedGltf.has(key)) {
    cb(cachedGltf.get(key)!);
    return;
  }
  if (!pendingCallbacks.has(key)) {
    pendingCallbacks.set(key, []);
  }
  pendingCallbacks.get(key)!.push(cb);

  if (!loadingFlags.has(key)) {
    loadingFlags.add(key);
    gltfLoader.load(
      resolveAssetUrl(MODEL_PATHS[key]),
      (gltf) => {
        cachedGltf.set(key, gltf);
        const list = pendingCallbacks.get(key) || [];
        list.forEach((fn) => fn(gltf));
        pendingCallbacks.set(key, []);
      },
      undefined,
      () => {}
    );
  }
}

export function loadCustomGLBFromUrl(
  url: string,
  onLoaded: (group: THREE.Group) => void,
  onSettled?: () => void
) {
  gltfLoader.load(
    resolveAssetUrl(url),
    (gltf) => {
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      box.getSize(size);
      const maxDim = Math.max(size.x, size.y, size.z, 0.01);
      if (maxDim > 18 || maxDim < 0.8) {
        const scale = 4.5 / maxDim;
        model.scale.setScalar(scale);
      }
      model.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });
      onLoaded(model);
      onSettled?.();
    },
    undefined,
    () => {
      onSettled?.();
    }
  );
}

/**
 * Helper to build a realistic wire-spoked bicycle/rickshaw wheel with rubber tire,
 * chrome steel rim, axle hub, and 16 crisscrossed steel wire spokes.
 */
function createSpokedRickshawWheel(radius = 0.4): THREE.Group {
  const wGroup = new THREE.Group();
  wGroup.name = 'wheel';

  const tireMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    roughness: 0.85,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    metalness: 0.92,
    roughness: 0.14,
  });

  // Thin bicycle rubber tire
  const tire = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 0.032, 12, 32).rotateY(Math.PI / 2),
    tireMat
  );
  tire.castShadow = true;
  wGroup.add(tire);

  // Inner gleaming chrome rim
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(radius - 0.024, 0.016, 10, 32).rotateY(Math.PI / 2),
    chromeMat
  );
  wGroup.add(rim);

  // Central chrome hub
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.035, 0.11, 12).rotateZ(Math.PI / 2),
    chromeMat
  );
  wGroup.add(hub);

  // 16 crisscrossed thin chrome spokes
  const spokeGeo = new THREE.CylinderGeometry(
    0.004,
    0.004,
    (radius - 0.025) * 2,
    6
  );
  for (let i = 0; i < 8; i++) {
    const spoke = new THREE.Mesh(spokeGeo, chromeMat);
    spoke.rotation.x = (i * Math.PI) / 8;
    spoke.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.04;
    wGroup.add(spoke);
  }

  return wGroup;
}

/**
 * Helper to build a realistic Bajaj 3-lug white-rim scooter wheel for Dhaka CNG Auto-Rickshaws
 */
function createCngScooterWheel(x: number, y: number, z: number): THREE.Group {
  const wGroup = new THREE.Group();
  wGroup.position.set(x, y, z);
  wGroup.name = 'wheel';

  const tyrePbr = getProceduralPBRSet('tyre_rubber', '#0f172a', 2, 2);
  const tire = new THREE.Mesh(
    new THREE.TorusGeometry(0.24, 0.085, 14, 24).rotateY(Math.PI / 2),
    new THREE.MeshStandardMaterial({
      color: '#111827',
      map: tyrePbr.map,
      normalMap: tyrePbr.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: tyrePbr.roughnessMap,
      roughness: 0.9,
      metalness: 0.02,
    })
  );
  tire.castShadow = true;
  wGroup.add(tire);

  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.18, 0.14, 16).rotateZ(Math.PI / 2),
    new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      metalness: 0.65,
      roughness: 0.28,
    })
  );
  wGroup.add(rim);

  const hubCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.07, 0.16, 12).rotateZ(Math.PI / 2),
    new THREE.MeshStandardMaterial({
      color: '#1e293b',
      metalness: 0.8,
      roughness: 0.2,
    })
  );
  wGroup.add(hubCap);

  return wGroup;
}

/**
 * Applies unified AAA PBR polish (clearcoat paint roughnessMap, reflective glass,
 * and polished metal/gold envMapIntensity) to any sculpted vehicle group.
 */
function polishVehiclePBR(group: THREE.Group) {
  const carPbr = getProceduralPBRSet('car_paint', '#ffffff', 3, 3);
  const goldPbr = getProceduralPBRSet('gold_metal', '#eab308', 2, 2);

  group.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

    for (const m of mats) {
      if (!m) continue;
      if (m instanceof THREE.MeshPhysicalMaterial) {
        if (m.transparent && m.opacity < 0.85) {
          m.roughness = Math.min(m.roughness, 0.03);
          m.clearcoat = 1.0;
          m.clearcoatRoughness = 0.02;
          m.envMapIntensity = Math.max(m.envMapIntensity ?? 1.0, 2.0);
        } else if ((m.clearcoat ?? 0) > 0.3) {
          m.roughnessMap = m.roughnessMap || carPbr.roughnessMap;
          m.clearcoat = 1.0;
          m.clearcoatRoughness = Math.min(m.clearcoatRoughness ?? 0.05, 0.05);
          m.envMapIntensity = Math.max(m.envMapIntensity ?? 1.0, 1.75);
        }
      } else if (m instanceof THREE.MeshStandardMaterial) {
        if (m.metalness >= 0.75 && m.roughness <= 0.3) {
          m.roughnessMap = m.roughnessMap || goldPbr.roughnessMap;
          m.envMapIntensity = Math.max(m.envMapIntensity ?? 1.0, 1.9);
        }
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Procedural car surface textures. ferrari.glb ships with no textures at all
// and CarConcept.glb only bakes tires/disks/plates, so carbon weave, alcantara
// and paint flake are generated once here and shared across all vehicles.
// ---------------------------------------------------------------------------
let carbonTexCache: THREE.Texture | null = null;
let alcantaraTexCache: THREE.Texture | null = null;
let noiseTexCache: THREE.Texture | null = null;

function createCarbonWeaveTexture(): THREE.Texture {
  if (carbonTexCache) return carbonTexCache;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cell = 16;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const horizontal = ((x / cell) + (y / cell)) % 2 === 0;
      const g = ctx.createLinearGradient(x, y, horizontal ? x + cell : x, horizontal ? y : y + cell);
      g.addColorStop(0, horizontal ? '#14171c' : '#262b33');
      g.addColorStop(0.5, horizontal ? '#2b3138' : '#12151a');
      g.addColorStop(1, horizontal ? '#14171c' : '#262b33');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, cell, cell);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  carbonTexCache = tex;
  return tex;
}

function createAlcantaraTexture(): THREE.Texture {
  if (alcantaraTexCache) return alcantaraTexCache;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1b1d21';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 2600; i++) {
    const v = 18 + Math.floor(Math.random() * 26);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 1.6, 1.6);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  alcantaraTexCache = tex;
  return tex;
}

function createPaintFlakeTexture(): THREE.Texture {
  if (noiseTexCache) return noiseTexCache;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 5200; i++) {
    const v = Math.random() < 0.5 ? 40 : 215;
    ctx.fillStyle = `rgba(${v},${v},${v},0.5)`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 1, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  noiseTexCache = tex;
  return tex;
}

/** Factory so every car gets its own lacquer (tint varies per vehicle). */
function makeCarPaint(color: THREE.Color, metallic = true): THREE.MeshPhysicalMaterial {
  const carPbr = getProceduralPBRSet('car_paint', '#ffffff', 3, 3);
  return new THREE.MeshPhysicalMaterial({
    color,
    metalness: metallic ? 0.68 : 0.25,
    roughness: metallic ? 0.14 : 0.24,
    roughnessMap: carPbr.roughnessMap,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.75,
    iridescence: metallic ? 0.12 : 0,
    iridescenceIOR: 1.4,
  });
}

function makeCarbonFibre(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    map: createCarbonWeaveTexture(),
    bumpMap: createCarbonWeaveTexture(),
    bumpScale: 0.015,
    metalness: 0.55,
    roughness: 0.34,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.1,
  });
}

function makeAlcantara(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    map: createAlcantaraTexture(),
    metalness: 0.0,
    roughness: 0.92,
    sheen: 0.6,
    sheenRoughness: 0.9,
    sheenColor: new THREE.Color('#4b5563'),
  });
}

function makeLeather(color: string): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    metalness: 0.0,
    roughness: 0.55,
    clearcoat: 0.28,
    clearcoatRoughness: 0.55,
    sheen: 0.35,
    sheenColor: new THREE.Color('#9ca3af'),
  });
}

interface CarAccentFit {
  fx: number; fy: number; fz: number; // front plate
  rx: number; ry: number; rz: number; // rear plate
  hx: number; hy: number; hz: number; // headlight glow
  tx: number; ty: number; tz: number; // taillight glow
  topY: number; topZ: number; // roof / beacon height
  plateInside: number;
}

/**
 * Fits BRTA plates, headlight/taillight glow lenses and the police beacon onto
 * the loaded car bodywork. Positions are computed from each GLB's real bounds
 * so nothing floats in mid-air or floats inside the body.
 */
function fitCarAccents(
  carRoot: THREE.Object3D,
  fit: CarAccentFit,
  isPolice: boolean,
  seed: number,
  plateTex: THREE.Texture
) {
  const plateMat = new THREE.MeshBasicMaterial({
    map: plateTex,
    side: THREE.DoubleSide,
  });

  const frontPlate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.46, 0.14),
    plateMat
  );
  frontPlate.name = 'accent_plate_front';
  frontPlate.position.set(fit.fx, fit.fy, fit.fz - fit.plateInside);
  carRoot.add(frontPlate);

  const rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.14), plateMat);
  rearPlate.name = 'accent_plate_rear';
  rearPlate.position.set(fit.rx, fit.ry, fit.rz + fit.plateInside);
  rearPlate.rotation.y = Math.PI;
  carRoot.add(rearPlate);

  const headMat = new THREE.MeshBasicMaterial({
    color: '#fef9c3',
    transparent: true,
    opacity: 0.85,
  });
  const tailMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 10, 10).scale(1.5, 0.8, 0.45),
      headMat
    );
    hl.name = 'accent_headlight';
    hl.position.set(fit.hx * sx, fit.hy, fit.hz);
    carRoot.add(hl);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.09, 0.05), tailMat);
    tl.name = 'accent_taillight';
    tl.position.set(fit.tx * sx, fit.ty, fit.tz);
    carRoot.add(tl);

    const turnMat = new THREE.MeshBasicMaterial({ color: '#451a03' });
    const turn = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.05), turnMat);
    turn.name = sx < 0 ? 'accent_turn_left' : 'accent_turn_right';
    turn.position.set(fit.tx * sx + sx * 0.22, fit.ty, fit.tz);
    carRoot.add(turn);
  }

  if (isPolice) {
    const barBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.97, 0.05, 0.22),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.85 })
    );
    barBase.position.set(0, fit.topY + 0.03, fit.topZ);
    carRoot.add(barBase);

    const redLight = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.1, 0.18),
      new THREE.MeshBasicMaterial({ color: '#ef4444' })
    );
    redLight.position.set(-0.26, fit.topY + 0.09, fit.topZ);
    redLight.name = 'siren_red';
    carRoot.add(redLight);

    const blueLight = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.1, 0.18),
      new THREE.MeshBasicMaterial({ color: '#3b82f6' })
    );
    blueLight.position.set(0.26, fit.topY + 0.09, fit.topZ);
    blueLight.name = 'siren_blue';
    carRoot.add(blueLight);
  }
  void seed;
}

let sharedVehicleShadowTex: THREE.CanvasTexture | null = null;
function getVehicleShadowTexture(): THREE.CanvasTexture {
  if (sharedVehicleShadowTex) return sharedVehicleShadowTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 12, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.35)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  sharedVehicleShadowTex = new THREE.CanvasTexture(canvas);
  return sharedVehicleShadowTex;
}

export function applyModernGarmentTexture(
  m: THREE.Mesh,
  texturePath: string,
  tint = "#ffffff"
) {
  const original = Array.isArray(m.material) ? m.material[0] : m.material;
  const mat = (original ? original.clone() : new THREE.MeshStandardMaterial()) as THREE.MeshStandardMaterial;
  mat.map = loadRealTexture(texturePath);
  mat.normalMap = null;
  mat.roughnessMap = null;
  mat.metalnessMap = null;
  mat.color.set(tint);
  mat.roughness = 0.72;
  mat.metalness = 0.08;
  mat.needsUpdate = true;
  m.material = mat;
}

export function createVehicleMesh(
  type: VehicleType,
  customColor?: string,
  seed = 1,
  hasDriver = true
): THREE.Group {
  const group = new THREE.Group();

  // Soft radial ambient occlusion contact shadow plane beneath vehicle chassis
  const sWidth =
    type === 'bus'
      ? 3.2
      : type === 'car' || type === 'police'
      ? 2.2
      : type === 'cng'
      ? 1.9
      : 1.3;
  const sLength =
    type === 'bus'
      ? 10.4
      : type === 'car' || type === 'police'
      ? 4.8
      : type === 'cng'
      ? 3.1
      : 2.4;
  const shadowMat = new THREE.MeshBasicMaterial({
    map: getVehicleContactAOTexture(),
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(sWidth, sLength),
    shadowMat
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.024;
  shadowPlane.name = 'contact_shadow';
  group.add(shadowPlane);

  const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.26, 20);
  wheelGeo.rotateZ(Math.PI / 2);
  const tyrePbr = getProceduralPBRSet('tyre_rubber', '#0f172a', 2, 2);
  const tireMat = new THREE.MeshStandardMaterial({
    color: '#111827',
    map: tyrePbr.map,
    normalMap: tyrePbr.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: tyrePbr.roughnessMap,
    roughness: 0.9,
    metalness: 0.02,
  });
  const goldPbr = getProceduralPBRSet('gold_metal', '#eab308', 2, 2);
  const useGoldAlloy = type === 'car' && seed % 2 === 0;
  const alloyMat = new THREE.MeshStandardMaterial({
    color: useGoldAlloy ? '#facc15' : '#e2e8f0',
    map: useGoldAlloy ? goldPbr.map : null,
    roughnessMap: goldPbr.roughnessMap,
    metalness: 0.96,
    roughness: 0.14,
    envMapIntensity: 1.9,
  });

  const archLinerGeo = new THREE.CylinderGeometry(
    0.43,
    0.43,
    0.34,
    14,
    1,
    true,
    0,
    Math.PI
  );
  archLinerGeo.rotateZ(Math.PI / 2);
  const archLinerMat = new THREE.MeshStandardMaterial({
    color: '#05070a',
    roughness: 0.96,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  const addWheel = (x: number, y: number, z: number, radiusScale = 1, isSteer = false) => {
    const archLiner = new THREE.Mesh(archLinerGeo, archLinerMat);
    archLiner.position.set(x * 0.96, y + 0.04 * radiusScale, z);
    archLiner.scale.setScalar(radiusScale);
    archLiner.name = 'wheel_arch_ao';
    group.add(archLiner);

    const wGroup = new THREE.Group();
    wGroup.position.set(x, y, z);
    wGroup.scale.setScalar(radiusScale);
    wGroup.userData.steer = isSteer;

    const tire = new THREE.Mesh(wheelGeo, tireMat);
    tire.castShadow = true;
    wGroup.add(tire);

    const rimBarrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.27, 16).rotateZ(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.7, roughness: 0.35 })
    );
    wGroup.add(rimBarrel);

    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.29, 12).rotateZ(Math.PI / 2),
      alloyMat
    );
    wGroup.add(hub);

    // 5 alloy wheel spokes so rolling rotation is clearly visible
    for (let sp = 0; sp < 5; sp++) {
      const angle = (sp * Math.PI * 2) / 5;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.285, 0.032, 0.36), alloyMat);
      spoke.rotation.x = angle;
      wGroup.add(spoke);
    }

    wGroup.name = 'wheel';
    group.add(wGroup);
  };

  if (type === 'cng') {
    // ULTRA-REALISTIC SCULPTED 3D DHAKA BAJAJ RE 4-STROKE GREEN CAGED CNG AUTO-RICKSHAW (সিএনজি অটোরিকশা)
    const cngBodyTex = createCngBodyTexture(seed);
    const cngGreenCoat = new THREE.MeshPhysicalMaterial({
      color: '#15803d',
      roughness: 0.22,
      metalness: 0.28,
      clearcoat: 0.92,
      clearcoatRoughness: 0.12,
    });
    const cngTexturedMat = new THREE.MeshPhysicalMaterial({
      map: cngBodyTex,
      roughness: 0.26,
      metalness: 0.22,
      clearcoat: 0.88,
    });
    const cageSteelMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      metalness: 0.9,
      roughness: 0.18,
    });
    const canvasRoofMat = new THREE.MeshStandardMaterial({
      color: '#1c1917',
      roughness: 0.78,
    });
    const yellowTrimMat = new THREE.MeshStandardMaterial({
      color: '#facc15',
      roughness: 0.35,
    });
    const darkRubberMat = new THREE.MeshStandardMaterial({
      color: '#0f172a',
      roughness: 0.85,
    });

    // 1. Sculpted Curved Bajaj Rear & Mid Body Shell (ExtrudeGeometry side silhouette)
    const bodyShape = new THREE.Shape();
    bodyShape.moveTo(-1.18, 0.24);
    bodyShape.lineTo(0.45, 0.24);
    bodyShape.quadraticCurveTo(0.62, 0.26, 0.68, 0.58);
    bodyShape.lineTo(0.68, 0.88);
    bodyShape.lineTo(0.15, 0.88);
    bodyShape.lineTo(0.12, 0.42);
    bodyShape.lineTo(-0.42, 0.42);
    bodyShape.lineTo(-0.48, 0.94);
    bodyShape.quadraticCurveTo(-1.05, 0.96, -1.16, 0.82);
    bodyShape.quadraticCurveTo(-1.24, 0.55, -1.18, 0.24);

    const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
      depth: 1.36,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.06,
      bevelSegments: 5,
    });
    bodyGeo.rotateY(Math.PI / 2);
    bodyGeo.translate(-0.68, 0, 0);

    const rearShell = new THREE.Mesh(bodyGeo, cngTexturedMat);
    rearShell.castShadow = true;
    rearShell.receiveShadow = true;
    group.add(rearShell);

    // 2. Sculpted Curved Bajaj Aerodynamic Front Nose Cone & Leg-Shield Apron
    const noseShape = new THREE.Shape();
    noseShape.moveTo(0.42, 0.26);
    noseShape.quadraticCurveTo(1.16, 0.26, 1.28, 0.52);
    noseShape.quadraticCurveTo(1.34, 0.78, 1.08, 0.96);
    noseShape.lineTo(0.74, 1.06);
    noseShape.lineTo(0.56, 0.92);
    noseShape.lineTo(0.42, 0.26);

    const noseGeo = new THREE.ExtrudeGeometry(noseShape, {
      depth: 0.88,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.12,
      bevelSegments: 6,
    });
    noseGeo.rotateY(Math.PI / 2);
    noseGeo.translate(-0.44, 0, 0);

    const frontNose = new THREE.Mesh(noseGeo, cngGreenCoat);
    frontNose.castShadow = true;
    group.add(frontNose);

    // Central raised spine rib on the front Bajaj apron
    const apronRib = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.04, 0.48, 8, 12),
      cngGreenCoat
    );
    apronRib.position.set(0, 0.72, 1.24);
    apronRib.rotation.x = -0.35;
    group.add(apronRib);

    // Flared Curved Front Wheel Mudguard (সামনের মাডগার্ড)
    const frontMudguard = new THREE.Mesh(
      new THREE.CylinderGeometry(
        0.34,
        0.34,
        0.26,
        20,
        1,
        false,
        -0.2,
        Math.PI + 0.4
      ).rotateZ(Math.PI / 2),
      cngGreenCoat
    );
    frontMudguard.position.set(0, 0.34, 1.28);
    frontMudguard.castShadow = true;
    group.add(frontMudguard);

    // Rear Curved Wheel Fenders
    [-0.74, 0.74].forEach((fx) => {
      const rearFender = new THREE.Mesh(
        new THREE.CylinderGeometry(
          0.35,
          0.35,
          0.24,
          18,
          1,
          false,
          0,
          Math.PI
        ).rotateZ(Math.PI / 2),
        darkRubberMat
      );
      rearFender.position.set(fx, 0.34, -0.86);
      group.add(rearFender);
    });

    // 3. Slanted Sheet-Metal Windshield Cowl & Laminated Curved Glass Windshield
    const cowlFrame = new THREE.Mesh(
      new THREE.BoxGeometry(1.34, 0.72, 0.07),
      cngGreenCoat
    );
    cowlFrame.position.set(0, 1.28, 0.82);
    cowlFrame.rotation.x = -0.32;
    group.add(cowlFrame);

    const windshieldGlass = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, 0.56, 0.09),
      new THREE.MeshPhysicalMaterial({
        color: '#bae6fd',
        transparent: true,
        opacity: 0.52,
        roughness: 0.04,
        metalness: 0.15,
        clearcoat: 1.0,
      })
    );
    windshieldGlass.position.set(0, 1.3, 0.83);
    windshieldGlass.rotation.x = -0.32;
    group.add(windshieldGlass);

    // Wiper motor box & angled wiper arm
    const wiperMotor = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.1, 0.08),
      darkRubberMat
    );
    wiperMotor.position.set(0, 1.02, 0.94);
    group.add(wiperMotor);

    const wiperArm = new THREE.Mesh(
      new THREE.BoxGeometry(0.025, 0.48, 0.025),
      darkRubberMat
    );
    wiperArm.position.set(0.08, 1.26, 0.88);
    wiperArm.rotation.z = 0.28;
    wiperArm.rotation.x = -0.32;
    group.add(wiperArm);

    // Left & Right Stalk Side-View Mirrors (সিএনজি লুকিং গ্লাস)
    [-0.72, 0.72].forEach((mx) => {
      const stalk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.012, 0.26, 8).rotateZ(
          mx > 0 ? -0.6 : 0.6
        ),
        darkRubberMat
      );
      stalk.position.set(mx, 1.24, 0.86);
      group.add(stalk);

      const mirrorHead = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.1, 0.04),
        cageSteelMat
      );
      mirrorHead.position.set(mx * 1.14, 1.3, 0.86);
      group.add(mirrorHead);
    });

    // 4. Curved Arched Tarpaulin Canopy Roof (বাঁকানো ত্রিপলের ছাদ)
    const roofCurveShape = new THREE.Shape();
    roofCurveShape.moveTo(-1.22, 1.54);
    roofCurveShape.quadraticCurveTo(-1.18, 1.78, -0.82, 1.82);
    roofCurveShape.lineTo(0.42, 1.82);
    roofCurveShape.quadraticCurveTo(0.68, 1.8, 0.74, 1.62);
    roofCurveShape.lineTo(0.66, 1.58);
    roofCurveShape.quadraticCurveTo(0.58, 1.72, 0.38, 1.73);
    roofCurveShape.lineTo(-0.8, 1.73);
    roofCurveShape.quadraticCurveTo(-1.08, 1.7, -1.12, 1.52);
    roofCurveShape.closePath();

    const roofGeo = new THREE.ExtrudeGeometry(roofCurveShape, {
      depth: 1.38,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.04,
      bevelSegments: 4,
    });
    roofGeo.rotateY(Math.PI / 2);
    roofGeo.translate(-0.69, 0, 0);

    const canopyRoof = new THREE.Mesh(roofGeo, canvasRoofMat);
    canopyRoof.castShadow = true;
    group.add(canopyRoof);

    // Yellow front roof visor band with Bangla blessing
    const visorBand = new THREE.Mesh(
      new THREE.BoxGeometry(1.34, 0.11, 0.06),
      yellowTrimMat
    );
    visorBand.position.set(0, 1.64, 0.72);
    group.add(visorBand);

    // 5. Authentic Dhaka CNG Wire-Mesh Security Cage Doors (সবুজ সিএনজির লোহার খাঁচা)
    [-0.72, 0.72].forEach((sideX) => {
      // Vertical steel pillars
      [-1.08, -0.45, 0.18, 0.62].forEach((pz) => {
        const pillar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.02, 0.02, 0.88, 8),
          cageSteelMat
        );
        pillar.position.set(sideX, 1.28, pz);
        group.add(pillar);
      });

      // Vertical & cross wire-mesh grille bars inside the door opening
      for (let i = 0; i < 8; i++) {
        const barV = new THREE.Mesh(
          new THREE.CylinderGeometry(0.011, 0.011, 0.78, 6),
          cageSteelMat
        );
        barV.position.set(sideX, 1.28, -0.98 + i * 0.22);
        group.add(barV);
      }
      [0.96, 1.16, 1.36, 1.54].forEach((by) => {
        const barH = new THREE.Mesh(
          new THREE.BoxGeometry(0.022, 0.022, 1.72),
          cageSteelMat
        );
        barH.position.set(sideX, by, -0.22);
        group.add(barH);
      });
    });

    // 6. Detailed Interior: Handlebar Steering Column, Driver Seat, Quilted Rear Bench & 3D Human Driver
    const steeringPost = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.035, 0.68, 8),
      darkRubberMat
    );
    steeringPost.position.set(0, 0.78, 0.76);
    steeringPost.rotation.x = -0.35;
    group.add(steeringPost);

    const handlebars = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 0.62, 8).rotateZ(Math.PI / 2),
      cageSteelMat
    );
    handlebars.position.set(0, 1.06, 0.64);
    group.add(handlebars);

    const driverSeat = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.16, 0.42),
      darkRubberMat
    );
    driverSeat.position.set(0, 0.66, 0.32);
    group.add(driverSeat);

    const passengerBench = new THREE.Mesh(
      new THREE.BoxGeometry(1.24, 0.22, 0.52),
      new THREE.MeshStandardMaterial({ color: '#7f1d1d', roughness: 0.6 })
    );
    passengerBench.position.set(0, 0.7, -0.62);
    group.add(passengerBench);

    const passengerBackrest = new THREE.Mesh(
      new THREE.BoxGeometry(1.24, 0.48, 0.14),
      new THREE.MeshStandardMaterial({ color: '#991b1b', roughness: 0.6 })
    );
    passengerBackrest.position.set(0, 1.02, -0.88);
    group.add(passengerBackrest);

    // Real 3D Human GLB CNG Driver sitting inside the cockpit (traffic only)
    if (hasDriver) {
      ensureModelLoaded('readyplayerme1', (gltf) => {
        if (!hasDriver || group.userData?.isPlayerDriven || group.userData?.noDriver) return;
        try {
          const driver = SkeletonUtils.clone(gltf.scene);
          driver.name = 'npc_driver';
          driver.scale.setScalar(0.72);
          driver.position.set(0, -0.06, 0.26);

          const bones: Record<string, THREE.Bone> = {};
          driver.traverse((c) => {
            if (c.name === 'Mesh' || c.name === 'Wolf3D_Headwear') {
              c.visible = false;
            }
            if ((c as THREE.Mesh).isMesh) {
              const m = c as THREE.Mesh;
              if (m.name === 'Wolf3D_Outfit_Top') {
                applyModernGarmentTexture(m, '/textures/modern_street_jacket.png');
              } else if (m.name === 'Wolf3D_Outfit_Bottom') {
                applyModernGarmentTexture(m, '/textures/modern_denim_bottom.png');
              } else if (m.name === 'Wolf3D_Outfit_Footwear') {
                applyModernGarmentTexture(m, '/textures/modern_sneakers.png');
              }
            }
            if ((c as THREE.Bone).isBone) {
              bones[c.name.replace(/^mixamorig[:_]?/, '')] = c as THREE.Bone;
            }
          });

          const rig: CharacterLimbs = {
            group: driver as THREE.Group,
            leftLeg: new THREE.Object3D(),
            rightLeg: new THREE.Object3D(),
            leftArm: new THREE.Object3D(),
            rightArm: new THREE.Object3D(),
            head: new THREE.Object3D(),
            weaponMesh: new THREE.Group(),
            rpmRig: {
              phase: 0,
              leftUpLeg: bones.LeftUpLeg ? { bone: bones.LeftUpLeg, rest: bones.LeftUpLeg.quaternion.clone() } : undefined,
              rightUpLeg: bones.RightUpLeg ? { bone: bones.RightUpLeg, rest: bones.RightUpLeg.quaternion.clone() } : undefined,
              leftLeg: bones.LeftLeg ? { bone: bones.LeftLeg, rest: bones.LeftLeg.quaternion.clone() } : undefined,
              rightLeg: bones.RightLeg ? { bone: bones.RightLeg, rest: bones.RightLeg.quaternion.clone() } : undefined,
              leftFoot: bones.LeftFoot ? { bone: bones.LeftFoot, rest: bones.LeftFoot.quaternion.clone() } : undefined,
              rightFoot: bones.RightFoot ? { bone: bones.RightFoot, rest: bones.RightFoot.quaternion.clone() } : undefined,
              leftArm: bones.LeftArm ? { bone: bones.LeftArm, rest: bones.LeftArm.quaternion.clone() } : undefined,
              rightArm: bones.RightArm ? { bone: bones.RightArm, rest: bones.RightArm.quaternion.clone() } : undefined,
              leftForeArm: bones.LeftForeArm ? { bone: bones.LeftForeArm, rest: bones.LeftForeArm.quaternion.clone() } : undefined,
              rightForeArm: bones.RightForeArm ? { bone: bones.RightForeArm, rest: bones.RightForeArm.quaternion.clone() } : undefined,
              spine: bones.Spine ? { bone: bones.Spine, rest: bones.Spine.quaternion.clone() } : undefined,
            },
          };
          setDrivingPose(rig, 'cng', 0, 0, 0, 0.016);

          group.add(driver);
        } catch {}
      });
    }

    // 7. Authentic Bajaj RE Matte Black Front Mask with Twin Round Headlights, RE Crest & CNG Sticker
    const blackMask = new THREE.Mesh(
      new THREE.BoxGeometry(1.12, 0.34, 0.14),
      new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.55, metalness: 0.15 })
    );
    blackMask.position.set(0, 0.78, 1.32);
    group.add(blackMask);

    // Twin left & right round Bajaj RE headlights
    [-0.38, 0.38].forEach((hx) => {
      const bezel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.115, 0.125, 0.1, 18).rotateX(Math.PI / 2),
        cageSteelMat
      );
      bezel.position.set(hx, 0.78, 1.36);
      const lens = new THREE.Mesh(
        new THREE.SphereGeometry(0.1, 14, 14),
        new THREE.MeshBasicMaterial({ color: '#fef9c3' })
      );
      lens.scale.set(1, 1, 0.42);
      lens.position.set(hx, 0.78, 1.405);
      group.add(bezel, lens);
    });

    // Central silver RE emblem + white hexagonal CNG badge + windshield wiper
    const reBadge = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.14, 0.04),
      cageSteelMat
    );
    reBadge.position.set(0, 0.79, 1.39);
    const cngSticker = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, 0.02, 6).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#ffffff' })
    );
    cngSticker.position.set(0.32, 0.54, 1.36);
    group.add(reBadge, cngSticker);

    [-0.44, 0.44].forEach((ix) => {
      const indPod = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.075, 0.06),
        new THREE.MeshBasicMaterial({ color: '#f59e0b' })
      );
      indPod.position.set(ix, 0.98, 1.32);
      group.add(indPod);

      const tailLamp = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.12, 0.06),
        new THREE.MeshBasicMaterial({ color: '#ef4444' })
      );
      tailLamp.position.set(ix, 0.58, -1.24);
      group.add(tailLamp);
    });

    const rearBumper = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 1.44, 10).rotateZ(Math.PI / 2),
      cageSteelMat
    );
    rearBumper.position.set(0, 0.34, -1.26);
    group.add(rearBumper);

    const plateTex = createBanglaNumberPlateTexture(
      `ঢাকা মেট্রো-থ ১১-${4210 + (seed % 9) * 73}`,
      true
    );
    const rearPlate = new THREE.Mesh(
      new THREE.PlaneGeometry(0.46, 0.18),
      new THREE.MeshBasicMaterial({ map: plateTex, side: THREE.DoubleSide })
    );
    rearPlate.position.set(0, 0.52, -1.25);
    rearPlate.rotation.y = Math.PI;
    group.add(rearPlate);

    // Baper Rasta-inspired Bangla Rickshaw-Art Backboard & LED Accent Strip
    const slogans = ['সুপারহিট! বাপের রাস্তা', 'মায়ের দোয়া — চলাচল', 'চাপ নিও না, সাইড দেও!'];
    const slogan = slogans[Math.abs(seed) % slogans.length];
    const artCanvas = document.createElement('canvas');
    artCanvas.width = 256;
    artCanvas.height = 64;
    const actx = artCanvas.getContext('2d');
    if (actx) {
      actx.fillStyle = '#991b1b';
      actx.fillRect(0, 0, 256, 64);
      actx.strokeStyle = '#facc15';
      actx.lineWidth = 4;
      actx.strokeRect(3, 3, 250, 58);
      actx.fillStyle = '#fef08a';
      actx.font = 'bold 20px sans-serif';
      actx.textAlign = 'center';
      actx.textBaseline = 'middle';
      actx.fillText(slogan, 128, 33);
    }
    const artTex = new THREE.CanvasTexture(artCanvas);
    artTex.colorSpace = THREE.SRGBColorSpace;
    const artBoard = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.24),
      new THREE.MeshBasicMaterial({ map: artTex, side: THREE.DoubleSide })
    );
    artBoard.position.set(0, 1.04, -1.26);
    artBoard.rotation.y = Math.PI;
    const ledStrip = new THREE.Mesh(
      new THREE.BoxGeometry(1.06, 0.04, 0.04),
      new THREE.MeshBasicMaterial({ color: Math.abs(seed) % 2 === 0 ? '#f43f5e' : '#22d3ee' })
    );
    ledStrip.position.set(0, 1.2, -1.24);
    group.add(artBoard, ledStrip);

    // Chrome side rearview mirrors on CNG windshield pillars
    [-0.68, 0.68].forEach((mx) => {
      const mirrorArm = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.03, 0.03),
        cageSteelMat
      );
      mirrorArm.position.set(mx, 1.38, 0.82);
      const mirrorHead = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.11, 0.05),
        cageSteelMat
      );
      mirrorHead.position.set(mx + (mx > 0 ? 0.06 : -0.06), 1.4, 0.82);
      group.add(mirrorArm, mirrorHead);
    });

    group.add(createCngScooterWheel(0, 0.32, 1.28));
    group.add(createCngScooterWheel(-0.74, 0.32, -0.86));
    group.add(createCngScooterWheel(0.74, 0.32, -0.86));

    polishVehiclePBR(group);
    return group;
  }

  if (type === 'rickshaw' && Math.abs(seed) % 3 === 2) {
    // CREAM & MAROON ELECTRIC EASYBIKE / AUTO-RICKSHAW (ইজি-বাইক / ব্যাটারি রিকশা)
    const creamMat = new THREE.MeshPhysicalMaterial({
      color: '#fefce8',
      roughness: 0.2,
      metalness: 0.12,
      clearcoat: 0.92,
      clearcoatRoughness: 0.06,
    });
    const maroonMat = new THREE.MeshPhysicalMaterial({
      color: '#7f1d1d',
      roughness: 0.26,
      metalness: 0.18,
      clearcoat: 0.85,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#0f172a',
      transparent: true,
      opacity: 0.35,
      roughness: 0.02,
      clearcoat: 1.0,
      envMapIntensity: 2.0,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      metalness: 0.9,
      roughness: 0.14,
    });

    // 3 Small 10-inch alloy Easybike wheels
    group.add(createCngScooterWheel(0, 0.3, 1.24));
    group.add(createCngScooterWheel(-0.68, 0.3, -0.88));
    group.add(createCngScooterWheel(0.68, 0.3, -0.88));

    // Maroon lower floorboard chassis + cream front nose cowling + front mudguard
    const floorPan = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.14, 2.35), maroonMat);
    floorPan.position.set(0, 0.36, 0.02);
    floorPan.castShadow = true;
    const frontCowl = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.72, 0.56), creamMat);
    frontCowl.position.set(0, 0.74, 1.12);
    frontCowl.castShadow = true;
    const frontFender = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.32, 0.22, 16, 1, false, -0.2, Math.PI * 0.75).rotateZ(Math.PI / 2),
      creamMat
    );
    frontFender.position.set(0, 0.34, 1.24);
    group.add(floorPan, frontCowl, frontFender);

    // Wide wrap-around crystal LED headlight bar + wiper
    const ledHeadlightBar = new THREE.Mesh(
      new THREE.BoxGeometry(1.06, 0.16, 0.08),
      new THREE.MeshBasicMaterial({ color: '#fef9c3' })
    );
    ledHeadlightBar.position.set(0, 0.92, 1.38);
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.42, 0.02), new THREE.MeshStandardMaterial({ color: '#0f172a' }));
    wiper.position.set(-0.08, 1.28, 1.26);
    wiper.rotation.z = -0.35;
    group.add(ledHeadlightBar, wiper);

    // Panoramic curved windshield + maroon pillars + molded roof canopy + rear window frame
    const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.88), glassMat);
    windshield.position.set(0, 1.48, 1.16);
    windshield.rotation.x = -0.26;
    [-0.58, 0.58].forEach((px) => {
      const fPillar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.98, 0.1), maroonMat);
      fPillar.position.set(px, 1.48, 1.14);
      fPillar.rotation.x = -0.26;
      const rPillar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.36, 0.12), creamMat);
      rPillar.position.set(px, 1.22, -1.08);
      group.add(fPillar, rPillar);
    });
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.12, 2.28), maroonMat);
    roof.position.set(0, 1.94, -0.02);
    roof.castShadow = true;
    const rearPanel = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.62, 0.14), creamMat);
    rearPanel.position.set(0, 0.72, -1.06);
    const rearWinFrame = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.44, 0.08), maroonMat);
    rearWinFrame.position.set(0, 1.56, -1.1);
    const rearWinGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.28), glassMat);
    rearWinGlass.position.set(0, 1.56, -1.145);
    rearWinGlass.rotation.y = Math.PI;
    group.add(windshield, roof, rearPanel, rearWinFrame, rearWinGlass);

    // Cream driver pedestal + maroon cushioned driver & rear passenger seats + handlebars
    const driverBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.44), creamMat);
    driverBox.position.set(0, 0.62, 0.34);
    const driverSeat = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.12, 0.42), maroonMat);
    driverSeat.position.set(0, 0.88, 0.34);
    const driverBack = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.28, 0.1), maroonMat);
    driverBack.position.set(0, 1.06, 0.16);
    const rearSeat = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.16, 0.48), maroonMat);
    rearSeat.position.set(0, 0.76, -0.78);
    const rearBack = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.44, 0.12), maroonMat);
    rearBack.position.set(0, 1.06, -0.98);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.56, 8).rotateZ(Math.PI / 2), chromeMat);
    bar.position.set(0, 1.1, 0.86);
    group.add(driverBox, driverSeat, driverBack, rearSeat, rearBack, bar);

    polishVehiclePBR(group);
    return group;
  }

  if (type === 'rickshaw') {
    // AUTHENTIC BANGLADESHI CYCLE RICKSHAW (বাংলাদেশি রিকশা) matching traditional yellow/teal floral art,
    // red diamond bicycle frame, teal-blue mudguards, red embroidered seat, and scalloped hood valance.
    const artTex = createRickshawArtTexture(seed);
    const hoodMat = new THREE.MeshStandardMaterial({
      map: artTex,
      color: '#fde047',
      roughness: 0.38,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });
    const innerTealMat = new THREE.MeshStandardMaterial({
      color: '#0f766e',
      roughness: 0.52,
      side: THREE.DoubleSide,
    });
    const mudguardTealMat = new THREE.MeshPhysicalMaterial({
      color: '#0284c7',
      metalness: 0.35,
      roughness: 0.22,
      clearcoat: 0.88,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      metalness: 0.92,
      roughness: 0.15,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#facc15',
      metalness: 0.85,
      roughness: 0.22,
    });
    const bambooMat = new THREE.MeshStandardMaterial({
      color: '#b91c1c',
      roughness: 0.45,
    });
    const framePaintMat = new THREE.MeshStandardMaterial({
      color: '#b91c1c',
      metalness: 0.45,
      roughness: 0.28,
    });
    const seatMat = new THREE.MeshStandardMaterial({
      color: '#dc2626',
      roughness: 0.42,
    });

    // 1. 3 Realistic Wire-Spoked Bicycle/Rickshaw Wheels
    const frontWheel = createSpokedRickshawWheel(0.41);
    frontWheel.position.set(0, 0.48, 1.12);
    group.add(frontWheel);

    const rearWheelL = createSpokedRickshawWheel(0.42);
    rearWheelL.position.set(-0.7, 0.49, -0.78);
    group.add(rearWheelL);

    const rearWheelR = createSpokedRickshawWheel(0.42);
    rearWheelR.position.set(0.7, 0.49, -0.78);
    group.add(rearWheelR);

    // Teal-blue curved painted mudguards over all 3 wheels
    [-0.7, 0.7].forEach((wx) => {
      const fender = new THREE.Mesh(
        new THREE.CylinderGeometry(
          0.45,
          0.45,
          0.11,
          20,
          1,
          false,
          -0.2,
          Math.PI + 0.4
        ).rotateZ(Math.PI / 2),
        mudguardTealMat
      );
      fender.position.set(wx, 0.5, -0.78);
      group.add(fender);
    });
    const frontFender = new THREE.Mesh(
      new THREE.CylinderGeometry(
        0.44,
        0.44,
        0.09,
        18,
        1,
        false,
        0,
        Math.PI
      ).rotateZ(Math.PI / 2),
      mudguardTealMat
    );
    frontFender.position.set(0, 0.49, 1.12);
    group.add(frontFender);

    // 2. Tubular Diamond Bicycle Frame, Rear Leaf-Spring Axle, Chainring & Handlebars
    const rearAxle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 1.42, 10).rotateZ(Math.PI / 2),
      chromeMat
    );
    rearAxle.position.set(0, 0.42, -0.78);
    group.add(rearAxle);

    // Load real 3D GLTF Bicycle frame/pedals/handlebars from /models/bike.gltf
    ensureModelLoaded('bike_gltf', (gltf) => {
      try {
        const bikeClone = gltf.scene.clone(true);
        // Hide the built-in 2 wheels of bike.gltf so our 3 spoked tricycle wheels spin cleanly
        bikeClone.traverse((node) => {
          if (
            node.name.startsWith('B_') ||
            node.name.startsWith('F_') ||
            node.name.startsWith('Break')
          ) {
            node.visible = false;
          }
          if ((node as THREE.Mesh).isMesh) {
            node.castShadow = true;
          }
        });
        bikeClone.rotation.y = -Math.PI / 2;
        bikeClone.scale.setScalar(0.38);
        bikeClone.position.set(0, 0.85, 0.36);
        group.add(bikeClone);
      } catch {}
    });

    // Tubular steel frame tubes, steering fork, handlebars & brass rickshaw bell
    const headTube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 0.72, 10),
      framePaintMat
    );
    headTube.position.set(0, 0.86, 0.96);
    headTube.rotation.x = -0.24;
    group.add(headTube);

    const downTube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.92, 10),
      framePaintMat
    );
    downTube.position.set(0, 0.68, 0.56);
    downTube.rotation.x = 1.05;
    group.add(downTube);

    const topTube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 0.78, 10).rotateX(Math.PI / 2),
      framePaintMat
    );
    topTube.position.set(0, 0.92, 0.56);
    group.add(topTube);

    const seatPost = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.022, 0.58, 10),
      chromeMat
    );
    seatPost.position.set(0, 0.72, 0.18);
    seatPost.rotation.x = -0.2;
    group.add(seatPost);

    const bikeSaddle = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.07, 0.28),
      new THREE.MeshStandardMaterial({ color: '#1c1917', roughness: 0.7 })
    );
    bikeSaddle.position.set(0, 1.02, 0.12);
    group.add(bikeSaddle);

    const chainGuard = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.18, 0.88),
      hoodMat
    );
    chainGuard.position.set(0.11, 0.45, -0.28);
    group.add(chainGuard);

    const handlebar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.68, 10).rotateZ(Math.PI / 2),
      chromeMat
    );
    handlebar.position.set(0, 1.22, 0.88);
    group.add(handlebar);

    // Brass Dhaka Rickshaw Bell (টুংটাং রিকশার ঘণ্টা) + Round Chrome Headlight
    const bell = new THREE.Mesh(
      new THREE.SphereGeometry(0.042, 12, 12),
      brassMat
    );
    bell.position.set(0.22, 1.25, 0.88);
    const rickHeadlight = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.05, 0.09, 14).rotateX(Math.PI / 2),
      chromeMat
    );
    rickHeadlight.position.set(0, 1.04, 1.04);
    const rickHeadLens = new THREE.Mesh(
      new THREE.CircleGeometry(0.058, 12),
      new THREE.MeshBasicMaterial({ color: '#fef9c3' })
    );
    rickHeadLens.position.set(0, 1.04, 1.088);
    group.add(bell, rickHeadlight, rickHeadLens);

    // 3. Sculpted Passenger Carriage: Angled Footboard, Quilted Velvet Sofa & Curved Armrests
    const footboard = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, 0.08, 0.72),
      hoodMat
    );
    footboard.position.set(0, 0.54, -0.34);
    footboard.rotation.x = 0.12;
    group.add(footboard);

    const underSeatBox = new THREE.Mesh(
      new THREE.BoxGeometry(1.16, 0.28, 0.56),
      hoodMat
    );
    underSeatBox.position.set(0, 0.64, -0.78);
    group.add(underSeatBox);

    const seatCushion = new THREE.Mesh(
      new THREE.BoxGeometry(1.14, 0.16, 0.54),
      seatMat
    );
    seatCushion.position.set(0, 0.84, -0.78);
    group.add(seatCushion);

    const backrestCushion = new THREE.Mesh(
      new THREE.BoxGeometry(1.12, 0.48, 0.14),
      seatMat
    );
    backrestCushion.position.set(0, 1.14, -1.02);
    backrestCushion.rotation.x = -0.1;
    group.add(backrestCushion);

    // 4. Curved Accordion Folding Bamboo & Painted Rexine Rickshaw Hood (ভাঁজ করা রিকশার হুড)
    const hoodArchShape = new THREE.Shape();
    hoodArchShape.moveTo(-1.12, 0.92);
    hoodArchShape.quadraticCurveTo(-1.18, 1.65, -0.88, 1.98);
    hoodArchShape.quadraticCurveTo(-0.52, 2.18, -0.18, 1.92);
    hoodArchShape.lineTo(-0.24, 1.84);
    hoodArchShape.quadraticCurveTo(-0.54, 2.06, -0.82, 1.88);
    hoodArchShape.quadraticCurveTo(-1.06, 1.58, -1.02, 0.92);
    hoodArchShape.closePath();

    const hoodArchGeo = new THREE.ExtrudeGeometry(hoodArchShape, {
      depth: 1.24,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 4,
    });
    hoodArchGeo.rotateY(-Math.PI / 2);
    hoodArchGeo.translate(0.62, 0, 0);

    const curvedHood = new THREE.Mesh(hoodArchGeo, hoodMat);
    curvedHood.castShadow = true;
    group.add(curvedHood);

    // Teal-and-yellow lattice waist trim + framed side peep windows + diagonal red hood struts
    [-0.61, 0.61].forEach((sx) => {
      const sidePanel = new THREE.Mesh(
        new THREE.CircleGeometry(0.54, 18, 0, Math.PI * 0.88),
        hoodMat
      );
      sidePanel.rotation.y = Math.PI / 2;
      sidePanel.position.set(sx, 1.46, -0.72);
      group.add(sidePanel);

      const waistBand = new THREE.Mesh(
        new THREE.BoxGeometry(0.03, 0.14, 0.96),
        innerTealMat
      );
      waistBand.position.set(sx * 1.02, 0.82, -0.72);
      group.add(waistBand);

      const frontStrut = new THREE.Mesh(
        new THREE.CylinderGeometry(0.015, 0.015, 0.92, 8),
        bambooMat
      );
      frontStrut.position.set(sx * 0.98, 1.42, -0.34);
      frontStrut.rotation.x = -0.38;
      group.add(frontStrut);

      // Brass Peacock/Heart Medallion on each side of the hood
      const medallion = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.14, 0.03, 16).rotateZ(Math.PI / 2),
        brassMat
      );
      medallion.position.set(sx * 1.03, 1.48, -0.74);
      group.add(medallion);

      // Diagonal red/bamboo folding struts
      [-0.3, 0.1, 0.45].forEach((ang) => {
        const rib = new THREE.Mesh(
          new THREE.CylinderGeometry(0.012, 0.012, 0.85, 6),
          bambooMat
        );
        rib.position.set(sx * 0.96, 1.38, -0.82);
        rib.rotation.x = ang;
        group.add(rib);
      });
    });

    // Red-and-white scalloped valance fringe (ঝালর) hanging from the top of the rickshaw hood
    const valance = new THREE.Mesh(
      new THREE.BoxGeometry(1.26, 0.14, 0.04),
      new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.65 })
    );
    valance.position.set(0, 1.86, -0.2);
    group.add(valance);

    // Hand-Painted Bangladeshi Rickshaw Art Rear Tin Plate (রিকশা পেইন্টিং প্লেট)
    const rearArtPanel = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, 0.78, 0.04),
      hoodMat
    );
    rearArtPanel.position.set(0, 1.18, -1.14);
    group.add(rearArtPanel);

    // 5. Real 3D Human GLB Rickshaw Puller in Checkered Bangladeshi Lungi gripping handlebars (traffic only)
    if (hasDriver) {
      ensureModelLoaded('readyplayerme1', (gltf) => {
        if (!hasDriver || group.userData?.isPlayerDriven || group.userData?.noDriver) return;
        try {
          const puller = SkeletonUtils.clone(gltf.scene);
          puller.name = 'npc_driver';
          puller.scale.setScalar(0.88);
          puller.position.set(0, 0.22, 0.34);
          const lungiTex = createLungiPatternTexture('#1e3a8a', '#facc15');
          const reachQuat = new THREE.Quaternion()
            .setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.32)
            .multiply(
              new THREE.Quaternion().setFromAxisAngle(
                new THREE.Vector3(0, 0, 1),
                -0.68
              )
            );
          puller.traverse((c) => {
            if (c.name === 'Mesh' || c.name === 'Wolf3D_Headwear') {
              c.visible = false;
            }
            if (c.name === 'LeftArm' || c.name === 'RightArm') {
              c.quaternion.multiply(reachQuat);
            }
            if ((c as THREE.Mesh).isMesh) {
              const m = c as THREE.Mesh;
              if (m.name === 'Wolf3D_Outfit_Bottom') {
                m.material = new THREE.MeshStandardMaterial({
                  map: lungiTex,
                  roughness: 0.65,
                });
              } else if (m.name === 'Wolf3D_Outfit_Top') {
                const mat = (
                  m.material as THREE.MeshStandardMaterial
                ).clone() as THREE.MeshStandardMaterial;
                mat.color.set('#d97706');
                m.material = mat;
              }
            }
          });
          group.add(puller);
        } catch {}
      });
    }

    return group;
  }

  if (type === 'pickup') {
    // SCULPTED 3D DHAKA DOUBLE-CAB 4x4 PICKUP TRUCK (Toyota Hilux / Tata Xenon Style)
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: customColor || '#0284c7',
      metalness: 0.38,
      roughness: 0.24,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    });
    const chassisMat = new THREE.MeshStandardMaterial({
      color: '#0f172a',
      roughness: 0.78,
      metalness: 0.35,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      metalness: 0.92,
      roughness: 0.12,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#0f172a',
      transparent: true,
      opacity: 0.62,
      metalness: 0.35,
      roughness: 0.06,
      reflectivity: 0.9,
    });

    // Side-profile ExtrudeGeometry silhouette in XY then rotated onto YZ along +Z forward
    const pShape = new THREE.Shape();
    pShape.moveTo(-2.45, 0.42); // Rear bumper bottom
    pShape.lineTo(2.42, 0.42);  // Front bumper bottom
    pShape.lineTo(2.46, 0.88);  // Grille top
    pShape.lineTo(1.52, 1.06);  // Hood cowl
    pShape.lineTo(0.88, 1.72);  // Raked windshield top
    pShape.lineTo(-0.38, 1.72); // Double-cab roofline
    pShape.lineTo(-0.56, 1.12); // Cab back window transition
    pShape.lineTo(-2.45, 1.12); // Cargo bed rail top
    pShape.closePath();

    const bodyGeo = new THREE.ExtrudeGeometry(pShape, {
      depth: 1.88,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.045,
      bevelThickness: 0.045,
    });
    bodyGeo.translate(0, 0, -0.94);
    bodyGeo.rotateY(-Math.PI / 2);
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    group.add(bodyMesh);

    // Lower 4x4 Steel Frame, Side Steps & Sculpted Fender Flares
    const frameSlab = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.24, 4.78), chassisMat);
    frameSlab.position.set(0, 0.40, -0.02);
    group.add(frameSlab);

    [-1.0, 1.0].forEach((sx) => {
      const stepBar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 1.75), chassisMat);
      stepBar.position.set(sx, 0.36, 0.25);
      group.add(stepBar);

      [1.48, -1.48].forEach((fz) => {
        const arch = new THREE.Mesh(
          new THREE.TorusGeometry(0.46, 0.085, 8, 16, Math.PI).rotateY(Math.PI / 2),
          chassisMat
        );
        arch.position.set(sx * 0.94, 0.46, fz);
        group.add(arch);
      });

      // Side Cabin Windows, B-pillar & Wing Mirrors
      const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.48, 1.32), glassMat);
      sideGlass.position.set(sx * 0.96, 1.36, 0.22);
      group.add(sideGlass);
      const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.52, 0.12), chassisMat);
      bPillar.position.set(sx * 0.965, 1.36, 0.18);
      group.add(bPillar);
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.11), chassisMat);
      mirror.position.set(sx * 1.06, 1.18, 0.92);
      group.add(mirror);
    });

    // Front Slatted Chrome Radiator Grille & Xenon Headlights
    const grilleSurround = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.36, 0.10), chromeMat);
    grilleSurround.position.set(0, 0.80, 2.47);
    group.add(grilleSurround);
    for (let g = -0.10; g <= 0.10; g += 0.10) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.04, 0.12), chassisMat);
      slat.position.set(0, 0.80 + g, 2.48);
      group.add(slat);
    }

    const headMat = new THREE.MeshBasicMaterial({ color: '#fef9c3' });
    const tailMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
    const amberMat = new THREE.MeshBasicMaterial({ color: '#f59e0b' });
    [-0.78, 0.78].forEach((lx) => {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.08), headMat);
      hl.name = 'accent_headlight';
      hl.position.set(lx, 0.84, 2.46);
      group.add(hl);

      const fog = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.06, 10).rotateX(Math.PI / 2), headMat);
      fog.position.set(lx * 0.88, 0.54, 2.48);
      group.add(fog);

      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.34, 0.08), tailMat);
      tl.name = 'accent_taillight';
      tl.position.set(lx * 1.12, 0.86, -2.47);
      group.add(tl);
    });

    // Raked Front Windshield & Rear Cab Glass
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.68, 0.06), glassMat);
    windshield.position.set(0, 1.38, 1.19);
    windshield.rotation.x = -0.68;
    group.add(windshield);

    const rearWin = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.48, 0.06), glassMat);
    rearWin.position.set(0, 1.40, -0.46);
    rearWin.rotation.x = 0.25;
    group.add(rearWin);

    // Open Ribbed Cargo Bed Interior + Chrome Roll Bar + Utility Cargo Crates
    const bedLiner = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.36, 1.72), chassisMat);
    bedLiner.position.set(0, 1.00, -1.48);
    group.add(bedLiner);

    const rollArchTop = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.56, 8).rotateZ(Math.PI / 2), chromeMat);
    rollArchTop.position.set(0, 1.68, -0.70);
    group.add(rollArchTop);
    [-0.76, 0.76].forEach((rx) => {
      const upright = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.62, 8), chromeMat);
      upright.position.set(rx, 1.38, -0.70);
      const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.92, 8), chromeMat);
      brace.position.set(rx, 1.38, -1.08);
      brace.rotation.x = -0.72;
      group.add(upright, brace);
    });
    const cabBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 0.14), amberMat);
    cabBeacon.position.set(0, 1.75, -0.05);
    group.add(cabBeacon);

    const crate1 = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 0.45, 0.85),
      new THREE.MeshStandardMaterial({ color: '#92400e', roughness: 0.85 })
    );
    crate1.position.set(-0.22, 1.26, -1.45);
    const tarp = new THREE.Mesh(
      new THREE.BoxGeometry(1.52, 0.24, 0.72),
      new THREE.MeshStandardMaterial({ color: '#1e3a8a', roughness: 0.9 })
    );
    tarp.position.set(0.06, 1.20, -2.02);
    group.add(crate1, tarp);

    // Front & Rear Bangla Number Plates + Bumpers
    const frontBump = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.22, 0.16), chassisMat);
    frontBump.position.set(0, 0.50, 2.48);
    const rearBump = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.22, 0.18), chromeMat);
    rearBump.position.set(0, 0.50, -2.48);
    group.add(frontBump, rearBump);

    const plateStr = `ঢাকা মেট্রো-গ ১৮-${3100 + (seed % 9) * 37}`;
    const pTex = createBanglaNumberPlateTexture(plateStr, false);
    const pMat = new THREE.MeshBasicMaterial({ map: pTex });
    const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.18, 0.04), pMat);
    frontPlate.position.set(0, 0.52, 2.57);
    const rearPlate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.18, 0.04), pMat);
    rearPlate.position.set(0, 0.68, -2.51);
    group.add(frontPlate, rearPlate);

    // 4 Deep-Tread All-Terrain Alloy Wheels (Spinning & Front-Steerable!)
    addWheel(-0.94, 0.40, 1.48, 1.15, true);
    addWheel(0.94, 0.40, 1.48, 1.15, true);
    addWheel(-0.94, 0.40, -1.48, 1.15, false);
    addWheel(0.94, 0.40, -1.48, 1.15, false);

    // 3D Human driver seated in the pickup double-cab
    if (hasDriver) {
      ensureModelLoaded('readyplayerme1', (driverGltf) => {
        if (!hasDriver || group.userData?.isPlayerDriven || group.userData?.noDriver) return;
        try {
          const driver = SkeletonUtils.clone(driverGltf.scene);
          driver.name = 'npc_driver';
          driver.scale.setScalar(0.72);
          driver.position.set(-0.42, 0.22, 0.36);

          const bones: Record<string, THREE.Bone> = {};
          driver.traverse((c) => {
            if (c.name === 'Mesh' || c.name === 'Wolf3D_Headwear') {
              c.visible = false;
            }
            if ((c as THREE.Bone).isBone) {
              bones[c.name.replace(/^mixamorig[:_]?/, '')] = c as THREE.Bone;
            }
          });

          const rig: CharacterLimbs = {
            group: driver as THREE.Group,
            leftLeg: new THREE.Object3D(),
            rightLeg: new THREE.Object3D(),
            leftArm: new THREE.Object3D(),
            rightArm: new THREE.Object3D(),
            head: new THREE.Object3D(),
            weaponMesh: new THREE.Group(),
            rpmRig: {
              phase: 0,
              leftUpLeg: bones.LeftUpLeg ? { bone: bones.LeftUpLeg, rest: bones.LeftUpLeg.quaternion.clone() } : undefined,
              rightUpLeg: bones.RightUpLeg ? { bone: bones.RightUpLeg, rest: bones.RightUpLeg.quaternion.clone() } : undefined,
              leftLeg: bones.LeftLeg ? { bone: bones.LeftLeg, rest: bones.LeftLeg.quaternion.clone() } : undefined,
              rightLeg: bones.RightLeg ? { bone: bones.RightLeg, rest: bones.RightLeg.quaternion.clone() } : undefined,
              leftFoot: bones.LeftFoot ? { bone: bones.LeftFoot, rest: bones.LeftFoot.quaternion.clone() } : undefined,
              rightFoot: bones.RightFoot ? { bone: bones.RightFoot, rest: bones.RightFoot.quaternion.clone() } : undefined,
              leftArm: bones.LeftArm ? { bone: bones.LeftArm, rest: bones.LeftArm.quaternion.clone() } : undefined,
              rightArm: bones.RightArm ? { bone: bones.RightArm, rest: bones.RightArm.quaternion.clone() } : undefined,
              leftForeArm: bones.LeftForeArm ? { bone: bones.LeftForeArm, rest: bones.LeftForeArm.quaternion.clone() } : undefined,
              rightForeArm: bones.RightForeArm ? { bone: bones.RightForeArm, rest: bones.RightForeArm.quaternion.clone() } : undefined,
              spine: bones.Spine ? { bone: bones.Spine, rest: bones.Spine.quaternion.clone() } : undefined,
            },
          };
          setDrivingPose(rig, 'car', 0, 0, 0, 0.016);
          group.add(driver);
        } catch {}
      });
    }

    // 4x4 Chrome Roll Bar + Twin Off-Road Roof Lights + Front Bullbar + Door Panel Gap Seams
    const rollBarMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      metalness: 0.94,
      roughness: 0.14,
    });
    const rollArch = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.08, 0.08), rollBarMat);
    rollArch.position.set(0, 1.82, -0.62);
    [-0.82, 0.82].forEach((rx) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.72, 0.07), rollBarMat);
      post.position.set(rx, 1.46, -0.62);
      group.add(post);
    });
    [-0.36, 0.36].forEach((lx) => {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.1, 12).rotateX(Math.PI / 2), chassisMat);
      pod.position.set(lx, 1.9, -0.62);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.07, 12), new THREE.MeshBasicMaterial({ color: '#fef08a' }));
      lens.position.set(lx, 1.9, -0.565);
      group.add(pod, lens);
    });
    const bullbar = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.24, 0.12), chassisMat);
    bullbar.position.set(0, 0.62, 2.52);
    const seamMat = new THREE.MeshStandardMaterial({ color: '#05070a', roughness: 0.95 });
    [-0.99, 0.99].forEach((sx) => {
      const doorSeam = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.68, 0.015), seamMat);
      doorSeam.position.set(sx, 0.85, 0.28);
      group.add(doorSeam);
    });
    group.add(rollArch, bullbar);

    polishVehiclePBR(group);
    return group;
  }

  if (type === 'bus') {
    // ULTRA-REALISTIC FULLY 3D SCULPTED DHAKA BRTC BUS (বিআরটিসি ঢাকা সিটি বাস)
    // Engineered with true 3D chassis, recessed wheel arches, 3D passenger windows,
    // interior seats & handrails, bi-fold doors, front grille & chrome mirrors.
    const busRedMat = new THREE.MeshPhysicalMaterial({
      color: customColor || '#b91c1c',
      metalness: 0.22,
      roughness: 0.32,
      clearcoat: 0.65,
    });
    const busGreenMat = new THREE.MeshPhysicalMaterial({
      color: '#0f766e',
      metalness: 0.22,
      roughness: 0.32,
      clearcoat: 0.65,
    });
    const goldStripeMat = new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      metalness: 0.45,
      roughness: 0.35,
    });
    const darkChassisMat = new THREE.MeshStandardMaterial({
      color: '#0f172a',
      roughness: 0.85,
    });
    const tintedGlassMat = new THREE.MeshPhysicalMaterial({
      color: '#0f172a',
      transparent: true,
      opacity: 0.58,
      metalness: 0.3,
      roughness: 0.08,
      reflectivity: 0.85,
    });
    const windowFrameMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      metalness: 0.6,
      roughness: 0.4,
    });
    const seatFabricMat = new THREE.MeshStandardMaterial({
      color: '#0284c7',
      roughness: 0.7,
    });
    const chromeRailMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      metalness: 0.88,
      roughness: 0.15,
    });

    // 1. Lower chassis bed & structural underbody
    const underchassis = new THREE.Mesh(
      new THREE.BoxGeometry(2.52, 0.42, 8.8),
      darkChassisMat
    );
    underchassis.position.set(0, 0.44, 0);
    underchassis.castShadow = true;
    group.add(underchassis);

    // 2. Sculpted Lower Emerald Green Skirt with Recessed 3D Wheel Arches
    // Front segment ahead of front wheels (Z: 3.3 to 4.45)
    const skirtFront = new THREE.Mesh(
      new THREE.BoxGeometry(2.62, 0.65, 1.15),
      busGreenMat
    );
    skirtFront.position.set(0, 0.78, 3.87);
    skirtFront.castShadow = true;
    group.add(skirtFront);

    // Mid segment between front and rear wheels (Z: -1.75 to 2.0)
    const skirtMid = new THREE.Mesh(
      new THREE.BoxGeometry(2.62, 0.65, 3.75),
      busGreenMat
    );
    skirtMid.position.set(0, 0.78, 0.12);
    skirtMid.castShadow = true;
    group.add(skirtMid);

    // Rear segment behind rear wheels (Z: -4.45 to -3.35)
    const skirtRear = new THREE.Mesh(
      new THREE.BoxGeometry(2.62, 0.65, 1.1),
      busGreenMat
    );
    skirtRear.position.set(0, 0.78, -3.9);
    skirtRear.castShadow = true;
    group.add(skirtRear);

    // Wheel Arch Lip Trim (curves over front & rear tires)
    [-1.32, 1.32].forEach((sx) => {
      [2.65, -2.55].forEach((wz) => {
        const archTrim = new THREE.Mesh(
          new THREE.BoxGeometry(0.04, 0.22, 1.45),
          darkChassisMat
        );
        archTrim.position.set(sx, 1.05, wz);
        group.add(archTrim);
      });
    });

    // 3. Iconic Dhaka BRTC Golden Yellow Coach Divider Stripe
    [-1.315, 1.315].forEach((sx) => {
      const stripeSide = new THREE.Mesh(
        new THREE.BoxGeometry(0.02, 0.085, 8.8),
        goldStripeMat
      );
      stripeSide.position.set(sx, 1.14, 0);
      group.add(stripeSide);
    });

    // 4. Upper Crimson Red Coachwork Body (waistline to roof)
    // Lower body waistline band beneath windows
    const waistline = new THREE.Mesh(
      new THREE.BoxGeometry(2.62, 0.45, 8.8),
      busRedMat
    );
    waistline.position.set(0, 1.38, 0);
    waistline.castShadow = true;
    group.add(waistline);

    // High-resolution authentic BRTC coachwork banner decals on both sides
    const brtcDecalTex = createBrtcSideDecalTexture(seed);
    [-1.32, 1.32].forEach((sx) => {
      const decalMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(8.5, 0.44),
        new THREE.MeshBasicMaterial({ map: brtcDecalTex, side: THREE.DoubleSide })
      );
      decalMesh.position.set(sx, 1.38, 0);
      decalMesh.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      group.add(decalMesh);
    });

    // Continuous curved roof slab with rounded crown
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(2.64, 0.32, 8.9),
      busRedMat
    );
    roof.position.set(0, 2.92, 0);
    roof.castShadow = true;
    group.add(roof);

    // 5. 3D Window Bay, Pillars and Tinted Glazing Panes
    // Side Window Bands: Left & Right
    [-1.315, 1.315].forEach((sx) => {
      // Continuous dark interior frame backing
      const windowBacking = new THREE.Mesh(
        new THREE.BoxGeometry(0.02, 1.15, 8.6),
        windowFrameMat
      );
      windowBacking.position.set(sx, 2.18, 0);
      group.add(windowBacking);

      // Tinted glass ribbon
      const glassPane = new THREE.Mesh(
        new THREE.PlaneGeometry(8.55, 1.12),
        tintedGlassMat
      );
      glassPane.position.set(sx > 0 ? sx + 0.015 : sx - 0.015, 2.18, 0);
      glassPane.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      group.add(glassPane);

      // Realistic 3D Window Pillars (vertical mullions every ~1.2m)
      for (let i = -3; i <= 3; i++) {
        const pillar = new THREE.Mesh(
          new THREE.BoxGeometry(0.04, 1.16, 0.12),
          busRedMat
        );
        pillar.position.set(sx, 2.18, i * 1.22);
        group.add(pillar);
      }
    });

    // 6. Visible Interior: Rows of Passenger Seats & Handrails inside the bus
    for (let row = -3; row <= 2; row++) {
      const rz = row * 1.25;
      [-0.72, 0.72].forEach((seatX) => {
        // Seat Cushion & Backrest
        const seatBase = new THREE.Mesh(
          new THREE.BoxGeometry(0.65, 0.12, 0.45),
          seatFabricMat
        );
        seatBase.position.set(seatX, 1.28, rz);
        const seatBack = new THREE.Mesh(
          new THREE.BoxGeometry(0.65, 0.52, 0.1),
          seatFabricMat
        );
        seatBack.position.set(seatX, 1.58, rz - 0.18);
        group.add(seatBase, seatBack);
      });
    }

    // Overhead Yellow Straphanger Grab Rails along central aisle
    [-0.22, 0.22].forEach((rx) => {
      const rail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 7.8, 8).rotateX(Math.PI / 2),
        chromeRailMat
      );
      rail.position.set(rx, 2.65, 0);
      group.add(rail);
    });

    // 7. Panoramic Sloped Aerodynamic Front Windshield & Face
    const frontWindshield = new THREE.Mesh(
      new THREE.PlaneGeometry(2.46, 1.28),
      tintedGlassMat
    );
    frontWindshield.position.set(0, 2.22, 4.42);
    frontWindshield.rotation.x = -0.08;
    group.add(frontWindshield);

    // Front Bumper & Low-slung Air Dam
    const frontBumper = new THREE.Mesh(
      new THREE.BoxGeometry(2.72, 0.44, 0.28),
      darkChassisMat
    );
    frontBumper.position.set(0, 0.52, 4.42);
    group.add(frontBumper);

    // Front Radiator Grille with Chrome Trim
    const frontGrille = new THREE.Mesh(
      new THREE.BoxGeometry(1.65, 0.38, 0.08),
      new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.85, roughness: 0.3 })
    );
    frontGrille.position.set(0, 0.94, 4.43);
    group.add(frontGrille);

    // BRTC Chrome Front Logo Badge
    const brtcLogo = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.12, 0.04, 12).rotateX(Math.PI / 2),
      chromeRailMat
    );
    brtcLogo.position.set(0, 0.94, 4.48);
    group.add(brtcLogo);

    // Dual Xenon Headlamp Assemblies with Amber Indicators
    [-0.98, 0.98].forEach((hx) => {
      const hl = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.24, 0.08),
        new THREE.MeshBasicMaterial({ color: '#fef08a' })
      );
      hl.position.set(hx, 0.84, 4.44);
      group.add(hl);

      const ind = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.24, 0.08),
        new THREE.MeshBasicMaterial({ color: '#f59e0b' })
      );
      ind.position.set(hx > 0 ? hx + 0.24 : hx - 0.24, 0.84, 4.44);
      group.add(ind);
    });

    // 8. Illuminated Digital Destination Board (ফার্মগেট ⇄ মতিঝিল)
    const ledSignTex = createNeonSignTexture('ফার্মগেট ⇄ মতিঝিল', 'BRTC AC COMMUTER', '#facc15', '#05070a');
    const routeSign = new THREE.Mesh(
      new THREE.BoxGeometry(2.15, 0.42, 0.1),
      new THREE.MeshBasicMaterial({ map: ledSignTex })
    );
    routeSign.position.set(0, 2.92, 4.42);
    group.add(routeSign);

    // 9. Rear Bus Facade: Rear Window, Vertical Taillight Columns & Emergency Exit Door
    const rearWindshield = new THREE.Mesh(
      new THREE.PlaneGeometry(2.38, 0.98),
      tintedGlassMat
    );
    rearWindshield.position.set(0, 2.28, -4.42);
    rearWindshield.rotation.y = Math.PI;
    group.add(rearWindshield);

    const rearBumper = new THREE.Mesh(
      new THREE.BoxGeometry(2.72, 0.44, 0.28),
      darkChassisMat
    );
    rearBumper.position.set(0, 0.52, -4.42);
    group.add(rearBumper);

    // Vertical Taillights (Red brake, Amber turn, White reverse)
    [-1.02, 1.02].forEach((tx) => {
      const brake = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.28, 0.08),
        new THREE.MeshBasicMaterial({ color: '#ef4444' })
      );
      brake.name = 'accent_taillight';
      brake.position.set(tx, 1.25, -4.44);
      const turn = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.16, 0.08),
        new THREE.MeshBasicMaterial({ color: '#451a03' })
      );
      turn.name = tx < 0 ? 'accent_turn_left' : 'accent_turn_right';
      turn.position.set(tx, 0.98, -4.44);
      group.add(brake, turn);
    });

    // 10. Heavy Duty Chrome Aerodynamic Side View Mirrors
    [-1.42, 1.42].forEach((mx) => {
      const mArm = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.02, 0.42, 8).rotateZ(mx > 0 ? -Math.PI / 4 : Math.PI / 4),
        darkChassisMat
      );
      mArm.position.set(mx > 0 ? mx - 0.12 : mx + 0.12, 2.12, 4.22);
      const mGlass = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.38, 0.18),
        darkChassisMat
      );
      mGlass.position.set(mx, 2.12, 4.28);
      group.add(mArm, mGlass);
    });

    // 11. Rooftop HVAC Conditioning Pods & Air Scoops
    const roofAc = new THREE.Mesh(
      new THREE.BoxGeometry(1.82, 0.34, 3.6),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.35, metalness: 0.2 })
    );
    roofAc.position.set(0, 3.22, 0.4);
    group.add(roofAc);

    const roofHatch = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 0.08, 0.85),
      busRedMat
    );
    roofHatch.position.set(0, 3.12, -2.6);
    group.add(roofHatch);

    // Authentic Bangladeshi Metro Number Plates (ঢাকা মেট্রো-ব ১১-XXXX)
    const busPlateFront = new THREE.Mesh(
      new THREE.PlaneGeometry(0.56, 0.18),
      new THREE.MeshBasicMaterial({
        map: createBanglaNumberPlateTexture(`ঢাকা মেট্রো-ব ১১-${4102 + (seed % 9) * 17}`, false),
        side: THREE.DoubleSide,
      })
    );
    busPlateFront.position.set(0, 0.54, 4.56);
    group.add(busPlateFront);

    const busPlateRear = new THREE.Mesh(
      new THREE.PlaneGeometry(0.56, 0.18),
      new THREE.MeshBasicMaterial({
        map: createBanglaNumberPlateTexture(`ঢাকা মেট্রো-ব ১১-${4102 + (seed % 9) * 17}`, false),
        side: THREE.DoubleSide,
      })
    );
    busPlateRear.position.set(0, 0.54, -4.56);
    busPlateRear.rotation.y = Math.PI;
    group.add(busPlateRear);

    // Heavy-duty commercial bus wheels with dual rear wheels on both sides (Tata / Ashok Leyland layout)
    addWheel(-1.32, 0.48, 2.65, 1.45, true);
    addWheel(1.32, 0.48, 2.65, 1.45, true);
    addWheel(-1.18, 0.48, -2.55, 1.45, false);
    addWheel(-1.42, 0.48, -2.55, 1.45, false);
    addWheel(1.18, 0.48, -2.55, 1.45, false);
    addWheel(1.42, 0.48, -2.55, 1.45, false);

    // Bus driver seated in the elevated front driver cabin (traffic only)
    if (hasDriver) {
      ensureModelLoaded('readyplayerme1', (driverGltf) => {
        if (!hasDriver || group.userData?.isPlayerDriven || group.userData?.noDriver) return;
        try {
          const driver = SkeletonUtils.clone(driverGltf.scene);
          driver.name = 'npc_driver';
          driver.scale.setScalar(0.82);
          driver.position.set(-0.65, 0.92, 3.8);

          const bones: Record<string, THREE.Bone> = {};
          driver.traverse((c) => {
            if (c.name === 'Mesh' || c.name === 'Wolf3D_Headwear') {
              c.visible = false;
            }
            if ((c as THREE.Mesh).isMesh) {
              const m = c as THREE.Mesh;
              if (m.name === 'Wolf3D_Outfit_Top') {
                applyModernGarmentTexture(m, '/textures/modern_street_jacket.png');
              } else if (m.name === 'Wolf3D_Outfit_Bottom') {
                applyModernGarmentTexture(m, '/textures/modern_denim_bottom.png');
              } else if (m.name === 'Wolf3D_Outfit_Footwear') {
                applyModernGarmentTexture(m, '/textures/modern_sneakers.png');
              }
            }
            if ((c as THREE.Bone).isBone) {
              bones[c.name.replace(/^mixamorig[:_]?/, '')] = c as THREE.Bone;
            }
          });

          const rig: CharacterLimbs = {
            group: driver as THREE.Group,
            leftLeg: new THREE.Object3D(),
            rightLeg: new THREE.Object3D(),
            leftArm: new THREE.Object3D(),
            rightArm: new THREE.Object3D(),
            head: new THREE.Object3D(),
            weaponMesh: new THREE.Group(),
            rpmRig: {
              phase: 0,
              leftUpLeg: bones.LeftUpLeg ? { bone: bones.LeftUpLeg, rest: bones.LeftUpLeg.quaternion.clone() } : undefined,
              rightUpLeg: bones.RightUpLeg ? { bone: bones.RightUpLeg, rest: bones.RightUpLeg.quaternion.clone() } : undefined,
              leftLeg: bones.LeftLeg ? { bone: bones.LeftLeg, rest: bones.LeftLeg.quaternion.clone() } : undefined,
              rightLeg: bones.RightLeg ? { bone: bones.RightLeg, rest: bones.RightLeg.quaternion.clone() } : undefined,
              leftFoot: bones.LeftFoot ? { bone: bones.LeftFoot, rest: bones.LeftFoot.quaternion.clone() } : undefined,
              rightFoot: bones.RightFoot ? { bone: bones.RightFoot, rest: bones.RightFoot.quaternion.clone() } : undefined,
              leftArm: bones.LeftArm ? { bone: bones.LeftArm, rest: bones.LeftArm.quaternion.clone() } : undefined,
              rightArm: bones.RightArm ? { bone: bones.RightArm, rest: bones.RightArm.quaternion.clone() } : undefined,
              leftForeArm: bones.LeftForeArm ? { bone: bones.LeftForeArm, rest: bones.LeftForeArm.quaternion.clone() } : undefined,
              rightForeArm: bones.RightForeArm ? { bone: bones.RightForeArm, rest: bones.RightForeArm.quaternion.clone() } : undefined,
              spine: bones.Spine ? { bone: bones.Spine, rest: bones.Spine.quaternion.clone() } : undefined,
            },
          };
          setDrivingPose(rig, 'car', 0, 0, 0, 0.016);

          group.add(driver);
        } catch {}
      });
    }

    // Twin Rooftop AC Condenser Pods & Recessed Door Panel Seams on BRTC Bus
    const acPodMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.52 });
    [-1.4, 1.4].forEach((az) => {
      const acPod = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.24, 1.7), acPodMat);
      acPod.position.set(0, 3.18, az);
      acPod.castShadow = true;
      group.add(acPod);
    });
    const busSeamMat = new THREE.MeshStandardMaterial({ color: '#05070a', roughness: 0.95 });
    [2.7, -2.5].forEach((dz) => {
      const seam = new THREE.Mesh(new THREE.BoxGeometry(0.02, 1.85, 0.02), busSeamMat);
      seam.position.set(1.27, 1.45, dz);
      group.add(seam);
    });

    polishVehiclePBR(group);
    return group;
  }

  if (type === 'boat') {
    // SLEEK SCULPTED 3D HATIRJHEEL & BURIGANGA SPEEDBOAT / EXPRESS WATER CRUISER
    const hullMat = new THREE.MeshPhysicalMaterial({
      color: customColor || '#0284c7',
      roughness: 0.22,
      metalness: 0.18,
      clearcoat: 0.9,
    });
    const antiFoulMat = new THREE.MeshStandardMaterial({ color: '#991b1b', roughness: 0.48 });
    const whiteGelMat = new THREE.MeshPhysicalMaterial({ color: '#f8fafc', roughness: 0.24, clearcoat: 0.65 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: '#0c4a6e', roughness: 0.58, side: THREE.DoubleSide });
    const chromeMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.92, roughness: 0.14 });
    const teakDeckMat = new THREE.MeshStandardMaterial({ color: '#854d0e', roughness: 0.72 });
    const leatherMat = new THREE.MeshStandardMaterial({ color: '#e7e5e4', roughness: 0.55 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#0c4a6e',
      roughness: 0.08,
      metalness: 0.25,
      transparent: true,
      opacity: 0.56,
    });

    // Contoured tapered V-hull top-down planform extruded upward (Nose +Z, Transom -Z)
    const hullShape = new THREE.Shape();
    hullShape.moveTo(0, 3.65);
    hullShape.quadraticCurveTo(0.85, 2.5, 1.18, 0.9);
    hullShape.lineTo(1.14, -2.55);
    hullShape.quadraticCurveTo(0.65, -2.75, 0, -2.75);
    hullShape.quadraticCurveTo(-0.65, -2.75, -1.14, -2.55);
    hullShape.lineTo(-1.18, 0.9);
    hullShape.quadraticCurveTo(-0.85, 2.5, 0, 3.65);

    const upperHullGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.64,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.04,
      bevelThickness: 0.06,
    });
    upperHullGeo.rotateX(Math.PI / 2);
    const upperHull = new THREE.Mesh(upperHullGeo, hullMat);
    upperHull.position.y = 0.78;
    upperHull.castShadow = true;
    group.add(upperHull);

    // Lower V-hull red anti-fouling boot & white waterline stripe
    const lowerGeo = upperHullGeo.clone();
    lowerGeo.scale(0.95, 0.45, 0.96);
    const lowerHull = new THREE.Mesh(lowerGeo, antiFoulMat);
    lowerHull.position.y = 0.24;
    group.add(lowerHull);

    const trimGeo = upperHullGeo.clone();
    trimGeo.scale(1.015, 0.14, 1.01);
    const waterlineTrim = new THREE.Mesh(trimGeo, whiteGelMat);
    waterlineTrim.position.y = 0.34;
    group.add(waterlineTrim);

    // Teakwood cockpit deck + White molded cockpit coaming
    const deckGeo = upperHullGeo.clone();
    deckGeo.scale(0.84, 0.16, 0.88);
    const deck = new THREE.Mesh(deckGeo, teakDeckMat);
    deck.position.set(0, 0.86, -0.05);
    group.add(deck);

    // Cushioned Bow V-Lounge & Aft Stern Passenger Bench + Captain Helm Seat
    const sternSeat = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.42, 0.56), leatherMat);
    sternSeat.position.set(0, 1.02, -1.95);
    const sternBack = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.36, 0.14), leatherMat);
    sternBack.position.set(0, 1.32, -2.18);
    const helmSeat = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.48, 0.52), leatherMat);
    helmSeat.position.set(-0.42, 1.06, 0.22);
    const companionSeat = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.48, 0.52), leatherMat);
    companionSeat.position.set(0.42, 1.06, 0.22);
    group.add(sternSeat, sternBack, helmSeat, companionSeat);

    // Helm Console, Steering Wheel & Wrap-Around Smoked Windshield
    const consoleBody = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.54, 0.56), whiteGelMat);
    consoleBody.position.set(0, 1.08, 0.96);
    const wheelRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.024, 6, 16), chromeMat);
    wheelRing.position.set(-0.42, 1.24, 0.66);
    wheelRing.rotation.x = 0.42;
    const shieldCenter = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.54, 0.06), glassMat);
    shieldCenter.position.set(0, 1.56, 1.12);
    shieldCenter.rotation.x = -0.52;
    [-0.86, 0.86].forEach((sx) => {
      const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.50, 0.82), glassMat);
      sideGlass.position.set(sx, 1.54, 0.72);
      sideGlass.rotation.z = sx > 0 ? 0.18 : -0.18;
      group.add(sideGlass);
    });
    group.add(consoleBody, wheelRing, shieldCenter);

    // Canvas Bimini Sun-Canopy with Anodized Stainless Arch Struts
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.10, 2.35), canopyMat);
    roof.position.set(0, 2.22, -0.42);
    roof.castShadow = true;
    group.add(roof);
    [-0.90, 0.90].forEach((px) => {
      [-1.4, 0.5].forEach((pz) => {
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.38, 6), chromeMat);
        strut.position.set(px, 1.54, pz);
        strut.rotation.x = pz < 0 ? 0.14 : -0.14;
        group.add(strut);
      });
      // Stainless bow grab rails
      const bowRail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.85, 6).rotateX(Math.PI / 2), chromeMat);
      bowRail.position.set(px * 0.65, 1.02, 2.35);
      bowRail.rotation.y = px > 0 ? -0.34 : 0.34;
      group.add(bowRail);
    });

    // Port (Red) & Starboard (Green) Marine Navigation Lights + Stern Anchor Mast
    const portLight = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: '#ef4444' }));
    portLight.position.set(-0.96, 0.92, 1.45);
    const stbdLight = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: '#22c55e' }));
    stbdLight.position.set(0.96, 0.92, 1.45);
    const mastRod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.85, 6), chromeMat);
    mastRod.position.set(0, 2.62, -1.45);
    const mastBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: '#fef9c3' }));
    mastBeacon.position.set(0, 3.05, -1.45);
    group.add(portLight, stbdLight, mastRod, mastBeacon);

    // Detailed Sculpted High-Power Outboard Engine + 3-Blade Bronze Propeller
    const cowl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.62), new THREE.MeshPhysicalMaterial({ color: '#0f172a', clearcoat: 0.85, roughness: 0.25 }));
    cowl.position.set(0, 0.98, -2.92);
    const cowlStripe = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.08, 0.58), chromeMat);
    cowlStripe.position.set(0, 1.02, -2.92);
    const driveLeg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.72, 0.24), new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.4 }));
    driveLeg.position.set(0, 0.36, -2.96);
    const propHub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.20, 8).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#b45309', metalness: 0.85, roughness: 0.25 })
    );
    propHub.position.set(0, 0.06, -3.10);
    group.add(cowl, cowlStripe, driveLeg, propHub);

    polishVehiclePBR(group);
    return group;
  }

  if (type === 'motorcycle') {
    const bikeMat = new THREE.MeshPhysicalMaterial({
      color: customColor || '#e11d48',
      metalness: 0.65,
      roughness: 0.16,
      clearcoat: 0.95,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: '#0f172a',
      metalness: 0.6,
      roughness: 0.35,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: '#f1f5f9',
      metalness: 0.92,
      roughness: 0.12,
    });

    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.46, 1.48),
      darkMat
    );
    frame.position.set(0, 0.6, 0);
    frame.castShadow = true;
    group.add(frame);

    // Sculpted Teardrop Fuel Tank (Bajaj Pulsar / Yamaha FZ 150cc Dhaka Style)
    const tank = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 16, 12).scale(0.85, 0.72, 1.45),
      bikeMat
    );
    tank.position.set(0, 0.96, 0.24);
    tank.castShadow = true;
    group.add(tank);

    const seat = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.14, 0.76),
      darkMat
    );
    seat.position.set(0, 0.88, -0.36);
    group.add(seat);

    // Rear Sporty Cowl & Angled Mudguard / Fender (Bajaj Pulsar / Yamaha FZ Style)
    const rearCowl = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.12, 0.38),
      bikeMat
    );
    rearCowl.position.set(0, 0.86, -0.74);
    rearCowl.rotation.x = -0.18;
    group.add(rearCowl);

    const rearFender = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.04, 0.44),
      darkMat
    );
    rearFender.position.set(0, 0.62, -0.84);
    rearFender.rotation.x = -0.38;
    group.add(rearFender);

    // Rear Glowing LED Brake Light
    const tailLight = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.06, 0.06),
      new THREE.MeshBasicMaterial({ color: '#ef4444' })
    );
    tailLight.name = 'accent_taillight';
    tailLight.position.set(0, 0.74, -0.92);
    group.add(tailLight);

    // Official Dhaka Metropolitan Police Motorcycle Digital Number Plate
    const bikePlate = new THREE.Mesh(
      new THREE.PlaneGeometry(0.26, 0.12),
      new THREE.MeshBasicMaterial({
        map: createBanglaNumberPlateTexture(`ঢাকা মেট্রো-হ ১২-${5100 + (seed % 9) * 23}`, false),
        side: THREE.DoubleSide,
      })
    );
    bikePlate.position.set(0, 0.54, -0.98);
    bikePlate.rotation.x = 0.15;
    group.add(bikePlate);

    // Twin Rear Heavy-Duty Coil Spring Shock Absorbers
    [-0.14, 0.14].forEach((sx) => {
      const shock = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.024, 0.44, 8),
        chromeMat
      );
      shock.position.set(sx, 0.52, -0.62);
      shock.rotation.x = 0.45;
      group.add(shock);
    });

    // Engine Block with Horizontal Aluminum Cooling Fins (150cc DTS-i Style)
    const engineBlock = new THREE.Mesh(
      new THREE.BoxGeometry(0.25, 0.34, 0.44),
      darkMat
    );
    engineBlock.position.set(0, 0.48, 0.08);
    engineBlock.castShadow = true;
    group.add(engineBlock);

    for (let f = 0; f < 4; f++) {
      const fin = new THREE.Mesh(
        new THREE.BoxGeometry(0.27, 0.02, 0.38),
        chromeMat
      );
      fin.position.set(0, 0.38 + f * 0.07, 0.08);
      group.add(fin);
    }

    // Rear Drive Swingarm & Enclosed Chain Guard
    const swingarm = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.08, 0.68),
      darkMat
    );
    swingarm.position.set(-0.12, 0.36, -0.42);
    group.add(swingarm);

    // Dynamic Steerable Handlebar & Front Assembly Group
    const handlebarGroup = new THREE.Group();
    handlebarGroup.name = 'handlebar_group';
    handlebarGroup.position.set(0, 0, 0.72);
    group.add(handlebarGroup);

    // Telescopic Chrome Front Forks (Steered with Handlebars)
    [-0.11, 0.11].forEach((fx) => {
      const fork = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.02, 0.78, 10),
        chromeMat
      );
      fork.position.set(fx, 0.72, -0.04);
      fork.rotation.x = -0.34;
      handlebarGroup.add(fork);
    });

    const bars = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.74, 8).rotateZ(Math.PI / 2),
      chromeMat
    );
    bars.position.set(0, 1.16, -0.16);
    handlebarGroup.add(bars);

    // Glowing Digital Speedometer Display Console
    const speedo = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.04, 0.08),
      new THREE.MeshBasicMaterial({ color: '#38bdf8' })
    );
    speedo.position.set(0, 1.21, -0.20);
    speedo.rotation.x = 0.45;
    handlebarGroup.add(speedo);

    // Handlebar Dual Rearview Mirrors
    [-0.34, 0.34].forEach((mx) => {
      const mirrorStem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.01, 0.01, 0.16, 6),
        chromeMat
      );
      mirrorStem.position.set(mx, 1.24, -0.18);
      mirrorStem.rotation.z = mx > 0 ? -0.35 : 0.35;
      handlebarGroup.add(mirrorStem);

      const mirrorHead = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.05, 0.02),
        darkMat
      );
      mirrorHead.position.set(mx * 1.08, 1.32, -0.18);
      handlebarGroup.add(mirrorHead);
    });

    // Streetfighter Aerodynamic Headlamp & Bright Projector Light
    const hlCowl = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.22, 0.18),
      bikeMat
    );
    hlCowl.position.set(0, 1.02, 0.04);
    handlebarGroup.add(hlCowl);

    const hl = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 14, 14),
      new THREE.MeshBasicMaterial({ color: '#fef08a' })
    );
    hl.position.set(0, 1.04, 0.12);
    handlebarGroup.add(hl);

    // Front Steerable Wheel with Disc Brake
    const frontWheelGroup = new THREE.Group();
    frontWheelGroup.position.set(0, 0.35, 0.04);
    frontWheelGroup.name = 'front_wheel';
    const fTire = new THREE.Mesh(wheelGeo, tireMat);
    fTire.scale.set(0.92, 0.92, 0.72);
    fTire.castShadow = true;
    frontWheelGroup.add(fTire);
    const discBrake = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.02, 16).rotateZ(Math.PI / 2),
      chromeMat
    );
    discBrake.position.set(0.08, 0, 0);
    frontWheelGroup.add(discBrake);
    const caliper = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.10, 0.06),
      new THREE.MeshStandardMaterial({ color: '#f59e0b', metalness: 0.8, roughness: 0.3 })
    );
    caliper.position.set(0.09, 0.14, -0.06);
    frontWheelGroup.add(caliper);
    handlebarGroup.add(frontWheelGroup);

    // Chrome Exhaust Muffler Pipe
    const exhaust = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.036, 0.72, 12).rotateX(Math.PI / 2),
      chromeMat
    );
    exhaust.position.set(0.18, 0.48, -0.45);
    exhaust.rotation.x = 0.15;
    group.add(exhaust);

    // Rear Fixed Wheel
    addWheel(0, 0.35, -0.76, 0.98);

    // 3D Human GLB Rider seated on Dhaka Motorcycle gripping handlebars (traffic only)
    if (hasDriver) {
      ensureModelLoaded('rpm_male', (gltf) => {
        if (!hasDriver || group.userData?.isPlayerDriven || group.userData?.noDriver) return;
        try {
          const rider = SkeletonUtils.clone(gltf.scene);
          rider.name = 'npc_driver';
          rider.scale.setScalar(0.92);
          // Seat coordinates: sits flush on seat cushion at z = -0.30, y = 0.16
          rider.position.set(0, 0.16, -0.30);

          // Authentic human motorcycle riding posture:
          // Thighs rotated forward hugging fuel tank (-0.78 rad) with outward splay (±0.26 rad on Y)
          const leftThighQuat = new THREE.Quaternion()
            .setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.78)
            .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -0.26));
          const rightThighQuat = new THREE.Quaternion()
            .setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.78)
            .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.26));
          // Knees bent backward (+0.95 rad) angling shins cleanly down to footpegs
          const kneeBendQuat = new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(1, 0, 0),
            0.95
          );
          // Feet flexed flat on footpegs
          const footFlatQuat = new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(1, 0, 0),
            0.12
          );
          // Arms reach forward and slightly outward to grip handlebars at (±0.30, 1.16, 0.56)
          const leftArmQuat = new THREE.Quaternion()
            .setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.82)
            .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.38));
          const rightArmQuat = new THREE.Quaternion()
            .setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.82)
            .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.38));
          // Forearms angled inward toward handlebar grips
          const leftForeArmQuat = new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(0, 0, 1),
            -0.35
          );
          const rightForeArmQuat = new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(0, 0, 1),
            0.35
          );

          rider.traverse((c) => {
            // Hide any fedora hat / headwear so traffic bikers have realistic hair/helmets
            if (c.name === 'Mesh' || c.name === 'Wolf3D_Headwear' || c.name.toLowerCase().includes('headwear')) {
              c.visible = false;
            }
            if (c.name === 'Spine' || c.name === 'Spine1' || c.name === 'Spine2') {
              c.quaternion.multiply(
                new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.38)
              );
            } else if (c.name === 'LeftArm') {
              c.quaternion.multiply(leftArmQuat);
            } else if (c.name === 'RightArm') {
              c.quaternion.multiply(rightArmQuat);
            } else if (c.name === 'LeftForeArm') {
              c.quaternion.multiply(leftForeArmQuat);
            } else if (c.name === 'RightForeArm') {
              c.quaternion.multiply(rightForeArmQuat);
            } else if (c.name === 'LeftUpLeg') {
              c.quaternion.multiply(leftThighQuat);
            } else if (c.name === 'RightUpLeg') {
              c.quaternion.multiply(rightThighQuat);
            } else if (c.name === 'LeftLeg' || c.name === 'RightLeg') {
              c.quaternion.multiply(kneeBendQuat);
            } else if (c.name === 'LeftFoot' || c.name === 'RightFoot') {
              c.quaternion.multiply(footFlatQuat);
            }

            // Dress biker in dark leather biker jacket and dark denim jeans
            if ((c as THREE.Mesh).isMesh) {
              const m = c as THREE.Mesh;
              const nameLower = (m.name || '').toLowerCase();
              if (nameLower.includes('top') || nameLower.includes('outfit_top')) {
                m.material = new THREE.MeshStandardMaterial({
                  color: '#1e293b', // Sleek black leather biker jacket
                  roughness: 0.38,
                  metalness: 0.12,
                });
              } else if (nameLower.includes('bottom') || nameLower.includes('outfit_bottom')) {
                m.material = new THREE.MeshStandardMaterial({
                  color: '#334155', // Charcoal denim rider trousers
                  roughness: 0.65,
                  metalness: 0.05,
                });
              } else if (nameLower.includes('footwear') || nameLower.includes('shoes')) {
                m.material = new THREE.MeshStandardMaterial({
                  color: '#0f172a',
                  roughness: 0.45,
                });
              }
            }
          });
          group.add(rider);
        } catch {}
      });
    }

    polishVehiclePBR(group);
    return group;
  }

  // PHOTOREALISTIC 3D .GLB AUTOMOBILES FOR ALL CARS & DMP POLICE CRUISERS
  // Loads /models/CarConcept.glb (101-node 3D car with interior, brake discs & clearcoat paint)
  // and /models/ferrari.glb (51-mesh 3D sports sedan via DRACOLoader)
  const isPolice = type === 'police';
  const carPalette = [
    '#f8fafc', // Toyota Pearl White
    '#cbd5e1', // Metallic Silver
    '#1e3a8a', // Midnight Blue
    '#b91c1c', // Crimson Red
    '#0f172a', // Obsidian Black
    '#047857', // Emerald Metallic
    '#d97706', // Golden Amber
  ];
  const bodyHex = isPolice
    ? '#1e3a8a'
    : customColor || carPalette[Math.abs(seed) % carPalette.length];

  // Sculpted curved sedan placeholder shown only for the first ~50ms before GLB swap
  const fallbackGroup = new THREE.Group();
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: bodyHex,
    metalness: 0.65,
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });

  const sedanProfile = new THREE.Shape();
  sedanProfile.moveTo(-2.15, 0.28);
  sedanProfile.lineTo(2.15, 0.28);
  sedanProfile.quadraticCurveTo(2.26, 0.56, 2.08, 0.82);
  sedanProfile.lineTo(1.08, 0.92);
  sedanProfile.quadraticCurveTo(0.65, 1.38, 0.25, 1.44);
  sedanProfile.lineTo(-0.85, 1.44);
  sedanProfile.quadraticCurveTo(-1.35, 1.36, -1.62, 0.92);
  sedanProfile.lineTo(-2.12, 0.86);
  sedanProfile.quadraticCurveTo(-2.22, 0.58, -2.15, 0.28);

  const sedanGeo = new THREE.ExtrudeGeometry(sedanProfile, {
    depth: 1.78,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 5,
  });
  sedanGeo.rotateY(Math.PI / 2);
  sedanGeo.translate(-0.89, 0, 0);

  const fallbackBody = new THREE.Mesh(sedanGeo, paintMat);
  fallbackBody.castShadow = true;
  fallbackBody.receiveShadow = true;
  fallbackGroup.add(fallbackBody);
  group.add(fallbackGroup);

  const carModelKey: ModelKey =
    !isPolice && Math.abs(seed) % 2 === 1 ? 'ferrari' : 'car_concept';

  // BRTA Bangla registration plate (ঢাকা মেট্রো-গ ৩৪-৮৯১২) shared by body + accents
  const frontPlateTex = createBanglaNumberPlateTexture(
    isPolice
      ? `ঢাকা মেট্রো-প ১১-${1020 + (seed % 9) * 31}`
      : `ঢাকা মেট্রো-গ ৩৪-${5120 + (seed % 9) * 83}`,
    false
  );

  ensureModelLoaded(carModelKey, (gltf) => {
    try {
      const cloned = gltf.scene.clone(true);

      if (carModelKey === 'car_concept') {
        // CarConcept.glb tire contact patch sits at y = 0.000 once the baked
        // showroom wheel rotations are reset, so a 2cm lift keeps the tires
        // flush on the road without sinking the floor pan.
        cloned.scale.setScalar(1.06);
        cloned.position.y = 0.02;
      } else {
        // ferrari.glb faces -Z after load (headlights at -Z); rotating Y by
        // Math.PI faces +Z. Tires already touch y = 0 in model space.
        cloned.rotation.y = Math.PI;
        cloned.scale.setScalar(1.08);
        cloned.position.y = 0.02;
      }

      const targetColor = new THREE.Color(bodyHex);

      // Fix baked showroom wheel rotations on CarConcept.glb (cambered/drooped wheels)
      // and tag all 4 wheels so the engine can spin them. localX is the true axle.
      if (carModelKey === 'car_concept') {
        for (const wheelName of [
          'WheelFrontL',
          'WheelFrontR',
          'WheelRearL',
          'WheelRearR',
        ]) {
          const wheelNode = cloned.getObjectByName(wheelName);
          if (wheelNode) {
            wheelNode.rotation.set(0, 0, 0);
            wheelNode.name = 'wheel';
            wheelNode.userData.spinAxis = 'x';
            wheelNode.userData.steer =
              wheelName === 'WheelFrontL' || wheelName === 'WheelFrontR';
            wheelNode.userData.steerAxis = 'y';
          }
        }
      } else {
        // ferrari.glb: wheel parts (tire/rim/brake/centre/nuts) are SIBLINGS of a
        // node named 'wheel', so nothing visible ever rotated. Re-parent each
        // wheel's parts under a pivot at the hub, axle = local X (verified).
        for (const wheelName of [
          'wheel_fl',
          'wheel_fr',
          'wheel_rl',
          'wheel_rr',
        ]) {
          const hub = cloned.getObjectByName(wheelName);
          if (!hub) continue;
          const pivot = new THREE.Group();
          pivot.name = 'wheel';
          pivot.userData.spinAxis = 'x';
          const parts = hub.children.slice();
          if (parts.length === 0) continue;
          const hubInv = new THREE.Matrix4();
          hub.updateWorldMatrix(true, false);
          hubInv.copy(hub.matrixWorld).invert();
          const localMat = new THREE.Matrix4();
          for (const part of parts) {
            part.updateWorldMatrix(true, false);
            localMat.copy(hubInv).multiply(part.matrixWorld);
            localMat.decompose(part.position, part.quaternion, part.scale);
            // The rim mesh is also named 'wheel'; rename it so the engine only
            // spins the single pivot (avoids a double-speed rim).
            if (part.name === 'wheel') part.name = 'wheel_rim';
            hub.remove(part);
            pivot.add(part);
          }
          hub.add(pivot);
          pivot.userData.steer = wheelName === 'wheel_fl' || wheelName === 'wheel_fr';
        }
      }

      cloned.traverse((node) => {
        if ((node as THREE.Mesh).isMesh) {
          const m = node as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
          const origMat = Array.isArray(m.material)
            ? m.material[0]
            : m.material;
          if (!origMat) return;
          const mName = origMat.name || '';

          // ---- Body paint (CarConcept 'Paint 1/2', ferrari 'Body_Color') ----
          if (mName === 'Body_Color' || mName.startsWith('Paint 1')) {
            m.material = makeCarPaint(targetColor);
          } else if (mName.startsWith('Paint 2')) {
            if (m.name === 'BodyRoofPanel') {
              // Panoramic roof glass: dark, glossy, lightly transmissive.
              m.material = new THREE.MeshPhysicalMaterial({
                color: '#0b1220',
                transparent: true,
                opacity: 0.62,
                metalness: 0.1,
                roughness: 0.04,
                clearcoat: 1.0,
                clearcoatRoughness: 0.02,
                envMapIntensity: 1.5,
              });
            } else if (m.name === 'BodyHoodTopgrill') {
              m.material = new THREE.MeshStandardMaterial({
                color: '#111827',
                metalness: 0.85,
                roughness: 0.42,
              });
            } else if (m.name === 'BodyPanelsColor2') {
              // Contrasting trim: white livery on police, graphite on civilian.
              m.material = makeCarPaint(
                isPolice ? new THREE.Color('#f8fafc') : new THREE.Color('#232a33'),
                !isPolice
              );
            } else {
              m.material = makeCarPaint(
                isPolice ? new THREE.Color('#f8fafc') : targetColor
              );
            }
          } else if (mName === 'License') {
            const plateTex = createBanglaNumberPlateTexture(
              isPolice
                ? `ঢাকা মেট্রো-প ১১-${1020 + (seed % 9) * 31}`
                : `ঢাকা মেট্রো-গ ৩৪-${5120 + (seed % 9) * 83}`,
              false
            );
            m.material = new THREE.MeshStandardMaterial({
              map: plateTex,
              side: THREE.DoubleSide,
              roughness: 0.45,
              metalness: 0.1,
            });
          } else if (mName === 'Signallight') {
            m.material = new THREE.MeshStandardMaterial({
              color: '#f59e0b',
              emissive: '#f59e0b',
              emissiveIntensity: 1.4,
              roughness: 0.15,
            });
          } else if (mName === 'Mirror') {
            m.material = new THREE.MeshStandardMaterial({
              color: '#f8fafc',
              metalness: 1.0,
              roughness: 0.02,
              envMapIntensity: 2.0,
            });
          } else if (mName === 'Glass' || mName === 'Glass_Gray') {
            m.material = new THREE.MeshPhysicalMaterial({
              color: '#0b1220',
              transparent: true,
              opacity: 0.36,
              metalness: 0.12,
              roughness: 0.02,
              clearcoat: 1.0,
              clearcoatRoughness: 0.02,
              envMapIntensity: 2.0,
            });
          } else if (mName === 'Headlight' || mName === 'Projector_Glass') {
            m.material = new THREE.MeshStandardMaterial({
              color: '#fefce8',
              emissive: '#fde68a',
              emissiveIntensity: 2.2,
              roughness: 0.06,
              metalness: 0.4,
            });
          } else if (
            mName === 'Brakelight' ||
            mName === 'Taillight_Glass' ||
            mName === 'Turn_Signal_LED'
          ) {
            m.material = new THREE.MeshStandardMaterial({
              color: '#dc2626',
              emissive: '#b91c1c',
              emissiveIntensity: 2.0,
              roughness: 0.12,
              metalness: 0.2,
            });
          } else if (mName === 'Rim1' || mName === 'Rim2') {
            // Polished gold/alloy wheels with sharp environment reflections.
            const goldPbr = getProceduralPBRSet('gold_metal', '#eab308', 2, 2);
            const useGoldRim = !isPolice && (carModelKey === 'ferrari' || seed % 2 === 0);
            m.material = new THREE.MeshStandardMaterial({
              color: useGoldRim ? '#eab308' : '#e2e8f0',
              map: useGoldRim ? goldPbr.map : null,
              roughnessMap: goldPbr.roughnessMap,
              metalness: 0.98,
              roughness: 0.13,
              envMapIntensity: 2.0,
            });
          } else if (
            mName === 'metal_chrome' ||
            mName === 'metal_gray' ||
            mName === 'Hardware'
          ) {
            const goldPbr = getProceduralPBRSet('gold_metal', '#facc15', 2, 2);
            m.material = new THREE.MeshStandardMaterial({
              color: carModelKey === 'ferrari' ? '#eab308' : '#e2e8f0',
              roughnessMap: goldPbr.roughnessMap,
              metalness: 0.98,
              roughness: 0.12,
              envMapIntensity: 1.95,
            });
          } else if (mName === 'Brake') {
            // Brake caliper: painted, slightly rough cast metal.
            m.material = new THREE.MeshStandardMaterial({
              color: isPolice ? '#1d4ed8' : '#b91c1c',
              metalness: 0.55,
              roughness: 0.42,
            });
          } else if (mName === 'Disc') {
            const clonedMat = (origMat as THREE.MeshStandardMaterial).clone();
            clonedMat.roughness = 0.42;
            clonedMat.metalness = 0.85;
            m.material = clonedMat;
          } else if (mName === 'Tireside') {
            // Keep the baked tire sidewall (branding/lettering) but make it matte rubber.
            const tyrePbr = getProceduralPBRSet('tyre_rubber', '#111827', 2, 2);
            const clonedMat = (origMat as THREE.MeshStandardMaterial).clone();
            clonedMat.roughness = 0.9;
            clonedMat.roughnessMap = tyrePbr.roughnessMap;
            clonedMat.normalMap = tyrePbr.normalMap;
            clonedMat.normalScale = new THREE.Vector2(0.35, 0.35);
            clonedMat.metalness = 0.0;
            m.material = clonedMat;
          } else if (mName === 'Tiretread' || mName === 'Tires') {
            const tyrePbr = getProceduralPBRSet('tyre_rubber', '#0f172a', 2, 2);
            m.material = new THREE.MeshStandardMaterial({
              color: '#0d1014',
              map: tyrePbr.map,
              normalMap: tyrePbr.normalMap,
              normalScale: new THREE.Vector2(0.45, 0.45),
              roughnessMap: tyrePbr.roughnessMap,
              roughness: 0.92,
              metalness: 0.02,
            });
          } else if (mName === 'Carbon_Fiber' || mName === 'carbon_fibre_trim') {
            m.material = makeCarbonFibre();
          } else if (mName === 'Leather') {
            m.material = makeLeather('#1e2229');
          } else if (mName === 'Leather_red' || mName === 'trim') {
            m.material = makeLeather('#7f1d1d');
          } else if (mName === 'Interior_dark' || mName === 'Interior_light') {
            m.material = makeAlcantara();
          } else if (mName === 'Carpet') {
            m.material = makeAlcantara();
          } else if (mName === 'plastic_gray') {
            m.material = new THREE.MeshStandardMaterial({
              color: '#2b3038',
              roughness: 0.72,
              metalness: 0.05,
            });
          } else if (mName === 'Ferrari_Yellow') {
            m.material = new THREE.MeshStandardMaterial({
              color: '#facc15',
              metalness: 0.3,
              roughness: 0.35,
            });
          } else if (mName === '_0098_DodgerBlue') {
            m.material = new THREE.MeshStandardMaterial({
              color: '#1d4ed8',
              metalness: 0.4,
              roughness: 0.4,
            });
          } else if (mName === 'Dashboard') {
            m.material = new THREE.MeshPhysicalMaterial({
              color: '#15181d',
              metalness: 0.1,
              roughness: 0.6,
              clearcoat: 0.4,
            });
          } else if (
            mName.startsWith('Interior') ||
            mName === 'Floormat' ||
            mName === 'Panel Sides'
          ) {
            // Interior trims: soft-touch surfaces with a subtle sheen.
            const clonedMat = (origMat as THREE.MeshStandardMaterial).clone();
            clonedMat.roughness = Math.max(0.5, clonedMat.roughness ?? 0.5);
            clonedMat.metalness = 0.05;
            m.material = clonedMat;
          }
        }
      });

      group.remove(fallbackGroup);
      group.add(cloned);

      // 3D Human driver seated in the car's driver seat (traffic only)
      if (hasDriver) {
        ensureModelLoaded('readyplayerme1', (driverGltf) => {
          if (!hasDriver || group.userData?.isPlayerDriven || group.userData?.noDriver) return;
          try {
            const driver = SkeletonUtils.clone(driverGltf.scene);
            driver.name = 'npc_driver';
            driver.scale.setScalar(0.50);
            driver.position.set(carModelKey === 'ferrari' ? 0.36 : -0.36, -0.48, -0.05);
            driver.rotation.y = 0;

            const bones: Record<string, THREE.Bone> = {};
            driver.traverse((c) => {
              if (c.name === 'Mesh' || c.name === 'Wolf3D_Headwear') {
                c.visible = false;
              }
              if ((c as THREE.Mesh).isMesh) {
                const m = c as THREE.Mesh;
                if (m.name === 'Wolf3D_Outfit_Top') {
                  applyModernGarmentTexture(m, '/textures/modern_street_jacket.png');
                } else if (m.name === 'Wolf3D_Outfit_Bottom') {
                  applyModernGarmentTexture(m, '/textures/modern_denim_bottom.png');
                } else if (m.name === 'Wolf3D_Outfit_Footwear') {
                  applyModernGarmentTexture(m, '/textures/modern_sneakers.png');
                }
              }
              if ((c as THREE.Bone).isBone) {
                bones[c.name.replace(/^mixamorig[:_]?/, '')] = c as THREE.Bone;
              }
            });

            const rig: CharacterLimbs = {
              group: driver as THREE.Group,
              leftLeg: new THREE.Object3D(),
              rightLeg: new THREE.Object3D(),
              leftArm: new THREE.Object3D(),
              rightArm: new THREE.Object3D(),
              head: new THREE.Object3D(),
              weaponMesh: new THREE.Group(),
              rpmRig: {
                phase: 0,
                leftUpLeg: bones.LeftUpLeg ? { bone: bones.LeftUpLeg, rest: bones.LeftUpLeg.quaternion.clone() } : undefined,
                rightUpLeg: bones.RightUpLeg ? { bone: bones.RightUpLeg, rest: bones.RightUpLeg.quaternion.clone() } : undefined,
                leftLeg: bones.LeftLeg ? { bone: bones.LeftLeg, rest: bones.LeftLeg.quaternion.clone() } : undefined,
                rightLeg: bones.RightLeg ? { bone: bones.RightLeg, rest: bones.RightLeg.quaternion.clone() } : undefined,
                leftFoot: bones.LeftFoot ? { bone: bones.LeftFoot, rest: bones.LeftFoot.quaternion.clone() } : undefined,
                rightFoot: bones.RightFoot ? { bone: bones.RightFoot, rest: bones.RightFoot.quaternion.clone() } : undefined,
                leftArm: bones.LeftArm ? { bone: bones.LeftArm, rest: bones.LeftArm.quaternion.clone() } : undefined,
                rightArm: bones.RightArm ? { bone: bones.RightArm, rest: bones.RightArm.quaternion.clone() } : undefined,
                leftForeArm: bones.LeftForeArm ? { bone: bones.LeftForeArm, rest: bones.LeftForeArm.quaternion.clone() } : undefined,
                rightForeArm: bones.RightForeArm ? { bone: bones.RightForeArm, rest: bones.RightForeArm.quaternion.clone() } : undefined,
                spine: bones.Spine ? { bone: bones.Spine, rest: bones.Spine.quaternion.clone() } : undefined,
              },
            };
            setDrivingPose(rig, 'car', 0, 0, 0, 0.016);

            cloned.add(driver);
          } catch {}
        });
      }

      // Fit plates / glow / beacon to this GLB's real bounds (local space).
      if (carModelKey === 'car_concept') {
        const sc = cloned.scale.x;
        fitCarAccents(cloned, {
          fx: 0,
          fy: 0.3 * sc + cloned.position.y,
          fz: 2.2 * sc,
          rx: 0,
          ry: 0.33 * sc + cloned.position.y,
          rz: -1.9 * sc,
          hx: 0.52 * sc,
          hy: 0.66 * sc + cloned.position.y,
          hz: 2.2 * sc,
          tx: 0.6 * sc,
          ty: 0.97 * sc + cloned.position.y,
          tz: -1.56 * sc,
          topY: 1.16 * sc + cloned.position.y,
          topZ: 0.2,
          plateInside: 0.01,
        }, isPolice, seed, frontPlateTex);
      } else {
        // ferrari.glb is authored front-at--Z and then flipped by rotation.y = PI,
        // so its front work is the -Z side of local space (was inverted before).
        const sc = cloned.scale.x;
        fitCarAccents(cloned, {
          fx: 0,
          fy: 0.24 * sc + cloned.position.y,
          fz: -2.19 * sc,
          rx: 0,
          ry: 0.26 * sc + cloned.position.y,
          rz: 2.12 * sc,
          hx: 0.63 * sc,
          hy: 0.6 * sc + cloned.position.y,
          hz: -2.19 * sc,
          tx: 0.62 * sc,
          ty: 0.86 * sc + cloned.position.y,
          tz: 2.13 * sc,
          topY: 1.2 * sc + cloned.position.y,
          topZ: -0.1,
          plateInside: 0.01,
        }, isPolice, seed, frontPlateTex);
      }
    } catch {}
  });

  // Plates, headlight/taillight glow and the police beacon are fitted to the
  // loaded bodywork inside the loader callback above (see fitCarAccents), so
  // they always land on the real model instead of a guessed offset.

  return group;
}

export interface RpmBoneRig {
  leftUpLeg?: { bone: THREE.Object3D; rest: THREE.Quaternion };
  rightUpLeg?: { bone: THREE.Object3D; rest: THREE.Quaternion };
  leftLeg?: { bone: THREE.Object3D; rest: THREE.Quaternion };
  rightLeg?: { bone: THREE.Object3D; rest: THREE.Quaternion };
  leftFoot?: { bone: THREE.Object3D; rest: THREE.Quaternion };
  rightFoot?: { bone: THREE.Object3D; rest: THREE.Quaternion };
  leftArm?: { bone: THREE.Object3D; rest: THREE.Quaternion };
  rightArm?: { bone: THREE.Object3D; rest: THREE.Quaternion };
  leftForeArm?: { bone: THREE.Object3D; rest: THREE.Quaternion };
  rightForeArm?: { bone: THREE.Object3D; rest: THREE.Quaternion };
  spine?: { bone: THREE.Object3D; rest: THREE.Quaternion };
  phase: number;
}

export interface CharacterLimbs {
  group: THREE.Group;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  head: THREE.Object3D;
  weaponMesh: THREE.Group;
  mixer?: THREE.AnimationMixer;
  actions?: {
    idle?: THREE.AnimationAction;
    walk?: THREE.AnimationAction;
    run?: THREE.AnimationAction;
  };
  currentActionName?: 'idle' | 'walk' | 'run';
  umbrella?: THREE.Group;
  gltfRoot?: THREE.Object3D;
  rpmRig?: RpmBoneRig;
  driveRig?: RpmBoneRig;
  weaponHand?: THREE.Object3D;
  leftHand?: THREE.Object3D;
  spineBone?: THREE.Object3D;
  fingerBones?: Array<{ bone: THREE.Object3D; rest: THREE.Quaternion }>;
  gripAmount?: number;
  aimBones?: {
    rightArm: THREE.Object3D;
    rightArmRest: THREE.Quaternion;
    rightForeArm: THREE.Object3D;
    rightForeArmRest: THREE.Quaternion;
    leftArm?: THREE.Object3D;
    leftArmRest?: THREE.Quaternion;
    leftForeArm?: THREE.Object3D;
    leftForeArmRest?: THREE.Quaternion;
    spine?: THREE.Object3D;
    spineRest?: THREE.Quaternion;
  };
}

const SOUTH_ASIAN_SKIN_TONES = [
  '#f5d0b5',
  '#e2b18c',
  '#c9936b',
  '#b07850',
  '#96613d',
  '#dfaa82',
];

const LUNGI_PALETTES = [
  { a: '#1e3a8a', b: '#38bdf8' },
  { a: '#065f46', b: '#fde047' },
  { a: '#7f1d1d', b: '#fca5a5' },
  { a: '#4c1d95', b: '#c4b5fd' },
];

const HAIR_COLORS = ['#0f172a', '#1c1917', '#292524', '#44403c', '#cbd5e1'];

let characterSeedCounter = 0;

/**
 * Loads ACTUAL 3D HUMAN .GLB MODELS for every character and pedestrian in Dhaka City:
 * - /models/rpm_male.glb (ReadyPlayerMe 3D Human Man with full sculpted 3D hair, face, 3D eyes, teeth, top, trousers, shoes)
 * - /models/readyplayerme1.glb (ReadyPlayerMe 3D Human Man with 3D beard, cap/tupi headwear, face, eyes, jacket/panjabi, trousers/lungi)
 * - /models/HVGirl.glb (3D Human Woman with realistic face, eyes, hair, T-shirt/blouse, skirt & native skeletal animations)
 * - /models/Michelle.glb (3D Human Woman in street attire)
 * - /models/Soldier.glb (3D Tactical Human Officer for DMP Police & Security Guards)
 *
 * Every instance clones its materials and customizes skin tone, hair/beard visibility & color,
 * headwear (Tupi skullcap, Gamcha cap, or bare-headed hair), shirt/saree/panjabi colors,
 * and checkered Bangladeshi Lungi textures so NO TWO humans look identical.
 */
export function createCharacterMesh(
  shirtColor: string,
  pantsColor: string,
  role?: NPCRole,
  isStoryNPC = false,
  storyId?: string,
  isPlayer = false,
  overrideModelKey?: ModelKey
): CharacterLimbs {
  const seed = isPlayer
    ? 0
    : storyId
    ? storyId.charCodeAt(storyId.length - 1) * 17
    : ++characterSeedCounter;

  const group = new THREE.Group();

  // Dummy Pivot Nodes for backwards-compatibility while .GLB loads
  const leftLeg = new THREE.Object3D();
  const rightLeg = new THREE.Object3D();
  const leftArm = new THREE.Object3D();
  const rightArm = new THREE.Object3D();
  const head = new THREE.Object3D();
  const weaponMesh = new THREE.Group();

  const limbs: CharacterLimbs = {
    group,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    head,
    weaponMesh,
  };

  const isNadia = Boolean(storyId?.includes('nadia'));
  const isKamal = Boolean(storyId?.includes('kamal'));
  const isSikder = Boolean(storyId?.includes('sikder'));
  const isPolice = role === 'police_officer';

  const isFemale =
    isNadia ||
    (!isPlayer &&
      !isKamal &&
      !isSikder &&
      !isPolice &&
      role !== 'rickshaw_puller' &&
      seed % 3 === 1);

  const wearsLungi =
    !isPlayer &&
    !isFemale &&
    (role === 'rickshaw_puller' ||
      role === 'tea_seller' ||
      role === 'street_vendor');

  const isHajiElder =
    !isPlayer && !isFemale && (role === 'shopkeeper' || isSikder);

  // Choose which Actual 3D Human .GLB Model to load for this person
  let modelKey: ModelKey = 'rpm_male';
  if (overrideModelKey) {
    modelKey = overrideModelKey;
  } else if (isPlayer) {
    modelKey = 'rpm_male'; // Realistic 3D Human Man with full hair for Arif Rahman
  } else if (isFemale) {
    modelKey = 'michelle'; // Photorealistic 3D Human Woman
  } else if (isPolice) {
    modelKey = 'soldier';
  } else if (isKamal || isSikder || isHajiElder || wearsLungi) {
    modelKey = seed % 3 === 0 ? 'rpm_male' : 'readyplayerme1';
  } else {
    modelKey = seed % 2 === 0 ? 'rpm_male' : 'readyplayerme1';
  }

  ensureModelLoaded(modelKey, (gltf) => {
    try {
      const clonedScene = SkeletonUtils.clone(gltf.scene);

      // Exact verified human scale for each .GLB model so every human stands ~1.72m - 1.82m
      // with shoes planted flush on y = 0 (avoids SkinnedMesh Box3 distortion)
      const heightVar = isPlayer ? 1.0 : 0.96 + (seed % 5) * 0.025;
      const widthVar = isKamal
        ? 1.12
        : isSikder
        ? 1.14
        : isPlayer
        ? 1.0
        : 0.95 + (seed % 4) * 0.035;

      if (modelKey === 'hvgirl') {
        // HVGirl.glb is ~22.58m tall natively; scale uniformly to ~1.72m human height!
        const s = 0.076 * heightVar;
        clonedScene.scale.setScalar(s);
      } else if (modelKey === 'soldier' || modelKey === 'michelle') {
        // Uniform scaling only — non-uniform Y stretch visibly distorts faces
        // and limbs on fully sculpted humans.
        const s = heightVar;
        clonedScene.scale.setScalar(s);
      } else {
        // rpm_male.glb (1.85m native) and readyplayerme1.glb (1.87m native)
        const baseScale = 0.96;
        clonedScene.scale.set(
          baseScale * widthVar,
          baseScale * heightVar,
          baseScale * widthVar
        );
      }

      // Face forward (+Z) in the game engine's coordinate system
      if (modelKey === 'soldier' || modelKey === 'hvgirl') {
        clonedScene.rotation.y = Math.PI;
      }

      const skinTint = new THREE.Color(
        SOUTH_ASIAN_SKIN_TONES[seed % SOUTH_ASIAN_SKIN_TONES.length]
      );
      // Keep garment colours close to the authored palette: heavy white mixing
      // was making panjabis and shirts look neon and plastic.
      const brightTopTint = new THREE.Color(
        isSikder ? '#334155' : shirtColor
      ).lerp(new THREE.Color('#ffffff'), 0.12);
      const brightBottomTint = new THREE.Color(
        isSikder ? '#e2e8f0' : pantsColor
      ).lerp(new THREE.Color('#ffffff'), 0.1);
      const lungiPal = LUNGI_PALETTES[seed % LUNGI_PALETTES.length];
      const lungiTex = wearsLungi
        ? createLungiPatternTexture(lungiPal.a, lungiPal.b)
        : null;

      // Player modern streetwear textures from equipped wardrobe
      let playerTopTex = '/textures/modern_street_jacket.png';
      let playerBotTex = '/textures/modern_denim_bottom.png';
      if (isPlayer) {
        try {
          const store = useGameStore.getState();
          const eqOutfit = store.outfits.find((o) => o.id === store.equippedOutfitId);
          if (eqOutfit?.textureTop) playerTopTex = eqOutfit.textureTop;
          if (eqOutfit?.textureBottom) playerBotTex = eqOutfit.textureBottom;
        } catch {}
      }

      // Customize sub-meshes & materials while preserving photorealistic baked PBR textures!
      clonedScene.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const m = child as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;

          // Hide sci-fi helmet visor on Soldier.glb so DMP officer looks human
          if (m.name === 'vanguard_visor') {
            m.visible = false;
            return;
          }

          // Player (Arif Rahman) is a young Dhaka hero: ALWAYS clean dark hair, NO fedora hat / headwear / beard
          if (isPlayer) {
            if (
              m.name === 'Wolf3D_Headwear' ||
              m.name === 'Mesh' ||
              m.name === 'Wolf3D_Beard'
            ) {
              m.visible = false;
              return;
            }
          }

          // Beard & headwear for NPCs: readyplayerme1.glb uses 'Wolf3D_Beard' and
          // 'Wolf3D_Headwear' / 'Mesh'. Women and player never get a beard.
          if (m.name === 'Wolf3D_Beard') {
            m.visible =
              !isPlayer &&
              !isFemale &&
              (isKamal ||
                isSikder ||
                isHajiElder ||
                wearsLungi ||
                seed % 2 === 0);
          }
          if (m.name === 'Mesh' || m.name === 'Wolf3D_Headwear') {
            m.visible =
              !isPlayer &&
              !isFemale &&
              (isHajiElder || isKamal || (wearsLungi && seed % 2 === 0));
          }

          const mat = (
            Array.isArray(m.material)
              ? m.material[0].clone()
              : (m.material as THREE.MeshStandardMaterial).clone()
          ) as THREE.MeshStandardMaterial;
          m.material = mat;
          if (modelKey === 'michelle') {
            mat.roughness = Math.min(0.85, Math.max(0.6, mat.roughness ?? 0.7));
            mat.metalness = 0;
          }
          const matName = mat.name || '';

          if (
            m.name === 'Wolf3D_Outfit_Top' ||
            matName === 'Wolf3D_Outfit_Top' ||
            matName === 'T-shirt'
          ) {
            const clothPbr = getProceduralPBRSet('wall_plaster', '#ffffff', 5, 5);
            mat.normalMap = clothPbr.normalMap;
            mat.normalScale = new THREE.Vector2(0.14, 0.14);
            mat.roughnessMap = clothPbr.roughnessMap;
            mat.metalnessMap = null;
            if (isPlayer || (!wearsLungi && !isHajiElder)) {
              mat.map = loadRealTexture(isPlayer ? playerTopTex : '/textures/modern_street_jacket.png');
            }
            if (isPlayer) {
              mat.color.set('#ffffff');
            } else {
              mat.color.copy(brightTopTint);
            }
            mat.roughness = 0.72;
            mat.metalness = 0.08;
            mat.needsUpdate = true;
          } else if (
            m.name === 'Wolf3D_Outfit_Bottom' ||
            matName === 'Wolf3D_Outfit_Bottom' ||
            matName === 'short'
          ) {
            const denimPbr = getProceduralPBRSet('wall_plaster', '#ffffff', 6, 6);
            mat.normalMap = denimPbr.normalMap;
            mat.normalScale = new THREE.Vector2(0.18, 0.18);
            mat.roughnessMap = denimPbr.roughnessMap;
            mat.metalnessMap = null;
            if (wearsLungi && lungiTex) {
              mat.map = lungiTex;
              mat.color.set('#ffffff');
            } else {
              mat.map = loadRealTexture(isPlayer ? playerBotTex : '/textures/modern_denim_bottom.png');
              if (isPlayer) {
                mat.color.set('#ffffff');
              } else {
                mat.color.copy(brightBottomTint);
              }
            }
            mat.roughness = 0.85;
            mat.metalness = 0.05;
            mat.needsUpdate = true;
          } else if (
            m.name === 'Wolf3D_Outfit_Footwear' ||
            matName === 'Wolf3D_Outfit_Footwear'
          ) {
            mat.normalMap = null;
            mat.roughnessMap = null;
            mat.metalnessMap = null;
            mat.map = loadRealTexture('/textures/modern_sneakers.png');
            mat.color.set('#ffffff');
            mat.roughness = 0.55;
            mat.metalness = 0.1;
            mat.needsUpdate = true;
          } else if (
            m.name === 'Wolf3D_Hair' ||
            matName === 'Wolf3D_Hair'
          ) {
            mat.color.set('#181411');
            mat.roughness = 0.45;
            mat.needsUpdate = true;
          } else if (
            m.name === 'Wolf3D_Skin' ||
            m.name === 'Wolf3D_Head' ||
            m.name === 'Wolf3D_Body' ||
            matName === 'Wolf3D_Skin' ||
            matName === 'skin' ||
            matName.toLowerCase().includes('skin')
          ) {
            mat.color.set('#ffffff').lerp(skinTint, 0.55);
            mat.roughness = 0.52;
            applySkinSSS(mat, SHARED_SUN_DIR_UNIFORM);
          } else if (m.name === 'Mesh' || matName === 'Wolf3D_Headwear') {
            mat.color.set(
              isHajiElder ? '#ffffff' : wearsLungi ? '#f87171' : '#93c5fd'
            );
          } else if (modelKey === 'soldier') {
            const tacPbr = getProceduralPBRSet('wall_plaster', '#ffffff', 5, 5);
            mat.normalMap = tacPbr.normalMap;
            mat.normalScale = new THREE.Vector2(0.16, 0.16);
            mat.roughnessMap = tacPbr.roughnessMap;
            mat.color.set('#ffffff').lerp(brightTopTint, 0.18);
          }

          m.material = mat;
        }
      });

      // Set up skeletal animation: native AnimationMixer for Soldier,
      // and smooth humanoid bone rig for ReadyPlayerMe & Michelle
      if (
        modelKey === 'soldier' &&
        gltf.animations &&
        gltf.animations.length > 0
      ) {
        // Strip mixamorig: prefix on all node names so Three.js PropertyBinding matches tracks
        clonedScene.traverse((o) => {
          if (o.name.startsWith('mixamorig')) {
            o.name = o.name.replace(/^mixamorig[:_]?/, '');
          }
        });

        const normalizeClip = (clip: THREE.AnimationClip) => {
          const c = clip.clone();
          c.tracks = c.tracks.map((t) => {
            const track = t.clone();
            track.name = track.name.replace(/^mixamorig[:_]?/, '');
            return track;
          });
          return c;
        };

        const mixer = new THREE.AnimationMixer(clonedScene);
        const rawIdle =
          THREE.AnimationClip.findByName(gltf.animations, 'Idle') ||
          THREE.AnimationClip.findByName(gltf.animations, 'idle') ||
          gltf.animations[0];
        const rawWalk =
          THREE.AnimationClip.findByName(gltf.animations, 'Walk') ||
          THREE.AnimationClip.findByName(gltf.animations, 'Walking') ||
          THREE.AnimationClip.findByName(gltf.animations, 'walk') ||
          rawIdle;
        const rawRun =
          THREE.AnimationClip.findByName(gltf.animations, 'Run') ||
          THREE.AnimationClip.findByName(gltf.animations, 'run') ||
          rawWalk;

        const idleClip = normalizeClip(rawIdle);
        const walkClip = normalizeClip(rawWalk);
        const runClip = normalizeClip(rawRun);

        const actions: CharacterLimbs['actions'] = {};
        if (idleClip) {
          actions.idle = mixer.clipAction(idleClip);
          actions.idle.play();
        }
        if (walkClip) actions.walk = mixer.clipAction(walkClip);
        if (runClip) actions.run = mixer.clipAction(runClip);

        limbs.mixer = mixer;
        limbs.actions = actions;
        limbs.currentActionName = 'idle';

        // Driving and resting rig for Soldier so driving postures & relaxed arms never T-pose
        const soldierRig: RpmBoneRig = { phase: 0 };
        clonedScene.traverse((node) => {
          const n = node.name;
          if (n === 'LeftUpLeg') soldierRig.leftUpLeg = { bone: node as THREE.Bone, rest: node.quaternion.clone() };
          else if (n === 'RightUpLeg') soldierRig.rightUpLeg = { bone: node as THREE.Bone, rest: node.quaternion.clone() };
          else if (n === 'LeftLeg') soldierRig.leftLeg = { bone: node as THREE.Bone, rest: node.quaternion.clone() };
          else if (n === 'RightLeg') soldierRig.rightLeg = { bone: node as THREE.Bone, rest: node.quaternion.clone() };
          else if (n === 'LeftFoot') soldierRig.leftFoot = { bone: node as THREE.Bone, rest: node.quaternion.clone() };
          else if (n === 'RightFoot') soldierRig.rightFoot = { bone: node as THREE.Bone, rest: node.quaternion.clone() };
          else if (n === 'LeftArm') soldierRig.leftArm = { bone: node as THREE.Bone, rest: node.quaternion.clone() };
          else if (n === 'RightArm') soldierRig.rightArm = { bone: node as THREE.Bone, rest: node.quaternion.clone() };
          else if (n === 'LeftForeArm') soldierRig.leftForeArm = { bone: node as THREE.Bone, rest: node.quaternion.clone() };
          else if (n === 'RightForeArm') soldierRig.rightForeArm = { bone: node as THREE.Bone, rest: node.quaternion.clone() };
          else if (n === 'Spine') soldierRig.spine = { bone: node as THREE.Bone, rest: node.quaternion.clone() };
        });
        limbs.driveRig = soldierRig;
      } else {
        // Humanoid Skeleton Bone Rig (rpm_male.glb, readyplayerme1.glb, Michelle.glb)
        const rig: RpmBoneRig = { phase: seed * 1.3 };
        // Relaxed arm quaternions in Mixamo shoulder space so Michelle is never in T-pose
        const relaxedLeftArmQuat = new THREE.Quaternion(
          0.476682,
          0.0426,
          -0.058619,
          0.876084
        );
        const relaxedRightArmQuat = new THREE.Quaternion(
          0.47668,
          -0.042601,
          0.058619,
          0.876085
        );
        // Bring ReadyPlayerMe arms inward from 30° A-pose to natural relaxed standing posture
        const rpmAdductQuat = new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(1, 0, 0),
          0.3
        );

        clonedScene.traverse((node) => {
          const n = node.name.replace(/^mixamorig[:_]?/, '');
          if (n === 'LeftUpLeg')
            rig.leftUpLeg = { bone: node, rest: node.quaternion.clone() };
          else if (n === 'RightUpLeg')
            rig.rightUpLeg = { bone: node, rest: node.quaternion.clone() };
          else if (n === 'LeftLeg')
            rig.leftLeg = { bone: node, rest: node.quaternion.clone() };
          else if (n === 'RightLeg')
            rig.rightLeg = { bone: node, rest: node.quaternion.clone() };
          else if (n === 'LeftFoot')
            rig.leftFoot = { bone: node, rest: node.quaternion.clone() };
          else if (n === 'RightFoot')
            rig.rightFoot = { bone: node, rest: node.quaternion.clone() };
          else if (n === 'LeftArm') {
            if (modelKey === 'michelle') {
              node.quaternion.copy(relaxedLeftArmQuat);
            } else {
              node.quaternion.multiply(rpmAdductQuat);
            }
            rig.leftArm = { bone: node, rest: node.quaternion.clone() };
          } else if (n === 'RightArm') {
            if (modelKey === 'michelle') {
              node.quaternion.copy(relaxedRightArmQuat);
            } else {
              node.quaternion.multiply(rpmAdductQuat);
            }
            rig.rightArm = { bone: node, rest: node.quaternion.clone() };
          } else if (n === 'LeftForeArm')
            rig.leftForeArm = { bone: node, rest: node.quaternion.clone() };
          else if (n === 'RightForeArm')
            rig.rightForeArm = { bone: node, rest: node.quaternion.clone() };
          else if (n === 'Spine')
            rig.spine = { bone: node, rest: node.quaternion.clone() };
        });
        limbs.rpmRig = rig;
        limbs.driveRig = rig;
      }

      // Upgrade to real 65-bone Mixamo motion capture from HVGirl.glb
      // (Idle + Walking) retargeted onto rpm_male / readyplayerme1 / Michelle.
      // Verified in Node: Head stays ~[0,1.64,-0.04], hands swing naturally.
      if (modelKey !== 'soldier') {
        ensureModelLoaded('hvgirl', (hvGltf) => {
          try {
            if (!hvGltf.animations || hvGltf.animations.length === 0) return;
            const isMichelle = modelKey === 'michelle';
            const isHvGirl = modelKey === 'hvgirl';
            // HVGirl.glb is authored Z-up, so its Hips rotation only lines up
            // with the Y-up RPM rig after a -90deg X correction. Michelle.glb & HVGirl.glb
            // already share HVGirl's rig/orientation and need no fix.
            const hipsFix = new THREE.Quaternion().setFromAxisAngle(
              new THREE.Vector3(1, 0, 0),
              Math.PI / 2
            );
            const retarget = (clip: THREE.AnimationClip) => {
              const c = clip.clone();
              // HVGirl.glb's clips carry centimetre-scale .position/.scale tracks
              // that would shatter the RPM skeleton; rotation-only retargeting
              // keeps Head at ~1.64m with hands at ±0.30m (verified in Node).
              c.tracks = c.tracks
                .filter((track) => track.name.endsWith('.quaternion'))
                .map((track) => {
                const t = track.clone();
                t.name = t.name.replace(/^mixamorig[:_]?/, '');
                if (!isMichelle && !isHvGirl && t.name === 'Hips.quaternion') {
                  const v = (t as unknown as { values: number[] }).values;
                  const q = new THREE.Quaternion();
                  const q2 = new THREE.Quaternion();
                  for (let i = 0; i < v.length; i += 4) {
                    q.set(v[i], v[i + 1], v[i + 2], v[i + 3]);
                    q2.copy(hipsFix).multiply(q);
                    v[i] = q2.x;
                    v[i + 1] = q2.y;
                    v[i + 2] = q2.z;
                    v[i + 3] = q2.w;
                  }
                }
                return t;
              });
              return c;
            };
            const idleClip =
              THREE.AnimationClip.findByName(hvGltf.animations, 'Idle') ||
              hvGltf.animations[0];
            const walkClip =
              THREE.AnimationClip.findByName(hvGltf.animations, 'Walking') ||
              THREE.AnimationClip.findByName(hvGltf.animations, 'Walk') ||
              idleClip;
            if (!idleClip) return;
            // GLTFLoader sanitizes 'mixamorig:' to 'mixamorig_', so Michelle's
            // bones must be renamed to the bare Mixamo names or the clips
            // silently bind to nothing (verified: hips stayed frozen before).
            if (isMichelle || isHvGirl) {
              clonedScene.traverse((o) => {
                if (o.name.startsWith('mixamorig')) {
                  o.name = o.name.replace(/^mixamorig[:_]?/, '');
                }
              });
            }
            const mixer = new THREE.AnimationMixer(clonedScene);
            const actions: CharacterLimbs['actions'] = {};
            actions.idle = mixer.clipAction(retarget(idleClip));
            actions.idle.play();
            // De-sync the crowd so no two people breathe/stand in lockstep.
            actions.idle.time =
              ((seed * 0.6180339887) % 1) * idleClip.duration;
            actions.idle.timeScale = 0.92 + ((seed % 7) / 7) * 0.18;
            if (walkClip) actions.walk = mixer.clipAction(retarget(walkClip));
            if (walkClip) {
              actions.run = mixer.clipAction(retarget(walkClip));
              actions.run.timeScale = 1.7;
            }
            limbs.mixer = mixer;
            limbs.actions = actions;
            limbs.currentActionName = 'idle';
            limbs.rpmRig = undefined;
          } catch {}
        });
      }

      // Cache upper-body bones for aim/slash overrides on the mixer path.
      {
        let ra: THREE.Object3D | undefined;
        let rfa: THREE.Object3D | undefined;
        let la: THREE.Object3D | undefined;
        let lfa: THREE.Object3D | undefined;
        let sp: THREE.Object3D | undefined;
        clonedScene.traverse((node) => {
          const n = node.name.replace(/^mixamorig[:_]?/, '');
          if (n === 'RightArm' && !ra) ra = node;
          else if (n === 'RightForeArm' && !rfa) rfa = node;
          else if (n === 'LeftArm' && !la) la = node;
          else if (n === 'LeftForeArm' && !lfa) lfa = node;
          else if (n === 'Spine' && !sp) sp = node;
        });
        if (ra && rfa) {
          limbs.aimBones = {
            rightArm: ra,
            rightArmRest: ra.quaternion.clone(),
            rightForeArm: rfa,
            rightForeArmRest: rfa.quaternion.clone(),
            leftArm: la,
            leftArmRest: la ? la.quaternion.clone() : undefined,
            leftForeArm: lfa,
            leftForeArmRest: lfa ? lfa.quaternion.clone() : undefined,
            spine: sp,
            spineRest: sp ? sp.quaternion.clone() : undefined,
          };
        }
      }

      // Cache weapon hand, left hand, and upper spine bones for holster / slung weapon positioning
      {
        let rightHand: THREE.Object3D | undefined;
        let leftHand: THREE.Object3D | undefined;
        let spineBone: THREE.Object3D | undefined;
        clonedScene.traverse((node) => {
          const n = node.name.replace(/^mixamorig[:_]?/, '');
          if (!rightHand && n === 'RightHand') rightHand = node;
          if (!leftHand && n === 'LeftHand') leftHand = node;
          if (!spineBone && (n === 'Spine2' || n === 'Spine1' || n === 'Spine')) spineBone = node;
        });

        limbs.weaponHand = rightHand;
        limbs.leftHand = leftHand;
        limbs.spineBone = spineBone;

        if (rightHand) {
          // Cache every right-hand finger joint so the hand can close into a grip.
          const fingers: Array<{
            bone: THREE.Object3D;
            rest: THREE.Quaternion;
          }> = [];
          clonedScene.traverse((node) => {
            if (
              /^RightHand(Thumb|Index|Middle|Ring|Pinky)[1-4]$/.test(
                node.name.replace(/^mixamorig[:_]?/, '')
              )
            ) {
              fingers.push({ bone: node, rest: node.quaternion.clone() });
            }
          });
          limbs.fingerBones = fingers;
        }

        // Mount weapon directly to character group for rock-solid 1.0m scale
        // and glitch-free slung back / holster / aiming transforms across all GLTF models
        weaponMesh.scale.set(1.0, 1.0, 1.0);
        weaponMesh.position.set(-0.06, 1.28, -0.18);
        weaponMesh.rotation.set(-1.74, 0.44, 0.28);
        group.add(weaponMesh);
      }
      // Foot-grounding correction: RPM / Michelle / Soldier GLBs have their skeleton root
      // (Hips bone) at ~0.92–1.05m in model Y-space, leaving feet below y=0 in group space.
      // Shift the clonedScene UP so the lowest point (feet) aligns exactly with y=0,
      // which is where playerLimbs.group.position is placed (ground elevation).
      const footYOffset =
        modelKey === 'michelle' ? 0.0
        : modelKey === 'soldier' ? 0.0
        : 0.0; // rpm_male + readyplayerme1 are Y=0 footed after scale; adjust if still floating
      clonedScene.position.y = footYOffset;
      group.add(clonedScene);
      limbs.gltfRoot = clonedScene;

      // Attach authentic 3D Dhaka headgear & eyewear to the Head bone
      let headBone: THREE.Object3D | undefined;
      clonedScene.traverse((node) => {
        if (!headBone && node.name.replace(/^mixamorig[:_]?/, '') === 'Head') {
          headBone = node;
        }
      });
      if (headBone) {
        if (role === 'police_officer' || role === 'security_guard') {
          const cap = new THREE.Group();
          const crown = new THREE.Mesh(
            new THREE.CylinderGeometry(0.115, 0.105, 0.08, 16),
            new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.65 })
          );
          crown.position.y = 0.17;
          const visor = new THREE.Mesh(
            new THREE.CylinderGeometry(0.11, 0.11, 0.015, 14, 1, false, -Math.PI * 0.4, Math.PI * 0.8),
            new THREE.MeshPhysicalMaterial({ color: '#020617', roughness: 0.12, clearcoat: 0.9 })
          );
          visor.position.set(0, 0.135, 0.055);
          const badge = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.018, 0),
            new THREE.MeshStandardMaterial({ color: '#facc15', metalness: 0.95, roughness: 0.15 })
          );
          badge.position.set(0, 0.175, 0.11);
          cap.add(crown, visor, badge);
          headBone.add(cap);
        } else if (isHajiElder) {
          const tupi = new THREE.Mesh(
            new THREE.CylinderGeometry(0.1, 0.105, 0.07, 16),
            new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.85 })
          );
          tupi.position.y = 0.16;
          headBone.add(tupi);
        } else if (isKamal || isSikder) {
          const glasses = new THREE.Group();
          const lensMat = new THREE.MeshPhysicalMaterial({
            color: '#090d16',
            metalness: 0.35,
            roughness: 0.04,
            clearcoat: 1.0,
            envMapIntensity: 1.9,
          });
          [-0.036, 0.036].forEach((gx) => {
            const lens = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.032, 0.015), lensMat);
            lens.position.set(gx, 0.065, 0.105);
            glasses.add(lens);
          });
          const bridge = new THREE.Mesh(
            new THREE.BoxGeometry(0.025, 0.008, 0.012),
            new THREE.MeshStandardMaterial({ color: '#eab308', metalness: 0.95, roughness: 0.18 })
          );
          bridge.position.set(0, 0.07, 0.105);
          glasses.add(bridge);
          headBone.add(glasses);
        }
      }

      // Story Contact Overhead 3D Gold Beacon
      if (isStoryNPC) {
        const beacon = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.16, 0),
          new THREE.MeshBasicMaterial({ color: '#facc15' })
        );
        beacon.position.set(0, 2.08, 0);
        group.add(beacon);
      }
    } catch {}
  });

  return limbs;
}


const _hwPos = new THREE.Vector3();
const _hwQuat = new THREE.Quaternion();
const _spPos = new THREE.Vector3();
const _spQuat = new THREE.Quaternion();
const _spTmp = new THREE.Vector3();
const _invRootMat = new THREE.Matrix4();
const _relMat = new THREE.Matrix4();

// Authentic diagonal back-slung rifle orientation (GTA V / PUBG / The Last of Us):
// Angled diagonally across the upper back from right shoulder to left lower back,
// barrel pointing UP over right shoulder, completely clear of hips and pelvis.
const _slungEuler = new THREE.Euler(-Math.PI / 2 + 0.12, 0.14, -0.42, 'YXZ');
const _slungQuat = new THREE.Quaternion().setFromEuler(_slungEuler);

/**
 * Computes the relative position and rotation of `node` inside `root`'s coordinate space,
 * correctly taking into account all parent translations, rotations, and scales across any GLTF skeleton.
 */
function getNodeTransformInRoot(
  node: THREE.Object3D,
  root: THREE.Object3D,
  outPos: THREE.Vector3,
  outQuat: THREE.Quaternion
) {
  node.updateWorldMatrix(true, false);
  root.updateWorldMatrix(true, false);
  _invRootMat.copy(root.matrixWorld).invert();
  _relMat.multiplyMatrices(_invRootMat, node.matrixWorld);
  outPos.setFromMatrixPosition(_relMat);
  outQuat.setFromRotationMatrix(_relMat);
}

const _axisX = new THREE.Vector3(1, 0, 0);
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);
const _tmpQuat = new THREE.Quaternion();

let sharedUmbrellaCanopyGeo: THREE.ConeGeometry | null = null;
let sharedUmbrellaShaftGeo: THREE.CylinderGeometry | null = null;
const UMBRELLA_PALETTES = ['#1e293b', '#0f766e', '#1d4ed8', '#7c2d12', '#4c1d95'];

export function ensureNpcUmbrella(limbs: CharacterLimbs, visible: boolean, seed = 0) {
  if (!limbs.umbrella) {
    if (!visible) return;
    if (!sharedUmbrellaCanopyGeo) {
      sharedUmbrellaCanopyGeo = new THREE.ConeGeometry(0.58, 0.24, 10, 1, true);
    }
    if (!sharedUmbrellaShaftGeo) {
      sharedUmbrellaShaftGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.85, 6);
    }
    const umbrella = new THREE.Group();
    const color = UMBRELLA_PALETTES[Math.abs(Math.floor(seed)) % UMBRELLA_PALETTES.length];
    const canopyMat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.45,
      side: THREE.DoubleSide,
    });
    const shaftMat = new THREE.MeshStandardMaterial({
      color: '#94a3b8',
      metalness: 0.7,
      roughness: 0.35,
    });
    const canopy = new THREE.Mesh(sharedUmbrellaCanopyGeo, canopyMat);
    canopy.position.y = 0.42;
    const shaft = new THREE.Mesh(sharedUmbrellaShaftGeo, shaftMat);
    shaft.position.y = 0.0;
    umbrella.add(canopy, shaft);
    umbrella.position.set(0.16, 1.72, 0.14);
    umbrella.rotation.set(0.12, 0, -0.1);
    limbs.group.add(umbrella);
    limbs.umbrella = umbrella;
  }
  limbs.umbrella.visible = visible;
}

export function setCharacterAnimationState(
  limbs: CharacterLimbs,
  targetState: 'idle' | 'walk' | 'run' | 'swim',
  dt: number,
  attackTimer = 0,
  isAimingGun = false,
  /** Playback speed for the walk/run clip; keeps feet in sync with the ground. */
  speedScale = 1,
  weaponCategory: 'fists' | 'melee' | 'pistol' | 'rifle' = 'fists',
  comboStep = 0
) {
  // Close the right hand into a grip around the weapon (fingers curl on +X,
  // measured on the live RPM hand: index tip travels 3.0cm toward the palm at
  // 0.7 rad). Relaxed when nothing is held.
  if (limbs.fingerBones && limbs.fingerBones.length > 0) {
    const holdsWeapon = limbs.weaponMesh.children.length > 0;
    const target = holdsWeapon ? 1 : 0;
    // Reuse the rig accumulator's field for smoothing.
    const cur = limbs.gripAmount ?? target;
    const next = cur + (target - cur) * Math.min(1, dt * 9);
    limbs.gripAmount = next;
    for (const f of limbs.fingerBones) {
      const name = f.bone.name.replace(/^mixamorig[:_]?/, '');
      const isThumb = name.startsWith('RightHandThumb');
      // Thumb wraps across the grip and therefore curls less.
      const amount = next * (isThumb ? 0.45 : 1.15);
      _tmpQuat.setFromAxisAngle(_axisX, amount);
      f.bone.quaternion.copy(f.rest).multiply(_tmpQuat);
    }
  }

  // 1. Drive ReadyPlayerMe & Michelle 3D Human Skeleton Bones smoothly
  if (limbs.rpmRig) {
    const rig = limbs.rpmRig;
    const isSwim = targetState === 'swim';
    const speed =
      isSwim ? 7.5 : targetState === 'run' ? 14 : targetState === 'walk' ? 9 : 2.2;
    rig.phase += dt * speed;

    const amp =
      isSwim ? 0.34 : targetState === 'run' ? 0.65 : targetState === 'walk' ? 0.42 : 0.03;
    const s = Math.sin(rig.phase) * amp;

    if (rig.leftUpLeg) {
      _tmpQuat.setFromAxisAngle(_axisX, s);
      rig.leftUpLeg.bone.quaternion
        .copy(rig.leftUpLeg.rest)
        .multiply(_tmpQuat);
    }
    if (rig.rightUpLeg) {
      _tmpQuat.setFromAxisAngle(_axisX, -s);
      rig.rightUpLeg.bone.quaternion
        .copy(rig.rightUpLeg.rest)
        .multiply(_tmpQuat);
    }
    if (rig.leftLeg) {
      const kneeBend = isSwim
        ? -0.25 - Math.max(0, -s) * 0.45
        : targetState === 'idle'
        ? 0
        : -Math.max(0, -s) * 0.85;
      _tmpQuat.setFromAxisAngle(_axisX, kneeBend);
      rig.leftLeg.bone.quaternion.copy(rig.leftLeg.rest).multiply(_tmpQuat);
    }
    if (rig.rightLeg) {
      const kneeBend = isSwim
        ? -0.25 - Math.max(0, s) * 0.45
        : targetState === 'idle'
        ? 0
        : -Math.max(0, s) * 0.85;
      _tmpQuat.setFromAxisAngle(_axisX, kneeBend);
      rig.rightLeg.bone.quaternion.copy(rig.rightLeg.rest).multiply(_tmpQuat);
    }
    if (rig.leftFoot) {
      const ankleFlex = targetState === 'idle' ? 0 : s * 0.32;
      _tmpQuat.setFromAxisAngle(_axisX, ankleFlex);
      rig.leftFoot.bone.quaternion.copy(rig.leftFoot.rest).multiply(_tmpQuat);
    }
    if (rig.rightFoot) {
      const ankleFlex = targetState === 'idle' ? 0 : -s * 0.32;
      _tmpQuat.setFromAxisAngle(_axisX, ankleFlex);
      rig.rightFoot.bone.quaternion.copy(rig.rightFoot.rest).multiply(_tmpQuat);
    }
    if (rig.spine) {
      const sprintLean =
        isSwim
          ? 0.88 + Math.sin(rig.phase * 0.5) * 0.06
          : targetState === 'run'
          ? 0.14
          : targetState === 'walk'
          ? 0.05
          : Math.sin(rig.phase) * 0.015;
      _tmpQuat.setFromAxisAngle(_axisX, sprintLean);
      rig.spine.bone.quaternion.copy(rig.spine.rest).multiply(_tmpQuat);
    }
    if (limbs.gltfRoot) {
      limbs.gltfRoot.rotation.x = isSwim ? 0.18 : 0;
      limbs.gltfRoot.position.y =
        isSwim
          ? -0.10 + Math.sin(rig.phase * 0.5) * 0.04
          : targetState === 'idle'
          ? 0
          : Math.abs(Math.sin(rig.phase)) * 0.025;
    }
    if (rig.leftArm && rig.leftForeArm) {
      if (weaponCategory === 'rifle') {
        if (isAimingGun || attackTimer > 0) {
          _tmpQuat.setFromAxisAngle(_axisZ, 1.15);
          rig.leftArm.bone.quaternion.copy(rig.leftArm.rest).multiply(_tmpQuat);
          _tmpQuat.setFromAxisAngle(_axisZ, 0.45);
          rig.leftForeArm.bone.quaternion.copy(rig.leftForeArm.rest).multiply(_tmpQuat);
        } else {
          // Slung on back: arms swing naturally with gait
          _tmpQuat.setFromAxisAngle(_axisZ, -s * 0.7);
          rig.leftArm.bone.quaternion.copy(rig.leftArm.rest).multiply(_tmpQuat);
          const elbowBend =
            targetState === 'run'
              ? -0.65 - Math.max(0, s) * 0.35
              : targetState === 'walk'
              ? -0.28 - Math.max(0, s) * 0.22
              : -0.12;
          _tmpQuat.setFromAxisAngle(_axisZ, elbowBend);
          rig.leftForeArm.bone.quaternion
            .copy(rig.leftForeArm.rest)
            .multiply(_tmpQuat);
        }
      } else if (weaponCategory === 'pistol' && (isAimingGun || attackTimer > 0)) {
        _tmpQuat.setFromAxisAngle(_axisZ, 0.85);
        rig.leftArm.bone.quaternion.copy(rig.leftArm.rest).multiply(_tmpQuat);
        _tmpQuat.setFromAxisAngle(_axisZ, 0.55);
        rig.leftForeArm.bone.quaternion.copy(rig.leftForeArm.rest).multiply(_tmpQuat);
      } else if (weaponCategory === 'fists' && attackTimer > 0) {
        if (comboStep === 0) {
          const p = Math.sin((attackTimer / 0.32) * Math.PI);
          _tmpQuat.setFromAxisAngle(_axisZ, 1.35 * p);
          rig.leftArm.bone.quaternion.copy(rig.leftArm.rest).multiply(_tmpQuat);
          _tmpQuat.setFromAxisAngle(_axisZ, 0.25 * p);
          rig.leftForeArm.bone.quaternion.copy(rig.leftForeArm.rest).multiply(_tmpQuat);
        } else {
          _tmpQuat.setFromAxisAngle(_axisZ, 0.72);
          rig.leftArm.bone.quaternion.copy(rig.leftArm.rest).multiply(_tmpQuat);
          _tmpQuat.setFromAxisAngle(_axisZ, 0.65);
          rig.leftForeArm.bone.quaternion.copy(rig.leftForeArm.rest).multiply(_tmpQuat);
        }
      } else if (isSwim) {
        const stroke = Math.sin(rig.phase);
        _tmpQuat.setFromAxisAngle(_axisZ, 0.72 + stroke * 0.55);
        rig.leftArm.bone.quaternion.copy(rig.leftArm.rest).multiply(_tmpQuat);
        _tmpQuat.setFromAxisAngle(_axisZ, -0.42 - Math.max(0, stroke) * 0.45);
        rig.leftForeArm.bone.quaternion.copy(rig.leftForeArm.rest).multiply(_tmpQuat);
      } else {
        _tmpQuat.setFromAxisAngle(_axisZ, -s * 0.7);
        rig.leftArm.bone.quaternion.copy(rig.leftArm.rest).multiply(_tmpQuat);
        const elbowBend =
          targetState === 'run'
            ? -0.65 - Math.max(0, s) * 0.35
            : targetState === 'walk'
            ? -0.28 - Math.max(0, s) * 0.22
            : -0.12;
        _tmpQuat.setFromAxisAngle(_axisZ, elbowBend);
        rig.leftForeArm.bone.quaternion
          .copy(rig.leftForeArm.rest)
          .multiply(_tmpQuat);
      }
    }
    if (rig.rightArm && rig.rightForeArm) {
      if (isSwim) {
        const stroke = -Math.sin(rig.phase);
        _tmpQuat.setFromAxisAngle(_axisZ, -0.72 - stroke * 0.55);
        rig.rightArm.bone.quaternion.copy(rig.rightArm.rest).multiply(_tmpQuat);
        _tmpQuat.setFromAxisAngle(_axisZ, 0.42 + Math.max(0, stroke) * 0.45);
        rig.rightForeArm.bone.quaternion.copy(rig.rightForeArm.rest).multiply(_tmpQuat);
      } else if (weaponCategory === 'rifle') {
        const recoilKick = attackTimer > 0 ? Math.sin(attackTimer * 25) * 0.18 : 0;
        if (isAimingGun || attackTimer > 0) {
          _tmpQuat.setFromAxisAngle(_axisZ, -1.22 + recoilKick);
          rig.rightArm.bone.quaternion.copy(rig.rightArm.rest).multiply(_tmpQuat);
          _tmpQuat.setFromAxisAngle(_axisZ, -0.22);
          rig.rightForeArm.bone.quaternion.copy(rig.rightForeArm.rest).multiply(_tmpQuat);
        } else {
          // Slung on back: arms swing naturally with gait
          _tmpQuat.setFromAxisAngle(_axisZ, -s * 0.7);
          rig.rightArm.bone.quaternion.copy(rig.rightArm.rest).multiply(_tmpQuat);
          const rElbowBend =
            targetState === 'run'
              ? -0.65 - Math.max(0, -s) * 0.35
              : targetState === 'walk'
              ? -0.28 - Math.max(0, -s) * 0.22
              : -0.12;
          _tmpQuat.setFromAxisAngle(_axisZ, rElbowBend);
          rig.rightForeArm.bone.quaternion
            .copy(rig.rightForeArm.rest)
            .multiply(_tmpQuat);
        }
      } else if (weaponCategory === 'pistol') {
        const recoilKick = attackTimer > 0 ? Math.sin(attackTimer * 25) * 0.22 : 0;
        if (isAimingGun || attackTimer > 0) {
          _tmpQuat.setFromAxisAngle(_axisZ, -1.15 + recoilKick);
          rig.rightArm.bone.quaternion.copy(rig.rightArm.rest).multiply(_tmpQuat);
          _tmpQuat.setFromAxisAngle(_axisZ, -0.15);
          rig.rightForeArm.bone.quaternion.copy(rig.rightForeArm.rest).multiply(_tmpQuat);
        } else {
          // Low-ready / Holster: relaxed arm posture
          _tmpQuat.setFromAxisAngle(_axisZ, -s * 0.5);
          rig.rightArm.bone.quaternion.copy(rig.rightArm.rest).multiply(_tmpQuat);
          _tmpQuat.setFromAxisAngle(_axisZ, -0.18);
          rig.rightForeArm.bone.quaternion.copy(rig.rightForeArm.rest).multiply(_tmpQuat);
        }
      } else if (attackTimer > 0) {
        if (weaponCategory === 'fists') {
          if (comboStep === 1) {
            const p = Math.sin((attackTimer / 0.32) * Math.PI);
            _tmpQuat.setFromAxisAngle(_axisZ, -1.45 * p);
            rig.rightArm.bone.quaternion.copy(rig.rightArm.rest).multiply(_tmpQuat);
            _tmpQuat.setFromAxisAngle(_axisZ, -0.25 * p);
            rig.rightForeArm.bone.quaternion.copy(rig.rightForeArm.rest).multiply(_tmpQuat);
          } else if (comboStep === 2) {
            const p = Math.sin((attackTimer / 0.35) * Math.PI);
            _tmpQuat.setFromAxisAngle(_axisZ, -1.25 * p);
            rig.rightArm.bone.quaternion.copy(rig.rightArm.rest).multiply(_tmpQuat);
            _tmpQuat.setFromAxisAngle(_axisZ, -0.75 * p);
            rig.rightForeArm.bone.quaternion.copy(rig.rightForeArm.rest).multiply(_tmpQuat);
          } else {
            _tmpQuat.setFromAxisAngle(_axisZ, -0.75);
            rig.rightArm.bone.quaternion.copy(rig.rightArm.rest).multiply(_tmpQuat);
            _tmpQuat.setFromAxisAngle(_axisZ, -0.65);
            rig.rightForeArm.bone.quaternion.copy(rig.rightForeArm.rest).multiply(_tmpQuat);
          }
        } else {
          const swingAngle = -1.35 * Math.sin((attackTimer / 0.35) * Math.PI);
          _tmpQuat.setFromAxisAngle(_axisZ, swingAngle);
          rig.rightArm.bone.quaternion.copy(rig.rightArm.rest).multiply(_tmpQuat);
          _tmpQuat.setFromAxisAngle(_axisZ, -0.45 * Math.sin((attackTimer / 0.35) * Math.PI));
          rig.rightForeArm.bone.quaternion.copy(rig.rightForeArm.rest).multiply(_tmpQuat);
        }
      } else if (weaponCategory === 'melee') {
        _tmpQuat.setFromAxisAngle(_axisZ, -0.25 - s * 0.3);
        rig.rightArm.bone.quaternion.copy(rig.rightArm.rest).multiply(_tmpQuat);
        _tmpQuat.setFromAxisAngle(_axisZ, -0.22);
        rig.rightForeArm.bone.quaternion.copy(rig.rightForeArm.rest).multiply(_tmpQuat);
      } else {
        _tmpQuat.setFromAxisAngle(_axisZ, -s * 0.7);
        rig.rightArm.bone.quaternion.copy(rig.rightArm.rest).multiply(_tmpQuat);
        const rElbowBend =
          targetState === 'run'
            ? -0.65 - Math.max(0, -s) * 0.35
            : targetState === 'walk'
            ? -0.28 - Math.max(0, -s) * 0.22
            : -0.12;
        _tmpQuat.setFromAxisAngle(_axisZ, rElbowBend);
        rig.rightForeArm.bone.quaternion
          .copy(rig.rightForeArm.rest)
          .multiply(_tmpQuat);
      }
    }
  } else if (limbs.mixer && limbs.actions) {
    // 2. Drive native GLTF AnimationMixer for Soldier & mocap-retargeted humans
    const clipName: 'idle' | 'walk' | 'run' =
      targetState === 'swim' ? 'walk' : targetState;
    if (limbs.gltfRoot) {
      limbs.gltfRoot.rotation.x = targetState === 'swim' ? 0.78 : 0;
      limbs.gltfRoot.position.y = targetState === 'swim' ? 0.08 : 0;
    }
    if (limbs.currentActionName !== clipName || !limbs.actions[clipName]?.isRunning()) {
      const prev = limbs.currentActionName
        ? limbs.actions[limbs.currentActionName]
        : undefined;
      const next = limbs.actions[clipName] || limbs.actions.idle;
      if (next) {
        next.reset().setEffectiveWeight(1.0).fadeIn(0.18).play();
        if (prev && prev !== next) {
          prev.fadeOut(0.18);
        }
        limbs.currentActionName = clipName;
      }
    }
    // Sync the gait to the character's real ground speed so the feet stop
    // sliding: crouch-walking plays slower, sprinting plays faster.
    const clampScale = Math.max(0.45, Math.min(1.9, speedScale));
    if (limbs.actions.walk) limbs.actions.walk.timeScale = 0.85 * clampScale;
    if (limbs.actions.run) limbs.actions.run.timeScale = 1.15 * clampScale;
    limbs.mixer.update(dt);

    // Upper-body aim / stance overrides applied AFTER the mixer so gun stances,
    // low-ready carries and fighting combos read cleanly over the mocap base pose.
    if (
      limbs.aimBones &&
      (isAimingGun || attackTimer > 0 || weaponCategory === 'melee' || (weaponCategory === 'pistol' && isAimingGun))
    ) {
      const ab = limbs.aimBones;
      if (weaponCategory === 'rifle') {
        const recoilKick =
          attackTimer > 0 ? Math.sin(attackTimer * 25) * 0.18 : 0;
        if (isAimingGun || attackTimer > 0) {
          _tmpQuat.setFromAxisAngle(_axisZ, -1.22 + recoilKick);
          ab.rightArm.quaternion.copy(ab.rightArmRest).multiply(_tmpQuat);
          _tmpQuat.setFromAxisAngle(_axisZ, -0.22);
          ab.rightForeArm.quaternion
            .copy(ab.rightForeArmRest)
            .multiply(_tmpQuat);
          if (ab.leftArm && ab.leftArmRest) {
            _tmpQuat.setFromAxisAngle(_axisZ, 1.15);
            ab.leftArm.quaternion.copy(ab.leftArmRest).multiply(_tmpQuat);
          }
          if (ab.leftForeArm && ab.leftForeArmRest) {
            _tmpQuat.setFromAxisAngle(_axisZ, 0.45);
            ab.leftForeArm.quaternion.copy(ab.leftForeArmRest).multiply(_tmpQuat);
          }
          if (ab.spine && ab.spineRest) {
            _tmpQuat.setFromAxisAngle(_axisX, -0.09 + recoilKick * 0.35);
            ab.spine.quaternion.copy(ab.spineRest).multiply(_tmpQuat);
          }
        }
      } else if (weaponCategory === 'pistol') {
        const recoilKick =
          attackTimer > 0 ? Math.sin(attackTimer * 25) * 0.22 : 0;
        if (isAimingGun || attackTimer > 0) {
          _tmpQuat.setFromAxisAngle(_axisZ, -1.15 + recoilKick);
          ab.rightArm.quaternion.copy(ab.rightArmRest).multiply(_tmpQuat);
          _tmpQuat.setFromAxisAngle(_axisZ, -0.15);
          ab.rightForeArm.quaternion
            .copy(ab.rightForeArmRest)
            .multiply(_tmpQuat);
          if (ab.leftArm && ab.leftArmRest) {
            _tmpQuat.setFromAxisAngle(_axisZ, 0.85);
            ab.leftArm.quaternion.copy(ab.leftArmRest).multiply(_tmpQuat);
          }
          if (ab.leftForeArm && ab.leftForeArmRest) {
            _tmpQuat.setFromAxisAngle(_axisZ, 0.55);
            ab.leftForeArm.quaternion.copy(ab.leftForeArmRest).multiply(_tmpQuat);
          }
          if (ab.spine && ab.spineRest) {
            _tmpQuat.setFromAxisAngle(_axisX, -0.06);
            ab.spine.quaternion.copy(ab.spineRest).multiply(_tmpQuat);
          }
        }
      } else if (attackTimer > 0) {
        if (weaponCategory === 'fists') {
          if (comboStep === 0) {
            const p = Math.sin((attackTimer / 0.32) * Math.PI);
            if (ab.leftArm && ab.leftArmRest) {
              _tmpQuat.setFromAxisAngle(_axisZ, 1.35 * p);
              ab.leftArm.quaternion.copy(ab.leftArmRest).multiply(_tmpQuat);
            }
            if (ab.leftForeArm && ab.leftForeArmRest) {
              _tmpQuat.setFromAxisAngle(_axisZ, 0.25 * p);
              ab.leftForeArm.quaternion.copy(ab.leftForeArmRest).multiply(_tmpQuat);
            }
            _tmpQuat.setFromAxisAngle(_axisZ, -0.75);
            ab.rightArm.quaternion.copy(ab.rightArmRest).multiply(_tmpQuat);
          } else if (comboStep === 1) {
            const p = Math.sin((attackTimer / 0.32) * Math.PI);
            _tmpQuat.setFromAxisAngle(_axisZ, -1.45 * p);
            ab.rightArm.quaternion.copy(ab.rightArmRest).multiply(_tmpQuat);
            _tmpQuat.setFromAxisAngle(_axisZ, -0.25 * p);
            ab.rightForeArm.quaternion.copy(ab.rightForeArmRest).multiply(_tmpQuat);
            if (ab.leftArm && ab.leftArmRest) {
              _tmpQuat.setFromAxisAngle(_axisZ, 0.75);
              ab.leftArm.quaternion.copy(ab.leftArmRest).multiply(_tmpQuat);
            }
          } else {
            const p = Math.sin((attackTimer / 0.35) * Math.PI);
            _tmpQuat.setFromAxisAngle(_axisZ, -1.25 * p);
            ab.rightArm.quaternion.copy(ab.rightArmRest).multiply(_tmpQuat);
            _tmpQuat.setFromAxisAngle(_axisZ, -0.75 * p);
            ab.rightForeArm.quaternion.copy(ab.rightForeArmRest).multiply(_tmpQuat);
          }
        } else {
          const swingAngle = -1.35 * Math.sin((attackTimer / 0.35) * Math.PI);
          _tmpQuat.setFromAxisAngle(_axisZ, swingAngle);
          ab.rightArm.quaternion.copy(ab.rightArmRest).multiply(_tmpQuat);
          _tmpQuat.setFromAxisAngle(
            _axisZ,
            -0.45 * Math.sin((attackTimer / 0.35) * Math.PI)
          );
          ab.rightForeArm.quaternion
            .copy(ab.rightForeArmRest)
            .multiply(_tmpQuat);
        }
      } else if (weaponCategory === 'melee') {
        _tmpQuat.setFromAxisAngle(_axisZ, -0.25);
        ab.rightArm.quaternion.copy(ab.rightArmRest).multiply(_tmpQuat);
        _tmpQuat.setFromAxisAngle(_axisZ, -0.18);
        ab.rightForeArm.quaternion
          .copy(ab.rightForeArmRest)
          .multiply(_tmpQuat);
      }
    }
  }

  // 3. Position and Orient 3D Weapon (Slung on Back / Hip Holster / Two-Handed Aiming)
  // Ensures rifles are realistically slung diagonally on the back when not aiming,
  // completely eliminating pelvic/hip clipping, and cleanly transitioning to hands when firing.
  if (limbs.weaponMesh && limbs.weaponMesh.children.length > 0) {
    const wm = limbs.weaponMesh;
    const recoil = attackTimer > 0 ? Math.sin(attackTimer * 28) : 0;

    if (weaponCategory === 'rifle') {
      if (isAimingGun || attackTimer > 0) {
        // TWO-HANDED AIMING & FIRING STANCE:
        // Positioned at shoulder/chest height pointing forward (+Z), with realistic backward recoil
        const recoilDist = recoil * 0.06;
        const recoilPitch = -recoil * 0.18;

        if (limbs.weaponHand) {
          getNodeTransformInRoot(limbs.weaponHand, limbs.group, _hwPos, _hwQuat);
          wm.position.set(_hwPos.x + 0.02, _hwPos.y + 0.04, _hwPos.z + 0.12 - recoilDist);
        } else {
          wm.position.set(0.18, 1.34, 0.42 - recoilDist);
        }
        wm.rotation.set(recoilPitch, 0, 0);
      } else {
        // AUTHENTIC SLUNG-ON-BACK STANCE (GTA V / PUBG / The Last of Us):
        // Slung diagonally across the upper back from mid-left back up over the right shoulder.
        // Barrel extends UP past the right shoulder, stock rests against mid-back.
        // Positioned in character root space for rock-solid stability across all skeletal GLTF models,
        // COMPLETELY CLEAR OF PELVIS, HIPS, AND LEGS!
        wm.position.set(-0.06, 1.28, -0.18);
        wm.rotation.set(-1.74, 0.44, 0.28);
      }
    } else if (weaponCategory === 'pistol') {
      if (isAimingGun || attackTimer > 0) {
        // TWO-HANDED ISOSCELES / WEAVER STANCE:
        const recoilDist = recoil * 0.04;
        const recoilPitch = -recoil * 0.32;

        if (limbs.weaponHand) {
          getNodeTransformInRoot(limbs.weaponHand, limbs.group, _hwPos, _hwQuat);
          wm.position.set(_hwPos.x, _hwPos.y + 0.04, _hwPos.z + 0.10 - recoilDist);
        } else {
          wm.position.set(0.04, 1.36, 0.46 - recoilDist);
        }
        wm.rotation.set(recoilPitch, 0, 0);
      } else {
        // HIP HOLSTER POSITION:
        // Snug at right hip / outer thigh, pointing safely down into holster.
        if (limbs.weaponHand) {
          getNodeTransformInRoot(limbs.weaponHand, limbs.group, _hwPos, _hwQuat);
          wm.position.set(_hwPos.x + 0.02, _hwPos.y + 0.05, _hwPos.z);
        } else {
          wm.position.set(0.22, 0.92, 0.02);
        }
        wm.rotation.set(Math.PI / 2 + 0.05, 0, -0.06);
      }
    } else if (weaponCategory === 'melee') {
      if (attackTimer > 0) {
        // DYNAMIC MELEE COMBOS:
        if (comboStep === 1) {
          // Horizontal Cleave / Swing
          const sweep = Math.sin((1 - attackTimer / 0.35) * Math.PI);
          wm.position.set(0.18 - sweep * 0.35, 1.18, 0.28 + sweep * 0.22);
          wm.rotation.set(0.2, sweep * 1.8, -sweep * 0.5);
        } else if (comboStep === 2) {
          // Brutal Uppercut / Smash
          const fin = Math.sin((1 - attackTimer / 0.35) * Math.PI);
          wm.position.set(0.12, 0.85 + fin * 0.48, 0.24 + fin * 0.22);
          wm.rotation.set(-fin * 1.6, 0, fin * 0.35);
        } else {
          // Overhead Chop / Slash
          const slash = Math.sin((1 - attackTimer / 0.35) * Math.PI);
          wm.position.set(0.22 - slash * 0.15, 1.45 - slash * 0.55, 0.22 + slash * 0.32);
          wm.rotation.set(slash * 1.75, slash * 0.35, 0);
        }
      } else {
        // SAFE RESTING CARRY:
        // Held in right hand pointing safely down along the outer side of the right leg.
        if (limbs.weaponHand) {
          getNodeTransformInRoot(limbs.weaponHand, limbs.group, _hwPos, _hwQuat);
          wm.position.set(_hwPos.x, _hwPos.y - 0.04, _hwPos.z);
        } else {
          wm.position.set(0.24, 0.76, 0.04);
        }
        wm.rotation.set(Math.PI / 2 + 0.15, 0, -0.12);
      }
    }
  }
}

/**
 * Poses the character (player Arif Rahman or NPCs) realistically inside / on any vehicle:
 * - Motorcycle: knees bent back tightly against tank, feet on footpegs, spine leaning over tank,
 *   hands holding handlebar grips, leaning into wheelies and cornering bank angles.
 * - Rickshaw: standing and pedaling on pedals with alternating legs, hands on handlebars.
 * - CNG / Car / Police Cruiser / Pickup / Bus: seated in driver seat with knees bent 90°, hands on steering wheel / handlebar.
 */
export function setDrivingPose(
  limbs: CharacterLimbs,
  vehicleType: VehicleType,
  speed: number,
  steer: number,
  wheeliePitch: number,
  dt = 0.016
) {
  // 1. Hide weapon while driving so hands grip controls
  if (limbs.weaponMesh) {
    limbs.weaponMesh.visible = false;
  }

  // 2. Stop or mute on-foot mixer clips so they do not fight driving bone transforms
  if (limbs.actions) {
    if (limbs.actions.idle && limbs.actions.idle.isRunning()) {
      limbs.actions.idle.stop();
    }
    if (limbs.actions.walk && limbs.actions.walk.isRunning()) {
      limbs.actions.walk.stop();
    }
    if (limbs.actions.run && limbs.actions.run.isRunning()) {
      limbs.actions.run.stop();
    }
    limbs.currentActionName = undefined;
  }

  // 3. Drive the bone rig into realistic vehicle postures
  const rig = limbs.rpmRig || limbs.driveRig;
  if (!rig) return;

  const axisX = new THREE.Vector3(1, 0, 0);
  const axisY = new THREE.Vector3(0, 1, 0);
  const axisZ = new THREE.Vector3(0, 0, 1);
  const tmpQ = new THREE.Quaternion();

  if (vehicleType === 'motorcycle') {
    // MOTORCYCLE BIKER POSE:
    // Thighs rotated forward hugging fuel tank (+0.65 rad on axisX), splayed outward around tank symmetrically (±0.18 rad on axisZ)
    // Knees bent naturally back (-0.92 rad on axisX) angling shins cleanly down to footpegs
    // Feet resting flat on footpegs (+0.12 rad on axisX)
    // Spine leaning forward over fuel tank (0.24 rad) + banking into steer & wheelie
    // Arms reaching forward to handlebar grips (axisX: -1.05 rad, axisZ: ±0.28 rad)
    // Forearms bent inward onto handlebar controls (axisX: -0.65 rad, axisZ: ±0.15 rad)
    if (rig.leftUpLeg) {
      tmpQ.setFromAxisAngle(axisX, 0.65).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, 0.18));
      rig.leftUpLeg.bone.quaternion.copy(rig.leftUpLeg.rest).multiply(tmpQ);
    }
    if (rig.rightUpLeg) {
      tmpQ.setFromAxisAngle(axisX, 0.65).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, -0.18));
      rig.rightUpLeg.bone.quaternion.copy(rig.rightUpLeg.rest).multiply(tmpQ);
    }
    if (rig.leftLeg) {
      tmpQ.setFromAxisAngle(axisX, -0.92);
      rig.leftLeg.bone.quaternion.copy(rig.leftLeg.rest).multiply(tmpQ);
    }
    if (rig.rightLeg) {
      tmpQ.setFromAxisAngle(axisX, -0.92);
      rig.rightLeg.bone.quaternion.copy(rig.rightLeg.rest).multiply(tmpQ);
    }
    if (rig.leftFoot) {
      tmpQ.setFromAxisAngle(axisX, 0.12);
      rig.leftFoot.bone.quaternion.copy(rig.leftFoot.rest).multiply(tmpQ);
    }
    if (rig.rightFoot) {
      tmpQ.setFromAxisAngle(axisX, 0.12);
      rig.rightFoot.bone.quaternion.copy(rig.rightFoot.rest).multiply(tmpQ);
    }
    if (rig.spine) {
      const speedLean = Math.min(0.18, Math.abs(speed) * 0.01);
      const forwardLean = 0.24 + speedLean + wheeliePitch * 0.45;
      const turnLean = -steer * 0.22;
      tmpQ.setFromAxisAngle(axisX, forwardLean).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, turnLean));
      rig.spine.bone.quaternion.copy(rig.spine.rest).multiply(tmpQ);
    }
    if (rig.leftArm) {
      tmpQ.setFromAxisAngle(axisX, -1.05).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, 0.28));
      rig.leftArm.bone.quaternion.copy(rig.leftArm.rest).multiply(tmpQ);
    }
    if (rig.rightArm) {
      tmpQ.setFromAxisAngle(axisX, -1.05).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, -0.28));
      rig.rightArm.bone.quaternion.copy(rig.rightArm.rest).multiply(tmpQ);
    }
    if (rig.leftForeArm) {
      tmpQ.setFromAxisAngle(axisX, -0.65).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, 0.15));
      rig.leftForeArm.bone.quaternion.copy(rig.leftForeArm.rest).multiply(tmpQ);
    }
    if (rig.rightForeArm) {
      tmpQ.setFromAxisAngle(axisX, -0.65).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, -0.15));
      rig.rightForeArm.bone.quaternion.copy(rig.rightForeArm.rest).multiply(tmpQ);
    }
  } else if (vehicleType === 'rickshaw') {
    // RICKSHAW PULLER STANDING & PEDALING POSE:
    const pedalTime = performance.now() * 0.008 * (speed || 0.6);
    const leftPedal = Math.sin(pedalTime);
    const rightPedal = Math.sin(pedalTime + Math.PI);
    if (rig.leftUpLeg) {
      tmpQ.setFromAxisAngle(axisX, 0.35 + leftPedal * 0.22);
      rig.leftUpLeg.bone.quaternion.copy(rig.leftUpLeg.rest).multiply(tmpQ);
    }
    if (rig.rightUpLeg) {
      tmpQ.setFromAxisAngle(axisX, 0.35 + rightPedal * 0.22);
      rig.rightUpLeg.bone.quaternion.copy(rig.rightUpLeg.rest).multiply(tmpQ);
    }
    if (rig.leftLeg) {
      tmpQ.setFromAxisAngle(axisX, -0.55 - Math.max(0, leftPedal) * 0.45);
      rig.leftLeg.bone.quaternion.copy(rig.leftLeg.rest).multiply(tmpQ);
    }
    if (rig.rightLeg) {
      tmpQ.setFromAxisAngle(axisX, -0.55 - Math.max(0, rightPedal) * 0.45);
      rig.rightLeg.bone.quaternion.copy(rig.rightLeg.rest).multiply(tmpQ);
    }
    if (rig.spine) {
      tmpQ.setFromAxisAngle(axisX, 0.25);
      rig.spine.bone.quaternion.copy(rig.spine.rest).multiply(tmpQ);
    }
    if (rig.leftArm) {
      tmpQ.setFromAxisAngle(axisX, -0.85).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, 0.25));
      rig.leftArm.bone.quaternion.copy(rig.leftArm.rest).multiply(tmpQ);
    }
    if (rig.rightArm) {
      tmpQ.setFromAxisAngle(axisX, -0.85).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, -0.25));
      rig.rightArm.bone.quaternion.copy(rig.rightArm.rest).multiply(tmpQ);
    }
    if (rig.leftForeArm) {
      tmpQ.setFromAxisAngle(axisX, -0.55).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, 0.15));
      rig.leftForeArm.bone.quaternion.copy(rig.leftForeArm.rest).multiply(tmpQ);
    }
    if (rig.rightForeArm) {
      tmpQ.setFromAxisAngle(axisX, -0.55).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, -0.15));
      rig.rightForeArm.bone.quaternion.copy(rig.rightForeArm.rest).multiply(tmpQ);
    }
  } else if (vehicleType === 'boat') {
    // WATER TAXI / BOAT HELM STEERING POSE (standing / leaning at helm):
    if (rig.leftUpLeg) {
      tmpQ.setFromAxisAngle(axisX, 0.08).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, 0.06));
      rig.leftUpLeg.bone.quaternion.copy(rig.leftUpLeg.rest).multiply(tmpQ);
    }
    if (rig.rightUpLeg) {
      tmpQ.setFromAxisAngle(axisX, 0.08).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, -0.06));
      rig.rightUpLeg.bone.quaternion.copy(rig.rightUpLeg.rest).multiply(tmpQ);
    }
    if (rig.leftLeg) {
      tmpQ.setFromAxisAngle(axisX, -0.15);
      rig.leftLeg.bone.quaternion.copy(rig.leftLeg.rest).multiply(tmpQ);
    }
    if (rig.rightLeg) {
      tmpQ.setFromAxisAngle(axisX, -0.15);
      rig.rightLeg.bone.quaternion.copy(rig.rightLeg.rest).multiply(tmpQ);
    }
    if (rig.spine) {
      tmpQ.setFromAxisAngle(axisX, 0.14);
      rig.spine.bone.quaternion.copy(rig.spine.rest).multiply(tmpQ);
    }
    if (rig.leftArm) {
      tmpQ.setFromAxisAngle(axisX, -0.95).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, 0.22));
      rig.leftArm.bone.quaternion.copy(rig.leftArm.rest).multiply(tmpQ);
    }
    if (rig.rightArm) {
      tmpQ.setFromAxisAngle(axisX, -0.95).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, -0.22));
      rig.rightArm.bone.quaternion.copy(rig.rightArm.rest).multiply(tmpQ);
    }
    if (rig.leftForeArm) {
      tmpQ.setFromAxisAngle(axisX, -0.65);
      rig.leftForeArm.bone.quaternion.copy(rig.leftForeArm.rest).multiply(tmpQ);
    }
    if (rig.rightForeArm) {
      tmpQ.setFromAxisAngle(axisX, -0.65);
      rig.rightForeArm.bone.quaternion.copy(rig.rightForeArm.rest).multiply(tmpQ);
    }
  } else {
    // CAR, CNG, POLICE CRUISER, PICKUP, BUS SEATED DRIVER:
    // Thighs angled forward (+1.25 rad) with slight symmetric splay (±0.18 on axisZ)
    // Knees bent down (-1.25 rad) towards floor pedals
    // Feet resting on pedals (+0.15 rad)
    // Arms reach forward to steering wheel (axisX: -0.95 rad, axisZ: ±0.30 rad)
    // Forearms bent inward (axisX: -0.45 rad, axisZ: ±0.20 rad) gripping steering wheel
    if (rig.leftUpLeg) {
      tmpQ.setFromAxisAngle(axisX, 1.25).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, 0.18));
      rig.leftUpLeg.bone.quaternion.copy(rig.leftUpLeg.rest).multiply(tmpQ);
    }
    if (rig.rightUpLeg) {
      tmpQ.setFromAxisAngle(axisX, 1.25).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, -0.18));
      rig.rightUpLeg.bone.quaternion.copy(rig.rightUpLeg.rest).multiply(tmpQ);
    }
    if (rig.leftLeg) {
      tmpQ.setFromAxisAngle(axisX, -1.25);
      rig.leftLeg.bone.quaternion.copy(rig.leftLeg.rest).multiply(tmpQ);
    }
    if (rig.rightLeg) {
      tmpQ.setFromAxisAngle(axisX, -1.25);
      rig.rightLeg.bone.quaternion.copy(rig.rightLeg.rest).multiply(tmpQ);
    }
    if (rig.leftFoot) {
      tmpQ.setFromAxisAngle(axisX, 0.15);
      rig.leftFoot.bone.quaternion.copy(rig.leftFoot.rest).multiply(tmpQ);
    }
    if (rig.rightFoot) {
      tmpQ.setFromAxisAngle(axisX, 0.15);
      rig.rightFoot.bone.quaternion.copy(rig.rightFoot.rest).multiply(tmpQ);
    }
    if (rig.spine) {
      tmpQ.setFromAxisAngle(axisX, 0.12);
      rig.spine.bone.quaternion.copy(rig.spine.rest).multiply(tmpQ);
    }
    if (rig.leftArm) {
      tmpQ.setFromAxisAngle(axisX, -0.95).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, 0.30));
      rig.leftArm.bone.quaternion.copy(rig.leftArm.rest).multiply(tmpQ);
    }
    if (rig.rightArm) {
      tmpQ.setFromAxisAngle(axisX, -0.95).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, -0.30));
      rig.rightArm.bone.quaternion.copy(rig.rightArm.rest).multiply(tmpQ);
    }
    if (rig.leftForeArm) {
      tmpQ.setFromAxisAngle(axisX, -0.45).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, 0.20));
      rig.leftForeArm.bone.quaternion.copy(rig.leftForeArm.rest).multiply(tmpQ);
    }
    if (rig.rightForeArm) {
      tmpQ.setFromAxisAngle(axisX, -0.45).multiply(new THREE.Quaternion().setFromAxisAngle(axisZ, -0.20));
      rig.rightForeArm.bone.quaternion.copy(rig.rightForeArm.rest).multiply(tmpQ);
    }
  }

  // Curl fingers naturally to hold grips / steering wheel
  if (limbs.fingerBones && limbs.fingerBones.length > 0) {
    for (const f of limbs.fingerBones) {
      tmpQ.setFromAxisAngle(axisX, 1.15);
      f.bone.quaternion.copy(f.rest).multiply(tmpQ);
    }
  }
}

export function tintCharacterOutfit(
  limbs: CharacterLimbs,
  shirtHex: string,
  pantsHex?: string,
  outfitId = 'modern_bomber'
) {
  if (!limbs.gltfRoot) return;

  let topTexPath = '/textures/modern_street_jacket.png';
  let botTexPath = '/textures/modern_denim_bottom.png';
  if (outfitId === 'modern_denim') {
    topTexPath = '/textures/modern_denim_jacket.png';
    botTexPath = '/textures/modern_denim_bottom.png';
  } else if (outfitId === 'street_hoodie') {
    topTexPath = '/textures/modern_urban_hoodie.png';
    botTexPath = '/textures/modern_black_pants.png';
  } else if (outfitId === 'urban_techwear' || outfitId === 'executive_suit') {
    topTexPath = '/textures/modern_street_jacket.png';
    botTexPath = '/textures/modern_black_pants.png';
  }

  const topTex = loadRealTexture(topTexPath);
  const botTex = loadRealTexture(botTexPath);
  const sneakerTex = loadRealTexture('/textures/modern_sneakers.png');

  limbs.gltfRoot.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const m = child as THREE.Mesh;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (!mat || !('color' in mat)) return;
      if (
        m.name === 'Wolf3D_Outfit_Top' ||
        mat.name === 'Wolf3D_Outfit_Top' ||
        mat.name === 'T-shirt'
      ) {
        mat.map = topTex;
        mat.color.set(shirtHex);
        mat.roughness = 0.65;
        mat.metalness = 0.12;
      } else if (
        m.name === 'Wolf3D_Outfit_Bottom' ||
        mat.name === 'Wolf3D_Outfit_Bottom' ||
        mat.name === 'short'
      ) {
        mat.map = botTex;
        if (pantsHex) mat.color.set(pantsHex);
        mat.roughness = 0.85;
        mat.metalness = 0.05;
      } else if (
        m.name === 'Wolf3D_Outfit_Footwear' ||
        mat.name === 'Wolf3D_Outfit_Footwear'
      ) {
        mat.map = sneakerTex;
        mat.color.set('#ffffff');
      } else if (m.name === 'Mesh' && mat.name === 'Ch03_Body') {
        mat.color.set(shirtHex);
      }
    }
  });
}

export function updateWeaponAttachment(
  weaponGroup: THREE.Group,
  toolId: ToolWeaponId
) {
  while (weaponGroup.children.length > 0) {
    weaponGroup.remove(weaponGroup.children[0]);
  }
  if (toolId === 'fists') return;

  const steelMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    metalness: 0.92,
    roughness: 0.18,
  });
  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    metalness: 0.85,
    roughness: 0.25,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: '#78350f',
    roughness: 0.65,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#eab308',
    metalness: 0.85,
    roughness: 0.22,
  });

  if (toolId === 'ramda') {
    // Authentic Bangladeshi Curved Ramda Machete (দেশীয় রামদা)
    const grip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.028, 0.28, 10).rotateX(Math.PI / 2),
      woodMat
    );
    grip.position.set(0, 0, 0.08);
    weaponGroup.add(grip);

    const bolster = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 0.05, 10).rotateX(Math.PI / 2),
      brassMat
    );
    bolster.position.set(0, 0, 0.22);
    weaponGroup.add(bolster);

    const ramdaShape = new THREE.Shape();
    ramdaShape.moveTo(0, -0.025);
    ramdaShape.lineTo(0.56, -0.045);
    ramdaShape.quadraticCurveTo(0.68, -0.01, 0.64, 0.095);
    ramdaShape.quadraticCurveTo(0.45, 0.06, 0, 0.025);
    ramdaShape.closePath();

    const bladeGeo = new THREE.ExtrudeGeometry(ramdaShape, {
      depth: 0.012,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 2,
    });
    bladeGeo.rotateY(-Math.PI / 2);
    const blade = new THREE.Mesh(bladeGeo, steelMat);
    blade.position.set(0.006, 0, 0.23);
    weaponGroup.add(blade);
    return;
  }

  if (toolId === 'chapati_cleaver') {
    // Old Dhaka Broad Rectangular Chapati Cleaver (পুরান ঢাকার চাপাতি)
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.026, 0.22, 10).rotateX(Math.PI / 2),
      woodMat
    );
    handle.position.set(0, 0, 0.06);
    weaponGroup.add(handle);

    const cleaverBlade = new THREE.Mesh(
      new THREE.BoxGeometry(0.012, 0.14, 0.42),
      steelMat
    );
    cleaverBlade.position.set(0, 0.03, 0.36);
    weaponGroup.add(cleaverBlade);
    return;
  }

  if (toolId === 'cricket_bat') {
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.022, 0.28, 10).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.6 })
    );
    handle.position.set(0, 0, 0.08);
    weaponGroup.add(handle);

    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.045, 0.64),
      new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.45 })
    );
    blade.position.set(0, 0, 0.52);
    weaponGroup.add(blade);
    return;
  }

  if (toolId === 'bamboo_lathi') {
    const stick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.03, 1.25, 10).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#ca8a04', roughness: 0.55 })
    );
    stick.position.set(0, 0, 0.48);
    weaponGroup.add(stick);
    return;
  }

  if (toolId === 'stun_baton') {
    const baton = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 0.68, 10).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: '#0ea5e9',
        emissive: '#0284c7',
        emissiveIntensity: 0.9,
      })
    );
    baton.position.set(0, 0, 0.32);
    weaponGroup.add(baton);
    return;
  }

  if (toolId === 'deshi_pipegun') {
    // Improvised Bangladeshi Deshi One-Shot Pipe Gun (দেশীয় পাইপগান / কাটা রাইফেল)
    const grip = new THREE.Mesh(
      new THREE.BoxGeometry(0.042, 0.16, 0.07),
      woodMat
    );
    grip.position.set(0, -0.07, 0.08);
    grip.rotation.x = 0.32;
    weaponGroup.add(grip);

    const breech = new THREE.Mesh(
      new THREE.BoxGeometry(0.055, 0.065, 0.18),
      brassMat
    );
    breech.position.set(0, 0.02, 0.14);
    weaponGroup.add(breech);

    const pipeBarrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.024, 0.44, 12).rotateX(Math.PI / 2),
      steelMat
    );
    pipeBarrel.position.set(0, 0.03, 0.42);
    weaponGroup.add(pipeBarrel);
    return;
  }

  if (toolId === 'pistol_9mm') {
    // 9mm Type-54 / Beretta Semi-Auto Pistol (৯মিমি পিস্তল)
    const grip = new THREE.Mesh(
      new THREE.BoxGeometry(0.036, 0.14, 0.055),
      gunmetalMat
    );
    grip.position.set(0, -0.06, 0.06);
    grip.rotation.x = 0.25;
    weaponGroup.add(grip);

    const slide = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.048, 0.24),
      steelMat
    );
    slide.position.set(0, 0.025, 0.15);
    weaponGroup.add(slide);
    return;
  }

  if (toolId === 'bd08_rifle') {
    // BD-08 / Type-81 Bangladesh Assault Rifle (বিডি-০৮ অ্যাসল্ট রাইফেল)
    const stock = new THREE.Mesh(
      new THREE.BoxGeometry(0.042, 0.1, 0.26),
      woodMat
    );
    stock.position.set(0, -0.02, -0.08);
    weaponGroup.add(stock);

    const receiver = new THREE.Mesh(
      new THREE.BoxGeometry(0.048, 0.075, 0.28),
      gunmetalMat
    );
    receiver.position.set(0, 0.02, 0.18);
    weaponGroup.add(receiver);

    const handguard = new THREE.Mesh(
      new THREE.BoxGeometry(0.044, 0.058, 0.24),
      woodMat
    );
    handguard.position.set(0, 0.02, 0.42);
    weaponGroup.add(handguard);

    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.016, 0.36, 10).rotateX(Math.PI / 2),
      gunmetalMat
    );
    barrel.position.set(0, 0.03, 0.66);
    weaponGroup.add(barrel);

    // Curved 30-round banana magazine
    const mag = new THREE.Mesh(
      new THREE.BoxGeometry(0.034, 0.18, 0.065),
      gunmetalMat
    );
    mag.position.set(0, -0.09, 0.24);
    mag.rotation.x = -0.35;
    weaponGroup.add(mag);
    return;
  }

  if (toolId === 'police_shotgun') {
    // 12-Gauge Tactical Pump Shotgun (১২-গেজ শটগান)
    const stock = new THREE.Mesh(
      new THREE.BoxGeometry(0.044, 0.11, 0.26),
      gunmetalMat
    );
    stock.position.set(0, -0.02, -0.06);
    weaponGroup.add(stock);

    const receiver = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.075, 0.26),
      steelMat
    );
    receiver.position.set(0, 0.02, 0.18);
    weaponGroup.add(receiver);

    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 0.56, 12).rotateX(Math.PI / 2),
      gunmetalMat
    );
    barrel.position.set(0, 0.04, 0.56);
    weaponGroup.add(barrel);

    const pump = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 0.2, 10).rotateX(Math.PI / 2),
      woodMat
    );
    pump.position.set(0, 0.0, 0.46);
    weaponGroup.add(pump);
    return;
  }

  if (toolId === 'smg_uzi') {
    // Compact Micro-SMG (মাইক্রো এসএমজি)
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.052, 0.085, 0.28),
      gunmetalMat
    );
    body.position.set(0, 0.03, 0.16);
    weaponGroup.add(body);

    const mag = new THREE.Mesh(
      new THREE.BoxGeometry(0.032, 0.22, 0.048),
      gunmetalMat
    );
    mag.position.set(0, -0.1, 0.14);
    weaponGroup.add(mag);

    const suppressor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.18, 12).rotateX(Math.PI / 2),
      steelMat
    );
    suppressor.position.set(0, 0.03, 0.38);
    weaponGroup.add(suppressor);
  }
}

export function createStreetStallMesh(
  type: 'tea_stall' | 'fuchka_stall'
): THREE.Group {
  const group = new THREE.Group();
  const woodTex = loadRealTexture('/textures/hardwood2_diffuse.jpg', 1, 1, true);

  if (type === 'tea_stall') {
    const woodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.7,
    });
    const redCounterMat = new THREE.MeshStandardMaterial({
      color: '#dc2626',
      roughness: 0.5,
    });
    const tinMat = new THREE.MeshStandardMaterial({
      color: '#0284c7',
      metalness: 0.55,
      roughness: 0.35,
    });

    const counter = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 1.05, 1.4),
      redCounterMat
    );
    counter.position.set(0, 0.52, 0);
    counter.castShadow = true;
    group.add(counter);

    const kettle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.22, 0.32, 12),
      new THREE.MeshStandardMaterial({
        color: '#e2e8f0',
        metalness: 0.85,
        roughness: 0.2,
      })
    );
    kettle.position.set(-0.55, 1.21, 0.25);
    group.add(kettle);

    [-0.1, 0.35, 0.75].forEach((jx, idx) => {
      const jar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 0.28, 10),
        new THREE.MeshPhysicalMaterial({
          color: idx === 0 ? '#fde047' : '#fb923c',
          transparent: true,
          opacity: 0.78,
        })
      );
      jar.position.set(jx, 1.19, 0.32);
      group.add(jar);
    });

    const roof = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.14, 2.2), tinMat);
    roof.position.set(0, 2.35, 0.15);
    roof.rotation.x = 0.1;
    roof.castShadow = true;
    group.add(roof);

    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.48, 0.08),
      new THREE.MeshBasicMaterial({ map: createBanglaSignTexture(0) })
    );
    sign.position.set(0, 2.68, 1.12);
    group.add(sign);

    [
      [-1.2, -0.6],
      [1.2, -0.6],
      [-1.2, 0.6],
      [1.2, 0.6],
    ].forEach(([px, pz]) => {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 2.3, 8),
        woodMat
      );
      post.position.set(px, 1.15, pz);
      group.add(post);
    });

    const bench = new THREE.Mesh(
      new THREE.BoxGeometry(2.0, 0.42, 0.45),
      woodMat
    );
    bench.position.set(0, 0.21, 1.25);
    group.add(bench);

    const lantern = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 12, 12),
      new THREE.MeshBasicMaterial({ color: '#fef08a' })
    );
    lantern.position.set(0, 2.08, 0.45);
    group.add(lantern);

    // Hanging banana bunch (সবরি কলা) & stacked ceramic tea cups
    const bananaMat = new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.48 });
    for (let b = 0; b < 5; b++) {
      const ban = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.025, 0.22, 6), bananaMat);
      ban.position.set(0.92 + (b - 2) * 0.055, 1.92, 0.62);
      ban.rotation.z = (b - 2) * 0.14;
      group.add(ban);
    }
    const cupMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.25 });
    for (let c = 0; c < 4; c++) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.032, 0.075, 8), cupMat);
      cup.position.set(-0.95 + (c % 2) * 0.11, 1.09 + Math.floor(c / 2) * 0.075, 0.35);
      group.add(cup);
    }

    const aoShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 2.8),
      new THREE.MeshBasicMaterial({
        map: getVehicleShadowTexture(),
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    );
    aoShadow.rotation.x = -Math.PI / 2;
    aoShadow.position.set(0, 0.02, 0.2);
    group.add(aoShadow);

    return group;
  }

  const cartMat = new THREE.MeshStandardMaterial({
    map: createRickshawArtTexture(3),
    roughness: 0.45,
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.92, 1.3), cartMat);
  body.position.set(0, 0.68, 0);
  body.castShadow = true;
  group.add(body);

  const glassCase = new THREE.Mesh(
    new THREE.BoxGeometry(2.0, 0.58, 0.95),
    new THREE.MeshPhysicalMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.65,
      roughness: 0.1,
    })
  );
  glassCase.position.set(0, 1.42, 0);
  group.add(glassCase);

  const umbrella = new THREE.Mesh(
    new THREE.ConeGeometry(1.75, 0.72, 16),
    new THREE.MeshStandardMaterial({
      map: createRickshawArtTexture(2),
      roughness: 0.4,
    })
  );
  umbrella.position.set(0, 2.62, 0);
  group.add(umbrella);

  const aoShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 2.4),
    new THREE.MeshBasicMaterial({
      map: getVehicleShadowTexture(),
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
    })
  );
  aoShadow.rotation.x = -Math.PI / 2;
  aoShadow.position.set(0, 0.02, 0);
  group.add(aoShadow);

  return group;
}

export function createBurigangaLaunchMesh(): THREE.Group {
  // AUTHENTIC MULTI-DECK SADARGHAT PASSENGER LAUNCH SHIP (এম.ভি. সুন্দরবন / সুরভী স্টাইল)
  const group = new THREE.Group();
  const hullNavyMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.42, metalness: 0.25 });
  const antiFoulRedMat = new THREE.MeshStandardMaterial({ color: '#991b1b', roughness: 0.55 });
  const whiteDeckMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.34 });
  const cabinWallMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.46 });
  const tealLiveryMat = new THREE.MeshStandardMaterial({ color: '#0f766e', roughness: 0.36 });
  const greenLiveryMat = new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.4 });
  const chromeRailMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.85, roughness: 0.22 });
  const darkWindowMat = new THREE.MeshPhysicalMaterial({
    color: '#0f172a',
    roughness: 0.08,
    metalness: 0.45,
    reflectivity: 0.9,
  });
  const warmCabinMat = new THREE.MeshBasicMaterial({ color: '#fde68a' });

  // 1. Sculpted Contoured Ship Planform Hull (Bow at +Z: +19m tapering to Stern -Z: -16.5m)
  const shipShape = new THREE.Shape();
  shipShape.moveTo(0, 19.0);
  shipShape.quadraticCurveTo(3.3, 14.2, 4.45, 7.5);
  shipShape.lineTo(4.45, -14.8);
  shipShape.quadraticCurveTo(3.8, -16.5, 0, -16.5);
  shipShape.quadraticCurveTo(-3.8, -16.5, -4.45, -14.8);
  shipShape.lineTo(-4.45, 7.5);
  shipShape.quadraticCurveTo(-3.3, 14.2, 0, 19.0);

  const mainHullGeo = new THREE.ExtrudeGeometry(shipShape, {
    depth: 1.75,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.14,
    bevelThickness: 0.16,
  });
  mainHullGeo.rotateX(Math.PI / 2);
  const hullUpper = new THREE.Mesh(mainHullGeo, hullNavyMat);
  hullUpper.position.y = 2.05;
  hullUpper.castShadow = true;
  hullUpper.receiveShadow = true;
  group.add(hullUpper);

  // Lower crimson anti-fouling keel + white Plimsoll waterline trim
  const lowerHullGeo = mainHullGeo.clone();
  lowerHullGeo.scale(0.95, 0.48, 0.97);
  const hullLower = new THREE.Mesh(lowerHullGeo, antiFoulRedMat);
  hullLower.position.y = 0.48;
  group.add(hullLower);

  const waterlineGeo = mainHullGeo.clone();
  waterlineGeo.scale(1.015, 0.14, 1.01);
  const waterlineStripe = new THREE.Mesh(waterlineGeo, whiteDeckMat);
  waterlineStripe.position.y = 0.68;
  group.add(waterlineStripe);

  // Bow Anchor Winch, Bulwark & Mooring Bollards on Foredeck
  const foreDeck = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.35, 3.6), whiteDeckMat);
  foreDeck.position.set(0, 2.24, 12.2);
  const anchorWinch = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.1, 10).rotateZ(Math.PI / 2), chromeRailMat);
  anchorWinch.position.set(0, 2.65, 13.6);
  const bowMast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 5.2, 8), whiteDeckMat);
  bowMast.position.set(0, 4.6, 15.6);
  const bowLamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), warmCabinMat);
  bowLamp.position.set(0, 7.2, 15.6);
  group.add(foreDeck, anchorWinch, bowMast, bowLamp);

  [-2.6, 2.6].forEach((bx) => {
    [-10, 0, 10].forEach((bz) => {
      const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.45, 8), hullNavyMat);
      bollard.position.set(bx, 2.35, bz);
      group.add(bollard);
    });
  });

  // Helper to build promenade safety railings & stanchions around a rectangular deck
  const addDeckRailings = (halfW: number, deckY: number, zMin: number, zMax: number) => {
    const railH = 0.92;
    [-halfW, halfW].forEach((rx) => {
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, zMax - zMin), whiteDeckMat);
      topRail.position.set(rx, deckY + railH, (zMin + zMax) * 0.5);
      const midRail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, zMax - zMin), chromeRailMat);
      midRail.position.set(rx, deckY + railH * 0.5, (zMin + zMax) * 0.5);
      group.add(topRail, midRail);

      for (let rz = zMin; rz <= zMax + 0.05; rz += 2.4) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, railH, 0.07), whiteDeckMat);
        post.position.set(rx, deckY + railH * 0.5, rz);
        group.add(post);
      }
    });
    [zMin, zMax].forEach((endZ) => {
      const endRail = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, 0.07, 0.08), whiteDeckMat);
      endRail.position.set(0, deckY + railH, endZ);
      const endMid = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, 0.05, 0.06), chromeRailMat);
      endMid.position.set(0, deckY + railH * 0.5, endZ);
      group.add(endRail, endMid);
    });
  };

  // 2. Deck 1: Main Passenger Promenade Deck (Y = 2.15..4.35)
  const deck1Floor = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.22, 26.5), tealLiveryMat);
  deck1Floor.position.set(0, 2.22, -1.2);
  const cabin1Core = new THREE.Mesh(new THREE.BoxGeometry(6.8, 2.1, 22.8), cabinWallMat);
  cabin1Core.position.set(0, 3.32, -1.0);
  cabin1Core.castShadow = true;
  const trim1 = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.26, 23.0), tealLiveryMat);
  trim1.position.set(0, 4.24, -1.0);
  group.add(deck1Floor, cabin1Core, trim1);
  addDeckRailings(4.15, 2.33, -14.2, 11.8);

  // Individual recessed framed cabin windows along Port & Starboard on Deck 1
  for (let wz = -10.8; wz <= 8.8; wz += 2.2) {
    [-3.43, 3.43].forEach((wx) => {
      const winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.86, 1.38), hullNavyMat);
      winFrame.position.set(wx, 3.42, wz);
      const paneMat = Math.abs(Math.round(wz)) % 2 === 0 ? warmCabinMat : darkWindowMat;
      const winPane = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.70, 1.20), paneMat);
      winPane.position.set(wx, 3.42, wz);
      group.add(winFrame, winPane);
    });
  }

  // 3. Deck 2: VIP Cabin Promenade Deck (Y = 4.35..6.55)
  const deck2Floor = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.22, 22.6), whiteDeckMat);
  deck2Floor.position.set(0, 4.46, -1.2);
  const cabin2Core = new THREE.Mesh(new THREE.BoxGeometry(6.1, 2.0, 18.8), cabinWallMat);
  cabin2Core.position.set(0, 5.52, -1.0);
  cabin2Core.castShadow = true;
  const trim2 = new THREE.Mesh(new THREE.BoxGeometry(6.3, 0.24, 19.0), greenLiveryMat);
  trim2.position.set(0, 6.40, -1.0);
  group.add(deck2Floor, cabin2Core, trim2);
  addDeckRailings(3.80, 4.57, -12.2, 9.8);

  for (let wz = -8.6; wz <= 6.8; wz += 2.2) {
    [-3.08, 3.08].forEach((wx) => {
      const winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.80, 1.32), hullNavyMat);
      winFrame.position.set(wx, 5.62, wz);
      const paneMat = Math.abs(Math.round(wz)) % 3 === 0 ? warmCabinMat : darkWindowMat;
      const winPane = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.64, 1.14), paneMat);
      winPane.position.set(wx, 5.62, wz);
      group.add(winFrame, winPane);
    });
  }

  // Bangla Vessel Nameboard Banner along Deck 2 Side ("এম.ভি. সুন্দরবন-১২")
  const nameTex = createBanglaSignTexture(2);
  const nameMat = new THREE.MeshBasicMaterial({ map: nameTex });
  [-3.14, 3.14].forEach((nx) => {
    const nameSign = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.56, 5.4), nameMat);
    nameSign.position.set(nx, 4.92, 4.2);
    group.add(nameSign);
  });

  // Exterior Companionway Steel Stairs between Decks 1 & 2
  [-3.68, 3.68].forEach((sx) => {
    const stair1 = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.16, 3.2), chromeRailMat);
    stair1.position.set(sx, 3.38, -11.4);
    stair1.rotation.x = 0.68;
    group.add(stair1);
  });

  // 4. Deck 3: Captain's Wheelhouse Bridge & Wing Decks (Y = 6.55..8.75)
  const sunDeck = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.22, 19.6), whiteDeckMat);
  sunDeck.position.set(0, 6.62, -1.0);
  group.add(sunDeck);
  addDeckRailings(3.32, 6.73, -10.6, 8.6);

  const wheelhouse = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.9, 6.4), tealLiveryMat);
  wheelhouse.position.set(0, 7.65, 4.6);
  wheelhouse.castShadow = true;
  const bridgeRoof = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.24, 7.0), whiteDeckMat);
  bridgeRoof.position.set(0, 8.68, 4.6);
  // Wrap-around dark reflective bridge panoramic windows
  const bridgeFrontGlass = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.78, 0.10), darkWindowMat);
  bridgeFrontGlass.position.set(0, 7.82, 7.82);
  bridgeFrontGlass.rotation.x = -0.18;
  [-2.64, 2.64].forEach((bx) => {
    const sideBridgeGlass = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.75, 4.2), darkWindowMat);
    sideBridgeGlass.position.set(bx, 7.82, 4.8);
    group.add(sideBridgeGlass);
  });
  group.add(wheelhouse, bridgeRoof, bridgeFrontGlass);

  // Port (Red) & Starboard (Green) Bridge Wing Navigation Lights
  const navRed = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: '#ef4444' }));
  navRed.position.set(-3.1, 8.2, 6.4);
  const navGreen = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: '#22c55e' }));
  navGreen.position.set(3.1, 8.2, 6.4);
  group.add(navRed, navGreen);

  // 5. Twin Smokestack Exhaust Funnels, Radar Arch & Orange Lifeboats
  [-1.65, 1.65].forEach((fx) => {
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.56, 2.8, 12), antiFoulRedMat);
    funnel.position.set(fx, 8.0, -3.2);
    funnel.rotation.x = -0.18;
    const funnelCap = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.45, 0.58, 12), hullNavyMat);
    funnelCap.position.set(fx, 9.25, -3.45);
    funnelCap.rotation.x = -0.18;
    group.add(funnel, funnelCap);

    // Orange Davit Lifeboats mounted on Upper Sun Deck Sides
    const lifeBoat = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.46, 2.2, 6, 10).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.42 })
    );
    lifeBoat.position.set(fx * 1.62, 7.15, -6.4);
    group.add(lifeBoat);
  });

  // Steel Radar Arch & Rotating Scanner Bar on Wheelhouse Roof
  const radarArch = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.4, 0.25), chromeRailMat);
  radarArch.position.set(0, 9.45, 3.8);
  const radarScanner = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.14, 0.28), whiteDeckMat);
  radarScanner.position.set(0, 10.22, 3.8);
  const whipMast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.06, 3.2, 6), chromeRailMat);
  whipMast.position.set(0.8, 10.2, 4.6);
  group.add(radarArch, radarScanner, whipMast);

  // 6. Aft Jackstaff with Bangladesh National Flag at Stern
  const flagStaff = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 4.4, 8), chromeRailMat);
  flagStaff.position.set(0, 8.6, -9.8);
  const flagGreen = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.35, 2.25), greenLiveryMat);
  flagGreen.position.set(0, 10.0, -10.95);
  const flagSun = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.42, 0.08, 14).rotateZ(Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#dc2626' })
  );
  flagSun.position.set(0, 10.0, -10.95);
  group.add(flagStaff, flagGreen, flagSun);

  return group;
}

export function createSketchfabAssetPropMesh(
  spawnType: string,
  thumbnailUrl: string
): THREE.Group {
  const group = new THREE.Group();
  const tex = loadRealTexture(thumbnailUrl, 1, 1, true);

  if (spawnType === 'money_stacks') {
    const pallet = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 0.16, 1.4),
      new THREE.MeshStandardMaterial({
        map: loadRealTexture('/textures/hardwood2_diffuse.jpg'),
      })
    );
    pallet.position.y = 0.08;
    group.add(pallet);

    const cashMat = new THREE.MeshStandardMaterial({
      color: '#22c55e',
      roughness: 0.4,
    });
    for (let y = 0; y < 3; y++) {
      const stack = new THREE.Mesh(
        new THREE.BoxGeometry(1.4 - y * 0.15, 0.26, 1.0 - y * 0.1),
        cashMat
      );
      stack.position.y = 0.28 + y * 0.26;
      stack.castShadow = true;
      group.add(stack);
    }
    return group;
  }

  if (spawnType === 'crime_scene') {
    const tapeMat = new THREE.MeshBasicMaterial({
      color: '#facc15',
      side: THREE.DoubleSide,
    });
    const postMat = new THREE.MeshStandardMaterial({ color: '#ef4444' });
    [
      [-2.2, -2.2],
      [2.2, -2.2],
      [2.2, 2.2],
      [-2.2, 2.2],
    ].forEach(([px, pz]) => {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.28, 0.95, 10),
        postMat
      );
      cone.position.set(px, 0.48, pz);
      group.add(cone);
    });
    const tape1 = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.12, 4.4), tapeMat);
    tape1.position.y = 0.78;
    group.add(tape1);
    return group;
  }

  if (spawnType === 'briefcase') {
    const caseMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 0.58, 0.24),
      new THREE.MeshStandardMaterial({
        color: '#451a03',
        metalness: 0.4,
        roughness: 0.3,
      })
    );
    caseMesh.position.y = 0.35;
    caseMesh.castShadow = true;
    group.add(caseMesh);
    return group;
  }

  if (spawnType === 'billboard') {
    const poleMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      metalness: 0.7,
    });
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.35, 9, 12),
      poleMat
    );
    pole.position.y = 4.5;
    group.add(pole);

    const screen = new THREE.Mesh(
      new THREE.BoxGeometry(9.5, 4.8, 0.4),
      new THREE.MeshBasicMaterial({ map: tex })
    );
    screen.position.y = 9.2;
    group.add(screen);
    return group;
  }

  const height = spawnType === 'hongkong_tower' ? 28 : 12;
  const width = spawnType === 'asian_shop' ? 8 : 13;
  const bMesh = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, width),
    new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.45,
      metalness: 0.2,
    })
  );
  bMesh.position.y = height / 2;
  bMesh.castShadow = true;
  bMesh.receiveShadow = true;
  group.add(bMesh);
  return group;
}

export function createFlyoverGantryTexture(
  line1Bn: string,
  line1En: string,
  line2Bn: string,
  line2En: string
): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 320);
  grad.addColorStop(0, '#166534');
  grad.addColorStop(0.55, '#14532d');
  grad.addColorStop(1, '#052e16');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 320);

  // Retro-reflective outer white border + subtle diagonal metallic sheen
  ctx.lineWidth = 11;
  ctx.strokeStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(14, 14, 996, 292, 16);
  ctx.stroke();

  const gloss = ctx.createLinearGradient(0, 0, 1024, 320);
  gloss.addColorStop(0, 'rgba(255,255,255,0.10)');
  gloss.addColorStop(0.5, 'rgba(255,255,255,0)');
  gloss.addColorStop(1, 'rgba(0,0,0,0.2)');
  ctx.fillStyle = gloss;
  ctx.fillRect(0, 0, 1024, 320);

  // Top lane direction pill
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.roundRect(38, 34, 62, 74, 12);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 42px sans-serif';
  ctx.fillText('↑', 56, 84);

  ctx.fillStyle = '#ffffff';
  fitTextToWidth(ctx, line1Bn, 'bold', 40, 22, BANGLA_FONT, 840);
  ctx.fillText(line1Bn, 120, 76, 840);
  fitTextToWidth(ctx, line1En, '700', 26, 16, SANS_FONT, 840);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(line1En, 120, 120, 840);

  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(44, 156);
  ctx.lineTo(980, 156);
  ctx.stroke();

  ctx.fillStyle = 'rgba(250,204,21,0.18)';
  ctx.beginPath();
  ctx.roundRect(38, 178, 62, 92, 12);
  ctx.fill();
  ctx.fillStyle = '#facc15';
  ctx.font = '900 40px sans-serif';
  ctx.fillText('↗', 54, 236);

  ctx.fillStyle = '#ffffff';
  fitTextToWidth(ctx, line2Bn, 'bold', 38, 22, BANGLA_FONT, 840);
  ctx.fillText(line2Bn, 120, 218, 840);
  fitTextToWidth(ctx, line2En, '700', 26, 16, SANS_FONT, 840);
  ctx.fillStyle = '#fde68a';
  ctx.fillText(line2En, 120, 266, 840);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createFobBillboardTexture(
  brand: string,
  headlineBn: string,
  subEn: string,
  bgColor: string
): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 288;
  const ctx = canvas.getContext('2d')!;

  // Rich commercial gradient backdrop + overhead floodlight illumination wash
  const grad = ctx.createLinearGradient(0, 0, 1024, 288);
  grad.addColorStop(0, bgColor);
  grad.addColorStop(0.75, bgColor);
  grad.addColorStop(1, '#090d16');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 288);

  const floodWash = ctx.createRadialGradient(512, -20, 20, 512, 110, 540);
  floodWash.addColorStop(0, 'rgba(255,255,255,0.28)');
  floodWash.addColorStop(0.65, 'rgba(255,255,255,0.06)');
  floodWash.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = floodWash;
  ctx.fillRect(0, 0, 1024, 288);

  // Decorative diagonal brand ribbon on left & white contrast frame
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(310, 0);
  ctx.lineTo(250, 288);
  ctx.lineTo(0, 288);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 1004, 268);

  // Stylized Brand Pill Badge on Left
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(36, 48, 224, 86, 18);
  ctx.fill();
  ctx.fillStyle = bgColor;
  fitTextToWidth(ctx, brand, '900', 38, 20, SANS_FONT, 196);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(brand, 148, 92, 196);

  // Official Dhaka Campaign Tag under Brand Pill
  ctx.fillStyle = 'rgba(254, 240, 138, 0.92)';
  ctx.font = '800 17px "Inter", sans-serif';
  ctx.fillText('OFFICIAL DHAKA AD', 148, 178);

  // Main Headline & Subtitle cleanly aligned in right feature panel
  ctx.textAlign = 'left';
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 8;
  ctx.fillStyle = '#fef08a';
  fitTextToWidth(ctx, headlineBn, 'bold', 38, 22, BANGLA_FONT, 680);
  ctx.fillText(headlineBn, 300, 110, 680);
  ctx.restore();

  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.fillRect(300, 152, 680, 3);

  ctx.fillStyle = '#f8fafc';
  fitTextToWidth(ctx, subEn, '700', 24, 15, SANS_FONT, 680);
  ctx.fillText(subEn, 300, 200, 680);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createStadiumScoreboardTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, 1024, 512);

  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, 996, 484);

  // Header
  ctx.fillStyle = '#facc15';
  ctx.font = 'bold 36px sans-serif';
  ctx.fillText('🏏 SHER-E-BANGLA NATIONAL CRICKET STADIUM | 1ST ODI', 48, 70);

  // Teams & Scores
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 44px sans-serif';
  ctx.fillText('BANGLADESH', 48, 150);
  ctx.fillStyle = '#4ade80';
  ctx.font = 'bold 54px monospace';
  ctx.fillText('324 / 5', 460, 150);
  ctx.font = 'bold 32px monospace';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText('(48.4 ov)', 740, 150);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 44px sans-serif';
  ctx.fillText('OPPONENTS', 48, 230);
  ctx.fillStyle = '#f87171';
  ctx.font = 'bold 54px monospace';
  ctx.fillText('308 / 8', 460, 230);
  ctx.font = 'bold 32px monospace';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText('(50.0 ov)', 740, 230);

  // Batsmen
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 32px sans-serif';
  ctx.fillText('SHAKIB AL HASAN: 96* (68b)  |  MUSFIQUR RAHIM: 64 (52b)', 48, 320);
  ctx.fillStyle = '#facc15';
  ctx.fillText('PARTNERSHIP: 142 RUNS (112b)', 48, 375);

  // Result Banner
  ctx.fillStyle = '#22c55e';
  ctx.fillRect(36, 415, 952, 65);
  ctx.fillStyle = '#090d16';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('🎉 BANGLADESH WON BY 5 WICKETS - TIGERS ROAR! 🐅', 80, 460);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createMallSignboardTexture(
  mallNameBn: string,
  mallNameEn: string,
  tagline: string,
  primaryColor: string
): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 1024, 320);
  grad.addColorStop(0, primaryColor);
  grad.addColorStop(1, '#090d16');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 320);

  const sheen = ctx.createRadialGradient(512, 40, 20, 512, 160, 520);
  sheen.addColorStop(0, 'rgba(250, 204, 21, 0.16)');
  sheen.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, 1024, 320);

  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, 1000, 296);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, 976, 272);

  ctx.fillStyle = '#ffffff';
  fitTextToWidth(ctx, mallNameBn, 'bold', 50, 26, BANGLA_FONT, 916);
  ctx.fillText(mallNameBn, 54, 96, 916);

  ctx.fillStyle = '#facc15';
  fitTextToWidth(ctx, mallNameEn, '900', 40, 22, SANS_FONT, 916);
  ctx.fillText(mallNameEn, 54, 168, 916);

  ctx.fillStyle = 'rgba(250, 204, 21, 0.5)';
  ctx.fillRect(54, 198, 916, 2);

  ctx.fillStyle = '#e2e8f0';
  fitTextToWidth(ctx, tagline, '600', 26, 16, SANS_FONT, 916);
  ctx.fillText(tagline, 54, 248, 916);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createMetroStationSignTexture(
  stationNameBn: string,
  stationNameEn: string,
  lineLabel: string,
  accentColor: string,
  subText: string
): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 1024, 320);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(0.55, '#1e293b');
  grad.addColorStop(1, '#090d16');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 320);

  ctx.fillStyle = accentColor;
  ctx.fillRect(0, 0, 1024, 24);
  ctx.fillRect(0, 296, 1024, 24);

  ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 32, 1004, 256);

  // DMTCL Circular "M" Metro Emblem
  const cx = 122;
  const cy = 160;
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(cx, cy, 74, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#059669';
  ctx.stroke();

  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.arc(cx, cy, 52, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 58px "Inter", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('M', cx, cy + 3);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.roundRect(228, 48, 310, 40, 20);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 22px "Inter", sans-serif';
  ctx.fillText(lineLabel, 248, 76);

  ctx.fillStyle = '#ffffff';
  fitTextToWidth(ctx, stationNameBn, 'bold', 46, 24, BANGLA_FONT, 756);
  ctx.fillText(stationNameBn, 228, 146, 756);

  ctx.fillStyle = '#fde68a';
  fitTextToWidth(ctx, stationNameEn, '800', 34, 20, SANS_FONT, 756);
  ctx.fillText(stationNameEn, 228, 204, 756);

  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(228, 224, 756, 2);
  ctx.fillStyle = '#bae6fd';
  fitTextToWidth(ctx, subText, '700', 24, 15, SANS_FONT, 756);
  ctx.fillText(subText, 228, 264, 756);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createMetroRouteMapTexture(
  stationNameEn: string,
  lineType: 'L6' | 'L5'
): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 1024, 192);
  const lineCol = lineType === 'L6' ? '#059669' : '#be123c';
  ctx.fillStyle = lineCol;
  ctx.fillRect(0, 0, 1024, 34);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px "Inter", sans-serif';
  ctx.fillText(
    lineType === 'L6'
      ? 'DHAKA METRO RAIL • MRT LINE-6 ROUTE MAP (UTTARA NORTH ↔ KAMALAPUR)'
      : 'DHAKA METRO RAIL • MRT LINE-5 NORTHERN ROUTE (MIRPUR WEST ↔ NATUN BAZAR)',
    24,
    24
  );

  const stops =
    lineType === 'L6'
      ? ['UTTARA N.', 'CENTER', 'PALLABI', 'MIRPUR-10', 'FARMGATE', 'SHAHBAGH', 'MOTIJHEEL', 'KAMALAPUR']
      : ['MIRPUR W.', 'MIRPUR-10', 'MOHAKHALI', 'GULSHAN-2', 'NATUN BAZAR'];

  ctx.strokeStyle = lineCol;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(70, 96);
  ctx.lineTo(954, 96);
  ctx.stroke();

  stops.forEach((s, i) => {
    const sx = 70 + (i / (stops.length - 1)) * 884;
    const isHere = stationNameEn.toUpperCase().includes(s.slice(0, 6));
    ctx.fillStyle = isHere ? '#facc15' : '#ffffff';
    ctx.beginPath();
    ctx.arc(sx, 96, isHere ? 14 : 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = isHere ? '#dc2626' : lineCol;
    ctx.stroke();

    ctx.fillStyle = isHere ? '#b91c1c' : '#0f172a';
    ctx.font = isHere ? 'bold 17px "Inter", sans-serif' : '600 15px "Inter", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(s, sx, i % 2 === 0 ? 142 : 166);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createJamunaFutureParkFacadeTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 360;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 1280, 360);
  grad.addColorStop(0, '#1e1b4b');
  grad.addColorStop(0.45, '#581c87');
  grad.addColorStop(0.8, '#3b0764');
  grad.addColorStop(1, '#090d16');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1280, 360);

  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 12;
  ctx.strokeRect(12, 12, 1256, 336);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  ctx.strokeRect(26, 26, 1228, 308);

  const glow = ctx.createRadialGradient(640, 140, 30, 640, 180, 560);
  glow.addColorStop(0, 'rgba(250, 204, 21, 0.22)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1280, 360);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 58px "Noto Sans Bengali", sans-serif';
  ctx.fillText('যমুনা ফিউচার পার্ক', 640, 108);

  ctx.fillStyle = '#facc15';
  ctx.font = '900 54px "Inter", sans-serif';
  ctx.fillText('JAMUNA FUTURE PARK', 640, 188);

  ctx.fillStyle = 'rgba(250, 204, 21, 0.55)';
  ctx.fillRect(160, 214, 960, 3);

  ctx.fillStyle = '#e0f2fe';
  ctx.font = '700 26px "Inter", sans-serif';
  ctx.fillText("SOUTH ASIA'S LARGEST MEGA MALL  •  300+ LUXURY STORES  •  IMAX CINEMAS  •  FUTURE WORLD", 640, 272);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createHeritageSignboardTexture(
  titleBn: string,
  titleEn: string,
  subtitle: string,
  bgColor = '#7f1d1d',
  accentColor = '#facc15'
): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 320);
  grad.addColorStop(0, bgColor);
  grad.addColorStop(1, '#111827');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 320);

  const spot = ctx.createRadialGradient(512, 0, 10, 512, 140, 500);
  spot.addColorStop(0, 'rgba(255,255,255,0.16)');
  spot.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, 1024, 320);

  // Mughal arch-inspired decorative double border + corner filigree squares
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 10;
  ctx.strokeRect(16, 16, 992, 288);

  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 3;
  ctx.strokeRect(28, 28, 968, 264);

  [
    [28, 28],
    [972, 28],
    [28, 268],
    [972, 268],
  ].forEach(([rx, ry]) => {
    ctx.fillStyle = accentColor;
    ctx.fillRect(rx, ry, 24, 24);
  });

  ctx.fillStyle = accentColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  fitTextToWidth(ctx, titleBn, 'bold', 52, 26, BANGLA_FONT, 860);
  ctx.fillText(titleBn, 512, 98, 860);

  ctx.fillStyle = '#ffffff';
  fitTextToWidth(ctx, titleEn, '900', 36, 20, SANS_FONT, 860);
  ctx.fillText(titleEn, 512, 174, 860);

  ctx.fillStyle = '#fde68a';
  fitTextToWidth(ctx, subtitle, 'italic', 26, 16, SANS_FONT, 860);
  ctx.fillText(subtitle, 512, 242, 860);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createHighwaySpeedSignTexture(
  speedLimit = 100,
  textBn = 'সর্বোচ্চ গতিসীমা ১০০ কিমি/ঘণ্টা'
): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 512, 512);

  // Red circle speed limit sign
  ctx.beginPath();
  ctx.arc(256, 200, 170, 0, Math.PI * 2);
  ctx.fillStyle = '#dc2626';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(256, 200, 135, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  ctx.fillStyle = '#0f172a';
  ctx.font = '900 130px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(speedLimit.toString(), 256, 205);

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText('SPEEDWAY 300FT', 256, 410);

  ctx.fillStyle = '#facc15';
  ctx.font = 'bold 24px "Noto Sans Bengali", sans-serif';
  ctx.fillText(textBn, 256, 455);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Dynamic physics-informed death and collapse ragdoll deformation for human characters:
 * - Stops running animation clips cleanly so bones are not overwritten.
 * - Interpolates naturally from standing posture (progress = 0) through knee-buckle and tumble (progress = 0.5)
 *   to authentic splayed corpse ragdoll on the asphalt (progress = 1.0).
 * - Caliber & impact-aware:
 *   - 'gunshot': sharp backward / lateral recoil, lolling head, asymmetric bent knees, splayed arms
 *   - 'melee': staggered buckling knees, clutching torso, contorted ground rest
 *   - 'vehicle': violent tumble, widely splayed limbs
 */
export function setDeathRagdollPose(
  limbs: CharacterLimbs,
  cause: 'gunshot' | 'melee' | 'vehicle' = 'gunshot',
  fallProgress = 1.0,
  impactAngle = 0
): void {
  // 1. Stop any active GLTF animation mixer clips to prevent bone fighting
  if (limbs.mixer) {
    if (limbs.actions) {
      Object.values(limbs.actions).forEach((action) => {
        if (action?.isRunning()) {
          action.stop();
        }
      });
    }
    limbs.currentActionName = undefined;
  }

  // Hide weapon mesh to prevent it floating rigidly in the air
  if (limbs.weaponMesh) {
    limbs.weaponMesh.visible = false;
  }

  const p = Math.max(0, Math.min(1, fallProgress));
  // Non-linear easing for natural gravitational fall
  const t = p * p;

  // 2. ReadyPlayerMe / Michelle Human Skeleton Bones
  if (limbs.rpmRig) {
    const rig = limbs.rpmRig;

    // Asymmetric leg splay & knee buckle
    if (rig.leftUpLeg) {
      _tmpQuat.setFromAxisAngle(_axisX, (0.45 + (cause === 'vehicle' ? 0.35 : 0.15)) * t);
      const splay = new THREE.Quaternion().setFromAxisAngle(_axisZ, -0.32 * t);
      rig.leftUpLeg.bone.quaternion.copy(rig.leftUpLeg.rest).multiply(_tmpQuat).multiply(splay);
    }
    if (rig.leftLeg) {
      // Left knee bent naturally on the ground
      _tmpQuat.setFromAxisAngle(_axisX, (0.95 + (cause === 'gunshot' ? 0.25 : 0.1)) * t);
      rig.leftLeg.bone.quaternion.copy(rig.leftLeg.rest).multiply(_tmpQuat);
    }
    if (rig.leftFoot) {
      _tmpQuat.setFromAxisAngle(_axisX, 0.35 * t);
      rig.leftFoot.bone.quaternion.copy(rig.leftFoot.rest).multiply(_tmpQuat);
    }

    if (rig.rightUpLeg) {
      _tmpQuat.setFromAxisAngle(_axisX, 0.25 * t);
      const splay = new THREE.Quaternion().setFromAxisAngle(_axisZ, 0.42 * t);
      rig.rightUpLeg.bone.quaternion.copy(rig.rightUpLeg.rest).multiply(_tmpQuat).multiply(splay);
    }
    if (rig.rightLeg) {
      // Right leg slightly more extended or bent sideways
      _tmpQuat.setFromAxisAngle(_axisX, 0.55 * t);
      rig.rightLeg.bone.quaternion.copy(rig.rightLeg.rest).multiply(_tmpQuat);
    }
    if (rig.rightFoot) {
      _tmpQuat.setFromAxisAngle(_axisX, 0.22 * t);
      rig.rightFoot.bone.quaternion.copy(rig.rightFoot.rest).multiply(_tmpQuat);
    }

    // Spine contortion and torso arching
    if (rig.spine) {
      _tmpQuat.setFromAxisAngle(_axisY, 0.28 * t);
      const arch = new THREE.Quaternion().setFromAxisAngle(_axisX, -0.22 * t);
      rig.spine.bone.quaternion.copy(rig.spine.rest).multiply(_tmpQuat).multiply(arch);
    }

    // Arms splayed out realistically on pavement
    if (rig.leftArm) {
      _tmpQuat.setFromAxisAngle(_axisX, (-0.85 + (cause === 'vehicle' ? -0.45 : 0)) * t);
      const out = new THREE.Quaternion().setFromAxisAngle(_axisZ, 0.65 * t);
      rig.leftArm.bone.quaternion.copy(rig.leftArm.rest).multiply(_tmpQuat).multiply(out);
    }
    if (rig.leftForeArm) {
      _tmpQuat.setFromAxisAngle(_axisX, 0.75 * t);
      rig.leftForeArm.bone.quaternion.copy(rig.leftForeArm.rest).multiply(_tmpQuat);
    }

    if (rig.rightArm) {
      _tmpQuat.setFromAxisAngle(_axisX, (0.75 + (cause === 'gunshot' ? 0.35 : 0)) * t);
      const out = new THREE.Quaternion().setFromAxisAngle(_axisZ, -0.55 * t);
      rig.rightArm.bone.quaternion.copy(rig.rightArm.rest).multiply(_tmpQuat).multiply(out);
    }
    if (rig.rightForeArm) {
      _tmpQuat.setFromAxisAngle(_axisX, 0.45 * t);
      rig.rightForeArm.bone.quaternion.copy(rig.rightForeArm.rest).multiply(_tmpQuat);
    }
  } else if (limbs.aimBones) {
    const ab = limbs.aimBones;
    if (ab.leftArm && ab.leftArmRest) {
      _tmpQuat.setFromAxisAngle(_axisX, -0.75 * t);
      ab.leftArm.quaternion.copy(ab.leftArmRest).multiply(_tmpQuat);
    }
    if (ab.leftForeArm && ab.leftForeArmRest) {
      _tmpQuat.setFromAxisAngle(_axisX, 0.65 * t);
      ab.leftForeArm.quaternion.copy(ab.leftForeArmRest).multiply(_tmpQuat);
    }
    if (ab.rightArm && ab.rightArmRest) {
      _tmpQuat.setFromAxisAngle(_axisX, 0.85 * t);
      ab.rightArm.quaternion.copy(ab.rightArmRest).multiply(_tmpQuat);
    }
    if (ab.rightForeArm && ab.rightForeArmRest) {
      _tmpQuat.setFromAxisAngle(_axisX, 0.45 * t);
      ab.rightForeArm.quaternion.copy(ab.rightForeArmRest).multiply(_tmpQuat);
    }
    if (ab.spine && ab.spineRest) {
      _tmpQuat.setFromAxisAngle(_axisY, 0.3 * t);
      ab.spine.quaternion.copy(ab.spineRest).multiply(_tmpQuat);
    }
  }

  // 3. Fallback procedural limbs
  if (limbs.leftLeg) {
    limbs.leftLeg.rotation.x = 0.55 * t;
    limbs.leftLeg.rotation.z = -0.28 * t;
  }
  if (limbs.rightLeg) {
    limbs.rightLeg.rotation.x = 0.22 * t;
    limbs.rightLeg.rotation.z = 0.38 * t;
  }
  if (limbs.leftArm) {
    limbs.leftArm.rotation.x = -0.92 * t;
    limbs.leftArm.rotation.z = 0.55 * t;
  }
  if (limbs.rightArm) {
    limbs.rightArm.rotation.x = 0.78 * t;
    limbs.rightArm.rotation.z = -0.42 * t;
  }
  if (limbs.head) {
    limbs.head.rotation.x = -0.32 * t;
    limbs.head.rotation.z = 0.38 * t;
  }
}


