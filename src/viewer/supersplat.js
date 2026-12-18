import { createViewer } from '@playcanvas/supersplat-viewer/viewer';
import { defaultSettings } from '@playcanvas/supersplat-viewer/settings';

let viewer = null;
let containerEl = null;
let frameCount = 0;
let lastFpsTime = performance.now();
let fps = 0;
let fpsCb = null;
let bgMode = 'dark';
let bounds = null;
let homeCamera = null;
let cameraStateCb = null;

const BG = {
  dark: [0.086, 0.094, 0.11],
  light: [0.914, 0.925, 0.937],
  gradient: [0.086, 0.094, 0.11],
  transparent: [0.086, 0.094, 0.11],
};

function cameraComponent() {
  if (!viewer?.app) return null;
  const cameras = viewer.app.systems?.camera?.cameras;
  return cameras && cameras.length ? cameras[0] : null;
}

function applyBackground() {
  const cam = cameraComponent();
  if (!cam || !cam.clearColor) return;
  const c = BG[bgMode] || BG.dark;
  cam.clearColor.set(c[0], c[1], c[2], 1);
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
  const cam = cameraComponent();
  if (!cam) return null;
  const p = cam.entity.getPosition();
  const f = cam.entity.forward;
  return {
    position: [p.x, p.y, p.z],
    target: [p.x + f.x * 10, p.y + f.y * 10, p.z + f.z * 10],
  };
}

function destroyViewer() {
  if (viewer) {
    try {
      viewer.destroy();
    } catch {
      // ignore
    }
    viewer = null;
  }
  if (containerEl) containerEl.innerHTML = '';
}

export function dispose() {
  destroyViewer();
}

export function setBackground(mode) {
  bgMode = mode || 'dark';
  applyBackground();
}

export function setSceneScale(scale) {
  if (!viewer?.app) return;
  const entity = viewer.app.root.findByName('gsplat');
  if (entity) entity.setLocalScale(scale, scale, scale);
}

export function setGrid() {
  // PlayCanvas preview does not draw the optional reference grid yet.
}

export function fitCamera() {
  if (viewer?.state?.loaded) viewer.frameScene();
}

export function resetCamera() {
  if (viewer?.state?.loaded) viewer.resetCamera();
}

export function applyCameraState(state) {
  const cam = cameraComponent();
  if (!cam || !state) return;
  if (Array.isArray(state.position)) {
    cam.entity.setPosition(state.position[0], state.position[1], state.position[2]);
  }
  if (Array.isArray(state.target)) {
    cam.entity.lookAt(state.target[0], state.target[1], state.target[2]);
  }
}

export function getBounds() {
  return bounds;
}

function settingsFor(options) {
  const settings = defaultSettings();
  settings.tonemapping = 'aces';
  settings.highPrecisionRendering = true;
  const c = BG[bgMode] || BG.dark;
  settings.background = { color: c.slice() };
  settings.startMode = 'default';
  const cam = options.initialCamera;
  if (cam?.position) {
    settings.cameras = [{
      initial: {
        position: cam.position.slice(0, 3),
        target: (cam.target || [0, 0, 0]).slice(0, 3),
        fov: 75,
      },
    }];
    settings.hasStartPose = true;
  } else {
    const b = options.viewBounds || options.bounds;
    const center = b?.center || [0, 0, 0];
    const r = b?.radius || 1;
    settings.cameras = [{
      initial: {
        position: [center[0] + r * 1.6, center[1] + r * 1.3, center[2] + r * 1.6],
        target: center,
        fov: 75,
      },
    }];
    settings.hasStartPose = true;
  }
  return settings;
}

export async function loadScene(url, options = {}) {
  destroyViewer();
  bounds = options.bounds || null;
  homeCamera = options.initialCamera || null;
  if (!containerEl) throw new Error('Viewer container is missing.');
  containerEl.innerHTML = '';

  const settings = settingsFor(options);
  viewer = await createViewer({
    container: containerEl,
    settings,
    contentUrl: url,
    contentFilename: `scene.${options.format || 'spz'}`,
    renderer: 'webgl',
    ui: false,
    aa: false,
  });

  if (options.onProgress) {
    viewer.events.on('progress:changed', (p) => options.onProgress(p / 100));
  }

  await new Promise((resolve, reject) => {
    if (viewer.state.loaded) {
      resolve();
      return;
    }
    const timer = setTimeout(() => reject(new Error('Timed out loading the splat preview.')), 180000);
    viewer.events.once('loaded:changed', () => {
      clearTimeout(timer);
      resolve();
    });
  });

  // Postshot-style navigation: never enter the fly/walk pointer-lock modes.
  const forceOrbit = () => {
    try {
      if (viewer.state.cameraMode !== 'orbit') viewer.state.cameraMode = 'orbit';
      if (viewer.state.gamingControls) viewer.state.gamingControls = false;
      if (document.pointerLockElement) document.exitPointerLock();
    } catch {
      // ignore before the viewer is ready
    }
  };
  viewer.events.on('cameraMode:changed', forceOrbit);
  viewer.events.on('gamingControls:changed', forceOrbit);
  forceOrbit();
  setTimeout(forceOrbit, 0);

  applyBackground();
  if (!options.initialCamera && viewer.state.loaded) viewer.frameScene();
  if (options.cameraState) applyCameraState(options.cameraState);
  return viewer;
}
