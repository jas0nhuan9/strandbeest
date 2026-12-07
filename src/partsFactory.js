import * as THREE from 'three';
import { JANSEN, GEARS } from './kinematics.js';

/**
 * Shared dimensional constants (in mm-space; root assembly scales by SCALE = 0.1)
 */
export const DIMS = Object.freeze({
  BAY_PITCH: 22.0,       // Z spacing between adjacent Frame (G) centers
  CENTER_GAP: 22.0,      // Z spacing between Frame 3 (Half 1) and Frame 4 (Half 2)
  FRAME_THICK: 2.2,
  Y_COG: 24.0,           // Cogwheel (large) center Y = R_small(18) + R_largeInner(6)
  Y_TOP: 52.05,          // Frame apex & wind turbine axis Y = 24 + R_largeOuter(22.95) + R_turbPinion(5.10)
  FOOT_PAD_EXT: 3.2,     // Rubber foot extension below theoretical tip T
  // Z offsets inside each leg bay (centered at zBay):
  // Per 1835_beest.pdf & Damanwoo: from back (-Z) to front (+Z) on crank pin:
  // Layer 1: Right E, Layer 2: Left F, Layer 3: Right F, Layer 4: Left E
  Z_LAYER_E_RIGHT: -2.7,
  Z_LAYER_F_LEFT: -0.9,
  Z_LAYER_F_RIGHT: 0.9,
  Z_LAYER_E_LEFT: 2.7,
  // Leg truss planes (strictly separated parallel planes, zero overlap with crank webs at ±6.2mm):
  Z_B_RIGHT: -0.8,
  Z_A_RIGHT: -0.8,
  Z_C_RIGHT: 2.6,
  Z_D_RIGHT: -2.7,
  Z_B_LEFT: 0.8,
  Z_A_LEFT: 0.8,
  Z_C_LEFT: -2.6,
  Z_D_LEFT: 2.7,
});

/**
 * Procedural subtle micro-grain normal/roughness canvas texture for injection-molded plastic.
 */
function createPlasticGrainTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.floor(215 + rand() * 35);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  return tex;
}

/**
 * Create shared PBR material library matching refs/sample.jpg & refs/parts.jpg.
 */
export function createMaterialLibrary() {
  const grainTex = createPlasticGrainTexture();

  // Warm creamy butter-beige ABS (Frames, Crankshafts, Lower triangles, Wind turbine base)
  const absBeige = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f0e2a8'),
    roughness: 0.42,
    metalness: 0.0,
    clearcoat: 0.12,
    clearcoatRoughness: 0.55,
    bumpMap: grainTex,
    bumpScale: 0.015,
  });

  // Slightly smoother, brighter POM (Upper triangles, Rods C/D/E/F, Cogwheels, Stoppers)
  const pomBeige = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f5e9b5'),
    roughness: 0.34,
    metalness: 0.0,
    clearcoat: 0.18,
    clearcoatRoughness: 0.45,
    bumpMap: grainTex,
    bumpScale: 0.01,
  });

  // Brushed dark iron shafts (long ×2, short ×1)
  const ironMetal = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#6b727d'),
    roughness: 0.28,
    metalness: 0.88,
  });

  // Milky white/light-gray silicone rubber feet (matches sample.jpg / sample2.jpg)
  const siliconeFoot = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f2f3f5'),
    roughness: 0.68,
    metalness: 0.0,
  });

  // Translucent silicone retainer tubes (small & large)
  const siliconeTube = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#eef2f6'),
    roughness: 0.35,
    metalness: 0.0,
    transparent: true,
    opacity: 0.72,
  });

  // Frosted semi-translucent PET wind turbine blades
  const petBlade = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#fafbfd'),
    roughness: 0.22,
    metalness: 0.02,
    clearcoat: 0.35,
    clearcoatRoughness: 0.25,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
  });

  // Stretched rubber band (pale rubber gray-white)
  const rubberBand = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#d6d9de'),
    roughness: 0.75,
    metalness: 0.0,
  });

  // Manual rotating shaft (white/cream rod)
  const manualRod = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f2efe4'),
    roughness: 0.36,
    metalness: 0.0,
  });

  // Highlight material when user clicks a part
  const highlight = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#ff8c42'),
    emissive: new THREE.Color('#ff5a1f'),
    emissiveIntensity: 0.25,
    roughness: 0.3,
    metalness: 0.05,
  });

  return {
    absBeige,
    pomBeige,
    ironMetal,
    siliconeFoot,
    siliconeTube,
    petBlade,
    rubberBand,
    manualRod,
    highlight,
  };
}

/**
 * Tag every mesh in an Object3D subtree with PDF part metadata for raycast inspection.
 */
export function tagPart(obj, partCode, partName, materialInfo, assemblyStep) {
  obj.userData.partCode = partCode;
  obj.userData.partName = partName;
  obj.userData.materialInfo = materialInfo;
  obj.userData.assemblyStep = assemblyStep;
  obj.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
      child.userData.partCode = partCode;
      child.userData.partName = partName;
      child.userData.materialInfo = materialInfo;
      child.userData.assemblyStep = assemblyStep;
      child.userData.origMaterial = child.material;
    }
  });
  return obj;
}

/**
 * Helper: Build a hollow circular boss / ring extruded centered on Z=0.
 */
function createBossGeo(outerR, innerR, depth, bevel = 0.22) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);
  if (innerR > 0.1) {
    const hole = new THREE.Path();
    hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.2, depth - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: 2,
    curveSegments: 20,
  });
  geo.translate(0, 0, -(depth - bevel * 2) / 2);
  return geo;
}

