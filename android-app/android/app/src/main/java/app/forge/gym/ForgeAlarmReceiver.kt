package app.forge.gym

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Fires for reminder and one-off alarms set by ForgeAlarms; posts the notification and re-arms. */
class ForgeAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getIntExtra(ForgeAlarms.EXTRA_ID, Int.MIN_VALUE)
        if (id == Int.MIN_VALUE) return
        ForgeAlarms.onAlarm(context.applicationContext, intent.action, id)
    }
}
