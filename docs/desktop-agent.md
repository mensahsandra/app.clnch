# Desktop screen-aware agent

Glass-box starter for CLNCH desktop: capture what you are looking at, draft form answers, and fill only after you accept. CLNCH prepares. You decide.

This document covers the Tauri companion in `desktop/`. Clipboard capture is unchanged. Screen reading never runs in the background.

## Product rules

- Every capture still needs an explicit reason. Nothing is saved until **Save**.
- Source, window title, URL when available, and date stay visible on the ReasonCard.
- Screen pixels stay on the machine. OCR and accessibility reads are local.
- Text is sent to `POST /api/forms/draft` only after you click **Draft answers**.
- Drafts show provenance. Unsupported fields say **Needs your input**.
- Accept / Edit / Reload / Add more thoughts / Reject happen before any fill.
- CLNCH never submits a form, never presses Enter, and never fills password, payment, or ID fields.
- Scrolling and clipboard fill run only while you have an active capture or fill session. Mouse movement or **Stop** ends scrolling. CLNCH does not click links or buttons.

## Capture flow

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Reading: Capture this / Ctrl+Shift+C / type capture this
  Reading --> Preview: first frame
  Preview --> Scrolling: Scroll and read more
  Scrolling --> Scrolling: new unique text
  Scrolling --> Preview: Stop / mouse moved / no new text / max steps
  Preview --> ReasonCard: stitched text + thumbnail
  ReasonCard --> Saved: Save with reason
  ReasonCard --> Idle: Skip
  Reading --> Idle: Stop or error
```

Triggers:

- Hotkey: `Ctrl+Shift+C` (Windows/Linux) or `Cmd+Shift+C` (macOS)
- Sidebar **Capture this**
- Type `capture this` in the sidebar command box

Voice is not wired in this starter. The same command parser can later accept a spoken phrase.

Capture order:

1. Start a visible screen-read session. The sidebar dot turns orange.
2. Prefer accessibility text (AT-SPI on Linux). Fall back to a window screenshot plus local Tesseract OCR.
3. Record app name, window title, and URL when the accessibility tree exposes one.
4. Show the first frame. **Scroll and read more** starts guarded step-by-step scroll, stitches overlapping lines, and stops on Stop, mouse movement, no new text, 8 steps, or 24k characters.
5. Open the existing ReasonCard with preview, thumbnail, source, date, and a required reason. Screen captures do not auto-dismiss.

## Fill flow

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Detect: Help me fill this
  Detect --> Thoughts: questions listed
  Thoughts --> Draft: user adds thoughts if required, then Draft
  Draft --> Review: drafts with sources or Needs your input
  Review --> Review: Edit / Reload / Add more thoughts / Reject
  Review --> Accepted: Accept or Accept all reviewed
  Accepted --> Filled: copy accepted value, ask user to paste
  Filled --> Summary: never submit
  Summary --> Idle
```

Detection prefers the accessibility tree. OCR/page-text parsing is the fallback.

Open-ended or sensitive questions (`why this role`, personal statements, salary, demographics) require raw thoughts before drafting. Simple factual fields can draft from profile, items, confirmed memories, and an accepted evaluation.

Fill method in this starter: copy the accepted value to the clipboard and tell you to focus the field and paste. Accessibility value-setting is the next step where the OS allows it. The mock screen path exercises the same approval gate without touching the real display.

Each accepted fill is logged locally (`field label`, value hash, source page, time). Plaintext is stored only if a later setting asks for it. Optional save to Supabase `items` still requires a reason.

## Per-OS approach