/**
 * Helper: Build a straight ribbed beam from (x1,y1) to (x2,y2) centered on Z=0.
 */
function createBeamMesh(x1, y1, x2, y2, width, depth, material) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);

  const shape = new THREE.Shape();
  const hw = width / 2;
  shape.moveTo(0, -hw);
  shape.lineTo(len, -hw);
  shape.lineTo(len, hw);
  shape.lineTo(0, hw);
  shape.closePath();

  const bevel = Math.min(0.2, depth * 0.16);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.2, depth - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.8,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -(depth - bevel * 2) / 2);

  const group = new THREE.Group();
  const main = new THREE.Mesh(geo, material);
  group.add(main);

  // Add top/bottom stiffening flanges along the beam
  const ribH = width * 0.24;
  const ribD = depth + 0.35;
  const ribLen = Math.max(1, len - 8);
  const ribGeo = new THREE.BoxGeometry(ribLen, ribH, ribD);
  const rib1 = new THREE.Mesh(ribGeo, material);
  rib1.position.set(len / 2, hw - ribH * 0.45, 0);
  const rib2 = new THREE.Mesh(ribGeo, material);
  rib2.position.set(len / 2, -hw + ribH * 0.45, 0);
  group.add(rib1, rib2);

  group.position.set(x1, y1, 0);
  group.rotation.z = angle;
  return group;
}

/**
 * Helper: Build an involute-style 2D gear Shape and extrude it.
 */
function createGearGeometry(teeth, pitchRadius, thickness, boreRadius, numSpokes = 3, solidHub = false) {
  const module = (2 * pitchRadius) / teeth;
  const addendum = module * 0.92;
  const dedendum = module * 1.15;
  const outerR = pitchRadius + addendum;
  const rootR = Math.max(boreRadius + 1.2, pitchRadius - dedendum);

  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;

  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.16;
    const a2 = a0 + step * 0.30;
    const a3 = a0 + step * 0.56;
    const a4 = a0 + step * 0.70;

    const p0x = Math.cos(a0) * rootR;
    const p0y = Math.sin(a0) * rootR;
    if (i === 0) shape.moveTo(p0x, p0y);
    else shape.lineTo(p0x, p0y);

    shape.lineTo(Math.cos(a1) * rootR, Math.sin(a1) * rootR);
    shape.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
    shape.lineTo(Math.cos(a3) * outerR, Math.sin(a3) * outerR);
    shape.lineTo(Math.cos(a4) * rootR, Math.sin(a4) * rootR);
  }
  shape.closePath();

  // Center bore
  if (boreRadius > 0.2) {
    const bore = new THREE.Path();
    bore.absarc(0, 0, boreRadius, 0, Math.PI * 2, true);
    shape.holes.push(bore);
  }

  // Weight-saving spoke cutouts for larger gears
  if (!solidHub && rootR > 10 && numSpokes >= 3) {
    const innerRim = Math.max(boreRadius + 3.2, rootR * 0.36);
    const outerRim = rootR - 2.6;
    if (outerRim > innerRim + 2.0) {
      const spokeStep = (Math.PI * 2) / numSpokes;
      const spokeHalfAng = 0.22;
      for (let s = 0; s < numSpokes; s++) {
        const aStart = s * spokeStep + spokeHalfAng;
        const aEnd = (s + 1) * spokeStep - spokeHalfAng;
        const hole = new THREE.Path();
        const segs = 10;
        for (let k = 0; k <= segs; k++) {
          const a = aStart + ((aEnd - aStart) * k) / segs;
          const x = Math.cos(a) * outerRim;
          const y = Math.sin(a) * outerRim;
          if (k === 0) hole.moveTo(x, y);
          else hole.lineTo(x, y);
        }
        for (let k = segs; k >= 0; k--) {
          const a = aStart + ((aEnd - aStart) * k) / segs;
          hole.lineTo(Math.cos(a) * innerRim, Math.sin(a) * innerRim);
        }
        hole.closePath();
        shape.holes.push(hole);
      }
    }
  }

  const bevel = Math.min(0.18, thickness * 0.12);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.4, thickness - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.7,
    bevelSegments: 1,
    curveSegments: 12,
  });
  geo.translate(0, 0, -(thickness - bevel * 2) / 2);
  return geo;
}

/**
 * (A) Lower triangle + Rubber foot
 * Local frame: L = (0, 0), V = (g, 0), T = (tx, ty) where |LT| = i, |VT| = h, ty < 0.
 * Mirrors automatically if side === 'left'.
 */
