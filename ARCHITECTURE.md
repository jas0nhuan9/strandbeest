# 系統架構文件（ARCHITECTURE）

本文件說明 **Theo Jansen Mini Strandbeest** 純代碼 3D 模擬系統的模組分層、核心數學與幾何架構、每幀資料流（Data Flow）以及建置打包機制。

---

## 1. 系統整體架構

本專案採**四層單向依賴（Layered Unidirectional Architecture）**設計，將「純數學運動學」、「程序化 3D 零件建模」、「整機組裝與狀態控制」及「WebGL 渲染與互動介面」完全解耦：

```mermaid
graph TD
  K["src/kinematics.js<br/>純數學連桿求解與接地物理（無 Three.js 依賴）"]
  P["src/partsFactory.js<br/>程序化 3D 幾何與 PBR 材質工廠"]
  A["src/assembly.js<br/>整機分層組裝、步驟/爆炸狀態與除錯圖層"]
  S["src/scene.js<br/>Three.js 渲染、光照、風場粒子、Raycaster 與 UI"]
  V["verify_kinematics.mjs<br/>Node.js 離線數學驗證腳本"]
  B["build.mjs<br/>單頁內嵌打包器"]
  H["index.html<br/>雙擊可用單頁應用（file:// & http://）"]

  K --> P
  K --> A
  P --> A
  K --> S
  A --> S
  K --> V
  K -.-> B
  P -.-> B
  A -.-> B
  S -.-> B
  B --> H
```

- **無框架相依的運動學核心**：`src/kinematics.js` 不引入任何瀏覽器 API 或 Three.js 物件，因此可直接由 Node.js 的 `verify_kinematics.mjs` 執行離線單元驗證，同時供瀏覽器端即時呼叫。
- **雙模式執行相容**：開發期維護四支乾淨 ES Module（`src/*.js`）；執行 `build.mjs` 後會自動剝離模組間相對 `import/export`，將程式碼依拓撲順序內嵌至 `index.html`，避開 Chrome `file://` 協議下的本地 ES Module CORS 限制。

---

## 2. 模組職責與關鍵介面

### 2.1 `src/kinematics.js` — 運動學與步態物理核心
負責將單一輸入角度 `theta`（主曲軸旋轉角，單位弧度）解析為全部 12 隻腳的精確 2D 座標與機身地面位移。

- **核心常數**
  - `SCALE = 0.1`：模型於內部統一以毫米（mm）空間建構，掛載於場景根節點時整體縮放 `0.1`（`1 world unit = 10 mm`）。
  - `JANSEN`：泰奧·揚森 11 Holy Numbers（`a=38.0, b=41.5, c=39.3, d=40.1, e=55.8, f=39.4, g=36.7, h=65.7, i=49.0, j=50.0, k=61.9, l=7.8, m=15.0`）。
  - `GEARS`：兩段齒輪齒數與減速比（風車小齒輪 `12T` ↔ 大齒輪外圈 `54T`；大齒輪內圈 `12T` ↔ 小齒輪 `36T`，總減速比 `stage1Ratio(4.5) × stage2Ratio(3.0) = 13.5`）。
  - `LEG_PAIR_PHASES_DEG = [0, 120, 240, 180, 300, 60]`：前後兩段三相位曲軸以 `180°` 錯相串接，使 6 對腳均勻分布於 `60°` 六相位。
- **主要函式**
  - `circleIntersection(x1, y1, r1, x2, y2, r2, sign)`：精確解析兩圓交點，以 `sign`（`+1` / `-1`）鎖定幾何分支方向，避免翻折。
  - `solveRightLegFromPin(kx, ky)` / `solveRightLeg(theta)` / `solveLeftLeg(theta)`：依序求解 `U → W → L → V → T`；左腳透過 `kx → -kx` 鏡像對稱求解後再反轉 X 座標，確保左右腳共用同一支曲柄銷 `K(theta)` 且剛體長度誤差維持在機器精度（`~2.84e-14 mm`）。
  - `computeGroundContact(theta, dTheta, footPadRadius)`：以數值微分 `eps = 1e-4` 計算全部 12 隻腳尖的水平速度 `vx`，對距離最低點 `1.5 mm` 內的支撐相（Stance phase）腳掌採高斯權重加權平均，回傳機身高度 `bodyY = -minFootY + footPadRadius` 與零滑步位移 `dxBody = -avgFootVx * dTheta`。
  - `sampleFootPath(side, steps)` / `verifyKinematics(tolerance)`：分別提供 D 型軌跡取樣與 `0°~360°` 剛體誤差自我驗證。