| OS | Capture | Text | Scroll / fill | Limits |
| --- | --- | --- | --- | --- |
| Linux X11 | `xcap` window screenshot | AT-SPI via `helpers/linux_a11y.py`, Tesseract fallback | `enigo` scroll; clipboard fill | Needs a display, Tesseract, and usually AT-SPI |
| Linux Wayland | Portal / compositor dependent | AT-SPI if the app exposes it | Often blocked | Prefer X11 for this starter; portals may prompt |
| macOS | `xcap` after Screen Recording grant | Vision OCR / AXUIElement stubs | Accessibility grant required | User must grant Screen Recording and Accessibility |
| Windows | `xcap` | UI Automation stub + Tesseract fallback | UI Automation later | Elevated windows may be unreadable |

macOS and Windows compile with the same abstraction. Full native accessibility and OS OCR are documented stubs: the Linux path is the one that reads a real window end to end in this environment.

## Permissions and privacy

- **No continuous screen monitoring.** Capture starts only from the hotkey, button, or typed command.
- **Visible indicator** while the screen is being read.
- **Local by default.** Screenshots are OCR'd locally. Temp OCR images are deleted immediately.
- **Network only after Draft.** The desktop app sends detected questions, page text, and your thoughts to `/api/forms/draft`. The endpoint requires auth and returns `saved: false`.
- **macOS:** System Settings → Privacy & Security → Screen Recording, then Accessibility.
- **Windows:** UI Automation usually works for ordinary desktop apps. No extra capture prompt is typical.
- **Linux:** AT-SPI (`at-spi2-core`, `python3-gi`, `gir1.2-atspi-2.0`) and Tesseract. Wayland may need a screenshot portal.

## Environment

Desktop `desktop/.env`:

```
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
CLNCH_API_URL=http://localhost:3000
```

Server (unchanged providers; this endpoint calls existing `server/llm`):

```
LLM_PROVIDER=xai
LLM_FALLBACK=gemini
XAI_API_KEY=
GEMINI_API_KEY=
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
CLNCH_DESKTOP_ORIGINS=
```

Linux packages for a working capture:

```
sudo apt install tesseract-ocr tesseract-ocr-eng
# AT-SPI helper
sudo apt install python3-gi gir1.2-atspi-2.0 at-spi2-core
```

No new Supabase migration is required. Fill logs stay local. Saved captures reuse `public.items`.

## Setup

```bash
cd desktop
cp .env.example .env
npm install
npm test
npm run tauri dev
```

Live Linux capture check (with a focused window that contains known text):

```bash
cd desktop/src-tauri
CLNCH_LIVE_CAPTURE=1 cargo test --lib live_linux_capture_reads_active_window_text -- --nocapture
```

Server:

```bash
npm run test:forms
```

## Inspectable and user-confirmed

- Capture preview, thumbnail, source, and date appear before Save.
- Reason is required.
- Fill drafts list the fact, memory, item, evaluation, thought, or page quote they used.
- Missing support becomes **Needs your input**.
- Accept is required before clipboard fill.
- Final summary lists filled fields and states that the form was not submitted.

## Limitations

- Linux AT-SPI coverage depends on the app. Chrome often needs `--force-renderer-accessibility` before the tree is visible. OCR remains the fallback.
- OCR quality depends on font size, contrast, and Tesseract language packs.
- URL capture works when the accessibility tree exposes a document URL. Otherwise the window title is the source.
- Fill currently copies to the clipboard. It does not set the field value through accessibility APIs yet.
- macOS Vision / AXUIElement and Windows UI Automation are stubs behind the same commands.
- Wayland input simulation and window capture remain limited.
- Drafting needs a signed-in session and a running CLNCH API. Without the API, the desktop can still draft from local profile email/name and your thoughts, and it still will not invent other facts.
- Voice "capture this" is not implemented.

## Next steps

1. Set field values through AXUIElement / UI Automation / AT-SPI after Accept, still without submitting.
2. Add macOS Vision OCR and Windows.Media.Ocr so Tesseract is optional.
3. Honour the screenshot portal on Wayland.
4. Optional spoken trigger for the same `capture this` / `help me fill this` commands.
5. User setting for storing fill plaintext instead of a hash.
