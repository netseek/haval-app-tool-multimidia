# Invoked by Shizuku as root; only for an absent, verified com.havalh6.viewer.
set -u
umask 077
apk=$1
binary=$2
script=$3
dir=$4
sha=$5
case "$dir" in /data/local/tmp/impulse-launcher-uid-*) ;; *) exit 21 ;; esac
printf '%s\n' "$dir" | grep -Eq '^/data/local/tmp/impulse-launcher-uid-[0-9a-f-]{36}$' || exit 21
printf '%s\n' "$sha" | grep -Eq '^[0-9a-f]{64}$' || exit 21
[ "$(id -u)" = 0 ] || { echo IMPULSE_UID_NOT_ROOT; exit 22; }
[ "$(getprop ro.build.version.sdk)" = 28 ] || { echo IMPULSE_UID_UNSUPPORTED_OS; exit 23; }
for tool in timeout sha256sum pidof; do
    command -v "$tool" >/dev/null 2>&1 || { echo IMPULSE_UID_MISSING_TOOL; exit 24; }
done
installed=$(pm list packages -U --user 0 com.havalh6.viewer) || exit 25
if printf '%s\n' "$installed" | grep -Eq '^package:com[.]havalh6[.]viewer([[:space:]]|$)'; then
    echo IMPULSE_UID_ALREADY_INSTALLED
    exit 26
fi
pid=$(pidof system_server) || exit 27
printf '%s\n' "$pid" | grep -Eq '^[0-9]+$' || exit 27
mkdir "$dir" || exit 28
inj=''
ready=0
cleanup() {
    rc=$?
    trap - EXIT HUP INT TERM
    if [ -n "$inj" ]; then
        touch "$dir/stop" && chmod 644 "$dir/stop"
        # A ready hook must explicitly confirm removal and OEM flag restoration; JS deadline is a fallback.
        if [ "$ready" = 1 ]; then
            for i in 1 2 3 4 5 6; do
                if grep -qF IMPULSE_UID_DISARMED "$dir/hook.log" && grep -qF IMPULSE_OEM_FLAG_RESTORED: "$dir/hook.log"; then
                    break
                fi
                kill -0 "$inj" 2>/dev/null || break
                sleep 1
            done
            if ! grep -qF IMPULSE_UID_DISARMED "$dir/hook.log"; then
                echo IMPULSE_UID_CLEANUP_UNCONFIRMED
                rc=29
            fi
            if ! grep -qF IMPULSE_OEM_FLAG_RESTORED: "$dir/hook.log"; then
                echo IMPULSE_OEM_FLAG_CLEANUP_UNCONFIRMED
                rc=29
            fi
        fi
        # Never kill another Frida instance, server or system_server.
        if [ "$(readlink "/proc/$inj/exe" 2>/dev/null)" = "$dir/injector" ]; then
            kill -TERM "$inj" 2>/dev/null || :
            sleep 1
            if [ "$(readlink "/proc/$inj/exe" 2>/dev/null)" = "$dir/injector" ]; then
                kill -KILL "$inj" 2>/dev/null || :
                sleep 1
            fi
        fi
        if kill -0 "$inj" 2>/dev/null; then
            echo IMPULSE_UID_PROCESS_UNCONFIRMED
            rc=29
        else
            wait "$inj" 2>/dev/null || :
        fi
        grep -E 'IMPULSE_(UID|OEM)_' "$dir/hook.log" 2>/dev/null || :
    fi
    # Preserve the stop signal if an unexpected process state still needs reconciliation.
    if [ "$rc" != 29 ]; then
        rm -f "$dir/stop" "$dir/hook.log" "$dir/hook.js" "$dir/injector" "$dir/viewer.apk"
        rmdir "$dir" 2>/dev/null || :
    else
        rm -f "$dir/viewer.apk"
    fi
    echo "__LAUNCHER_UID_EXIT:$rc"
    exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' HUP INT TERM
chmod 755 "$dir" || exit 30
cp "$apk" "$dir/viewer.apk" && chmod 644 "$dir/viewer.apk" || exit 30
cp "$binary" "$dir/injector" && chmod 700 "$dir/injector" || exit 30
cp "$script" "$dir/hook.js" && chmod 644 "$dir/hook.js" || exit 30
actual=$(sha256sum "$dir/viewer.apk") || exit 31
[ "${actual%% *}" = "$sha" ] || { echo IMPULSE_UID_APK_CHANGED; exit 31; }
"$dir/injector" -D local -p "$pid" -s "$dir/hook.js" >"$dir/hook.log" 2>&1 </dev/null &
inj=$!
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    if grep -qF IMPULSE_UID_READY "$dir/hook.log"; then
        ready=1
        break
    fi
    kill -0 "$inj" 2>/dev/null || break
    sleep 1
done
[ "$ready" = 1 ] || { echo IMPULSE_UID_HOOK_NOT_READY; exit 32; }
# No -r, no user data deletion. A concurrent installation must fail rather than overwrite.
echo IMPULSE_UID_PM_STARTED
pm_output=$(timeout 90 pm install --user 0 -t "$dir/viewer.apk" 2>&1)
rc=$?
if [ "$rc" = 0 ] && printf '%s\n' "$pm_output" | grep -qxF Success &&
    ! printf '%s\n' "$pm_output" | grep -qF Failure; then
    echo Success
else
    case "$rc" in
        124|137|143) echo IMPULSE_UID_PM_INTERRUPTED ;;
        *)
            if printf '%s\n' "$pm_output" | grep -qi 'beantechs disallow apk'; then
                echo IMPULSE_UID_PM_OEM_DENIED
            else
                echo IMPULSE_UID_PM_UNCONFIRMED
            fi
            ;;
    esac
fi
exit "$rc"
