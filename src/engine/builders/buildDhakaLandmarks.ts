import * as THREE from 'three';
import { SceneBuilderContext } from './buildTypes';
import { createBanglaSignTexture } from '../dhakaTextures';

/**
 * Builds iconic Dhaka architectural landmarks & regional terminals:
 * 1. Curzon Hall (Dhaka University / Shahbagh)
 * 2. Kamalapur Railway Station (Iconic concrete umbrella-shell canopy)
 * 3. Asad Gate Monument & Mohammadpur Town Hall Arcade
 * 4. Sayedabad Inter-District Bus Terminal (Jatrabari)
 * 5. Hazrat Shahjalal International Airport Terminal 3 & ATC Tower
 */
export function buildIconicDhakaLandmarksInScene(ctx: SceneBuilderContext) {
  const whiteConcrete = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.72 });
  const darkSlate = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.45, metalness: 0.5 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#38bdf8',
    roughness: 0.12,
    metalness: 0.15,
    transmission: 0.35,
    transparent: true,
    opacity: 0.72,
  });
  const redBrick = new THREE.MeshStandardMaterial({ color: '#991b1b', roughness: 0.86 });
  const creamTrim = new THREE.MeshStandardMaterial({ color: '#fef3c7', roughness: 0.65 });
  const steelMat = new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.65, roughness: 0.35 });

  // ---------------------------------------------------------------------------
  // 1. CURZON HALL (কার্জন হল — Shahbagh / Dhaka University) at (-68, 178)
  // ---------------------------------------------------------------------------
  {
    const cx = -68;
    const cz = 178;
    const hall = ctx.sharedBox(34, 11, 16, redBrick, cx, 5.5, cz);
    hall.castShadow = true;
    hall.receiveShadow = true;
    ctx.scene.add(hall);
    ctx.scene.add(ctx.sharedBox(35.2, 0.7, 17.2, creamTrim, cx, 11.2, cz));
    // Central Mughal-Gothic dome & 4 corner chhatri domes
    const mainDome = new THREE.Mesh(new THREE.SphereGeometry(4.2, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), creamTrim);
    mainDome.position.set(cx, 11.5, cz);
    ctx.scene.add(mainDome);
    [
      [-14, -6],
      [14, -6],
      [-14, 6],
      [14, 6],
    ].forEach(([ox, oz]) => {
      const tur = new THREE.Mesh(ctx.cylCache(1.3, 1.5, 4.5, 10), redBrick);
      tur.position.set(cx + ox, 13.5, cz + oz);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(1.75, 2.2, 10), creamTrim);
      cap.position.set(cx + ox, 16.8, cz + oz);
      ctx.scene.add(tur, cap);
    });
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(11, 2.1),
      new THREE.MeshBasicMaterial({ map: createBanglaSignTexture(8), side: THREE.DoubleSide })
    );
    sign.position.set(cx, 8.6, cz - 8.2);
    sign.rotation.y = Math.PI;
    ctx.scene.add(sign);
    ctx.buildingColliders.push({ minX: cx - 17.2, maxX: cx + 17.2, minZ: cz - 8.2, maxZ: cz + 8.2, tag: 'landmark_curzon_hall' });
  }

  // ---------------------------------------------------------------------------
  // 2. KAMALAPUR RAILWAY STATION (কমলাপুর রেলওয়ে স্টেশন) at (245, 255)
  // ---------------------------------------------------------------------------
  {
    const kx = 245;
    const kz = 255;
    // Platform concourse base
    ctx.scene.add(ctx.sharedBox(44, 0.8, 22, whiteConcrete, kx, 0.4, kz));
    // Iconic thin-shell lotus/umbrella concrete canopies (3x2 grid)
    [-14, 0, 14].forEach((ox) => {
      [-5.5, 5.5].forEach((oz) => {
        const col = new THREE.Mesh(ctx.cylCache(0.45, 0.72, 8.5, 10), whiteConcrete);
        col.position.set(kx + ox, 4.65, kz + oz);
        const shell = new THREE.Mesh(new THREE.ConeGeometry(7.8, 2.6, 8), whiteConcrete);
        shell.position.set(kx + ox, 9.6, kz + oz);
        shell.rotation.x = Math.PI;
        shell.castShadow = true;
        ctx.scene.add(col, shell);
      });
    });
    // Bangladesh Railway parked green-red passenger coach
    const railGreen = new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.45 });
    const railRed = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.45 });
    ctx.scene.add(ctx.sharedBox(28, 3.2, 3.0, railGreen, kx, 2.4, kz + 13.5));
    ctx.scene.add(ctx.sharedBox(28.1, 0.55, 3.05, railRed, kx, 2.0, kz + 13.5));
    ctx.buildingColliders.push({ minX: kx - 22, maxX: kx + 22, minZ: kz - 11, maxZ: kz + 15.2, tag: 'landmark_kamalapur' });
  }

  // ---------------------------------------------------------------------------
  // 3. ASAD GATE & MOHAMMADPUR TOWN HALL ARCADE at (-285, -38)
  // ---------------------------------------------------------------------------
  {
    const mx = -285;
    const mz = -38;
    const arcade = ctx.sharedBox(28, 12, 14, whiteConcrete, mx, 6, mz);
    arcade.castShadow = true;
    ctx.scene.add(arcade);
    ctx.scene.add(ctx.sharedBox(28.4, 1.4, 14.4, redBrick, mx, 12.6, mz));
    ctx.scene.add(ctx.sharedBox(22, 4.2, 0.4, glassMat, mx, 2.4, mz + 7.1));
    const mSign = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 2.0),
      new THREE.MeshBasicMaterial({ map: createBanglaSignTexture(4), side: THREE.DoubleSide })
    );
    mSign.position.set(mx, 5.8, mz + 7.25);
    ctx.scene.add(mSign);
    ctx.buildingColliders.push({ minX: mx - 14.2, maxX: mx + 14.2, minZ: mz - 7.2, maxZ: mz + 7.2, tag: 'landmark_mohammadpur' });
  }

  // ---------------------------------------------------------------------------
  // 4. SAYEDABAD INTER-DISTRICT BUS TERMINAL (সায়েদাবাদ) at (180, 268)
  // ---------------------------------------------------------------------------
  {
    const sx = 180;
    const sz = 268;
    ctx.scene.add(ctx.sharedBox(32, 0.5, 16, whiteConcrete, sx, 0.25, sz));
    ctx.scene.add(ctx.sharedBox(32, 0.45, 14, darkSlate, sx, 6.4, sz));
    [-12, 0, 12].forEach((ox) => {
      [-5, 5].forEach((oz) => {
        const pillar = new THREE.Mesh(ctx.cylCache(0.32, 0.38, 6.2, 8), steelMat);
        pillar.position.set(sx + ox, 3.1, sz + oz);
        ctx.scene.add(pillar);
      });
    });
    // Ticket booth & counter row
    ctx.scene.add(ctx.sharedBox(24, 3.2, 3.5, glassMat, sx, 1.85, sz - 4));
    ctx.buildingColliders.push({ minX: sx - 16, maxX: sx + 16, minZ: sz - 8, maxZ: sz + 8, tag: 'landmark_sayedabad' });
  }

  // ---------------------------------------------------------------------------
  // 5. HAZRAT SHAHJALAL AIRPORT TERMINAL 3 & ATC TOWER at (125, -395)
  // ---------------------------------------------------------------------------
  {
    const ax = 125;
    const az = -395;
    const t3Hall = ctx.sharedBox(56, 13, 24, glassMat, ax, 6.5, az);
    ctx.scene.add(t3Hall);
    // Sweeping white aero-wing roof canopy
    const t3Roof = ctx.sharedBox(64, 1.2, 28, whiteConcrete, ax, 13.6, az);
    t3Roof.castShadow = true;
    ctx.scene.add(t3Roof);
    // ATC Control Tower
    const atcShaft = new THREE.Mesh(ctx.cylCache(2.2, 3.2, 34, 12), whiteConcrete);
    atcShaft.position.set(ax + 38, 17, az);
    const atcCab = new THREE.Mesh(ctx.cylCache(4.5, 3.2, 4.2, 12), glassMat);
    atcCab.position.set(ax + 38, 35.5, az);
    const atcCap = new THREE.Mesh(new THREE.ConeGeometry(4.8, 1.8, 12), darkSlate);
    atcCap.position.set(ax + 38, 38.5, az);
    ctx.scene.add(atcShaft, atcCab, atcCap);
    ctx.buildingColliders.push({ minX: ax - 28.5, maxX: ax + 28.5, minZ: az - 12.5, maxZ: az + 12.5, tag: 'landmark_airport_t3' });
  }
}
