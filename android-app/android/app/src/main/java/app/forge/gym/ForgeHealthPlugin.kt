package app.forge.gym

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.Period
import java.time.format.DateTimeParseException
import java.time.temporal.ChronoUnit

/**
 * Exposes daily step counts from Android Health Connect to the Forge web app.
 *
 * JS: window.Capacitor.Plugins.ForgeHealth
 *   isAvailable()          -> {available, status: 'available'|'not_installed'|'update_required'|'unsupported'}
 *   hasPermission()        -> {granted}
 *   requestPermission()    -> {granted[, status]}
 *   getSteps({start, end}) -> {days: [{d: 'YYYY-MM-DD', steps}]}  (local calendar days, inclusive)
 *   openSettings()         -> {}
 */
@CapacitorPlugin(name = "ForgeHealth")
class ForgeHealthPlugin : Plugin() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    private val readSteps = HealthPermission.getReadPermission(StepsRecord::class)

    private val permissionContract = PermissionController.createRequestPermissionResultContract()

    override fun handleOnDestroy() {
        scope.cancel()
        super.handleOnDestroy()
    }

    // ---- helpers -------------------------------------------------------------------------

    private fun sdkStatus(): Int = try {
        HealthConnectClient.getSdkStatus(context)
    } catch (e: Exception) {
        HealthConnectClient.SDK_UNAVAILABLE
    }

    private fun statusName(status: Int): String = when (status) {
        HealthConnectClient.SDK_AVAILABLE -> "available"
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update_required"
        else -> {
            // Health Connect is an installable app on Android 9-13 and part of the OS on 14+.
            // Below Android 9, or when the OS build has no Health Connect, it cannot be used at all.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
                Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE
            ) "not_installed" else "unsupported"
        }
    }

    private fun clientOrNull(): HealthConnectClient? =
        if (sdkStatus() == HealthConnectClient.SDK_AVAILABLE) {
            try {
                HealthConnectClient.getOrCreate(context)
            } catch (e: Exception) {
                null
            }
        } else null

    private fun granted(value: Boolean): JSObject = JSObject().apply { put("granted", value) }

    private fun openPlayStore() {
        val market = Intent(
            Intent.ACTION_VIEW,
            Uri.parse("market://details?id=$HC_PACKAGE&url=healthconnect%3A%2F%2Fonboarding")
        ).apply {
            setPackage("com.android.vending")
            putExtra("overlay", true)
            putExtra("callerId", context.packageName)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            activity.startActivity(market)
        } catch (e: ActivityNotFoundException) {
            try {
                activity.startActivity(
                    Intent(
                        Intent.ACTION_VIEW,
                        Uri.parse("https://play.google.com/store/apps/details?id=$HC_PACKAGE")
                    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
            } catch (_: Exception) {
            }
        }
    }

    // ---- plugin methods ------------------------------------------------------------------

    @PluginMethod
    fun isAvailable(call: PluginCall) {
        val status = sdkStatus()
        val ret = JSObject()
        ret.put("available", status == HealthConnectClient.SDK_AVAILABLE)
        ret.put("status", statusName(status))
        call.resolve(ret)
    }

    @PluginMethod
    fun hasPermission(call: PluginCall) {
        val client = clientOrNull()
        if (client == null) {
            call.resolve(granted(false))
            return
        }
        scope.launch {
            try {
                val perms = client.permissionController.getGrantedPermissions()
                call.resolve(granted(perms.contains(readSteps)))
            } catch (e: Exception) {
                call.reject(e.message ?: "Failed to read Health Connect permissions", "HEALTH_ERROR", e)
            }
        }
    }

    @PluginMethod
    fun requestPermission(call: PluginCall) {
        val status = sdkStatus()
        if (status != HealthConnectClient.SDK_AVAILABLE) {
            val name = statusName(status)
            if (name == "not_installed" || name == "update_required") openPlayStore()
            val ret = granted(false)
            ret.put("status", name)
            call.resolve(ret)
            return
        }
        val client = clientOrNull()
        if (client == null) {
            val ret = granted(false)
            ret.put("status", "unsupported")
            call.resolve(ret)
            return
        }
        scope.launch {
            try {
                if (client.permissionController.getGrantedPermissions().contains(readSteps)) {
                    call.resolve(granted(true))
                    return@launch
                }
                val intent = permissionContract.createIntent(context, setOf(readSteps))
                startActivityForResult(call, intent, "onPermissionResult")
            } catch (e: Exception) {
                call.reject(e.message ?: "Failed to request Health Connect permission", "HEALTH_ERROR", e)
            }
        }
    }

    @ActivityCallback
    fun onPermissionResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        // startActivityForResult saved the call on the bridge; drop that reference (the call stays usable).
        bridge.releaseCall(call)
        val parsed: Set<String> = try {
            permissionContract.parseResult(result.resultCode, result.data)
        } catch (e: Exception) {
            emptySet()
        }
        if (parsed.contains(readSteps)) {
            call.resolve(granted(true))
            return
        }
        // The result intent is not always populated; ask Health Connect directly.
        val client = clientOrNull()
        if (client == null) {
            call.resolve(granted(false))
            return
        }
        scope.launch {
            try {
                call.resolve(granted(client.permissionController.getGrantedPermissions().contains(readSteps)))
            } catch (e: Exception) {
                call.resolve(granted(false))
            }
        }
    }

    @PluginMethod
    fun getSteps(call: PluginCall) {
        val startStr = call.getString("start")
        val endStr = call.getString("end")
        if (startStr == null || endStr == null) {
            call.reject("start and end (YYYY-MM-DD) are required", "BAD_ARGS")
            return
        }
        val start: LocalDate
        val end: LocalDate
        try {
            start = LocalDate.parse(startStr)
            end = LocalDate.parse(endStr)
        } catch (e: DateTimeParseException) {
            call.reject("Dates must be YYYY-MM-DD", "BAD_ARGS")
            return
        }
        if (end.isBefore(start)) {
            call.reject("end must not be before start", "BAD_ARGS")
            return
        }
        val dayCount = ChronoUnit.DAYS.between(start, end) + 1
        if (dayCount > MAX_DAYS) {
            call.reject("Range too long (max $MAX_DAYS days)", "BAD_ARGS")
            return
        }
        val client = clientOrNull()
        if (client == null) {
            call.reject("Health Connect is not available", "UNAVAILABLE")
            return
        }
        scope.launch {
            try {
                if (!client.permissionController.getGrantedPermissions().contains(readSteps)) {
                    call.reject("Steps permission not granted", "PERMISSION_DENIED")
                    return@launch
                }
                // LocalDateTime range => buckets follow the device's local calendar days.
                val response = client.aggregateGroupByPeriod(
                    AggregateGroupByPeriodRequest(
                        metrics = setOf(StepsRecord.COUNT_TOTAL),
                        timeRangeFilter = TimeRangeFilter.between(
                            start.atStartOfDay(),
                            end.plusDays(1).atStartOfDay()
                        ),
                        timeRangeSlicer = Period.ofDays(1)
                    )
                )
                val byDay = HashMap<LocalDate, Long>()
                for (bucket in response) {
                    val steps = bucket.result[StepsRecord.COUNT_TOTAL] ?: 0L
                    val day = bucket.startTime.toLocalDate()
                    byDay[day] = (byDay[day] ?: 0L) + steps
                }
                val days = JSArray()
                var d = start
                while (!d.isAfter(end)) {
                    val o = JSObject()
                    o.put("d", d.toString())
                    o.put("steps", byDay[d] ?: 0L)
                    days.put(o)
                    d = d.plusDays(1)
                }
                val ret = JSObject()
                ret.put("days", days)
                call.resolve(ret)
            } catch (e: SecurityException) {
                call.reject("Steps permission not granted", "PERMISSION_DENIED", e)
            } catch (e: Exception) {
                call.reject(e.message ?: "Failed to read steps", "HEALTH_ERROR", e)
            }
        }
    }

    @PluginMethod
    fun openSettings(call: PluginCall) {
        val actions = buildList {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                add("android.health.connect.action.HEALTH_HOME_SETTINGS")
            }
            add(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS)
        }
        for (action in actions) {
            try {
                activity.startActivity(Intent(action))
                call.resolve()
                return
            } catch (_: ActivityNotFoundException) {
            } catch (_: SecurityException) {
            }
        }
        if (sdkStatus() != HealthConnectClient.SDK_AVAILABLE) {
            openPlayStore()
            call.resolve()
            return
        }
        call.reject("Could not open Health Connect settings", "UNAVAILABLE")
    }

    companion object {
        const val HC_PACKAGE = "com.google.android.apps.healthdata"
        const val MAX_DAYS = 400L
    }
}