export function createLowerTriangleA(mats, side = 'right') {
  const { g, h, i } = JANSEN;
  const sgn = side === 'right' ? 1 : -1;

  // Solve local coordinates of T relative to L=(0,0) and V=(g,0)
  // Right leg: T on CW (-Y) side; Left leg: T on CCW (+Y) side (no negative scale!)
  const tx = (i * i + g * g - h * h) / (2 * g);
  const ty = -sgn * Math.sqrt(Math.max(0, i * i - tx * tx));

  const root = new THREE.Group();
  const partGroup = new THREE.Group();

  // Three ribbed truss beams forming triangle L-V-T
  partGroup.add(createBeamMesh(0, 0, g, 0, 3.8, 1.35, mats.absBeige));
  partGroup.add(createBeamMesh(0, 0, tx, ty, 3.8, 1.35, mats.absBeige));
  partGroup.add(createBeamMesh(g, 0, tx, ty, 4.0, 1.35, mats.absBeige));

  // Joint boss at L (connects to C and F)
  const bossL = new THREE.Mesh(createBossGeo(5.6, 2.3, 1.6), mats.absBeige);
  partGroup.add(bossL);

  // Joint boss at V (connects to D)
  const bossV = new THREE.Mesh(createBossGeo(5.2, 2.1, 1.6), mats.absBeige);
  bossV.position.set(g, 0, 0);
  partGroup.add(bossV);

  // Protrusion pin on V extending cleanly to D's Z-plane
  const pinV = new THREE.Mesh(
    new THREE.CylinderGeometry(1.9, 1.9, 2.8, 14),
    mats.absBeige
  );
  pinV.rotation.x = Math.PI / 2;
  pinV.position.set(g, 0, side === 'right' ? -1.0 : 1.0);
  partGroup.add(pinV);

  // Molded slit foot housing at tip T
  const footHolderGeo = new THREE.BoxGeometry(6.8, 7.2, 2.8);
  const footHolder = new THREE.Mesh(footHolderGeo, mats.absBeige);
  footHolder.position.set(tx, ty + sgn * 1.8, 0);
  partGroup.add(footHolder);

  tagPart(
    partGroup,
    '(A)',
    'Lower triangle 下三角形連桿 (×12)',
    'ABS 米白塑膠',
    1
  );
  root.add(partGroup);

  // Separate Rubber Foot pad at tip T
  const footGroup = new THREE.Group();
  const padGeo = new THREE.BoxGeometry(5.6, 4.2, 3.2);
  const pad = new THREE.Mesh(padGeo, mats.siliconeFoot);
  pad.position.set(tx, ty - sgn * 1.2, 0);
  // Rounded sole cylinder at bottom of rubber foot
  const soleGeo = new THREE.CylinderGeometry(1.6, 1.6, 5.4, 12);
  soleGeo.rotateZ(Math.PI / 2);
  const sole = new THREE.Mesh(soleGeo, mats.siliconeFoot);
  sole.position.set(tx, ty - sgn * (DIMS.FOOT_PAD_EXT - 1.5), 0);
  footGroup.add(pad, sole);

  tagPart(
    footGroup,
    'Rubber foot',
    '防滑橡膠腳墊 (×12)',
    '矽膠防滑墊',
    1
  );
  root.add(footGroup);

  return root;
}

/**
 * (B) Upper triangle
 * Local frame: P = (0, 0), U = (b, 0), W = (wx, wy) where |PW| = d, |UW| = e.
 */
export function createUpperTriangleB(mats, side = 'right') {
  const { b, d, e } = JANSEN;
  const sgn = side === 'right' ? 1 : -1;

  // W is on the CW (-Y) side of P->U for right leg, +Y for left leg
  const wx = (b * b + d * d - e * e) / (2 * b);
  const wy = -sgn * Math.sqrt(Math.max(0, d * d - wx * wx));

  const group = new THREE.Group();

  // Three ribbed truss beams
  group.add(createBeamMesh(0, 0, b, 0, 4.0, 1.5, mats.pomBeige));
  group.add(createBeamMesh(0, 0, wx, wy, 4.0, 1.5, mats.pomBeige));
  group.add(createBeamMesh(b, 0, wx, wy, 3.8, 1.5, mats.pomBeige));

  // Largest central pivot boss at P (fits onto Frame G's lower pivot axle)
  const bossP = new THREE.Mesh(createBossGeo(7.6, 4.2, 3.4), mats.pomBeige);
  group.add(bossP);

  // Inner collar ring on P
  const collarP = new THREE.Mesh(createBossGeo(5.8, 4.1, 4.2), mats.pomBeige);
  group.add(collarP);

  // Upper joint boss at U (connects to E)
  const bossU = new THREE.Mesh(createBossGeo(5.4, 2.2, 2.6), mats.pomBeige);
  bossU.position.set(b, 0, 0);
  group.add(bossU);

  // Pin at U reaching toward E's Z-plane
  const pinU = new THREE.Mesh(
    new THREE.CylinderGeometry(1.9, 1.9, 3.2, 14),
    mats.pomBeige
  );
  pinU.rotation.x = Math.PI / 2;
  pinU.position.set(b, 0, side === 'right' ? -1.4 : 1.4);
  group.add(pinU);

  // Outer joint boss at W (connects to D)
  const bossW = new THREE.Mesh(createBossGeo(5.2, 2.1, 2.6), mats.pomBeige);
  bossW.position.set(wx, wy, 0);
  group.add(bossW);

  const pinW = new THREE.Mesh(
    new THREE.CylinderGeometry(1.9, 1.9, 3.0, 14),
    mats.pomBeige
  );
  pinW.rotation.x = Math.PI / 2;
  pinW.position.set(wx, wy, side === 'right' ? -1.4 : 1.4);
  group.add(pinW);

  return tagPart(
    group,
    '(B)',
    'Upper triangle 上三角形連桿 (×12)',
    'POM 米白工程塑膠',
    2
  );
}

/**
 * (C) Connecting rod (large) — length c = 39.3mm, from P=(0,0) to L=(c,0).
 */
