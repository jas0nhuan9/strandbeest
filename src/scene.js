import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { StrandbeestAssembly, ASSEMBLY_STEPS } from './assembly.js';
import { GEARS, verifyKinematics } from './kinematics.js';

/**
 * Procedural sandy-wood / architectural concrete workbench texture (zero external images).
 */
function createGroundTexture() {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Warm sand-stone / light timber base (echoes refs/sample.jpg & sample2.jpg)
  ctx.fillStyle = '#d7c4a9';
  ctx.fillRect(0, 0, w, h);

  // Fine natural grain streaks
  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 4200; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const len = 8 + rand() * 44;
    const alpha = 0.04 + rand() * 0.07;
    ctx.fillStyle = rand() > 0.5
      ? `rgba(115, 86, 56, ${alpha})`
      : `rgba(255, 248, 236, ${alpha})`;
    ctx.fillRect(x, y, len, 1 + rand() * 1.5);
  }

  // Subtle calibrated reference lines every 64px so ground traction & zero-slip walking is unmistakable
  ctx.strokeStyle = 'rgba(90, 72, 52, 0.14)';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.anisotropy = 8;
  return tex;
}

/**
 * Procedural daylight coastal sky dome (matches refs/sample.jpg clear blue sky).
 */
function createSkyDome() {
  const geo = new THREE.SphereGeometry(260, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color('#5a9bd4') },
      midColor: { value: new THREE.Color('#a4c8e8') },
      horizonColor: { value: new THREE.Color('#e8eef4') },
      groundColor: { value: new THREE.Color('#cbb89e') },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 groundColor;
      varying vec3 vWorldPos;
      void main() {
        float h = normalize(vWorldPos).y;
        vec3 col;
        if (h >= 0.0) {
          float t1 = smoothstep(0.0, 0.22, h);
          float t2 = smoothstep(0.18, 0.85, h);
          col = mix(horizonColor, midColor, t1);
          col = mix(col, topColor, t2);
        } else {
          col = mix(horizonColor, groundColor, smoothstep(0.0, -0.25, h));
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}

/**
 * Subtle translucent wind streamlines blowing into the wind turbine (+Z -> -Z).
 */
class WindStreamlines {
  constructor(count = 42) {
    this.group = new THREE.Group();
    this.streaks = [];
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    const geo = new THREE.CylinderGeometry(0.035, 0.035, 4.2, 5);
    geo.rotateX(Math.PI / 2);

    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(geo, mat.clone());
      const x = (Math.random() - 0.5) * 20;
      const y = 1.5 + Math.random() * 19;
      const z = -12 + Math.random() * 44;
      mesh.position.set(x, y, z);
      this.group.add(mesh);
      this.streaks.push({
        mesh,
        speedFactor: 0.75 + Math.random() * 0.55,
        baseX: x,
      });
    }
  }

  update(dt, windSpeed, active, bodyX) {
    this.group.visible = active && windSpeed > 0.05;
    if (!this.group.visible) return;

    this.group.position.x = bodyX;
    const flowVel = 14.0 * windSpeed;

    for (const s of this.streaks) {
      // Wind blows from +Z toward -Z into the front of the wind turbine
      s.mesh.position.z -= flowVel * s.speedFactor * dt;
      if (s.mesh.position.z < -14) {
        s.mesh.position.z = 30 + Math.random() * 6;
        s.mesh.position.y = 1.5 + Math.random() * 19;
      }
      // Smooth fade at entry and exit
      const fadeIn = THREE.MathUtils.smoothstep(32 - s.mesh.position.z, 0, 6);
      const fadeOut = THREE.MathUtils.smoothstep(s.mesh.position.z + 14, 0, 6);
      s.mesh.material.opacity = 0.28 * Math.min(1, windSpeed) * fadeIn * fadeOut;
    }
  }
}

// ============================================================================
// Main Application Bootstrap
// ============================================================================
const container = document.getElementById('viewport');
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2('#dde6f0', 0.0042);

// Soft studio/daylight reflections for ABS/POM plastic & frosted PET
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.42;

scene.add(createSkyDome());

// Camera — hero 3/4 view matching refs/sample.jpg (turbine at front-right, walking left)
const camera = new THREE.PerspectiveCamera(
  38,
  window.innerWidth / window.innerHeight,
  0.2,
  400
);
camera.position.set(22.5, 13.5, 25.0);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minPolarAngle = 0;
controls.maxPolarAngle = Math.PI; // unrestricted vertical orbit (can inspect from underneath)
controls.minDistance = 8;
controls.maxDistance = 85;
controls.target.set(0, 8.8, 1.5);
controls.update();

// Lighting — warm sunlit key light + cool sky fill + subtle rim
const hemiLight = new THREE.HemisphereLight('#d6eaff', '#b89f7c', 0.85);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight('#fff6e5', 2.05);
sunLight.position.set(26, 42, 28);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 5;
sunLight.shadow.camera.far = 110;
const dShadow = 26;
sunLight.shadow.camera.left = -dShadow;
sunLight.shadow.camera.right = dShadow;
sunLight.shadow.camera.top = dShadow;
sunLight.shadow.camera.bottom = -dShadow;
sunLight.shadow.bias = -0.0004;
sunLight.shadow.normalBias = 0.025;
scene.add(sunLight);
scene.add(sunLight.target);

const rimLight = new THREE.DirectionalLight('#b9dcff', 0.65);
rimLight.position.set(-22, 16, -24);
scene.add(rimLight);

// Ground Plane (infinite-scroll tiled workbench/sand surface)
const groundTex = createGroundTexture();
const groundSize = 260;
const groundTileSize = groundSize / 16; // matches repeat 16
const groundMat = new THREE.MeshStandardMaterial({
  map: groundTex,
  roughness: 0.86,
  metalness: 0.0,
});
const groundMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(groundSize, groundSize),
  groundMat
);
groundMesh.rotation.x = -Math.PI / 2;
groundMesh.receiveShadow = true;
scene.add(groundMesh);

