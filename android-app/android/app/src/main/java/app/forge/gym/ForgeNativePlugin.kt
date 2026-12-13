package app.forge.gym

import android.Manifest
import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Environment
import android.os.PowerManager
import android.provider.Settings
import android.net.Uri
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.MediaStore
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.FileProvider
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import org.json.JSONObject
import java.io.File
import java.lang.ref.WeakReference

/**
 * Native helpers for the Forge web app: file export/share, notifications, vibration.
 *
 * JS: window.Capacitor.Plugins.ForgeNative (see android-app/README.md for the contract).
 */
@CapacitorPlugin(
    name = "ForgeNative",
    permissions = [
        Permission(alias = ForgeNativePlugin.NOTIFICATIONS, strings = [Manifest.permission.POST_NOTIFICATIONS])
    ]
)
class ForgeNativePlugin : Plugin() {

    private var sawFirstIntent = false

    override fun load() {
        current = WeakReference(this)
        ForgeWear.appAlive = true
        ForgeWear.clearStartPrompt(context)
        try {
            ForgeWear.publish(context, force = true)
        } catch (_: Exception) {
        }
        ForgeAlarms.ensureChannel(context)
        ForgeWorkout.ensureChannel(context)
        // Samsung "force stop" / deep sleep and some updates clear alarms without a boot broadcast:
        // re-arm stored reminders on every app start (idempotent, same request codes).
        try {
            ForgeAlarms.rearmAll(context)
        } catch (_: Exception) {
        }
        try {
            ForgeShortcuts.publish(context)
        } catch (_: Exception) {
        }
        // Re-render widgets on every app start (covers updates and a new day).
        try {
            ForgeWidgets.refreshAll(context)
        } catch (_: Exception) {
        }
    }

    // ---- widgets & launch routes ---------------------------------------------------------

    @PluginMethod
    fun setWidgetData(call: PluginCall) {
        try {
            ForgeWidgets.save(context, JSONObject(call.data.toString()))
            ForgeWear.publish(context)
            call.resolve()
        } catch (e: Exception) {
            call.reject(e.message ?: "Could not update widgets", "WIDGET_ERROR", e)
        }
    }

    /** Route requested by the launching widget tap, returned once. */
    @PluginMethod
    fun getLaunchRoute(call: PluginCall) {
        val ret = JSObject()
        val route = pendingRoute
        pendingRoute = null
        ret.put("route", route ?: JSONObject.NULL)
        call.resolve(ret)
    }

    override fun handleOnNewIntent(intent: Intent) {
        super.handleOnNewIntent(intent)
        val first = !sawFirstIntent
        sawFirstIntent = true
        // Widgets and launcher shortcuts put the route in an extra; forge://route/<path> also works.
        val uri = intent.data
        val uriRoute = uri != null && uri.scheme == "forge" && uri.host == "route"
        val route = intent.getStringExtra(ForgeWidgets.EXTRA_ROUTE) ?: if (uriRoute) uri?.path else null
        // Remove it so an activity re-creation with the same intent doesn't replay it.
        intent.removeExtra(ForgeWidgets.EXTRA_ROUTE)
        if (uriRoute) intent.data = null
        if (route.isNullOrEmpty()) return
        if (!first && hasListeners("route")) {
            val data = JSObject()
            data.put("route", route)
            notifyListeners("route", data)
        } else {
            pendingRoute = route
        }
    }

    internal fun hasJsListener(name: String): Boolean = hasListeners(name)

    internal fun emitEvent(name: String, data: JSObject) {
        if (hasListeners(name)) notifyListeners(name, data)
    }

    override fun handleOnDestroy() {
        super.handleOnDestroy()
        if (current?.get() === this) {
            ForgeWear.appAlive = false
            try {
                ForgeWear.publish(context, force = true)
            } catch (_: Exception) {
            }
        }
    }

    // ---- workout notification (phone + watch) --------------------------------------------

    private fun workout(call: PluginCall) {
        val spec = JSONObject(call.data.toString())
        val shown = ForgeWorkout.show(context, ForgeWorkout.Spec.from(spec))
        ForgeWear.setWorkout(context, spec) // Forge watch app (works even if notifications are off)
        val ret = JSObject()
        ret.put("shown", shown)
        call.resolve(ret)
    }

    @PluginMethod
    fun showWorkout(call: PluginCall) = workout(call)

    @PluginMethod
    fun updateWorkout(call: PluginCall) = workout(call)

    @PluginMethod
    fun hideWorkout(call: PluginCall) {
        ForgeWorkout.hide(context)
        ForgeWear.setWorkout(context, null)
        call.resolve()
    }

    @PluginMethod
    fun consumeActions(call: PluginCall) {
        val ret = JSObject()
        ret.put("actions", JSArray(ForgeWorkout.consume(context).toString()))
        call.resolve(ret)
    }

