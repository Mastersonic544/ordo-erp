package com.ordo.owner

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.PersistableBundle
import com.google.firebase.Timestamp
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.Source
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.Date

internal data class DailySummary(val gross: Long, val collected: Long, val sales: Int, val lowStock: Int, val profit: Long?, val missingCostReceipts: Int, val salesByStore: Map<String, Long>, val salesByPeriod: List<Map<String, Long>>)

internal suspend fun Store.dailySummary(day: LocalDate, zone: ZoneId, monthly: Boolean = false, storeId: String? = null): DailySummary = coroutineScope {
    val first = if(monthly) day.withDayOfMonth(1) else day
    val next = if(monthly) first.plusMonths(1) else first.plusDays(1)
    val start = Timestamp(Date.from(first.atStartOfDay(zone).toInstant()))
    val end = Timestamp(Date.from(next.atStartOfDay(zone).toInstant()))
    suspend fun records(group: String) =
        list(group).whereGreaterThanOrEqualTo("createdAt", start).whereLessThan("createdAt", end).get(Source.SERVER).await().documents
    val sales = async { records("sales") }
    val payments = async { records("payments") }
    val counts = async { records("stockCounts") }
    val allReceipts = sales.await()
    val receipts = if(storeId==null) allReceipts else allReceipts.filter { it.text("store").ifEmpty{"main"} == storeId }
    val receiptStores = allReceipts.associate { it.id to it.text("store").ifEmpty{"main"} }
    val cashCollected = payments.await().map { payment -> async {
        if(storeId==null) payment.num("amount") else {
            val receiptId=payment.text("saleId").ifEmpty{payment.id}
            val saleStore=receiptStores[receiptId] ?: ref("sales",receiptId).get(Source.SERVER).await().text("store").ifEmpty{"main"}
            if(saleStore==storeId) payment.num("amount") else 0L
        }
    }}.sumOf { it.await() }
    val costed=receipts.map { it.saleItems() }.filter { lines->lines.all { it["costRef"] is String } }
    val missingCostReceipts=receipts.size-costed.size
    val lines=costed.flatten()
    val profit=if(missingCostReceipts>0&&lines.isEmpty()) null else {
        val costs=lines.map { it["costRef"] as String }.distinct().map { id ->
            async { id to ref("stockCosts",id).get(Source.SERVER).await().getLong("unitCost") }
        }.map { it.await() }.toMap()
        if(costs.values.any { it==null }) null else lines.sumOf { line ->
            val unitPrice=(line["price"] as Number).toLong()
            val vatAmount=(line["vatAmount"] as? Number)?.toLong() ?: 0
            (unitPrice-costs.getValue(line["costRef"] as String)!!)*(line["quantity"] as Number).toLong()-vatAmount
        }
    }
    DailySummary(receipts.sumOf { it.num("total") }, cashCollected, receipts.size,
        receipts.sumOf { sale -> sale.saleItems().count { it["low"] == true } } + counts.await().count { it.flag("low") && (storeId==null||it.text("store").ifEmpty{"main"}==storeId) },profit,missingCostReceipts,
        receipts.groupingBy { it.text("store").ifEmpty{"main"} }.fold(0L) { sum, receipt -> sum+receipt.num("total") },
        receipts.fold(List(if(monthly) first.lengthOfMonth() else 24){mutableMapOf<String,Long>()}) { bins, receipt ->
            val stamp=Instant.ofEpochMilli(receipt.millis()).atZone(zone)
            val bin=bins[if(monthly) stamp.dayOfMonth-1 else stamp.hour]
            val location=receipt.text("store").ifEmpty{"main"}
            bin[location]=(bin[location]?:0L)+receipt.num("total")
            bins
        })
}

internal fun notificationsAllowed(context: Context): Boolean =
    context.getSystemService(NotificationManager::class.java).areNotificationsEnabled() &&
        (Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)

