package app.forge.gym

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.ReadRecordsRequest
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
import java.time.ZoneId
import java.time.format.DateTimeParseException
import java.time.temporal.ChronoUnit

/**
 * Exposes Health Connect data (steps, weight, heart rate) to the Forge web app.
 *
 * JS: window.Capacitor.Plugins.ForgeHealth
 *   isAvailable()                     -> {available, status: 'available'|'not_installed'|'update_required'|'unsupported'}
 *   hasPermission()                   -> {granted (steps), weight, heart}
 *   requestPermission({weight?, heart?}) -> {granted, weight, heart[, status]}
 *   getSteps({start, end})            -> {days: [{d: 'YYYY-MM-DD', steps}]}  (every local day, inclusive)
 *   getWeight({start, end})           -> {records: [{d, kg}]}  (latest per local day, days with data only)
 *   getHeartRate({start, end})        -> {days: [{d, avg, min, max}]}  (days with data only)
 *   openSettings()                    -> {}
 */
@CapacitorPlugin(name = "ForgeHealth")
class ForgeHealthPlugin : Plugin() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    private val readSteps = HealthPermission.getReadPermission(StepsRecord::class)
    private val readWeight = HealthPermission.getReadPermission(WeightRecord::class)
    private val readHeart = HealthPermission.getReadPermission(HeartRateRecord::class)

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

    /** Which permissions are granted: {granted (steps), weight, heart}. */
    private fun permissionResult(perms: Set<String>): JSObject {
        val ret = JSObject()
        ret.put("granted", perms.contains(readSteps))
        ret.put("weight", perms.contains(readWeight))
        ret.put("heart", perms.contains(readHeart))
        return ret
    }

    @PluginMethod
    fun hasPermission(call: PluginCall) {
        val client = clientOrNull()
        if (client == null) {
            call.resolve(permissionResult(emptySet()))
            return
        }
        scope.launch {
            try {
                call.resolve(permissionResult(client.permissionController.getGrantedPermissions()))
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
            val ret = permissionResult(emptySet())
            ret.put("status", name)
            call.resolve(ret)
            return
        }
        val client = clientOrNull()
        if (client == null) {
            val ret = permissionResult(emptySet())
            ret.put("status", "unsupported")
            call.resolve(ret)
            return
        }
        val wanted = mutableSetOf(readSteps)
        if (call.getBoolean("weight", false) == true) wanted.add(readWeight)
        if (call.getBoolean("heart", false) == true) wanted.add(readHeart)
        scope.launch {
            try {
                val have = client.permissionController.getGrantedPermissions()
                if (have.containsAll(wanted)) {
                    call.resolve(permissionResult(have))
                    return@launch
                }
                val intent = permissionContract.createIntent(context, wanted)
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
        // The result intent is not always complete; ask Health Connect for the full picture.
        val client = clientOrNull()
        if (client == null) {
            call.resolve(permissionResult(parsed))
            return
        }
        scope.launch {
            try {
                call.resolve(permissionResult(client.permissionController.getGrantedPermissions() + parsed))
            } catch (e: Exception) {
                call.resolve(permissionResult(parsed))
            }
        }
    }

    /** Parses {start, end} (YYYY-MM-DD, inclusive) or rejects the call and returns null. */
    private fun dateRange(call: PluginCall): Pair<LocalDate, LocalDate>? {
        val startStr = call.getString("start")
        val endStr = call.getString("end")
        if (startStr == null || endStr == null) {
            call.reject("start and end (YYYY-MM-DD) are required", "BAD_ARGS")
            return null
        }
        val start: LocalDate
        val end: LocalDate
        try {
            start = LocalDate.parse(startStr)
            end = LocalDate.parse(endStr)
        } catch (e: DateTimeParseException) {
            call.reject("Dates must be YYYY-MM-DD", "BAD_ARGS")
            return null
        }
        if (end.isBefore(start)) {
            call.reject("end must not be before start", "BAD_ARGS")
            return null
        }
        if (ChronoUnit.DAYS.between(start, end) + 1 > MAX_DAYS) {
            call.reject("Range too long (max $MAX_DAYS days)", "BAD_ARGS")
            return null
        }
        return start to end
    }

    /**
     * Common wrapper: checks availability and [permission], then runs [block] on the main
     * dispatcher (Health Connect calls are suspend functions and do their own IO).
     */
    private fun withPermission(
        call: PluginCall,
        permission: String,
        label: String,
        block: suspend (HealthConnectClient) -> Unit
    ) {
        val client = clientOrNull()
        if (client == null) {
            call.reject("Health Connect is not available", "UNAVAILABLE")
            return
        }
        scope.launch {
            try {
                if (!client.permissionController.getGrantedPermissions().contains(permission)) {
                    call.reject("$label permission not granted", "PERMISSION_DENIED")
                    return@launch
                }
                block(client)
            } catch (e: SecurityException) {
                call.reject("$label permission not granted", "PERMISSION_DENIED", e)
            } catch (e: Exception) {
                call.reject(e.message ?: "Failed to read $label", "HEALTH_ERROR", e)
            }
        }
    }

    // LocalDateTime range => Health Connect slices by the device's local calendar days.
    private fun localRange(start: LocalDate, end: LocalDate): TimeRangeFilter =
        TimeRangeFilter.between(start.atStartOfDay(), end.plusDays(1).atStartOfDay())

    @PluginMethod
    fun getSteps(call: PluginCall) {
        val (start, end) = dateRange(call) ?: return
        withPermission(call, readSteps, "Steps") { client ->
            val response = client.aggregateGroupByPeriod(
                AggregateGroupByPeriodRequest(
                    metrics = setOf(StepsRecord.COUNT_TOTAL),
                    timeRangeFilter = localRange(start, end),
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
        }
    }

    @PluginMethod
    fun getWeight(call: PluginCall) {
        val (start, end) = dateRange(call) ?: return
        withPermission(call, readWeight, "Weight") { client ->
            val zone = ZoneId.systemDefault()
            // Latest record per local day.
            val latest = java.util.TreeMap<LocalDate, WeightRecord>()
            var pageToken: String? = null
            do {
                val page = client.readRecords(
                    ReadRecordsRequest(
                        recordType = WeightRecord::class,
                        timeRangeFilter = localRange(start, end),
                        pageSize = 1000,
                        pageToken = pageToken
                    )
                )
                for (r in page.records) {
                    val day = r.time.atZone(zone).toLocalDate()
                    if (day.isBefore(start) || day.isAfter(end)) continue
                    val prev = latest[day]
                    if (prev == null || r.time.isAfter(prev.time)) latest[day] = r
                }
                pageToken = page.pageToken
            } while (pageToken != null)
            val records = JSArray()
            for ((day, r) in latest) {
                val o = JSObject()
                o.put("d", day.toString())
                o.put("kg", Math.round(r.weight.inKilograms * 100.0) / 100.0)
                records.put(o)
            }
            val ret = JSObject()
            ret.put("records", records)
            call.resolve(ret)
        }
    }

    @PluginMethod
    fun getHeartRate(call: PluginCall) {
        val (start, end) = dateRange(call) ?: return
        withPermission(call, readHeart, "Heart rate") { client ->
            val response = client.aggregateGroupByPeriod(
                AggregateGroupByPeriodRequest(
                    metrics = setOf(HeartRateRecord.BPM_AVG, HeartRateRecord.BPM_MIN, HeartRateRecord.BPM_MAX),
                    timeRangeFilter = localRange(start, end),
                    timeRangeSlicer = Period.ofDays(1)
                )
            )
            val days = JSArray()
            for (bucket in response.sortedBy { it.startTime }) {
                val avg = bucket.result[HeartRateRecord.BPM_AVG] ?: continue
                val o = JSObject()
                o.put("d", bucket.startTime.toLocalDate().toString())
                o.put("avg", avg)
                o.put("min", bucket.result[HeartRateRecord.BPM_MIN] ?: avg)
                o.put("max", bucket.result[HeartRateRecord.BPM_MAX] ?: avg)
                days.put(o)
            }
            val ret = JSObject()
            ret.put("days", days)
            call.resolve(ret)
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