### 2.2 `src/partsFactory.js` — 程序化 3D 幾何與材質工廠
負責以純數學形狀（`THREE.Shape`、`ExtrudeGeometry`、`CylinderGeometry`、`TubeGeometry`、`CanvasTexture`）建構所有官方零件。

- **尺寸與 Z 軸分層常數 `DIMS`**
  - 骨架間距 `BAY_PITCH = 22.0 mm`、中央聯軸間距 `CENTER_GAP = 22.0 mm`；齒輪中心高度 `Y_COG = 24.0 mm`（`18.0 + 6.0`）、骨架頂點與風車軸高度 `Y_TOP = 52.05 mm`（`24.0 + 22.95 + 5.10`），確保兩段漸開線齒輪節圓精確相切。
  - 曲柄銷四層 Z 軸平面：`Z_LAYER_E_RIGHT (-2.7)` → `Z_LAYER_F_LEFT (-0.9)` → `Z_LAYER_F_RIGHT (+0.9)` → `Z_LAYER_E_LEFT (+2.7)`；連桿 `(A)/(B)/(C)/(D)` 各自配置於不重疊平行平面，並避開位於 `±6.2 mm` 的曲軸臂板。
- **材質庫 `createMaterialLibrary()`**：使用程序化亂數 Canvas 微粒紋理搭配 `MeshPhysicalMaterial`／`MeshStandardMaterial`，區分 ABS 米白、POM 米白、暗銀鐵軸、矽膠腳墊、半透明矽膠管、霧面透明 PET 扇葉、橡皮筋與點擊高亮材質。
- **零件標記 `tagPart(...)`**：在每個零件的 `userData` 寫入 `partCode`、`partName`、`materialInfo`、`assemblyStep` 與 `origMaterial`，供點擊檢視與高亮還原使用。
- **幾何建構函式**：涵蓋 `createLowerTriangleA`（含獨立 `Rubber foot` 子節點，避免負縮放導致法線反轉）、`createUpperTriangleB`、`createConnectingRodC`、`createConnectingRodD`、`createSingleActionRodE`（含彈性減壓槽與 C 型卡扣顎口）、`createSingleActionRodF`（弧形彎梁避開曲軸中心）、`createFrameG`、`createCrankshaft`、`createMetalShaft`、`createStopper`、`createRubberBand`、`createCogwheelShaft`、`createCogwheelLarge`（54T/12T 複合齒輪）、`createCogwheelSmall`（36T）、`createWindTurbine`（5 葉 `26°` 傾角 PET 扇葉 + 12T 背面小齒輪）、`createTubeSmall` 與 `createManualDriveKit`。

### 2.3 `src/assembly.js` — 階層組裝與即時更新控制器
封裝 `StrandbeestAssembly` 類別與 `ASSEMBLY_STEPS`（Step 1–11 說明表）。

- **空間佈局**
  - 8 片骨架沿 Z 軸分布於 `frameZs = [-77, -55, -33, -11, +11, +33, +55, +77] mm`。
  - 6 組腳對分別位於 6 個 leg bay（`bayZs = [-66, -44, -22, +22, +44, +66] mm`），中央 `z = 0` 為前後半身曲軸聯軸與橡皮筋交叉空隙。
  - 前端（`+Z`）依序裝載 `Cogwheel (small)`（`z = +90.0`）、`Cogwheel (large)`（`z = +91.6`，內 12T 與小齒輪共面、外 54T 與風車 12T 共面）及 `Wind turbine`（`z = +99.7`）；後端（`-Z`）掛載可切換的 `ManualDriveKit`。
