package app.forge.gym

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Fires for reminder and one-off alarms set by ForgeAlarms (posts the notification and re-arms) and for the widget refresh. */
class ForgeAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == ForgeWidgets.ACTION_REFRESH) {
            // 18:00 / midnight widget re-render (re-schedules the next one)
            try {
                ForgeWidgets.refreshAll(context.applicationContext)
            } catch (_: Exception) {
            }
            return
        }
        val id = intent.getIntExtra(ForgeAlarms.EXTRA_ID, Int.MIN_VALUE)
        if (id == Int.MIN_VALUE) return
        ForgeAlarms.onAlarm(context.applicationContext, intent.action, id)
    }
}
