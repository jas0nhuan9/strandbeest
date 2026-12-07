import {
  verifyKinematics,
  computeGroundContact,
  sampleFootPath,
  JANSEN,
} from './src/kinematics.js';

const res = verifyKinematics(1e-5);
console.log('=== Theo Jansen Kinematics Verification (0°–360°, 1° step) ===');
console.log(`Samples checked : ${res.samplesChecked} (361 angles × 2 sides)`);
console.log(`Max length error: ${res.maxError.toExponential(4)} mm`);
console.log(`Worst check     : ${res.worstCheck}`);
console.log(`Status          : ${res.ok ? 'PASS (< 1e-5)' : 'FAIL'}`);

// Check D-shape foot path dimensions and flat bottom
const path = sampleFootPath('right', 360);
let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
for (const p of path) {
  if (p.y < minY) minY = p.y;
  if (p.y > maxY) maxY = p.y;
  if (p.x < minX) minX = p.x;
  if (p.x > maxX) maxX = p.x;
}
console.log(`\nFoot-tip D-path bounds (mm): X=[${minX.toFixed(2)}, ${maxX.toFixed(2)}] (stride=${(maxX - minX).toFixed(2)} mm), Y=[${minY.toFixed(2)}, ${maxY.toFixed(2)}] (lift=${(maxY - minY).toFixed(2)} mm)`);

// Check walking direction & body heave across full 360°
let totalDx = 0;
let minBodyY = Infinity, maxBodyY = -Infinity;
const steps = 360;
const dTheta = (Math.PI * 2) / steps;
for (let s = 0; s < steps; s++) {
  const c = computeGroundContact(s * dTheta, dTheta);
  totalDx += c.dxBody;
  if (c.bodyY < minBodyY) minBodyY = c.bodyY;
  if (c.bodyY > maxBodyY) maxBodyY = c.bodyY;
}
console.log(`Full +2π crank rotation -> body displacement dx = ${totalDx.toFixed(2)} mm`);
console.log(`Body height range: [${minBodyY.toFixed(2)}, ${maxBodyY.toFixed(2)}] mm (heave = ${(maxBodyY - minBodyY).toFixed(2)} mm)`);

if (!res.ok) process.exit(1);
