# Calls and media on the cluster

Read from the car's own APKs and one real call on 2026-12-22. "Not tested" means the new code has not run on the car.

## Where calls come from

`CarPhoneCallMonitor` binds the car's hands-free service, the one `com.beantechs.btphone` listens to:

- `com.ts.car.bluetooth.service/.phone.BluetoothPhoneService`, exported, no bind permission and no caller check.
- `IBluetoothPhoneManager`: registerCallback 1, unregisterCallback 2, terminateCall 5 (address, index), acceptCall 6, rejectCall 7.
- `IBluetoothPhoneCallback`: onConnectionStateChanged 1, onCurrentCalls 9 (address, typed list of `CallItem`).
- The list comes on every change and about every 2 s during a call. Registering replays nothing; the next list fills in.
- `CallItem` states are the HFP ones: 0 active, 1 held, 2 dialing, 3 alerting, 4 incoming, 5 waiting, 6 held by response, 7 terminated.

It is bound only while VectorGT is subscribed to `app.phone.state`. Mapping (`CarCallTracker`): 4 and 5 are `ringing`; 0, 1, 2, 3 and 6 are `active`, without a duration until answered. The running time starts when the call is seen being answered. If Impulse joins midway it uses the car's creation time, which also counts the ringing. The notification path remains the fallback.

| Case | State, time, direction | Name, number | Hang up | On the car |
|---|---|---|---|---|
| Normal Bluetooth call | yes | number; name if in the synced contacts | yes | not tested |
| Call with Android Auto connected | yes, same HFP link | same | yes | source seen in a real call; new code not tested |
| App call | yes | the car got neither in the call observed | yes | source seen in a real call; new code not tested |
| Call under CarPlay | no: it does not use HFP | no | no | not covered |

The car sends no caller photo with a call. Answering is available (acceptCall) but not used.

Other sources ruled out: `btphone` posts no call notification, `telephony.registry` stays idle, and Telecom's InCallService belongs to the dialer. CarPlay has its own feed (`ICallStateUpdateCallback.onCallStateUpdate`, `endCall` in TsCarPlayService); it would be a separate monitor.

## Media

- Android Auto: Impulse's now-playing monitor is off on purpose, because the patched Android Auto app owns playback control. Its MediaSession carries no title and position 0. `AndroidAutoMediaInfo` takes title, artist, album, cover, status and position from LinkCallback 4, 5 and 6, which `AndroidAutoNavigationMonitor` already receives. Display only: it writes no BottomBarState and sends no command. Metadata is sent on change, so after Impulse restarts mid-song the title appears at the next change.
- Apps with a MediaSession: a media notification used to set "playing" and zero the duration and position. It now reads them from the session, and a paused app no longer replaces one that is playing.
- Bluetooth audio: unchanged, through the `com.android.bluetooth` MediaSession. Not tested.

## Privacy and events

Names, numbers and addresses stay in memory. Durable events carry flags only: `car_call_service`, `car_call` (state, hfp_state, outgoing, app_call, has_name, has_number), `car_call_hangup`, `aa_media`, `aa_media_status`.
