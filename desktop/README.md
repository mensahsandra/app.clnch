# CLNCH Desktop Companion

Always-available edge panel for [CLNCH](https://clnch.tech). Capture clipboard text together with the **explicit reason** you saved it. Nothing is uploaded until you press Save.

This folder is independent of the web app. Do not run these commands from the repo root.

## Product rules

- Honest memory: content + reason + source stay visible.
- Local-first: clipboard history is never uploaded automatically.
- Secrets (tokens, passwords, OTP-like codes, private keys) do not open a save prompt unless you choose **Capture anyway**.
- Unmatched clipboard text does not interrupt you. Use **Capture clipboard** in the sidebar to save it manually.
- Monitoring can be paused. The green/grey dot shows whether watching is active.
- Saved items can be inspected and deleted.
- **Capture this** reads the focused window only after you start it. Screen captures still open a ReasonCard and need a reason.
- **Help me fill this** drafts answers and fills nothing until you Accept. Password, payment, and ID fields are refused. Forms are never submitted.

See `docs/desktop-agent.md` for the capture/fill state machines, OS permissions, and limits.

## Prerequisites

- Node.js 22+
- Rust stable
- For screen capture: Tesseract OCR. On Linux also AT-SPI (`python3-gi`, `gir1.2-atspi-2.0`).
- Platform webview:
  - **Linux:** `libwebkit2gtk-4.1-dev build-essential libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev`
  - **macOS:** Xcode CLT. Transparent windows need `macOSPrivateApi` (already set). Grant Accessibility if a future build uses extra input hooks; clipboard access uses the standard pasteboard.
  - **Windows:** WebView2 runtime (usually already installed) and MSVC build tools. Clipboard access uses the Win32 clipboard; no extra permission prompt is typical.

## Environment

```bash
cd desktop
cp .env.example .env
```

Set the same public values the web app uses:

```
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
CLNCH_API_URL=http://localhost:3000
```

`CLNCH_API_URL` is required for **Evaluate fit**. Evaluation runs only after you click that button, and it is stored only after **Accept & Save**. See `docs/opportunity-evaluation.md`.

Never put `SUPABASE_SERVICE_ROLE_KEY` in the desktop app.

## Database (Sandra must apply)

Apply these migrations on the CLNCH Supabase project, in order:

- `supabase/migrations/20261231000000_018_desktop_honest_memory_items.sql`
- `supabase/migrations/20261231010000_019_opportunity_evaluations.sql`

That creates `public.items` with RLS. Policies allow only the signed-in owner (`auth.uid() = user_id`). Anonymous access is revoked.

The desktop app signs in with the existing CLNCH email/password account so inserts set `user_id` and RLS works immediately. If you skip sign-in, Save still keeps a local copy and does **not** write to Supabase.

A commented, opt-in **dev-only** anon policy is documented in the migration. Leave it commented. Opening the table to `anon` would leak every saved clipboard item.

## Run

```bash
cd desktop
npm install
npm test
npm run tauri dev
```

Frontend-only check (no native window):

```bash
cd desktop
npm run build
```

Hotkey: `Ctrl+Shift+Space` (Windows/Linux) or `Cmd+Shift+Space` (macOS) toggles the sidebar.

Screen capture: `Ctrl+Shift+C` (Windows/Linux) or `Cmd+Shift+C` (macOS). You can also click **Capture this** or type `capture this`.

## How capture works

1. Rust polls the clipboard (~450ms) and hashes content. Contents are not logged.
2. On change, the frontend receives `clipboard-changed`.
3. Local rules classify the text. Secrets show a notice. Matches open a ReasonCard.
4. Save writes locally, and to Supabase `items` only when you are signed in.

## Layout

```
desktop/
  src/components/Sidebar.tsx
  src/components/ReasonCard.tsx
  src/components/CaptureFlow.tsx
  src/components/FillAssistant.tsx
  src/lib/rules.ts
  src/lib/supabase.ts
  src-tauri/src/main.rs
  src-tauri/src/lib.rs
  src-tauri/src/clipboard.rs
  src-tauri/src/screen.rs
  src-tauri/src/input.rs
  src-tauri/src/window.rs
```

Window docking uses `currentMonitor` + work area + `setPosition` / `setSize`. Geometry is converted with the monitor scale factor so peek/expanded sizes stay consistent on HiDPI screens.

## Known limitations

- Image clipboard items emit a flag only; pixels are not stored.
- Multi-monitor drag uses the monitor under the window at release.
- System tray depends on the OS tray host (Ayatana/AppIndicator on Linux).
- First launch starts expanded so the panel is easy to find; later launches restore the saved edge and expanded preference.
