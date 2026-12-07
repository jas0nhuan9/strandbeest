/**
 * Theo Jansen Mini Strandbeest (Gakken Otona no Kagaku Vol.03)
 * Pure mathematical 2D planar linkage solver using Two-Circle Intersection.
 * Zero keyframes, zero stretching — 100% rigid-body geometry.
 */

// Theo Jansen's 11 Holy Numbers (in mm-equivalent units)
// Scaled to world units via SCALE = 0.1 (1 world unit = 10 mm)
export const SCALE = 0.1;

export const JANSEN = Object.freeze({
  a: 38.0, // Horizontal distance from crankshaft center O to frame pivot P
  b: 41.5, // Upper triangle (B): P -> U
  c: 39.3, // Connecting rod (large) (C): P -> L
  d: 40.1, // Upper triangle (B): P -> W
  e: 55.8, // Upper triangle (B): U -> W
  f: 39.4, // Connecting rod (small) (D): W -> V
  g: 36.7, // Lower triangle (A): L -> V
  h: 65.7, // Lower triangle (A): V -> T (foot tip)
  i: 49.0, // Lower triangle (A): L -> T (foot tip)
  j: 50.0, // Single-action rod (small) (E): K -> U
  k: 61.9, // Single-action rod (large, curved) (F): K -> L
  l: 7.8,  // Vertical offset of frame pivot P below crankshaft center O
  m: 15.0, // Crankshaft throw radius O -> K
});

// Gear train teeth counts (from 1835_beest.pdf two-stage reduction)
export const GEARS = Object.freeze({
  turbinePinion: 12,     // Integrated pinion on Wind turbine base
  largeOuter: 54,        // Cogwheel (large) outer gear
  largeInnerPinion: 12,  // Cogwheel (large) inner pinion
  smallOuter: 36,        // Cogwheel (small) on crankshaft
  // Stage 1: turbine -> largeOuter (ratio 54/12 = 4.5, opposite dir)
  // Stage 2: largeInner -> smallOuter (ratio 36/12 = 3.0, opposite dir)
  // Total: turbine spins 13.5x faster than crankshaft, same direction
  stage1Ratio: 54 / 12,
  stage2Ratio: 36 / 12,
  totalRatio: (54 / 12) * (36 / 12),
});

// 6 leg pairs (12 legs) across 2 coupled 3-throw crankshafts.
// Per 1835_beest.pdf [3]-1: Half 2 is rotated 180° relative to Half 1
// so all 6 leg pairs occupy distinct 60° phases around the full cycle.
export const LEG_PAIR_PHASES_DEG = Object.freeze([0, 120, 240, 180, 300, 60]);
export const LEG_PAIR_PHASES_RAD = Object.freeze(
  LEG_PAIR_PHASES_DEG.map((deg) => (deg * Math.PI) / 180)
);

/**
 * Exact two-circle intersection in 2D.
 * Returns the intersection point (x, y) of circle (x1, y1, r1) and (x2, y2, r2).
 * `sign` (+1 or -1) selects which side of the directed segment P1 -> P2.
 */
export function circleIntersection(x1, y1, r1, x2, y2, r2, sign = 1) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const distSq = dx * dx + dy * dy;
  const dist = Math.sqrt(distSq);

  if (dist < 1e-9) {
    throw new Error('Concentric circles in linkage solver');
  }

  const a = (r1 * r1 - r2 * r2 + distSq) / (2 * dist);
  const hSq = r1 * r1 - a * a;
  if (hSq < -1e-7) {
    throw new Error(
      `No real intersection: dist=${dist.toFixed(4)}, r1=${r1}, r2=${r2}`
    );
  }
  const h = Math.sqrt(Math.max(0, hSq));

  const mx = x1 + (a * dx) / dist;
  const my = y1 + (a * dy) / dist;

  // Perpendicular unit vector (-dy/dist, dx/dist) is 90° CCW from P1->P2
  return {
    x: mx + sign * (-dy / dist) * h,
    y: my + sign * (dx / dist) * h,
  };
}

/**
 * Solve the Right leg (+X side) for a given crank pin position K = (kx, ky).
 * Frame origin O = (0, 0), Frame pivot P = (+a, -l).
 * Returns all 7 joint coordinates in mm-space (unscaled).
 */
