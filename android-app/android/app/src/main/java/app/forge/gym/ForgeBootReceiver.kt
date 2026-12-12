package app.forge.gym

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Alarms do not survive a reboot, an app update or a force stop; re-create them from SharedPreferences.
 * Widgets are re-rendered too, so a new day / time zone shows as "open Forge" instead of stale data.
 */
class ForgeBootReceiver : BroadcastReceiver() {
    companion object {
        /** AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED (API 31): re-arm as exact. */
        private const val ACTION_EXACT_ALARM_STATE = "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED"
    }

    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED,
            Intent.ACTION_TIMEZONE_CHANGED,
            Intent.ACTION_TIME_CHANGED,
            ACTION_EXACT_ALARM_STATE -> {
                ForgeAlarms.rearmAll(context.applicationContext)
                try {
                    ForgeWidgets.refreshAll(context.applicationContext)
                } catch (_: Exception) {
                }
            }
        }
    }
}
