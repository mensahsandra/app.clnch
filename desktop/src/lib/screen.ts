import { invokeCommand, isTauri } from "./tauri";
import type { DetectedField } from "./fillGate";

export interface PermissionStatus {
  os: string;
  screenCapture: string;
  accessibility: string;
  ocr: string;
  inputSimulation: string;
  details: string[];
}

export interface ScreenCapture {
  text: string;
  textSource: string;
  thumbnailDataUrl: string | null;
  windowTitle: string;
  appName: string;
  url: string | null;
  capturedAtMs: number;
  fields: Array<{ id: string; label: string; role: string; kind: string; value: string }>;
  permissions: PermissionStatus;
  notes: string[];
}

export interface FillResult {
  filled: boolean;
  method: string;
  instruction: string;
  refused: boolean;
  reason: string | null;
}

const MOCK_PAGE = `Acme Climate Fellowship
Full name:
Email:
Why this role?
Salary expectation
Password:
Card number:
Tell us about a project you shipped.`;

export function mockScreenCapture(): ScreenCapture {
  return {
    text: MOCK_PAGE,
    textSource: "mock",
    thumbnailDataUrl: null,
    windowTitle: "Mock application form",
    appName: "CLNCH mock screen",
    url: "https://example.invalid/apply",
    capturedAtMs: Date.now(),
    fields: [
      { id: "mock-1", label: "Full name", role: "entry", kind: "text", value: "" },
      { id: "mock-2", label: "Email", role: "entry", kind: "text", value: "" },
      { id: "mock-3", label: "Why this role?", role: "text", kind: "textarea", value: "" },
      { id: "mock-4", label: "Salary expectation", role: "entry", kind: "text", value: "" },
      { id: "mock-5", label: "Password", role: "password text", kind: "password", value: "" },
      { id: "mock-6", label: "Card number", role: "entry", kind: "text", value: "" },
    ],
    permissions: {
      os: "mock",
      screenCapture: "mock",
      accessibility: "mock",
      ocr: "mock",
      inputSimulation: "mock",
      details: ["Using mocked screen input because the native window is not running."],
    },
    notes: ["Mocked screen for the approval gate. Nothing is read from the real display."],
  };
}

export async function screenPermissions(): Promise<PermissionStatus> {
  if (!isTauri()) return mockScreenCapture().permissions;
  return invokeCommand("screen_permissions");
}

export async function startScreenSession(): Promise<void> {
  if (!isTauri()) return;
  await invokeCommand("start_screen_session");
}

export async function stopScreenSession(): Promise<void> {
  if (!isTauri()) return;
  await invokeCommand("stop_screen_session");
}

export async function captureScreenFrame(): Promise<ScreenCapture> {
  if (!isTauri()) return mockScreenCapture();
  return invokeCommand("capture_screen_frame");
}

export async function scrollCaptureTarget(origin?: { x: number; y: number }): Promise<void> {
  if (!isTauri()) return;
  await invokeCommand("scroll_capture_target", {
    originX: origin?.x,
    originY: origin?.y,
  });
}

export async function pointerLocation(): Promise<{ x: number; y: number } | null> {
  if (!isTauri()) return { x: 0, y: 0 };
  const [x, y] = await invokeCommand<[number, number]>("pointer_location");
  return { x, y };
}

export async function prepareFieldFill(input: {
  accepted: boolean;
  field: DetectedField;
  value: string;
}): Promise<FillResult> {
  if (!isTauri()) {
    if (!input.accepted) {
      return {
        filled: false,
        method: "none",
        instruction: "Nothing was filled. Accept the draft first.",
        refused: false,
        reason: "accept-required",
      };
    }
    return {
      filled: true,
      method: "mock-clipboard",
      instruction: `Mock fill for ${input.field.label}. Paste is simulated only after Accept.`,
      refused: false,
      reason: null,
    };
  }
  return invokeCommand("prepare_field_fill", {
    accepted: input.accepted,
    label: input.field.label,
    kind: input.field.kind,
    value: input.value,
  });
}
