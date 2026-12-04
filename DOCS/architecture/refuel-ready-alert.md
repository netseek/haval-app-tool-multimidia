# Refuel-ready INFO ("tanque pronto para abastecer")

Status: implemented 2026-12-04. Unit-tested; the INFO label was previewed on the Default and
Minimalist dev pages. **Not yet seen on the car.**

## Why

On this PHEV the fuel tank is sealed. Pressing the fuel-door button makes the car release the
pressure, and the stock cluster shows a "ready to refuel" popup for a few seconds. With an Impulse
theme on the cluster that popup was hidden, so the owner could not tell when the door was ready.

Owner decision (2026-12-04): use the existing warning mechanism, so the car's own popup shows
through, but label it as a white **INFO** alternating with **PRESS ⟲**, not the red WARN.

## Signal (measured on the car, 2026-12-04, two presses)

| What | Value |
|---|---|
| Key | `car.ipk_setting.alarm_his_info_list` (the cluster's own warning list; already subscribed in `ServiceManager`) |
| Press 1 | `Msg_IP_Notification_Important_001` → `{…_001, …_063}` |
| Press 2 (after a head-unit restart) | `{…_001, …_007}` → `{…_001, …_007, …_063}` |
| Still listed | 063 was still in the list 15 min after press 1, long after the stock popup was gone. The list reset at the next head-unit start. |

So the list is a history, not "active now". Only `…_063` being **newly added** means the button was
just pressed (owner chose this trigger over polling a raw property). The text of 063 lives in the
cluster firmware, not in any head-unit APK.

Not used, for reference: unnamed vendor VHAL properties that fired in the same 2 s —
`0x214053fc` (int `100` at the press, `0` about 11 min later; meaning **a confirmar**),
`0x214063bd`, `0x2140547e`. Probe method on a user build: `dumpsys car_service` before/after and
diff the "All Events" section.

## Behaviour (host, `InstrumentProjector2` + `RefuelReadyAlert`)

- On every alarm-list change, `RefuelReadyAlert.isNewlyAdded(previous, current)`. The first list
  seen after Impulse starts never triggers; the item match is exact.
- Trigger → `startRefuelInfo()`: `refuelInfoActive = true` for `RefuelReadyAlert.INFO_MS` (8 s;
  the stock popup's own duration is **a confirmar**), then `recomputeWarningState`.
- `recomputeWarningState`: active = CAN warnings **or** the refuel info. So the native card
  pass-through, app widths and map window behave exactly as for any warning.
- `warningKind` = `"info"` only when the refuel info alone holds the state; any real CAN warning
  keeps `"warn"`. It is updated only while something is active, so the label does not flip during
  the clear hold-off.
- BACK (`dismissWarnings`) with no CAN warning showing closes the info at once (`immediate`), no
  lockout.
- Trace: ClusterPerf `refuel_ready_info` (`show` / `hide` + reason).
- Known limit: a second press in the same trip adds nothing to the list, so it shows nothing.

## Theme side (contract v1.0, additive)

New host-owned value `warningKind` (`"warn"` | `"info"`), pushed with `control()` just before
`warningActive` and included in the page-load snapshot. Themes that do not know it ignore it and
keep the red WARN, so nothing breaks.

- Default 1.4.54 and Minimalist 1.0.16: `.dashboard-warning-label.info` is white with dark text and
  reads `INFO` / `PRESS ⟲` (same 2 s / 3 s cycle). Minimalist's top title reads "Informação"
  instead of "Alerta" while it is an INFO.
- ApexGT and the legacy (noncontract) themes are unchanged: they show the red WARN for it.

## Files

- `app/src/main/java/br/com/redesurftank/havalshisuku/projectors/RefuelReadyAlert.kt`
- `app/src/main/java/br/com/redesurftank/havalshisuku/projectors/InstrumentProjector2.kt`
- `app/src/test/java/br/com/redesurftank/havalshisuku/projectors/RefuelReadyAlertTest.kt`
- `cluster-widgets/source/v1.0/{default,minimalist}/src/core/{state.js,components/dashboardInfo.js}`,
  `src/styles/night.style.css`, `theme.xml`; built `app/src/main/res/raw/app.html`,
  `app/src/main/assets/Default/theme.xml`, `cluster-widgets/Themes/v1.0/minimalist/`.

## To confirm on the car

- The car's popup appears through the pass-through, with the white INFO label, within ~1 s.
- 8 s matches the stock popup; BACK closes it.
- Minimalist 1.0.16 must be published to the catalogue branch before the car can download it.