// Build Strandbeest Assembly
const beest = new StrandbeestAssembly();
scene.add(beest.root);

// Wind Streamlines
const windLines = new WindStreamlines(42);
scene.add(windLines.group);

// Run startup math verification and display status in HUD
const mathCheck = verifyKinematics(1e-5);
console.log('[Kinematics Self-Check]', mathCheck);
const verifyBadge = document.getElementById('verify-badge');
if (verifyBadge) {
  verifyBadge.textContent = mathCheck.ok
    ? `剛體檢驗 PASS (最大誤差 ${mathCheck.maxError.toExponential(1)} mm)`
    : `檢驗異常: ${mathCheck.worstCheck}`;
  verifyBadge.classList.toggle('pass', mathCheck.ok);
}

// ============================================================================
// Raycaster Part Inspector (Click any part to inspect its PDF code & material)
// ============================================================================
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pointerDownPos = { x: 0, y: 0 };
let selectedMeshes = [];

function clearHighlight() {
  for (const m of selectedMeshes) {
    if (m.userData.origMaterial) m.material = m.userData.origMaterial;
  }
  selectedMeshes = [];
}

function showInspectorCard(meta) {
  const card = document.getElementById('part-inspector');
  if (!meta) {
    card.classList.add('hidden');
    return;
  }
  document.getElementById('pi-code').textContent = meta.partCode;
  document.getElementById('pi-name').textContent = meta.partName;
  document.getElementById('pi-mat').textContent = meta.materialInfo;
  document.getElementById('pi-step').textContent = `說明書 Step ${meta.assemblyStep}`;
  card.classList.remove('hidden');
}

renderer.domElement.addEventListener('pointerdown', (e) => {
  pointerDownPos = { x: e.clientX, y: e.clientY };
});

renderer.domElement.addEventListener('pointerup', (e) => {
  const moveDist = Math.hypot(
    e.clientX - pointerDownPos.x,
    e.clientY - pointerDownPos.y
  );
  if (moveDist > 5) return; // was an orbit drag, not a click

  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(beest.body.children, true);
  const hit = hits.find((h) => h.object.visible && h.object.userData?.partCode);

  clearHighlight();
  if (!hit) {
    showInspectorCard(null);
    return;
  }

  // Highlight the clicked part's immediate part group
  let group = hit.object;
  while (group.parent && group.parent.userData?.partCode === hit.object.userData.partCode) {
    group = group.parent;
  }
  group.traverse((child) => {
    if (child.isMesh && child.userData.partCode === hit.object.userData.partCode) {
      child.material = beest.mats.highlight;
      selectedMeshes.push(child);
    }
  });
  showInspectorCard(hit.object.userData);
});

