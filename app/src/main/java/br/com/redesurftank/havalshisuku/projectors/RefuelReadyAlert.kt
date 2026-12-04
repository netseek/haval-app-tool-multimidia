package br.com.redesurftank.havalshisuku.projectors

/**
 * "Ready to refuel" as an INFO warning (docs/architecture/refuel-ready-alert.md).
 *
 * Measured on the car 2026-12-04, twice: pressing the fuel-door button adds
 * [REFUEL_READY_ID] to `car.ipk_setting.alarm_his_info_list`, the cluster's own warning list,
 * at the moment the stock cluster shows its refuel popup. The list is a history: the id stays
 * there until the head unit restarts, long after the popup is gone. So only the id being newly
 * added counts.
 *
 * The projector then raises the normal warning state for [INFO_MS] (or until BACK), which lets
 * the car's own popup through, and tells the theme `warningKind = "info"` so its label reads a
 * white INFO instead of the red WARN. A real CAN warning showing at the same time wins: the
 * kind stays "warn".
 */
internal object RefuelReadyAlert {
    const val REFUEL_READY_ID = "Msg_IP_Notification_Important_063"

    /** How long the info holds the warning state up. The stock popup's own time is a confirmar. */
    const val INFO_MS = 8000L

    const val KIND_WARN = "warn"
    const val KIND_INFO = "info"

    /**
     * True when [current] holds the refuel id and [previous] did not. The first list seen
     * (previous == null) never triggers: after an app restart mid-trip the id may be left over
     * from an earlier press, and the car's list resets at every head-unit start anyway.
     */
    fun isNewlyAdded(previous: String?, current: String?): Boolean {
        if (previous == null || current == null) return false
        return hasRefuelId(current) && !hasRefuelId(previous)
    }

    /** Exact match on one list item: the list looks like `{Msg_..._001,Msg_..._063}`. */
    fun hasRefuelId(list: String): Boolean =
        list.trim().removePrefix("{").removeSuffix("}")
            .split(',')
            .any { it.trim() == REFUEL_READY_ID }

    /** The label the theme shows: INFO only when the refuel info alone holds the state up. */
    fun warningKind(hasCanWarning: Boolean, refuelInfoActive: Boolean): String =
        if (refuelInfoActive && !hasCanWarning) KIND_INFO else KIND_WARN
}
