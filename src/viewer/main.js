import * as THREE from 'three';
import * as GaussianSplats3D from '@mkkellogg/gaussian-splats-3d';

let viewer = null;
let containerEl = null;
let frameCount = 0;
let lastFpsTime = performance.now();
let fps = 0;
let fpsCb = null;
let bgMode = 'dark';
let bounds = null;
let cameraStateCb = null;
let grid = null;
let homeCamera = null;

function disposeViewer() {
  if (viewer) {
    try {
      viewer.dispose();
    } catch {
      // ignore
    }
    viewer = null;
  }
  if (containerEl) containerEl.innerHTML = '';
}

export function initViewer(container, opts = {}) {
  containerEl = container;
  bgMode = opts.background || 'dark';
  requestAnimationFrame(function tick() {
    frameCount++;
    const now = performance.now();
    if (now - lastFpsTime >= 1000) {
      fps = Math.round((frameCount * 1000) / (now - lastFpsTime));
      frameCount = 0;
      lastFpsTime = now;
      if (fpsCb) fpsCb(fps);
    }
    requestAnimationFrame(tick);
  });
}

export function setFpsCallback(cb) {
  fpsCb = cb;
}

export function setCameraStateCallback(cb) {
  cameraStateCb = cb;
}

export function getCameraState() {
  if (!viewer || !viewer.camera) return null;
  const c = viewer.camera;
  const target = viewer.controls ? viewer.controls.target : new THREE.Vector3();
  return {
    position: [c.position.x, c.position.y, c.position.z],
    target: [target.x, target.y, target.z],
  };
}

function applyBackground() {
  if (!viewer || !viewer.renderer) return;
  const renderer = viewer.renderer;
  if (bgMode === 'dark') {
    renderer.setClearColor(0x16181c, 1);
    if (containerEl) containerEl.style.background = '#16181c';
  } else if (bgMode === 'light') {
    renderer.setClearColor(0xe9ebee, 1);
    if (containerEl) containerEl.style.background = '#e9ebee';
  } else if (bgMode === 'gradient') {
    renderer.setClearColor(0x000000, 0);
    if (containerEl) {
      containerEl.style.background =
        'radial-gradient(ellipse at 50% 30%, #3a4350 0%, #1a1d22 55%, #0e0f12 100%)';
    }
  } else {
    renderer.setClearColor(0x000000, 0);
    if (containerEl) containerEl.style.background = 'transparent';
  }
}

export function setBackground(mode) {
  bgMode = mode;
  applyBackground();
}

export function fitCamera(b = bounds, coord = 'y-up') {
  if (!viewer || !viewer.camera || !viewer.controls) return;
  const center = b ? b.center : [0, 0, 0];
  const radius = b ? b.radius : 1;
  const fov = (viewer.camera.fov || 45) * (Math.PI / 180);
  const dist = Math.max(radius / Math.tan(fov / 2) * 1.35, 0.05);
  const cy = center[1];
  const up = coord === 'y-down' ? -1 : 1;
  viewer.camera.up.set(0, up, 0);
  viewer.camera.position.set(center[0] + dist * 0.45, cy + up * dist * 0.42, center[2] + dist * 0.85);
  viewer.camera.lookAt(center[0], cy, center[2]);
  viewer.controls.target.set(center[0], cy, center[2]);
  viewer.controls.update();
}

function applyCamera(cam, coord = 'y-up') {
  if (!viewer || !viewer.camera || !viewer.controls || !cam?.position) return false;
  const up = coord === 'y-down' ? -1 : 1;
  const [px, py, pz] = cam.position;
  const target = cam.target || [px, py, pz - 1];
  viewer.camera.up.set(0, up, 0);
  viewer.camera.position.set(px, py, pz);
  viewer.controls.target.set(target[0], target[1], target[2]);
  viewer.camera.lookAt(target[0], target[1], target[2]);
  viewer.controls.update();
  return true;
}

function frameSavedCamera(cam, vb, coord = 'y-up') {
  const center = vb?.center || bounds?.center || [0, 0, 0];
  const radius = vb?.radius || bounds?.radius || 1;
  const dir = new THREE.Vector3(
    (cam.position?.[0] ?? 0) - (cam.target?.[0] ?? 0),
    (cam.position?.[1] ?? 0) - (cam.target?.[1] ?? 0),
    (cam.position?.[2] ?? 0) - (cam.target?.[2] ?? 0)
  );
  if (dir.lengthSq() < 1e-9) dir.set(0.5, 0.5, 1);
  dir.normalize();
  const fov = (viewer.camera.fov || 45) * (Math.PI / 180);
  const dist = Math.max(radius / Math.tan(fov / 2) * 0.62, 0.05);
  return {
    position: [center[0] + dir.x * dist, center[1] + dir.y * dist, center[2] + dir.z * dist],
    target: center,
  };
}