- **狀態與即時更新 `update(dTheta, moveBody)`**
  - 呼叫 `computeGroundContact` 取得全部關節座標、接地高度 `bodyY` 與位移 `dxBody`。
  - 同步更新兩段曲軸（`theta` 與 `theta + π`）、小齒輪（`theta`）、大齒輪（`-3 * theta + π/12`）、風車（`+13.5 * theta + π/12`）與手搖軸。
  - 逐一設定 12 隻腳共 72 件連桿的剛體位置與 `rotation.z`，並套用 `assemblyStep` 可見度與 `explodeAmount`（`0..1`）爆炸偏移。
  - 動態更新除錯圖層：D 型足跡線條、支撐相接地綠環，以及 `LineSegments` + `InstancedMesh`（84 顆關節球）線框骨幹。

### 2.4 `src/scene.js` — 渲染管線、環境與互動控制
負責整合瀏覽器端渲染與使用者操作。

- **場景與光照**：`WebGLRenderer`（ACES Filmic 色調映射、`PCFSoftShadowMap` 2048×2048 陰影）、`RoomEnvironment` 環境反射、自訂 GLSL Shader 海岸天穹、`HemisphereLight` + 跟隨式 `DirectionalLight` 太陽主光 + 輪廓補光。
- **無限木紋沙地**：以程序化 512×512 Canvas 生成帶格線木紋地面，`groundMesh.position.x` 依單格寬度 `groundTileSize` 整數倍對齊移動，使仿生獸可無限行進且地面紋理絕不滑動跳變。
- **風場粒子 `WindStreamlines`**：42 條半透明氣流線段沿 `+Z → -Z` 流向風車，速度與透明度隨風速滑桿與風力開關即時變化。
- **互動控制**：`OrbitControls`（`minPolarAngle = 0`、`maxPolarAngle = Math.PI` 無仰角限制）、`Raycaster` 點擊零件辨識（以移動距離 `<= 5px` 區分點擊與拖曳）、控制面板事件綁定與底部遙測條更新。

---

## 3. 每幀資料流程（Per-Frame Data Flow）

每一幀在 `requestAnimationFrame(animate)` 中的資料流如下：

```mermaid
sequenceDiagram
  participant UI as "UI 控制面板 / 滑鼠事件"
  participant Loop as "scene.js animate()"
  participant Kin as "kinematics.js"
  participant Asm as "assembly.js StrandbeestAssembly"
  participant Ren as "Three.js WebGLRenderer"

  UI->>Loop: "更新 state（動力模式、風速/手搖速、步驟、爆炸率、除錯開關）"
  Loop->>Loop: "依慣性阻尼平滑計算 currentOmega 與 dTheta = currentOmega * dt"
  Loop->>Asm: "beest.update(dTheta, canWalk)"
  Asm->>Kin: "computeGroundContact(theta, dTheta, FOOT_PAD_EXT)"
  Kin->>Kin: "solveAllLegs(theta) 計算 12 隻腳兩圓交點與支撐相速度"
  Kin-->>Asm: "回傳 pairs(12 腳座標)、bodyY、dxBody、stanceFlags"
  Asm->>Asm: "更新 body.position(x, y)、曲軸/齒輪/風車轉角、72 件連桿姿態、線框與接地環"
  Asm-->>Loop: "回傳 contact 狀態"
  Loop->>Loop: "同步鏡頭跟隨、陰影視錐、無限地面格點對齊、風場粒子與 HUD 遙測文字"
  Loop->>Ren: "renderer.render(scene, camera)"
```

---

## 4. 建置與驗證流程

- **單頁打包（`build.mjs`）**：依 `[kinematics.js, partsFactory.js, assembly.js, scene.js]` 順序讀取原始碼，移除模組內部相對 `import` 與頂層 `export` 關鍵字，保留頂部三條 Three.js CDN `import` 並替換 `index.html` 中 `<!-- STRANDBEEST_BUNDLE_START -->` 至 `<!-- STRANDBEEST_BUNDLE_END -->` 區塊，使產出同時相容 `file://` 與 `http://`。
- **自動化數學驗證（`verify_kinematics.mjs`）**：對 `0° ~ 360°` 每 `1°` 之左右腳共 `722` 組狀態檢驗所有 11 段剛體邊長（`O-K, P-U, P-W, U-W, P-L, W-V, L-V, V-T, L-T, K-U, K-L`），斷言無 `NaN` 且最大誤差 `< 1e-5 mm`，同時輸出 D 型軌跡跨距、抬腳高度、單圈前進距離與重心起伏量。
