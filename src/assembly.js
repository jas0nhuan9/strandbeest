import * as THREE from 'three';
import {
  SCALE,
  JANSEN,
  GEARS,
  solveAllLegs,
  computeGroundContact,
  sampleFootPath,
} from './kinematics.js';
import {
  DIMS,
  createMaterialLibrary,
  createLowerTriangleA,
  createUpperTriangleB,
  createConnectingRodC,
  createConnectingRodD,
  createSingleActionRodE,
  createSingleActionRodF,
  createFrameG,
  createCrankshaft,
  createMetalShaft,
  createStopper,
  createRubberBand,
  createCogwheelShaft,
  createCogwheelLarge,
  createCogwheelSmall,
  createWindTurbine,
  createTubeSmall,
  createManualDriveKit,
} from './partsFactory.js';

/**
 * Official 1835_beest.pdf assembly steps for the interactive Assembly Slider.
 */
export const ASSEMBLY_STEPS = Object.freeze([
  { step: 1, title: 'Step 1 · 下三角形 (A) 與防滑橡膠腳墊', desc: '將 12 個防滑橡膠腳墊裝入下三角形 (A) 末端開槽。' },
  { step: 2, title: 'Step 2 · 上三角形 (B) 與大連接桿 (C)', desc: '將大連接桿 (C) 扣入上三角形 (B) 中央主樞軸並旋轉 90°。' },
  { step: 3, title: 'Step 3 · 小連接桿 (D) 串接完整 12 隻腳', desc: '用小連接桿 (D) 連結 (B) 與 (A)，完成 12 組仿生腿連桿。' },
  { step: 4, title: 'Step 4 · 骨架 (G) 與兩段式曲軸卡合', desc: '將兩段三相位曲軸壓入 8 片 A 型骨架 (G) 中央卡槽。' },
  { step: 5, title: 'Step 5 · 單動桿 (E)/(F) 四層 Z 軸分層安裝', desc: '依「右上 E → 左下 F → 右下 F → 左上 E」順序卡入曲柄銷。' },
  { step: 6, title: 'Step 6 · 前後兩半機身 180° 相位合體', desc: '將前後 3 對腳（共 6 對 12 隻腳）以 180° 錯相串接，構成 60° 均勻六相位。' },
  { step: 7, title: 'Step 7 · 雙圈橡皮筋張力固定', desc: '將橡皮筋對折為雙圈，套住前後 8 片骨架頂端拉緊機身。' },
  { step: 8, title: 'Step 8 · 貫穿兩根長金屬軸', desc: '將兩根長鐵軸穿過 8 片骨架左右下樞軸孔，增強結構剛性。' },
  { step: 9, title: 'Step 9 · 安裝 6 顆軸端固定塞 Stoppers', desc: '於前後兩端共 6 處骨架軸端套上固定塞，鎖定長軸與骨架。' },
  { step: 10, title: 'Step 10 · 齒輪軸 90° 卡扣與大小齒輪咬合', desc: '齒輪軸穿過前兩片骨架轉 90° 鎖定，依序裝入 36T 小齒輪與 54T/12T 大複合齒輪。' },
  { step: 11, title: 'Step 11 · 五葉 PET 風車與短軸組裝完成', desc: '將 5 片半透明 PET 扇葉固定於風車座，以短鐵軸與小矽膠管裝於頂端！' },
]);

/**
 * Full procedural Mini Strandbeest assembly with real-time kinematics,
 * exploded view, PDF assembly step progression, X-Ray, and D-path debug visuals.
 */