function frameHomeCamera(cam, b = bounds, coord = 'y-up') {
  if (!cam?.position) return null;
  const center = b?.center || [0, 0, 0];
  const radius = b?.radius || 1;
  const target = cam.target || [0, 0, 0];
  const dir = new THREE.Vector3(
    cam.position[0] - target[0],
    cam.position[1] - target[1],
    cam.position[2] - target[2]
  );
  if (dir.lengthSq() < 1e-9) dir.set(0.5, 0.5, 1);
  dir.normalize();
  const fov = ((viewer?.camera?.fov || 45) * Math.PI) / 180;
  const dist = Math.max((radius / Math.tan(fov / 2)) * 0.98, 0.05);
  return {
    position: [center[0] + dir.x * dist, center[1] + dir.y * dist, center[2] + dir.z * dist],
    target: center,
  };
}

export function resetCamera(coord = 'y-up') {
  // Postshot's Home direction restores the low-angle view, framed to the model
  // so it stays readable regardless of the project's units.
  if (homeCamera) {
    const framed = frameHomeCamera(homeCamera, bounds, coord);
    if (framed && applyCamera(framed, coord)) return;
    if (applyCamera(homeCamera, coord)) return;
  }
  fitCamera(bounds, coord);
}

function computeBoundsFromViewer() {
  if (!viewer?.splatMesh || typeof viewer.splatMesh.getSplatCount !== 'function') return null;
  const count = viewer.splatMesh.getSplatCount();
  if (!count) return null;
  const step = Math.max(1, Math.floor(count / 2000));
  const c = new THREE.Vector3();
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < count; i += step) {
    viewer.splatMesh.getSplatCenter(i, c, true);
    if (!Number.isFinite(c.x) || !Number.isFinite(c.y) || !Number.isFinite(c.z)) continue;
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.z < minZ) minZ = c.z;
    if (c.x > maxX) maxX = c.x;
    if (c.y > maxY) maxY = c.y;
    if (c.z > maxZ) maxZ = c.z;
  }
  if (!Number.isFinite(minX)) return null;
  const center = [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2];
  const half = [maxX - minX, maxY - minY, maxZ - minZ];
  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
    size: half,
    center,
    radius: Math.max(0.001, 0.5 * Math.hypot(...half)),
  };
}

export async function loadScene(url, options = {}) {
  disposeViewer();
  let b = options.viewBounds || options.bounds || null;
  bounds = b;
  const center = b ? b.center : [0, 0, 0];
  const radius = b ? b.radius || 1 : 1;
  const fov = 45;
  const dist = Math.max(radius / Math.tan((fov * Math.PI) / 360) * 1.35, 0.05);
  const up = options.coordinate === 'y-down' ? -1 : 1;

  viewer = new GaussianSplats3D.Viewer({
    rootElement: containerEl,
    cameraUp: [0, up, 0],
    initialCameraPosition: [center[0] + dist * 0.45, center[1] + up * dist * 0.42, center[2] + dist * 0.85],
    initialCameraLookAt: [center[0], center[1], center[2]],
    selfDrivenMode: true,
    useBuiltInControls: true,
    renderMode: GaussianSplats3D.RenderMode.OnChange,
    sphericalHarmonicsDegree: 0,
    showLoadingUI: false,
    dynamicScene: false,
    antialiased: true,
    sharedMemoryForWorkers: false,
  });

  const format =
    options.format === 'spz' ? GaussianSplats3D.SceneFormat.Spz
      : options.format === 'ksplat' ? GaussianSplats3D.SceneFormat.KSplat
        : GaussianSplats3D.SceneFormat.Splat;
  await viewer.addSplatScene(url, {
    format,
    showLoadingUI: false,
    progressiveLoad: false,
    splatAlphaRemovalThreshold: 1,
    onProgress: options.onProgress,
  });
  applyBackground();
  viewer.start();
  if (!b) {
    const computed = computeBoundsFromViewer();
    if (computed) bounds = computed;
  }
  homeCamera = options.homeCamera || options.initialCamera || null;
  if (viewer.controls) {
    // Match Postshot's viewport mouse map:
    //   LMB orbit · MMB pan (truck/pedestal) · RMB dolly · wheel dolly
    viewer.controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: THREE.MOUSE.DOLLY,
    };
    // OrbitControls already does yaw/tilt only; pin the up axis so the
    // horizon cannot roll, and keep the camera out of the poles.
    viewer.controls.minPolarAngle = 0.02;
    viewer.controls.maxPolarAngle = Math.PI - 0.02;
    viewer.controls.enableRotate = true;
    viewer.controls.enablePan = true;
    viewer.controls.enableZoom = true;
  }
  // Postshot targets on double-click, not on every click. The library's
  // single-click retarget is removed and replaced with a double-click one.
  const canvas = viewer.renderer?.domElement;
  if (canvas) {
    if (viewer.mouseUpListener) {
      canvas.removeEventListener('pointerup', viewer.mouseUpListener, false);
    }
    canvas.addEventListener('dblclick', (event) => {
      event.preventDefault();
      if (!viewer.splatMesh || typeof viewer.checkForFocalPointChange !== 'function') return;
      viewer.mousePosition.set(event.offsetX, event.offsetY);
      viewer.checkForFocalPointChange();
    });

    // Postshot also pans with LMB+RMB. The pointer is captured by the orbit
    // drag, so the second button is tracked with compat mouse events instead.
    const held = new Set();
    let chord = null;
    const panTemp = { x: 0, y: 0 };
    const endChord = () => {
      held.clear();
      chord = null;
      if (viewer.controls) {
        viewer.controls.enabled = true;
        viewer.controls.clearDampedRotation?.();
        viewer.controls.clearDampedPan?.();
      }
    };
    window.addEventListener('mousedown', (event) => {
      if (event.button !== 0 && event.button !== 2) return;
      if (!canvas.contains(event.target)) { held.clear(); return; }
      held.add(event.button);
      if (held.has(0) && held.has(2) && viewer.controls) {
        viewer.controls.clearDampedRotation?.();
        viewer.controls.clearDampedPan?.();
        viewer.controls.enabled = false;
        chord = panTemp;
        chord.x = event.clientX;
        chord.y = event.clientY;
      }
    }, true);
    window.addEventListener('mousemove', (event) => {
      if (!chord || !viewer.camera || !viewer.controls) return;
      const dx = event.clientX - chord.x;
      const dy = event.clientY - chord.y;
      chord.x = event.clientX;
      chord.y = event.clientY;
      const cam = viewer.camera;
      const target = viewer.controls.target;
      const distance = cam.position.distanceTo(target);
      const perPixel = (2 * distance) / Math.max(1, canvas.clientHeight);
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrix, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(cam.matrix, 1);
      const move = right.multiplyScalar(-dx * perPixel).add(up.multiplyScalar(dy * perPixel));
      cam.position.add(move);
      target.add(move);
      cam.updateMatrixWorld();
    }, true);
    window.addEventListener('mouseup', (event) => {
      if (event.button !== 0 && event.button !== 2) return;
      held.delete(event.button);
      if (chord && !held.has(0) && !held.has(2)) endChord();
    }, true);
    window.addEventListener('blur', () => { held.clear(); if (chord) endChord(); });

  }
  if (viewer.camera) viewer.camera.up.set(0, up, 0);
  if (options.initialCamera && applyCamera(options.initialCamera, options.coordinate)) {
    // use the saved Default Camera (last active view)
  } else {
    const framedHome = homeCamera ? frameHomeCamera(homeCamera, bounds || b, options.coordinate) : null;
    if (!(framedHome && applyCamera(framedHome, options.coordinate))) {
      fitCamera(bounds || b, options.coordinate);
    }
  }
  if (options.cameraState) applyCameraState(options.cameraState);
  return viewer;
}