export function createConnectingRodC(mats, side = 'right') {
  const { c } = JANSEN;
  const group = new THREE.Group();

  group.add(createBeamMesh(0, 0, c, 0, 4.2, 1.4, mats.pomBeige));

  // Large ring at P (snaps over B's central boss)
  const bigRing = new THREE.Mesh(createBossGeo(8.6, 5.8, 2.2), mats.pomBeige);
  group.add(bigRing);

  // Small joint boss at L
  const smallRing = new THREE.Mesh(createBossGeo(5.6, 2.3, 2.4), mats.pomBeige);
  smallRing.position.set(c, 0, 0);
  group.add(smallRing);

  // Connecting pin bridging C (±2.6), F (±0.9), and A (∓0.8) at L
  const pinL = new THREE.Mesh(
    new THREE.CylinderGeometry(2.0, 2.0, 4.2, 14),
    mats.pomBeige
  );
  pinL.rotation.x = Math.PI / 2;
  pinL.position.set(c, 0, side === 'right' ? -1.7 : 1.7);
  group.add(pinL);

  return tagPart(
    group,
    '(C)',
    'Connecting rod (large) 大連接桿 (×12)',
    'POM 米白工程塑膠',
    2
  );
}

/**
 * (D) Connecting rod (small) — length f = 39.4mm, from W=(0,0) to V=(f,0).
 */
export function createConnectingRodD(mats) {
  const { f } = JANSEN;
  const group = new THREE.Group();

  group.add(createBeamMesh(0, 0, f, 0, 3.6, 1.3, mats.pomBeige));

  const boss1 = new THREE.Mesh(createBossGeo(5.0, 2.1, 2.0), mats.pomBeige);
  const boss2 = new THREE.Mesh(createBossGeo(5.0, 2.1, 2.0), mats.pomBeige);
  boss2.position.set(f, 0, 0);
  group.add(boss1, boss2);

  return tagPart(
    group,
    '(D)',
    'Connecting rod (small) 小連接桿 (×12)',
    'POM 米白工程塑膠',
    3
  );
}

/**
 * (E) Single-action rod (small) — length j = 50.0mm, from U=(0,0) to Crank pin K=(j,0).
 * Features the circular joint at U, spring-flex slot, and C-clip snap jaw at K.
 */
export function createSingleActionRodE(mats) {
  const { j } = JANSEN;
  const group = new THREE.Group();

  // Tapered rod body with central flex relief slot
  const shape = new THREE.Shape();
  shape.moveTo(4, -2.0);
  shape.lineTo(j - 5.5, -2.6);
  shape.lineTo(j - 5.5, 2.6);
  shape.lineTo(4, 2.0);
  shape.closePath();

  // Flex slot near snap end (visible in parts.jpg)
  const slot = new THREE.Path();
  slot.moveTo(j - 22, -0.55);
  slot.lineTo(j - 7.5, -0.55);
  slot.lineTo(j - 7.5, 0.55);
  slot.lineTo(j - 22, 0.55);
  slot.closePath();
  shape.holes.push(slot);

  const bodyGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.15,
    bevelEnabled: true,
    bevelThickness: 0.16,
    bevelSize: 0.14,
    bevelSegments: 1,
  });
  bodyGeo.translate(0, 0, -0.575);
  group.add(new THREE.Mesh(bodyGeo, mats.pomBeige));

  // Circular joint boss at U=(0,0)
  group.add(new THREE.Mesh(createBossGeo(4.8, 2.0, 1.8), mats.pomBeige));

  // C-clip snap-hook jaw at K=(j,0) clasping the crank pin (r=2.5mm)
  const jawShape = new THREE.Shape();
  const rOut = 4.6;
  const rIn = 2.45;
  const gapAng = 0.45; // open C-mouth at +X
  jawShape.absarc(0, 0, rOut, gapAng, Math.PI * 2 - gapAng, false);
  jawShape.absarc(0, 0, rIn, Math.PI * 2 - gapAng, gapAng, true);
  jawShape.closePath();
  const jawGeo = new THREE.ExtrudeGeometry(jawShape, {
    depth: 1.25,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.12,
    bevelSegments: 1,
    curveSegments: 18,
  });
  jawGeo.translate(j, 0, -0.625);
  group.add(new THREE.Mesh(jawGeo, mats.pomBeige));

  return tagPart(
    group,
    '(E)',
    'Single-action rod (small) 小單動卡榫桿 (×12)',
    'POM 米白工程塑膠',
    5
  );
}

/**
 * (F) Single-action rod (large) — length k = 61.9mm, from L=(0,0) to Crank pin K=(k,0).
 * Distinctively CURVED/ARCHED rod (clears the central crankshaft hub, matching parts.jpg!).
 */
export function createSingleActionRodF(mats, side = 'right') {
  const { k } = JANSEN;
  const group = new THREE.Group();

  // Bow downward (away from crankshaft center O) so it sweeps cleanly under the crank hub
  const archSign = side === 'right' ? 1 : -1;
  const archHeight = 11.5 * archSign;

  const segs = 22;
  const halfW = 1.9;
  const outerPts = [];
  const innerPts = [];

  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    const x = 4.0 + t * (k - 9.0);
    // Smooth quadratic arch peaking near middle-crank side
    const y = archHeight * Math.sin(Math.PI * t);
    // Tangent for perpendicular normal
    const dx = k - 9.0;
    const dy = archHeight * Math.PI * Math.cos(Math.PI * t);
    const len = Math.hypot(dx, dy);
    const nx = -dy / len;
    const ny = dx / len;
    outerPts.push(new THREE.Vector2(x + nx * halfW, y + ny * halfW));
    innerPts.push(new THREE.Vector2(x - nx * halfW, y - ny * halfW));
  }

  const shape = new THREE.Shape();
  shape.moveTo(outerPts[0].x, outerPts[0].y);
  for (let s = 1; s <= segs; s++) shape.lineTo(outerPts[s].x, outerPts[s].y);
  for (let s = segs; s >= 0; s--) shape.lineTo(innerPts[s].x, innerPts[s].y);
  shape.closePath();

  const archGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.15,
    bevelEnabled: true,
    bevelThickness: 0.16,
    bevelSize: 0.14,
    bevelSegments: 1,
  });
  archGeo.translate(0, 0, -0.575);
  group.add(new THREE.Mesh(archGeo, mats.pomBeige));

  // Circular joint boss at L=(0,0)
  group.add(new THREE.Mesh(createBossGeo(5.0, 2.1, 1.8), mats.pomBeige));

  // C-clip snap-hook jaw at K=(k,0)
  const jawShape = new THREE.Shape();
  const rOut = 4.6;
  const rIn = 2.45;
  const gapAng = 0.45;
  jawShape.absarc(0, 0, rOut, gapAng, Math.PI * 2 - gapAng, false);
  jawShape.absarc(0, 0, rIn, Math.PI * 2 - gapAng, gapAng, true);
  jawShape.closePath();
  const jawGeo = new THREE.ExtrudeGeometry(jawShape, {
    depth: 1.25,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.12,
    bevelSegments: 1,
    curveSegments: 18,
  });
  jawGeo.translate(k, 0, -0.625);
  group.add(new THREE.Mesh(jawGeo, mats.pomBeige));

  return tagPart(
    group,
    '(F)',
    'Single-action rod (large) 大弧形單動卡榫桿 (×12)',
    'POM 米白工程塑膠',
    5
  );
}