export class StrandbeestAssembly {
  constructor() {
    this.mats = createMaterialLibrary();
    this.root = new THREE.Group();
    this.root.name = 'MiniStrandbeest';

    // Inner mm-space container scaled by SCALE = 0.1
    this.body = new THREE.Group();
    this.body.scale.setScalar(SCALE);
    this.root.add(this.body);

    // State
    this.theta = 0;
    this.worldX = 0; // in world units
    this.powerMode = 'wind'; // 'wind' | 'manual'
    this.assemblyStep = 11;
    this.explodeAmount = 0; // 0..1
    this.xRayMode = false;
    this.showFootPath = false;
    this.showWireframe = false;

    // Frame Z positions: 8 frames, 6 leg bays + 1 center coupling gap
    this.frameZs = [];
    for (let i = 0; i < 8; i++) {
      this.frameZs.push((i - 3.5) * DIMS.BAY_PITCH);
    }
    this.bayZs = [
      (this.frameZs[0] + this.frameZs[1]) * 0.5, // Bay 0: -66
      (this.frameZs[1] + this.frameZs[2]) * 0.5, // Bay 1: -44
      (this.frameZs[2] + this.frameZs[3]) * 0.5, // Bay 2: -22
      (this.frameZs[4] + this.frameZs[5]) * 0.5, // Bay 3: +22
      (this.frameZs[5] + this.frameZs[6]) * 0.5, // Bay 4: +44
      (this.frameZs[6] + this.frameZs[7]) * 0.5, // Bay 5: +66
    ];

    this.frames = [];
    this.crankshafts = [];
    this.legPairs = [];
    this.stoppers = [];
    this.longShafts = [];
    this.explodableItems = []; // { obj, basePos, explodeOffset, step }

    this._buildAllParts();
    this._buildDebugOverlays();
    this.update(0, 0);
  }

  _registerExplodable(obj, basePos, explodeOffset, step, extraMeta = {}) {
    obj.position.copy(basePos);
    const entry = {
      obj,
      basePos: basePos.clone(),
      explodeOffset: explodeOffset.clone(),
      step,
      ...extraMeta,
    };
    this.explodableItems.push(entry);
    return entry;
  }

  _buildAllParts() {
    const { a, l } = JANSEN;
    const { Y_TOP, Y_COG } = DIMS;

    // 1. 8× Frame (G)
    for (let i = 0; i < 8; i++) {
      const frame = createFrameG(this.mats);
      const z = this.frameZs[i];
      const halfStep = i < 4 ? 4 : 6;
      const zExplode = (i - 3.5) * 14.0;
      this.body.add(frame);
      this.frames.push(frame);
      this._registerExplodable(
        frame,
        new THREE.Vector3(0, 0, z),
        new THREE.Vector3(0, 0, zExplode),
        halfStep
      );
    }

    // 2. 2× Crankshaft (Half 1 centered at Bay 1 = -44, Half 2 centered at Bay 4 = +44)
    const crank1 = createCrankshaft(this.mats, 1);
    this.body.add(crank1);
    this.crankshafts.push(crank1);
    this._registerExplodable(
      crank1,
      new THREE.Vector3(0, 0, this.bayZs[1]),
      new THREE.Vector3(0, -18, -32),
      4
    );

    const crank2 = createCrankshaft(this.mats, 0);
    this.body.add(crank2);
    this.crankshafts.push(crank2);
    this._registerExplodable(
      crank2,
      new THREE.Vector3(0, 0, this.bayZs[4]),
      new THREE.Vector3(0, -18, 32),
      6
    );

    // 3. 6 Leg Pairs (12 legs total)
    for (let p = 0; p < 6; p++) {
      const zBay = this.bayZs[p];
      const halfStepOffset = p < 3 ? 0 : 1; // Half 2 appears in Step 6
      const pairContainer = new THREE.Group();
      this.body.add(pairContainer);

      const buildSide = (side) => {
        const isRight = side === 'right';
        const xExp = isRight ? 28 : -28;
        const zExpBase = (p - 2.5) * 14.0;

        const partA = createLowerTriangleA(this.mats, side);
        const partB = createUpperTriangleB(this.mats, side);
        const partC = createConnectingRodC(this.mats, side);
        const partD = createConnectingRodD(this.mats);
        const partE = createSingleActionRodE(this.mats);
        const partF = createSingleActionRodF(this.mats, side);

        pairContainer.add(partA, partB, partC, partD, partE, partF);

        return {
          side,
          partA,
          partB,
          partC,
          partD,
          partE,
          partF,
          zB: isRight ? DIMS.Z_B_RIGHT : DIMS.Z_B_LEFT,
          zA: isRight ? DIMS.Z_A_RIGHT : DIMS.Z_A_LEFT,
          zC: isRight ? DIMS.Z_C_RIGHT : DIMS.Z_C_LEFT,
          zD: isRight ? DIMS.Z_D_RIGHT : DIMS.Z_D_LEFT,
          zE: isRight ? DIMS.Z_LAYER_E_RIGHT : DIMS.Z_LAYER_E_LEFT,
          zF: isRight ? DIMS.Z_LAYER_F_RIGHT : DIMS.Z_LAYER_F_LEFT,
          xExp,
          zExpBase,
          stepA: p < 3 ? 1 : 6,
          stepBC: p < 3 ? 2 : 6,
          stepD: p < 3 ? 3 : 6,
          stepEF: p < 3 ? 5 : 6,
        };
      };

      this.legPairs.push({
        pairIndex: p,
        zBay,
        halfStepOffset,
        right: buildSide('right'),
        left: buildSide('left'),
      });
    }

    // 4. Double-loop Rubber Band (Step 7)
    this.rubberBand = createRubberBand(this.mats, this.frameZs[0], this.frameZs[7]);
    this.body.add(this.rubberBand);
    this._registerExplodable(
      this.rubberBand,
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 32, 0),
      7
    );