export function solveRightLegFromPin(kx, ky) {
  const { a, b, c, d, e, f, g, h, i, j, k, l } = JANSEN;

  const O = { x: 0, y: 0 };
  const P = { x: a, y: -l };
  const K = { x: kx, y: ky };

  // 1. Upper joint U: intersection of circle(P, b) and circle(K, j).
  // Vector K -> P points roughly +X; CCW (+1) is upward (+Y).
  const U = circleIntersection(K.x, K.y, j, P.x, P.y, b, +1);

  // 2. Outer joint W of Upper triangle (B): circle(P, d) & circle(U, e).
  // Vector P -> U points roughly upward; CW (-1) is outward (+X).
  const W = circleIntersection(P.x, P.y, d, U.x, U.y, e, -1);

  // 3. Lower joint L: intersection of circle(P, c) and circle(K, k).
  // Vector K -> P points roughly +X; CW (-1) is downward (-Y).
  const L = circleIntersection(K.x, K.y, k, P.x, P.y, c, -1);

  // 4. Outer-lower joint V: intersection of circle(W, f) and circle(L, g).
  // Vector L -> W points upward-outward; CW (-1) is outward-downward.
  const V = circleIntersection(L.x, L.y, g, W.x, W.y, f, -1);

  // 5. Foot tip T of Lower triangle (A): circle(L, i) and circle(V, h).
  // Vector L -> V points roughly outward (+X); CW (-1) is downward (-Y).
  const T = circleIntersection(L.x, L.y, i, V.x, V.y, h, -1);

  return { O, P, K, U, W, L, V, T };
}

/**
 * Solve Right leg (+X side) at crank angle theta (radians).
 * Crank pin K(theta) = (m*cos(theta), m*sin(theta)).
 */
export function solveRightLeg(theta) {
  const kx = JANSEN.m * Math.cos(theta);
  const ky = JANSEN.m * Math.sin(theta);
  return solveRightLegFromPin(kx, ky);
}

/**
 * Solve Left leg (-X side) driven by the EXACT SAME crank pin K(theta).
 * By reflection symmetry across X=0: mirror K_x -> -K_x, solve as right leg,
 * then mirror all output X coordinates back.
 */
export function solveLeftLeg(theta) {
  const kx = JANSEN.m * Math.cos(theta);
  const ky = JANSEN.m * Math.sin(theta);
  const mirrored = solveRightLegFromPin(-kx, ky);

  return {
    O: { x: 0, y: 0 },
    P: { x: -mirrored.P.x, y: mirrored.P.y },
    K: { x: kx, y: ky },
    U: { x: -mirrored.U.x, y: mirrored.U.y },
    W: { x: -mirrored.W.x, y: mirrored.W.y },
    L: { x: -mirrored.L.x, y: mirrored.L.y },
    V: { x: -mirrored.V.x, y: mirrored.V.y },
    T: { x: -mirrored.T.x, y: mirrored.T.y },
  };
}

/**
 * Solve all 6 leg pairs (12 legs) for master crankshaft angle `theta`.
 */
export function solveAllLegs(theta) {
  return LEG_PAIR_PHASES_RAD.map((phase, idx) => {
    const angle = theta + phase;
    return {
      pairIndex: idx,
      angle,
      right: solveRightLeg(angle),
      left: solveLeftLeg(angle),
    };
  });
}

/**
 * Compute physical ground contact height and zero-slip horizontal displacement.
 *
 * When the crankshaft rotates by `dTheta` (rad), whichever foot (or feet)
 * are lowest (supporting the body in stance phase) stay planted on the ground.
 * Therefore the body translates horizontally by `-dx_stance_foot`!
 *
 * Returns:
 * - bodyY: height of crankshaft origin O above ground plane y=0 (in mm-space)
 * - dxBody: horizontal body displacement for this step `dTheta` (in mm-space)
 * - stanceLegs: array of booleans (length 12) marking feet currently touching ground
 * - minFootY: raw lowest foot Y relative to O
 */
