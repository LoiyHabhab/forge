# Forge for Android

A [Capacitor](https://capacitorjs.com) app that bundles the complete Forge web app (works fully
offline) plus one native plugin, `ForgeHealth`, that reads your daily step count from
**Health Connect** (Samsung Health and a Galaxy Watch sync into it).

## How it works

- `npm run web` (`scripts/copy-web.mjs`) copies the web app from the repo root into `www/`
  (same files as the Pages site: everything except `dev/`, `android-app/`, `.github/`,
  `node_modules`, `*.md`). `npm run sync` does that and then `cap sync android`, which packs it
  into the APK. The app serves it from `https://localhost` inside the WebView.
- Updates ship as a new APK: every push to `main` rebuilds it (versionCode = workflow run number)
  with the same signing key, so the new APK installs over the old one and keeps your data.
- Note: app data (localStorage) lives under the app's own origin, separate from the browser PWA.
- `android/app/src/main/java/app/forge/gym/ForgeHealthPlugin.kt` is the bridge; it is registered in
  `MainActivity.java`. Steps are aggregated per local calendar day with
  `aggregateGroupByPeriod(StepsRecord.COUNT_TOTAL)`, so Health Connect de-duplicates phone + watch.
- CI (`.github/workflows/pages.yml`) runs `npm ci && npm run sync && ./gradlew assembleRelease`,
  signs with `forge-release.keystore` (personal sideload key, password `forgegym`, alias `forge`)
  and publishes the APK next to the web app.

## Install

1. On the phone open <https://loiyhabhab.github.io/gym-app/forge.apk> and allow "install unknown
   apps" for your browser when asked. To update, download and install it again over the old one.
2. Android 9–13: install **Health Connect** from the Play Store (the app opens it for you).
   Android 14+: it is built in.
3. In Samsung Health: Settings → Health Connect → allow Samsung Health to write Steps.
4. When Forge asks to connect steps, allow **Steps** on the Health Connect screen.

## JS contract

Available only inside the app: `const H = window.Capacitor?.Plugins?.ForgeHealth`.
All methods return promises.

| Call | Resolves to |
| --- | --- |
| `isAvailable()` | `{available: boolean, status: 'available' \| 'not_installed' \| 'update_required' \| 'unsupported'}` |
| `hasPermission()` | `{granted: boolean}` (READ_STEPS) |
| `requestPermission()` | `{granted: boolean}`; if Health Connect is missing/outdated: `{granted: false, status}` and the Play Store page opens |
| `getSteps({start: 'YYYY-MM-DD', end: 'YYYY-MM-DD'})` | `{days: [{d: 'YYYY-MM-DD', steps: number}]}` — one entry per local day, inclusive, `0` when no data (max 400 days) |
| `openSettings()` | `{}` after opening Health Connect settings |

`getSteps` rejects with code `PERMISSION_DENIED`, `UNAVAILABLE`, `BAD_ARGS` or `HEALTH_ERROR`.
Health Connect only returns data from 30 days before the permission was first granted onwards,
and only while the app is in the foreground.

## Local build

Needs Node 24+, JDK 21 and the Android SDK:

```sh
npm ci
npm run sync
cd android && ./gradlew assembleRelease   # -> app/build/outputs/apk/release/app-release.apk
```