/**
 * (G) Frame — A-frame structural plate with 3 stacking tubular bosses,
 * central vertical crankshaft snap-slot, and keyed cogwheel-shaft hole.
 */
export function createFrameG(mats) {
  const { a, l } = JANSEN;
  const { Y_TOP, Y_COG, BAY_PITCH, FRAME_THICK } = DIMS;
  const group = new THREE.Group();

  // Outer A-frame silhouette (matches parts.jpg & 18_31.jpg)
  const shape = new THREE.Shape();
  shape.moveTo(-a - 4.5, -l - 2.0);
  shape.lineTo(-5.8, Y_TOP + 2.0);
  shape.quadraticCurveTo(0, Y_TOP + 8.5, 5.8, Y_TOP + 2.0);
  shape.lineTo(a + 4.5, -l - 2.0);
  shape.lineTo(a - 3.5, -l - 4.5);
  // Right arch up to center tongue
  shape.lineTo(14.5, 16.5);
  shape.quadraticCurveTo(10.5, 19.5, 8.2, 13.0);
  // Vertical crankshaft snap slot right wall
  shape.lineTo(8.2, -5.0);
  shape.lineTo(4.0, -5.0);
  shape.lineTo(3.4, -1.5);
  shape.absarc(0, 0, 3.4, -0.45, Math.PI + 0.45, false);
  shape.lineTo(-4.0, -5.0);
  shape.lineTo(-8.2, -5.0);
  // Left arch down to left pivot
  shape.lineTo(-8.2, 13.0);
  shape.quadraticCurveTo(-10.5, 19.5, -14.5, 16.5);
  shape.lineTo(-a + 3.5, -l - 4.5);
  shape.closePath();

  // Upper triangular weight-saving cutout
  const triHole = new THREE.Path();
  triHole.moveTo(0, Y_TOP - 8.5);
  triHole.lineTo(-9.5, 31.5);
  triHole.lineTo(9.5, 31.5);
  triHole.closePath();
  shape.holes.push(triHole);

  // Keyed hole at (0, Y_COG) for Cogwheel shaft (90° twist-lock)
  const cogHole = new THREE.Path();
  cogHole.absarc(0, Y_COG, 3.0, 0, Math.PI * 2, true);
  shape.holes.push(cogHole);

  const plateGeo = new THREE.ExtrudeGeometry(shape, {
    depth: FRAME_THICK,
    bevelEnabled: true,
    bevelThickness: 0.28,
    bevelSize: 0.24,
    bevelSegments: 2,
    curveSegments: 16,
  });
  plateGeo.translate(0, 0, -FRAME_THICK / 2);
  group.add(new THREE.Mesh(plateGeo, mats.absBeige));

  // 3 Tubular stacking joints (apex, left pivot, right pivot)
  const bossPositions = [
    [0, Y_TOP, 5.2, 2.2],      // Top spine joint
    [-a, -l, 5.4, 2.2],        // Left leg pivot axle
    [a, -l, 5.4, 2.2],         // Right leg pivot axle
  ];

  for (const [bx, by, outerR, innerR] of bossPositions) {
    // Wide collar on the frame plate
    const collar = new THREE.Mesh(
      createBossGeo(outerR + 2.0, innerR, FRAME_THICK + 1.2),
      mats.absBeige
    );
    collar.position.set(bx, by, 0);
    group.add(collar);

    // Long tubular sleeve extending across BAY_PITCH so adjacent frames stack seamlessly
    const tube = new THREE.Mesh(
      createBossGeo(outerR - 0.9, innerR, BAY_PITCH - 0.6, 0.15),
      mats.absBeige
    );
    tube.position.set(bx, by, 0);
    group.add(tube);
  }

  return tagPart(
    group,
    '(G)',
    'Frame 主骨架 A 型框架 (×8)',
    'ABS 米白塑膠',
    4
  );
}

/**
 * Crankshaft (3 throws at 0°, 120°, 240°) — 2 total in kit.
 * Built along local Z spanning 3 leg bays, centered at bay 1 (middle bay).
 */
