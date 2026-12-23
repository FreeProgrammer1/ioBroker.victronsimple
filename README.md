![Logo](admin/victronsimple.svg)

# ioBroker.victronsimple

[![NPM version](https://img.shields.io/npm/v/iobroker.victronsimple.svg)](https://www.npmjs.com/package/iobroker.victronsimple)
[![Downloads](https://img.shields.io/npm/dm/iobroker.victronsimple.svg)](https://www.npmjs.com/package/iobroker.victronsimple)
![Test and Release](https://github.com/FreeProgrammer1/ioBroker.victronsimple/workflows/Test%20and%20Release/badge.svg)

## Victron Simple adapter for ioBroker

Reads [Victron Energy](https://www.victronenergy.com/) GX devices (Cerbo GX, Ekrano GX, Color Control, Venus OS on Raspberry Pi) via **Modbus TCP**
and provides all values as ioBroker states. Writable Victron registers (ESS, relays, VE.Bus mode, …) are created as
writable states. An optional energy flow card for the ioBroker Lovelace adapter is included.

### Why a dedicated adapter instead of the generic Modbus adapter?

The generic `modbus` adapter needs every register to be configured by hand. This adapter already knows the Victron
register map (system, ESS settings, VE.Bus, battery, solar charger, grid meter, PV inverter, AC load, EV charger,
Multi RS, AC system), discovers the connected services automatically and calculates ready-to-use energy flow values
(grid import/export, house consumption, AC and essential loads, PV total, surplus).

## Requirements

- Node.js 22 or newer, js-controller 7.0.7 or newer, Admin 7.8.23 or newer
- GX device with **Modbus TCP enabled** (Settings → Integrations → Modbus TCP server)
- Network access from ioBroker to the GX device (TCP port 502)

## Configuration

| Tab | Setting | Description |
|---|---|---|
| Connection | GX IP address, port, timeout | Address of the GX device, normally port `502` |
| Connection | System Unit-ID | `100` for `com.victronenergy.system` |
| Connection | Poll interval | 1000–2000 ms for live dashboards |
| Automatic discovery | Unit-IDs to scan | Comma-separated list. The GX shows the real Unit-IDs under *Modbus TCP → Available services* |
| Statistics & forecast | Electricity price, feed-in tariff | Used for the savings in `statistics.*` (default 0.32 / 0.08 €/kWh) |
| Statistics & forecast | Usable battery capacity | For "battery full in"; `0` uses the Dynamic ESS battery capacity |
| Statistics & forecast | Import history from VRM, installation id, access token | Imports the daily values of the last 400 days from the VRM portal (see below) |
| Statistics & forecast | PV forecast state | Optional state of another adapter (e.g. pvforecast, Solcast) with today's forecast in kWh or Wh |
| Lovelace card | Enable Lovelace integration | Optional, see below. **Off by default** |
| Control | Allow write/control commands | Master switch for all writes. **Off by default** |
| Control | Control Unit-ID, setpoint options, safety range | Safety range applies to every writable state with unit `W` |
| Own registers | Table | Additional registers that the adapter does not know (see below) |

The main connection is local Modbus TCP. The adapter declares cloud connectivity because of the optional
VRM import, which is **off by default**. Forecast inputs must be acknowledged measurements (`ack: true`).
The request timeout is 500–30000 ms, the polling delay is 1000–600000 ms and the scan delay is
60000–3600000 ms. Invalid or non-positive inputs use the respective defaults of 3000, 2000 and 300000 ms.
A new poll or scan is scheduled after the previous cycle of that kind finishes.

## Upgrading from 0.9.11

- Update references to `devices.unit_<id>.vebus.temperatur_sensor_alarm` to use `temperature_sensor_alarm`.
  On first startup the adapter copies custom settings to the new ID. Existing settings at the destination
  take precedence for each integration. The old ID stops updating. If it has custom settings it stays in place
  for review. Check history settings before removing it yourself. Historical samples remain under their old ID.
- Update rules that compare `dashboard.*`, `view.*` or JSON status strings. Grid status now uses
  `Feed-in`, `Grid import` or `Balanced`. Battery status uses `Charging`, `Discharging` or `Standby`.
  The cards translate these values. Relay states still use numeric 0 and 1.
- Update the Lovelace JavaScript file manually as described below. Existing files are left untouched.

## States

| Channel | Content | Writable |
|---|---|---|
| `info.connection` | Connection to the GX device | – |
| `system.*` | Values of `com.victronenergy.system` (grid, PV, consumption, battery, Dynamic ESS) | GX relays `relay_1_state`, `relay_2_state` |
| `controls.*` | ESS settings (grid setpoint, min SOC, ESS mode, charge/discharge limits, feed-in limit, peak shaving, Dynamic ESS) | yes |
| `devices.unit_<id>.<profile>.*` | Automatically discovered services | see below |
| `custom.unit_<id>_reg_<address>` | Own registers from the configuration table | if marked writable |
| `flow.*` | Calculated energy flow values | – |
| `statistics.today.*`, `statistics.month.*`, `statistics.year.*` | Energy in kWh (PV, consumption, grid import, feed-in, battery charged/discharged, EV charger), self-sufficiency %, self-consumption %, savings € | – |
| `statistics.day_curve_json`, `statistics.history_json` | Day curve in 5 minute steps and daily values of the last 400 days | – |
| `dashboard.*`, `view.*` | Live values and JSON snapshots used by the Lovelace card and other visualisations | – |
| `dashboard.alarm_*`, `dashboard.battery_time_*`, `dashboard.battery_soh`, … | Alarms of all devices, battery full in / time to go, state of health, cycles, PV forecast | – |
| `status.*`, `lovelace.*` | Adapter status | – |

### How the statistics are calculated

The adapter integrates the live power values of every poll (trapezoidal rule) instead of relying on Victron energy
counters, so it works on every installation. Gaps longer than 15 minutes (adapter stopped, GX offline) are not
counted. The values are stored in `statistics.storage_json` and restored after a restart. At local midnight the
day is moved into the history. Consumption is the Victron AC consumption (`dashboard.house_total`).

The GX device provides **no history via Modbus TCP** – only live values and lifetime counters. Without further
configuration the statistics therefore start on the day the adapter is installed.

### History from the VRM portal

Enable **Import history from VRM** to fill the history with the values stored in the Victron VRM portal:

1. VRM portal → Preferences → Integrations → **Access tokens** → create a token.
2. The **installation id** is the number in the VRM address `https://vrm.victronenergy.com/installation/<ID>/dashboard`.
3. Enter both in the tab *Statistics & forecast* and save.

The adapter reads the daily kWh values (`/v2/installations/<ID>/stats?type=kwh&interval=days`) of the last 400 days
once and then the last days every 3 hours. Past days are taken from VRM; for today the higher value of VRM and the
local integration is used. Mapping of the VRM energy flows: PV = Pc+Pb+Pg, consumption = Pc+Gc+Bc,
grid import = Gc+Gb, feed-in = Pg+Bg, battery charged = Pb+Gb, battery discharged = Bc+Bg.
`statistics.vrm_status` shows the result of the last import.

- Self-sufficiency = (consumption − grid import) / consumption
- Self-consumption = (PV − feed-in) / PV
- Savings = (consumption − grid import) × electricity price + feed-in × feed-in tariff

### Writable device registers

| Profile | State | Register | Meaning |
|---|---|---|---|
| `vebus` | `mode` | 33 | 1 = charger only, 2 = inverter only, 3 = on, 4 = off |
| `vebus` | `ac_input_current_limit` | 22 | Active AC input current limit (A) |
| `vebus` | `ess_power_setpoint_l1/l2/l3` | 37/40/41 | ESS mode 3 (external control) phase setpoints (W) |
| `vebus` | `ess_disable_charge`, `ess_disable_feed_in` | 38/39 | ESS mode 3 flags |
| `solarcharger` | `mode` | 774 | 1 = on, 4 = off |
| `evcharger` | `mode`, `set_current`, `start_stop` | 3815/3825/3826 | EV charger control – please verify the addresses against the register list of your Venus OS version |

Registers that are not listed can be added in the **Own registers** tab. Take the address, data type and scale from
the official Victron document *"Modbus-TCP register list"* (download on victronenergy.com). The factor is the
multiplier applied after reading: Victron scale factor `10` → factor `0.1`.

### Safety

- Nothing is written to the GX device unless **Allow write/control commands** is enabled.
- Values are checked against the data type range, the min/max of the state and – for states with unit `W` – against
  the configured safety range before they are sent.
- A rejected command is overwritten with the real device value on the next poll.
- ESS phase setpoints on the VE.Bus device only work in ESS mode 3 (external control). Wrong values can lead to
  unwanted grid import or export. Use them only if you understand the Victron ESS documentation.

## Lovelace cards

1. Download [victronsimple-card.js](lovelace/victronsimple-card.js) from this release.
   In the Lovelace instance settings, open **Custom Cards** and upload the JavaScript file.
   Use the same procedure to update it. See the [Lovelace instructions](https://github.com/ioBroker/ioBroker.lovelace/blob/master/docs/en/cards_and_ui.md#custom-cards).
2. In Victron Simple, select your Lovelace instance and turn on **Enable Lovelace integration**.
   Save the configuration. The adapter adds missing entity mappings on its own states. For example,
   `dashboard.grid_total` appears as `sensor.victronsimple_0_dashboard_grid_total` by default.
   Existing names and disabled mappings are preserved. Turning the option off stops adding mappings.
   Remove unwanted mappings manually in the state's custom settings.
3. Restart Lovelace and reload the browser. The adapter only checks whether the card file exists
   at startup. The `lovelace.cardInstalled` indicator does not verify the file version or browser cache.
4. Add a card or copy a YAML example into the Lovelace editor. Choose the [compact flow](lovelace/victronsimple-flow-hub.yaml),
   [classic flow](lovelace/victronsimple-flow.yaml), [circular flow](lovelace/victronsimple-flow-circle.yaml)
   or [dashboard view](lovelace/victronsimple-dashboard.yaml). Add the view under `views` in your existing dashboard.
   The examples assume instance 0. Adjust explicit entity IDs and state paths for other instances.

All new cards follow the Lovelace theme (light/dark), speak German and English (`language: auto | de | en`) and can
be configured with the visual card editor. If you use a second adapter instance, add `instance: victronsimple.1`.

| Card | Content |
|---|---|
| `custom:victronsimple-flow-hub` | Compact energy flow: PV, house, grid, EV charger, battery and up to two own consumers around a hub, animated flow, rings, tap a circle for details (phases, AC/DC, battery), alarm badge |
| `custom:victronsimple-today` | Today / month / year: kWh tiles, self-sufficiency, self-consumption, savings |
| `custom:victronsimple-battery` | State of charge, charging/discharging power, full in / time to go, state of health, cycles, temperature, voltage, current |
| `custom:victronsimple-day-chart` | Day curve of PV, consumption and grid (5 min) with hover values, battery SoC, PV forecast |
| `custom:victronsimple-history` | Days of a month or months of a year as bars (PV, consumption, feed-in, grid import), navigation to earlier periods |
| `custom:victronsimple-status` | GX connection, alarms with device names, grid / island mode |
| `custom:victronsimple-surplus` | Surplus traffic light: green when big loads should run now |
| `custom:victronsimple-dess` | Dynamic ESS mode, strategy, target SoC, optional current electricity price (`price_entity`) |
| `custom:victronsimple-control` | ESS mode, minimum SoC, max. feed-in, Dynamic ESS, GX relays, EV charger, VE.Bus mode – every change asks for confirmation |
| `custom:victronsimple-mini` | One line with PV, house, grid and battery for phones (`navigation_path` opens another view) |
| `custom:victronsimple-flow`, `custom:victronsimple-flow-circle` | Classic energy flow cards with localized status labels |

### Troubleshooting: cards show no values

1. Instance settings → tab *Lovelace card*: **Enable Lovelace integration** must be checked. Save, the instance restarts
   and adds missing mappings. Check the names and enabled flags of existing mappings.
2. **Restart the Lovelace instance** – Lovelace only learns new entities after a restart.
3. Reload the browser without cache (Ctrl+F5; in the app: clear cache) so the new card file is loaded.
4. If a card still shows no values, it lists the entity it searched for and the Victron entities Lovelace knows.
   Values can always be mapped manually: `values: { "dashboard.battery_soc": sensor.my_entity }`.

### Compact energy flow card options

```yaml
type: custom:victronsimple-flow-hub
pv_peak_w: 10000            # PV peak power for the orange ring (W)
show_ev: auto               # auto | true | false
subtract_ev_from_house: false
consumers:                  # up to two additional consumers
  - name: Heat pump
    entity: sensor.heat_pump_power   # any Lovelace entity in W
    icon: heatpump                       # heatpump | heater | pool | plug
```

| Option | Default | Meaning |
|---|---|---|
| `pv_peak_w` | `10000` | Peak power of the PV system; the PV ring shows current power / peak |
| `show_ev` | `auto` | Show the EV charger node (value from `dashboard.ev_power` or `values.ev_power`) |
| `subtract_ev_from_house` | `false` | Set to `true` if your house consumption already contains the EV charger |
| `consumers` | – | Additional consumers drawn below the hub |
| `min_flow_w` | `20` | Below this power a line is shown as idle |
| `values.<key>` | adapter states | Replace any value by another entity, e.g. `values: { ev_power: sensor.my_wallbox_power }` |

### Control card

Without configuration the card shows ESS mode, minimum SoC, max. feed-in, Dynamic ESS mode, GX relays and – when
detected – EV charger start/stop, EV charging current, VE.Bus mode and solar charger on/off. Own selection:

```yaml
type: custom:victronsimple-control
controls:
  - path: controls.minimum_soc_limit   # adapter state path
    name: Mindest-SoC
    step: 5
  - entity: switch.victronsimple_0_devices_unit_40_evcharger_start_stop
    name: Wallbox
```

Writes from Lovelace pass the same checks as all other writes: **Allow write/control commands** must be enabled and
values outside the configured ranges are rejected.

### Surplus traffic light

`surplus = feed-in + battery charging power (once the battery SoC ≥ min_soc)`. Green from `green_w` (1500 W),
yellow from `yellow_w` (300 W).

## Changelog
<!--
    Placeholder for the next version (at the beginning of the line):
    ### **WORK IN PROGRESS**
-->

### **WORK IN PROGRESS**

- (FreeProgrammer1) Set up release automation for package versions, changelog entries and translated ioBroker news.

### 0.9.12

- Migrate the VE.Bus temperature alarm ID and preserve custom settings during cleanup.
- Store English status values and localize the flow cards. Lovelace cards now require manual upload.
- Check timeouts and forecast acknowledgements, prevent overlapping cycles and save statistics on shutdown.
- Declare optional VRM cloud access and refresh register metadata.

### 0.9.11

- Corrected object roles for power setpoints, BatteryLife, numeric alarms and Dynamic ESS status codes. Register addresses, data types and write permissions are unchanged.

### 0.9.10

- Updated minimum `js-controller` dependency to `7.0.7`.

### 0.9.9

- Normalize the repository URL in the npm metadata. No changes to adapter behavior.

### 0.9.8

- Use npm trusted publishing (OIDC) for tagged releases.
- Remove obsolete Lovelace files left over from the previous adapter name.

[Older changelogs can be found there](CHANGELOG_OLD.md)

## License

MIT License

Copyright (c) 2026 FreeProgrammer1 freeprogrammer1@mail.de

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
