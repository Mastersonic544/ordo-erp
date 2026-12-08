package com.ordo.owner

import com.google.firebase.Timestamp
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import kotlinx.coroutines.tasks.await
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.text.NumberFormat
import java.math.BigDecimal
import java.math.RoundingMode
import java.util.Currency
import java.util.Locale

internal fun DocumentSnapshot.text(field: String) = getString(field).orEmpty()
internal fun DocumentSnapshot.num(field: String) = getLong(field) ?: 0
internal fun DocumentSnapshot.flag(field: String) = getBoolean(field) == true
internal fun DocumentSnapshot.stamp() = getTimestamp("createdAt") ?: Timestamp(0, 0)
internal fun DocumentSnapshot.millis() = stamp().toDate().time
internal fun short(id: String) = id.take(8).uppercase(Locale.ROOT)
internal fun DocumentSnapshot.saleItems(): List<Map<*, *>> =
    (get("lines") as? List<*>)?.filterIsInstance<Map<*, *>>()
        ?: listOf(mapOf("name" to text("name"), "quantity" to num("quantity"), "price" to num("price"),
            "product" to text("product"), "low" to flag("low")))

internal class Business(val data: DocumentSnapshot) {
    val name = data.text("name")
    val store = data.text("storeName")
    val currency = data.text("currency")
    val exponent = data.num("exponent").toInt()
    val zone = ZoneId.of(data.text("timezone"))
    fun money(amount: Long, french: Boolean = false): String = NumberFormat.getCurrencyInstance(if(french) Locale.FRANCE else Locale.US).apply {
        this.currency = Currency.getInstance(this@Business.currency)
        minimumFractionDigits = exponent
        maximumFractionDigits = exponent
    }.format(BigDecimal.valueOf(amount, exponent))
    private val timeFormatter = DateTimeFormatter.ofPattern("M/d/yy · h:mm a", Locale.US).withZone(zone)
    fun parseUnitCost(value: String): Long? {
        if(value.isBlank())return null
        val number=value.trim().replace(',', '.').toBigDecimalOrNull()
        require(number!=null && number.signum()>=0 && number.scale() in 0..exponent && number.movePointRight(exponent)<=BigDecimal.valueOf(100_000_000)) {
            "Enter a unit cost within range."
        }
        return number.movePointRight(exponent).setScale(0,RoundingMode.UNNECESSARY).longValueExact()
    }
    fun time(millis: Long): String = timeFormatter.format(Instant.ofEpochMilli(millis))
    fun day(millis: Long) = Instant.ofEpochMilli(millis).atZone(zone).toLocalDate()
}

internal class Store(val db: FirebaseFirestore, val bid: String, val uid: String) {
    val root = db.collection("businesses").document(bid)
    fun list(group: String) = root.collection(group)
    fun ref(group: String, id: String) = list(group).document(id)
    suspend fun count(base: DocumentSnapshot, quantity: Long, reason: String, countId: String, unitCost: Long? = null, storeId: String = "main") {
        require(quantity in 0..1_000_000 && reason.trim().length in 3..240) { "Enter a whole quantity and a reason." }
        val stock = if(storeId=="main")ref("stocks",base.id) else ref("stores",storeId).collection("stocks").document(base.id)
        val record = ref("stockCounts", countId)
        db.runTransaction { tx ->
            if (tx.get(record).exists()) return@runTransaction
            val before = tx.get(stock)
            val version = before.num("version")
            val prior = before.num("quantity")
            val threshold = before.num("threshold")
            check(version == base.num("version")) { "Stock changed. Reopen the item and recount." }
            require(quantity != prior || unitCost != null) { "System stock already matches the count." }
            tx.set(record, mapOf("actor" to uid, "product" to base.id, "quantity" to quantity,
                "prior" to prior, "version" to version, "reason" to reason.trim(), "store" to storeId,
                "createdAt" to FieldValue.serverTimestamp(), "low" to (prior > threshold && quantity <= threshold)))
            val changes = mutableMapOf<String, Any>("quantity" to quantity, "version" to version + 1,
                "kind" to "count", "ref" to countId, "updatedAt" to FieldValue.serverTimestamp())
            if(unitCost!=null){
                tx.set(ref("stockCosts",countId),mapOf("product" to base.id,"store" to storeId,"unitCost" to unitCost))
                changes["costRef"]=countId
            }
            tx.update(stock,changes)
        }.await()
    }
}
