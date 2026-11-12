# HUD guidance arbitration (Android Auto × CarPlay)

**Rule (owner, 2026-11-12): the first source to share navigation wins.** Whichever source starts
active turn-by-turn first owns the windshield HUD until it stops. Meanwhile the other source is
ignored. When the owner stops and the other source is still guiding, the HUD switches to the
other source's latest cue at once.

## Where it lives

`hud/HudGuidanceArbiter.kt` is pure, and `HudOverlayController` confines it to the main thread.
`HudOverlayController.onDirections(update, source)` is the HUD's only turn-by-turn input:

| Source | Caller | Call |
|---|---|---|
| Android Auto | `AndroidAutoClusterController` | `onDirections(update)` (default source, unchanged since v10) |
| CarPlay | `navigation/CarPlayExperimentalHud` | `onDirections(next, Source.CARPLAY)` |

The dependency only goes one way. Android Auto never calls CarPlay code, and this is pinned by
`AndroidAutoCarPlayRegressionTest`. CarPlay reads Android Auto state read-only
(`isSessionActive`, `isSurfaceAttached`, `isNavigationActive`), and only for the cluster map gate.

## Expiry

Each source reports its own end as an inactive update. The arbiter keeps no clocks.

- Android Auto: 60 s of silence (`AndroidAutoNavigationMonitor`), or the session stops.
- CarPlay: 5 s data freshness (`CarPlayHudPolicy.FRESHNESS_MS`), or the capture ends or is disabled.

An inactive update from the source that doesn't own the HUD is ignored. An inactive update from
the owner goes through the HUD's existing 5 s hide debounce, unless the other source takes over.

## Not covered

- The cluster theme key `app.navigation.directions` is still published by Android Auto only
  (`AndroidAutoClusterController`). CarPlay guidance does not reach themes.
- The CarPlay clean map on display 3 is still gated by
  `CarPlayExperimentalHud.isAndroidAutoKnownInactive`, which gives Android Auto priority. That is
  a display-surface decision, separate from this HUD rule.

## History

The PR #16 port (rafaelcs28 `port/carplay-onto-v9`) routed Android Auto's HUD updates through
`CarPlayExperimentalHud.onAndroidAuto`, with Android Auto always winning. The local integration
branch `integration/carplay-v10` replaced that with this arbiter. PR #14's
`PreparedNavigationArbiter` (bobaoapae `codex/carplay-tbt-preparation-v9-20261021`) is the same idea
with sessions and throttling, still unwired. It is the candidate if the theme key ever needs
arbitration too.