// ============================================================================
// UI State & Event Bindings
// ============================================================================
const state = {
  powerMode: 'wind',      // 'wind' | 'manual'
  windOn: true,
  windSpeed: 1.0,         // 0.0 .. 2.5
  manualPlaying: true,
  manualSpeed: 1.0,       // -2.0 .. +2.0 (crank rev/s * factor)
  followCam: true,
  currentOmega: 0,        // smoothed crankshaft angular velocity (rad/s)
};

// Expose debug handle for automated inspection/verification
window.__strandbeest = { beest, state, camera, controls, scene };

const elModeWind = document.getElementById('btn-mode-wind');
const elModeManual = document.getElementById('btn-mode-manual');
const elWindControls = document.getElementById('wind-controls');
const elManualControls = document.getElementById('manual-controls');
const elWindToggle = document.getElementById('btn-wind-toggle');
const elWindSpeed = document.getElementById('slider-wind-speed');
const elWindSpeedVal = document.getElementById('val-wind-speed');
const elManualSpeed = document.getElementById('slider-manual-speed');
const elManualSpeedVal = document.getElementById('val-manual-speed');
const elManualPlay = document.getElementById('btn-manual-play');
const elStepSlider = document.getElementById('slider-step');
const elStepTitle = document.getElementById('step-title');
const elStepDesc = document.getElementById('step-desc');
const elExplodeSlider = document.getElementById('slider-explode');
const elExplodeVal = document.getElementById('val-explode');
const elBtnExplode = document.getElementById('btn-explode-toggle');
const elChkFootPath = document.getElementById('chk-footpath');
const elChkWireframe = document.getElementById('chk-wireframe');
const elChkXRay = document.getElementById('chk-xray');
const elChkFollow = document.getElementById('chk-follow');
const elBtnReset = document.getElementById('btn-reset');
const elBtnCollapse = document.getElementById('btn-collapse');
const elPanelBody = document.getElementById('panel-body');

function updateStepInfo(step) {
  const info = ASSEMBLY_STEPS.find((s) => s.step === step) || ASSEMBLY_STEPS[10];
  elStepTitle.textContent = info.title;
  elStepDesc.textContent = info.desc;
}
updateStepInfo(11);

function setPowerModeUI(mode) {
  state.powerMode = mode;
  beest.setPowerMode(mode);
  elModeWind.classList.toggle('active', mode === 'wind');
  elModeManual.classList.toggle('active', mode === 'manual');
  elWindControls.classList.toggle('hidden', mode !== 'wind');
  elManualControls.classList.toggle('hidden', mode !== 'manual');
}

elModeWind.addEventListener('click', () => setPowerModeUI('wind'));
elModeManual.addEventListener('click', () => setPowerModeUI('manual'));

elWindToggle.addEventListener('click', () => {
  state.windOn = !state.windOn;
  elWindToggle.textContent = state.windOn ? '🌬️ 吹風中 (點擊暫停)' : '⏸️ 風力已關閉 (點擊啟動)';
  elWindToggle.classList.toggle('active', state.windOn);
});

elWindSpeed.addEventListener('input', (e) => {
  state.windSpeed = parseFloat(e.target.value);
  elWindSpeedVal.textContent = `${state.windSpeed.toFixed(1)}×`;
});

elManualSpeed.addEventListener('input', (e) => {
  state.manualSpeed = parseFloat(e.target.value);
  const dirLabel = state.manualSpeed > 0.05 ? '正轉 (左行)' : state.manualSpeed < -0.05 ? '反轉 (右行)' : '停止';
  elManualSpeedVal.textContent = `${state.manualSpeed.toFixed(1)}× · ${dirLabel}`;
});

elManualPlay.addEventListener('click', () => {
  state.manualPlaying = !state.manualPlaying;
  elManualPlay.textContent = state.manualPlaying ? '🖐️ 手搖中 (點擊暫停)' : '⏸️ 已暫停 (點擊繼續)';
  elManualPlay.classList.toggle('active', state.manualPlaying);
});

elStepSlider.addEventListener('input', (e) => {
  const step = parseInt(e.target.value, 10);
  beest.setAssemblyStep(step);
  updateStepInfo(step);
});

elExplodeSlider.addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  beest.setExplode(v);
  elExplodeVal.textContent = `${Math.round(v * 100)}%`;
  elBtnExplode.classList.toggle('active', v > 0.05);
});