export function createCrankshaft(mats, halfIndex = 0) {
  const { m } = JANSEN;
  const { BAY_PITCH } = DIMS;
  const group = new THREE.Group();

  // Racetrack / oval crank web shape from O=(0,0) to K=(m,0)
  const webShape = new THREE.Shape();
  const rO = 6.2;
  const rK = 5.2;
  webShape.absarc(0, 0, rO, Math.PI / 2, (Math.PI * 3) / 2, false);
  webShape.absarc(m, 0, rK, -Math.PI / 2, Math.PI / 2, false);
  webShape.closePath();

  const webGeo = new THREE.ExtrudeGeometry(webShape, {
    depth: 2.2,
    bevelEnabled: true,
    bevelThickness: 0.22,
    bevelSize: 0.2,
    bevelSegments: 1,
    curveSegments: 16,
  });
  webGeo.translate(0, 0, -1.1);

  const pinGeo = new THREE.CylinderGeometry(2.35, 2.35, 11.4, 16);
  pinGeo.rotateX(Math.PI / 2);

  const journalGeo = new THREE.CylinderGeometry(3.2, 3.2, 9.8, 16);
  journalGeo.rotateX(Math.PI / 2);

  // 3 throws at local Z = -BAY_PITCH, 0, +BAY_PITCH with phases 0°, 120°, 240°
  const throwPhases = [0, (120 * Math.PI) / 180, (240 * Math.PI) / 180];
  for (let t = 0; t < 3; t++) {
    const zCenter = (t - 1) * BAY_PITCH;
    const angle = throwPhases[t];

    const throwGroup = new THREE.Group();
    throwGroup.position.z = zCenter;
    throwGroup.rotation.z = angle;

    // Back & front crank webs (spaced at ±6.2mm, clear of the 4 rod layers at ±2.7/±0.9mm)
    const webBack = new THREE.Mesh(webGeo, mats.absBeige);
    webBack.position.z = -6.2;
    const webFront = new THREE.Mesh(webGeo, mats.absBeige);
    webFront.position.z = 6.2;

    // Crank pin bridging the two webs
    const pin = new THREE.Mesh(pinGeo, mats.absBeige);
    pin.position.set(m, 0, 0);

    throwGroup.add(webBack, webFront, pin);
    group.add(throwGroup);
  }

  // 4 bearing journals sitting inside the 4 Frame (G) slots
  for (let f = 0; f < 4; f++) {
    const zFrame = (f - 1.5) * BAY_PITCH;
    const journal = new THREE.Mesh(journalGeo, mats.absBeige);
    journal.position.z = zFrame;
    group.add(journal);
  }

  // Slotted female coupling socket at +Z end (receives Cogwheel small or other crankshaft)
  const socket = new THREE.Mesh(createBossGeo(5.6, 3.2, 8.0), mats.absBeige);
  socket.position.z = 1.5 * BAY_PITCH + 5.5;
  group.add(socket);

  // Keyed male coupling protrusion at -Z end
  const male = new THREE.Mesh(
    new THREE.CylinderGeometry(3.0, 3.0, 9.0, 14),
    mats.absBeige
  );
  male.rotation.x = Math.PI / 2;
  male.position.z = -1.5 * BAY_PITCH - 5.5;
  group.add(male);

  return tagPart(
    group,
    'Crankshaft',
    `Crankshaft 三相位曲軸 (${halfIndex === 0 ? '前段' : '後段'} / ×2)`,
    'ABS 米白塑膠',
    4
  );
}

/**
 * Metal Shaft (long ×2 or short ×1)
 */
export function createMetalShaft(mats, length, isShort = false) {
  const geo = new THREE.CylinderGeometry(1.5, 1.5, length, 16);
  geo.rotateX(Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mats.ironMetal);
  return tagPart(
    mesh,
    isShort ? 'Shaft (short)' : 'Shaft (long)',
    isShort ? '短金屬貫穿軸 (×1)' : '長金屬貫穿軸 (×2)',
    '暗銀鐵軸',
    isShort ? 11 : 8
  );
}

/**
 * Stopper (×6) — slotted cylindrical end-cap
 */
export function createStopper(mats) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(createBossGeo(5.6, 2.0, 7.5), mats.pomBeige);
  const cap = new THREE.Mesh(createBossGeo(6.4, 2.0, 2.2), mats.pomBeige);
  cap.position.z = 3.2;
  group.add(body, cap);
  return tagPart(
    group,
    'Stopper',
    '軸端固定塞 Stopper (×6)',
    'POM 米白工程塑膠',
    9
  );
}

/**
 * Double-loop Rubber Band stretched around the 8 frame tops
 */
export function createRubberBand(mats, zStart, zEnd) {
  const { Y_TOP } = DIMS;
  const group = new THREE.Group();
  const yBand = Y_TOP - 8.5;
  const halfX = 9.0;

  // Two parallel rubber loops wrapping from front frame to rear frame with center crossover
  const makeLoop = (yOff) => {
    const pts = [
      new THREE.Vector3(-halfX, yBand + yOff, zStart - 1.5),
      new THREE.Vector3(-halfX, yBand + yOff, (zStart + zEnd) * 0.5),
      new THREE.Vector3(-halfX, yBand + yOff, zEnd + 1.5),
      new THREE.Vector3(0, yBand + yOff, zEnd + 4.5),
      new THREE.Vector3(halfX, yBand + yOff, zEnd + 1.5),
      new THREE.Vector3(halfX, yBand + yOff, (zStart + zEnd) * 0.5),
      new THREE.Vector3(halfX, yBand + yOff, zStart - 1.5),
      new THREE.Vector3(0, yBand + yOff, zStart - 4.5),
    ];
    const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.25);
    const tubeGeo = new THREE.TubeGeometry(curve, 96, 1.05, 8, true);
    return new THREE.Mesh(tubeGeo, mats.rubberBand);
  };

  group.add(makeLoop(-1.1), makeLoop(1.1));
  return tagPart(
    group,
    'Rubber band',
    '雙圈固定橡皮筋 (×1)',
    '橡膠張力帶',
    7
  );
}