    // ---- Forge watch app (Wear OS, see ForgeWear.kt) ------------------------------------

    /** {available, connected, watchName, appInstalled, reason?} */
    @PluginMethod
    fun getWatchStatus(call: PluginCall) {
        ForgeWear.status(context) { call.resolve(it) }
    }

    /** Re-sends the current state to the watch now. */
    @PluginMethod
    fun syncWatch(call: PluginCall) {
        ForgeWear.publish(context, force = true)
        call.resolve()
    }

    /** Quick-log widget taps (e.g. +250 ml water) since the last call, oldest first; clears the queue. */
    @PluginMethod
    fun consumeQuickActions(call: PluginCall) {
        val ret = JSObject()
        ret.put("actions", JSArray(ForgeQuick.consume(context).toString()))
        ForgeWear.clearStartPrompt(context) // a queued watch "Start" (if any) is being applied now
        call.resolve(ret)
    }

    // ---- files ---------------------------------------------------------------------------

    private fun safeName(raw: String?): String {
        val cleaned = (raw ?: "").replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001F]"), "_").trim().trimStart('.')
        return cleaned.ifEmpty { "forge-export.txt" }.take(120)
    }

    /** File contents: UTF-8 `text`, or binary data (e.g. a JPEG/PNG) as `base64`. Rejects the call when neither is valid. */
    private fun payload(call: PluginCall): ByteArray? {
        val b64 = call.getString("base64")
        if (b64 != null) {
            return try {
                android.util.Base64.decode(b64, android.util.Base64.DEFAULT)
            } catch (e: IllegalArgumentException) {
                call.reject("base64 is not valid", "BAD_ARGS")
                null
            }
        }
        val text = call.getString("text")
        if (text == null) {
            call.reject("text or base64 is required", "BAD_ARGS")
            return null
        }
        return text.toByteArray(Charsets.UTF_8)
    }

    @PluginMethod
    fun saveFile(call: PluginCall) {
        val name = safeName(call.getString("name"))
        val mime = call.getString("mime") ?: "text/plain"
        val bytes = payload(call) ?: return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val resolver = context.contentResolver
                val values = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                    put(MediaStore.MediaColumns.MIME_TYPE, mime)
                    put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                    put(MediaStore.MediaColumns.IS_PENDING, 1)
                }
                val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: throw IllegalStateException("MediaStore insert failed")
                try {
                    resolver.openOutputStream(uri)?.use { it.write(bytes) }
                        ?: throw IllegalStateException("Could not open output stream")
                    values.clear()
                    values.put(MediaStore.MediaColumns.IS_PENDING, 0)
                    resolver.update(uri, values, null, null)
                } catch (e: Exception) {
                    resolver.delete(uri, null, null)
                    throw e
                }
                // MediaStore may rename on conflict ("name (1).csv"); report the real name.
                var finalName = name
                resolver.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                    if (c.moveToFirst()) finalName = c.getString(0) ?: name
                }
                val ret = JSObject()
                ret.put("saved", true)
                ret.put("path", "${Environment.DIRECTORY_DOWNLOADS}/$finalName")
                call.resolve(ret)
            } else {
                val dir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
                    ?: File(context.filesDir, "exports")
                dir.mkdirs()
                val file = File(dir, name)
                file.writeBytes(bytes)
                val ret = JSObject()
                ret.put("saved", true)
                ret.put("path", file.absolutePath)
                call.resolve(ret)
            }
        } catch (e: Exception) {
            call.reject(e.message ?: "Could not save file", "IO_ERROR", e)
        }
    }

    /**
     * Delete older copies of files this app saved to Downloads whose name starts with `prefix`,
     * keeping the newest `keep`. Only touches files this app created (MediaStore owner scoping on Q+,
     * the app-private Downloads dir below Q). Used to keep the last 3 automatic weekly backups.
     */
    @PluginMethod
    fun pruneFiles(call: PluginCall) {
        val prefix = safeName(call.getString("prefix"))
        val keep = (call.getInt("keep") ?: 3).coerceIn(1, 20)
        if (prefix.length < 6) {
            call.reject("prefix too short", "BAD_ARGS")
            return
        }
        try {
            var deleted = 0
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val resolver = context.contentResolver
                val uri = MediaStore.Downloads.EXTERNAL_CONTENT_URI
                val found = mutableListOf<Pair<Long, Long>>() // id, date added
                resolver.query(
                    uri,
                    arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DATE_ADDED, MediaStore.MediaColumns.DISPLAY_NAME),
                    "${MediaStore.MediaColumns.DISPLAY_NAME} LIKE ?",
                    arrayOf(prefix.replace("%", "") + "%"),
                    null
                )?.use { c ->
                    // LIKE treats "_" as a wildcard: confirm the real prefix before counting a file
                    while (c.moveToNext()) if ((c.getString(2) ?: "").startsWith(prefix)) found.add(c.getLong(0) to c.getLong(1))
                }
                found.sortedByDescending { it.second }.drop(keep).forEach { (id, _) ->
                    try {
                        deleted += resolver.delete(android.content.ContentUris.withAppendedId(uri, id), null, null)
                    } catch (_: Exception) {
                    }
                }
            } else {
                val dir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
                dir?.listFiles { f -> f.isFile && f.name.startsWith(prefix) }
                    ?.sortedByDescending { it.lastModified() }?.drop(keep)
                    ?.forEach { if (it.delete()) deleted++ }
            }
            val ret = JSObject()
            ret.put("deleted", deleted)
            call.resolve(ret)
        } catch (e: Exception) {
            call.reject(e.message ?: "Could not prune files", "IO_ERROR", e)
        }
    }

    @PluginMethod
    fun shareFile(call: PluginCall) {
        val name = safeName(call.getString("name"))
        val mime = call.getString("mime") ?: "text/plain"
        val bytes = payload(call) ?: return
        try {
            val dir = File(context.cacheDir, "shared")
            dir.mkdirs()
            // Earlier shares (photos, backups) are only needed while the receiving app reads them.
            val dayAgo = System.currentTimeMillis() - 24L * 3600_000L
            dir.listFiles()?.forEach { if (it.isFile && it.lastModified() < dayAgo) it.delete() }
            val file = File(dir, name)
            file.writeBytes(bytes)
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
            val send = Intent(Intent.ACTION_SEND).apply {
                type = mime
                putExtra(Intent.EXTRA_STREAM, uri)
                putExtra(Intent.EXTRA_SUBJECT, name)
                clipData = ClipData.newRawUri(name, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = Intent.createChooser(send, null)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            activity.runOnUiThread {
                try {
                    activity.startActivity(chooser)
                    call.resolve(JSObject().put("shared", true))
                } catch (e: Exception) {
                    call.reject(e.message ?: "Could not open share sheet", "SHARE_ERROR", e)
                }
            }
        } catch (e: Exception) {
            call.reject(e.message ?: "Could not share file", "IO_ERROR", e)
        }
    }

    // ---- notifications -------------------------------------------------------------------

    private fun notificationsEnabled(): Boolean =
        NotificationManagerCompat.from(context).areNotificationsEnabled()

    private fun granted(value: Boolean): JSObject = JSObject().put("granted", value)

    @PluginMethod
    fun hasNotificationPermission(call: PluginCall) {
        call.resolve(granted(notificationsEnabled()))
    }

    @PluginMethod
    fun requestNotificationPermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            getPermissionState(NOTIFICATIONS) == PermissionState.GRANTED
        ) {
            call.resolve(granted(notificationsEnabled()))
            return
        }
        requestPermissionForAlias(NOTIFICATIONS, call, "onNotificationPermission")
    }

    @PermissionCallback
    fun onNotificationPermission(call: PluginCall?) {
        if (call == null) return
        call.resolve(granted(getPermissionState(NOTIFICATIONS) == PermissionState.GRANTED && notificationsEnabled()))
    }

    @PluginMethod
    fun scheduleReminders(call: PluginCall) {
        val arr = call.getArray("reminders")
        if (arr == null) {
            call.reject("reminders array is required", "BAD_ARGS")
            return
        }
        try {
            val list = ArrayList<ForgeAlarms.Reminder>()
            for (i in 0 until arr.length()) {
                val o: JSONObject = arr.getJSONObject(i)
                if (!o.has("id") || !o.has("hour")) {
                    call.reject("each reminder needs id and hour", "BAD_ARGS")
                    return
                }
                list.add(ForgeAlarms.Reminder.fromJson(o))
            }
            if (list.map { it.id }.toSet().size != list.size) {
                call.reject("reminder ids must be unique", "BAD_ARGS")
                return
            }
            ForgeAlarms.replaceReminders(context, list)
            val ret = JSObject()
            ret.put("scheduled", list.size)
            call.resolve(ret)
        } catch (e: Exception) {
            call.reject(e.message ?: "Could not schedule reminders", "BAD_ARGS", e)
        }
    }

    @PluginMethod
    fun cancelReminders(call: PluginCall) {
        ForgeAlarms.cancelReminders(context)
        call.resolve()
    }

    @PluginMethod
    fun notifyAt(call: PluginCall) {
        val id = (call.data.opt("id") as? Number)?.toInt()
        val at = (call.data.opt("atEpochMs") as? Number)?.toLong()
        if (id == null || at == null) {
            call.reject("id and atEpochMs are required", "BAD_ARGS")
            return
        }
        ForgeAlarms.scheduleOneOff(
            context,
            ForgeAlarms.OneOff(id, at, call.getString("title") ?: "Forge", call.getString("body") ?: "")
        )
        call.resolve()
    }

    @PluginMethod
    fun cancelNotify(call: PluginCall) {
        val id = (call.data.opt("id") as? Number)?.toInt()
        if (id == null) {
            call.reject("id is required", "BAD_ARGS")
            return
        }
        ForgeAlarms.cancelOneOff(context, id)
        call.resolve()
    }

    /**
     * Everything that can silently stop reminders / rest-timer alerts on Android 12-14:
     * notification permission, the reminders channel, exact alarms and battery optimisation.
     */
    @PluginMethod
    fun getReminderHealth(call: PluginCall) {
        val ret = JSObject()
        ret.put("notifications", notificationsEnabled())
        ret.put("channel", ForgeAlarms.channelEnabled(context))
        ret.put("exactAlarms", ForgeAlarms.canExact(context))
        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
        ret.put("battery", pm?.isIgnoringBatteryOptimizations(context.packageName) ?: true)
        ret.put("samsung", Build.MANUFACTURER.equals("samsung", ignoreCase = true))
        ret.put("sdk", Build.VERSION.SDK_INT)
        call.resolve(ret)
    }

    /** Opens a system settings screen: notifications | channel | exactAlarm | battery | app. */
    @PluginMethod
    fun openSystemSettings(call: PluginCall) {
        val pkg = context.packageName
        val pkgUri = Uri.parse("package:$pkg")
        val appDetails = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkgUri)
        val tries = ArrayList<Intent>()
        when (call.getString("target") ?: "app") {
            "notifications" -> tries.add(
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg)
            )
            "channel" -> {
                tries.add(
                    Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, pkg)
                        .putExtra(Settings.EXTRA_CHANNEL_ID, ForgeAlarms.CHANNEL_ID)
                )
                tries.add(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg))
            }
            "exactAlarm" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                tries.add(Intent("android.settings.REQUEST_SCHEDULE_EXACT_ALARM", pkgUri))
            }
            "battery" -> {
                // Direct "Allow Forge to run in the background?" dialog (sideloaded app, permission declared).
                tries.add(Intent("android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS", pkgUri))
                tries.add(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            }
        }
        tries.add(appDetails)
        for (i in tries) {
            try {
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                activity.startActivity(i)
                call.resolve(JSObject().put("opened", true))
                return
            } catch (_: Exception) {
            }
        }
        call.resolve(JSObject().put("opened", false))
    }

    // ---- vibration -----------------------------------------------------------------------

    @PluginMethod
    fun vibrate(call: PluginCall) {
        val arr = call.getArray("pattern")
        val ms = ArrayList<Long>()
        if (arr != null) {
            for (i in 0 until arr.length()) ms.add(arr.optLong(i, 0L).coerceIn(0L, 10_000L))
        } else {
            // navigator.vibrate(200) style single duration
            (call.data.opt("pattern") as? Number)?.let { ms.add(it.toLong().coerceIn(0L, 10_000L)) }
        }
        if (ms.isEmpty()) ms.add(200L)
        val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
        if (vibrator == null || !vibrator.hasVibrator()) {
            call.resolve(JSObject().put("vibrated", false))
            return
        }
        // Same meaning as navigator.vibrate: [on, off, on, ...]; Android's waveform starts with "off".
        val timings = LongArray(ms.size + 1)
        for (i in ms.indices) timings[i + 1] = ms[i]
        // createWaveform throws for an all-zero pattern (e.g. navigator.vibrate(0) semantics = stop).
        if (timings.all { it == 0L }) {
            vibrator.cancel()
            call.resolve(JSObject().put("vibrated", false))
            return
        }
        try {
            vibrator.vibrate(VibrationEffect.createWaveform(timings, -1))
            call.resolve(JSObject().put("vibrated", true))
        } catch (e: Exception) {
            call.resolve(JSObject().put("vibrated", false))
        }
    }

    companion object {
        const val NOTIFICATIONS = "notifications"

        @Volatile
        private var current: WeakReference<ForgeNativePlugin>? = null

        @Volatile
        private var pendingRoute: String? = null

        /** Like [emit], but reports whether a JS listener received it. */
        fun emitIfListening(name: String, data: JSObject): Boolean {
            val plugin = current?.get() ?: return false
            return try {
                if (!plugin.hasJsListener(name)) false else {
                    plugin.emitEvent(name, data)
                    true
                }
            } catch (_: Exception) {
                false
            }
        }

        /** Sends an event to JS if the app (bridge) is alive and listening; otherwise a no-op. */
        fun emit(name: String, data: JSObject) {
            val plugin = current?.get() ?: return
            try {
                plugin.emitEvent(name, data)
            } catch (_: Exception) {
            }
        }
    }
}