    // 5. 2× Long Metal Shafts (Step 8)
    const shaftLen = this.frameZs[7] - this.frameZs[0] + 34.0;
    for (const sideSign of [-1, 1]) {
      const shaft = createMetalShaft(this.mats, shaftLen, false);
      this.body.add(shaft);
      this.longShafts.push(shaft);
      this._registerExplodable(
        shaft,
        new THREE.Vector3(sideSign * a, -l, 0),
        new THREE.Vector3(sideSign * 14, -8, -55),
        8
      );
    }

    // 6. 6× Stoppers (Step 9) — 3 on front (+Z), 3 on rear (-Z)
    const stopperCoords = [
      [0, Y_TOP],
      [-a, -l],
      [a, -l],
    ];
    for (const endSign of [-1, 1]) {
      for (const [sx, sy] of stopperCoords) {
        const stopper = createStopper(this.mats);
        if (endSign < 0) stopper.rotation.y = Math.PI;
        this.body.add(stopper);
        this.stoppers.push(stopper);
        this._registerExplodable(
          stopper,
          new THREE.Vector3(sx, sy, endSign * (this.frameZs[7] + 12.5)),
          new THREE.Vector3(sx * 0.25, sy * 0.2, endSign * 65),
          9
        );
      }
    }

    // 7. Gear Train (Step 10): Cogwheel shaft, Cogwheel (small), Cogwheel (large)
    this.cogwheelShaft = createCogwheelShaft(this.mats);
    this.body.add(this.cogwheelShaft);
    this._registerExplodable(
      this.cogwheelShaft,
      new THREE.Vector3(0, Y_COG, this.frameZs[7] - 2.0),
      new THREE.Vector3(0, 8, 72),
      10
    );

    this.cogwheelSmall = createCogwheelSmall(this.mats);
    this.body.add(this.cogwheelSmall);
    this._registerExplodable(
      this.cogwheelSmall,
      new THREE.Vector3(0, 0, this.frameZs[7] + 13.0),
      new THREE.Vector3(0, -10, 88),
      10
    );

    this.cogwheelLarge = createCogwheelLarge(this.mats);
    this.body.add(this.cogwheelLarge);
    this._registerExplodable(
      this.cogwheelLarge,
      new THREE.Vector3(0, Y_COG, this.frameZs[7] + 14.6),
      new THREE.Vector3(0, 12, 102),
      10
    );

