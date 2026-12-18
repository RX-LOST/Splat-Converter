# Splat Converter

A portable Windows desktop app for previewing Gaussian splats and converting them between radiance-field formats. It is a normal desktop window, not a browser page or local website.

## Download

Prebuilt portable Windows executables are published on the [Releases](https://github.com/RX-LOST/splat-converter/releases) page. Each release contains a single `SplatConverter-<version>-portable.exe` that runs without installation.

## Open

- **.psht** — Postshot project (direct reader; see below)
- **.ply** — binary little-endian 3DGS PLY
- **.splat** — 32-byte web splat records
- **.spz** / **.ksplat** — previewed directly by the built-in viewer

Drag a file onto the Project page, use **Choose file**, or launch the app with a path argument.

## Preview

- GaussianSplats3D (WebGL2) inside the Electron window
- Postshot-style mouse controls:
  - **LMB drag** — orbit (yaw/tilt only, no roll)
  - **MMB drag** or **LMB + RMB** — pan / truck-pedestal
  - **RMB drag** — dolly
  - **Wheel** — zoom
  - **Double-click** — set the orbit target to the clicked point
- Starts at the project's saved Postshot **Default Camera**
- Frame and reset-to-home camera, scene scale, background, splat count and FPS
- Loads every splat by default; `.psht` previews are cached as uncompressed KSplat and other imports as SPZ v2
- Preview generation runs in a worker thread; SPZ compression is asynchronous, so the window stays responsive

## Export

| Format | Notes |
| --- | --- |
| **Gaussian PLY** | Binary little-endian 3DGS with scale, rotation, opacity and colour. The original float SH DC is preserved. Optional higher-order SH (`f_rest_45`) and point-cloud mode. The standard file for Unreal, Unity and Blender splat plugins. |
| **SPZ v2** | Gzip-compressed Niantic splat. Compact and widely compatible. |
| **SPLAT** | 32-byte records, SH0 colour. Widely supported by Unreal/Unity/web splat viewers. |
| **HTML viewer** | Separate `viewer.html` + `scene.splat`, or one self-contained HTML file. Works offline because the viewer is bundled. |

For the most faithful engine import, use **Gaussian PLY** and enable **Higher-order SH** if the plugin supports `f_rest`. Otherwise SPLAT or PLY with SH0 still carry the full geometry, opacity and colour.

Exports decode the `.psht` project at full resolution, independently of the preview splat budget. The default alpha threshold drops only nearly invisible splats; set it to `0` to keep every live splat. No scale multiplier is applied unless you explicitly change it.

## Windows integration

The packaged app registers itself per-user in the Windows **Open with** menu for `.psht`, `.ply`, `.spz`, `.splat` and `.ksplat` files. Right-click a file and choose **Open with → Splat Converter**. Windows still controls the default app, so use **Choose another app → Always use this app** if you want it as the default.

Registration is repeated on each launch and can be repaired from **Settings → Windows integration → Register**. Opening a file while the app is already running reuses the existing window instead of starting a second copy.

## Settings

- Theme: System / Light / Dark
- Maximum preview splats (`0` loads every splat)
- Default export folder
- Postshot executable path (only used for **Open in Postshot**)
- Data folder for settings and preview cache
- Camera up axis for imported scenes
- Optional grid and camera memory
- Include generated sky splats in exports (the preview always shows the full Postshot scene)

## Postshot `.psht` status

The project is a **Jawset BCF** container. The reader locates the footer field table, follows the nested `splats` structure, and reads the project's native **float32 structure-of-arrays** snapshot:

| Array | Meaning |
| --- | --- |
| `pos.x/y/z` | Splat centres |
| `rotation.x/y/z/w` | Quaternion |
| `scale.x/y/z` | Log radius (decoded with `exp`) |
| `opacity` | Logit (decoded with `sigmoid`) |
| `sph_hrm_deg0.x/y/z` | SH DC colour (`0.5 + 0.28209 * c`) |
| `sph_hrm_degN` | Higher-order SH, 45 float32 values per splat (degree 3) |
| `min_scale` | Negative marks a retired splat |
| `num_sky_splats` | Leading generated background splats |

The first `num_sky_splats` records are the generated sky/background splats. The preview always shows them; exports include them only when **Include sky splats in exports** is enabled.

Postshot stores its per-splat edits in the `min_scale` field: a negative value marks a splat that was deleted/edited out of the project. When you open a `.psht`, the app asks whether to load the **edited project** (those splats hidden) or the **raw trained model** (all splats included). The choice applies to both the preview and every export, and the Project page badge shows which version is loaded.

The Scene transform is stored as Euler angles (`R = Rx · Ry · Rz`), a scale, a translation and an invert flag. Postshot also stores a small per-project crop/ROI rotation (`crop_transform`), which the reader composes with the scene alignment (`R_main · R_crop`). Some projects already have the main alignment baked into their splat arrays; for those the main transform is skipped and only the fine crop rotation is applied, so the model is never rotated twice. Edited and raw loads always share the same orientation.

The raw splat arrays are authored 180° about X from Postshot's editor/camera frame. The reader applies that frame conversion and centres the model on the middle of its dense region, giving the Y-up frame used for the preview and every export.

The saved **Default Camera** node is read from the project and its `target_camera` pose (position and target) is used as the initial preview camera. The Home/reset button restores the project's low-angle Home direction framed to the model. Orbiting is yaw/tilt only.

The footer field table uses a per-file tag word between each field id and name length, so the reader validates candidate root records instead of matching a fixed constant. This allows projects with no sky model, older layouts and larger camera tables to load.

PLY export can include the original SH DC and the higher-order `f_rest_45` block. Postshot stores it coefficient-major; PLY expects channel-major, and the exporter converts it. SPZ and SPLAT carry SH0 colour.

The app does **not** use the Postshot CLI and does not require a paid Postshot subscription.

## Build

```bat
npm install
npm start
npm run dist
```

`npm run dist` produces `dist/SplatConverter-0.1.0-portable.exe`. `npm run pack` produces an unpacked folder in `dist/win-unpacked`.

The renderer is bundled into `src/vendor/viewer-splat.bundle.js` with esbuild. Rebuild it after editing `src/viewer/main.js`:

```bat
npm run build:viewer
```

`src/vendor/supersplat-viewer.css` is a copy of `node_modules/@playcanvas/supersplat-viewer/dist/viewer.css` from the pinned dependency version.

Pushing a `v*` tag (for example `v0.1.0`) runs the `Release` GitHub Actions workflow, which builds the portable executable and attaches it to a GitHub Release. Pushing to `main` or opening a pull request runs the `CI` workflow.

## Data

Portable builds keep settings, preview cache and the default export folder next to the executable in `Splat Converter Data`. Development builds use `Splat Converter Data` inside the project folder, so nothing is written outside the app directory. Both locations are ignored by git.

## License

[MIT](LICENSE)
