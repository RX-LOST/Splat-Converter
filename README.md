# Splat Converter

A portable Windows desktop app for previewing Gaussian splats and converting them between radiance-field formats.

## Download

Prebuilt Windows builds are published on the [Releases](https://github.com/RX-LOST/Splat-Converter/releases) page. Download `SplatConverter-<version>-portable.exe` and run it; no installation is required.

## Open

- **.psht** — Postshot project
- **.ply** — binary little-endian 3DGS PLY
- **.splat** — 32-byte web splat records
- **.spz** / **.ksplat** — previewed directly by the built-in viewer

Drag a file onto the Project page, use **Choose file**, or launch the app with a path argument.

## Preview

- GaussianSplats3D (WebGL2) preview inside the Electron window
- Postshot-style mouse controls:
  - **LMB drag** — orbit (yaw/tilt only, no roll)
  - **MMB drag** or **LMB + RMB** — pan / truck-pedestal
  - **RMB drag** — dolly
  - **Wheel** — zoom
  - **Double-click** — set the orbit target to the clicked point
- Starts at the project's saved Postshot **Default Camera**
- Frame and reset-to-home camera, scene scale, background, grid, splat count and FPS
- Loads every splat by default; `.psht` previews are cached as uncompressed KSplat and other imports as SPZ v2

## Export

| Format | Notes |
| --- | --- |
| **Gaussian PLY** | Binary little-endian 3DGS with scale, rotation, opacity and colour. Keeps the original float SH DC, with optional higher-order SH (`f_rest_45`) and point-cloud mode. Works with Unreal, Unity and Blender splat plugins. |
| **SPZ v2** | Gzip-compressed Niantic splat. Compact and widely compatible. |
| **SPLAT** | 32-byte records, SH0 colour. Widely supported by Unreal/Unity/web splat viewers. |
| **HTML viewer** | Separate `viewer.html` + `scene.splat`, or one self-contained HTML file. Works offline. |

For the most faithful engine import, use **Gaussian PLY** and enable **Higher-order SH** if the plugin supports `f_rest`. Otherwise SPLAT or PLY with SH0 still carry the full geometry, opacity and colour.

Exports decode the `.psht` project at full resolution, independently of the preview splat budget. The default alpha threshold drops only nearly invisible splats; set it to `0` to keep every live splat.

## Windows integration

The packaged app registers itself per-user in the Windows **Open with** menu for `.psht`, `.ply`, `.spz`, `.splat` and `.ksplat` files. Right-click a file and choose **Open with → Splat Converter**. Windows still controls the default app, so use **Choose another app → Always use this app** if you want it as the default.

Registration is repeated on each launch and can be repaired from **Settings → Windows integration → Register**. Opening a file while the app is already running reuses the existing window.

## Settings

- Theme: System / Light / Dark
- Maximum preview splats (`0` loads every splat)
- Default export folder
- Postshot executable path (only used for **Open in Postshot**)
- Data folder for settings and preview cache
- Camera up axis for imported scenes
- Optional grid and camera memory
- Include generated sky splats in exports

## Postshot `.psht` projects

- Loads either the **edited project** (splats you removed in Postshot stay hidden) or the **raw trained model** (all splats included). The choice applies to the preview and every export.
- The preview includes generated sky/background splats; exports include them only when **Include sky splats in exports** is enabled.
- Applies Postshot's scene alignment and per-project crop rotation so the model is oriented the way Postshot displays it. Projects whose orientation is already baked into the splat data are not rotated twice, and the edited and raw models always share the same orientation.
- Starts at the saved **Default Camera**. Home restores the low-angle Home view framed to the model.
- Exports preserve SH0 colour and, for PLY, convert Postshot's higher-order SH coefficients (`f_rest_45`) into the layout PLY expects.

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

Portable builds keep settings, preview cache and the default export folder next to the executable in `Splat Converter Data`. Development builds use `Splat Converter Data` inside the project folder. Both locations are ignored by git.

## License

[MIT](LICENSE)
