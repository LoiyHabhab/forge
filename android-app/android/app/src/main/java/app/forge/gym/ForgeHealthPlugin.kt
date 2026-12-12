package app.forge.gym

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.health.connect.client.units.Mass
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
import java.time.Instant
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
 *   getSleep({start, end})            -> {nights: [{d: wake day, mins}]}  (longest sleep per wake day)
 *   writeWorkout({id, startEpochMs, endEpochMs, kind, title}) -> {written: true}
 *   writeWeight({id, kg, atEpochMs})  -> {written: true}
 *   openSettings()                    -> {}
 * Write permissions and sleep are separate, opt-in grants (see requestPermission).
 */
@CapacitorPlugin(name = "ForgeHealth")
class ForgeHealthPlugin : Plugin() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    private val readSteps = HealthPermission.getReadPermission(StepsRecord::class)
    private val readWeight = HealthPermission.getReadPermission(WeightRecord::class)
    private val readHeart = HealthPermission.getReadPermission(HeartRateRecord::class)
    private val readSleep = HealthPermission.getReadPermission(SleepSessionRecord::class)
    private val writeExercise = HealthPermission.getWritePermission(ExerciseSessionRecord::class)
    private val writeWeight = HealthPermission.getWritePermission(WeightRecord::class)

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
        ret.put("sleep", perms.contains(readSleep))
        ret.put("writeExercise", perms.contains(writeExercise))
        ret.put("writeWeight", perms.contains(writeWeight))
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
        // Steps are asked for unless {steps: false} (the opt-in extras ask only for what they need).
        val wanted = mutableSetOf<String>()
        if (call.getBoolean("steps", true) == true) wanted.add(readSteps)
        if (call.getBoolean("weight", false) == true) wanted.add(readWeight)
        if (call.getBoolean("heart", false) == true) wanted.add(readHeart)
        if (call.getBoolean("sleep", false) == true) wanted.add(readSleep)
        if (call.getBoolean("writeExercise", false) == true) wanted.add(writeExercise)
        if (call.getBoolean("writeWeight", false) == true) wanted.add(writeWeight)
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

    /** Sleep sessions grouped by the local day they ended; the longest one per day (main sleep, not naps). */
    @PluginMethod
    fun getSleep(call: PluginCall) {
        val (start, end) = dateRange(call) ?: return
        withPermission(call, readSleep, "Sleep") { client ->
            val zone = ZoneId.systemDefault()
            val best = java.util.TreeMap<LocalDate, Long>()
            var pageToken: String? = null
            do {
                val page = client.readRecords(
                    ReadRecordsRequest(
                        recordType = SleepSessionRecord::class,
                        // a night that ends on `start` began the evening before
                        timeRangeFilter = TimeRangeFilter.between(start.minusDays(1).atTime(12, 0), end.plusDays(1).atStartOfDay()),
                        pageSize = 1000,
                        pageToken = pageToken
                    )
                )
                for (r in page.records) {
                    val day = r.endTime.atZone(zone).toLocalDate()
                    if (day.isBefore(start) || day.isAfter(end)) continue
                    var ms = r.endTime.toEpochMilli() - r.startTime.toEpochMilli()
                    for (st in r.stages) {
                        if (st.stage == SleepSessionRecord.STAGE_TYPE_AWAKE || st.stage == SleepSessionRecord.STAGE_TYPE_OUT_OF_BED) {
                            ms -= st.endTime.toEpochMilli() - st.startTime.toEpochMilli()
                        }
                    }
                    val mins = ms / 60_000L
                    if (mins in 1L..1200L && mins > (best[day] ?: 0L)) best[day] = mins
                }
                pageToken = page.pageToken
            } while (pageToken != null)
            val nights = JSArray()
            for ((day, mins) in best) {
                val o = JSObject()
                o.put("d", day.toString())
                o.put("mins", mins)
                nights.put(o)
            }
            val ret = JSObject()
            ret.put("nights", nights)
            call.resolve(ret)
        }
    }

    private fun exerciseType(kind: String?): Int = when (kind) {
        "strength" -> ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING
        "walking" -> ExerciseSessionRecord.EXERCISE_TYPE_WALKING
        "biking" -> ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY
        "running" -> ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL
        "rowing" -> ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE
        "elliptical" -> ExerciseSessionRecord.EXERCISE_TYPE_ELLIPTICAL
        "stairs" -> ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING_MACHINE
        else -> ExerciseSessionRecord.EXERCISE_TYPE_OTHER_WORKOUT
    }

    private fun offsetAt(t: Instant) = ZoneId.systemDefault().rules.getOffset(t)

    /**
     * A finished Forge workout as an exercise session. `id` becomes the clientRecordId, so writing
     * the same workout again replaces it instead of duplicating it.
     */
    @PluginMethod
    fun writeWorkout(call: PluginCall) {
        val id = call.getString("id")
        val startMs = (call.data.opt("startEpochMs") as? Number)?.toLong()
        val endMs = (call.data.opt("endEpochMs") as? Number)?.toLong()
        if (id.isNullOrEmpty() || startMs == null || endMs == null || endMs <= startMs ||
            endMs - startMs > 24L * 3600_000L || endMs > System.currentTimeMillis() + 3600_000L
        ) {
            call.reject("id, startEpochMs and endEpochMs (end after start, max 24 h) are required", "BAD_ARGS")
            return
        }
        val start = Instant.ofEpochMilli(startMs)
        val end = Instant.ofEpochMilli(endMs)
        val title = (call.getString("title") ?: "Workout").take(100)
        val type = exerciseType(call.getString("kind"))
        withPermission(call, writeExercise, "Exercise write") { client ->
            val record = ExerciseSessionRecord(
                startTime = start,
                startZoneOffset = offsetAt(start),
                endTime = end,
                endZoneOffset = offsetAt(end),
                metadata = Metadata.manualEntry(clientRecordId = id.take(100), clientRecordVersion = endMs),
                exerciseType = type,
                title = title
            )
            client.insertRecords(listOf(record))
            call.resolve(JSObject().put("written", true))
        }
    }

    /** A weigh-in logged in Forge. One record per day (`id`), later edits of the same day replace it. */
    @PluginMethod
    fun writeWeight(call: PluginCall) {
        val id = call.getString("id")
        val kg = (call.data.opt("kg") as? Number)?.toDouble()
        val atMs = (call.data.opt("atEpochMs") as? Number)?.toLong()
        if (id.isNullOrEmpty() || kg == null || kg < 20.0 || kg > 500.0 || atMs == null ||
            atMs > System.currentTimeMillis() + 3600_000L
        ) {
            call.reject("id, kg (20-500) and atEpochMs are required", "BAD_ARGS")
            return
        }
        val at = Instant.ofEpochMilli(atMs)
        withPermission(call, writeWeight, "Weight write") { client ->
            val record = WeightRecord(
                time = at,
                zoneOffset = offsetAt(at),
                weight = Mass.kilograms(kg),
                metadata = Metadata.manualEntry(clientRecordId = id.take(100), clientRecordVersion = System.currentTimeMillis())
            )
            client.insertRecords(listOf(record))
            call.resolve(JSObject().put("written", true))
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
