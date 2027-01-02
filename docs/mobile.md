# CLNCH Android app (Phase 1)

Phase 1 is a self-contained Expo app in `mobile/`. It signs in to the same Supabase project as the web and desktop apps, receives Android shares, and writes through the existing `items`, `captures`, and `opportunities` tables with RLS. No new database migrations are required.

This app needs a development build. Expo Go cannot receive Android share intents.

## Principles

- Nothing is saved until you write a reason. Skip discards the capture.
- Unknown dates show `not found`. Deadlines stay `unverified` until you confirm them.
- Source, reason, and date stay visible.
- Clipboard is read only after you tap Paste.
- Notification permission is asked only after you opt in to deadline reminders.
- Unverified or missing deadlines never schedule reminders.

## Environment

Copy `mobile/.env.example` to `mobile/.env`:

```
EXPO_PUBLIC_SUPABASE_URL=
EXPO_PUBLIC_SUPABASE_ANON_KEY=
EXPO_PUBLIC_CLNCH_API_URL=
EXPO_PUBLIC_GOOGLE_AUTH_ENABLED=false
```

Use the same public Supabase URL and anon key as the web app (`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`). Never put the service-role key in the mobile app.

`EXPO_PUBLIC_CLNCH_API_URL` is the deployed CLNCH API. For preview APKs this is `https://app.clnch.tech`. Extract, confirm, Evaluate fit, and Check deadline call:

- `POST /api/opportunities/extract`
- `POST /api/opportunities/extract/confirm`
- `POST /api/opportunities/evaluate`
- `POST /api/opportunities/evaluations`
- `POST /api/opportunities/check-deadline`

Those routes already accept a Supabase Bearer token. Native Android requests usually send no `Origin` header. If you run the Expo web target, add that origin to `CLNCH_MOBILE_ORIGINS`.

In Supabase Auth → URL configuration, add the app redirect. Magic link and Google sign-in both need it:

```
clnch://auth/callback
```

Google sign-in stays hidden unless `EXPO_PUBLIC_GOOGLE_AUTH_ENABLED=true` and Google is enabled on the same Supabase project.

EAS preview builds read the public client values from the **preview** environment on [expo.dev](https://expo.dev), not from a committed `.env` file:

```
EXPO_PUBLIC_SUPABASE_URL=
EXPO_PUBLIC_SUPABASE_ANON_KEY=
EXPO_PUBLIC_CLNCH_API_URL=https://app.clnch.tech
EXPO_PUBLIC_GOOGLE_AUTH_ENABLED=false
```

The Expo project is `@coreaxis-hq/clnch` (`ce3372ee-3315-4340-ad9e-cb17fad748f6`). `EAS_PROJECT_ID` can still override the project ID in `mobile/app.config.ts`.

## Run locally

```bash
cd mobile
cp .env.example .env
# fill the public values
npm install
npx expo run:android
```

`npx expo run:android` creates a debug development build and installs it on a connected device or emulator. After the first native build, `npx expo start --dev-client` is enough for JavaScript changes.

Share to CLNCH, notifications, and SecureStore need that custom build.

## Build an APK

Do this after you have a free Expo account and an access token:

```bash
cd mobile
npx eas-cli@latest login
npx eas-cli@latest build -p android --profile preview
```

The `preview` profile writes an APK (`android.buildType: apk`) and uses the EAS `preview` environment. A development client APK uses `--profile development`.

This repository does not run EAS builds until `EXPO_TOKEN` is available.

## Sideload

1. On the phone, allow installs from the browser or Files app you will use.
2. Download the APK from the EAS build page.
3. Open the APK and install CLNCH.
4. Sign in with the same email you use on the web.

## Tests

```bash
cd mobile
npm test
npm run typecheck
npx expo export --platform android
```

The root web build stays separate:

```bash
npm run vercel-build
```

Root `tsconfig.json` still includes only `src/`, so the Expo app does not enter the web typecheck.

## What needs a device

- Android share sheet → Reason card
- Paste button and clipboard permission
- Magic link / Google return to `clnch://`
- Local deadline notifications
- Offline queue while airplane mode is on

## Limitations

- Phase 1 has no floating bubble and no screen reading.
- Shared images keep the file name and a note that CLNCH did not invent text from the image. There is no image OCR in this phase.
- Evaluate fit and extraction need the CLNCH API and a signed-in session.
- iOS is not a Phase 1 target.
- Preview APKs need the EAS `preview` environment variables and the Supabase redirect `clnch://auth/callback`.

## Credits

Structure and auth persistence follow the official [Supabase React Native quickstart](https://github.com/supabase/supabase/tree/master/examples/auth/quickstarts/react-native). Offline queue behaviour was informed by [Guidondor/expo-supabase-starter](https://github.com/Guidondor/expo-supabase-starter) (MIT). Folder layout and EAS profiles were informed by [obytes/react-native-template-obytes](https://github.com/obytes/react-native-template-obytes). No starter source files were copied into this app.