internal fun showOwnerNotification(context: Context, id: Int, channel: String, title: String, body: String) {
    if (!notificationsAllowed(context)) return
    val manager = context.getSystemService(NotificationManager::class.java)
    val name = if (channel == "stock") "Stock alerts" else "Morning summaries"
    manager.createNotificationChannel(NotificationChannel(channel, name, NotificationManager.IMPORTANCE_DEFAULT))
    val open = PendingIntent.getActivity(context, 0,
        Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE)
    val redacted = Notification.Builder(context, channel).setSmallIcon(R.drawable.ic_stock)
        .setContentTitle(title).setContentText("Open ORDO for details.").build()
    val notification = Notification.Builder(context, channel).setSmallIcon(R.drawable.ic_stock)
        .setContentTitle(title).setContentText(body).setStyle(Notification.BigTextStyle().bigText(body))
        .setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(redacted)
        .setContentIntent(open).setAutoCancel(true).build()
    manager.notify(id, notification)
}

private const val MORNING_JOB = 8130

internal fun scheduleMorningSummary(context: Context, store: Store, zone: ZoneId) {
    val scheduler = context.getSystemService(JobScheduler::class.java)
    val current = scheduler.getPendingJob(MORNING_JOB)?.extras
    if (current?.getString("uid") == store.uid && current.getString("bid") == store.bid && current.getString("zone") == zone.id) return
    val now = Instant.now()
    val today = now.atZone(zone).toLocalDate()
    val morning = today.atTime(8, 0).atZone(zone).toInstant()
    val next = if (morning > now) morning else today.plusDays(1).atTime(8, 0).atZone(zone).toInstant()
    val extras = PersistableBundle().apply {
        putString("uid", store.uid)
        putString("bid", store.bid)
        putString("zone", zone.id)
    }
    scheduler.schedule(JobInfo.Builder(MORNING_JOB, ComponentName(context, MorningSummaryJob::class.java))
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
        .setMinimumLatency(next.toEpochMilli() - now.toEpochMilli())
        .setPersisted(true).setExtras(extras).build())
}

internal fun cancelMorningSummary(context: Context) {
    context.getSystemService(JobScheduler::class.java).cancel(MORNING_JOB)
    context.getSystemService(NotificationManager::class.java).cancel(2)
}

class MorningSummaryJob : JobService() {
    private var running: Job? = null

    override fun onStartJob(params: JobParameters): Boolean {
        val (auth, db) = appFirebase(this)
        val uid = params.extras.getString("uid") ?: return false
        val bid = params.extras.getString("bid") ?: return false
        if (auth.currentUser?.uid != uid) return false
        val store = Store(db, bid, uid)
        running = CoroutineScope(Dispatchers.Main).launch {
            try {
                val member = store.ref("members", uid).get(Source.SERVER).await()
                if (!member.flag("active") || member.text("role") != "owner") {
                    jobFinished(params, false)
                    return@launch
                }
                val business = Business(store.root.get(Source.SERVER).await())
                val yesterday = LocalDate.now(business.zone).minusDays(1)
                val summary = store.dailySummary(yesterday, business.zone)
                if (auth.currentUser?.uid != uid) {
                    jobFinished(params, false)
                    return@launch
                }
                showOwnerNotification(this@MorningSummaryJob, 2, "morning", "Yesterday at ORDO",
                    "${business.money(summary.gross)} in sales · ${summary.sales} receipts\n" +
                    "${business.money(summary.collected)} collected · ${summary.lowStock} low-stock alerts")
                jobFinished(params, false)
                // Replace the completed job with the next morning's schedule.
                getSystemService(JobScheduler::class.java).cancel(MORNING_JOB)
                scheduleMorningSummary(this@MorningSummaryJob, store, business.zone)
            } catch (error: CancellationException) {
                throw error
            } catch (error: FirebaseFirestoreException) {
                jobFinished(params, error.code != FirebaseFirestoreException.Code.PERMISSION_DENIED)
            } catch (_: Exception) {
                jobFinished(params, true)
            }
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        running?.cancel()
        return true
    }
}

