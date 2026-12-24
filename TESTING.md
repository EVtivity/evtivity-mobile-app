# Testing

## Checks

```bash
npm run typecheck
npm run lint
npm run format:check
npm test
```

`npm test` runs the Jest unit tests. Coverage is enforced on `src/lib` only.

## Error texts

The app shows its own text for every API error, never the server's message.
`src/lib/__tests__/error-texts.test.ts` finds the API routes the app calls and
fails when an error code of one of them has no text in one of the five
languages. The codes come from `src/test-utils/api-error-codes.generated.ts`,
which is generated from the API. A route missing there means the file is older
than the API: the maintainers regenerate it with every release.

## Permissions

`npm run check:permissions` compares what the app asks the phone for with the
list in `scripts/check-permissions.mjs`, in the native configuration the plugins
produce. CI and `scripts/release.sh` run it, and the build workflow checks the
built Android app (`--apk <file>`) and iOS app (`--plist <Info.plist>`) too, and
the release workflow the store files (`--aab <file>`, `--ipa <file>`). A
missing permission fails like one that is not on the list.

## Portal link routing (Android)

`scripts/app-link-device-check.sh [--approve] <package> <link host>` checks an
installed build on a device or emulator: `/qr/` and `/charge/` URLs on the link
host open the app, and the browser-only `/web/` path opens the browser.
`--approve` marks a test host approved when it serves no `assetlinks.json`.
Device check 2026-12-18 (Android 15 emulator, Chrome Custom Tab): a tab opened
with `openBrowserAsync` on a verified `/qr/` or `/charge/` URL hands it back to
the app, while the `/web/` path stays in the tab. The guest button therefore
opens the `/web/` path.

## UI flows (Maestro)

The flows in `.maestro/flows/` run against an app on a simulator or device
signed in as the demo driver (`driver@evtivity.local` / `driver123`).

```bash
.maestro/run.sh                       # every flow, one Maestro run each
MAESTRO_DEVICE=<udid> .maestro/run.sh # a specific device
maestro test .maestro/flows/01-login-success.yaml
```

Flows 21 and 22 also check a station with units (charger boxes, each shown as
its own charger) when you name one; without these values they check only that
a station without units shows no unit title:

```bash
maestro test -e UNIT_STATION_ID=<station> -e UNIT_ID=<unit id> .maestro/flows/21-charge-station-detail.yaml
maestro test -e UNIT_STATION_ID=<station> -e UNIT_EVSE_ID=<evse of a unit> .maestro/flows/22-charge-evse-detail.yaml
```

## Charging journeys

The flows in `.maestro/journeys/` charge for real against a local EVtivity
stack. They are not part of `.maestro/run.sh`.

| Flow                  | Driver                        | Checks                                                                            |
| --------------------- | ----------------------------- | --------------------------------------------------------------------------------- |
| `charging-card.yaml`  | `driver@evtivity.local`       | saved card, start, charging, idle, charging, completed, final cost, captured      |
| `charging-fleet.yaml` | `fleet.driver@evtivity.local` | "Billed to" hint and no card, the same session states, unbilled on the fleet bill |

Each journey signs in, searches the station, starts a charge, and watches the
session screen. Between the app steps, `.maestro/scripts/journey.js` (Maestro
`runScript`, run on the host) drives the station simulator through the CSMS
API: it plugs the EV in, suspends charging by the EV (SuspendedEV), resumes,
and unplugs. It then checks the session on the server and gives the flow the
final cost, which the app must show on the session screen and in Activity.
The flows find every element by testID, so they pass in every app language.

### Requirements

- Xcode 26.4 or later ([SETUP.md](./SETUP.md)), which needs macOS Tahoe 26.2
  or later, and the iOS app built with `npx expo run:ios` against the stack
  (`EXPO_PUBLIC_API_URL`).
- Maestro CLI 1.39 or later (`curl -Ls "https://get.maestro.mobile.dev" | bash`).
- An EVtivity CSMS Docker stack with demo data, its API on
  `http://localhost:7102`, and the station simulator in standby
  (`CSS_MODE=standby`), so no automatic traffic uses the station.
- A CSMS whose simulator has the `suspendCharging` and `resumeCharging`
  actions (`POST /v1/css/actions/<action>`). Without them the journey stops at
  the suspend step with the API error.
- Card journey: the simulated payment provider active (Settings > Payments,
  which needs `PAYMENTS_ALLOW_SIMULATED=true`) and payments enabled on the
  station's site. The helper adds the simulated test card 4242 to the driver
  when the driver has no saved card.
- Fleet journey: the demo fleet that bills its members on account.
- The driver has no active session. The helper refuses to start otherwise.

### Run

```bash
maestro test .maestro/journeys/charging-card.yaml
maestro test .maestro/journeys/charging-fleet.yaml
```

Overrides, all optional:

```bash
maestro test \
  -e API_URL=http://localhost:7102 \
  -e STATION_ID=CS-0001 -e EVSE_ID=1 \
  -e ADMIN_EMAIL=admin@evtivity.local -e ADMIN_PASSWORD=admin123 \
  .maestro/journeys/charging-card.yaml
```

`EMAIL` and `PASSWORD` set the card journey driver, `FLEET_EMAIL` and
`FLEET_PASSWORD` the fleet driver. The helper signs in as the operator to drive
the simulator and as the driver to read the session. Each run leaves one
completed session for the driver.
