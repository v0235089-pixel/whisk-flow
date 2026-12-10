# WHISK FLOW — Windows Desktop Build & Packaging Guide

This project is configured for **Tauri 2 + React + TypeScript + Rust** targeting **Windows 10 / Windows 11 (x64)** with `.exe` (NSIS) and `.msi` (WiX) installer generation.

> **Important Note:** Windows `.exe` and `.msi` installers must be compiled on a Windows machine (or a Windows GitHub Actions runner). The Linux build container used for web development does not contain the Windows MSVC toolchain or NSIS/WiX bundlers, so no Windows installer binary has been compiled yet until you run the steps below on Windows.

---

## 1. Windows Prerequisites

Install the following free tools on Windows 10 or Windows 11:

1. **Microsoft C++ Build Tools (MSVC)**
   - Download *Visual Studio Build Tools 2022* (`vs_buildtools.exe`).
   - Select **Desktop development with C++** (includes MSVC v143, Windows 10/11 SDK, and CMake).
2. **Rust Toolchain (`rustup`)**
   - Install from [rustup.rs](https://rustup.rs/) using the `x86_64-pc-windows-msvc` target.
   - Verify in PowerShell:
     ```powershell
     rustc --version
     cargo --version
     ```
3. **Node.js (v20 LTS or newer)**
   - Verify:
     ```powershell
     node --version
     npm --version
     ```
4. **WebView2 Runtime**
   - Pre-installed on Windows 11 and most Windows 10 systems (configured in `src-tauri/tauri.conf.json` with `downloadBootstrapper` fallback).

*(Optional — only needed if compiling with `--features native-whisper` for direct in-process `whisper-rs` bindings):*
- Install **LLVM / Clang** (`winget install LLVM.LLVM`) and **CMake** (`winget install Kitware.CMake`).
- Without `--features native-whisper`, WHISK FLOW still supports **both** local ONNX Whisper inside WebView2 **and** placing `whisper-cli.exe` + `ggml-*.bin` models in `%LOCALAPPDATA%\com.whiskflow.app\bin` and `models`.

---

## 2. Install Project Dependencies

From the project root directory in PowerShell:

```powershell
npm install
```

---

## 3. Run in Windows Desktop Development Mode

Launch the native Windows Tauri window backed by Vite:

```powershell
npm run tauri dev
```

This builds the Rust host (`src-tauri/`) and opens the native **WHISK FLOW** window (`com.whiskflow.app`).

---

## 4. Build Windows Desktop Installers (`.exe` and `.msi`)

Run the Tauri production bundler:

```powershell
npm run tauri build
```

Tauri 2 compiles `npm run build` (`dist/`), compiles the Rust binary (`src-tauri/target/release/whisk-flow.exe`), embeds the custom Windows icon (`src-tauri/icons/icon.ico`), and generates both Windows installers:

- **NSIS Setup Installer (`.exe`)**:
  `src-tauri/target/release/bundle/nsis/WHISK FLOW_1.0.0_x64-setup.exe` (publish/rename as `WhiskFlow-Setup.exe`)
- **WiX Windows Installer (`.msi`)**:
  `src-tauri/target/release/bundle/msi/WHISK FLOW_1.0.0_x64_en-US.msi`

*(Optional native `whisper-rs` build if LLVM + CMake are installed):*
```powershell
npm run tauri build -- --features native-whisper
```

### Automatic GitHub Releases & In-App "Download WHISK FLOW" Connection

- The NSIS installer (`src-tauri/windows/installer-hooks.nsh`) automatically creates:
  - A **Desktop shortcut**: `Whisk Flow` on the Windows Desktop
  - A **Start Menu entry**: `Start Menu → Whisk Flow`
  - Custom application icon (`src-tauri/icons/icon.ico`) for the app, installer, uninstaller, and shortcuts
- `.github/workflows/windows-release.yml` automatically builds the Windows x64 NSIS installer (`npx tauri build --target x86_64-pc-windows-msvc --bundles nsis`), packages it as **`WhiskFlow-Setup.exe`**, and publishes it to **GitHub Releases** whenever changes are pushed to `main`/`master`, a `v*` tag is pushed, or the workflow is triggered manually.
- **Initial Publishing Requirement (First-Time Setup)**:
  1. Push this repository to GitHub so `.github/workflows/windows-release.yml` runs on `windows-latest` and publishes the initial GitHub Release containing `WhiskFlow-Setup.exe`.
  2. Set `VITE_GITHUB_REPO="your-username/your-repo"` (or `VITE_WINDOWS_INSTALLER_URL`) in your web deployment environment (or host `WhiskFlow-Setup.exe` at `public/downloads/WhiskFlow-Setup.exe`).
  3. WHISK FLOW automatically detects the latest published release via GitHub Releases API, displays the version and Windows 10/11 compatibility, and downloads `WhiskFlow-Setup.exe` with live progress tracking.

---

## 5. Offline Models, Storage & Windows Permissions

- **Local Data & Recordings Directory**:
  `%LOCALAPPDATA%\com.whiskflow.app\`
  - `data\` — `settings.json`, `history.json`, `shortcuts.json`
  - `recordings\` — locally saved `.wav` recordings
  - `models\` — GGML `.bin` models (if using native `whisper.cpp`)
  - `bin\` — optional `whisper-cli.exe` binary
- **Browser/WebView2 Model Cache**:
  Downloaded Whisper ONNX models and Smart Mode local language models (`Qwen2.5 0.5B`, `SmolLM2`) are cached persistently inside WebView2's local user data folder. Once downloaded, speech recognition and Smart Mode enhancement run **100% offline** with no internet connection or cloud APIs.
- **Windows Microphone Access**:
  Ensure **Settings → Privacy & security → Microphone → Let desktop apps access your microphone** is enabled on Windows.
- **Global Keyboard Shortcuts**:
  Configured in `src-tauri/capabilities/default.json` via `tauri-plugin-global-shortcut` (default: `Alt+Space` to toggle dictation, `Alt+L` to cycle language, `Alt+H` to toggle Compact HUD).
