# Forge for Android

A thin [Capacitor](https://capacitorjs.com) shell around the Forge PWA plus one native plugin,
`ForgeHealth`, that reads your daily step count from **Health Connect** (Samsung Health and a
Galaxy Watch sync into it).

## How it works

- The app's WebView loads `https://loiyhabhab.github.io/gym-app/` directly (`server.url` in
  `capacitor.config.json`), so web updates reach the app as soon as Pages deploys. `www/` only
  holds a tiny fallback and `offline.html` (shown if the very first load fails).
- `android/app/src/main/java/app/forge/gym/ForgeHealthPlugin.kt` is the bridge; it is registered in
  `MainActivity.java`. Steps are aggregated per local calendar day with
  `aggregateGroupByPeriod(StepsRecord.COUNT_TOTAL)`, so Health Connect de-duplicates phone + watch.
- CI (`.github/workflows/pages.yml`) runs `npm ci && npx cap sync android && ./gradlew assembleRelease`,
  signs with `forge-release.keystore` (personal sideload key, password `forgegym`, alias `forge`)
  and publishes the APK next to the web app.

## Install

1. On the phone open <https://loiyhabhab.github.io/gym-app/forge.apk> and allow "install unknown
   apps" for your browser when asked. Newer builds install over older ones (same key).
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
npx cap sync android
cd android && ./gradlew assembleRelease   # -> app/build/outputs/apk/release/app-release.apk
```