export function computeGroundContact(theta, dTheta, footPadRadius = 3.2) {
  const pairsNow = solveAllLegs(theta);
  const eps = 1e-4;
  const pairsNext = solveAllLegs(theta + eps);

  // Collect all 12 feet
  const feet = [];
  for (let p = 0; p < pairsNow.length; p++) {
    feet.push({
      id: p * 2,
      side: 'right',
      pairIndex: p,
      x: pairsNow[p].right.T.x,
      y: pairsNow[p].right.T.y,
      vx: (pairsNext[p].right.T.x - pairsNow[p].right.T.x) / eps,
    });
    feet.push({
      id: p * 2 + 1,
      side: 'left',
      pairIndex: p,
      x: pairsNow[p].left.T.x,
      y: pairsNow[p].left.T.y,
      vx: (pairsNext[p].left.T.x - pairsNow[p].left.T.x) / eps,
    });
  }

  // Find lowest foot Y (most negative)
  let minFootY = Infinity;
  for (const f of feet) {
    if (f.y < minFootY) minFootY = f.y;
  }

  // Soft-weighted average of stance feet within 1.5 mm of the lowest foot
  // for smooth, realistic ground traction without sudden velocity jerks
  const contactBand = 1.5;
  let weightSum = 0;
  let vxWeighted = 0;
  const stanceFlags = new Array(12).fill(false);

  for (let idx = 0; idx < feet.length; idx++) {
    const gap = feet[idx].y - minFootY;
    if (gap <= contactBand) {
      stanceFlags[idx] = true;
      const w = Math.exp(-(gap * gap) / 0.35);
      vxWeighted += feet[idx].vx * w;
      weightSum += w;
    }
  }

  const avgFootVx = weightSum > 0 ? vxWeighted / weightSum : 0;
  // Body moves opposite to the planted foot's local velocity
  const dxBody = -avgFootVx * dTheta;
  // Body height keeps the lowest rubber foot pad flush on y = 0
  const bodyY = -minFootY + footPadRadius;

  return {
    pairs: pairsNow,
    bodyY,
    dxBody,
    stanceFlags,
    minFootY,
  };
}

/**
 * Sample the classic flat-bottom D-shaped foot-tip trajectory over [0, 2*PI].
 */
export function sampleFootPath(side = 'right', steps = 120) {
  const pts = [];
  const solver = side === 'right' ? solveRightLeg : solveLeftLeg;
  for (let s = 0; s <= steps; s++) {
    const theta = (s / steps) * Math.PI * 2;
    const { T } = solver(theta);
    pts.push({ x: T.x, y: T.y });
  }
  return pts;
}

/**
 * Distance helper between two 2D points.
 */
function dist2D(p1, p2) {
  return Math.hypot(p1.x - p2.x, p1.y - p2.y);
}

/**
 * Mathematical verification over 0°..360° every 1° for both Right and Left legs.
 * Returns { ok, maxError, worstCheck, samplesChecked }.
 */
export function verifyKinematics(tolerance = 1e-5) {
  let maxError = 0;
  let worstCheck = '';
  let samplesChecked = 0;

  const expected = [
    ['O-K (crank m)', 'O', 'K', JANSEN.m],
    ['P-U (B: b)', 'P', 'U', JANSEN.b],
    ['P-W (B: d)', 'P', 'W', JANSEN.d],
    ['U-W (B: e)', 'U', 'W', JANSEN.e],
    ['P-L (C: c)', 'P', 'L', JANSEN.c],
    ['W-V (D: f)', 'W', 'V', JANSEN.f],
    ['L-V (A: g)', 'L', 'V', JANSEN.g],
    ['V-T (A: h)', 'V', 'T', JANSEN.h],
    ['L-T (A: i)', 'L', 'T', JANSEN.i],
    ['K-U (E: j)', 'K', 'U', JANSEN.j],
    ['K-L (F: k)', 'K', 'L', JANSEN.k],
  ];

  for (let deg = 0; deg <= 360; deg++) {
    const theta = (deg * Math.PI) / 180;
    for (const [side, solver] of [
      ['right', solveRightLeg],
      ['left', solveLeftLeg],
    ]) {
      const sol = solver(theta);
      samplesChecked++;

      // Check for NaN / Infinity
      for (const [key, pt] of Object.entries(sol)) {
        if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
          return {
            ok: false,
            maxError: Infinity,
            worstCheck: `NaN at ${deg}° ${side} joint ${key}`,
            samplesChecked,
          };
        }
      }

      // Check all 11 rigid link lengths
      for (const [label, k1, k2, target] of expected) {
        const err = Math.abs(dist2D(sol[k1], sol[k2]) - target);
        if (err > maxError) {
          maxError = err;
          worstCheck = `${label} @ ${deg}° (${side})`;
        }
      }
    }
  }

  return {
    ok: maxError < tolerance,
    maxError,
    worstCheck,
    samplesChecked,
  };
}