    // 8. Wind Turbine Assembly (Step 11): Wind turbine + Short shaft + Small tube
    this.windTurbine = createWindTurbine(this.mats);
    this.body.add(this.windTurbine);
    this._registerExplodable(
      this.windTurbine,
      new THREE.Vector3(0, Y_TOP, this.frameZs[7] + 22.7),
      new THREE.Vector3(0, 22, 132),
      11,
      { isWindOnly: true }
    );

    this.shortShaft = createMetalShaft(this.mats, 48.0, true);
    this.body.add(this.shortShaft);
    this._registerExplodable(
      this.shortShaft,
      new THREE.Vector3(0, Y_TOP, this.frameZs[7] + 18.0),
      new THREE.Vector3(0, 22, 152),
      11,
      { isWindOnly: true }
    );

    this.tubeSmall = createTubeSmall(this.mats);
    this.body.add(this.tubeSmall);
    this._registerExplodable(
      this.tubeSmall,
      new THREE.Vector3(0, Y_TOP, this.frameZs[7] + 35.0),
      new THREE.Vector3(0, 22, 168),
      11,
      { isWindOnly: true }
    );

    // 9. Manual Hand-Crank Kit (visible only in 'manual' power mode)
    this.manualDrive = createManualDriveKit(this.mats);
    this.body.add(this.manualDrive);
    this._registerExplodable(
      this.manualDrive,
      new THREE.Vector3(0, 0, this.frameZs[0] - 9.5),
      new THREE.Vector3(0, -6, -75),
      11,
      { isManualOnly: true }
    );
  }

  /**
   * Build X-Ray Debug Overlays:
   * - Flat-bottom D-shaped foot-tip trajectories (Right & Left front legs)
   * - Live joint wireframe skeleton + joint dots + ground contact halos
   */
  _buildDebugOverlays() {
    // 1. D-shaped foot-tip trajectories
    this.footPathGroup = new THREE.Group();
    this.footPathGroup.visible = false;
    this.body.add(this.footPathGroup);

    const makeCurve = (side, colorHex, zPos) => {
      const pts = sampleFootPath(side, 128).map(
        (p) => new THREE.Vector3(p.x, p.y - DIMS.FOOT_PAD_EXT, zPos)
      );
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.92,
      });
      return new THREE.LineLoop(geo, mat);
    };

    // Show D-paths for frontmost pair (Bay 5) and rear pair (Bay 0)
    this.footPathGroup.add(makeCurve('right', 0x0ea5e9, this.bayZs[5]));
    this.footPathGroup.add(makeCurve('left', 0xf97316, this.bayZs[5]));
    this.footPathGroup.add(makeCurve('right', 0x0ea5e9, this.bayZs[0]));
    this.footPathGroup.add(makeCurve('left', 0xf97316, this.bayZs[0]));

    // 2. Wireframe linkage skeleton (lines + glowing joint spheres)
    this.wireframeGroup = new THREE.Group();
    this.wireframeGroup.visible = false;
    this.body.add(this.wireframeGroup);

    // 12 legs × 11 segments = 132 segments = 264 vertices
    const linePositions = new Float32Array(12 * 11 * 2 * 3);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
    this.wireLine = new THREE.LineSegments(
      lineGeo,
      new THREE.LineBasicMaterial({ color: 0x06b6d4 })
    );
    this.wireframeGroup.add(this.wireLine);

    // Joint marker spheres (12 legs × 7 joints = 84 instances)
    const dotGeo = new THREE.SphereGeometry(2.0, 10, 10);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    this.jointInstanced = new THREE.InstancedMesh(dotGeo, dotMat, 12 * 7);
    this.wireframeGroup.add(this.jointInstanced);

    // Stance-phase ground contact rings (12 feet)
    const ringGeo = new THREE.RingGeometry(4.2, 6.2, 20);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    this.stanceRings = [];
    for (let i = 0; i < 12; i++) {
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.visible = false;
      this.footPathGroup.add(ring);
      this.stanceRings.push(ring);
    }
  }

  /**
   * Toggle X-Ray translucent plastic mode.
   */
  setXRay(enabled) {
    this.xRayMode = enabled;
    const targets = [this.mats.absBeige, this.mats.pomBeige];
    for (const mat of targets) {
      mat.transparent = enabled;
      mat.opacity = enabled ? 0.32 : 1.0;
      mat.depthWrite = !enabled;
      mat.needsUpdate = true;
    }
  }

  setPowerMode(mode) {
    this.powerMode = mode;
    this._applyAssemblyAndExplode();
  }

  setAssemblyStep(step) {
    this.assemblyStep = Math.max(1, Math.min(11, Math.round(step)));
    this._applyAssemblyAndExplode();
  }

  setExplode(amount) {
    this.explodeAmount = Math.max(0, Math.min(1, amount));
    this._applyAssemblyAndExplode();
  }

  _applyAssemblyAndExplode() {
    const exp = this.explodeAmount;
    const step = this.assemblyStep;

    for (const item of this.explodableItems) {
      let visible = step >= item.step;
      if (item.isWindOnly && this.powerMode !== 'wind') visible = false;
      if (item.isManualOnly && this.powerMode !== 'manual') visible = false;
      item.obj.visible = visible;
      item.obj.position
        .copy(item.basePos)
        .addScaledVector(item.explodeOffset, exp);
    }
  }

  /**
   * Advance kinematics by `dTheta` (rad), update all 12 legs, gears, wind turbine,
   * body ground contact height, and zero-slip world X translation.
   */
  update(dTheta = 0, moveBody = true) {
    this.theta += dTheta;
    const theta = this.theta;

    // 1. Solve all 12 legs & ground contact
    const contact = computeGroundContact(theta, dTheta, DIMS.FOOT_PAD_EXT);
    if (moveBody && this.assemblyStep >= 6 && this.explodeAmount < 0.05) {
      this.worldX += contact.dxBody * SCALE;
    }

    // Place body so lowest foot sits flush on ground y = 0
    this.body.position.y = contact.bodyY * SCALE;
    this.body.position.x = this.worldX;

    // 2. Rotate Crankshafts & Manual Drive
    this.crankshafts[0].rotation.z = theta;
    this.crankshafts[1].rotation.z = theta + Math.PI;
    this.manualDrive.rotation.z = theta;

    // 3. Rotate 2-stage gear train & wind turbine with exact teeth ratios
    // Cogwheel (small) 36T is keyed to crankshaft
    this.cogwheelSmall.rotation.z = theta;
    // Cogwheel (large) inner 12T meshes with small 36T -> -3x speed, opposite direction
    const largeAngle = -theta * GEARS.stage2Ratio + Math.PI / GEARS.largeInnerPinion;
    this.cogwheelLarge.rotation.z = largeAngle;
    // Wind turbine 12T pinion meshes with large 54T outer -> +4.5x speed vs large = +13.5x vs crank
    const turbineAngle =
      theta * GEARS.totalRatio + Math.PI / GEARS.turbinePinion;
    this.windTurbine.rotation.z = turbineAngle;

    // 4. Position & orient all 12 legs (6 pairs) with exact Z-layering + explode offset
    const exp = this.explodeAmount;
    const step = this.assemblyStep;
    const wirePos = this.wireLine.geometry.attributes.position.array;
    let wIdx = 0;
    const dummy = new THREE.Object3D();
    let jIdx = 0;

    const pushSeg = (p1, p2, z) => {
      wirePos[wIdx++] = p1.x;
      wirePos[wIdx++] = p1.y;
      wirePos[wIdx++] = z;
      wirePos[wIdx++] = p2.x;
      wirePos[wIdx++] = p2.y;
      wirePos[wIdx++] = z;
    };

    for (let p = 0; p < 6; p++) {
      const pairObj = this.legPairs[p];
      const pairSol = contact.pairs[p];
      const zBay = pairObj.zBay;

      for (const sideKey of ['right', 'left']) {
        const leg = pairObj[sideKey];
        const s = pairSol[sideKey];
        const xOff = leg.xExp * exp;
        const zOff = leg.zExpBase * exp;

        // Visibility by PDF Assembly Step
        leg.partA.visible = step >= leg.stepA;
        leg.partB.visible = step >= leg.stepBC;
        leg.partC.visible = step >= leg.stepBC;
        leg.partD.visible = step >= leg.stepD;
        leg.partE.visible = step >= leg.stepEF;
        leg.partF.visible = step >= leg.stepEF;

        // Exact rigid-body pose for each part (zero stretching!)
        // (B) Upper triangle: P -> U
        leg.partB.position.set(s.P.x + xOff, s.P.y, zBay + leg.zB + zOff);
        leg.partB.rotation.z = Math.atan2(s.U.y - s.P.y, s.U.x - s.P.x);

        // (A) Lower triangle + Rubber foot: L -> V
        leg.partA.position.set(s.L.x + xOff * 1.15, s.L.y - 8 * exp, zBay + leg.zA + zOff);
        leg.partA.rotation.z = Math.atan2(s.V.y - s.L.y, s.V.x - s.L.x);

        // (C) Connecting rod (large): P -> L
        leg.partC.position.set(s.P.x + xOff * 0.9, s.P.y, zBay + leg.zC + zOff + 4 * exp);
        leg.partC.rotation.z = Math.atan2(s.L.y - s.P.y, s.L.x - s.P.x);

        // (D) Connecting rod (small): W -> V
        leg.partD.position.set(s.W.x + xOff * 1.25, s.W.y, zBay + leg.zD + zOff - 4 * exp);
        leg.partD.rotation.z = Math.atan2(s.V.y - s.W.y, s.V.x - s.W.x);

        // (E) Single-action rod (small): U -> K
        leg.partE.position.set(s.U.x + xOff * 0.45, s.U.y + 6 * exp, zBay + leg.zE + zOff + (sideKey === 'left' ? 6 : -6) * exp);
        leg.partE.rotation.z = Math.atan2(s.K.y - s.U.y, s.K.x - s.U.x);

        // (F) Single-action rod (large, curved): L -> K
        leg.partF.position.set(s.L.x + xOff * 0.45, s.L.y - 4 * exp, zBay + leg.zF + zOff + (sideKey === 'right' ? 2 : -2) * exp);
        leg.partF.rotation.z = Math.atan2(s.K.y - s.L.y, s.K.x - s.L.x);

        // Update wireframe overlay buffers
        if (this.showWireframe) {
          const zW = zBay + zOff;
          pushSeg(s.O, s.K, zW);
          pushSeg(s.K, s.U, zW);
          pushSeg(s.K, s.L, zW);
          pushSeg(s.P, s.U, zW);
          pushSeg(s.P, s.W, zW);
          pushSeg(s.U, s.W, zW);
          pushSeg(s.P, s.L, zW);
          pushSeg(s.W, s.V, zW);
          pushSeg(s.L, s.V, zW);
          pushSeg(s.V, s.T, zW);
          pushSeg(s.L, s.T, zW);

          for (const pt of [s.P, s.K, s.U, s.W, s.L, s.V, s.T]) {
            dummy.position.set(pt.x, pt.y, zW);
            dummy.updateMatrix();
            this.jointInstanced.setMatrixAt(jIdx++, dummy.matrix);
          }
        }

        // Update stance-phase ground contact ring
        const footId = p * 2 + (sideKey === 'right' ? 0 : 1);
        const ring = this.stanceRings[footId];
        if (this.showFootPath && contact.stanceFlags[footId]) {
          ring.visible = true;
          ring.position.set(s.T.x, -contact.bodyY + 0.5, zBay);
        } else {
          ring.visible = false;
        }
      }
    }

    if (this.showWireframe) {
      this.wireLine.geometry.attributes.position.needsUpdate = true;
      this.jointInstanced.instanceMatrix.needsUpdate = true;
    }

    this._applyAssemblyAndExplode();
    return contact;
  }
}
