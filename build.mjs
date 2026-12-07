import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const files = [
  'src/kinematics.js',
  'src/partsFactory.js',
  'src/assembly.js',
  'src/scene.js',
];

function stripLocalImportsAndExports(code, filename) {
  // Remove all import statements (we hoist the 3 Three.js imports to the top)
  let out = code.replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '');
  // Convert `export const/function/class` -> `const/function/class`
  out = out.replace(/^export\s+(?=(const|let|var|function|class)\b)/gm, '');
  return `// ===== ${filename} =====\n${out.trim()}\n`;
}

const header = `import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
`;

const body = files
  .map((f) => stripLocalImportsAndExports(fs.readFileSync(path.join(root, f), 'utf8'), f))
  .join('\n');

const bundledJs = `${header}\n${body}`;

// Write temporary check file to verify syntax
const tmpCheck = path.join(root, '.bundle_check.mjs');
fs.writeFileSync(tmpCheck, bundledJs, 'utf8');

// Inject into index.html
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

// Switch CDN to jsDelivr (fast in Taiwan + reliable CORS on file://)
html = html.replace(
  /https:\/\/unpkg\.com\/three@0\.170\.0\//g,
  'https://cdn.jsdelivr.net/npm/three@0.170.0/'
);

// Replace either external module tag or previous inline bundle
const markerStart = '<!-- STRANDBEEST_BUNDLE_START -->';
const markerEnd = '<!-- STRANDBEEST_BUNDLE_END -->';
const inlineBlock = `${markerStart}\n  <script type="module">\n${bundledJs}\n  </script>\n  ${markerEnd}`;

if (html.includes(markerStart) && html.includes(markerEnd)) {
  const re = new RegExp(`${markerStart}[\\s\\S]*?${markerEnd}`);
  html = html.replace(re, inlineBlock);
} else {
  html = html.replace(
    /<script type="module" src="\.\/src\/scene\.js"><\/script>/,
    inlineBlock
  );
}

fs.writeFileSync(path.join(root, 'index.html'), html, 'utf8');
console.log('Bundled src/*.js into index.html successfully (file:// compatible).');