/**
 * Cogwheel shaft (×1) — inserts through front 2 frames and twists 90° to lock
 */
export function createCogwheelShaft(mats) {
  const group = new THREE.Group();
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(2.4, 2.4, 46.0, 16),
    mats.pomBeige
  );
  shaft.rotation.x = Math.PI / 2;
  group.add(shaft);

  // Stopper flange collar midway
  const collar = new THREE.Mesh(createBossGeo(4.4, 2.2, 2.4), mats.pomBeige);
  collar.position.z = 8.0;
  group.add(collar);

  // Front snap tip
  const tip = new THREE.Mesh(
    new THREE.ConeGeometry(3.2, 4.5, 14),
    mats.pomBeige
  );
  tip.rotation.x = Math.PI / 2;
  tip.position.z = 24.0;
  group.add(tip);

  return tagPart(
    group,
    'Cogwheel shaft',
    '齒輪軸 (90° 旋轉卡扣定位 / ×1)',
    'POM 米白工程塑膠',
    10
  );
}

/**
 * Cogwheel (large) (×1) — Compound gear: 54T outer gear + 12T inner rear pinion!
 */
export function createCogwheelLarge(mats) {
  const group = new THREE.Group();

  // Outer 54-tooth gear (module 0.85 -> pitchR = 22.95mm)
  const outerGeo = createGearGeometry(GEARS.largeOuter, 22.95, 3.2, 3.0, 3, false);
  const outerMesh = new THREE.Mesh(outerGeo, mats.pomBeige);
  outerMesh.position.z = 2.6;
  group.add(outerMesh);

  // Inner 12-tooth rear pinion (module 1.0 -> pitchR = 6.0mm) meshing with Cogwheel (small)
  const innerGeo = createGearGeometry(GEARS.largeInnerPinion, 6.0, 4.6, 2.7, 0, true);
  const innerMesh = new THREE.Mesh(innerGeo, mats.pomBeige);
  innerMesh.position.z = -1.6;
  group.add(innerMesh);

  // Center hub sleeve
  const hub = new THREE.Mesh(createBossGeo(5.2, 2.6, 8.2), mats.pomBeige);
  hub.position.z = 0.5;
  group.add(hub);

  return tagPart(
    group,
    'Cogwheel (large)',
    '大複合齒輪 (外 54 齒 / 內 12 齒 / ×1)',
    'POM 米白工程塑膠',
    10
  );
}

/**
 * Cogwheel (small) (×1) — 36T gear mounted directly onto crankshaft front end.
 */
export function createCogwheelSmall(mats) {
  const group = new THREE.Group();

  // 36-tooth gear (module 1.0 -> pitchR = 18.0mm)
  const gearGeo = createGearGeometry(GEARS.smallOuter, 18.0, 3.6, 3.4, 3, false);
  const gearMesh = new THREE.Mesh(gearGeo, mats.pomBeige);
  group.add(gearMesh);

  // Keyed hub collar that snaps onto crankshaft socket
  const hub = new THREE.Mesh(createBossGeo(6.4, 3.2, 7.0), mats.pomBeige);
  hub.position.z = -1.5;
  group.add(hub);

  return tagPart(
    group,
    'Cogwheel (small)',
    '小傳動齒輪 (36 齒 / ×1)',
    'POM 米白工程塑膠',
    10
  );
}

/**
 * Wind Turbine Assembly: Wind turbine base (5-arm hub + 12T rear pinion) + 5× PET Blades.
 */