elBtnExplode.addEventListener('click', () => {
  const target = beest.explodeAmount > 0.5 ? 0 : 1;
  elExplodeSlider.value = String(target);
  elExplodeVal.textContent = `${Math.round(target * 100)}%`;
  beest.setExplode(target);
  elBtnExplode.classList.toggle('active', target > 0.5);
});

elChkFootPath.addEventListener('change', (e) => {
  beest.showFootPath = e.target.checked;
  beest.footPathGroup.visible = e.target.checked;
});

elChkWireframe.addEventListener('change', (e) => {
  beest.showWireframe = e.target.checked;
  beest.wireframeGroup.visible = e.target.checked;
});

elChkXRay.addEventListener('change', (e) => {
  beest.setXRay(e.target.checked);
});

elChkFollow.addEventListener('change', (e) => {
  state.followCam = e.target.checked;
});

elBtnReset.addEventListener('click', () => {
  beest.worldX = 0;
  beest.theta = 0;
  beest.setAssemblyStep(11);
  beest.setExplode(0);
  elStepSlider.value = '11';
  elExplodeSlider.value = '0';
  elExplodeVal.textContent = '0%';
  elBtnExplode.classList.remove('active');
  updateStepInfo(11);
  camera.position.set(22.5, 13.5, 25.0);
  controls.target.set(0, 8.8, 1.5);
  controls.update();
});

elBtnCollapse.addEventListener('click', () => {
  const collapsed = elPanelBody.classList.toggle('hidden');
  elBtnCollapse.textContent = collapsed ? '展開' : '收合';
});

document.getElementById('pi-close').addEventListener('click', () => {
  clearHighlight();
  showInspectorCard(null);
});

// Telemetry DOM refs
const telTheta = document.getElementById('tel-theta');
const telTurbine = document.getElementById('tel-turbine');
const telDist = document.getElementById('tel-dist');

// ============================================================================
// Animation Loop
// ============================================================================
const clock = new THREE.Clock();
let prevWorldX = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);

  // Determine target crankshaft angular velocity (rad/s)
  let targetOmega = 0;
  const canWalk = beest.assemblyStep >= 6 && beest.explodeAmount < 0.05;
  if (state.powerMode === 'wind') {
    if (state.windOn && beest.assemblyStep === 11) {
      // Positive omega -> CCW from +Z -> walks LEFT (-X) per 1835_beest.pdf!
      targetOmega = 2.4 * state.windSpeed;
    }
  } else {
    if (state.manualPlaying && beest.assemblyStep >= 6) {
      targetOmega = 2.6 * state.manualSpeed;
    }
  }

  // Smooth inertial spin-up / coast-down
  const inertia = state.powerMode === 'wind' ? 3.2 : 8.5;
  state.currentOmega += (targetOmega - state.currentOmega) * Math.min(1, dt * inertia);

  const dTheta = state.currentOmega * dt;
  beest.update(dTheta, canWalk);

  // Keep camera & shadow frustum smoothly following the walking Strandbeest
  const dxStep = beest.worldX - prevWorldX;
  prevWorldX = beest.worldX;

  if (state.followCam && Math.abs(dxStep) > 1e-6) {
    camera.position.x += dxStep;
    controls.target.x += dxStep;
  }

  // Keep shadow camera & infinite ground snapped cleanly around the Strandbeest
  sunLight.position.x = beest.worldX + 26;
  sunLight.target.position.x = beest.worldX;
  sunLight.target.updateMatrixWorld();

  // Snap ground mesh in exact multiples of groundTileSize so texture never jumps or slides!
  groundMesh.position.x =
    Math.round(beest.worldX / groundTileSize) * groundTileSize;

  // Wind streamlines
  windLines.update(
    dt,
    state.windSpeed,
    state.powerMode === 'wind' && state.windOn && beest.assemblyStep === 11,
    beest.worldX
  );

  // Telemetry readout
  const deg = (((beest.theta * 180) / Math.PI) % 360 + 360) % 360;
  const crankRpm = (state.currentOmega * 60) / (Math.PI * 2);
  const turbineRpm =
    state.powerMode === 'wind' ? Math.abs(crankRpm * GEARS.totalRatio) : 0;
  telTheta.textContent = `${deg.toFixed(0)}°`;
  telTurbine.textContent =
    state.powerMode === 'wind'
      ? `${turbineRpm.toFixed(0)} RPM`
      : `${crankRpm.toFixed(0)} RPM (手搖)`;
  telDist.textContent = `${(-beest.worldX * 10).toFixed(0)} mm`;

  controls.update();
  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

animate();
