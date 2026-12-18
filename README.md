# Splat Converter

A portable Windows app for previewing Gaussian splats and converting Postshot projects and splat files to other formats.

## Download

Prebuilt Windows builds are published on the [Releases](https://github.com/RX-LOST/Splat-Converter/releases) page. Download `SplatConverter-<version>-portable.exe` and run it; no installation is required.

## Supported files

- **.psht** — Postshot project
- **.ply** — binary little-endian 3DGS PLY
- **.splat** — 32-byte web splat records
- **.spz** / **.ksplat** — previewed directly

Open a file by dragging it onto the Project page, clicking **Choose file**, or launching the app with a file path.

## Preview

- Postshot-style mouse controls:
  - **LMB drag** — orbit (yaw and tilt only, no roll)
  - **MMB drag** or **LMB + RMB** — pan
  - **RMB drag** — dolly
  - **Wheel** — zoom
  - **Double-click** — move the orbit target to the clicked point
- Starts at the project's saved Postshot **Default Camera**
- Home/reset restores the low-angle Home view, framed to the model
- Frame-fit button, scene scale slider, background selector, grid toggle, splat count and FPS
- Loads every splat by default

## Export

| Format | Notes |
| --- | --- |
| **Gaussian PLY** | Binary little-endian 3DGS with scale, rotation, opacity and colour. Keeps the original float SH colour, with optional higher-order SH (`f_rest_45`) and point-cloud mode. Works with Unreal, Unity and Blender splat plugins. |
| **SPZ v2** | Gzip-compressed Niantic splat. Compact and widely compatible. |
| **SPLAT** | 32-byte records, SH0 colour. Widely supported by Unreal, Unity and web splat viewers. |
| **HTML viewer** | Separate `viewer.html` + `scene.splat`, or one self-contained HTML file. Works offline. |

For the most faithful engine import, use **Gaussian PLY** and enable **Higher-order SH** if the plugin supports `f_rest`. Otherwise SPLAT or PLY with SH0 still carry the full geometry, opacity and colour.

Exports decode the `.psht` project at full resolution, independently of the preview limit. The default alpha threshold drops only nearly invisible splats; set it to `0` to keep every live splat.

## Postshot `.psht` projects

- When you open a `.psht` project, the app asks whether to load the **edited project** (splats you removed in Postshot stay hidden) or the **raw trained model** (all splats included). The choice applies to the preview and every export.
- The preview includes generated sky/background splats; exports include them only when **Include sky splats in exports** is enabled in Settings.
- The model is oriented the way Postshot displays it, using Postshot's scene alignment and per-project adjustment. The edited and raw models always share the same orientation.
- The preview starts at the project's saved **Default Camera**. Home restores the low-angle Home view.

## Windows integration

The app registers itself in the Windows **Open with** menu for `.psht`, `.ply`, `.spz`, `.splat` and `.ksplat` files. Right-click a file and choose **Open with → Splat Converter**. Windows still controls the default app, so use **Choose another app → Always use this app** if you want it as the default.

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
- Register file associations