export function createWindTurbine(mats) {
  const root = new THREE.Group();

  // --- Wind turbine base (ABS) ---
  const baseGroup = new THREE.Group();

  // Rear 12-tooth pinion (module 0.85 -> pitchR = 5.10mm) meshing with Cogwheel (large) outer
  const pinionGeo = createGearGeometry(GEARS.turbinePinion, 5.1, 4.8, 1.8, 0, true);
  const pinion = new THREE.Mesh(pinionGeo, mats.absBeige);
  pinion.position.z = -5.5;
  baseGroup.add(pinion);

  // Central pentagonal-star hub
  const hub = new THREE.Mesh(createBossGeo(7.5, 1.8, 7.5), mats.absBeige);
  hub.position.z = -0.5;
  baseGroup.add(hub);

  // 5 radial T-shaped arms with pitched blade seats and 2 mounting pins each
  const bladePitchRad = (26 * Math.PI) / 180; // aerodynamic angle to catch axial wind
  const numBlades = 5;

  for (let b = 0; b < numBlades; b++) {
    const armAngle = (b / numBlades) * Math.PI * 2;
    const armHolder = new THREE.Group();
    armHolder.rotation.z = armAngle;

    // Pitched sub-group around radial Y axis
    const pitchGroup = new THREE.Group();
    pitchGroup.rotation.y = bladePitchRad;

    // Radial stem
    const stem = new THREE.Mesh(
      new THREE.BoxGeometry(3.6, 46.0, 2.2),
      mats.absBeige
    );
    stem.position.set(0, 27.0, 0);
    pitchGroup.add(stem);

    // T-bar crosspiece at outer end of arm
    const tBar = new THREE.Mesh(
      new THREE.BoxGeometry(24.0, 3.6, 2.2),
      mats.absBeige
    );
    tBar.position.set(0, 49.0, 0);
    pitchGroup.add(tBar);

    // Two mounting protrusions (pins) that poke through the PET blade holes
    const pinGeo = new THREE.CylinderGeometry(1.5, 1.5, 4.6, 12);
    pinGeo.rotateX(Math.PI / 2);
    const pin1 = new THREE.Mesh(pinGeo, mats.absBeige);
    pin1.position.set(0, 24.0, 1.6);
    const pin2 = new THREE.Mesh(pinGeo, mats.absBeige);
    pin2.position.set(0, 49.0, 1.6);
    pitchGroup.add(pin1, pin2);

    armHolder.add(pitchGroup);
    baseGroup.add(armHolder);
  }

  tagPart(
    baseGroup,
    'Wind turbine base',
    '五葉風車座 (含 12 齒驅動小齒輪 / ×1)',
    'ABS 米白塑膠',
    11
  );
  root.add(baseGroup);

  // --- 5× Frosted PET Blades ---
  const bladesGroup = new THREE.Group();
  const bladeShape = new THREE.Shape();
  // Trapezoidal fan blade with rounded outer corners (matches sample.jpg & parts.jpg)
  bladeShape.moveTo(-10.5, 13.5);
  bladeShape.lineTo(10.5, 13.5);
  bladeShape.lineTo(19.5, 67.0);
  bladeShape.quadraticCurveTo(19.8, 72.5, 13.5, 73.5);
  bladeShape.quadraticCurveTo(0, 75.0, -13.5, 73.5);
  bladeShape.quadraticCurveTo(-19.8, 72.5, -19.5, 67.0);
  bladeShape.closePath();

  // Two mounting holes aligned with arm pins
  const h1 = new THREE.Path();
  h1.absarc(0, 24.0, 1.6, 0, Math.PI * 2, true);
  const h2 = new THREE.Path();
  h2.absarc(0, 49.0, 1.6, 0, Math.PI * 2, true);
  bladeShape.holes.push(h1, h2);

  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.45,
    bevelEnabled: false,
    curveSegments: 14,
  });

  for (let b = 0; b < numBlades; b++) {
    const armAngle = (b / numBlades) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.rotation.z = armAngle;

    const pitchGroup = new THREE.Group();
    pitchGroup.rotation.y = bladePitchRad;

    const bladeMesh = new THREE.Mesh(bladeGeo, mats.petBlade);
    bladeMesh.position.z = 1.25;
    pitchGroup.add(bladeMesh);

    holder.add(pitchGroup);
    bladesGroup.add(holder);
  }

  tagPart(
    bladesGroup,
    'Blade',
    '半透明 PET 風車扇葉 (×5)',
    '霧面透明 PET 膠片',
    11
  );
  root.add(bladesGroup);

  return root;
}

/**
 * Tube (small) — silicone retainer sleeve on the front tip of Shaft (short)
 */
export function createTubeSmall(mats) {
  const mesh = new THREE.Mesh(createBossGeo(2.8, 1.4, 8.0, 0.1), mats.siliconeTube);
  return tagPart(
    mesh,
    'Tube (small)',
    '小矽膠固定套管 (×1)',
    '半透明矽膠管',
    11
  );
}

/**
 * Manual Hand-Crank Kit: Flange + Tube (large) + Rotating shaft
 * Mounted on the rear (-Z) end of crankshaft when switching to Manual mode.
 */
export function createManualDriveKit(mats) {
  const root = new THREE.Group();

  // Flange (POM)
  const flangeGroup = new THREE.Group();
  const flangeSocket = new THREE.Mesh(createBossGeo(5.6, 3.0, 9.0), mats.pomBeige);
  const flangeStem = new THREE.Mesh(
    new THREE.CylinderGeometry(2.6, 2.6, 10.0, 14),
    mats.pomBeige
  );
  flangeStem.rotation.x = Math.PI / 2;
  flangeStem.position.z = -8.0;
  flangeGroup.add(flangeSocket, flangeStem);
  tagPart(flangeGroup, 'Flange', '手搖傳動法蘭接頭 (×1)', 'POM 米白工程塑膠', 12);
  root.add(flangeGroup);

  // Tube (large) — translucent flexible silicone coupler
  const tube = new THREE.Mesh(createBossGeo(3.6, 2.2, 16.0, 0.12), mats.siliconeTube);
  tube.position.z = -17.0;
  tagPart(tube, 'Tube (large)', '大矽膠軟管聯軸器 (×1)', '半透明矽膠管', 12);
  root.add(tube);

  // Rotating shaft — long manual turning rod with visual rotation indicator stripe
  const shaftGroup = new THREE.Group();
  const rod = new THREE.Mesh(
    new THREE.CylinderGeometry(2.3, 2.3, 75.0, 16),
    mats.manualRod
  );
  rod.rotation.x = Math.PI / 2;
  rod.position.z = -56.0;
  // Knurled grip handle at outer end so user clearly sees rotation
  const grip = new THREE.Mesh(createBossGeo(4.5, 2.0, 14.0), mats.pomBeige);
  grip.position.z = -86.0;
  const indicator = new THREE.Mesh(
    new THREE.BoxGeometry(10.5, 1.8, 3.2),
    mats.absBeige
  );
  indicator.position.z = -92.0;
  shaftGroup.add(rod, grip, indicator);
  tagPart(
    shaftGroup,
    'Rotating shaft',
    '尾端手搖旋轉軸 (×1)',
    'ABS/POM 手動驅動套件',
    12
  );
  root.add(shaftGroup);

  return root;
}