export function setSceneTransform(quaternion, position) {
  if (!viewer || !viewer.splatMesh) return false;
  const mesh = viewer.splatMesh;
  if (Array.isArray(quaternion) && quaternion.length === 4) mesh.quaternion.set(quaternion[0], quaternion[1], quaternion[2], quaternion[3]);
  if (Array.isArray(position) && position.length === 3) mesh.position.set(position[0], position[1], position[2]);
  mesh.updateMatrixWorld(true);
  return true;
}

export function setSceneScale(scale) {
  if (!viewer || !viewer.splatMesh) return;
  viewer.splatMesh.scale.setScalar(scale);
}

export function setGrid(enabled, b = bounds) {
  const scene = viewer?.threeScene || viewer?.scene;
  if (!viewer || !scene) return;
  if (grid) {
    scene.remove(grid);
    grid.geometry?.dispose?.();
    grid.material?.dispose?.();
    grid = null;
  }
  if (!enabled) return;
  const size = b?.size ? Math.max(b.size[0], b.size[1], b.size[2]) * 2.0 : 10;
  grid = new THREE.GridHelper(Math.max(size, 1), 10, 0x6a7280, 0x363b42);
  grid.position.set(b?.center?.[0] || 0, b?.floorY ?? b?.center?.[1] ?? 0, b?.center?.[2] || 0);
  grid.material.transparent = true;
  grid.material.opacity = 0.42;
  scene.add(grid);
}

export function applyCameraState(state) {
  if (!viewer || !viewer.camera || !viewer.controls || !state) return;
  if (Array.isArray(state.position)) viewer.camera.position.set(...state.position);
  if (Array.isArray(state.target)) viewer.controls.target.set(...state.target);
  viewer.controls.update();
}

export function dispose() {
  disposeViewer();
}

export function getBounds() {
  return bounds;
}

// Exposed for the standalone HTML export, which inlines this bundle.
globalThis.__SplatViewer = {
  initViewer,
  loadScene,
  fitCamera,
  resetCamera,
  setBackground,
  setSceneScale,
  setSceneTransform,
  setGrid,
  applyCameraState,
  setFpsCallback,
  getCameraState,
  dispose,
  getBounds,
};

